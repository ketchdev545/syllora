import io
import itertools
import wave

import numpy as np
import pytest

from conftest import FakeModel, plan_to_logprobs, plan_to_wav
from prononcia.asr import AsrWord, align_words
from prononcia.assessor import PronunciationAssessor
from prononcia.ctc import ctc_log_likelihood_batch
from prononcia.g2p import phonemize_text
from prononcia.languages import get_language


def make_plan(text, lang, subs=None, drop=(), pauses=None, stress_boost=True, swap_stress=None):
    """Construit un plan de parole à partir de la prononciation native, avec
    erreurs simulées. Renvoie (plan, index des voyelles « accentuées »)."""
    subs, pauses = subs or {}, pauses or {}
    words = phonemize_text(text, get_language(lang).espeak_voice)
    plan = [(None, 0.30)]
    stressed = []
    for w in words:
        if w.index in drop:
            continue
        vowels = [k for k, p in enumerate(w.phones) if p.vowel]
        for k, p in enumerate(w.phones):
            ipa = subs.get((w.index, k), p.ipa)
            if ipa == "":
                continue
            is_str = p.stressed
            if swap_stress is not None and w.index == swap_stress and len(vowels) >= 2:
                s_true = next(v for v in vowels if w.phones[v].stressed)
                fake_s = vowels[-1] if s_true != vowels[-1] else vowels[0]
                is_str = (k == fake_s)
            dur = (0.17 if is_str and stress_boost else 0.10) if p.vowel else 0.07
            if is_str and p.vowel:
                stressed.append(len(plan))
            plan.append((ipa, dur))
        if w.index in pauses:
            plan.append((None, pauses[w.index]))
        elif w.punct_after:
            plan.append((None, 0.25))
    plan.append((None, 0.30))
    return words, plan, stressed


def run(text, lang, f0_end="fall", pitch_stress=True, **kw):
    fake = FakeModel()
    _, plan, stressed = make_plan(text, lang, **kw)
    fake.next_lp = plan_to_logprobs(plan, fake.vocab)
    wav = plan_to_wav(plan, stressed_idx=set(stressed) if pitch_stress else set(), f0_end=f0_end)
    a = PronunciationAssessor(acoustic=fake, use_asr=False)
    return a.assess(wav, lang, text)


# ------------------------------------------------------------------ CTC
def test_ctc_matches_bruteforce():
    rng = np.random.default_rng(1)
    T, V = 6, 4
    lp = np.log(rng.dirichlet(np.ones(V), size=T))

    def collapse(p):
        out, prev = [], None
        for x in p:
            if x != prev and x != 0:
                out.append(x)
            prev = x
        return out

    for lab in ([1, 2], [1, 1], [3], [2, 1, 2]):
        bf = np.logaddexp.reduce([sum(lp[t, p[t]] for t in range(T))
                                  for p in itertools.product(range(V), repeat=T) if collapse(p) == lab])
        assert abs(bf - ctc_log_likelihood_batch(lp, [lab])[0]) < 1e-9


# ------------------------------------------------------------------ G2P
def test_g2p_italian_geminate_and_stress():
    words = phonemize_text("La notte è bella.", "it")
    notte = words[1]
    assert "tː" in [p.ipa for p in notte.phones]
    assert [p.ipa for p in notte.phones if p.stressed] == ["ɔ"]
    assert words[3].punct_after == "."


@pytest.mark.parametrize("lang,text", [
    ("fr", "Les enfants ont un bel arbre."), ("en", "I think this is a beautiful day."),
    ("de", "Ich möchte heute ein Buch lesen."), ("nl", "Ik heb een goed huis gezien."),
    ("it", "Voglio una pizza con funghi."),
])
def test_g2p_all_languages(lang, text):
    words = phonemize_text(text, get_language(lang).espeak_voice)
    assert len(words) == len(text.rstrip(".").split())
    assert all(w.phones for w in words)


# -------------------------------------------------------- Chaîne complète
def test_native_like_reading_scores_high():
    r = run("La notte è bella.", "it")
    assert all(w["error_type"] == "None" for w in r["words"]), r["words"]
    assert r["scores"]["accuracy"] > 85
    assert r["scores"]["completeness"] == 100


def test_detects_missing_geminate_and_open_e():
    words = phonemize_text("La notte è bella.", "it")
    k_tt = [p.ipa for p in words[1].phones].index("tː")
    k_e = [p.ipa for p in words[3].phones].index("ɛ")
    r = run("La notte è bella.", "it", subs={(1, k_tt): "t", (3, k_e): "e"})
    notte, bella = r["words"][1], r["words"][3]
    assert notte["error_type"] == "Mispronunciation"
    ph = next(p for p in notte["phonemes"] if p["expected"] == "tː")
    assert ph["heard"] == "t" and ph["score"] < 40
    assert "double" in ph["advice"]
    assert bella["error_type"] == "Mispronunciation"
    assert next(p for p in bella["phonemes"] if p["expected"] == "ɛ")["heard"] == "e"
    assert r["scores"]["accuracy"] < 85
    assert any("double" in t for t in r["feedback"])


