// Motor de diseño de Marketing IA: identidad visual (paletas y estilos tipográficos) y plantillas
// profesionales para Instagram. Las plantillas son funciones puras que reciben `h` (React.createElement
// en producción con next/og; un renderizador HTML para previsualizar), así el mismo diseño se puede revisar.
//
// Formato base 4:5 (1080 × 1350) con el texto dentro de la zona segura de la grilla 3:4 de Instagram.
// Historias y portadas de reels: 9:16 (1080 × 1920) con márgenes arriba y abajo para la interfaz.
import { money } from './format';

export const FORMATS = {
  post: { W: 1080, H: 1350, top: 80, bottom: 88, side: 84 },
  story: { W: 1080, H: 1920, top: 260, bottom: 300, side: 92 },
};

// ---------- Identidad visual ----------

export const PALETTES = {
  terracota: { label: 'Terracota', bg: '#F6EEE4', ink: '#2A1A12', accent: '#C2410C', soft: '#EBD9C4' },
  bosque: { label: 'Bosque', bg: '#EEF2E9', ink: '#1C2A1E', accent: '#2F6B3A', soft: '#D3E0CB' },
  noche: { label: 'Noche', bg: '#16151B', ink: '#F6F1E8', accent: '#E7B04A', soft: '#2A2832' },
  frutilla: { label: 'Frutilla', bg: '#FFF1F1', ink: '#3B1220', accent: '#D6336C', soft: '#FFD3DE' },
  oceano: { label: 'Océano', bg: '#EDF5F8', ink: '#0D2833', accent: '#0F6E8C', soft: '#CBE3EC' },
  limon: { label: 'Limón', bg: '#FFFAE5', ink: '#24210F', accent: '#F2C200', soft: '#FFEFA6' },
  lavanda: { label: 'Lavanda', bg: '#F4F0FB', ink: '#241A39', accent: '#6D4BB8', soft: '#DFD5F3' },
  carbon: { label: 'Carbón', bg: '#F3F2EF', ink: '#121212', accent: '#121212', soft: '#E1DFDA' },
};

// Cada estilo combina dos tipografías de Google Fonts y un lenguaje de formas.
// cw: ancho medio de un carácter en relación al tamaño (para ajustar el texto sin medirlo).
export const STYLES = {
  calido: { label: 'Cálido artesanal', head: { family: 'Bitter', weight: 700 }, body: { family: 'DM Sans', weight: 500 }, cw: 0.58, upper: false, radius: 32, mark: 'subrayado' },
  editorial: { label: 'Editorial', head: { family: 'Lora', weight: 700, italic: true }, body: { family: 'Inter', weight: 500 }, cw: 0.5, upper: false, radius: 6, mark: 'color' },
  moderno: { label: 'Moderno', head: { family: 'Montserrat', weight: 800 }, body: { family: 'Inter', weight: 500 }, cw: 0.64, upper: false, radius: 999, mark: 'color' },
  audaz: { label: 'Audaz', head: { family: 'Anton', weight: 400 }, body: { family: 'Inter', weight: 600 }, cw: 0.44, upper: true, radius: 0, mark: 'bloque' },
  clasico: { label: 'Clásico', head: { family: 'Crimson Text', weight: 700 }, body: { family: 'Source Sans 3', weight: 600 }, cw: 0.47, upper: false, radius: 4, mark: 'color' },
  divertido: { label: 'Divertido', head: { family: 'Archivo Black', weight: 400 }, body: { family: 'Poppins', weight: 600 }, cw: 0.66, upper: false, radius: 40, mark: 'bloque' },
};

// Punto de partida según el rubro (el dueño lo cambia en Perfil de marca).
export const RUBRO_DEFAULTS = {
  cocina: { style: 'calido', palette: 'terracota' },
  belleza: { style: 'editorial', palette: 'frutilla' },
  regalos: { style: 'divertido', palette: 'frutilla' },
  servicios: { style: 'moderno', palette: 'oceano' },
  eventos: { style: 'editorial', palette: 'noche' },
  oficios: { style: 'audaz', palette: 'limon' },
  optica: { style: 'clasico', palette: 'oceano' },
  otro: { style: 'moderno', palette: 'terracota' },
};

