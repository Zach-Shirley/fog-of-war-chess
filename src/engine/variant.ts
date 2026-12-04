// THE VARIANT API. A variant is one object of optional hooks. Every hook you leave out falls back
// to standard chess, and every hook you write receives `std`: the standard implementation of
// everything, so an override can wrap the normal rule instead of rewriting it.
//
// The engine (src/engine/engine.ts), the UI and the bot only ever ask the variant. That is what
// makes one file (src/variant/active.ts) enough to turn this starter into a new game.
// See VARIANT_GUIDE.md for worked examples.
import type {
  GameState,
  Move,
  MoveGenOptions,
  Outcome,
  Piece,
  PieceKind,
  Player,
  PlayerView,
  Square,
  TurnAction
} from "./types";

// Standard chess, bound to the active variant. Building blocks call back into the variant where
// it makes sense: std.pseudoLegalMoves uses Variant.pieceMoves, std.isLegal uses
// Variant.isSquareAttacked, std.pieceMoves respects Variant.canCapture, and so on.
export type StdRules = {
  // Standard movement for one piece (castling included for the king), ignoring check.
  pieceMoves(state: GameState, piece: Piece, from: Square, options?: MoveGenOptions): Move[];
  // Every piece's moves for `player`, through Variant.pieceMoves. Ignores check.
  pseudoLegalMoves(state: GameState, player?: Player, options?: MoveGenOptions): Move[];
  // Fast, purely geometric attack test with standard piece movement.
  isSquareAttacked(state: GameState, square: Square, byPlayer: Player): boolean;
  // Slow but exact for any movement rules: asks Variant.pieceMoves whether `byPlayer` could
  // capture a piece standing on `square`. Use it when you change how pieces capture.
  isSquareAttackedByMoves(state: GameState, square: Square, byPlayer: Player): boolean;
  // The royal piece of `player` is attacked. Always false when Variant.royal is null.
  isInCheck(state: GameState, player: Player): boolean;
  // The check rules for one pseudo-legal move (king safety and castling through check).
  isLegal(state: GameState, move: Move): boolean;
  // pseudoLegalMoves filtered by Variant.isLegal.
  legalMoves(state: GameState, player?: Player, options?: MoveGenOptions): Move[];
  // Moves the pieces and updates castling, en passant, the clocks and the side to move.
  applyBoardMove(state: GameState, move: Move): GameState;
  // Checkmate, stalemate, insufficient material, threefold repetition, fifty-move rule.
  outcome(state: GameState, context: OutcomeContext): Outcome | null;
  // Full information: the real board, the real log.
  view(state: GameState, viewer: Player | null): PlayerView;
  // Material, piece-square tables, king safety. Centipawns, from `me`'s point of view.
  evaluate(state: GameState, me: Player): number;
  // Repetition key: placement, side to move, castling, a usable en passant square.
  positionKey(state: GameState): string;
  // Standard algebraic notation without the check suffix.
  san(move: Move, legalMoves: Move[]): string;
  // The square of `player`'s royal piece, if there is one.
  findRoyal(state: GameState, player: Player): Square | null;
  // Piece value in centipawns (Variant.pieceValues over the standard values).
  pieceValue(kind: PieceKind): number;
};

export type OutcomeContext = {
  // The legal moves and actions of the side to move in `state`.
  moves: Move[];
  actions: TurnAction[];
};

export type RuleNote = { title: string; text: string };

