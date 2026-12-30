# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 kweber-ops and contributors
# Only this file: it imports the voice engine piper_tts, which has this licence. The rest of the studio starts it as a separate program.
# Text of the licence: COPYING in this folder. There is no warranty.
"""Speech on this computer, with the time of every word from the voice engine itself.

  python voice.py lines.json            speak: writes <out>/<id>.wav and <out>/voice.json
  python voice.py lines.json --check    do not speak, only print one row per line with the sounds of each word (IPA), null for one that is not
                                        spoken: {"id": "v1", "words": [["Fertig", "fˈɛɾtɪç"], ...]}. A "." inside a line is a full stop of 0.4 s

lines.json   {"voice": "<path>/de_DE-thorsten-medium.onnx", "helper": "eigentlich", "out": "<folder>",
              "lines": [{"id": "v1", "text": "Fertig in fünf Minuten.", "speed": 0.92}]}
voice.json   {"lines": [{"id": "v1", "dur": 1.324, "words": [["Fertig", 0.012, 0.381], ...]}]}

"words" are the whitespace separated words of "text", times in seconds from the start of the WAV file. "speed" (optional): 1 = normal, 0.9 = slower.
"take" (optional): 0 = calm, always the same, as without it. 1, 2, 3 ...: the same words spoken once more with a natural variation. The same text,
speed and number of the take give the same sound on the same computer.
"helper" is a word of the language that espeak never joins with its neighbours. "skip" (optional): sounds that espeak makes but this
voice never learned; it would speak them as a random noise, so they are left out.
Relative paths start at the folder of lines.json. Exit code 0 = done, 2 = the input must change (reason on stderr).
"""
import argparse, json, re, sys, unicodedata, wave
from pathlib import Path

import numpy as np
import onnxruntime
from piper_tts import PiperConfig, PiperVoice, SynthesisConfig

PEAK = 10 ** (-1.4 / 20)      # loudest sample of every line: -1.4 dBFS
QUIET = 10 ** (-45 / 20)      # a block below -45 dBFS (rms) is silence
BLOCK = .005                  # s
LEAD, TAIL = .012, .090       # s of silence before the first and after the last sound
THREADS = 2                   # fixed: with "all cores" the last bit of the samples would depend on the computer
NOISE = .667, .8              # how much a take varies, in its sound and in the lengths of its sounds. With half of it five takes helped only every third line that is hard to understand, with this seven out of nine


class InputError(Exception):
    """The input must change; the message says what."""


NOTHING = "there is no word that can be spoken"


# ---------------------------------------------------------------- which phonemes belong to which word

VOWELS = set("aeiouyæøœɐɑɒɔəɛɜɪʊʌʏ")
STRESS, LENGTH, OTHER = set("ˈˌ"), set("ːˑ"), set(".,!?;:-()\"'")
BORDER = set(" ^$")           # between two word groups; "^" and "$" are the start and end of a sentence
SOUND, GAP, JOINED = 1, .4, 1.5   # price of one sound or one gap too many or too few, of two words without a gap
LINK = .3                         # price of an English "r" that is only heard before a vowel: "or are"


def phonemes_of(voice, text):
    """All phonemes the voice will say, in one list, exactly as piper reports their times later"""
    return [p for sentence in voice.phonemize(text) if sentence for p in ("^", *sentence, "$")]


def is_mark(p):
    return p in LENGTH or bool(unicodedata.combining(p[0]))


def sounds(phonemes):
    """[(sound, index in phonemes)] without stress, length and punctuation, with one " " between word groups"""
    found, gap = [], False
    for i, p in enumerate(phonemes):
        if p in BORDER:
            gap = bool(found)
        elif not (p in STRESS or p in OTHER or is_mark(p)):
            found += [(" ", i), (p, i)] if gap else [(p, i)]
            gap = False
    return found


