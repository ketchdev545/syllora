"""Télécharge les modèles une fois pour toutes (≈ 1,3 Go pour wav2vec2,
≈ 500 Mo pour Whisper small), puis vérifie que tout fonctionne.

    python scripts/telecharger_modeles.py
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


def main() -> int:
    from prononcia.acoustic import DEFAULT_MODEL, Wav2Vec2PhonemeModel, map_phone_to_tokens
    from prononcia.g2p import phonemize_text
    from prononcia.languages import LANGUAGES

    print(f"1/3 Modèle de phonèmes : {DEFAULT_MODEL}")
    m = Wav2Vec2PhonemeModel()
    print(f"    OK, {len(m.vocab)} jetons dans le vocabulaire.")

    print("2/3 Vérification espeak-ng et compatibilité des phonèmes :")
    for code, prof in LANGUAGES.items():
        words = phonemize_text("test", prof.espeak_voice)
        missing = [p for p in prof.inventory if not map_phone_to_tokens(p, m.vocab)]
        print(f"    {code}: espeak OK ({words[0].ipa})" + (f" — sons non couverts : {missing}" if missing else ""))

    print("3/3 Transcription :")
    import os
    if os.environ.get("GROQ_API_KEY"):
        print("    Whisper via Groq (clé trouvée), rien à télécharger.")
    else:
        try:
            from prononcia.asr import WhisperASR
            WhisperASR()
            print("    Whisper local OK")
        except Exception as e:
            print(f"    indisponible ({e}) — ajoute GROQ_API_KEY dans .env.local.")
    print("\nTout est prêt.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
