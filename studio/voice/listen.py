"""The ear of the studio: how probable each word is that people should understand, given the sound. The words are given to a speech recognizer in
one pass, and at every step it says how sure it would have been of them. Only where it is not sure at all it writes down what it hears instead.

listen.ts starts it with one JSON text on stdin and gets one on stdout. If the input is wrong, it says so and ends with code 2.

in    {"ear": ["encoder.onnx", "decoder.onnx", "vocab.json", "merges.txt"], "lang": "de", "closely": true,
       "lines": [{"id": "l1", "words": ["Ab", "49 €", "z. B."], "other": ["Ab", "49 €", "zum Beispiel"], "sounds": ["l1.wav", "l1-1.wav"]}]}
out   {"sure": {"l1": [[0.98, 0.99, 0.97], [0.01, 0.99, 0.97]]}, "instead": {"l1": {"0": "Halb"}}}
sure      for every sound of a line one number from 0 to 1 per word
instead   only with "closely": what it hears in the last sound of a line in the place of a word that is hard to understand: the number of the word,
          and "" for nothing at all

A word is understood from the words around it. So the lines are laid one after the other as in the film, as many as fit into the 30 seconds that
the recognizer hears at once: first the first sound of every line, then the second ones, and so on. A line without a second one lends its first.
"other" (optional): how the same words are read out. The spelling that fits better counts.
"part" (optional): [from, to] in seconds, if the line is a part of a whole film. Then the next one follows it without a pause.
"closely" (optional): if a word is hard to understand, it listens to these 30 seconds again, half a second later, and the better number counts.
What it makes of a word at the edge depends on such things: in finished films a clear word had .05 the first time and .77 the second time.
"ask" (optional): false = this line is only there for its neighbours. If nobody asks for any line of 30 seconds, they are not listened to and have
no answer. A line that is longer than that has none either.

Only numpy and onnxruntime, and nothing of voice.py: that one has a licence of its own."""
import json
import re
import sys
import wave

import numpy as np
import onnxruntime

RATE, HOP, FFT, BANDS = 16000, 160, 400, 80                 # what the recognizer was taught with: samples a second, and 100 columns a second of 80 bands
SECONDS, PIECES = 30, 440                                   # what it hears and reads at once
LEAD, PAUSE, LATER = .2, .4, .5                             # s of silence before the first line, after every line, and how much more before the first one if it listens again
THREADS = 3                                                 # fixed: a word at the edge gets another number with one more, and which take is kept must not depend on the computer
END, START, WRITE, PLAIN, LANGS = 50257, 50258, 50359, 50363, {'en': 50259, 'de': 50261}      # its signs. Below END is text
UNCLEAR = .2                                                # less than this, and a word is hard to understand. In 203 lines of films, 892 words, that were 10, none over .09,
                                                            # and other recognizers that do not know the text write something else for each of them. The next words start
                                                            # at .30, and most of those the others hear right, so naming them would be a false alarm. In other lines there are
                                                            # words in between, and then the neighbours decide: one recording of "Halle" had .07 to .96 in 16 films. In ten films
                                                            # of such lines .15 finds 5.3 of 16 words that another recognizer does not understand and names 1.9 of 212 that it does,
                                                            # .20 finds 6.9 and names 2.3, .25 finds 7.4 and names 4.1


class Wrong(Exception):
    """The input cannot be used. The text is for a person."""


# ---- sound

