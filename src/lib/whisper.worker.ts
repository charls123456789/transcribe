import { env, pipeline, WhisperTextStreamer, type WhisperTokenizer } from '@huggingface/transformers';
import type { ModelConfig, ModelKey, TranscriptSegment, WorkerRequest, WorkerResponse } from './types';

const modelIds: Record<ModelKey, string> = {
  turbo: 'onnx-community/whisper-large-v3-turbo',
  small: 'onnx-community/whisper-small',
  base: 'onnx-community/whisper-base',
};

env.useBrowserCache = true;
env.allowLocalModels = false;
if (env.backends.onnx.wasm) env.backends.onnx.wasm.numThreads = 1;

let transcriber: Awaited<ReturnType<typeof pipeline<'automatic-speech-recognition'>>> | null = null;
let loadedKey = '';
let busy = false;

function send(message: WorkerResponse) { self.postMessage(message); }

async function load(id: string, config: ModelConfig) {
  const key = `${config.model}:${config.device}`;
  if (transcriber && key === loadedKey) return transcriber;
  if (transcriber) { await transcriber.dispose(); transcriber = null; }
  send({ type: 'status', id, stage: 'loading', message: 'Loading Whisper model…' });
  const gpu = config.device === 'webgpu' ? await (navigator as Navigator & { gpu?: { requestAdapter(): Promise<{ features: Set<string> } | null> } }).gpu?.requestAdapter() : null;
  const fp16 = Boolean(gpu?.features.has('shader-f16'));
  const dtype: Record<string, 'fp16' | 'q8' | 'q4f16' | 'q4'> = config.device === 'webgpu'
    ? { encoder_model: fp16 ? 'fp16' : 'q8', decoder_model_merged: fp16 ? 'q4f16' : 'q4' }
    : { encoder_model: 'q8', decoder_model_merged: 'q8' };
  const created = await pipeline('automatic-speech-recognition', modelIds[config.model], {
    device: config.device,
    dtype,
    progress_callback: (event: { status?: string; file?: string; loaded?: number; total?: number; progress?: number }) => {
      if (event.status === 'progress') send({ type: 'load-progress', id, file: event.file ?? 'model', loaded: event.loaded ?? 0, total: event.total ?? 0, progress: event.progress ?? 0 });
    },
  });
  transcriber = created;
  loadedKey = key;
  send({ type: 'ready', id, model: config.model, device: config.device, dtype: `${dtype.encoder_model} / ${dtype.decoder_model_merged}` });
  return created;
}

function normalizeOutput(chunks: Array<{ text: string; timestamp: [number, number | null] }> | undefined, fallbackText: string, duration: number): TranscriptSegment[] {
  if (chunks?.length) return chunks.filter(chunk => chunk.text.trim()).map((chunk, index) => ({
    id: `segment-${index}`, text: chunk.text.trim(), start: Math.max(0, chunk.timestamp[0] ?? 0), end: chunk.timestamp[1] == null ? duration : Math.min(duration, chunk.timestamp[1]),
  }));
  return fallbackText.trim() ? [{ id: 'segment-0', text: fallbackText.trim(), start: 0, end: duration }] : [];
}

async function detectLanguage(pipe: Awaited<ReturnType<typeof pipeline<'automatic-speech-recognition'>>>, audio: Float32Array): Promise<string> {
  // Transformers.js v3.8.1 defaults multilingual Whisper to English if no language is supplied.
  // Generate only the first language token from a bare start-of-transcript prompt.
  const model = pipe.model as unknown as {
    generation_config: { decoder_start_token_id: number; lang_to_id: Record<string, number> };
    generate(options: Record<string, unknown>): Promise<unknown>;
  };
  const processor = pipe.processor as unknown as (samples: Float32Array) => Promise<{ input_features: unknown }>;
  const clipStart = audio.length > 45 * 16_000 ? 15 * 16_000 : 0;
  const sample = audio.subarray(clipStart, Math.min(audio.length, clipStart + 30 * 16_000));
  const features = await processor(sample);
  const output = await model.generate({
    inputs: features.input_features,
    decoder_input_ids: [model.generation_config.decoder_start_token_id],
    max_new_tokens: 1,
    do_sample: false,
    return_timestamps: false,
    forced_decoder_ids: null,
  });
  const tensor = output as { 0: { tolist(): Array<number | bigint> } };
  const tokens = tensor[0]?.tolist();
  const languageId = Number(tokens?.at(-1));
  const match = Object.entries(model.generation_config.lang_to_id).find(([, id]) => id === languageId)?.[0];
  if (!match) throw new Error('Whisper could not detect the vocal language. Select it in settings and retry.');
  return match.replace(/^<\|/, '').replace(/\|>$/, '');
}

