import {
    attacks,
    between,
    type Chess,
    type Color,
    isNormal,
    makeSquare,
    type NormalMove,
    opposite,
    parseUci,
    type Piece,
    type Role,
    type Square,
    squareFile,
    squareRank,
} from "chessops";
import { makeFen } from "chessops/fen";
import { makeSan } from "chessops/san";
import { positionFromFen } from "@/utils/chessops";
import { getWinChance } from "@/utils/score";

/** One engine verdict, from the learner's side. */
export type Eval = {
    cp: number;
    /** Moves to mate: positive when the learner mates, negative when mated. */
    mate: number | null;
    /** Best play from here, as UCI moves. */
    line: string[];
};

export type Grade = "blunder" | "mistake" | "inaccuracy" | "missed win";
export type Explanation = {
    grade: Grade;
    /** Short name of what went wrong, such as Fork. */
    idea: string;
    /** What the move allows or gives up. */
    why: string;
    /** The better move and what it does. */
    better: string;
    /** What to look for next time. */
    habit: string;
};

const VALUE: Record<Role, number> = {
    pawn: 1,
    knight: 3,
    bishop: 3,
    rook: 5,
    queen: 9,
    king: 100,
};

const HABITS = {
    mate: "Before every move, look at each check your opponent will have.",
    missedMate: "When you are attacking, go through every check first.",
    hanging: "Before you let go of a piece, ask what your opponent can take.",
    guard: "Before you move a piece, ask what it was guarding.",
    ignored: "Ask what your opponent’s last move threatens before you make your own plan.",
    fork: "Look for squares where one enemy piece could hit two of yours.",
    line: "Watch for your pieces standing on one line with your king or queen.",
    missed: "On every move, look at your own checks and captures before quiet moves.",
    recapture: "When something is taken, first look at ways to take back.",
    winning: "When you are ahead, trade pieces and stop threats before you grab more.",
    king: "Keep the pawns in front of your king at home unless you must move them.",
    develop: "In the opening, bring out each piece once and castle before you attack.",
    quiet: "When nothing is under attack, improve the piece that is doing the least.",
    pawnEnding: "In a king and pawn ending, count the moves for both sides before you push.",
    trade: "When you are ahead, look for a queen trade before anything else.",
    passed: "Stop a passed pawn early, before it gets close to queening.",
} as const;

/** Longer mates are real but teach less than the piece that falls on the way. */
const MATE_IN_SIGHT = 4;

type Tactic = {
    idea: string;
    text: string;
    square: Square | null;
    role?: Role;
    free?: boolean;
    habit: keyof typeof HABITS;
};
export type Step = {
    before: Chess;
    move: NormalMove;
    san: string;
    after: Chess;
    fenAfter: string;
};

export function gradeMove(before: Eval, after: Eval): Grade | null {
    const loss = getWinChance(before.cp) - getWinChance(after.cp);
    if (loss < 5) return null;
    // Winning, and now roughly level: the chance went, but the game did not.
    if (before.cp >= 300 && after.cp < 150 && after.cp > -150) return "missed win";
    if (loss >= 20) return "blunder";
    return loss >= 10 ? "mistake" : "inaccuracy";
}

/** Plays a line out, stopping at anything that is not a legal move. */
export function walk(fen: string, line: string[]): Step[] {
    const steps: Step[] = [];
    let [pos] = positionFromFen(fen);
    for (const uci of line) {
        const move = parseUci(uci);
        if (!pos || !move || !isNormal(move) || !pos.isLegal(move)) break;
        const after: Chess = pos.clone();
        after.play(move);
        steps.push({
            before: pos,
            move,
            san: makeSan(pos, move),
            after,
            fenAfter: makeFen(after.toSetup()),
        });
        pos = after;
    }
    return steps;
}

