import Link from 'next/link';
import { requireBakery } from '@/lib/session';
import { hasAI } from '@/lib/ai';
import { Flash, Unavailable } from '../../ui';
import Submit from '../../marketing/submit';
import { money, whenLabel, dateLabel } from '@/lib/format';
import { offersFor } from '@/lib/modules';
import { getCatalog } from '@/lib/plan-catalog';
import { RADAR_LIMITS, RADAR_EVERY_DAYS, SECTIONS, loadRadarSettings, zoneOf, manualRunsThisWeek, chatUsage, hasMeli } from '@/lib/radar';
import { enableRadar, saveRadarSettings, toggleRadar, runRadarNow, radarFeedback, askRadarAction, clearRadarChat } from './actions';

export const maxDuration = 120;
export const metadata = { title: 'Radar de oportunidades' };

// «vie 4/12» en hora de Argentina.
const dayAR = (iso) => dateLabel(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso)));

const PLAZO = { 'esta semana': 'Esta semana', 'este mes': 'Este mes', temporada: 'Temporada' };
const ACTION_LABEL = { guardar: 'Guardada', hecho: 'Hecha', descartar: 'Descartada' };
const SUGGESTED = [
  '¿Qué me conviene vender para las fiestas?',
  '¿Dónde consigo más barato lo que más compro?',
  '¿Qué está de moda en Instagram para mi rubro?',
  '¿Qué producto nuevo podría sumar con lo que ya tengo?',
];

function SettingsFields({ s, bakery }) {
  return (
    <>
      <div className="field"><label>¿Qué te interesa vender o probar?</label><textarea name="focus" rows={2} maxLength={400} defaultValue={s.focus || ''} placeholder="Ej: productos para regalar en fiestas, algo salado, servicios a domicilio…" /></div>
      <div className="grid grid-2">
        <div className="field"><label>¿Dónde vendés y comprás?</label><input name="zone" maxLength={120} defaultValue={s.zone || ''} placeholder={zoneOf(bakery, {}) !== 'Argentina' ? zoneOf(bakery, {}) : 'Ej: Quilmes, zona sur del GBA'} /></div>
        <div className="field"><label>Proveedores o mayoristas para comparar</label><input name="suppliers" maxLength={300} defaultValue={s.suppliers || ''} placeholder="Ej: Diarco, Maxiconsumo, la distribuidora de Avellaneda" /></div>
      </div>
      <div className="field"><label>Lo que no querés que te recomiende</label><input name="avoid" maxLength={300} defaultValue={s.avoid || ''} placeholder="Ej: nada con fondant, nada vegano, nada importado" /></div>
    </>
  );
}

function FeedbackButtons({ report, it, section, done }) {
  const Btn = ({ action, label, cls = 'btn secondary small' }) => (
    <form action={radarFeedback}>
      <input type="hidden" name="report_id" value={report.id} />
      <input type="hidden" name="item_id" value={it.id} />
      <input type="hidden" name="section" value={section} />
      <input type="hidden" name="title" value={it.title} />
      <input type="hidden" name="action" value={action} />
      <button className={cls}>{label}</button>
    </form>
  );
  if (done) {
    return (
      <div className="row" style={{ gap: 8, alignItems: 'center' }}>
        <span className={`badge ${done === 'descartar' ? '' : 'ok'}`}>{ACTION_LABEL[done]}</span>
        <Btn action="deshacer" label="Deshacer" cls="btn ghost small" />
      </div>
    );
  }
  return (
    <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
      <Btn action="guardar" label="Me sirve" />
      <Btn action="hecho" label="Ya lo hice" />
      <Btn action="descartar" label="No me interesa" cls="btn ghost small" />
    </div>
  );
}

const linkOut = (url, label = 'Ver dónde lo vio ↗') => (url ? <a href={url} target="_blank" rel="noreferrer noopener" className="muted" style={{ fontSize: 13 }}>{label}</a> : null);

