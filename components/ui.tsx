"use client";
import { AnimatePresence, motion, useDragControls } from "motion/react";
import { CircleAlert, LoaderCircle, X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import type { LangCode } from "@/lib/languages";

export const spring = { type: "spring", stiffness: 420, damping: 34 } as const;

/* ---------- Drapeaux dessinés (Windows n'affiche pas les drapeaux emoji) ---------- */
export function Flag({ lang, size = 28 }: { lang: LangCode; size?: number }) {
  const id = useId();
  const v = (a: string, b: string, c: string) => (
    <>
      <rect width="10" height="30" fill={a} />
      <rect x="10" width="10" height="30" fill={b} />
      <rect x="20" width="10" height="30" fill={c} />
    </>
  );
  const h = (a: string, b: string, c: string) => (
    <>
      <rect width="30" height="10" fill={a} />
      <rect y="10" width="30" height="10" fill={b} />
      <rect y="20" width="30" height="10" fill={c} />
    </>
  );
  return (
    <svg className="flag" width={size} height={size} viewBox="0 0 30 30" aria-hidden="true">
      <clipPath id={id}>
        <circle cx="15" cy="15" r="15" />
      </clipPath>
      <g clipPath={`url(#${id})`}>
        {lang === "it" && v("#008C45", "#F4F5F0", "#CD212A")}
        {lang === "fr" && v("#002654", "#FFFFFF", "#CE1126")}
        {lang === "nl" && h("#AE1C28", "#FFFFFF", "#21468B")}
        {lang === "de" && h("#000000", "#DD0000", "#FFCE00")}
        {lang === "en" && (
          <>
            <rect width="30" height="30" fill="#fff" />
            {[0, 2, 4, 6].map((i) => (
              <rect key={i} y={(i * 30) / 7} width="30" height={30 / 7} fill="#B22234" />
            ))}
            <rect width="16" height={(30 / 7) * 4} fill="#3C3B6E" />
            {[3.5, 8, 12.5].flatMap((x) => [4, 8.6, 13.2].map((y) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1" fill="#fff" />))}
          </>
        )}
      </g>
      <circle cx="15" cy="15" r="14.6" fill="none" stroke="rgba(0,0,0,.12)" strokeWidth=".8" />
    </svg>
  );
}

/* ---------- Contrôle segmenté ---------- */
export function Segmented<T extends string>({ value, options, onChange, label }: {
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (v: T) => void;
  label: string;
}) {
  const id = useId();
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}>
          {value === o.value && <motion.span layoutId={id} className="seg-thumb" transition={spring} />}
          <span className="seg-label">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

/* ---------- Interrupteur ---------- */
export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} className="switch" onClick={() => onChange(!checked)}>
      <motion.span className="switch-knob" animate={{ x: checked ? 20 : 0 }} transition={spring} initial={false} />
    </button>
  );
}

/* ---------- Feuille qui monte du bas (se ferme en la tirant vers le bas) ---------- */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const drag = useDragControls();
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const back = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") close.current();
      if (e.key !== "Tab" || !box.current) return;
      const f = box.current.querySelectorAll<HTMLElement>("button:not(:disabled),input,textarea");
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === box.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      back?.focus();
    };
  }, [open]);

  return (
    <AnimatePresence>
      {open && (
        <div className="sheet-root" data-sheet>
          <motion.div className="sheet-dim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div
            ref={box} tabIndex={-1} className="sheet" role="dialog" aria-modal="true" aria-label={title}
            initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }}
            transition={{ type: "spring", stiffness: 380, damping: 38 }}
            drag="y" dragControls={drag} dragListener={false} dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: 0.7 }}
            onDragEnd={(_, i) => {
              if (i.offset.y > 110 || i.velocity.y > 600) onClose();
            }}
          >
            <div className="sheet-head" onPointerDown={(e) => drag.start(e)}>
              <span className="grabber" />
              <h2>{title}</h2>
              <button type="button" className="icon-btn" onClick={onClose} onPointerDown={(e) => e.stopPropagation()} aria-label="Fermer">
                <X size={18} />
              </button>
            </div>
            <div className="sheet-body">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <AnimatePresence initial={false}>
      {children ? (
        <motion.div className="error-note" role="alert" initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}>
          <CircleAlert size={18} />
          <span>{children}</span>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

export function Busy({ children }: { children: ReactNode }) {
  return (
    <div className="busy" role="status">
      <LoaderCircle size={18} className="spin" />
      {children}
    </div>
  );
}

/** Écran de départ d'un mode. */
export function Intro({ icon, title, text, action, busy, onStart, error }: {
  icon: ReactNode; title: string; text: string; action: string; busy: string | null; onStart: () => void; error: string | null;
}) {
  return (
    <div className="intro">
      <motion.div className="intro-icon" initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={spring}>
        {icon}
      </motion.div>
      <h2>{title}</h2>
      <p>{text}</p>
      <motion.button type="button" className="btn primary" whileTap={{ scale: 0.96 }} onClick={onStart} disabled={!!busy}>
        {busy ? <LoaderCircle size={18} className="spin" /> : null}
        {busy ?? action}
      </motion.button>
      <ErrorNote>{error}</ErrorNote>
    </div>
  );
}
