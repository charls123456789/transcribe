import type { TranscriptSegment } from './types';

export type ExportFormat = 'txt' | 'srt' | 'lrc' | 'json';
export type ExportMetadata = { fileName: string; language?: string; model: string; duration: number };

function timestamp(seconds: number, mode: 'srt' | 'lrc'): string {
  const safe = Math.max(0, seconds);
  if (mode === 'lrc') {
    const centiseconds = Math.round(safe * 100);
    return `${String(Math.floor(centiseconds / 6000)).padStart(2, '0')}:${String(Math.floor((centiseconds % 6000) / 100)).padStart(2, '0')}.${String(centiseconds % 100).padStart(2, '0')}`;
  }
  const milliseconds = Math.round(safe * 1000);
  const hours = Math.floor(milliseconds / 3_600_000);
  const minutes = Math.floor((milliseconds % 3_600_000) / 60_000);
  const secs = Math.floor((milliseconds % 60_000) / 1000);
  const ms = milliseconds % 1000;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function collapseRepeatedSegments(segments: TranscriptSegment[], maxRepeats = 2): TranscriptSegment[] {
  let last = '';
  let count = 0;
  return segments.filter(segment => {
    const normalized = segment.text.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
    if (normalized && normalized === last) count++;
    else { last = normalized; count = 1; }
    return count <= maxRepeats;
  });
}

export function reconcileEditedLines(text: string, original: TranscriptSegment[], duration: number): TranscriptSegment[] {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  return lines.map((line, index) => {
    const source = original[index];
    const start = source?.start ?? Math.min(duration, original.at(-1)?.end ?? 0);
    const end = source?.end ?? Math.min(duration, start + 3);
    return { id: source?.id ?? `edited-${index}`, text: line, start, end };
  });
}

export function exportTranscript(format: ExportFormat, segments: TranscriptSegment[], metadata: ExportMetadata): { content: string; mimeType: string; extension: string } {
  const clean = segments.filter(segment => segment.text.trim());
  if (format === 'txt') return { content: clean.map(segment => segment.text.trim()).join('\n'), mimeType: 'text/plain;charset=utf-8', extension: 'txt' };
  if (format === 'json') return { content: JSON.stringify({ ...metadata, segments: clean }, null, 2), mimeType: 'application/json;charset=utf-8', extension: 'json' };
  if (format === 'lrc') return { content: clean.map(segment => `[${timestamp(segment.start, 'lrc')}]${segment.text.trim()}`).join('\n'), mimeType: 'text/plain;charset=utf-8', extension: 'lrc' };
  return { content: clean.map((segment, index) => {
    const next = clean[index + 1];
    const end = Math.max(segment.start + 0.1, segment.end ?? next?.start ?? metadata.duration);
    return `${index + 1}\n${timestamp(segment.start, 'srt')} --> ${timestamp(end, 'srt')}\n${segment.text.trim()}`;
  }).join('\n\n'), mimeType: 'application/x-subrip;charset=utf-8', extension: 'srt' };
}

export function downloadExport(format: ExportFormat, segments: TranscriptSegment[], metadata: ExportMetadata): void {
  const result = exportTranscript(format, segments, metadata);
  const blob = new Blob([result.content], { type: result.mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${metadata.fileName.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]/g, '_') || 'lyrics'}.${result.extension}`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
