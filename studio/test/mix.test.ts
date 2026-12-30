// Music, effects and mix. No test can listen, so everything is measured: the level with ffmpeg, which did not make the sound, the rest on the samples.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import type { Edit, Effect, EffectKind, MusicLayer, Script } from '../engine/types.ts';
import type { StudioError } from '../project/paths.ts';
import { readProject } from '../project/read.ts';
import { forgetTools, run, tool } from '../setup/tools.ts';
import { measure } from '../sound/loud.ts';
import { mixFilm, type Mix } from '../sound/mix.ts';
import { change, makeRoot, readFile, writeVoice, type TestRoot } from './helpers.ts';

const SR = 48000, SCRIPT = resolve(import.meta.dirname, '../sound/mix.py');
const EFFECTS: EffectKind[] = ['hit', 'impact', 'whoosh', 'riser', 'pop', 'clack', 'shutter', 'type', 'tick', 'bell'];
const LAYERS: MusicLayer[] = ['tick', 'kick', 'half', 'clap', 'hat', 'hat16', 'bass', 'drive', 'arp', 'pad', 'bell'];

// ---- measuring

interface Sound { n: number; l: Float64Array; r: Float64Array }
/** The samples of a WAV between -1 and 1. It has to be 48 kHz, stereo, 16 bit. */
function sound(file: string): Sound {
  const b = readFileSync(file), n = b.readUInt32LE(40) / 4, l = new Float64Array(n), r = new Float64Array(n);
  assert.equal(b.toString('latin1', 0, 4) + b.toString('latin1', 8, 16) + b.toString('latin1', 36, 40), 'RIFFWAVEfmt data');
  assert.deepEqual([b.readUInt16LE(20), b.readUInt16LE(22), b.readUInt32LE(24), b.readUInt16LE(34), b.length], [1, 2, SR, 16, 44 + n * 4]);
  for (let i = 0; i < n; i++) { l[i] = b.readInt16LE(44 + i * 4) / 32768; r[i] = b.readInt16LE(46 + i * 4) / 32768; }
  return { n, l, r };
}
const NAMES = ['voice', 'music', 'effects'] as const;
type Stems = Record<(typeof NAMES)[number] | 'mix', Sound>;
const stems = (m: Mix): Stems => ({ voice: sound(m.stems.voice), music: sound(m.stems.music), effects: sound(m.stems.effects), mix: sound(m.wav) });

const db = (power: number): number => (power > 1e-12 ? 10 * Math.log10(power) : -120);
const mean = (n: number, f: (i: number) => number, from = 0): number => { let e = 0; for (let i = from; i < n; i++) e += f(i); return e / (n - from); };
/** Level between two seconds in dB, both channels together. */
const level = ({ l, r }: Sound, a: number, b: number): number => db(mean(Math.round(b * SR), i => (l[i]! ** 2 + r[i]! ** 2) / 2, Math.round(a * SR)));
/** Highest value between two seconds. */
const top = ({ l, r, n }: Sound, a = 0, b = n / SR): number => { let p = 0; for (let i = Math.round(a * SR); i < Math.min(n, Math.round(b * SR)); i++) p = Math.max(p, Math.abs(l[i]!), Math.abs(r[i]!)); return p; };
/** The second at which something louder than `limit` begins, looking from second `a` on. */
const begins = ({ l, r, n }: Sound, limit: number, a = 0): number => { for (let i = Math.round(a * SR); i < n; i++) if (Math.max(Math.abs(l[i]!), Math.abs(r[i]!)) > limit) return i / SR; return Infinity; };
/** One filter of second order, as in every textbook. */
function filter(x: Float64Array, kind: 'low' | 'high', hz: number): Float64Array {
  const w = 2 * Math.PI * hz / SR, c = Math.cos(w), al = Math.sin(w) * Math.SQRT1_2, a0 = 1 + al, k = kind === 'low' ? 1 - c : 1 + c, b = [k / 2 / a0, (kind === 'low' ? k : -k) / a0, k / 2 / a0], a = [-2 * c / a0, (1 - al) / a0], y = new Float64Array(x.length);
  for (let i = 0; i < x.length; i++) y[i] = b[0]! * x[i]! + b[1]! * (x[i - 1] ?? 0) + b[2]! * (x[i - 2] ?? 0) - a[0]! * (y[i - 1] ?? 0) - a[1]! * (y[i - 2] ?? 0);
  return y;
}
const filtered = (s: Sound, kind: 'low' | 'high', hz: number): Sound => ({ n: s.n, l: filter(filter(s.l, kind, hz), kind, hz), r: filter(filter(s.r, kind, hz), kind, hz) });     // twice, or the bass would leak in
/** Where speech is understood: 300 to 4000 Hz. */
const speech = (s: Sound): Sound => filtered(filtered(s, 'high', 300), 'low', 4000);
const sum = (a: Sound, b: Sound): Sound => ({ n: a.n, l: a.l.map((x, i) => x + b.l[i]!), r: a.r.map((x, i) => x + b.r[i]!) });
const ffmpeg = (...a: string[]): Promise<unknown> => run(tool('ffmpeg'), ['-y', '-loglevel', 'error', ...a]);
const near = (found: number, want: number, by: number, what = ''): void => assert.ok(Math.abs(found - want) <= by, `${what} ${found} is not ${want} ±${by}`);

// ---- films for one question each

const mixed = (r: TestRoot, o?: Parameters<typeof mixFilm>[2], lang = 'de'): Promise<Mix> => mixFilm(readProject(r.root, 'mini'), lang, o);
const edit = (r: TestRoot, f: (e: Edit) => void): void => change<Edit>(join(r.dir, 'edit.json'), f);
const script = (r: TestRoot, f: (s: Script) => void): void => change<Script>(join(r.dir, 'script.json'), f);
const cacheOf = (r: TestRoot): string => join(r.dir, 'out', 'cache');
const leftIn = (r: TestRoot): string[] => (existsSync(cacheOf(r)) ? readdirSync(cacheOf(r)) : []);

