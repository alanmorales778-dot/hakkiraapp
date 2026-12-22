import Link from 'next/link';
import LegalShell, { CONTACT } from '../legal/shell';

export const metadata = { title: 'Política de privacidad — HakkiraApp', description: 'Qué datos trata HakkiraApp, para qué, con quién los comparte y cómo ejercer tus derechos.' };

const TOC = [
  ['quienes', 'Quiénes somos'],
  ['alcance', 'A quién se aplica'],
  ['roles', 'Quién es responsable de cada dato'],
  ['datos', 'Datos que tratamos y para qué'],
  ['meta', 'Datos de Instagram y Facebook'],
  ['ia', 'Inteligencia artificial'],
  ['salud', 'Alergias y restricciones alimentarias'],
  ['google', 'Acceso a Google Drive'],
  ['compartir', 'Con quién compartimos datos'],
  ['cookies', 'Cookies'],
  ['seguridad', 'Seguridad'],
  ['conservacion', 'Cuánto tiempo guardamos los datos'],
  ['derechos', 'Tus derechos y cómo borrar tus datos'],
  ['menores', 'Menores de edad'],
  ['cambios', 'Cambios en esta política'],
];

export default function Privacidad() {
  return (
    <LegalShell title="Política de privacidad" toc={TOC}>
      <h2 id="quienes">1. Quiénes somos</h2>
      <p>HakkiraApp (hakkiraapp.com.ar) es un servicio para negocios que trabajan por encargo, turno o reserva: toma de pedidos online, agenda y cupos, cobro de señas, costos y stock, un agente de marketing (Marketing IA) y un asistente que atiende a los clientes (Asistente IA). Para cualquier consulta sobre privacidad escribinos a <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.</p>

      <h2 id="alcance">2. A quién se aplica</h2>
      <ul>
        <li><strong>Dueños y equipo de los negocios</strong> que crean una cuenta en HakkiraApp.</li>
        <li><strong>Clientes de esos negocios</strong> que hacen un pedido, reservan un turno o chatean con el asistente desde el link del negocio.</li>
        <li><strong>Cuentas de Instagram y Facebook</strong> que un negocio conecta a HakkiraApp, y las personas que interactúan con esas cuentas cuando el negocio activa funciones que lo requieren.</li>
      </ul>

      <h2 id="roles">3. Quién es responsable de cada dato</h2>
      <p>Para los datos de la cuenta del negocio y de su suscripción, HakkiraApp es el responsable del tratamiento. Para los datos de los clientes de cada negocio (pedidos, turnos, conversaciones con el asistente), el responsable es ese negocio y HakkiraApp actúa como encargado del tratamiento: los procesa solo para prestarle el servicio y siguiendo sus instrucciones. Cada negocio debe informar a sus clientes cómo usa sus datos.</p>

      <h2 id="datos">4. Datos que tratamos y para qué</h2>
      <ul>
        <li><strong>Cuenta del negocio:</strong> email, nombre del negocio, dirección de retiro, WhatsApp de contacto, logo y condiciones de venta. Para darte acceso, mostrar tu catálogo y avisarte de lo que pasa en tu cuenta.</li>
        <li><strong>Operación del negocio:</strong> productos o servicios, fotos, precios, insumos, recetas, cupos y stock. Para calcular costos, disponibilidad y producción, y para que el agente de marketing y el asistente usen datos reales.</li>
        <li><strong>Pedidos y turnos de los clientes:</strong> nombre, teléfono, dirección de entrega si hay envío, detalle del pedido, notas, foto de referencia y alergias si las indican. Para preparar y entregar el pedido y cobrar la seña y el saldo.</li>
        <li><strong>Conversaciones con el Asistente IA:</strong> los mensajes que el cliente escribe en el chat del catálogo y, si los deja, su nombre y teléfono. Para responder, anotar pedidos o turnos y que el negocio pueda seguir la charla.</li>
        <li><strong>Contenido de Marketing IA:</strong> el perfil de marca, las publicaciones propuestas, aprobadas o rechazadas y los kits de venta. Para crear y mejorar las publicaciones del negocio.</li>
        <li><strong>Pagos:</strong> los cobros se hacen con Mercado Pago o por transferencia. HakkiraApp no ve ni guarda números de tarjeta; recibe el estado del pago y, en las transferencias, el comprobante que sube el cliente.</li>
        <li><strong>Datos técnicos:</strong> registros de errores y mediciones de rendimiento de las páginas. Para mantener el servicio funcionando y seguro.</li>
      </ul>
      <p><strong>No vendemos datos personales, no los usamos para publicidad ni armamos perfiles de las personas.</strong></p>

      <h2 id="meta">5. Datos de Instagram y Facebook</h2>
      <p>Un negocio puede conectar su cuenta profesional de Instagram (y, más adelante, su página de Facebook) desde Marketing IA → Redes. La conexión es opcional y la decide el dueño de la cuenta, que autoriza los permisos en la pantalla de Meta. Usamos cada permiso solo para lo que se indica:</p>
      <table className="recipe-table" style={{ width: '100%' }}>
        <thead><tr><th>Permiso</th><th>Qué datos usamos</th><th>Para qué</th></tr></thead>
        <tbody>
          <tr><td>Información básica de la cuenta (instagram_business_basic)</td><td>Identificador, nombre de usuario y tipo de cuenta</td><td>Mostrar qué cuenta está conectada y publicar en ella</td></tr>
          <tr><td>Publicar contenido (instagram_business_content_publish)</td><td>La imagen y el texto que el negocio aprobó</td><td>Publicar en la fecha y hora que eligió el negocio. Nada se publica sin su aprobación</td></tr>
          <tr><td>Comentarios (instagram_business_manage_comments)</td><td>Comentarios en las publicaciones del negocio y el usuario que comentó</td><td>Solo si el negocio activa las respuestas a comentarios: detectar la palabra clave (por ejemplo «QUIERO») y responder</td></tr>
          <tr><td>Mensajes (instagram_business_manage_messages)</td><td>Mensajes que las personas le mandan al negocio y las respuestas</td><td>Solo si el negocio lo activa: mandar el link de pedido a quien lo pidió y responder consultas en nombre del negocio</td></tr>
        </tbody>
      </table>
      <ul>
        <li>No accedemos a cuentas personales ni a datos de los seguidores más allá de lo indicado arriba.</li>
        <li>No usamos los datos de Instagram o Facebook para publicidad, para armar perfiles ni para entrenar modelos de inteligencia artificial, y no los compartimos con terceros salvo con los proveedores necesarios para prestar el servicio (ver punto 9).</li>
        <li>El permiso de acceso (token) se guarda cifrado, solo lo usa nuestro servidor y se renueva solo mientras la cuenta esté conectada.</li>
        <li>Los comentarios y mensajes se guardan solo el tiempo necesario para responder y como máximo 90 días.</li>
        <li>Cumplimos las Condiciones de la Plataforma de Meta y las políticas para desarrolladores de Instagram.</li>
        <li>Podés desconectar la cuenta cuando quieras desde Marketing IA → Redes o desde la configuración de Instagram o Facebook. Al desconectarla borramos el permiso y los datos de la cuenta en ese momento. Más detalles en <Link href="/legal/borrado">Borrado de datos</Link>.</li>
      </ul>

      <h2 id="ia">6. Inteligencia artificial</h2>
      <p>Marketing IA, el Asistente IA, la lectura de recetas desde fotos, la lectura de chats para cargar pedidos y la revisión de comprobantes de transferencia usan modelos de inteligencia artificial de Google (Gemini) a través de su API. Para cada respuesta le mandamos solo lo necesario:</p>
      <ul>
        <li><strong>Marketing IA:</strong> datos del negocio (productos, precios, condiciones, perfil de marca y ventas por producto, sin datos de clientes).</li>
        <li><strong>Asistente IA:</strong> el mensaje del cliente, la conversación en curso y los datos del negocio necesarios para responder (productos, precios, cupos, condiciones y lo que el negocio le enseñó).</li>
        <li><strong>Recetas:</strong> la foto de la receta que sube el negocio.</li>
        <li><strong>Pasar un chat:</strong> las capturas, el audio o el texto de la conversación que el negocio elige pasar, para armar el pedido. No guardamos esos archivos: solo el pedido que el negocio revisa y confirma.</li>
        <li><strong>Comprobantes de transferencia:</strong> la imagen del comprobante que sube el cliente y los datos del pedido (monto y destinatario), para confirmar la seña. El archivo se guarda en un depósito privado.</li>
      </ul>
      <p>Google procesa esa información para generar la respuesta según las condiciones de su servicio de API. HakkiraApp no usa los datos de los negocios ni de sus clientes para entrenar modelos. Las respuestas de la IA pueden tener errores: por eso las publicaciones siempre pasan por la aprobación del negocio y el asistente se presenta como IA y ofrece hablar con una persona.</p>

      <h2 id="salud">7. Alergias y restricciones alimentarias</h2>
      <p>Las alergias y restricciones que un cliente indica son datos de salud, que la ley considera sensibles. Se piden de forma opcional, se usan únicamente para preparar ese pedido de forma segura y solo los ve el negocio que recibe el pedido. El cliente puede pedir al negocio que los borre en cualquier momento.</p>

      <h2 id="google">8. Acceso a Google Drive</h2>
      <p>Si conectás Google Drive, HakkiraApp pide acceso únicamente a los archivos que la propia app crea en tu Drive (permiso «drive.file»). No puede ver ni modificar el resto de tus archivos. Usamos ese acceso solo para leer tus insumos, productos y stock, y para escribir las columnas calculadas por HakkiraApp. Podés revocarlo cuando quieras desde tu cuenta de Google o desde Ajustes. El uso de la información recibida de las APIs de Google cumple la Política de datos de usuario de los servicios de API de Google, incluidos los requisitos de uso limitado.</p>

      <h2 id="compartir">9. Con quién compartimos datos</h2>
      <p>Solo con los proveedores que necesitamos para prestar el servicio, que tratan los datos siguiendo nuestras instrucciones:</p>
      <ul>
        <li><strong>Supabase:</strong> base de datos y archivos (servidores en San Pablo, Brasil).</li>
        <li><strong>Vercel:</strong> alojamiento de la aplicación.</li>
        <li><strong>Mercado Pago:</strong> cobro de suscripciones y de señas.</li>
        <li><strong>Meta:</strong> WhatsApp (si el negocio activa el bot) e Instagram y Facebook (si el negocio los conecta).</li>
        <li><strong>Google:</strong> Drive (si el negocio lo conecta), envío de emails e inteligencia artificial Gemini.</li>
      </ul>
      <p>Algunos de estos servicios guardan datos fuera de Argentina, en países con niveles de protección adecuados o bajo contratos que exigen protegerlos. También podemos entregar datos si una autoridad competente lo pide de forma legal.</p>

      <h2 id="cookies">10. Cookies</h2>
      <p>Solo usamos las cookies necesarias para mantener tu sesión iniciada. No usamos cookies de publicidad ni de seguimiento de terceros. El chat del asistente guarda en el navegador del cliente un código para que pueda volver a ver su conversación.</p>

      <h2 id="seguridad">11. Seguridad</h2>
      <p>La información viaja cifrada. Las credenciales de Mercado Pago, WhatsApp, Instagram y Facebook se guardan cifradas y solo las usa nuestro servidor. Cada negocio solo puede ver sus propios datos. El equipo de HakkiraApp accede a los datos solo cuando hace falta para dar soporte o resolver un problema, y lo que hace desde el panel de administración queda registrado.</p>

      <h2 id="conservacion">12. Cuánto tiempo guardamos los datos</h2>
      <ul>
        <li>Datos de la cuenta y de la operación: mientras la cuenta esté activa. Si la das de baja, los borramos dentro de los 30 días, salvo lo que la ley nos obligue a guardar (por ejemplo, comprobantes de pago).</li>
        <li>Datos de Instagram y Facebook: hasta que desconectes la cuenta; los comentarios y mensajes, como máximo 90 días.</li>
        <li>Conversaciones del asistente y pedidos: mientras el negocio tenga la cuenta, o hasta que el negocio los borre.</li>
        <li>Mediciones de rendimiento: 30 días. Registros de errores: solo mientras sirven para resolver problemas.</li>
      </ul>

      <h2 id="derechos">13. Tus derechos y cómo borrar tus datos</h2>
      <p>Podés pedir acceso, corrección, actualización o eliminación de tus datos en cualquier momento, sin costo, escribiendo a <a href={`mailto:${CONTACT}`}>{CONTACT}</a>. Respondemos dentro de los 10 días hábiles. Si sos cliente de un negocio que usa HakkiraApp, también podés pedírselo directamente a ese negocio. Para los datos de Instagram y Facebook, seguí los pasos de <Link href="/legal/borrado">Borrado de datos</Link>.</p>
      <p className="muted" style={{ fontSize: 14 }}>El titular de los datos personales tiene la facultad de ejercer el derecho de acceso a los mismos en forma gratuita a intervalos no inferiores a seis meses, salvo que se acredite un interés legítimo al efecto conforme lo establecido en el artículo 14, inciso 3 de la Ley N° 25.326. La Agencia de Acceso a la Información Pública, en su carácter de Órgano de Control de la Ley N° 25.326, tiene la atribución de atender las denuncias y reclamos que interpongan quienes resulten afectados en sus derechos por incumplimiento de las normas vigentes en materia de protección de datos personales.</p>

      <h2 id="menores">14. Menores de edad</h2>
      <p>Para crear una cuenta de negocio en HakkiraApp hay que ser mayor de 18 años. No buscamos recolectar datos de menores; si un negocio o cliente nos avisa que lo hicimos, los borramos.</p>

      <h2 id="cambios">15. Cambios en esta política</h2>
      <p>Si cambiamos esta política de forma importante, te avisamos por email o dentro de la app antes de que rija. La fecha de la última actualización figura arriba.</p>
    </LegalShell>
  );
}
