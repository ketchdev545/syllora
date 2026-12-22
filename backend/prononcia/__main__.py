"""Ligne de commande :

    python -m prononcia enregistrement.wav --langue it --texte "La notte è bella."
    python -m prononcia enregistrement.webm --langue en            # conversation libre
    python -m prononcia enregistrement.wav --langue de --texte "..." --json
"""
from __future__ import annotations

import argparse
import json
import sys


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="prononcia", description="Évaluation de prononciation")
    ap.add_argument("audio")
    ap.add_argument("--langue", required=True, help="fr, en, it, de, nl")
    ap.add_argument("--texte", default=None, help="phrase attendue (sinon conversation libre)")
    ap.add_argument("--json", action="store_true", help="sortie JSON complète")
    ap.add_argument("--sans-whisper", action="store_true", help="ne pas charger Whisper")
    a = ap.parse_args(argv)

    from .assessor import PronunciationAssessor

    res = PronunciationAssessor(use_asr=not a.sans_whisper).assess(a.audio, a.langue, a.texte)
    if a.json:
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0
    s = res["scores"]
    print(f"\n{res['language_name']} — « {res['reference_text']} »")
    print(f"Note globale : {s['pronunciation']}/100  ({res['level']})")
    print(f"  précision {s['accuracy']} | fluidité {s['fluency']} | complétude {s['completeness']} | prosodie {s['prosody']}\n")
    for w in res["words"]:
        mark = "✓" if w["error_type"] == "None" else "✗"
        print(f" {mark} {w['word']:<15} {w['accuracy']:>5}  /{w['expected_ipa']}/  {'' if w['error_type']=='None' else w['error_label']}")
    if res["feedback"]:
        print("\nConseils :")
        for t in res["feedback"]:
            print("  •", t)
    return 0


if __name__ == "__main__":
    sys.exit(main())
