import { type Color, isNormal, parseUci } from "chessops";
import { makeFen } from "chessops/fen";
import { parsePgn, startingPosition } from "chessops/pgn";
import { makeSan, parseSan } from "chessops/san";
import dayjs from "dayjs";
import { z } from "zod";
import type { MoveAnalysis } from "@/bindings";
import { uciNormalize } from "@/utils/chess";
import { positionFromFen } from "@/utils/chessops";
import { getWinChance, normalizeScore } from "@/utils/score";
import type { Eval } from "./explain";
import { openingName, type Report, reportSchema } from "./report";

/** Centipawns, always from the learner's side. */
const AHEAD = 300;
const STILL_AHEAD = 150;
const MAX_PER_GAME = 2;
const PER_DAY = 2;
const WINS_TO_FINISH = 2;
/** The headline number compares one time control only, over the latest games. */
export const TRACKED_TIME_CONTROL = "900+10";
const TRACKED_GAMES = 40;

export const lessonSchema = z.object({
    id: z.string(),
    gameDate: z.string(),
    color: z.enum(["white", "black"]),
    fen: z.string(),
    played: z.string(),
    wins: z.number(),
    due: z.string(),
    lastTried: z.string().nullable(),
});
export type Lesson = z.infer<typeof lessonSchema>;

export const coachDataSchema = z.object({
    username: z.string(),
    opponentElo: z.number(),
    games: z.record(
        z.string(),
        z.object({
            endTime: z.number(),
            timeControl: z.string(),
            ahead: z.boolean(),
            won: z.boolean(),
            /** Missing on games checked before version 1.1. */
            report: reportSchema.optional(),
        }),
    ),
    lessons: z.array(lessonSchema),
});
export type GameRecord = CoachData["games"][string];
export type CoachData = z.infer<typeof coachDataSchema>;

export const chesscomGameSchema = z.object({
    url: z.string(),
    pgn: z.string().nullish(),
    time_control: z.string(),
    time_class: z.string(),
    end_time: z.number(),
    rules: z.string(),
    white: z.object({ username: z.string(), result: z.string(), rating: z.number().optional() }),
    black: z.object({ username: z.string(), result: z.string(), rating: z.number().optional() }),
});
export type ChesscomGame = z.infer<typeof chesscomGameSchema>;

export type CoachGame = {
    url: string;
    endTime: number;
    timeControl: string;
    color: Color;
    won: boolean;
    result: "won" | "drawn" | "lost";
    opponent: string;
    opponentRating: number | null;
    opening: string | null;
    /** One more position than there are moves. */
    fens: string[];
    moves: string[];
};

export function parseGame(game: ChesscomGame, username: string): CoachGame | null {
    const parsed = parsePgn(game.pgn ?? "")[0];
    if (!parsed) return null;
    const pos = startingPosition(parsed.headers).unwrap(
        (p) => p,
        () => null,
    );
    if (!pos) return null;

    const fens = [makeFen(pos.toSetup())];
    const moves: string[] = [];
    for (const node of parsed.moves.mainline()) {
        const move = parseSan(pos, node.san);
        if (!move) return null;
        moves.push(uciNormalize(pos as Parameters<typeof uciNormalize>[0], move));
        pos.play(move);
        fens.push(makeFen(pos.toSetup()));
    }

    const color = game.white.username.toLowerCase() === username.toLowerCase() ? "white" : "black";
    const opponent = game[color === "white" ? "black" : "white"];
    const won = game[color].result === "win";
    return {
        url: game.url,
        endTime: game.end_time,
        timeControl: game.time_control,
        color,
        won,
        result: won ? "won" : opponent.result === "win" ? "lost" : "drawn",
        opponent: opponent.username,
        opponentRating: opponent.rating ?? null,
        opening: openingName(parsed.headers.get("ECOUrl")),
        fens,
        moves,
    };
}

/** Score of a finished position, which the engine does not analyse. Null if play goes on. */
export function finishedScore(fen: string, color: Color): number | null {
    const outcome = positionFromFen(fen)[0]?.outcome();
    if (!outcome) return null;
    if (!outcome.winner) return 0;
    return outcome.winner === color ? 1000 : -1000;
}

const LINE_LENGTH = 10;

export function evaluate(fens: string[], analysis: MoveAnalysis[], color: Color): Eval[] {
    return fens.map((fen, i) => {
        const finished = finishedScore(fen, color);
        if (finished !== null) return { cp: finished, mate: null, line: [] };
        const best = analysis[i]?.best[0];
        if (!best) throw new Error("Stockfish returned no score");
        const { type, value } = best.score.value;
        return {
            cp: normalizeScore(best.score.value, color),
            mate: type === "mate" ? (color === "white" ? value : -value) : null,
            line: best.uciMoves.slice(0, LINE_LENGTH),
        };
    });
}

export function scorePositions(fens: string[], analysis: MoveAnalysis[], color: Color): number[] {
    return evaluate(fens, analysis, color).map((e) => e.cp);
}

export function winChanceLoss(before: number, after: number) {
    return getWinChance(before) - getWinChance(after);
}

function ownPlies(game: CoachGame) {
    return game.moves.map((_, i) => i).filter((i) => game.fens[i].split(" ")[1] === game.color[0]);
}

export function wasAhead(game: CoachGame, scores: number[]) {
    return ownPlies(game).some((i) => scores[i] >= AHEAD);
}

/** Is this move, on these scores, one the learner should replay? */
export function isLessonMove(before: number, after: number) {
    const loss = winChanceLoss(before, after);
    return before >= AHEAD ? loss >= 20 : before >= STILL_AHEAD && loss >= 10;
}

