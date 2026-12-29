import type { Color } from "chessops";
import { useEffect, useEffectEvent, useState } from "react";
import { commands, events, type GameMove, type GameOverEvent } from "@/bindings";
import { genID } from "@/utils/tabs";
import { judge } from "./engine";
import { PlayOutReferee, type PlayOutResult } from "./referee";

type PlayOut = { id: string; moves: GameMove[]; result: PlayOutResult | "error" | null };

const IDLE: PlayOut = { id: "", moves: [], result: null };

/** Plays on from `start`, where Stockfish is to move, until the lesson is won or lost. */
export function usePlayOut(
    start: string | null,
    { engine, color, elo }: { engine: string; color: Color; elo: number },
    onResult: (won: boolean) => void,
) {
    const [game, setGame] = useState(IDLE);
    const [attempt, setAttempt] = useState(0);
    const reportResult = useEffectEvent(onResult);

    useEffect(() => {
        if (!start) return;
        const id = `coach-${genID()}`;
        const referee = new PlayOutReferee();
        let live = true;
        let checks = Promise.resolve();
        setGame({ ...IDLE, id });

        function finish(result: PlayOutResult | "error") {
            if (!live) return;
            live = false;
            setGame((g) => ({ ...g, result }));
            void commands.abortGame(id);
            if (result !== "error") reportResult(result.won);
        }

        function onMoves(moves: GameMove[]) {
            if (!live) return;
            setGame((g) => ({ ...g, moves }));
            const last = moves.at(-1);
            // Stockfish moves first, so the learner's moves are the even ones.
            if (!last || moves.length % 2 !== 0) return;
            const fen = moves[moves.length - 2].fenAfter;
            checks = checks
                .then(async () => {
                    if (!live) return;
                    const result = referee.check(
                        fen,
                        last.uci,
                        await judge(engine, fen, last.uci, color),
                    );
                    if (result) finish(result);
                })
                .catch(() => finish("error"));
        }

        function onGameOver({ result }: GameOverEvent) {
            if (result.type === "draw") {
                finish({ won: false, how: "draw" });
            } else if (result.reason !== "checkmate") {
                // The app awards the game to the learner when Stockfish crashes.
                finish("error");
            } else {
                finish({ won: (result.type === "whiteWins") === (color === "white"), how: "mate" });
            }
        }

        const listeners = Promise.all([
            events.gameMoveEvent.listen(({ payload }) => {
                if (payload.gameId === id) onMoves(payload.moves);
            }),
            events.gameOverEvent.listen(({ payload }) => {
                if (payload.gameId === id) onGameOver(payload);
            }),
        ]);
        const learner = { type: "human", name: "You" } as const;
        const stockfish = {
            type: "engine",
            name: "Stockfish",
            path: engine,
            options: [
                { name: "UCI_LimitStrength", value: "true" },
                { name: "UCI_Elo", value: String(elo) },
            ],
            go: { t: "Time", c: 1000 },
        } as const;
        listeners
            .then(async () => {
                if (!live) return;
                const started = await commands.startGame(id, {
                    white:
                        color === "white"
                            ? learner
                            : { ...stockfish, options: [...stockfish.options] },
                    black:
                        color === "black"
                            ? learner
                            : { ...stockfish, options: [...stockfish.options] },
                    whiteTimeControl: null,
                    blackTimeControl: null,
                    initialFen: start,
                    openingBook: null,
                });
                if (started.status === "error") finish("error");
                else if (!live) void commands.abortGame(id);
            })
            .catch(() => finish("error"));

        return () => {
            live = false;
            void listeners.then((stop) => stop.forEach((f) => f()));
            void commands.abortGame(id);
        };
    }, [start, engine, color, elo, attempt]);

    return {
        ...game,
        retry: () => setAttempt((a) => a + 1),
        async move(uci: string) {
            const made = await commands.makeGameMove(game.id, uci);
            if (made.status === "error") setGame((g) => ({ ...g, result: "error" }));
        },
    };
}
