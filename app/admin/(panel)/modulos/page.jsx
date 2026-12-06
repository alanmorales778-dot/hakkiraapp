import Link from 'next/link';
import { requireAdmin, overview, accountState, ago } from '@/lib/admin';
import { MODULES, DEFAULT_CATALOG, moduleAccess, offersFor, overrideOf, paysModule } from '@/lib/modules';
import { readCatalog, readTrialDays } from '@/lib/plan-catalog';
import { money } from '@/lib/format';
import { Flash } from '@/app/app/ui';
import ConfirmButton from '@/app/app/confirm-button';
import { savePricing, saveTrialDays } from '@/app/admin/actions';
import TrialDate from '@/app/admin/trial-date';

export const dynamic = 'force-dynamic';

const ACCESS_KEY = { asistente: 'assistant' };
const SHORT = { costs: 'Costos', recurring: 'Recurrentes', whatsapp: 'Bot WhatsApp', asistente: 'Asistente IA', radar: 'Radar' };

// Cómo está un módulo para un negocio, en una palabra.
function cell(sub, access, offers, key) {
  if (paysModule(sub, key) && access[ACCESS_KEY[key] || key]) return ['En su plan', 'ok'];
  if (offers[key].free) return ['Sin cargo', 'ok'];
  if (!offers[key].offered) return ['No lo ve', 'bad'];
  return access[ACCESS_KEY[key] || key] ? ['En prueba', 'warn'] : ['Puede contratar', ''];
}

