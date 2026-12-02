import { Check, LoaderCircle } from 'lucide-react';

export type Stage = 'idle' | 'reading' | 'preparing' | 'loading' | 'transcribing' | 'done';
const steps: Array<[Stage, string]> = [['reading', 'Reading file'], ['preparing', 'Preparing audio'], ['loading', 'Loading model'], ['transcribing', 'Transcribing']];
type Props = { stage: Stage; progress: number; detail: string };
export function ProgressPanel({ stage, progress, detail }: Props) {
  if (stage === 'idle') return null;
  const active = stage === 'done' ? 4 : steps.findIndex(([key]) => key === stage);
  return <section className="progress-panel card" aria-label="Transcription progress" aria-live="polite"><div className="progress-top"><strong>{stage === 'done' ? 'Transcription complete' : steps[active]?.[1]}</strong><span>{Math.round(progress)}%</span></div><div className="progress-track"><div style={{ width: `${Math.max(0, Math.min(100, progress))}%` }} /></div><p>{detail}</p><div className="progress-steps">{steps.map(([key, label], index) => <div key={key} className={`progress-step ${index < active || stage === 'done' ? 'complete' : index === active ? 'active' : ''}`}><span className="step-dot">{index < active || stage === 'done' ? <Check size={12}/> : index === active ? <LoaderCircle size={12} className="spin"/> : null}</span><span>{label}</span></div>)}</div></section>;
}
