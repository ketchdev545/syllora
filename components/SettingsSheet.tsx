"use client";
import { Check, Drama, Flame, Meh, Smile, Volume2 } from "lucide-react";
import { LANGS, LEVELS, SEVERITIES, VOICES, teacherName, type LangCode, type Settings, type Severity } from "@/lib/languages";
import { speak } from "@/lib/tts";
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
  voiceReady?: boolean;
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

export function SettingsSheet({ open, onClose, settings, update, voiceReady }: Props) {
  const chosen = settings.voiceIds[settings.voice];
  const pick = (id: string) => {
    const next = { ...settings, voiceIds: { ...settings.voiceIds, [settings.voice]: id } };
    update({ voiceIds: next.voiceIds });
    void speak(HELLO[settings.lang], settings.lang, next);
  };
  return (
    <Sheet open={open} onClose={onClose} title="Réglages">
      <h3>Voix du prof</h3>
      <div className="group">
        <div className="cell col">
          <Segmented label="Voix du prof" value={settings.voice} onChange={(v) => update({ voice: v })} options={[{ value: "femme", label: "Femme" }, { value: "homme", label: "Homme" }]} />
        </div>
        {VOICES.filter((v) => v.gender === settings.voice).map((v) => (
          <button type="button" key={v.id} className="cell" aria-pressed={chosen === v.id} onClick={() => pick(v.id)}>
            <Volume2 size={20} className="tinted" />
            <span className="cell-text">{v.label}</span>
            {chosen === v.id && <Check size={20} className="tinted" />}
          </button>
        ))}
      </div>
      <p className="footnote">
        {voiceReady === false
          ? "Les voix naturelles ne sont pas prêtes : c'est la voix du navigateur qui parle. Relance npm run setup si ça dure."
          : `Touche une voix pour entendre ${teacherName(settings)}.`}
      </p>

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

      <h3>Pendant la leçon</h3>
      <div className="group">
        <div className="cell">
          <span className="cell-text">Lire les réponses</span>
          <Switch label="Lire les réponses" checked={settings.speakReplies} onChange={(v) => update({ speakReplies: v })} />
        </div>
        <div className="cell">
          <span className="cell-text">Expliquer mes erreurs en français<small>Lu avant la suite de la conversation</small></span>
          <Switch label="Expliquer mes erreurs en français" checked={settings.explainAloud} onChange={(v) => update({ explainAloud: v })} />
        </div>
        <div className="cell">
          <span className="cell-text">Me faire répéter après une erreur<small>Tu redis la phrase corrigée avant de continuer</small></span>
          <Switch label="Me faire répéter après une erreur" checked={settings.repeatAfterError} onChange={(v) => update({ repeatAfterError: v })} />
        </div>
      </div>
    </Sheet>
  );
}
