# Variant Guide

How to turn a copy of this starter into a new chess variant with its own repo and its own Vercel site. Written for the Diplomatic Chess and Amnesia Chess builds, and for every variant after them.

**The short version.** Copy the repo, write one file `src/variant/<name>.ts` that overrides only the rules that differ, point `src/variant/active.ts` at it, rename the app in four places, add tests, and deploy. The engine, bot, board, sounds, PWA and hub support all keep working because each one asks the variant, never standard chess directly.

---

## 1. Copy the repo

Use a plain copy, not a GitHub fork, so the new repo has its own history.

```powershell
git clone https://github.com/Zach-Shirley/chess-starter.git "my-variant"
cd my-variant
Remove-Item -Recurse -Force .git
git init -b main
npm install
npm test
```

All tests should pass before you change anything.

## 2. Rename the app (four places)

| File | What to change |
|---|---|
| `package.json` | `"name"` |
| `index.html` | `<title>` and the description `<meta>` |
| `public/manifest.webmanifest` | `name`, `short_name`, `description` |
| `README.md` | replace it with the new game's README (Foundry Publication Standard sections) |

The home screen title, tagline, summary, rules dialog, save-game key and sound setting key all come from the variant object, so they change automatically in step 3.

## 3. Write the variant

Create `src/variant/<name>.ts`. Start from `src/variant/standard.ts` and add only the hooks you need:

```ts
import { defineVariant } from "../engine";

type Extra = { /* your own JSON-serializable state, or leave Extra out */ };

export const myVariant = defineVariant<Extra>({
  id: "my-variant",               // short id, also the localStorage prefix
  name: "My Variant",              // home screen title (last word is highlighted)
  tagline: "Foundry Chess",
  summary: "One or two sentences for the home screen.",
  rules: [{ title: "What changes", text: "..." }],
  credit: "Invented by ... (link). This app is an independent implementation.",
  // ...hooks
});
```

Then make it the active game in `src/variant/active.ts`:

```ts
import { myVariant } from "./my-variant";
export const VARIANT = myVariant;
```

and delete the `EXAMPLES` lookup and the three example imports from that file (keep `src/variant/examples/` as reference or delete it, along with `tests/variant-hooks.test.ts` if you delete the examples).

That one line drives the page, the bot's Web Worker and the saved games.

## 4. The plug points

Every hook is optional and receives `std`, the standard implementation bound to your variant, so you wrap the normal rule instead of rewriting it. Full types with comments: `src/engine/variant.ts`.

### Setup
| Hook | Default | Use it for |
|---|---|---|
| `startFen` | standard start | a different starting position |
| `initExtra(state)` | `null` | your own state in `state.extra` (counters, hidden moves). Must be plain JSON. |
| `setup(state, std)` | none | last word on a new game (shuffle pieces, place extras). Not applied to `fromFen` positions in tests. |

### Piece movement
| Hook | Default | Use it for |
|---|---|---|
| `royal` | `"king"` | the piece that can be checked and mated. `null` = no check rules at all. |
| `pieceMoves(state, piece, from, std, options)` | `std.pieceMoves` | change one piece kind: filter or add moves. Give new moves unique ids (e.g. `"side:d4d5"`). |
| `canCapture(attacker, target, at, state)` | any enemy | uncapturable pieces (they still block), friendly fire. |
| `isSquareAttacked(state, square, by, std)` | fast standard test | only needed if you keep check rules AND change how pieces capture: return `std.isSquareAttackedByMoves(state, square, by)`. |
| `pieceNames`, `pieceLetters` | chess names | rename a piece in the UI and notation (`{ king: "Diplomat" }`, `{ king: "D" }`). |

### Legality
| Hook | Default | Use it for |
|---|---|---|
| `isLegal(state, move, std)` | `std.isLegal` (royal not left in check) | forbid some moves. Call `std.isLegal` inside to keep the check rules. |
| `legalMoves(state, std, options)` | `std.legalMoves` | the whole list: compulsory captures, multi-step turns, decoy steps. |

### Making moves and extra per-turn actions
| Hook | Default | Use it for |
|---|---|---|
| `applyMove(state, move, std)` | `std.applyBoardMove` | side effects after a move. Return a state with the **same** `currentPlayer` to give that player another step this turn: the UI and the bot follow `currentPlayer`. |
| `extraActions(state, std)` | none | non-board choices: pass, roll, declare. Shown as buttons beside the turn status; the bot searches them too. |
| `applyAction(state, action, std)` | — | resolves those actions. Remember to hand the turn over (`currentPlayer`, `fullmoveNumber`). |
| `notation(state, move, san)` | SAN | custom move-log text. |
| `positionKeyExtra(state)` | nothing | anything in `extra` that makes two identical-looking positions different (threefold repetition). |

