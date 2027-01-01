import { useEffect, useState } from "react";

const PEEK_MS = 8000;

/** A secret that covers itself up again, since everybody sits close by. */
export function usePeek() {
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => setOpen(false), PEEK_MS);
    return () => clearTimeout(timer);
  }, [open]);
  const toggle = () => {
    setOpen(!open);
    setSeen(true);
  };
  return { open, seen, toggle };
}

export type Peek = ReturnType<typeof usePeek>;
