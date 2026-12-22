import Link from 'next/link';
import { requireBakery } from '@/lib/session';
import { createAdmin } from '@/lib/supabase';
import { rubroOf } from '@/lib/rubros';
import { draftBiz } from '@/lib/chat-order';
import { wholeOrder, linesOf } from '@/lib/groups';
import { orderStatusUrl, balanceDue } from '@/lib/balance';
import { waMeLink } from '@/lib/customers';
import { optionsSummary } from '@/lib/options';
import { money, dateLabel } from '@/lib/format';
import CopyLink from '../../copy-link';
import ChatIntake from './chat-intake';

export const maxDuration = 60;

// Mensaje para responderle al cliente apenas se carga el pedido, con el link donde paga la seña.
function replyText(bakery, o) {
  const first = String(o.customer_name).split(' ')[0];
  const what = linesOf(o).map((l) => `• ${l.quantity} × ${l.product_name}${l.options?.length ? ` (${optionsSummary(l.options)})` : ''}`).join('\n');
  const seña = o.status === 'pendiente_sena' && Number(o.deposit_amount) > 0;
  const where = o.fulfillment === 'envio' ? `Te lo llevamos a ${o.address}` : `Retirás en ${bakery.pickup_address || 'nuestro local'}`;
  return `¡Hola ${first}! Ya anoté tu pedido:\n${what}\n\n${dateLabel(o.date)}${o.slot ? ` · ${o.slot}` : ''}\n${where}\nTotal: ${money(o.total)}\n\n${seña
    ? `Para reservarlo, la seña es de ${money(o.deposit_amount)}. Acá tenés cómo pagarla y el detalle: ${orderStatusUrl(bakery, o)}`
    : `${balanceDue(o) > 0 ? `Saldo a pagar: ${money(balanceDue(o))}. ` : ''}Acá tenés el detalle: ${orderStatusUrl(bakery, o)}`}\n\n¡Gracias!`;
}

export default async function PasarChat({ searchParams }) {
  const sp = await searchParams;
  const { supabase, bakery, access } = await requireBakery();
  const T = rubroOf(bakery);

  if (sp.listo && /^[0-9a-f-]{36}$/i.test(sp.listo)) {
    const { data: own } = await supabase.from('orders').select('*').eq('id', sp.listo).eq('bakery_id', bakery.id).maybeSingle();
    const o = own ? await wholeOrder(createAdmin(), own) : null;
    if (o) {
      const text = replyText(bakery, o);
      const wa = o.customer_phone ? waMeLink(o.customer_phone, text) : `https://wa.me/?text=${encodeURIComponent(text)}`;
      return (
        <div style={{ maxWidth: 620 }}>
          <h1>Listo, quedó cargado</h1>
          <div className="card">
            <p style={{ marginTop: 0 }}><strong>{o.customer_name}</strong> · {dateLabel(o.date)}{o.slot ? ` · ${o.slot}` : ''} · {money(o.total)}</p>
            <h2>Respondele</h2>
            <div className="summary" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', marginBottom: 12 }}>{text}</div>
            <div className="row">
              <a className="btn" href={wa || `https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">Mandar por WhatsApp</a>
              <CopyLink value={text} label="Copiar mensaje" />
            </div>
          </div>
          <div className="row"><Link className="btn secondary" href="/app/pedidos/chat">Pasar otro chat</Link><Link className="btn secondary" href={`/app/pedidos#p-${o.id}`}>Ver mis {T.orders.toLowerCase()}</Link></div>
        </div>
      );
    }
  }

  const { data: products } = await supabase.from('products').select('id,name,price,options').eq('bakery_id', bakery.id).not('sheet_row', 'is', null).order('sheet_row');
  return (
    <div style={{ maxWidth: 760 }}>
      <Link href="/app/pedidos" className="back-link">← {T.orders}</Link>
      <h1 style={{ marginTop: 8 }}>Pasar un chat</h1>
      <p className="muted">¿Te lo pidieron por WhatsApp o Instagram? Pasá la captura, el audio o el texto: armamos el {T.order} y te dejamos la respuesta lista con la seña.</p>
      {!access.base ? (
        <div className="card"><p style={{ margin: 0 }}>Para cargar {T.orders.toLowerCase()} necesitás un plan activo. <Link href="/app/plan">Ver planes</Link></p></div>
      ) : !products?.length ? (
        <div className="card"><p style={{ margin: 0 }}>Primero cargá tus {T.items.toLowerCase()} en <Link href="/app/productos">{T.items}</Link>.</p></div>
      ) : (
        <ChatIntake products={products.map((p) => ({ id: p.id, name: p.name, price: Number(p.price), options: p.options || [] }))} biz={draftBiz(bakery, T)} />
      )}
      <p className="muted" style={{ fontSize: 13 }}>En Android, con HakkiraApp instalada, podés hacerlo desde WhatsApp: tocá la foto o el audio → Compartir → HakkiraApp. En iPhone, sacá la captura y elegila acá.</p>
    </div>
  );
}
