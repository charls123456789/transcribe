import { useRef, useState } from 'react';
import { AudioLines, CloudUpload, FileAudio2, X } from 'lucide-react';
import { formatBytes } from '../lib/audio';

type Props = { file: File | null; disabled: boolean; onFile: (file: File | null) => void };

export function UploadZone({ file, disabled, onFile }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  return <div className="upload-wrap">
    <input ref={input} className="sr-only" type="file" accept=".mp3,.wav,.m4a,.flac,.ogg,.aac,.mp4,.mkv,.webm,.mov,audio/*,video/*" onChange={event => { onFile(event.target.files?.[0] ?? null); event.target.value = ''; }} />
    <div className={`dropzone ${dragging ? 'dragging' : ''} ${file ? 'has-file' : ''}`} role="button" tabIndex={disabled ? -1 : 0} aria-label="Choose an audio or video file" onClick={() => !disabled && input.current?.click()} onKeyDown={event => { if (!disabled && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); input.current?.click(); } }} onDragOver={event => { event.preventDefault(); if (!disabled) setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={event => { event.preventDefault(); setDragging(false); if (!disabled) onFile(event.dataTransfer.files[0] ?? null); }}>
      <div className="drop-icon">{file ? <FileAudio2 size={29} /> : <CloudUpload size={30} />}</div>
      <div className="drop-copy">{file ? <><strong>{file.name}</strong><span>{formatBytes(file.size)} · Ready to transcribe</span></> : <><strong>Drop your audio or video here</strong><span>or click to browse files from your device</span></>}</div>
      {file && !disabled && <button type="button" className="icon-button remove-file" aria-label="Remove file" onClick={event => { event.stopPropagation(); onFile(null); }}><X size={18} /></button>}
    </div>
    <div className="file-hint"><AudioLines size={15} /><span>MP3, WAV, M4A, FLAC, OGG, AAC, MP4, MKV, WEBM, MOV</span></div>
  </div>;
}
