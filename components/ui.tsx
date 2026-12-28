export const primary =
  "inline-block cursor-pointer bg-mended px-6 py-3.5 font-semibold text-paper hover:bg-ink disabled:cursor-not-allowed disabled:opacity-60";
export const secondary = "inline-block cursor-pointer border border-ink px-5 py-3 font-semibold hover:bg-ink hover:text-paper disabled:opacity-60";
export const link = "cursor-pointer underline underline-offset-4 hover:text-mended";

export function Problem({ children }: { children: React.ReactNode }) {
  return <p role="alert" className="mt-6 max-w-prose border-l-4 border-alarm bg-paper px-4 py-3">{children}</p>;
}

export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
export const both = (contacts: number, accounts: number) =>
  [contacts && count(contacts, "contact"), accounts && count(accounts, "account")].filter(Boolean).join(" and ");
export const pounds = (n: number) => `£${n.toLocaleString("en-GB")}`;
export const clock = (at: number) => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

export function duration(ms: number) {
  if (ms < 1000) return "under 1s";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}m ${s % 60}s` : `${Math.floor(m / 60)}h ${m % 60}m`;
}
