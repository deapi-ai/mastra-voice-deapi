import { PassThrough } from 'node:stream';

import { MastraVoice } from '@mastra/core/voice';

const DEFAULT_BASE_URL = 'https://api.deapi.ai/api/v2';
const DEFAULT_SPEECH_MODEL = 'Kokoro';
const DEFAULT_LISTENING_MODEL = 'WhisperLargeV3Ct2';
const DEFAULT_SYNC_LISTENING_MODEL = 'FluidSpeechPro';
const ASYNC_HINT = "Use listen() with mode: 'async' (the default) instead.";
/** Built-in defaults for the default model, so Kokoro works without a catalog lookup. */
const KOKORO_DEFAULTS = { voice: 'af_alloy', lang: 'en-us' } as const;
const DEFAULT_FORMAT = 'mp3';
const DEFAULT_SAMPLE_RATE = 24000;
const DEFAULT_SPEED = 1;
/** The API returns at most 100 models per page. */
const MODELS_PER_PAGE = 100;
const MODEL_CACHE_TTL_MS = 10 * 60 * 1000;

/** Text-to-speech models available on deAPI. Any other model slug from `GET /models` also works. */
export type DeapiSpeechModel =
  | 'Kokoro'
  | 'Chatterbox'
  | 'Qwen3_TTS_12Hz_1_7B_CustomVoice'
  | 'Qwen3_TTS_12Hz_1_7B_VoiceDesign'
  | (string & {});

/** Speech-to-text models available on deAPI. `FluidSpeechPro` is the synchronous transcription model. */
export type DeapiListeningModel = 'WhisperLargeV3Ct2' | 'FluidSpeechPro' | (string & {});

/**
 * How `listen()` transcribes. `async` (default) submits a job and polls it, for audio of any length.
 * `sync` is fast transcription for short audio clips: the transcript comes back in the same HTTP response.
 * Use `async` for longer audio.
 */
export type DeapiListeningMode = 'async' | 'sync';

/** Timestamp detail of a synchronous transcription. */
export type DeapiTimestampLevel = 'segment' | 'word';

/** TTS mode. `custom_voice` uses a preset voice, `voice_design` creates a voice from a text description. */
export type DeapiSpeechMode = 'custom_voice' | 'voice_design' | (string & {});

export interface DeapiModelConfig<TModel extends string = string> {
  name?: TModel;
  apiKey?: string;
}

export interface DeapiVoiceConfig {
  speechModel?: DeapiModelConfig<DeapiSpeechModel>;
  listeningModel?: DeapiModelConfig<DeapiListeningModel>;
  /**
   * How `listen()` transcribes: `async` (default) or `sync`. Sync is fast transcription for short audio clips, suited to
   * voice agents (utterances, commands, voice notes); longer audio needs `async`. Sync uses `FluidSpeechPro` unless
   * `listeningModel.name` is set. Synchronous transcription is in limited
   * availability; accounts without access get a 404 or a 422 on `model`.
   */
  listeningMode?: DeapiListeningMode;
  /**
   * Default voice ID for the speech model, for example `af_alloy` or `bm_george` (Kokoro) or `Vivian` (Qwen3 CustomVoice).
   * Defaults to the model's default voice from the deAPI model catalog (`af_alloy` for Kokoro).
   */
  speaker?: string;
  /**
   * Voice description or style instruction, sent as `instruct`. Required by Qwen3 VoiceDesign
   * (for example "A warm female voice with a British accent"), optional style control for Qwen3 CustomVoice.
   */
  instructions?: string;
  /** Override the API base URL. Defaults to `https://api.deapi.ai/api/v2`. */
  baseUrl?: string;
  /** How often to poll a job, in milliseconds. Defaults to 1000. */
  pollIntervalMs?: number;
  /** Give up waiting for a job after this many milliseconds. Defaults to 300000 (5 minutes). */
  timeoutMs?: number;
  /** Custom fetch implementation (useful for tests or proxies). */
  fetch?: typeof fetch;
}