def alone(voice, helper, word):
    """The sounds of a single word, in the middle and at the end of a phrase (espeak reads "3." or "AG" differently there)"""
    say = lambda text: [s for s, _ in sounds(phonemes_of(voice, text))]
    c = say(helper)
    n, inner, last = len(c), say(f"{helper} {word} {helper}"), say(f"{helper} {word}")
    forms = [inner[n + 1:-n - 1]] if len(inner) > 2 * n and inner[:n] == c == inner[-n:] else []
    forms += [last[n + 1:]] if last[:n] == c else []
    return forms or [say(word)]


def price(a, b):
    """of hearing b where a is expected (None = nothing, "|" = the border between two words)"""
    if a == b or (a == "|" and b == " "):
        return 0
    if a is None and b == "ɹ":
        return LINK
    if a is None or b is None:
        return {"|": JOINED, " ": GAP}.get(a or b, SOUND)
    if a in "| " or b == " ":
        return 9
    vowels = (a[0] in VOWELS) + (b[0] in VOWELS)
    return (.7, 1.5, .5)[vowels]


def align(expected, heard):
    """The cheapest way to lay two lists of sounds over each other (Needleman-Wunsch) -> [(i or None, j or None)]"""
    rows = [[0]]
    for h in heard:
        rows[0].append(rows[0][-1] + price(None, h))
    for e in expected:
        above, row = rows[-1], [rows[-1][0] + price(e, None)]
        for j, h in enumerate(heard):
            row.append(min(above[j] + price(e, h), above[j + 1] + price(e, None), row[j] + price(None, h)))
        rows.append(row)
    i, j, steps = len(expected), len(heard), []
    while i or j:
        if i and j and rows[i][j] == rows[i - 1][j - 1] + price(expected[i - 1], heard[j - 1]):
            i, j = i - 1, j - 1
            steps.append((i, j))
        elif i and rows[i][j] == rows[i - 1][j] + price(expected[i - 1], None):
            i -= 1
            steps.append((i, None))
        else:
            j -= 1
            steps.append((None, j))
    return steps[::-1]


def match(voice, helper, words, phonemes):
    """-> per word (first phoneme, last phoneme + 1), or None for a word without sound ("–"); and per spoken word how well it fits, 0..1

    Counting espeak's word groups is not enough: "2026" is four groups, "–" is none and "es ist" is one. So each word is also
    phonemised alone, and all of them together are aligned with the phonemes of the line."""
    line = sounds(phonemes)
    heard = [s for s, _ in line]
    groups = f' {"".join(heard)} '
    expected, owner, size = [], [], {}
    for k, word in enumerate(words):
        forms = alone(voice, helper, word)
        if k == len(words) - 1:
            forms.reverse()
        form = next((f for f in forms if f and f' {"".join(f)} ' in groups), forms[0])
        if form:
            size[k] = sum(s != " " for s in form)
            form = (["|"] if expected else []) + form
            expected += form
            owner += [k] * len(form)
    spans, cost, k = [None] * len(words), dict.fromkeys(size, 0), owner[0] if owner else 0
    for i, j in align(expected, heard) if owner else []:
        if i is not None:
            k = owner[i]
            if expected[i] == "|":
                continue
        cost[k] += price(None if i is None else expected[i], None if j is None else heard[j])
        if j is not None and heard[j] != " ":
            at = line[j][1]
            spans[k] = (spans[k][0] if spans[k] else at, at + 1)
    for k, span in enumerate(spans):
        if span:
            a, z = span
            while phonemes[a - 1] in STRESS:
                a -= 1
            while is_mark(phonemes[z]):
                z += 1
            spans[k] = (a, z)
    return spans, {k: max(0, 1 - cost[k] / size[k]) for k in size}


def check(words, phonemes, spans, fit):
    """No guessing: stop when a word has no sounds, or when two neighbours both do not fit theirs (one alone is held by its neighbours)."""
    if not fit:
        raise InputError(NOTHING)
    lost = {k for k in fit if not spans[k]}
    lost |= {k for pair in zip(fit, list(fit)[1:]) if max(fit[k] for k in pair) < .5 for k in pair}
    if lost:
        raise InputError(f'cannot tell where {" and ".join(json.dumps(words[k], ensure_ascii=False) for k in sorted(lost))} is spoken. '
                         f'The voice reads the line as /{"".join(phonemes).strip("^$")}/. Write it out in "say", with the same number of words')