/** Changes the test film, mixes it and hands over the samples. */
async function withFilm(f: (e: Edit, r: TestRoot) => void, use: (s: Stems, m: Mix, r: TestRoot) => void | Promise<void>): Promise<void> {
  const r = await makeRoot();
  try { edit(r, e => f(e, r)); const m = await mixed(r); await use(stems(m), m, r); } finally { await r.done(); }
}
/** Only these sounds: no voice, and no music unless `layers` names some for the scenes. */
function only(e: Edit, effects: Effect[], layers: Record<string, MusicLayer[]> = {}): void {
  e.volume = { voice: 0, music: 1, effects: 1 }; e.effects = effects;
  e.music.sections = Object.entries(layers).map(([id, l]) => ({ id, layers: l, cut: 900 }));
}
/** One scene after the other, each of the same length. */
function scenes(r: TestRoot, count: number, seconds: number): void {
  script(r, s => {
    s.duration = count * seconds;
    s.scenes = Array.from({ length: count }, (_, i) => ({ id: `s${String(i + 1).padStart(2, '0')}`, name: 'x', from: i * seconds, to: (i + 1) * seconds, still: 0 }));
  });
}

describe('mix: the finished sound', () => {
  let r: TestRoot, m: Mix, s: Stems;
  before(async () => { r = await makeRoot(); m = await mixed(r); s = stems(m); });
  after(() => r.done());

  it('the mix has the right level and is exactly as long as the film', async () => {
    const f = await measure(m.wav);
    near(f.lufs, -14, .3, 'LUFS'); assert.ok(f.peak <= -1.5, `peak ${f.peak}`);
    near(m.lufs, f.lufs, .1, 'our own LUFS'); near(m.peak, f.peak, .2, 'our own peak');
    for (const x of Object.values(s)) assert.equal(x.n, 6 * SR);
    for (const file of [m.wav, ...Object.values(m.stems)]) assert.ok(isAbsolute(file) && file.startsWith(join(cacheOf(r), `mix-${m.print}`)), file);
    assert.match(m.print, /^[0-9a-f]{16}$/); assert.deepEqual(m.missing, []);
  });

  it('has room for the peaks that AAC adds, so the finished film has the right level too', async () => {
    const mp4 = join(r.root, 'film.mp4');
    await ffmpeg('-f', 'lavfi', '-i', 'color=s=64x64:r=30:d=6', '-i', m.wav, '-c:a', 'aac', '-b:a', '192k', mp4);
    const f = await measure(mp4);
    near(f.lufs, -14, .5, 'LUFS'); assert.ok(f.peak <= -1, `peak ${f.peak}`);
    assert.ok(m.peak <= -1.9, `${m.peak} dBTP leave less than the 0.9 dB that AAC usually needs at most`);
  });

  it('a film may begin with a loud sound, although AAC spoils its first 21 ms', async () => {
    for (const [kind, layer] of [['pop', 'pad'], ['whoosh', 'kick']] as const) await withFilm(e => { only(e, [{ id: 's01.x', kind, t: 0 }], { s01: ['pad', layer], s02: ['pad'] }); e.volume.music = .6; }, async (_, m, r) => {
      const mp4 = join(r.root, 'film.mp4'); await ffmpeg('-i', m.wav, '-c:a', 'aac', '-b:a', '192k', mp4);
      const f = await measure(mp4); near(f.lufs, -14, .5, kind); assert.ok(f.peak <= -1, `${kind}: peak ${f.peak}`);          // it was +1 and -0.2 when these 21 ms were as loud as the rest
    });
  });

  it('the stems add up to the mix', () => {
    for (const c of ['l', 'r'] as const) for (let i = 0; i < s.mix.n; i++) {
      const off = Math.abs(s.voice[c][i]! + s.music[c][i]! + s.effects[c][i]! - s.mix[c][i]!) * 32768;
      if (off > 2) assert.fail(`${off} of 32768 away at ${i / SR} s`);
    }
  });

  it('the wave in the timeline shows the highest value of every 50 ms', () => {
    assert.equal(m.peaks.length, 120); assert.equal(m.voicePeaks.length, 120);
    m.peaks.forEach((p, i) => near(p, top(s.mix, i / 20, (i + 1) / 20), .001, `mix at ${i / 20} s`));
    m.voicePeaks.forEach((p, i) => near(p, top(s.voice, i / 20, (i + 1) / 20), .001, `voice at ${i / 20} s`));
    assert.equal(m.voicePeaks[2], 0); assert.ok(m.voicePeaks[10]! > .1); assert.ok(m.voicePeaks[55]! < .01);          // l1 speaks from 0.3 to 1.7 s
  });

  it('every part begins and ends in silence and has no offset', () => {
    for (const [name, x] of Object.entries(s)) {
      const p = top(x);
      for (const c of [x.l, x.r]) {
        assert.ok(Math.abs(c[0]!) <= p / 100, `${name} begins with ${c[0]}`); assert.equal(c[x.n - 1], 0, `${name} ends`);
        assert.ok(Math.abs(mean(x.n, i => c[i]!)) < 1e-4, `${name} has an offset`);
      }
    }
  });

  it('nothing is lost on one loudspeaker', () => {
    for (const [name, x] of Object.entries(s)) {
      const mono = db(mean(x.n, i => ((x.l[i]! + x.r[i]!) / 2) ** 2)), both = level(x, 0, 6);
      assert.ok(mono >= both - 3, `${name}: ${(mono - both).toFixed(1)} dB`);
    }
  });

  it('the voice has the last word', () => {
    const v = speech(s.voice), rest = speech(sum(s.music, s.effects));
    for (const [a, b] of [[.35, 1.65], [3.35, 4.3]] as const) assert.ok(level(v, a, b) >= level(rest, a, b) + 8, `${a} s: ${(level(v, a, b) - level(rest, a, b)).toFixed(1)} dB`);
  });
});

