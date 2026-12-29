import type { Color } from "chessops";
import { z } from "zod";
import { positionFromFen } from "@/utils/chessops";
import { harmonicMean } from "@/utils/misc";
import { getGamePhases } from "@/utils/phase";
import { getAccuracy } from "@/utils/score";
import { type Eval, explainMove, type Explanation, type Grade, gradeMove } from "./explain";

export const PHASES = ["opening", "middlegame", "endgame"] as const;
export type Phase = (typeof PHASES)[number];

const phaseSchema = z.object({ accuracy: z.number(), moves: z.number(), slips: z.number() });

export const reportSchema = z.object({
    color: z.enum(["white", "black"]),
    result: z.enum(["won", "drawn", "lost"]),
    opponent: z.string(),
    opponentRating: z.number().nullable(),
    opening: z.string().nullable(),
    accuracy: z.number(),
    opponentAccuracy: z.number(),
    grades: z.object({
        blunder: z.number(),
        mistake: z.number(),
        inaccuracy: z.number(),
        "missed win": z.number(),
    }),
    /** What went wrong in each blunder, mistake and missed win. */
    ideas: z.array(z.string()),
    phases: z.object({
        opening: phaseSchema.nullable(),
        middlegame: phaseSchema.nullable(),
        endgame: phaseSchema.nullable(),
    }),
});
export type Report = z.infer<typeof reportSchema>;

const evalSchema = z.object({
    cp: z.number(),
    mate: z.number().nullable(),
    line: z.array(z.string()),
});

/** Everything the review page needs, kept in one file a game. */
export const reviewSchema = z.object({
    url: z.string(),
    color: z.enum(["white", "black"]),
    fens: z.array(z.string()),
    moves: z.array(z.string()),
    evals: z.array(evalSchema),
    /** Were the learner's mistakes looked at for longer? */
    deep: z.boolean(),
});
export type Review = z.infer<typeof reviewSchema>;

/** "Caro-Kann Defense Advance Variation" from a chess.com opening link. */
export function openingName(url: string | undefined): string | null {
    const slug = url?.split("/openings/")[1]?.split(/-(?:with-)?\d+[.-]|\.\.\./)[0];
    if (!slug) return null;
    return slug
        .replace(/-/g, " ")
        .replace("Caro Kann", "Caro-Kann")
        .replace(
            /\b(Queen|King|Bishop|Knight)s\b(?= (?:Pawn|Gambit|Indian|Knight|Bishop|Opening|Fianchetto))/g,
            "$1’s",
        )
        .trim();
}

export function openingFamily(name: string) {
    return (
        name.match(/^Queen’s Gambit (?:Declined|Accepted)/)?.[0] ??
        name.match(/^.*?\b(?:Defense|Opening|Gambit|Game|System|Attack)\b/)?.[0] ??
        name
    );
}

/** "900+10" as players say it: 15+10. */
export function timeControlName(control: string) {
    const [base, increment] = control.split("+").map(Number);
    if (!base) return control;
    const minutes = base % 60 === 0 ? base / 60 : (base / 60).toFixed(1);
    return increment ? `${minutes}+${increment}` : `${minutes} min`;
}

function phaseFinder(fens: string[]) {
    const boards = fens.flatMap((fen) => positionFromFen(fen)[0] ?? []);
    const { middlegamePly, endgamePly } = getGamePhases(boards);
    return (ply: number): Phase => {
        if (endgamePly !== null && ply >= endgamePly) return "endgame";
        return middlegamePly !== null && ply >= middlegamePly ? "middlegame" : "opening";
    };
}

const turnOf = (fen: string): Color => (fen.split(" ")[1] === "w" ? "white" : "black");

function accuracyOf(review: Review, ply: number) {
    const score = (e: Eval) => ({ type: "cp", value: e.cp }) as const;
    const [before, after] = [review.evals[ply], review.evals[ply + 1]];
    // Scores are from the learner's side, so the opponent is "black" here.
    const side = turnOf(review.fens[ply]) === review.color ? "white" : "black";
    return getAccuracy(score(before), score(after), side);
}

export type Slip = { ply: number; grade: Grade; explanation: Explanation };

/** The learner's inaccuracies and worse, in the order they were played. */
export function findSlips(review: Review): Slip[] {
    const phase = phaseFinder(review.fens);
    return review.moves.flatMap((move, ply) => {
        if (turnOf(review.fens[ply]) !== review.color) return [];
        const [before, after] = [review.evals[ply], review.evals[ply + 1]];
        if (!gradeMove(before, after)) return [];
        const explanation = explainMove(
            review.fens[ply],
            move,
            before,
            after,
            phase(ply) === "opening",
        );
        return explanation ? [{ ply, grade: explanation.grade, explanation }] : [];
    });
}

