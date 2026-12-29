import { Button, Table, Text, UnstyledButton } from "@mantine/core";
import dayjs from "dayjs";
import { useState } from "react";
import type { CoachData } from "./lessons";
import { timeControlName } from "./report";

const PAGE = 25;

function GamesTab({ data, open }: { data: CoachData; open: (url: string) => void }) {
  const [shown, setShown] = useState(PAGE);
  const games = Object.entries(data.games)
    .flatMap(([url, game]) => (game.report ? [{ url, ...game, report: game.report }] : []))
    .sort((a, b) => b.endTime - a.endTime);
  if (!games.length) return <Text c="dimmed">Your games appear here once they are checked.</Text>;
  return (
    <>
      <Table highlightOnHover verticalSpacing="sm">
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Game</Table.Th>
            <Table.Th>Result</Table.Th>
            <Table.Th ta="right">Accuracy</Table.Th>
            <Table.Th>Mistakes</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {games.slice(0, shown).map(({ url, endTime, timeControl, report }) => (
            <Table.Tr key={url} onClick={() => open(url)} style={{ cursor: "pointer" }}>
              <Table.Td>
                <UnstyledButton onClick={() => open(url)}>
                  <Text fw={600}>{report.opponent}</Text>
                </UnstyledButton>
                <Text size="sm" c="dimmed">
                  {dayjs.unix(endTime).format("D MMM")}, {timeControlName(timeControl)}
                  {report.opening && `, ${report.opening}`}
                </Text>
              </Table.Td>
              <Table.Td>{{ won: "Won", drawn: "Drawn", lost: "Lost" }[report.result]}</Table.Td>
              <Table.Td ta="right">{Math.round(report.accuracy)}%</Table.Td>
              <Table.Td>{mistakes(report.grades)}</Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      {games.length > shown && (
        <Button variant="default" mt="md" onClick={() => setShown(shown + PAGE)}>
          Show more
        </Button>
      )}
    </>
  );
}

function mistakes(grades: { blunder: number; mistake: number; "missed win": number }) {
  const parts = [
    [grades.blunder, "blunder", "blunders"],
    [grades["missed win"], "missed win", "missed wins"],
    [grades.mistake, "mistake", "mistakes"],
  ] as const;
  const text = parts.flatMap(([n, one, many]) => (n ? `${n} ${n === 1 ? one : many}` : []));
  return text.join(", ") || "None";
}

export default GamesTab;