### Winning and drawing
| Hook | Default | Use it for |
|---|---|---|
| `outcome(state, { moves, actions }, std)` | `std.outcome` | new wins and draws. `state.currentPlayer` is the side to move; the side that just moved is `opponentOf(state.currentPlayer)` (unless your turn has several steps). Return `{ winner, reason, message }`, `{ winner: null, reason, message }` for a draw, or `std.outcome(state, ctx)` to keep mate, stalemate, insufficient material, threefold and the fifty-move rule. |
| `turnPrompt(state, std)` | "White to move" | the status line ("Pick a decoy move"). |

Note: `std.outcome` declares insufficient material only when the royal piece is the king. If your variant wins some other way, decide whether that draw still applies.

### Hidden information
| Hook | Default | Use it for |
|---|---|---|
| `view(state, viewer, std)` | everything | what each player sees: `board`, `ghosts` (translucent maybe-pieces with labels), `moveLog` (mask entries), `lastMove`, `checkSquare`, `notice`, and `moves` (the moves the viewer believes they have; a pick that is illegal in the true position is rejected with a message and costs nothing). `viewer` is `null` for an observer and after the game ends. |
| `hiddenInformation` | `false` | pass-and-play covers the board between turns and flips it to the side to move; undo is disabled there. |
| `botState(state, me, random, std)` | true state | the position the bot believes in. It must not peek at what `me` cannot see. The bot's choice is checked against the true legal moves and replaced by a random legal one if it is not legal. |
| `botChoice(state, me, random, std)` | none | take over the bot's decision for a position (e.g. pick a decoy at random). |

### Bot strength
| Hook | Default | Use it for |
|---|---|---|
| `evaluate(state, me, std)` | `std.evaluate` | teach the bot your goal. Usually `std.evaluate(state, me) + bonus`. |
| `pieceValues` | P100 N320 B330 R500 Q900 K0 | value a piece differently (an uncapturable king could be worth 0; a variant piece more). |

The bot (`src/bot.ts`) is iterative-deepening negamax with alpha-beta and quiescence. It only uses the engine, so your hooks are what it searches. Easy / Medium / Hard differ by depth, time, noise and blunder rate (`LEVEL_SETTINGS`).

### Presentation only
`src/variant/ui.tsx` (`VARIANT_UI`): `pieceBadge`, `squareClassName`, `panel` (extra content in the side panel). Style the classes in `src/theme/variant.css`. Colours, radii and fonts are all in `src/theme/tokens.css`.

## 5. Worked examples in this repo

| File | Shows |
|---|---|
| `src/variant/examples/king-of-the-hill.ts` | a new win condition (`outcome`), `turnPrompt`, teaching the bot (`evaluate`) |
| `src/variant/examples/grab-bag.ts` | `royal: null`, uncapturable king that still blocks (`canCapture`), changed movement (`pieceMoves`), a pass action (`extraActions` / `applyAction` with state in `extra`), win by reaching the far rank, renamed piece |
| `src/variant/examples/decoy-moves.ts` | a two-step turn (real move then decoy), hidden information (`view` with ghosts, masked log, believed moves), `hiddenInformation`, a bot that guesses (`botState`) and picks decoys (`botChoice`) |

Preview any example without editing code:

```powershell
$env:VITE_VARIANT="decoy-moves"; npm run dev
```

## 6. Recipes for the two waiting variants

These map the specs in the vault (`02 Projects/Variant Ideas/`) onto hooks. Follow the specs' recommended resolutions; these are starting points, not decisions.

### Diplomatic Chess
Start from `grab-bag.ts`; it already has most of the shape.
- `royal: null` (no check, no mate, no pins). `pieceNames: { king: "Diplomat" }`, `pieceLetters: { king: "D" }`.
- `pieceMoves`: for the king, keep only `std.pieceMoves` results with no captures, and drop castling (spec A5; a castling toggle can come later).
- `canCapture`: `target.kind !== "king"` (diplomats are never captured, en passant included). Blocking works for free: an uncapturable piece still stops slides.
- `outcome`: the mover wins if their diplomat stands on the opponent's back rank (`farRow(mover)`) with one of their queens on the same rank one file left or right. Use `findKind(state.board, mover, "king")` because `std.findRoyal` returns null when `royal` is null. Draw when both sides have no queen and no pawn (spec A1, with a strict toggle if wanted). Then `return std.outcome(state, ctx)` for stalemate, threefold and fifty-move. Insufficient material does not apply (it only runs when royal is the king).
- `evaluate`: distance of the diplomat to the back rank, plus an escort queen; `pieceValues: { king: 0 }`.
- `VARIANT_UI.panel`: the per-player status line from the spec ("needs a queen beside the diplomat" / "cannot win").
- Tests: boxed-in diplomat stalemate, win on arrival and on queen arrival, enemy queen does not count, diagonal does not count.

