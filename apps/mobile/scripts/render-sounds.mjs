/**
 * Renders the app's sounds into assets/sounds/*.wav, for the iPhone app.
 *
 * The website and the desktop app synthesise them at play time with Web Audio
 * (apps/web/lib/sounds.ts); a phone plays files. The notes below are copied from there: after a
 * change on the website, copy them again and run `node scripts/render-sounds.mjs` from apps/mobile.
 *
 * Same synthesis as Web Audio: band-limited waves, a 12 ms attack then an exponential decay, an
 * exponential glide. One gain for all the files, so that they keep the website's relative loudness.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SOUNDS = {
  chime: { notes: [{ at: 0, length: 0.5, freq: 784 }, { at: 0.14, length: 0.6, freq: 1047 }, { at: 0.28, length: 0.8, freq: 1319 }] },
  bell: { notes: [{ at: 0, length: 1.1, freq: 1568, gain: 0.7 }, { at: 0, length: 1.1, freq: 2093, gain: 0.25 }, { at: 0.22, length: 1.1, freq: 1568, gain: 0.6 }] },
  bubble: { notes: [
    { at: 0, length: 0.14, freq: 440, glideTo: 880, type: 'triangle' },
    { at: 0.13, length: 0.2, freq: 587, glideTo: 1175, type: 'triangle' },
    { at: 0.13, length: 0.2, freq: 1175, gain: 0.25 },
  ], level: 1.5 },
  alert: { notes: [{ at: 0, length: 0.2, freq: 988, type: 'square', gain: 0.35 }, { at: 0.24, length: 0.2, freq: 988, type: 'square', gain: 0.35 }, { at: 0.48, length: 0.35, freq: 1319, type: 'square', gain: 0.35 }] },
  rise: { notes: [{ at: 0, length: 0.18, freq: 587 }, { at: 0.12, length: 0.3, freq: 880 }] },
  fall: { notes: [{ at: 0, length: 0.18, freq: 880 }, { at: 0.12, length: 0.3, freq: 587 }] },
  click: { notes: [{ at: 0, length: 0.11, freq: 659, type: 'triangle' }, { at: 0.09, length: 0.18, freq: 988, type: 'triangle' }], level: 1.4 },
  tick: { notes: [{ at: 0, length: 0.11, freq: 988, type: 'triangle' }, { at: 0.09, length: 0.18, freq: 587, type: 'triangle' }], level: 1.4 },
};

const RATE = 44100;
const NYQUIST = RATE / 2;
const ATTACK = 0.012;
const FLOOR = 0.0001;
/** The loudest file peaks here: room for the phone's own processing. */
const PEAK = 0.89;

/** One sample of a band-limited wave at `phase` (in cycles), for a note at `freq`. */
function wave(type, phase, freq) {
  const x = 2 * Math.PI * phase;
  if (type === 'sine') return Math.sin(x);
  let sum = 0;
  for (let k = 1; k * freq < NYQUIST; k += 2) {
    if (type === 'square') sum += Math.sin(k * x) / k;
    else sum += ((((k - 1) / 2) % 2 === 0 ? 1 : -1) * Math.sin(k * x)) / (k * k);
  }
  return type === 'square' ? (4 / Math.PI) * sum : (8 / (Math.PI * Math.PI)) * sum;
}

/** The envelope of a note `t` seconds after it starts, as Web Audio's exponential ramps draw it. */
function envelope(t, length, peak) {
  if (t < 0) return 0;
  if (t < ATTACK) return FLOOR * Math.pow(peak / FLOOR, t / ATTACK);
  if (t < length) return peak * Math.pow(FLOOR / peak, (t - ATTACK) / (length - ATTACK));
  return FLOOR;
}

function render({ notes, level = 1 }) {
  const end = Math.max(...notes.map(n => n.at + n.length + 0.05)) + 0.02;
  const out = new Float64Array(Math.ceil(end * RATE));
  for (const n of notes) {
    const type = n.type ?? 'sine';
    const peak = n.gain ?? 1;
    let phase = 0;
    const first = Math.floor(n.at * RATE);
    const last = Math.min(out.length, Math.ceil((n.at + n.length + 0.05) * RATE));
    for (let i = first; i < last; i++) {
      const t = i / RATE - n.at;
      const freq = n.glideTo ? n.freq * Math.pow(n.glideTo / n.freq, Math.min(1, t / n.length)) : n.freq;
      out[i] += wave(type, phase, freq) * envelope(t, n.length, peak) * level;
      phase += freq / RATE;
    }
  }
  return out;
}

function wav(samples, gain) {
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((s, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s * gain)) * 32767), i * 2));
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

const rendered = Object.fromEntries(Object.entries(SOUNDS).map(([id, cue]) => [id, render(cue)]));
const loudest = Math.max(...Object.values(rendered).map(s => s.reduce((m, v) => Math.max(m, Math.abs(v)), 0)));
const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'sounds');
mkdirSync(dir, { recursive: true });
for (const [id, samples] of Object.entries(rendered)) {
  writeFileSync(join(dir, `${id}.wav`), wav(samples, PEAK / loudest));
  console.log(`${id}.wav`, `${(samples.length / RATE).toFixed(2)} s`);
}
