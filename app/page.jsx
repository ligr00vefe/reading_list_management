'use client';

import { useEffect, useRef, useState } from 'react';
import { thumbnail } from './books';

const pageSize = 10;
const emailKey = 'bookmarks:email';
const shelfNames = { read: '읽은 책', wish: '읽고 싶은 책' };
const storageKey = email => 'bookmarks:books:' + email;

async function requestBooks(email, mutation) {
  const response = mutation
    ? await fetch('/api/books', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, ...mutation }),
    })
    : await fetch('/api/books?' + new URLSearchParams({ email }), { cache: 'no-store' });
  if (!response.ok) throw new Error('책 목록 요청 실패');
  return (await response.json()).books;
}

async function loadBooks(email) {
  let legacy;
  try {
    legacy = JSON.parse(localStorage.getItem(storageKey(email)) || 'null');
  } catch {
    // Browser storage is optional after migration.
  }
  if (Array.isArray(legacy) && legacy.length) {
    const books = await requestBooks(email, { action: 'import', books: legacy });
    try { localStorage.removeItem(storageKey(email)); } catch {}
    return books;
  }
  return requestBooks(email);
}

function BookRow({ book, active, onShow, onHide, onEdit, onDelete }) {
  const row = useRef(null);
  const title = useRef(null);
  const preview = useRef(null);
  const [above, setAbove] = useState(false);

  useEffect(() => {
    if (!active) return;
    const bounds = row.current.getBoundingClientRect();
    const space = window.innerHeight - bounds.bottom;
    setAbove(space < preview.current.offsetHeight && bounds.top > space);
  }, [active]);

  return (
    <article ref={row} className="entry"
      onPointerEnter={event => { if (event.pointerType !== 'touch') onShow(book.id); }}
      onPointerLeave={event => { if (event.pointerType !== 'touch' && !title.current.matches(':focus-visible')) onHide(book.id); }}>
      <button ref={title} type="button" className="entry-title" aria-describedby={'preview-' + book.id}
        onFocus={event => { if (event.currentTarget.matches(':focus-visible')) onShow(book.id); }}
        onBlur={() => onHide(book.id)}
        onClick={event => {
          if (active && (!event.detail || event.nativeEvent.pointerType === 'touch')) onHide(book.id);
          else onShow(book.id);
        }}>{book.title}</button>
      {book.shelf === 'read' && <time className="row-date" dateTime={book.date || undefined}>{book.date || '—'}</time>}
      <span className="row-place">{book.place || '—'}</span>
      <div className="actions">
        <button type="button" aria-label={book.title + ' 수정'} onClick={() => onEdit(book.shelf, book)}>수정</button>
        <button type="button" className="delete" aria-label={book.title + ' 삭제'} onClick={() => onDelete(book)}>삭제</button>
      </div>
      <div ref={preview} id={'preview-' + book.id} className={above ? 'preview above' : 'preview'} role="tooltip" hidden={!active}>
        {book.image
          ? <img className="cover" src={book.image} alt={book.title + ' 표지'} />
          : <div className="cover art" data-style={book.art ?? 0} aria-hidden="true">{book.title}</div>}
        <div>
          <h3>{book.title}</h3>
          {book.shelf === 'read' && book.date && <><time className="meta" dateTime={book.date}>{book.date.replaceAll('-', '. ')}</time><br /></>}
          {book.place && <span className="meta place">{book.place}</span>}
          {book.shelf === 'read' && book.note && <p className="note">{book.note}</p>}
        </div>
      </div>
    </article>
  );
}

