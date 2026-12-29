import {
  ActionIcon,
  Alert,
  Button,
  Group,
  Loader,
  ScrollArea,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { useHotkeys } from "@mantine/hooks";
import {
  IconChevronLeft,
  IconChevronRight,
  IconChevronsLeft,
  IconChevronsRight,
} from "@tabler/icons-react";
import { error as logError } from "@tauri-apps/plugin-log";
import { useEffect, useState } from "react";
import CoachBoard from "./CoachBoard";
import { moveText, walk } from "./explain";
import { ExplanationText, GRADE_COLOR, GRADE_NAME } from "./ExplanationText";
import classes from "./GameReview.module.css";
import { pawns } from "./lessons";
import { findSlips, type Report, type Review, type Slip } from "./report";
import { useCoach } from "./store";
import WinChanceGraph from "./WinChanceGraph";

/** How many moves of a line to play out on the board. */
const LINE_SHOWN = 6;

function GameReview({ url, engine, leave }: { url: string; engine: string; leave: () => void }) {
  const openReview = useCoach((s) => s.openReview);
  const report = useCoach((s) => s.data?.games[url]?.report);
  const [review, setReview] = useState<Review | "error" | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  useEffect(() => {
    let live = true;
    openReview(url, engine, (done, total) => live && setProgress({ done, total })).then(
      (r) => live && setReview(r),
      (e) => {
        logError(`Coach could not open the review: ${e}`);
        if (live) setReview("error");
      },
    );
    return () => {
      live = false;
    };
  }, [url, engine, openReview]);

  if (review === "error") {
    return (
      <Stack p="xl" align="flex-start">
        <Alert color="red">This game could not be opened. Go back and try again.</Alert>
        <Button onClick={leave}>All games</Button>
      </Stack>
    );
  }
  if (!review || !report) {
    return (
      <Group p="xl" gap="sm">
        <Loader size="sm" />
        <Text>
          Looking longer at your mistakes
          {progress && `: ${progress.done} of ${progress.total}`}
        </Text>
      </Group>
    );
  }
  return <ReviewBoard review={review} report={report} leave={leave} />;
}

type Line = { kind: "why" | "better"; step: number };

function ReviewBoard({
  review,
  report,
  leave,
}: {
  review: Review;
  report: Report;
  leave: () => void;
}) {
  const { fens, moves, evals, color } = review;
  const slips = findSlips(review);
  const serious = slips.filter((s) => s.grade !== "inaccuracy");
  /** The position on the board, before `moves[ply]` is played. */
  const [ply, setPly] = useState(serious[0]?.ply ?? slips[0]?.ply ?? 0);
  const [line, setLine] = useState<Line | null>(null);

  const slip = slips.find((s) => s.ply === ply);
  const steps = line ? lineSteps(review, ply, line.kind) : [];
  const shown = line ? steps[line.step - 1] : undefined;
  const last = moves.length;
  const nextSlip = slips.find((s) => s.ply > ply);

  function goTo(next: number) {
    setLine(null);
    setPly(Math.max(0, Math.min(last, next)));
  }
  function move(by: number) {
    if (!line) goTo(ply + by);
    else setLine({ ...line, step: Math.max(0, Math.min(steps.length, line.step + by)) });
  }
  useHotkeys([
    ["ArrowLeft", () => move(-1)],
    ["ArrowRight", () => move(1)],
    ["Home", () => goTo(0)],
    ["End", () => goTo(last)],
    ["Escape", () => setLine(null)],
  ]);

  const best = evals[ply].line[0];
  return (
    <Group align="flex-start" justify="center" gap="xl" wrap="nowrap" p="lg">
      <CoachBoard
        fen={line ? (shown?.fen ?? fens[ply]) : fens[ply]}
        orientation={color}
        lastMove={line ? shown?.uci : moves[ply - 1]}
        arrows={
          slip && !line
            ? [
                { move: moves[ply], brush: "red" },
                ...(best ? [{ move: best, brush: "green" as const }] : []),
              ]
            : []
        }
      />
      <Stack className={classes.panel} gap="md">
        <Group justify="space-between" wrap="nowrap">
          <Title order={3} lineClamp={1}>
            {report.result === "won" ? "Won" : report.result === "lost" ? "Lost" : "Drew"} against{" "}
            {report.opponent}
          </Title>
          <Button variant="subtle" color="gray" size="compact-sm" onClick={leave}>
            All games
          </Button>
        </Group>

        <div>
          <Text>{summary(review, report, slips)}</Text>
          <Text size="sm" c="dimmed" mt={4}>
            Accuracy: you {Math.round(report.accuracy)}%, {report.opponent}{" "}
            {Math.round(report.opponentAccuracy)}%
          </Text>
        </div>

        <WinChanceGraph scores={evals.map((e) => e.cp)} ply={ply} slips={slips} onSelect={goTo} />

        <Group gap={4} justify="center">
          <Step label="First position" onClick={() => goTo(0)} icon={IconChevronsLeft} />
          <Step label="Back one move" onClick={() => move(-1)} icon={IconChevronLeft} />
          <Step label="Forward one move" onClick={() => move(1)} icon={IconChevronRight} />
          <Step label="Last position" onClick={() => goTo(last)} icon={IconChevronsRight} />
          <Button
            size="compact-md"
            variant="light"
            disabled={!nextSlip}
            onClick={() => nextSlip && goTo(nextSlip.ply)}
          >
            Next mistake
          </Button>
        </Group>

        {line ? (
          <Stack gap="xs">
            <Text fw={600}>
              {line.kind === "why" ? "What happens after your move" : "How the better move goes"}
            </Text>
            <Text>
              {steps.map((s, i) => (
                <Text
                  span
                  key={s.uci + s.fen}
                  fw={i === line.step - 1 ? 700 : 400}
                  c={i < line.step ? undefined : "dimmed"}
                >
                  {s.text}{" "}
                </Text>
              ))}
            </Text>
            <Button variant="default" onClick={() => setLine(null)}>
              Back to the game
            </Button>
          </Stack>
        ) : slip ? (
          <Stack gap="sm">
            <Text fw={600}>
              You played {nameOf(review, ply)} ({pawns(evals[ply].cp)} to {pawns(evals[ply + 1].cp)}
              )
            </Text>
            <ExplanationText {...slip.explanation} />
            <Group grow>
              <Button variant="default" onClick={() => setLine({ kind: "why", step: 1 })}>
                Show why
              </Button>
              <Button onClick={() => setLine({ kind: "better", step: 1 })}>Show better</Button>
            </Group>
          </Stack>
        ) : (
          <Text c="dimmed">
            {ply < last ? `Next in the game: ${nameOf(review, ply)}` : "End of the game"} (
            {pawns(evals[ply].cp)} for you)
          </Text>
        )}

        <Moments review={review} slips={slips} ply={ply} onSelect={goTo} />
      </Stack>
    </Group>
  );
}

function Step({
  label,
  onClick,
  icon: Icon,
}: {
  label: string;
  onClick: () => void;
  icon: typeof IconChevronLeft;
}) {
  return (
    <ActionIcon variant="default" size="lg" aria-label={label} title={label} onClick={onClick}>
      <Icon size="1.1rem" />
    </ActionIcon>
  );
}

function Moments({
  review,
  slips,
  ply,
  onSelect,
}: {
  review: Review;
  slips: Slip[];
  ply: number;
  onSelect: (ply: number) => void;
}) {
  if (!slips.length) return <Text>You made no mistakes worth showing in this game.</Text>;
  return (
    <div>
      <Text size="sm" fw={600} mb={4}>
        Key moments
      </Text>
      <ScrollArea.Autosize mah="14rem">
        {slips.map((s) => (
          <UnstyledButton
            key={s.ply}
            className={classes.moment}
            data-active={s.ply === ply || undefined}
            onClick={() => onSelect(s.ply)}
          >
            <Text size="sm" w="5.5rem">
              {nameOf(review, s.ply)}
            </Text>
            <Text size="sm" w="5.5rem" c={GRADE_COLOR[s.grade]}>
              {GRADE_NAME[s.grade]}
            </Text>
            <Text size="sm" c="dimmed" truncate>
              {s.explanation.idea}
            </Text>
          </UnstyledButton>
        ))}
      </ScrollArea.Autosize>
    </div>
  );
}

function nameOf(review: Review, ply: number) {
  return moveText(walk(review.fens[ply], [review.moves[ply]]));
}

function lineSteps(review: Review, ply: number, kind: Line["kind"]) {
  const uci =
    kind === "why" ? [review.moves[ply], ...review.evals[ply + 1].line] : review.evals[ply].line;
  return walk(review.fens[ply], uci)
    .slice(0, LINE_SHOWN)
    .map((step, i) => ({
      uci: uci[i],
      fen: step.fenAfter,
      text: step.before.turn === "white" || i === 0 ? moveText([step]) : step.san,
    }));
}

/** One sentence on how the game went. */
function summary(review: Review, report: Report, slips: Slip[]) {
  const drop = (s: Slip) => review.evals[s.ply].cp - review.evals[s.ply + 1].cp;
  const worst = [...slips].sort((a, b) => drop(b) - drop(a))[0];
  const peak = Math.max(...review.evals.map((e) => e.cp));
  if (!worst) return "You played this one cleanly.";
  const move = nameOf(review, worst.ply);
  if (report.result === "won") return `You won. Your shakiest move was ${move}.`;
  if (peak >= 300) {
    const lead = peak >= 1000 ? "had a won game" : `were up to ${pawns(peak)} ahead`;
    return `You ${lead}. The biggest swing was your ${move}.`;
  }
  return `You were never clearly ahead. Your costliest move was ${move}.`;
}

export default GameReview;
