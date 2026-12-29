import { Channel } from "@tauri-apps/api/core";
import { dataDir, resolve } from "@tauri-apps/api/path";
import { readTextFile } from "@tauri-apps/plugin-fs";
import type { Color } from "chessops";
import { commands, type MoveAnalysis } from "@/bindings";
import { type Engine, parseEngineJson } from "@/utils/engines";
import { genID } from "@/utils/tabs";
import { judgeMove, type Verdict } from "./lessons";

const SCAN_NODES = 40_000;
export const CONFIRM_NODES = 400_000;

function findStockfish(engines: Engine[]): string | null {
    const local = engines.filter((e) => e.type === "local" && /stockfish/i.test(e.name + e.path));
    return local[0]?.type === "local" ? local[0].path : null;
}

/** Stockfish from this app, or else the one En Croissant already installed. */
export async function locateStockfish(engines: Engine[]): Promise<string | null> {
    const own = findStockfish(engines);
    if (own) return own;
    try {
        const file = await resolve(
            await dataDir(),
            "org.encroissant.app",
            "engines",
            "engines.json",
        );
        const entries: unknown[] = JSON.parse(await readTextFile(file));
        const found = entries.flatMap((e) => {
            const parsed = parseEngineJson(JSON.stringify(e));
            return "engine" in parsed ? [parsed.engine] : [];
        });
        return findStockfish(found);
    } catch {
        return null;
    }
}

export async function analyse(
    engine: string,
    fen: string,
    moves: string[],
    nodes = SCAN_NODES,
): Promise<MoveAnalysis[]> {
    const result = await commands.analyzeGame(
        `coach-${genID()}`,
        engine,
        { t: "Nodes", c: nodes },
        { fen, moves, annotateNovelties: false, referenceDb: null, reversed: false },
        [
            { name: "Threads", value: "1" },
            { name: "Hash", value: "64" },
        ],
        new Channel(),
    );
    if (result.status === "error") throw new Error(result.error);
    return result.data;
}

export async function judge(
    engine: string,
    fen: string,
    move: string,
    color: Color,
): Promise<Verdict> {
    return judgeMove(fen, move, await analyse(engine, fen, [move], CONFIRM_NODES), color);
}