export interface DeapiSpeakOptions {
  speaker?: string;
  /** Override the speech model for this call. */
  model?: DeapiSpeechModel;
  /**
   * Language code. The codes depend on the model, for example `en-us` or `en-gb` (Kokoro), `en` (Chatterbox),
   * `English` (Qwen3). Defaults to the model's default language from the model catalog.
   */
  lang?: string;
  /** TTS mode. Detected from the model catalog when omitted (`voice_design` for Qwen3 VoiceDesign). */
  mode?: DeapiSpeechMode;
  /** Voice description (VoiceDesign) or style instruction (CustomVoice). Overrides the constructor `instructions`. */
  instructions?: string;
  /** Alias of `instructions`, using the API field name. */
  instruct?: string;
  /** Speaking speed, usually between 0.5 and 2. Defaults to the model's default (1). */
  speed?: number;
  /** Output format. Defaults to the model's default (`mp3`). */
  format?: string;
  /** Output sample rate. Defaults to the model's default (24000). */
  sampleRate?: number;
  /** Extra request fields passed straight to `POST /audio/speech`. */
  [key: string]: unknown;
}

export interface DeapiListenOptions {
  /** File extension of the input audio, used for the upload file name. Defaults to `mp3`. */
  filetype?: string;
  /** Return segment timestamps in the transcript. Defaults to false. */
  includeTimestamps?: boolean;
  /** Override the listening model for this call. */
  model?: DeapiListeningModel;
  /** Override the listening mode (`async` or `sync`) for this call. */
  mode?: DeapiListeningMode;
  /** `segment` (default) or `word` timestamps. Sync mode only, used with `includeTimestamps: true`. */
  timestampLevel?: DeapiTimestampLevel;
  /** Extra request fields passed straight to the transcription endpoint. */
  [key: string]: unknown;
}

export interface DeapiTranscribeSyncOptions {
  /** File extension of the input audio, used for the upload file name. Defaults to `mp3`. */
  filetype?: string;
  /** Synchronous transcription model. Defaults to `listeningModel.name` in sync mode, otherwise `FluidSpeechPro`. */
  model?: DeapiListeningModel;
  /** Return timestamps in `segments`. Defaults to false. */
  includeTimestamps?: boolean;
  /** `segment` (default) or `word` timestamps. Used only with `includeTimestamps: true`. */
  timestampLevel?: DeapiTimestampLevel;
  /** Extra request fields passed straight to `POST /audio/transcriptions/sync`. */
  [key: string]: unknown;
}

/** Input of `transcribeSyncPrice()`: the audio length in seconds, or the audio itself. */
export type DeapiTranscribeSyncPriceInput =
  | { durationSeconds: number; model?: DeapiListeningModel }
  | { audio: NodeJS.ReadableStream | Uint8Array; filetype?: string; model?: DeapiListeningModel };

export interface DeapiTranscriptWord {
  word: string;
  start: number;
  end: number;
}

export interface DeapiTranscriptSegment {
  start: number;
  end: number;
  text: string;
  /** Present with `timestampLevel: 'word'`. Words keep their punctuation. */
  words?: DeapiTranscriptWord[];
}

/** Result of `transcribeSync()`. */
export interface DeapiSyncTranscription {
  text: string;
  /** Detected language code, for example `en` or `pl`. */
  language?: string;
  /** Audio length in seconds (the billing unit). */
  duration?: number;
  /** Price charged, in USD. */
  price?: number;
  requestId?: string;
  /** Present with `includeTimestamps: true`. */
  timestampLevel?: DeapiTimestampLevel;
  /** Present with `includeTimestamps: true`. */
  segments?: DeapiTranscriptSegment[];
}

/** An error response from the deAPI HTTP API. `errors` holds the validation errors of a 422 response, by field. */
export class DeapiError extends Error {
  readonly status: number;
  readonly errors?: Record<string, string[]>;

  constructor(message: string, status: number, errors?: Record<string, string[]>, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'DeapiError';
    this.status = status;
    this.errors = errors;
  }
}

export interface DeapiSpeaker {
  voiceId: string;
  name: string;
  language: string;
  languageName: string;
  gender?: string;
}

interface DeapiJob {
  status: string;
  result_url?: string | null;
  result?: unknown;
  error_code?: string | null;
  error_reason?: string | null;
}

interface DeapiModel {
  slug: string;
  languages?: Array<{ name: string; slug: string; voices?: Array<{ name: string; slug: string; gender?: string }> }>;
  info?: {
    defaults?: Record<string, unknown> | null;
    features?: Record<string, unknown> | null;
  } | null;
}

interface DeapiSyncTranscriptionResponse {
  data?: {
    request_id?: unknown;
    transcription?: unknown;
    duration?: unknown;
    language?: unknown;
    price?: unknown;
    ts_level?: unknown;
    segments?: unknown;
  };
}

interface DeapiModelPage {
  data?: DeapiModel[];
  meta?: { last_page?: number };
}