describe('mix: what sounds when', () => {
  it('each effect sits on its second', () => withFilm(e => only(e, [{ id: 's01.hit', kind: 'hit', t: 2 }]), s => {
    const at = begins(s.effects, .01); assert.ok(at >= 1.995 && at <= 2.02, `${at}`);
    assert.equal(top(s.music), 0); assert.equal(top(s.voice), 0);
  }));

  it('a riser ends and a whoosh has its middle on its second', () => withFilm(e => only(e, [{ id: 's01.up', kind: 'riser', t: 2 }, { id: 's02.by', kind: 'whoosh', t: 2 }]), ({ effects: x }) => {
    assert.ok(level(x, .6, .7) < level(x, 1.9, 2) - 20, 'a riser grows'); assert.ok(level(x, 2.05, 2.15) < level(x, 1.9, 1.99) - 6, 'and stops');
    assert.ok(begins(x, .0005) > .55, 'it lasts 1.4 s');
    let half = 0, i = Math.round(4.5 * SR); const end = Math.round(5.5 * SR), all = mean(end, k => x.l[k]! ** 2, i) * (end - i);
    for (; half < all / 2; i++) half += x.l[i]! ** 2;
    near(i / SR, 5, .03, 'the middle of the whoosh');
  }));

  it('the beat counts from second 0, and a scene without a part has no music', () => withFilm((e, r) => {
    script(r, x => { x.scenes[0]!.to = 2.3; x.scenes[1]!.from = 2.3; });
    only(e, [], { s02: ['half'] });
  }, ({ music: x }) => {
    assert.equal(top(x, 0, 2.99), 0);                                                   // s02 begins shortly before beat 5, the kick comes on every second beat
    for (const t of [3, 4, 5]) { near(begins(x, .05, t - .2), t, .01, 'kick'); assert.ok(level(x, t + .5, t + .6) < level(x, t, t + .1) - 25); }
  }));

  it('the music makes room for the voice, the effects a little', async () => {
    const letters = (id: string, t: number): Effect => ({ id, kind: 'type', t, every: .125, count: 9, gain: .2 });
    await withFilm(e => { e.music.sections = ['s01', 's02'].map(id => ({ id, layers: ['tick'], cut: 900 })); e.effects = [letters('s01.a', .4), letters('s01.b', 1.95)]; }, ({ music, effects }) => {
      near(level(music, 1.95, 2.95) - level(music, .45, 1.65), 8, 1.5, 'music');         // l1 speaks from 0.3 to 1.7 s
      near(level(effects, 1.95, 2.95) - level(effects, .4, 1.4), 3, 1, 'effects');
    });
  });

  it('the voice has the last word, even over the loudest music and a bell on a word', () => withFilm(e => {
    e.volume = { voice: 1, music: 1.5, effects: 1.5 };
    e.music.sections = ['s01', 's02'].map(id => ({ id, layers: ['kick', 'clap', 'hat', 'bass', 'arp', 'pad', 'bell'], cut: 2000 }));
    e.effects = [{ id: 's01.bell', kind: 'bell', t: 1.35 }, { id: 's02.by', kind: 'whoosh', t: .8 }, { id: 's02.in', kind: 'impact', t: .3 }, { id: 's02.letters', kind: 'type', t: .3, every: .0625, count: 20 }];
  }, ({ voice, music, effects }) => {
    const v = speech(voice), rest = speech(sum(music, effects));
    for (const [a, b] of [[.35, 1.65], [3.35, 4.3]] as const) assert.ok(level(v, a, b) >= level(rest, a, b) + 8, `${a} s: ${(level(v, a, b) - level(rest, a, b)).toFixed(1)} dB`);
    assert.ok(level(effects, 1.95, 2.05) > level(effects, 1.4, 1.6), 'after the word the bell can be heard again');
  }));

  it('the music rings out at the end of the film instead of stopping', () => withFilm(e => only(e, [], { s01: ['pad'], s02: ['kick', 'hat', 'bass', 'arp', 'pad', 'bell'] }), ({ music: x }) => {
    const l = [5, 5.5, 5.7, 5.8, 5.9, 5.95, 5.99].map((t, i, a) => level(x, t, a[i + 1] ?? 6));
    for (let i = 1; i < l.length; i++) assert.ok(l[i]! < l[i - 1]!, `it does not get quieter: ${l.map(v => v.toFixed(0))}`);
    assert.ok(l[1]! > l[0]! - 15, 'it stops too early'); assert.ok(l.at(-1)! < l[0]! - 40, 'it stops too late');
  }));

  it('effects may begin before the film and end after it', () => withFilm(e => only(e, [
    { id: 's01.up', kind: 'riser', t: .5 }, { id: 's01.never', kind: 'hit', t: -3 }, { id: 's01.rest', kind: 'pop', t: -.139 }, { id: 's01.whole', kind: 'riser', t: 2.5 }, { id: 's02.end', kind: 'bell', t: 2.8 }, { id: 's02.never', kind: 'hit', t: 4 },
  ]), ({ effects: x }) => {
    assert.equal(x.n, 6 * SR);
    assert.ok(level(x, .1, .2) > -60 && top(x, 0, .0005) < top(x, 0, .5) / 100, 'the riser begins with a click');
    near(level(x, .4, .49), level(x, 2.4, 2.49), 2, 'the climax of a riser whose beginning is cut off');
    assert.ok(level(x, 5.8, 5.9) > -40 && x.l[x.n - 1] === 0 && Math.abs(x.l[x.n - 5]!) < .001, 'the bell ends with a click');
  }));
});

