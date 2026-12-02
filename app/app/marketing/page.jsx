import Link from 'next/link';
import { requireBakery } from '@/lib/session';
import { hasAI } from '@/lib/ai';
import { hasInstagram } from '@/lib/instagram';
import { Flash } from '../ui';
import Submit from './submit';
import { createWeekPlan, createDateCampaign, createPilotPiece } from './actions';
import { createAdmin } from '@/lib/supabase';
import { attribution, pilotSuggestion, nextCampaignDate, rubroDates } from '@/lib/marketing-growth';
import { loadBrain } from '@/lib/marketing-brain';
import MarketingLocked from './locked';
import { KINDS, STATUS, usage } from '@/lib/marketing';
import { MARKETING_LIMITS } from '@/lib/modules';
import { dateLabel, money, todayAR } from '@/lib/format';

export const maxDuration = 60;

const FILTERS = ['para_aprobar', 'aprobada', 'publicada', 'rechazada'];

export default async function Marketing({ searchParams }) {
  const sp = await searchParams;
  const { supabase, bakery, access } = await requireBakery();
  if (!access.marketing) {
    return (
      <>
        <div className="page-head"><div><h1>Marketing IA</h1><p>Tu agente de marketing para redes sociales.</p></div></div>
        <Flash sp={sp} />
        <MarketingLocked />
      </>
    );
  }

  const ver = FILTERS.includes(sp.ver) ? sp.ver : 'para_aprobar';
  const [{ data: items }, { data: counts }, { data: brand }, { count: productCount }, u] = await Promise.all([
    supabase.from('marketing_items').select('id,kind,title,status,scheduled_for,created_at,content,product_id,source,auto_publish,publish_at,external_url').eq('bakery_id', bakery.id).eq('status', ver)
      .order(ver === 'para_aprobar' || ver === 'aprobada' ? 'scheduled_for' : 'updated_at', { ascending: ver === 'para_aprobar' || ver === 'aprobada', nullsFirst: false }).limit(60),
    supabase.from('marketing_items').select('status').eq('bakery_id', bakery.id).in('status', ['para_aprobar', 'aprobada']).limit(500),
    supabase.from('marketing_brand').select('bakery_id').eq('bakery_id', bakery.id).maybeSingle(),
    supabase.from('products').select('id', { count: 'exact', head: true }).eq('bakery_id', bakery.id).not('sheet_row', 'is', null),
    usage(supabase, bakery.id),
  ]);
  const n = (s) => (counts || []).filter((c) => c.status === s).length;
  const rubro = bakery.business_type || 'otro';
  const next = rubroDates(rubro, todayAR(), 30);
  // Resultados del mes: pedidos que entraron por el link de una publicación.
  const monthStart = `${todayAR().slice(0, 8)}01T03:00:00Z`;
  const [attr, pilot, brain, { data: toRate }] = await Promise.all([
    attribution(supabase, bakery.id, { since: monthStart }),
    pilotSuggestion(createAdmin(), bakery).catch(() => null),
    loadBrain(supabase, bakery),
    supabase.from('marketing_items').select('id,title').eq('bakery_id', bakery.id).eq('status', 'publicada').is('rating', null)
      .lt('published_at', new Date(Date.now() - 2 * 86400000).toISOString()).gte('published_at', new Date(Date.now() - 30 * 86400000).toISOString())
      .order('published_at', { ascending: false }).limit(3),
  ]);
  const learnedCount = (brain?.rules?.length || 0) + (brain?.insights?.length || 0);
  const topIds = Object.entries(attr.byItem).sort((a, b) => b[1].sales - a[1].sales).slice(0, 3).map(([id]) => id);
  const { data: topItems } = topIds.length ? await supabase.from('marketing_items').select('id,title,kind,clicks').in('id', topIds) : { data: [] };
  const campaign = nextCampaignDate(rubro);
  const { count: campaignDone } = campaign ? await supabase.from('marketing_items').select('id', { count: 'exact', head: true })
    .eq('bakery_id', bakery.id).eq('source', 'fecha').eq('request', `Campaña: ${campaign[1]} (${campaign[0]})`) : { count: 0 };
  const daysTo = campaign ? Math.round((Date.parse(campaign[0]) - Date.parse(todayAR())) / 86400000) : 0;
  const ai = hasAI();
  const igReady = hasInstagram();

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Marketing IA</h1>
          <p>Tu agente arma las publicaciones con los datos de tu negocio. Nada se publica sin tu OK.</p>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <Link className="btn secondary" href="/app/marketing/aprendizaje">🧠 Lo que aprendió</Link>
          <Link className="btn secondary" href="/app/marketing/marca">Perfil de marca</Link>
          <Link className="btn secondary" href="/app/marketing/redes">Redes</Link>
          <Link className="btn secondary" href="/app/marketing/vender">Vendé este producto</Link>
          <Link className="btn" href="/app/marketing/crear">+ Crear publicación</Link>
        </div>
      </div>
      <Flash sp={sp} />

      {!ai && <div className="alert warn">La IA todavía no está configurada en el servidor: el agente no puede crear contenido.</div>}
      {!brand && <div className="alert info"><strong>Primer paso:</strong> contale al agente cómo habla tu marca. <Link href="/app/marketing/marca">Completar perfil de marca (2 minutos) →</Link></div>}
      {!productCount && <div className="alert info">Cargá tus {access.marketingOnly ? 'productos o servicios' : 'productos'} con precio y foto: el agente los usa para escribir. <Link href="/app/productos?nuevo=1">Cargar →</Link></div>}

      <div className="card">
        <h2 style={{ marginTop: 0 }}>Lo que te dejaron tus publicaciones este mes</h2>
        {attr.total.orders ? (
          <>
            <div className="kpis">
              <div className="card kpi"><span className="l">Pedidos desde tus links</span><span className="v">{attr.total.orders}</span></div>
              <div className="card kpi"><span className="l">Ventas</span><span className="v">{money(attr.total.sales)}</span></div>
              <div className="card kpi"><span className="l">Ganancia</span><span className="v">{attr.total.profitKnown ? money(attr.total.profit) : '—'}</span></div>
            </div>
            <ul className="items" style={{ marginTop: 8 }}>
              {(topItems || []).sort((a, b) => attr.byItem[b.id].sales - attr.byItem[a.id].sales).map((t) => (
                <li key={t.id} className="item"><div className="item-head"><Link href={`/app/marketing/pieza/${t.id}`} className="item-title" style={{ textDecoration: 'none' }}>{t.title}</Link>
                  <span className="muted">{attr.byItem[t.id].orders} {attr.byItem[t.id].orders === 1 ? 'pedido' : 'pedidos'} · {money(attr.byItem[t.id].sales)}{attr.byItem[t.id].profitKnown ? ` · te dejó ${money(attr.byItem[t.id].profit)}` : ''}</span></div></li>
              ))}
            </ul>
            {!attr.total.profitKnown && <p className="hint">Para ver la ganancia completa, cargá el costo de tus productos.</p>}
          </>
        ) : (
          <p className="muted" style={{ marginBottom: 0 }}>Cada publicación tiene su propio link (lo ves al abrirla). Usalo en historias, Facebook, WhatsApp o en tu bio: acá vas a ver cuántos pedidos y cuánta plata te trajo cada una.</p>
        )}
      </div>

      {ai && pilot && (
        <div className="card" style={{ borderLeft: '4px solid var(--brand)' }}>
          <h2 style={{ marginTop: 0 }}>Sugerencia de hoy</h2>
          {pilot.full ? (
            <p className="muted" style={{ marginBottom: 0 }}>Tu semana ya está llena 🎉 No hace falta empujar ventas: aprovechá para mostrar el detrás de escena.</p>
          ) : (
            <>
              <p style={{ marginTop: 0 }}>{pilot.reason}</p>
              {!pilot.capacityKnown && <p className="hint">Cargá tus cupos en Ajustes y la sugerencia va a apuntar a los días que tenés libres.</p>}
              <form action={createPilotPiece}>
                <Submit pending="Armando la publicación… (hasta 30 segundos)">{pilot.days.length ? 'Armar la historia para llenar esos lugares' : `Armar una publicación de ${pilot.product.name}`}</Submit>
              </form>
            </>
          )}
        </div>
      )}

      {(learnedCount > 0 || (toRate || []).length > 0) && (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <h2 style={{ margin: 0 }}>🧠 Tu marketing va aprendiendo</h2>
              <p className="muted" style={{ margin: '4px 0 0' }}>
                {learnedCount > 0 ? `Ya usa ${brain.rules?.length || 0} ${brain.rules?.length === 1 ? 'regla' : 'reglas'} y ${brain.insights?.length || 0} ${brain.insights?.length === 1 ? 'hallazgo' : 'hallazgos'} al crear cada publicación.` : 'Contale cómo les fue a tus publicaciones y empieza a aprender.'}
                {brain?.insights?.[0] ? ` ${brain.insights[0].text}` : ''}
              </p>
            </div>
            <Link className="btn secondary" href="/app/marketing/aprendizaje">Ver qué aprendió</Link>
          </div>
          {(toRate || []).length > 0 && (
            <p style={{ marginBottom: 0 }}>¿Cómo les fue? {toRate.map((t, i) => <span key={t.id}>{i ? ' · ' : ''}<Link href={`/app/marketing/pieza/${t.id}#resultado`}>{t.title}</Link></span>)}</p>
          )}
        </div>
      )}

      {ai && campaign && (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <h2 style={{ margin: 0 }}>Se viene: {campaign[1]}</h2>
              <p className="muted" style={{ margin: '4px 0 0' }}>{dateLabel(campaign[0])} · faltan {daysTo} días. {campaignDone ? 'La campaña ya está armada: buscala en «Para aprobar».' : 'Te armamos 3 publicaciones (carrusel, posteo e historia) repartidas antes de la fecha.'}</p>
            </div>
            {!campaignDone && (
              <form action={createDateCampaign}>
                <input type="hidden" name="date" value={campaign[0]} />
                <input type="hidden" name="name" value={campaign[1]} />
                <Submit pending="Armando la campaña… (hasta 50 segundos)">Armar la campaña</Submit>
              </form>
            )}
          </div>
          {next.length > 1 && <p className="hint" style={{ marginBottom: 0 }}>Después: {next.filter(([d]) => d !== campaign[0]).slice(0, 4).map(([d, nm]) => `${nm} (${dateLabel(d)})`).join(' · ')}</p>}
        </div>
      )}

      {access.base && (
        <div className="alert info">¿Clientes que hace mucho no compran o fechas que se repiten? <Link href="/app/clientes#ocasiones">Ver en Clientes →</Link></div>
      )}

      <div className="kpis">
        <div className="card kpi"><span className="l">Para aprobar</span><span className="v">{n('para_aprobar')}</span></div>
        <div className="card kpi"><span className="l">Aprobadas sin publicar</span><span className="v">{n('aprobada')}</span></div>
        <div className="card kpi"><span className="l">Publicaciones este mes</span><span className="v">{u.pieces} <small style={{ display: 'inline' }}>de {MARKETING_LIMITS.pieces}</small></span></div>
        <div className="card kpi"><span className="l">Kits de venta este mes</span><span className="v">{u.kits} <small style={{ display: 'inline' }}>de {MARKETING_LIMITS.kits}</small></span></div>
      </div>

      <div className="card">
        <div className="between" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <h2 style={{ margin: 0 }}>Plan de la semana</h2>
            <p className="muted" style={{ margin: '4px 0 0' }}>5 publicaciones para los próximos 7 días (al menos 2 reels), pensadas para tus productos que más dejan{next.length ? ` y para ${next[0][1]} (${dateLabel(next[0][0])})` : ''}.</p>
          </div>
          <form action={createWeekPlan}>
            <Submit pending="Armando el plan… (hasta 40 segundos)">Armar el plan de la semana</Submit>
          </form>
        </div>
      </div>

      <div className="filters" role="navigation" aria-label="Filtrar">
        {FILTERS.map((f) => (
          <Link key={f} href={`/app/marketing?ver=${f}`} className={`chip ${ver === f ? 'on' : ''}`}>{STATUS[f]}{f === 'para_aprobar' && n(f) ? ` (${n(f)})` : ''}</Link>
        ))}
      </div>

      <div className="card">
        {(items || []).length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            {ver === 'para_aprobar' ? 'No hay publicaciones esperando tu aprobación. Armá el plan de la semana o creá una publicación.' : `No hay publicaciones ${STATUS[ver].toLowerCase()}s.`}
          </p>
        ) : (
          <ul className="items">
            {items.map((it) => {
              const alerts = (it.content?.alertas || []).length;
              const hook = it.content?.ganchos?.[0] || it.content?.texto || '';
              return (
                <li key={it.id} className="item">
                  <div className="item-head">
                    <div>
                      <Link href={`/app/marketing/pieza/${it.id}`} className="item-title" style={{ textDecoration: 'none' }}>{it.title}</Link>
                      <div className="item-sub">{String(hook).slice(0, 140)}{String(hook).length > 140 ? '…' : ''}</div>
                    </div>
                    <span className="badge">{KINDS[it.kind]?.label || it.kind}</span>
                  </div>
                  <div className="item-meta">
                    {it.scheduled_for && <span>Para el {dateLabel(it.scheduled_for)}</span>}
                    {it.source === 'plan' && <span>Plan de la semana</span>}
                    {it.source === 'kit' && <span>Campaña de producto</span>}
                    {it.source === 'fecha' && <span>Fecha especial</span>}
                    {it.source === 'piloto' && <span>Sugerencia del día</span>}
                    {it.source === 'resena' && <span>Reseña de cliente</span>}
                    {it.status === 'aprobada' && it.auto_publish && <span className="badge ok">Se publica sola en Instagram</span>}
                    {it.external_url && <a href={it.external_url} target="_blank" rel="noreferrer">Ver en Instagram ↗</a>}
                    {alerts > 0 && <span className="badge warn">{alerts === 1 ? '1 cosa para revisar' : `${alerts} cosas para revisar`}</span>}
                    <Link href={`/app/marketing/pieza/${it.id}`}>{ver === 'para_aprobar' ? 'Revisar y aprobar →' : 'Ver →'}</Link>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="card">
        <h2>Cómo publicar</h2>
        <p className="muted" style={{ marginBottom: 0 }}>
          {igReady
            ? <>Conectá Instagram en <Link href="/app/marketing/redes">Redes</Link> y los posteos de foto que apruebes se publican solos el día y hora que elijas. Reels, historias y carruseles se suben a mano: copiás el texto, descargás la imagen y seguís el guion.</>
            : 'Por ahora la publicación es manual: aprobás la publicación, copiás el texto, descargás la imagen y la subís desde tu celular a Instagram, Facebook o TikTok. Próximamente vas a poder conectar tus redes para que se publique sola, siempre después de tu aprobación.'}
        </p>
      </div>
    </>
  );
}
