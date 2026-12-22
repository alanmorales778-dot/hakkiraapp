import Link from 'next/link';
import { cartDates, minDaysFor } from '@/lib/orders';
import { resolveSelection, optionsSummary } from '@/lib/options';
import { encodeCart, MAX_QTY } from '@/lib/cart';
import { rubroOf } from '@/lib/rubros';
import { money, dateLabel, todayAR, addDays } from '@/lib/format';
import DateSlotPicker from './date-slot-picker';
import { FormMemory, PhotoField } from './order-helpers';
import { Trap, Captcha, DeliveryFields } from './fields';
import { CartSync, EmptyCart } from './cart';
import { placeCart } from './actions';

// «Tu pedido»: varios productos, una fecha, una entrega y una sola seña.
export default async function CartCheckout({ admin, bakery, slug, lines, left, sp, couponCount, photo }) {
  const t = rubroOf(bakery);
  const rows = lines.map((l) => {
    let options = [];
    let problem = null;
    try { options = resolveSelection(l.product.options, l.o); } catch (e) { problem = e.message; }
    const unit = Number(l.product.price) + options.reduce((s, o) => s + (Number(o.delta) || 0), 0);
    return { ...l, options, unit, amount: unit * l.q, problem };
  });
  // Stock: el mismo producto puede estar dos veces con distintas opciones.
  for (const r of rows) {
    const have = left(r.product);
    const need = rows.filter((x) => x.p === r.p).reduce((n, x) => n + x.q, 0);
    if (!r.problem && have !== null && need > have) r.problem = have === 0 ? 'Está agotado: sacalo para seguir.' : `Solo quedan ${have}.`;
  }
  const code = encodeCart(rows);
  const prices = Object.fromEntries(rows.map((r) => [encodeCart([{ ...r, q: 1 }]), r.unit]));
  const url = (list) => (list.length ? `/c/${slug}?carrito=${encodeURIComponent(encodeCart(list))}` : null);
  const withQty = (i, q) => url(rows.map((r, k) => (k === i ? { ...r, q } : r)));
  const total = rows.reduce((s, r) => s + r.amount, 0);
  const blocked = rows.some((r) => r.problem);
  const dates = blocked ? [] : await cartDates(admin, bakery, rows.map((r) => ({ product: r.product, quantity: r.q })));
  const minDays = Math.max(...rows.map((r) => minDaysFor(bakery, r.product)));
  const pct = Number(bakery.deposit_percent) || 0;
  const mp = !!bakery.mp_access_token_enc;
  return (
    <div className="cart-page">
      <CartSync slug={slug} code={code} prices={prices} />
      <Link href={`/c/${slug}`} className="back-link">← Seguir eligiendo</Link>
      <div className="card" style={{ marginTop: 12 }}>
        <div className="row between"><h2 style={{ margin: 0 }}>Tu pedido</h2><EmptyCart slug={slug} /></div>
        {sp.error && <div className="alert bad" role="alert">{String(sp.error).slice(0, 300)}</div>}
        <ul className="cart-lines">
          {rows.map((r, i) => (
            <li key={`${r.p}-${i}`}>
              <div className="cart-l-main">
                <strong>{r.product.name}</strong>
                {r.options.length > 0 && <small className="muted">{optionsSummary(r.options)}</small>}
                {r.problem && <small style={{ color: 'var(--bad)' }}>{r.problem}</small>}
                <span className="cart-qty">
                  {r.q > 1
                    ? <Link className="btn secondary small" replace scroll={false} href={withQty(i, r.q - 1)} aria-label={`Uno menos de ${r.product.name}`}>−</Link>
                    : <Link className="btn secondary small" replace scroll={false} href={url(rows.filter((_, k) => k !== i)) || `/c/${slug}?vaciar=1`} aria-label={`Sacar ${r.product.name}`}>✕</Link>}
                  <b className="num">{r.q}</b>
                  {r.q < MAX_QTY && <Link className="btn secondary small" replace scroll={false} href={withQty(i, r.q + 1)} aria-label={`Uno más de ${r.product.name}`}>+</Link>}
                </span>
              </div>
              <span className="num">{money(r.amount)}</span>
            </li>
          ))}
        </ul>
        {blocked ? null : dates.length === 0 ? (
          <div className="alert warn">No hay un día con lugar para todo junto. Probá con menos cantidad{bakery.whatsapp_contact ? ' o escribinos por WhatsApp y vemos' : ''}.</div>
        ) : (
          <form action={placeCart}>
            <input type="hidden" name="slug" value={slug} />
            <input type="hidden" name="carrito" value={code} />
            <Trap />
            <Captcha />
            <FormMemory storageKey={`af-carrito-${slug}`} restore={!!sp.error} />
            <div className="ostep">
              <h3 className="ostep-t"><span>1</span>{t.link.when}</h3>
              <DateSlotPicker
                dates={dates.map((d) => {
                  const [wd, dm] = dateLabel(d.date).split(' ');
                  return { ...d, left: null, wd: d.date === todayAR() ? 'Hoy' : d.date === addDays(todayAR(), 1) ? 'Mañana' : wd, dm, dn: dm.split('/')[0] };
                })}
                allSlots={bakery.slots || []}
                perSlot={!!bakery.slot_capacity}
                title="Día"
                note={minDays > 0 ? `se pide con ${minDays === 1 ? '1 día' : `${minDays} días`} de anticipación` : 'solo ves días con lugar'}
              />
              <DeliveryFields bakery={bakery} noSlots part="where" />
            </div>
            <div className="ostep">
              <h3 className="ostep-t"><span>2</span>Tus datos</h3>
              <DeliveryFields bakery={bakery} noSlots part="who" />
              <div className="field"><label>{t.note1.label} (opcional)</label><input name="dedication" maxLength={200} placeholder={t.note1.ph} /></div>
              <div className="field"><label>{t.note2.label} (opcional)</label><input name="allergies" placeholder={t.note2.ph} /></div>
              <details className="more-fold">
                <summary>Agregar más detalles (opcional)</summary>
                {t.link.occasion && <div className="field"><label>¿Para qué ocasión?</label><input name="occasion" placeholder="Ej: cumple de Sofi, aniversario" /></div>}
                {photo && <div className="field"><label>{t.photoLabel || 'Foto de referencia'}</label><PhotoField /></div>}
                <div className="field"><label>Otras aclaraciones</label><input name="notes" /></div>
                {couponCount > 0 && <div className="field"><label>Cupón de descuento</label><input name="coupon_code" maxLength={20} autoCapitalize="characters" style={{ textTransform: 'uppercase' }} /></div>}
              </details>
            </div>
            <div className="summary" style={{ marginBottom: 12 }}>
              Total: <strong>{money(total)}</strong>{pct > 0 && <> · Seña: {pct}% del total, una sola vez</>}
              {bakery.delivery_enabled && Number(bakery.delivery_fee) > 0 && <div className="muted" style={{ fontSize: 13 }}>{t.envio}: {money(bakery.delivery_fee)} por todo el pedido{Number(bakery.free_delivery_from) > 0 ? ` (gratis desde ${money(bakery.free_delivery_from)})` : ''}.</div>}
              {pct > 0 && mp && <div className="muted" style={{ fontSize: 13 }}>Vas a pagar la seña con Mercado Pago. Tenés {bakery.hold_minutes} minutos; si no, el cupo se libera.</div>}
            </div>
            {bakery.policy_text && <div className="policy"><strong>Antes de confirmar</strong><p>{bakery.policy_text}</p></div>}
            <div className="order-submit">
              <button className="btn block large">{pct > 0 && mp ? 'Confirmar y pagar seña' : t.link.submit}<span className="os-price num">{money(total)}</span></button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
