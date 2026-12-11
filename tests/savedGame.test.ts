// A saved game comes back exactly, stays small enough for storage, and older saves still load.
import { describe, expect, it } from "vitest";
import { engine, type GameState } from "../src/game";
import { packGame, unpackGame } from "../src/savedGame";

function longGame(plies: number) {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let best: GameState[] = [];
  for (let game = 0; game < 30 && best.length < plies; game += 1) {
    let state: GameState = engine.createInitialState();
    const history = [state];
    while (history.length < plies && state.status.phase === "playing") {
      const moves = engine.legalMoves(state);
      state = engine.apply(state, moves[Math.floor(random() * moves.length)].id);
      history.push(state);
    }
    if (history.length > best.length) best = history;
  }
  return best;
}

describe("saved game", () => {
  const history = longGame(200);

  it("comes back exactly as it was", () => {
    expect(unpackGame(packGame({ history, bot: null, hintsUsed: 2 }))).toEqual({ history, bot: null, hintsUsed: 2 });
  });

  it("stays far below the 5 MB storage limit", () => {
    expect(packGame({ history, bot: null }).length / history.length).toBeLessThan(10_000);
  });

  it("still loads a game saved by an older version", () => {
    const old = JSON.stringify({ history, bot: null });
    expect(unpackGame(old)).toEqual({ history, bot: null });
    expect(unpackGame(null)).toBeNull();
  });
});
