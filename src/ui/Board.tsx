import type { ReactNode } from "react";
import {
  BOARD_SIZE,
  engine,
  isDarkSquare,
  playerName,
  sameSquare,
  squareName,
  type Ghost,
  type Move,
  type MoveLogEntry,
  type Piece,
  type Player,
  type PlayerView,
  type Square
} from "../game";
import { PieceToken, pieceSprite, type PieceAnimation } from "./PieceToken";

const indexes = Array.from({ length: BOARD_SIZE }, (_, index) => index);

type BoardProps = {
  // What the viewer may see: board, last move, check highlight, ghosts.
  view: PlayerView;
  // Whose pieces sit at the bottom of the screen.
  perspective: Player;
  label: string;
  selectedPieceId: string | null;
  // Moves of the selected piece; their destinations are marked.
  targets: Move[];
  // Pieces the local player can move right now (they get a pointer and a hover lift).
  movablePieceIds?: ReadonlySet<string> | ReadonlyMap<string, unknown>;
  animation: PieceAnimation | null;
  onAnimationEnd: (animationId: number) => void;
  onSquareClick: (square: Square) => void;
  // Variant UI hooks: a status badge drawn over a piece, and extra class names for a square.
  pieceBadge?: (piece: Piece, square: Square) => ReactNode;
  squareClassName?: (square: Square, piece: Piece | null) => string;
  // Covers the board (pass-and-play hand-over with hidden information).
  hidden?: boolean;
};

// The one board renderer for every mode.
export function Board({
  view,
  perspective,
  label,
  selectedPieceId,
  targets,
  movablePieceIds,
  animation,
  onAnimationEnd,
  onSquareClick,
  pieceBadge,
  squareClassName,
  hidden = false
}: BoardProps) {
  const rows = perspective === "black" ? [...indexes].reverse() : indexes;
  const cols = perspective === "black" ? [...indexes].reverse() : indexes;
  const { lastMove, checkSquare } = view;

  const animationFor = (piece: Piece): PieceAnimation | null => {
    if (!animation) return null;
    if (animation.pieceId === piece.id) return animation;
    if (animation.companion?.pieceId === piece.id) return { ...animation, ...animation.companion, mode: "slide" };
    return null;
  };
  const ghostsOn = (row: number, col: number) => view.ghosts.filter((ghost) => ghost.to.row === row && ghost.to.col === col);
  const ghostFrom = (row: number, col: number) => view.ghosts.filter((ghost) => ghost.from && ghost.from.row === row && ghost.from.col === col);

  return (
    <div className={`board-frame ${hidden ? "board-hidden" : ""}`}>
      <div className="board" role="grid" aria-label={label}>
        {rows.flatMap((row, visualRow) =>
          cols.map((col, visualCol) => {
            const square = { row, col };
            const piece = hidden ? null : view.board[row][col];
            const target = targets.find((move) => move.to.row === row && move.to.col === col);
            const inCheck = !hidden && sameSquare(checkSquare, square);
            const ghosts = hidden ? [] : ghostsOn(row, col);
            const origins = hidden ? [] : ghostFrom(row, col);
            const classes = [
              "square",
              isDarkSquare(square) ? "dark-square" : "light-square",
              target ? "legal-square" : "",
              target?.captures.length ? "capture-square" : "",
              piece && movablePieceIds?.has(piece.id) ? "movable-square" : "",
              piece && selectedPieceId === piece.id ? "selected-square" : "",
              !hidden && lastMove && (sameSquare(lastMove.from, square) || sameSquare(lastMove.to, square)) ? "last-move-square" : "",
              origins.length ? "ghost-origin-square" : "",
              inCheck ? "check-square" : "",
              squareClassName?.(square, piece) ?? ""
            ];

            return (
              <button
                className={classes.filter(Boolean).join(" ")}
                key={`${row}-${col}`}
                type="button"
                role="gridcell"
                data-square={squareName(square)}
                data-piece={piece ? `${piece.player}-${piece.kind}` : undefined}
                aria-label={squareAriaLabel(square, piece, target, inCheck, ghosts)}
                onClick={() => onSquareClick(square)}
              >
                {visualCol === 0 ? <span className="rank-label" aria-hidden="true">{BOARD_SIZE - row}</span> : null}
                {visualRow === BOARD_SIZE - 1 ? <span className="file-label" aria-hidden="true">{String.fromCharCode(97 + col)}</span> : null}
                {target ? <span className="move-target" aria-hidden="true" /> : null}
                {piece ? (
                  <PieceToken piece={piece} animation={animationFor(piece)} onAnimationEnd={onAnimationEnd} badge={pieceBadge?.(piece, square)} />
                ) : null}
                {ghosts.map((ghost, index) => (
                  <span className={`ghost-piece ${ghost.style ?? ""}`} key={index} aria-hidden="true">
                    <img src={pieceSprite(ghost.piece.player, ghost.piece.kind)} alt="" draggable="false" />
                    {ghost.label ? <span className="ghost-label">{ghost.label}</span> : null}
                  </span>
                ))}
                {origins.map((ghost, index) => (ghost.label ? <span className="ghost-origin-label" key={index} aria-hidden="true">{ghost.label}</span> : null))}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}

function squareAriaLabel(square: Square, piece: Piece | null, move: Move | undefined, inCheck: boolean, ghosts: Ghost[]) {
  const contents = piece ? `${playerName(piece.player)} ${engine.pieceName(piece.kind).toLowerCase()}` : "empty";
  const checkText = inCheck ? ", in check" : "";
  const moveText = move ? (move.captures.length > 0 ? ", capture destination" : ", legal destination") : "";
  const ghostText = ghosts.map((ghost) => `, possible ${playerName(ghost.piece.player)} ${engine.pieceName(ghost.piece.kind).toLowerCase()}${ghost.label ? ` ${ghost.label}` : ""}`).join("");
  return `${squareName(square)}, ${contents}${checkText}${moveText}${ghostText}`;
}

// Builds the animation for a move seen from `perspective` (a flipped board mirrors both axes).
// Knights hop; everything else slides. Castling slides the rook along with the king.
export function moveAnimation(
  move: Pick<MoveLogEntry, "from" | "to" | "pieceKind" | "rook">,
  options: { id: number; pieceId: string; perspective: Player; direction: PieceAnimation["direction"] }
): PieceAnimation | null {
  if (!move.from || !move.to) return null;
  const flip = options.perspective === "black" ? -1 : 1;
  const sign = options.direction === "from" ? -1 : 1;
  const offset = (from: Square, to: Square) => ({
    dx: (to.col - from.col) * flip * sign,
    dy: (to.row - from.row) * flip * sign
  });
  return {
    id: options.id,
    pieceId: options.pieceId,
    mode: move.pieceKind === "knight" ? "hop" : "slide",
    direction: options.direction,
    ...offset(move.from, move.to),
    companion: move.rook ? { pieceId: move.rook.pieceId, ...offset(move.rook.from, move.rook.to) } : undefined
  };
}

export function groupMovesByPiece(moves: Move[]) {
  const grouped = new Map<string, Move[]>();
  for (const move of moves) grouped.set(move.pieceId, [...(grouped.get(move.pieceId) ?? []), move]);
  return grouped;
}

// The moves of the selected piece that land on `square`: one normally, four for a promotion.
export function movesTo(moves: Move[], square: Square) {
  return moves.filter((move) => move.to.row === square.row && move.to.col === square.col);
}
