import { Alert, Button, Group, Loader, Stack, Text, Title } from "@mantine/core";
import { error as logError } from "@tauri-apps/plugin-log";
import dayjs from "dayjs";
import { useRef, useState } from "react";
import CoachBoard from "./CoachBoard";
import { analyse, CONFIRM_NODES, judge } from "./engine";
import { explainMove, type Explanation, moveText, praiseMove, walk } from "./explain";
import { ExplanationText } from "./ExplanationText";
import {
  finishedScore,
  isFinished,
  type Lesson,
  normalizeMove,
  pawns,
  playMove,
  recordResult,
  sanOf,
  type Verdict,
} from "./lessons";
import { LINE_MOVES, passes } from "./line";
import type { PlayOutResult } from "./referee";
import { today, useCoach } from "./store";
import { usePlayOut } from "./usePlayOut";

type View =
  | { kind: "turn"; note?: string }
  | { kind: "thinking"; move?: string }
  | { kind: "wrong"; move: string; verdict: Verdict; again: boolean }
  | { kind: "end"; after: number }
  | { kind: "play"; fen: string };

/** One line from the position before the mistake: the learner moves, Stockfish answers. */
function LessonView({
  lesson,
  engine,
  elo,
  next,
  leave,
}: {
  /** As it was when the lesson opened. */
  lesson: Lesson;
  engine: string;
  elo: number;
  next: (() => void) | null;
  leave: () => void;
}) {
  const { color, played } = lesson;
  const finishLesson = useCoach((s) => s.finishLesson);
  /** Both sides' moves since the start of the line. */
  const [moves, setMoves] = useState<string[]>([]);
  const [view, setView] = useState<View>({ kind: "turn" });
  const [hint, setHint] = useState<string | null>(null);
  const [stopped, setStopped] = useState<(() => void) | null>(null);
  const [lost, setLost] = useState<Explanation | null>(null);
  const missed = useRef(false);
  const retried = useRef(false);

  const fen = moves.reduce(playMove, lesson.fen);
  const moveNumber = Math.floor(moves.length / 2) + 1;
  const playStart = view.kind === "play" ? view.fen : null;
  const game = usePlayOut(playStart, { engine, color, elo }, () => {});

  /** Saved at once, so closing the app does not undo it. */
  function miss() {
    if (missed.current) return;
    missed.current = true;
    finishLesson(lesson.id, false);
  }

  /** Runs an engine step, offering it again if Stockfish stops. */
  async function withEngine(step: () => Promise<void>) {
    setStopped(null);
    try {
      await step();
    } catch (e) {
      logError(`Coach lost Stockfish during a lesson: ${e}`);
      setView({ kind: "turn" });
      setStopped(() => () => void withEngine(step));
    }
  }

  async function bestMove() {
    const [position] = await analyse(engine, fen, [], CONFIRM_NODES);
    return normalizeMove(fen, position.best[0].uciMoves[0]);
  }

  async function showHint(note: string | undefined) {
    setView({ kind: "thinking" });
    setHint((await bestMove()).slice(0, 2));
    setView({ kind: "turn", note });
  }

  async function check(move: string, shown = false) {
    setHint(null);
    setView({ kind: "thinking", move });
    const verdict = await judge(engine, fen, move, color);
    if (shown || passes(fen, move, verdict)) {
      accept(move, verdict, shown);
    } else {
      miss();
      setView({ kind: "wrong", move, verdict, again: retried.current });
      retried.current = true;
    }
  }

  function accept(move: string, verdict: Verdict, shown: boolean) {
    retried.current = false;
    const after = playMove(fen, move);
    const reply = verdict.replies[0];
    const last = moveNumber >= LINE_MOVES || finishedScore(after, color) !== null || !reply;
    const line = last ? [...moves, move] : [...moves, move, reply];
    setMoves(line);

    if (!last && finishedScore(playMove(after, reply), color) === null) {
      const praise =
        !shown && move === verdict.best
          ? praiseMove(fen, verdict.evals[0].line, verdict.before >= 200)
          : null;
      const also = verdict.replies[1];
      const note = [
        shown ? `The move was ${sanOf(fen, move)}.` : (praise ?? "Good."),
        `Stockfish played ${sanOf(after, reply)}.`,
        also ? `${sanOf(after, also)} was also possible.` : "",
      ].join(" ");
      setView({ kind: "turn", note });
      return;
    }

    if (!missed.current) finishLesson(lesson.id, true);
    setView({ kind: "end", after: verdict.after });
    // What the real game move gave away is what there is to take from the lesson.
    judge(engine, lesson.fen, played, color)
      .then((real) => setLost(explain(lesson.fen, played, real)))
      .catch((e) => logError(`Coach could not check the game move: ${e}`));
  }

  const own = Math.ceil(moves.length / 2);
  const busy = view.kind === "thinking";
  const pending = view.kind === "thinking" || view.kind === "wrong" ? view.move : undefined;
  const lastPlayed = view.kind === "play" ? game.moves.at(-1) : undefined;
  const boardFen = lastPlayed?.fenAfter ?? (pending ? playMove(fen, pending) : fen);
  const myTurn = boardFen.split(" ")[1] === color[0];

  let onMove: ((uci: string) => void) | undefined;
  if (view.kind === "turn") onMove = (uci) => void withEngine(() => check(uci));
  if (view.kind === "play" && game.moves.length > 0 && myTurn && !game.result) onMove = game.move;

  return (
    <Group align="flex-start" justify="center" gap="xl" wrap="nowrap" p="lg">
      <CoachBoard
        fen={boardFen}
        orientation={color}
        lastMove={lastPlayed?.uci ?? pending ?? moves.at(-1)}
        circle={view.kind === "turn" ? (hint ?? undefined) : undefined}
        arrows={
          view.kind === "wrong" && view.verdict.replies[0]
            ? [{ move: view.verdict.replies[0], brush: "red" }]
            : []
        }
        onMove={onMove}
      />
      <Stack w="23rem" gap="md" style={{ flex: "none" }}>
        <Text size="sm" c="dimmed">
          From your game on {dayjs(lesson.gameDate).format("D MMMM")}
        </Text>

        {stopped && <EngineStopped retry={stopped} />}

        {view.kind === "turn" && (
          <>
            <Title order={2}>
              Move {moveNumber} of {LINE_MOVES}
            </Title>
            <Text>
              {view.note ??
                `You are ${color === "white" ? "White" : "Black"}. This is the position just before your mistake.`}
            </Text>
            <Text>Look for checks and captures, yours and theirs, then play your move.</Text>
            <Group grow>
              <Button variant="default" onClick={() => void withEngine(() => showHint(view.note))}>
                Hint
              </Button>
              <Button
                variant="default"
                onClick={() =>
                  void withEngine(async () => {
                    setView({ kind: "thinking" });
                    const move = await bestMove();
                    miss();
                    await check(move, true);
                  })
                }
              >
                Show me
              </Button>
            </Group>
          </>
        )}

        {busy && (
          <Group gap="sm">
            <Loader size="sm" />
            <Text>Stockfish is checking</Text>
          </Group>
        )}

        {view.kind === "wrong" && (
          <>
            <Wrong fen={fen} {...view} />
            {view.again ? (
              <Button onClick={() => void withEngine(() => check(view.verdict.best, true))}>
                Show the move and go on
              </Button>
            ) : (
              <Button onClick={() => setView({ kind: "turn" })}>Try again</Button>
            )}
          </>
        )}

        {view.kind === "end" && (
          <>
            <Title order={2}>{missed.current ? "Missed" : "Solved"}</Title>
            <Text>
              {finishedScore(fen, color) === null
                ? `The line stops after your ${own === 1 ? "move" : `${own} moves`}. You are at ${pawns(view.after)}.`
                : view.after === 1000
                  ? "Checkmate."
                  : "The game is over."}
            </Text>
            <Text size="sm" c="dimmed">
              {moveText(walk(lesson.fen, moves))}
            </Text>
            <Text>
              <ReturnDate lesson={lesson} won={!missed.current} />
            </Text>
            {lost && (
              <>
                <Text fw={600}>In your game you played {sanOf(lesson.fen, played)}</Text>
                <ExplanationText {...lost} />
              </>
            )}
            {!missed.current && finishedScore(fen, color) === null && (
              <Button variant="default" onClick={() => setView({ kind: "play", fen })}>
                Play it out
              </Button>
            )}
            {next && <Button onClick={next}>Next lesson</Button>}
          </>
        )}

        {view.kind === "play" && game.result === "error" && <EngineStopped retry={game.retry} />}

        {view.kind === "play" && !game.result && (
          <>
            <Title order={2}>Play it out</Title>
            <Text>
              Checkmate Stockfish, or stay 7 or more pawns ahead for eight moves. This does not
              change your lesson result.
            </Text>
            <Text c="dimmed">{myTurn ? "Your move" : "Stockfish is thinking"}</Text>
          </>
        )}

        {view.kind === "play" && game.result && game.result !== "error" && (
          <>
            <Result result={game.result} />
            {next && <Button onClick={next}>Next lesson</Button>}
          </>
        )}

        <Button variant="subtle" color="gray" onClick={leave}>
          Back to Coach
        </Button>
      </Stack>
    </Group>
  );
}