export default async function Radar({ searchParams }) {
  const sp = await searchParams;
  const { supabase, bakery, sub, access } = await requireBakery();

  if (!access.radar) {
    const offer = offersFor(sub, await getCatalog()).radar;
    if (!offer.offered) return (<><h1>Radar de oportunidades</h1><Unavailable /></>);
    return (
      <>
        <div className="page-head"><div><h1>Radar de oportunidades</h1><p>Un servicio del Asistente IA que investiga el mercado por vos.</p></div></div>
        <Flash sp={sp} />
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Que la IA te diga qué vender y dónde comprar más barato</h2>
          <ul className="muted">
            <li>Cada semana mira tendencias, Mercado Libre y lo que se habla en Instagram y TikTok para tu rubro.</li>
            <li>Te recomienda productos o servicios para sumar, con precio sugerido según tus márgenes.</li>
            <li>Encuentra ofertas de la mercadería que comprás y te dice cuánto ahorrás contra lo que pagás hoy.</li>
            <li>Le podés preguntar lo que quieras: «¿qué vendo para Navidad?».</li>
          </ul>
          <p><strong>{money(offer.price)}/mes</strong>, aparte o junto con el Asistente IA. Sin comisión.</p>
          <Link className="btn" href="/app/plan">Sumarlo a mi plan</Link>
        </div>
      </>
    );
  }

  const settings = await loadRadarSettings(supabase, bakery.id);
  const [{ data: reports }, { data: messages }, manualUsed, chat] = await Promise.all([
    supabase.from('radar_reports').select('*').eq('bakery_id', bakery.id).eq('status', 'ok').order('created_at', { ascending: false }).limit(6),
    supabase.from('radar_messages').select('id,role,text,sources,created_at').eq('bakery_id', bakery.id).order('created_at', { ascending: false }).limit(30),
    manualRunsThisWeek(supabase, bakery.id),
    chatUsage(supabase, bakery.id),
  ]);
  const verId = String(sp.informe || '');
  const report = (reports || []).find((r) => r.id === verId) || reports?.[0] || null;
  const { data: fb } = report ? await supabase.from('radar_feedback').select('item_id,action').eq('report_id', report.id) : { data: [] };
  const done = new Map((fb || []).map((f) => [f.item_id, f.action]));
  const { data: saved } = await supabase.from('radar_feedback').select('title,section,action,created_at').eq('bakery_id', bakery.id).in('action', ['guardar']).order('created_at', { ascending: false }).limit(8);
  const items = report?.items || {};
  const next = settings.last_run_at ? new Date(new Date(settings.last_run_at).getTime() + RADAR_EVERY_DAYS * 86400e3) : null;
  const chatLeft = Math.max(0, Math.min(RADAR_LIMITS.chatPerDay - chat.day, RADAR_LIMITS.chatPerMonth - chat.month));

  // Primera vez: explicar y prender.
  if (!settings.enabled && !reports?.length) {
    return (
      <>
        <div className="page-head"><div><h1>Radar de oportunidades</h1><p>Investiga el mercado y las redes por vos, y te dice qué vender y dónde comprar más barato.</p></div></div>
        <Flash sp={sp} />
        {!hasAI() && <div className="alert warn">La IA todavía no está configurada en el servidor.</div>}
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Cómo funciona</h2>
          <ol className="muted" style={{ paddingLeft: 18 }}>
            <li>Una vez por semana busca en la web, en Mercado Libre y en lo que se habla en Instagram y TikTok.</li>
            <li>Lo cruza con lo que vendés, tus márgenes, tus insumos y tu lista de compras.</li>
            <li>Te avisa con recomendaciones concretas: qué sumar, a qué precio, dónde hay ofertas de lo que comprás y qué publicar.</li>
            <li>Nunca compra ni publica solo: vos decidís. Cada dato trae el link de dónde lo sacó.</li>
          </ol>
          <h3>Contale un poco (opcional) para que busque mejor</h3>
          <form action={enableRadar}>
            <SettingsFields s={settings} bakery={bakery} />
            <Submit pending="Investigando el mercado… tarda alrededor de un minuto">Prender el radar y armar mi primer informe</Submit>
          </form>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Radar de oportunidades</h1>
          <p>Qué vender, dónde comprar más barato y de qué se habla en redes, para {bakery.name}.</p>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <a className="btn secondary" href="#charla">Preguntarle algo</a>
          <form action={runRadarNow}>
            <Submit pending="Investigando… tarda alrededor de un minuto" className={`btn ${manualUsed >= RADAR_LIMITS.manualPerWeek ? 'secondary' : ''}`}>
              Buscar ahora ({Math.max(0, RADAR_LIMITS.manualPerWeek - manualUsed)} esta semana)
            </Submit>
          </form>
        </div>
      </div>
      <Flash sp={sp} />
      {!hasAI() && <div className="alert warn">La IA todavía no está configurada en el servidor: el radar no puede investigar.</div>}
      {!settings.enabled && (
        <div className="alert warn row" style={{ justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <span>El radar está pausado: no arma el informe semanal.</span>
          <form action={toggleRadar}><input type="hidden" name="enabled" value="1" /><button className="btn small">Prenderlo</button></form>
        </div>
      )}

      {report ? (
        <>
          <div className="card">
            <div className="row" style={{ justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0 }}>Informe del {dayAR(report.created_at)}</h2>
              <span className="muted" style={{ fontSize: 13 }}>
                {report.trigger === 'manual' ? 'Pedido por vos' : 'Semanal'}
                {settings.enabled && next ? ` · el próximo llega solo el ${dayAR(next.toISOString())}` : ''}
              </span>
            </div>
            {report.summary && <p style={{ marginBottom: 0 }}>{report.summary}</p>}
          </div>

          {items.vender?.length > 0 && (
            <div className="card" id="vender">
              <h2 style={{ marginTop: 0 }}>💡 {SECTIONS.vender}</h2>
              <div className="stack">
                {items.vender.map((it) => (
                  <div key={it.id} id={`i-${it.id}`} className="card" style={{ margin: 0, background: 'var(--sunken)', opacity: done.get(it.id) === 'descartar' ? 0.55 : 1 }}>
                    <div className="row" style={{ justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <strong>{it.title}</strong>
                      <span className="row" style={{ gap: 6 }}>
                        <span className="badge">{PLAZO[it.when] || 'Este mes'}</span>
                        {it.price ? <span className="badge ok">Precio sugerido {money(it.price)}</span> : null}
                      </span>
                    </div>
                    {it.why && <p style={{ margin: '6px 0' }}>{it.why}</p>}
                    {it.evidence && <p className="muted" style={{ margin: '0 0 6px', fontSize: 14 }}>📊 {it.evidence}</p>}
                    {it.how && <p style={{ margin: '0 0 8px', fontSize: 14 }}><strong>Cómo arrancar:</strong> {it.how}</p>}
                    <div className="row" style={{ justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <span className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
                        {linkOut(it.url)}
                        {!access.agentsOnly && <Link className="muted" style={{ fontSize: 13 }} href="/app/productos?nuevo=1">Cargarlo como producto</Link>}
                        {access.marketing && <Link className="muted" style={{ fontSize: 13 }} href="/app/marketing/crear">Armar una publicación</Link>}
                      </span>
                      <FeedbackButtons report={report} it={it} section="vender" done={done.get(it.id)} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="card" id="comprar">
            <h2 style={{ marginTop: 0 }}>🛒 {SECTIONS.comprar}</h2>
            {items.comprar?.length ? (
              <div className="stack">
                {items.comprar.map((it) => (
                  <div key={it.id} id={`i-${it.id}`} className="card" style={{ margin: 0, background: 'var(--sunken)', opacity: done.get(it.id) === 'descartar' ? 0.55 : 1 }}>
                    <div className="row" style={{ justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <strong>{it.title}{it.where ? <span className="muted"> · {it.where}</span> : null}</strong>
                      <span className="row" style={{ gap: 6 }}>
                        {it.price ? <span className="badge">{money(it.price)}</span> : null}
                        {it.saving ? <span className="badge ok">Ahorrás {money(it.saving)}</span> : null}
                      </span>
                    </div>
                    <p style={{ margin: '6px 0' }}>{it.offer}</p>
                    {(it.current || it.until) && (
                      <p className="muted" style={{ margin: '0 0 8px', fontSize: 13 }}>
                        {it.current ? `Hoy pagás ${money(it.current)}. ` : ''}{it.until ? `Vigente: ${it.until}.` : ''}
                      </p>
                    )}
                    <div className="row" style={{ justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      {linkOut(it.url, 'Ver la oferta ↗')}
                      <FeedbackButtons report={report} it={it} section="comprar" done={done.get(it.id)} />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted" style={{ margin: 0 }}>
                Esta vez no encontró ofertas que valgan la pena.
                {!access.agentsOnly && <> Para comparar mejor, cargá tus <Link href="/app/insumos">insumos con el precio que pagás</Link> o sumá lo que necesitás a la <Link href="/app/compras">lista de compras</Link>.</>}
              </p>
            )}
          </div>

          {(items.redes?.length > 0 || items.fechas?.length > 0) && (
            <div className="grid grid-2">
              {items.redes?.length > 0 && (
                <div className="card" id="redes">
                  <h2 style={{ marginTop: 0 }}>📱 {SECTIONS.redes}</h2>
                  <div className="stack">
                    {items.redes.map((it) => (
                      <div key={it.id} id={`i-${it.id}`}>
                        <strong>{it.title}</strong> <span className="badge">{it.network}</span>
                        {it.idea && <p style={{ margin: '4px 0' }}>{it.idea}</p>}
                        <div className="row" style={{ justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                          {linkOut(it.url)}
                          <FeedbackButtons report={report} it={it} section="redes" done={done.get(it.id)} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {items.fechas?.length > 0 && (
                <div className="card" id="fechas">
                  <h2 style={{ marginTop: 0 }}>📅 {SECTIONS.fechas}</h2>
                  <div className="stack">
                    {items.fechas.map((it) => (
                      <div key={it.id}>
                        <strong>{dateLabel(it.date)} · {it.title}</strong>
                        {it.idea && <p style={{ margin: '4px 0' }}>{it.idea}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {report.sources?.length > 0 && (
            <details className="card">
              <summary style={{ cursor: 'pointer' }}><strong>Fuentes que consultó ({report.sources.length})</strong></summary>
              <ul style={{ marginBottom: 0 }}>
                {report.sources.map((s, i) => <li key={i}><a href={s.url} target="_blank" rel="noreferrer noopener">{s.title}</a></li>)}
              </ul>
            </details>
          )}
        </>
      ) : (
        <div className="card"><p className="muted" style={{ margin: 0 }}>Todavía no hay informe. Tocá «Buscar ahora» o esperá al semanal.</p></div>
      )}

      <div className="card" id="charla">
        <div className="row" style={{ justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <h2 style={{ margin: 0 }}>Preguntale al radar</h2>
          <span className="muted" style={{ fontSize: 13 }}>Te quedan {chatLeft} preguntas hoy</span>
        </div>
        <p className="muted">Investiga en el momento y te responde con lo que encuentra, pensando en tu negocio.</p>
        <div className="stack" style={{ marginBottom: 12 }}>
          {(messages || []).slice().reverse().map((m) => (
            <div key={m.id} className="card" style={{ margin: 0, background: m.role === 'dueno' ? 'transparent' : 'var(--sunken)', marginLeft: m.role === 'dueno' ? '15%' : 0 }}>
              <p className="muted" style={{ margin: '0 0 4px', fontSize: 12 }}>{m.role === 'dueno' ? 'Vos' : 'Radar'} · {whenLabel(m.created_at)}</p>
              <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{m.text}</p>
              {m.sources?.length > 0 && (
                <p className="muted" style={{ margin: '6px 0 0', fontSize: 12 }}>
                  Fuentes: {m.sources.map((s, i) => <span key={i}>{i ? ' · ' : ''}<a href={s.url} target="_blank" rel="noreferrer noopener">{s.title}</a></span>)}
                </p>
              )}
            </div>
          ))}
        </div>
        {!messages?.length && (
          <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            {SUGGESTED.map((q) => (
              <form key={q} action={askRadarAction}><input type="hidden" name="q" value={q} /><Submit className="chip" pending="Investigando…">{q}</Submit></form>
            ))}
          </div>
        )}
        <form action={askRadarAction} className="row" style={{ gap: 8, alignItems: 'flex-end' }}>
          <div className="field" style={{ flex: 1, margin: 0 }}>
            <input id="radar-q" aria-label="Tu pregunta" name="q" maxLength={600} required placeholder="Ej: ¿dónde consigo cajas para tortas más baratas en zona sur?" disabled={!chatLeft} />
          </div>
          <Submit pending="Investigando…">Preguntar</Submit>
        </form>
        {messages?.length > 0 && (
          <form action={clearRadarChat} style={{ marginTop: 8 }}><button className="btn ghost small">Borrar la charla</button></form>
        )}
      </div>

      {saved?.length > 0 && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Lo que guardaste</h2>
          <ul style={{ margin: 0 }}>
            {saved.map((s, i) => <li key={i}>{s.title} <span className="muted" style={{ fontSize: 13 }}>· {SECTIONS[s.section] || ''}</span></li>)}
          </ul>
        </div>
      )}

      {reports?.length > 1 && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Informes anteriores</h2>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            {reports.map((r) => (
              <Link key={r.id} href={`/app/asistente/radar?informe=${r.id}`} className={`chip ${r.id === report?.id ? 'on' : ''}`}>{dayAR(r.created_at)}</Link>
            ))}
          </div>
        </div>
      )}

      <details className="card" id="ajustes">
        <summary style={{ cursor: 'pointer' }}><strong>Qué tiene que buscar</strong></summary>
        <form action={saveRadarSettings} style={{ marginTop: 12 }}>
          <SettingsFields s={settings} bakery={bakery} />
          <Submit pending="Guardando…">Guardar</Submit>
        </form>
        <p className="muted" style={{ fontSize: 13 }}>
          Fuentes: búsqueda web con IA (tendencias, redes, mayoristas){hasMeli() ? ', Mercado Libre (lo más buscado y precios)' : ''} y tus datos (productos, márgenes, ventas, insumos y lista de compras).
          Aprende de lo que marcás como «Me sirve», «Ya lo hice» o «No me interesa».
        </p>
        <form action={toggleRadar}>
          <input type="hidden" name="enabled" value={settings.enabled ? '0' : '1'} />
          <button className="btn ghost small">{settings.enabled ? 'Pausar el informe semanal' : 'Prender el informe semanal'}</button>
        </form>
      </details>
    </>
  );
}
