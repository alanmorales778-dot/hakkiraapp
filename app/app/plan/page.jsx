import CopyLink from '../copy-link';
import PlanChooser from './plan-chooser';
import { appUrl } from '@/lib/env';
import { requireBakery } from '@/lib/session';
import { subscribe } from '../actions';
import { Flash } from '../ui';
import { PRICES, ASSISTANT_LIMITS, moduleAccess } from '@/lib/modules';
import { money, dateTimeLabel } from '@/lib/format';
import { createAdmin } from '@/lib/supabase';
import { getPreapproval } from '@/lib/mp';
import { applyPreapproval } from '@/lib/billing';

export default async function Plan({ searchParams }) {
  const sp = await searchParams;
  let { bakery, sub, access } = await requireBakery();

  // Al volver de Mercado Pago, sincronizar el estado sin esperar el webhook
  if (sub?.mp_preapproval_id && sub.status !== 'active' && process.env.MP_PLATFORM_ACCESS_TOKEN) {
    try {
      const pre = await getPreapproval(process.env.MP_PLATFORM_ACCESS_TOKEN, sub.mp_preapproval_id);
      const updated = await applyPreapproval(createAdmin(), pre);
      if (updated) {
        sub = updated;
        access = moduleAccess(sub, bakery);
      }
    } catch {}
  }

  return (
    <>
      <h1>Tu plan</h1>
      <Flash sp={sp} />
      <div className="card">
        {access.trial && <p>Estás en la <strong>prueba gratis</strong> con todos los módulos hasta el {dateTimeLabel(access.trialEnds)}.</p>}
        {access.active && (
          <p>
            Suscripción <span className="badge ok">activa</span>: {[sub.has_base !== false && 'Base', sub.has_base !== false && sub.has_costs && 'Costos y producción', sub.has_base !== false && sub.has_recurring && 'Pedidos recurrentes', sub.has_base !== false && sub.has_whatsapp && 'Bot de WhatsApp', sub.has_marketing && 'Marketing IA', sub.has_assistant && 'Asistente IA'].filter(Boolean).join(' + ')} · {money(sub.amount)} por mes.
            Para cambiar o cancelar, gestionala desde tu cuenta de Mercado Pago (Suscripciones).
          </p>
        )}
        {!access.trial && !access.active && <p><span className="badge bad">Sin plan activo</span> Tu catálogo y el bot no toman pedidos nuevos hasta que actives un plan.</p>}
      </div>

      {!access.active && (
        <>
          <h2 style={{ marginTop: 8 }}>Elegí tu plan</h2>
          <p className="muted" style={{ marginTop: -4 }}>Marcá lo que querés usar y el total se arma solo en «Tu plan». Precios finales en pesos.</p>
          <PlanChooser
            action={subscribe}
            prices={PRICES}
            assistantConversations={ASSISTANT_LIMITS.conversations}
            initial={{
              pack: access.agentsOnly ? 'agentes' : 'completo',
              on: { costs: true, recurring: false, whatsapp: false, marketing: !!access.marketingOnly, asistente: !!access.assistantOnly },
            }}
          />
        </>
      )}

      {bakery.referral_code && (
        <div className="card">
          <h2>Recomendá HakkiraApp y ganá meses gratis</h2>
          <p className="muted">Por cada negocio que se suma con tu link: vos ganás <strong>30 días gratis</strong> (o un mes de descuento si ya pagás) y él empieza con <strong>14 días extra</strong> de prueba.</p>
          <div className="row" style={{ gap: 8, alignItems: 'center' }}>
            <code className="mono" style={{ wordBreak: 'break-all' }}>{`${appUrl()}/registro?ref=${bakery.referral_code}`}</code>
            <CopyLink value={`${appUrl()}/registro?ref=${bakery.referral_code}`} label="Copiar mi link" />
          </div>
        </div>
      )}
    </>
  );
}
