import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile } from '@ffmpeg/util';

const sampleRate = 16_000;
export const acceptedExtensions = ['mp3', 'wav', 'm4a', 'flac', 'ogg', 'aac', 'mp4', 'mkv', 'webm', 'mov'] as const;

export function isAcceptedFile(file: File): boolean {
  return acceptedExtensions.includes(file.name.split('.').pop()?.toLowerCase() as typeof acceptedExtensions[number]);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const unit = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), 3);
  return `${(bytes / 1024 ** unit).toFixed(1)} ${['B', 'KB', 'MB', 'GB'][unit]}`;
}

export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function abortIfNeeded(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException('Audio preparation cancelled.', 'AbortError');
}

function wavToFloat32(data: Uint8Array): Float32Array {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let offset = 12;
  let bits = 16;
  let channels = 1;
  let audioFormat = 1;
  let dataStart = -1;
  let dataSize = 0;
  while (offset + 8 <= view.byteLength) {
    const name = String.fromCharCode(...data.subarray(offset, offset + 4));
    const size = view.getUint32(offset + 4, true);
    if (name === 'fmt ') {
      audioFormat = view.getUint16(offset + 8, true);
      channels = view.getUint16(offset + 10, true);
      bits = view.getUint16(offset + 22, true);
    }
    if (name === 'data') { dataStart = offset + 8; dataSize = Math.min(size, view.byteLength - dataStart); break; }
    offset += 8 + size + (size % 2);
  }
  if (dataStart < 0 || bits !== 16 || audioFormat !== 1 || channels !== 1) throw new Error('The extracted WAV has an unsupported format.');
  const samples = new Float32Array(Math.floor(dataSize / 2));
  for (let i = 0; i < samples.length; i++) samples[i] = view.getInt16(dataStart + i * 2, true) / 32768;
  return samples;
}

export async function prepareAudio(file: File, options: { signal: AbortSignal; onProgress?: (message: string, progress?: number) => void }): Promise<{ audio: Float32Array; duration: number; method: 'web-audio' | 'ffmpeg' }> {
  const { signal, onProgress } = options;
  abortIfNeeded(signal);
  onProgress?.('Reading file', 0.04);
  const bytes = await file.arrayBuffer();
  abortIfNeeded(signal);
  onProgress?.('Decoding with Web Audio', 0.12);

  if (typeof AudioContext !== 'undefined' && typeof OfflineAudioContext !== 'undefined') {
    const context = new AudioContext();
    try {
      const decoded = await context.decodeAudioData(bytes.slice(0));
      abortIfNeeded(signal);
      const frames = Math.ceil(decoded.duration * sampleRate);
      if (!Number.isFinite(frames) || frames < 1 || frames > 16_000 * 60 * 90) throw new Error('Audio is too long for browser memory. Please trim it first.');
      const mono = new OfflineAudioContext(1, frames, sampleRate);
      const source = mono.createBufferSource();
      source.buffer = decoded;
      source.connect(mono.destination);
      source.start();
      onProgress?.('Resampling to 16 kHz mono', 0.33);
      const rendered = await mono.startRendering();
      abortIfNeeded(signal);
      return { audio: rendered.getChannelData(0).slice(), duration: decoded.duration, method: 'web-audio' };
    } catch (error) {
      if (signal.aborted || (error instanceof Error && error.message.includes('too long'))) throw error;
    } finally {
      await context.close().catch(() => undefined);
    }
  }

  onProgress?.('Browser decoding failed; loading ffmpeg fallback', 0.42);
  const ffmpeg = new FFmpeg();
  const cancel = () => ffmpeg.terminate();
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const base = `${import.meta.env.BASE_URL}ffmpeg`;
    await ffmpeg.load({ coreURL: `${base}/ffmpeg-core.js`, wasmURL: `${base}/ffmpeg-core.wasm` });
    abortIfNeeded(signal);
    const suffix = file.name.split('.').pop()?.toLowerCase() ?? 'bin';
    const inputName = `input.${suffix}`;
    await ffmpeg.writeFile(inputName, await fetchFile(new Blob([bytes])));
    ffmpeg.on('progress', ({ progress }) => onProgress?.('Extracting audio with ffmpeg', 0.48 + Math.min(0.45, progress * 0.45)));
    const exitCode = await ffmpeg.exec(['-i', inputName, '-vn', '-ac', '1', '-ar', String(sampleRate), '-c:a', 'pcm_s16le', 'output.wav']);
    abortIfNeeded(signal);
    if (exitCode !== 0) throw new Error('ffmpeg could not find a decodable audio track in this file.');
    const output = await ffmpeg.readFile('output.wav');
    if (typeof output === 'string') throw new Error('ffmpeg returned invalid audio data.');
    const audio = wavToFloat32(output);
    return { audio, duration: audio.length / sampleRate, method: 'ffmpeg' };
  } catch (error) {
    if (signal.aborted) throw new DOMException('Audio preparation cancelled.', 'AbortError');
    throw new Error(`Could not decode this file with Web Audio or ffmpeg: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    signal.removeEventListener('abort', cancel);
    ffmpeg.terminate();
  }
}
