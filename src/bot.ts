// The bot: iterative-deepening negamax with alpha-beta pruning and quiescence search (from the
// Remorse Chess bot). It only touches the rules through the engine (generateMoves,
// generateActions, makeMove, makeAction, outcome, evaluate), so it plays whatever the active
// variant allows: changed movement, multi-step turns (same player to move again), extra actions
// and new win conditions all work without touching this file.
import type { Engine, GameState, Move, Player, TurnAction } from "./engine";

export type BotLevel = "easy" | "medium" | "hard" | "expert";

export const BOT_LEVELS: Record<BotLevel, { label: string; description: string }> = {
  easy: { label: "Easy", description: "Learning the ropes. Misses things." },
  medium: { label: "Medium", description: "Looks a few moves ahead." },
  hard: { label: "Hard", description: "Thinks deep. Punishes mistakes." },
  expert: { label: "Expert", description: "Takes its time and searches deepest." }
};

type LevelSettings = {
  maxDepth: number;
  timeLimitMs: number;
  // Random score noise, in centipawns, so weaker bots pick imperfect moves.
  noise: number;
  // Chance of playing a random legal move outright.
  blunderChance: number;
};

export const LEVEL_SETTINGS: Record<BotLevel, LevelSettings> = {
  easy: { maxDepth: 1, timeLimitMs: 200, noise: 140, blunderChance: 0.25 },
  medium: { maxDepth: 3, timeLimitMs: 600, noise: 30, blunderChance: 0.03 },
  hard: { maxDepth: 12, timeLimitMs: 1200, noise: 0, blunderChance: 0 },
  expert: { maxDepth: 20, timeLimitMs: 3200, noise: 0, blunderChance: 0 }
};

const WIN_SCORE = 100_000;
const MAX_QUIESCENCE_PLIES = 6;
// Check extensions stop this many plies past the nominal depth, so perpetual checks end.
const MAX_EXTENSION_PLIES = 6;

export type BotOptions = {
  random?: () => number;
  now?: () => number;
  timeLimitMs?: number;
  maxDepth?: number;
};

// A child of a search node: a board move or an extra action.
type Option = { id: string; move: Move | null; action: TurnAction | null };

function optionsOf(engine: Engine, state: GameState, moves: Move[], actions: TurnAction[]): Option[] {
  return [
    ...orderMoves(engine, state, moves).map((move) => ({ id: move.id, move, action: null })),
    ...actions.map((action) => ({ id: action.id, move: null, action }))
  ];
}

function play(engine: Engine, state: GameState, option: Option): GameState {
  return option.move ? engine.makeMove(state, option.move) : engine.makeAction(state, option.action!);
}

function evaluate(engine: Engine, state: GameState, me: Player): number {
  const { variant, std } = engine;
  return variant.evaluate ? variant.evaluate(state, me, std) : std.evaluate(state, me);
}

// Returns the id of a legal move or action for the side to move, or null if there is none.
export function chooseBotMove(engine: Engine, realState: GameState, level: BotLevel, botOptions: BotOptions = {}): string | null {
  const { random = Math.random, now = () => performance.now() } = botOptions;
  const me = realState.currentPlayer;
  const realIds = new Set([...engine.legalMoves(realState), ...engine.actions(realState)].map((entry) => entry.id));
  if (realIds.size === 0) return null;
  const legalOr = (id: string | null) => (id && realIds.has(id) ? id : null);

  const { variant, std } = engine;
  const forced = legalOr(variant.botChoice?.(realState, me, random, std) ?? null);
  if (forced) return forced;

  // With hidden information the bot searches the position it believes in, never the truth.
  const state = variant.botState ? variant.botState(realState, me, random, std) : realState;
  const options = optionsOf(engine, state, engine.generateMoves(state), engine.generateActions(state)).filter((option) =>
    realIds.has(option.id)
  );
  const randomReal = () => [...realIds][Math.floor(random() * realIds.size)];
  if (options.length === 0) return randomReal();
  if (options.length === 1) return options[0].id;

  const settings = LEVEL_SETTINGS[level];
  if (random() < settings.blunderChance) return options[Math.floor(random() * options.length)].id;

  const deadline = now() + (botOptions.timeLimitMs ?? settings.timeLimitMs);
  const maxDepth = botOptions.maxDepth ?? settings.maxDepth;

  type Root = { option: Option; next: GameState; fixed: number | null; score: number };
  let root: Root[] = options.map((option) => {
    const next = play(engine, state, option);
    // Wins and draws one move away are scored exactly (including repetition, via positionCounts
    // carried over from the real game).
    const result = engine.outcome(withCount(engine, state, next));
    const fixed = result ? (result.winner === null ? 0 : result.winner === me ? WIN_SCORE - 1 : -(WIN_SCORE - 1)) : null;
    return { option, next, fixed, score: 0 };
  });

  const memory = new SearchMemory();
  for (let depth = 1; depth <= maxDepth; depth += 1) {
    const search = new Search(engine, deadline, now, depth + MAX_EXTENSION_PLIES, memory);
    const scored: Root[] = [];
    let alpha = -Infinity;
    for (const entry of root) {
      // Weaker levels add noise to every score, so each move needs a true score, not a bound.
      const window = settings.noise > 0 ? -Infinity : alpha;
      // A multi-step turn leaves the same side to move: no sign flip.
      const score =
        entry.fixed ??
        (entry.next.currentPlayer === me
          ? search.negamax(entry.next, depth - 1, window, Infinity, 1)
          : -search.negamax(entry.next, depth - 1, -Infinity, -window, 1));
      if (search.timedOut) break;
      scored.push({ ...entry, score });
      alpha = Math.max(alpha, score);
    }
    // A pass cut off by the clock has unreliable scores; keep the previous depth.
    if (search.timedOut) break;
    // Best first, so the next iteration searches the strongest line first (better pruning).
    root = scored.sort((a, b) => b.score - a.score);
    if (Math.abs(root[0].score) >= WIN_SCORE - 100) break;
  }

  if (settings.noise > 0) {
    root = root
      .map((entry) => ({ ...entry, score: entry.score + (random() * 2 - 1) * settings.noise }))
      .sort((a, b) => b.score - a.score);
  }
  return root[0].option.id;
}

