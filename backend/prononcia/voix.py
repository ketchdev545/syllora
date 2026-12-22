"""Voix du prof : synthèse neuronale locale (Supertonic 3, licence MIT pour le
code, via sherpa-onnx). Un seul modèle pour les 5 langues : la même personne
parle italien puis explique en français, avec 5 voix de femme et 5 d'homme.

Lancer :  uvicorn prononcia.voix:app --port 8001
"""
from __future__ import annotations

import io
import logging
import os
import re
import threading
import wave
from collections import OrderedDict
from contextlib import asynccontextmanager
from pathlib import Path

import numpy as np
from fastapi import FastAPI, HTTPException, Response
from pydantic import BaseModel, Field

logging.basicConfig(level=os.environ.get("PRONONCIA_LOG", "INFO"))
log = logging.getLogger(__name__)

DOSSIER = Path(os.environ.get("PRONONCIA_VOIX_DOSSIER", Path(__file__).resolve().parents[1] / "modeles" / "voix"))
ETAPES = int(os.environ.get("PRONONCIA_VOIX_QUALITE", "8"))  # 5 rapide … 12 très soigné
LANGUES = {"fr", "it", "en", "de", "nl"}

# (identifiant, numéro dans le modèle, genre, caractère mesuré sur les 5 langues)
VOIX = [
    ("f2", 1, "femme", "Vivante"), ("f1", 0, "femme", "Posée"), ("f3", 2, "femme", "Chaleureuse"),
    ("f4", 3, "femme", "Claire"), ("f5", 4, "femme", "Grave"),
    ("h1", 5, "homme", "Vivante"), ("h4", 8, "homme", "Posée"), ("h3", 7, "homme", "Calme"),
    ("h2", 6, "homme", "Profonde"), ("h5", 9, "homme", "Grave"),
]
NUMERO = {v[0]: v[1] for v in VOIX}


_HEURE = {"fr": (r"\b(\d{1,2}) ?[hH] ?(\d{2})?\b", " heures "), "de": (r"\b(\d{1,2}):(\d{2})\b(?: Uhr)?", " Uhr ")}


def lisible(texte: str, langue: str) -> str:
    """Prépare le texte pour l'oreille : nombres en lettres, symboles retirés."""
    from num2words import num2words

    def mots(n: str) -> str:
        v = float(n) if "." in n else int(n)
        annee = langue in ("en", "de") and isinstance(v, int) and 1100 <= v <= 1999
        try:
            return num2words(v, lang=langue, to="year" if annee else "cardinal")
        except Exception:
            return n

    texte = re.sub(r"[«»“”\"*_\[\]{}<>|#]", " ", texte).replace("’", "'").replace("→", ", ")
    if langue in _HEURE:
        motif, unite = _HEURE[langue]
        texte = re.sub(motif, lambda m: m.group(1) + unite + (m.group(2) or "").lstrip("0"), texte)
    texte = texte.replace("€", " euros" if langue == "fr" else " euro").replace("%", {"fr": " pour cent", "it": " per cento", "de": " Prozent", "nl": " procent", "en": " percent"}[langue])
    texte = re.sub(r"(?<=\d)[  .](?=\d{3}\b)", "", texte)                 # 12 000 → 12000
    texte = re.sub(r"\d+(?:[.,]\d+)?", lambda m: mots(m.group(0).replace(",", ".")), texte)
    return re.sub(r"\s+", " ", texte).strip()