function captured({ before, move }: Step): Piece | undefined {
    const target = before.board.get(move.to);
    const mover = before.board.get(move.from);
    // Castling is written as the king taking its own rook.
    if (target) return target.color === before.turn ? undefined : target;
    if (mover?.role === "pawn" && squareFile(move.from) !== squareFile(move.to)) {
        return { role: "pawn", color: opposite(before.turn) };
    }
}

function isForcing(step: Step) {
    return captured(step) !== undefined || step.move.promotion !== undefined;
}

type Material = { gained: Role[]; lost: Role[]; net: number; plies: number };

/** What `color` has won and lost once the captures in a line have settled. */
export function materialAfter(steps: Step[], color: Color, horizon: number): Material {
    let settled = 0;
    for (let i = 1; i <= Math.min(steps.length, horizon); i++) {
        const next = steps[i];
        if (!next ? steps[i - 1].after.isEnd() || !isForcing(steps[i - 1]) : !isForcing(next)) {
            settled = i;
        }
    }
    // A line that ends mid-exchange is judged where it last was quiet.
    const gained: Role[] = [];
    const lost: Role[] = [];
    let net = 0;
    for (const step of steps.slice(0, settled)) {
        const piece = captured(step);
        const mine = step.before.turn === color;
        if (piece) {
            (mine ? gained : lost).push(piece.role);
            net += (mine ? 1 : -1) * VALUE[piece.role];
        }
        if (step.move.promotion) {
            net += (mine ? 1 : -1) * (VALUE[step.move.promotion] - 1);
        }
    }
    // Equal trades say nothing, so leave them out.
    for (const same of [
        (a: Role, b: Role) => a === b,
        (a: Role, b: Role) => VALUE[a] === VALUE[b],
    ]) {
        for (const role of [...gained]) {
            const match = lost.findIndex((l) => same(l, role));
            if (match < 0) continue;
            lost.splice(match, 1);
            gained.splice(gained.indexOf(role), 1);
        }
    }
    return { gained, lost, net, plies: settled };
}

const NUMBERS = ["", "a", "two", "three", "four", "five", "six", "seven", "eight"];

function pieceList(roles: Role[]) {
    const order: Role[] = ["queen", "rook", "bishop", "knight", "pawn"];
    const parts = order.flatMap((role) => {
        const n = roles.filter((r) => r === role).length;
        return n ? [`${NUMBERS[n]} ${role}${n > 1 ? "s" : ""}`] : [];
    });
    return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0];
}

function tradeText(taken: Role[], given: Role[]) {
    return given.length ? `${pieceList(taken)} for ${pieceList(given)}` : pieceList(taken);
}

const at = (square: Square) => makeSquare(square);

function attacksFrom(pos: Chess, square: Square) {
    const piece = pos.board.get(square);
    return piece ? attacks(piece, square, pos.board.occupied) : null;
}

function guards(pos: Chess, from: Square, target: Square) {
    return attacksFrom(pos, from)?.has(target) ?? false;
}

function canTakeOn(pos: Chess, square: Square) {
    for (const from of pos.board[pos.turn]) {
        if (pos.dests(from).has(square)) return true;
    }
    return false;
}

function isGuarded(pos: Chess, square: Square) {
    const piece = pos.board.get(square);
    if (!piece) return false;
    for (const from of pos.board[piece.color]) {
        if (from !== square && guards(pos, from, square)) return true;
    }
    return false;
}

/** The two enemy pieces that a line piece on `from` sees, one behind the other. */
function lineUps(pos: Chess, from: Square): { front: Square; back: Square }[] {
    const piece = pos.board.get(from);
    if (!piece || !["bishop", "rook", "queen"].includes(piece.role)) return [];
    const enemies = pos.board[opposite(piece.color)];
    const found: { front: Square; back: Square }[] = [];
    for (const front of attacks(piece, from, pos.board.occupied).intersect(enemies)) {
        const through = attacks(piece, from, pos.board.occupied.without(front)).intersect(enemies);
        for (const back of through) {
            if (between(from, back).has(front)) found.push({ front, back });
        }
    }
    return found;
}

