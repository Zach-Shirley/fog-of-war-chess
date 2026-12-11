import { PIECE_POINTS, getMaterial, opponentOf, type PieceKind, type Player, type PlayerView } from "../game";
import { pieceSprite } from "./PieceToken";

const ORDER: PieceKind[] = ["queen", "rook", "bishop", "knight", "pawn"];

// Row beside a player's name: the enemy pieces they have taken, plus "+N" when ahead on material.
export function MaterialStrip({ view, player }: { view: PlayerView; player: Player }) {
  const { score, captured } = getMaterial(view.board, view.moveLog);
  const enemy = opponentOf(player);
  // Under fog the board hides enemy pieces, so the lead comes from what each side has taken.
  const points = (kinds: PieceKind[]) => kinds.reduce((sum, kind) => sum + PIECE_POINTS[kind], 0);
  const lead = view.fog ? points(captured[player]) - points(captured[enemy]) : score[player] - score[enemy];
  const taken = captured[player];
  if (taken.length === 0 && lead <= 0) return null;

  const summary = ORDER.map((kind) => {
    const count = taken.filter((k) => k === kind).length;
    return count ? `${count} ${kind}${count > 1 ? "s" : ""}` : null;
  })
    .filter(Boolean)
    .join(", ");

  return (
    <span className={`material-strip takes-${enemy}`} aria-label={`Captured ${summary || "nothing"}${lead > 0 ? `, ahead by ${lead} in material` : ""}`}>
      {ORDER.map((kind) => {
        const group = taken.filter((k) => k === kind);
        if (group.length === 0) return null;
        return (
          <span className={`material-group ${kind}`} key={kind} aria-hidden="true">
            {/* A long row of one kind would run off a phone screen: show one with a count. */}
            {(group.length > 8 ? group.slice(0, 1) : group).map((_, index) => (
              <img key={index} src={pieceSprite(enemy, kind)} alt="" draggable="false" />
            ))}
            {group.length > 8 ? <span className="material-count">×{group.length}</span> : null}
          </span>
        );
      })}
      {lead > 0 ? <span className="material-lead" title={`Ahead by ${lead} in material: pawn 1, knight or bishop 3, rook 5, queen 9`}>+{lead}</span> : null}
    </span>
  );
}
