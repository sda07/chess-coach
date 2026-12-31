import { materialAfter, walk } from "./explain";
import type { Verdict } from "./lessons";

/** A lesson is one line of this many of the learner's moves. */
export const LINE_MOVES = 4;

/** How much worse than the best move still passes, in centipawns. */
const TOLERANCE = 75;
/** This far ahead, any move that stays this far ahead passes. */
const FAR_AHEAD = 700;

/** Can the opponent win material straight away, in a way the best move would have avoided? */
function hangs(fen: string, move: string, { evals: [before, after] }: Verdict) {
    const mine = walk(fen, [move, ...after.line]);
    if (!mine[0]) return false;
    const me = mine[0].before.turn;
    const lost = materialAfter(mine, me, 3).net;
    return lost <= -1 && materialAfter(walk(fen, before.line), me, 3).net - lost >= 1;
}

export function passes(fen: string, move: string, verdict: Verdict): boolean {
    if (move === verdict.best) return true;
    if (verdict.before >= FAR_AHEAD) return verdict.after >= FAR_AHEAD;
    return verdict.after >= verdict.before - TOLERANCE && !hangs(fen, move, verdict);
}