/** Names the tactic in the first move of a line that wins something for the side making it. */
function findTactic(steps: Step[], whose: "your" | "their"): Tactic | null {
    const [first] = steps;
    if (!first) return null;
    const { before, move, san, after } = first;
    const mover = before.board.get(move.from)!;
    const side = before.turn;
    const name = (square: Square, pos = after) =>
        `${whose} ${pos.board.get(square)?.role} on ${at(square)}`;
    const role = (square: Square) => after.board.get(square)!.role;
    /** Enemy pieces this side takes later in the line. */
    const taken = steps
        .slice(1)
        .filter((s) => s.before.turn === side && captured(s))
        .map((s) => s.move.to);

    const target = captured(first);
    if (target) {
        const free = !canTakeOn(after, move.to);
        if (free) {
            return {
                idea: target.role === "pawn" ? "Loose pawn" : "Hanging piece",
                text: `${san} takes ${whose} ${target.role} on ${at(move.to)}`,
                square: move.to,
                role: target.role,
                free: true,
                habit: "hanging",
            };
        }
        if (VALUE[target.role] > VALUE[mover.role]) {
            return {
                idea: "Good trade",
                text: `${san} takes ${whose} ${target.role} with only a ${mover.role}`,
                square: move.to,
                role: target.role,
                habit: "hanging",
            };
        }
    }

    // Fork: the piece that moved hits two things that matter.
    const hit = [...(attacksFrom(after, move.to) ?? [])].filter((s) => {
        const piece = after.board.get(s);
        if (!piece || piece.color === side) return false;
        return (
            piece.role === "king" || VALUE[piece.role] > VALUE[mover.role] || !isGuarded(after, s)
        );
    });
    const worth = hit
        .filter((s) => role(s) !== "pawn")
        .sort((a, b) => VALUE[role(b)] - VALUE[role(a)]);
    if (worth.length >= 2 && taken.some((s) => worth.includes(s))) {
        return {
            idea: "Fork",
            text: `${san} attacks ${name(worth[0])} and ${name(worth[1])} at the same time`,
            square: worth[1],
            role: worth.map(role).find((r) => VALUE[r] < VALUE.king),
            habit: "fork",
        };
    }

    for (const { front, back } of lineUps(after, move.to)) {
        const a = VALUE[role(front)];
        const b = VALUE[role(back)];
        if (a > b && role(back) !== "pawn" && taken.includes(back)) {
            return {
                idea: "Skewer",
                text: `${san} attacks ${name(front)}, and when it moves, ${name(back)} falls`,
                square: back,
                role: role(back),
                habit: "line",
            };
        }
        if (b > a && role(front) !== "pawn" && taken.includes(front)) {
            return {
                idea: "Pin",
                text: `${san} pins ${name(front)} to ${name(back)}`,
                square: front,
                role: role(front),
                habit: "line",
            };
        }
    }

    // Discovered attack: moving away opened a line for another piece.
    for (const from of after.board[side]) {
        if (from === move.to) continue;
        for (const square of attacksFrom(after, from) ?? []) {
            const piece = after.board.get(square);
            if (!piece || piece.color === side || !between(from, square).has(move.from)) continue;
            if (piece.role === "king" || taken.includes(square)) {
                return {
                    idea: "Discovered attack",
                    text: `${san} opens the line of the ${role(from)} on ${at(from)} to ${name(square)}`,
                    square,
                    role: piece.role === "king" ? undefined : piece.role,
                    habit: "line",
                };
            }
        }
    }

    const single = hit.find((s) => taken.includes(s));
    if (single !== undefined) {
        return {
            idea: "Attacked piece",
            text: `${san} attacks ${name(single)} and wins it`,
            square: single,
            role: role(single),
            habit: "hanging",
        };
    }
    if (steps.some((s) => s.before.turn === side && s.move.promotion)) {
        return {
            idea: "Passed pawn",
            text: `${san} helps a pawn reach the last rank`,
            square: null,
            habit: "passed",
        };
    }
    return null;
}

