"""Orchestrateur : audio + texte attendu → évaluation complète, au format
inspiré d'Azure Pronunciation Assessment (précision, fluidité, complétude,
prosodie, détail par mot et par phonème), avec des conseils en français."""
from __future__ import annotations

import logging
import threading
import time
from dataclasses import asdict
from typing import Optional, Union

import numpy as np

from .acoustic import AcousticModel, map_phone_to_tokens
from .asr import AsrWord, align_words, norm
from .audio import Interval, detect_silences, load_audio, prepare
from .calibration import Calibration
from .ctc import forced_align
from .fluency import FluencyResult, WordTiming, analyze_fluency
from .g2p import Word, phonemize_text
from .gop import Unit, compute_gop, detect_insertions
from .languages import LANGUAGES, LanguageProfile, get_language
from .prosody import (PitchTrack, ProsodyResult, VowelMeasure, analyze_stress, classify_final_contour,
                      combine, contour_score, expected_contour, final_lengthening, measure_vowels, npvi)

log = logging.getLogger(__name__)

ERROR_LABELS = {
    "None": "Aucune",
    "Mispronunciation": "Mauvaise prononciation",
    "Omission": "Mot omis",
    "Insertion": "Mot ajouté",
    "Repetition": "Répétition",
    "Hesitation": "Hésitation",
    "UnexpectedBreak": "Pause inattendue",
    "MissingBreak": "Pause manquante",
    "MisplacedStress": "Accent tonique mal placé",
    "Monotone": "Intonation monotone",
}
FILLER_VOWELS = {"ə", "ɜ", "ɜː", "œ", "ø", "ɛ", "ʌ", "ɐ", "m", "əː", "ɚ"}


def level(score: float, has_errors: bool = False) -> str:
    if score >= 95 and not has_errors:
        return "Natif"
    if score >= 85:
        return "Très bon"
    if score >= 70:
        return "Correct"
    if score >= 50:
        return "À travailler"
    return "Difficile à comprendre"


