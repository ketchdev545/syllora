"""Chargement audio (tout format : webm/opus du navigateur, wav, mp3, m4a…)
et détection parole / silence."""
from __future__ import annotations

import io
from dataclasses import dataclass
from typing import Union

import numpy as np

SAMPLE_RATE = 16000


class AudioIllisible(ValueError):
    """Fichier vide, coupé ou dans un format inconnu."""


def load_audio(src: Union[str, bytes, io.IOBase, np.ndarray], sr: int = SAMPLE_RATE) -> np.ndarray:
    """Décode et rééchantillonne en mono 16 kHz float32 (PyAV embarque ffmpeg)."""
    if isinstance(src, np.ndarray):
        return src.astype(np.float32)
    import av

    if isinstance(src, (bytes, bytearray)):
        src = io.BytesIO(src)
    try:
        return _decode(av, src, sr)
    except AudioIllisible:
        raise
    except (OSError, EOFError, ValueError, IndexError) as e:  # erreurs FFmpeg comprises
        raise AudioIllisible("L'enregistrement est vide ou abîmé. Refais ta phrase.") from e


def _decode(av, src, sr: int) -> np.ndarray:
    chunks = []
    with av.open(src) as container:
        stream = container.streams.audio[0]
        resampler = av.AudioResampler(format="flt", layout="mono", rate=sr)
        for frame in container.decode(stream):
            for f in resampler.resample(frame):
                chunks.append(f.to_ndarray().reshape(-1))
        for f in resampler.resample(None):
            chunks.append(f.to_ndarray().reshape(-1))
    if not chunks:
        raise AudioIllisible("L'enregistrement est vide. Refais ta phrase.")
    wav = np.concatenate(chunks).astype(np.float32)
    return wav


def prepare(wav: np.ndarray) -> np.ndarray:
    """Retire la composante continue et normalise le niveau (crête à -1 dBFS)."""
    wav = wav - float(np.mean(wav)) if wav.size else wav
    peak = float(np.max(np.abs(wav))) if wav.size else 0.0
    if peak > 1e-4:
        wav = wav * (0.89 / peak)
    return wav.astype(np.float32)


@dataclass
class Interval:
    start: float
    end: float

    @property
    def duration(self) -> float:
        return self.end - self.start


def frame_energy_db(wav: np.ndarray, sr: int = SAMPLE_RATE, hop: float = 0.01, win: float = 0.025) -> np.ndarray:
    h, w = int(sr * hop), int(sr * win)
    if len(wav) < w:
        wav = np.pad(wav, (0, w - len(wav)))
    n = 1 + (len(wav) - w) // h
    idx = np.arange(w)[None, :] + h * np.arange(n)[:, None]
    frames = wav[idx] * np.hanning(w)[None, :]
    rms = np.sqrt(np.mean(frames ** 2, axis=1) + 1e-12)
    return 20 * np.log10(rms + 1e-9)


def detect_silences(wav: np.ndarray, sr: int = SAMPLE_RATE, min_silence: float = 0.12,
                    rel_db: float = -28.0, hop: float = 0.01) -> tuple[list[Interval], Interval]:
    """Renvoie (silences internes, zone de parole). Seuil relatif au niveau
    de parole (percentile 95), robuste au gain du micro."""
    e = frame_energy_db(wav, sr, hop)
    if e.size == 0:
        return [], Interval(0.0, 0.0)
    ref = np.percentile(e, 95)
    floor = np.percentile(e, 10)
    thr = max(ref + rel_db, floor + 6.0)
    speech = e > thr
    # lissage : comble les micro-trous < 40 ms
    k = 4
    sm = np.convolve(speech.astype(float), np.ones(k) / k, mode="same") > 0.25
    idx = np.where(sm)[0]
    if idx.size == 0:
        return [], Interval(0.0, 0.0)
    s0, s1 = idx[0], idx[-1] + 1
    region = Interval(s0 * hop, s1 * hop)
    sil, start = [], None
    for i in range(s0, s1):
        if not sm[i] and start is None:
            start = i
        elif sm[i] and start is not None:
            if (i - start) * hop >= min_silence:
                sil.append(Interval(start * hop, i * hop))
            start = None
    return sil, region
