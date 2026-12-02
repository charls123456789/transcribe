import { Check, Copy, Download, FileJson2, FileText, Subtitles, Music2 } from 'lucide-react';
import { useState } from 'react';
import { formatDuration } from '../lib/audio';
import { downloadExport, exportTranscript, reconcileEditedLines, type ExportFormat } from '../lib/exporters';
import type { TranscriptSegment } from '../lib/types';

type Props = { segments: TranscriptSegment[]; editedText: string; onEdit: (value: string) => void; fileName: string; language?: string; model: string; duration: number; partial: boolean };
const formats: Array<[ExportFormat, string, typeof FileText]> = [['txt', 'TXT', FileText], ['srt', 'SRT', Subtitles], ['lrc', 'LRC', Music2], ['json', 'JSON', FileJson2]];
export function TranscriptPanel({ segments, editedText, onEdit, fileName, language, model, duration, partial }: Props) {
  const [copied, setCopied] = useState(false);
  const effective = reconcileEditedLines(editedText, segments, duration);
  const languageLabel = language && /^[a-z]{2,3}$/.test(language)
    ? `${new Intl.DisplayNames(['en'], { type: 'language' }).of(language) ?? language} (${language})`
    : language;
  async function copy() { await navigator.clipboard.writeText(exportTranscript('txt', effective, { fileName, language, model, duration }).content); setCopied(true); setTimeout(() => setCopied(false), 1800); }
  return <section className="transcript card" aria-label="Transcription result"><div className="transcript-heading"><div className="card-heading"><div className="heading-icon violet"><Music2 size={19}/></div><div><h2>Your lyrics</h2><p>{partial ? 'Live transcription · still listening' : `${segments.length} segments · ${languageLabel || 'Language unavailable'}`}</p></div></div><span className="language-tag">{languageLabel || 'Detecting…'}</span></div>
    <div className="segment-list">{segments.length ? segments.map(segment => <div key={segment.id} className="segment"><time>{formatDuration(segment.start)}</time><span>{segment.text}</span></div>) : <p>Waiting for the first lyric…</p>}</div>
    <div className="editor-head"><label htmlFor="lyrics-editor">Edit lyrics</label><span>Changes are included in copies and downloads</span></div><textarea id="lyrics-editor" spellCheck={false} value={editedText} onChange={event => onEdit(event.target.value)} placeholder="Your lyrics will appear here…" rows={8}/>
    <div className="export-bar"><button className="secondary-button" onClick={copy} disabled={!effective.length}>{copied ? <Check size={16}/> : <Copy size={16}/>} {copied ? 'Copied' : 'Copy text'}</button><div className="export-formats"><span><Download size={15}/> Download</span>{formats.map(([format, label, Icon]) => <button className="format-button" key={format} disabled={!effective.length} onClick={() => downloadExport(format, effective, { fileName, language, model, duration })}><Icon size={15}/>{label}</button>)}</div></div>
  </section>;
}
