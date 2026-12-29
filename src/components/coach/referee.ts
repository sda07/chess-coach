import type { Verdict } from "./lessons";

export type PlayOutResult =
    | { won: true; how: "mate" | "kept" }
    | { won: false; how: "mate" | "draw" }
    | { won: false; how: "slipped"; fen: string; move: string; better: string };

const CRUSHING = 700;
const CRUSHING_MOVES = 8;
const LEAD_GONE = 100;

/** Decides the play-out before the game ends, after each of the learner's moves. */
export class PlayOutReferee {
    private crushing = 0;

    check(fen: string, move: string, { after, best }: Verdict): PlayOutResult | null {
        if (after < LEAD_GONE) return { won: false, how: "slipped", fen, move, better: best };
        this.crushing = after >= CRUSHING ? this.crushing + 1 : 0;
        return this.crushing >= CRUSHING_MOVES ? { won: true, how: "kept" } : null;
    }
}
