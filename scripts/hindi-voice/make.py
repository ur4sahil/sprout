"""Makes Mithu's Hindi sentences ahead of time with Chatterbox Multilingual (plan section 22; the owner's choice,
Dec 1, 2026). Chatterbox takes seconds of work for each second of speech, far too slow to make a sentence while a
child waits, so every sentence the app can say is made here, on the home Mac, and kept in the voice bucket under the
Worker's own key; the Worker only serves what is kept (worker/voice.ts, Hindi).

  npx tsx scripts/hindi-ahead.ts <list.tsv>                      # every sentence, key<TAB>sentence<TAB>where
  nice -n 15 <chatterbox venv>/bin/python -I scripts/hindi-voice/make.py <list.tsv> <work dir> <whisper venv python>
  node scripts/hindi-voice/upload.mjs <work dir>                  # sends the made files to R2 (run as often as liked)

Runs on the Mac's GPU (MPS), one sentence at a time, niced, and can be stopped and started at any time: what is in
<work dir>/made.jsonl is never made again. The Chatterbox model and its Python packages live outside the repo (the
voice test's venv: chatterbox-tts 0.1.7, torch 2.6, lameenc); the check uses Whisper (mlx-whisper, large-v3-turbo)
in its own venv, through scripts/hindi-voice/check.py.

The guard against rambling and wrong words (`accept`; Chatterbox now and then runs on past the text, repeats it,
cuts it short or says another word):
- the number of sound tokens is capped by the text's length, so a runaway stops early and costs little;
- the clip is heard back by Whisper and compared with the text after both are put in one spelling (no stops or
  spaces, no nukta, no halant, chandrabindu as anusvara). One or two words must match exactly (the owner turned
  down शाबाश heard as "का बाश"); a longer text may differ by at most MAX_CER of its characters;
- with its silence trimmed it must last between MIN_S_PER_CHAR and max_seconds for the text's length.
A clip that fails is made again with the next seed (SHORT_SEEDS for one or two words, SEEDS otherwise), and the
tries take turns over a few ways of writing the same words for the voice (`said_forms`: as written, then with "!" as
a full stop or a comma, then without the stops inside): the owner's choice, Dec 1, 2026, because Chatterbox said
some short lines cleanly only when written another way. The clip is still kept under the Worker's key for the text
as the app sends it, and Whisper's hearing is compared with that text. A sentence
with no clip that passes is left out (the device's own Hindi voice says it) and listed in <work dir>/made.jsonl with
"status": "failed". A lone letter or akshara never reaches this script: scripts/hindi-ahead.ts leaves it to the
family's recording or the device's voice, because Chatterbox could not say one cleanly (अ came out as आ, इ as "इड").

Each kept file is an MP3 (mono, 24 kHz, level evened out, about 48 kbit/s), with no timing file: the friend's mouth
then follows the sound's loudness, as for a family's own recording."""
import json, os, re, subprocess, sys, time, unicodedata, pathlib
import numpy as np
import torch
import lameenc

DEVICE = os.environ.get("HINDI_DEVICE", "mps")
SEEDS = [7, 1, 2, 3, 4, 5]
SHORT_SEEDS = [7, 1, 2, 3, 4, 5, 6, 8, 9, 10]
MAX_CER = 0.15
MIN_S_PER_CHAR = 0.06
TOKENS_PER_S = 25  # Chatterbox's speech tokens
SR_OUT = 24000

def norm(text):
    text = unicodedata.normalize("NFC", text)
    text = text.replace("\u0901", "\u0902").replace("\u093C", "").replace("\u094D", "")  # chandrabindu as anusvara; no nukta, no halant
    return re.sub(r"[\s\u0964\u0965?!,.\-:;\"'\u201c\u201d\u2018\u2019]", "", text)

def max_seconds(text):
    return 1.0 + 0.35 * len(norm(text))

def words(text):
    return [w for w in re.split(r"[\s\u0964\u0965?!,.\-:;]+", text) if w]

def short(text):
    return len(words(text)) <= 2

def said_forms(text):
    """The ways of writing a text for the voice that the tries take turns over, as written first."""
    inner = re.sub(r"[!?,\u0964]+(?=\s)", "", text)
    bare = re.sub(r"[!?,\u0964]+$", "", text)
    forms = [text, text.replace("!", "\u0964"), text.replace("!", ","), inner, inner.replace("!", "\u0964"), bare]
    out = []
    for form in forms:
        form = re.sub(r"\s+", " ", form).strip()
        if form and form not in out: out.append(form)
    return out

def accept(text, seconds, heard):
    """Whether a clip of `seconds` that Whisper heard as `heard` says `text` (see the top of this file)."""
    n = len(norm(text))
    if seconds < MIN_S_PER_CHAR * n or seconds > max_seconds(text): return False
    if short(text): return norm(heard) == norm(text)
    return cer(text, heard) <= MAX_CER

def cer(want, got):
    a, b = norm(want), norm(got)
    if not a: return 1.0
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1] / len(a)

