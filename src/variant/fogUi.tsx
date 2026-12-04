// Fog of War side panel: how many enemy pieces you can see, and how many are lost in the fog.
// A soft ping plays when a new enemy piece comes into sight. Presentation only.
import { useEffect, useRef } from "react";
import { opponentOf, playerName, type Player, type PlayerView } from "../engine";
import { playSound } from "../sound";

export function SightPanel({ view, viewer }: { view: PlayerView; viewer: Player | null }) {
  const enemy = viewer ? opponentOf(viewer) : null;
  const inSight = enemy ? view.board.flat().filter((piece) => piece && piece.player === enemy).length : 0;
  const lastSeen = view.ghosts.filter((ghost) => ghost.style === "last-seen").length;
  const previous = useRef<{ viewer: Player | null; count: number } | null>(null);

  useEffect(() => {
    const before = previous.current;
    previous.current = { viewer, count: inSight };
    if (before && before.viewer === viewer && viewer && inSight > before.count) playSound("spotted");
  }, [inSight, viewer]);

  if (!viewer || !enemy) return null;
  return (
    <div className="sight-panel">
      <span className="sight-stat">
        <strong>{inSight}</strong> {playerName(enemy)} {inSight === 1 ? "piece" : "pieces"} in sight
      </span>
      <span className="sight-stat fogged">
        <strong>{lastSeen}</strong> last seen in the fog
      </span>
    </div>
  );
}
