'use client';

import { useEffect, useRef, useState } from 'react';

const fmt = (n) => '$ ' + Math.round(Number(n) || 0).toLocaleString('es-AR');
const KEY = (slug) => `hk-asst:${slug}`;
const VKEY = 'hk-visitor';
const MAX_SECONDS = 60;

function readStore(slug) {
  try {
    const v = JSON.parse(localStorage.getItem(KEY(slug)) || 'null');
    return v && v.c && v.t ? v : null;
  } catch {
    return null;
  }
}
function writeStore(slug, v) {
  try {
    if (v) localStorage.setItem(KEY(slug), JSON.stringify(v));
    else localStorage.removeItem(KEY(slug));
  } catch {}
}
// Identificador de este navegador: sirve para que el asistente recuerde al cliente cuando vuelve.
function visitorId() {
  try {
    let v = localStorage.getItem(VKEY);
    if (!v) {
      const a = new Uint8Array(18);
      crypto.getRandomValues(a);
      v = Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem(VKEY, v);
    }
    return v;
  } catch {
    return null;
  }
}

// Convierte la grabación (webm/mp4 según el navegador) a WAV mono de 16 kHz, que la IA entiende siempre.
async function toWavBase64(blob) {
  const AC = window.AudioContext || window.webkitAudioContext;
  const ctx = new AC();
  const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
  ctx.close?.();
  const rate = 16000;
  const length = Math.max(1, Math.ceil(buf.duration * rate));
  const off = new OfflineAudioContext(1, length, rate);
  const src = off.createBufferSource();
  src.buffer = buf;
  src.connect(off.destination);
  src.start();
  const out = await off.startRendering();
  const pcm = out.getChannelData(0);
  const bytes = new ArrayBuffer(44 + pcm.length * 2);
  const v = new DataView(bytes);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) {
    const s = Math.max(-1, Math.min(1, pcm[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  let bin = '';
  const u8 = new Uint8Array(bytes);
  for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(bin);
}

function OrderCard({ o, onConfirm, onChange, busy, done }) {
  return (
    <div className="asst-order">
      <b>Tu pedido</b>
      <ul>
        {(o.lines || [o]).map((l, i) => <li key={i}>{l.quantity} × {l.product}{l.options?.length ? ` (${l.options.join(', ')})` : ''}{o.lines?.length > 1 ? ` · ${fmt(l.amount)}` : ''}</li>)}
        <li>{o.dateLabel}{o.slot ? ` · ${o.slot}` : ''}</li>
        <li>{o.fulfillmentLabel}{o.address ? `: ${o.address}` : ''}</li>
        <li>A nombre de {o.name} · {o.phone}</li>
        {o.notes && <li>Aclaraciones: {o.notes}</li>}
      </ul>
      <div className="asst-order-tot">
        {o.deliveryFee > 0 && <span>Envío {fmt(o.deliveryFee)}</span>}
        <span>Total <strong className="num">{fmt(o.total)}</strong></span>
        {o.deposit > 0 && <span>Seña para reservar <strong className="num">{fmt(o.deposit)}</strong>{o.payOnline ? ' (Mercado Pago)' : ''}</span>}
      </div>
      {!done && (
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="btn small" disabled={busy} onClick={onConfirm}>Confirmar pedido</button>
          <button type="button" className="btn secondary small" disabled={busy} onClick={onChange}>Cambiar algo</button>
        </div>
      )}
    </div>
  );
}

// Chat del Asistente IA. En el catálogo es un botón flotante que abre el panel;
// en la app (inline + test) es la ventana «Probá tu asistente».
export default function AssistantChat({ slug, botName, bizName, logoUrl, greeting, starters = [], wa, test = false, inline = false, lift = false }) {
  // En el celular, mientras el cliente completa un campo del formulario, el botón «Preguntá» se esconde
  // para no tapar lo que está escribiendo.
  const [fieldFocus, setFieldFocus] = useState(false);
  useEffect(() => {
    if (inline) return undefined;
    const isField = (el) => el && el.matches?.('input, textarea, select') && !el.closest?.('.asst-panel');
    const onIn = (e) => { if (isField(e.target) && window.innerWidth < 760) setFieldFocus(true); };
    const onOut = () => setTimeout(() => { if (!isField(document.activeElement)) setFieldFocus(false); }, 120);
    document.addEventListener('focusin', onIn);
    document.addEventListener('focusout', onOut);
    return () => { document.removeEventListener('focusin', onIn); document.removeEventListener('focusout', onOut); };
  }, [inline]);
  const [open, setOpen] = useState(inline);
  const [conv, setConv] = useState(null);
  const [msgs, setMsgs] = useState([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [askContact, setAskContact] = useState(false);
  const [contactDone, setContactDone] = useState(false);
  const [err, setErr] = useState('');
  const [rec, setRec] = useState(null); // { seconds }
  const [canRecord, setCanRecord] = useState(false);
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const loaded = useRef(false);
  const recorder = useRef(null);
  const timer = useRef(null);

  useEffect(() => {
    setCanRecord(!!navigator.mediaDevices?.getUserMedia && typeof window.MediaRecorder !== 'undefined' && !!(window.AudioContext || window.webkitAudioContext));
  }, []);

  // Retomar la charla guardada en este navegador (no en la prueba).
  useEffect(() => {
    if (!open || loaded.current) return;
    loaded.current = true;
    if (test) return;
    const s = readStore(slug);
    if (!s) return;
    fetch(`/api/asistente/${encodeURIComponent(slug)}?c=${s.c}&t=${encodeURIComponent(s.t)}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) { writeStore(slug, null); return; }
        setConv(s);
        setMsgs(d.messages || []);
        setContactDone(!!d.contact);
      })
      .catch(() => {});
  }, [open, slug, test]);

  // Mientras el chat está abierto, buscar respuestas nuevas (por ejemplo, si contestó el dueño).
  useEffect(() => {
    if (!open || !conv) return undefined;
    const id = setInterval(() => {
      if (document.hidden || busy) return;
      const last = [...msgs].reverse().find((m) => m.at)?.at;
      fetch(`/api/asistente/${encodeURIComponent(slug)}?c=${conv.c}&t=${encodeURIComponent(conv.t)}${last ? `&after=${encodeURIComponent(last)}` : ''}`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!d?.messages?.length) return;
          setMsgs((cur) => [...cur, ...d.messages.filter((m) => !cur.some((x) => x.id === m.id))]);
        })
        .catch(() => {});
    }, 8000);
    return () => clearInterval(id);
  }, [open, conv, msgs, busy, slug]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [msgs, busy, askContact, open, rec]);

  useEffect(() => {
    if (open && !inline) setTimeout(() => inputRef.current?.focus(), 50);
  }, [open, inline]);

  useEffect(() => () => {
    clearInterval(timer.current);
    recorder.current?.stream?.getTracks().forEach((t) => t.stop());
  }, []);

  async function post(payload, tempMsg) {
    setErr('');
    if (tempMsg) setMsgs((cur) => [...cur, tempMsg]);
    setBusy(true);
    try {
      const r = await fetch(`/api/asistente/${encodeURIComponent(slug)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ c: conv?.c, t: conv?.t, v: test ? undefined : visitorId(), test, ...payload }),
      });
      const d = await r.json().catch(() => null);
      if (!r.ok || !d) {
        if (tempMsg) setMsgs((cur) => cur.filter((m) => m.id !== tempMsg.id));
        setErr(d?.message || (r.status === 429 ? 'Esperá un segundo y volvé a mandar.' : r.status === 403 ? 'El asistente está apagado en este momento.' : 'No se pudo enviar. Probá de nuevo.'));
        return false;
      }
      if (d.c && d.t && (!conv || conv.c !== d.c)) {
        const s = { c: d.c, t: d.t };
        setConv(s);
        if (!test) writeStore(slug, s);
      }
      setMsgs((cur) => [...cur.filter((m) => !tempMsg || m.id !== tempMsg.id), ...(d.messages || []).filter((m) => !cur.some((x) => x.id === m.id))]);
      if (d.askContact && !contactDone) setAskContact(true);
      return true;
    } catch {
      if (tempMsg) setMsgs((cur) => cur.filter((m) => m.id !== tempMsg.id));
      setErr('Sin conexión. Probá de nuevo.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function send(raw) {
    const t = String(raw ?? text).trim().slice(0, 600);
    if (!t || busy) return;
    setText('');
    const ok = await post({ text: t }, { id: `tmp-${Date.now()}`, role: 'cliente', text: t, products: [], suggestions: [] });
    if (!ok) setText(t);
  }

  async function startRec() {
    if (busy || rec) return;
    setErr('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      const chunks = [];
      mr.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        clearInterval(timer.current);
        setRec(null);
        if (mr.cancelled || !chunks.length) return;
        try {
          const data = await toWavBase64(new Blob(chunks, { type: mr.mimeType || 'audio/webm' }));
          await post({ audio: { type: 'audio/wav', data } }, { id: `tmp-${Date.now()}`, role: 'cliente', text: 'Escuchando tu audio…', audio: true, products: [], suggestions: [] });
        } catch {
          setErr('No pude procesar el audio. ¿Me lo escribís?');
        }
      };
      recorder.current = mr;
      mr.start();
      const started = Date.now();
      setRec({ seconds: 0 });
      timer.current = setInterval(() => {
        const s = Math.floor((Date.now() - started) / 1000);
        setRec({ seconds: s });
        if (s >= MAX_SECONDS && mr.state === 'recording') mr.stop();
      }, 250);
    } catch {
      setErr('No pude usar el micrófono. Revisá el permiso del navegador o escribime.');
    }
  }
  function stopRec(cancel = false) {
    const mr = recorder.current;
    if (!mr || mr.state !== 'recording') return;
    mr.cancelled = cancel;
    mr.stop();
  }

  async function sendContact(e) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const r = await fetch(`/api/asistente/${encodeURIComponent(slug)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ c: conv?.c, t: conv?.t, test, contact: { name: fd.get('name'), phone: fd.get('phone') } }),
    }).catch(() => null);
    if (r?.ok) {
      setAskContact(false);
      setContactDone(true);
      setMsgs((cur) => [...cur, { id: `ok-${Date.now()}`, role: 'ia', text: `¡Listo! ${bizName} te va a escribir a ese WhatsApp. También podés seguir por acá.`, products: [], suggestions: [] }]);
    } else {
      setErr('Revisá el número de WhatsApp.');
    }
  }

  function restart() {
    writeStore(slug, null);
    setConv(null);
    setMsgs([]);
    setAskContact(false);
    setContactDone(false);
    setErr('');
  }

  const lastAi = [...msgs].reverse().find((m) => m.role !== 'cliente');
  const chips = !msgs.length ? starters : (lastAi && msgs[msgs.length - 1] === lastAi ? lastAi.suggestions || [] : []);
  const productHref = (id) => `/c/${slug}?p=${id}`;
  // Se puede pedir más de una vez en la misma charla: la tarjeta queda cerrada solo si ya hay un pedido
  // confirmado DESPUÉS de ella.
  const lastCardIdx = msgs.map((m) => !!m.orderCard).lastIndexOf(true);
  const lastCardId = lastCardIdx >= 0 ? msgs[lastCardIdx].id : undefined;
  const ordered = lastCardIdx >= 0 && msgs.slice(lastCardIdx + 1).some((m) => m.orderDone);
  const sec = rec ? Math.min(rec.seconds, MAX_SECONDS) : 0;

  const panel = (
    <div className={`asst-panel ${inline ? 'inline' : ''}`} role={inline ? undefined : 'dialog'} aria-label={`Chat con ${botName}`}>
      <div className="asst-head">
        <span className="asst-ava" aria-hidden="true">{logoUrl ? <img src={logoUrl} alt="" /> : (bizName || '?').trim().charAt(0).toUpperCase()}</span>
        <div className="asst-who">
          <b>{botName}{test ? ' · prueba' : ''}</b>
          <small><span className="asst-dot" aria-hidden="true" />Asistente con IA de {bizName}</small>
        </div>
        <div className="asst-head-actions">
          {msgs.length > 0 && <button type="button" className="asst-icon" onClick={restart} title="Empezar de nuevo" aria-label="Empezar una charla nueva">↺</button>}
          {!inline && <button type="button" className="asst-icon" onClick={() => setOpen(false)} aria-label="Cerrar el chat">✕</button>}
        </div>
      </div>
      <div className="asst-list" ref={listRef} aria-live="polite">
        <div className="asst-msg ia"><p>{greeting}</p></div>
        {msgs.map((m) => (
          <div key={m.id} className={`asst-msg ${m.role}`}>
            {m.role === 'dueno' && <span className="asst-from">{bizName}</span>}
            {m.audio && m.role === 'cliente' && <span className="asst-audio-tag">Nota de voz</span>}
            <p>{m.text}</p>
            {m.products?.length > 0 && (
              <div className="asst-cards">
                {m.products.map((p) => (
                  <a key={p.id} className="asst-card" href={productHref(p.id)} {...(test ? { target: '_blank', rel: 'noreferrer' } : {})}>
                    <span className="asst-card-img">{p.photo ? <img src={p.photo} alt="" loading="lazy" /> : <span aria-hidden="true">{p.name.charAt(0)}</span>}</span>
                    <span className="asst-card-txt"><b>{p.name}</b><span className="num">{fmt(p.price)}</span>{p.left === 0 && <span className="bad">Sin lugar</span>}</span>
                    <span className="asst-card-go" aria-hidden="true">›</span>
                  </a>
                ))}
              </div>
            )}
            {m.orderCard && (
              <OrderCard
                o={m.orderCard}
                busy={busy}
                done={ordered || m.id !== lastCardId}
                onConfirm={() => post({ confirm: true }, { id: `tmp-${Date.now()}`, role: 'cliente', text: 'Confirmo el pedido', products: [], suggestions: [] })}
                onChange={() => { setText('Quiero cambiar '); inputRef.current?.focus(); }}
              />
            )}
            {m.orderDone && (
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                {m.orderDone.payUrl && <a className="btn small" href={m.orderDone.payUrl}>Pagar la seña</a>}
                <a className={`btn small ${m.orderDone.payUrl ? 'secondary' : ''}`} href={m.orderDone.statusUrl}>Ver mi pedido</a>
              </div>
            )}
            {m.handoff && m.role === 'ia' && wa && <a className="asst-wa" href={wa} target="_blank" rel="noreferrer">Escribir por WhatsApp</a>}
          </div>
        ))}
        {busy && <div className="asst-msg ia typing" aria-label={`${botName} está escribiendo`}><span /><span /><span /></div>}
        {askContact && !contactDone && (
          <form className="asst-contact" onSubmit={sendContact}>
            <p>¿Querés que {bizName} te escriba? Dejá tu WhatsApp:</p>
            <input name="name" placeholder="Tu nombre" maxLength={80} autoComplete="name" />
            <input name="phone" placeholder="Tu WhatsApp" required inputMode="tel" maxLength={40} autoComplete="tel" />
            <div className="row" style={{ gap: 8 }}>
              <button className="btn small">Enviar</button>
              <button type="button" className="btn secondary small" onClick={() => setAskContact(false)}>Ahora no</button>
            </div>
          </form>
        )}
      </div>
      {chips.length > 0 && !busy && !rec && (
        <div className="asst-chips">
          {chips.map((c) => <button key={c} type="button" onClick={() => send(c)}>{c}</button>)}
        </div>
      )}
      {err && <div className="asst-err" role="alert">{err}</div>}
      {rec ? (
        <div className="asst-input asst-rec">
          <span className="asst-rec-dot" aria-hidden="true" />
          <span className="asst-rec-time num">Grabando {Math.floor(sec / 60)}:{String(sec % 60).padStart(2, '0')} / 1:00</span>
          <button type="button" className="btn secondary small" onClick={() => stopRec(true)}>Cancelar</button>
          <button type="button" className="btn small" onClick={() => stopRec(false)}>Enviar</button>
        </div>
      ) : (
        <form className="asst-input" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <textarea
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
            placeholder="Escribí o mandá un audio…"
            rows={1}
            maxLength={600}
            aria-label="Tu mensaje"
          />
          {canRecord && !text.trim() ? (
            <button type="button" className="asst-send" disabled={busy} onClick={startRec} aria-label="Grabar una nota de voz">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10a7 7 0 0 0 14 0M12 17v5" /></svg>
            </button>
          ) : (
            <button className="asst-send" disabled={busy || !text.trim()} aria-label="Enviar">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 2 11 13M22 2l-7 20-4-9-9-4z" /></svg>
            </button>
          )}
        </form>
      )}
      <div className="asst-foot">Responde una IA con los datos del negocio. Puede equivocarse.{!test && <> {wa ? <a href={wa} target="_blank" rel="noreferrer">Hablar con una persona</a> : <button type="button" onClick={() => send('Quiero hablar con una persona')}>Hablar con una persona</button>}</>}</div>
    </div>
  );

  if (inline) return panel;
  return (
    <>
      {open && panel}
      {!open && !fieldFocus && (
        <button type="button" className={`asst-fab ${lift ? 'lift' : ''}`} onClick={() => setOpen(true)} aria-label={`Abrir el chat con ${botName}`}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /><path d="M8 9h8M8 13h5" /></svg>
          <span>Preguntá</span>
        </button>
      )}
    </>
  );
}