def trim(audio, sr):
    """Silence off both ends, 80 ms kept."""
    level = np.abs(audio)
    loud = np.where(level > max(0.02, level.max() * 0.05))[0]
    if len(loud) == 0: return audio
    pad = int(0.08 * sr)
    return audio[max(0, loud[0] - pad): min(len(audio), loud[-1] + pad)]

def to_mp3(audio, sr):
    """Mono MP3 at 24 kHz: the level evened out (RMS of the voiced part near -20 dBFS, the peak at most 0.89)."""
    from scipy.signal import resample_poly
    if sr != SR_OUT: audio = resample_poly(audio, SR_OUT, sr)
    voiced = audio[np.abs(audio) > 0.01]
    rms = float(np.sqrt(np.mean(voiced ** 2))) if len(voiced) else 0.0
    if rms > 0: audio = audio * (0.1 / rms)
    peak = float(np.max(np.abs(audio))) or 1.0
    if peak > 0.89: audio = audio * (0.89 / peak)
    pcm = (np.clip(audio, -1, 1) * 32767).astype(np.int16)
    enc = lameenc.Encoder(); enc.set_bit_rate(48); enc.set_in_sample_rate(SR_OUT); enc.set_channels(1); enc.set_quality(2)
    return enc.encode(pcm.tobytes()) + enc.flush()

def main():
    LIST, WORK, WHISPER_PY = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]), sys.argv[3]
    WORK.mkdir(parents=True, exist_ok=True)
    (WORK / "wav").mkdir(exist_ok=True)
    done_file = WORK / "made.jsonl"
    done = set()
    if done_file.exists():
        for line in done_file.read_text().splitlines():
            if line.strip(): done.add(json.loads(line)["key"])
    rows = []
    for line in LIST.read_text(encoding="utf8").splitlines():
        parts = line.split("\t")
        if len(parts) >= 2 and parts[0] not in done: rows.append((parts[0], parts[1]))
    print(f"{len(done)} made before, {len(rows)} to make", flush=True)
    if not rows: return

    from chatterbox.mtl_tts import ChatterboxMultilingualTTS
    if DEVICE != "cuda":  # the checkpoints were saved on CUDA
        _load = torch.load
        torch.load = lambda *a, **k: _load(*a, **{**k, "map_location": torch.device(DEVICE)})
    model = ChatterboxMultilingualTTS.from_pretrained(device=torch.device(DEVICE))
    _inf = model.t3.inference
    cap = {"tokens": 1000}
    model.t3.inference = lambda *a, **k: _inf(*a, **{**k, "max_new_tokens": cap["tokens"]})
    checker = subprocess.Popen([WHISPER_PY, "-I", str(pathlib.Path(__file__).with_name("check.py"))], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, bufsize=1)

    def heard(path):
        checker.stdin.write(str(path) + "\n"); checker.stdin.flush()
        return json.loads(checker.stdout.readline())["text"]

    started = time.time(); made = failed = 0
    with done_file.open("a", encoding="utf8") as log:
        for n, (key, text) in enumerate(rows, 1):
            limit = max_seconds(text)
            cap["tokens"] = int(TOKENS_PER_S * (limit + 1.0))
            best = None; tries = []
            forms = said_forms(text)
            for turn, seed in enumerate(SHORT_SEEDS if short(text) else SEEDS):
                t0 = time.perf_counter()
                said = forms[turn % len(forms)]
                try:
                    torch.manual_seed(seed)
                    try:
                        wav = model.generate(said, language_id="hi")
                    except IndexError:  # a lone letter can trip the alignment check in 0.1.7: once more with a stop
                        said = said + "\u0964"; torch.manual_seed(seed); wav = model.generate(said, language_id="hi")
                except Exception as error:
                    tries.append({"seed": seed, "error": f"{type(error).__name__}: {error}"[:120]}); continue
                audio = trim(wav.squeeze().cpu().numpy().astype(np.float32), model.sr)
                seconds = len(audio) / model.sr
                tmp = WORK / "wav" / "check.wav"
                import soundfile as sf
                sf.write(str(tmp), audio, model.sr, subtype="PCM_16")
                got = heard(tmp)
                score = cer(text, got)
                ok = accept(text, seconds, got)
                tries.append({"seed": seed, "said": said, "seconds": round(seconds, 2), "cer": round(score, 3), "heard": got, "work": round(time.perf_counter() - t0, 1)})
                if ok:
                    best = (seed, audio, seconds, score); break
            entry = {"key": key, "text": text, "tries": tries}
            if best:
                seed, audio, seconds, score = best
                out = WORK / "files" / key
                out.parent.mkdir(parents=True, exist_ok=True)
                out.write_bytes(to_mp3(audio, model.sr))
                entry.update(status="made", seed=seed, seconds=round(seconds, 2), cer=round(score, 3))
                made += 1
            else:
                entry.update(status="failed"); failed += 1
            log.write(json.dumps(entry, ensure_ascii=False) + "\n"); log.flush()
            if n % 10 == 0 or n == len(rows):
                spent = time.time() - started
                print(f"{n}/{len(rows)} made {made} failed {failed} in {spent / 60:.1f} min, about {spent / n * (len(rows) - n) / 3600:.1f} h left", flush=True)
    checker.stdin.close(); checker.wait()

if __name__ == "__main__":
    main()
