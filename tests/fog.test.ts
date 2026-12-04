// Fog of War Chess: visibility, no-check rules, king capture, memory, the masked log, and a bot
// that plays from what it has seen.
import { describe, expect, it } from "vitest";
import { chooseBotMove } from "../src/bot";
import { createEngine, parseSquare, type GameState } from "../src/engine";
import { exposure, fogOfWarChess, visibility, type FogExtra } from "../src/variant/fog";

const engine = createEngine(fogOfWarChess);
type S = GameState<FogExtra>;
const ids = (s: GameState) => engine.legalMoves(s).map((m) => m.id);
const play = (s: GameState, ...moves: string[]) => moves.reduce((acc, id) => engine.apply(acc, id), s) as S;
const sq = (name: string) => parseSquare(name)!;
const visibleNames = (s: GameState, p: "white" | "black") =>
  visibility(s, p, engine.std)
    .map((v, i) => (v ? String.fromCharCode(97 + (i % 8)) + (8 - Math.floor(i / 8)) : null))
    .filter(Boolean);

function seeded(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
}

describe("visibility", () => {
  it("at the start each side sees its own half: ranks 1 to 4 for White", () => {
    const s = engine.createInitialState();
    const seen = visibleNames(s, "white");
    expect(seen).toHaveLength(32);
    expect(seen.every((name) => Number(name!.slice(1)) <= 4)).toBe(true);
    const view = engine.view(s, "white");
    expect(view.board.flat().filter((p) => p?.player === "black")).toHaveLength(0);
    expect(view.fog![0][0]).toBe(true);
    // Everything Black has is remembered from the opening position.
    expect(view.ghosts.filter((g) => g.style === "last-seen")).toHaveLength(16);
  });

  it("a capture you could make shows the piece you would take", () => {
    const s = play(engine.createInitialState(), "e2e4", "d7d5");
    expect(visibleNames(s, "white")).toContain("d5");
    expect(engine.view(s, "white").board[sq("d5").row][sq("d5").col]?.player).toBe("black");
  });

  it("a blocked pawn does not see the piece blocking it", () => {
    const s = play(engine.createInitialState(), "e2e4", "e7e5");
    expect(visibleNames(s, "white")).not.toContain("e5");
  });
});

describe("no check: capture the king", () => {
  it("a king may walk into attack, and castling ignores attacks", () => {
    const s = engine.fromFen("4k3/8/8/8/8/8/5r2/R3K2R w KQ - 0 1");
    expect(ids(s)).toContain("e1f1"); // onto the rook's file: allowed
    expect(ids(s)).toContain("e1g1"); // castling through the attacked f1
    expect(ids(s)).toContain("e1d2"); // into the rook's rank
  });

  it("capturing the king wins at once", () => {
    const s = engine.apply(engine.fromFen("4k3/8/8/8/8/8/8/4QK2 w - - 0 1"), "e1e8");
    expect(s.status).toMatchObject({ phase: "won", winner: "white", reason: "king-captured" });
  });

  it("perft from the start matches standard chess while no check is possible", () => {
    const start = engine.createInitialState();
    expect([1, 2, 3].map((d) => engine.perft(start, d))).toEqual([20, 400, 8902]);
  }, 60_000);
});

describe("memory and the masked log", () => {
  it("remembers where it last saw a piece that has moved into the fog", () => {
    const s = play(engine.createInitialState(), "e2e4", "d7d5", "a2a3", "d5d4");
    const view = engine.view(s, "white");
    // d4 is fog now; the pawn is remembered on d5, where White last saw it.
    expect(view.fog![sq("d4").row][sq("d4").col]).toBe(true);
    expect(view.board[sq("d4").row][sq("d4").col]).toBeNull();
    expect(view.ghosts.some((g) => g.to.row === sq("d5").row && g.to.col === sq("d5").col && g.piece.kind === "pawn")).toBe(true);
  });

  it("hides the opponent's moves in the log until the game ends", () => {
    const s = play(engine.createInitialState(), "e2e4", "d7d5", "e4d5");
    const black = engine.view(s, "black").moveLog.map((e) => e.notation);
    expect(black).toEqual(["?", "d5", "?xP"]);
    const white = engine.view(s, "white").moveLog.map((e) => e.notation);
    expect(white).toEqual(["e4", "?", "exd5"]);
    expect(engine.view(s, null).moveLog.map((e) => e.notation)).toEqual(["e4", "d5", "exd5"]);
  });
});

