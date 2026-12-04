// FOG OF WAR CHESS. You only see your own pieces and the squares they could move to this turn.
// There is no check: you win by capturing the enemy king.
//
// Rules as played on the main chess servers:
// - Visible: every square holding one of your pieces, and every square any of your pieces could
//   move to (a capture shows the piece it would take). Everything else is fog.
// - No check, no checkmate. A king may move into danger, and castling is allowed out of,
//   through or into attack. Capture the king to win.
// - A side with no move at all is stalemated (a draw). Repetition and the fifty-move rule still
//   draw; insufficient material does not exist (even a lone king can capture a king).
//
// The engine keeps the true board. Each player also has a memory: where they last saw each enemy
// piece. The UI shows those memories as faded "last seen" ghosts, and the bot plays as if every
// remembered piece were still where it was last seen. It never reads the fog.
import {
  BOARD_SIZE,
  defineVariant,
  findKind,
  opponentOf,
  playerName,
  type Board,
  type GameState,
  type Ghost,
  type MoveLogEntry,
  type PieceKind,
  type Player,
  type PlayerView,
  type StdRules
} from "../engine";

// Last-seen enemy pieces, per player, by piece id: square index (row * 8 + col) and kind.
export type Memory = Record<string, { at: number; kind: PieceKind }>;
export type FogExtra = { seen: Record<Player, Memory> };

const index = (row: number, col: number) => row * BOARD_SIZE + col;

// What `player` can see: their own pieces' squares and every square their pieces can move to.
// En passant is only usable by the side to move, so it only counts for them.
export function visibility(state: GameState, player: Player, std: StdRules): boolean[] {
  const probe = state.currentPlayer === player ? state : { ...state, enPassant: null };
  const visible = new Array<boolean>(BOARD_SIZE * BOARD_SIZE).fill(false);
  state.board.forEach((row, r) =>
    row.forEach((piece, c) => {
      if (piece && piece.player === player) visible[index(r, c)] = true;
    })
  );
  for (const move of std.pseudoLegalMoves(probe, player)) {
    visible[index(move.to.row, move.to.col)] = true;
    for (const capture of move.captures) visible[index(capture.row, capture.col)] = true;
  }
  return visible;
}

// Updates `player`'s memory from what they can see now: visible enemy pieces are recorded, and
// memories on visible squares that no longer hold that piece are forgotten.
function remember(board: Board, visible: boolean[], player: Player, memory: Memory): Memory {
  const next: Memory = {};
  for (const [id, entry] of Object.entries(memory)) {
    if (!visible[entry.at]) next[id] = entry;
  }
  board.forEach((row, r) =>
    row.forEach((piece, c) => {
      if (piece && piece.player !== player && visible[index(r, c)]) next[piece.id] = { at: index(r, c), kind: piece.kind };
    })
  );
  return next;
}

function updateMemory(state: GameState<FogExtra>, std: StdRules): FogExtra {
  return {
    seen: {
      white: remember(state.board, visibility(state, "white", std), "white", state.extra.seen.white),
      black: remember(state.board, visibility(state, "black", std), "black", state.extra.seen.black)
    }
  };
}

const kingOf = (state: GameState, player: Player) => findKind(state.board, player, "king");

// Every enemy piece where it starts: both players know the opening position.
function initialMemory(board: Board, player: Player): Memory {
  const memory: Memory = {};
  board.forEach((row, r) =>
    row.forEach((piece, c) => {
      if (piece && piece.player !== player) memory[piece.id] = { at: index(r, c), kind: piece.kind };
    })
  );
  return memory;
}

const PIECE_LETTER: Record<PieceKind, string> = { king: "K", queen: "Q", rook: "R", bishop: "B", knight: "N", pawn: "P" };

// The opponent's moves stay hidden during the game: "?" for a quiet move, "?x" for one that took
// one of your pieces (you notice your own losses).
function logFor(log: MoveLogEntry[], viewer: Player): MoveLogEntry[] {
  return log.map((entry) =>
    entry.player === viewer ? entry : { ...entry, notation: entry.captured.length ? `?x${PIECE_LETTER[entry.captured[0]]}` : "?", check: false }
  );
}

