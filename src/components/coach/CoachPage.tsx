import {
  Alert,
  Button,
  Center,
  Group,
  NumberInput,
  Progress,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { Link } from "@tanstack/react-router";
import { useAtomValue } from "jotai";
import { useEffect, useState } from "react";
import { enginesAtom } from "@/state/atoms";
import { locateStockfish } from "./engine";
import {
  type CoachData,
  dueLessons,
  isFinished,
  leftToday,
  type Lesson,
  trackedWins,
} from "./lessons";
import LessonView from "./LessonView";
import { type Problem, today, useCoach } from "./store";

const PROBLEMS: Record<Problem, string> = {
  file: "Your saved progress could not be read. It has not been changed. Restart the app to try again.",
  save: "Your progress could not be saved. Check that the disk is not full.",
  player: "chess.com has no player with that name.",
  offline: "Could not reach chess.com. Lessons you already have still work.",
  engine: "Stockfish stopped while checking your games. Open this page again to continue.",
};

function CoachPage() {
  const { data, problem, load, findLessons } = useCoach();
  const engines = useAtomValue(enginesAtom);
  /** Undefined while looking, null if there is none. */
  const [engine, setEngine] = useState<string | null>();
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const username = data?.username;

  useEffect(() => void load(), [load]);

  useEffect(() => {
    if (engines) void locateStockfish(engines).then(setEngine);
  }, [engines]);

  useEffect(() => {
    if (username && engine) void findLessons(engine);
  }, [username, engine, findLessons]);

  if (lesson && engine && data) {
    const due = dueLessons(data.lessons, today()).filter((l) => l.id !== lesson.id);
    const more = leftToday(data.lessons, today()) > 0 && due.length > 0;
    return (
      <LessonView
        key={lesson.id}
        lesson={lesson}
        engine={engine}
        elo={data.opponentElo}
        next={more ? () => setLesson(due[0]) : null}
        leave={() => setLesson(null)}
      />
    );
  }

  return (
    <Center mih="100%" p="xl">
      <Stack w="100%" maw="26rem" gap="lg">
        {problem && (
          <Alert color={problem === "offline" ? "yellow" : "red"}>{PROBLEMS[problem]}</Alert>
        )}
        {data === null && <SetUp />}
        {data && (
          <Home
            data={data}
            engine={engine}
            start={() => setLesson(dueLessons(data.lessons, today())[0])}
          />
        )}
      </Stack>
    </Center>
  );
}

function SetUp() {
  const setUp = useCoach((s) => s.setUp);
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setLoading(true);
        await setUp(name.trim());
        setLoading(false);
      }}
    >
      <Stack>
        <Title order={1}>Coach</Title>
        <Text>Replay the winning positions you let slip, until you win them.</Text>
        <TextInput
          label="Your chess.com username"
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
          spellCheck={false}
          required
        />
        <Button type="submit" loading={loading} disabled={!name.trim()}>
          Find my lessons
        </Button>
      </Stack>
    </form>
  );
}

function Home({
  data,
  engine,
  start,
}: {
  data: CoachData;
  engine: string | null | undefined;
  start: () => void;
}) {
  const scan = useCoach((s) => s.scan);
  const setOpponentElo = useCoach((s) => s.setOpponentElo);
  const { won, total } = trackedWins(data);
  const due = dueLessons(data.lessons, today()).length;
  const left = leftToday(data.lessons, today());
  const finished = data.lessons.filter(isFinished).length;
  const waiting = data.lessons.length - finished;

  return (
    <>
      <Title order={1}>Coach</Title>

      {total > 0 && !(scan && scan !== "fetching") && (
        <div>
          <Text fz="3.5rem" fw={700} lh={1}>
            {Math.round((won / total) * 100)}%
          </Text>
          <Text mt="xs">
            of 15+10 games won after being 3 or more pawns ahead ({won} of your last {total}).
          </Text>
        </div>
      )}

      {engine === null ? (
        <Alert color="yellow" title="Stockfish is not set up">
          <Text size="sm" mb="sm">
            The coach needs it to check your games and to play against you.
          </Text>
          <Button component={Link} to="/engines" size="xs">
            Add Stockfish
          </Button>
        </Alert>
      ) : (
        <div>
          <Button size="lg" fullWidth onClick={start} disabled={!engine || due === 0}>
            {left > 0 || due === 0 ? "Start today’s lessons" : "Do one more"}
          </Button>
          <Text size="sm" c="dimmed" mt="xs">
            {left} for today, {waiting} waiting, {finished} finished
          </Text>
        </div>
      )}

      {scan && (
        <div>
          <Text size="sm" mb={4}>
            {scan === "fetching"
              ? "Looking for new games"
              : `Checking your games: ${scan.done} of ${scan.total}`}
          </Text>
          <Progress
            value={scan === "fetching" ? 0 : (scan.done / scan.total) * 100}
            aria-label="Games checked"
          />
        </div>
      )}

      <Group justify="space-between">
        <Text size="sm" id="coach-elo">
          Stockfish’s rating
        </Text>
        <NumberInput
          aria-labelledby="coach-elo"
          w="6.5rem"
          size="sm"
          min={1320}
          max={3190}
          step={50}
          clampBehavior="blur"
          allowDecimal={false}
          defaultValue={data.opponentElo}
          onBlur={(e) => {
            const elo = Number(e.currentTarget.value);
            if (elo) setOpponentElo(Math.min(3190, Math.max(1320, elo)));
          }}
        />
      </Group>
    </>
  );
}

export default CoachPage;
