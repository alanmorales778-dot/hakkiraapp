// Carrito del link del cliente. Viaja en la dirección (?carrito=…) y se recuerda en el navegador:
// producto.cantidad.opciones~producto.cantidad.opciones  (opciones: grupo-elección_grupo-elección)
export const MAX_LINES = 12;
export const MAX_QTY = 50;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const clampQty = (n) => Math.max(1, Math.min(MAX_QTY, Math.floor(Number(n)) || 1));
const optsKey = (o) => Object.entries(o || {}).filter(([, v]) => v !== '' && v !== null && v !== undefined).sort(([a], [b]) => a - b).map(([g, c]) => `${g}-${c}`).join('_');

export function encodeCart(lines) {
  return (lines || []).map((l) => `${l.p}.${clampQty(l.q)}.${optsKey(l.o)}`).join('~');
}

// Lee el carrito y junta los renglones repetidos (mismo producto con las mismas opciones).
export function parseCart(text) {
  const out = [];
  for (const part of String(text || '').slice(0, 2000).split('~')) {
    const [p, q, opts = ''] = part.split('.');
    if (!UUID.test(p || '')) continue;
    const o = {};
    for (const x of opts.split('_')) {
      const m = x.match(/^(\d{1,2})-(\d{1,2})$/);
      if (m) o[Number(m[1])] = Number(m[2]);
    }
    const same = out.find((l) => l.p === p && optsKey(l.o) === optsKey(o));
    if (same) same.q = clampQty(same.q + clampQty(q));
    else if (out.length < MAX_LINES) out.push({ p, q: clampQty(q), o });
  }
  return out;
}
