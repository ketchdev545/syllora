"""Modèle acoustique : reconnaissance de phonèmes multilingue pré-entraînée
(wav2vec2 de Meta, étiquettes espeak, entraîné sur Common Voice).

Le modèle n'est PAS un ASR : il sort les sons réellement prononcés, sans
« corriger » vers des mots existants. C'est ce qui permet de juger la
prononciation."""
from __future__ import annotations

import json
import logging
import os
from typing import Optional, Protocol

import numpy as np

from .phonetics import LENGTH, _strip

log = logging.getLogger(__name__)

DEFAULT_MODEL = os.environ.get("PRONONCIA_MODEL", "facebook/wav2vec2-lv-60-espeak-cv-ft")
SAMPLE_RATE = 16000


class AcousticModel(Protocol):
    vocab: dict[str, int]
    blank: int
    frame_duration: float

    def log_probs(self, wav: np.ndarray) -> np.ndarray: ...


class Wav2Vec2PhonemeModel:
    """Chargé une seule fois, réutilisé pour toutes les requêtes."""

    def __init__(self, model_id: str = DEFAULT_MODEL, threads: Optional[int] = None,
                 quantize: bool = False):
        import torch
        from transformers import AutoFeatureExtractor, Wav2Vec2ForCTC

        if threads:
            torch.set_num_threads(threads)
        self._torch = torch
        log.info("Chargement du modèle acoustique %s …", model_id)
        self.feature_extractor = AutoFeatureExtractor.from_pretrained(model_id)
        self.model = Wav2Vec2ForCTC.from_pretrained(model_id).eval()
        if quantize:
            try:
                self.model = torch.quantization.quantize_dynamic(self.model, {torch.nn.Linear}, dtype=torch.qint8)
                log.info("Modèle quantifié (int8) pour accélérer le CPU.")
            except Exception as e:  # pragma: no cover
                log.warning("Quantification impossible (%s), modèle normal utilisé.", e)
        self.vocab = self._load_vocab(model_id)
        self.blank = self.vocab.get("<pad>", 0)
        # wav2vec2 : une trame toutes les 320 échantillons à 16 kHz = 20 ms
        self.frame_duration = 320 / SAMPLE_RATE

    @staticmethod
    def _load_vocab(model_id: str) -> dict[str, int]:
        if os.path.isdir(model_id):
            path = os.path.join(model_id, "vocab.json")
        else:
            from huggingface_hub import hf_hub_download
            path = hf_hub_download(model_id, "vocab.json")
        with open(path, encoding="utf-8") as f:
            v = json.load(f)
        if v and isinstance(next(iter(v.values())), dict):  # vocab multi-langue
            v = next(iter(v.values()))
        return v

    def log_probs(self, wav: np.ndarray) -> np.ndarray:
        """Les longues prises sont coupées aux moments les plus calmes : sans
        ça, la mémoire et le temps de calcul explosent au-delà de 30 s."""
        return np.concatenate([self._log_probs(part) for part in split_quiet(wav)])

    def _log_probs(self, wav: np.ndarray) -> np.ndarray:
        torch = self._torch
        inputs = self.feature_extractor(wav, sampling_rate=SAMPLE_RATE, return_tensors="pt")
        with torch.inference_mode():
            logits = self.model(inputs.input_values).logits[0]
            lp = torch.log_softmax(logits.float(), dim=-1)
        return lp.cpu().numpy()


def split_quiet(wav: np.ndarray, max_s: float = 18.0, sr: int = SAMPLE_RATE) -> list[np.ndarray]:
    parts, start, limit = [], 0, int(max_s * sr)
    win = int(0.2 * sr)
    while len(wav) - start > limit:
        lo, hi = start + limit // 2, start + limit
        energy = np.convolve(wav[lo:hi] ** 2, np.ones(win) / win, mode="same")
        cut = lo + int(energy[win:-win].argmin()) + win
        cut = start + ((cut - start) // 320) * 320  # multiple d'une trame : horodatage conservé
        parts.append(wav[start:cut])
        start = cut
    parts.append(wav[start:])
    return parts


def map_phone_to_tokens(ipa: str, vocab: dict[str, int]) -> Optional[list[int]]:
    """Convertit un phonème espeak en jetons du vocabulaire du modèle.
    Essaie : tel quel → sans marques secondaires → découpage glouton."""
    candidates = [ipa, ipa.replace("-", ""), ipa.replace("ˑ", "")]
    for c in candidates:
        if c in vocab:
            return [vocab[c]]
    # consonne longue absente du vocabulaire : on la représente par 2 jetons
    if ipa.endswith(LENGTH):
        base = ipa[:-1]
        if base in vocab and not any(ch in "aeiouyɛɔəɪʊæɑɒœøɐɜʌɵʏ" for ch in base):
            return [vocab[base], vocab[base]]
        if base in vocab:
            return [vocab[base]]
    # découpage glouton du plus long au plus court
    out, i, s = [], 0, ipa
    while i < len(s):
        for j in range(len(s), i, -1):
            if s[i:j] in vocab:
                out.append(vocab[s[i:j]])
                i = j
                break
        else:
            stripped = _strip(s[i])
            if stripped and stripped in vocab:
                out.append(vocab[stripped])
            i += 1
    return out or None
