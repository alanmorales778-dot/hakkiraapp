'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { encodeCart, MAX_LINES, MAX_QTY } from '@/lib/cart';
import { createDraftOrder } from '../actions';

const fmt = (n) => '$ ' + Math.round(n).toLocaleString('es-AR');

// Pedido cargado por el dueño: uno o varios productos. Vacío («Cargar a mano») o con lo que se leyó de un chat.
export default function OrderDraftForm({ products, biz, draft = null, doneTo = '/app/pedidos/chat' }) {
  const router = useRouter();
  const [lines, setLines] = useState(draft?.lines?.length ? draft.lines : [{ p: draft ? '' : products[0]?.id || '', q: 1, o: {} }]);
  const f = draft?.fields || {};
  const [mode, setMode] = useState(f.fulfillment || 'retiro');
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const byId = new Map(products.map((p) => [p.id, p]));
  const patch = (i, v) => setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...v } : l)));

  const unit = (l) => {
    const p = byId.get(l.p);
    return p ? p.price + (p.options || []).reduce((s, g, gi) => s + (Number(g.choices[l.o[gi]]?.delta) || 0), 0) : 0;
  };
  const items = lines.reduce((s, l) => s + unit(l) * l.q, 0);
  const fee = mode === 'envio' && biz.deliveryFee && !(biz.freeFrom && items >= biz.freeFrom) ? biz.deliveryFee : 0;
  const total = items + fee;

  function submit(e) {
    e.preventDefault();
    setError('');
    const fd = new FormData(e.currentTarget);
    fd.set('carrito', encodeCart(lines.filter((l) => l.p)));
    start(async () => {
      const r = await createDraftOrder(fd).catch(() => ({ error: 'No se pudo guardar. Revisá tu conexión y probá de nuevo.' }));
      if (r?.error) { setError(r.error); return; }
      router.push(`${doneTo}?listo=${r.id}`);
    });
  }

  return (
    <form onSubmit={submit}>
      <div className="draft-lines">
        {lines.map((l, i) => {
          const p = byId.get(l.p);
          return (
            <div className="draft-line" key={i}>
              <div className="draft-row">
                <div className="field" style={{ flex: 1, minWidth: 0 }}>
                  <label htmlFor={`dl-${i}`}>{biz.item.charAt(0).toUpperCase() + biz.item.slice(1)}</label>
                  <select id={`dl-${i}`} required value={l.p} onChange={(e) => patch(i, { p: e.target.value, o: {} })}>
                    <option value="" disabled>Elegí…</option>
                    {products.map((x) => <option key={x.id} value={x.id}>{x.name} ({fmt(x.price)})</option>)}
                  </select>
                </div>
                <div className="field" style={{ width: 84 }}>
                  <label htmlFor={`dq-${i}`}>Cantidad</label>
                  <input id={`dq-${i}`} type="number" min="1" max={MAX_QTY} inputMode="numeric" required value={l.q} onChange={(e) => patch(i, { q: e.target.value === '' ? '' : Math.min(MAX_QTY, Number(e.target.value)) })} />
                </div>
                {lines.length > 1 && <button type="button" className="btn ghost small" aria-label={`Sacar ${p?.name || 'renglón'}`} onClick={() => setLines((ls) => ls.filter((_, k) => k !== i))}>✕</button>}
              </div>
              {(p?.options || []).map((g, gi) => (
                <div className="field" key={`${l.p}-${gi}`}>
                  <label htmlFor={`do-${i}-${gi}`}>{g.name}{g.required ? '' : ' (opcional)'}</label>
                  <select id={`do-${i}-${gi}`} required={g.required} value={l.o[gi] ?? ''} onChange={(e) => { const o = { ...l.o }; if (e.target.value === '') delete o[gi]; else o[gi] = Number(e.target.value); patch(i, { o }); }}>
                    <option value="">{g.required ? 'Elegí una opción' : 'Sin elegir'}</option>
                    {g.choices.map((c, ci) => <option key={ci} value={ci}>{c.label}{Number(c.delta) ? ` (+${fmt(c.delta)})` : ''}</option>)}
                  </select>
                </div>
              ))}
            </div>
          );
        })}
        {biz.several && lines.length < MAX_LINES && <button type="button" className="btn secondary small" onClick={() => setLines((ls) => [...ls, { p: '', q: 1, o: {} }])}>+ Sumar otro</button>}
      </div>
      <div className="grid grid-3" style={{ gap: 10, marginTop: 16 }}>
        <div className="field"><label htmlFor="d-date">Fecha</label><input id="d-date" name="date" type="date" required defaultValue={draft ? f.date : biz.tomorrow} /></div>
        {biz.slots.length > 0 && (
          <div className="field">
            <label htmlFor="d-slot">Horario</label>
            <select id="d-slot" name="slot" required defaultValue={draft ? f.slot : biz.slots[0]}>
              {draft && <option value="" disabled>Elegí el horario</option>}
              {biz.slots.map((s) => <option key={s}>{s}</option>)}
            </select>
          </div>
        )}
        <div className="field"><label htmlFor="d-name">Nombre del cliente</label><input id="d-name" name="customer_name" required defaultValue={f.customer_name || ''} /></div>
        <div className="field"><label htmlFor="d-phone">Teléfono</label><input id="d-phone" name="customer_phone" inputMode="tel" defaultValue={f.customer_phone || ''} /><div className="hint">Con el teléfono le mandás la seña con un toque.</div></div>
        <div className="field">
          <label htmlFor="d-ful">Entrega</label>
          <select id="d-ful" name="fulfillment" value={mode} onChange={(e) => setMode(e.target.value)}><option value="retiro">{biz.retiro}</option>{biz.delivery && <option value="envio">{biz.envio}</option>}</select>
        </div>
        {mode === 'envio' && <div className="field"><label htmlFor="d-addr">Dirección</label><input id="d-addr" name="address" required defaultValue={f.address || ''} /></div>}
        <div className="field"><label htmlFor="d-n1">{biz.note1.label}</label><input id="d-n1" name="dedication" placeholder={biz.note1.ph} defaultValue={f.dedication || ''} /></div>
        <div className="field"><label htmlFor="d-n2">{biz.note2.label}</label><input id="d-n2" name="allergies" placeholder={biz.note2.ph} defaultValue={f.allergies || ''} /></div>
        <div className="field"><label htmlFor="d-notes">Notas</label><input id="d-notes" name="notes" defaultValue={f.notes || ''} /></div>
      </div>
      <div className="summary" style={{ margin: '4px 0 12px' }}>
        Total: <strong>{fmt(total)}</strong>{fee > 0 && ` (con ${fmt(fee)} de envío)`}{biz.deposit > 0 && <> · Seña: <strong>{fmt((total * biz.deposit) / 100)}</strong></>}
      </div>
      <div className="row" style={{ marginBottom: 12 }}>
        <label className="inline-label"><input type="checkbox" name="deposit_paid" /> La seña ya está cobrada</label>
        <label className="inline-label"><input type="checkbox" name="force" /> Cargar aunque no haya cupo, stock o anticipación</label>
      </div>
      {error && <div className="alert bad" role="alert">{error}</div>}
      <button className="btn" disabled={pending}>{pending ? 'Guardando…' : `Guardar ${biz.order}`}</button>
    </form>
  );
}
