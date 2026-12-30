"""Music, effects and mix of one film. Every sound is calculated here: no samples, no licences.

mix.ts starts it with one JSON text on stdin: the film in seconds and the folder `out`. It writes voice.wav, music.wav, effects.wav
and mix.wav there and one JSON line with what it measured to stdout. If the input is wrong, it says so and ends with code 2.

Only NumPy: loading SciPy would take another second, and a person waits for the sound after moving an effect."""
import io
import json
import os
import sys
import wave
import zlib
from functools import lru_cache

try:
    import numpy as np
except ImportError:
    print('This Python has no NumPy, and the sound is calculated with it.', file=sys.stderr)
    sys.exit(3)

SR = 48000                                                  # samples a second
TARGET, CEILING, LIFT = -14, -2, 18                         # LUFS and dBTP of the mix, and by how many dB it is lifted at most. The film may have -1 dBTP, and AAC usually adds less than 0.9 dB


class Wrong(Exception):
    """The input cannot be mixed. The text is for a person."""


# ---- tools

def size(n):
    """The next length that an FFT does quickly."""
    return min(k << i for k in (8, 9, 10, 12, 15) for i in range(24) if k << i >= n)


def seeded(name):
    """Chance that is the same in every run and for every order. A sound gets it from what it is, not from when it is made."""
    return np.random.default_rng(zlib.crc32(name.encode()))


def secs(d):
    return np.arange(round(d * SR)) / SR


def noise(rng, t):
    return rng.standard_normal(len(t))


def hz(note):
    return 440 * 2 ** ((note - 69) / 12)


