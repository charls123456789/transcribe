# LyricScribe

LyricScribe turns a local audio or video file into editable, time-stamped lyrics in the original vocal language. The app is a static Vite + React site. Audio decoding, ffmpeg fallback, and Whisper inference run in the browser. No backend, serverless function, account, API key, or upload endpoint is used.

## Requirements

- Node.js 20.19+ or 22.12+ and npm
- A modern browser with WebAssembly and Worker support
- WebGPU for the Large v3 Turbo model; otherwise the app uses a smaller multilingual Whisper model on the CPU
- Enough free browser storage for the selected model and enough memory for the audio file

## Local setup

```bash
npm install
npm run dev
```

Open the local URL printed by Vite. `predev` copies the single-thread ffmpeg core to `public/ffmpeg/` so the fallback stays same-origin.

## Production build

```bash
npm run build
npm run preview
```

The build creates static files in `dist/`. `prebuild` copies the ffmpeg core before Vite builds. To deploy on Vercel's free tier, import this repository as a Vite project, use `npm run build` and `dist` as the output directory. No environment variables or special cross-origin headers are required. There are no server functions.

## How it works

1. Choose or drop an MP3, WAV, M4A, FLAC, OGG, AAC, MP4, MKV, WEBM, or MOV file. The browser first tries `decodeAudioData` and resamples with `OfflineAudioContext` to mono 16 kHz. If decoding fails, the single-thread `ffmpeg.wasm` core extracts mono 16 kHz PCM WAV locally.
2. A dedicated Web Worker loads a multilingual Whisper ONNX model with Transformers.js. WebGPU uses Large v3 Turbo by default; CPU mode defaults to Small. Base is available for lower-end devices. Model files download from Hugging Face and are stored in the browser Cache API (`transformers-cache`). The file itself remains local.
3. The worker detects a Whisper language token from a short sample unless you choose an override. This extra step is needed because Transformers.js v3 defaults to English when a multilingual Whisper language is omitted. It then uses the detected language with `task: "transcribe"`, processes 30-second chunks with 5-second stride, returns segment timestamps, and streams partial text. Songs can still confuse speech models, especially with loud backing tracks, repeated phrases, or mixed languages. Review and edit the result before using it.
4. Copy lyrics or export TXT, SRT, LRC, or JSON. Edits in the text area are used by every export. The line list retains model timestamps. The clear-cache control removes cached model downloads; the next run downloads them again.

Cancel aborts audio preparation and terminates the inference worker. This can release a running model; the next attempt may need to load it again. Very long or large files may exhaust browser memory, so trimming to a shorter clip is recommended. A first model download may be large and take time. The site itself can be static, but downloading the public model files requires an internet connection on first use.

YouTube links are disabled because direct browser retrieval is restricted and a downloader would require a backend. Download only content you have the right to transcribe, then upload that local file.

## Source layout

- `src/lib/audio.ts` — Web Audio preparation and ffmpeg fallback
- `src/lib/whisper.worker.ts` — model loading, cache use, streaming inference
- `src/lib/exporters.ts` — repeat handling, editable line mapping, TXT/SRT/LRC/JSON
- `src/components/` — upload, settings, progress, and transcript views
- `scripts/copy-ffmpeg-assets.mjs` — packages local single-thread ffmpeg core files
