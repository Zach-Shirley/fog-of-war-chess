// Material count for the player bars. Works from what a viewer can see (board + log).
import type { Board, MoveLogEntry, PieceKind, Player } from "./types";

export const PIECE_POINTS: Record<PieceKind, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 0 };

export type Material = {
  // Points still on the board for each side.
  score: Record<Player, number>;
  // Enemy pieces each side has captured, as they were when taken.
  captured: Record<Player, PieceKind[]>;
};

export function getMaterial(board: Board, moveLog: MoveLogEntry[]): Material {
  const score: Record<Player, number> = { white: 0, black: 0 };
  for (const row of board) for (const piece of row) if (piece) score[piece.player] += PIECE_POINTS[piece.kind];
  const captured: Record<Player, PieceKind[]> = { white: [], black: [] };
  for (const entry of moveLog) captured[entry.player].push(...entry.captured);
  return { score, captured };
}
