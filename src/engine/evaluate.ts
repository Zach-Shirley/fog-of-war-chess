// Standard static evaluation (lifted from the Remorse Chess bot, minus its conscience terms).
// Variants reach it as std.evaluate and may wrap it.
import { BOARD_SIZE, type GameState, type PieceKind, type Player } from "./types";

export const STANDARD_PIECE_VALUES: Record<PieceKind, number> = {
  pawn: 100,
  knight: 320,
  bishop: 330,
  rook: 500,
  queen: 900,
  king: 0
};

// Piece-square tables from White's side, row 0 = rank 8 (the "simplified evaluation function"
// tables by Tomasz Michniewski). Black reads them mirrored.
const PAWN_TABLE = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [50, 50, 50, 50, 50, 50, 50, 50],
  [10, 10, 20, 30, 30, 20, 10, 10],
  [5, 5, 10, 25, 25, 10, 5, 5],
  [0, 0, 0, 20, 20, 0, 0, 0],
  [5, -5, -10, 0, 0, -10, -5, 5],
  [5, 10, 10, -20, -20, 10, 10, 5],
  [0, 0, 0, 0, 0, 0, 0, 0]
];
const KNIGHT_TABLE = [
  [-50, -40, -30, -30, -30, -30, -40, -50],
  [-40, -20, 0, 0, 0, 0, -20, -40],
  [-30, 0, 10, 15, 15, 10, 0, -30],
  [-30, 5, 15, 20, 20, 15, 5, -30],
  [-30, 0, 15, 20, 20, 15, 0, -30],
  [-30, 5, 10, 15, 15, 10, 5, -30],
  [-40, -20, 0, 5, 5, 0, -20, -40],
  [-50, -40, -30, -30, -30, -30, -40, -50]
];
const BISHOP_TABLE = [
  [-20, -10, -10, -10, -10, -10, -10, -20],
  [-10, 0, 0, 0, 0, 0, 0, -10],
  [-10, 0, 5, 10, 10, 5, 0, -10],
  [-10, 5, 5, 10, 10, 5, 5, -10],
  [-10, 0, 10, 10, 10, 10, 0, -10],
  [-10, 10, 10, 10, 10, 10, 10, -10],
  [-10, 5, 0, 0, 0, 0, 5, -10],
  [-20, -10, -10, -10, -10, -10, -10, -20]
];
const ROOK_TABLE = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [5, 10, 10, 10, 10, 10, 10, 5],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [0, 0, 0, 5, 5, 0, 0, 0]
];
const QUEEN_TABLE = [
  [-20, -10, -10, -5, -5, -10, -10, -20],
  [-10, 0, 0, 0, 0, 0, 0, -10],
  [-10, 0, 5, 5, 5, 5, 0, -10],
  [-5, 0, 5, 5, 5, 5, 0, -5],
  [0, 0, 5, 5, 5, 5, 0, -5],
  [-10, 5, 5, 5, 5, 5, 0, -10],
  [-10, 0, 5, 0, 0, 0, 0, -10],
  [-20, -10, -10, -5, -5, -10, -10, -20]
];
const KING_MIDDLE_TABLE = [
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-20, -30, -30, -40, -40, -30, -30, -20],
  [-10, -20, -20, -20, -20, -20, -20, -10],
  [20, 20, 0, 0, 0, 0, 20, 20],
  [20, 30, 10, 0, 0, 10, 30, 20]
];
const KING_END_TABLE = [
  [-50, -40, -30, -20, -20, -30, -40, -50],
  [-30, -20, -10, 0, 0, -10, -20, -30],
  [-30, -10, 20, 30, 30, 20, -10, -30],
  [-30, -10, 30, 40, 40, 30, -10, -30],
  [-30, -10, 30, 40, 40, 30, -10, -30],
  [-30, -10, 20, 30, 30, 20, -10, -30],
  [-30, -30, 0, 0, 0, 0, -30, -30],
  [-50, -30, -30, -30, -30, -30, -30, -50]
];
const TABLES: Record<Exclude<PieceKind, "king">, number[][]> = {
  pawn: PAWN_TABLE,
  knight: KNIGHT_TABLE,
  bishop: BISHOP_TABLE,
  rook: ROOK_TABLE,
  queen: QUEEN_TABLE
};
// Non-pawn material of both sides at the start; the game "phase" runs from 1 (opening) to 0.
// Non-pawn material of both sides at the start; the game "phase" runs from 1 (opening) to 0.
const FULL_PHASE_MATERIAL = 2 * (2 * 320 + 2 * 330 + 2 * 500 + 900);

