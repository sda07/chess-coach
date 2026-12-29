import { INITIAL_FEN } from "chessops/fen";
import { expect, test } from "vitest";
import type { MoveAnalysis } from "@/bindings";
import {
    addGame,
    type ChesscomGame,
    type CoachData,
    type CoachGame,
    dueLessons,
    findLessonPlies,
    finishedScore,
    isFinished,
    judgeMove,
    leftToday,
    needsPromotion,
    newLesson,
    normalizeMove,
    parseGame,
    pawns,
    playMove,
    recordResult,
    trackedWins,
} from "./lessons";

const STALEMATE = "7k/5Q2/6K1/8/8/8/8/8 b - - 0 1";

/** A white game whose own moves are at even plies. */
function game(plies: number, change: Partial<CoachGame> = {}): CoachGame {
    return {
        url: "game/1",
        endTime: 100,
        timeControl: "900+10",
        color: "white",
        won: false,
        result: "lost",
        opponent: "other",
        opponentRating: null,
        opening: null,
        fens: Array.from({ length: plies + 1 }, (_, i) => `x ${i % 2 ? "b" : "w"} -`),
        moves: Array(plies).fill("e2e4"),
        ...change,
    };
}

function line(cp: number, uci: string) {
    return { score: { value: { type: "cp", value: cp }, wdl: null }, uciMoves: [uci] };
}
function analysis(...positions: ReturnType<typeof line>[][]) {
    return positions.map((best) => ({ best })) as unknown as MoveAnalysis[];
}

function coach(change: Partial<CoachData> = {}): CoachData {
    return {
        username: "someone",
        opponentElo: 1500,
        games: {},
        lessons: [],
        ...change,
    };
}

test("reads a game, its result and castling", () => {
    const raw: ChesscomGame = {
        url: "game/1",
        pgn: "1. e4 {[%clk 0:14:59]} 1... e5 2. Nf3 Nc6 3. Bc4 Bc5 4. O-O 1-0",
        time_control: "900+10",
        time_class: "rapid",
        end_time: 5,
        rules: "chess",
        white: { username: "SomeOne", result: "win" },
        black: { username: "other", result: "resigned" },
    };
    const parsed = parseGame(raw, "someone")!;
    expect(parsed).toMatchObject({ color: "white", won: true });
    expect(parsed.moves.at(-1)).toBe("e1h1");
    expect(parsed.fens).toHaveLength(8);
    expect(parseGame(raw, "other")).toMatchObject({ color: "black", won: false });
});

test("finds moves that throw away a three pawn lead, worst first, two at most", () => {
    const scores = [400, 100, 500, -200, 600, 0, 350, 340];
    expect(findLessonPlies(game(7), scores)).toEqual([2, 4]);
    expect(findLessonPlies(game(7, { won: true }), scores)).toEqual([2, 4]);
});

test("finds a lead that slides away, only after its peak and only if not won", () => {
    const scores = [250, 100, 400, 280, 280, 150, 200, 190];
    expect(findLessonPlies(game(7), scores)).toEqual([4]);
    expect(findLessonPlies(game(7, { won: true }), scores)).toEqual([]);
});

test("ignores the opponent's mistakes and games without a lead", () => {
    expect(findLessonPlies(game(3), [0, 0, 299, 0])).toEqual([]);
    expect(findLessonPlies(game(3), [0, 400, 400, 390])).toEqual([]);
});

test("scores finished positions", () => {
    expect(finishedScore(STALEMATE, "white")).toBe(0);
    const mate = "7k/6Q1/6K1/8/8/8/8/8 b - - 0 1";
    expect(finishedScore(mate, "white")).toBe(1000);
    expect(finishedScore(mate, "black")).toBe(-1000);
    expect(finishedScore(INITIAL_FEN, "white")).toBeNull();
});

