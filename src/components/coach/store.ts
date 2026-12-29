import { appDataDir, resolve } from "@tauri-apps/api/path";
import { exists, readTextFile, rename, writeTextFile } from "@tauri-apps/plugin-fs";
import { fetch } from "@tauri-apps/plugin-http";
import { error as logError } from "@tauri-apps/plugin-log";
import dayjs from "dayjs";
import { create } from "zustand";
import { apiHeaders } from "@/utils/http";
import { judge } from "./engine";
import {
    addGame,
    type ChesscomGame,
    chesscomGameSchema,
    type CoachData,
    coachDataSchema,
    type CoachGame,
    findLessonPlies,
    isLessonMove,
    newLesson,
    parseGame,
    recordResult,
    wasAhead,
} from "./lessons";
import { buildReport, type Review } from "./report";
import { deepen, readReview, reviewGame, saveReview } from "./reviews";

/** Lessons come from rapid only. Blitz adds to the numbers on the Progress page. */
const GAMES_TO_SCAN = { rapid: 100, blitz: 50 };
type TimeClass = keyof typeof GAMES_TO_SCAN;
const API = "https://api.chess.com/pub/player";

export type Problem = "file" | "save" | "player" | "offline" | "engine";

type CoachState = {
    /** Undefined until read, null until set up. */
    data: CoachData | null | undefined;
    scan: { done: number; total: number } | "fetching" | null;
    problem: Problem | null;
    load: () => Promise<void>;
    setUp: (username: string) => Promise<void>;
    setOpponentElo: (elo: number) => void;
    finishLesson: (id: string, won: boolean) => void;
    findLessons: (engine: string) => Promise<void>;
    /** The saved review of a game, looked at for longer the first time it is opened. */
    openReview: (
        url: string,
        engine: string,
        onProgress: (done: number, total: number) => void,
    ) => Promise<Review>;
};

export function today() {
    return dayjs().format("YYYY-MM-DD");
}

async function progressFile() {
    return resolve(await appDataDir(), "coach.json");
}

class PlayerNotFound extends Error {}

async function getJson(url: string) {
    const response = await fetch(url, { headers: apiHeaders(), method: "GET" });
    if (response.status === 404) throw new PlayerNotFound();
    if (!response.ok) throw new Error(`chess.com answered ${response.status}`);
    return response.json();
}

async function getArchives(username: string): Promise<string[]> {
    const url = `${API}/${encodeURIComponent(username.toLowerCase())}/games/archives`;
    return (await getJson(url)).archives;
}

/** chess.com lists a game here only once it is over. */
async function getGames(username: string): Promise<ChesscomGame[]> {
    const games: Record<TimeClass, ChesscomGame[]> = { rapid: [], blitz: [] };
    const classes = Object.keys(games) as TimeClass[];
    for (const month of (await getArchives(username)).reverse()) {
        const { games: raw } = await getJson(month);
        for (const entry of raw.reverse()) {
            const game = chesscomGameSchema.safeParse(entry);
            if (!game.success || game.data.rules !== "chess") continue;
            const kind = classes.find((c) => c === game.data.time_class);
            if (kind && games[kind].length < GAMES_TO_SCAN[kind]) games[kind].push(game.data);
        }
        if (games.rapid.length >= GAMES_TO_SCAN.rapid) break;
    }
    return [...games.rapid, ...games.blitz];
}

async function scanGame(engine: string, game: CoachGame, withLessons: boolean) {
    const review = await reviewGame(engine, game);
    await saveReview(review);
    const scores = review.evals.map((e) => e.cp);
    const lessons = [];
    for (const ply of withLessons ? findLessonPlies(game, scores) : []) {
        // The first pass is quick. Look longer before spending a lesson on it.
        const check = await judge(engine, game.fens[ply], game.moves[ply], game.color);
        if (isLessonMove(check.before, check.after)) lessons.push(newLesson(game, ply, today()));
    }
    return { ahead: wasAhead(game, scores), lessons, report: buildReport(game, review) };
}

export const useCoach = create<CoachState>((set, get) => {
    let saving = Promise.resolve();

    /** Writes beside the file first, so closing the app cannot leave half a file. */
    function update(change: (data: CoachData) => CoachData) {
        const { data } = get();
        if (!data) return;
        set({ data: change(data) });
        saving = saving
            .then(async () => {
                const file = await progressFile();
                await writeTextFile(`${file}.tmp`, JSON.stringify(get().data, null, 2));
                await rename(`${file}.tmp`, file);
                if (get().problem === "save") set({ problem: null });
            })
            .catch((e) => {
                logError(`Coach progress not saved: ${e}`);
                set({ problem: "save" });
            });
    }

    return {
        data: undefined,
        scan: null,
        problem: null,

        async load() {
            if (get().data !== undefined) return;
            try {
                const file = await progressFile();
                const data = (await exists(file))
                    ? coachDataSchema.parse(JSON.parse(await readTextFile(file)))
                    : null;
                set({ data, problem: null });
            } catch (e) {
                logError(`Coach progress not read: ${e}`);
                set({ problem: "file" });
            }
        },

        async setUp(username) {
            set({ problem: null });
            try {
                await getArchives(username);
            } catch (e) {
                set({ problem: e instanceof PlayerNotFound ? "player" : "offline" });
                return;
            }
            set({
                data: { username, opponentElo: 1500, games: {}, lessons: [] },
            });
            update((d) => d);
        },

        setOpponentElo(opponentElo) {
            update((d) => ({ ...d, opponentElo }));
        },

        finishLesson(id, won) {
            update((d) => ({
                ...d,
                lessons: d.lessons.map((l) => (l.id === id ? recordResult(l, won, today()) : l)),
            }));
        },

        async openReview(url, engine, onProgress) {
            const saved = await readReview(url);
            if (saved.deep) return saved;
            const review = await deepen(engine, saved, onProgress);
            await saveReview(review);
            update((d) => {
                const game = d.games[url];
                if (!game?.report) return d;
                const report = buildReport(game.report, review);
                return { ...d, games: { ...d.games, [url]: { ...game, report } } };
            });
            return review;
        },

        async findLessons(engine) {
            const { data, scan } = get();
            if (!data || scan) return;
            set({ scan: "fetching", problem: null });

            let queue: ChesscomGame[];
            try {
                queue = (await getGames(data.username)).filter((g) => !data.games[g.url]?.report);
            } catch (e) {
                logError(`Coach could not fetch games: ${e}`);
                set({ scan: null, problem: "offline" });
                return;
            }

            const total = queue.length;
            let done = 0;
            let failed = false;
            set({ scan: total > 0 ? { done, total } : null });

            async function worker() {
                for (let raw = queue.shift(); raw && !failed; raw = queue.shift()) {
                    const game = parseGame(raw, data!.username);
                    if (game) {
                        const rapid = raw.time_class === "rapid";
                        const found = await scanGame(engine, game, rapid);
                        update((d) => addGame(d, game, found.ahead, found.lessons, found.report));
                    }
                    done += 1;
                    set({ scan: { done, total } });
                }
            }
            try {
                await Promise.all([worker(), worker()]);
            } catch (e) {
                failed = true;
                logError(`Coach could not check games: ${e}`);
                set({ problem: "engine" });
            }
            set({ scan: null });
        },
    };
});
