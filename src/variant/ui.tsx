// Optional UI plug points for the active variant. Rules never live here: only presentation the
// generic board cannot express (a status badge on a piece, a highlighted goal square, an extra
// info panel). Leave a field out to get nothing.
import type { ReactNode } from "react";
import type { GameState, Piece, Player, PlayerView, Square } from "../engine";
import { SightPanel } from "./fogUi";

export type VariantUi = {
  // A small marker drawn over a piece (e.g. a cooldown number).
  pieceBadge?: (view: PlayerView, piece: Piece, square: Square) => ReactNode;
  // Extra class names for a square (style them in src/theme/variant.css).
  squareClassName?: (view: PlayerView, square: Square, piece: Piece | null) => string;
  // Extra content in the side panel under the turn status (e.g. "needs a queen beside the diplomat").
  panel?: (state: GameState, view: PlayerView, viewer: Player | null) => ReactNode;
};

// Fog of War: hidden squares are drawn as drifting fog; the panel counts what you can see and
// pings when an enemy piece comes into sight.
export const VARIANT_UI: VariantUi = {
  squareClassName: (view, square) => (view.fog?.[square.row]?.[square.col] ? `fog-square fog-${(square.row * 3 + square.col * 5) % 4}` : ""),
  panel: (_state, view, viewer) => <SightPanel view={view} viewer={viewer} />
};
