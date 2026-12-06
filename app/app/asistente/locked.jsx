import Link from 'next/link';
import { offersFor, ASSISTANT_LIMITS } from '@/lib/modules';
import { getCatalog } from '@/lib/plan-catalog';
import { getContext } from '@/lib/session';
import { money } from '@/lib/format';
import { Unavailable } from '../ui';

// Lo que ve quien todavía no tiene el módulo: qué hace y cómo activarlo (solo o sumado al plan).
export default async function AssistantLocked() {
  const { sub } = await getContext();
  const offer = offersFor(sub, await getCatalog()).asistente;
  if (!offer.offered) return <Unavailable />;
  return (
    <div className="card">
      <h2>Tu asistente que atiende las 24 h</h2>
      <p>Un chat en tu catálogo que contesta a tus clientes cuando vos no podés, con tus productos, precios y lugares libres reales.</p>
      <ul>
        <li>Responde precios, fechas con lugar, envíos, seña y condiciones al instante.</li>
        <li>Toma el pedido en la charla: producto, fecha, entrega y datos; el cliente confirma y paga la seña.</li>
        <li>Entiende notas de voz y recuerda a los clientes que vuelven.</li>
        <li>Aprende de tus chats viejos de WhatsApp y de lo que le respondés: si no sabe algo, te avisa y la próxima vez contesta solo.</li>
        <li>Si el cliente necesita una persona, te avisa y le pide su WhatsApp.</li>
      </ul>
      <p className="muted">Incluye {ASSISTANT_LIMITS.conversations} conversaciones por mes. Lo podés contratar solo, sin el resto de HakkiraApp, por {money(offer.price)} por mes, o sumarlo a tu plan.</p>
      <Link className="btn" href="/app/plan">Activar Asistente IA</Link>
    </div>
  );
}
