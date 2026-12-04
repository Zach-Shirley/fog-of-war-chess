// The rules engine. createEngine(variant) binds standard chess to one variant and returns the API
// the UI, the bot and the tests use. Pure TypeScript: no DOM, no clock, no randomness.
//
// Layers:
//   std.pieceMoves / std.pseudoLegalMoves  how pieces move, ignoring check
//   std.isLegal                            the check rules (royal piece may not be left attacked)
//   std.applyBoardMove                     moving pieces, castling rights, en passant, clocks
//   std.outcome                            mate, stalemate and the draw rules
//   engine.apply                           one full turn step: validate, play, log, judge
// Every layer asks the variant first (see ./variant.ts).
import {
  ALL_DIRECTIONS,
  DIAGONALS,
  KIND_LETTERS,
  KNIGHT_OFFSETS,
  ORTHOGONALS,
  START_FEN,
  castlingText,
  findKind,
  isDarkSquare,
  opponentOf,
  parseFen,
  pawnDirection,
  playerName,
  squareName,
  PLAYING_STATUS,
  homeRow,
  farRow
} from "./board";
import { STANDARD_PIECE_VALUES, standardEvaluate } from "./evaluate";
import {
  BOARD_SIZE,
  PROMOTION_KINDS,
  type GameState,
  type GameStatus,
  type Move,
  type MoveGenOptions,
  type MoveLogEntry,
  type Outcome,
  type Piece,
  type PieceKind,
  type Player,
  type PlayerView,
  type PromotionKind,
  type Square,
  type TurnAction,
  type CastleSide
} from "./types";
import type { OutcomeContext, StdRules, Variant } from "./variant";

export type Engine<X = any> = ReturnType<typeof createEngine<X>>;

const SAN_LETTERS: Record<PieceKind, string> = { pawn: "", knight: "N", bishop: "B", rook: "R", queen: "Q", king: "K" };
const NO_OPTIONS: MoveGenOptions = {};