# ---------------------------------------------------------------- the voice file

def fields(message):
    """(number, content) of the length-delimited fields of a protobuf message"""
    def varint(i):
        value = shift = 0
        while True:
            c = message[i]
            i, value, shift = i + 1, value | (c & 127) << shift, shift + 7
            if c < 128:
                return value, i
    i = 0
    while i < len(message):
        key, i = varint(i)
        if key & 7 == 2:
            size, i = varint(i)
            yield key >> 3, message[i:i + size]
            i += size
        else:
            i = varint(i)[1] if key & 7 == 0 else i + (8 if key & 7 == 1 else 4)


def with_times(model):
    """The voice file with the frames per phoneme (its only Ceil node) as a second output. Does what piper_tts.patch_voice_with_alignment
    does, but in memory and without the onnx package: protobuf merges a repeated field, so 20 bytes at the end are enough."""
    graph = [x for f, x in fields(memoryview(model)) if f == 7]                             # ModelProto.graph
    nodes = [dict(fields(x)) for g in graph for f, x in fields(g) if f == 1]                # GraphProto.node
    outputs = [bytes(dict(fields(x))[1]) for g in graph for f, x in fields(g) if f == 12]   # GraphProto.output
    ceil = [bytes(n[2]) for n in nodes if n.get(4) == b"Ceil"]                              # NodeProto.output, .op_type
    if len(ceil) != 1:
        raise InputError("this voice file cannot report word times")
    if ceil[0] in outputs:
        return model
    return model + pack(0x3A, pack(0x62, pack(0x0A, ceil[0])))


def pack(tag, content):
    """one short field of a protobuf message"""
    return bytes([tag, len(content)]) + content


LENGTHS, SOUNDS = "/dp/RandomNormalLike_output_0", "/RandomNormalLike_output_0"        # the two places where a voice draws random numbers


def with_noise(model):
    """The voice file with its random numbers as inputs. Inside, a session draws them one after the other, so a take would depend on everything
    that was spoken before it. The nodes that draw them stay, but write under another name of the same length, where nobody reads."""
    names = [name.encode() for name in (LENGTHS, SOUNDS)]
    for name in names:
        if model.count(pack(0x12, name)) != 1:
            raise InputError("this voice file cannot speak several takes")
        model = model.replace(pack(0x12, name), pack(0x12, name[:-1] + b"-"))               # NodeProto.output
    numbers = pack(0x12, pack(0x0A, b"\x08\x01"))                                           # ValueInfoProto.type: a tensor of float
    return model + pack(0x3A, b"".join(pack(0x5A, pack(0x0A, name) + numbers) for name in names))          # GraphProto.input


class Take:
    """Stands in for the session of the voice, with the random numbers that belong to this take"""

    def __init__(self, session, number):
        self.session, self.number = session, number

    def run(self, _, inputs):
        numbers, only = np.random.default_rng(self.number), onnxruntime.RunOptions()
        only.only_execute_path_to_fetches = True
        noise = lambda *shape: numbers.standard_normal((1, *shape), np.float32)
        inputs = {**inputs, LENGTHS: noise(2, inputs["input"].shape[1]), SOUNDS: np.zeros((1, 192, 1), np.float32)}
        frames = self.session.run([self.session.get_outputs()[1].name], inputs, only)[0].sum()          # first only the lengths: they say how many numbers the sound needs
        return self.session.run(None, {**inputs, SOUNDS: noise(192, max(1, int(frames)))})


def reader(config, skip):
    """The voice without its model: turns text into the sounds that it can speak"""
    voice = PiperVoice(session=None, config=PiperConfig.from_dict(config))
    all_sounds = voice.phonemize
    voice.phonemize = lambda text: [[p for p in sentence if p not in skip] for sentence in all_sounds(text)]
    return voice


