import { expect, test } from "vitest";
import { type Eval, explainMove, gradeMove } from "./explain";

const score = (cp: number, line: string[], mate: number | null = null): Eval => ({
    cp,
    mate,
    line,
});

test("grades by lost winning chances", () => {
    expect(gradeMove(score(0, []), score(-10, []))).toBeNull();
    expect(gradeMove(score(0, []), score(-300, []))).toBe("blunder");
    expect(gradeMove(score(500, []), score(0, []))).toBe("missed win");
});

test("says when a piece moves to a square where it can be taken", () => {
    const e = explainMove(
        "4k3/8/3p4/8/8/5N2/8/4K3 w - - 0 1",
        "f3e5",
        score(200, ["e1e2", "e8e7"]),
        score(-200, ["d6e5", "e1e2"]),
        false,
    )!;
    expect(e.idea).toBe("Hanging piece");
    expect(e.why).toContain("takes your knight on e5, and nothing can take back");
});

test("names a fork", () => {
    const e = explainMove(
        "r3k3/8/8/3N4/8/8/4K3/8 b - - 0 1",
        "e8f8",
        score(300, ["e8d7", "e2e3"]),
        score(-300, ["d5c7", "a8b8", "e2e3"]),
        false,
    );
    // The king has left e8, so there is no fork to claim.
    expect(e?.idea).not.toBe("Fork");

    const fork = explainMove(
        "r3k3/p7/8/3N4/8/8/4K3/8 b - - 0 1",
        "a7a6",
        score(200, ["e8d7", "e2e3"]),
        score(-300, ["d5c7", "e8d7", "c7a8", "d7c6"]),
        false,
    )!;
    expect(fork.idea).toBe("Fork");
    expect(fork.why).toContain("your king on e8 and your rook on a8");
    expect(fork.why).toContain("You lose a rook");
    expect(fork.why).toContain("already threatened");
});

test("explains a mate that was allowed on the back rank", () => {
    const e = explainMove(
        "4r1k1/5ppp/8/8/8/8/R4PPP/6K1 w - - 0 1",
        "a2a7",
        score(0, ["h2h3", "g8f8"]),
        score(-1000, ["e8e1"], -1),
        false,
    )!;
    expect(e.idea).toBe("Back-rank mate");
    expect(e.why).toContain("Re1# is checkmate");
});

test("does not claim a lost piece when there is none", () => {
    const e = explainMove(
        "4k3/pp3ppp/8/8/8/8/PP3PPP/4K3 w - - 0 1",
        "h2h3",
        score(100, ["e1d2", "e8d7"]),
        score(-20, ["e8d7", "e1d2"]),
        false,
    )!;
    expect(e.idea).toBe("Pawn ending");
    expect(e.why).not.toMatch(/lose|takes/);
});
