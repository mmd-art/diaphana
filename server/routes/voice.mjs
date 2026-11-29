// Gradium voice: speech to text for live mode, text to speech for reading explanations aloud.
// POST /api/transcribe  body: raw 16-bit mono PCM at 24 kHz (Content-Type: audio/pcm)  ->  { text }
// POST /api/speak       { text, level? }  ->  audio/wav
// The key stays on the server. Docs: docs.gradium.ai (speech/asr and speech/tts REST endpoints).
import { send, readJson } from "../lib/http.mjs";
import { budget, caller } from "./mri_budget.mjs";

const BASE = "https://api.gradium.ai/api";
const key = () => process.env.GRADIUM_API_KEY || "";
// Marlowe (English) from Gradium's examples; GRADIUM_VOICE_ID overrides it
const voice = () => process.env.GRADIUM_VOICE_ID || "Bla6SbVMczYnOhfK";
const SAMPLE_RATE = 24_000;
const MAX_AUDIO = SAMPLE_RATE * 2 * 15;
const MAX_TTS_CHARS = 1500;        // Gradium's free plan caps one TTS session at 1,500 characters
// Transcription can send many short phrases during a visit. Keep its allowance separate from read-aloud.
const transcriptionsOver = budget(240);
const readingsOver = budget(120);
const TOO_MANY = { error: { code: "too_many_voice_requests", message: "Too many voice requests from this address. Try again in a few minutes." } };

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    const collect = (chunk) => {
      size += chunk.length;
      if (size > limit) {
        req.off("data", collect);
        chunks.length = 0;
        reject(new Error("too large"));
      } else chunks.push(chunk);
    };
    req.on("data", collect);
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function wav(pcm) {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

async function transcribe(req, res) {
  if (!key()) return send(res, 503, { error: { code: "no_key", message: "GRADIUM_API_KEY is not set on the server." } });
  let audio;
  try { audio = await readBody(req, MAX_AUDIO); } catch { return send(res, 413, { error: { code: "too_large", message: "Send at most 15 seconds of audio." } }); }
  if (audio.length % 2) audio = audio.subarray(0, audio.length - 1);
  if (audio.length < 4800) return send(res, 200, { text: "" }); // under 0.1 s: nothing to hear
  if (transcriptionsOver(caller(req))) return send(res, 429, TOO_MANY);
  // Gradium dropped short questions sent as raw PCM. The same samples in WAV transcribed correctly.
  const q = new URLSearchParams({ input_format: "wav", json_config: JSON.stringify({ language: "en" }) });
  try {
    const r = await fetch(`${BASE}/speech/asr?${q}`, {
      method: "POST",
      // Gradium reads one 80 ms frame and stops when this says audio/pcm (tried live, 28/11)
      headers: { "x-api-key": key(), "Content-Type": "application/octet-stream" },
      body: wav(audio),
      signal: AbortSignal.timeout(30_000),
    });
    const body = await r.text();
    if (!r.ok) return send(res, 502, { error: { code: "gradium_error", message: "Gradium could not transcribe this." } });
    const words = [];
    for (const line of body.split("\n")) {
      if (!line.trim()) continue;
      try { const m = JSON.parse(line); if (m.type === "text" && m.text) words.push(m.text.trim()); } catch { /* skip a broken line */ }
    }
    send(res, 200, { text: words.join(" ").replace(/\s+/g, " ").trim() });
  } catch { send(res, 504, { error: { code: "timeout", message: "Gradium did not answer in time." } }); }
}

async function speak(req, res) {
  if (!key()) return send(res, 503, { error: { code: "no_key", message: "GRADIUM_API_KEY is not set on the server." } });
  let body;
  try { body = await readJson(req); } catch (e) { return send(res, 400, { error: { code: "bad_request", message: e.message } }); }
  const text = String(body.text || "").trim().slice(0, MAX_TTS_CHARS);
  if (!text) return send(res, 400, { error: { code: "bad_request", message: "text is empty." } });
  if (readingsOver(caller(req))) return send(res, 429, TOO_MANY);
  try {
    const r = await fetch(`${BASE}/speech/tts`, {
      method: "POST",
      headers: { "x-api-key": key(), "Content-Type": "application/json" },
      body: JSON.stringify({ text, voice_id: voice(), output_format: "wav", only_audio: true }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!r.ok) return send(res, 502, { error: { code: "gradium_error", message: "Gradium could not read this aloud." } });
    send(res, 200, Buffer.from(await r.arrayBuffer()), "audio/wav");
  } catch { send(res, 504, { error: { code: "timeout", message: "Gradium did not answer in time." } }); }
}

export const routes = { "POST /api/transcribe": transcribe, "POST /api/speak": speak };
export const health = () => ({ gradium: Boolean(key()) });
