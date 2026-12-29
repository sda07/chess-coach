import { appDataDir, resolve } from "@tauri-apps/api/path";
import { exists, mkdir, readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { analyse, CONFIRM_NODES } from "./engine";
import { gradeMove } from "./explain";
import { type CoachGame, evaluate } from "./lessons";
import { type Review, reviewSchema } from "./report";

async function reviewFile(url: string) {
    const folder = await resolve(await appDataDir(), "coach-games");
    if (!(await exists(folder))) await mkdir(folder, { recursive: true });
    return resolve(folder, `${url.split("/").at(-1)}.json`);
}

export async function saveReview(review: Review) {
    await writeTextFile(await reviewFile(review.url), JSON.stringify(review));
}

export async function readReview(url: string): Promise<Review> {
    return reviewSchema.parse(JSON.parse(await readTextFile(await reviewFile(url))));
}

export async function reviewGame(engine: string, game: CoachGame): Promise<Review> {
    const { url, color, fens, moves } = game;
    const evals = evaluate(fens, await analyse(engine, fens[0], moves), color);
    return { url, color, fens, moves, evals, deep: false };
}

/** Looks longer at each move that seems wrong, so its explanation rests on a better answer. */
export async function deepen(
    engine: string,
    review: Review,
    onProgress: (done: number, total: number) => void,
): Promise<Review> {
    const { fens, moves, color } = review;
    const evals = [...review.evals];
    const plies = moves
        .map((_, i) => i)
        .filter((i) => fens[i].split(" ")[1] === color[0] && gradeMove(evals[i], evals[i + 1]));
    const total = plies.length;
    let done = 0;
    async function worker() {
        for (let ply = plies.shift(); ply !== undefined; ply = plies.shift()) {
            const analysis = await analyse(engine, fens[ply], [moves[ply]], CONFIRM_NODES);
            const pair = evaluate([fens[ply], fens[ply + 1]], analysis, color);
            [evals[ply], evals[ply + 1]] = pair;
            done += 1;
            onProgress(done, total);
        }
    }
    await Promise.all([worker(), worker()]);
    return { ...review, evals, deep: true };
}
