'use client';

import { useEffect, useRef, useState } from 'react';
import { useFormStatus } from 'react-dom';

// Vercel corta los envíos a 4,5 MB: dejamos margen para el resto del formulario.
const MAX_BYTES = 4 * 1024 * 1024;
const isPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
const looksImage = (f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif|gif|avif|bmp|tiff?)$/i.test(f.name);

async function decode(file) {
  try { return await createImageBitmap(file); } catch {}
  // Algunos navegadores abren ciertos formatos solo con <img>.
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally { URL.revokeObjectURL(url); }
}

// Pasa a JPG lo que no es JPG/PNG/WEBP (HEIC del iPhone, GIF, AVIF…) y achica lo pesado.
// Se limita el lado corto, así una captura larga (con scroll) sigue siendo legible.
async function prepare(file) {
  const common = /^image\/(jpeg|png|webp)$/.test(file.type);
  if (common && file.size <= 1.5 * 1024 * 1024) return file;
  let img;
  try { img = await decode(file); } catch { return file; } // no lo puede abrir: se manda tal cual y decide el servidor
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (!w || !h) return file;
  const scale = Math.min(1, 1400 / Math.min(w, h), 8000 / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.88));
  if (!blob) return file;
  return new File([blob], `${file.name.replace(/\.\w+$/, '') || 'comprobante'}.jpg`, { type: 'image/jpeg' });
}

function Send({ busy }) {
  const { pending } = useFormStatus();
  return (
    <>
      <button className="btn block" disabled={pending || busy} aria-busy={pending}>
        {pending ? 'Enviando comprobante…' : busy ? 'Preparando el archivo…' : 'Enviar comprobante'}
      </button>
      {pending && <div className="hint" role="status">Puede tardar unos segundos. No cierres esta página.</div>}
    </>
  );
}

// received: ya hay un comprobante guardado. Se muestra acá mismo, donde el cliente tocó el botón
// (el aviso de arriba queda fuera de la pantalla en el celular).
export default function ReceiptForm({ action, hidden, received, bakeryName, message, serverError }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const box = useRef(null);
  const turn = useRef(0);

  useEffect(() => {
    if (message || serverError) box.current?.scrollIntoView({ block: 'center' });
  }, [message, serverError]);

  async function onChange(e) {
    const input = e.target;
    const file = input.files?.[0];
    const mine = ++turn.current;
    setError('');
    setBusy(false);
    if (!file) return;
    if (!isPdf(file) && !looksImage(file)) {
      input.value = '';
      setError('Ese archivo no es una imagen ni un PDF. Subí una captura, una foto o el PDF del comprobante.');
      return;
    }
    let ready = file;
    if (!isPdf(file)) {
      setBusy(true);
      try { ready = await prepare(file); } catch {}
      if (mine !== turn.current) return; // eligió otro archivo mientras tanto
      setBusy(false);
    }
    if (ready.size > MAX_BYTES) {
      input.value = '';
      setError('El archivo es muy pesado (máximo 4 MB). Sacale una captura de pantalla al comprobante y subí esa.');
      return;
    }
    if (ready !== file) {
      try {
        const dt = new DataTransfer();
        dt.items.add(ready);
        input.files = dt.files;
      } catch {}
    }
  }

  const form = (
    <form action={action}>
      {hidden}
      <div className="field">
        <label htmlFor="comprobante">Comprobante</label>
        <input id="comprobante" type="file" name="comprobante" accept="image/*,.heic,.heif,application/pdf,.pdf" onChange={onChange} required />
        <div className="hint">Captura de pantalla, foto o PDF.</div>
      </div>
      {error && <p className="hint err" role="alert">{error}</p>}
      <Send busy={busy} />
    </form>
  );

  return (
    <div ref={box}>
      {serverError && <div className="alert bad" role="alert">{serverError}</div>}
      {received ? (
        <>
          <div className="alert ok" role="status"><strong>✓ Comprobante recibido.</strong> Tu lugar quedó guardado. {bakeryName} lo confirma apenas vea la transferencia en su cuenta. No hace falta que lo mandes de nuevo.</div>
          <details>
            <summary className="muted" style={{ cursor: 'pointer', marginBottom: 8 }}>¿Te equivocaste de archivo? Subir otro</summary>
            {form}
          </details>
        </>
      ) : (
        <>
          <p className="muted" style={{ margin: '0 0 6px' }}>Después subí acá la captura o el PDF del comprobante: así te guardamos el lugar hasta que {bakeryName} confirme la transferencia.</p>
          {form}
        </>
      )}
    </div>
  );
}
