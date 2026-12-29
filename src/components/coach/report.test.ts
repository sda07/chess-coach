import { expect, test } from "vitest";
import {
    openingFamily,
    openingName,
    type Report,
    statsByOpening,
    statsByPhase,
    statsByTimeControl,
    timeControlName,
} from "./report";

function report(change: Partial<Report>): Report {
    return {
        color: "black",
        result: "lost",
        opponent: "other",
        opponentRating: null,
        opening: "Caro-Kann Defense Advance Variation",
        accuracy: 80,
        opponentAccuracy: 80,
        grades: { blunder: 0, mistake: 0, inaccuracy: 0, "missed win": 0 },
        ideas: [],
        phases: { opening: { accuracy: 90, moves: 10, slips: 1 }, middlegame: null, endgame: null },
        ...change,
    };
}
const played = (change: Partial<Report> = {}, timeControl = "900+10") => ({
    report: report(change),
    timeControl,
});

test("reads names from chess.com", () => {
    const name = openingName(
        "https://www.chess.com/openings/Caro-Kann-Defense-Advance-Variation-3...Bf5",
    )!;
    expect(name).toBe("Caro-Kann Defense Advance Variation");
    expect(openingFamily(name)).toBe("Caro-Kann Defense");
    expect(timeControlName("900+10")).toBe("15+10");
    expect(timeControlName("600")).toBe("10 min");
});

test("weighs phases by the moves played in them", () => {
    const long = {
        opening: { accuracy: 60, moves: 30, slips: 7 },
        middlegame: null,
        endgame: null,
    };
    expect(statsByPhase([played(), played({ phases: long })])).toEqual([
        { name: "opening", games: 2, accuracy: 67.5, slips: 20 },
    ]);
});

test("groups time controls and joins rare lines to their opening", () => {
    const rare = "Caro-Kann Defense Exchange Variation";
    const games = [
        played({ result: "won" }),
        played(),
        played(),
        played({ opening: rare }, "600"),
        played({ opening: "Slav Defense" }),
    ];
    expect(statsByTimeControl(games).map((r) => [r.name, r.games])).toEqual([
        ["15+10", 4],
        ["10 min", 1],
    ]);
    const rows = statsByOpening(games, "black");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: "Caro-Kann Defense Advance Variation", games: 3 });
    expect(rows[0].won).toBeCloseTo(1 / 3);
});