def load(path, varied):
    onnxruntime.disable_telemetry_events()        # Microsoft's Windows builds send usage data unless told not to
    options = onnxruntime.SessionOptions()
    options.intra_op_num_threads = THREADS
    options.add_session_config_entry("session.intra_op.allow_spinning", "0")     # threads that wait shall sleep: on a busy computer it is twice as fast, and the sound is the same
    model = path.read_bytes()
    return onnxruntime.InferenceSession(with_times(with_noise(model) if varied else model), options, providers=["CPUExecutionProvider"])


# ---------------------------------------------------------------- sound

def render(voice, text, speed, take, phonemes):
    """-> samples (peak = PEAK), start of every phoneme in samples (one more at the end)"""
    # calm is without noise: the same text always gives the same sound, whatever was spoken before
    sound, lengths = NOISE if take else (0, 0)
    settings = SynthesisConfig(length_scale=voice.config.length_scale / speed, noise_scale=sound, noise_w_scale=lengths, normalize_audio=False)
    chunks = list(voice.synthesize(text, settings, include_alignments=True))
    times = [a for c in chunks for a in c.phoneme_alignments or ()]
    starts = np.cumsum([0] + [a.num_samples for a in times])
    y = np.concatenate([c.audio_float_array for c in chunks])
    if [a.phoneme for a in times] != phonemes or starts[-1] != len(y):
        raise RuntimeError("the times of the voice do not belong to its sound")
    return y * (PEAK / np.abs(y).max()), starts


def settle(y, rate, words):
    """Trim the line, and move every word border that lies in silence to the sound. words: [word, start, end] in samples, None = silent word
    -> samples, [[word, start, end]] in seconds"""
    ms = lambda seconds: round(seconds * rate)
    n = ms(BLOCK)
    y = np.pad(y, (0, -len(y) % n))
    quiet = np.sqrt((y.reshape(-1, n) ** 2).mean(1)) < QUIET
    pauses = [(int(a), int(z)) for a, z in np.flatnonzero(np.diff(quiet, prepend=False, append=False)).reshape(-1, 2) * n]
    first, last = int(np.argmin(quiet)) * n, (len(quiet) - int(np.argmin(quiet[::-1]))) * n

    # The engine counts some silence to the word that follows, or the first sound of a word to the silence before it. So a word starts where
    # the pause ends in which the engine starts it, or else the last pause since the word before.
    spoken, before = [w for w in words if w[1] is not None], 0
    for w in spoken:
        start, end = w[1:]
        w[1] = next((z for a, z in pauses if a <= start + n and start < z < end), None) or max((z for _, z in pauses if before <= z <= start), default=start)
        before = end
    spoken[0][1], spoken[-1][2] = first, last
    for w, following in zip(spoken, spoken[1:]):
        end = next((a for a, z in pauses if w[1] < a <= following[1] and z >= w[2]), w[2])
        w[2] = max(w[1], min(end, following[1]))
    for k, w in enumerate(words):                                          # a silent word gets the pause it stands for
        if w[1] is None:
            w[1] = words[k - 1][2] if k else first
            w[2] = next((x[1] for x in words[k + 1:] if x[1] is not None), last)

    a, z = first - ms(LEAD), last + ms(TAIL)
    y = np.pad(y, (max(0, -a), max(0, z - len(y))))[max(0, a):][:z - a]
    y[:ms(.005)] *= np.linspace(0, 1, ms(.005))
    y[-ms(.030):] *= np.linspace(1, 0, ms(.030))
    return y, [[w, round((s - a) / rate, 3), round((e - a) / rate, 3)] for w, s, e in words]


