export const isWiped = (v: string | null) => v === null || v === "REDACTED";

// A value in Salesforce now. While it is wiped, a bar covers yesterday's value
// and a screen reader hears "wiped" instead.
export function Value({ now, before, delay = 0 }: { now: string | null; before: string | null; delay?: number }) {
  const wiped = isWiped(now);
  return (
    <span className="value" data-wiped={wiped} style={{ "--delay": `${delay}ms` } as React.CSSProperties}>
      {wiped ? (
        <>
          <span className="sr-only">wiped</span>
          <span aria-hidden="true" className="select-none">{before}</span>
        </>
      ) : now}
    </span>
  );
}
