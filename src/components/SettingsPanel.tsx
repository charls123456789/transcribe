import { Settings2, Sparkles, Cpu } from 'lucide-react';
import type { InferenceDevice, ModelKey } from '../lib/types';

export const modelLabels: Record<ModelKey, string> = { turbo: 'Large v3 Turbo', small: 'Small', base: 'Base' };
export const languages = [
  ['', 'Auto-detect'], ['chinese', 'Chinese'], ['english', 'English'], ['japanese', 'Japanese'], ['korean', 'Korean'], ['spanish', 'Spanish'], ['french', 'French'], ['german', 'German'], ['italian', 'Italian'], ['portuguese', 'Portuguese'], ['filipino', 'Filipino'], ['arabic', 'Arabic'], ['hindi', 'Hindi'], ['indonesian', 'Indonesian'], ['thai', 'Thai'], ['vietnamese', 'Vietnamese'], ['russian', 'Russian'], ['turkish', 'Turkish'],
] as const;

type Props = { model: ModelKey; setModel: (value: ModelKey) => void; language: string; setLanguage: (value: string) => void; collapseRepeats: boolean; setCollapseRepeats: (value: boolean) => void; device: InferenceDevice | 'checking'; disabled: boolean; onClearCache: () => void; cacheMessage: string };

export function SettingsPanel(props: Props) {
  const { model, setModel, language, setLanguage, collapseRepeats, setCollapseRepeats, device, disabled, onClearCache, cacheMessage } = props;
  return <section className="settings card" aria-label="Transcription settings">
    <div className="card-heading"><div className="heading-icon"><Settings2 size={19} /></div><div><h2>Transcription settings</h2><p>Fine-tune your local session</p></div></div>
    <div className="settings-grid">
      <label className="field"><span>Whisper model</span><select value={model} disabled={disabled} onChange={event => setModel(event.target.value as ModelKey)}><option value="turbo" disabled={device !== 'webgpu'}>Large v3 Turbo · best quality (WebGPU)</option><option value="small">Small · balanced</option><option value="base">Base · fastest</option></select></label>
      <label className="field"><span>Vocal language</span><select value={language} disabled={disabled} onChange={event => setLanguage(event.target.value)}>{languages.map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select></label>
    </div>
    <div className="setting-foot"><label className="toggle-row"><input type="checkbox" checked={collapseRepeats} disabled={disabled} onChange={event => setCollapseRepeats(event.target.checked)} /><span className="switch" aria-hidden="true"/><span>Reduce repeated lyric lines <small>Keep up to 2 in a row</small></span></label><span className="device-pill">{device === 'webgpu' ? <Sparkles size={15}/> : <Cpu size={15}/>} {device === 'checking' ? 'Checking device' : device === 'webgpu' ? 'WebGPU ready' : 'CPU mode'}</span></div>
    {device === 'wasm' && <p className="notice-inline">WebGPU is unavailable. Small or Base runs on the CPU and may be slower and less accurate.</p>}
    <div className="cache-row"><span>Models are cached in this browser after the first download.</span><button type="button" className="text-button" disabled={disabled} onClick={onClearCache}>Clear cached model</button></div>
    {cacheMessage && <p className="cache-message" role="status">{cacheMessage}</p>}
  </section>;
}
