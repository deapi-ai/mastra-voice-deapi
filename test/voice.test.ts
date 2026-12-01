import { Readable } from 'node:stream';

import { describe, expect, it, vi } from 'vitest';

import { DeapiError, DeapiVoice } from '../src/index.js';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

async function readAll(stream: NodeJS.ReadableStream) {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk as Buffer));
  return Buffer.concat(chunks);
}

describe('DeapiVoice (mocked)', () => {
  it('throws without an API key', () => {
    const previous = process.env.DEAPI_API_KEY;
    delete process.env.DEAPI_API_KEY;
    expect(() => new DeapiVoice()).toThrow(/DEAPI_API_KEY/);
    if (previous) process.env.DEAPI_API_KEY = previous;
  });

  it('speak submits a job, polls it and streams the audio', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ data: { request_id: 'req-1' } }))
      .mockResolvedValueOnce(jsonResponse({ data: { status: 'processing' } }))
      .mockResolvedValueOnce(jsonResponse({ data: { status: 'done', result_url: 'https://results.example/a.mp3' } }))
      .mockResolvedValueOnce(new Response(Buffer.from('MP3DATA')));

    const voice = new DeapiVoice({ speechModel: { apiKey: 'k' }, listeningModel: { apiKey: 'k' }, pollIntervalMs: 1, fetch: fetchMock });
    const audio = await readAll(await voice.speak('Hello there', { speaker: 'bm_george', lang: 'en-gb' }));

    expect(audio.toString()).toBe('MP3DATA');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.deapi.ai/api/v2/audio/speech');
    expect(init.headers.Authorization).toBe('Bearer k');
    expect(JSON.parse(init.body)).toMatchObject({ text: 'Hello there', model: 'Kokoro', voice: 'bm_george', lang: 'en-gb', format: 'mp3' });
    expect(fetchMock.mock.calls[1][0]).toBe('https://api.deapi.ai/api/v2/jobs/req-1');
  });

  it('speak rejects empty text', async () => {
    const voice = new DeapiVoice({ speechModel: { apiKey: 'k' }, listeningModel: { apiKey: 'k' }, fetch: vi.fn() });
    await expect(voice.speak('   ')).rejects.toThrow('Input text is empty');
  });

  it('listen uploads the audio and returns the transcript from result_url', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ data: { request_id: 'req-2' } }))
      .mockResolvedValueOnce(jsonResponse({ data: { status: 'done', result: null, result_url: 'https://results.example/t.txt' } }))
      .mockResolvedValueOnce(new Response('Hello world.\n'));

    const voice = new DeapiVoice({ speechModel: { apiKey: 'k' }, listeningModel: { apiKey: 'k' }, pollIntervalMs: 1, fetch: fetchMock });
    const text = await voice.listen(Readable.from([Buffer.from('fake-audio')]), { filetype: 'wav' });

    expect(text).toBe('Hello world.');
    const form = fetchMock.mock.calls[0][1].body as FormData;
    expect(form.get('model')).toBe('WhisperLargeV3Ct2');
    expect(form.get('include_ts')).toBe('false');
    expect((form.get('source_file') as File).name).toBe('audio.wav');
  });

  it('surfaces job failures and API errors', async () => {
    const failing = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ data: { request_id: 'req-3' } }))
      .mockResolvedValueOnce(jsonResponse({ data: { status: 'error', error_code: 'E1', error_reason: 'bad input' } }));
    const voice = new DeapiVoice({ speechModel: { apiKey: 'k' }, listeningModel: { apiKey: 'k' }, pollIntervalMs: 1, fetch: failing });
    await expect(voice.speak('hi there')).rejects.toThrow('E1: bad input');

    const unauthorized = vi.fn().mockResolvedValueOnce(jsonResponse({ message: 'Unauthenticated.' }, 401));
    const voice2 = new DeapiVoice({ speechModel: { apiKey: 'k' }, listeningModel: { apiKey: 'k' }, fetch: unauthorized });
    await expect(voice2.speak('hi there')).rejects.toThrow('401: Unauthenticated.');
  });

  it('getSpeakers maps the model catalog voices', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse({
        data: [
          { slug: 'Kokoro', languages: [{ name: 'English (GB)', slug: 'en-gb', voices: [{ name: 'George', slug: 'bm_george', gender: 'male' }] }] },
        ],
      }),
    );
    const voice = new DeapiVoice({ speechModel: { apiKey: 'k' }, listeningModel: { apiKey: 'k' }, fetch: fetchMock });
    expect(await voice.getSpeakers()).toEqual([
      { voiceId: 'bm_george', name: 'George', language: 'en-gb', languageName: 'English (GB)', gender: 'male' },
    ]);
  });
});