def test_english_th_feedback():
    words = phonemize_text("I think so.", "en-us")
    k = [p.ipa for p in words[1].phones].index("θ")
    r = run("I think so.", "en", subs={(1, k): "s"})
    ph = next(p for p in r["words"][1]["phonemes"] if p["expected"] == "θ")
    assert ph["heard"] == "s"
    assert "entre les dents" in ph["advice"]


def test_omission_lowers_completeness():
    r = run("Ik heb een goed huis gezien.", "nl", drop={3})
    assert r["words"][3]["error_type"] == "Omission"
    assert r["scores"]["completeness"] < 100
    assert r["scores"]["pronunciation"] < 90


def test_unexpected_pause_detected():
    r = run("Ich möchte heute ein Buch lesen.", "de", pauses={1: 0.8})
    assert r["words"][2]["error_type"] == "UnexpectedBreak"
    assert any(p["kind"] in ("inattendue", "longue") for p in r["fluency"]["pauses"])
    clean = run("Ich möchte heute ein Buch lesen.", "de")
    assert r["scores"]["fluency"] < clean["scores"]["fluency"]


def test_misplaced_stress():
    good = run("The beautiful lady remembered everything.", "en")
    bad = run("The beautiful lady remembered everything.", "en", swap_stress=1)
    gs = good["words"][1]["stress"]
    bs = bad["words"][1]["stress"]
    assert gs["score"] > 80
    assert bs["score"] < 50 and bad["words"][1]["error_type"] == "MisplacedStress"


def test_question_intonation():
    rising = run("Hai fame?", "it", f0_end="rise", pitch_stress=False)
    falling = run("Hai fame?", "it", f0_end="fall", pitch_stress=False)
    assert rising["prosody"]["intonation_expected"] == "montante"
    assert rising["prosody"]["intonation_heard"] == "montante", rising["prosody"]
    assert rising["prosody"]["intonation_score"] > falling["prosody"]["intonation_score"]


def test_llm_summary_is_french_and_compact():
    r = run("La notte è bella.", "it")
    assert "Note globale" in r["summary_for_llm"]
    assert len(r["summary_for_llm"]) < 1500


# ------------------------------------------------------------ Complétude
def test_word_alignment_omission_repetition_hesitation():
    ref = ["ik", "heb", "een", "goed", "huis"]
    hyp = [AsrWord(t, i * 0.3, i * 0.3 + 0.2, 0.9) for i, t in
           enumerate(["ik", "ik", "heb", "ehm", "een", "huis"])]
    m, extra = align_words(ref, hyp, ("eh", "ehm"))
    assert m[3].hyp_index is None
    kinds = sorted(x.kind for x in extra)
    assert kinds == ["hesitation", "repetition"]


# ------------------------------------------------------------------ Audio
def test_load_wav_bytes():
    from prononcia.audio import load_audio

    sr = 22050
    x = (np.sin(2 * np.pi * 220 * np.arange(sr) / sr) * 10000).astype(np.int16)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes(x.tobytes())
    y = load_audio(buf.getvalue())
    assert abs(len(y) - 16000) < 200


# -------------------------------------------------------------------- API
def test_api(monkeypatch):
    from fastapi.testclient import TestClient

    import prononcia.api as api

    fake = FakeModel()
    _, plan, stressed = make_plan("La notte è bella.", "it")
    fake.next_lp = plan_to_logprobs(plan, fake.vocab)
    wav = plan_to_wav(plan, set(stressed), "fall")
    api._state["assessor"] = PronunciationAssessor(acoustic=fake, use_asr=False)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000)
        w.writeframes((wav / max(1e-6, np.abs(wav).max()) * 20000).astype(np.int16).tobytes())
    monkeypatch.setenv("PRONONCIA_PRELOAD", "0")
    with TestClient(api.app) as c:
        assert c.get("/langues").status_code == 200
        r = c.post("/evaluer", data={"langue": "it", "texte": "La notte è bella."},
                   files={"audio": ("a.wav", buf.getvalue(), "audio/wav")})
        assert r.status_code == 200, r.text
        assert r.json()["scores"]["completeness"] == 100
        p = c.post("/phonetiser", data={"langue": "it", "texte": "notte"})
        assert p.json()["mots"][0]["api"]


