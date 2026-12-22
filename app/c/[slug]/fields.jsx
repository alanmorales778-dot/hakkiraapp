// Campos que comparten el pedido de un producto y el carrito.
import { rubroOf } from '@/lib/rubros';
import { turnstileSiteKey } from '@/lib/antispam';
import { FulfillmentFields } from './order-helpers';

export const Trap = () => <input type="text" name="website" tabIndex={-1} autoComplete="off" style={{ position: 'absolute', left: '-9999px' }} aria-hidden="true" />;
// Captcha de Cloudflare Turnstile (solo si está configurado). «interaction-only»: no se ve salvo que haga falta.
// Cloudflare agrega solo el campo cf-turnstile-response al formulario.
export const Captcha = () => {
  const key = turnstileSiteKey();
  if (!key) return null;
  return (
    <>
      <script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer />
      <div className="cf-turnstile" data-sitekey={key} data-appearance="interaction-only" data-language="es" style={{ margin: '8px 0' }} />
    </>
  );
};

export function DeliveryFields({ bakery, noSlots = false, part = 'all' }) {
  return (
    <>
      {!noSlots && (bakery.slots || []).length > 0 && (
        <fieldset className="field" style={{ border: 0, padding: 0, margin: '0 0 14px' }}>
          <legend style={{ fontWeight: 600, fontSize: 13, color: 'var(--ink-2)', marginBottom: 6, padding: 0 }}>Horario</legend>
          <div className="dates">
            {bakery.slots.map((s, i) => (
              <label key={s} className="date-opt" style={{ margin: 0 }}>
                <input type="radio" name="slot" value={s} defaultChecked={i === 0} />
                <span style={{ minWidth: 120, padding: '12px 14px', fontWeight: 600, fontSize: 15 }}>{s}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {part !== 'who' && <FulfillmentFields
        retiroLabel={`${rubroOf(bakery).retiro}${bakery.pickup_address ? ` · ${bakery.pickup_address}` : ''}`}
        envioLabel={rubroOf(bakery).envio}
        deliveryEnabled={!!bakery.delivery_enabled}
        noPickupAddress={!bakery.pickup_address}
        preferEnvio={rubroOf(bakery).link.mode === 'visita'}
        noRetiro={rubroOf(bakery).link.mode === 'visita' && !bakery.pickup_address}
        label={rubroOf(bakery).link.mode === 'visita' ? 'Dónde' : 'Entrega'}
      />}
      {part !== 'where' && (
        <div className="two-fields">
          <div className="field"><label>Tu nombre</label><input name="customer_name" required autoComplete="name" /></div>
          <div className="field"><label>Tu WhatsApp</label><input name="customer_phone" required inputMode="tel" autoComplete="tel" placeholder="11 5555-5555" /></div>
          <div className="field" style={{ gridColumn: '1 / -1' }}><label>Tu email <span style={{ fontWeight: 400, opacity: 0.7 }}>(opcional, para recibir la confirmación)</span></label><input name="customer_email" type="email" inputMode="email" autoComplete="email" maxLength={160} placeholder="nombre@gmail.com" /></div>
        </div>
      )}
    </>
  );
}