// Shapes taken from GET /models (info.defaults and info.features of the TTS models).
const CATALOG = [
  {
    slug: 'Kokoro',
    info: {
      defaults: { lang: 'en-us', speed: 1, voice: 'af_alloy', format: 'mp3', sample_rate: 24000 },
      features: { supports_voice_clone: false, supports_custom_voice: true, supports_voice_design: false },
    },
  },
  {
    slug: 'Chatterbox',
    info: {
      defaults: { lang: 'en', speed: 1, voice: 'default', format: 'mp3', sample_rate: 24000 },
      features: { supports_voice_clone: false, supports_custom_voice: true, supports_voice_design: false },
    },
  },
  {
    slug: 'Qwen3_TTS_12Hz_1_7B_CustomVoice',
    info: {
      defaults: { lang: 'English', speed: 1, voice: 'Vivian', format: 'mp3', sample_rate: 24000 },
      features: { supports_voice_clone: false, supports_custom_voice: true, supports_voice_design: false },
    },
  },
  {
    slug: 'Qwen3_TTS_12Hz_1_7B_VoiceDesign',
    info: {
      defaults: { lang: 'English', speed: 1, voice: 'default', format: 'mp3', sample_rate: 24000 },
      features: { supports_voice_clone: false, supports_custom_voice: false, supports_voice_design: true },
    },
  },
  { slug: 'NoDefaultsTTS', info: { defaults: null, features: null } },
  { slug: 'NoVoiceTTS', info: { defaults: { lang: 'en' } } },
];

/** Routes requests by URL: the model catalog (optionally split into pages), job submit, job status, download. */
function routedFetch(pages: unknown[][] = [CATALOG]) {
  return vi.fn(async (url: string | URL | Request, _init?: RequestInit) => {
    const parsed = new URL(String(url));
    if (parsed.pathname.endsWith('/models')) {
      const page = Number(parsed.searchParams.get('page') ?? '1');
      return jsonResponse({ data: pages[page - 1] ?? [], meta: { current_page: page, last_page: pages.length } });
    }
    if (parsed.pathname.endsWith('/audio/speech')) return jsonResponse({ data: { request_id: 'req-tts' } });
    if (parsed.pathname.includes('/jobs/')) {
      return jsonResponse({ data: { status: 'done', result_url: 'https://results.example/a.mp3' } });
    }
    return new Response(Buffer.from('MP3DATA'));
  });
}

function speechBody(fetchMock: ReturnType<typeof routedFetch>) {
  const call = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/audio/speech'));
  if (!call) throw new Error('no speech request');
  return JSON.parse(String(call[1]?.body));
}

function catalogCalls(fetchMock: ReturnType<typeof routedFetch>) {
  return fetchMock.mock.calls.filter(([url]) => String(url).includes('/models')).map(([url]) => String(url));
}

function voiceWith(fetchMock: ReturnType<typeof routedFetch>, config: Record<string, unknown> = {}) {
  return new DeapiVoice({ speechModel: { apiKey: 'k' }, listeningModel: { apiKey: 'k' }, pollIntervalMs: 1, fetch: fetchMock, ...config });
}