/** Plies where a winning position slipped, worst first. */
export function findLessonPlies(game: CoachGame, scores: number[]): number[] {
    const plies = ownPlies(game);
    const loss = (i: number) => winChanceLoss(scores[i], scores[i + 1]);
    const worstFirst = (list: number[]) => list.sort((a, b) => loss(b) - loss(a));
    const slips = (list: number[]) => list.filter((i) => isLessonMove(scores[i], scores[i + 1]));

    const thrown = slips(plies.filter((i) => scores[i] >= AHEAD));
    if (thrown.length > 0) return worstFirst(thrown).slice(0, MAX_PER_GAME);
    if (game.won || !wasAhead(game, scores)) return [];

    // No single throwaway: look for the move that let the lead slide after its peak.
    const peak = plies.reduce((a, b) => (scores[b] > scores[a] ? b : a));
    const slides = slips(plies.filter((i) => i > peak && scores[i] < AHEAD));
    return worstFirst(slides).slice(0, 1);
}

export function newLesson(game: CoachGame, ply: number, today: string): Lesson {
    return {
        id: `${game.url}#${ply}`,
        gameDate: dayjs.unix(game.endTime).format("YYYY-MM-DD"),
        color: game.color,
        fen: game.fens[ply],
        played: game.moves[ply],
        wins: 0,
        due: today,
        lastTried: null,
    };
}

export function addGame(
    data: CoachData,
    game: CoachGame,
    ahead: boolean,
    lessons: Lesson[],
    report?: Report,
): CoachData {
    return {
        ...data,
        games: {
            ...data.games,
            [game.url]: {
                endTime: game.endTime,
                timeControl: game.timeControl,
                ahead,
                won: game.won,
                report,
            },
        },
        lessons: [
            ...data.lessons,
            ...lessons.filter((l) => !data.lessons.some((d) => d.id === l.id)),
        ],
    };
}

export function isFinished(lesson: Lesson) {
    return lesson.wins >= WINS_TO_FINISH;
}

export function recordResult(lesson: Lesson, won: boolean, today: string): Lesson {
    return {
        ...lesson,
        wins: won ? lesson.wins + 1 : 0,
        due: dayjs(today)
            .add(won ? 3 : 1, "day")
            .format("YYYY-MM-DD"),
        lastTried: today,
    };
}

/** Due lessons, returning ones first, then the newest games. */
export function dueLessons(lessons: Lesson[], today: string): Lesson[] {
    return lessons
        .filter((l) => !isFinished(l) && l.due <= today)
        .sort(
            (a, b) =>
                Number(b.lastTried !== null) - Number(a.lastTried !== null) ||
                b.gameDate.localeCompare(a.gameDate),
        );
}

export function leftToday(lessons: Lesson[], today: string): number {
    const tried = lessons.filter((l) => l.lastTried === today).length;
    return Math.min(Math.max(0, PER_DAY - tried), dueLessons(lessons, today).length);
}

export function trackedWins(data: CoachData): { won: number; total: number } {
    const games = Object.values(data.games)
        .filter((g) => g.ahead && g.timeControl === TRACKED_TIME_CONTROL)
        .sort((a, b) => b.endTime - a.endTime)
        .slice(0, TRACKED_GAMES);
    return { won: games.filter((g) => g.won).length, total: games.length };
}

export type Verdict = {
    before: number;
    after: number;
    best: string;
    holds: boolean;
    /** Replies that are about as strong as the strongest, best first. */
    replies: string[];
    /** Before and after the move, with the best play from each. */
    evals: [Eval, Eval];
};

/** `analysis` covers the position before and after `move`. */
export function judgeMove(
    fen: string,
    move: string,
    analysis: MoveAnalysis[],
    color: Color,
): Verdict {
    const after = playMove(fen, move);
    const [evalBefore, evalAfter] = evaluate([fen, after], analysis, color);
    const scoreBefore = evalBefore.cp;
    const scoreAfter = evalAfter.cp;
    const best = normalizeMove(fen, analysis[0].best[0].uciMoves[0]);
    const answers = finishedScore(after, color) === null ? analysis[1].best : [];
    const replies = answers
        .filter(
            (a) =>
                winChanceLoss(normalizeScore(a.score.value, color), scoreAfter) < 5 &&
                a.uciMoves[0],
        )
        .map((a) => normalizeMove(after, a.uciMoves[0]));
    return {
        before: scoreBefore,
        after: scoreAfter,
        best,
        holds:
            move === best ||
            (scoreAfter >= STILL_AHEAD && winChanceLoss(scoreBefore, scoreAfter) < 10),
        replies,
        evals: [evalBefore, evalAfter],
    };
}

function position(fen: string) {
    const [pos] = positionFromFen(fen);
    if (!pos) throw new Error(`Invalid position: ${fen}`);
    return pos;
}

export function normalizeMove(fen: string, uci: string) {
    const move = parseUci(uci);
    return move ? uciNormalize(position(fen), move) : uci;
}

export function playMove(fen: string, uci: string) {
    const pos = position(fen);
    pos.play(parseUci(uci)!);
    return makeFen(pos.toSetup());
}

export function sanOf(fen: string, uci: string) {
    return makeSan(position(fen), parseUci(uci)!);
}

export function needsPromotion(fen: string, uci: string) {
    const move = parseUci(uci);
    if (!move || !isNormal(move)) return false;
    const rank = uci[3];
    return position(fen).board.get(move.from)?.role === "pawn" && (rank === "8" || rank === "1");
}

/** Pawns with a sign, such as +4.2. */
export function pawns(score: number) {
    const value = (Math.abs(score) / 100).toFixed(Math.abs(score) >= 1000 ? 0 : 1);
    if (value === "0.0") return "0.0";
    return `${score < 0 ? "−" : "+"}${value}`;
}