function Shelf({ shelf, books, onAdd, rowProps }) {
  const [page, setPage] = useState(1);
  const status = useRef(null);
  const totalPages = Math.max(1, Math.ceil(books.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const start = (currentPage - 1) * pageSize;
  const isRead = shelf === 'read';

  if (page !== currentPage) setPage(currentPage);

  function changePage(next) {
    rowProps.onShow(null);
    if (next === 1 || next === totalPages) status.current.focus();
    setPage(next);
  }

  return (
    <section className={isRead ? 'shelf' : 'shelf wish'} aria-labelledby={shelf + '-heading'}>
      <div className="section-head">
        <h2 id={shelf + '-heading'}>{shelfNames[shelf]} <span className="count">{books.length}권</span></h2>
        <button className="add" type="button" onClick={() => onAdd(shelf)}>＋ 책 등록</button>
      </div>
      <div className="columns" aria-hidden="true">
        <span>책 제목</span>{isRead && <span>읽은 날짜</span>}
        <span>{isRead ? '대여·구매처' : '이용 예정'}</span><span>관리</span>
      </div>
      <div id={shelf + '-list'}>
        {books.length
          ? books.slice(start, start + pageSize).map(book => <BookRow key={book.id} book={book} {...rowProps} active={rowProps.active === book.id} />)
          : <p className="empty">등록한 책이 없어.</p>}
      </div>
      {totalPages > 1 && (
        <nav className="pagination" aria-label={shelfNames[shelf] + ' 페이지'}>
          <button type="button" disabled={currentPage === 1} onClick={() => changePage(currentPage - 1)}>이전</button>
          <span className="page-number" role="status" ref={status} tabIndex={-1}>{currentPage} / {totalPages}</span>
          <button type="button" disabled={currentPage === totalPages} onClick={() => changePage(currentPage + 1)}>다음</button>
        </nav>
      )}
    </section>
  );
}

export default function Home() {
  const [profile, setProfile] = useState({ email: '', books: [] });
  const [active, setActive] = useState(null);
  const [editing, setEditing] = useState(null);
  const [shelf, setShelf] = useState('read');
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const busy = useRef(false);
  const [bookError, setBookError] = useState('');
  const [profileError, setProfileError] = useState('');
  const bookDialog = useRef(null);
  const profileDialog = useRef(null);
  const emailField = useRef(null);
  const bookForm = useRef(null);
  const { email, books } = profile;

  useEffect(() => {
    let address = '';
    try { address = localStorage.getItem(emailKey) || ''; } catch {}
    let cancelled = false;
    loadBooks(address).then(books => {
      if (!cancelled) setProfile({ email: address, books });
    }).catch(() => {
      if (!cancelled) setLoadError('서버에서 목록을 불러오지 못했어. 이메일을 다시 선택해 줘.');
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    function dismiss(event) {
      if (event.type === 'keydown' ? event.key === 'Escape' : !event.target.closest('.entry')) {
        setActive(null);
      }
    }
    document.addEventListener('keydown', dismiss);
    document.addEventListener('pointerdown', dismiss);
    return () => {
      document.removeEventListener('keydown', dismiss);
      document.removeEventListener('pointerdown', dismiss);
    };
  }, []);

  function openBook(nextShelf, book = null) {
    if (loading || loadError || busy.current) return;
    setActive(null);
    setEditing(book);
    setShelf(nextShelf);
    setBookError('');
    const fields = bookForm.current.elements;
    fields.title.value = book?.title || '';
    fields.date.value = book?.date || '';
    fields.place.value = book?.place || '';
    fields.note.value = book?.note || '';
    fields.image.value = '';
    fields.removeImage.checked = false;
    bookDialog.current.showModal();
    fields.title.focus();
  }

  async function submitBook(event) {
    event.preventDefault();
    if (busy.current) return;
    const data = new FormData(event.currentTarget);
    const title = data.get('title').trim();
    if (!title) {
      setBookError('책 제목을 입력해 줘.');
      return;
    }
    const book = {
      id: editing?.id || crypto.randomUUID(),
      shelf, title, date: data.get('date'),
      place: data.get('place').trim(), note: data.get('note').trim(),
      image: data.has('removeImage') ? '' : editing?.image || '',
      art: editing?.art,
    };
    busy.current = true;
    setSaving(true);
    setBookError('');
    try {
      const file = data.get('image');
      if (file.size) {
        try {
          book.image = await thumbnail(file);
        } catch {
          setBookError('열 수 있는 이미지 파일을 골라 줘.');
          return;
        }
      }
      const next = await requestBooks(email, { action: 'save', book });
      setProfile({ email, books: next });
      bookDialog.current.close();
    } catch {
      setBookError('서버에 저장하지 못했어. 다시 시도해 줘.');
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  async function deleteBook(book) {
    if (busy.current) return;
    setActive(null);
    if (!window.confirm('‘' + book.title + '’을 목록에서 삭제할까?')) return;
    busy.current = true;
    try {
      const next = await requestBooks(email, { action: 'delete', id: book.id });
      setProfile({ email, books: next });
    } catch {
      window.alert('서버에서 책을 삭제하지 못했어. 다시 시도해 줘.');
    } finally {
      busy.current = false;
    }
  }

  async function openProfile(address) {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    setProfileError('');
    try {
      const next = await loadBooks(address);
      try { localStorage.setItem(emailKey, address); } catch {}
      setProfile({ email: address, books: next });
      setLoadError('');
      setActive(null);
      profileDialog.current.close();
    } catch {
      setProfileError('서버에서 목록을 불러오지 못했어. 다시 시도해 줘.');
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }

  const rowProps = {
    active, onShow: setActive, onHide: id => setActive(current => current === id ? null : current),
    onEdit: openBook, onDelete: deleteBook,
  };
  const isRead = shelf === 'read';

  return (
    <>
      <header><div className="bar">
        <div className="brand"><span className="mark" aria-hidden="true" />책갈피</div>
        <button id="profile" type="button" disabled={loading} onClick={() => {
          emailField.current.value = email;
          setProfileError('');
          profileDialog.current.showModal();
        }}>{email || '이메일로 시작'}</button>
      </div></header>
      <main>
        <section className="hero" aria-labelledby="page-title">
          <div>
            <h1 id="page-title">나의 독서 목록</h1>
            {!loading && !loadError && (
              <dl className="reading-totals">
                <div><dt>읽은 책</dt><dd>{books.filter(book => book.shelf === 'read').length}권</dd></div>
                <div><dt>읽고 싶은 책</dt><dd>{books.filter(book => book.shelf === 'wish').length}권</dd></div>
              </dl>
            )}
          </div>
        </section>
        {loading && <p role="status">목록을 불러오는 중이야.</p>}
        {loadError && <p className="error" role="alert">{loadError}</p>}
        <div className="shelves" key={email} hidden={loading || Boolean(loadError)}>
          <Shelf shelf="read" books={books.filter(book => book.shelf === 'read').sort((a, b) => b.date.localeCompare(a.date))} onAdd={openBook} rowProps={rowProps} />
          <Shelf shelf="wish" books={books.filter(book => book.shelf === 'wish')} onAdd={openBook} rowProps={rowProps} />
        </div>
      </main>
      <dialog ref={bookDialog} aria-labelledby="form-title" onCancel={event => { if (saving) event.preventDefault(); }}>
        <form ref={bookForm} onSubmit={submitBook}>
          <h2 id="form-title">{editing ? '책 수정' : '책 등록'}</h2>
          <label>목록<select value={shelf} onChange={event => setShelf(event.target.value)}>
            <option value="read">읽은 책</option><option value="wish">읽고 싶은 책</option>
          </select></label>
          <label>책 제목<input name="title" required maxLength={150} /></label>
          <label hidden={!isRead}>읽은 날짜<input name="date" type="date" required={isRead} /></label>
          <label><span>{isRead ? '어디서 봤어?' : '어디서 빌리거나 구할까?'}</span><input name="place" placeholder="예: 연제도서관 대여" maxLength={120} /></label>
          <label>책 표지 이미지<input name="image" type="file" accept="image/*" /></label>
          <label hidden={!editing?.image}><span><input name="removeImage" type="checkbox" style={{ width: 'auto' }} /> 기존 표지 삭제</span></label>
          <label hidden={!isRead}>소감<textarea name="note" rows={3} maxLength={2000} /></label>
          <p className="error" role="alert">{bookError}</p>
          <div className="form-actions">
            <button type="button" disabled={saving} onClick={() => bookDialog.current.close()}>취소</button>
            <button className="primary" type="submit" disabled={saving}>저장</button>
          </div>
        </form>
      </dialog>
      <dialog ref={profileDialog} aria-labelledby="profile-title" onCancel={event => { if (loading) event.preventDefault(); }}>
        <form onSubmit={event => { event.preventDefault(); openProfile(emailField.current.value.trim().toLowerCase()); }}>
          <h2 id="profile-title">이메일 선택</h2><p>독서 목록을 이메일별로 로컬 서버에 저장해.</p>
          <label>이메일<input ref={emailField} type="email" required autoComplete="email" maxLength={254} /></label>
          <p className="error" role="alert">{profileError}</p>
          <div className="form-actions">
            <button type="button" disabled={loading} onClick={() => openProfile('')}>이메일 없이 보기</button>
            <button type="button" disabled={loading} onClick={() => profileDialog.current.close()}>취소</button>
            <button className="primary" type="submit" disabled={loading}>열기</button>
          </div>
        </form>
      </dialog>
    </>
  );
}