export default async function Modulos({ searchParams }) {
  const sp = await searchParams;
  const { admin, can } = await requireAdmin('view');
  let catalog = DEFAULT_CATALOG;
  let loadError = null;
  try { catalog = await readCatalog(); } catch (e) { loadError = e.message; }
  const trialDays = await readTrialDays().catch(() => null);
  const [rows, { data: subs }, { data: saved }] = await Promise.all([
    overview(admin),
    admin.from('subscriptions').select('*'),
    admin.from('platform_modules').select('key,updated_at,updated_by').not('updated_by', 'is', null).order('updated_at', { ascending: false }).limit(1),
  ]);
  const subOf = new Map((subs || []).map((s) => [s.bakery_id, s]));
  const q = String(sp.q || '').trim().toLowerCase();
  const biz = rows.filter((r) => r.bakery_id && subOf.has(r.bakery_id));
  const list = biz.filter((r) => !q || [r.email, r.bakery_name, r.slug].some((x) => x && x.toLowerCase().includes(q)));
  const paying = (key) => biz.filter((r) => !r.is_test && paysModule(subOf.get(r.bakery_id), key)).length;
  const edit = can('pricing') && !loadError;

  return (
    <>
      <Flash sp={sp} />
      <div className="page-head">
        <div>
          <h1>Módulos y precios</h1>
          <p>El precio general de cada módulo, cuáles están a la venta, la prueba gratis y qué ve cada cliente.</p>
        </div>
      </div>
      {loadError && <div className="alert bad">No se pudieron leer los precios guardados ({loadError}). Abajo se ven los de fábrica.</div>}

      <form action={savePricing} className="card">
        <h2>Precios generales</h2>
        <div className="table-wrap">
          <table className="adm-table adm-mods">
            <thead><tr><th>Módulo</th><th className="r">Precio por mes</th><th>A la venta</th><th className="r">Clientes que lo tienen en su plan</th></tr></thead>
            <tbody>
              {MODULES.map((m) => (
                <tr key={m.key}>
                  <td><strong>{m.label}</strong><small>{m.desc}</small></td>
                  <td className="r">{edit ? <input className="num" name={`price_${m.key}`} inputMode="numeric" required defaultValue={catalog[m.key].price.toLocaleString('es-AR')} aria-label={`Precio por mes de ${m.label}`} /> : money(catalog[m.key].price)}</td>
                  <td>{m.key === 'base' ? <span className="muted">Siempre</span> : edit ? <input type="checkbox" className="switch" name={`visible_${m.key}`} defaultChecked={catalog[m.key].visible} aria-label={`${m.label} a la venta`} /> : catalog[m.key].visible ? 'Sí' : 'No'}</td>
                  <td className="r">{paying(m.key)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="muted" style={{ fontSize: 13, margin: '14px 0' }}>
          <li>Los precios nuevos valen para quien se suscriba desde ahora. A quien ya paga, Mercado Pago le sigue cobrando lo mismo.</li>
          <li>Si sacás un módulo de la venta, deja de verse en la página pública, en Plan, en el menú y en la prueba gratis. Quien ya lo tiene en su plan lo conserva.</li>
        </ul>
        {edit ? (
          <div className="row" style={{ gap: 12 }}>
            <ConfirmButton className="btn small" message="Los cambios se ven enseguida en la página pública y en las suscripciones nuevas. ¿Guardar?">Guardar precios</ConfirmButton>
            {saved?.[0] && <span className="muted" style={{ fontSize: 13 }}>Último cambio {ago(saved[0].updated_at)} · {saved[0].updated_by}</span>}
          </div>
        ) : !can('pricing') && <p className="muted" style={{ fontSize: 13 }}>Solo el Dueño puede cambiar los precios generales.</p>}
      </form>

      <form action={saveTrialDays} className="card">
        <h2>Prueba gratis para cuentas nuevas</h2>
        {trialDays === null ? <div className="alert bad">No se pudieron leer los días de prueba guardados.</div> : can('pricing') ? (
          <div className="adm-inline">
            <input key={trialDays} name="trial_days" type="number" min="1" max="365" required defaultValue={trialDays} style={{ width: 90 }} aria-label="Días de prueba gratis" />
            <span>días</span>
            <button className="btn small">Guardar días</button>
          </div>
        ) : <p>{trialDays} días</p>}
        <p className="muted" style={{ fontSize: 13, margin: '10px 0 0' }}>Vale para quien cree su negocio desde ahora y se actualiza en la página pública, el registro y los términos. Las pruebas que ya empezaron se cambian abajo, cliente por cliente.</p>
      </form>

      <div className="page-head" id="clientes" style={{ marginTop: 28 }}>
        <div>
          <h2 style={{ margin: 0 }}>Qué ve cada cliente</h2>
          <p>Tocá un negocio para ocultarle un módulo, dárselo sin cargo o ponerle un precio especial. La fecha de la prueba gratis se cambia en la tabla: cuando falten 3 días o menos, le llega el aviso por mail.</p>
        </div>
      </div>
      <form className="row" style={{ marginBottom: 10 }} role="search" action="/admin/modulos#clientes">
        <input name="q" defaultValue={q} placeholder="Buscar por email, negocio o link…" style={{ maxWidth: 340 }} />
        <button className="btn secondary small">Buscar</button>
        {q && <Link href="/admin/modulos#clientes" className="muted" style={{ fontSize: 13 }}>Limpiar</Link>}
      </form>
      <div className="card" style={{ padding: 0 }}>
        <div className="table-wrap">
          <table className="adm-table adm-mods">
            <thead><tr><th>Negocio</th><th>Prueba gratis</th>{MODULES.map((m) => <th key={m.key}>{SHORT[m.key] || m.label}</th>)}</tr></thead>
            <tbody>
              {!list.length && <tr><td colSpan={MODULES.length + 2} className="muted">No hay negocios con esa búsqueda.</td></tr>}
              {list.map((r) => {
                const sub = subOf.get(r.bakery_id);
                const access = moduleAccess(sub, { suspended_at: r.suspended_at }, catalog);
                const offers = offersFor(sub, catalog);
                return (
                  <tr key={r.bakery_id}>
                    <td><Link href={`/admin/usuarios/${r.user_id}#modulos`}><strong>{r.bakery_name}</strong></Link><small>{accountState(r).label}{r.is_test ? ' · cuenta de prueba' : ''}</small></td>
                    <td><TrialDate sub={sub} edit={can('manage')} back={`/admin/modulos${q ? `?q=${encodeURIComponent(q)}` : ''}#clientes`} /></td>
                    {MODULES.map((m) => {
                      const [label, cls] = cell(sub, access, offers, m.key);
                      const special = offers[m.key].offered ? overrideOf(sub, m.key).price : null;
                      return <td key={m.key}><span className={`badge ${cls}`}>{label}</span>{special && <small>{money(special)}/mes</small>}</td>;
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
