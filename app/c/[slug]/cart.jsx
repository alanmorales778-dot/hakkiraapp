'use client';

// Carrito del link: vive en este navegador hasta que el pedido se envía. Los precios que se ven acá
// son una guía; el total que vale lo calcula el servidor en «Tu pedido».
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { encodeCart, parseCart, MAX_LINES } from '@/lib/cart';

const keyOf = (slug) => `hk-carrito-${slug}`;
const fmt = (n) => '$ ' + Math.round(n).toLocaleString('es-AR');
const DAYS = 3 * 86400000;

function load(slug) {
  try {
    const d = JSON.parse(localStorage.getItem(keyOf(slug)) || 'null');
    return d && Date.now() - d.at < DAYS ? { code: d.code || '', prices: d.prices || {} } : { code: '', prices: {} };
  } catch { return { code: '', prices: {} }; }
}
function store(slug, code, prices) {
  try {
    if (code) localStorage.setItem(keyOf(slug), JSON.stringify({ code, prices, at: Date.now() }));
    else localStorage.removeItem(keyOf(slug));
  } catch {}
}
const lineKey = (l) => encodeCart([{ ...l, q: 1 }]);
function totals({ code, prices }) {
  const lines = parseCart(code);
  return { n: lines.reduce((t, l) => t + l.q, 0), total: lines.reduce((t, l) => t + l.q * (prices[lineKey(l)] || 0), 0), count: lines.length };
}
const hrefOf = (slug, code) => `/c/${slug}?carrito=${encodeURIComponent(code)}`;

// En el producto. Con el carrito vacío es un botón secundario («Sumar otro producto»); si ya hay algo
// elegido, pasa a ser lo principal y se esconden fecha y datos: se piden una sola vez al final.
export function AddToCart({ slug, product, deltas, qty }) {
  const ref = useRef(null);
  const router = useRouter();
  const [cart, setCart] = useState({ code: '', prices: {} });
  const [error, setError] = useState('');
  const has = !!cart.code;
  useEffect(() => setCart(load(slug)), [slug]);
  useEffect(() => { ref.current?.closest('form')?.setAttribute('data-cart', has ? 'on' : 'off'); }, [has]);

  function add() {
    const form = ref.current.closest('form');
    const o = {};
    let price = product.price;
    for (let gi = 0; gi < deltas.length; gi++) {
      const el = form.elements[`opt_${gi}`];
      if (!el) continue;
      if (!el.reportValidity()) return;
      if (el.value !== '') { o[gi] = Number(el.value); price += deltas[gi][o[gi]] || 0; }
    }
    const now = load(slug);
    const line = { p: product.id, q: qty, o };
    const known = parseCart(now.code).some((l) => lineKey(l) === lineKey(line));
    if (!known && parseCart(now.code).length >= MAX_LINES) { setError(`Podés pedir hasta ${MAX_LINES} productos distintos por vez.`); return; }
    const code = encodeCart(parseCart([now.code, encodeCart([line])].filter(Boolean).join('~')));
    store(slug, code, { ...now.prices, [lineKey(line)]: price });
    router.push(`/c/${slug}`);
  }

  const t = totals(cart);
  return (
    <div ref={ref} className="add-cart">
      {has ? (
        <>
          <button type="button" className="btn block large" onClick={add}>Sumar a mi pedido</button>
          <Link className="btn secondary block" href={hrefOf(slug, cart.code)}>Ver mi pedido ({t.n})</Link>
        </>
      ) : (
        <button type="button" className="btn secondary block" onClick={add}>+ Sumar y elegir otro producto</button>
      )}
      {error && <p className="hint err" role="alert">{error}</p>}
    </div>
  );
}

// En la vidriera: barra fija con lo que lleva elegido.
export function CartBar({ slug }) {
  const [cart, setCart] = useState({ code: '', prices: {} });
  useEffect(() => {
    const read = () => setCart(load(slug));
    read();
    window.addEventListener('pageshow', read);
    return () => window.removeEventListener('pageshow', read);
  }, [slug]);
  if (!cart.code) return null;
  const t = totals(cart);
  return (
    <div className="cart-bar">
      <Link className="btn large block" href={hrefOf(slug, cart.code)}>
        <span>Ver mi pedido · {t.n} {t.n === 1 ? 'producto' : 'productos'}</span>
        <span className="num">{fmt(t.total)}</span>
      </Link>
    </div>
  );
}

// En «Tu pedido»: lo que calculó el servidor pasa a ser lo guardado (cantidades, precios al día).
export function CartSync({ slug, code, prices }) {
  const text = JSON.stringify(prices);
  useEffect(() => store(slug, code, JSON.parse(text)), [slug, code, text]);
  return null;
}

export function EmptyCart({ slug }) {
  const router = useRouter();
  return <button type="button" className="btn ghost small" onClick={() => { store(slug, ''); router.push(`/c/${slug}`); }}>Vaciar</button>;
}

// Pedido enviado: se vacía el carrito, una sola vez por pedido.
export function ClearCart({ slug, orderId }) {
  useEffect(() => {
    try {
      const k = `hk-enviado-${orderId}`;
      if (localStorage.getItem(k)) return;
      localStorage.setItem(k, '1');
      localStorage.removeItem(keyOf(slug));
    } catch {}
  }, [slug, orderId]);
  return null;
}