// The child's repetition count, so draws by repetition are seen at the root.
function withCount(engine: Engine, parent: GameState, child: GameState): GameState {
  const key = engine.std.positionKey(child);
  return { ...child, positionCounts: { ...parent.positionCounts, [key]: (parent.positionCounts[key] ?? 0) + 1 } };
}

// What the search remembers between iterative-deepening passes of one bot move: a transposition
// table (positions already searched, keyed by the engine's position key), killer moves (quiet
// moves that refuted a line at the same depth) and a history score per quiet move.
type Bound = "exact" | "lower" | "upper";
type TableEntry = { depth: number; score: number; bound: Bound; best: string | null };
const TABLE_LIMIT = 300_000;
// Mate scores are stored relative to the node, so a mate found through another path keeps its distance.
const MATE_ZONE = WIN_SCORE - 1_000;
const toTable = (score: number, ply: number) => (score >= MATE_ZONE ? score + ply : score <= -MATE_ZONE ? score - ply : score);
const fromTable = (score: number, ply: number) => (score >= MATE_ZONE ? score - ply : score <= -MATE_ZONE ? score + ply : score);

export class SearchMemory {
  table = new Map<string, TableEntry>();
  killers: string[][] = [];
  history = new Map<string, number>();
}

class Search {
  timedOut = false;
  private nodes = 0;

  constructor(
    private readonly engine: Engine,
    private readonly deadline: number,
    private readonly now: () => number,
    private readonly maxPly: number,
    private readonly memory: SearchMemory = new SearchMemory()
  ) {}

  private tick() {
    if (++this.nodes % 128 === 0 && this.now() > this.deadline) this.timedOut = true;
    return this.timedOut;
  }

  // A child's score from the parent's side; a multi-step turn keeps the same side to move.
  private child(next: GameState, sameSide: boolean, depth: number, alpha: number, beta: number, ply: number): number {
    return sameSide ? this.negamax(next, depth, alpha, beta, ply) : -this.negamax(next, depth, -beta, -alpha, ply);
  }

  // Score of `state` for the side to move.
  negamax(state: GameState, depth: number, alpha: number, beta: number, ply: number): number {
    if (this.tick()) return 0;
    const engine = this.engine;
    const player = state.currentPlayer;

    const moves = engine.generateMoves(state);
    const actions = engine.generateActions(state);
    const result = engine.outcome(state, { moves, actions });
    if (result) return result.winner === null ? 0 : result.winner === player ? WIN_SCORE - ply : -WIN_SCORE + ply;

    const inCheck = engine.isInCheck(state, player);
    // Never stop searching while in check: the position is not quiet and may be mate.
    if (inCheck && depth <= 0 && ply < this.maxPly) depth = 1;
    if (depth <= 0) return this.quiesce(state, alpha, beta, 0);

    const key = engine.std.positionKey(state);
    const hit = this.memory.table.get(key);
    if (hit && hit.depth >= depth) {
      const stored = fromTable(hit.score, ply);
      if (hit.bound === "exact") return stored;
      if (hit.bound === "lower" && stored >= beta) return stored;
      if (hit.bound === "upper" && stored <= alpha) return stored;
    }

    const alphaStart = alpha;
    const killers = this.memory.killers[ply] ?? [];
    const children = orderChildren(engine, state, optionsOf(engine, state, moves, actions), depth >= 2, hit?.best ?? null, killers, this.memory.history);
    let best = -Infinity;
    let bestId: string | null = null;
    let first = true;
    for (const child of children) {
      const next = child.next ?? play(engine, state, child.option);
      const sameSide = next.currentPlayer === player;
      const childDepth = depth - 1;
      let score: number;
      if (first) {
        score = this.child(next, sameSide, childDepth, alpha, beta, ply + 1);
      } else {
        // Principal variation search: prove the move is no better with a null window, and only
        // search it fully if it might be.
        score = this.child(next, sameSide, childDepth, alpha, alpha + 1, ply + 1);
        if (!this.timedOut && score > alpha && score < beta) score = this.child(next, sameSide, childDepth, alpha, beta, ply + 1);
      }
      first = false;
      if (this.timedOut) return 0;
      if (score > best) {
        best = score;
        bestId = child.option.id;
      }
      if (score > alpha) alpha = score;
      if (alpha >= beta) {
        const move = child.option.move;
        if (move && !move.captures.length && !move.promotion) {
          if (killers[0] !== child.option.id) this.memory.killers[ply] = [child.option.id, killers[0]].filter(Boolean) as string[];
          this.memory.history.set(child.option.id, (this.memory.history.get(child.option.id) ?? 0) + depth * depth);
        }
        break;
      }
    }

    if (this.memory.table.size >= TABLE_LIMIT) this.memory.table.clear();
    const bound: Bound = best <= alphaStart ? "upper" : best >= beta ? "lower" : "exact";
    this.memory.table.set(key, { depth, score: toTable(best, ply), bound, best: bestId });
    return best;
  }

