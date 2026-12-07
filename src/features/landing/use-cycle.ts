import { useEffect, useState } from "react";

/**
 * Counts 0, 1, 2, ... length - 1 and round again, one step every `ms`, until
 * the reader picks a value or leaves. Someone who asked for less motion gets
 * a value that only moves when they pick it.
 */
export function useCycle(length: number, ms: number): [number, (picked: number) => void] {
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState(false);
  useEffect(() => {
    if (picked || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => setIndex((i) => (i + 1) % length), ms);
    return () => window.clearInterval(timer);
  }, [length, ms, picked]);
  return [
    index,
    (next) => {
      setPicked(true);
      setIndex(next);
    },
  ];
}
