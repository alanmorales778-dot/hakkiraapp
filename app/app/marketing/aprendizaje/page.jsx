import Link from 'next/link';
import { requireBakery } from '@/lib/session';
import { Flash } from '../../ui';
import Submit from '../submit';
import MarketingLocked from '../locked';
import { addRule, deleteRule, learnNow } from '../actions';
import { loadBrain, KIND_LABEL, TEMPLATE_LABEL, ANGLES, HOOKS, DIM_LABEL } from '@/lib/marketing-brain';
import { money, dateLabel } from '@/lib/format';

const fmt1 = (n) => Number(n || 0).toFixed(1).replace('.', ',');
const delta = (now, before) => (before > 0 ? Math.round(((now - before) / before) * 100) : null);
const VALUE = { kind: (v) => KIND_LABEL[v] || v, plantilla: (v) => TEMPLATE_LABEL[v] || v, angulo: (v) => ANGLES[v] || v, gancho: (v) => HOOKS[v] || v, dia: (v) => v };

// Lo que aprendió Marketing IA: rendimiento, hallazgos, reglas (aprendidas y propias) y experimentos.
export default async function Aprendizaje({ searchParams }) {
  const sp = await searchParams;
  const { supabase, bakery, access } = await requireBakery();
  if (!access.marketing) return (<><h1>Lo que aprendió tu marketing</h1><MarketingLocked /></>);
  const brain = (await loadBrain(supabase, bakery)) || { rules: [], insights: [], stats: {} };
  const st = brain.stats || {};
  const t = st.trend || { now: {}, before: {} };
  const rules = brain.rules || [];
  const own = rules.filter((r) => r.origen === 'dueño');
  const learned = rules.filter((r) => r.origen !== 'dueño');
  const perf = (brain.insights || []).filter((i) => i.kind === 'perf');
  const taste = (brain.insights || []).filter((i) => i.kind === 'taste');
  const rubro = (brain.insights || []).filter((i) => i.kind === 'rubro');
  const { data: experiments } = await supabase.from('marketing_items').select('id,title,content,status,clicks').eq('bakery_id', bakery.id)
    .not('content->>explora', 'is', null).order('created_at', { ascending: false }).limit(5);
  const dims = Object.entries(st.dims || {}).filter(([, vals]) => Object.values(vals).some((x) => x.n >= 2));
  const dOrders = delta(t.now?.ordersPer, t.before?.ordersPer);
  const dClicks = delta(t.now?.clicksPer, t.before?.clicksPer);

  return (
    <div className="narrow" style={{ marginTop: 0 }}>
      <Link href="/app/marketing" className="back-link">← Marketing</Link>
      <div className="page-head">
        <div>
          <h1>🧠 Lo que aprendió tu marketing</h1>
          <p>Todos los días revisa cómo les fue a tus publicaciones y cómo las corregís, y lo usa al crear las próximas.{brain.computed_on ? ` Última vez: ${dateLabel(brain.computed_on)}.` : ''}</p>
        </div>
        <form action={learnNow}><Submit className="btn secondary" pending="Aprendiendo… (hasta 30 segundos)">Aprender ahora</Submit></form>
      </div>
      <Flash sp={sp} />

      <div className="card">
        <h2 style={{ marginTop: 0 }}>Cómo viene el rendimiento</h2>
        <p className="muted" style={{ marginTop: 0, fontSize: 14 }}>Publicaciones de los últimos 30 días contra los 30 anteriores, con los pedidos que entraron por el link de cada una.</p>
        <div className="kpis">
          <div className="card kpi"><span className="l">Publicaciones</span><span className="v">{t.now?.pieces || 0}</span><span className="muted">antes {t.before?.pieces || 0}</span></div>
          <div className="card kpi"><span className="l">Pedidos por publicación</span><span className="v">{fmt1(t.now?.ordersPer)}</span>{dOrders !== null && <span className={`delta ${dOrders >= 0 ? 'up' : 'down'}`}>{dOrders >= 0 ? '↑' : '↓'} {Math.abs(dOrders)} %</span>}</div>
          <div className="card kpi"><span className="l">Visitas por publicación</span><span className="v">{fmt1(t.now?.clicksPer)}</span>{dClicks !== null && <span className={`delta ${dClicks >= 0 ? 'up' : 'down'}`}>{dClicks >= 0 ? '↑' : '↓'} {Math.abs(dClicks)} %</span>}</div>
          <div className="card kpi"><span className="l">Ventas desde tus links</span><span className="v">{money(t.now?.sales || 0)}</span></div>
        </div>
        <p className="hint" style={{ marginBottom: 0 }}>
          Aprende con {st.measured || 0} {st.measured === 1 ? 'publicación medida' : 'publicaciones medidas'} y {st.judged || 0} que aprobaste o rechazaste
          {st.acceptance !== null && st.acceptance !== undefined ? ` · aprobás sin tocar el ${st.acceptance} %` : ''}
          {st.unrated ? ` · ${st.unrated} ${st.unrated === 1 ? 'publicada espera' : 'publicadas esperan'} que le cuentes cómo le fue` : ''}.
        </p>
      </div>

      <div className="card">
        <h2 style={{ marginTop: 0 }}>Lo que descubrió</h2>
        {perf.length || taste.length ? (
          <ul style={{ paddingLeft: 18, margin: 0, display: 'grid', gap: 6 }}>
            {perf.map((i) => <li key={`${i.dim}-${i.value}`}>{i.dir === 'up' ? '📈' : '📉'} {i.text}</li>)}
            {taste.map((i) => <li key={`t-${i.dim}-${i.value}`}>✏️ {i.text}</li>)}
          </ul>
        ) : (
          <p className="muted" style={{ marginBottom: 0 }}>Todavía no hay datos suficientes. Necesita unas 5 publicaciones con resultado: usá el link de cada publicación y contale «¿Cómo le fue?» después de publicarla.</p>
        )}
        {rubro.length > 0 && (
          <>
            <h3>En tu rubro</h3>
            <ul style={{ paddingLeft: 18, margin: 0 }}>{rubro.map((i) => <li key={`r-${i.dim}-${i.value}`}>{i.text}</li>)}</ul>
            <p className="hint" style={{ marginBottom: 0 }}>Promedios anónimos de otros negocios. Se usan hasta que haya datos tuyos.</p>
          </>
        )}
        {st.bestHooks?.length > 0 && (
          <>
            <h3>Tus primeros renglones que más vendieron</h3>
            <ul style={{ paddingLeft: 18, margin: 0 }}>{st.bestHooks.map((h) => <li key={h}>«{h}»</li>)}</ul>
          </>
        )}
      </div>

      <div className="card">
        <h2 style={{ marginTop: 0 }}>Reglas que sigue</h2>
        <p className="muted" style={{ marginTop: 0, fontSize: 14 }}>Las aprende de lo que rechazás, corregís o le pedís cambiar. Si alguna no va, borrala.</p>
        {rules.length === 0 && <p className="muted">Todavía no aprendió reglas. Aparecen cuando corregís o rechazás publicaciones.</p>}
        <ul className="items">
          {[...own, ...learned].map((r) => (
            <li key={r.id} className="item">
              <div className="item-head">
                <div>
                  <div>{r.texto}</div>
                  <div className="item-sub">{r.origen === 'dueño' ? 'La escribiste vos' : `Aprendida${r.evidencia > 1 ? ` de ${r.evidencia} correcciones` : ''}`}{r.desde ? ` · desde ${dateLabel(r.desde)}` : ''}</div>
                </div>
                <form action={deleteRule}><input type="hidden" name="rule" value={r.id} /><button className="btn secondary small">Borrar</button></form>
              </div>
            </li>
          ))}
        </ul>
        <form action={addRule} className="row" style={{ gap: 8, marginTop: 10, flexWrap: 'nowrap' }}>
          <input name="texto" maxLength={200} required placeholder="Sumá una regla: ej. «Nunca hablés de descuentos»" aria-label="Nueva regla" />
          <Submit className="btn" pending="Guardando…">Agregar</Submit>
        </form>
      </div>

      {dims.length > 0 && (
        <details className="card fold">
          <summary><h2>Resultados por tipo de publicación</h2></summary>
          <p className="muted" style={{ fontSize: 14 }}>Puntaje de 0 a 100 según pedidos, visitas y tu calificación (ajustado para no sacar conclusiones con pocos casos).</p>
          {dims.map(([dim, vals]) => (
            <div key={dim} style={{ marginBottom: 12 }}>
              <h3 style={{ marginBottom: 6 }}>Por {DIM_LABEL[dim] || dim}</h3>
              <table className="table">
                <tbody>
                  {Object.entries(vals).sort((a, b) => b[1].mean - a[1].mean).map(([v, x]) => (
                    <tr key={v}><td>{VALUE[dim] ? VALUE[dim](v) : v}</td><td>{Math.round(x.mean * 100)}</td><td className="muted">{x.n} {x.n === 1 ? 'caso' : 'casos'}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </details>
      )}

      <div className="card">
        <h2 style={{ marginTop: 0 }}>🧪 Experimentos</h2>
        <p className="muted" style={{ marginTop: 0, fontSize: 14 }}>Una de cada cinco publicaciones prueba a propósito un ángulo con pocos datos. Así no se queda siempre con lo mismo y descubre qué más le funciona a tu negocio.</p>
        {(experiments || []).length ? (
          <ul style={{ paddingLeft: 18, margin: 0 }}>
            {experiments.map((e) => <li key={e.id}><Link href={`/app/marketing/pieza/${e.id}`}>{e.title}</Link> <span className="muted">· {ANGLES[e.content?.explora] || e.content?.explora} · {e.clicks || 0} visitas</span></li>)}
          </ul>
        ) : <p className="muted" style={{ marginBottom: 0 }}>Todavía no hizo experimentos.</p>}
      </div>
    </div>
  );
}
