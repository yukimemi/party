import { type CSSProperties, useEffect, useState } from "react";

/** Burns down to the time limit. Give it a fresh `key` for every new limit. */
export function Fuse({ ms }: { ms: number }) {
  const [length] = useState(Math.max(0, ms));
  const [urgent, setUrgent] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setUrgent(true), Math.max(0, length - 10_000));
    return () => clearTimeout(timer);
  }, [length]);
  return <div className="fuse" data-urgent={urgent} style={{ "--ms": `${length}ms` } as CSSProperties} />;
}
