import ManualProduct from './manual-product';
import { rubroOf } from '@/lib/rubros';
import Link from 'next/link';
import { requireBakery } from '@/lib/session';
import { changeOrderStatus, createManualOrder, markBalance, updateOrder, undoOrder } from '../actions';
import { canUndo } from '@/lib/lifecycle';
import { createAdmin } from '@/lib/supabase';
import { balanceDue, reminderLink, orderStatusUrl } from '@/lib/balance';
import { waMeLink } from '@/lib/customers';
import { optionsSummary } from '@/lib/options';
import { normName } from '@/lib/format';
import { loadRecipeItems } from '@/lib/recipes';
import { ingredientDemand, orderIngredients } from '@/lib/production';
import { Flash, StatusBadge } from '../ui';
import ConfirmButton from '../confirm-button';
import { money, dateLabel, dateTimeLabel, todayAR, addDays } from '@/lib/format';

const FILTERS = [
  ['activos', 'Activos'],
  ['pendiente_sena', 'Esperando seña'],
  ['confirmado', 'Confirmados'],
  ['entregado', 'Entregados'],
  ['cancelado,vencido', 'Cancelados'],
];
const CHANNEL = { whatsapp: 'WhatsApp', manual: 'Cargado a mano', suscripcion: 'Recurrente', web: 'Tu link', asistente: 'Asistente IA' };

