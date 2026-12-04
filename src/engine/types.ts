// Core data types for the chess engine. Everything here is plain, JSON-serializable data, so a
// GameState can be posted to the bot's Web Worker, saved to localStorage or sent to a server.

export const BOARD_SIZE = 8;

export const PLAYERS = ["white", "black"] as const;
export type Player = (typeof PLAYERS)[number];

export const PIECE_KINDS = ["pawn", "knight", "bishop", "rook", "queen", "king"] as const;
export type PieceKind = (typeof PIECE_KINDS)[number];

export const PROMOTION_KINDS = ["queen", "rook", "bishop", "knight"] as const;
export type PromotionKind = (typeof PROMOTION_KINDS)[number];

// row 0 is rank 8 (Black's back rank), row 7 is rank 1. col 0 is the a-file.
export type Square = { row: number; col: number };

export type Piece = {
  // Stable for the whole game, including through promotion.
  id: string;
  player: Player;
  kind: PieceKind;
};

export type Board = (Piece | null)[][];

export type Capture = Square & { pieceId: string };

export type CastleSide = "king" | "queen";

// A move on the board. Variants may generate their own Move records (see Variant.pieceMoves and
// Variant.legalMoves); `id` must be unique among the moves offered in one position.
export type Move = {
  // Long algebraic by default: "e2e4", "e7e8q". Variants may prefix ids ("decoy:e2e4").
  id: string;
  pieceId: string;
  pieceKind: PieceKind;
  player: Player;
  from: Square;
  to: Square;
  // Usually zero or one entry. The captured square differs from `to` only for en passant.
  // Variants may capture several pieces in one move (e.g. an explosion).
  captures: Capture[];
  promotion?: PromotionKind;
  castle?: CastleSide;
  // The rook's half of a castling move.
  rook?: { pieceId: string; from: Square; to: Square };
  enPassant?: boolean;
  // Free-form label a variant attaches to its own moves ("decoy", "teleport"). The engine ignores it.
  tag?: string;
};

// A non-board choice the side to move can make: pass, offer a deal, roll, place a piece...
// Offered by Variant.extraActions and resolved by Variant.applyAction.
export type TurnAction = {
  id: string;
  player: Player;
  label: string;
  description?: string;
  // Anything JSON-serializable the variant needs to resolve the action.
  data?: unknown;
};

export type MoveLogEntry = {
  // Full-move number (1 for White's and Black's first moves).
  turn: number;
  player: Player;
  // The move or action id that was played.
  id: string;
  // Board moves only (actions have no squares).
  pieceId?: string;
  pieceKind?: PieceKind;
  from?: Square;
  to?: Square;
  rook?: { pieceId: string; from: Square; to: Square };
  promotion?: PromotionKind;
  captured: PieceKind[];
  // Standard algebraic notation ("Nbd7", "exd8=Q+", "O-O") or the action's label.
  notation: string;
  check: boolean;
  // Copied from Move.tag / set for actions ("action").
  tag?: string;
};

export type DrawReason =
  | "stalemate"
  | "threefold-repetition"
  | "fifty-move"
  | "insufficient-material"
  | "agreement"
  | (string & {});

export type WinReason = "checkmate" | "resignation" | "timeout" | (string & {});

// How a finished game ended. Variants return their own reasons and messages.
export type Outcome =
  | { winner: Player; reason: WinReason; message: string }
  | { winner: null; reason: DrawReason; message: string };

export type GameStatus =
  | { phase: "playing"; check: boolean; message: string }
  | { phase: "won"; winner: Player; reason: WinReason; message: string }
  | { phase: "draw"; reason: DrawReason; message: string };

export type CastlingRights = Record<Player, { kingSide: boolean; queenSide: boolean }>;

export type GameState<X = any> = {
  board: Board;
  currentPlayer: Player;
  castling: CastlingRights;
  // The square a pawn skipped on the previous move, if it just advanced two squares.
  enPassant: Square | null;
  // Half-moves since the last capture or pawn move (fifty-move rule).
  halfmoveClock: number;
  fullmoveNumber: number;
  // How often each position has occurred since the last irreversible move (threefold repetition).
  positionCounts: Record<string, number>;
  moveLog: MoveLogEntry[];
  status: GameStatus;
  // Moves and actions applied so far (UI uses it to tell fresh states from old ones).
  ply: number;
  // The variant's own state: hidden moves, cooldowns, scores... Must stay JSON-serializable.
  extra: X;
};

// A translucent "maybe" marker drawn over the board (ghost or decoy moves, hidden pieces).
export type Ghost = {
  piece: Pick<Piece, "player" | "kind">;
  from?: Square;
  to: Square;
  label?: string;
  // Extra class name for styling (e.g. "last-seen").
  style?: string;
};

// What one player is allowed to see. Variants with hidden information override Variant.view.
export type PlayerView = {
  board: Board;
  lastMove: { from: Square; to: Square } | null;
  // The royal piece in check (highlighted), if the viewer may know it.
  checkSquare: Square | null;
  ghosts: Ghost[];
  moveLog: MoveLogEntry[];
  // A short line shown above the board ("Black's last move is one of the two ghosts").
  notice?: string;
  // The moves the viewer believes they have, when that differs from the truth (hidden
  // information). The UI offers these instead of the real legal moves; picking one that is not
  // legal in the true position is rejected with a message and changes nothing.
  moves?: Move[];
  // Squares the viewer cannot see (fog of war), as [row][col] = true. Undefined: sees everything.
  fog?: boolean[][];
};

export type LocatedPiece = { piece: Piece; square: Square };

// Options for move generation. The bot's quiescence search asks for tactical moves only; the
// engine also filters, so variants may ignore the flag.
export type MoveGenOptions = { tacticalOnly?: boolean };
