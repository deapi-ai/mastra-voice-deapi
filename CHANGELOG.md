# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Synchronous transcription for voice agents: `listeningMode: 'sync'` in the constructor or `mode: 'sync'` per `listen()` call sends the clip to `POST /audio/transcriptions/sync` and returns the transcript from that response, with no job to poll. Fast transcription for short audio clips (the API sets the limits; use async for longer audio), default model `FluidSpeechPro`. The default stays `async`.
- `transcribeSync(audio, options)`: synchronous transcription that also returns the detected language, duration, price and, with `includeTimestamps`, segment or word timestamps (`timestampLevel`). Accepts a stream or a `Buffer`/`Uint8Array`.
- `transcribeSyncPrice({ durationSeconds } | { audio })`: price of a synchronous transcription, without transcribing.
- `examples/voice-agent.ts` and a README section on a full voice loop with a deAPI chat model (`@deapi/ai-sdk-provider`): listen with fast transcription, answer with a Mastra `Agent`, speak the answer.
- `DeapiError` (exported) with the HTTP `status` and the API validation `errors`. Synchronous transcription errors for accounts without access (404, or 422 on `model`) and for audio the API rejects as too long pass the API's message through and say to use `mode: 'async'`. Synchronous transcription is in limited availability; accounts without access get a 404 or a 422 on `model`.

## [0.1.1] - 2026-11-18

### Changed

- First release published from GitHub Actions through npm trusted publishing
  with provenance (staged, approved with 2FA). No code changes.

## [0.1.0] - 2026-11-18

First release.

### Added

- `DeapiVoice`, a Mastra voice provider (`MastraVoice`) for deAPI.
- `speak()`: text to speech with Kokoro (default), Chatterbox, Qwen3 TTS CustomVoice and Qwen3 TTS VoiceDesign, or any other text-to-speech model from the deAPI catalog. Returns an audio stream (MP3 by default).
- Model defaults: when `lang` or `speaker` is not given, the model's defaults (`info.defaults`) are read from `GET /models` and cached per instance for 10 minutes. Kokoro keeps built-in defaults (`af_alloy`, `en-us`) and needs no catalog lookup. Explicit options always win.
- Qwen3 VoiceDesign: `instructions` (constructor or per call, alias `instruct`) is sent as `instruct` with `mode: 'voice_design'`, detected from the model catalog.
- `listen()`: speech to text with Whisper Large V3 (`WhisperLargeV3Ct2`), JSON or plain-text transcripts.
- `getSpeakers()`: voices and languages of the configured speech model, from the deAPI model catalog.
- Job polling with configurable interval and timeout, readable errors with the API message, error code and reason.
- Works as an agent `voice` and inside `CompositeVoice` (input, output or both).
- Requires Node.js 22.13 or newer and `@mastra/core` 1.1 or newer (1.x).

[0.1.1]: https://github.com/deapi-ai/mastra-voice-deapi/releases/tag/v0.1.1
[0.1.0]: https://github.com/deapi-ai/mastra-voice-deapi/releases/tag/v0.1.0