def sound(file, part=None):
    """A WAV with 16 bits as one channel with 16 000 samples a second. `part`: only from this second to that one"""
    try:
        with wave.open(file) as w:
            rate, end = w.getframerate(), w.getnframes()
            a, b = (min(end, round(t * rate)) for t in part) if part else (0, end)
            w.setpos(a)
            x = np.frombuffer(w.readframes(b - a), '<i2').reshape(-1, w.getnchannels()).mean(1) / 32768
    except (OSError, EOFError, ValueError, wave.Error) as error:
        raise Wrong(f'cannot read {file}: {error}')
    both = np.gcd(rate, RATE)
    a, b = rate // both, RATE // both
    n = len(x) // a + 2                                     # with a little silence at the end, because an FFT takes the start for the neighbour of the end
    return (np.fft.irfft(np.fft.rfft(x, n * a), n * b) * b / a)[:len(x) * b // a]


def bands():
    """How much each frequency of the FFT counts for each band. The bands are equally wide up to 1 kHz and get wider above it, as in an ear."""
    hz, steps = np.linspace(0, RATE / 2, FFT // 2 + 1), np.linspace(0, 15 + 27 * np.log(8) / np.log(6.4), BANDS + 2)
    edges = np.where(steps < 15, steps * 200 / 3, 1000 * np.exp((steps - 15) * np.log(6.4) / 27))
    low, top, high = edges[:-2, None], edges[1:-1, None], edges[2:, None]
    return np.maximum(0, np.minimum((hz - low) / (top - low), (high - hz) / (high - top))) * 2 / (high - low)


def picture(x, bands):
    """30 seconds of sound as the recognizer sees them: how loud each band is, 100 times a second"""
    x = np.pad(np.pad(x, (0, SECONDS * RATE - len(x))), FFT // 2, 'reflect')
    parts = np.lib.stride_tricks.sliding_window_view(x, FFT)[::HOP][:-1] * np.hanning(FFT + 1)[:-1]
    loud = np.log10(np.maximum(bands @ (np.abs(np.fft.rfft(parts)) ** 2).T, 1e-10))
    return ((np.maximum(loud, loud.max() - 8) + 4) / 4).astype(np.float32)[None]


# ---- words

ONES = {'de': 'null eins zwei drei vier fünf sechs sieben acht neun zehn elf zwölf dreizehn vierzehn fünfzehn sechzehn siebzehn achtzehn neunzehn',
        'en': 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'}
TENS = {'de': 'zwanzig dreißig vierzig fünfzig sechzig siebzig achtzig neunzig', 'en': 'twenty thirty forty fifty sixty seventy eighty ninety'}
QUOTES = '"„“”»«‚‘()[]–— '
SIGNS = {'de': {'€': 'euro', '$': 'dollar', '%': 'prozent', '&': 'und', '+': 'plus'}, 'en': {'€': 'euro', '$': 'dollar', '%': 'percent', '&': 'and', '+': 'plus'}}


def twins(lang):
    """What has two spellings, in both directions: 3 and drei, € and Euro. From 100 on only from the German word to the digits: it writes "Zweitausend Kunden" as "2.000 Kunden"."""
    ones, tens, pairs = ONES[lang].split(), TENS[lang].split(), dict(SIGNS[lang])
    for n in range(100):
        one, ten = ones[n % 10], tens[n // 10 - 2]
        pairs[str(n)] = ones[n] if n < 20 else ten if n % 10 == 0 else f'{ten}-{one}' if lang == 'en' else f'{"ein" if n % 10 == 1 else one}und{ten}'
    small = {pairs[str(n)]: n for n in range(1, 100)}
    big = {many + name + rest: str(a * size + b) for name, size in (('hundert', 100), ('tausend', 1000))
           for many, a in (small | {'ein': 1, '': 1}).items() for rest, b in (small | {'': 0}).items()}
    return pairs | {word: sign for sign, word in pairs.items()} | (big if lang == 'de' else {}) | {'ein': '1'}


class Speller:
    """Cuts words into the pieces that the recognizer reads and writes, and knows which other pieces would be the same word for an ear"""

    def __init__(self, vocab, merges, lang):
        with open(vocab, encoding='utf-8') as file:
            number = json.load(file)
        with open(merges, encoding='utf-8') as file:
            self.rank = {tuple(pair.split()): i for i, pair in enumerate(file.read().split('\n')[1:])}
        own = [*range(33, 127), *range(161, 173), *range(174, 256)]            # its files write every byte as one letter: these as themselves, all others as the letters from 256 on
        self.letter = dict(zip(own + [b for b in range(256) if b not in own], map(chr, [*own, *range(256, 324)])))
        byte = {letter: b for b, letter in self.letter.items()}
        self.number, self.twins, self.same = number, twins(lang), {}
        self.bytes = {i: bytes(byte[c] for c in piece) for piece, i in number.items() if i < END}
        for i, piece in self.bytes.items():
            self.same.setdefault(self.plain(piece), []).append(i)

    @staticmethod
    def plain(piece):
        """without the space before a word, and in small letters. A piece can end in the middle of an "ä", which has two bytes: then it stays as it is"""
        piece = piece.removeprefix(b' ')
        try:
            return piece.decode().casefold().encode()
        except UnicodeDecodeError:
            return piece

    def line(self, words):
        """The words of a line, each one cut. Without a full stop at the end the recognizer would wait for one and not for the next line."""
        return [self.cut(word if i < len(words) or re.search(r'[.,:;!?…]\W*$', word) else word.strip(QUOTES) + '.') for i, word in enumerate(words, 1)]

    def cut(self, word):
        """-> [(number of the piece, numbers of all pieces with which the same word can go on here)], None for a comma or a hyphen, which nobody hears"""
        found = []
        for part in filter(None, (part.strip(QUOTES) for part in word.split())):
            pieces, text = [p for run in re.findall(r"'(?:s|t|re|ve|m|ll|d)| ?[^\W\d_]+| ?\d+| ?(?:[^\w\s]|_)+", f' {part}') for p in self.join(run)], f' {part}'.encode()
            heard = b''.join(bytes([c.isalnum() or c in SIGNS['de']]) * len(c.encode()) for c in f' {part}')
            other, a = self.twins.get(part.casefold().strip('.,:;!?…')), 0
            for p in pieces:
                rests = {self.plain(text[a:]), re.sub(rb'(?<=\d)[.,](?=\d{3})', b'', self.plain(text[a:])), *([other.encode()] if other and a == 0 else [])}
                fits = [i for rest in rests for n in range(1, len(rest) + 1) for i in self.same.get(rest[:n], ())]
                found.append((p, sorted(set(fits)) if any(heard[a:a + len(self.bytes[p])]) else None))
                a += len(self.bytes[p])
        return found

    def join(self, run):
        """Byte pair encoding: starts with single letters and joins the two neighbours that come first in the list, again and again"""
        parts = [self.letter[b] for b in run.encode()]
        while len(parts) > 1:
            k = min(range(len(parts) - 1), key=lambda i: self.rank.get((parts[i], parts[i + 1]), len(self.rank)))
            if (parts[k], parts[k + 1]) not in self.rank:
                break
            parts[k:k + 2] = [parts[k] + parts[k + 1]]
        return [self.number[p] for p in parts]


# ---- the recognizer

class Ear:
    def __init__(self, files, lang):
        encoder, decoder, vocab, merges = files
        onnxruntime.disable_telemetry_events()              # Microsoft's Windows builds send usage data unless told not to
        options = onnxruntime.SessionOptions()
        options.intra_op_num_threads = THREADS
        options.add_session_config_entry('session.intra_op.allow_spinning', '0')            # threads that wait shall sleep, see voice.py
        self.encoder, self.decoder = (onnxruntime.InferenceSession(file, options, providers=['CPUExecutionProvider']) for file in (encoder, decoder))
        self.speller, self.lang, self.bands = Speller(vocab, merges, lang), LANGS[lang], bands()

    def listen(self, x, readings):
        """-> how sure it is of every word, and what write() needs. `readings`: spellings of the same words, cut into pieces. The one that fits better counts, word by word."""
        states = self.encoder.run(None, {'input_features': picture(x, self.bands)})[0]
        return np.max([self.read(states, words) for words in readings], 0), states

    def votes(self, states, pieces):
        """What could come before the first piece, between two and after the last one: for each of these places how much it is for every piece it knows"""
        given = np.array([[START, self.lang, WRITE, PLAIN, *pieces]])
        return self.decoder.run(['logits'], {'input_ids': given, 'encoder_hidden_states': states})[0][0, 3:]

    def read(self, states, words):
        pieces = [piece for word in words for piece in word]
        votes = self.votes(states, [p for p, _ in pieces])[:-1, :END]
        share = np.exp(votes - votes.max(1, keepdims=True))
        share /= share.sum(1, keepdims=True)
        sure = [1 if fits is None else row[fits].sum() for row, (_, fits) in zip(share, pieces)]
        ends = np.cumsum([len(word) for word in words])
        return [float(np.prod(sure[a:z])) for a, z in zip([0, *ends], ends)]

    def write(self, states, readings, k):
        """What it hears in the place of word k: it gets the right words before it and goes on by itself, until the next word or the end of the sentence comes.
        None = it writes the right word. Then it was only unsure how to spell it."""
        text = lambda pieces: b''.join(self.speller.bytes[p] for p in pieces).decode(errors='ignore').strip(QUOTES + '.,:;!?…-')
        letters = lambda text: re.sub(r'\W', '', text).casefold()
        before, after, heard = [p for word in readings[0][:k] for p, _ in word], {i for words in readings for word in words[k + 1:k + 2] for i in word[0][1] or ()}, []
        while len(heard) < 12:
            p = int(self.votes(states, before + heard)[-1].argmax())
            if p >= END or p in after or self.speller.bytes[p].strip() in b'.!?':
                break
            heard.append(p)
        return None if letters(text(heard)) in [letters(text(p for p, _ in words[k])) for words in readings] else text(heard)


def windows(lines):
    """As many lines one after the other as it can take in at once. A window starts with the last line of the one before, so that the first new
    line has a neighbour as well."""
    fits = lambda group: LEAD + LATER + sum(line['seconds'] for line in group) <= SECONDS and sum(line['pieces'] for line in group) <= PIECES
    group = []
    for line in lines:
        if not fits([line]):
            continue
        if not fits([*group, line]):
            yield group
            group = group[-1:] if fits([group[-1], line]) else []
        group = [*group, line]
    yield group


def silence(seconds):
    return np.zeros(round(seconds * RATE))


def main():
    job = json.loads(sys.stdin.buffer.read())
    if job['lang'] not in LANGS:
        raise Wrong(f'the ear does not understand the language "{job["lang"]}", only {" and ".join(LANGS)}')
    ear, closely, lines, sure, instead = Ear(job['ear'], job['lang']), job.get('closely'), [], {}, {}
    for line in job['lines']:
        readings = [ear.speller.line(line[key if key in line else 'words']) for key in ('words', 'other')]
        parts = [np.concatenate([sound(file, line.get('part')), silence(0 if 'part' in line else PAUSE)]) for file in line['sounds']]
        lines.append({'ask': True, **line, 'readings': readings, 'parts': parts, 'seconds': max(map(len, parts)) / RATE, 'pieces': max(sum(map(len, words)) for words in readings)})
    for group in windows(lines):
        new = [line['id'] for line in group if line['id'] not in sure]
        if not any(line['ask'] for line in group if line['id'] in new):
            continue
        readings = [[word for line in group for word in line['readings'][i]] for i in range(1 + any('other' in line for line in group))]
        for n in range(max(len(line['parts']) for line in group if line['id'] in new)):
            film, at = np.concatenate([line['parts'][n if n < len(line['parts']) else 0] for line in group]), 0
            numbers, states = ear.listen(np.concatenate([silence(LEAD), film]), readings)
            if closely and numbers.min() < UNCLEAR:
                numbers = np.maximum(numbers, ear.listen(np.concatenate([silence(LEAD + LATER), film]), readings)[0])
            for line in group:
                own, last = numbers[at:at + len(line['words'])], len(line['parts']) - 1
                if line['id'] in new and n <= last:
                    sure.setdefault(line['id'], []).append([round(x, 4) for x in own])
                    if closely and n == last:
                        heard = {int(i): ear.write(states, readings, at + i) for i in np.flatnonzero(own < UNCLEAR) if line['ask']}
                        instead[line['id']] = {i: text for i, text in heard.items() if text is not None}
                at += len(own)
    print(json.dumps({'sure': sure, 'instead': instead}))


if __name__ == '__main__':
    try:
        main()
    except Wrong as error:
        print(f'listen.py: {error}', file=sys.stderr)
        sys.exit(2)
