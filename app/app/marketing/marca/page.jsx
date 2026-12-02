import Link from 'next/link';
import { requireBakery } from '@/lib/session';
import { Flash } from '../../ui';
import Submit from '../submit';
import MarketingLocked from '../locked';
import { saveBrand, suggestBrand } from '../actions';
import { hasAI } from '@/lib/ai';
import { loadBrand } from '@/lib/marketing';
import { STYLES, PALETTES, brandDefaults } from '@/lib/marketing-design';
import Look from './look';

function Field({ name, label, hint, placeholder, value, max = 300, rows = 2 }) {
  return (
    <div className="field">
      <label htmlFor={name}>{label}</label>
      {hint && <p className="hint" style={{ margin: '0 0 6px' }}>{hint}</p>}
      <textarea id={name} name={name} rows={rows} maxLength={max} defaultValue={value || ''} placeholder={placeholder} />
    </div>
  );
}

export default async function Marca({ searchParams }) {
  const sp = await searchParams;
  const { supabase, bakery, access } = await requireBakery();
  if (!access.marketing) return (<><h1>Perfil de marca</h1><MarketingLocked /></>);
  const b = (await loadBrand(supabase, bakery.id)) || {};
  const def = brandDefaults(bakery.business_type || 'otro');
  const { data: withPhoto } = await supabase.from('products').select('id').eq('bakery_id', bakery.id).not('photo_url', 'is', null).limit(1);
  const styles = Object.fromEntries(Object.entries(STYLES).map(([k, s]) => [k, { label: s.label }]));
  const palettes = Object.fromEntries(Object.entries(PALETTES).map(([k, p]) => [k, { label: p.label, bg: p.bg, accent: p.accent, ink: p.ink }]));

  return (
    <div className="narrow" style={{ marginTop: 0 }}>
      <Link href="/app/marketing" className="back-link">← Marketing</Link>
      <h1>Perfil de marca</h1>
      <p className="muted">Con esto el agente escribe como vos. Los productos, precios y condiciones los toma solo de tu cuenta.</p>
      <Flash sp={sp} />
      {hasAI() && (
        <form action={suggestBrand} className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <strong>¿No sabés qué poner?</strong>
            <p className="muted" style={{ margin: '4px 0 0', fontSize: 14 }}>La IA mira tus productos{bakery.logo_url ? ' y tu logo' : ''} y completa lo que falta: tono, público, temas, hashtags, estilo y colores. Lo que ya escribiste no se toca.</p>
          </div>
          <Submit className="btn secondary" pending="Pensando tu marca… (hasta 30 segundos)">✨ Completar con IA</Submit>
        </form>
      )}
      <form action={saveBrand} className="card">
        <Field name="tone" label="¿Cómo habla tu marca?" placeholder="Ej: cercana y divertida, como una amiga que cocina rico" value={b.tone} />
        <Field name="audience" label="¿A quién le vendés?" placeholder="Ej: mamás de 30 a 45 de zona norte que organizan cumpleaños" value={b.audience} />
        <Field name="differential" label="¿Qué te hace distinto?" placeholder="Ej: todo casero, sin premezclas, entregamos el mismo día" value={b.differential} />
        <Field name="pillars" label="Temas fijos de tu cuenta (3)" hint="Así Instagram entiende de qué habla tu cuenta." placeholder="Ej: tortas de cumpleaños, detrás de escena, tips para conservar" value={b.pillars} />
        <Field name="location" label="Zona o barrio" placeholder="Ej: Palermo, CABA" value={b.location} max={120} rows={1} />
        <Field name="hashtags" label="Tus hashtags (opcional)" placeholder="#dulcelola #tortaspalermo" value={b.hashtags} />
        <Field name="banned_words" label="Palabras que nunca hay que usar" placeholder="Ej: barato, oferta, delicioso" value={b.banned_words} />
        <Field name="examples" label="Publicaciones que te gustan (pegá 1 a 3)" hint="De tu cuenta o de otras. El agente copia el estilo, no el texto." value={b.examples} max={1500} rows={4} />
        <h3 style={{ marginTop: 20 }}>Identidad visual</h3>
        <p className="muted" style={{ fontSize: 14, marginTop: 0 }}>Las imágenes salen siempre con tu estilo, para que tu perfil se vea prolijo y reconocible.</p>
        <Look styles={styles} palettes={palettes} hasPhoto={!!withPhoto?.length}
          initial={{ style: STYLES[b.style] ? b.style : def.style, palette: PALETTES[b.palette] ? b.palette : def.palette, color: b.color_primary || '', handle: b.handle || '' }} />
        <h3 style={{ marginTop: 20 }}>Otros</h3>
        <label className="inline-label"><input type="checkbox" name="emojis" defaultChecked={b.emojis !== false} /> Usar emojis (con moderación)</label>
        <div style={{ marginTop: 14 }}><Submit className="btn block" pending="Guardando…">Guardar perfil</Submit></div>
      </form>
    </div>
  );
}