describe("bot", () => {
  it("never reads the fog: its belief is the same whatever happened out of sight", () => {
    // 1.h3 and 1.h4 both happen where Black cannot see.
    const a = play(engine.createInitialState(), "h2h3");
    const b = play(engine.createInitialState(), "h2h4");
    const beliefA = engine.variant.botState!(a, "black", seeded(1), engine.std);
    const beliefB = engine.variant.botState!(b, "black", seeded(1), engine.std);
    expect(beliefA.board).toEqual(beliefB.board);
    expect(chooseBotMove(engine, a, "hard", { random: seeded(3), timeLimitMs: 10_000, maxDepth: 3 })).toBe(
      chooseBotMove(engine, b, "hard", { random: seeded(3), timeLimitMs: 10_000, maxDepth: 3 })
    );
  });

  it("works out what took its piece on a square it cannot see", () => {
    // Black's rook takes the bishop on e6. White cannot see e6 afterwards, but knows its bishop
    // was taken there, and the remembered rook on e8 is the piece that could have done it.
    const start = engine.fromFen("4r2k/8/4B3/8/8/8/P7/4K3 w - - 0 1");
    const s = play(start, "a2a3", "e8e6");
    expect(visibleNames(s, "white")).not.toContain("e6");
    const belief = fogOfWarChess.botState!(s, "white", () => 0, engine.std);
    expect(belief.board[sq("e6").row][sq("e6").col]).toMatchObject({ player: "black", kind: "rook" });
    expect(belief.board[sq("e8").row][sq("e8").col]).toBeNull();
    // The human's view is unchanged: the ghost stays where the rook was last seen.
    expect(engine.view(s, "white").ghosts.some((g) => g.to.row === sq("e8").row && g.to.col === sq("e8").col)).toBe(true);
  });

  it("counts a sheltered king as safer than an exposed one", () => {
    const board = engine.fromFen("4k3/8/8/8/8/8/3PPP2/3QKB2 w - - 0 1").board;
    const open = engine.fromFen("4k3/8/8/8/8/8/8/4K3 w - - 0 1").board;
    expect(exposure(board, sq("e1"))).toBeLessThan(exposure(open, sq("e1")));
    // Same material, but White's king is out in the open: a worse position for White.
    const sheltered = engine.fromFen("4k3/3ppp2/8/8/8/8/3PPP2/4K3 w - - 0 1");
    const exposed = engine.fromFen("4k3/3ppp2/8/8/4K3/8/3PPP2/8 w - - 0 1");
    expect(fogOfWarChess.evaluate!(exposed, "white", engine.std)).toBeLessThan(fogOfWarChess.evaluate!(sheltered, "white", engine.std));
  });

  it("captures the king when it can see it", () => {
    const s = engine.fromFen("4k3/8/8/8/8/8/8/4QK2 w - - 0 1");
    expect(chooseBotMove(engine, s, "hard", { random: seeded(1), timeLimitMs: 200 })).toBe("e1e8");
  });

  it("plays whole bot-vs-bot games with legal, serializable states", () => {
    const random = seeded(11);
    let state: GameState = engine.createInitialState();
    for (let ply = 0; ply < 120 && state.status.phase === "playing"; ply += 1) {
      const id = chooseBotMove(engine, state, ply % 2 ? "easy" : "medium", { random, timeLimitMs: 30 });
      expect(engine.legalMoves(state).map((m) => m.id)).toContain(id);
      state = engine.apply(state, id!);
      expect(JSON.parse(JSON.stringify(state))).toEqual(state);
    }
    expect(state.moveLog.length).toBeGreaterThan(4);
  }, 60_000);
});
