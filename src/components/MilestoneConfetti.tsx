"use client";

import React, { useEffect, useState } from "react";
import { useStore } from "@/lib/store";

const MILESTONES = [50, 75, 100] as const;

// ── SSR-safe Confetti wrapper ────────────────────────────────────────────────
// react-confetti uses `window` directly, so we must never import it at the
// module level. This component dynamic-imports it only after mounting on the client.
function ConfettiCanvas({ active }: { active: boolean }) {
  const [ConfettiComponent, setConfetti] = useState<React.ComponentType<{
    width: number;
    height: number;
    recycle: boolean;
    numberOfPieces: number;
    gravity: number;
    colors: string[];
  }> | null>(null);

  const [dims, setDims] = useState({ w: 0, h: 0 });

  useEffect(() => {
    if (!active) return;
    import("react-confetti").then((mod) => {
      setConfetti(() => mod.default);
    });
    const update = () => setDims({ w: window.innerWidth, h: window.innerHeight });
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [active]);

  if (!ConfettiComponent || dims.w === 0) return null;

  return (
    <ConfettiComponent
      width={dims.w}
      height={dims.h}
      recycle={false}
      numberOfPieces={400}
      gravity={0.25}
      colors={["#c0c1ff", "#4fdbc8", "#ffb783", "#fbbf24", "#ffb4ab"]}
    />
  );
}

export function MilestoneConfetti() {
  const { state } = useStore();
  const [celebrated, setCelebrated] = useState<Record<string, number[]>>({});
  const [bursting, setBursting] = useState(false);
  const celebratedRef = React.useRef(celebrated);

  React.useEffect(() => {
    celebratedRef.current = celebrated;
  }, [celebrated]);

  // Detect fresh milestones in a useEffect so we never call setState during render.
  useEffect(() => {
    if (bursting) return; // already bursting; wait for it to clear
    const fresh = state.goals.flatMap((goal) => {
      if (!goal.targetAmount || goal.targetAmount <= 0) return [];
      const percent = (goal.currentAmount / goal.targetAmount) * 100;
      const seen = celebratedRef.current[goal.id] ?? [];
      return MILESTONES.filter((m) => percent >= m && !seen.includes(m)).map(
        (m) => ({ id: goal.id, milestone: m })
      );
    });

    if (fresh.length === 0) return;

    setCelebrated((prev) => {
      const next: Record<string, number[]> = { ...prev };
      for (const f of fresh) {
        const list = next[f.id] ?? [];
        next[f.id] = [...list, f.milestone];
      }
      return next;
    });
    setBursting(true);
  }, [state.goals, bursting]);

  useEffect(() => {
    if (!bursting) return;
    const t = setTimeout(() => setBursting(false), 3500);
    return () => clearTimeout(t);
  }, [bursting]);

  if (!bursting) return null;

  return <ConfettiCanvas active={bursting} />;
}