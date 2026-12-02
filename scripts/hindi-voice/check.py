"""Hears a clip back for scripts/hindi-voice/make.py: one WAV path a line on stdin, {"text": "..."} a line on stdout.
Whisper large-v3-turbo through mlx-whisper, Hindi, no sampling, 0.3 s of quiet added each side."""
import json, sys
import numpy as np
import soundfile as sf
import mlx_whisper
from scipy.signal import resample_poly

REPO = "mlx-community/whisper-large-v3-turbo"
for line in sys.stdin:
    path = line.strip()
    if not path: continue
    try:
        audio, sr = sf.read(path, dtype="float32")
        if audio.ndim > 1: audio = audio.mean(1)
        audio = resample_poly(audio, 16000, sr).astype(np.float32)
        audio = np.concatenate([np.zeros(4800, np.float32), audio, np.zeros(4800, np.float32)])
        text = mlx_whisper.transcribe(audio, path_or_hf_repo=REPO, language="hi", task="transcribe", temperature=0.0, condition_on_previous_text=False, verbose=None)["text"].strip()
    except Exception as error:  # a clip Whisper cannot read counts as heard as nothing
        print(f"check failed: {error}", file=sys.stderr, flush=True)
        text = ""
    print(json.dumps({"text": text}, ensure_ascii=False), flush=True)
