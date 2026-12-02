import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireBakery } from '@/lib/session';
import { Flash } from '../../../ui';
import CopyLink from '../../../copy-link';
import ConfirmButton from '../../../confirm-button';
import Submit from '../../submit';
import MarketingLocked from '../../locked';
import { approvePiece, rejectPiece, requestChanges, editPiece, markPublished, deletePiece, cancelAutoPublish, setDesign, ratePiece } from '../../actions';
import { RATINGS, ANGLES } from '@/lib/marketing-brain';
import { TEMPLATES, alternatives, validTemplate } from '@/lib/marketing-design';
import { createAdmin } from '@/lib/supabase';
import { hasInstagram, getIgAccount } from '@/lib/instagram';
import { KINDS, STATUS } from '@/lib/marketing';
import { dateLabel, dateTimeLabel, todayAR, money } from '@/lib/format';
import { appUrl } from '@/lib/env';
import { ensureShortCode, trackedUrl, attribution, pieceScore } from '@/lib/marketing-growth';

export const maxDuration = 60;

const NET = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok' };

function scriptText(c) {
  const lines = [];
  if (c.ganchos?.length) lines.push('GANCHOS', ...c.ganchos.map((g, i) => `${i + 1}. ${g}`), '');
  if (c.escenas?.length) lines.push('ESCENAS', ...c.escenas.map((e) => `${e.segundos} s · ${e.toma}${e.texto_pantalla ? ` · En pantalla: ${e.texto_pantalla}` : ''}${e.voz ? ` · Voz: ${e.voz}` : ''}`), '');
  if (c.placas?.length) lines.push('PLACAS', ...c.placas.map((p, i) => `${i + 1}. ${p.titulo}: ${p.texto}`), '');
  if (c.speech) lines.push('PARA LEER A CÁMARA', c.speech);
  return lines.join('\n').trim();
}

