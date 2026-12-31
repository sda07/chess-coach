import { expect, test } from "vitest";
import type { Verdict } from "./lessons";
import { passes } from "./line";

// White knight on f3, black pawn on d6: Ne5 can be taken for free.
const FEN = "4k3/8/3p4/8/8/5N2/8/4K3 w - - 0 1";

function verdict(before: number, after: number, reply: string[], best = "e1e2"): Verdict {
    return {
        before,
        after,
        best,
        holds: true,
        replies: reply.slice(0, 1),
        evals: [
            { cp: before, mate: null, line: [best, "e8e7"] },
            { cp: after, mate: null, line: reply },
        ],
    };
}

test("a move within three quarters of a pawn of the best passes", () => {
    expect(passes(FEN, "f3d4", verdict(300, 225, ["e8e7"]))).toBe(true);
    expect(passes(FEN, "f3d4", verdict(300, 224, ["e8e7"]))).toBe(false);
});

test("the best move passes whatever the second look says", () => {
    expect(passes(FEN, "e1e2", verdict(300, 100, ["e8e7"]))).toBe(true);
});

test("a move that leaves a piece hanging fails", () => {
    expect(passes(FEN, "f3e5", verdict(300, 250, ["d6e5", "e1e2"]))).toBe(false);
});

test("far ahead, staying far ahead is enough", () => {
    expect(passes(FEN, "f3e5", verdict(1000, 700, ["d6e5"]))).toBe(true);
    expect(passes(FEN, "f3d4", verdict(1000, 699, ["e8e7"]))).toBe(false);
});
