'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { saveTryon } from '../media-actions';
import { useUploader } from './media-manager';

// Saca el fondo de una foto del armazón de frente. El fondo de una foto real casi nunca es parejo
// (degradé de luz, sombra abajo), así que se calcula como un degradé entre las 4 esquinas y cada
// punto se compara con el fondo que le toca. Las sombras grises se toman como fondo. Lo que queda
// del color del fondo (también dentro de los cristales) se vuelve transparente. Recorta lo que sobra.
export async function cutoutFrame(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0, w, h);
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  // Color de cada esquina: promedio de un bloque del 5 % del lado.
  const B = Math.max(8, Math.round(Math.min(w, h) * 0.05));
  const corner = (x0, y0) => {
    let r = 0, g = 0, b = 0, n = 0;
    for (let y = y0; y < y0 + B; y++) for (let x = x0; x < x0 + B; x++) {
      const k = (y * w + x) * 4; r += d[k]; g += d[k + 1]; b += d[k + 2]; n++;
    }
    return [r / n, g / n, b / n];
  };
  const tl = corner(0, 0), tr = corner(w - B, 0), bl = corner(0, h - B), br = corner(w - B, h - B);
  const HARD = 30, SOFT = 70;
  let minX = w, minY = h, maxX = 0, maxY = 0;
  for (let y = 0; y < h; y++) {
    const v = y / (h - 1);
    for (let x = 0; x < w; x++) {
      const u = x / (w - 1);
      const k = (y * w + x) * 4;
      const bg0 = (1 - u) * (1 - v) * tl[0] + u * (1 - v) * tr[0] + (1 - u) * v * bl[0] + u * v * br[0];
      const bg1 = (1 - u) * (1 - v) * tl[1] + u * (1 - v) * tr[1] + (1 - u) * v * bl[1] + u * v * br[1];
      const bg2 = (1 - u) * (1 - v) * tl[2] + u * (1 - v) * tr[2] + (1 - u) * v * bl[2] + u * v * br[2];
      const dist = Math.hypot(d[k] - bg0, d[k + 1] - bg1, d[k + 2] - bg2);
      // Sombra: más oscura que el fondo pero gris (sin color).
      const lum = (d[k] + d[k + 1] + d[k + 2]) / 3, bgl = (bg0 + bg1 + bg2) / 3;
      const sat = Math.max(d[k], d[k + 1], d[k + 2]) - Math.min(d[k], d[k + 1], d[k + 2]);
      const shadow = lum < bgl && lum > bgl * 0.55 && sat < 14 ? (bgl - lum) * 0.9 : 0;
      const eff = Math.max(0, dist - shadow);
      const a = eff <= HARD ? 0 : eff >= SOFT ? 255 : Math.round(((eff - HARD) / (SOFT - HARD)) * 255);
      d[k + 3] = a;
      if (a > 160) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
    }
  }
  if (maxX <= minX || maxY <= minY) throw new Error('No encontramos el armazón en la foto. Sacala sobre un fondo liso y que se vea entero.');
  const coverage = ((maxX - minX) * (maxY - minY)) / (w * h);
  if (coverage > 0.97) throw new Error('El fondo no es liso. Sacá la foto sobre una hoja blanca, sin sombras fuertes.');

  // Reflejo o sombra sobre la mesa: piezas sueltas que quedan enteras por debajo del armazón.
  // Se arma un mapa chico (1 de cada 3 px) con lo bien opaco y se busca la pieza más grande.
  const S = 3, gw = Math.ceil(w / S), gh = Math.ceil(h / S);
  const cell = new Int32Array(gw * gh).fill(-1);
  const solid = (gx, gy) => d[(Math.min(h - 1, gy * S + 1) * w + Math.min(w - 1, gx * S + 1)) * 4 + 3] > 200;
  const parts = [];
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    if (cell[gy * gw + gx] !== -1 || !solid(gx, gy)) continue;
    const id = parts.length, part = { n: 0, minY: gy }, stack = [gy * gw + gx];
    cell[gy * gw + gx] = id;
    while (stack.length) {
      const q = stack.pop(), qx = q % gw, qy = (q - qx) / gw;
      part.n++; if (qy < part.minY) part.minY = qy;
      for (const [nx, ny] of [[qx + 1, qy], [qx - 1, qy], [qx, qy + 1], [qx, qy - 1], [qx + 1, qy + 1], [qx - 1, qy - 1], [qx + 1, qy - 1], [qx - 1, qy + 1]]) {
        if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
        const nq = ny * gw + nx;
        if (cell[nq] === -1 && solid(nx, ny)) { cell[nq] = id; stack.push(nq); }
      }
    }
    parts.push(part);
  }
  const main = parts.reduce((m, q) => (!m || q.n > m.n ? q : m), null);
  if (main) {
    let mainMaxY = 0;
    for (let i = 0; i < cell.length; i++) if (cell[i] >= 0 && parts[cell[i]] === main) mainMaxY = Math.max(mainMaxY, Math.floor(i / gw));
    const lowCut = (mainMaxY + 1) * S;
    // Debajo del armazón solo se borra lo que está separado (las piezas que tocan el armazón quedan).
    for (let y = lowCut; y < h; y++) for (let x = 0; x < w; x++) {
      const id = cell[Math.min(gh - 1, Math.floor(y / S)) * gw + Math.min(gw - 1, Math.floor(x / S))];
      if (id < 0 || parts[id] !== main) d[(y * w + x) * 4 + 3] = 0;
    }
    maxY = Math.min(maxY, lowCut + S);
  }

  // Altura de los ojos: el medio del frente del armazón, medido sin las puntas (22–78 % del ancho),
  // así las patillas levantadas no lo suben. El probador pone esa línea a la altura de los ojos.
  const fw = maxX - minX;
  let fTop = h, fBot = 0;
  for (let y = minY; y <= maxY; y++) {
    for (let x = Math.round(minX + fw * 0.22); x <= minX + fw * 0.78; x += 2) {
      if (d[(y * w + x) * 4 + 3] > 160) { if (y < fTop) fTop = y; if (y > fBot) fBot = y; break; }
    }
  }
  const eyeY = fBot > fTop ? (fTop + fBot) / 2 : (minY + maxY) / 2;

  ctx.putImageData(img, 0, 0);
  const pad = 6;
  const cx = Math.max(0, minX - pad), cy = Math.max(0, minY - pad);
  const cw = Math.min(w - cx, maxX - minX + pad * 2), ch = Math.min(h - cy, maxY - minY + pad * 2);
  const eye = eyeY - cy;
  const top = Math.max(0, Math.round((ch - eye) * (0.47 / 0.53) - eye));
  const bottom = Math.max(0, Math.round(eye / 0.47 - ch - top));
  const out = document.createElement('canvas');
  out.width = cw; out.height = ch + top + bottom;
  out.getContext('2d').drawImage(c, cx, cy, cw, ch, 0, top, cw, ch);
  const blob = await new Promise((res) => out.toBlob(res, 'image/png'));
  return new File([blob], 'armazon.png', { type: 'image/png' });
}

