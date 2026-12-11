// The game in progress, kept in localStorage so a reload or an offline app restart can continue it.
import type { BotOpponent } from "./components/LocalGamePage";
import { engine, type GameState } from "./game";

export type SavedGame = { history: GameState[]; bot: BotOpponent | null; hintsUsed?: number };

const KEY = `${engine.variant.id}:saved-game:v1`;
// Keep the last part of the history only: enough for undo, small enough for storage.
const MAX_HISTORY = 120;

export function saveGame(game: SavedGame) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...game, history: game.history.slice(-MAX_HISTORY) }));
  } catch {
    // Private mode or full storage: the game just will not survive a reload.
  }
}

export function loadSavedGame(): SavedGame | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as SavedGame | null;
    if (!saved || !Array.isArray(saved.history) || saved.history.length === 0) return null;
    const last = saved.history[saved.history.length - 1];
    if (!last?.board || last.status?.phase !== "playing") return null;
    return saved;
  } catch {
    return null;
  }
}

export function clearSavedGame() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}
