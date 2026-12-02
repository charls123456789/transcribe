import { useEffect, useRef, useState } from 'react';
import { AudioLines, ArrowUpRight, CircleHelp, LockKeyhole, Moon, Play, ShieldCheck, Square, Sun, WandSparkles, Youtube } from 'lucide-react';
import { UploadZone } from './components/UploadZone';
import { SettingsPanel, modelLabels } from './components/SettingsPanel';
import { ProgressPanel, type Stage } from './components/ProgressPanel';
import { TranscriptPanel } from './components/TranscriptPanel';
import { formatBytes, formatDuration, isAcceptedFile, prepareAudio } from './lib/audio';
import { collapseRepeatedSegments } from './lib/exporters';
import type { InferenceDevice, ModelKey, TranscriptSegment, WorkerRequest, WorkerResponse } from './lib/types';

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    if (/memory|allocation|rangeerror/i.test(error.message)) return 'This file exceeded browser memory. Try trimming it or choosing a smaller model.';
    return error.message;
  }
  return String(error);
}

export default function App() {
  const [file, setFile] = useState<File | null>(null);
  const [device, setDevice] = useState<InferenceDevice | 'checking'>('checking');
  const [model, setModel] = useState<ModelKey>('turbo');
  const [language, setLanguage] = useState('');
  const [detectedLanguage, setDetectedLanguage] = useState<string>();
  const [collapseRepeats, setCollapseRepeats] = useState(true);
  const [stage, setStage] = useState<Stage>('idle');
  const [progress, setProgress] = useState(0);
  const [detail, setDetail] = useState('');
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const [cacheMessage, setCacheMessage] = useState('');
  const [segments, setSegments] = useState<TranscriptSegment[]>([]);
  const [editedText, setEditedText] = useState('');
  const userEditedRef = useRef(false);
  const [duration, setDuration] = useState(0);
  const [dark, setDark] = useState(() => localStorage.getItem('lyricscribe-theme') !== 'light');
  const workerRef = useRef<Worker | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const runRef = useRef(0);
  const busy = stage !== 'idle' && stage !== 'done';

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    localStorage.setItem('lyricscribe-theme', dark ? 'dark' : 'light');
  }, [dark]);
  useEffect(() => {
    let alive = true;
    async function inspect() {
      try {
        const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
        const adapter = await gpu?.requestAdapter();
        if (alive) { setDevice(adapter ? 'webgpu' : 'wasm'); setModel(adapter ? 'turbo' : 'small'); }
      } catch { if (alive) { setDevice('wasm'); setModel('small'); } }
    }
    inspect();
    return () => { alive = false; workerRef.current?.terminate(); abortRef.current?.abort(); };
  }, []);

  function chooseFile(next: File | null) {
    setError(''); setWarning(''); setStage('idle'); setSegments([]); setEditedText(''); setDuration(0); setDetectedLanguage(undefined); userEditedRef.current = false;
    if (next && !isAcceptedFile(next)) { setFile(null); setError('Choose an MP3, WAV, M4A, FLAC, OGG, AAC, MP4, MKV, WEBM, or MOV file.'); return; }
    setFile(next);
    if (next && next.size > 250 * 1024 * 1024) setWarning(`This ${formatBytes(next.size)} file may exceed browser memory. Trim it to a short clip if processing fails.`);
  }

  function cancel() {
    runRef.current++;
    abortRef.current?.abort();
    workerRef.current?.terminate();
    workerRef.current = null;
    abortRef.current = null;
    setStage('idle'); setProgress(0); setDetail('');
    setError('Transcription cancelled. You can try again.');
  }

  async function run() {
    if (!file || busy || device === 'checking') return;
    if (!('Worker' in window) || !('WebAssembly' in window) || !('caches' in window)) { setError('This browser lacks features required for local transcription. Try a current Chrome, Edge, Firefox, or Safari.'); return; }
    const runId = ++runRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    workerRef.current?.terminate(); workerRef.current = null;
    setSegments([]); setEditedText(''); userEditedRef.current = false; setDetectedLanguage(undefined); setError('');
    setStage('reading'); setProgress(2); setDetail('Reading your file locally…');
    try {
      const prepared = await prepareAudio(file, { signal: controller.signal, onProgress: (message, fraction) => { if (runRef.current !== runId) return; setStage(message === 'Reading file' ? 'reading' : 'preparing'); setProgress(Math.round((fraction ?? 0.3) * 28)); setDetail(message); } });
      if (runRef.current !== runId) return;
      setDuration(prepared.duration);
      if (prepared.duration > 15 * 60) setWarning(`This file is ${formatDuration(prepared.duration)} long. Transcription may use substantial memory and take a while; trim it if processing fails.`);
      setStage('loading'); setProgress(30); setDetail('Downloading or restoring the Whisper model…');
      const selectedModel = device === 'wasm' && model === 'turbo' ? 'small' : model;
      const worker = new Worker(new URL('./lib/whisper.worker.ts', import.meta.url), { type: 'module' });
      workerRef.current = worker;
      worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        if (runRef.current !== runId || event.data.id !== String(runId)) return;
        const message = event.data;
        if (message.type === 'load-progress') {
          const percent = message.total > 0 ? message.loaded / message.total * 100 : message.progress;
          setProgress(30 + Math.min(28, Math.round(percent * 0.28)));
          setDetail(`Loading ${message.file} · ${Math.round(percent)}%`);
        } else if (message.type === 'ready') {
          setStage('transcribing'); setProgress(60); setDetail(`Transcribing with ${modelLabels[message.model]} on ${message.device === 'webgpu' ? 'WebGPU' : 'CPU'}…`);
        } else if (message.type === 'status') {
          setStage(message.stage); setDetail(message.message);
        } else if (message.type === 'partial') {
          const next = collapseRepeats ? collapseRepeatedSegments(message.segments) : message.segments;
          setSegments(next);
          setDetectedLanguage(message.language);
          setProgress(60 + Math.min(39, Math.round(message.progress * 39)));
          setDetail(`Transcribing · ${Math.round(message.progress * 100)}% of audio`);
          if (!userEditedRef.current) setEditedText(next.map(segment => segment.text).join('\n'));
        } else if (message.type === 'done') {
          const next = collapseRepeats ? collapseRepeatedSegments(message.segments) : message.segments;
          setSegments(next); setDetectedLanguage(message.language); if (!userEditedRef.current) setEditedText(next.map(segment => segment.text).join('\n'));
          setStage('done'); setProgress(100); setDetail(`Finished in ${Math.round(message.elapsedSeconds)} seconds.`);
          worker.terminate(); workerRef.current = null; abortRef.current = null;
        } else if (message.type === 'error') {
          setError(message.message); setStage('idle'); setProgress(0);
          worker.terminate(); workerRef.current = null; abortRef.current = null;
        }
      };
      worker.onerror = event => { if (runRef.current !== runId) return; setError(`The transcription worker stopped: ${event.message || 'unknown error'}. Try a smaller model or shorter file.`); setStage('idle'); worker.terminate(); workerRef.current = null; };
      const message: WorkerRequest = { type: 'transcribe', id: String(runId), config: { model: selectedModel, device }, audio: prepared.audio, duration: prepared.duration, ...(language ? { language } : {}) };
      worker.postMessage(message, [prepared.audio.buffer]);
    } catch (cause) {
      if (runRef.current !== runId) return;
      setError(errorMessage(cause)); setStage('idle'); setProgress(0);
      abortRef.current = null;
    }
  }

  async function clearCache() {
    workerRef.current?.terminate(); workerRef.current = null;
    try { const removed = await caches.delete('transformers-cache'); setCacheMessage(removed ? 'Cached Whisper files cleared. The model will download next time.' : 'No cached model was found.'); }
    catch (cause) { setCacheMessage(`Could not clear the cache: ${errorMessage(cause)}`); }
  }

  return <div className="app-shell"><header className="site-header"><div className="brand"><div className="brand-mark"><AudioLines size={22}/></div><span>Lyric<span>Scribe</span></span></div><div className="header-actions"><span className="header-private"><LockKeyhole size={14}/> 100% in your browser</span><button className="theme-button" onClick={() => setDark(value => !value)} aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}>{dark ? <Sun size={19}/> : <Moon size={19}/>}</button></div></header>
    <main><section className="hero"><div className="eyebrow"><span className="eyebrow-dot"/> PRIVATE, LOCAL & MULTILINGUAL</div><h1>Hear the words.<br/><em>Keep their language.</em></h1><p>Turn songs and videos into editable lyrics, right in your browser. Whisper listens in the original language and script, so every word stays true to the vocals.</p><div className="hero-pills"><span><ShieldCheck size={16}/> Your file never leaves your device</span><span><WandSparkles size={16}/> Powered by Whisper AI</span></div></section>
    <div className="content-grid"><div className="main-column"><section className="upload-card card"><div className="card-heading"><div className="heading-icon"><AudioLines size={19}/></div><div><h2>Start with a file</h2><p>Upload a song, recording, or video</p></div></div><div className="tabs"><button className="tab active" type="button">Upload file</button><button className="tab disabled" type="button" disabled title="YouTube links need a backend">Paste YouTube link <span>Needs a backend</span></button></div><UploadZone file={file} disabled={busy} onFile={chooseFile}/>{warning && <div className="warning" role="alert"><CircleHelp size={17}/>{warning}</div>}{error && <div className="error" role="alert"><CircleHelp size={17}/>{error}</div>}<div className="upload-actions"><button className="primary-button" disabled={!file || device === 'checking' || busy} onClick={run}><Play size={17} fill="currentColor"/>{error && file ? 'Retry transcription' : 'Transcribe lyrics'}</button>{busy && <button className="cancel-button" onClick={cancel}><Square size={15} fill="currentColor"/> Cancel</button>}</div></section>
    <SettingsPanel model={model} setModel={setModel} language={language} setLanguage={setLanguage} collapseRepeats={collapseRepeats} setCollapseRepeats={setCollapseRepeats} device={device} disabled={busy} onClearCache={clearCache} cacheMessage={cacheMessage}/>
    <ProgressPanel stage={stage} progress={progress} detail={detail}/>
    {(segments.length > 0 || stage === 'done') && <TranscriptPanel segments={segments} editedText={editedText} onEdit={value => { setEditedText(value); userEditedRef.current = true; }} fileName={file?.name ?? 'lyrics'} language={detectedLanguage} model={modelLabels[model]} duration={duration} partial={busy}/>}</div>
    <aside className="sidebar"><div className="aside-card how-card"><span className="aside-kicker">HOW IT WORKS</span><h3>From sound to lines</h3><div className="how-step"><span>01</span><div><strong>Choose your file</strong><p>Audio or video from your device.</p></div></div><div className="how-step"><span>02</span><div><strong>Let Whisper listen</strong><p>AI transcribes in the vocal language.</p></div></div><div className="how-step"><span>03</span><div><strong>Make it yours</strong><p>Edit, copy, or export timed lyrics.</p></div></div></div><div className="aside-card youtube-card"><div className="youtube-icon"><Youtube size={20}/></div><h3>Using a YouTube video?</h3><p>Direct links need a backend and aren’t supported here. Download audio you have the right to use, then upload the file above.</p><span className="youtube-note">Local files only <ArrowUpRight size={14}/></span></div><div className="privacy-note"><LockKeyhole size={17}/><p><strong>Made for your privacy.</strong> Files are processed on your device. Model files download from Hugging Face on first use.</p></div></aside></div></main><footer><span>LyricScribe</span><span>Use only content you have the right to transcribe.</span></footer></div>;
}
