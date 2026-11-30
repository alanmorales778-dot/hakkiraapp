import Link from 'next/link';
import Logo from '../logo';

export const CONTACT = 'alan.morales778@gmail.com';
export const UPDATED = '30 de noviembre de 2026';

// Marco común de las páginas legales: encabezado, índice opcional y pie con los otros documentos.
export default function LegalShell({ title, toc = [], children }) {
  return (
    <>
      <header className="topbar">
        <div className="container"><Logo /><Link href="/" className="btn secondary small">Volver al inicio</Link></div>
      </header>
      <main className="container page" style={{ maxWidth: 760 }}>
        <h1>{title}</h1>
        <p className="muted">Última actualización: {UPDATED}.</p>
        {toc.length > 0 && (
          <nav className="card" aria-label="Índice" style={{ fontSize: 14 }}>
            <strong>En esta página</strong>
            <ol style={{ margin: '8px 0 0', paddingLeft: 20 }}>
              {toc.map(([id, label]) => <li key={id}><a href={`#${id}`}>{label}</a></li>)}
            </ol>
          </nav>
        )}
        {children}
        <hr style={{ margin: '32px 0 16px', border: 0, borderTop: '1px solid var(--line)' }} />
        <p className="muted" style={{ fontSize: 14 }}>
          <Link href="/terminos">Términos y condiciones</Link> · <Link href="/privacidad">Política de privacidad</Link> · <Link href="/legal/borrado">Borrado de datos</Link> · <a href={`mailto:${CONTACT}`}>{CONTACT}</a>
        </p>
      </main>
      <footer className="footer"><div className="container">© {new Date().getFullYear()} HakkiraApp</div></footer>
    </>
  );
}