export default function TryonManager({ productId, current }) {
  const router = useRouter();
  const upload = useUploader();
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null);

  async function take(file) {
    if (!file) return;
    setError('');
    setBusy(true);
    try {
      const png = await cutoutFrame(file);
      setPreview(URL.createObjectURL(png));
      const path = await upload(productId, 'tryon', png, 'png');
      const r = await saveTryon(productId, path);
      if (r.error) throw new Error(r.error);
      router.refresh();
    } catch (e) {
      setError(e.message || 'No se pudo procesar la foto.');
    }
    setBusy(false);
    if (input.current) input.current.value = '';
  }

  const img = preview || current;
  return (
    <div className="tryon-mgr">
      <div className="tryon-steps">
        <h3 style={{ margin: 0 }}>Probador virtual</h3>
        <p className="muted" style={{ margin: '2px 0 10px', fontSize: 13 }}>Tu cliente se los prueba con la cámara del celular, desde tu link. Para que funcione:</p>
        <ol className="muted" style={{ fontSize: 13, margin: 0, paddingLeft: 18 }}>
          <li>Apoyá el armazón abierto sobre una hoja blanca (si es blanco, usá un fondo oscuro).</li>
          <li>Sacale una foto bien de frente, desde arriba, sin sombras fuertes.</li>
          <li>Subila acá: le sacamos el fondo solos.</li>
        </ol>
        <div className="row" style={{ marginTop: 12 }}>
          <button type="button" className="btn small" onClick={() => input.current?.click()} disabled={busy}>{busy ? 'Procesando…' : img ? 'Cambiar foto del armazón' : 'Subir foto del armazón'}</button>
          {current && !busy && <button type="button" className="btn ghost small" onClick={async () => { await saveTryon(productId, null); setPreview(null); router.refresh(); }}>Quitar</button>}
        </div>
        {error && <p className="hint err" role="alert">{error}</p>}
      </div>
      <div className="tryon-preview" aria-label="Vista del armazón sin fondo">
        {img ? <img src={img} alt="Armazón sin fondo" /> : <span className="muted" style={{ fontSize: 13 }}>Acá vas a ver el armazón sin fondo</span>}
      </div>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/heic" hidden onChange={(e) => take(e.target.files?.[0])} />
    </div>
  );
}