/** Lessons have no move history, so the move number stands in for the phase. */
function explain(fen: string, move: string, { evals: [before, after] }: Verdict) {
  return explainMove(fen, move, before, after, Number(fen.split(" ")[5]) <= 10);
}

function Wrong({
  fen,
  move,
  verdict,
  again,
}: {
  fen: string;
  move: string;
  verdict: Verdict;
  again: boolean;
}) {
  const explanation = explain(fen, move, verdict);
  const reply = verdict.replies[0];
  return (
    <>
      <Title order={2}>{sanOf(fen, move)} does not pass</Title>
      {explanation ? (
        // The better move stays hidden while there is still a try left.
        <ExplanationText {...explanation} better={again ? explanation.better : undefined} />
      ) : (
        <Text>
          {reply && `Your opponent answers ${sanOf(playMove(fen, move), reply)}. `}
          You go from {pawns(verdict.before)} to {pawns(verdict.after)}.
        </Text>
      )}
    </>
  );
}

function Result({ result }: { result: PlayOutResult }) {
  if (result.won) {
    return (
      <>
        <Title order={2}>Won</Title>
        <Text>
          {result.how === "mate"
            ? "Checkmate."
            : "You stayed 7 or more pawns ahead for eight moves."}
        </Text>
      </>
    );
  }
  if (result.how !== "slipped") {
    return <Title order={2}>{result.how === "draw" ? "Drawn" : "You were checkmated"}</Title>;
  }
  return (
    <>
      <Title order={2}>The lead is gone</Title>
      <Text>
        {result.better === result.move
          ? `It was already gone before ${sanOf(result.fen, result.move)}.`
          : `${sanOf(result.fen, result.move)} let it go. ${sanOf(result.fen, result.better)} was better.`}
      </Text>
    </>
  );
}

function ReturnDate({ lesson, won }: { lesson: Lesson; won: boolean }) {
  if (!won) return "This lesson returns tomorrow.";
  const updated = recordResult(lesson, won, today());
  if (isFinished(updated)) return "That is two in a row. This lesson is finished.";
  return `Solve it again on ${dayjs(updated.due).format("D MMMM")} to finish it.`;
}

function EngineStopped({ retry }: { retry: () => void }) {
  return (
    <Alert color="red" title="Stockfish stopped">
      <Stack align="flex-start" gap="sm">
        <Text size="sm">Try that again.</Text>
        <Button size="xs" onClick={retry}>
          Try again
        </Button>
      </Stack>
    </Alert>
  );
}

export default LessonView;