### Amnesia Chess
Start from `decoy-moves.ts`; it is the same mechanism.
- Keep `royal: "king"` and standard legality on the true board.
- Two-step turn: real move, then decoy (`legalMoves` + `applyMove` keep the same player for the decoy step). Decoys come from the position before the real move, must differ from it and must not give check.
- Checks are never hidden: a real move that gives check skips the decoy step (already in the example).
- `view`: the viewer sees the board up to the opponent's previous move plus two ghosts for the latest one (the example does exactly this, one-turn delay included). Provide `moves` from the remembered position; an illegal pick is rejected (spec section 5 default).
- `botState`: pick one of the two ghosts as the real one (coin flip, or weight by plausibility). `botChoice` for decoys: random to start (spec section 9), smarter later.
- Things the example does not do yet that the spec asks for: the reveal animation, a PGN-style export of real and fake moves, the optional strict mode (penalty for illegal attempts).

## 7. Tests

- Keep `tests/perft.test.ts` and `tests/game.test.ts`: they test the standard engine your variant builds on, through `tests/plain.ts` (standard chess, independent of `active.ts`).
- Add `tests/<name>.test.ts` with `createEngine(myVariant)`. Use `engine.fromFen`, `engine.apply`, `engine.legalMoves`, `engine.view(state, "white")`, `engine.playSan`, and `chooseBotMove(engine, state, "hard")`.
- A bot-vs-bot game test (see `botGame` in `tests/variant-hooks.test.ts`) catches hooks that break the search or leave the state un-serializable.
- If you change move generation, add perft counts you have verified by hand or from the variant's own references.
- `npm run e2e -- <url>` plays a full UI game against the hard bot in headless Chromium. It assumes ordinary click-to-move; adapt it for multi-step turns.

## 8. Publish (Foundry Publication Standard, `foundry-publication-v1`)

1. Commit identity: `git config user.name "Zach"` and `git config user.email "244805547+Zach-Shirley@users.noreply.github.com"`. Check with `git log --all --format='%ae %ce' | sort -u`.
2. Secrets scan with a Haiku subagent over the tree and history before the first push.
3. `gh repo create Zach-Shirley/<repo> --public --source . --push`. No license file; the README says "All rights reserved; source is public to read."
4. Vercel: `vercel link --scope zach-shirleys-projects --project <name> --yes`, `vercel git connect`, then push to `main` (auto-deploy). `vercel.json` is already set up (SPA rewrites, no-cache service worker).
5. README sections: what it is + live link, status line, how to play, run locally, verification, limitations, story, AI assistance and Zach's role, attribution (credit the variant's inventor).

## 9. Foundry Arcade (hub) hosting

The app builds for any base path and needs no patches:

```powershell
npx vite build --base=/play/<slug>/        # what the hub runs
$env:BASE_PATH="/play/<slug>/"; npm run build   # same thing via env
```

Routing, the manifest, icons and the service worker are all relative to the base. In the hub's `public/games.json` entry use `"source": { "kind": "vite", "ref": "<commit>" }`, `"play": "/play/<slug>/"`, `"installable": true` and `"pwa": "own"` (the app ships its own manifest and offline service worker; cache names carry the scope, so several chess games on one origin never clear each other).

Under PowerShell or cmd the base path is passed as written. Under Git Bash prefix the command with `MSYS_NO_PATHCONV=1`, or Git Bash rewrites `/play/...` into a Windows path.

## 10. Online play (future hook)

Not built in the starter. The engine is ready for it: state is plain JSON, `engine.apply(state, id)` validates any move id, and `engine.view(state, seat)` is exactly what a server should send each player (it hides what they may not see). The Remorse Chess and Cooldown Chess repos have a Socket.IO server (`server/game-server.ts`, free Render service, `render.yaml`) and Hearts has the Render room pattern with bot fill and reconnect; either can host this engine by keeping the true state on the server and emitting `view(state, seat)` to each socket.
