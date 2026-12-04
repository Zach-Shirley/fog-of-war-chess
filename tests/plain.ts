// Standard chess through the engine, with short helper names for the rules tests.
import { createEngine, getMaterial as materialOf, getPieceAt as pieceAt, type GameState, type Player, type Square } from "../src/engine";
import { standardChess } from "../src/variant/standard";

export * from "../src/engine";
export const engine = createEngine(standardChess);

export const createInitialState = () => engine.createInitialState();
export const fromFen = (fen: string) => engine.fromFen(fen);
export const applyMove = (state: GameState, id: string) => engine.apply(state, id);
export const getLegalMoves = (state: GameState) => engine.legalMoves(state);
export const findMoveBySan = (state: GameState, san: string) => engine.findMoveBySan(state, san);
export const resignGame = (state: GameState, player?: Player) => engine.resign(state, player);
export const perft = (state: GameState, depth: number) => engine.perft(state, depth);
export const getPseudoLegalMoves = (state: GameState, player?: Player) => engine.std.pseudoLegalMoves(state, player);
export const isSquareAttacked = (state: GameState, square: Square, by: Player) => engine.std.isSquareAttacked(state, square, by);
export const getPieceAt = (state: GameState, square: Square) => pieceAt(state.board, square);
export const getMaterial = (state: GameState) => materialOf(state.board, state.moveLog);
export const getCheckedKingSquare = (state: GameState) => engine.view(state, null).checkSquare;
