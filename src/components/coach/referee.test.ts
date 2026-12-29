import { expect, test } from "vitest";
import type { Verdict } from "./lessons";
import { PlayOutReferee } from "./referee";

const none = { cp: 0, mate: null, line: [] };
const verdict = (after: number): Verdict => ({
    before: 500,
    after,
    best: "a2a3",
    holds: true,
    replies: [],
    evals: [none, none],
});

test("dropping below one pawn ahead fails", () => {
    const referee = new PlayOutReferee();
    expect(referee.check("fen", "a2a4", verdict(100))).toBeNull();
    expect(referee.check("fen", "a2a4", verdict(99))).toMatchObject({
        won: false,
        how: "slipped",
        better: "a2a3",
    });
});

test("eight moves in a row at seven pawns ahead passes", () => {
    const referee = new PlayOutReferee();
    for (let i = 0; i < 7; i++) referee.check("fen", "a2a4", verdict(700));
    expect(referee.check("fen", "a2a4", verdict(699))).toBeNull();
    for (let i = 0; i < 7; i++) {
        expect(referee.check("fen", "a2a4", verdict(900))).toBeNull();
    }
    expect(referee.check("fen", "a2a4", verdict(900))).toEqual({ won: true, how: "kept" });
});
