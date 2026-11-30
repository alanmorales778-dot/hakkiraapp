import Link from 'next/link';
import LegalShell from './shell';

export const metadata = { title: 'Legales — HakkiraApp' };

// Índice de los documentos legales (antes era una sola página con términos y privacidad).
export default function Legal() {
  return (
    <LegalShell title="Legales">
      <div className="card">
        <h2 style={{ marginTop: 0 }}><Link href="/terminos">Términos y condiciones</Link></h2>
        <p style={{ margin: 0 }}>Cómo funciona el servicio y sus módulos, pagos y cancelación, tu contenido, Marketing IA y publicación en redes, Asistente IA y responsabilidades.</p>
      </div>
      <div className="card">
        <h2 style={{ marginTop: 0 }}><Link href="/privacidad">Política de privacidad</Link></h2>
        <p style={{ margin: 0 }}>Qué datos tratamos y para qué, datos de Instagram y Facebook, inteligencia artificial, con quién los compartimos y tus derechos.</p>
      </div>
      <div className="card">
        <h2 style={{ marginTop: 0 }}><Link href="/legal/borrado">Borrado de datos</Link></h2>
        <p style={{ margin: 0 }}>Cómo borrar los datos de Instagram o Facebook y tu cuenta de HakkiraApp.</p>
      </div>
    </LegalShell>
  );
}