export const TEMPLATES = {
  foto: { label: 'Foto protagonista', photo: true },
  marco: { label: 'Editorial con marco', photo: true },
  dividido: { label: 'Foto y color', photo: true },
  afiche: { label: 'Afiche tipográfico' },
  lista: { label: 'Lista de detalles' },
  fecha: { label: 'Fecha especial' },
  oferta: { label: 'Oferta' },
  frase: { label: 'Frase de la marca' },
  consejo: { label: 'Consejo' },
};

// ---------- Utilidades de color y texto ----------

const HEX = /^#[0-9a-f]{6}$/i;
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
function lum(hex) {
  const [r, g, b] = rgb(hex).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a, b) {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}
const inkOn = (bg) => (contrast(bg, '#FFFFFF') >= contrast(bg, '#141414') ? '#FFFFFF' : '#141414');
function mix(a, b, t) {
  const [x, y] = [rgb(a), rgb(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}
const alpha = (hex, a) => { const [r, g, b] = rgb(hex); return `rgba(${r},${g},${b},${a})`; };

export function stripEmoji(s) {
  return String(s ?? '').replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}‍️]/gu, '').replace(/\s{2,}/g, ' ').trim();
}
const clip = (s, n) => { const t = stripEmoji(s); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };

// Tamaño de letra más grande que entra en `width` en `maxLines` líneas (ajuste palabra por palabra).
export function fit(text, { width, max, min = 28, maxLines, cw }) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  for (let size = max; size >= min; size -= 2) {
    const space = size * cw * 0.55;
    let lines = 1;
    let cur = 0;
    let ok = true;
    for (const w of words) {
      const ww = w.length * size * cw * 1.07;
      if (ww > width) { ok = false; break; }
      if (cur === 0) cur = ww;
      else if (cur + space + ww <= width) cur += space + ww;
      else { lines += 1; cur = ww; }
    }
    if (ok && lines <= maxLines) return size;
  }
  return min;
}

// Paleta final: la elegida, con el color de marca del dueño si cargó uno (y textos siempre legibles).
export function resolvePalette(brand = {}) {
  const base = PALETTES[brand.palette] || PALETTES.terracota;
  const p = { ...base };
  if (HEX.test(brand.color_primary || '')) p.accent = brand.color_primary;
  if (contrast(p.accent, p.bg) < 1.6) p.accent = mix(p.accent, p.ink, 0.45);
  p.accentInk = inkOn(p.accent);
  p.muted = mix(p.ink, p.bg, 0.32);
  p.line = alpha(p.ink, 0.14);
  // Color de resaltado sobre foto oscurecida: el de marca si se lee bien, si no blanco cálido.
  p.onPhoto = contrast(p.accent, '#1A1A1A') >= 3.2 ? p.accent : '#FFE7C2';
  return p;
}

export function resolveStyle(brand = {}, rubro = 'otro') {
  const key = STYLES[brand.style] ? brand.style : (RUBRO_DEFAULTS[rubro]?.style || 'moderno');
  return { key, ...STYLES[key] };
}

export function brandDefaults(rubro = 'otro') {
  return RUBRO_DEFAULTS[rubro] || RUBRO_DEFAULTS.otro;
}

// Elige una plantilla posible con lo que hay (foto, fecha, oferta, lista).
export function validTemplate(t, d, hasPhoto) {
  const ok = (k) => {
    if (!TEMPLATES[k]) return false;
    if (TEMPLATES[k].photo && !hasPhoto) return false;
    if (k === 'fecha' && !/^\d{4}-\d{2}-\d{2}$/.test(d.fecha || '')) return false;
    if (k === 'oferta' && !d.oferta) return false;
    if (k === 'lista' && (d.lista || []).length < 2) return false;
    return true;
  };
  if (ok(t)) return t;
  const order = hasPhoto ? ['foto', 'marco', 'dividido', 'afiche'] : ['afiche', 'lista', 'frase'];
  return order.find(ok) || 'afiche';
}

