import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, ChevronLeft, ChevronRight, EyeOff, Flag, Home, Lightbulb, RotateCcw, Undo2 } from "lucide-react";
import { engine, opponentOf, playerName, getPieceAt, sameSquare, squareName, type GameState, type Move, type Player, type Square } from "../game";
import { BOT_LEVELS, type BotLevel } from "../bot";
import { requestBotMove } from "../botClient";
import { clearSavedGame, saveGame } from "../savedGame";
import { playSound, soundForEntry } from "../sound";
import { Board, groupMovesByPiece, moveAnimation, movesTo } from "../ui/Board";
import { MoveList, PlayerBar, RulesDialog, SoundToggle, TurnStatus } from "../ui/GameChrome";
import { GameOverDialog } from "../ui/GameOverDialog";
import { Modal } from "../ui/Modal";
import type { PieceAnimation } from "../ui/PieceToken";
import { PromotionPicker } from "../ui/PromotionPicker";
import { VARIANT_UI } from "../variant/ui";

type GameDialog = "new-game" | "rules" | "resign" | null;

// Pause before the bot moves so its reply reads as a move, not a flicker.
const BOT_MIN_THINK_MS = 650;

export type BotOpponent = { player: Player; level: BotLevel };

type LocalGamePageProps = {
  onExit: () => void;
  // Without a bot this is pass-and-play.
  bot?: BotOpponent;
  // A saved game to continue.
  resume?: GameState[];
  // Hints already used in the resumed game.
  hintsUsed?: number;
};

const hidden = Boolean(engine.variant.hiddenInformation);

// The rules open by themselves the first time someone plays this variant on this device.
const RULES_SEEN_KEY = `${engine.variant.id}:rules-seen`;
function rulesSeen() {
  try {
    return localStorage.getItem(RULES_SEEN_KEY) === "1";
  } catch {
    return true;
  }
}
function markRulesSeen() {
  try {
    localStorage.setItem(RULES_SEEN_KEY, "1");
  } catch {
    // Storage blocked: the rules will just open again next time.
  }
}

// Index of the state that starts the turn containing `index` (multi-step turns keep the same player).
function turnStart(history: GameState[], index: number) {
  let start = index;
  while (start > 0 && history[start - 1].currentPlayer === history[start].currentPlayer) start -= 1;
  return start;
}

