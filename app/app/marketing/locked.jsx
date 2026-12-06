import Link from 'next/link';
import { offersFor } from '@/lib/modules';
import { getCatalog } from '@/lib/plan-catalog';
import { getContext } from '@/lib/session';
import { money } from '@/lib/format';
import { Unavailable } from '../ui';

// Lo que ve quien todavía no tiene el módulo: qué hace y cómo activarlo (solo o sumado al plan).
export default async function MarketingLocked() {
  const { sub } = await getContext();
  const offer = offersFor(sub, await getCatalog()).marketing;
  if (!offer.offered) return <Unavailable />;
  return (
    <div className="card">
      <h2>Tu agente de marketing</h2>
      <p>Crea tus publicaciones, guiones de reels y kits de venta con los datos reales de tu negocio. Vos aprobás todo antes de publicar.</p>
      <ul>
        <li>Plan de la semana con 5 publicaciones listas para aprobar.</li>
        <li>Guiones de reels con 3 ganchos para los primeros segundos.</li>
        <li>«Vendé este producto»: speech, mensajes de WhatsApp, respuestas a objeciones y campaña de 9 días.</li>
      </ul>
      <p className="muted">Lo podés contratar solo, sin el resto de HakkiraApp, por {money(offer.price)} por mes, o sumarlo a tu plan.</p>
      <Link className="btn" href="/app/plan">Activar Marketing IA</Link>
    </div>
  );
}
