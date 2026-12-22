import './globals.css';

export const metadata = {
  title: '책갈피 · 나의 독서 목록',
  description: '읽은 책과 읽고 싶은 책을 한곳에서 관리해.',
};

export default function RootLayout({ children }) {
  return <html lang="ko"><body>{children}</body></html>;
}