describe('DeapiVoice speak defaults per model', () => {
  it('Kokoro keeps the built-in defaults and does not read the catalog', async () => {
    const fetchMock = routedFetch();
    const audio = await readAll(await voiceWith(fetchMock).speak('Hello there'));

    expect(audio.toString()).toBe('MP3DATA');
    expect(catalogCalls(fetchMock)).toEqual([]);
    expect(speechBody(fetchMock)).toEqual({
      text: 'Hello there',
      model: 'Kokoro',
      voice: 'af_alloy',
      lang: 'en-us',
      format: 'mp3',
      sample_rate: 24000,
      speed: 1,
    });
  });

  it('Kokoro uses the constructor speaker', async () => {
    const fetchMock = routedFetch();
    await voiceWith(fetchMock, { speaker: 'af_nova' }).speak('Hello there');
    expect(speechBody(fetchMock)).toMatchObject({ voice: 'af_nova', lang: 'en-us' });
  });

  it('Chatterbox takes lang and voice from the model defaults', async () => {
    const fetchMock = routedFetch();
    await voiceWith(fetchMock, { speechModel: { name: 'Chatterbox', apiKey: 'k' } }).speak('Hello there');

    expect(catalogCalls(fetchMock)).toEqual(['https://api.deapi.ai/api/v2/models?per_page=100&page=1']);
    const body = speechBody(fetchMock);
    expect(body).toEqual({ text: 'Hello there', model: 'Chatterbox', lang: 'en', voice: 'default', format: 'mp3', sample_rate: 24000, speed: 1 });
    expect(body).not.toHaveProperty('mode');
  });

  it('Qwen3 CustomVoice takes lang and voice from the defaults and passes a style instruction', async () => {
    const fetchMock = routedFetch();
    const voice = voiceWith(fetchMock, { speechModel: { name: 'Qwen3_TTS_12Hz_1_7B_CustomVoice', apiKey: 'k' } });
    await voice.speak('Hello there', { instructions: 'Speak with a happy tone' });

    expect(speechBody(fetchMock)).toMatchObject({
      model: 'Qwen3_TTS_12Hz_1_7B_CustomVoice',
      lang: 'English',
      voice: 'Vivian',
      instruct: 'Speak with a happy tone',
    });
    expect(speechBody(fetchMock)).not.toHaveProperty('mode');
  });

  it('Qwen3 VoiceDesign sends mode voice_design and the constructor instructions', async () => {
    const fetchMock = routedFetch();
    const voice = voiceWith(fetchMock, {
      speechModel: { name: 'Qwen3_TTS_12Hz_1_7B_VoiceDesign', apiKey: 'k' },
      instructions: 'A warm female voice with a British accent',
    });
    await voice.speak('Hello there');

    const body = speechBody(fetchMock);
    expect(body).toEqual({
      text: 'Hello there',
      model: 'Qwen3_TTS_12Hz_1_7B_VoiceDesign',
      mode: 'voice_design',
      instruct: 'A warm female voice with a British accent',
      lang: 'English',
      format: 'mp3',
      sample_rate: 24000,
      speed: 1,
    });
  });

  it('Qwen3 VoiceDesign takes the description from speak options (instruct alias too)', async () => {
    const fetchMock = routedFetch();
    const voice = voiceWith(fetchMock, { instructions: 'ignored' });
    await voice.speak('Hello there', { model: 'Qwen3_TTS_12Hz_1_7B_VoiceDesign', instruct: 'A deep calm male voice', lang: 'French' });
    expect(speechBody(fetchMock)).toMatchObject({ mode: 'voice_design', instruct: 'A deep calm male voice', lang: 'French' });
  });

  it('Qwen3 VoiceDesign without a description fails before submitting a job', async () => {
    const fetchMock = routedFetch();
    const voice = voiceWith(fetchMock, { speechModel: { name: 'Qwen3_TTS_12Hz_1_7B_VoiceDesign', apiKey: 'k' } });
    await expect(voice.speak('Hello there')).rejects.toThrow(/Pass instructions/);
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/audio/speech'))).toBe(false);
  });

  it('explicit options override the catalog defaults', async () => {
    const fetchMock = routedFetch();
    const voice = voiceWith(fetchMock, { speechModel: { name: 'Chatterbox', apiKey: 'k' } });
    await voice.speak('Hallo zusammen', { lang: 'de', speaker: 'default', speed: 1, format: 'mp3', sampleRate: 24000, mode: 'custom_voice' });

    expect(catalogCalls(fetchMock)).toEqual([]);
    expect(speechBody(fetchMock)).toMatchObject({ model: 'Chatterbox', lang: 'de', voice: 'default', mode: 'custom_voice' });
  });

  it('a partial override keeps the explicit value and fills the rest from the catalog', async () => {
    const fetchMock = routedFetch();
    const voice = voiceWith(fetchMock, { speechModel: { name: 'Qwen3_TTS_12Hz_1_7B_CustomVoice', apiKey: 'k' }, speaker: 'Dylan' });
    await voice.speak('Hello there', { lang: 'Chinese' });
    expect(speechBody(fetchMock)).toMatchObject({ lang: 'Chinese', voice: 'Dylan' });
  });

  it('the constructor speaker of one model is not sent to another model', async () => {
    const fetchMock = routedFetch();
    const voice = voiceWith(fetchMock, { speaker: 'bm_george' });
    await voice.speak('Hello there', { model: 'Chatterbox' });
    expect(speechBody(fetchMock)).toMatchObject({ model: 'Chatterbox', voice: 'default', lang: 'en' });
  });

  it('caches the catalog and follows its pages', async () => {
    const fetchMock = routedFetch([CATALOG.slice(0, 2), CATALOG.slice(2)]);
    const voice = voiceWith(fetchMock, { speechModel: { name: 'Qwen3_TTS_12Hz_1_7B_CustomVoice', apiKey: 'k' } });
    await voice.speak('Hello there');
    await voice.speak('Hello again');

    expect(catalogCalls(fetchMock)).toEqual([
      'https://api.deapi.ai/api/v2/models?per_page=100&page=1',
      'https://api.deapi.ai/api/v2/models?per_page=100&page=2',
    ]);
    expect(speechBody(fetchMock)).toMatchObject({ voice: 'Vivian' });
  });

  it('fails clearly when the model is unknown or has no defaults', async () => {
    const fetchMock = routedFetch();
    await expect(voiceWith(fetchMock).speak('Hello there', { model: 'MissingModel' })).rejects.toThrow(/not found in the model catalog/);
    await expect(voiceWith(fetchMock).speak('Hello there', { model: 'NoDefaultsTTS' })).rejects.toThrow(/no default language/);
    await expect(voiceWith(fetchMock).speak('Hello there', { model: 'NoVoiceTTS' })).rejects.toThrow(/no default voice/);
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/audio/speech'))).toBe(false);
  });

  it('does not cache a failed catalog request', async () => {
    const fetchMock = routedFetch();
    fetchMock.mockImplementationOnce(async () => jsonResponse({ message: 'Server Error' }, 500));
    const voice = voiceWith(fetchMock, { speechModel: { name: 'Chatterbox', apiKey: 'k' } });

    await expect(voice.speak('Hello there')).rejects.toThrow('500: Server Error');
    await voice.speak('Hello there');
    expect(speechBody(fetchMock)).toMatchObject({ voice: 'default', lang: 'en' });
  });
});

