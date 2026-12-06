import { todayAR, addDays, dayAR, daysText } from '@/lib/format';
import { daysLeft } from '@/lib/admin';
import { setTrialEnd } from './actions';

// Cuánto le queda de prueba gratis a un negocio, con la fecha de fin para cambiarla.
export default function TrialDate({ sub, back, edit }) {
  if (sub?.status !== 'trial') return <span className="muted">—</span>;
  const left = daysLeft(sub.trial_ends_at);
  const day = dayAR(sub.trial_ends_at);
  return (
    <>
      <span className={`badge ${left > 3 ? '' : left > 0 ? 'warn' : 'bad'}`}>{left > 0 ? `${left === 1 ? 'Queda' : 'Quedan'} ${daysText(left)}` : 'Terminó'}</span>
      {edit ? (
        <form key={sub.trial_ends_at} action={setTrialEnd} className="adm-inline" style={{ marginTop: 6, flexWrap: 'nowrap' }}>
          <input type="hidden" name="bakery_id" value={sub.bakery_id} />
          <input type="hidden" name="back" value={back} />
          <input type="date" name="until" required min={day < todayAR() ? undefined : todayAR()} max={addDays(todayAR(), 365)} defaultValue={day} aria-label="Fin de la prueba gratis" />
          <button className="btn secondary small">Cambiar</button>
        </form>
      ) : <small>hasta el {day.split('-').reverse().join('/')}</small>}
    </>
  );
}
