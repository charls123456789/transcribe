import { describe, expect, it } from 'vitest';
import { collapseRepeatedSegments, exportTranscript, reconcileEditedLines } from './exporters';
import type { TranscriptSegment } from './types';

const segments: TranscriptSegment[] = [
  { id: 'a', text: 'こんにちは世界', start: 0.25, end: 2.5 },
  { id: 'b', text: '다시 만나요', start: 62.345, end: null },
];
const metadata = { fileName: 'song.mp3', model: 'Small', duration: 66, language: 'Japanese' };

describe('lyrics exports', () => {
  it('preserves original scripts and formats timing for SRT and LRC', () => {
    const srt = exportTranscript('srt', segments, metadata).content;
    expect(srt).toContain('00:00:00,250 --> 00:00:02,500\nこんにちは世界');
    expect(srt).toContain('00:01:02,345 --> 00:01:06,000\n다시 만나요');
    expect(exportTranscript('lrc', segments, metadata).content).toContain('[01:02.35]다시 만나요');
  });

  it('uses edits in all output formats without changing the original segment time', () => {
    const edited = reconcileEditedLines('修正した歌詞\n다시 만나요', segments, 66);
    expect(edited[0].start).toBe(0.25);
    expect(exportTranscript('txt', edited, metadata).content).toBe('修正した歌詞\n다시 만나요');
    expect(JSON.parse(exportTranscript('json', edited, metadata).content).segments[0].text).toBe('修正した歌詞');
  });

  it('limits only consecutive repeats', () => {
    const repeated = Array.from({ length: 4 }, (_, index) => ({ id: String(index), text: 'La la', start: index, end: index + 1 }));
    expect(collapseRepeatedSegments(repeated, 2)).toHaveLength(2);
    expect(collapseRepeatedSegments([...repeated, { id: 'break', text: 'New line', start: 4, end: 5 }, repeated[0]], 2)).toHaveLength(4);
  });
});