class PronunciationAssessor:
    """Charge les modèles une seule fois. Thread-safe (un verrou protège
    l'inférence)."""

    def __init__(self, acoustic: Optional[AcousticModel] = None, asr=None, use_asr: bool = True,
                 calibration_dir: Optional[str] = None, threads: Optional[int] = None,
                 quantize: bool = False):
        if acoustic is None:
            from .acoustic import Wav2Vec2PhonemeModel
            acoustic = Wav2Vec2PhonemeModel(threads=threads, quantize=quantize)
        self.acoustic = acoustic
        self.id2tok = {i: t for t, i in acoustic.vocab.items()}
        if asr is None and use_asr:
            try:
                from .asr import make_asr
                asr = make_asr(threads=threads or 0)
            except Exception as e:
                log.warning("Transcription indisponible (%s) : complétude estimée sans transcription.", e)
                asr = None
        self.asr = asr
        self.calibration_dir = calibration_dir
        self._calib: dict[str, Calibration] = {}
        self._lock = threading.Lock()

    # ------------------------------------------------------------------ utils
    def calibration(self, lang: str) -> Calibration:
        if lang not in self._calib:
            self._calib[lang] = Calibration.load(lang, self.calibration_dir)
        return self._calib[lang]

    def _candidates(self, profile: LanguageProfile, words: list[Word]) -> dict[str, list[int]]:
        cands: dict[str, list[int]] = {}
        seen: set[tuple[int, ...]] = set()
        # sons de la langue cible + sons des 4 autres langues : un apprenant
        # remplace souvent un son par celui de sa langue maternelle (ex. le
        # « r » de gorge français en italien), il faut pouvoir le nommer.
        pool = list(profile.inventory)
        for other in LANGUAGES.values():
            pool += other.inventory
        pool += [p.ipa for w in words for p in w.phones]
        for ipa in pool:
            toks = map_phone_to_tokens(ipa, self.acoustic.vocab)
            if toks and tuple(toks) not in seen:
                seen.add(tuple(toks))
                cands[ipa] = toks
        return cands

    # ----------------------------------------------------------------- public
    def assess(self, audio: Union[str, bytes, np.ndarray], lang: str,
               reference_text: Optional[str] = None, return_raw: bool = False) -> dict:
        t0 = time.perf_counter()
        profile = get_language(lang)
        calib = self.calibration(profile.code)
        wav = prepare(load_audio(audio))
        if len(wav) < 0.3 * 16000:
            raise ValueError("Enregistrement trop court. Dis ta phrase en entier.")
        if float(np.sqrt(np.mean(wav ** 2))) < 1e-4:
            raise ValueError("Le micro n'a capté aucun son. Vérifie qu'il n'est pas coupé et que c'est le bon micro.")

        with self._lock:
            asr_words: list[AsrWord] = []
            asr_down = False
            if self.asr is not None:
                try:
                    asr_words = self.asr.transcribe(wav, profile.whisper_code)
                except Exception as e:  # réseau coupé, quota… : on continue sans
                    log.warning("Transcription échouée : %s", e)
                    asr_down = True
            t_asr = time.perf_counter()
            scripted = bool(reference_text and reference_text.strip())
            if not scripted:
                if not asr_words:
                    if asr_down:
                        raise ValueError("Groq n'a pas pu transcrire ta voix (connexion ou quota). Réessaie dans un instant.")
                    raise ValueError("Rien d'audible. Recommence plus près du micro.")
                reference_text = " ".join(w.text for w in asr_words)
        if not scripted:
            # conversation : la transcription suffit pour répondre, une panne
            # de l'analyse des sons ne doit jamais bloquer l'élève
            try:
                return self._analyse(wav, profile, calib, asr_words, reference_text, False, return_raw, t0, t_asr)
            except Exception as e:
                log.warning("Analyse des sons impossible (%s: %s), transcription seule.", type(e).__name__, e)
                return {"language": profile.code, "language_name": profile.name, "fallback": True,
                        "reference_text": None, "scripted": False, "recognized_text": reference_text,
                        "scores": None, "words": []}
        return self._analyse(wav, profile, calib, asr_words, reference_text, True, return_raw, t0, t_asr)

    def _analyse(self, wav, profile, calib, asr_words, reference_text, scripted, return_raw, t0, t_asr) -> dict:
        with self._lock:
            words = phonemize_text(reference_text, profile.espeak_voice)
            if not words:
                raise ValueError("Le texte de référence ne contient aucun mot.")
            lp = self.acoustic.log_probs(wav)
        t_ac = time.perf_counter()

        fd = self.acoustic.frame_duration
        blank = self.acoustic.blank

        # --- unités phonétiques ------------------------------------------
        units: list[Unit] = []
        unit_meta: list[tuple[int, int]] = []        # (mot, index du phonème dans le mot)
        for w in words:
            for k, p in enumerate(w.phones):
                toks = map_phone_to_tokens(p.ipa, self.acoustic.vocab)
                if toks:
                    units.append(Unit(p.ipa, toks))
                    unit_meta.append((w.index, k))
                else:
                    log.warning("Phonème %s absent du vocabulaire du modèle, ignoré.", p.ipa)
        n_tokens = sum(len(u.tokens) for u in units)
        if n_tokens * 1.2 > lp.shape[0]:
            raise ValueError("Je n'ai entendu qu'un bout de la phrase. Relis-la en entier.")

        cands = self._candidates(profile, words)
        flat = [t for u in units for t in u.tokens]
        spans_tok = forced_align(lp, flat, blank)
        unit_frames = []
        i = 0
        for u in units:
            unit_frames.append((spans_tok[i][0], spans_tok[i + len(u.tokens) - 1][1]))
            i += len(u.tokens)
        unit_spans = [(a * fd, b * fd) for a, b in unit_frames]
        gops = compute_gop(lp, units, cands, blank, unit_frames=unit_frames)
        insertions = detect_insertions(lp, units, self.id2tok, blank)
        silences, region = detect_silences(wav)
        t_gop = time.perf_counter()

        # rogne les fins de segments qui « mangent » un silence
        def trim(a: float, b: float) -> tuple[float, float]:
            for s in silences:
                if a < s.start < b:
                    return a, s.start
            return a, b
        unit_spans = [trim(a, b) for a, b in unit_spans]

        # --- notes par phonème -------------------------------------------
        phone_rows: dict[int, list[dict]] = {w.index: [] for w in words}
        raw_lpr: list[tuple[str, float]] = []
        for u, g, (wi, k), (a, b) in zip(units, gops, unit_meta, unit_spans):
            score = calib.phone_score(u.ipa, g.lpr)
            raw_lpr.append((u.ipa, g.lpr))
            heard = None if g.heard_is_deletion else g.heard
            advice = None
            if score < 60:
                if heard == u.ipa:
                    advice = f"/{u.ipa}/ approximatif : articule-le plus nettement."
                else:
                    advice = profile.advice(u.ipa, heard)
            phone_rows[wi].append({
                "expected": u.ipa, "heard": heard if heard is not None else "∅",
                "score": round(score, 1), "start": round(a, 3), "end": round(b, 3),
                "lpr": round(g.lpr, 2), "advice": advice,
            })

        # --- complétude (mots omis / ajoutés) -----------------------------
        ref_texts = [w.text for w in words]
        matches, extras = ([], [])
        if self.asr is not None and scripted:
            matches, extras = align_words(ref_texts, asr_words, profile.fillers)
        word_out = []
        word_timings: list[WordTiming] = []
        for w in words:
            rows = phone_rows[w.index]
            scores = [r["score"] for r in rows]
            acc = 0.7 * float(np.mean(scores)) + 0.3 * float(np.min(scores)) if scores else 0.0
            dels = sum(1 for r in rows if r["heard"] == "∅" and r["lpr"] < 0)
            omitted = False
            if matches:
                if matches[w.index].hyp_index is None and acc < 60:
                    omitted = True
            elif rows and (dels / len(rows) >= 0.6 or np.mean(scores) < 15):
                omitted = True
            etype = "Omission" if omitted else ("Mispronunciation" if acc < 60 else "None")
            start = min((r["start"] for r in rows), default=0.0)
            end = max((r["end"] for r in rows), default=0.0)
            n_syl = max(1, sum(1 for p in w.phones if p.vowel)) if w.phones else 0
            word_timings.append(WordTiming(w.index, w.text, start, end, w.punct_after, n_syl, omitted))
            word_out.append({
                "word": w.text, "index": w.index, "start": round(start, 3), "end": round(end, 3),
                "expected_ipa": w.ipa, "accuracy": round(acc, 1),
                "error_type": etype, "error_label": ERROR_LABELS[etype],
                "phonemes": rows, "stress": None,
            })

        # hésitations : « euh » vus par le modèle de phonèmes + par Whisper
        filler_times = []
        for ins in insertions:
            dur = (ins.end_frame - ins.start_frame) * fd
            if ins.ipa in FILLER_VOWELS and dur >= 0.15:
                filler_times.append(ins.start_frame * fd)
        hes = len(filler_times)
        for x in extras:
            if x.kind == "hesitation" and not any(abs(x.start - t) < 0.4 for t in filler_times):
                hes += 1
        reps = sum(1 for x in extras if x.kind == "repetition")

        # --- fluidité ----------------------------------------------------
        native_rate = calib.articulation_rate or profile.articulation_rate
        flu: FluencyResult = analyze_fluency(word_timings, silences, region, native_rate, hes, reps)
        for p in flu.pauses:
            if p.kind in ("inattendue", "longue") and p.after_word + 1 < len(word_out):
                wo = word_out[p.after_word + 1]
                if wo["error_type"] == "None":
                    wo["error_type"], wo["error_label"] = "UnexpectedBreak", ERROR_LABELS["UnexpectedBreak"]
        for k in flu.missing_breaks:
            wo = word_out[k]
            if wo["error_type"] == "None":
                wo["error_type"], wo["error_label"] = "MissingBreak", ERROR_LABELS["MissingBreak"]

        # --- prosodie ------------------------------------------------------
        pros = self._prosody(wav, words, unit_meta, unit_spans, word_timings, flu, region,
                             profile, calib, reference_text)
        for s in pros.stress:
            wo = word_out[s.word_index]
            wo["stress"] = {"score": round(s.score, 1), "expected_syllable": s.expected_syllable,
                            "heard_syllable": s.heard_syllable}
            if s.score < 50 and wo["error_type"] in ("None",):
                wo["error_type"], wo["error_label"] = "MisplacedStress", ERROR_LABELS["MisplacedStress"]

        # --- notes globales -------------------------------------------------
        spoken = [wo for wo in word_out if wo["error_type"] != "Omission"]
        # moyenne des mots (et non des phonèmes) : un mot raté pèse autant
        # qu'un mot réussi, comme pour l'oreille d'un natif
        accuracy = float(np.mean([wo["accuracy"] for wo in spoken])) if spoken else 0.0
        completeness = None
        if scripted:
            completeness = 100.0 * len(spoken) / len(word_out)
        parts = {"acc": (accuracy, 0.4), "flu": (flu.score, 0.2), "comp": (completeness, 0.2),
                 "pros": (pros.score, 0.2)}
        overall = combine(parts) or 0.0
        if completeness is not None:
            overall = min(overall, 0.5 * overall + 0.5 * completeness)

        extra_out = [{"text": x.text, "after_word": x.after_ref, "kind": x.kind,
                      "error_label": ERROR_LABELS["Repetition" if x.kind == "repetition"
                                                  else "Hesitation" if x.kind == "hesitation" else "Insertion"]}
                     for x in extras]

        result = {
            "language": profile.code,
            "language_name": profile.name,
            "reference_text": reference_text,
            "scripted": scripted,
            "recognized_text": " ".join(w.text for w in asr_words) if asr_words else None,
            "scores": {
                "pronunciation": round(overall, 1),
                "accuracy": round(accuracy, 1),
                "fluency": round(flu.score, 1),
                "completeness": round(completeness, 1) if completeness is not None else None,
                "prosody": round(pros.score, 1) if pros.score is not None else None,
            },
            "level": level(overall, any(wo["error_type"] in ("Mispronunciation", "Omission") for wo in word_out)),
            "words": word_out,
            "extra_words": extra_out,
            "fluency": _fluency_dict(flu, native_rate),
            "prosody": _prosody_dict(pros),
            "calibration": calib.source,
            "timings_ms": {"asr": round((t_asr - t0) * 1000), "acoustic": round((t_ac - t_asr) * 1000),
                           "analysis": round((time.perf_counter() - t_ac) * 1000)},
        }
        result["feedback"] = build_feedback(result, profile)
        result["summary_for_llm"] = build_llm_summary(result)
        if return_raw:
            result["raw"] = {"lpr": raw_lpr, "articulation_rate": flu.articulation_rate,
                             "npvi": pros.npvi, "pitch_sd": pros.pitch_sd_semitones}
        return result

    # ----------------------------------------------------------------------
    def _prosody(self, wav, words, unit_meta, unit_spans, word_timings, flu, region,
                 profile: LanguageProfile, calib: Calibration, text: str) -> ProsodyResult:
        track = PitchTrack.from_wav(wav)
        omitted = {wt.index for wt in word_timings if wt.omitted}
        vowels: list[VowelMeasure] = []
        for (wi, k), (a, b) in zip(unit_meta, unit_spans):
            p = words[wi].phones[k]
            if p.vowel and wi not in omitted:
                vowels.append(VowelMeasure(wi, p.ipa, p.stressed, a, b))
        measure_vowels(vowels, track)
        res = ProsodyResult(score=None)

        last_word = max((wt.index for wt in word_timings if not wt.omitted), default=0)
        if profile.lexical_stress:
            res.stress = analyze_stress(vowels, last_word)
            if res.stress:
                res.stress_score = float(np.mean([s.score for s in res.stress]))
        else:
            ends = {w.index for w in words if w.punct_after} | {last_word}
            res.final_lengthening_score = final_lengthening(vowels, ends)

        exp = expected_contour(text, [w.text for w in words], profile.wh_words, profile.wh_question_falls)
        heard = classify_final_contour(track, region.end)
        res.intonation_expected, res.intonation_heard = exp, heard
        res.intonation_score = contour_score(exp, heard)

        voiced = track.st[np.isfinite(track.st)]
        if voiced.size >= 20:
            sd = float(np.std(voiced))
            native_sd = calib.pitch_sd or profile.pitch_sd_native
            res.pitch_sd_semitones = sd
            res.range_score = float(np.clip((sd - 0.8) / (0.85 * native_sd - 0.8), 0, 1) * 100)
            res.monotone = sd < 1.2

        # rythme : durées vocaliques consécutives sans pause entre elles
        pause_after = {p.after_word for p in flu.pauses}
        seq, groups = [], []
        for v in vowels:
            seq.append(v.duration)
            if v.word_index in pause_after and v is [x for x in vowels if x.word_index == v.word_index][-1]:
                groups.append(seq)
                seq = []
        groups.append(seq)
        vals = [npvi(g) for g in groups if len(g) >= 6]
        vals = [v for v in vals if v is not None]
        if vals:
            res.npvi = float(np.mean(vals))
            target = calib.npvi or profile.npvi_vowel
            res.rhythm_score = float(np.clip(100 - 3.0 * max(0.0, abs(res.npvi - target) - 6), 0, 100))

        unexpected = sum(1 for p in flu.pauses if p.kind != "attendue")
        res.break_score = float(np.clip(100 - 20 * len(flu.missing_breaks) - 10 * unexpected, 0, 100))

        stress_part = res.stress_score if profile.lexical_stress else res.final_lengthening_score
        res.score = combine({
            "stress": (stress_part, 0.35), "inton": (res.intonation_score, 0.25),
            "range": (res.range_score, 0.15), "rhythm": (res.rhythm_score, 0.10),
            "breaks": (res.break_score, 0.15),
        })
        return res