/** Drops a tactic whose target is not what was won in the end. */
function realTactic(tactic: Tactic | null, won: Role[]) {
    if (!tactic?.role) return tactic;
    const { role } = tactic;
    return won.some((r) => VALUE[r] === VALUE[role]) ? tactic : null;
}

/** Moves with their numbers, such as 6...Nc6 7.Ne2 Nxe4. */
export function moveText(steps: Step[]) {
    return steps
        .map(({ before, san }, i) => {
            if (before.turn === "white") return `${before.fullmoves}.${san}`;
            return i === 0 ? `${before.fullmoves}...${san}` : san;
        })
        .join(" ");
}

function mateText(steps: Step[], mate: number) {
    const [first] = steps;
    if (Math.abs(mate) === 1 || !first) return first ? `${first.san} is checkmate` : "checkmate";
    if (Math.abs(mate) > MATE_IN_SIGHT) return `${first.san} leads to a forced mate`;
    return `${first.san} starts a forced mate in ${Math.abs(mate)}`;
}

function isBackRankMate(steps: Step[]) {
    const last = steps.at(-1);
    if (!last?.after.isCheckmate()) return false;
    const king = last.after.board.kingOf(last.after.turn);
    if (king === undefined) return false;
    const home = last.after.turn === "white" ? 0 : 7;
    const role = last.after.board.get(last.move.to)?.role;
    return (
        squareRank(king) === home &&
        squareRank(last.move.to) === home &&
        (role === "rook" || role === "queen")
    );
}

/** The same position with the other side to move, to see what was already threatened. */
function passTurn(pos: Chess): Chess | null {
    if (pos.isCheck()) return null;
    const copy = pos.clone();
    copy.turn = opposite(copy.turn);
    copy.epSquare = undefined;
    return copy;
}

/** How the learner's own move let the reply in. */
function causeOf(
    move: Step,
    reply: Step,
    square: Square | null,
): { text: string; habit: keyof typeof HABITS } | null {
    const { before, after } = move;
    const mover = before.board.get(move.move.from)!;
    const target = square ?? reply.move.to;
    const enPrise = target === move.move.to;
    if (!enPrise && mover.role !== "king") {
        const guarded = guards(before, move.move.from, target);
        if (guarded && !guards(after, move.move.to, target)) {
            return {
                text: `Your ${mover.role} was guarding ${at(target)}, and it no longer does.`,
                habit: "guard",
            };
        }
    }
    if (!enPrise && between(reply.move.from, reply.move.to).has(move.move.from)) {
        return {
            text: `Your ${mover.role} was blocking that line until it moved.`,
            habit: "guard",
        };
    }
    const passed = passTurn(before);
    if (!enPrise && passed?.isLegal(reply.move)) {
        const same = before.board.get(reply.move.to)?.role === after.board.get(reply.move.to)?.role;
        const wasFree = !canTakeOn(walkOne(passed, reply.move), reply.move.to);
        const isFree = !canTakeOn(reply.after, reply.move.to);
        if (same && wasFree === isFree) {
            return {
                text: "That was already threatened, and your move does not stop it.",
                habit: "ignored",
            };
        }
    }
    return null;
}

function walkOne(pos: Chess, move: NormalMove) {
    const next = pos.clone();
    next.play(move);
    return next;
}

function minorsAtHome(pos: Chess, color: Color) {
    const rank = color === "white" ? 0 : 56;
    return [1, 2, 5, 6].filter((file) => {
        const piece = pos.board.get(rank + file);
        const role = file === 1 || file === 6 ? "knight" : "bishop";
        return piece?.color === color && piece.role === role;
    }).length;
}

