'use client';

import { useEffect, useRef, useState } from 'react';
import { readChatOrder } from '../../actions';
import OrderDraftForm from '../order-draft-form';

const MAX_FILES = 5;

// Achica la captura en el celular. Las capturas largas se dejan nítidas: importa que se lea el texto.
async function shrink(file) {
  if (!/^image\//.test(file.type)) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1100 / bmp.width, 3200 / bmp.height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.82));
    return blob && blob.size < file.size ? new File([blob], 'captura.jpg', { type: 'image/jpeg' }) : file;
  } catch { return file; }
}

// Lo que llegó por «Compartir» de Android (lo deja public/sw.js). Se borra apenas se lee.
async function takeShared() {
  if (!('caches' in window)) return null;
  try {
    const cache = await caches.open('compartido');
    const keys = await cache.keys();
    if (!keys.length) return null;
    const files = [];
    let text = '';
    for (const k of keys) {
      const res = await cache.match(k);
      if (k.url.endsWith('/texto')) text = await res.text();
      else {
        const blob = await res.blob();
        files.push(new File([blob], decodeURIComponent(res.headers.get('X-Nombre') || 'archivo'), { type: res.headers.get('Content-Type') || blob.type }));
      }
      await cache.delete(k);
    }
    return { files, text };
  } catch { return null; }
}

export default function ChatIntake({ products, biz }) {
  const input = useRef(null);
  const [files, setFiles] = useState([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState(null);

  async function read(list, words) {
    setBusy(true);
    setError('');
    try {
      const fd = new FormData();
      const small = await Promise.all(list.map(shrink));
      if (small.reduce((n, f) => n + f.size, 0) > 4 * 1024 * 1024) throw new Error('Es demasiado pesado. Probá con menos capturas o un audio más corto.');
      small.forEach((f) => fd.append('archivos', f));
      fd.set('texto', words);
      const r = await readChatOrder(fd);
      if (r?.error) throw new Error(r.error);
      if (!r.found) throw new Error('No encontramos un pedido ahí. Probá con la parte del chat donde dice qué quiere.');
      setDraft(r);
      window.scrollTo({ top: 0 });
    } catch (e) {
      setError(e?.message && !/fetch|server|digest/i.test(e.message) ? e.message : 'No se pudo leer. Revisá tu conexión y probá de nuevo.');
    }
    setBusy(false);
  }

  // Compartido desde WhatsApp: se lee solo, sin más toques.
  useEffect(() => {
    let on = true;
    takeShared().then((s) => {
      if (!on || !s || (!s.files.length && !s.text)) return;
      const list = s.files.slice(0, MAX_FILES);
      setFiles(list);
      setText(s.text);
      read(list, s.text);
    });
    return () => { on = false; };
  }, []);

  if (draft) {
    return (
      <div className="card">
        <div className="row between"><h2 style={{ margin: 0 }}>Revisá el {biz.order}</h2><button type="button" className="btn ghost small" onClick={() => { setDraft(null); setFiles([]); setText(''); }}>Leer otro chat</button></div>
        {(draft.missing.length > 0 || draft.warnings.length > 0) ? (
          <div className="alert warn" style={{ marginTop: 12 }}>
            <strong>Fijate en esto:</strong>
            <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
              {draft.missing.map((m, i) => <li key={`m${i}`}>Pidió «{m}» y no lo encontramos en tus {biz.items.toLowerCase()}: elegilo abajo o cargalo.</li>)}
              {draft.warnings.map((w, i) => <li key={`w${i}`}>{w}</li>)}
            </ul>
          </div>
        ) : <p className="muted">Lo armó una IA con lo que dice el chat. Mirá que esté bien antes de guardar.</p>}
        <OrderDraftForm products={products} biz={biz} draft={draft} />
      </div>
    );
  }

  return (
    <div className="card">
      <button type="button" className="chat-drop" disabled={busy} onClick={() => input.current.click()}>
        <strong>{files.length ? `${files.length} ${files.length === 1 ? 'archivo elegido' : 'archivos elegidos'}` : 'Elegir capturas o un audio'}</strong>
        <span className="muted">Hasta {MAX_FILES} capturas, o la nota de voz del cliente</span>
      </button>
      <input ref={input} type="file" multiple hidden accept="image/*,audio/*,.opus,.ogg,.m4a,.txt" onChange={(e) => { setError(''); setFiles([...e.target.files].slice(0, MAX_FILES)); e.target.value = ''; }} />
      {files.length > 0 && <ul className="chat-files">{files.map((f, i) => <li key={i}>{f.name}<button type="button" className="btn ghost small" aria-label={`Sacar ${f.name}`} onClick={() => setFiles((fs) => fs.filter((_, k) => k !== i))}>✕</button></li>)}</ul>}
      <div className="field" style={{ marginTop: 14 }}>
        <label htmlFor="chat-texto">O pegá los mensajes</label>
        <textarea id="chat-texto" rows={5} maxLength={12000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Hola! quiero 2 velas y un jabón para el sábado" />
      </div>
      {error && <div className="alert bad" role="alert">{error}</div>}
      <button type="button" className="btn large block" disabled={busy || (!files.length && text.trim().length < 3)} onClick={() => read(files, text)}>{busy ? 'Leyendo el chat…' : `Armar el ${biz.order}`}</button>
      <p className="muted" style={{ fontSize: 13, margin: '10px 0 0' }} aria-live="polite">{busy ? 'Tarda unos segundos.' : 'Lo lee la IA de Google y no guardamos las capturas ni los audios. No se carga nada hasta que lo revises.'}</p>
    </div>
  );
}