describe('mix: the sounds', () => {
  /** Asks the script itself, for what the room and the other sounds would cover in a mix. `code` sees it as `m`. */
  const ask = async <T>(code: string): Promise<T> => JSON.parse((await run(tool('python'), ['-I', '-B', '-X', 'utf8', '-c', `
import importlib.util, json, sys, numpy as np
spec = importlib.util.spec_from_file_location('mix', sys.argv[1]); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
${code}`, SCRIPT])).out.toString()) as T;

  it('nothing clicks: every sound begins and ends at zero', async () => {
    const found = await ask<Record<string, [number, number, number]>>(`
rng = m.seeded('x')
out = dict(tick=m.tick(rng), kick=m.kick(rng), clap=m.clap(rng), hat=m.hat(rng), bass=m.bass(36, .23), pluck=m.pluck(62, .42, 1), pad=m.pad(rng, [50, 57, 62], 2.2, 900))
for kind in m.EFFECTS:
    for note in (0, -24, 24): out[f'{kind} {note}'] = m.effect(kind, 'x', note)
print(json.dumps({k: [float(np.abs(v).max()) for v in (x[..., 0], x[..., -1], x)] for k, x in out.items()}))`);
    assert.equal(Object.keys(found).length, 7 + EFFECTS.length * 3);
    for (const [name, [first, last, peak]] of Object.entries(found)) assert.ok(peak > .01 && first <= peak / 100 && last <= peak / 100, `${name}: ${first} … ${last}, peak ${peak}`);
  });

  it('finds peaks between two samples', async () => {
    const high = await ask<number>(`print(m.highest(np.sin(2 * np.pi * 12000 * m.secs(.1) + np.pi / 4)[None] * [[1], [0]])[5:-5].max())`);
    near(high, 1, .02);                                                                 // the samples themselves are at 0.71
  });

  it('reads recordings with 24 bits also with Python 3.10 and 3.11, but no other kind of number', async () => {
    const r = await makeRoot(), own = join(r.dir, 'voice', 'de', 'l1.wav'), at = (n: string): string => join(r.root, n);
    try {
      await ffmpeg('-i', own, '-c:a', 'pcm_s24le', at('24.wav')); await ffmpeg('-i', own, '-ac', '6', '-c:a', 'pcm_f32le', at('float.wav'));       // both with the long header, which these versions do not know
      const [off, said] = await ask<[number, string]>(`
m.wave.WAVE_FORMAT_EXTENSIBLE = -1
try: m.recording(${JSON.stringify(at('float.wav'))}); said = 'nothing'
except m.Wrong as e: said = str(e)
print(json.dumps([float(np.abs(m.recording(${JSON.stringify(at('24.wav'))}) - m.recording(${JSON.stringify(own)})).max()), said]))`);
      assert.ok(off < .001, `${off}`); assert.match(said, /float\.wav cannot be read/);
    } finally { await r.done(); }
  });

  it('the pad has no tones that do not belong to its chord', async () => {
    const rest = await ask<number>(`
x = m.pad(m.seeded('x'), [72], 3, 3000)[0, 28800:115200]
p, f = np.abs(np.fft.rfft(x * np.hanning(len(x)))) ** 2, np.fft.rfftfreq(len(x), 1 / m.SR) / m.hz(72)
print(10 * np.log10(p[(f > .5) & (abs(f - np.round(f)) > .1)].sum() / p.sum()))`);
    assert.ok(rest < -50, `${rest.toFixed(1)} dB`);
  });

  it('every kind of effect can be heard and starts from silence', () => withFilm((e, r) => {
    scenes(r, 10, 3);
    only(e, EFFECTS.map((kind, i) => ({ id: `s${String(i + 1).padStart(2, '0')}.x`, kind, t: kind === 'riser' ? 1.5 : .3 })));
  }, ({ effects: x }) => EFFECTS.forEach((kind, i) => {
    const p = top(x, i * 3, i * 3 + 2.9), from = begins(x, 0, i * 3);
    assert.ok(p > .02, `${kind} is silent`);
    if (EFFECTS[i - 1] !== 'bell') assert.ok(Math.abs(x.l[Math.round(from * SR)]!) <= Math.max(p / 100, 1 / 32768), `${kind} begins with a jump`);
  })));

  it('every layer of the music can be heard', () => withFilm((e, r) => {
    scenes(r, 11, 2);
    only(e, [], Object.fromEntries(LAYERS.map((l, i) => [`s${String(i + 1).padStart(2, '0')}`, l === 'drive' ? ['bass', l] : [l]])));
  }, ({ music: x }) => LAYERS.forEach((l, i) => assert.ok(top(x, i * 2 + .1, i * 2 + 1.9) > .005, `${l} is silent`))));

  it('every layer keeps its beats and its notes, and no two notes are equally loud', async () => {
    const { begins, hz, bells } = await ask<{ begins: Record<string, number[]>; hz: Record<string, number>; bells: number[] }>(`
def music(*layers): return m.music_of(dict(duration=4, bpm=120, scenes=[{'id': 's01', 'from': 0, 'to': 4}], music=dict(chords=[[62]], sections=[dict(id='s01', layers=layers, cut=900)])), 4 * m.SR)
def begins(x, more=3):
    power = lambda a: (x[:, max(0, a):max(0, a + 960)] ** 2).sum()
    return {i for i in range(16) if power(6000 * i) > more * power(6000 * i - 960) + 1e-6}
out = {k: begins(music(*k.split())) for k in ('tick', 'kick', 'half', 'clap', 'hat', 'hat16', 'bass', 'bass drive', 'bell')}
out['arp'] = begins(m.flt(music('arp'), 'band', 200, 420), 1.6) | begins(m.flt(music('arp'), 'band', 450, 750), 1.6)      # its notes overlap, so each of its two octaves alone
print(json.dumps(dict(begins={k: sorted(x) for k, x in out.items()}, hz={k: float(np.argmax(np.abs(np.fft.rfft(music(k).sum(0)))) / 4) for k in ('bass', 'pad', 'bell')},
    bells=[float(10 * np.log10((music('bell')[:, 48000 * t + 5280:48000 * t + 19200] ** 2).mean())) for t in (0, 1, 2, 3)])))`);
    const every = (n: number, from = 0): number[] => Array.from({ length: 16 }, (_, i) => i).filter(i => i % n === from);          // sixteenths of a bar
    assert.deepEqual(begins, { tick: every(4), kick: every(4), half: every(8), clap: every(8, 4), hat: every(4, 2), hat16: every(2, 1), bass: every(4), 'bass drive': every(2), bell: every(8), arp: every(1) });
    near(hz.bass!, 73.4, 1, 'two octaves below the chord'); near(hz.pad!, 293.7, 3, 'the chord'); near(hz.bell!, 587.3, 1, 'one octave above it');
    const apart = Math.max(...bells) - Math.min(...bells); assert.ok(apart > .1 && apart < 2.2, `the same bell four times has ${bells.map(x => x.toFixed(2))} dB`);
  });

  it('the kick pushes the chords aside for a moment', () => withFilm(e => only(e, [], { s01: ['kick', 'pad'], s02: ['kick', 'pad'] }), ({ music }) => {
    const x = filtered(filtered(music, 'high', 300), 'low', 900), after = (a: number, b: number): number => db(mean(9, i => 10 ** (level(x, 1 + i / 2 + a, 1 + i / 2 + b) / 10)));
    assert.ok(after(.05, .09) < after(.25, .45) - 3, `${after(.05, .09).toFixed(1)} dB, then ${after(.25, .45).toFixed(1)} dB`);
  }));

  it('repeated sounds are alike, but never the same', () => withFilm(e => only(e, [{ id: 's02.letters', kind: 'type', t: 0, every: .25, count: 10 }], { s01: ['hat'] }), ({ music, effects }) => {
    for (const [name, x, from, step] of [['hat', music, .25, .5], ['letter', effects, 3, .25]] as const) for (let k = 0; k < 4; k++) {
      const a = Math.round((from + k * step) * SR), b = a + Math.round(step * SR), n = Math.round(.03 * SR);
      const both = mean(n, i => x.l[a + i]! * x.l[b + i]!), ea = mean(n, i => x.l[a + i]! ** 2), eb = mean(n, i => x.l[b + i]! ** 2);
      assert.ok(Math.abs(both / Math.sqrt(ea * eb)) < .5, `${name} ${k} and ${k + 1} are copies`); near(db(ea / eb), 0, 3, `level of ${name} ${k}`);
    }
  }));

  it('bass and kick stay in the middle', () => withFilm(e => only(e, [], { s01: ['kick', 'bass', 'drive'], s02: ['half', 'bass'] }), ({ music }) => {
    const x = filtered(music, 'low', 120), side = db(mean(x.n, i => ((x.l[i]! - x.r[i]!) / 2) ** 2)), all = level(x, 0, 6);
    assert.ok(all > -30 && side < all - 30, `middle and sides ${all.toFixed(1)} dB, sides alone ${side.toFixed(1)} dB`);
  }));
});

