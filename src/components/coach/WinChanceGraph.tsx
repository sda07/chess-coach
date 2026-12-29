import { useComputedColorScheme } from "@mantine/core";
import { getWinChance } from "@/utils/score";
import { GRADE_COLOR } from "./ExplanationText";
import type { Slip } from "./report";

const WIDTH = 368;
const HEIGHT = 80;

/** The learner's winning chance through the game. Click to jump to a move. */
function WinChanceGraph({
  scores,
  ply,
  slips,
  onSelect,
}: {
  scores: number[];
  ply: number;
  slips: Slip[];
  onSelect: (ply: number) => void;
}) {
  const shade = useComputedColorScheme("dark") === "dark" ? 4 : 7;
  const x = (i: number) => (i / Math.max(1, scores.length - 1)) * WIDTH;
  const y = (i: number) => HEIGHT - (getWinChance(scores[i]) / 100) * HEIGHT;
  const path = scores.map((_, i) => `${x(i).toFixed(1)},${y(i).toFixed(1)}`).join(" L");
  return (
    <svg
      viewBox={`0 -5 ${WIDTH} ${HEIGHT + 10}`}
      width="100%"
      role="img"
      aria-label="Your winning chance through the game"
      style={{ cursor: "pointer", display: "block" }}
      onClick={(e) => {
        const box = e.currentTarget.getBoundingClientRect();
        onSelect(Math.round(((e.clientX - box.left) / box.width) * (scores.length - 1)));
      }}
    >
      <title>Your winning chance. Click to go to a move.</title>
      <path
        d={`M0,${HEIGHT} L${path} L${WIDTH},${HEIGHT} Z`}
        fill="var(--mantine-color-default-hover)"
      />
      <path d={`M${path}`} fill="none" stroke="var(--mantine-color-dimmed)" strokeWidth={1.5} />
      <line
        x2={WIDTH}
        y1={HEIGHT / 2}
        y2={HEIGHT / 2}
        stroke="var(--mantine-color-default-border)"
        strokeDasharray="3 3"
      />
      <line x1={x(ply)} x2={x(ply)} y2={HEIGHT} stroke="var(--mantine-primary-color-filled)" />
      {slips
        .filter((s) => s.grade !== "inaccuracy")
        .map((s) => (
          <circle
            key={s.ply}
            cx={x(s.ply + 1)}
            cy={y(s.ply + 1)}
            r={4}
            fill={`var(--mantine-color-${GRADE_COLOR[s.grade]}-${shade})`}
          />
        ))}
    </svg>
  );
}

export default WinChanceGraph;
