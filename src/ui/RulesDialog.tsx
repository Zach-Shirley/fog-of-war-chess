// The rules dialog: the variant's own rules (Variant.rules) first, then standard chess in brief.
import type { PieceKind } from "../game";
import { engine } from "../game";
import { Modal } from "./Modal";
import { pieceSprite } from "./PieceToken";

const PIECE_RULES: { kind: PieceKind; text: string }[] = [
  { kind: "king", text: "One square in any direction. Checkmate it to win." },
  { kind: "queen", text: "Any distance in a straight line: along ranks, files or diagonals." },
  { kind: "rook", text: "Any distance along ranks and files." },
  { kind: "bishop", text: "Any distance along diagonals." },
  { kind: "knight", text: "An L: two squares one way, one to the side. It jumps over pieces." },
  { kind: "pawn", text: "One square forward (two from its start). Captures one square diagonally." }
];

const CHESS_NOTES: { title: string; text: string }[] = [
  { title: "Check and checkmate", text: "A king under attack is in check and must escape at once. If it cannot, that is checkmate and the game is over." },
  {
    title: "Castling",
    text: "Once per game the king moves two squares toward a rook and the rook jumps over it. Neither may have moved, the squares between must be empty, and the king may not castle out of, through or into check."
  },
  {
    title: "En passant",
    text: "A pawn that advances two squares and lands beside an enemy pawn can be captured by it as if it had moved one, but only on the very next move."
  },
  { title: "Promotion", text: "A pawn that reaches the far rank becomes a queen, rook, bishop or knight of your choice." },
  {
    title: "Draws",
    text: "Stalemate (no legal move but not in check), the same position three times, fifty moves by each side with no capture or pawn move, or too little material to mate."
  }
];

export function RulesDialog({ onClose }: { onClose: () => void }) {
  const { variant } = engine;
  const ownRules = variant.rules ?? [];
  const standardOpen = ownRules.length === 0;

  return (
    <Modal title="How to play" description={variant.summary ?? "Standard chess."} onClose={onClose} wide>
      <div className="rules-body">
        {ownRules.length > 0 ? (
          <section className="rules-section" data-rules="variant">
            <header>
              <h3>{variant.name}</h3>
            </header>
            <dl className="rules-notes">
              {ownRules.map((rule) => (
                <div key={rule.title}>
                  <dt>{rule.title}</dt>
                  <dd>{rule.text}</dd>
                </div>
              ))}
            </dl>
            {variant.credit ? <p className="rules-intro rules-credit">{variant.credit}</p> : null}
          </section>
        ) : null}

        {variant.hideStandardRules ? null : (
          <details className="rules-section chess-basics" open={standardOpen}>
            <summary>{ownRules.length ? "Everything else is standard chess" : "The rules of chess"}</summary>
            <ul className="rules-list piece-rules">
              {PIECE_RULES.map((rule) => (
                <li key={rule.kind}>
                  <img src={pieceSprite("white", rule.kind)} alt="" draggable="false" />
                  <div>
                    <strong>{engine.pieceName(rule.kind)}</strong>
                    <p>{rule.text}</p>
                  </div>
                </li>
              ))}
            </ul>
            <dl className="rules-notes">
              {CHESS_NOTES.map((note) => (
                <div key={note.title}>
                  <dt>{note.title}</dt>
                  <dd>{note.text}</dd>
                </div>
              ))}
            </dl>
          </details>
        )}
      </div>

      <div className="modal-actions single-action rules-close">
        <button className="button primary" type="button" onClick={onClose}>
          Got it
        </button>
      </div>
    </Modal>
  );
}