describe('mix: the same again', () => {
  it('the same input gives the same file, and a moved effect changes only its old and its new place', async () => {
    const r = await makeRoot();
    try {
      const a = await mixed(r), first = readFileSync(a.wav), x = stems(a);
      rmSync(cacheOf(r), { recursive: true });
      const again = await mixed(r);
      assert.ok(first.equals(readFileSync(again.wav)), 'the second run differs'); assert.deepEqual(again, a);
      edit(r, e => { const pop = e.effects.find(y => y.id === 's01.pop')!; pop.t = 2.2; e.effects = [...e.effects.filter(y => y !== pop), pop]; });
      const b = await mixed(r), y = stems(b), scale = 10 ** ((a.gain - b.gain) / 20);
      assert.notEqual(a.print, b.print); assert.ok(Math.abs(a.gain - b.gain) < .11);
      const moved = [0, 0, 0];                                                         // from just before 1.5 s, from just before 2.2 s, elsewhere. The common gain may differ by its smallest step of 0.1 dB, that is 1.2 %
      for (let i = 0; i < x.effects.n; i++) { const a = x.effects.l[i]! * 32768, b = y.effects.l[i]! * 32768 * scale; if (Math.abs(a - b) > 2 + .013 * Math.abs(a)) moved[i >= 1.38 * SR && i < 2.08 * SR ? 0 : i >= 2.08 * SR && i < 3.3 * SR ? 1 : 2]!++; }
      assert.ok(moved[0]! > 1000 && moved[1]! > 1000, `${moved}`); assert.equal(moved[2], 0);
    } finally { await r.done(); }
  });

  it('is kept, and made again only if something in it changed', async () => {
    const r = await makeRoot(), say: string[] = [];
    try {
      const a = await mixed(r, { say: l => say.push(l) }), made = statSync(a.wav).mtimeMs, told = say.length;
      assert.ok(told >= 1);
      assert.deepEqual(await mixed(r, { say: l => say.push(l) }), a); assert.equal(statSync(a.wav).mtimeMs, made); assert.equal(say.length, told);
      const file = JSON.parse(readFile(join(cacheOf(r), `mix-${a.print}`, 'mix.json'))) as Mix;
      assert.deepEqual(file, { ...a, wav: `out/cache/mix-${a.print}/mix.wav`, stems: Object.fromEntries(NAMES.map(n => [n, `out/cache/mix-${a.print}/${n}.wav`])) });
      script(r, s => { s.title = 'Anders'; s.texts[0]!.text.de = 'Neu'; }); edit(r, e => { e.moves[0]!.tall.x++; });
      assert.equal((await mixed(r)).print, a.print);                                   // what is only seen does not count
      const prints = new Set([a.print]), changed = async (what: string): Promise<void> => { const n = prints.size, m = await mixed(r); assert.equal(prints.add(m.print).size, n + 1, what); };
      edit(r, e => { e.volume.music = .5; }); await changed('volume');
      edit(r, e => { e.starts[0]!.t = .4; }); await changed('start of a line');
      const wav = join(r.dir, 'voice', 'de', 'l1.wav'), b = readFileSync(wav); b.writeInt16LE(77, 3000); writeFileSync(wav, b); await changed('one sample of the voice');
    } finally { await r.done(); }
  });

  it('a folder that is not finished does not count', async () => {
    const r = await makeRoot();
    try {
      const a = await mixed(r), dir = join(cacheOf(r), `mix-${a.print}`), good = readFileSync(a.wav);
      rmSync(join(dir, 'mix.json')); writeFileSync(a.wav, 'half'); assert.deepEqual(await mixed(r), a); assert.ok(good.equals(readFileSync(a.wav)));
      rmSync(a.stems.voice); assert.deepEqual(await mixed(r), a); assert.ok(existsSync(a.stems.voice));
      writeFileSync(a.wav, good.subarray(0, 5000)); assert.deepEqual(await mixed(r), a); assert.ok(good.equals(readFileSync(a.wav)), 'a file that ends too early');
      writeFileSync(join(dir, 'mix.json'), '{ "print": '); assert.deepEqual(await mixed(r), a);
      assert.deepEqual(readdirSync(cacheOf(r)), [`mix-${a.print}`]);
    } finally { await r.done(); }
  });

  it('a recording that is replaced while the sound is mixed does not get into the wrong mix', async () => {
    const r = await makeRoot(), file = join(r.dir, 'voice', 'de', 'l1.wav'), before = readFileSync(file);
    try {
      await assert.rejects(mixed(r, { say: () => { writeFileSync(file, readFileSync(join(r.dir, 'voice', 'de', 'l2.wav'))); } }), (e: StudioError) => e.code === 'changed' && /recording/.test(e.message) && /again/.test(e.fix!));
      assert.deepEqual(leftIn(r), []);
      writeFileSync(file, before);                                                     // the old sentence is back, and with it the fingerprint
      assert.ok(top(sound((await mixed(r)).stems.voice), 1.3, 1.6) > .1, 'the other sentence, which is shorter');
    } finally { await r.done(); }
  });

  it('several calls at the same time all end well, also from other programs', async () => {
    const r = await makeRoot(), said: string[] = [], say = (l: string): void => { said.push(l); };
    try {
      const code = `import { mixFilm } from ${JSON.stringify(pathToFileURL(resolve(import.meta.dirname, '../sound/mix.ts')).href)}; import { readProject } from ${JSON.stringify(pathToFileURL(resolve(import.meta.dirname, '../project/read.ts')).href)};
        console.log(JSON.stringify(await mixFilm(readProject(process.argv[1], 'mini'), 'de')));`;
      const other = async (): Promise<Mix> => JSON.parse((await run(process.execPath, ['--input-type=module', '-e', code, r.root])).out.toString()) as Mix;
      const [a, ...rest] = await Promise.all([mixed(r, { say }), mixed(r, { say }), other(), other()]);
      for (const m of rest) assert.deepEqual(m, a);
      assert.equal(said.length, 1, 'the same work runs only once in one program');
      assert.equal(sound(a!.wav).n, 6 * SR); assert.deepEqual(readdirSync(cacheOf(r)), [`mix-${a!.print}`]);
    } finally { await r.done(); }
  });

  it('keeps the six that were used last and touches nothing else', async () => {
    const r = await makeRoot(), old = (i: number): string => `mix-${String(i).padStart(16, '0')}`;
    try {
      const a = await mixed(r), dir = cacheOf(r), set = (name: string, hours: number): void => { const t = Date.now() / 1000 - hours * 3600; utimesSync(join(dir, name, 'mix.json'), t, t); utimesSync(join(dir, name), t, t); };
      set(`mix-${a.print}`, 99);
      for (let i = 1; i <= 7; i++) { mkdirSync(join(dir, old(i))); writeFileSync(join(dir, old(i), 'mix.json'), '{}'); set(old(i), i); }
      const others = ['look', 'mix-notes', `mix-${'f'.repeat(16)}`]; for (const n of others) { mkdirSync(join(dir, n)); writeFileSync(join(dir, n, 'x'), ''); }
      writeFileSync(join(dir, 'mix.txt'), '');
      const [killed, busy] = ['a', 'b'].map(c => `.mix-${c.repeat(16)}.0123abcd.tmp`) as [string, string], long = Date.now() / 1000 - 7200;     // left by a program that was killed, and in use by another one right now
      for (const n of [killed, busy]) { mkdirSync(join(dir, n)); writeFileSync(join(dir, n, 'mix.wav'), ''); } utimesSync(join(dir, killed), long, long);
      await mixed(r);                                                                  // used again: now it is the newest
      edit(r, e => { e.volume.music = .5; });
      const b = await mixed(r);
      assert.deepEqual(readdirSync(dir).sort(), [...others, 'mix.txt', busy, `mix-${a.print}`, `mix-${b.print}`, ...[1, 2, 3, 4].map(old)].sort());
    } finally { await r.done(); }
  });

  it('a new mix stays, even if the clock was wrong when the others were made', async () => {
    const r = await makeRoot(), later = Date.now() / 1000 + 86400;
    try {
      for (let i = 1; i <= 6; i++) { const dir = join(cacheOf(r), `mix-${String(i).padStart(16, '0')}`); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'mix.json'), '{}'); utimesSync(join(dir, 'mix.json'), later, later); }
      const m = await mixed(r); assert.ok(existsSync(m.wav)); assert.equal(leftIn(r).length, 6);
    } finally { await r.done(); }
  });
});

