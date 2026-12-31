import { Badge, Group, Stack, Text } from "@mantine/core";
import type { Explanation, Grade } from "./explain";

export const GRADE_COLOR: Record<Grade, string> = {
  blunder: "red",
  mistake: "orange",
  "missed win": "grape",
  inaccuracy: "yellow",
};

export const GRADE_NAME: Record<Grade, string> = {
  blunder: "Blunder",
  mistake: "Mistake",
  "missed win": "Missed win",
  inaccuracy: "Inaccuracy",
};

export function ExplanationText({
  grade,
  idea,
  why,
  better,
  habit,
}: Omit<Explanation, "better"> & { better?: string }) {
  return (
    <Stack gap="sm">
      <Group gap="xs">
        <Badge color={GRADE_COLOR[grade]} variant="light" tt="none">
          {GRADE_NAME[grade]}
        </Badge>
        <Text size="sm" fw={600}>
          {idea}
        </Text>
      </Group>
      <Labelled label="Why it is wrong">{why}</Labelled>
      {better && <Labelled label="Better">{better}</Labelled>}
      <Labelled label="Next time">{habit}</Labelled>
    </Stack>
  );
}

function Labelled({ label, children }: { label: string; children: string }) {
  return (
    <div>
      <Text size="xs" c="dimmed">
        {label}
      </Text>
      <Text>{children}</Text>
    </div>
  );
}