// Material, piece-square tables, the bishop pair, a pawn shield in front of the royal piece and
// pushed pawns in the endgame. White minus Black, flipped for `me`. `royal` is the piece kind
// that gets the king tables (null: every piece is scored by material only).
export function standardEvaluate(
  state: GameState,
  me: Player,
  value: (kind: PieceKind) => number,
  royal: PieceKind | null
): number {
  const board = state.board;
  let score = 0;
  let nonPawnMaterial = 0;
  let whiteBishops = 0;
  let blackBishops = 0;
  let whiteKing: [number, number] | null = null;
  let blackKing: [number, number] | null = null;
  let whitePawnAdvance = 0;
  let blackPawnAdvance = 0;

  for (let row = 0; row < BOARD_SIZE; row += 1) {
    for (let col = 0; col < BOARD_SIZE; col += 1) {
      const piece = board[row][col];
      if (!piece) continue;
      const white = piece.player === "white";
      const tableRow = white ? row : BOARD_SIZE - 1 - row;
      if (piece.kind === "king") {
        if (royal === "king") {
          if (white) whiteKing = [row, col];
          else blackKing = [row, col];
        }
        const v = value("king");
        score += white ? v : -v;
        continue;
      }
      const v = value(piece.kind) + TABLES[piece.kind][tableRow][col];
      score += white ? v : -v;
      if (piece.kind === "pawn") {
        const advance = BOARD_SIZE - 2 - tableRow; // 0 on the start rank, 5 one step from promoting
        if (white) whitePawnAdvance += advance * advance;
        else blackPawnAdvance += advance * advance;
      } else {
        nonPawnMaterial += value(piece.kind);
        if (piece.kind === "bishop") {
          if (white) whiteBishops += 1;
          else blackBishops += 1;
        }
      }
    }
  }

  if (whiteBishops >= 2) score += 30;
  if (blackBishops >= 2) score -= 30;

  const phase = Math.min(1, nonPawnMaterial / FULL_PHASE_MATERIAL);
  score += (whitePawnAdvance - blackPawnAdvance) * 3 * (1 - phase);

  if (whiteKing) {
    const [row, col] = whiteKing;
    score +=
      KING_MIDDLE_TABLE[row][col] * phase +
      KING_END_TABLE[row][col] * (1 - phase) +
      pawnShield(state, "white", row, col) * 12 * phase;
  }
  if (blackKing) {
    const [row, col] = blackKing;
    const mirrored = BOARD_SIZE - 1 - row;
    score -=
      KING_MIDDLE_TABLE[mirrored][col] * phase +
      KING_END_TABLE[mirrored][col] * (1 - phase) +
      pawnShield(state, "black", row, col) * 12 * phase;
  }

  return me === "white" ? score : -score;
}

// Friendly pawns on the three squares directly in front of the king.
function pawnShield(state: GameState, player: Player, row: number, col: number): number {
  const front = row + (player === "white" ? -1 : 1);
  if (front < 0 || front >= BOARD_SIZE) return 0;
  let count = 0;
  for (let c = col - 1; c <= col + 1; c += 1) {
    const piece = state.board[front][c];
    if (piece && piece.kind === "pawn" && piece.player === player) count += 1;
  }
  return count;
}