def _r(x, n=2):
    if isinstance(x, (bool, np.bool_)):
        return bool(x)
    return round(float(x), n) if isinstance(x, (int, float, np.floating)) else x


def _fluency_dict(f: FluencyResult, native_rate) -> dict:
    return {
        "score": _r(f.score, 1),
        "articulation_rate": _r(f.articulation_rate), "speech_rate": _r(f.speech_rate),
        "native_articulation_rate": list(native_rate), "rate_verdict": f.rate_verdict,
        "phonation_ratio": _r(f.phonation_ratio), "mean_length_of_run": _r(f.mean_length_of_run),
        "pauses": [{"after_word": p.after_word, "start": _r(p.start, 3), "end": _r(p.end, 3),
                    "duration": _r(p.duration, 3), "kind": p.kind} for p in f.pauses],
        "missing_breaks_after_words": f.missing_breaks,
        "hesitations": f.hesitations, "repetitions": f.repetitions,
    }


def _prosody_dict(p: ProsodyResult) -> dict:
    d = asdict(p)
    d.pop("stress", None)
    return {k: _r(v) for k, v in d.items()}


def build_feedback(r: dict, profile: LanguageProfile) -> list[str]:
    tips: list[tuple[float, str]] = []
    for w in r["words"]:
        if w["error_type"] == "Omission":
            tips.append((0, f"Tu as sauté le mot « {w['word']} »."))
            continue
        for ph in w["phonemes"]:
            if ph["advice"]:
                tips.append((ph["score"], f"« {w['word']} » — {ph['advice']}"))
        st = w.get("stress")
        if st and st["score"] < 50:
            tips.append((st["score"], f"« {w['word']} » : l'accent tonique tombe sur la "
                                      f"{_ordinal(st['expected_syllable'])} syllabe, pas sur la "
                                      f"{_ordinal(st['heard_syllable'])}."))
    f = r["fluency"]
    if f["rate_verdict"] in ("trop lent", "un peu lent"):
        tips.append((40, f"Débit {f['rate_verdict']} : {f['articulation_rate']} syllabes/s, "
                         f"un natif est entre {f['native_articulation_rate'][0]} et {f['native_articulation_rate'][1]}."))
    bad = [p for p in f["pauses"] if p["kind"] != "attendue"]
    if bad:
        tips.append((35, f"{len(bad)} pause(s) au milieu d'un groupe de mots : enchaîne sans couper."))
    if f["hesitations"]:
        tips.append((38, f"{f['hesitations']} hésitation(s) (« euh ») : prépare la phrase dans ta tête avant de parler."))
    p = r["prosody"]
    if p.get("monotone"):
        tips.append((30, "Intonation monotone : fais monter et descendre la voix, comme un natif."))
    if p.get("intonation_score") is not None and p["intonation_score"] < 60:
        tips.append((45, f"Fin de phrase {p['intonation_heard']} alors qu'on attend une intonation {p['intonation_expected']}."))
    tips.sort(key=lambda x: x[0])
    seen, out = set(), []
    for _, t in tips:
        if t not in seen:
            seen.add(t)
            out.append(t)
    return out[:6]