describe('DeapiVoice other paths', () => {
  it('getSpeakers fails for a model missing from the catalog', async () => {
    const fetchMock = routedFetch();
    const voice = voiceWith(fetchMock, { speechModel: { name: 'MissingModel', apiKey: 'k' } });
    await expect(voice.getSpeakers()).rejects.toThrow(/not found/);
  });

  it('listen returns the inline JSON transcript and forwards extra fields', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ data: { request_id: 'req-4' } }))
      .mockResolvedValueOnce(jsonResponse({ data: { status: 'done', result: '{"text":" Hi there. ","language":"en"}' } }));
    const voice = voiceWith(fetchMock as never);
    const text = await voice.listen(Readable.from(['fake-audio']), { includeTimestamps: true, language: 'en', skipped: undefined });

    expect(text).toBe('Hi there.');
    const form = fetchMock.mock.calls[0][1].body as FormData;
    expect(form.get('include_ts')).toBe('true');
    expect(form.get('language')).toBe('en');
    expect(form.has('skipped')).toBe(false);
  });

  it('reports a missing request id, a missing result and a failed download', async () => {
    const noId = vi.fn().mockResolvedValueOnce(jsonResponse({ data: {} }));
    await expect(voiceWith(noId as never).speak('Hello there')).rejects.toThrow(/request_id/);

    const noUrl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ data: { request_id: 'r' } }))
      .mockResolvedValueOnce(jsonResponse({ data: { status: 'done' } }));
    await expect(voiceWith(noUrl as never).speak('Hello there')).rejects.toThrow(/without an audio URL/);

    const noTranscript = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ data: { request_id: 'r' } }))
      .mockResolvedValueOnce(jsonResponse({ data: { status: 'done', result: '' } }));
    await expect(voiceWith(noTranscript as never).listen(Readable.from(['a']))).rejects.toThrow(/without a transcript/);

    const badDownload = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ data: { request_id: 'r' } }))
      .mockResolvedValueOnce(jsonResponse({ data: { status: 'done', result_url: 'https://results.example/a.mp3' } }))
      .mockResolvedValueOnce(new Response('gone', { status: 404 }));
    await expect(voiceWith(badDownload as never).speak('Hello there')).rejects.toThrow('(404)');
  });

  it('times out a job that never finishes and keeps a non-JSON error body', async () => {
    const pending = vi.fn(async (url: string) =>
      String(url).endsWith('/audio/speech') ? jsonResponse({ data: { request_id: 'r' } }) : jsonResponse({ data: { status: 'processing' } }),
    );
    await expect(voiceWith(pending as never, { timeoutMs: 5 }).speak('Hello there')).rejects.toThrow(/did not finish within 5 ms/);

    const htmlError = vi.fn().mockResolvedValueOnce(new Response('<html>Bad Gateway</html>', { status: 502 }));
    await expect(voiceWith(htmlError as never).speak('Hello there')).rejects.toThrow('502: <html>Bad Gateway</html>');
  });

  it('reads text from a stream and accepts per-model API keys', async () => {
    const previous = process.env.DEAPI_API_KEY;
    process.env.DEAPI_API_KEY = 'env-key';
    try {
      const fetchMock = routedFetch();
      const voice = new DeapiVoice({ pollIntervalMs: 1, fetch: fetchMock, baseUrl: 'https://proxy.example/api/v2/' });
      await voice.speak(Readable.from(['Hello ', 'stream']));
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe('https://proxy.example/api/v2/audio/speech');
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer env-key');
      expect(speechBody(fetchMock).text).toBe('Hello stream');
      expect(await voice.getListener()).toEqual({ enabled: true });
    } finally {
      if (previous === undefined) delete process.env.DEAPI_API_KEY;
      else process.env.DEAPI_API_KEY = previous;
    }
  });

  it('throws without a listening API key', () => {
    const previous = process.env.DEAPI_API_KEY;
    delete process.env.DEAPI_API_KEY;
    try {
      expect(() => new DeapiVoice({ speechModel: { apiKey: 'k' } })).toThrow(/listening model/);
    } finally {
      if (previous !== undefined) process.env.DEAPI_API_KEY = previous;
    }
  });
});

