// Board geometry, FEN and small helpers. No rules live here.
import {
  BOARD_SIZE,
  type Board,
  type CastlingRights,
  type GameState,
  type LocatedPiece,
  type Piece,
  type PieceKind,
  type Player,
  type Square
} from "./types";

export const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

export const FEN_KINDS: Record<string, PieceKind> = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };
export const KIND_LETTERS: Record<PieceKind, string> = { pawn: "p", knight: "n", bishop: "b", rook: "r", queen: "q", king: "k" };

export const KNIGHT_OFFSETS: readonly (readonly [number, number])[] = [
  [-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]
];
export const DIAGONALS: readonly (readonly [number, number])[] = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
export const ORTHOGONALS: readonly (readonly [number, number])[] = [[-1, 0], [1, 0], [0, -1], [0, 1]];
export const ALL_DIRECTIONS = [...DIAGONALS, ...ORTHOGONALS];

const SQUARE_NAMES: string[][] = Array.from({ length: BOARD_SIZE }, (_, row) =>
  Array.from({ length: BOARD_SIZE }, (_, col) => `${String.fromCharCode(97 + col)}${BOARD_SIZE - row}`)
);

export const PLAYING_STATUS = { phase: "playing", check: false, message: "" } as const;

// Parses a FEN into a bare state (status "playing", no variant extra). Piece ids come from the
// squares in the FEN, e.g. "white-knight-g1". Use Engine.fromFen to get a state with its status.
export function parseFen(fen: string): GameState {
  const fields = fen.trim().split(/\s+/);
  if (fields.length < 4) throw new Error(`Invalid FEN: ${fen}`);
  const [placement, side, castlingField, enPassantField, halfmove = "0", fullmove = "1"] = fields;
  const rows = placement.split("/");
  if (rows.length !== BOARD_SIZE) throw new Error(`Invalid FEN board: ${fen}`);

  const board = createEmptyBoard();
  rows.forEach((text, row) => {
    let col = 0;
    for (const char of text) {
      if (/\d/.test(char)) {
        col += Number(char);
        continue;
      }
      const kind = FEN_KINDS[char.toLowerCase()];
      if (!kind || col >= BOARD_SIZE) throw new Error(`Invalid FEN board: ${fen}`);
      const player: Player = char === char.toLowerCase() ? "black" : "white";
      board[row][col] = { id: `${player}-${kind}-${SQUARE_NAMES[row][col]}`, player, kind };
      col += 1;
    }
    if (col !== BOARD_SIZE) throw new Error(`Invalid FEN board: ${fen}`);
  });
  if (side !== "w" && side !== "b") throw new Error(`Invalid FEN side to move: ${fen}`);

  return {
    board,
    currentPlayer: side === "w" ? "white" : "black",
    castling: {
      white: { kingSide: castlingField.includes("K"), queenSide: castlingField.includes("Q") },
      black: { kingSide: castlingField.includes("k"), queenSide: castlingField.includes("q") }
    },
    enPassant: enPassantField === "-" ? null : parseSquare(enPassantField),
    halfmoveClock: Number(halfmove) || 0,
    fullmoveNumber: Number(fullmove) || 1,
    positionCounts: {},
    moveLog: [],
    status: PLAYING_STATUS,
    ply: 0,
    extra: null
  };
}

export function toFen(state: GameState): string {
  const placement = state.board
    .map((row) => {
      let text = "";
      let empty = 0;
      for (const piece of row) {
        if (!piece) {
          empty += 1;
          continue;
        }
        if (empty) text += empty;
        empty = 0;
        const letter = KIND_LETTERS[piece.kind];
        text += piece.player === "white" ? letter.toUpperCase() : letter;
      }
      return empty ? text + empty : text;
    })
    .join("/");
  const enPassant = state.enPassant ? squareName(state.enPassant) : "-";
  return [
    placement,
    state.currentPlayer === "white" ? "w" : "b",
    castlingText(state.castling),
    enPassant,
    state.halfmoveClock,
    state.fullmoveNumber
  ].join(" ");
}

export function castlingText(castling: CastlingRights): string {
  const text =
    (castling.white.kingSide ? "K" : "") +
    (castling.white.queenSide ? "Q" : "") +
    (castling.black.kingSide ? "k" : "") +
    (castling.black.queenSide ? "q" : "");
  return text || "-";
}

export function createEmptyBoard(): Board {
  return Array.from({ length: BOARD_SIZE }, () => Array<Piece | null>(BOARD_SIZE).fill(null));
}

// A copy of the board whose rows can be changed without touching the original.
export function cloneBoard(board: Board): Board {
  return board.map((row) => row.slice());
}

export function getPieceAt(board: Board, square: Square): Piece | null {
  if (!isInside(square)) return null;
  return board[square.row][square.col];
}

export function findPiece(board: Board, pieceId: string): LocatedPiece | null {
  for (let row = 0; row < BOARD_SIZE; row += 1) {
    for (let col = 0; col < BOARD_SIZE; col += 1) {
      const piece = board[row][col];
      if (piece?.id === pieceId) return { piece, square: { row, col } };
    }
  }
  return null;
}

export function findPieces(board: Board, test: (piece: Piece, square: Square) => boolean): LocatedPiece[] {
  const found: LocatedPiece[] = [];
  for (let row = 0; row < BOARD_SIZE; row += 1) {
    for (let col = 0; col < BOARD_SIZE; col += 1) {
      const piece = board[row][col];
      if (piece && test(piece, { row, col })) found.push({ piece, square: { row, col } });
    }
  }
  return found;
}

export function findKind(board: Board, player: Player, kind: PieceKind): Square | null {
  for (let row = 0; row < BOARD_SIZE; row += 1) {
    for (let col = 0; col < BOARD_SIZE; col += 1) {
      const piece = board[row][col];
      if (piece && piece.kind === kind && piece.player === player) return { row, col };
    }
  }
  return null;
}

export function isDarkSquare(square: Square): boolean {
  return (square.row + square.col) % 2 === 1;
}

export function isInside(square: Square): boolean {
  return square.row >= 0 && square.row < BOARD_SIZE && square.col >= 0 && square.col < BOARD_SIZE;
}

export function sameSquare(a: Square | null | undefined, b: Square | null | undefined): boolean {
  return Boolean(a && b && a.row === b.row && a.col === b.col);
}

export function squareName(square: Square): string {
  return SQUARE_NAMES[square.row][square.col];
}

export function parseSquare(name: string): Square {
  const col = name.charCodeAt(0) - 97;
  const row = BOARD_SIZE - Number(name.slice(1));
  const square = { row, col };
  if (!isInside(square)) throw new Error(`Invalid square: ${name}`);
  return square;
}

export function opponentOf(player: Player): Player {
  return player === "white" ? "black" : "white";
}

export function playerName(player: Player): string {
  return player === "white" ? "White" : "Black";
}

// Rows a pawn of `player` advances per move: White moves up the board (toward row 0).
export function pawnDirection(player: Player): number {
  return player === "white" ? -1 : 1;
}

// The rank (row) a player's pieces start on, and the one they promote on.
export function homeRow(player: Player): number {
  return player === "white" ? BOARD_SIZE - 1 : 0;
}

export function farRow(player: Player): number {
  return player === "white" ? 0 : BOARD_SIZE - 1;
}
