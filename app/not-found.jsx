import Link from 'next/link';
import Logo from './logo';

export const metadata = { title: 'No encontramos esta página — HakkiraApp', robots: { index: false } };

export default function NotFound() {
  return (
    <main className="container" style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', gap: 14, padding: '40px 20px' }}>
      <Logo />
      <h1 style={{ margin: '12px 0 0' }}>No encontramos esta página</h1>
      <p className="muted" style={{ maxWidth: 420, margin: 0 }}>Puede que el link esté mal escrito o que ya no exista. Si te lo pasó un negocio, pedile que te lo mande de nuevo.</p>
      <Link className="btn" href="/">Ir al inicio</Link>
    </main>
  );
}
