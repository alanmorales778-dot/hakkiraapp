import CopyLink from '../copy-link';
import PlanChooser from './plan-chooser';
import { appUrl } from '@/lib/env';
import { requireBakery } from '@/lib/session';
import { subscribe } from '../actions';
import { Flash } from '../ui';
import { ASSISTANT_LIMITS, MODULES, moduleAccess, offersFor, planNames } from '@/lib/modules';
import { getCatalog } from '@/lib/plan-catalog';
import { money, dateTimeLabel } from '@/lib/format';
import { createAdmin } from '@/lib/supabase';
import { getPreapproval } from '@/lib/mp';
import { applyPreapproval } from '@/lib/billing';

export default async function Plan({ searchParams }) {
  const sp = await searchParams;
  let { bakery, sub, access, user } = await requireBakery();
  const catalog = await getCatalog();

  // Al volver de Mercado Pago, sincronizar el estado sin esperar el webhook
  // (la que empezó a pagar y, si no está activa, la vigente)
  const toSync = [sub?.mp_preapproval_pending, sub?.status !== 'active' && sub?.mp_preapproval_id].filter(Boolean);
  if (toSync.length && process.env.MP_PLATFORM_ACCESS_TOKEN) {
    for (const id of [...new Set(toSync)]) {
      try {
        const pre = await getPreapproval(process.env.MP_PLATFORM_ACCESS_TOKEN, id);
        if (String(pre?.external_reference || '').split('|')[0] !== bakery.id) continue;
        const updated = await applyPreapproval(createAdmin(), pre);
        if (updated) {
          sub = updated;
          access = moduleAccess(sub, bakery, catalog);
        }
      } catch {}
    }
  }

  const offers = offersFor(sub, catalog);
  const freeNames = MODULES.filter((m) => offers[m.key].free && access.show[m.key] && (!m.needsBase || access.base)).map((m) => m.label);
  const allInTrial = MODULES.every((m) => access.show[m.key]);
  const canSubscribe = MODULES.some((m) => offers[m.key].offered && (!m.needsBase || offers.base.offered || offers.base.free));

  return (
    <>
      <h1>Tu plan</h1>
      <Flash sp={sp} />
      <div className="card">
        {access.trial && <p>Estás en la <strong>prueba gratis</strong> {allInTrial ? 'con todos los módulos' : 'con los módulos disponibles en tu cuenta'} hasta el {dateTimeLabel(access.trialEnds)}.</p>}
        {access.active && (
          <p>
            Suscripción <span className="badge ok">activa</span>: {planNames(sub).join(' + ')} · {sub.billing_period === 'anual' ? `${money(sub.amount)} por año` : `${money(sub.amount)} por mes`}.
            Para cambiar o cancelar, gestionala desde tu cuenta de Mercado Pago (Suscripciones).
          </p>
        )}
        {freeNames.length > 0 && access.status !== 'suspended' && <p><span className="badge ok">Sin cargo</span> Tenés incluido: {freeNames.join(' + ')}.</p>}
        {!access.trial && !access.active && !access.base && !access.agentsOnly && <p><span className="badge bad">Sin plan activo</span> Tu catálogo y el bot no toman pedidos nuevos hasta que actives un plan.</p>}
      </div>

      {!access.active && canSubscribe && (
        <>
          <h2 style={{ marginTop: 8 }}>Elegí tu plan</h2>
          <p className="muted" style={{ marginTop: -4 }}>Marcá lo que querés usar y el total se arma solo en «Tu plan». Precios finales en pesos.</p>
          <PlanChooser
            action={subscribe}
            email={user.email || ''}
            offers={offers}
            assistantConversations={ASSISTANT_LIMITS.conversations}
            initial={{
              pack: access.agentsOnly ? 'agentes' : 'completo',
              on: { costs: true, recurring: false, whatsapp: false, marketing: !!access.marketingOnly, asistente: !!access.assistantOnly, radar: access.radar && !access.base },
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