// Shape of POST /audio/transcriptions/sync with include_ts=true and ts_level=word.
const SYNC_RESPONSE = {
  data: {
    request_id: 'req-sync',
    transcription: ' Good morning. This is a short test. ',
    duration: 2.4,
    language: 'en',
    price: 0.001,
    ts_level: 'word',
    segments: [
      {
        start: 0,
        end: 2.2,
        text: 'Good morning. This is a short test.',
        words: [
          { word: 'Good', start: 0, end: 0.3 },
          { word: 'morning.', start: 0.3, end: 0.8 },
        ],
      },
    ],
  },
};

function syncFetch(response: Response = jsonResponse(SYNC_RESPONSE)) {
  return vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => response);
}

function sentForm(fetchMock: ReturnType<typeof syncFetch>) {
  return fetchMock.mock.calls[0][1]?.body as FormData;
}

describe('DeapiVoice sync transcription', () => {
  it('listen keeps async mode by default', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ data: { request_id: 'r' } }))
      .mockResolvedValueOnce(jsonResponse({ data: { status: 'done', result: 'async text' } }));
    const voice = voiceWith(fetchMock as never);

    expect(await voice.listen(Readable.from(['a']))).toBe('async text');
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.deapi.ai/api/v2/audio/transcriptions');
    expect(voice['listeningModel']?.name).toBe('WhisperLargeV3Ct2');
  });

  it('listeningMode sync sends one multipart request and returns the text', async () => {
    const fetchMock = syncFetch();
    const voice = voiceWith(fetchMock, { listeningMode: 'sync' });
    const text = await voice.listen(Readable.from([Buffer.from('fake-audio')]), { filetype: 'webm' });

    expect(text).toBe('Good morning. This is a short test.');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.deapi.ai/api/v2/audio/transcriptions/sync');
    expect(init?.method).toBe('POST');
    const headers = init?.headers as Record<string, string>;
    expect(headers.Accept).toBe('application/json');
    expect(headers.Authorization).toBe('Bearer k');
    const form = sentForm(fetchMock);
    expect(form.get('model')).toBe('FluidSpeechPro');
    expect(form.get('include_ts')).toBe('false');
    expect(form.has('ts_level')).toBe(false);
    const file = form.get('source_file') as File;
    expect(file.name).toBe('audio.webm');
    expect(Buffer.from(await file.arrayBuffer()).toString()).toBe('fake-audio');
    expect(voice['listeningModel']?.name).toBe('FluidSpeechPro');
  });

  it('mode sync per call switches one call and leaves the async model alone', async () => {
    const fetchMock = syncFetch();
    const voice = voiceWith(fetchMock, { listeningModel: { name: 'WhisperLargeV3Ct2', apiKey: 'k' } });
    await voice.listen(Readable.from(['a']), { mode: 'sync', includeTimestamps: true, timestampLevel: 'segment' });

    expect(fetchMock.mock.calls[0][0]).toBe('https://api.deapi.ai/api/v2/audio/transcriptions/sync');
    const form = sentForm(fetchMock);
    expect(form.get('model')).toBe('FluidSpeechPro');
    expect(form.get('include_ts')).toBe('true');
    expect(form.get('ts_level')).toBe('segment');
    expect(form.has('mode')).toBe(false);
    expect(form.has('timestampLevel')).toBe(false);
  });

  it('mode async per call overrides a sync instance and uses the async default model', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ data: { request_id: 'r' } }))
      .mockResolvedValueOnce(jsonResponse({ data: { status: 'done', result: 'long audio text' } }));
    const voice = voiceWith(fetchMock as never, { listeningMode: 'sync' });

    expect(await voice.listen(Readable.from(['a']), { mode: 'async', timestampLevel: 'word' })).toBe('long audio text');
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.deapi.ai/api/v2/audio/transcriptions');
    const form = fetchMock.mock.calls[0][1].body as FormData;
    expect(form.get('model')).toBe('WhisperLargeV3Ct2');
    expect(form.has('timestampLevel')).toBe(false);
    expect(form.has('mode')).toBe(false);
  });

  it('uses the configured listening model in sync mode and per-call model overrides', async () => {
    const fetchMock = syncFetch();
    const voice = voiceWith(fetchMock, { listeningMode: 'sync', listeningModel: { name: 'OtherSyncModel', apiKey: 'k' } });
    await voice.listen(Readable.from(['a']));
    expect(sentForm(fetchMock).get('model')).toBe('OtherSyncModel');

    const fetchMock2 = syncFetch();
    await voiceWith(fetchMock2, { listeningMode: 'sync' }).listen(Readable.from(['a']), { model: 'PerCallModel', extra: 1 });
    expect(sentForm(fetchMock2).get('model')).toBe('PerCallModel');
    expect(sentForm(fetchMock2).get('extra')).toBe('1');
  });

  it('transcribeSync returns language, duration, price and word timestamps', async () => {
    const fetchMock = syncFetch();
    const voice = voiceWith(fetchMock);
    const result = await voice.transcribeSync(Buffer.from('fake-audio'), { includeTimestamps: true, timestampLevel: 'word' });

    expect(result).toEqual({
      text: 'Good morning. This is a short test.',
      language: 'en',
      duration: 2.4,
      price: 0.001,
      requestId: 'req-sync',
      timestampLevel: 'word',
      segments: SYNC_RESPONSE.data.segments,
    });
    expect(sentForm(fetchMock).get('ts_level')).toBe('word');
    expect(sentForm(fetchMock).get('model')).toBe('FluidSpeechPro');
  });

  it('transcribeSync accepts a stream and returns only the text fields without timestamps', async () => {
    const fetchMock = syncFetch(jsonResponse({ data: { transcription: 'Hi.', duration: 1.1, language: 'en', price: 0.0005 } }));
    const result = await voiceWith(fetchMock).transcribeSync(Readable.from(['a']), { timestampLevel: 'word' });
    expect(result).toEqual({ text: 'Hi.', duration: 1.1, language: 'en', price: 0.0005 });
    expect(sentForm(fetchMock).has('ts_level')).toBe(false);
  });

  it('explains a 404 with a hint to switch to async', async () => {
    const fetchMock = syncFetch(jsonResponse({ message: 'Not Found' }, 404));
    const error = await voiceWith(fetchMock, { listeningMode: 'sync' })
      .listen(Readable.from(['a']))
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DeapiError);
    expect((error as DeapiError).status).toBe(404);
    expect((error as Error).message).toMatch(/not available for this request \(HTTP 404\).*mode: 'async'/);
    expect((error as Error).cause).toBeInstanceOf(DeapiError);
  });

  it('explains a 422 on model with a hint to switch to async', async () => {
    const fetchMock = syncFetch(
      jsonResponse(
        { message: 'This model is not available on your plan.', errors: { model: ['This model is not available on your plan.'] } },
        422,
      ),
    );
    const error = (await voiceWith(fetchMock)
      .transcribeSync(Buffer.from('a'))
      .catch((e: unknown) => e)) as DeapiError;
    expect(error.status).toBe(422);
    expect(error.errors).toEqual({ model: ['This model is not available on your plan.'] });
    expect(error.message).toMatch(/model "FluidSpeechPro" is not available for this request \(HTTP 422 on `model`\): This model is not available on your plan\..*mode: 'async'/);
  });

  it('explains audio that is too long with a hint to use async', async () => {
    const tooLong = 'The audio is 66.0 s long; synchronous transcription takes up to 60 s.';
    const fetchMock = syncFetch(jsonResponse({ message: tooLong, errors: { source_file: [tooLong] } }, 422));
    await expect(voiceWith(fetchMock, { listeningMode: 'sync' }).listen(Readable.from(['a']))).rejects.toThrow(
      /short audio clips\): The audio is 66\.0 s long; synchronous transcription takes up to 60 s\. For longer audio, use listen\(\) with mode: 'async'/,
    );
  });

  it('keeps other errors as they are', async () => {
    const balance = syncFetch(jsonResponse({ message: 'Not enough balance.', errors: { balance: ['Not enough balance.'] } }, 422));
    await expect(voiceWith(balance).transcribeSync(Buffer.from('a'))).rejects.toThrow(
      'deAPI request /audio/transcriptions/sync failed with 422: Not enough balance.',
    );

    const limited = syncFetch(new Response('Too Many Requests', { status: 429 }));
    await expect(voiceWith(limited).transcribeSync(Buffer.from('a'))).rejects.toThrow('429: Too Many Requests');

    const network = vi.fn().mockRejectedValueOnce(new TypeError('fetch failed'));
    await expect(voiceWith(network as never).transcribeSync(Buffer.from('a'))).rejects.toThrow('fetch failed');
  });

  it('transcribeSyncPrice sends the duration or the audio and returns the price', async () => {
    const byDuration = syncFetch(jsonResponse({ data: { price: 0.024 } }));
    expect(await voiceWith(byDuration).transcribeSyncPrice({ durationSeconds: 12.5 })).toEqual({ price: 0.024 });
    expect(byDuration.mock.calls[0][0]).toBe('https://api.deapi.ai/api/v2/audio/transcriptions/sync/price');
    expect(sentForm(byDuration).get('model')).toBe('FluidSpeechPro');
    expect(sentForm(byDuration).get('duration_seconds')).toBe('12.5');
    expect(sentForm(byDuration).has('source_file')).toBe(false);

    const byAudio = syncFetch(jsonResponse({ data: { price: 0.002 } }));
    await voiceWith(byAudio).transcribeSyncPrice({ audio: Readable.from(['fake-audio']), filetype: 'wav', model: 'OtherSyncModel' });
    const form = sentForm(byAudio);
    expect(form.get('model')).toBe('OtherSyncModel');
    expect((form.get('source_file') as File).name).toBe('audio.wav');
    expect(form.has('duration_seconds')).toBe(false);
  });

  it('transcribeSyncPrice passes API errors through and fails without a price', async () => {
    const tooLong = 'The duration seconds field must not be greater than the limit.';
    const rejected = syncFetch(jsonResponse({ message: tooLong, errors: { duration_seconds: [tooLong] } }, 422));
    await expect(voiceWith(rejected).transcribeSyncPrice({ durationSeconds: 600 })).rejects.toThrow(`422: ${tooLong}`);

    const noPrice = syncFetch(jsonResponse({ data: {} }));
    await expect(voiceWith(noPrice).transcribeSyncPrice({ audio: Buffer.from('a') })).rejects.toThrow(/returned no price/);
  });

  it('fails on a response without a transcript and on an unknown mode', async () => {
    const empty = syncFetch(jsonResponse({ data: {} }));
    await expect(voiceWith(empty).transcribeSync(Buffer.from('a'))).rejects.toThrow(/returned no transcript/);

    expect(() => voiceWith(syncFetch(), { listeningMode: 'realtime' })).toThrow(/Unknown listening mode "realtime"/);
    await expect(voiceWith(syncFetch()).listen(Readable.from(['a']), { mode: 'stream' as never })).rejects.toThrow(/Unknown listening mode/);
  });
});

describe.skipIf(!process.env.DEAPI_API_KEY)('DeapiVoice (live API)', () => {
  it('round-trips speech to text', async () => {
    const voice = new DeapiVoice();
    const speakers = await voice.getSpeakers();
    expect(speakers.some(s => s.voiceId === 'af_alloy')).toBe(true);

    const audio = await readAll(await voice.speak('The quick brown fox jumps over the lazy dog.'));
    expect(audio.length).toBeGreaterThan(1000);

    const transcript = await voice.listen(Readable.from([audio]));
    expect(transcript.toLowerCase()).toContain('quick brown fox');
  }, 180_000);
});