function isCastling({ before, move }: Step) {
    return (
        (before.board.get(move.from)?.role === "king" &&
            before.board.get(move.to)?.color === before.turn) ||
        (before.board.get(move.from)?.role === "king" &&
            Math.abs(squareFile(move.from) - squareFile(move.to)) === 2)
    );
}

function isPassed(pos: Chess, square: Square) {
    const pawn = pos.board.get(square);
    if (pawn?.role !== "pawn") return false;
    for (const other of pos.board.pawn.intersect(pos.board[opposite(pawn.color)])) {
        const ahead =
            pawn.color === "white"
                ? squareRank(other) > squareRank(square)
                : squareRank(other) < squareRank(square);
        if (ahead && Math.abs(squareFile(other) - squareFile(square)) <= 1) return false;
    }
    return true;
}

/** Is there already an enemy passed pawn on this file? */
function passedOnFile(pos: Chess, square: Square, me: Color) {
    const enemies = pos.board.pawn.intersect(pos.board[opposite(me)]);
    return [...enemies].some((s) => squareFile(s) === squareFile(square) && isPassed(pos, s));
}

function shieldsKing(pos: Chess, square: Square) {
    const pawn = pos.board.get(square);
    if (pawn?.role !== "pawn") return false;
    const king = pos.board.kingOf(pawn.color);
    if (king === undefined) return false;
    const file = squareFile(king);
    const home = pawn.color === "white" ? 0 : 7;
    return (
        squareRank(king) === home &&
        (file <= 2 || file >= 6) &&
        Math.abs(squareFile(square) - file) <= 1 &&
        Math.abs(squareRank(square) - home) <= 2 &&
        pos.board.queen.intersect(pos.board[opposite(pawn.color)]).nonEmpty()
    );
}

/** What a quiet good move does, limited to things that can be checked on the board. */
function describeQuiet(
    step: Step,
    ahead: boolean,
    threat: { reply: Step; square: Square | null } | null,
    mine = "your",
): string | null {
    const other = mine === "your" ? "the" : "your";
    const { before, move, after } = step;
    const mover = before.board.get(move.from)!;
    const me = before.turn;
    if (threat) {
        const { reply } = threat;
        const target = threat.square ?? reply.move.to;
        if (move.to === reply.move.from) return "takes the piece that makes the threat";
        if (move.from === target) {
            const prize = captured(step);
            const safe = `moves your ${mover.role} out of danger`;
            return prize ? `takes the ${prize.role} on ${at(move.to)} and ${safe}` : safe;
        }
        if (after.isLegal(reply.move)) {
            if (guards(after, move.to, target) && !guards(before, move.from, target)) {
                return `guards ${at(target)}`;
            }
        } else if (between(reply.move.from, reply.move.to).has(move.to)) {
            return `blocks the way to ${at(reply.move.to)}`;
        }
    }
    if (isCastling(step)) return `gets ${mine} king to safety and brings a rook into play`;
    const taken = captured(step);
    if (taken?.role === "queen" && ahead) return "trades queens, which makes a lead easier to win";
    if (taken) return `takes ${other} ${taken.role} on ${at(move.to)}`;
    const home = me === "white" ? 0 : 7;
    if (
        (mover.role === "knight" || mover.role === "bishop") &&
        squareRank(move.from) === home &&
        minorsAtHome(before, me) > 0
    ) {
        return `brings ${mine} ${mover.role} into the game`;
    }
    if (after.isCheck()) return "gives check";
    const attacked = [...(attacksFrom(after, move.to) ?? [])].find((s) => {
        const piece = after.board.get(s);
        return (
            piece &&
            piece.color !== me &&
            piece.role !== "king" &&
            (VALUE[piece.role] > VALUE[mover.role] || !isGuarded(after, s))
        );
    });
    if (attacked !== undefined) {
        return `attacks ${other} ${after.board.get(attacked)!.role} on ${at(attacked)}`;
    }
    if (mover.role === "pawn" && isPassed(after, move.to)) return `pushes ${mine} passed pawn`;
    if (mover.role === "rook") {
        const pawns = [...after.board.pawn].filter((s) => squareFile(s) === squareFile(move.to));
        if (pawns.length === 0) return `puts ${mine} rook on an open file`;
    }
    if (mover.role === "king" && before.board.queen.isEmpty())
        return `brings ${mine} king into play`;
    return null;
}

