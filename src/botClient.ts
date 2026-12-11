import { chooseBotMove, type BotLevel } from "./bot";
import { engine, type GameState } from "./game";

let worker: Worker | null = null;
let nextId = 0;
let workerFailed = false;
type Pending = { state: GameState; level: BotLevel; resolve: (moveId: string | null) => void };
const pending = new Map<number, Pending>();

function getWorker() {
  if (worker || workerFailed || typeof Worker === "undefined") return worker;
  try {
    worker = new Worker(new URL("./botWorker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<{ id: number; moveId: string | null }>) => {
      pending.get(event.data.id)?.resolve(event.data.moveId);
      pending.delete(event.data.id);
    };
    // A worker that cannot load or crashes must not hang the game: think on the main thread.
    worker.onerror = (event) => {
      event.preventDefault();
      worker?.terminate();
      worker = null;
      workerFailed = true;
      const waiting = [...pending.values()];
      pending.clear();
      for (const { state, level, resolve } of waiting) resolve(chooseBotMove(engine, state, level));
    };
  } catch {
    worker = null;
  }
  return worker;
}

// Asks the bot for its next move or action id. Falls back to the main thread without workers.
export function requestBotMove(state: GameState, level: BotLevel): Promise<string | null> {
  const activeWorker = getWorker();
  if (!activeWorker) return Promise.resolve(chooseBotMove(engine, state, level));
  const id = nextId++;
  return new Promise((resolve) => {
    pending.set(id, { state, level, resolve });
    activeWorker.postMessage({ id, state, level });
  });
}
