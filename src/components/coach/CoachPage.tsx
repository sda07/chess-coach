import {
  Alert,
  Button,
  Group,
  NumberInput,
  Progress,
  ScrollArea,
  Stack,
  Tabs,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { Link } from "@tanstack/react-router";
import { useAtomValue } from "jotai";
import { useEffect, useState } from "react";
import { enginesAtom } from "@/state/atoms";
import { locateStockfish } from "./engine";
import { type CoachData, dueLessons, isFinished, leftToday, type Lesson } from "./lessons";
import GameReview from "./GameReview";
import GamesTab from "./GamesTab";
import ProgressTab from "./ProgressTab";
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
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [tab, setTab] = useState("games");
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

  if (reviewing && engine) {
    return (
      <GameReview
        key={reviewing}
        url={reviewing}
        engine={engine}
        leave={() => setReviewing(null)}
      />
    );
  }

  return (
    <ScrollArea h="100%">
      <Stack maw={data ? "52rem" : "26rem"} mx="auto" p="xl" gap="lg">
        <Title order={1}>Coach</Title>
        {problem && (
          <Alert color={problem === "offline" ? "yellow" : "red"}>{PROBLEMS[problem]}</Alert>
        )}
        {data === null && <SetUp />}
        {data && engine === null && (
          <Alert color="yellow" title="Stockfish is not set up">
            <Text size="sm" mb="sm">
              The coach needs it to check your games and to play against you.
            </Text>
            <Button component={Link} to="/engines" size="xs">
              Add Stockfish
            </Button>
          </Alert>
        )}
        {data && <ScanProgress />}
        {data && (
          <Tabs value={tab} onChange={(value) => setTab(value ?? "games")} keepMounted={false}>
            <Tabs.List mb="lg">
              <Tabs.Tab value="games">Games</Tabs.Tab>
              <Tabs.Tab value="lessons">Lessons</Tabs.Tab>
              <Tabs.Tab value="progress">Progress</Tabs.Tab>
            </Tabs.List>
            <Tabs.Panel value="games">
              <GamesTab data={data} open={setReviewing} />
            </Tabs.Panel>
            <Tabs.Panel value="lessons">
              <LessonsTab
                data={data}
                engine={engine}
                start={() => setLesson(dueLessons(data.lessons, today())[0])}
              />
            </Tabs.Panel>
            <Tabs.Panel value="progress">
              <ProgressTab data={data} />
            </Tabs.Panel>
          </Tabs>
        )}
      </Stack>
    </ScrollArea>
  );
}

function ScanProgress() {
  const scan = useCoach((s) => s.scan);
  if (!scan) return null;
  return (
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
        <Text>
          See what went wrong in your games and why, then replay the winning positions you let slip.
        </Text>
        <TextInput
          label="Your chess.com username"
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
          spellCheck={false}
          required
        />
        <Button type="submit" loading={loading} disabled={!name.trim()}>
          Check my games
        </Button>
      </Stack>
    </form>
  );
}

function LessonsTab({
  data,
  engine,
  start,
}: {
  data: CoachData;
  engine: string | null | undefined;
  start: () => void;
}) {
  const setOpponentElo = useCoach((s) => s.setOpponentElo);
  const due = dueLessons(data.lessons, today()).length;
  const left = leftToday(data.lessons, today());
  const finished = data.lessons.filter(isFinished).length;
  const waiting = data.lessons.length - finished;

  return (
    <Stack maw="26rem" gap="lg">
      <Text>
        Each lesson is a position you were winning. Choose a better move, see why it works, then win
        the game against Stockfish.
      </Text>
      <div>
        <Button size="lg" fullWidth onClick={start} disabled={!engine || due === 0}>
          {left > 0 || due === 0 ? "Start today’s lessons" : "Do one more"}
        </Button>
        <Text size="sm" c="dimmed" mt="xs">
          {left} for today, {waiting} waiting, {finished} finished
        </Text>
      </div>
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
    </Stack>
  );
}

export default CoachPage;