async function transcribe(message: Extract<WorkerRequest, { type: 'transcribe' }>) {
  const started = performance.now();
  const pipe = await load(message.id, message.config);
  send({ type: 'status', id: message.id, stage: 'transcribing', message: 'Detecting the vocal language…' });
  const vocalLanguage = message.language ?? await detectLanguage(pipe, message.audio);
  send({ type: 'status', id: message.id, stage: 'transcribing', message: `Transcribing in ${vocalLanguage}…` });
  let currentText = '';
  let currentStart = 0;
  let chunkIndex = 0;
  let detectedLanguage: string | undefined = vocalLanguage;
  const partial: TranscriptSegment[] = [];
  const emit = () => send({ type: 'partial', id: message.id, segments: [...partial, ...(currentText.trim() ? [{ id: `partial-${partial.length}`, text: currentText.trim(), start: currentStart, end: null }] : [])], progress: Math.min(0.99, Math.max(currentStart, chunkIndex * 20) / Math.max(1, message.duration)), language: detectedLanguage });
  const streamer = new WhisperTextStreamer(pipe.tokenizer as WhisperTokenizer, {
    skip_prompt: true,
    callback_function: (text: string) => { currentText += text; emit(); },
    token_callback_function: (tokens: bigint[]) => {
      if (detectedLanguage) return;
      try {
        const decoded = pipe.tokenizer.decode(tokens.map(Number), { skip_special_tokens: false });
        const match = decoded.match(/<\|([a-z]{2,3})\|>/);
        if (match) detectedLanguage = match[1];
      } catch { /* Some tokenizer versions do not expose language tokens here. */ }
    },
    on_chunk_start: (start: number) => { currentStart = chunkIndex * 20 + start; currentText = ''; },
    on_chunk_end: (end: number) => {
      const absoluteEnd = chunkIndex * 20 + end;
      if (currentText.trim()) partial.push({ id: `partial-${partial.length}`, text: currentText.trim(), start: currentStart, end: absoluteEnd });
      currentStart = absoluteEnd;
      currentText = '';
      emit();
    },
    on_finalize: () => { chunkIndex++; emit(); },
  });
  const options = {
    task: 'transcribe' as const,
    language: vocalLanguage,
    chunk_length_s: 30,
    stride_length_s: 5,
    return_timestamps: true,
    no_repeat_ngram_size: 3,
    streamer,
  };
  const output = await pipe(message.audio, options);
  const result = Array.isArray(output) ? output[0] : output;
  const segments = normalizeOutput(result.chunks as Array<{ text: string; timestamp: [number, number | null] }> | undefined, result.text, message.duration);
  send({ type: 'done', id: message.id, segments, text: result.text, language: detectedLanguage, elapsedSeconds: (performance.now() - started) / 1000 });
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const message = event.data;
  if (busy) { send({ type: 'error', id: message.id, message: 'A transcription is already running.', code: 'BUSY', recoverable: true }); return; }
  busy = true;
  try {
    if (message.type === 'init') await load(message.id, message.config);
    else await transcribe(message);
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    const memory = /out of memory|allocation|memory access|device lost/i.test(raw);
    send({ type: 'error', id: message.id, message: memory ? 'The device ran out of memory. Try a shorter file or a smaller model.' : raw, code: memory ? 'OUT_OF_MEMORY' : 'MODEL_OR_INFERENCE_FAILED', recoverable: true });
  } finally { busy = false; }
};
