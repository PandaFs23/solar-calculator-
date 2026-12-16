import { useEffect, useRef, useState } from "react";

// Restart from the last painted value, not zero, when edits interrupt a tween.
export default function useCountUp(target, duration = 450) {
  const numeric = Number.isFinite(target);
  const [value, setValue] = useState(0);
  const current = useRef(0);
  useEffect(() => {
    if (!Number.isFinite(target)) return;
    const from = current.current;
    const motion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    let frame;
    const start = performance.now();
    function tick(now) {
      const t = motion?.matches || !(duration > 0) || !Number.isFinite(duration)
        ? 1 : Math.min(1, Math.max(0, now - start) / duration);
      current.current = t === 1 ? target : target + (from - target) * (1 - t) ** 3;
      setValue(current.current);
      if (t < 1) frame = requestAnimationFrame(tick);
    }
    if (from !== target) tick(start);
    return () => cancelAnimationFrame(frame);
  }, [target, duration]);
  return numeric ? value : target;
}
