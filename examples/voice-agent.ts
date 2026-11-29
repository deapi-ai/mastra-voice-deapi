/**
 * A full voice loop on deAPI: listen (fast transcription) -> think (deAPI chat model) -> speak (deAPI TTS).
 *
 *   npm install @deapi/mastra-voice @deapi/ai-sdk-provider @mastra/core
 *   DEAPI_API_KEY=... node voice-agent.ts question.webm
 *
 * The answer is saved to answer.mp3. One key covers all three steps.
 */
import { createReadStream, createWriteStream } from 'node:fs';
import { extname } from 'node:path';
import { pipeline } from 'node:stream/promises';

import { createDeAPI } from '@deapi/ai-sdk-provider';
import { DeapiVoice } from '@deapi/mastra-voice';
import { Agent } from '@mastra/core/agent';

const inputPath = process.argv[2] ?? 'question.webm';
const outputPath = process.argv[3] ?? 'answer.mp3';

// Chat models are served by deAPI's OpenAI-compatible API (https://oai.deapi.ai/v1). The key comes from DEAPI_API_KEY.
const deapi = createDeAPI();

// Fast transcription for short audio clips (a spoken question or command), English TTS with Kokoro.
const voice = new DeapiVoice({ listeningMode: 'sync', speaker: 'af_nova' });

const agent = new Agent({
  id: 'voice-assistant',
  name: 'Voice assistant',
  instructions: 'You are a voice assistant. Answer in English, in one or two short sentences, as plain spoken text without markdown.',
  model: deapi('seed-2.0-mini'),
  voice,
});

// 1. Listen. transcribeSync() also returns the detected language and the price; voice.listen() returns only the text.
const heard = await voice.transcribeSync(createReadStream(inputPath), { filetype: extname(inputPath).slice(1) || 'mp3' });
console.log(`You said (${heard.language ?? 'unknown language'}): ${heard.text}`);

// 2. Think. Reasoning off and a small output limit keep a spoken answer fast and cheap.
const answer = await agent.generate(heard.text, {
  modelSettings: { maxOutputTokens: 300 },
  providerOptions: { deapi: { reasoningEffort: 'none' } },
});
console.log(`Agent: ${answer.text}`);

// 3. Speak.
const audio = await voice.speak(answer.text);
await pipeline(audio, createWriteStream(outputPath));
console.log(`Saved the spoken answer to ${outputPath}`);