def save(path, y, rate):
    with wave.open(str(path), "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(rate)
        f.writeframes(np.round(y * 32767).astype("<i2").tobytes())


# ---------------------------------------------------------------- input and output

def read(path):
    """-> the input with full paths, its good lines, and what is wrong with the others"""
    try:
        data = json.loads(path.read_text(encoding="utf-8-sig"))
    except (OSError, ValueError) as error:
        raise InputError(f"cannot read {path}: {error}")
    needed = (("voice", str), ("helper", str), ("out", str), ("lines", list))
    if not isinstance(data, dict) or not all(isinstance(data.get(k), t) for k, t in needed) or len(data["helper"].split()) != 1:
        raise InputError(f'{path}: "voice" (text), "helper" (one word), "out" (text) and "lines" (list) are needed')
    folder, lines, ids, bad = path.resolve().parent, [], set(), []
    voice = folder / data["voice"]
    missing = [f for f in (voice, Path(f"{voice}.json")) if not f.is_file()]
    if missing:
        raise InputError(f'voice file missing: {" and ".join(map(str, missing))}')
    for k, x in enumerate(data["lines"]):
        x = x if isinstance(x, dict) else {}
        name, text, speed, take = x.get("id"), x.get("text"), x.get("speed", 1), x.get("take", 0)
        if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9_.-]+", name) or name.lower() in ids:
            bad.append(f'lines[{k}]: "id" must be a new name made of letters, digits, ".", "-" and "_"')
            continue
        ids.add(name.lower())
        if not isinstance(text, str):
            bad.append(f'line "{name}": "text" must be text')
        elif not text.split():
            bad.append(f'line "{name}": {NOTHING}')
        elif isinstance(speed, bool) or not isinstance(speed, (int, float)) or not .5 <= speed <= 2:
            bad.append(f'line "{name}": "speed" must be a number from 0.5 to 2')
        elif type(take) is not int or take < 0:
            bad.append(f'line "{name}": "take" must be a whole number, 0 = calm')
        else:
            lines.append(dict(id=name, words=[clean(w) for w in text.split()], speed=speed, take=take))
    return dict(voice=voice, helper=data["helper"], skip=data.get("skip", ""), out=folder / data["out"], lines=lines, bad=bad)


def clean(word):
    """without invisible characters, which espeak would stumble over; a non-breaking hyphen becomes a normal one"""
    return re.sub("[\u00ad\u200b\u200c\u200d\u2060\ufeff]", "", word).replace("\u2011", "-")


def main():
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8", errors="replace")            # Windows: a pipe would be cp1252
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("lines", type=Path)
    parser.add_argument("--check", action="store_true")
    options = parser.parse_args()
    job = read(options.lines)
    out, lines, bad = job["out"], job["lines"], job["bad"]
    voice = reader(json.loads(Path(f'{job["voice"]}.json').read_text(encoding="utf-8")), job["skip"])
    for line in lines:
        line["phonemes"] = phonemes_of(voice, " ".join(line["words"]))
        line["spans"], fit = match(voice, job["helper"], line["words"], line["phonemes"])
        try:
            check(line["words"], line["phonemes"], line["spans"], fit)
        except InputError as error:
            bad.append(f'line "{line["id"]}": {error}')
    if bad:
        raise InputError("\n".join(bad))
    if options.check:
        for line in lines:
            starts = [s[0] for s in line["spans"] if s] + [len(line["phonemes"])]
            heard = iter(["".join(line["phonemes"][a:z]).strip(" ^$") for a, z in zip(starts, starts[1:])])
            print(json.dumps(dict(id=line["id"], words=[[w, next(heard) if s else None] for w, s in zip(line["words"], line["spans"])]), ensure_ascii=False))
        return

    sessions, rate, result = {varied: load(job["voice"], varied) for varied in {line["take"] > 0 for line in lines}}, voice.config.sample_rate, []
    out.mkdir(parents=True, exist_ok=True)
    (out / "voice.json").unlink(missing_ok=True)      # an interrupted run must not leave old times next to new sound
    for line in lines:
        session = sessions[line["take"] > 0]
        voice.session = Take(session, line["take"]) if line["take"] else session
        y, starts = render(voice, " ".join(line["words"]), line["speed"], line["take"], line["phonemes"])
        y, words = settle(y, rate, [[w, int(starts[s[0]]), int(starts[s[1]])] if s else [w, None, None] for w, s in zip(line["words"], line["spans"])])
        save(out / f'{line["id"]}.wav', y, rate)
        result.append(dict(id=line["id"], dur=round(len(y) / rate, 3), words=words))
    (out / "voice.json").write_text(json.dumps(dict(lines=result), ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    try:
        main()
    except InputError as error:
        print(f"voice.py: {error}", file=sys.stderr)
        sys.exit(2)
