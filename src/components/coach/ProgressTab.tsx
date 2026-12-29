import { Stack, Table, Text, Title } from "@mantine/core";
import type { ReactNode } from "react";
import { type CoachData, trackedWins } from "./lessons";
import { commonIdeas, type Row, statsByOpening, statsByPhase, statsByTimeControl } from "./report";

const percent = (n: number) => `${Math.round(n)}%`;
const PHASE_NAME = { opening: "Opening", middlegame: "Middlegame", endgame: "Endgame" };

function ProgressTab({ data }: { data: CoachData }) {
  const games = Object.values(data.games).flatMap((g) =>
    g.report ? [{ report: g.report, timeControl: g.timeControl }] : [],
  );
  if (!games.length)
    return <Text c="dimmed">Your numbers appear here once games are checked.</Text>;

  const phases = statsByPhase(games);
  const ideas = commonIdeas(games);
  // "Positional slip" is what is left when no clear reason was found, so it is not a headline.
  const main = ideas.find((i) => i.idea !== "Positional slip");
  const white = statsByOpening(games, "white");
  const black = statsByOpening(games, "black");
  const tracked = trackedWins(data);
  const weakest = [...phases].sort((a, b) => b.slips - a.slips)[0];
  const poorest = [...white, ...black]
    .filter((r) => r.games >= 5)
    .sort((a, b) => a.accuracy - b.accuracy)[0];

  return (
    <Stack gap="xl">
      <Stack gap={4}>
        <Title order={2}>What stands out</Title>
        {tracked.total > 0 && (
          <Text>
            At 15+10 you won {tracked.won} of the last {tracked.total} games in which you were 3 or
            more pawns ahead ({percent((tracked.won / tracked.total) * 100)}).
          </Text>
        )}
        {weakest && phases.length > 1 && (
          <Text>
            You go wrong most often in the {weakest.name}: {weakest.slips.toFixed(1)} serious
            mistakes in every 100 moves.
          </Text>
        )}
        {main && (
          <Text>
            The most common clear reason is “{main.idea.toLowerCase()}”, {main.count} times in{" "}
            {games.length} games.
          </Text>
        )}
        {poorest && (
          <Text>
            Of the openings you play often, {poorest.name} gives you the most trouble in the first
            moves.
          </Text>
        )}
      </Stack>

      <Section title="By phase">
        <Table>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Phase</Table.Th>
              <Table.Th ta="right">Accuracy</Table.Th>
              <Table.Th ta="right">Serious mistakes per 100 moves</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {phases.map((p) => (
              <Table.Tr key={p.name}>
                <Table.Td>{PHASE_NAME[p.name]}</Table.Td>
                <Table.Td ta="right">{percent(p.accuracy)}</Table.Td>
                <Table.Td ta="right">{p.slips.toFixed(1)}</Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Section>

      <Section title="Why your moves went wrong">
        <Table>
          <Table.Tbody>
            {ideas.map((i) => (
              <Table.Tr key={i.idea}>
                <Table.Td>{i.idea}</Table.Td>
                <Table.Td ta="right">{i.count}</Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Section>

      <Section title="By time control">
        <Rows rows={statsByTimeControl(games)} first="Time control" accuracy="Accuracy" />
      </Section>
      <Section title="Openings as White">
        <Rows rows={white} first="Line" accuracy="Accuracy in the opening" />
      </Section>
      <Section title="Openings as Black">
        <Rows rows={black} first="Line" accuracy="Accuracy in the opening" />
      </Section>
    </Stack>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <Title order={3} mb="xs">
        {title}
      </Title>
      {children}
    </div>
  );
}

function Rows({ rows, first, accuracy }: { rows: Row[]; first: string; accuracy: string }) {
  if (!rows.length) return <Text c="dimmed">No line has been played 3 times yet.</Text>;
  return (
    <Table>
      <Table.Thead>
        <Table.Tr>
          <Table.Th>{first}</Table.Th>
          <Table.Th ta="right">Games</Table.Th>
          <Table.Th ta="right">Won</Table.Th>
          <Table.Th ta="right">{accuracy}</Table.Th>
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {rows.map((r) => (
          <Table.Tr key={r.name}>
            <Table.Td>{r.name}</Table.Td>
            <Table.Td ta="right">{r.games}</Table.Td>
            <Table.Td ta="right">{percent(r.won * 100)}</Table.Td>
            <Table.Td ta="right">{percent(r.accuracy)}</Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );
}

export default ProgressTab;
