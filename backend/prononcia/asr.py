"""Transcription au niveau des mots (Whisper via faster-whisper, CPU int8).

Sert à : repérer les mots oubliés / ajoutés / répétés (complétude) et à
transcrire en mode conversation libre quand il n'y a pas de texte de
référence. Whisper n'est PAS utilisé pour juger la prononciation (il
corrige trop) : ce rôle revient au modèle de phonèmes."""
from __future__ import annotations

import difflib
import logging
import os
import unicodedata
from dataclasses import dataclass
from typing import Optional

import numpy as np

log = logging.getLogger(__name__)

WHISPER_MODEL = os.environ.get("PRONONCIA_WHISPER", "small")

# Une amorce avec des hésitations pousse Whisper à les transcrire au lieu
# de les effacer.
_PROMPTS = {
    "fr": "Euh, alors, hum, je... je pense que, ben, oui.",
    "it": "Ehm, allora, eh, io... io penso che, cioè, sì.",
    "en": "Um, so, uh, I... I think that, like, yeah.",
    "de": "Äh, also, ähm, ich... ich denke, dass, ja.",
    "nl": "Eh, nou, ehm, ik... ik denk dat, ja.",
}


@dataclass
class AsrWord:
    text: str
    start: float
    end: float
    prob: float


class WhisperASR:
    def __init__(self, model: str = WHISPER_MODEL, threads: int = 0):
        from faster_whisper import WhisperModel

        log.info("Chargement de Whisper %s (CPU int8) …", model)
        self.model = WhisperModel(model, device="cpu", compute_type="int8", cpu_threads=threads)

    def transcribe(self, wav: np.ndarray, lang: str) -> list[AsrWord]:
        segments, _ = self.model.transcribe(
            wav, language=lang, word_timestamps=True, beam_size=5,
            initial_prompt=_PROMPTS.get(lang), condition_on_previous_text=False,
            vad_filter=False,
        )
        words = []
        for seg in segments:
            for w in seg.words or []:
                t = w.word.strip()
                if t:
                    words.append(AsrWord(t, float(w.start), float(w.end), float(w.probability)))
        return words


class GroqASR:
    """Whisper large-v3-turbo hébergé par Groq : rapide, rien à installer,
    idéal sur un PC sans carte graphique. Clé : variable GROQ_API_KEY."""

    URL = "https://api.groq.com/openai/v1/audio/transcriptions"

    def __init__(self, api_key: Optional[str] = None, model: Optional[str] = None, timeout: float = 30.0):
        self.api_key = api_key or os.environ.get("GROQ_API_KEY", "")
        if not self.api_key:
            raise RuntimeError("GROQ_API_KEY manquante")
        self.model = model or os.environ.get("GROQ_WHISPER_MODEL", "whisper-large-v3-turbo")
        self.timeout = timeout

    @staticmethod
    def _wav_bytes(wav: np.ndarray, sr: int = 16000) -> bytes:
        import io
        import wave

        pcm = (np.clip(wav, -1, 1) * 32767).astype(np.int16)
        buf = io.BytesIO()
        with wave.open(buf, "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(sr)
            w.writeframes(pcm.tobytes())
        return buf.getvalue()

    def transcribe(self, wav: np.ndarray, lang: str) -> list[AsrWord]:
        import httpx

        data = {
            "model": self.model, "language": lang, "response_format": "verbose_json",
            "timestamp_granularities[]": "word", "temperature": "0",
        }
        if _PROMPTS.get(lang):
            data["prompt"] = _PROMPTS[lang]
        r = httpx.post(self.URL, headers={"Authorization": f"Bearer {self.api_key}"},
                       data=data, files={"file": ("audio.wav", self._wav_bytes(wav), "audio/wav")},
                       timeout=self.timeout)
        r.raise_for_status()
        j = r.json()
        words = [AsrWord(w["word"].strip(), float(w.get("start", 0)), float(w.get("end", 0)), 1.0)
                 for w in j.get("words") or [] if w.get("word", "").strip()]
        if not words and j.get("text"):  # pas d'horodatage par mot : on découpe le texte
            words = [AsrWord(t, 0.0, 0.0, 1.0) for t in j["text"].split()]
        # Whisper colle parfois la ponctuation aux mots : on la retire
        out = []
        for w in words:
            t = w.text.strip(" ,.;:!?…\"«»")
            if t:
                out.append(AsrWord(t, w.start, w.end, w.prob))
        return out


def make_asr(kind: Optional[str] = None, threads: int = 0):
    """kind : "groq" (défaut si GROQ_API_KEY), "local" (faster-whisper) ou "0"."""
    kind = (kind or os.environ.get("PRONONCIA_ASR") or ("groq" if os.environ.get("GROQ_API_KEY") else "local")).lower()
    if kind in ("0", "non", "none", "off"):
        return None
    if kind == "groq":
        return GroqASR()
    return WhisperASR(threads=threads)


def norm(w: str) -> str:
    w = unicodedata.normalize("NFKC", w).lower().replace("’", "'")
    return "".join(c for c in w if c.isalnum() or c == "'")


def _sim(a: str, b: str) -> float:
    a, b = norm(a), norm(b)
    if not a or not b:
        return 0.0
    if a == b:
        return 1.0
    return difflib.SequenceMatcher(None, a, b).ratio()


@dataclass
class WordMatch:
    ref_index: int
    hyp_index: Optional[int]   # None = mot omis


@dataclass
class ExtraWord:
    after_ref: int             # -1 = avant le premier mot
    text: str
    start: float
    end: float
    kind: str                  # "repetition" | "hesitation" | "insertion"


def align_words(ref: list[str], hyp: list[AsrWord], fillers: tuple[str, ...]) -> tuple[list[WordMatch], list[ExtraWord]]:
    n, m = len(ref), len(hyp)
    D = np.zeros((n + 1, m + 1))
    D[:, 0] = np.arange(n + 1)
    D[0, :] = np.arange(m + 1)
    S = np.zeros((n, m))
    for i in range(n):
        for j in range(m):
            S[i, j] = _sim(ref[i], hyp[j].text)
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            sub = 0.0 if S[i - 1, j - 1] >= 0.75 else (2.5 if S[i - 1, j - 1] < 0.4 else 0.8)
            D[i, j] = min(D[i - 1, j] + 1, D[i, j - 1] + 1, D[i - 1, j - 1] + sub)
    i, j = n, m
    matches: dict[int, Optional[int]] = {}
    extras: list[ExtraWord] = []
    fill = {norm(f) for f in fillers}
    while i > 0 or j > 0:
        if i > 0 and j > 0:
            s = S[i - 1, j - 1]
            sub = 0.0 if s >= 0.75 else (2.5 if s < 0.4 else 0.8)
            if np.isclose(D[i, j], D[i - 1, j - 1] + sub) and s >= 0.4:
                matches[i - 1] = j - 1
                i, j = i - 1, j - 1
                continue
        if j > 0 and np.isclose(D[i, j], D[i, j - 1] + 1):
            h = hyp[j - 1]
            t = norm(h.text)
            neighbours = {norm(ref[k]) for k in (i - 1, i) if 0 <= k < n}
            if j >= 2:
                neighbours.add(norm(hyp[j - 2].text))
            kind = "hesitation" if t in fill else ("repetition" if t in neighbours else "insertion")
            extras.append(ExtraWord(i - 1, h.text, h.start, h.end, kind))
            j -= 1
            continue
        if i > 0:
            matches[i - 1] = None
            i -= 1
        else:  # j > 0 et i == 0, sécurité
            j -= 1
    return [WordMatch(k, matches.get(k)) for k in range(n)], list(reversed(extras))
