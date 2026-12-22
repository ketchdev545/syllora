"""Étalonnage : convertit les mesures brutes en notes 0-100 « par rapport à
des natifs ».

Sans étalonnage, des valeurs par défaut raisonnables sont utilisées. Avec
scripts/calibrer_natifs.py, on mesure la distribution de chaque phonème chez
de vrais natifs (Common Voice) : un son noté 95 est alors prononcé comme un
natif typique, et chaque écart-type en dessous fait chuter la note."""
from __future__ import annotations

import json
import math
import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Optional

DEFAULT_MU = 5.0
DEFAULT_SD = 3.5


@dataclass
class Calibration:
    lang: str
    phones: dict[str, tuple[float, float]] = field(default_factory=dict)
    global_mu: float = DEFAULT_MU
    global_sd: float = DEFAULT_SD
    articulation_rate: Optional[tuple[float, float]] = None
    npvi: Optional[float] = None
    pitch_sd: Optional[float] = None
    source: str = "valeurs par défaut"

    def phone_score(self, ipa: str, lpr: float) -> float:
        mu, sd = self.phones.get(ipa, (self.global_mu, self.global_sd))
        z = (lpr - mu) / max(sd, 0.75)
        score = 100.0 / (1.0 + math.exp(-(3.0 + 1.6 * z)))
        if lpr < 0:  # le modèle préfère un autre son : c'est une erreur
            score = min(score, 45.0 + 8.0 * lpr)
        return max(0.0, min(100.0, score))

    @classmethod
    def load(cls, lang: str, directory: Optional[str] = None) -> "Calibration":
        directory = directory or os.environ.get("PRONONCIA_CALIBRATION",
                                                str(Path(__file__).parent / "data" / "calibration"))
        path = Path(directory) / f"{lang}.json"
        if not path.exists():
            return cls(lang)
        d = json.loads(path.read_text("utf-8"))
        return cls(
            lang=lang,
            phones={k: (v["mu"], v["sd"]) for k, v in d.get("phones", {}).items() if v.get("n", 0) >= 15},
            global_mu=d.get("global", {}).get("mu", DEFAULT_MU),
            global_sd=d.get("global", {}).get("sd", DEFAULT_SD),
            articulation_rate=tuple(d["articulation_rate"]) if d.get("articulation_rate") else None,
            npvi=d.get("npvi"), pitch_sd=d.get("pitch_sd"),
            source=f"étalonné sur {d.get('n_clips', '?')} enregistrements natifs",
        )
