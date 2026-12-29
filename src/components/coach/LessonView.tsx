import { Alert, Button, Group, Loader, Stack, Text, Title } from "@mantine/core";
import { error as logError } from "@tauri-apps/plugin-log";
import dayjs from "dayjs";
import { useState } from "react";
import CoachBoard from "./CoachBoard";
import { judge } from "./engine";
import { explainMove, praiseMove } from "./explain";
import { ExplanationText } from "./ExplanationText";
import {
  finishedScore,
  isFinished,
  type Lesson,
  pawns,
  playMove,
  recordResult,
  sanOf,
  type Verdict,
} from "./lessons";
import type { PlayOutResult } from "./referee";
import { today, useCoach } from "./store";
import { usePlayOut } from "./usePlayOut";

type Step = "move" | "reply" | "answer" | "play";
type Check = { verdict: Verdict; inGame: Verdict };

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
  const { fen, color, played } = lesson;
  const finishLesson = useCoach((s) => s.finishLesson);
  const [step, setStep] = useState<Step>("move");
  const [choice, setChoice] = useState<string | null>(null);
  const [guess, setGuess] = useState<string | null>(null);
  const [check, setCheck] = useState<Check | "error" | null>(null);
  const [start, setStart] = useState<{ fen: string; move: string } | null>(null);

  const isMate = (position: string) => finishedScore(position, color) === 1000;
  const verdict = check && check !== "error" ? check.verdict : null;
  const failed = verdict !== null && !verdict.holds;
  const game = usePlayOut(
    start && !isMate(start.fen) ? start.fen : null,
    { engine, color, elo },
    (won) => {
      if (!failed) finishLesson(lesson.id, won);
    },
  );

  async function checkMove(move: string) {
    setCheck(null);
    setStep("answer");
    try {
      const verdict = await judge(engine, fen, move, color);
      const inGame = move === played ? verdict : await judge(engine, fen, played, color);
      setCheck({ verdict, inGame });
      // Saved now, so closing the app does not undo it.
      if (!verdict.holds) finishLesson(lesson.id, false);
    } catch (e) {
      logError(`Coach could not check the move: ${e}`);
      setCheck("error");
    }
  }

  function choose(move: string) {
    setChoice(move);
    if (finishedScore(playMove(fen, move), color) === null) setStep("reply");
    else void checkMove(move);
  }

  function playOn() {
    if (!verdict || !choice) return;
    const move = verdict.holds ? choice : verdict.best;
    const after = playMove(fen, move);
    setStart({ fen: after, move });
    setStep("play");
    if (isMate(after) && !failed) finishLesson(lesson.id, true);
  }

  const afterChoice = choice && step !== "move" ? playMove(fen, choice) : fen;
  const lastPlayed = game.moves.at(-1);
  const result = start && isMate(start.fen) ? ({ won: true, how: "mate" } as const) : game.result;
  const boardFen = start ? (lastPlayed?.fenAfter ?? start.fen) : afterChoice;
  const myTurn = boardFen.split(" ")[1] === color[0];
  const name = color === "white" ? "White" : "Black";

  let onMove: ((uci: string) => void) | undefined;
  if (step === "move") onMove = choose;
  if (step === "reply") {
    onMove = (uci) => {
      setGuess(uci);
      void checkMove(choice!);
    };
  }
  if (step === "play" && game.moves.length > 0 && myTurn && !result) onMove = game.move;

  return (
    <Group align="flex-start" justify="center" gap="xl" wrap="nowrap" p="lg">
      <CoachBoard
        fen={boardFen}
        orientation={color}
        lastMove={lastPlayed?.uci ?? start?.move ?? (step === "move" ? undefined : choice!)}
        arrows={
          step === "answer" && verdict?.replies[0]
            ? [{ move: verdict.replies[0], brush: "red" }]
            : []
        }
        onMove={onMove}
      />
      <Stack w="23rem" gap="md" style={{ flex: "none" }}>
        <Text size="sm" c="dimmed">
          From your game on {dayjs(lesson.gameDate).format("D MMMM")}
        </Text>

        {step === "move" && (
          <>
            <Title order={2}>Choose your move</Title>
            <Text>
              You are {name} and winning. In the real game your next move let the lead slip. Find
              one that keeps it.
            </Text>
          </>
        )}

        {step === "reply" && (
          <>
            <Title order={2}>Now find the danger</Title>
            <Text>
              You chose {sanOf(fen, choice!)}. Play your opponent’s most dangerous reply on the
              board.
            </Text>
            <Button variant="default" onClick={() => setStep("move")}>
              Change my move
            </Button>
          </>
        )}

        {step === "answer" && !check && (
          <Group gap="sm">
            <Loader size="sm" />
            <Text>Checking {sanOf(fen, choice!)}</Text>
          </Group>
        )}

        {step === "answer" && check === "error" && (
          <EngineStopped retry={() => void checkMove(choice!)} />
        )}

        {step === "answer" && check && check !== "error" && (
          <>
            <Answer fen={fen} choice={choice!} guess={guess} played={played} {...check} />
            <Button onClick={playOn}>
              {check.verdict.holds ? "Play on" : `Play on from ${sanOf(fen, check.verdict.best)}`}
            </Button>
          </>
        )}

        {step === "play" && result === "error" && <EngineStopped retry={game.retry} />}

        {step === "play" && !result && (
          <>
            <Title order={2}>Win it</Title>
            <Text>
              Checkmate Stockfish, or stay 7 or more pawns ahead for eight moves. Falling below 1
              pawn ahead ends the lesson.
            </Text>
            <Text c="dimmed">{myTurn ? "Your move" : "Stockfish is thinking"}</Text>
          </>
        )}

        {step === "play" && result && result !== "error" && (
          <>
            <Result result={result} />
            <Text>
              <ReturnDate lesson={lesson} failed={failed} won={result.won} />
            </Text>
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

function Answer({
  fen,
  choice,
  guess,
  played,
  verdict,
  inGame,
}: Check & { fen: string; choice: string; guess: string | null; played: string }) {
  const after = playMove(fen, choice);
  const change = ({ before, after }: Verdict) => `${pawns(before)} to ${pawns(after)}`;
  const wrong = verdict.holds ? null : explain(fen, choice, verdict);
  const real = choice === played ? null : explain(fen, played, inGame);
  const praise =
    choice === verdict.best ? praiseMove(fen, verdict.evals[0].line, verdict.before >= 200) : null;
  return (
    <>
      <Title order={2}>
        {sanOf(fen, choice)} {verdict.holds ? "holds" : "lets it slip"}
      </Title>
      {verdict.holds ? (
        <Text>
          You stay ahead: {pawns(verdict.after)}. {praise}
        </Text>
      ) : (
        <Text>
          Your lead goes from {change(verdict)}.
          {choice === played && " It is what you played in the real game."}
        </Text>
      )}
      {wrong && <ExplanationText {...wrong} />}
      {guess && verdict.replies.length > 0 && (
        <Text>
          {verdict.replies.includes(guess)
            ? `You found your opponent’s best reply, ${sanOf(after, guess)}.`
            : `Your opponent’s best reply is ${sanOf(after, verdict.replies[0])}, not ${sanOf(after, guess)}.`}
        </Text>
      )}
      {real && (
        <>
          <Text fw={600}>
            In the real game you played {sanOf(fen, played)} ({change(inGame)})
          </Text>
          <ExplanationText {...real} />
        </>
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

function ReturnDate({ lesson, failed, won }: { lesson: Lesson; failed: boolean; won: boolean }) {
  if (failed) return "Your first move did not hold, so this lesson returns tomorrow.";
  if (!won) return "This lesson returns tomorrow.";
  const updated = recordResult(lesson, won, today());
  if (isFinished(updated)) return "That is two wins in a row. This lesson is finished.";
  return `Win it again on ${dayjs(updated.due).format("D MMMM")} to finish it.`;
}

function EngineStopped({ retry }: { retry: () => void }) {
  return (
    <Alert color="red" title="Stockfish stopped">
      <Stack align="flex-start" gap="sm">
        <Text size="sm">Nothing was marked as failed.</Text>
        <Button size="xs" onClick={retry}>
          Try again
        </Button>
      </Stack>
    </Alert>
  );
}

export default LessonView;
