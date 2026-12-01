# @deapi/mastra-voice

[deAPI](https://deapi.ai) voice provider for [Mastra](https://mastra.ai). It adds text-to-speech and speech-to-text on open-source models:

- **Speak (TTS):** Kokoro (41 voices: US and UK English, Spanish, French, Italian, Brazilian Portuguese, Hindi), Chatterbox (23 languages), Qwen3 TTS (10 languages)
- **Listen (STT):** Whisper Large V3 (CTranslate2), plus [synchronous transcription](#synchronous-transcription-for-voice-agents) of short clips for voice agents

## Installation

```bash
npm install @deapi/mastra-voice @mastra/core
```

Requires Node.js 22.13 or newer and `@mastra/core` 1.1 or newer (1.x).

Create an API key at [app.deapi.ai/settings/api-keys](https://app.deapi.ai/settings/api-keys) and set it:

```bash
DEAPI_API_KEY=your_api_key
```

## Usage

```typescript
import { createWriteStream, createReadStream } from 'node:fs';
import { DeapiVoice } from '@deapi/mastra-voice';

const voice = new DeapiVoice({
  speechModel: { name: 'Kokoro' },            // optional, default 'Kokoro'
  listeningModel: { name: 'WhisperLargeV3Ct2' }, // optional, default 'WhisperLargeV3Ct2'
  speaker: 'af_nova',                         // optional, default 'af_alloy'
});

// Text to speech (returns an MP3 stream)
const audio = await voice.speak('Hello from Mastra and deAPI!', { speaker: 'bm_george', lang: 'en-gb' });
audio.pipe(createWriteStream('hello.mp3'));

// Speech to text
const transcript = await voice.listen(createReadStream('meeting.mp3'), { filetype: 'mp3' });

// Voices of the current speech model
const speakers = await voice.getSpeakers(); // [{ voiceId: 'af_alloy', name: 'Alloy', language: 'en-us', ... }]
```

### Other speech models

Each model has its own languages and voices, and the language codes differ between models (`en-us` in Kokoro, `en` in Chatterbox, `English` in Qwen3). When you leave out `lang` or `speaker`, the provider uses the model's defaults from the deAPI model catalog (`GET /models`, cached for 10 minutes). Values you pass always win. Use `getSpeakers()` to list the voices and languages of the configured model.

```typescript
// Chatterbox: defaults to lang 'en' and voice 'default'
const chatterbox = new DeapiVoice({ speechModel: { name: 'Chatterbox' } });
await chatterbox.speak('Bonjour tout le monde !', { lang: 'fr' });

// Qwen3 CustomVoice: defaults to lang 'English' and voice 'Vivian'.
// `instructions` is optional style control.
const qwen = new DeapiVoice({ speechModel: { name: 'Qwen3_TTS_12Hz_1_7B_CustomVoice' }, speaker: 'Dylan' });
await qwen.speak('Hello there!', { instructions: 'Speak with a cheerful, energetic tone' });
```

### Voice design (Qwen3 VoiceDesign)

`Qwen3_TTS_12Hz_1_7B_VoiceDesign` has no preset voices. It creates a voice from a text description, which you pass as `instructions` (sent to the API as `instruct` with `mode: 'voice_design'`). Set it once in the constructor or per call:

```typescript
const designer = new DeapiVoice({
  speechModel: { name: 'Qwen3_TTS_12Hz_1_7B_VoiceDesign' },
  instructions: 'A warm female voice with a British accent, calm and measured',
});
const audio = await designer.speak('Welcome to the evening news.', { lang: 'English' });

// or per call, with any voice instance
await voice.speak('Welcome back!', {
  model: 'Qwen3_TTS_12Hz_1_7B_VoiceDesign',
  instructions: 'An energetic young male voice',
});
```

Without a description the call fails before any job is submitted.

### Synchronous transcription (for voice agents)

By default `listen()` submits a transcription job and polls it, which works for audio of any length. For voice agents (short utterances, commands, voice notes) you usually want the text right away: set `listeningMode: 'sync'` and `listen()` sends the clip in one request and gets the transcript in the response, with no job to poll. The model detects the language.

```typescript
const voice = new DeapiVoice({ listeningMode: 'sync' }); // uses FluidSpeechPro

const text = await voice.listen(createReadStream('command.webm'), { filetype: 'webm' });

// or keep async as the default and switch per call
const defaultVoice = new DeapiVoice();
const note = await defaultVoice.listen(createReadStream('note.m4a'), { mode: 'sync', filetype: 'm4a' });
```

Sync is fast transcription for **short audio clips**: the current length and size limits are in the [deAPI docs](https://docs.deapi.ai), and a clip over them gets the API's message with a hint to use async. It takes AAC, MP3, MP4/M4A, OGG, WAV, WebM and FLAC, so browser recordings work. Use the default async mode for longer audio.

`listen()` returns only the text, as every Mastra voice provider does. For the detected language, duration, price and timestamps call `transcribeSync()`, which accepts a stream or a `Buffer`/`Uint8Array`:

```typescript
const result = await voice.transcribeSync(audioBuffer, { filetype: 'wav', includeTimestamps: true, timestampLevel: 'word' });
// {
//   text: 'Turn on the lights.', language: 'en', duration: 1.6, price: ..., requestId: '...',
//   timestampLevel: 'word',
//   segments: [{ start: 0, end: 1.5, text: 'Turn on the lights.', words: [{ word: 'Turn', start: 0, end: 0.2 }, ...] }],
// }
```

To check the price before transcribing (free, nothing is transcribed), pass the length in seconds or the audio itself:

```typescript
const { price } = await voice.transcribeSyncPrice({ durationSeconds: 12 });
const { price: clipPrice } = await voice.transcribeSyncPrice({ audio: audioBuffer, filetype: 'wav' });
```

If synchronous transcription is not available for a request (a 404, or a 422 on `model`) or the audio is over the sync limit, the call throws a `DeapiError` (with `status` and the API's `errors`) that says to use `mode: 'async'`:

```typescript
import { DeapiError } from '@deapi/mastra-voice';

let text: string;
try {
  text = await voice.listen(audio, { mode: 'sync' });
} catch (error) {
  if (error instanceof DeapiError && (error.status === 404 || error.status === 422)) {
    text = await voice.listen(audioAgain, { mode: 'async' }); // a stream can be read once: pass a new one
  } else {
    throw error;
  }
}
```

### With an agent

```typescript
import { createReadStream } from 'node:fs';
import { Agent } from '@mastra/core/agent';
import { DeapiVoice } from '@deapi/mastra-voice';

const agent = new Agent({
  id: 'narrator',
  name: 'Narrator',
  instructions: 'You narrate short stories.',
  model: 'openai/gpt-4o-mini',
  voice: new DeapiVoice({ speaker: 'bm_george' }),
});

const audio = await agent.voice.speak('Once upon a time...', { lang: 'en-gb' });
const text = await agent.voice.listen(createReadStream('question.mp3'));
```

### With CompositeVoice

Use `CompositeVoice` to combine deAPI with another provider, for example deAPI for transcription and a different provider for speech, or two deAPI models:

```typescript
import { Agent } from '@mastra/core/agent';
import { CompositeVoice } from '@mastra/core/voice';
import { DeapiVoice } from '@deapi/mastra-voice';

const voice = new CompositeVoice({
  input: new DeapiVoice(), // listen: Whisper Large V3
  output: new DeapiVoice({ speechModel: { name: 'Qwen3_TTS_12Hz_1_7B_CustomVoice' }, speaker: 'Serena' }), // speak
});

const agent = new Agent({ id: 'assistant', name: 'Assistant', instructions: 'You are helpful.', model: 'openai/gpt-4o-mini', voice });
```

### Voice agent with deAPI LLMs

One deAPI key covers the whole voice loop: fast transcription of the spoken question, an answer from a deAPI chat model, and the spoken reply. Chat models (for example `seed-2.0-mini`, `qwen3.8-flash`, `deepseek-v4.1-flash`) are served by deAPI's OpenAI-compatible API and plug into a Mastra `Agent` through [`@deapi/ai-sdk-provider`](https://www.npmjs.com/package/@deapi/ai-sdk-provider):

```bash
npm install @deapi/mastra-voice @deapi/ai-sdk-provider @mastra/core
```

```typescript
import { createReadStream, createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { createDeAPI } from '@deapi/ai-sdk-provider';
import { DeapiVoice } from '@deapi/mastra-voice';
import { Agent } from '@mastra/core/agent';

const deapi = createDeAPI(); // reads DEAPI_API_KEY
const voice = new DeapiVoice({ listeningMode: 'sync', speaker: 'af_nova' });

const agent = new Agent({
  id: 'voice-assistant',
  name: 'Voice assistant',
  instructions: 'You are a voice assistant. Answer in English, in one or two short sentences, as plain spoken text without markdown.',
  model: deapi('seed-2.0-mini'),
  voice,
});

const question = await voice.listen(createReadStream('question.webm'), { filetype: 'webm' }); // 1. listen
const answer = await agent.generate(question, {                                              // 2. think
  modelSettings: { maxOutputTokens: 300 },
  providerOptions: { deapi: { reasoningEffort: 'none' } }, // reasoning off: a faster, cheaper spoken answer
});
await pipeline(await voice.speak(answer.text), createWriteStream('answer.mp3'));             // 3. speak
```

The full script is in [`examples/voice-agent.ts`](examples/voice-agent.ts). It also prints the detected language from `transcribeSync()`. Run it from a clone with `npm install && npm run build && node examples/voice-agent.ts question.webm` (Node.js 22.18 or newer runs TypeScript directly; on older 22.x add `--experimental-strip-types`). `@deapi/ai-sdk-provider` 0.4 is built for AI SDK 7, which recent `@mastra/core` 1.x releases accept; the example is type-checked against the `@mastra/core` version in this repo's lockfile.

## Options

### Constructor

| Option | Default | Description |
| --- | --- | --- |
| `speechModel.name` | `Kokoro` | `Kokoro`, `Chatterbox`, `Qwen3_TTS_12Hz_1_7B_CustomVoice`, `Qwen3_TTS_12Hz_1_7B_VoiceDesign` or any TTS model slug from `GET /models` |
| `speechModel.apiKey` | `DEAPI_API_KEY` | API key for speech |
| `listeningModel.name` | `WhisperLargeV3Ct2` (async), `FluidSpeechPro` (sync) | Transcription model for `listeningMode` |
| `listeningModel.apiKey` | `DEAPI_API_KEY` | API key for transcription |
| `listeningMode` | `async` | `async` (job, any length) or `sync` (one request, fast transcription for short audio clips) |
| `speaker` | model default (`af_alloy` for Kokoro) | Default voice ID for the configured speech model |
| `instructions` | none | Voice description (Qwen3 VoiceDesign, required there) or style instruction (Qwen3 CustomVoice) |
| `pollIntervalMs` | `1000` | How often to check job status |
| `timeoutMs` | `300000` | Maximum time to wait for a job |
| `baseUrl` | `https://api.deapi.ai/api/v2` | API base URL |

### `speak(text, options)`

`speaker`, `model`, `lang` (codes depend on the model, for example `en-us`, `en-gb`, `es`, `fr-fr` in Kokoro), `instructions` (or `instruct`), `mode` (detected from the model catalog when omitted), `speed` (0.5–2 in Kokoro), `format` (default `mp3`), `sampleRate` (default `24000`). Missing values come from the model's defaults. Any other field is passed to [`POST /audio/speech`](https://docs.deapi.ai/api/v2/audio/speech).

### `listen(audio, options)`

`filetype` (default `mp3`), `includeTimestamps` (default `false`), `model`, `mode` (`async` or `sync`, default from the constructor), `timestampLevel` (`segment` or `word`, sync only). Any other field is passed to the transcription endpoint.

### `transcribeSync(audio, options)`

`filetype` (default `mp3`), `model` (default `FluidSpeechPro`, or `listeningModel.name` when `listeningMode` is `sync`), `includeTimestamps` (default `false`), `timestampLevel` (`segment` by default, or `word`). Returns `{ text, language, duration, price, requestId, timestampLevel?, segments? }`. Any other field is passed to `POST /audio/transcriptions/sync`.

### `transcribeSyncPrice(input)`

`{ durationSeconds }` or `{ audio, filetype? }`, plus optional `model`. Returns `{ price }` in USD from `POST /audio/transcriptions/sync/price`. A length the synchronous endpoint does not take is rejected with the API's 422 message.

## How it works

deAPI runs jobs asynchronously. `speak` and `listen` submit a job, poll `GET /jobs/{id}` until it is done, then download the result. In sync mode `listen` (and `transcribeSync`) make a single request to `POST /audio/transcriptions/sync` instead. Pricing is per job (per second of audio for synchronous transcription), see [deapi.ai/pricing](https://deapi.ai/pricing).

## Development

```bash
npm install
npm test                          # unit tests (mocked)
npm run test:coverage             # unit tests with coverage
DEAPI_API_KEY=... npm test        # also runs the live round-trip test
npm run typecheck:examples        # type-checks examples/ against src/
npm run build
```

## License

MIT
