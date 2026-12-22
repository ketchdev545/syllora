"""API HTTP (FastAPI) appelée par l'application web.

Lancer :  uvicorn prononcia.api:app --host 0.0.0.0 --port 8000
Docs interactives : http://localhost:8000/docs"""
from __future__ import annotations

import logging
import os
import threading
from contextlib import asynccontextmanager
from typing import Optional

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from .g2p import phonemize_text
from .languages import LANGUAGES, get_language

logging.basicConfig(level=os.environ.get("PRONONCIA_LOG", "INFO"))
MAX_BYTES = int(os.environ.get("PRONONCIA_MAX_MB", "15")) * 1024 * 1024

_state: dict = {}
_loading = threading.Lock()
log = logging.getLogger(__name__)


def get_assessor():
    with _loading:  # un seul chargement, même si deux requêtes arrivent ensemble
        if "assessor" not in _state:
            from .assessor import PronunciationAssessor

            _state["assessor"] = PronunciationAssessor(
                use_asr=os.environ.get("PRONONCIA_ASR", "1") != "0",
                threads=int(os.environ["PRONONCIA_THREADS"]) if os.environ.get("PRONONCIA_THREADS") else None,
                quantize=os.environ.get("PRONONCIA_QUANTIZE", "0") == "1",
            )
        return _state["assessor"]


def _preload():
    try:
        get_assessor()
        log.info("Évaluateur prêt.")
    except Exception:
        log.exception("Chargement de l'évaluateur impossible")


@asynccontextmanager
async def lifespan(app: FastAPI):
    if os.environ.get("PRONONCIA_PRELOAD", "1") == "1":
        threading.Thread(target=_preload, daemon=True).start()  # sans bloquer le démarrage
    yield


app = FastAPI(title="Prononcia — évaluation de prononciation", version="1.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in os.environ.get("PRONONCIA_CORS", "*").split(",")],
    allow_methods=["*"], allow_headers=["*"],
)


@app.get("/sante")
def sante():
    return {"ok": True, "modeles_charges": "assessor" in _state}


@app.get("/langues")
def langues():
    return [{"code": p.code, "nom": p.name, "accent_tonique": p.lexical_stress} for p in LANGUAGES.values()]


@app.post("/phonetiser")
def phonetiser(texte: str = Form(...), langue: str = Form(...)):
    """Prononciation native attendue (API), utile pour l'afficher à l'élève."""
    try:
        prof = get_language(langue)
    except ValueError as e:
        raise HTTPException(400, str(e))
    words = phonemize_text(texte, prof.espeak_voice)
    return {"langue": prof.code, "mots": [
        {"mot": w.text, "api": w.ipa,
         "syllabe_accentuee": next((i + 1 for i, p in enumerate([q for q in w.phones if q.vowel]) if p.stressed), None)}
        for w in words]}


@app.post("/evaluer")
def evaluer(audio: UploadFile = File(...), langue: str = Form(...), texte: Optional[str] = Form(None)):
    """Évalue un enregistrement. `texte` = phrase attendue (mode lecture).
    Sans `texte` : mode conversation libre (transcription Whisper)."""
    if "assessor" not in _state and _loading.locked():
        raise HTTPException(503, "L'évaluateur charge encore ses modèles.")
    data = audio.file.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise HTTPException(413, "Fichier audio trop volumineux.")
    try:
        return get_assessor().assess(data, langue, texte)
    except ValueError as e:
        raise HTTPException(422, str(e))
    except Exception:
        log.exception("Évaluation impossible")
        raise HTTPException(500, "L'analyse de ta voix a échoué.")
