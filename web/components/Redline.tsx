import { diffWords } from "@/lib/diff";

/** Struck-out words are last year's. Underlined words are this year's. */
export function Redline({ before, after, animate = false }: { before: string; after: string; animate?: boolean }) {
  let n = 0;
  return (
    <span className={animate ? "redline animate" : "redline"}>
      {diffWords(before, after).map((p, i) => {
        if (p.kind === "same") return <span key={i}>{p.text} </span>;
        const Tag = p.kind === "gone" ? "del" : "ins";
        return (
          <span key={i}>
            <Tag style={animate ? { animationDelay: `${0.5 + 0.35 * n++}s` } : undefined}>{p.text}</Tag>{" "}
          </span>
        );
      })}
    </span>
  );
}