export function buildReport(
    game: Pick<Report, "color" | "result" | "opponent" | "opponentRating" | "opening">,
    review: Review,
): Report {
    const phase = phaseFinder(review.fens);
    const slips = findSlips(review);
    const serious = slips.filter((s) => s.grade !== "inaccuracy");
    const plies = review.moves.map((_, i) => i);
    const mine = plies.filter((i) => turnOf(review.fens[i]) === review.color);
    const theirs = plies.filter((i) => turnOf(review.fens[i]) !== review.color);
    // The harmonic mean alone lets one blunder sink a whole game, so average it with the mean.
    const accuracy = (list: number[]) => {
        if (!list.length) return 100;
        const each = list.map((i) => accuracyOf(review, i));
        const mean = each.reduce((sum, a) => sum + a, 0) / each.length;
        return (harmonicMean(each) + mean) / 2;
    };
    const count = (grade: Grade) => slips.filter((s) => s.grade === grade).length;
    const inPhase = (name: Phase) => {
        const list = mine.filter((i) => phase(i) === name);
        if (!list.length) return null;
        return {
            accuracy: accuracy(list),
            moves: list.length,
            slips: serious.filter((s) => phase(s.ply) === name).length,
        };
    };
    return {
        color: game.color,
        result: game.result,
        opponent: game.opponent,
        opponentRating: game.opponentRating,
        opening: game.opening,
        accuracy: accuracy(mine),
        opponentAccuracy: accuracy(theirs),
        grades: {
            blunder: count("blunder"),
            mistake: count("mistake"),
            inaccuracy: count("inaccuracy"),
            "missed win": count("missed win"),
        },
        ideas: serious.map((s) => s.explanation.idea),
        phases: {
            opening: inPhase("opening"),
            middlegame: inPhase("middlegame"),
            endgame: inPhase("endgame"),
        },
    };
}

type Counted = { report: Report; timeControl: string };
export type Row = { name: string; games: number; won: number; accuracy: number };

const MIN_GAMES = 3;

function toRow(name: string, games: { won: boolean; accuracy: number }[]): Row {
    return {
        name,
        games: games.length,
        won: games.filter((g) => g.won).length / games.length,
        accuracy: games.reduce((sum, g) => sum + g.accuracy, 0) / games.length,
    };
}

function group<T>(list: T[], key: (item: T) => string) {
    const groups = new Map<string, T[]>();
    for (const item of list) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
    return groups;
}

export function statsByPhase(games: Counted[]) {
    return PHASES.flatMap((name) => {
        const parts = games.flatMap((g) => g.report.phases[name] ?? []);
        const moves = parts.reduce((n, p) => n + p.moves, 0);
        if (!moves) return [];
        return {
            name,
            games: parts.length,
            accuracy: parts.reduce((sum, p) => sum + p.accuracy * p.moves, 0) / moves,
            /** Blunders, mistakes and missed wins in every 100 moves. */
            slips: (parts.reduce((n, p) => n + p.slips, 0) / moves) * 100,
        };
    });
}

export function statsByTimeControl(games: Counted[]): Row[] {
    return [...group(games, (g) => g.timeControl)]
        .map(([control, list]) =>
            toRow(
                timeControlName(control),
                list.map((g) => ({
                    won: g.report.result === "won",
                    accuracy: g.report.accuracy,
                })),
            ),
        )
        .sort((a, b) => b.games - a.games);
}

/** Lines played often enough to judge. Rare lines count towards their opening instead. */
export function statsByOpening(games: Counted[], color: Color): Row[] {
    const known = games.flatMap(({ report }) =>
        report.color === color && report.opening && report.phases.opening
            ? [
                  {
                      name: report.opening,
                      won: report.result === "won",
                      accuracy: report.phases.opening.accuracy,
                  },
              ]
            : [],
    );
    const lines = group(known, (g) => g.name);
    const named = group(known, (g) =>
        lines.get(g.name)!.length >= MIN_GAMES ? g.name : `${openingFamily(g.name)}, other lines`,
    );
    return [...named]
        .filter(([, list]) => list.length >= MIN_GAMES)
        .map(([name, list]) => toRow(name, list))
        .sort((a, b) => b.games - a.games);
}

export function commonIdeas(games: Counted[]) {
    const all = games.flatMap((g) => g.report.ideas);
    return [...group(all, (idea) => idea)]
        .map(([idea, list]) => ({ idea, count: list.length }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 6);
}