/** A fault in a quiet move that shows on the board without any tactic. */
function positionalFault(
    step: Step,
    opening: boolean,
): { idea: string; text: string; habit: keyof typeof HABITS } | null {
    const { before, move, san, after } = step;
    const me = before.turn;
    const mover = before.board.get(move.from)!;
    if (shieldsKing(before, move.from)) {
        return {
            idea: "King safety",
            text: `${san} moves a pawn that was sheltering your king.`,
            habit: "king",
        };
    }
    if (
        opening &&
        mover.role === "king" &&
        !isCastling(step) &&
        before.castles.castlingRights.intersect(before.board[me]).nonEmpty()
    ) {
        return {
            idea: "King safety",
            text: `${san} gives up castling while the queens and rooks are still out.`,
            habit: "king",
        };
    }
    const waiting = minorsAtHome(after, me);
    const homeRank = me === "white" ? 0 : 7;
    if (opening && waiting >= 2 && !captured(step)) {
        const again =
            mover.role !== "pawn" && mover.role !== "king" && squareRank(move.from) !== homeRank;
        const early = mover.role === "queen";
        if (again || early || mover.role === "pawn") {
            const what = early
                ? "brings the queen out"
                : again
                  ? `moves the same ${mover.role} again`
                  : "spends a move on a pawn";
            return {
                idea: "Slow development",
                text: `${san} ${what} while ${NUMBERS[waiting]} of your knights and bishops are still at home.`,
                habit: "develop",
            };
        }
    }
    return null;
}

function mobility(pos: Chess, color: Color) {
    let count = 0;
    for (const from of pos.board[color].diff(pos.board.pawn).diff(pos.board.king)) {
        count += attacksFrom(pos, from)!.diff(pos.board[color]).size();
    }
    return count;
}

function standing(cp: number) {
    if (cp >= 200) return "winning";
    if (cp >= 80) return "a little better";
    if (cp > -80) return "about level";
    return cp > -200 ? "a little worse" : "losing";
}

/** What the move did to the learner's chances, when no single piece shows it. */
function shiftText(before: number, after: number) {
    const [was, is] = [standing(before), standing(after)];
    if (was !== is) return `You were ${was}, and now you are ${is}.`;
    if (is === "winning") return "You are still winning, but by less.";
    return is === "losing"
        ? "You were losing, and this makes it harder to save."
        : "Your position gets a little worse.";
}

const onlyPawns = (pos: Chess) =>
    pos.board.occupied.diff(pos.board.pawn).diff(pos.board.king).isEmpty();

function sentence(text: string) {
    // A pawn move such as e5 or dxc3 keeps its small letter.
    const start = /^[a-h][1-8x]/.test(text) ? text[0] : text[0].toUpperCase();
    return `${start}${text.slice(1)}${/[.!?]$/.test(text) ? "" : "."}`;
}

/** What the best move does, for a learner who found it. */
export function praiseMove(fen: string, best: string[], ahead: boolean): string | null {
    const [step] = walk(fen, best);
    const does = step && describeQuiet(step, ahead, null);
    return does ? sentence(`${step.san} ${does}`) : null;
}

/**
 * Says in words why a move was worse than the best one. Every claim is read off the board or
 * the engine's lines. When nothing concrete is found, it says so.
 */
