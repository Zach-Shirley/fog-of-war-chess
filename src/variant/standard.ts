// Standard chess: the variant with no overrides. Every hook falls back to the engine's
// standard rules. Copy this file as the start of a new variant (see VARIANT_GUIDE.md).
import { defineVariant } from "../engine";

export const standardChess = defineVariant({
  id: "chess-starter",
  name: "Chess",
  tagline: "Foundry Chess",
  summary: "Classic chess with a cinematic board. Play a bot at three strengths or a friend on one screen."
});
