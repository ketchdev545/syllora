"use client";
import { Check, Drama, Flame, Meh, Smile, Volume2 } from "lucide-react";
import { useEffect, useState } from "react";
import { LANGS, LEVELS, SEVERITIES, teacherName, type LangCode, type Settings, type Severity } from "@/lib/languages";
import { describeVoice, speak, type VoiceInfo } from "@/lib/tts";
import { Flag, Segmented, Sheet, Switch } from "./ui";

const ICONS: Record<Severity, typeof Smile> = { doux: Smile, normal: Meh, impitoyable: Flame, moqueur: Drama };
const HELLO: Record<LangCode, string> = {
  it: "Ciao! Cominciamo la lezione?", nl: "Hallo! Zullen we beginnen?", en: "Hi! Shall we start the lesson?",
  de: "Hallo! Fangen wir an?", fr: "Bonjour ! On commence la leçon ?",
};
interface Props {
  open: boolean;
  onClose: () => void;
  settings: Settings;
  update: (p: Partial<Settings>) => void;
}

export function LanguageSheet({ open, onClose, settings, update }: Props) {
  return (
    <Sheet open={open} onClose={onClose} title="J'apprends">
      <div className="group">
        {(Object.keys(LANGS) as LangCode[]).map((c) => (
          <button type="button" key={c} className="cell" aria-pressed={settings.lang === c} onClick={() => { update({ lang: c }); onClose(); }}>
            <Flag lang={c} />
            <span className="cell-text">{LANGS[c].name}<small>avec {LANGS[c].teacher[settings.voice]}</small></span>
            {settings.lang === c && <Check size={20} className="tinted" />}
          </button>
        ))}
      </div>
    </Sheet>
  );
}

export function SettingsSheet({ open, onClose, settings, update }: Props) {
  const L = LANGS[settings.lang];
  const [voice, setVoice] = useState<VoiceInfo | null | undefined>(undefined);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    void describeVoice(L.tts, settings.voice).then((v) => {
      if (alive) setVoice(v);
    });
    return () => {
      alive = false;
    };
  }, [open, L.tts, settings.voice]);

  const sex = settings.voice === "homme" ? "d'homme" : "de femme";
  return (
    <Sheet open={open} onClose={onClose} title="Réglages">
      <h3>Voix du prof</h3>
      <div className="group">
        <div className="cell col">
          <Segmented label="Voix du prof" value={settings.voice} onChange={(v) => update({ voice: v })} options={[{ value: "femme", label: "Femme" }, { value: "homme", label: "Homme" }]} />
        </div>
        <button type="button" className="cell" onClick={() => void speak(HELLO[settings.lang], L.tts, settings.voice)}>
          <Volume2 size={20} className="tinted" />
          <span className="cell-text">Écouter {teacherName(settings)}{voice && <small>{voice.name}</small>}</span>
        </button>
      </div>
      {voice === null && <p className="footnote">Aucune voix en {L.name.toLowerCase()} dans ce navigateur. Ouvre l&apos;appli dans Microsoft Edge, il en fournit gratuitement.</p>}
      {voice && !voice.exact && <p className="footnote">Ce navigateur n&apos;a pas de voix {sex} en {L.name.toLowerCase()} : j&apos;adapte la hauteur d&apos;une autre. Microsoft Edge a de vraies voix des deux genres.</p>}

      <h3>Caractère</h3>
      <div className="group">
        {SEVERITIES.map((s) => {
          const Icon = ICONS[s.code];
          return (
            <button type="button" key={s.code} className="cell" aria-pressed={settings.severity === s.code} onClick={() => update({ severity: s.code })}>
              <Icon size={22} className="tinted" />
              <span className="cell-text">{s.label}<small>{s.hint}</small></span>
              {settings.severity === s.code && <Check size={20} className="tinted" />}
            </button>
          );
        })}
      </div>

      <h3>Ton niveau</h3>
      <div className="group">
        <div className="cell col">
          <Segmented label="Niveau" value={settings.level} onChange={(v) => update({ level: v })} options={LEVELS.map((l) => ({ value: l.code, label: l.code }))} />
          <small className="muted">{LEVELS.find((l) => l.code === settings.level)?.label.split(", ")[1]}</small>
        </div>
      </div>

      <h3>À voix haute</h3>
      <div className="group">
        <div className="cell">
          <span className="cell-text">Lire les réponses</span>
          <Switch label="Lire les réponses" checked={settings.speakReplies} onChange={(v) => update({ speakReplies: v })} />
        </div>
        <div className="cell">
          <span className="cell-text">Expliquer mes erreurs en français<small>Lu avant la suite de la conversation</small></span>
          <Switch label="Expliquer mes erreurs en français" checked={settings.explainAloud} onChange={(v) => update({ explainAloud: v })} />
        </div>
      </div>
    </Sheet>
  );
}