export const fogOfWarChess = defineVariant<FogExtra>({
  id: "fog-of-war-chess",
  name: "Fog of War Chess",
  tagline: "Foundry Chess",
  summary: "You only see the squares your pieces can reach. There is no check: find the enemy king in the fog and capture it.",
  rules: [
    {
      title: "You see what you can reach",
      text: "You see your own pieces and every square they could move to this turn, including any enemy piece you could capture. Everything else is fog."
    },
    {
      title: "Capture the king",
      text: "There is no check and no checkmate. You win by capturing the enemy king, and your king can be captured too. Kings may walk into danger."
    },
    {
      title: "Castling and the rest",
      text: "You may castle even when your king is attacked, or would pass through or land on an attacked square: with no check, only the usual castling conditions apply. Pawns, promotion and en passant work as usual. No legal move at all is stalemate, a draw; repetition and the fifty-move rule also draw."
    },
    {
      title: "Last seen",
      text: "Faded pieces marked ? show where you last saw an enemy piece. They may have moved since. At the start every enemy piece is a ghost on its home square, because you know where the game begins. The move list hides your opponent's moves until the game ends."
    }
  ],
  credit:
    "Fog of war chess (also called dark chess) is a traditional variant, inspired by kriegspiel and made popular on online chess servers. This app is an independent implementation by Foundry.",

  hiddenInformation: true,
  // No check rules: every pseudo-legal move is legal and the king is captured like any piece.
  royal: null,
  pieceValues: { king: 0 },

  initExtra: (state) => ({ seen: { white: initialMemory(state.board, "white"), black: initialMemory(state.board, "black") } }),

  applyMove(state, move, std) {
    const next = std.applyBoardMove(state, move) as GameState<FogExtra>;
    return { ...next, extra: updateMemory(next, std) };
  },

  outcome(state, context, std) {
    for (const player of [state.currentPlayer, opponentOf(state.currentPlayer)]) {
      if (!kingOf(state, player)) {
        const winner = opponentOf(player);
        return { winner, reason: "king-captured", message: `${playerName(winner)} captured the king. ${playerName(winner)} wins` };
      }
    }
    return std.outcome(state, context);
  },

  evaluate(state, me, std) {
    if (!kingOf(state, me)) return -90_000;
    if (!kingOf(state, opponentOf(me))) return 90_000;
    return std.evaluate(state, me);
  },

  view(state, viewer, std) {
    const full = std.view(state, viewer);
    if (viewer === null) {
      return { ...full, notice: state.status.phase !== "playing" ? "Game over: the fog has lifted. The move list now shows every move." : full.notice };
    }
    const visible = visibility(state, viewer, std);
    const fog: boolean[][] = [];
    const board: Board = state.board.map((row, r) => {
      fog.push(row.map((_, c) => !visible[index(r, c)]));
      return row.map((piece, c) => (piece && piece.player !== viewer && !visible[index(r, c)] ? null : piece));
    });
    const enemy = opponentOf(viewer);
    // Last-seen ghosts: remembered enemy pieces on squares the viewer cannot see now.
    const ghosts: Ghost[] = Object.values(state.extra.seen[viewer])
      .filter((entry) => !visible[entry.at])
      .map((entry) => ({
        piece: { player: enemy, kind: entry.kind },
        to: { row: Math.floor(entry.at / BOARD_SIZE), col: entry.at % BOARD_SIZE },
        label: "?",
        style: "last-seen"
      }));
    const last = state.moveLog[state.moveLog.length - 1];
    // The opponent's last move is highlighted only as far as the viewer can see it.
    let lastMove: PlayerView["lastMove"] = full.lastMove;
    let notice: string | undefined;
    if (last && last.player === enemy && last.from && last.to) {
      const seenFrom = visible[index(last.from.row, last.from.col)];
      const seenTo = visible[index(last.to.row, last.to.col)];
      lastMove = seenFrom && seenTo ? { from: last.from, to: last.to } : null;
      if (last.captured.length) {
        notice = `Out of the fog: ${playerName(enemy)} captured your ${last.captured[0]}.`;
      }
    }
    return { ...full, board, fog, ghosts, lastMove, checkSquare: null, moveLog: logFor(full.moveLog, viewer), notice };
  },

  // The bot believes every remembered enemy piece is still where it was last seen.
  botState(state, me) {
    const memory = state.extra.seen[me];
    const board: Board = state.board.map((row) => row.map((piece) => (piece && piece.player === me ? piece : null)));
    const enemy = opponentOf(me);
    // Visible enemy pieces are recorded in memory by applyMove; place every remembered piece.
    for (const [id, entry] of Object.entries(memory)) {
      const row = Math.floor(entry.at / BOARD_SIZE);
      const col = entry.at % BOARD_SIZE;
      if (!board[row][col]) board[row][col] = { id, player: enemy, kind: entry.kind };
    }
    return { ...state, board };
  }
});