export function createEngine<X = any>(variant: Variant<X>) {
  const royal: PieceKind | null = variant.royal === undefined ? "king" : variant.royal;
  const letters: Record<PieceKind, string> = { ...SAN_LETTERS, ...variant.pieceLetters };

  // ------------------------------------------------------------------------------------------
  // Standard building blocks (std)
  // ------------------------------------------------------------------------------------------

  function mayCapture(state: GameState, piece: Piece, target: Piece, row: number, col: number): boolean {
    if (variant.canCapture) return variant.canCapture(piece, target, { row, col }, state);
    return target.player !== piece.player;
  }

  function moveRecord(
    piece: Piece,
    fromRow: number,
    fromCol: number,
    toRow: number,
    toCol: number,
    captured: Piece | null,
    promotion?: PromotionKind
  ): Move {
    const move: Move = {
      id: squareName({ row: fromRow, col: fromCol }) + squareName({ row: toRow, col: toCol }) + (promotion ? KIND_LETTERS[promotion] : ""),
      pieceId: piece.id,
      pieceKind: piece.kind,
      player: piece.player,
      from: { row: fromRow, col: fromCol },
      to: { row: toRow, col: toCol },
      captures: captured ? [{ row: toRow, col: toCol, pieceId: captured.id }] : []
    };
    if (promotion) move.promotion = promotion;
    return move;
  }

  function stepMoves(state: GameState, piece: Piece, row: number, col: number, offsets: readonly (readonly [number, number])[], tactical: boolean, out: Move[]) {
    for (const [dr, dc] of offsets) {
      const r = row + dr;
      const c = col + dc;
      if (r < 0 || r >= BOARD_SIZE || c < 0 || c >= BOARD_SIZE) continue;
      const target = state.board[r][c];
      if (!target) {
        if (!tactical) out.push(moveRecord(piece, row, col, r, c, null));
      } else if (mayCapture(state, piece, target, r, c)) {
        out.push(moveRecord(piece, row, col, r, c, target));
      }
    }
  }

  function slideMoves(state: GameState, piece: Piece, row: number, col: number, directions: readonly (readonly [number, number])[], tactical: boolean, out: Move[]) {
    for (const [dr, dc] of directions) {
      let r = row + dr;
      let c = col + dc;
      while (r >= 0 && r < BOARD_SIZE && c >= 0 && c < BOARD_SIZE) {
        const target = state.board[r][c];
        if (target) {
          if (mayCapture(state, piece, target, r, c)) out.push(moveRecord(piece, row, col, r, c, target));
          break;
        }
        if (!tactical) out.push(moveRecord(piece, row, col, r, c, null));
        r += dr;
        c += dc;
      }
    }
  }

  function pawnMoves(state: GameState, piece: Piece, row: number, col: number, tactical: boolean, out: Move[]) {
    const forward = pawnDirection(piece.player);
    const startRow = homeRow(piece.player) + forward;
    const promotionRow = farRow(piece.player);
    const r = row + forward;
    if (r < 0 || r >= BOARD_SIZE) return;

    const push = (toRow: number, toCol: number, captured: Piece | null) => {
      if (toRow === promotionRow) {
        for (const kind of PROMOTION_KINDS) out.push(moveRecord(piece, row, col, toRow, toCol, captured, kind));
      } else {
        out.push(moveRecord(piece, row, col, toRow, toCol, captured));
      }
    };

    if (!state.board[r][col] && (!tactical || r === promotionRow)) {
      push(r, col, null);
      if (row === startRow && !tactical && !state.board[r + forward][col]) {
        out.push(moveRecord(piece, row, col, r + forward, col, null));
      }
    }

    for (const dc of [-1, 1]) {
      const c = col + dc;
      if (c < 0 || c >= BOARD_SIZE) continue;
      const target = state.board[r][c];
      if (target) {
        if (mayCapture(state, piece, target, r, c)) push(r, c, target);
        continue;
      }
      const ep = state.enPassant;
      if (ep && ep.row === r && ep.col === c) {
        const victim = state.board[row][c];
        if (victim && victim.kind === "pawn" && victim.player !== piece.player && mayCapture(state, piece, victim, row, c)) {
          const move = moveRecord(piece, row, col, r, c, null);
          move.captures = [{ row, col: c, pieceId: victim.id }];
          move.enPassant = true;
          out.push(move);
        }
      }
    }
  }

  // Castling by rights and empty squares only. "Not out of, through or into check" is a check
  // rule, so it lives in isLegal.
  function castlingMoves(state: GameState, king: Piece, row: number, col: number, out: Move[]) {
    if (row !== homeRow(king.player) || col !== 4) return;
    const rights = state.castling[king.player];
    const line = state.board[row];
    const add = (side: CastleSide, rookCol: number, kingTo: number, rookTo: number, empty: number[]) => {
      const rook = line[rookCol];
      if (!rook || rook.kind !== "rook" || rook.player !== king.player) return;
      if (empty.some((c) => line[c])) return;
      const move = moveRecord(king, row, col, row, kingTo, null);
      move.castle = side;
      move.rook = { pieceId: rook.id, from: { row, col: rookCol }, to: { row, col: rookTo } };
      out.push(move);
    };
    if (rights.kingSide) add("king", 7, 6, 5, [5, 6]);
    if (rights.queenSide) add("queen", 0, 2, 3, [1, 2, 3]);
  }

  function standardPieceMoves(state: GameState, piece: Piece, from: Square, options: MoveGenOptions = NO_OPTIONS): Move[] {
    const out: Move[] = [];
    const tactical = Boolean(options.tacticalOnly);
    const { row, col } = from;
    switch (piece.kind) {
      case "pawn":
        pawnMoves(state, piece, row, col, tactical, out);
        break;
      case "knight":
        stepMoves(state, piece, row, col, KNIGHT_OFFSETS, tactical, out);
        break;
      case "bishop":
        slideMoves(state, piece, row, col, DIAGONALS, tactical, out);
        break;
      case "rook":
        slideMoves(state, piece, row, col, ORTHOGONALS, tactical, out);
        break;
      case "queen":
        slideMoves(state, piece, row, col, ALL_DIRECTIONS, tactical, out);
        break;
      case "king":
        stepMoves(state, piece, row, col, ALL_DIRECTIONS, tactical, out);
        if (!tactical) castlingMoves(state, piece, row, col, out);
        break;
    }
    return out;
  }

  function pseudoLegalMoves(state: GameState, player: Player = state.currentPlayer, options: MoveGenOptions = NO_OPTIONS): Move[] {
    const moves: Move[] = [];
    for (let row = 0; row < BOARD_SIZE; row += 1) {
      for (let col = 0; col < BOARD_SIZE; col += 1) {
        const piece = state.board[row][col];
        if (!piece || piece.player !== player) continue;
        const from = { row, col };
        const list = variant.pieceMoves
          ? variant.pieceMoves(state as GameState<X>, piece, from, std, options)
          : standardPieceMoves(state, piece, from, options);
        for (const move of list) moves.push(move);
      }
    }
    return moves;
  }

  function isSquareAttackedStandard(state: GameState, square: Square, byPlayer: Player): boolean {
    const { row, col } = square;
    const board = state.board;
    for (const [dr, dc] of KNIGHT_OFFSETS) {
      const r = row + dr;
      const c = col + dc;
      if (r < 0 || r >= BOARD_SIZE || c < 0 || c >= BOARD_SIZE) continue;
      const piece = board[r][c];
      if (piece && piece.player === byPlayer && piece.kind === "knight") return true;
    }
    // A pawn attacks one row ahead of itself, so the attacker sits one row behind the square.
    const pawnRow = row - pawnDirection(byPlayer);
    if (pawnRow >= 0 && pawnRow < BOARD_SIZE) {
      for (const dc of [-1, 1]) {
        const c = col + dc;
        if (c < 0 || c >= BOARD_SIZE) continue;
        const piece = board[pawnRow][c];
        if (piece && piece.player === byPlayer && piece.kind === "pawn") return true;
      }
    }
    for (let index = 0; index < ALL_DIRECTIONS.length; index += 1) {
      const [dr, dc] = ALL_DIRECTIONS[index];
      const diagonal = index < DIAGONALS.length;
      let r = row + dr;
      let c = col + dc;
      let distance = 1;
      while (r >= 0 && r < BOARD_SIZE && c >= 0 && c < BOARD_SIZE) {
        const piece = board[r][c];
        if (piece) {
          if (piece.player === byPlayer) {
            const slides = piece.kind === "queen" || (diagonal ? piece.kind === "bishop" : piece.kind === "rook");
            if (slides || (distance === 1 && piece.kind === "king")) return true;
          }
          break;
        }
        r += dr;
        c += dc;
        distance += 1;
      }
    }
    return false;
  }

  function isSquareAttackedByMoves(state: GameState, square: Square, byPlayer: Player): boolean {
    // Put a stand-in enemy piece on the square (or keep the real one) and ask whether any of
    // byPlayer's moves would capture there.
    const existing = state.board[square.row][square.col];
    let probe = state;
    if (!existing || existing.player === byPlayer) {
      const board = state.board.slice();
      board[square.row] = board[square.row].slice();
      board[square.row][square.col] = { id: "__probe__", player: opponentOf(byPlayer), kind: existing?.kind ?? "pawn" };
      probe = { ...state, board };
    }
    return pseudoLegalMoves(probe, byPlayer, { tacticalOnly: true }).some((move) =>
      move.captures.some((capture) => capture.row === square.row && capture.col === square.col)
    );
  }

  function isSquareAttacked(state: GameState, square: Square, byPlayer: Player): boolean {
    return variant.isSquareAttacked
      ? variant.isSquareAttacked(state as GameState<X>, square, byPlayer, std)
      : isSquareAttackedStandard(state, square, byPlayer);
  }

  function findRoyal(state: GameState, player: Player): Square | null {
    return royal ? findKind(state.board, player, royal) : null;
  }

  function isInCheck(state: GameState, player: Player): boolean {
    const square = findRoyal(state, player);
    return square ? isSquareAttacked(state, square, opponentOf(player)) : false;
  }

  // Just the pieces: used for the king-safety test, where castling rights and clocks do not matter.
  function movePieces(state: GameState, move: Move): GameState {
    const board = state.board.slice();
    const touch = (row: number) => {
      if (board[row] === state.board[row]) board[row] = board[row].slice();
    };
    const piece = state.board[move.from.row][move.from.col];
    if (!piece) throw new Error(`No piece on ${squareName(move.from)}`);
    touch(move.from.row);
    board[move.from.row][move.from.col] = null;
    for (const capture of move.captures) {
      touch(capture.row);
      board[capture.row][capture.col] = null;
    }
    touch(move.to.row);
    board[move.to.row][move.to.col] = move.promotion ? { ...piece, kind: move.promotion } : piece;
    if (move.rook) {
      touch(move.rook.from.row);
      touch(move.rook.to.row);
      const rook = board[move.rook.from.row][move.rook.from.col];
      board[move.rook.from.row][move.rook.from.col] = null;
      board[move.rook.to.row][move.rook.to.col] = rook;
    }
    return { ...state, board };
  }

  function isLegalStandard(state: GameState, move: Move): boolean {
    if (!royal) return true;
    const enemy = opponentOf(move.player);
    if (move.castle) {
      if (isSquareAttacked(state, move.from, enemy)) return false;
      const transit = { row: move.from.row, col: (move.from.col + move.to.col) / 2 };
      if (isSquareAttacked(state, transit, enemy)) return false;
    }
    const next = movePieces(state, move);
    const square = findRoyal(next, move.player);
    return square ? !isSquareAttacked(next, square, enemy) : true;
  }

  function legalMovesStandard(state: GameState, player: Player = state.currentPlayer, options: MoveGenOptions = NO_OPTIONS): Move[] {
    const pseudo = pseudoLegalMoves(state, player, options);
    if (variant.isLegal) return pseudo.filter((move) => variant.isLegal!(state as GameState<X>, move, std));
    if (!royal) return pseudo;
    return pseudo.filter((move) => isLegalStandard(state, move));
  }

  function applyBoardMove(state: GameState, move: Move): GameState {
    const piece = state.board[move.from.row][move.from.col];
    if (!piece) throw new Error(`No piece on ${squareName(move.from)}`);
    const { board } = movePieces(state, move);
    const { from, to } = move;

    let castling = state.castling;
    const loseRight = (player: Player, side: "kingSide" | "queenSide") => {
      if (!castling[player][side]) return;
      castling = { ...castling, [player]: { ...castling[player], [side]: false } };
    };
    if (piece.kind === "king") {
      loseRight(piece.player, "kingSide");
      loseRight(piece.player, "queenSide");
    }
    // A rook leaving its corner, or anything landing on (or captured on) a corner, ends castling on that side.
    for (const square of [from, to, ...move.captures]) {
      if (square.col !== 0 && square.col !== BOARD_SIZE - 1) continue;
      const owner: Player | null = square.row === BOARD_SIZE - 1 ? "white" : square.row === 0 ? "black" : null;
      if (owner) loseRight(owner, square.col === 0 ? "queenSide" : "kingSide");
    }

    const doublePush = piece.kind === "pawn" && Math.abs(to.row - from.row) === 2;
    const irreversible = piece.kind === "pawn" || move.captures.length > 0;
    return {
      ...state,
      board,
      castling,
      currentPlayer: opponentOf(move.player),
      enPassant: doublePush ? { row: (from.row + to.row) / 2, col: from.col } : null,
      halfmoveClock: irreversible ? 0 : state.halfmoveClock + 1,
      fullmoveNumber: state.fullmoveNumber + (move.player === "black" ? 1 : 0),
      status: PLAYING_STATUS
    };
  }

  // King against king, king and one minor against king, or only same-coloured bishops.
  // Only meaningful with a royal king and standard capture rules.
  function hasInsufficientMaterial(state: GameState): boolean {
    let knights = 0;
    let lightBishops = 0;
    let darkBishops = 0;
    for (let row = 0; row < BOARD_SIZE; row += 1) {
      for (let col = 0; col < BOARD_SIZE; col += 1) {
        const piece = state.board[row][col];
        if (!piece || piece.kind === "king") continue;
        if (piece.kind === "knight") knights += 1;
        else if (piece.kind === "bishop") {
          if (isDarkSquare({ row, col })) darkBishops += 1;
          else lightBishops += 1;
        } else return false;
      }
    }
    if (knights === 0) return lightBishops === 0 || darkBishops === 0;
    return knights === 1 && lightBishops + darkBishops === 0;
  }

  function positionKey(state: GameState): string {
    let key = "";
    for (let row = 0; row < BOARD_SIZE; row += 1) {
      for (let col = 0; col < BOARD_SIZE; col += 1) {
        const piece = state.board[row][col];
        key += piece ? (piece.player === "white" ? KIND_LETTERS[piece.kind].toUpperCase() : KIND_LETTERS[piece.kind]) : ".";
      }
    }
    key += state.currentPlayer === "white" ? " w " : " b ";
    key += castlingText(state.castling);
    if (state.enPassant) {
      // Only an en passant square that a pawn could actually use makes the position different.
      const { row, col } = state.enPassant;
      const pawnRow = row - pawnDirection(state.currentPlayer);
      for (const dc of [-1, 1]) {
        const piece = state.board[pawnRow]?.[col + dc];
        if (piece && piece.kind === "pawn" && piece.player === state.currentPlayer) {
          key += ` ${squareName(state.enPassant)}`;
          break;
        }
      }
    }
    if (variant.positionKeyExtra) key += ` | ${variant.positionKeyExtra(state as GameState<X>)}`;
    return key;
  }

  function hasRepeats(state: GameState): boolean {
    for (const key in state.positionCounts) if (state.positionCounts[key] >= 2) return true;
    return false;
  }

  function outcomeStandard(state: GameState, context: OutcomeContext): Outcome | null {
    const player = state.currentPlayer;
    const hasMove = context.moves.length > 0 || context.actions.length > 0;
    if (!hasMove) {
      if (royal && isInCheck(state, player)) {
        const winner = opponentOf(player);
        return { winner, reason: "checkmate", message: `Checkmate. ${playerName(winner)} wins` };
      }
      return { winner: null, reason: "stalemate", message: `Draw by stalemate: ${playerName(player)} has no legal move` };
    }
    if (royal === "king" && hasInsufficientMaterial(state)) {
      return { winner: null, reason: "insufficient-material", message: "Draw: neither side has enough material to checkmate" };
    }
    // Building the key is only worth it once some position has already occurred twice.
    if (hasRepeats(state) && (state.positionCounts[positionKey(state)] ?? 0) >= 3) {
      return { winner: null, reason: "threefold-repetition", message: "Draw by threefold repetition" };
    }
    if (state.halfmoveClock >= 100) {
      return { winner: null, reason: "fifty-move", message: "Draw by the fifty-move rule" };
    }
    return null;
  }

  function viewStandard(state: GameState, _viewer: Player | null): PlayerView {
    const last = [...state.moveLog].reverse().find((entry) => entry.from && entry.to);
    const status = state.status;
    let checkSquare: Square | null = null;
    if (status.phase === "playing" && status.check) checkSquare = findRoyal(state, state.currentPlayer);
    if (status.phase === "won" && status.reason === "checkmate") checkSquare = findRoyal(state, opponentOf(status.winner));
    return {
      board: state.board,
      lastMove: last ? { from: last.from!, to: last.to! } : null,
      checkSquare,
      ghosts: [],
      moveLog: state.moveLog
    };
  }

  function pieceValue(kind: PieceKind): number {
    return variant.pieceValues?.[kind] ?? STANDARD_PIECE_VALUES[kind];
  }

  function sanWithoutSuffix(move: Move, legalMoves: Move[]): string {
    if (move.castle) return move.castle === "king" ? "O-O" : "O-O-O";
    const capture = move.captures.length > 0;
    const destination = squareName(move.to);
    const fromName = squareName(move.from);
    if (move.pieceKind === "pawn") {
      const promotion = move.promotion ? `=${letters[move.promotion]}` : "";
      return `${capture ? `${fromName[0]}x` : ""}${destination}${promotion}`;
    }
    // Disambiguate when another piece of the same kind could also reach the square:
    // by file if that is enough, otherwise by rank, otherwise by both.
    const rivals = legalMoves.filter(
      (other) =>
        other.pieceId !== move.pieceId &&
        other.pieceKind === move.pieceKind &&
        other.tag === move.tag &&
        other.to.row === move.to.row &&
        other.to.col === move.to.col
    );
    let origin = "";
    if (rivals.length > 0) {
      if (!rivals.some((other) => other.from.col === move.from.col)) origin = fromName[0];
      else if (!rivals.some((other) => other.from.row === move.from.row)) origin = fromName[1];
      else origin = fromName;
    }
    return `${letters[move.pieceKind]}${origin}${capture ? "x" : ""}${destination}`;
  }

  const std: StdRules = {
    pieceMoves: standardPieceMoves,
    pseudoLegalMoves,
    isSquareAttacked: isSquareAttackedStandard,
    isSquareAttackedByMoves,
    isInCheck,
    isLegal: isLegalStandard,
    legalMoves: legalMovesStandard,
    applyBoardMove,
    outcome: outcomeStandard,
    view: viewStandard,
    evaluate: (state, me) => standardEvaluate(state, me, pieceValue, royal),
    positionKey,
    san: sanWithoutSuffix,
    findRoyal,
    pieceValue
  };

  // ------------------------------------------------------------------------------------------
  // The engine API: every call goes through the variant's hooks
  // ------------------------------------------------------------------------------------------

  const asX = (state: GameState) => state as GameState<X>;

  // Legal moves regardless of the game status (the bot and perft use this).
  function generateMoves(state: GameState, options: MoveGenOptions = NO_OPTIONS): Move[] {
    const moves = variant.legalMoves ? variant.legalMoves(asX(state), std, options) : legalMovesStandard(state, state.currentPlayer, options);
    return options.tacticalOnly ? moves.filter((move) => move.captures.length > 0 || move.promotion) : moves;
  }

  function generateActions(state: GameState): TurnAction[] {
    return variant.extraActions ? variant.extraActions(asX(state), std) : [];
  }

  // Fast path for search: plays a move without legality checks, log, repetition or status.
  function makeMove(state: GameState, move: Move): GameState<X> {
    return asX(variant.applyMove ? variant.applyMove(asX(state), move, std) : applyBoardMove(state, move));
  }

  function makeAction(state: GameState, action: TurnAction): GameState<X> {
    if (!variant.applyAction) throw new Error(`Variant ${variant.id} offers actions but has no applyAction`);
    return variant.applyAction(asX(state), action, std);
  }

  function outcome(state: GameState, context?: OutcomeContext): Outcome | null {
    const ctx = context ?? { moves: generateMoves(state), actions: generateActions(state) };
    return variant.outcome ? variant.outcome(asX(state), ctx, std) : outcomeStandard(state, ctx);
  }

  function statusOf(state: GameState): GameStatus {
    const result = outcome(state);
    if (result) {
      return result.winner
        ? { phase: "won", winner: result.winner, reason: result.reason, message: result.message }
        : { phase: "draw", reason: result.reason, message: result.message };
    }
    const check = isInCheck(state, state.currentPlayer);
    const prompt = variant.turnPrompt?.(asX(state), std);
    const message = prompt ?? (check ? `${playerName(state.currentPlayer)} is in check` : `${playerName(state.currentPlayer)} to move`);
    return { phase: "playing", check, message };
  }

  function finishSetup(state: GameState): GameState<X> {
    const counted = { ...state, positionCounts: { [positionKey(state)]: 1 } };
    return asX({ ...counted, status: statusOf(counted) });
  }

  function createInitialState(): GameState<X> {
    let state = parseFen(variant.startFen ?? START_FEN);
    state = { ...state, extra: variant.initExtra ? variant.initExtra(state) : null };
    if (variant.setup) state = variant.setup(asX(state), std);
    return finishSetup(state);
  }

  function fromFen(fen: string): GameState<X> {
    const state = parseFen(fen);
    return finishSetup({ ...state, extra: variant.initExtra ? variant.initExtra(state) : null });
  }

  function legalMoves(state: GameState): Move[] {
    return state.status.phase === "playing" ? generateMoves(state) : [];
  }

  function actions(state: GameState): TurnAction[] {
    return state.status.phase === "playing" ? generateActions(state) : [];
  }

  // Plays one legal move or action (by id) for the side to move and returns the new state.
  // Throws on an illegal id. The input state is never changed.
  function apply(state: GameState, id: string): GameState<X> {
    if (state.status.phase !== "playing") throw new Error("The game is over");
    const moves = generateMoves(state);
    const move = moves.find((candidate) => candidate.id === id);
    const action = move ? null : generateActions(state).find((candidate) => candidate.id === id);
    if (!move && !action) throw new Error(`Illegal move: ${id}`);

    const mover = state.currentPlayer;
    let next: GameState;
    let entry: MoveLogEntry;
    let irreversible: boolean;
    if (move) {
      const captured = move.captures
        .map((capture) => state.board[capture.row][capture.col]?.kind)
        .filter((kind): kind is PieceKind => Boolean(kind));
      next = makeMove(state, move);
      irreversible = move.pieceKind === "pawn" || captured.length > 0;
      entry = {
        turn: state.fullmoveNumber,
        player: mover,
        id: move.id,
        pieceId: move.pieceId,
        pieceKind: move.pieceKind,
        from: move.from,
        to: move.to,
        captured,
        notation: sanWithoutSuffix(move, moves),
        check: false
      };
      if (move.rook) entry.rook = move.rook;
      if (move.promotion) entry.promotion = move.promotion;
      if (move.tag) entry.tag = move.tag;
      if (variant.notation) entry.notation = variant.notation(asX(state), move, entry.notation);
    } else {
      next = makeAction(state, action!);
      irreversible = false;
      entry = { turn: state.fullmoveNumber, player: mover, id: action!.id, captured: [], notation: action!.label, check: false, tag: "action" };
    }

    const key = positionKey(next);
    const positionCounts = irreversible ? { [key]: 1 } : { ...state.positionCounts, [key]: (state.positionCounts[key] ?? 0) + 1 };
    const counted: GameState = { ...next, positionCounts, ply: state.ply + 1 };
    const status = statusOf(counted);
    const turnPassed = counted.currentPlayer !== mover;
    const mate = status.phase === "won" && status.reason === "checkmate";
    entry.check = turnPassed && (mate || isInCheck(counted, counted.currentPlayer));
    if (move && turnPassed && !variant.notation) entry.notation += mate ? "#" : entry.check ? "+" : "";
    return asX({ ...counted, moveLog: [...state.moveLog, entry], status });
  }

  function resign(state: GameState, player: Player = state.currentPlayer): GameState<X> {
    if (state.status.phase !== "playing") return asX(state);
    const winner = opponentOf(player);
    return asX({ ...state, status: { phase: "won", winner, reason: "resignation", message: `${playerName(winner)} wins by resignation` } });
  }

  function view(state: GameState, viewer: Player | null): PlayerView {
    return variant.view ? variant.view(asX(state), viewer, std) : viewStandard(state, viewer);
  }

  // Counts the leaf positions `depth` plies deep through the variant's own moves.
  function perft(state: GameState, depth: number): number {
    if (depth === 0) return 1;
    const moves = generateMoves(state);
    if (depth === 1) return moves.length;
    let nodes = 0;
    for (const move of moves) nodes += perft(makeMove(state, move), depth - 1);
    return nodes;
  }

  function moveToSan(state: GameState, id: string): string {
    const next = apply(state, id);
    return next.moveLog[next.moveLog.length - 1].notation;
  }

  // Finds the legal move written as `san` ("Nf3", "exd5", "O-O", "e8=Q"; check marks optional).
  function findMoveBySan(state: GameState, san: string): Move | null {
    const wanted = san.replace(/[+#!?]/g, "");
    const moves = generateMoves(state);
    return moves.find((move) => sanWithoutSuffix(move, moves) === wanted) ?? null;
  }

  // Plays a list of SAN moves from `state` (tests and scripted demos).
  function playSan(state: GameState, sans: string[]): GameState<X> {
    let current = asX(state);
    for (const san of sans) {
      const move = findMoveBySan(current, san);
      if (!move) throw new Error(`No legal move ${san} in ${current.moveLog.length} plies`);
      current = apply(current, move.id);
    }
    return current;
  }

  function pieceName(kind: PieceKind): string {
    return variant.pieceNames?.[kind] ?? kind[0].toUpperCase() + kind.slice(1);
  }

  return {
    variant,
    std,
    royal,
    createInitialState,
    fromFen,
    legalMoves,
    actions,
    apply,
    resign,
    view,
    generateMoves,
    generateActions,
    makeMove,
    makeAction,
    outcome,
    isInCheck,
    perft,
    moveToSan,
    findMoveBySan,
    playSan,
    pieceName,
    pieceValue
  };
}