def _ordinal(n: int) -> str:
    return "1re" if n == 1 else f"{n}e"


def build_llm_summary(r: dict) -> str:
    """Résumé compact pour le « prof » IA : il s'en sert pour corriger,
    piquer et relancer, sans avoir à lire tout le JSON."""
    s = r["scores"]
    lines = [
        f"Langue : {r['language_name']}. Texte attendu : « {r['reference_text']} ».",
        f"Note globale {s['pronunciation']}/100 ({r['level']}) — précision {s['accuracy']}, "
        f"fluidité {s['fluency']}, complétude {s['completeness']}, prosodie {s['prosody']}.",
    ]
    if r.get("recognized_text"):
        lines.append(f"Transcription : « {r['recognized_text']} ».")
    worst = sorted((w for w in r["words"] if w["error_type"] != "None"), key=lambda w: w["accuracy"])[:5]
    for w in worst:
        bad = [f"/{p['expected']}/→/{p['heard']}/" for p in w["phonemes"] if p["score"] < 60]
        lines.append(f"- « {w['word']} » : {w['error_label']} (précision {w['accuracy']})"
                     + (f", sons ratés {', '.join(bad)}" if bad else ""))
    if r["feedback"]:
        lines.append("Conseils prioritaires : " + " | ".join(r["feedback"][:3]))
    return "\n".join(lines)