  // Quiescence: keep resolving captures and promotions so the bot does not stop searching in
  // the middle of an exchange.
  private quiesce(state: GameState, alpha: number, beta: number, qply: number): number {
    if (this.tick()) return 0;
    const engine = this.engine;
    const player = state.currentPlayer;
    // The side to move can always decline the exchange ("stand pat").
    const standPat = evaluate(engine, state, player);
    if (standPat >= beta || qply >= MAX_QUIESCENCE_PLIES) return standPat;
    if (standPat > alpha) alpha = standPat;

    let best = standPat;
    // Standard chess cannot end on a capture inside quiescence without the main search seeing it,
    // so only variants with their own outcome hook pay for the extra check (king capture, goals).
    const checkOutcome = Boolean(engine.variant.outcome);
    for (const move of orderMoves(engine, state, engine.generateMoves(state, { tacticalOnly: true }))) {
      const next = engine.makeMove(state, move);
      const result = checkOutcome ? engine.outcome(next) : null;
      const score = result
        ? (result.winner === null ? 0 : result.winner === player ? WIN_SCORE - 50 : -WIN_SCORE + 50)
        : next.currentPlayer === player
          ? this.quiesce(next, alpha, beta, qply + 1)
          : -this.quiesce(next, -beta, -alpha, qply + 1);
      if (this.timedOut) return 0;
      if (score > best) best = score;
      if (score > alpha) alpha = score;
      if (alpha >= beta) break;
    }
    return best;
  }
}

// Move ordering: captures by most valuable victim / least valuable attacker, then promotions.
function orderingScore(engine: Engine, state: GameState, move: Move): number {
  let score = 0;
  const capture = move.captures[0];
  if (capture) {
    const victim = state.board[capture.row][capture.col];
    if (victim && victim.player === move.player) score -= 5_000;
    else if (victim && victim.kind === engine.royal) score += 1_000_000;
    else score += 10_000 + (victim ? engine.pieceValue(victim.kind) : 0) * 10 - engine.pieceValue(move.pieceKind);
  }
  if (move.promotion) score += 8_000 + engine.pieceValue(move.promotion);
  if (move.castle) score += 50;
  return score;
}

function orderMoves(engine: Engine, state: GameState, moves: Move[]): Move[] {
  return moves
    .map((move) => ({ move, score: orderingScore(engine, state, move) }))
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.move);
}

// Search order: the best move remembered for this position, then captures and promotions (in
// orderMoves order), then checks (with `withChecks`, which plays each move to find them and
// returns the played states so the search does not make them twice), then killer moves, then
// quiet moves by history score.
type Child = { option: Option; next: GameState | null; score: number };
function orderChildren(
  engine: Engine,
  state: GameState,
  options: Option[],
  withChecks: boolean,
  tableBest: string | null,
  killers: string[],
  history: Map<string, number>
): Child[] {
  return options
    .map((option, index): Child => {
      // optionsOf already ordered moves; keep that order as the base score.
      let score = -index;
      let next: GameState | null = null;
      const move = option.move;
      const tactical = Boolean(move && (move.captures.length > 0 || move.promotion));
      if (option.id === tableBest) score += 1_000_000;
      if (tactical) score += 20_000;
      else if (move) {
        if (withChecks) {
          next = play(engine, state, option);
          if (next.currentPlayer !== state.currentPlayer && engine.isInCheck(next, next.currentPlayer)) score += 9_000;
        }
        if (option.id === killers[0]) score += 8_000;
        else if (option.id === killers[1]) score += 7_900;
        else score += Math.min(history.get(option.id) ?? 0, 6_000);
      }
      return { option, next, score };
    })
    .sort((a, b) => b.score - a.score);
}
