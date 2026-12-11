// The game in progress, kept in localStorage so a reload or an offline app restart can continue it.
import type { BotOpponent } from "./components/LocalGamePage";
import { engine, type GameState } from "./game";

export type SavedGame = { history: GameState[]; bot: BotOpponent | null; hintsUsed?: number };

const KEY = `${engine.variant.id}:saved-game:v1`;
// The most positions kept: more than a normal game has, with a lid on storage.
const MAX_HISTORY = 400;
// What to fall back to if the storage is nearly full.
const SMALL_HISTORY = 20;

// Each position's move log is the start of the last one's, so only the last is written in full
// and the rest just note how long theirs was. Writing every log out made long games outgrow
// the browser's storage, and they quietly stopped saving.
export function packGame(game: SavedGame, limit = MAX_HISTORY): string {
  const history = game.history.slice(-limit);
  const last = history.length - 1;
  return JSON.stringify({ ...game, history: history.map((state, i) => (i === last ? state : { ...state, moveLog: state.moveLog.length })) });
}

export function unpackGame(text: string | null): SavedGame | null {
  const saved = JSON.parse(text ?? "null") as SavedGame | null;
  if (!saved || !Array.isArray(saved.history) || saved.history.length === 0) return null;
  const full = saved.history[saved.history.length - 1]?.moveLog;
  if (!Array.isArray(full)) return null;
  // Games saved by an older version have every log in full already.
  const history = saved.history.map((state) => (Array.isArray(state.moveLog) ? state : { ...state, moveLog: full.slice(0, Number(state.moveLog)) }));
  return { ...saved, history };
}

export function saveGame(game: SavedGame) {
  for (const limit of [MAX_HISTORY, SMALL_HISTORY]) {
    try {
      localStorage.setItem(KEY, packGame(game, limit));
      return;
    } catch {
      // Full storage: try a shorter history. In private mode the game just will not survive a reload.
    }
  }
}

export function loadSavedGame(): SavedGame | null {
  try {
    const saved = unpackGame(localStorage.getItem(KEY));
    if (!saved) return null;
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
