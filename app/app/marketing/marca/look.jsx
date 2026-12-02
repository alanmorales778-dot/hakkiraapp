'use client';
import { useState } from 'react';

// Identidad visual con vista previa en vivo (antes de guardar).
export default function Look({ styles, palettes, initial, hasPhoto }) {
  const [estilo, setEstilo] = useState(initial.style);
  const [paleta, setPaleta] = useState(initial.palette);
  const [useColor, setUseColor] = useState(!!initial.color);
  const [color, setColor] = useState(initial.color || '#C2410C');
  const [usuario, setUsuario] = useState(initial.handle || '');
  const q = (tpl) => {
    const p = new URLSearchParams({ estilo, paleta, plantilla: tpl });
    if (useColor) p.set('color', color);
    if (usuario) p.set('usuario', usuario);
    return `/api/marketing/muestra?${p}`;
  };
  const tpls = hasPhoto ? ['foto', 'afiche', 'lista'] : ['afiche', 'lista', 'frase'];
  const chip = (on) => ({ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderRadius: 10, cursor: 'pointer', border: `1px solid ${on ? 'var(--brand)' : 'var(--line)'}`, background: on ? 'var(--brand-soft)' : 'transparent', fontSize: 14 });

  return (
    <>
      <div className="field">
        <label>Estilo de letra</label>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {Object.entries(styles).map(([k, s]) => (
            <label key={k} style={chip(estilo === k)}>
              <input type="radio" name="style" value={k} checked={estilo === k} onChange={() => setEstilo(k)} style={{ display: 'none' }} />
              {s.label}
            </label>
          ))}
        </div>
      </div>
      <div className="field">
        <label>Colores</label>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {Object.entries(palettes).map(([k, p]) => (
            <label key={k} style={chip(paleta === k)}>
              <input type="radio" name="palette" value={k} checked={paleta === k} onChange={() => setPaleta(k)} style={{ display: 'none' }} />
              <span aria-hidden style={{ display: 'inline-flex' }}>
                {[p.bg, p.accent, p.ink].map((c) => <span key={c} style={{ width: 14, height: 14, borderRadius: 7, background: c, border: '1px solid rgba(0,0,0,.15)', marginLeft: -3 }} />)}
              </span>
              {p.label}
            </label>
          ))}
        </div>
      </div>
      <label className="inline-label">
        <input type="checkbox" name="use_color" checked={useColor} onChange={(e) => setUseColor(e.target.checked)} /> Usar el color de mi marca para los destacados
      </label>
      {useColor && (
        <div className="field" style={{ marginTop: 8 }}>
          <input type="color" name="color_primary" value={color} onChange={(e) => setColor(e.target.value)} aria-label="Color de mi marca" style={{ width: 64, height: 40, padding: 2 }} />
        </div>
      )}
      <div className="field">
        <label htmlFor="handle">Tu usuario de Instagram</label>
        <input id="handle" name="handle" maxLength={40} value={usuario} onChange={(e) => setUsuario(e.target.value.replace(/[^a-zA-Z0-9._]/g, '').slice(0, 30))} placeholder="dulcelola" />
        <p className="hint">Va chiquito en cada imagen, como firma.</p>
      </div>
      <p className="muted" style={{ fontSize: 13, margin: '4px 0 8px' }}>Así se van a ver tus publicaciones (ejemplo con un producto tuyo):</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
        {tpls.map((t) => <img key={t} src={q(t)} alt="" loading="lazy" style={{ width: '100%', aspectRatio: '4 / 5', objectFit: 'cover', borderRadius: 8, border: '1px solid var(--line)', background: 'var(--line)' }} />)}
      </div>
      {!hasPhoto && <p className="hint">Tip: subí fotos a tus productos y vas a tener diseños con foto, que funcionan mucho mejor.</p>}
    </>
  );
}