class Moteur:
    def __init__(self, dossier: Path = DOSSIER):
        import sherpa_onnx as so

        f = lambda n: str(dossier / n)  # noqa: E731
        manquants = [n for n in ("vector_estimator.int8.onnx", "vocoder.int8.onnx", "voice.bin") if not (dossier / n).exists()]
        if manquants:
            raise FileNotFoundError(f"Voix non téléchargées dans {dossier}. Lance npm run setup.")
        config = so.OfflineTtsConfig(model=so.OfflineTtsModelConfig(
            supertonic=so.OfflineTtsSupertonicModelConfig(
                f("duration_predictor.int8.onnx"), f("text_encoder.int8.onnx"), f("vector_estimator.int8.onnx"),
                f("vocoder.int8.onnx"), f("tts.json"), f("unicode_indexer.bin"), f("voice.bin")),
            num_threads=int(os.environ.get("PRONONCIA_VOIX_THREADS", max(2, min(4, (os.cpu_count() or 4) // 2)))),
            provider="cpu"))
        self.so, self.tts, self.sr = so, so.OfflineTts(config), 0
        self.verrou = threading.Lock()
        self.cache: OrderedDict[tuple, bytes] = OrderedDict()
        self.sr = self.tts.sample_rate

    def _segment(self, texte: str, langue: str, numero: int, vitesse: float) -> np.ndarray:
        g = self.so.GenerationConfig()
        g.sid, g.num_steps, g.speed, g.extra = numero, ETAPES, vitesse, {"lang": langue}
        x = np.asarray(self.tts.generate(texte, g).samples, dtype=np.float32)
        # coupe les blancs du début et de la fin, garde 30 ms de marge
        fort = np.where(np.abs(x) > 0.012)[0]
        if not fort.size:
            return np.zeros(0, np.float32)
        marge = int(0.03 * self.sr)
        x = x[max(0, fort[0] - marge): fort[-1] + marge]
        rms = float(np.sqrt(np.mean(x ** 2)))
        gain = min(0.085 / max(rms, 1e-4), 0.95 / float(np.max(np.abs(x))))
        x = x * gain
        rampe = min(len(x) // 2, int(0.008 * self.sr))
        x[:rampe] *= np.linspace(0, 1, rampe)
        x[-rampe:] *= np.linspace(1, 0, rampe)
        return x

    def dire(self, segments: list[tuple[str, str]], voix: str, vitesse: float) -> bytes:
        cle = (tuple(segments), voix, round(vitesse, 2))
        with self.verrou:
            if cle in self.cache:
                self.cache.move_to_end(cle)
                return self.cache[cle]
            blanc = np.zeros(int(0.07 * self.sr), np.float32)
            bouts: list[np.ndarray] = []
            for texte, langue in segments:
                x = self._segment(texte, langue, NUMERO[voix], vitesse)
                if x.size:
                    bouts += [blanc, x] if bouts else [x]
            if not bouts:
                raise ValueError("Rien à lire.")
            pcm = (np.clip(np.concatenate(bouts), -1, 1) * 32767).astype("<i2")
            b = io.BytesIO()
            with wave.open(b, "wb") as w:
                w.setnchannels(1)
                w.setsampwidth(2)
                w.setframerate(self.sr)
                w.writeframes(pcm.tobytes())
            self.cache[cle] = b.getvalue()
            if len(self.cache) > 150:
                self.cache.popitem(last=False)
            return self.cache[cle]


_etat: dict = {}


@asynccontextmanager
async def lifespan(app: FastAPI):
    if "moteur" not in _etat:
        try:
            _etat["moteur"] = Moteur()
            log.info("Voix prêtes.")
        except Exception as e:  # le site bascule alors sur la voix du navigateur
            _etat["erreur"] = str(e)
            log.error("Voix indisponibles : %s", e)
    yield


app = FastAPI(title="Voix du prof", lifespan=lifespan)


class Segment(BaseModel):
    texte: str = Field(min_length=1, max_length=600)
    langue: str


class Demande(BaseModel):
    segments: list[Segment] = Field(min_length=1, max_length=30)
    voix: str = "f2"
    vitesse: float = Field(1.0, ge=0.6, le=1.5)


@app.get("/sante")
def sante():
    return {"ok": "moteur" in _etat, "erreur": _etat.get("erreur")}


@app.get("/voix")
def voix():
    return [{"id": i, "genre": g, "nom": n} for i, _, g, n in VOIX]


@app.post("/synthese")
def synthese(d: Demande):
    if "moteur" not in _etat:
        raise HTTPException(503, _etat.get("erreur", "Voix en cours de chargement."))
    if d.voix not in NUMERO or any(s.langue not in LANGUES for s in d.segments):
        raise HTTPException(422, "Voix ou langue inconnue.")
    segs = [(lisible(s.texte, s.langue), s.langue) for s in d.segments]
    segs = [(t, lg) for t, lg in segs if any(c.isalnum() for c in t)]
    if not segs:
        raise HTTPException(422, "Rien à lire.")
    try:
        return Response(_etat["moteur"].dire(segs, d.voix, d.vitesse), media_type="audio/wav")
    except ValueError as e:
        raise HTTPException(422, str(e))
    except Exception:
        log.exception("Synthèse impossible")
        raise HTTPException(500, "La voix n'a pas pu lire ce texte.")