export default async function Pieza({ params, searchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  const { supabase, bakery, access } = await requireBakery();
  if (!access.marketing) return (<><h1>Publicación</h1><MarketingLocked /></>);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data: it } = await supabase.from('marketing_items').select('*').eq('bakery_id', bakery.id).eq('id', id).maybeSingle();
  if (!it) notFound();
  const { data: product } = it.product_id ? await supabase.from('products').select('id,name,photo_url,price,cost').eq('id', it.product_id).maybeSingle() : { data: null };
  const c = it.content || {};
  const tags = (c.hashtags || []).join(' ');
  // Link propio de esta publicación: los pedidos que entran por acá se le atribuyen.
  const code = await ensureShortCode(supabase, it);
  const link = trackedUrl(code);
  const catalog = `${appUrl()}/c/${bakery.slug}`;
  const withLink = (t) => (link && t ? String(t).split(catalog).join(link) : t);
  const igText = [c.texto, tags].filter(Boolean).join('\n\n');
  const fbText = [withLink(c.texto_facebook || c.texto), tags].filter(Boolean).join('\n\n');
  const { byItem } = await attribution(supabase, bakery.id, { itemId: it.id });
  const res = byItem[it.id] || { orders: 0, sales: 0, profit: 0, profitKnown: true };
  const score = it.status === 'publicada' ? null : pieceScore(it, { product });
  const script = scriptText(c);
  const pending = it.status === 'para_aprobar';
  const img = `/api/marketing/imagen/${it.id}`;
  const v = encodeURIComponent(it.updated_at);
  const hasPhoto = !!product?.photo_url;
  const d = c.diseno || {};
  const tpl = validTemplate(d.plantilla, { ...d, lista: d.lista || [] }, hasPhoto);
  const alts = alternatives({ ...d, lista: d.lista || [] }, hasPhoto, tpl, 5);
  const slides = (it.kind === 'carrusel' || it.kind === 'historia') && Array.isArray(c.placas) ? c.placas.slice(0, 9) : [];
  const ig = hasInstagram() ? await getIgAccount(createAdmin(), bakery.id) : null;
  const canAuto = !!(ig && ig.status === 'ok' && it.kind === 'post' && it.product_id);
  const badge = it.status === 'aprobada' || it.status === 'publicada' ? 'ok' : it.status === 'rechazada' ? 'bad' : 'warn';

  return (
    <>
      <Link href={`/app/marketing?ver=${it.status}`} className="back-link">← Marketing</Link>
      <div className="page-head">
        <div>
          <h1>{it.title}</h1>
          <p>
            {KINDS[it.kind]?.label} · {(it.networks || []).map((n) => NET[n] || n).join(', ')}
            {it.scheduled_for ? ` · para el ${dateLabel(it.scheduled_for)}` : ''}
            {product ? <> · <Link href={`/app/productos/${product.id}`}>{product.name}</Link></> : null}
          </p>
        </div>
        <span className={`badge ${badge}`}>{STATUS[it.status]}</span>
      </div>
      <Flash sp={sp} />
      {(c.alertas || []).map((a) => <div key={a} className="alert warn">{a}</div>)}
      {it.status === 'rechazada' && it.reject_reason && <div className="alert info">Motivo del rechazo: {it.reject_reason}</div>}

      <div className="grid-2" style={{ alignItems: 'start' }}>
        <div className="card" id="imagen">
          <img src={`${img}?v=${v}`} alt="Imagen de la publicación" style={{ width: '100%', borderRadius: 12, border: '1px solid var(--line)', display: 'block' }} />
          <div className="row" style={{ gap: 8, marginTop: 10, alignItems: 'center' }}>
            <a className="btn secondary small" href={`${img}?descargar=1`}>Descargar imagen</a>
            <span className="muted" style={{ fontSize: 13 }}>Diseño: {TEMPLATES[tpl]?.label}</span>
          </div>
          {!hasPhoto && product && (
            <div className="alert info" style={{ marginTop: 12 }}>
              «{product.name}» no tiene foto: por eso el diseño es solo tipográfico. Con una buena foto (luz natural, fondo limpio) la publicación mejora mucho. <Link href={`/app/productos/${product.id}`}>Subir foto →</Link>
            </div>
          )}
          {c.idea_visual && <p className="muted" style={{ fontSize: 13, marginTop: 10 }}>Idea de foto o video: {c.idea_visual}</p>}

          {slides.length > 0 && (
            <>
              <h3 style={{ marginTop: 18 }}>{it.kind === 'historia' ? 'Pantallas de la historia' : 'Placas del carrusel'} ({slides.length + 1})</h3>
              <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 6 }}>
                {[0, ...slides.map((_, i) => i + 1)].map((n) => (
                  <a key={n} href={`${img}?placa=${n}&descargar=1`} title={`Descargar ${n + 1}`} style={{ flex: '0 0 auto' }}>
                    <img src={`${img}?placa=${n}&v=${v}`} alt={`Placa ${n + 1}`} loading="lazy" style={{ width: 120, borderRadius: 8, border: '1px solid var(--line)', display: 'block' }} />
                  </a>
                ))}
              </div>
              <p className="hint">Tocá cada una para descargarla. Subilas en este orden.</p>
            </>
          )}

          {it.status !== 'publicada' && alts.length > 1 && (
            <>
              <h3 style={{ marginTop: 18 }}>Probá otro diseño</h3>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: 10 }}>
                {alts.filter((t) => t !== tpl).map((t) => (
                  <form key={t} action={setDesign}>
                    <input type="hidden" name="id" value={it.id} />
                    <input type="hidden" name="plantilla" value={t} />
                    <button style={{ all: 'unset', cursor: 'pointer', display: 'block', width: '100%' }} aria-label={`Usar el diseño ${TEMPLATES[t].label}`}>
                      <img src={`${img}?plantilla=${t}&v=${v}`} alt="" loading="lazy" style={{ width: '100%', borderRadius: 8, border: '1px solid var(--line)', display: 'block' }} />
                      <span style={{ display: 'block', fontSize: 12, marginTop: 4, textAlign: 'center' }}>{TEMPLATES[t].label}</span>
                    </button>
                  </form>
                ))}
              </div>
              <p className="hint">Los colores y tipografías salen de tu <Link href="/app/marketing/marca">identidad visual</Link>.</p>
            </>
          )}

          <h3 style={{ marginTop: 16 }}>Texto para Instagram</h3>
          <p style={{ whiteSpace: 'pre-wrap' }}>{c.texto}</p>
          {tags && <p className="muted" style={{ wordBreak: 'break-word' }}>{tags}</p>}
          <div className="row" style={{ gap: 8 }}>
            <CopyLink value={igText} label="Copiar texto de Instagram" />
            <CopyLink value={fbText} label="Copiar texto de Facebook" />
            {script && <CopyLink value={script} label="Copiar guion" />}
          </div>
        </div>

        <div>
          {c.explora && ANGLES[c.explora] && (
            <div className="alert info">🧪 <strong>Experimento:</strong> en esta publicación tu marketing prueba el ángulo «{ANGLES[c.explora]}» para aprender cómo le va a tu negocio.</div>
          )}
          {score && (
            <div className="card">
              <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span aria-hidden="true" style={{ width: 14, height: 14, borderRadius: 99, background: score.level === 'verde' ? 'var(--ok)' : score.level === 'amarillo' ? '#EAB308' : 'var(--bad)', display: 'inline-block' }} />
                {score.label}
              </h2>
              <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 6 }}>
                {score.checks.map((x) => (
                  <li key={x.label} style={{ fontSize: 14 }}>
                    <span aria-hidden="true">{x.ok ? '✅' : x.warn ? '🟡' : '🔴'}</span> <strong>{x.label}:</strong> <span className="muted">{x.tip}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {link && (
            <div className="card">
              <h2>Link de esta publicación</h2>
              <p className="muted" style={{ marginTop: 0, fontSize: 14 }}>Usalo en el sticker de enlace de la historia, en Facebook, en WhatsApp o en tu bio mientras dure la campaña. Los pedidos que entren por acá se cuentan para esta publicación.</p>
              <p style={{ wordBreak: 'break-all', fontWeight: 600 }}>{link}</p>
              <CopyLink value={link} label="Copiar link" />
              <div className="kpis" style={{ marginTop: 14 }}>
                <div className="card kpi"><span className="l">Visitas</span><span className="v">{it.clicks || 0}</span></div>
                <div className="card kpi"><span className="l">Pedidos</span><span className="v">{res.orders}</span></div>
                <div className="card kpi"><span className="l">Ventas</span><span className="v">{money(res.sales)}</span></div>
                <div className="card kpi"><span className="l">Te dejó</span><span className="v">{res.orders && res.profitKnown ? money(res.profit) : '—'}</span></div>
              </div>
              {res.orders > 0 && !res.profitKnown && <p className="hint">Para ver cuánto te dejó, cargá el costo de los productos en Costos.</p>}
            </div>
          )}

          {pending && (
            <div className="card">
              <h2>¿La aprobás?</h2>
              <form action={approvePiece}>
                <input type="hidden" name="id" value={it.id} />
                <div className="field">
                  <label htmlFor="date">Fecha de publicación</label>
                  <input id="date" type="date" name="date" defaultValue={it.scheduled_for || todayAR()} min={todayAR()} />
                </div>
                {canAuto && (
                  <div className="field">
                    <label className="inline-label"><input type="checkbox" name="auto" defaultChecked /> Publicar solo en Instagram{ig.username ? ` (@${ig.username})` : ''} a las</label>
                    <input type="time" name="time" defaultValue="19:00" style={{ maxWidth: 140, marginTop: 6 }} aria-label="Hora de publicación" />
                  </div>
                )}
                <Submit className="btn block" pending="Aprobando…">Aprobar</Submit>
              </form>
              <form action={requestChanges} style={{ marginTop: 14 }}>
                <input type="hidden" name="id" value={it.id} />
                <div className="field">
                  <label htmlFor="feedback">Pedir cambios</label>
                  <textarea id="feedback" name="feedback" rows={2} maxLength={600} placeholder="Ej: más corto, sin emojis, nombrá que hacemos envíos" />
                </div>
                <Submit className="btn secondary block" pending="Rehaciendo… (hasta 30 segundos)">Rehacer con estos cambios</Submit>
                {it.revisions > 0 && <p className="hint">Cambios pedidos: {it.revisions} de 5.</p>}
              </form>
              <form action={rejectPiece} style={{ marginTop: 14 }}>
                <input type="hidden" name="id" value={it.id} />
                <div className="field">
                  <label htmlFor="reason">Rechazar (el agente aprende del motivo)</label>
                  <input id="reason" name="reason" maxLength={300} placeholder="Ej: no promocionamos ese producto en verano" />
                </div>
                <Submit className="btn secondary block" pending="Guardando…">Rechazar</Submit>
              </form>
            </div>
          )}

          {it.publish_error && <div className="alert warn">Último intento de publicar en Instagram: {it.publish_error}</div>}
          {it.status === 'aprobada' && it.auto_publish && (
            <div className="card">
              <h2>Se publica sola</h2>
              <p>En Instagram el {dateTimeLabel(it.publish_at)}. Te avisamos cuando esté publicada.</p>
              <form action={cancelAutoPublish}>
                <input type="hidden" name="id" value={it.id} />
                <Submit className="btn secondary block" pending="Cancelando…">Cancelar la publicación automática</Submit>
              </form>
            </div>
          )}
          {it.status === 'publicada' && it.external_url && (
            <div className="card">
              <h2>Publicada en Instagram</h2>
              <a className="btn secondary" href={it.external_url} target="_blank" rel="noreferrer">Ver la publicación ↗</a>
            </div>
          )}
          {it.status === 'publicada' && (
            <div className="card" id="resultado">
              <h2>¿Cómo le fue?</h2>
              <p className="muted" style={{ marginTop: 0, fontSize: 14 }}>
                {it.rating ? `Le pusiste «${RATINGS[it.rating].label}». Podés cambiarlo.` : 'Contale a tu marketing cómo funcionó: con eso aprende qué repetir y qué no. Si querés, sumá los números de Instagram o Facebook.'}
              </p>
              <form action={ratePiece} className="stack">
                <input type="hidden" name="id" value={it.id} />
                <div className="row" style={{ gap: 8 }}>
                  {[3, 2, 1].map((r) => (
                    <label key={r} className="btn secondary small" style={{ cursor: 'pointer' }}>
                      <input type="radio" name="rating" value={r} defaultChecked={it.rating === r} required style={{ marginRight: 6 }} />
                      {RATINGS[r].emoji} {RATINGS[r].label}
                    </label>
                  ))}
                </div>
                <details className="fold">
                  <summary className="muted" style={{ fontSize: 14 }}>Sumar números (opcional)</summary>
                  <div className="grid grid-3" style={{ gap: 8, marginTop: 8 }}>
                    {[['me_gusta', 'Me gusta'], ['comentarios', 'Comentarios'], ['guardados', 'Guardados'], ['compartidos', 'Compartidos'], ['alcance', 'Alcance'], ['mensajes', 'Mensajes que llegaron']].map(([k, l]) => (
                      <div className="field" key={k}><label>{l}</label><input name={k} inputMode="numeric" defaultValue={it.metrics?.[k] ?? ''} /></div>
                    ))}
                  </div>
                  <div className="field"><label>¿Algo que notaste?</label><input name="nota" maxLength={300} defaultValue={it.metrics?.nota || ''} placeholder="Ej: preguntaron mucho por el precio, gustó la foto" /></div>
                </details>
                <Submit className="btn" pending="Guardando…">Guardar</Submit>
              </form>
            </div>
          )}

          {it.status === 'aprobada' && !it.auto_publish && (
            <div className="card">
              <h2>Lista para publicar</h2>
              <ol style={{ paddingLeft: 18 }}>
                <li>Descargá la imagen o grabá el video siguiendo el guion.</li>
                <li>Copiá el texto y pegalo al subirla en {(it.networks || []).map((n) => NET[n] || n).join(' y ')}.</li>
                <li>Marcala como publicada para llevar la cuenta.</li>
              </ol>
              <form action={markPublished}>
                <input type="hidden" name="id" value={it.id} />
                <Submit className="btn block" pending="Guardando…">Ya la publiqué</Submit>
              </form>
            </div>
          )}

          {c.ganchos?.length > 0 && (
            <div className="card">
              <h3>Ganchos para los primeros 3 segundos</h3>
              <ol style={{ paddingLeft: 18, margin: 0 }}>{c.ganchos.map((g) => <li key={g}>{g}</li>)}</ol>
            </div>
          )}

          {c.escenas?.length > 0 && (
            <div className="card">
              <h3>Guion</h3>
              <table className="recipe-table" style={{ width: '100%' }}>
                <thead><tr><th>Seg.</th><th>Toma</th><th>En pantalla</th><th>Voz</th></tr></thead>
                <tbody>{c.escenas.map((e, i) => <tr key={i}><td>{e.segundos}</td><td>{e.toma}</td><td>{e.texto_pantalla}</td><td>{e.voz}</td></tr>)}</tbody>
              </table>
            </div>
          )}

          {c.placas?.length > 0 && (
            <div className="card">
              <h3>{it.kind === 'historia' ? 'Pantallas de la historia' : 'Placas'}</h3>
              <ol style={{ paddingLeft: 18, margin: 0 }}>{c.placas.map((p, i) => <li key={i}><strong>{p.titulo}</strong>: {p.texto}</li>)}</ol>
            </div>
          )}

          {c.speech && (
            <div className="card">
              <h3>Para leer a cámara</h3>
              <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{c.speech}</p>
            </div>
          )}

          {c.horario && <p className="muted">Mejor momento sugerido: {c.horario}</p>}

          {it.status !== 'publicada' && (
            <details className="card">
              <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Editar a mano</summary>
              <form action={editPiece} style={{ marginTop: 12 }}>
                <input type="hidden" name="id" value={it.id} />
                <div className="field"><label htmlFor="texto">Texto para Instagram</label><textarea id="texto" name="texto" rows={6} maxLength={2200} defaultValue={c.texto || ''} /></div>
                <div className="field"><label htmlFor="texto_facebook">Texto para Facebook</label><textarea id="texto_facebook" name="texto_facebook" rows={4} maxLength={2200} defaultValue={c.texto_facebook || ''} /></div>
                {c.speech ? <div className="field"><label htmlFor="speech">Para leer a cámara</label><textarea id="speech" name="speech" rows={4} maxLength={1500} defaultValue={c.speech} /></div> : null}
                <div className="field"><label htmlFor="titular">Titular de la imagen</label><input id="titular" name="titular" maxLength={80} defaultValue={d.titular || ''} /></div>
                <div className="field"><label htmlFor="destacado">Palabras a resaltar en el titular</label><input id="destacado" name="destacado" maxLength={40} defaultValue={d.destacado || ''} /></div>
                <div className="field"><label htmlFor="hashtags">Hashtags (máximo 5)</label><input id="hashtags" name="hashtags" defaultValue={tags} /></div>
                <div className="field"><label htmlFor="edate">Fecha</label><input id="edate" type="date" name="date" defaultValue={it.scheduled_for || ''} /></div>
                <Submit className="btn block" pending="Guardando…">Guardar cambios</Submit>
              </form>
            </details>
          )}

          <form action={deletePiece} style={{ marginTop: 8 }}>
            <input type="hidden" name="id" value={it.id} />
            <ConfirmButton className="btn secondary small" message="¿Borrar esta publicación? No se puede deshacer.">Borrar publicación</ConfirmButton>
          </form>
        </div>
      </div>
    </>
  );
}