describe('mix: when something is missing', () => {
  it('a silent film does not fail', () => withFilm(e => { e.volume = { voice: 0, music: 0, effects: 0 }; }, async (s, m) => {
    assert.deepEqual([m.lufs, m.peak, top(s.mix), Math.max(...m.peaks), s.mix.n], [-70, -120, 0, 0, 6 * SR]);
    assert.deepEqual(await measure(m.wav), { lufs: -70, peak: -120 });
  }));

  it('silence and quiet passages do not count for the loudness', () => withFilm((e, r) => {
    script(r, x => { x.scenes[0]!.to = 2; x.scenes[1]!.from = 2; });
    only(e, [{ id: 's02.letters', kind: 'type', t: 1, every: .1, count: 25, gain: .1 }], { s01: ['kick', 'bass'] });
  }, async (s, m) => {
    assert.ok(level(s.mix, 3.2, 5.4) < level(s.mix, 0, 1.9) - 20); const f = await measure(m.wav);
    near(m.lufs, f.lufs, .1, 'our own LUFS'); near(m.peak, f.peak, .2, 'our own peak'); near(f.lufs, -14, .3);
  }));

  it('quiet things stay quiet', () => withFilm(e => only(e, [{ id: 's01.tick', kind: 'tick', t: 1, gain: .01 }]), (_, m) => {
    assert.ok(m.gain <= 18 && m.lufs < -30, `${m.gain} dB, ${m.lufs} LUFS`);
  }));

  it('a missing voice file has a name', async () => {
    const r = await makeRoot();
    try {
      rmSync(join(r.dir, 'voice', 'de', 'l2.wav'));
      await assert.rejects(mixed(r), (e: StudioError) => e.code === 'line-missing' && /l2/.test(e.message) && /npx studio voice mini/.test(e.message) && e.fix === 'npx studio voice mini --lang de');
      assert.ok(!existsSync(cacheOf(r)));
      const m = await mixed(r, { partial: true }), s = stems(m);
      assert.deepEqual(m.missing, ['l2']); assert.ok(top(s.voice, .3, 1.7) > .1); assert.equal(top(s.voice, 3, 6), 0);
      near(level(s.music, 3.3, 4.3), level(s.music, 4.8, 5.4), 5, 'no voice, no room for it');
      writeVoice(r.root, 'de', ['l2']);
      const all = await mixed(r); assert.deepEqual(all.missing, []); assert.notEqual(all.print, m.print);
    } finally { await r.done(); }
  });

  it('an old sentence is not mixed', async () => {
    const r = await makeRoot();
    try {
      script(r, s => { s.lines[1]!.text.de = 'Per Frage auffindbar.'; });
      await assert.rejects(mixed(r), (e: StudioError) => e.code === 'line-changed' && /l2.*record it again/.test(e.message) && e.fix === 'npx studio voice mini --lang de');
      const m = await mixed(r, { partial: true }); assert.deepEqual(m.missing, ['l2']); assert.equal(top(sound(m.stems.voice), 3, 6), 0);
    } finally { await r.done(); }
  });

  it('a line without a start is not mixed', async () => {
    const r = await makeRoot();
    try {
      edit(r, e => { e.starts = e.starts.filter(x => x.id !== 'l2'); });
      await assert.rejects(mixed(r), (e: StudioError) => e.code === 'line-no-start' && /l2.*starts/.test(e.message) && e.fix === undefined);     // a new recording would not help
      const m = await mixed(r, { partial: true }); assert.deepEqual(m.missing, ['l2']); assert.equal(top(sound(m.stems.voice), 3, 6), 0);
    } finally { await r.done(); }
  });

  it('a film without any recording can be heard with "partial"', async () => {
    const r = await makeRoot();
    try {
      rmSync(join(r.dir, 'timing.de.json')); await assert.rejects(mixed(r), (e: StudioError) => e.code === 'line-missing' && /l1/.test(e.message));
      const m = await mixed(r, { partial: true }); assert.deepEqual(m.missing, ['l1', 'l2']); near((await measure(m.wav)).lufs, -14, .3); assert.equal(Math.max(...m.voicePeaks), 0);
    } finally { await r.done(); }
  });

  it('a recording may have another rate, more bits or two channels', async () => {
    const r = await makeRoot(), file = join(r.dir, 'voice', 'de', 'l1.wav'), own = join(r.root, 'l1.wav');
    try {
      const x = sound((await mixed(r)).stems.voice);
      renameSync(file, own);
      for (const how of [['-ar', '44100', '-ac', '2', '-c:a', 'pcm_s24le'], ['-ar', '22050', '-c:a', 'pcm_s16le'], ['-ar', '48000', '-c:a', 'pcm_s32le']]) {
        await ffmpeg('-i', own, ...how, file);
        const y = sound((await mixed(r)).stems.voice), off = { n: x.n, l: x.l.map((v, i) => v - y.l[i]!), r: x.r.map((v, i) => v - y.r[i]!) };
        assert.ok(level(off, .3, 1.7) < level(x, .3, 1.7) - 25, `${how.join(' ')}: ${(level(off, .3, 1.7) - level(x, .3, 1.7)).toFixed(1)} dB`);
      }
    } finally { await r.done(); }
  });

  it('a broken voice file has a name and a command', async () => {
    const r = await makeRoot(), file = join(r.dir, 'voice', 'de', 'l1.wav'), good = readFileSync(file), other = (at: number, value: number, bytes = 4): Buffer => { const b = Buffer.from(good); b.writeUIntLE(value, at, bytes); return b; };
    try {
      for (const [what, b] of Object.entries({
        'no WAV': Buffer.from('this is not a sound'), 'empty': Buffer.alloc(0), 'without sound': other(40, 0), 'cut off': good.subarray(0, 20_000), 'cut off within a sample': good.subarray(0, 20_001),
        '0 samples a second': other(24, 0), '7 samples a second': other(24, 7), '4 billion samples a second': other(24, 4e9), '48 bits': other(34, 48, 2),
      })) {
        writeFileSync(file, b);
        await assert.rejects(mixed(r), (e: StudioError) => e.code === 'sound-failed' && /l1\.wav .*\w\.?$/.test(e.message) && !/Traceback|line \d|Error|shape/.test(e.message) && e.fix === 'npx studio voice mini --lang de --line l1 --again', what);
      }
      assert.deepEqual(leftIn(r), []);
    } finally { await r.done(); }
  });

  it('a value that cannot be played and a folder that cannot be written have a way out', async () => {
    const r = await makeRoot(), failed = (text: RegExp, fix: RegExp) => (e: StudioError): boolean => e.code === 'sound-failed' && text.test(e.message) && fix.test(e.fix!);
    try {
      edit(r, e => { e.effects.push({ id: 's02.high', kind: 'pop', t: 1, note: 60 }); });
      await assert.rejects(mixed(r), failed(/s02\.high: note is 60.*-24 and 24/, /npx studio show mini --part sound.*npx studio help op/)); assert.deepEqual(leftIn(r), []);
      edit(r, e => { e.effects.pop(); }); rmSync(join(r.dir, 'out'), { recursive: true, force: true }); writeFileSync(join(r.dir, 'out'), '');
      await assert.rejects(mixed(r), failed(/cannot be written to .*out/, /again/));
    } finally { await r.done(); }
  });

  it('the script says what is wrong with its input, without a stack trace', async () => {
    const out = join(import.meta.dirname, 'never'), good = { duration: 1, bpm: 120, scenes: [{ id: 's01', from: 0, to: 1 }], music: { chords: [[50]], sections: [] }, effects: [], volume: { voice: 1, music: 1, effects: 1 }, voice: [], out };
    const cases: [string, RegExp][] = [
      ['{ "duration": 6', /JSON/], [JSON.stringify({ ...good, duration: 0 }), /duration/], [JSON.stringify({ ...good, bpm: 'fast' }), /bpm.*fast/], [JSON.stringify({ ...good, scenes: undefined }), /scenes/],
      [JSON.stringify({ ...good, effects: [{ id: 's01.x', kind: 'bang', at: 0, gain: 1, pan: 0, note: 0 }] }), /s01\.x.*bang.*hit/], [JSON.stringify({ ...good, effects: [{ id: 's01.x', kind: 'hit', at: null, gain: 1, pan: 0, note: 0 }] }), /s01\.x/],
      [JSON.stringify({ ...good, effects: [{ id: 's01.x', kind: 'hit', at: 0, gain: 1, pan: 0, note: 60 }] }), /s01\.x: note is 60.*-24 and 24/],
      [JSON.stringify({ ...good, music: { chords: [[50]], sections: [{ id: 's01', layers: ['drum'], cut: 900 }] } }), /s01.*drum.*kick/], [JSON.stringify({ ...good, music: { chords: [], sections: [{ id: 's01', layers: ['pad'], cut: 900 }] } }), /chord/],
    ];
    for (const [input, text] of cases) await assert.rejects(run(tool('python'), ['-I', '-X', 'utf8', SCRIPT], { input }), (e: StudioError & { exit: number }) => e.exit === 2 && text.test(e.message) && !/Traceback/.test(e.message), input);
    assert.ok(!existsSync(out));
  });

  it('without Python it names the command that installs it', async () => {
    const r = await makeRoot(), env = { ...process.env };
    try {
      process.env.STUDIO_HOME = r.home; delete process.env.STUDIO_PYTHON; forgetTools();
      await assert.rejects(mixed(r), (e: StudioError) => e.code === 'no-python' && e.fix === 'npx studio setup');
    } finally { process.env = env; forgetTools(); await r.done(); }
  });

  it('says so when Python is killed, as computers do without free memory', { skip: process.platform === 'win32' }, async () => {
    const r = await makeRoot(), env = { ...process.env };
    try {
      process.env.STUDIO_PYTHON = join(r.root, 'python'); forgetTools();
      writeFileSync(process.env.STUDIO_PYTHON, '#!/bin/sh\n[ "$1" = --version ] && echo Python 3.13 || kill -9 $$\n', { mode: 0o755 });
      await assert.rejects(mixed(r), (e: StudioError) => e.code === 'sound-failed' && /memory/.test(e.message) && !/null/.test(e.message) && /again/.test(e.fix!));
      assert.deepEqual(leftIn(r), []);
    } finally { process.env = env; forgetTools(); await r.done(); }
  });

  it('stops at once and leaves nothing half done', async () => {
    const r = await makeRoot(), since = Date.now();
    try {
      for (const now of [() => Date.now() > since + 100, () => leftIn(r).length > 0]) {   // while it calculates, and while it writes the files
        const stop = new AbortController(), look = setInterval(() => { if (now()) stop.abort(); }, 1);
        await assert.rejects(mixed(r, { signal: stop.signal }), (e: StudioError) => e.code === 'stopped').finally(() => clearInterval(look));
        assert.deepEqual(leftIn(r), []);
      }
      assert.equal(sound((await mixed(r)).wav).n, 6 * SR);
    } finally { await r.done(); }
  });
});

