/** Prononciation figurée : la syllabe accentuée (en MAJUSCULES) ressort en rouge. */
export default function Pron({ text }: { text: string }) {
  const parts = text.match(/[\p{L}'’]+|[^\p{L}'’]+/gu) ?? [text];
  return (
    <p className="pron">
      {parts.map((p, i) => {
        const letters = /\p{L}/u.test(p);
        const stressed = letters && p === p.toUpperCase() && p !== p.toLowerCase();
        return stressed ? (
          <b key={i} className="stress">
            {p.toLowerCase()}
          </b>
        ) : (
          <span key={i}>{p}</span>
        );
      })}
    </p>
  );
}
