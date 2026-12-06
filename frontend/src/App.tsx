import { HashRouter, Link, NavLink, Route, Routes } from 'react-router';
import { isDemo } from './api/index.ts';
import { DocumentPage } from './pages/DocumentPage.tsx';
import { DocumentsPage } from './pages/DocumentsPage.tsx';
import { NotesPage } from './pages/NotesPage.tsx';

export default function App() {
  return (
    <HashRouter>
      {isDemo && (
        <div className="demo-banner">
          데모 모드 · 예시 데이터로 동작해요. PDF를 올리면 예시 문제가
          만들어지고, 새로고침하면 처음으로 돌아가요.
        </div>
      )}
      <header className="header">
        <div className="container header-inner">
          <Link to="/" className="logo">
            <span className="logo-mark" aria-hidden>
              Q
            </span>
            Quiz Maker
          </Link>
          <nav className="nav">
            <NavLink to="/" end>
              내 강의자료
            </NavLink>
            <NavLink to="/notes">오답 노트</NavLink>
          </nav>
        </div>
      </header>
      <main className="container main">
        <Routes>
          <Route path="/" element={<DocumentsPage />} />
          <Route path="/documents/:id" element={<DocumentPage />} />
          <Route path="/notes" element={<NotesPage />} />
          <Route path="*" element={<p>페이지를 찾을 수 없어요.</p>} />
        </Routes>
      </main>
    </HashRouter>
  );
}