// Plantillas alternativas para mostrarle al dueño (la elegida primero).
export function alternatives(d, hasPhoto, current, n = 4) {
  const pool = hasPhoto ? ['foto', 'marco', 'dividido', 'afiche', 'lista', 'oferta', 'fecha'] : ['afiche', 'lista', 'frase', 'oferta', 'fecha', 'consejo'];
  const list = [current, ...pool.filter((k) => k !== current)].filter((k) => validTemplate(k, d, hasPhoto) === k);
  return [...new Set(list)].slice(0, n);
}

// ---------- Datos que necesita una plantilla ----------

// content: lo que escribió la IA (content.diseno + textos); product: { name, price }; brand: perfil de marca.
export function designData({ content = {}, product = null, brand = {}, bakeryName = '', rubro = 'otro', logo = null, photo = null, template = null }) {
  const raw = content.diseno || {};
  const d = {
    titular: clip(raw.titular || content.ganchos?.[0] || content.titulo || product?.name || bakeryName, 80),
    destacado: clip(raw.destacado || '', 40),
    bajada: clip(raw.bajada || '', 110),
    etiqueta: clip(raw.etiqueta || '', 22),
    llamado: clip(raw.llamado || 'Pedilo por mensaje', 28),
    lista: (Array.isArray(raw.lista) ? raw.lista : []).map((x) => clip(x, 34)).filter(Boolean).slice(0, 4),
    fecha: raw.fecha || null,
    oferta: clip(raw.oferta || '', 14),
    vigencia: clip(raw.vigencia || '', 40),
  };
  const hasPhoto = !!photo;
  const tpl = validTemplate(template || raw.plantilla, d, hasPhoto);
  return {
    d,
    tpl,
    photo,
    logo,
    hasPhoto,
    product: product ? { name: clip(product.name, 40), price: Number(product.price) > 0 ? money(product.price) : null } : null,
    brandName: clip(bakeryName, 36),
    handle: clip(brand.handle ? `@${String(brand.handle).replace(/^@+/, '')}` : '', 30),
    p: resolvePalette(brand),
    s: resolveStyle(brand, rubro),
  };
}

// ---------- Plantillas ----------

