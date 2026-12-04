// Runs the bot search off the main thread so animations stay smooth while it thinks. The worker
// imports the same active variant as the page (src/variant/active.ts), so only the state crosses.
import { chooseBotMove, type BotLevel } from "./bot";
import { engine, type GameState } from "./game";

self.onmessage = (event: MessageEvent<{ id: number; state: GameState; level: BotLevel }>) => {
  const { id, state, level } = event.data;
  self.postMessage({ id, moveId: chooseBotMove(engine, state, level) });
};