export type Variant<X = any> = {
  // ---- Identity and presentation ------------------------------------------------------------
  // Short machine id, also the localStorage prefix: "diplomatic-chess".
  id: string;
  // "Diplomatic Chess". The tagline sits above the title on the home screen.
  name: string;
  tagline?: string;
  // One or two sentences for the home screen and the manifest description.
  summary?: string;
  // The rules dialog: what is different from chess. Shown above the standard rules.
  rules?: RuleNote[];
  // Credit for the variant's inventor, shown in the rules dialog.
  credit?: string;
  // Rename pieces in the UI and notation ("Diplomat", "D"). Missing kinds keep their chess names.
  pieceNames?: Partial<Record<PieceKind, string>>;
  pieceLetters?: Partial<Record<PieceKind, string>>;
  // Turns off the standard-chess half of the rules dialog (castling, en passant...) if it no longer applies.
  hideStandardRules?: boolean;

  // ---- Setup ----------------------------------------------------------------------------------
  // The starting position. Default: the standard start.
  startFen?: string;
  // The variant's initial `extra` state for any starting position (also used by fromFen).
  initExtra?(state: GameState): X;
  // Last word on a new game (e.g. shuffle the back rank). Not applied to fromFen positions.
  setup?(state: GameState<X>, std: StdRules): GameState<X>;

  // ---- Piece movement -------------------------------------------------------------------------
  // Which piece is royal: in check rules, checkmate and the check highlight. null = no check
  // rules at all (every pseudo-legal move is legal unless isLegal says otherwise). Default "king".
  royal?: PieceKind | null;
  // Moves for one piece, ignoring check. Wrap std.pieceMoves to change or extend one piece kind.
  pieceMoves?(state: GameState<X>, piece: Piece, from: Square, std: StdRules, options: MoveGenOptions): Move[];
  // May `attacker` capture `target`? Default: any enemy piece. Return false for an uncapturable
  // piece; it still blocks. Friendly captures can be allowed here too.
  canCapture?(attacker: Piece, target: Piece, at: Square, state: GameState<X>): boolean;
  // Attack detection for check. Default: std.isSquareAttacked (standard movement). If you change
  // how pieces capture AND keep check rules, return std.isSquareAttackedByMoves(...).
  isSquareAttacked?(state: GameState<X>, square: Square, byPlayer: Player, std: StdRules): boolean;

  // ---- Legality -------------------------------------------------------------------------------
  // Is this pseudo-legal move allowed? Default: std.isLegal (may not leave the royal in check).
  isLegal?(state: GameState<X>, move: Move, std: StdRules): boolean;
  // The whole move list for the side to move. The most general override: multi-step turns,
  // decoy moves, "must capture" rules. Default: std.legalMoves.
  legalMoves?(state: GameState<X>, std: StdRules, options: MoveGenOptions): Move[];

  // ---- Making moves and extra per-turn actions -------------------------------------------------
  // Plays one move. Default: std.applyBoardMove. Wrap it to add side effects or to keep the
  // same player to move (a multi-step turn: the bot and UI follow currentPlayer).
  applyMove?(state: GameState<X>, move: Move, std: StdRules): GameState<X>;
  // Non-board choices for the side to move: pass, roll, declare... Default: none.
  extraActions?(state: GameState<X>, std: StdRules): TurnAction[];
  // Resolves one of those actions. Required if extraActions returns anything.
  applyAction?(state: GameState<X>, action: TurnAction, std: StdRules): GameState<X>;
  // Notation for the move log. Default: standard SAN.
  notation?(state: GameState<X>, move: Move, san: string): string;
  // Appended to the threefold-repetition key: anything in `extra` that makes two
  // identical-looking positions different. Default: nothing.
  positionKeyExtra?(state: GameState<X>): string;

  // ---- Winning and drawing --------------------------------------------------------------------
  // The result of the position for the side to move, or null to keep playing. Evaluated after
  // every move (and by the bot's search). Default: std.outcome.
  outcome?(state: GameState<X>, context: OutcomeContext, std: StdRules): Outcome | null;
  // The status line while playing ("Get your diplomat home"). Default: "White to move" / check.
  turnPrompt?(state: GameState<X>, std: StdRules): string | null;

  // ---- Hidden information ---------------------------------------------------------------------
  // What `viewer` may see (null = an observer who sees everything, used after the game ends).
  // Default: std.view (everything).
  view?(state: GameState<X>, viewer: Player | null, std: StdRules): PlayerView;
  // True if the two players must not see each other's screen: pass-and-play shows a
  // "hand the device over" screen between turns.
  hiddenInformation?: boolean;

  // ---- Bot ------------------------------------------------------------------------------------
  // Static evaluation in centipawns for `me`. Default: std.evaluate.
  evaluate?(state: GameState<X>, me: Player, std: StdRules): number;
  // Standard piece values in centipawns, overridden per kind.
  pieceValues?: Partial<Record<PieceKind, number>>;
  // With hidden information the bot must not search the true state. Return the position the bot
  // believes in (a guess consistent with what `me` can see). Default: the true state.
  botState?(state: GameState<X>, me: Player, random: () => number, std: StdRules): GameState<X>;
  // Take over the bot's choice for a position (e.g. picking a decoy). Return a legal move or
  // action id, or null to let the search decide.
  botChoice?(state: GameState<X>, me: Player, random: () => number, std: StdRules): string | null;
};

// Identity helper that keeps the `extra` type: defineVariant<MyExtra>({ ... }).
export function defineVariant<X = null>(variant: Variant<X>): Variant<X> {
  return variant;
}
