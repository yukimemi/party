import { type CSSProperties, useEffect, useState } from "react";

/** Burns down to the time limit. Give it a fresh `key` for every new limit. */
export function Fuse({ ms, urgentMs = 10_000 }: { ms: number; urgentMs?: number }) {
  const [length] = useState(Math.max(0, ms));
  const [urgent, setUrgent] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setUrgent(true), Math.max(0, length - urgentMs));
    return () => clearTimeout(timer);
  }, [length, urgentMs]);
  return <div className="fuse" data-urgent={urgent} style={{ "--ms": `${length}ms` } as CSSProperties} />;
}
