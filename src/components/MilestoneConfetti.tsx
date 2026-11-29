"use client";

import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { SavingsGoal } from "@/lib/types";
import { useTranslation } from "@/lib/i18n/context";
import { useWords } from "./LedgerForm";

const Confetti = lazy(() => import("react-confetti"));
const levels = [50, 75, 100];

export function MilestoneConfetti({ goals }: { goals: SavingsGoal[] }) {
  const w = useWords();
  const { isRTL: ar } = useTranslation();
  const last = useRef<Map<string, number> | null>(null);
  const [milestone, setMilestone] = useState<{
    name: string;
    level: number;
    animate: boolean;
    width: number;
  } | null>(null);
  useEffect(() => {
    const previous = last.current;
    const next = new Map(
      goals.map((goal) => [
        goal.id,
        goal.targetAmount > 0
          ? (goal.currentAmount * 100) / goal.targetAmount
          : 0,
      ]),
    );
    last.current = next;
    if (!previous) return;
    const goal = goals.find(
      (g) =>
        previous.has(g.id) &&
        levels.some(
          (level) => previous.get(g.id)! < level && next.get(g.id)! >= level,
        ),
    );
    if (!goal) return;
    const level = levels.filter((value) => next.get(goal.id)! >= value).at(-1)!;
    const announce = window.setTimeout(
      () =>
        setMilestone({
          name: goal.title,
          level,
          animate: !window.matchMedia("(prefers-reduced-motion: reduce)")
            .matches,
          width: Math.min(window.innerWidth - 64, 400),
        }),
      0,
    );
    return () => {
      clearTimeout(announce);
    };
  }, [goals]);
  useEffect(() => {
    if (!milestone) return;
    const clear = window.setTimeout(() => setMilestone(null), 4200);
    return () => clearTimeout(clear);
  }, [milestone]);
  if (!milestone) return null;
  return (
    <div className="milestone-notice notice" role="status">
      {milestone.animate && (
        <div aria-hidden="true">
          <Suspense fallback={null}>
            <Confetti
              width={milestone.width}
              height={95}
              numberOfPieces={32}
              recycle={false}
              gravity={0.13}
              colors={["#254B8D", "#90764B", "#588087"]}
            />
          </Suspense>
        </div>
      )}
      <bdi>{milestone.name}</bdi> ·{" "}
      {new Intl.NumberFormat(ar ? "ar-EG" : "en").format(milestone.level)}%{" "}
      {w("saved", "اتحوّش")}
    </div>
  );
}