describe('mix: measuring a file', () => {
  it('works for WAV and MP4 and says when there is no sound', async () => {
    const r = await makeRoot('empty'), at = (n: string): string => join(r.root, n);
    try {
      const picture = ['-f', 'lavfi', '-i', 'color=s=64x64:r=30:d=2'];                    // a sine of 997 Hz with a peak of -6 dB in both channels has -6 LUFS
      await ffmpeg('-f', 'lavfi', '-i', 'aevalsrc=0.5012*sin(2*PI*997*t)|0.5012*sin(2*PI*997*t):s=48000:d=2', at('ton.wav')); await ffmpeg(...picture, '-i', at('ton.wav'), '-c:a', 'aac', '-b:a', '192k', at('film.mp4')); await ffmpeg(...picture, at('stumm.mp4'));
      const wav = await measure(at('ton.wav')), mp4 = await measure(at('film.mp4'));
      near(wav.lufs, -6, .1); near(wav.peak, -6, .1); near(mp4.lufs, -6, .3); near(mp4.peak, -6, .5);
      await ffmpeg('-f', 'lavfi', '-i', 'aevalsrc=0.5012*sin(PI*t)*sin(2*PI*12000*t+PI/4)|0:s=48000:d=1', at('between.wav')); near((await measure(at('between.wav'))).peak, -6, .2, 'a peak between two samples, which both have -9 dB');
      await assert.rejects(measure(at('stumm.mp4')), (e: StudioError) => e.code === 'no-sound' && /stumm\.mp4.*no sound/i.test(e.message));
      await assert.rejects(measure(at('nix.wav')), (e: StudioError) => e.code === 'no-file' && /nix\.wav/.test(e.message));
      writeFileSync(at('text.wav'), 'hello'); await assert.rejects(measure(at('text.wav')), (e: StudioError) => /text\.wav/.test(e.message));
      renameSync(at('ton.wav'), at('-ton: 1%d.wav')); assert.deepEqual(await measure(at('-ton: 1%d.wav')), wav);
    } finally { await r.done(); }
  });
});
