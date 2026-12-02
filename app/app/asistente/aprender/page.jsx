import Link from 'next/link';
import { requireBakery } from '@/lib/session';
import { Flash } from '../../ui';
import Submit from '../../marketing/submit';
import AssistantLocked from '../locked';
import { learnFromChats, learnFromConversations, approveProposal, approveAllProposals, discardProposal, discardAllProposals } from '../actions';

export const maxDuration = 60;

const SOURCE = { whatsapp: 'De WhatsApp', charlas: 'De tus charlas', texto: 'De texto pegado' };

export default async function Aprender({ searchParams }) {
  const sp = await searchParams;
  const { supabase, bakery, access } = await requireBakery();
  if (!access.assistant && !access.whatsapp) {
    return (
      <>
        <div className="page-head"><div><h1>Aprender de chats viejos</h1></div></div>
        <AssistantLocked />
      </>
    );
  }
  const { data: proposals } = await supabase.from('assistant_proposals').select('*').eq('bakery_id', bakery.id).order('created_at', { ascending: false }).limit(100);
  const list = proposals || [];

  return (
    <>
      <Link href="/app/asistente/entrenar" className="back-link">← Entrenar y probar</Link>
      <div className="page-head">
        <div>
          <h1>Aprender de chats viejos</h1>
          <p>La IA lee cómo les respondiste a tus clientes y te propone preguntas y respuestas. Vos aprobás cuáles aprende.</p>
        </div>
      </div>
      <Flash sp={sp} />

      {list.length > 0 && (
        <div className="card" id="propuestas">
          <div className="row" style={{ justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0 }}>Para revisar <small className="muted">{list.length}</small></h2>
            <div className="row" style={{ gap: 8 }}>
              <form action={approveAllProposals}><Submit pending="Guardando…" className="btn small">Aprobar todas</Submit></form>
              <form action={discardAllProposals}><button className="btn secondary small">Descartar todas</button></form>
            </div>
          </div>
          <p className="muted">Revisá que estén bien: lo que apruebes lo va a responder solo. Podés corregir el texto antes de aprobar.</p>
          <div className="stack">
            {list.map((p) => (
              <div key={p.id} className="card" style={{ margin: 0, background: 'var(--sunken)' }}>
                <form action={approveProposal}>
                  <input type="hidden" name="id" value={p.id} />
                  <div className="field"><label>Pregunta <span className="badge">{SOURCE[p.source] || p.source}</span></label><input name="question" defaultValue={p.question} maxLength={300} required /></div>
                  <div className="field"><label>Respuesta</label><textarea name="answer" defaultValue={p.answer} rows={2} maxLength={1000} required /></div>
                  <Submit pending="Guardando…" className="btn small">Aprobar</Submit>
                </form>
                <form action={discardProposal} style={{ marginTop: 8 }}>
                  <input type="hidden" name="id" value={p.id} />
                  <button className="btn secondary small">Descartar</button>
                </form>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-2" style={{ alignItems: 'start' }}>
        <div className="card">
          <h2>Desde WhatsApp</h2>
          <ol className="muted" style={{ paddingLeft: 18 }}>
            <li>En WhatsApp abrí un chat con un cliente.</li>
            <li>Tocá ⋮ (o el nombre) → <strong>Más</strong> → <strong>Exportar chat</strong> → <strong>Sin archivos</strong>.</li>
            <li>Guardá el .txt y subilo acá. Podés subir hasta 5 chats juntos.</li>
          </ol>
          <form action={learnFromChats}>
            <div className="field"><label>Chats exportados (.txt)</label><input type="file" name="files" accept=".txt,text/plain" multiple /></div>
            <details style={{ marginBottom: 12 }}>
              <summary style={{ cursor: 'pointer' }}>O pegá conversaciones como texto</summary>
              <div className="field" style={{ marginTop: 8 }}><textarea name="text" rows={6} maxLength={300000} placeholder="Copiá y pegá mensajes con clientes…" /></div>
            </details>
            <Submit pending="Leyendo los chats… (puede tardar un minuto)">Buscar preguntas</Submit>
          </form>
          <p className="muted" style={{ fontSize: 13, marginTop: 12 }}>Antes de mandarlo a la IA se borran teléfonos y mails. El chat no se guarda: solo quedan las preguntas que apruebes, sin nombres de clientes.</p>
        </div>
        <div className="card">
          <h2>Desde tus charlas del asistente</h2>
          <p className="muted">Usa las charlas de los últimos 60 días donde respondiste vos, para que la próxima vez conteste solo.</p>
          <form action={learnFromConversations}>
            <Submit pending="Leyendo tus charlas…">Buscar en mis charlas</Submit>
          </form>
        </div>
      </div>
    </>
  );
}
