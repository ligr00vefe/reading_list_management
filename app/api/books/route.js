import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const runtime = 'nodejs';

let database;

function openDatabase() {
  if (database) return database;
  const directory = join(process.cwd(), 'data');
  mkdirSync(directory, { recursive: true });
  const db = new DatabaseSync(join(directory, 'reading-list.sqlite'));
  db.exec(`
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS books (
      email TEXT NOT NULL,
      id TEXT NOT NULL,
      record TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (email, id)
    );
    CREATE TABLE IF NOT EXISTS imported_books (
      email TEXT NOT NULL,
      id TEXT NOT NULL,
      PRIMARY KEY (email, id)
    );
  `);
  database = db;
  return db;
}

function list(db, email) {
  return db.prepare('SELECT record FROM books WHERE email = ? ORDER BY created_at DESC, rowid DESC')
    .all(email).map(row => JSON.parse(row.record));
}

function validEmail(email) {
  return typeof email === 'string' && email.length <= 254 && (email === '' || /^[^\s@]+@[^\s@]+$/.test(email));
}

function validBook(book) {
  return book && typeof book.id === 'string' && book.id.length > 0 && book.id.length <= 100
    && ['read', 'wish'].includes(book.shelf) && typeof book.title === 'string' && book.title.trim().length > 0 && book.title.length <= 150
    && [book.date, book.place, book.note].every(value => value === undefined || typeof value === 'string')
    && (book.shelf !== 'read' || /^\d{4,}-\d{2}-\d{2}$/.test(book.date ?? ''))
    && (book.image === undefined || book.image === '' || (
      typeof book.image === 'string' && book.image.length <= 1_000_000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(book.image)
    ));
}

function invalidRequest() {
  return Response.json({ error: '올바르지 않은 요청이야.' }, { status: 400 });
}

export function GET(request) {
  const email = new URL(request.url).searchParams.get('email');
  if (!validEmail(email)) return invalidRequest();
  return Response.json({ books: list(openDatabase(), email) }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request) {
  // Only accept JSON from the local app. Cross-origin form submissions must fail.
  if (!request.headers.get('content-type')?.startsWith('application/json')) return invalidRequest();
  const origin = request.headers.get('origin');
  if (origin && origin !== 'http://' + request.headers.get('host')) return invalidRequest();
  const body = await request.json().catch(() => null);
  if (!body || !validEmail(body.email)) return invalidRequest();
  const { action, email, book, id, books } = body;
  const db = openDatabase();

  if (action === 'save' && validBook(book)) {
    db.prepare(`
      INSERT INTO books (email, id, record, created_at) VALUES (?, ?, ?, ?)
      ON CONFLICT (email, id) DO UPDATE SET record = excluded.record
    `).run(email, book.id, JSON.stringify(book), Date.now());
  } else if (action === 'delete' && typeof id === 'string') {
    db.prepare('DELETE FROM books WHERE email = ? AND id = ?').run(email, id);
  } else if (action === 'import' && Array.isArray(books) && books.every(validBook)) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const mark = db.prepare('INSERT OR IGNORE INTO imported_books VALUES (?, ?)');
      const insert = db.prepare('INSERT OR IGNORE INTO books VALUES (?, ?, ?, ?)');
      // Reverse insertion preserves the old list order for equal timestamps.
      for (const entry of books.slice().reverse()) {
        if (mark.run(email, entry.id).changes) {
          insert.run(email, entry.id, JSON.stringify(entry), 0);
        }
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  } else {
    return invalidRequest();
  }

  return Response.json({ books: list(db, email) });
}
