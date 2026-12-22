'use client';

import { useState } from 'react';

const fmt = (n) => '$ ' + Math.round(n).toLocaleString('es-AR');

// Armador de plan dentro de la app. Manda al server action `subscribe` los mismos
// campos que el formulario anterior: pack, costs, recurring, whatsapp, marketing, asistente, radar, period.
// offers viene de Admin → Módulos y precios: solo se muestra lo que se le ofrece a este negocio, a su precio.
export default function PlanChooser({ action, email = '', offers, assistantConversations, initial }) {
  const price = (k) => (offers[k].free ? 0 : offers[k].price);
  const canFull = offers.base.offered || offers.base.free;
  const [packChoice, setPack] = useState(initial.pack);
  const [on, setOn] = useState(initial.on);
  const [period, setPeriod] = useState('mensual');

  const base = {
    key: 'base', name: 'Base', tag: 'Agenda + pedidos online', price: price('base'),
    items: ['Agenda con cupos por día y horario', 'Catálogo online con tu link', 'Seña con Mercado Pago y cobro del saldo', 'Clientes, personalización y stock'],
  };
  const open = (m) => offers[m.key].offered;
  const addons = [
    { key: 'costs', name: 'Costos y producción', price: price('costs'), items: ['Recetas y costo real de cada producto', 'Precio mínimo según tu margen', 'Hoja de producción y lista de compras', 'Rentabilidad por mes'] },
    { key: 'recurring', name: 'Pedidos recurrentes', price: price('recurring'), items: ['Suscripciones semanales o quincenales', 'Débito automático con Mercado Pago', 'Los pedidos se arman solos'] },
    { key: 'whatsapp', name: 'Bot de WhatsApp', price: price('whatsapp'), note: '+ costo de mensajes de Meta', items: ['Toma pedidos por WhatsApp a toda hora', 'Ofrece solo fechas con cupo', 'Manda el link de la seña'] },
  ].filter(open);
  const agents = [
    { key: 'marketing', name: 'Marketing IA', price: price('marketing'), items: ['Plan de publicaciones y guiones de reels', 'Kits de venta por producto', 'Vos aprobás todo antes de publicar'] },
    { key: 'asistente', name: 'Asistente IA', price: price('asistente'), note: `${assistantConversations} conversaciones por mes`, items: ['Chat en tu catálogo que atiende las 24 h', 'Usa tus productos, precios y lugares reales', 'Toma el pedido y cobra la seña'] },
    { key: 'radar', name: 'Radar de oportunidades', price: price('radar'), items: ['Investiga el mercado y las redes cada semana', 'Te dice qué vender y a qué precio', 'Encuentra dónde comprar más barato'] },
  ].filter(open);
  const pack = !canFull ? 'agentes' : !agents.length ? 'completo' : packChoice;

  const full = pack === 'completo';
  const visible = full ? [...addons, ...agents] : agents;
  const chosen = visible.filter((m) => on[m.key]);
  const lines = full ? [base, ...chosen] : chosen;
  const monthly = lines.reduce((s, m) => s + m.price, 0);
  const annual = period === 'anual';
  const empty = monthly === 0;
  const toggle = (k) => setOn((s) => ({ ...s, [k]: !s[k] }));

  const mod = (m) => (
    <label key={m.key} className={`pc-mod ${on[m.key] ? 'on' : ''}`}>
      <input type="checkbox" className="switch" name={m.key} checked={!!on[m.key]} onChange={() => toggle(m.key)} />
      <div className="pc-mod-body">
        <div className="pc-mod-head">
          <strong>{m.name}</strong>
          <span className="pc-mod-price">{offers[m.key].listPrice > m.price && <s className="pc-old">{fmt(offers[m.key].listPrice)}</s>}{full ? '+ ' : ''}{fmt(m.price)}<small>/mes</small></span>
        </div>
        <ul className="checks pc-checks">{m.items.map((t) => <li key={t}>{t}</li>)}</ul>
        {m.note && <small className="muted">{m.note}</small>}
      </div>
    </label>
  );

  return (
    <form action={action} className="pc">
      <div className="pc-main">
        <section>
          <div className="pc-step"><span>1</span> ¿Qué querés usar?</div>
          <div className="pc-packs" role="radiogroup">
            {canFull && <label className={`pc-pack ${full ? 'on' : ''}`}>
              <input type="radio" name="pack" value="completo" checked={full} onChange={() => setPack('completo')} />
              <strong>HakkiraApp para tu negocio</strong>
              <span>Agenda, pedidos online y señas, más los módulos que sumes.</span>
              <em>{offers.base.free ? 'La Base, sin cargo' : `Desde ${fmt(price('base'))}/mes`}</em>
            </label>}
            {agents.length > 0 && <label className={`pc-pack ${!full ? 'on' : ''}`}>
              <input type="radio" name="pack" value="agentes" checked={!full} onChange={() => setPack('agentes')} />
              <strong>Solo agentes de IA</strong>
              <span>{agents.map((m) => m.name).join(', ')}: los que quieras, sin agenda ni pedidos online.</span>
              <em>Desde {fmt(Math.min(...agents.map((m) => m.price)))}/mes</em>
            </label>}
          </div>
        </section>

        {full && (
          <section>
            <div className="pc-step"><span>2</span> La Base <small>(siempre incluida)</small></div>
            <div className="pc-mod on fixed">
              <span className="pc-included">Incluida</span>
              <div className="pc-mod-body">
                <div className="pc-mod-head">
                  <strong>{base.name} · {base.tag}</strong>
                  <span className="pc-mod-price">{offers.base.free ? 'Sin cargo' : <>{offers.base.listPrice > base.price && <s className="pc-old">{fmt(offers.base.listPrice)}</s>}{fmt(base.price)}<small>/mes</small></>}</span>
                </div>
                <ul className="checks pc-checks">{base.items.map((t) => <li key={t}>{t}</li>)}</ul>
              </div>
            </div>
          </section>
        )}

        {full && addons.length > 0 && (
          <section>
            <div className="pc-step"><span>3</span> Sumá módulos <small>(opcional)</small></div>
            {addons.map(mod)}
          </section>
        )}

        {agents.length > 0 && <section>
          <div className="pc-step"><span>{!full ? 2 : addons.length ? 4 : 3}</span> Agentes de IA {full && <small>(opcional)</small>}</div>
          {agents.map(mod)}
        </section>}
      </div>

      <aside className="pc-summary">
        <div className="pc-sum-card">
          <div className="pc-sum-title">Tu plan</div>

          <div className="pc-period" role="radiogroup" aria-label="¿Cómo querés pagar?">
            <label className={!annual ? 'on' : ''}>
              <input type="radio" name="period" value="mensual" checked={!annual} onChange={() => setPeriod('mensual')} />
              Mensual
            </label>
            <label className={annual ? 'on' : ''}>
              <input type="radio" name="period" value="anual" checked={annual} onChange={() => setPeriod('anual')} />
              Anual <b>2 meses gratis</b>
            </label>
          </div>

          {empty ? (
            <p className="pc-empty">{full ? 'La Base ya la tenés sin cargo. Elegí un módulo para sumar.' : 'Elegí al menos un agente de IA.'}</p>
          ) : (
            <ul className="pc-lines">
              {lines.map((m) => (
                <li key={m.key}><span>{m.name}</span><span>{m.price ? fmt(m.price) : 'Sin cargo'}</span></li>
              ))}
            </ul>
          )}

          <div className="pc-total">
            <span>{annual ? 'Total por año' : 'Total por mes'}</span>
            <strong>{fmt(annual ? monthly * 10 : monthly)}</strong>
          </div>
          <p className="pc-fine">
            {annual
              ? <>Pagás 10 meses y usás 12: equivale a {fmt((monthly * 10) / 12)} por mes y ahorrás {fmt(monthly * 2)}.</>
              : <>Se cobra todos los meses. Cancelás cuando quieras.</>}
          </p>

          <div className="field">
            <label htmlFor="mp_email">Mail de tu cuenta de Mercado Pago</label>
            <input id="mp_email" name="mp_email" type="email" inputMode="email" autoComplete="email" maxLength={160} defaultValue={email} required />
            <div className="hint">Tiene que ser el de la cuenta con la que vas a pagar.</div>
          </div>
          <button className="btn large block" disabled={empty}>Suscribirme con Mercado Pago</button>
          <p className="pc-fine center">Pago seguro con Mercado Pago</p>
        </div>
      </aside>
    </form>
  );
}
