import { chooseBotMove, type BotLevel } from "./bot";
import { engine, type GameState } from "./game";

let worker: Worker | null = null;
let nextId = 0;
const pending = new Map<number, (moveId: string | null) => void>();

function getWorker() {
  if (worker || typeof Worker === "undefined") return worker;
  try {
    worker = new Worker(new URL("./botWorker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<{ id: number; moveId: string | null }>) => {
      pending.get(event.data.id)?.(event.data.moveId);
      pending.delete(event.data.id);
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
    pending.set(id, resolve);
    activeWorker.postMessage({ id, state, level });
  });
}