export function renderDesign(h, data, { format = 'post', slide = null, slides = null } = {}) {
  const F = FORMATS[format] || FORMATS.post;
  const { p, s } = data;
  // position relative por defecto: el contenido se pinta encima de las formas decorativas (igual que en next/og).
  const X = (style, ...children) => h('div', { style: { display: 'flex', position: 'relative', ...style } }, ...children.filter((c) => c !== null && c !== undefined && c !== false));
  const T = (style, text) => h('div', { style: { display: 'flex', ...style } }, text);
  const headFont = { fontFamily: s.head.family, fontWeight: s.head.weight, fontStyle: s.head.italic ? 'italic' : 'normal' };
  const bodyFont = { fontFamily: s.body.family, fontWeight: s.body.weight };
  const W = F.W;
  const inner = W - F.side * 2;
  const up = (t) => (s.upper ? String(t).toUpperCase() : t);

  // Titular con palabra destacada, según el estilo (color, bloque o subrayado).
  function Headline(text, { width = inner, maxLines = 3, max = 110, min = 44, color = p.ink, hi = p.accent, hiInk = p.accentInk, align = 'left' } = {}) {
    const t = up(text);
    const size = fit(t, { width, max, min, maxLines, cw: s.cw });
    const marked = new Set(up(data.d.destacado || '').toLowerCase().split(/\s+/).filter(Boolean));
    const words = t.split(/\s+/).filter(Boolean);
    return X({ flexWrap: 'wrap', width, justifyContent: align === 'center' ? 'center' : 'flex-start', ...headFont, fontSize: size, lineHeight: 1.04, color, letterSpacing: s.upper ? 1 : -0.5 },
      ...words.map((w, i) => {
        const isHi = marked.has(w.toLowerCase().replace(/[.,!?¡¿:;]/g, '')) || marked.has(w.toLowerCase());
        const gap = i < words.length - 1 ? size * 0.26 : 0;
        if (!isHi) return T({ marginRight: gap }, w);
        if (s.mark === 'bloque') return T({ marginRight: gap, background: hi, color: hiInk, padding: `0 ${size * 0.12}px`, borderRadius: s.radius > 100 ? 12 : Math.min(s.radius, 12) }, w);
        if (s.mark === 'subrayado') return T({ marginRight: gap, color: hi, borderBottom: `${Math.max(6, size * 0.08)}px solid ${hi}`, paddingBottom: 2 }, w);
        return T({ marginRight: gap, color: hi }, w);
      }));
  }

  const Pill = (text, { bg = p.accent, color = p.accentInk, size = 26, rotate = 0 } = {}) => T({
    ...bodyFont, fontWeight: 700, fontSize: size, letterSpacing: 2.5, textTransform: 'uppercase', background: bg, color,
    padding: `${size * 0.45}px ${size * 0.9}px`, borderRadius: s.radius >= 999 ? 999 : Math.max(s.radius, 8), transform: rotate ? `rotate(${rotate}deg)` : undefined,
  }, text);

  function Mark({ color = p.ink, size = 30 } = {}) {
    const name = data.handle || data.brandName;
    return X({ alignItems: 'center' },
      data.logo ? h('img', { src: data.logo, width: size * 1.9, height: size * 1.9, style: { width: size * 1.9, height: size * 1.9, borderRadius: 999, objectFit: 'cover', marginRight: 14 } }) : null,
      T({ ...bodyFont, fontWeight: 700, fontSize: size, color, letterSpacing: 0.5 }, name));
  }

  const Price = ({ color = p.ink, size = 44 } = {}) => (data.product?.price ? T({ ...bodyFont, fontWeight: 800, fontSize: size, color }, data.product.price) : null);
  const Cta = ({ color = p.ink, size = 32 } = {}) => T({ ...bodyFont, fontSize: size, color }, `${data.d.llamado} →`);
  const Bajada = (text, { color = p.muted, size = 34, width = inner, lines = 2 } = {}) => (text ? T({ ...bodyFont, fontWeight: 500, fontSize: size, lineHeight: 1.3, color, width, marginTop: 22, maxHeight: size * 1.3 * lines, overflow: 'hidden' }, text) : null);
  const Photo = (style) => h('img', { src: data.photo, style: { position: 'absolute', objectFit: 'cover', ...style } });
  const root = (style, ...children) => X({ width: F.W, height: F.H, position: 'relative', overflow: 'hidden', background: p.bg, ...style }, ...children);

  const d = data.d;
  const tag = d.etiqueta || (data.product ? data.product.name : '');

  const templates = {
    foto: () => root({ background: '#111' },
      Photo({ top: 0, left: 0, width: F.W, height: F.H }),
      X({ position: 'absolute', left: 0, top: 0, width: F.W, height: F.H, backgroundImage: 'linear-gradient(to top, rgba(10,8,6,0.92) 0%, rgba(10,8,6,0.62) 34%, rgba(10,8,6,0) 62%)' }),
      X({ position: 'absolute', left: 0, top: 0, width: F.W, height: 260, backgroundImage: 'linear-gradient(to bottom, rgba(10,8,6,0.45), rgba(10,8,6,0))' }),
      X({ position: 'absolute', top: F.top, left: F.side, right: F.side, justifyContent: 'space-between', alignItems: 'center' },
        d.etiqueta ? Pill(d.etiqueta) : X({}), Mark({ color: '#FFFFFF', size: 28 })),
      X({ position: 'absolute', left: F.side, right: F.side, bottom: F.bottom + 8, flexDirection: 'column' },
        Headline(d.titular, { color: '#FFFFFF', hi: p.onPhoto, hiInk: inkOn(p.onPhoto), max: 112, maxLines: 3 }),
        Bajada(d.bajada, { color: 'rgba(255,255,255,0.86)' }),
        X({ marginTop: 40, alignItems: 'center' },
          data.product?.price ? T({ ...bodyFont, fontWeight: 800, fontSize: 40, background: '#FFFFFF', color: '#141414', padding: '14px 30px', borderRadius: s.radius >= 999 ? 999 : Math.max(10, s.radius), marginRight: 26 }, data.product.price) : null,
          Cta({ color: '#FFFFFF', size: 32 })))),

    marco: () => root({ flexDirection: 'column', padding: `${F.side}px` },
      X({ position: 'relative', width: inner, height: Math.round(F.H * 0.55), borderRadius: s.radius >= 999 ? 48 : s.radius, overflow: 'hidden' },
        Photo({ top: 0, left: 0, width: inner, height: Math.round(F.H * 0.55) }),
        d.etiqueta ? X({ position: 'absolute', top: 28, left: 28 }, Pill(d.etiqueta, { size: 24 })) : null),
      X({ flexDirection: 'column', marginTop: 44, flexGrow: 1 },
        data.product ? T({ ...bodyFont, fontWeight: 700, fontSize: 24, letterSpacing: 4, textTransform: 'uppercase', color: p.accent, marginBottom: 14 }, data.product.name) : null,
        Headline(d.titular, { max: 86, maxLines: 2, min: 40 }),
        Bajada(d.bajada, { size: 30, lines: 2 })),
      X({ justifyContent: 'space-between', alignItems: 'center', borderTop: `2px solid ${p.line}`, paddingTop: 26 },
        X({ alignItems: 'center' }, Price({ color: p.accent, size: 40 }), data.product?.price ? T({ width: 26 }, '') : null, Cta({ size: 28, color: p.ink })),
        Mark({ size: 24, color: p.muted }))),

    dividido: () => {
      const ph = Math.round(F.H * 0.56);
      return root({ flexDirection: 'column', background: p.accent },
        X({ position: 'relative', width: F.W, height: ph }, Photo({ top: 0, left: 0, width: F.W, height: ph })),
        X({ flexDirection: 'column', padding: `56px ${F.side}px ${F.bottom}px`, flexGrow: 1 },
          T({ ...bodyFont, fontWeight: 700, fontSize: 24, letterSpacing: 4, textTransform: 'uppercase', color: alpha(p.accentInk, 0.8), marginBottom: 16 }, tag),
          Headline(d.titular, { color: p.accentInk, hi: p.accentInk, hiInk: p.accent, max: 84, maxLines: 3, width: inner - 230 }),
          X({ flexGrow: 1 }),
          X({ justifyContent: 'space-between', alignItems: 'center' }, Cta({ color: p.accentInk, size: 30 }), Mark({ color: p.accentInk, size: 24 }))),
        data.product?.price ? X({ position: 'absolute', right: F.side - 10, top: ph - 120, width: 240, height: 240, borderRadius: 999, background: p.bg, alignItems: 'center', justifyContent: 'center', flexDirection: 'column', transform: 'rotate(-8deg)', border: `6px solid ${p.accent}` },
          T({ ...bodyFont, fontWeight: 700, fontSize: 22, letterSpacing: 3, textTransform: 'uppercase', color: p.muted }, 'precio'),
          T({ ...headFont, fontSize: data.product.price.length > 9 ? 40 : 48, color: p.ink }, data.product.price)) : null);
    },

    afiche: () => root({ flexDirection: 'column', padding: `${F.top}px ${F.side}px ${F.bottom}px` },
      X({ position: 'absolute', width: 980, height: 980, borderRadius: 999, background: p.soft, right: -380, top: -300 }),
      X({ position: 'absolute', width: 150, height: 150, borderRadius: 999, background: p.accent, opacity: 0.9, right: -50, bottom: F.bottom + 170 }),
      X({ justifyContent: 'space-between', alignItems: 'center' }, tag ? Pill(tag, { rotate: -3 }) : X({}), Mark({ size: 26 })),
      X({ flexGrow: 1, flexDirection: 'column', justifyContent: 'center' },
        Headline(d.titular, { max: F.H > 1500 ? 150 : 132, maxLines: 4, min: 60 }),
        Bajada(d.bajada, { size: 36, lines: 3, color: p.muted })),
      X({ background: p.ink, borderRadius: s.radius >= 999 ? 999 : Math.max(s.radius, 10), padding: '26px 36px', justifyContent: 'space-between', alignItems: 'center' },
        X({ alignItems: 'center' },
          data.product ? T({ ...bodyFont, fontWeight: 700, fontSize: 30, color: p.bg, marginRight: 18 }, data.product.name) : null,
          Price({ color: contrast(p.accent, p.ink) >= 3 ? p.accent : p.soft, size: 36 })),
        Cta({ color: p.bg, size: 28 }))),

    lista: () => root({ flexDirection: 'column', padding: `${F.top}px ${F.side}px ${F.bottom}px` },
      data.photo ? X({ position: 'absolute', right: F.side, top: F.top, width: 300, height: 300, borderRadius: 999, overflow: 'hidden', border: `8px solid ${p.soft}` }, Photo({ top: 0, left: 0, width: 300, height: 300 })) : X({ position: 'absolute', right: -120, top: -120, width: 460, height: 460, borderRadius: 999, background: p.soft }),
      T({ ...bodyFont, fontWeight: 700, fontSize: 24, letterSpacing: 4, textTransform: 'uppercase', color: p.accent, marginBottom: 18 }, d.etiqueta || 'Qué tiene'),
      Headline(d.titular, { max: 104, maxLines: 3, width: data.photo ? inner - 330 : inner - 120 }),
      X({ flexDirection: 'column', justifyContent: 'center', flexGrow: 1 },
        ...d.lista.map((it, i) => X({ alignItems: 'center', paddingTop: 34, paddingBottom: 34, borderBottom: i < d.lista.length - 1 ? `2px solid ${p.line}` : 'none' },
          X({ width: 84, height: 84, borderRadius: 999, background: p.accent, color: p.accentInk, alignItems: 'center', justifyContent: 'center', ...headFont, fontStyle: 'normal', fontSize: 42, marginRight: 34 }, String(i + 1)),
          T({ ...bodyFont, fontSize: 48, fontWeight: 600, color: p.ink, width: inner - 120 }, it)))),
      X({ justifyContent: 'space-between', alignItems: 'center' }, X({ alignItems: 'center' }, Price({ color: p.accent, size: 42 }), data.product?.price ? T({ width: 24 }, '') : null, Cta({ size: 28 })), Mark({ size: 24, color: p.muted }))),

    fecha: () => {
      const [y, m, dd] = String(d.fecha).split('-').map(Number);
      const mes = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'].at(m - 1) || '';
      return root({ flexDirection: 'column', padding: `${F.top}px ${F.side}px ${F.bottom}px` },
        X({ position: 'absolute', left: 0, bottom: 0, width: F.W, height: F.bottom + 150, background: p.soft }),
        X({ justifyContent: 'space-between', alignItems: 'flex-start' },
          X({ flexDirection: 'column', width: 330, borderRadius: s.radius >= 999 ? 40 : Math.max(s.radius, 12), overflow: 'hidden', transform: 'rotate(-4deg)', boxShadow: '0 18px 40px rgba(0,0,0,0.18)' },
            T({ background: p.accent, color: p.accentInk, ...bodyFont, fontWeight: 800, fontSize: 40, letterSpacing: 6, justifyContent: 'center', padding: '18px 0' }, mes),
            T({ background: '#FFFFFF', color: '#141414', ...headFont, fontStyle: 'normal', fontSize: 190, lineHeight: 1, justifyContent: 'center', padding: '20px 0 26px' }, String(dd || ''))),
          Mark({ size: 26 })),
        X({ flexDirection: 'column', justifyContent: 'center', flexGrow: 1, paddingBottom: 60 },
          d.etiqueta ? T({ ...bodyFont, fontWeight: 700, fontSize: 26, letterSpacing: 4, textTransform: 'uppercase', color: p.accent, marginBottom: 18 }, d.etiqueta) : null,
          Headline(d.titular, { max: 112, maxLines: 3 }),
          Bajada(d.bajada, { size: 34 })),
        X({ alignItems: 'center' }, Pill(d.llamado, { size: 26 }), data.product?.price ? T({ ...bodyFont, fontSize: 30, color: p.ink, marginLeft: 26 }, `${data.product.name} · ${data.product.price}`) : null));
    },

    oferta: () => root({ flexDirection: 'column', background: p.accent, padding: `${F.top}px ${F.side}px ${F.bottom}px` },
      X({ justifyContent: 'space-between', alignItems: 'center' }, T({ ...bodyFont, fontWeight: 700, fontSize: 26, letterSpacing: 4, textTransform: 'uppercase', color: p.accentInk }, d.etiqueta || 'Promo'), Mark({ size: 26, color: p.accentInk })),
      X({ flexGrow: 1, alignItems: 'center', justifyContent: 'center' },
        X({ width: 560, height: 560, borderRadius: 999, background: p.bg, alignItems: 'center', justifyContent: 'center', flexDirection: 'column', transform: 'rotate(-6deg)', boxShadow: '0 24px 60px rgba(0,0,0,0.22)' },
          T({ ...headFont, fontStyle: 'normal', fontSize: fit(up(d.oferta), { width: 400, max: 160, min: 56, maxLines: 1, cw: s.cw }), color: p.ink, lineHeight: 1 }, up(d.oferta)),
          data.product ? T({ ...bodyFont, fontSize: 30, color: p.muted, marginTop: 14 }, data.product.name) : null)),
      Headline(d.titular, { color: p.accentInk, hi: p.accentInk, hiInk: p.accent, max: 80, maxLines: 2 }),
      X({ marginTop: 26, justifyContent: 'space-between', alignItems: 'center' },
        T({ ...bodyFont, fontSize: 30, color: alpha(p.accentInk, 0.85) }, d.vigencia || ''),
        Cta({ color: p.accentInk, size: 30 }))),

    frase: () => root({ flexDirection: 'column', background: p.ink, padding: `${F.top}px ${F.side}px ${F.bottom}px` },
      T({ ...headFont, fontStyle: 'normal', fontSize: 320, lineHeight: 0.8, color: p.accent === p.ink ? p.soft : p.accent, height: 220 }, '“'),
      X({ flexGrow: 1, flexDirection: 'column', justifyContent: 'center' },
        Headline(d.titular, { color: p.bg, hi: contrast(p.accent, p.ink) >= 3 ? p.accent : p.soft, hiInk: p.ink, max: 96, maxLines: 5 }),
        Bajada(d.bajada, { color: alpha(p.bg, 0.7), size: 34 })),
      X({ borderTop: `2px solid ${alpha(p.bg, 0.2)}`, paddingTop: 28, justifyContent: 'space-between', alignItems: 'center' }, Mark({ color: p.bg, size: 26 }), data.product ? T({ ...bodyFont, fontSize: 28, color: alpha(p.bg, 0.75) }, data.product.name) : null)),

    consejo: () => root({ flexDirection: 'column', background: p.soft, padding: `${F.top}px ${F.side}px ${F.bottom}px` },
      X({ justifyContent: 'space-between', alignItems: 'center' }, Pill(d.etiqueta || 'Consejo', { size: 24 }), Mark({ size: 24 })),
      X({ flexGrow: 1, flexDirection: 'column', justifyContent: 'center' },
        Headline(d.titular, { max: 100, maxLines: 4 }),
        d.bajada ? X({ marginTop: 34, borderLeft: `8px solid ${p.accent}`, paddingLeft: 30 }, T({ ...bodyFont, fontSize: 38, lineHeight: 1.35, color: p.ink }, d.bajada)) : null),
      T({ ...bodyFont, fontSize: 28, color: p.muted }, 'Guardalo para tenerlo a mano')),
  };

  // Carrusel e historias: la primera placa es la portada; las del medio, contenido numerado; la última, el llamado.
  if (slides && slide !== null && slide > 0) {
    const n = slides.length + 1;
    const i = slide + 1;
    const pl = slides[slide - 1] || {};
    const last = i === n;
    const bg = last ? p.accent : (i % 2 ? p.bg : p.soft);
    const ink = last ? p.accentInk : p.ink;
    const dots = X({ alignItems: 'center' }, ...Array.from({ length: n }, (_, k) => X({ width: k + 1 === i ? 34 : 12, height: 12, borderRadius: 999, background: k + 1 === i ? (last ? p.accentInk : p.accent) : alpha(ink, 0.22), marginRight: 10 })));
    return root({ flexDirection: 'column', background: bg, padding: `${F.top}px ${F.side}px ${F.bottom}px` },
      X({ justifyContent: 'space-between', alignItems: 'baseline' },
        X({ alignItems: 'baseline' }, T({ ...headFont, fontStyle: 'normal', fontSize: 96, color: last ? p.accentInk : p.accent, lineHeight: 1 }, String(i).padStart(2, '0')), T({ ...bodyFont, fontSize: 34, color: alpha(ink, 0.5), marginLeft: 8 }, `/${String(n).padStart(2, '0')}`)),
        Mark({ size: 24, color: alpha(ink, 0.7) })),
      X({ flexGrow: 1, flexDirection: 'column', justifyContent: 'center' },
        Headline(clip(pl.titulo, 70), { color: ink, hi: last ? ink : p.accent, max: F.H > 1500 ? 116 : 100, maxLines: 4 }),
        pl.texto ? T({ ...bodyFont, fontWeight: 500, fontSize: F.H > 1500 ? 46 : 40, lineHeight: 1.38, color: alpha(ink, 0.84), marginTop: 30, width: inner }, clip(pl.texto, 260)) : null,
        last && data.product?.price ? X({ marginTop: 40, alignItems: 'center' }, T({ ...bodyFont, fontWeight: 800, fontSize: 40, background: p.accentInk, color: p.accent, padding: '14px 30px', borderRadius: 999, marginRight: 24 }, data.product.price), Cta({ color: p.accentInk, size: 32 })) : null),
      X({ justifyContent: 'space-between', alignItems: 'center' }, dots, last ? null : T({ ...bodyFont, fontSize: 28, color: alpha(ink, 0.6) }, 'Deslizá →')));
  }

  return (templates[data.tpl] || templates.afiche)();
}