export function LocalGamePage({ onExit, bot, resume, hintsUsed: startHints = 0 }: LocalGamePageProps) {
  const [history, setHistory] = useState<GameState[]>(() => resume ?? [engine.createInitialState()]);
  const [selectedPieceId, setSelectedPieceId] = useState<string | null>(null);
  const [pieceAnimation, setPieceAnimation] = useState<PieceAnimation | null>(null);
  const [dialog, setDialog] = useState<GameDialog>(() => (resume || rulesSeen() ? null : "rules"));
  // The promotion moves waiting for the player to pick a piece.
  const [promotion, setPromotion] = useState<Move[] | null>(null);
  // Pass-and-play with hidden information: the board stays covered until this player confirms.
  const [coverFor, setCoverFor] = useState<Player | null>(() => (hidden && !bot ? (resume?.at(-1) ?? null)?.currentPlayer ?? "white" : null));
  const [rejected, setRejected] = useState<string | null>(null);
  // Looking back: the history index on show while reviewing an earlier position, else null.
  const [review, setReview] = useState<number | null>(null);
  // A hint: the move the Hard bot would play here, worked out from only what this player can
  // see. It belongs to the exact position it was asked in, so it lapses once anything changes.
  const [hint, setHint] = useState<{ at: GameState; move: Move | null } | null>(null);
  const [hintBusy, setHintBusy] = useState(false);
  const [hintsUsed, setHintsUsed] = useState(startHints);

  const state = history[history.length - 1];
  const stateRef = useRef(state);
  stateRef.current = state;
  const playing = state.status.phase === "playing";
  const botPlayer = bot?.player ?? null;
  const humanPlayer = botPlayer ? opponentOf(botPlayer) : null;
  const isBotTurn = Boolean(botPlayer && playing && state.currentPlayer === botPlayer);
  // Who is looking at the screen: the human against a bot; with hidden information in
  // pass-and-play, the side to move; otherwise everyone. A finished game shows everything.
  const viewer: Player | null = !playing ? null : humanPlayer ?? (hidden ? state.currentPlayer : null);
  const view = useMemo(() => engine.view(state, viewer), [state, viewer]);
  // While looking back, the board shows an earlier position (as this viewer saw it then) and
  // play pauses. The live view still drives the move list and the controls.
  const reviewing = review !== null && review < history.length - 1 && coverFor === null;
  const reviewView = useMemo(() => (reviewing ? engine.view(history[review!], viewer) : null), [reviewing, review, history, viewer]);
  const shown = reviewView ?? view;
  const perspective: Player = humanPlayer ?? (hidden ? state.currentPlayer : "white");
  const topPlayer = opponentOf(perspective);

  const realMoves = useMemo(() => engine.legalMoves(state), [state]);
  const humanTurn = playing && !isBotTurn && coverFor === null && !reviewing;
  // With hidden information the player picks from the moves they believe they have.
  const offeredMoves = humanTurn ? view.moves ?? realMoves : [];
  const actions = humanTurn ? engine.actions(state) : [];
  const movesByPiece = useMemo(() => groupMovesByPiece(offeredMoves), [offeredMoves]);
  const selectedMoves = selectedPieceId ? movesByPiece.get(selectedPieceId) ?? [] : [];
  const phase = state.status.phase;
  const winner = state.status.phase === "won" ? state.status.winner : null;
  const liveHint = hint && hint.at === state && humanTurn ? hint.move : null;
  const hintText = liveHint
    ? `Hint: ${liveHint.tag === "decoy" ? "a convincing decoy is " : ""}${liveHint.pieceKind} ${squareName(liveHint.from)} to ${squareName(liveHint.to)}.`
    : hint && hint.at === state && humanTurn
      ? "No hint for this position."
      : null;

  useEffect(() => {
    if (selectedPieceId && !movesByPiece.has(selectedPieceId)) setSelectedPieceId(null);
  }, [movesByPiece, selectedPieceId]);

  useEffect(() => {
    if (review !== null && review >= history.length - 1) setReview(null);
  }, [review, history.length]);

  // Keys: left and right step through the game, Escape returns to the live position, ? opens the rules.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (dialog || promotion || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (event.key === "?" || (event.key === "/" && event.shiftKey)) {
        setDialog("rules");
        return;
      }
      if ((event.key === "h" || event.key === "H") && !event.shiftKey) {
        askHint();
        return;
      }
      if (coverFor || history.length < 2) return;
      const last = history.length - 1;
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        setReview((current) => Math.max(0, (current ?? last) - 1));
        playSound("select");
      } else if (event.key === "ArrowRight" && review !== null) {
        event.preventDefault();
        setReview((current) => (current === null || current + 1 >= last ? null : current + 1));
        playSound("select");
      } else if (event.key === "Escape" && review !== null) {
        setReview(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // askHint reads the live state, which changes with history.
  }, [dialog, promotion, coverFor, history, review, humanTurn, hintBusy]);

  // Keep the game across reloads (and offline app restarts). A page where nothing has been
  // played yet leaves an older saved game alone.
  const savedOnce = useRef(false);
  useEffect(() => {
    if (playing && history.length > 1) {
      saveGame({ history, bot: bot ?? null, hintsUsed });
      savedOnce.current = true;
    } else if (!playing || savedOnce.current) clearSavedGame();
  }, [history, playing, bot, hintsUsed]);

  useEffect(() => {
    if (!bot || !isBotTurn) return;
    let cancelled = false;
    const started = performance.now();
    requestBotMove(state, bot.level).then((id) => {
      const wait = Math.max(0, BOT_MIN_THINK_MS - (performance.now() - started));
      window.setTimeout(() => {
        if (!cancelled && id) play(id);
      }, wait);
    });
    return () => {
      cancelled = true;
    };
    // play only reads `state`, which is a dependency.
  }, [bot, isBotTurn, state]);

  useEffect(() => {
    if (phase === "draw") playSound("draw");
    if (phase === "won") playSound(humanPlayer && winner !== humanPlayer ? "lose" : "win");
  }, [phase, winner, humanPlayer]);

  // Plays a move or action id for the side to move. Returns false if the engine refused it.
  function play(id: string): boolean {
    let next: GameState;
    try {
      next = engine.apply(state, id);
    } catch {
      return false;
    }
    const entry = next.moveLog[next.moveLog.length - 1];
    const move = realMoves.find((candidate) => candidate.id === id);
    // Animate only what everyone may see.
    if (move && !hidden) {
      setPieceAnimation(moveAnimation(move, { id: next.ply, pieceId: move.pieceId, perspective, direction: "from" }));
    }
    playSound(hidden ? "move" : soundForEntry(entry));
    setHistory((current) => [...current, next]);
    setSelectedPieceId(null);
    setPromotion(null);
    setRejected(null);
    if (hidden && !bot && next.status.phase === "playing" && next.currentPlayer !== state.currentPlayer) setCoverFor(next.currentPlayer);
    return true;
  }

  function playMove(move: Move) {
    if (!play(move.id)) {
      setRejected("That move is not legal in the real position. Try another.");
      setSelectedPieceId(null);
      setPromotion(null);
    }
  }

  function askHint() {
    if (!humanTurn || hintBusy) return;
    const at = state;
    const offered = offeredMoves;
    setHintBusy(true);
    requestBotMove(state, "hard").then((id) => {
      setHintBusy(false);
      const move = offered.find((candidate) => candidate.id === id);
      // The game moved on while the bot was thinking: drop the hint, uncounted.
      if (stateRef.current !== at) return;
      setHint({ at, move: move ?? null });
      if (!move) return;
      setHintsUsed((count) => count + 1);
      setSelectedPieceId(move.pieceId);
      playSound("select");
    });
  }

  // One position back or forward; stepping past the last one returns to the game.
  function stepReview(by: -1 | 1) {
    const last = history.length - 1;
    const next = (review ?? last) + by;
    setReview(next >= last ? null : Math.max(0, next));
    playSound("select");
  }

  // A move in the list: show the position just after it.
  function reviewEntry(entryIndex: number) {
    if (coverFor) return;
    // How many log entries this viewer saw at history index h. The log only grows, so a binary
    // search finds the first position that shows the entry.
    const shownLength = (h: number) => (hidden ? engine.view(history[h], viewer).moveLog.length : history[h].moveLog.length);
    let lo = 0;
    let hi = history.length - 1;
    if (shownLength(hi) <= entryIndex) return;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (shownLength(mid) > entryIndex) hi = mid;
      else lo = mid + 1;
    }
    setReview(lo >= history.length - 1 ? null : lo);
    setSelectedPieceId(null);
    playSound("select");
  }

  function handleSquareClick(square: Square) {
    if (!humanTurn) return;
    const destinationMoves = movesTo(selectedMoves, square);
    if (destinationMoves.length > 1 && destinationMoves.every((move) => move.promotion)) {
      setPromotion(destinationMoves);
      return;
    }
    if (destinationMoves.length >= 1) {
      playMove(destinationMoves[0]);
      return;
    }
    const piece = getPieceAt(view.board, square);
    if (piece && movesByPiece.has(piece.id)) {
      if (piece.id !== selectedPieceId) playSound("select");
      setSelectedPieceId(piece.id === selectedPieceId ? null : piece.id);
      return;
    }
    setSelectedPieceId(null);
  }

  function undoMove() {
    setHistory((current) => {
      if (current.length <= 1) return current;
      let target = turnStart(current, current.length - 2);
      // Against a bot, step back to the start of the human's last turn.
      if (humanPlayer) {
        while (target > 0 && current[target].currentPlayer !== humanPlayer) target = turnStart(current, target - 1);
      }
      return current.slice(0, target + 1);
    });
    playSound("undo");
    setReview(null);
    setHint(null);
    setSelectedPieceId(null);
    setPieceAnimation(null);
    setPromotion(null);
    setRejected(null);
  }

  function resetBoard() {
    clearSavedGame();
    const fresh = engine.createInitialState();
    setHistory([fresh]);
    setHintsUsed(0);
    setReview(null);
    setHint(null);
    setSelectedPieceId(null);
    setPieceAnimation(null);
    setPromotion(null);
    setRejected(null);
    setDialog(null);
    setCoverFor(hidden && !bot ? fresh.currentPlayer : null);
  }

  function resign() {
    const loser = humanPlayer ?? state.currentPlayer;
    setHistory((current) => [...current, engine.resign(state, loser)]);
    setDialog(null);
  }

  const botName = bot ? `${BOT_LEVELS[bot.level].label} bot` : null;
  const turnTitle = playing ? `${playerName(state.currentPlayer)} to move` : "Game over";
  const turnMessage = isBotTurn
    ? "The bot is thinking..."
    : coverFor
      ? `Hand the device to ${playerName(coverFor)}.`
      : rejected ?? hintText ?? (state.status.message === turnTitle ? (humanPlayer ? "Your move. Select a piece." : "Select a piece to make a move.") : state.status.message);
  // Undo is off in hidden-information pass-and-play: it would show the other player's moves.
  // Undo is off with hidden information: in pass-and-play it would show the other player's view,
  // and against the bot it would let you scout through the fog and take the move back.
  const canUndo =
    !hidden &&
    (humanPlayer ? history.some((entry, index) => index < history.length - 1 && entry.currentPlayer === humanPlayer) : history.length > 1);
  const variantPanel = VARIANT_UI.panel?.(state, view, viewer);

  return (
    <main className="game-page">
      <section className="game-workspace" aria-label="Chess game">
        <div className="board-column">
          <PlayerBar
            player={topPlayer}
            name={botName ?? playerName(topPlayer)}
            tag={bot ? `Bot · ${playerName(topPlayer)}` : "Player"}
            view={shown}
            active={playing && state.currentPlayer === topPlayer}
            isBot={Boolean(bot)}
          />

          <div className={`board-stage${reviewing ? " reviewing" : ""}`}>
            <Board
              view={shown}
              perspective={perspective}
              label={`${engine.variant.name} board`}
              selectedPieceId={selectedPieceId}
              targets={selectedMoves}
              movablePieceIds={humanTurn ? movesByPiece : undefined}
              animation={reviewing ? null : pieceAnimation}
              onAnimationEnd={(animationId) => setPieceAnimation((current) => (current?.id === animationId ? null : current))}
              onSquareClick={handleSquareClick}
              pieceBadge={VARIANT_UI.pieceBadge ? (piece, square) => VARIANT_UI.pieceBadge!(shown, piece, square) : undefined}
              squareClassName={(square, piece) =>
                [
                  VARIANT_UI.squareClassName?.(shown, square, piece) ?? "",
                  liveHint && sameSquare(liveHint.from, square) ? "hint-from" : "",
                  liveHint && sameSquare(liveHint.to, square) ? "hint-to" : ""
                ]
                  .filter(Boolean)
                  .join(" ")
              }
              hidden={coverFor !== null}
            />
            {reviewing ? (
              <div className="review-bar" role="group" aria-label="Looking back at earlier moves">
                <button className="icon-button" type="button" aria-label="Previous position" disabled={review === 0} onClick={() => stepReview(-1)}>
                  <ChevronLeft aria-hidden="true" size={20} />
                </button>
                <span role="status">
                  {shown.moveLog.length ? `Step ${shown.moveLog.length} of ${view.moveLog.length}` : "Start position"}
                </span>
                <button className="icon-button" type="button" aria-label="Next position" onClick={() => stepReview(1)}>
                  <ChevronRight aria-hidden="true" size={20} />
                </button>
                <button className="button primary" type="button" onClick={() => setReview(null)}>
                  {playing ? "Back to game" : "Final position"}
                </button>
              </div>
            ) : null}
            {coverFor ? (
              <div className="handover" role="dialog" aria-label="Hand the device over">
                <EyeOff aria-hidden="true" size={30} />
                <strong>{playerName(coverFor)}'s turn</strong>
                <p>Hand the device to {playerName(coverFor)}. The other player should look away.</p>
                <button className="button primary" type="button" data-testid="reveal" onClick={() => setCoverFor(null)}>
                  I'm {playerName(coverFor)}, show my board
                </button>
              </div>
            ) : null}
          </div>

          <PlayerBar
            player={perspective}
            name={bot ? "You" : playerName(perspective)}
            tag={bot ? `You · ${playerName(perspective)}` : "Player"}
            view={shown}
            active={playing && state.currentPlayer === perspective}
          />
        </div>

        <aside className="game-panel" aria-label="Game controls and move history">
          <header className="game-panel-header">
            <button className="icon-button" type="button" onClick={onExit} aria-label="Return home" title="Home">
              <Home aria-hidden="true" size={19} />
            </button>
            <div>
              <p className="section-kicker">{bot ? "Vs bot" : "Pass & play"}</p>
              <strong>{botName ?? engine.variant.name}</strong>
            </div>
            <SoundToggle />
          </header>

          <TurnStatus
            state={state}
            title={turnTitle}
            message={turnMessage}
            action={
              actions.length ? (
                <div className="turn-actions">
                  {actions.map((action) => (
                    <button
                      key={action.id}
                      className="button secondary"
                      type="button"
                      title={action.description}
                      data-action={action.id}
                      onClick={() => play(action.id)}
                    >
                      {action.label}
                    </button>
                  ))}
                </div>
              ) : null
            }
          />

          {view.notice && coverFor === null ? <p className="view-notice">{view.notice}</p> : null}
          {variantPanel ? <div className="variant-panel">{variantPanel}</div> : null}

          <MoveList moveLog={coverFor ? [] : view.moveLog} selected={reviewing ? shown.moveLog.length - 1 : null} onSelect={coverFor ? undefined : reviewEntry} />

          <footer className="game-actions">
            <button type="button" onClick={askHint} disabled={!humanTurn || hintBusy} title="Show a good move (H)" aria-busy={hintBusy}>
              <Lightbulb aria-hidden="true" size={19} className={hintBusy ? "thinking" : undefined} />
              <span>{hintsUsed ? `Hint · ${hintsUsed}` : "Hint"}</span>
            </button>
            <button type="button" onClick={undoMove} disabled={!canUndo} title="Undo last move">
              <Undo2 aria-hidden="true" size={19} />
              <span>Undo</span>
            </button>
            <button type="button" onClick={() => setDialog("resign")} disabled={!playing || isBotTurn} title="Resign this game">
              <Flag aria-hidden="true" size={19} />
              <span>Resign</span>
            </button>
            <button
              type="button"
              onClick={() => (state.moveLog.length === 0 || !playing ? resetBoard() : setDialog("new-game"))}
              title="Start a new game"
            >
              <RotateCcw aria-hidden="true" size={19} />
              <span>New</span>
            </button>
            <button type="button" onClick={() => setDialog("rules")} title="View rules">
              <BookOpen aria-hidden="true" size={19} />
              <span>Rules</span>
            </button>
          </footer>
        </aside>
      </section>

      {promotion ? <PromotionPicker moves={promotion} onPick={playMove} onCancel={() => setPromotion(null)} /> : null}

      {dialog === "new-game" ? (
        <Modal title="Start a new game?" description="The current game and its move history will be cleared." onClose={() => setDialog(null)}>
          <div className="modal-actions">
            <button className="button secondary" type="button" onClick={() => setDialog(null)}>
              Cancel
            </button>
            <button className="button primary" type="button" data-autofocus onClick={resetBoard}>
              <RotateCcw aria-hidden="true" size={17} />
              Start new game
            </button>
          </div>
        </Modal>
      ) : null}

      {dialog === "resign" ? (
        <Modal
          title="Resign?"
          description={`${playerName(humanPlayer ?? state.currentPlayer)} gives up and ${playerName(opponentOf(humanPlayer ?? state.currentPlayer))} wins.`}
          onClose={() => setDialog(null)}
        >
          <div className="modal-actions">
            <button className="button secondary" type="button" onClick={() => setDialog(null)}>
              Keep playing
            </button>
            <button className="button primary" type="button" data-autofocus onClick={resign}>
              <Flag aria-hidden="true" size={17} />
              Resign
            </button>
          </div>
        </Modal>
      ) : null}

        <GameOverDialog
          suppressed={dialog !== null || promotion !== null}
          state={state}
          you={humanPlayer}
          hintsUsed={hintsUsed}
          onReview={() => setReview(0)}
          actions={[
            { label: "Play again", onClick: resetBoard },
            { label: "Main menu", onClick: onExit }
          ]}
        />

      {dialog === "rules" ? (
        <RulesDialog
          onClose={() => {
            markRulesSeen();
            setDialog(null);
          }}
        />
      ) : null}
    </main>
  );
}