@lru_cache(64)
def butterworth(n, kind, order, *f):
    """What this filter does to every frequency of an FFT of length n."""
    s, a = 1j * np.tan(np.pi * np.arange(n // 2 + 1) / n), np.tan(np.pi * np.minimum(np.divide(f, SR), (.4, .45)[-len(f):]))
    top, base = (a[0], s) if kind == 'low' else (s, a[0]) if kind == 'high' else ((a[1] - a[0]) * s, s * s + a[0] * a[1])
    return np.prod([top / (base - p * top) for p in np.exp(1j * np.pi * (2 * np.arange(order) + order + 1) / (2 * order))], 0)


def flt(x, kind, *f, order=2):
    n = size(x.shape[-1] + SR // 8)                         # silence behind it, or its end would come back at the start
    return np.fft.irfft(np.fft.rfft(x, n) * butterworth(n, kind, order, *f), n)[..., :x.shape[-1]]


def edges(x, up=.0005, down=None):
    """Every sound begins and ends at zero, or it would click."""
    n = x.shape[-1]
    a, b = min(n, max(2, round(up * SR))), min(n, max(2, round(down * SR) if down else n // 4))
    x[..., :a] *= np.sin(np.linspace(0, np.pi / 2, a)) ** 2
    x[..., -b:] *= np.cos(np.linspace(0, np.pi / 2, b)) ** 2
    return x


def put(bus, x, at, gain=1, pan=0):
    """Adds a sound to a bus. What lies before the film or after its end is left out."""
    a, n = round(at * SR), bus.shape[1]
    if a >= n or a + x.shape[-1] <= 0:
        return
    if a < 0:
        x, a = edges(x[..., -a:], .005, .0005), 0
    if x.ndim == 1:
        x = np.stack([x * np.cos((pan + 1) * np.pi / 4), x * np.sin((pan + 1) * np.pi / 4)]) * 1.2
    x = x[:, :n - a]
    bus[:, a:a + x.shape[1]] += x * gain


@lru_cache(1)
def walls(n):
    """The echo: noise that dies away within a second, different left and right. As a filter for an FFT of length n."""
    t = secs(.9)
    return np.fft.rfft(flt(seeded('room').standard_normal((2, len(t))) * np.exp(-t / .16) * (1 - t / .9), 'band', 300, 6000), n)


def room(x, much):
    """A small room, so that nothing sounds as if it came out of a box. What is below 20 Hz goes away here too, so there is no offset."""
    n = size(x.shape[1] + SR)
    return np.fft.irfft(np.fft.rfft(x, n) * (1 + much * walls(n)) * butterworth(n, 'high', 2, 20), n)[:, :x.shape[1]] if x.any() else x


def sweep(f):
    return np.sin(2 * np.pi * np.cumsum(f) / SR)


# ---- instruments

def tick(rng, high=True, r=1):
    t = secs(.09)
    return edges(flt(noise(rng, t), 'band', 2600 * r, 7200 * r) * np.exp(-t / .006) * .55 + np.sin(2 * np.pi * (2350 if high else 1720) * r * t) * np.exp(-t / .016) * .275)


def kick(rng):
    t = secs(.32)
    return edges(sweep(44 + 110 * np.exp(-t / .028)) * np.exp(-t / .12) * .95 + flt(noise(rng, t), 'high', 2000) * np.exp(-t / .004) * .12)


def clap(rng):
    t = secs(.22)
    hands = sum(np.where(t >= o, np.exp(-(t - o) / .01), 0) for o in (0, .011, .022)) * .5 + np.exp(-t / .06) * .45
    return edges(flt(noise(rng, t), 'band', 900, 5200) * hands * .5)


def hat(rng):
    t = secs(.05)
    return edges(flt(noise(rng, t), 'high', 7500) * np.exp(-t / .012) * .35)


def bass(note, d):
    x = np.sin(2 * np.pi * hz(note) * secs(d))
    return edges((x + .35 * np.tanh(2.2 * x)) * .42, .006, .03)


def pluck(note, d, b):
    t = secs(d)
    return edges(sum(np.sin(2 * np.pi * hz(note) * k * t) * np.exp(-t * (5 + 3.2 * k) / b) / k for k in (1, 2, 3, 4, 6)) * .3, .002)


def pad(rng, notes, d, cut):
    t = np.arange(-1, round(d * SR)) / SR
    saw = lambda f: np.diff((((f * t + rng.random()) % 1) * 2 - 1) ** 2) * SR / 4 / f         # taken from a parabola, or tones above our highest frequency would come back as wrong ones
    left, right, middle = (sum(saw(hz(note + off)) for note in notes) for off in (-.06, .05, 0))
    x = np.stack([.85 * left + .15 * right + .5 * middle, .15 * left + .85 * right + .5 * middle])
    return flt(x, 'low', cut, order=4) * np.clip(np.minimum(t[1:] / .5, (d - t[1:]) / .6), 0, 1) * .075


# ---- effects. r: how much higher or lower than usual

def impact(rng, r):
    t = secs(1.6)
    return edges(sweep((34 + 70 * np.exp(-t / .05)) * r) * np.exp(-t / .42) * .9 + flt(noise(rng, t), 'low', 900 * r) * np.exp(-t / .09) * .5 + flt(noise(rng, t), 'high', 5000 * r) * np.exp(-t / .35) * .05)


def whoosh(rng, r):
    t = secs(.5)
    return flt(noise(rng, t), 'band', 500 * r, 4200 * r) * np.sin(np.pi * t / .5) ** 3 * .42


def riser(rng, r):
    t, n = secs(1.4), 24
    x, y = noise(rng, t), np.zeros(len(t))
    for i in range(n + 1):                                  # the band wanders up and fades from one step to the next
        f = 400 * r * 18 ** (i / n)
        y += flt(x, 'band', f, 1.8 * f) * np.clip(1 - np.abs(t / 1.4 * n - i), 0, 1)
    return edges(y * (t / 1.4) ** 2.4 * .5, down=.008)


def pop(rng, r):
    t = secs(.14)
    return edges(sweep(330 * r * (1 + .9 * np.exp(-t / .012))) * np.exp(-t / .035) * .6)


def clack(rng, r):
    t = secs(.28)
    metal = sum(np.sin(2 * np.pi * 1250 * r * k * t) * np.exp(-t / (.05 / k ** .4)) * a for k, a in ((1, .5), (2.76, .32), (5.4, .18), (8.9, .09)))
    return edges(metal * .5 + flt(noise(rng, t), 'high', 3500 * r) * np.exp(-t / .003) * .35)


def shutter(rng, r):
    t = secs(.2)
    return edges(flt(noise(rng, t), 'band', 1500 * r, 8000 * r) * (np.exp(-t / .007) + np.where(t > .055, np.exp(-(t - .055) / .012), 0) * .8) * .6)


def letter(rng, r):
    t = secs(.045)
    return edges(flt(noise(rng, t), 'band', 1800 * r, 6500 * r) * np.exp(-t / .005) * .5)


def bell(rng, r):
    t = secs(2.2)
    return edges(sum(np.sin(2 * np.pi * f * r * t) * np.exp(-t / d) * a for f, d, a in ((1318.5, .7, .32), (2637, .45, .14), (3951, .3, .07), (659.3, .9, .12))))


EFFECTS = {'hit': lambda rng, r: .6 * impact(rng, r), 'impact': impact, 'whoosh': whoosh, 'riser': riser, 'pop': pop, 'clack': clack,
           'shutter': shutter, 'type': letter, 'tick': lambda rng, r: .9 * tick(rng, r=r), 'bell': bell}
LEAD = {'riser': 1.4, 'whoosh': .25}                        # a riser ends on its second, a whoosh has its middle there
LAYERS = ('tick', 'kick', 'half', 'clap', 'hat', 'hat16', 'bass', 'drive', 'arp', 'pad', 'bell')


def effect(kind, name, note):
    """`note`: semitones up or down."""
    return EFFECTS[kind](seeded(name), 2 ** (note / 12))


# ---- the three parts

def effects_of(film, n):
    bus = np.zeros((2, n))
    for e in film['effects']:
        gain = e['gain'] * (1 + .12 * seeded(e['id'] + ' level').uniform(-1, 1)) if '#' in e['id'] else e['gain']      # nobody types every letter equally hard
        put(bus, effect(e['kind'], e['id'], e['note']), e['at'] - LEAD.get(e['kind'], 0), gain, e['pan'])
    return room(bus, .016)


def music_of(film, n):
    beat, chords = 60 / film['bpm'], film['music']['chords']
    tones, drums, kicks = np.zeros((2, n)), np.zeros((2, n)), []
    end = film['duration'] - beat - 1e-6                    # the last beat belongs to what still rings
    for scene in film['scenes']:
        part = next((p for p in film['music']['sections'] if p['id'] == scene['id']), None)
        if not part:
            continue
        on = set(part['layers'])
        first, stop = (int(np.ceil(scene[k] / beat - 1e-6)) for k in ('from', 'to'))

        def play(bus, layer, i, make, gain, pan=0, loose=.12):
            if i * beat < end:
                rng = seeded(f'{layer} {i}')
                put(bus, make(rng), i * beat, gain * (1 + loose * rng.uniform(-1, 1)), pan)

        for i in range(first, stop):
            chord = chords[i // 4 % len(chords)]
            low = chord[0] - 24
            while low < 26:                                 # below 37 Hz no loudspeaker plays a note
                low += 12
            if 'tick' in on:
                play(drums, 'tick', i, lambda rng: tick(rng, i % 2 == 0), .5, -.25 if i % 2 else .25)
            if ('kick' in on or 'half' in on and i % 2 == 0) and i * beat < end:
                play(drums, 'kick', i, kick, .72 if 'kick' in on else .66, loose=0)
                kicks.append(round(i * beat * SR))
            if 'clap' in on and i % 2:
                play(drums, 'clap', i, clap, .55)
            if 'hat' in on:
                play(drums, 'hat', i + .5, hat, .55, .3)
            if 'hat16' in on:
                for q in (.25, .75):
                    play(drums, 'hat', i + q, hat, .26, -.3)
            if 'bass' in on:
                for q in (0, .5) if 'drive' in on else (0,):
                    play(tones, 'bass', i + q, lambda _: bass(low, beat * .46), .62, loose=0)
            if 'arp' in on:
                for q in range(4):
                    play(tones, 'arp', i + q / 4, lambda _: pluck(chord[(i * 4 + q * 3) % len(chord)] + (0 if (i + q) % 3 else 12), .42, 1), .36 if q % 2 else .5, np.sin(i * 1.3 + q) * .55)
            if 'bell' in on and i % 2 == 0:
                play(tones, 'bell', i, lambda _: pluck(chord[i // 2 % len(chord)] + 12, 1.1, 2.6), .44, .2)
            if 'pad' in on and (i % 4 == 0 or i == first):
                until = min(i - i % 4 + 4, stop)            # it lasts until the next one and a little longer
                play(tones, 'pad', i, lambda rng: pad(rng, chord, (until - i + .4) * beat, part['cut']), 1, loose=0)
    # The kick pushes everything that has a pitch aside, and is back after 0.22 s. It begins a little earlier, or it would click.
    t, pump = secs(.225) - .005, np.ones(n)
    dip = np.where(t < 0, 1 - .65 * np.sin(np.pi / 2 * (t / .005 + 1)) ** 2, .35 + .65 * np.clip(t / .22, 0, 1) ** 1.5)
    for k in kicks:
        a = k - round(.005 * SR)
        x = dip[max(0, -a):n - a]
        pump[max(0, a):max(0, a) + len(x)] = np.minimum(pump[max(0, a):max(0, a) + len(x)], x)
    return room(tones * pump + drums, .010)


def voice_of(film, n):
    """The voice, and from when to when each line lasts."""
    bus, spans = np.zeros((2, n)), []
    for line in film['voice']:
        x = flt(recording(line['file']), 'high', 85)
        x *= .105 / max(.003, np.sqrt((x ** 2).mean()))     # every line equally loud
        put(bus, edges(np.tanh(x * 1.15) / 1.15, .005, .005), line['at'], .92)
        spans.append((max(0, line['at']), max(0, line['at'] + len(x) / SR)))
    return bus, spans


def recording(file):
    """One channel at our rate, from a WAV with 16, 24 or 32 bits."""
    try:
        with open(file, 'rb') as f:
            data = bytearray(f.read())
        if data[20:22] == b'\xfe\xff':                      # the long header for more than 16 bits, which Python knows only since 3.12. The kind of numbers stands further back in it
            data[20:22] = data[44:46]
        with wave.open(io.BytesIO(data)) as w:
            channels, width, rate, count = w.getparams()[:4]
            raw = np.frombuffer(w.readframes(count), np.uint8)
    except (OSError, EOFError, ValueError, wave.Error) as e:
        raise Wrong(f'The voice file {file} cannot be read: {getattr(e, "strerror", None) or str(e) or "it ends too early"}')
    if not 2 <= width <= 4 or not 8000 <= rate <= 192000 or len(raw) < max(1, count) * channels * width:         # a wrong rate would take all the memory there is, or make the line so short that nobody hears it
        raise Wrong(f'The voice file {file} is empty, cut off or damaged. It needs 16, 24 or 32 bits and 8000 to 192000 samples a second.')
    x = np.zeros((len(raw) // width, 4), np.uint8)
    x[:, 4 - width:] = raw.reshape(-1, width)
    x = (x.view('<i4')[:, 0] / 2 ** 31).reshape(-1, channels).mean(1)
    g = np.gcd(SR, rate)
    k = size(len(x) * g // rate + 2)                        # the same piece of time has whole samples at both rates
    return np.fft.irfft(np.fft.rfft(x, k * rate // g), k * SR // g)[:round(len(x) * SR / rate)] * SR / rate


# ---- the mix

def blocks(x, step, f):
    """One value for every `step` samples."""
    x = np.pad(x, [(0, 0)] * (x.ndim - 1) + [(0, -x.shape[-1] % step)])
    return f(x.reshape(*x.shape[:-1], -1, step), -1)


def reach(x, before, after, soft):
    """Every value is there `before` steps early and stays `after` steps longer, and the way there and back is smooth."""
    x = np.lib.stride_tricks.sliding_window_view(np.pad(x, (after, before)), before + after + 1).max(1)
    w = np.hanning(2 * soft + 1)[1:-1]
    return np.convolve(np.pad(x, soft - 1, 'edge'), w / w.sum(), 'valid')


def factors(db, step, n):
    """A factor for every sample, from one value in dB for every `step` samples."""
    return 10 ** (np.interp(np.arange(n), (np.arange(len(db)) + .5) * step, db) / 20)


def let_go(x, slope):
    """Rises at once, but falls by at most `slope` from one value to the next."""
    back = np.arange(len(x)) * slope
    return np.maximum.accumulate(x + back) - back


def make_room(voice, spans, *others):
    """While somebody speaks, the others are quieter, each by `duck` dB, from just before a word until a quarter of a second after it.
    Where they would cover words, between 300 and 4000 Hz, they go down further until they are `below` dB below the voice in this line."""
    n, step, long = voice.shape[1], SR // 200, size(voice.shape[1] + SR // 8)
    band = lambda x, *f: np.fft.irfft(x * np.abs(butterworth(long, 'band', 3, *f)) ** 2, long)[:, :n]          # without any delay, so that it can be taken out of the sound again
    power = lambda x: blocks(band(x, 300, 4000) ** 2, step, np.mean).sum(0)
    loud, spoken = blocks(np.abs(voice).max(0), step, np.max), power(np.fft.rfft(voice, long))
    loud = loud > loud.max() / 60
    lines = [(q, spoken[q][loud[q]].mean()) for q in (slice(int(a * 200), int(b * 200)) for a, b in spans) if loud[q].any()]
    talk = reach(loud, 16, 50, 16)
    for x, duck, below in others:
        x = x * factors(-duck * talk, step, n)
        f = np.fft.rfft(x, long)
        level, much = np.convolve(power(f), np.hanning(21) / 10, 'same'), np.zeros(len(loud))
        for q, line in lines:
            need = 10 * np.log10(np.maximum(level[q], 1e-12) / line) + below
            most = 10 * np.log10(max(level[q].mean(), 1e-12) / line) + below                 # a bell on one word keeps its attack, as long as the line as a whole does not need more
            much[q] = np.maximum(much[q], np.clip(need, 0, max(10, most)))
        yield x - band(f, 220, 5500) * (1 - factors(-reach(let_go(much, .2), 12, 0, 10), step, n))


def weighted(x):
    """Power of both ears together in every ms, with the filter of ITU-R BS.1770 for 48 kHz."""
    n = size(x.shape[1] + SR // 8)
    z = np.exp(-2j * np.pi * np.arange(n // 2 + 1) / n)
    shelf = (1.53512485958697 - 2.69169618940638 * z + 1.19839281085285 * z ** 2) / (1 - 1.69065929318241 * z + .73248077421585 * z ** 2)
    high = (1 - 2 * z + z ** 2) / (1 - 1.99004745483398 * z + .99007225036621 * z ** 2)
    return blocks(np.fft.irfft(np.fft.rfft(x, n) * shelf * high, n)[:, :x.shape[1]] ** 2, SR // 1000, np.mean).sum(0)


def loudness(power):
    """LUFS: blocks of 0.4 s, a new one every 0.1 s, without silence and without what is 10 LU below the rest."""
    tenth = power[:len(power) // 100 * 100].reshape(-1, 100).mean(1)
    block = np.convolve(tenth, np.ones(4) / 4, 'valid') if len(tenth) > 3 else np.zeros(1)
    lufs = lambda p: -.691 + 10 * np.log10(np.maximum(p, 1e-12))
    block = block[lufs(block) > -70]
    if not len(block):
        return -70.
    return float(lufs(block[lufs(block) > lufs(block.mean()) - 10].mean()))


def highest(x):
    """The peak in every ms, also between the samples: BS.1770 asks for four times as many of them."""
    k, y = np.arange(-24, 24), np.abs(x)
    for q in (.25, .5, .75):
        between = np.sinc(k + q) * np.cos(np.pi * (k + q) / 49) ** 2
        y = np.maximum(y, np.abs([np.convolve(c, between, 'same') for c in x]))
    return blocks(y, SR // 1000, np.max).max(0)


def dbtp(high):
    return float(20 * np.log10(max(1e-6, high.max())))


def limiter(high, lift):
    """dB to take away in every ms, so that no peak goes through the ceiling. It is down before the peak comes, and lets go slowly: fast changes would bend deep tones."""
    return reach(let_go(np.maximum(0, 20 * np.log10(np.maximum(high, 1e-6)) + lift - CEILING), .05), 6, 6, 6)


def finish(parts, n):
    """Brings the sum to the right loudness. Every part gets the same gain, so that the parts add up to the mix."""
    total = sum(parts.values())
    power, high, lift = weighted(total), highest(total), 0.
    high[:24] *= 1.6                                        # AAC spoils the first 21 ms of a file so much that a loud sound comes out up to 4 dB higher. So it gets 4 dB more room
    for _ in range(12):
        now = loudness(power * 10 ** ((lift - limiter(high, lift)) / 10))
        if now <= -70:
            break
        lift = min(LIFT, lift + TARGET - now)
    lift = round(lift, 1)                                   # in steps, so that a moved effect does not change every sample of the film
    up = factors(lift - limiter(high, lift), SR // 1000, n) * 32768
    parts = {k: np.rint(x * up).clip(-32768, 32767).astype(np.int32) for k, x in parts.items()}
    return parts, sum(parts.values()).clip(-32768, 32767), lift


def save(file, x):
    with wave.open(file, 'wb') as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(x.T.astype('<i2').tobytes())


def main():
    film = read()
    n, volume = round(film['duration'] * SR), film['volume']
    (voice, spans), music, effects = voice_of(film, n), music_of(film, n) * volume['music'], effects_of(film, n) * volume['effects']
    voice *= volume['voice']
    if voice.any():
        music, effects = make_room(voice, spans, (music, 8, 13), (effects, 3, 12))
    voice = room(voice, .0035)
    for x in (music, effects):
        edges(x, down=min(.4, film['duration'] / 4))
    edges(voice, down=.01)
    parts, total, lift = finish(dict(voice=voice, music=music, effects=effects), n)
    done = total / 32768
    show = lambda x: [round(float(v), 3) for v in blocks(np.abs(x).max(0) / 32768, SR // 20, np.max)]
    try:
        os.makedirs(film['out'])
        for name, x in (*parts.items(), ('mix', total)):
            save(os.path.join(film['out'], f'{name}.wav'), x)
    except OSError as e:
        raise Wrong(f'The sound cannot be written to {film["out"]}: {e.strerror}')
    print(json.dumps(dict(lufs=round(loudness(weighted(done)), 2), peak=round(dbtp(highest(done)), 2), gain=lift, peaks=show(total), voicePeaks=show(parts['voice']))))


# ---- the input

def number(v, what, low, high):
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not low <= v <= high:
        raise Wrong(f'{what} is {json.dumps(v)}. It has to be a number between {low} and {high}.')


def read():
    try:
        film = json.loads(sys.stdin.buffer.read().decode())
        number(film['duration'], 'duration', .1, 180)
        number(film['bpm'], 'bpm', 40, 240)
        for k in ('voice', 'music', 'effects'):
            number(film['volume'][k], f'The volume of {k}', 0, 10)
        for s in film['scenes']:
            for k in ('from', 'to'):
                number(s[k], f'{s["id"]}: {k}', 0, 180)
        for p in film['music']['sections']:
            number(p['cut'], f'The music of {p["id"]}: cut', 20, 20000)
            for x in p['layers']:
                if x not in LAYERS:
                    raise Wrong(f'The music of {p["id"]} has the layer "{x}". Possible are {", ".join(LAYERS)}.')
        if film['music']['sections'] and not film['music']['chords']:
            raise Wrong('The music has no chords.')
        for chord in film['music']['chords']:
            if not chord:
                raise Wrong('The music has a chord without notes.')
            for x in chord:
                number(x, 'A note in the chords', 12, 108)
        for e in film['effects']:
            if e['kind'] not in EFFECTS:
                raise Wrong(f'The effect {e["id"]} has the sound "{e["kind"]}". Possible are {", ".join(EFFECTS)}.')
            for k, low, high in (('at', -3600, 3600), ('gain', 0, 10), ('pan', -1, 1), ('note', -24, 24)):
                number(e[k], f'The effect {e["id"]}: {k}', low, high)
        for line in film['voice']:
            number(line['at'], f'The start of line {line["id"]} ({line["file"]})', -3600, 3600)
        if not film['out']:
            raise Wrong('There is no folder for the result.')
        return film
    except ValueError as e:
        raise Wrong(f'The input is no JSON: {e}')
    except (KeyError, TypeError) as e:
        raise Wrong(f'The input is not complete: {e}')


if __name__ == '__main__':
    try:
        main()
    except Wrong as e:
        print(e, file=sys.stderr)
        sys.exit(2)
