import Link from 'next/link';
import LegalShell, { CONTACT } from '../legal/shell';
import { getCatalog, getTrialDays } from '@/lib/plan-catalog';
import { daysText } from '@/lib/format';

export const metadata = { title: 'Términos y condiciones — HakkiraApp', description: 'Condiciones de uso de HakkiraApp, sus módulos, Marketing IA, Asistente IA y la publicación en redes sociales.' };

const TOC = [
  ['aceptacion', 'Aceptación'],
  ['servicio', 'El servicio y sus módulos'],
  ['cuenta', 'Tu cuenta y uso aceptable'],
  ['pagos', 'Prueba, precios, pagos y cancelación'],
  ['cobros', 'Cobros a tus clientes'],
  ['contenido', 'Tu contenido'],
  ['marketing', 'Marketing IA y publicación en redes sociales'],
  ['asistente', 'Asistente IA'],
  ['terceros', 'Servicios de terceros'],
  ['disponibilidad', 'Disponibilidad y cambios del servicio'],
  ['responsabilidad', 'Responsabilidad'],
  ['suspension', 'Suspensión y baja'],
  ['ley', 'Ley aplicable y contacto'],
];

export const revalidate = 300;

export default async function Terminos() {
  const [trialDays, catalog] = await Promise.all([getTrialDays(), getCatalog()]);
  return (
    <LegalShell title="Términos y condiciones" toc={TOC}>
      <h2 id="aceptacion">1. Aceptación</h2>
      <p>Estos términos regulan el uso de HakkiraApp (hakkiraapp.com.ar). Al crear una cuenta o usar el servicio aceptás estos términos y la <Link href="/privacidad">Política de privacidad</Link>. Si usás HakkiraApp en nombre de un negocio, declarás que tenés autorización para aceptarlos en su nombre y que sos mayor de 18 años.</p>

      <h2 id="servicio">2. El servicio y sus módulos</h2>
      <p>HakkiraApp ayuda a negocios que trabajan por encargo, turno o reserva a tomar pedidos online, administrar cupos, cobrar señas, calcular costos y llevar el stock. Se contrata por módulos:</p>
      <ul>
        <li><strong>Base:</strong> agenda, cupos, catálogo con link de pedidos, señas, saldo y clientes.</li>
        <li><strong>{catalog.whatsapp.visible ? 'Costos y producción, Pedidos recurrentes y Bot de WhatsApp' : 'Costos y producción y Pedidos recurrentes'}:</strong> se suman a la Base.</li>
        <li><strong>Marketing IA:</strong> agente que propone publicaciones, guiones y kits de venta y, si conectás tus redes, publica lo que aprobás. Se puede contratar solo o junto con la Base.</li>
        <li><strong>Asistente IA:</strong> chat que atiende a tus clientes con los datos de tu negocio. Se puede contratar solo o junto con la Base.</li>
      </ul>
      <p>Lo que incluye cada módulo y sus límites de uso se muestran en la pantalla Plan y en la página de precios.</p>

      <h2 id="cuenta">3. Tu cuenta y uso aceptable</h2>
      <p>Sos responsable de la información que cargás, de mantener segura tu contraseña y de lo que pase desde tu cuenta. No podés usar HakkiraApp para:</p>
      <ul>
        <li>vender productos o servicios ilegales o que requieran habilitaciones que no tenés;</li>
        <li>publicar o enviar contenido engañoso, discriminatorio, violento, sexual o que infrinja derechos de otros;</li>
        <li>enviar mensajes no solicitados (spam) o cargar datos de terceros sin derecho a hacerlo;</li>
        <li>intentar acceder a datos de otros negocios, saturar el servicio o copiarlo.</li>
      </ul>

      <h2 id="pagos">4. Prueba, precios, pagos y cancelación</h2>
      <p>Las cuentas nuevas tienen {daysText(trialDays)} de prueba con todos los módulos, sin tarjeta. Después, la suscripción se cobra por mes (o por año, si lo elegís) y por adelantado con Mercado Pago, según los módulos elegidos. Los precios están en pesos e incluyen impuestos; si cambian, te avisamos con al menos 30 días de anticipación.</p>
      <p>Podés cancelar cuando quieras desde Mercado Pago o escribiéndonos: el servicio sigue activo hasta el fin del período pagado y no hay reintegros por períodos parciales. Si contrataste como consumidor, podés revocar la contratación dentro de los 10 días corridos desde el pago, sin costo, escribiendo a <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.</p>

      <h2 id="cobros">5. Cobros a tus clientes</h2>
      <p>Las señas y pagos de tus clientes van directo a tu cuenta de Mercado Pago o a la cuenta que indiques para transferencias; HakkiraApp no los retiene ni cobra comisión sobre ellos. Los costos de mensajes de WhatsApp que cobra Meta los paga cada negocio.</p>

      <h2 id="contenido">6. Tu contenido</h2>
      <p>Las fotos, logos, textos, recetas y datos que cargás son tuyos. Nos das permiso para guardarlos, procesarlos y mostrarlos solo para prestarte el servicio: por ejemplo, para mostrarlos en tu catálogo, usarlos como base de las publicaciones que te propone Marketing IA o publicarlos en las redes que conectes, siempre según tus instrucciones. Garantizás que tenés derecho a usar lo que cargás (por ejemplo, que las fotos son tuyas o tenés permiso) y que no infringe derechos de otros.</p>

      <h2 id="marketing">7. Marketing IA y publicación en redes sociales</h2>
      <ul>
        <li><strong>Propuestas, no publicaciones:</strong> la inteligencia artificial propone textos, guiones, imágenes y kits de venta con los datos de tu negocio. Pueden tener errores: revisalos antes de aprobarlos.</li>
        <li><strong>Nada se publica sin tu aprobación:</strong> HakkiraApp solo publica en tus redes el contenido que aprobaste, en la fecha y hora que elegiste. Podés cancelar una publicación programada antes de que salga.</li>
        <li><strong>Sos responsable de lo que se publica:</strong> como titular de la cuenta, respondés por el contenido aprobado y por cumplir las condiciones y normas comunitarias de Instagram, Facebook, TikTok y demás redes, la Ley de Defensa del Consumidor (por ejemplo, que toda promoción diga su vigencia y condiciones) y las normas de publicidad que apliquen a tu rubro.</li>
        <li><strong>Conexión con tus redes:</strong> al conectar Instagram o Facebook nos autorizás a usar los permisos que aceptaste en la pantalla de Meta, solo para las funciones que activaste. Podés desconectar tu cuenta en cualquier momento desde Marketing IA → Redes.</li>
        <li><strong>Las redes son de terceros:</strong> Meta, TikTok y otras plataformas pueden cambiar sus funciones o reglas, limitar el alcance, quitar publicaciones o suspender cuentas. No controlamos esas decisiones ni somos responsables por ellas, y podemos tener que cambiar o pausar una función si la plataforma lo exige.</li>
        <li><strong>Sin garantía de resultados:</strong> te ayudamos a publicar mejor y más seguido, pero no garantizamos alcance, seguidores ni ventas.</li>
        <li><strong>Uso indebido:</strong> podemos pausar la publicación automática de una cuenta si detectamos contenido que incumple estos términos o las reglas de las plataformas.</li>
      </ul>

      <h2 id="asistente">8. Asistente IA</h2>
      <p>El Asistente IA responde a tus clientes en tu nombre con los datos de tu negocio (productos, precios, cupos, condiciones) y lo que le enseñás. Se presenta como inteligencia artificial y ofrece hablar con una persona. Puede equivocarse: revisá lo que sabe, seguí las conversaciones que te marca para revisar y corregí lo que haga falta. Los precios y descuentos son siempre los que configura tu negocio. Sos responsable de la atención a tus clientes y de lo que el asistente comunica con la información que cargaste.</p>

      <h2 id="terceros">9. Servicios de terceros</h2>
      <p>HakkiraApp funciona con servicios de terceros (Mercado Pago, Meta, Google, Supabase, Vercel y otros). Al conectar o usar esas funciones aceptás también sus condiciones. No somos responsables por fallas, cambios o decisiones de esos servicios, aunque trabajamos para resolver lo que esté a nuestro alcance.</p>

      <h2 id="disponibilidad">10. Disponibilidad y cambios del servicio</h2>
      <p>Trabajamos para que el servicio esté siempre disponible, pero puede haber interrupciones por mantenimiento o fallas de proveedores. Podemos mejorar, cambiar o dejar de ofrecer funciones; si un cambio afecta de forma importante algo que pagaste, te avisamos antes y podés cancelar.</p>

      <h2 id="responsabilidad">11. Responsabilidad</h2>
      <p>HakkiraApp calcula costos, márgenes y precios sugeridos y propone contenido y respuestas con los datos que cargás: las decisiones de precio, la elaboración de los productos, lo que se publica y la relación con tus clientes son responsabilidad de tu negocio. En la medida que lo permita la ley, nuestra responsabilidad total no supera lo que pagaste por el servicio en los últimos 3 meses, y no respondemos por ganancias no obtenidas ni por daños indirectos.</p>

      <h2 id="suspension">12. Suspensión y baja</h2>
      <p>Podemos suspender una cuenta que incumpla estos términos o ponga en riesgo el servicio o a terceros, avisando antes salvo que haya un riesgo urgente. Podés dar de baja tu cuenta cuando quieras escribiéndonos; tus datos se borran según la <Link href="/privacidad">Política de privacidad</Link>.</p>

      <h2 id="ley">13. Ley aplicable y contacto</h2>
      <p>Estos términos se rigen por las leyes de la República Argentina. Si los cambiamos de forma importante, te avisamos por email o dentro de la app antes de que rijan. Contacto: <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.</p>
    </LegalShell>
  );
}