// ---------- Tipografías para next/og (Google Fonts, solo los caracteres usados) ----------

export function fontSpecs(style) {
  const out = [style.head, { ...style.body }, { ...style.body, weight: 700 }, { ...style.body, weight: 800 }];
  const seen = new Set();
  return out.filter((f) => { const k = `${f.family}|${f.weight}|${f.italic ? 1 : 0}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

export async function loadFonts(style, text) {
  const chars = `${[...new Set(String(text))].join('')}0123456789$.,→“%/-`;
  const one = async (f) => {
    const axis = f.italic ? `ital,wght@1,${f.weight}` : `wght@${f.weight}`;
    const url = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(f.family).replace(/%20/g, '+')}:${axis}&text=${encodeURIComponent(chars)}`;
    try {
      const css = await (await fetch(url, { signal: AbortSignal.timeout(6000) })).text();
      const src = css.match(/src: url\((.+?)\) format\('(opentype|truetype)'\)/);
      if (!src) return null;
      const data = await (await fetch(src[1], { signal: AbortSignal.timeout(6000) })).arrayBuffer();
      return { name: f.family, data, weight: f.weight, style: f.italic ? 'italic' : 'normal' };
    } catch {
      return null;
    }
  };
  return (await Promise.all(fontSpecs(style).map(one))).filter(Boolean);
}

// Texto visible de un diseño (para pedir solo esos caracteres a Google Fonts).
export function designText(data, slides = []) {
  const d = data.d;
  return [d.titular, d.bajada, d.etiqueta, d.llamado, d.oferta, d.vigencia, ...(d.lista || []), data.product?.name, data.product?.price, data.brandName, data.handle,
    'precio Qué tiene Consejo Guardalo para tenerlo a mano Deslizá Promo ENEFBMRYJUNLGOSPCTVDI',
    ...slides.flatMap((x) => [x.titulo, x.texto])].join(' ');
}