test("judges any move that keeps the lead as holding", () => {
    const before = [line(420, "d2d4"), line(400, "e2e4")];
    const reply = [line(390, "e7e5"), line(410, "c7c5"), line(700, "a7a6")];
    const verdict = judgeMove(INITIAL_FEN, "e2e4", analysis(before, reply), "white");
    expect(verdict).toMatchObject({ holds: true, best: "d2d4", replies: ["e7e5", "c7c5"] });

    const lost = judgeMove(INITIAL_FEN, "e2e4", analysis(before, [line(120, "e7e5")]), "white");
    expect(lost.holds).toBe(false);
});

test("a stalemating move does not hold", () => {
    const fen = "7k/8/6K1/8/8/8/8/5Q2 w - - 0 1";
    const verdict = judgeMove(fen, "f1f7", analysis([line(900, "f1f8")]), "white");
    expect(verdict).toMatchObject({ holds: false, after: 0, replies: [] });
});

test("a mating move holds", () => {
    const fen = "7k/8/6K1/8/8/8/8/5Q2 w - - 0 1";
    const mate = analysis([
        {
            score: { value: { type: "mate", value: 1 }, wdl: null },
            uciMoves: ["f1f8"],
        } as unknown as ReturnType<typeof line>,
    ]);
    expect(judgeMove(fen, "f1f8", mate, "white")).toMatchObject({ holds: true, after: 1000 });
});

test("two wins in a row finish a lesson and a fail starts it over", () => {
    const lesson = newLesson(game(1), 0, "2026-12-30");
    const won = recordResult(lesson, true, "2026-12-30");
    expect(won).toMatchObject({ wins: 1, due: "2027-01-02" });
    const failed = recordResult(won, false, "2027-01-02");
    expect(failed).toMatchObject({ wins: 0, due: "2027-01-03" });
    expect(isFinished(recordResult(failed, true, "2027-01-03"))).toBe(false);
    expect(isFinished(recordResult(won, true, "2027-01-02"))).toBe(true);
});

test("gives two lessons a day, returning ones first", () => {
    const base = newLesson(game(1), 0, "2026-12-30");
    const lessons = [
        { ...base, id: "old", gameDate: "2026-12-01" },
        { ...base, id: "new", gameDate: "2026-12-29" },
        { ...base, id: "back", gameDate: "2026-11-01", lastTried: "2026-12-29" },
        { ...base, id: "later", due: "2026-12-31" },
        { ...base, id: "finished", wins: 2 },
    ];
    expect(dueLessons(lessons, "2026-12-30").map((l) => l.id)).toEqual(["back", "new", "old"]);
    expect(leftToday(lessons, "2026-12-30")).toBe(2);
    const tried = lessons.map((l) => (l.id === "back" ? recordResult(l, true, "2026-12-30") : l));
    expect(leftToday(tried, "2026-12-30")).toBe(1);
});

test("adds a checked game and its lessons", () => {
    const g = game(3);
    const data = addGame(coach(), g, true, [newLesson(g, 0, "2026-12-30")]);
    expect(data.games).toEqual({
        "game/1": { endTime: 100, timeControl: "900+10", ahead: true, won: false },
    });
    expect(data.lessons).toHaveLength(1);
});

test("counts wins only in 15+10 games that were ahead", () => {
    const entry = { endTime: 1, timeControl: "900+10", ahead: true, won: true };
    const games = {
        a: entry,
        b: { ...entry, won: false },
        c: { ...entry, timeControl: "600" },
        d: { ...entry, ahead: false },
    };
    expect(trackedWins(coach({ games }))).toEqual({ won: 1, total: 2 });
});

test("handles moves as the board sends them", () => {
    const castle = "4k3/8/8/8/8/8/8/4K2R w K - 0 1";
    expect(normalizeMove(castle, "e1g1")).toBe("e1h1");
    expect(playMove(castle, "e1h1")).toContain("5RK1");
    expect(needsPromotion("8/P6k/8/8/8/8/8/K7 w - - 0 1", "a7a8")).toBe(true);
    expect(needsPromotion(castle, "h1h8")).toBe(false);
    expect([pawns(423), pawns(-50), pawns(2), pawns(1000)]).toEqual(["+4.2", "−0.5", "0.0", "+10"]);
});