function Action({ id, status, label, cls = 'secondary', confirm, back, extra = {} }) {
  return (
    <form action={changeOrderStatus}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value={status} />
      {Object.entries(extra).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {back && <input type="hidden" name="back" value={back} />}
      {confirm ? <ConfirmButton className={`btn small ${cls}`} message={confirm}>{label}</ConfirmButton> : <button className={`btn small ${cls}`}>{label}</button>}
    </form>
  );
}

// Qué insumos lleva este pedido (según la receta, la cantidad, las opciones y la merma).
function OrderIngredients({ list, T }) {
  if (!list || !list.length) return null;
  const total = list.reduce((t, x) => t + (x.cost || 0), 0);
  return (
    <details className="fold">
      <summary className="btn secondary small">{T.insumos} ({list.length})</summary>
      <div className="fold-body">
        <ul className="order-ings">
          {list.map((x) => (
            <li key={x.key}>
              <span>{x.name}{!x.known && <span className="muted"> (no está en tu lista)</span>}</span>
              <span className="amt"><strong>{x.needed}</strong>{x.cost != null && <span className="muted">{money(x.cost)}</span>}</span>
            </li>
          ))}
        </ul>
        {total > 0 && <p className="muted" style={{ fontSize: 13, margin: '8px 0 0' }}>Costo de {T.insumos.toLowerCase()}: <strong>{money(total)}</strong>. <Link href="/app/insumos#para-pedidos">Ver todo lo de la semana</Link></p>}
      </div>
    </details>
  );
}

function EditOrder({ o, bakery, T, open, back }) {
  return (
    <details className="fold" open={open}>
      <summary className="btn secondary small">Editar</summary>
      <form action={updateOrder} className="fold-body fold-wide">
        <input type="hidden" name="id" value={o.id} />
        <input type="hidden" name="back" value={back} />
        <div className="grid grid-3" style={{ gap: 10 }}>
          <div className="field"><label>Fecha</label><input type="date" name="date" defaultValue={o.date} required /></div>
          <div className="field">
            <label>Horario</label>
            <select name="slot" defaultValue={o.slot || ''}>
              <option value="">Sin horario</option>
              {[...new Set([...(bakery.slots || []), ...(o.slot ? [o.slot] : [])])].map((s) => <option key={s}>{s}</option>)}
            </select>
          </div>
          {T.link.mode === 'visita' ? (
            <>
              <input type="hidden" name="quantity" value={o.quantity} />
              <div className="field"><label>Precio final del trabajo</label><input name="final_total" inputMode="decimal" defaultValue={Number(o.total) || ''} placeholder="Ej: 85000" /><div className="hint">Lo que le cobrás en total, después de presupuestar.</div></div>
              <div className="field" style={{ gridColumn: '1 / -1' }}><label>Presupuesto detallado (opcional)</label><textarea name="quote_text" rows={3} defaultValue={(o.quote_lines || []).map((l) => `${l.label}: ${l.amount}`).join('\n')} placeholder={'Mano de obra: 50000\nMateriales: 23000'} /><div className="hint">Una línea por concepto. Si lo completás, el precio final es la suma y tu cliente lo ve y lo acepta desde su link.</div></div>
              <div className="field"><label>Materiales que gastaste</label><input name="material_cost" inputMode="decimal" defaultValue={o.material_cost ?? ''} placeholder="Ej: 23000" /><div className="hint">Para saber cuánto te quedó de este trabajo.</div></div>
            </>
          ) : (
            <div className="field"><label>Cantidad</label><input type="number" name="quantity" min="1" max="999" defaultValue={o.quantity} required /></div>
          )}
          <div className="field"><label>Cliente</label><input name="customer_name" defaultValue={o.customer_name} required /></div>
          <div className="field"><label>Teléfono</label><input name="customer_phone" defaultValue={o.customer_phone || ''} inputMode="tel" /></div>
          <div className="field">
            <label>Entrega</label>
            <select name="fulfillment" defaultValue={o.fulfillment}>
              <option value="retiro">{T.retiro}</option>
              {(bakery.delivery_enabled || o.fulfillment === 'envio') && <option value="envio">{T.envio}</option>}
            </select>
          </div>
          <div className="field"><label>Dirección (si es {T.envio.toLowerCase()})</label><input name="address" defaultValue={o.address || ''} /></div>
          <div className="field"><label>{T.note1.label}</label><input name="dedication" defaultValue={o.dedication || ''} placeholder={T.note1.ph} /></div>
          <div className="field"><label>{T.note2.label}</label><input name="allergies" defaultValue={o.allergies || ''} placeholder={T.note2.ph} /></div>
        </div>
        <div className="field"><label>Notas</label><input name="notes" defaultValue={o.notes || ''} /></div>
        {T.link.mode !== 'visita' && <p className="muted" style={{ fontSize: 13, margin: '0 0 10px' }}>
          Precio por unidad: {money(o.unit_price ?? Number(o.total) / Math.max(1, o.quantity))}. Si cambiás la cantidad, el total se recalcula{o.paid_at ? ' (la seña ya cobrada no cambia)' : ''}.
        </p>}
        <button className="btn small">Guardar cambios</button>
      </form>
      <div className="fold-actions">
        <span className="muted" style={{ fontSize: 13 }}>¿El cliente ya no lo quiere?</span>
        {o.paid_at && Number(o.deposit_amount) > 0 ? (
          <>
            <Action id={o.id} status="cancelado" label="Cancelar y devolví la seña" cls="danger" back={back} extra={{ refunded: '1' }} confirm={`¿Cancelar ${T.order === 'turno' ? 'el turno' : T.order === 'reserva' ? 'la reserva' : 'el ' + T.order} de ${o.customer_name} y anotar que le devolviste la seña de ${money(o.deposit_amount)}? No se cuenta como cobrado. Se libera el cupo.`} />
            <Action id={o.id} status="cancelado" label="Cancelar (la seña queda)" cls="danger" back={back} extra={{ kept: '1' }} confirm={`¿Cancelar ${T.order === 'turno' ? 'el turno' : T.order === 'reserva' ? 'la reserva' : 'el ' + T.order} de ${o.customer_name}? La seña de ${money(o.deposit_amount)} queda cobrada (según tus condiciones). Se libera el cupo.`} />
          </>
        ) : (
          <Action id={o.id} status="cancelado" label={`Cancelar ${T.order}`} cls="danger" back={back} confirm={`¿Cancelar ${T.order === 'turno' ? 'el turno' : T.order === 'reserva' ? 'la reserva' : 'el ' + T.order} de ${o.customer_name} (${o.quantity} × ${o.product_name}, ${dateLabel(o.date)})? Se libera el cupo.`} />
        )}
      </div>
    </details>
  );
}

// Mensaje «ya está listo» (no aplica a turnos ni reservas, que se hacen en el momento).
// Oficios: mandar el presupuesto por WhatsApp con el link del trabajo.
function quoteLink(bakery, o) {
  if (!o.customer_phone || !(Number(o.total) > 0)) return null;
  const name = String(o.customer_name || '').split(' ')[0];
  const lines = (o.quote_lines || []).map((l) => `• ${l.label}: $${Math.round(Number(l.amount)).toLocaleString('es-AR')}`).join('\n');
  const text = `¡Hola ${name}! Te paso el presupuesto de ${bakery.name}: ${o.product_name}${o.dedication ? ` (${o.dedication})` : ''}.${lines ? `\n${lines}\n` : ' '}Total: $${Math.round(Number(o.total)).toLocaleString('es-AR')}.${o.quote_lines?.length ? ` Lo podés ver y aceptar acá: ${orderStatusUrl(bakery, o)}` : ' ¿Te parece bien? Si me confirmás, coordinamos el día.'}`;
  return waMeLink(o.customer_phone, text);
}

function readyLink(bakery, T, o) {
  if (['belleza', 'eventos', 'oficios'].includes(T.key) || !o.customer_phone) return null;
  const name = String(o.customer_name || '').split(' ')[0];
  const due = balanceDue(o);
  const where = o.fulfillment === 'envio'
    ? 'Te lo llevamos a tu domicilio.'
    : `Podés pasar a retirarlo${bakery.pickup_address ? ` por ${bakery.pickup_address}` : ''}${o.slot ? ` (${o.slot})` : ''}.`;
  const text = `¡Hola ${name}! Tu pedido de ${o.quantity} × ${o.product_name} ya está listo. ${where}${due > 0 ? ` Saldo a pagar: $${Math.round(due).toLocaleString('es-AR')}.` : ''} ¡Gracias! ${bakery.name}`;
  return waMeLink(o.customer_phone, text);
}

export default async function Pedidos({ searchParams }) {
  const sp = await searchParams;
  const { supabase, bakery, access } = await requireBakery();
  const T = rubroOf(bakery);
  const filter = FILTERS.some(([k]) => k === sp.f) ? sp.f : 'activos';
  const search = typeof sp.q === 'string' ? sp.q.trim().slice(0, 60) : '';
  let q = supabase.from('orders').select('*').eq('bakery_id', bakery.id);
  if (filter === 'activos') q = q.in('status', ['pendiente_sena', 'confirmado']).gte('date', addDays(todayAR(), -7)).order('date').order('slot');
  else q = q.in('status', filter.split(',')).order('date', { ascending: false });
  const recentCut = new Date(Date.now() - 10 * 60000).toISOString();
  const [{ data: rawOrders0 }, { data: products }, { data: justChanged }] = await Promise.all([
    q.limit(300),
    supabase.from('products').select('id,name,price,options').eq('bakery_id', bakery.id).not('sheet_row', 'is', null).order('sheet_row'),
    // Recién entregados o cancelados: siguen a la vista unos minutos para poder tocar «Deshacer».
    filter === 'activos'
      ? supabase.from('orders').select('*').eq('bakery_id', bakery.id).in('status', ['entregado', 'cancelado']).gte('status_changed_at', recentCut).limit(20)
      : Promise.resolve({ data: [] }),
  ]);
  const rawOrders = [...(rawOrders0 || []), ...(justChanged || []).filter((o) => !(rawOrders0 || []).some((x) => x.id === o.id))];
  // Comprobantes de transferencia: el depósito es privado, se ven con un link firmado que vence en 1 hora.
  const receipts = new Map();
  const withReceipt = rawOrders.filter((o) => o.receipt_path);
  if (withReceipt.length) {
    const { data: signed } = await createAdmin().storage.from('comprobantes').createSignedUrls(withReceipt.map((o) => o.receipt_path), 3600);
    (signed || []).forEach((x, i) => { if (x?.signedUrl) receipts.set(withReceipt[i].id, x.signedUrl); });
  }
  // Insumos de cada pedido activo (solo si hay receta cargada).
  let demand = null;
  const active = rawOrders.filter((o) => ['pendiente_sena', 'confirmado'].includes(o.status));
  if (access.costs && active.length) {
    const productIds = [...new Set(active.map((o) => o.product_id).filter(Boolean))];
    if (productIds.length) {
      const [items, { data: ingredients }] = await Promise.all([
        loadRecipeItems(supabase, productIds),
        supabase.from('ingredients').select('*').eq('bakery_id', bakery.id),
      ]);
      if (items?.length) demand = ingredientDemand(active, items, ingredients || []);
    }
  }
  const needle = normName(search);
  const digits = search.replace(/\D/g, '');
  const orders = (rawOrders || []).filter((o) => !needle
    || normName(`${o.customer_name} ${o.product_name}`).includes(needle)
    || (digits.length >= 3 && String(o.customer_phone || '').replace(/\D/g, '').includes(digits)));
  const self = `/app/pedidos?${new URLSearchParams({ ...(filter !== 'activos' ? { f: filter } : {}), ...(search ? { q: search } : {}) })}`;
  const today = todayAR();
  const showNew = !!sp.nuevo;

  return (
    <>
      <Flash sp={sp} />
      <div className="page-head">
        <h1>{T.orders}</h1>
        {!showNew && <Link href="/app/pedidos?nuevo=1#nuevo" className="btn small hide-mobile">+ Cargar {T.order}</Link>}
      </div>

      {showNew && (
      <details className="card fold" id="nuevo" open>
        <summary><h2>Cargar {T.order} a mano</h2></summary>
        <p className="muted" style={{ marginTop: 8 }}>Para lo que te llega por teléfono, Instagram o en persona. Ocupa cupo y stock igual que lo que entra por tu link.</p>
        {!products || products.length === 0 ? (
          <p>Primero cargá tus productos en <Link href="/app/productos">Productos</Link>.</p>
        ) : (
          <form action={createManualOrder}>
            <div className="grid grid-3" style={{ gap: 10 }}>
              <ManualProduct products={products.map((p) => ({ id: p.id, name: p.name, price: p.price, options: p.options || [] }))} />
              <div className="field"><label>Cantidad</label><input name="quantity" type="number" min="1" defaultValue="1" required /></div>
              <div className="field"><label>Fecha</label><input name="date" type="date" required defaultValue={addDays(todayAR(), 1)} /></div>
              <div className="field">
                <label>Horario</label>
                <select name="slot">{(bakery.slots || []).map((s) => <option key={s}>{s}</option>)}</select>
              </div>
              <div className="field"><label>Nombre del cliente</label><input name="customer_name" required /></div>
              <div className="field"><label>Teléfono</label><input name="customer_phone" inputMode="tel" /></div>
              <div className="field">
                <label>Entrega</label>
                <select name="fulfillment"><option value="retiro">{T.retiro}</option>{bakery.delivery_enabled && <option value="envio">{T.envio}</option>}</select>
              </div>
              <div className="field"><label>Dirección (si es {T.envio.toLowerCase()})</label><input name="address" /></div>
              <div className="field"><label>{T.note1.label}</label><input name="dedication" placeholder={T.note1.ph} /></div>
              <div className="field"><label>{T.note2.label}</label><input name="allergies" placeholder={T.note2.ph} /></div>
              <div className="field"><label>Notas</label><input name="notes" /></div>
            </div>
            <div className="row" style={{ marginBottom: 12 }}>
              <label className="inline-label"><input type="checkbox" name="deposit_paid" /> La seña ya está cobrada</label>
              <label className="inline-label"><input type="checkbox" name="force" /> Cargar aunque no haya cupo o stock</label>
            </div>
            <button className="btn">Guardar {T.order}</button>
          </form>
        )}
      </details>
      )}

      <div className="filters" role="navigation" aria-label="Filtrar">
        {FILTERS.map(([k, label]) => (
          <Link key={k} href={`/app/pedidos?${new URLSearchParams({ ...(k !== 'activos' ? { f: k } : {}), ...(search ? { q: search } : {}) })}`} className={`chip ${filter === k ? 'on' : ''}`} aria-current={filter === k ? 'page' : undefined}>{label}</Link>
        ))}
      </div>
      <form method="get" className="row" style={{ marginBottom: 12, gap: 8, flexWrap: 'nowrap' }}>
        {filter !== 'activos' && <input type="hidden" name="f" value={filter} />}
        <input type="search" name="q" defaultValue={search} placeholder="Cliente, teléfono o producto" aria-label="Buscar" />
        <button className="btn secondary">Buscar</button>
      </form>

      <div className="card">
        {orders.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>{search ? `Nada coincide con «${search}».` : `No hay ${T.orders.toLowerCase()} en esta vista.`}</p>
        ) : (
          <ul className="items">
            {orders.map((o) => {
              const due = balanceDue(o);
              const link = o.customer_phone ? reminderLink(bakery, o) : null;
              const editable = ['pendiente_sena', 'confirmado'].includes(o.status);
              const extra = [optionsSummary(o.options), o.dedication && `${T.note1.label}: «${o.dedication}»`, o.notes].filter(Boolean);
              return (
                <li key={o.id} id={`p-${o.id}`} className={`item ${sp.editar === o.id ? 'highlight' : ''}`}>
                  <div className="item-head">
                    <div>
                      <div className="item-title">{o.quantity > 1 ? `${o.quantity} × ` : ''}{o.product_name}</div>
                      <div className="item-who"><strong>{o.customer_name}</strong>{o.customer_phone && <span className="muted"> · {o.customer_phone}</span>}</div>
                      <div className="item-sub item-when">{dateLabel(o.date)}{o.slot ? ` · ${o.slot}` : ''}</div>
                    </div>
                    <StatusBadge status={o.status} />
                  </div>
                  <div className="item-meta">
                    <span>{o.fulfillment === 'envio' ? `${T.envio}: ${o.address}` : T.retiro}</span>
                    <span>Total {money(o.total)}</span>
                    <span>Seña {money(o.deposit_amount)} {o.paid_at ? '✓' : 'sin cobrar'}</span>
                    {o.status !== 'pendiente_sena' && (due > 0 ? <span style={{ color: 'var(--warn)' }}>Saldo {money(due)}</span> : <span style={{ color: 'var(--ok)' }}>Pagado ✓</span>)}
                    {o.status === 'pendiente_sena' && o.expires_at && <span>Vence {dateTimeLabel(o.expires_at)}</span>}
                  </div>
                  {extra.length > 0 && <div className="item-sub">{extra.join(' · ')}</div>}
                  {(o.customer_reply || o.discount > 0 || o.delivery_fee > 0 || o.receipt_path || o.quote_accepted_at) && (
                    <div className="item-meta">
                      {o.customer_reply === 'voy' && <span className="badge ok">Confirmó que {T.link.mode === 'turno' ? 'viene' : 'va'} ✓</span>}
                      {o.customer_reply === 'no_puedo' && <span className="badge bad">Avisó que no puede</span>}
                      {o.discount > 0 && <span>Descuento {money(o.discount)}{o.coupon_code ? ` (${o.coupon_code})` : ''}</span>}
                      {o.delivery_fee > 0 && <span>Envío {money(o.delivery_fee)}</span>}
                      {o.quote_accepted_at && <span className="badge ok">Presupuesto aceptado</span>}
                      {o.receipt_path && (
                        <span className={`badge ${o.receipt_check?.ok ? 'ok' : 'warn'}`}>
                          Comprobante {o.receipt_check?.ok ? (o.status === 'pendiente_sena' || o.status === 'vencido' ? 'coincide: fijate que haya entrado y tocá «Seña cobrada»' : 'coincidía ✓') : 'para revisar'}
                          {receipts.get(o.id) && <> · <a href={receipts.get(o.id)} target="_blank" rel="noreferrer">ver</a></>}
                        </span>
                      )}
                    </div>
                  )}
                  {o.receipt_path && !o.receipt_check?.ok && o.receipt_check?.reason && <div className="item-sub">⚠ {o.receipt_check.reason}</div>}
                  {(o.allergies || o.reference_photo_url) && (
                    <div className="item-meta">
                      {o.allergies && <span className="badge bad">⚠ {o.allergies}</span>}
                      {o.reference_photo_url && <a href={o.reference_photo_url} target="_blank" rel="noreferrer">Ver foto de referencia</a>}
                    </div>
                  )}
                  <div className="item-sub">{CHANNEL[o.channel] || o.channel} · {dateTimeLabel(o.created_at)}{o.occasion ? ` · ${o.occasion}` : ''}</div>
                  <div className="item-actions">
                    {o.status === 'pendiente_sena' && <Action id={o.id} status="confirmado" label={T.link.mode === 'visita' && !(Number(o.deposit_amount) > 0) ? 'Confirmar' : 'Seña cobrada'} cls="" back={self} />}
                    {o.status === 'confirmado' && <Action id={o.id} status="entregado" label={T.link.mode === 'visita' ? 'Terminado' : T.key === 'belleza' ? 'Atendido' : 'Entregado'} cls="" back={self} />}
                    {o.status === 'confirmado' && o.date <= today && <Action id={o.id} status="cancelado" label={T.link.mode === 'turno' ? 'No vino' : T.link.mode === 'visita' ? 'No estaba' : 'No lo retiró'} back={self} extra={{ no_show: '1' }} confirm={`¿Marcar que ${o.customer_name} ${T.link.mode === 'turno' ? 'no vino' : T.link.mode === 'visita' ? 'no estaba en la visita' : 'no lo retiró'}?${o.paid_at && Number(o.deposit_amount) > 0 ? ` La seña de ${money(o.deposit_amount)} queda cobrada.` : ''} Se cancela y queda anotado en su ficha.`} />}
                    {T.link.mode === 'visita' && ['pendiente_sena', 'confirmado'].includes(o.status) && quoteLink(bakery, o) && <a className="btn secondary small" href={quoteLink(bakery, o)} target="_blank" rel="noreferrer">Mandar presupuesto</a>}
                    {o.status === 'vencido' && <Action id={o.id} status="confirmado" label="Confirmar igual" back={self} />}
                    {['confirmado', 'entregado'].includes(o.status) && due > 0 && (
                      <form action={markBalance}>
                        <input type="hidden" name="id" value={o.id} />
                        <input type="hidden" name="back" value={self} />
                        <button className="btn secondary small">Saldo cobrado</button>
                      </form>
                    )}
                    {o.status === 'confirmado' && readyLink(bakery, T, o) && <a className="btn secondary small" href={readyLink(bakery, T, o)} target="_blank" rel="noreferrer">Avisar que está listo</a>}
                    {(o.status === 'entregado' || (o.status === 'confirmado' && !readyLink(bakery, T, o))) && link && <a className="btn secondary small" href={link} target="_blank" rel="noreferrer">{due > 0 ? 'Cobrar por WhatsApp' : 'WhatsApp'}</a>}
                    {canUndo(o) && (
                      <form action={undoOrder}>
                        <input type="hidden" name="id" value={o.id} />
                        <input type="hidden" name="back" value={self} />
                        <button className="btn secondary small">Deshacer</button>
                      </form>
                    )}
                    {editable && demand && <OrderIngredients list={orderIngredients(demand, o.id)} T={T} />}
                    {editable && <EditOrder o={o} bakery={bakery} T={T} open={sp.editar === o.id} back={self} />}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}