const FAILED_STATUSES = new Set(['error', 'failed', 'cancelled', 'canceled']);

/** Transcription results are JSON (`{ "text": ... }`) or plain text, depending on the model. */
function extractTranscript(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as { text?: unknown };
      if (typeof parsed.text === 'string') return parsed.text.trim();
    } catch {
      // Not JSON: return the raw text.
    }
  }
  return trimmed;
}

function stringOrUndefined(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function numberOrUndefined(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function firstError(errors: Record<string, string[]> | undefined, field: string): string | undefined {
  const value = errors?.[field];
  return Array.isArray(value) ? stringOrUndefined(value[0]) : stringOrUndefined(value);
}

/** Rewrites the synchronous transcription errors that mean "use async transcription instead". */
function syncError(error: unknown, modelSlug: string): unknown {
  if (!(error instanceof DeapiError)) return error;
  const rewrap = (message: string) => new DeapiError(message, error.status, error.errors, { cause: error });
  if (error.status === 404) {
    return rewrap(`Synchronous transcription is not available for this account (404). ${ASYNC_HINT}`);
  }
  if (error.status !== 422) return error;
  const modelError = firstError(error.errors, 'model');
  if (modelError) {
    return rewrap(`Synchronous transcription with model "${modelSlug}" is not available for this account: ${modelError} ${ASYNC_HINT}`);
  }
  const fileError = firstError(error.errors, 'source_file');
  if (fileError) {
    return rewrap(
      `deAPI rejected the audio for synchronous transcription (fast transcription for short audio clips): ${fileError} For longer audio, use listen() with mode: 'async' (the default).`,
    );
  }
  return error;
}

function checkListeningMode(mode: unknown): DeapiListeningMode {
  if (mode === 'async' || mode === 'sync') return mode;
  throw new Error(`Unknown listening mode "${String(mode)}". Use 'async' or 'sync'.`);
}

/**
 * deAPI voice provider for Mastra: text-to-speech (Kokoro, Chatterbox, Qwen3 TTS)
 * and speech-to-text (Whisper Large V3, CTranslate2) on open-source models.
 *
 * Create an API key at https://app.deapi.ai/settings/api-keys and set `DEAPI_API_KEY`.
 */
export class DeapiVoice extends MastraVoice {
  private readonly speechApiKey: string;
  private readonly listeningApiKey: string;
  private readonly baseUrl: string;
  private readonly pollIntervalMs: number;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  /** Speaker passed to the constructor. It applies only to the configured speech model. */
  private readonly configuredSpeaker?: string;
  private readonly instructions?: string;
  private readonly listeningMode: DeapiListeningMode;
  private modelCache?: { at: number; models: Promise<DeapiModel[]> };

  constructor({
    speechModel,
    listeningModel,
    listeningMode,
    speaker,
    instructions,
    baseUrl,
    pollIntervalMs,
    timeoutMs,
    fetch: fetchImpl,
  }: DeapiVoiceConfig = {}) {
    const defaultApiKey = process.env.DEAPI_API_KEY;
    const speechModelName = speechModel?.name ?? DEFAULT_SPEECH_MODEL;
    const mode = checkListeningMode(listeningMode ?? 'async');

    super({
      speechModel: {
        name: speechModelName,
        apiKey: speechModel?.apiKey ?? defaultApiKey,
      },
      listeningModel: {
        name: listeningModel?.name ?? (mode === 'sync' ? DEFAULT_SYNC_LISTENING_MODEL : DEFAULT_LISTENING_MODEL),
        apiKey: listeningModel?.apiKey ?? defaultApiKey,
      },
      speaker: speaker ?? (speechModelName === DEFAULT_SPEECH_MODEL ? KOKORO_DEFAULTS.voice : undefined),
    });

    const speechApiKey = speechModel?.apiKey ?? defaultApiKey;
    if (!speechApiKey) {
      throw new Error('No API key provided for speech model. Set DEAPI_API_KEY or pass apiKey in speechModel.');
    }
    const listeningApiKey = listeningModel?.apiKey ?? defaultApiKey;
    if (!listeningApiKey) {
      throw new Error('No API key provided for listening model. Set DEAPI_API_KEY or pass apiKey in listeningModel.');
    }

    this.speechApiKey = speechApiKey;
    this.listeningApiKey = listeningApiKey;
    this.configuredSpeaker = speaker;
    this.instructions = instructions;
    this.listeningMode = mode;
    this.baseUrl = (baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.pollIntervalMs = pollIntervalMs ?? 1000;
    this.timeoutMs = timeoutMs ?? 300_000;
    this.fetchImpl = fetchImpl ?? globalThis.fetch;
  }

  /** Lists the voices of the current speech model, read from deAPI's model catalog. */
  async getSpeakers(): Promise<DeapiSpeaker[]> {
    const modelSlug = this.speechModel?.name ?? DEFAULT_SPEECH_MODEL;
    const model = await this.findModel(modelSlug);
    if (!model) {
      throw new Error(`deAPI model "${modelSlug}" was not found in the model catalog.`);
    }
    return (model.languages ?? []).flatMap(language =>
      (language.voices ?? []).map(voice => ({
        voiceId: voice.slug,
        name: voice.name,
        language: language.slug,
        languageName: language.name,
        gender: voice.gender,
      })),
    );
  }

  async speak(input: string | NodeJS.ReadableStream, options?: DeapiSpeakOptions): Promise<NodeJS.ReadableStream> {
    const text = typeof input === 'string' ? input : (await this.streamToBuffer(input)).toString('utf-8');
    if (text.trim().length === 0) {
      throw new Error('Input text is empty');
    }

    const { speaker, model, lang, mode, instructions, instruct, speed, format, sampleRate, ...rest } = options ?? {};
    const instanceModel = this.speechModel?.name ?? DEFAULT_SPEECH_MODEL;
    const modelSlug = model ?? instanceModel;

    // Explicit values win: call options first, then the constructor speaker (only for the model it was set for).
    let voice = speaker ?? (modelSlug === instanceModel ? this.configuredSpeaker : undefined);
    let language = lang;
    let resolvedMode = mode;
    let resolvedFormat = format;
    let resolvedSampleRate = sampleRate;
    let resolvedSpeed = speed;

    if (modelSlug === DEFAULT_SPEECH_MODEL) {
      voice ??= KOKORO_DEFAULTS.voice;
      language ??= KOKORO_DEFAULTS.lang;
    } else if (language === undefined || resolvedMode === undefined || (voice === undefined && resolvedMode === 'custom_voice')) {
      // Every other model has its own languages and voices: fill the gaps from the model catalog.
      const catalogModel = await this.findModel(modelSlug);
      if (!catalogModel) {
        throw new Error(
          `deAPI model "${modelSlug}" was not found in the model catalog. Check the model name or pass lang and speaker explicitly.`,
        );
      }
      const defaults = catalogModel.info?.defaults ?? {};
      const features = catalogModel.info?.features ?? {};
      if (resolvedMode === undefined && features.supports_custom_voice === false && features.supports_voice_design === true) {
        resolvedMode = 'voice_design';
      }
      language ??= stringOrUndefined(defaults.lang);
      if (resolvedMode !== 'voice_design') voice ??= stringOrUndefined(defaults.voice);
      resolvedFormat ??= stringOrUndefined(defaults.format);
      resolvedSampleRate ??= numberOrUndefined(defaults.sample_rate);
      resolvedSpeed ??= numberOrUndefined(defaults.speed);
      if (language === undefined) {
        throw new Error(`deAPI model "${modelSlug}" has no default language in the model catalog. Pass lang explicitly.`);
      }
      if (voice === undefined && (resolvedMode ?? 'custom_voice') === 'custom_voice') {
        throw new Error(`deAPI model "${modelSlug}" has no default voice in the model catalog. Pass speaker explicitly.`);
      }
    }

    const instruction = instructions ?? instruct ?? this.instructions;
    if (resolvedMode === 'voice_design' && !instruction) {
      throw new Error(
        `deAPI model "${modelSlug}" creates a voice from a description. Pass instructions, for example "A warm female voice with a British accent".`,
      );
    }

    const payload: Record<string, unknown> = {
      text,
      model: modelSlug,
      lang: language,
      format: resolvedFormat ?? DEFAULT_FORMAT,
      sample_rate: resolvedSampleRate ?? DEFAULT_SAMPLE_RATE,
      speed: resolvedSpeed ?? DEFAULT_SPEED,
    };
    if (voice !== undefined) payload.voice = voice;
    if (resolvedMode !== undefined) payload.mode = resolvedMode;
    if (instruction) payload.instruct = instruction;
    Object.assign(payload, rest);

    const job = await this.runJob(this.speechApiKey, '/audio/speech', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!job.result_url) {
      throw new Error('deAPI speech job finished without an audio URL.');
    }

    const audio = await this.download(job.result_url);
    const stream = new PassThrough();
    stream.end(audio);
    return stream;
  }

  async getListener() {
    return { enabled: true };
  }

  /**
   * Transcribes audio and returns the text. By default (`async` mode) it submits a job and polls it. In `sync` mode
   * (constructor `listeningMode` or per call `mode`) it uses `transcribeSync()`, fast transcription for short audio clips.
   */
  async listen(audioStream: NodeJS.ReadableStream, options?: DeapiListenOptions): Promise<string> {
    const { mode, timestampLevel, ...listenOptions } = options ?? {};
    if (checkListeningMode(mode ?? this.listeningMode) === 'sync') {
      return (await this.transcribeSync(audioStream, { ...listenOptions, timestampLevel })).text;
    }

    const audio = await this.streamToBuffer(audioStream);
    const { filetype, includeTimestamps, model, ...rest } = listenOptions;

    const form = new FormData();
    form.append('source_file', new Blob([new Uint8Array(audio)]), `audio.${filetype ?? 'mp3'}`);
    form.append('model', String(model ?? this.listeningModelFor('async')));
    form.append('include_ts', includeTimestamps ? 'true' : 'false');
    for (const [key, value] of Object.entries(rest)) {
      if (value !== undefined && value !== null) form.append(key, String(value));
    }

    const job = await this.runJob(this.listeningApiKey, '/audio/transcriptions', { method: 'POST', body: form });
    if (typeof job.result === 'string' && job.result.length > 0) {
      return extractTranscript(job.result);
    }
    if (!job.result_url) {
      throw new Error('deAPI transcription job finished without a transcript.');
    }
    return extractTranscript((await this.download(job.result_url)).toString('utf-8'));
  }

  /**
   * Fast transcription for short audio clips: the transcript comes back in the same
   * HTTP response, with no job to poll. Returns the text with the detected language, the duration, the price and,
   * with `includeTimestamps`, segment or word timestamps. `listen()` in sync mode returns only the text.
   *
   * Synchronous transcription is in limited availability; accounts without access get a 404 or a 422 on `model`.
   * Use the default async `listen()` for longer audio or without access.
   */
  async transcribeSync(
    audio: NodeJS.ReadableStream | Uint8Array,
    options?: DeapiTranscribeSyncOptions,
  ): Promise<DeapiSyncTranscription> {
    const buffer = audio instanceof Uint8Array ? audio : await this.streamToBuffer(audio);
    const { filetype, model, includeTimestamps, timestampLevel, ...rest } = options ?? {};
    const modelSlug = String(model ?? this.listeningModelFor('sync'));

    const form = new FormData();
    form.append('source_file', new Blob([new Uint8Array(buffer)]), `audio.${filetype ?? 'mp3'}`);
    form.append('model', modelSlug);
    form.append('include_ts', includeTimestamps ? 'true' : 'false');
    if (includeTimestamps && timestampLevel) form.append('ts_level', timestampLevel);
    for (const [key, value] of Object.entries(rest)) {
      if (value !== undefined && value !== null) form.append(key, String(value));
    }

    let body: DeapiSyncTranscriptionResponse;
    try {
      body = await this.request<DeapiSyncTranscriptionResponse>(this.listeningApiKey, '/audio/transcriptions/sync', {
        method: 'POST',
        body: form,
      });
    } catch (error) {
      throw syncError(error, modelSlug);
    }

    const data = body.data ?? {};
    if (typeof data.transcription !== 'string') {
      throw new Error('deAPI synchronous transcription returned no transcript.');
    }
    const result: DeapiSyncTranscription = { text: data.transcription.trim() };
    const language = stringOrUndefined(data.language);
    const duration = numberOrUndefined(data.duration);
    const price = numberOrUndefined(data.price);
    const requestId = stringOrUndefined(data.request_id);
    if (language !== undefined) result.language = language;
    if (duration !== undefined) result.duration = duration;
    if (price !== undefined) result.price = price;
    if (requestId !== undefined) result.requestId = requestId;
    if (data.ts_level === 'segment' || data.ts_level === 'word') result.timestampLevel = data.ts_level;
    if (Array.isArray(data.segments)) result.segments = data.segments as DeapiTranscriptSegment[];
    return result;
  }

  /**
   * Price in USD of a synchronous transcription, from the audio length or the audio itself. Free, nothing is
   * transcribed. Audio the synchronous endpoint does not take (too long) is rejected with the API's 422 message.
   */
  async transcribeSyncPrice(input: DeapiTranscribeSyncPriceInput): Promise<{ price: number }> {
    const form = new FormData();
    form.append('model', String(input.model ?? this.listeningModelFor('sync')));
    if ('audio' in input) {
      const audio = input.audio instanceof Uint8Array ? input.audio : await this.streamToBuffer(input.audio);
      form.append('source_file', new Blob([new Uint8Array(audio)]), `audio.${input.filetype ?? 'mp3'}`);
    } else {
      form.append('duration_seconds', String(input.durationSeconds));
    }
    const body = await this.request<{ data?: { price?: unknown } }>(this.listeningApiKey, '/audio/transcriptions/sync/price', {
      method: 'POST',
      body: form,
    });
    const price = numberOrUndefined(body.data?.price);
    if (price === undefined) {
      throw new Error('deAPI synchronous transcription price request returned no price.');
    }
    return { price };
  }

  /** The constructor's listening model belongs to the constructor's listening mode; the other mode uses its own default. */
  private listeningModelFor(mode: DeapiListeningMode): string {
    if (mode === this.listeningMode && this.listeningModel?.name) return this.listeningModel.name;
    return mode === 'sync' ? DEFAULT_SYNC_LISTENING_MODEL : DEFAULT_LISTENING_MODEL;
  }

  /** Finds a model in the catalog. The catalog is cached for 10 minutes per instance. */
  private async findModel(slug: string): Promise<DeapiModel | undefined> {
    if (!this.modelCache || Date.now() - this.modelCache.at > MODEL_CACHE_TTL_MS) {
      const models = this.fetchModels();
      this.modelCache = { at: Date.now(), models };
      // Do not keep a failed lookup in the cache.
      models.catch(() => {
        if (this.modelCache?.models === models) this.modelCache = undefined;
      });
    }
    return (await this.modelCache.models).find(m => m.slug === slug);
  }

  private async fetchModels(): Promise<DeapiModel[]> {
    const models: DeapiModel[] = [];
    for (let page = 1; ; page++) {
      const body = await this.request<DeapiModelPage>(this.speechApiKey, `/models?per_page=${MODELS_PER_PAGE}&page=${page}`);
      const data = body.data ?? [];
      models.push(...data);
      if (data.length === 0 || page >= (body.meta?.last_page ?? 1)) return models;
    }
  }

  private async runJob(apiKey: string, path: string, init: RequestInit): Promise<DeapiJob> {
    const submitted = await this.request<{ data: { request_id: string } }>(apiKey, path, init);
    const requestId = submitted.data?.request_id;
    if (!requestId) {
      throw new Error(`deAPI did not return a request_id for ${path}.`);
    }

    const deadline = Date.now() + this.timeoutMs;
    while (Date.now() < deadline) {
      const { data: job } = await this.request<{ data: DeapiJob }>(apiKey, `/jobs/${encodeURIComponent(requestId)}`);
      if (job.status === 'done') {
        return job;
      }
      if (FAILED_STATUSES.has(job.status)) {
        const reason = [job.error_code, job.error_reason].filter(Boolean).join(': ') || 'unknown error';
        throw new Error(`deAPI job ${requestId} failed: ${reason}`);
      }
      await new Promise(resolve => setTimeout(resolve, this.pollIntervalMs));
    }
    throw new Error(`deAPI job ${requestId} did not finish within ${this.timeoutMs} ms.`);
  }

  private async request<T>(apiKey: string, path: string, init: RequestInit = {}): Promise<T> {
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${apiKey}`,
        ...(init.headers as Record<string, string> | undefined),
      },
    });
    const text = await response.text();
    if (!response.ok) {
      let message = text;
      let errors: Record<string, string[]> | undefined;
      try {
        const parsed = JSON.parse(text) as { message?: string; errors?: Record<string, string[]> | null };
        message = parsed.message ?? text;
        errors = parsed.errors ?? undefined;
      } catch {
        // Keep the raw body.
      }
      throw new DeapiError(`deAPI request ${path} failed with ${response.status}: ${message}`, response.status, errors);
    }
    return JSON.parse(text) as T;
  }

  private async download(url: string): Promise<Buffer> {
    const response = await this.fetchImpl(url);
    if (!response.ok) {
      throw new Error(`Failed to download deAPI result (${response.status}).`);
    }
    return Buffer.from(await response.arrayBuffer());
  }

  private async streamToBuffer(stream: NodeJS.ReadableStream): Promise<Buffer> {
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }
}