def test_calibration_file_is_used(tmp_path):
    import json as _j
    from prononcia.calibration import Calibration

    (tmp_path / "it.json").write_text(_j.dumps({
        "n_clips": 300, "global": {"mu": 8.0, "sd": 3.0},
        "phones": {"tː": {"mu": 2.0, "sd": 1.5, "n": 50}},
        "articulation_rate": [5.5, 7.0], "npvi": 47.0, "pitch_sd": 3.1}), "utf-8")
    c = Calibration.load("it", str(tmp_path))
    assert c.articulation_rate == (5.5, 7.0)
    assert c.phone_score("tː", 2.0) > 90          # comme un natif typique
    assert c.phone_score("a", 2.0) < c.phone_score("tː", 2.0)
    assert c.phone_score("tː", -2.0) < 35         # autre son préféré → erreur


def test_windowed_gop_agrees_with_full_sentence():
    from prononcia.acoustic import map_phone_to_tokens
    from prononcia.ctc import forced_align
    from prononcia.gop import Unit, compute_gop

    fake = FakeModel()
    words, plan, _ = make_plan("La notte è bella.", "it", subs={(1, 2): "t"})
    lp = plan_to_logprobs(plan, fake.vocab)
    units = [Unit(p.ipa, map_phone_to_tokens(p.ipa, fake.vocab)) for w in words for p in w.phones]
    cands = {ipa: map_phone_to_tokens(ipa, fake.vocab) for ipa in ["t", "tː", "e", "ɛ", "ɔ", "o", "l", "a", "n", "b"]}
    flat = [t for u in units for t in u.tokens]
    spans = forced_align(lp, flat, 0)
    full = compute_gop(lp, units, cands, 0)
    win = compute_gop(lp, units, cands, 0, unit_frames=spans)
    assert [g.heard for g in full] == [g.heard for g in win]
    assert all((a.lpr >= 0) == (b.lpr >= 0) for a, b in zip(full, win))


def test_groq_asr_parsing(monkeypatch):
    import httpx
    from prononcia.asr import GroqASR

    captured = {}

    class R:
        def raise_for_status(self): pass
        def json(self):
            return {"text": "Ciao, come stai?", "words": [
                {"word": " Ciao,", "start": 0.1, "end": 0.4},
                {"word": "come", "start": 0.5, "end": 0.7},
                {"word": "stai?", "start": 0.7, "end": 1.0}]}

    def fake_post(url, headers, data, files, timeout):
        captured.update(url=url, data=data, auth=headers["Authorization"])
        assert files["file"][1][:4] == b"RIFF"
        return R()

    monkeypatch.setattr(httpx, "post", fake_post)
    words = GroqASR(api_key="gsk_test").transcribe(np.zeros(16000, dtype=np.float32), "it")
    assert [w.text for w in words] == ["Ciao", "come", "stai"]
    assert captured["data"]["model"] == "whisper-large-v3-turbo"
    assert captured["data"]["language"] == "it"
    assert captured["auth"] == "Bearer gsk_test"


# ------------------------------------------------- Enregistrements abîmés
@pytest.mark.parametrize("data", [b"", b"abc" * 60, b"\x1aE\xdf\xa3" + b"\x00" * 40])
def test_broken_recording_gives_a_clear_message(data):
    from prononcia.audio import AudioIllisible, load_audio

    with pytest.raises(AudioIllisible, match="Refais ta phrase"):
        load_audio(data)


def test_conversation_survives_analysis_failure():
    fake = FakeModel()
    fake.log_probs = lambda wav: (_ for _ in ()).throw(RuntimeError("panne"))
    asr = type("A", (), {"transcribe": lambda s, w, lg: [AsrWord("ciao", 0, .3, 1.0)]})()
    wav = np.random.default_rng(0).normal(size=16000).astype(np.float32) * 0.1
    r = PronunciationAssessor(acoustic=fake, asr=asr).assess(wav, "it")
    assert r["recognized_text"] == "ciao" and r["scores"] is None and r["fallback"]


def test_long_recordings_are_split_on_frame_boundaries():
    from prononcia.acoustic import split_quiet

    wav = np.random.default_rng(0).normal(size=16000 * 55).astype(np.float32)
    parts = split_quiet(wav)
    assert np.array_equal(np.concatenate(parts), wav)
    assert all(len(p) <= 18 * 16000 for p in parts) and all(len(p) % 320 == 0 for p in parts[:-1])


# ------------------------------------------------------------------- Voix
@pytest.mark.parametrize("text,lang,expected", [
    ("Il est 14 h 30.", "fr", "Il est quatorze heures trente."), ("« Ciao » → 2", "it", "Ciao , due"), ("In 1995", "en", "In nineteen ninety-five"),
])
def test_text_is_readable_aloud(text, lang, expected):
    from prononcia.voix import lisible

    assert lisible(text, lang) == expected