export function explainMove(
    fen: string,
    move: string,
    before: Eval,
    after: Eval,
    opening: boolean,
): Explanation | null {
    const grade = gradeMove(before, after);
    const [step] = walk(fen, [move]);
    const best = walk(fen, before.line);
    if (!grade || !step || !best[0]) return null;
    const me = step.before.turn;

    const reply = walk(makeFen(step.after.toSetup()), after.line);
    const played = [step, ...reply];
    // Lines further out hold sacrifices and choices, not things the move forces.
    const lost = materialAfter(played, me, 5);
    const could = materialAfter(best, me, 7);
    const bestSan = best[0].san;
    const ahead = before.cp >= 200;

    const matedIn = after.mate !== null && after.mate < 0 ? -after.mate : null;

    // What the move lets the opponent do.
    let idea = "";
    let why = "";
    let habit: keyof typeof HABITS = "quiet";
    let threat: { reply: Step; square: Square | null } | null = null;
    if (step.after.isStalemate()) {
        idea = "Stalemate";
        why = `${step.san} leaves your opponent with no legal move, so the game is a draw.`;
        habit = "winning";
    } else if (reply[0] && matedIn !== null && (matedIn <= MATE_IN_SIGHT || lost.net > -1)) {
        const backRank = isBackRankMate(reply);
        threat = { reply: reply[0], square: null };
        const cause = causeOf(step, reply[0], null);
        idea = backRank ? "Back-rank mate" : "Checkmate";
        why = `${mateText(reply, matedIn)}.${backRank ? " Your king has no way off the back rank." : ""}${cause ? ` ${cause.text}` : ""}`;
        habit = cause?.habit ?? "mate";
    } else if (reply[0] && lost.net <= -1 && could.net - lost.net >= 1) {
        const tactic = realTactic(findTactic(reply, "your"), lost.lost);
        const cost = `You lose ${tradeText(lost.lost, lost.gained)}`;
        if (tactic) {
            const cause = causeOf(step, reply[0], tactic.square);
            threat = { reply: reply[0], square: tactic.square };
            idea = tactic.idea;
            why = `${tactic.text}.${cause ? ` ${cause.text}` : ""}`;
            if (tactic.free && lost.lost.length === 1 && lost.gained.length === 0) {
                why = why.replace(".", ", and nothing can take back.");
            } else if (lost.lost.length) {
                why += ` ${cost}.`;
            }
            habit = cause?.habit ?? tactic.habit;
        } else if (lost.lost.length) {
            idea = "Lost material";
            const last = reply.slice(0, lost.plies - 1).findLastIndex(isForcing);
            why = `${cost} after ${moveText(reply.slice(0, Math.max(1, last + 1)))}.`;
            habit = "hanging";
        } else {
            const queening = reply.find((s) => s.before.turn !== me && s.move.promotion);
            if (queening) {
                idea = "Passed pawn";
                why = `Your opponent gets a new queen with ${queening.san}.`;
                habit = "passed";
            }
        }
    }

    // What the best move would have done.
    let better = "";
    const missedMate = before.mate !== null && before.mate > 0 && !(after.mate && after.mate > 0);
    if (missedMate) {
        better = `${mateText(best, before.mate!)}.`;
        if (!why) {
            idea = "Missed mate";
            why = `You had a forced mate${before.mate === 1 ? " on the board" : ` in ${before.mate}`}.`;
            habit = "missedMate";
        }
    } else if (could.net >= 1 && could.net - Math.max(0, lost.net) >= 1) {
        const tactic = realTactic(findTactic(best, "their"), could.gained);
        const gain = could.gained.length
            ? `${before.cp < could.net * 60 ? "wins back" : "wins"} ${tradeText(could.gained, could.lost)}`
            : "queens a pawn";
        better = tactic
            ? tactic.free && could.gained.length === 1 && could.lost.length === 0
                ? `${tactic.text}, and nothing can take back.`
                : `${tactic.text}. It ${gain}.`
            : `${bestSan} ${gain}.`;
        if (!why) {
            const back = captured(best[0]) && could.gained.length > 0 && could.net <= 1;
            idea = `Missed ${tactic ? tactic.idea.toLowerCase() : "material"}`;
            why = `${step.san} misses a chance to win ${before.cp < could.net * 60 ? "material back" : "material"}.`;
            habit = back ? "recapture" : "missed";
        }
    } else {
        const does = describeQuiet(best[0], ahead, threat);
        better = does ? `${bestSan} ${does}.` : "";
    }

    if (!why) {
        const fault = positionalFault(step, opening);
        // Further out than the first check, so it is told as Stockfish's line and not as forced.
        const later = materialAfter(played, me, 11);
        const costsLater =
            later.lost.length > 0 &&
            later.net <= -2 &&
            materialAfter(best, me, 10).net - later.net >= 2;
        const shift = shiftText(before.cp, after.cp);
        const answer = reply[0] && describeQuiet(reply[0], after.cp <= -200, null, "their");
        const answerText = answer
            ? `Your opponent’s best answer is ${reply[0].san}, which ${answer}.`
            : reply[0]
              ? `Stockfish expects ${moveText(reply.slice(0, 3))}.`
              : "";
        const endPlayed = played[Math.min(played.length, 5) - 1].after;
        const endBest = best[Math.min(best.length, 5) - 1].after;
        const squares = mobility(endBest, me) - mobility(endPlayed, me);
        const newPassed = [...endPlayed.board.pawn.intersect(endPlayed.board[opposite(me)])].find(
            (s) =>
                isPassed(endPlayed, s) &&
                ![step.before, endBest].some((p) => passedOnFile(p, s, me)),
        );
        if (costsLater) {
            const last = reply.slice(0, later.plies - 1).findLastIndex(isForcing);
            idea = "Lost material";
            why = `It takes a few moves to show, but in Stockfish’s line you lose ${tradeText(later.lost, later.gained)}: ${moveText(reply.slice(0, last + 1))}.`;
            habit = "ignored";
        } else if (fault) {
            ({ idea, text: why, habit } = fault);
        } else if (newPassed !== undefined) {
            idea = "Passed pawn";
            why = `It lets your opponent get a passed pawn on ${at(newPassed)}, with no pawn of yours to stop it.`;
            habit = "passed";
        } else if (onlyPawns(step.before)) {
            idea = "Pawn ending";
            why = `${shift} With only kings and pawns left, a single move can decide the game. ${answerText}`;
            habit = "pawnEnding";
        } else if (
            reply[0]?.before.board.get(reply[0].move.from)?.role === "pawn" &&
            isPassed(reply[0].after, reply[0].move.to)
        ) {
            idea = "Passed pawn";
            why = `${shift} ${reply[0].san} pushes a passed pawn, and none of your pawns can stop it.`;
            habit = "passed";
        } else if (ahead && captured(best[0])?.role === "queen") {
            idea = "Missed trade";
            why = `${shift} You are ahead, and ${step.san} keeps the queens on, which gives your opponent chances.`;
            habit = "trade";
        } else if (reply[0]?.after.isCheck() && !captured(reply[0])) {
            idea = "King safety";
            why = `No piece is lost by force, but ${reply[0].san} is check and your king is exposed.`;
            habit = "king";
        } else if (squares >= 5) {
            idea = "Passive pieces";
            why = `No piece is lost, but your pieces end up with less room than after the best move.`;
        } else {
            idea = "Small slip";
            why = `${shift} ${answerText}`.trim();
            if (grade !== "inaccuracy") idea = "Positional slip";
        }
    }
    if (grade === "missed win" && habit === "quiet") habit = "winning";

    return {
        grade,
        idea,
        why: sentence(why),
        better: sentence(
            better || `${bestSan} was best. Stockfish expects ${moveText(best.slice(0, 4))}`,
        ),
        habit: HABITS[habit],
    };
}
