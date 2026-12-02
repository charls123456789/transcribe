export type ModelKey = 'turbo' | 'small' | 'base';
export type InferenceDevice = 'webgpu' | 'wasm';
export type TranscriptSegment = { id: string; text: string; start: number; end: number | null };
export type ModelConfig = { model: ModelKey; device: InferenceDevice };
export type WorkerRequest =
  | { type: 'init'; id: string; config: ModelConfig }
  | { type: 'transcribe'; id: string; config: ModelConfig; audio: Float32Array; duration: number; language?: string };
export type WorkerResponse =
  | { type: 'load-progress'; id: string; file: string; loaded: number; total: number; progress: number }
  | { type: 'ready'; id: string; model: ModelKey; device: InferenceDevice; dtype: string }
  | { type: 'status'; id: string; stage: 'loading' | 'transcribing'; message: string }
  | { type: 'partial'; id: string; segments: TranscriptSegment[]; progress: number; language?: string }
  | { type: 'done'; id: string; segments: TranscriptSegment[]; text: string; language?: string; elapsedSeconds: number }
  | { type: 'error'; id: string; message: string; code: string; recoverable: boolean };
