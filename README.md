# Fog of War Chess

Chess in the dark. You only see the squares your pieces can reach, there is no check, and you win by capturing the king.

**Live:** https://fog-of-war-chess-game.vercel.app

**Status:** v1.1 (2026-12-04). Full fog-of-war rules, a bot that plays only from what it has seen, pass-and-play with a hand-over screen, an offline-installable app, and a phone layout.

![A game in progress: the fog, last-seen ghosts and the hidden move list](docs/screenshots/game.webp)

**In short:** you see your own pieces and every square they could move to. The rest is fog. Faded "?" pieces show where you last saw the enemy. Find their king and take it.

![Home screen](docs/screenshots/home.webp)

<img src="docs/screenshots/phone-game.webp" alt="Phone layout" width="300" />

## How to play

1. **You see what you can reach.** You see your own pieces and every square they could move to this turn. That includes any enemy piece you could capture, since a capture is a move. Everything else is drifting fog.
2. **Capture the king.** There is no check and no checkmate. Kings may walk into danger. You win by capturing the enemy king, and you lose if yours is captured.
3. **Castling and the rest.** Castling is allowed out of, through and into attack. Pawns, promotion and en passant work as usual. A side with no legal move at all is stalemated, which is a draw. Repetition and the fifty-move rule also draw.
4. **Last seen.** Faded pieces marked **?** show where you last saw each enemy piece. They may have moved since. At the start every enemy piece is a ghost on its home square, because everyone knows the opening position. Your opponent's moves show as **?** in the move list, or **?xP** when they took one of your pieces. The whole game is revealed at the end.

The side panel counts the enemy pieces in sight and the ones lost in the fog. A soft ping plays when a new enemy piece comes into view.

Modes: **Play a Bot** (Easy, Medium, Hard, Expert, as either colour) or **Pass & Play** on one device. Pass & Play covers the board between turns. Undo is off in both modes, because it would let you scout through the fog and take the move back.

## The bot

The bot never reads the fog. It keeps the same memory you see: where it last saw each enemy piece. It plays as if every remembered piece were still there. Its legal moves are exactly the moves you would be offered in its place: every square it can move to is, by the rules, a square it can see.

It also keeps its king covered. Its evaluation counts the open lines around each king, because an open line is one that an unseen bishop, rook or queen can strike down. The first play-test caught the bot leaving its king on a diagonal it could not see; v1.1 added this term.

It draws conclusions from its losses. When one of its pieces is taken on a square it cannot see, it knows an enemy piece stood there. It assumes the most dangerous remembered piece that could have made the capture did, and plans around it. It uses only what a player knows: which piece vanished, where, and its own memory. A self-play game showed why this matters: a bot lost its king to a rook that had just taken its bishop, because it still believed the rook was on its home square.

v1.1 also gave the search a transposition table, killer moves and principal variation search. Fog games swing on what each side happens to see. In a 16-game match at 0.3 s a move, the v1.1 bot and the v1.0 bot won 8 each, so the gain is not measurable at that sample size. The changes fix specific blind spots rather than raising a score.

## Move list, review and polish (v1.3)

- **Review any move.** Click a move in the list, or use the ← and → keys (each step is one move by one side), to see the board as it stood then. Escape or "Back to the game" returns to the live position. You can't move while looking back.
- **Undo stays off** in Fog of War (see above). Reviewing past moves is safe, because it only shows what you saw at the time.
- **Rules overlay.** The rules open by themselves on your first visit. After that, press ? or tap Rules.
- **Captured pieces.** Each player bar shows the pieces captured so far, from what that player has seen.
- **Sound and motion.** There are soft clicks for picking up a piece and for undo, and the newest move and freshly captured pieces animate in. All motion respects reduced-motion settings.
- **Final play-test (v1.3, 2026-12-04):** a Claude Haiku tester played the GitHub Pages build. Against Medium, it confirmed the rules overlay, captured strips and review. Looking back showed nothing beyond the fog of that moment, and no move was possible while reviewing. Its notes: the review counter now reads "step X of Y" so it doesn't clash with the move numbers, and undo staying off is intended.

## Hints and Expert (v1.4)

- **Hint** (button or H) asks the Hard bot for a move and marks it with a teal ring on the piece and a pulsing target. The status line names the move, and the button counts how many hints you've used. It works only from what you can see: the bot plans inside the same fog you do.
- **Expert** is a fourth bot level. It thinks about three seconds a move and searches deeper than Hard. The difficulty picker is now a 2×2 grid.
- **Live play-test (v1.4, 2026-12-04):** a Claude Haiku tester played a short game against Expert on the live site. Hints, the disabled Hint button during the bot's turn and the four-level picker worked, three hints checked did not touch a fogged square, and there were no console errors. The game ended at move 6, and the H key and move review were not tried.

## v1.6

- On phones, a long row of captured pieces no longer stretches the page past the screen (it pushed the result buttons out of reach).
- Long games keep saving: the saved game is several times smaller, so it no longer outgrows the browser's storage.

## Quality pass (v1.5)

- **After the game:** the result shows moves played, hints used and pieces lost, and **Review game** steps through it from the start. The review controls have ‹ › buttons for phones and no longer cover the board.
- **Phones held sideways:** the board fits the screen with the panel beside it, and the rules and result scroll with **Got it** always in reach. Before this, the first-game rules ran off a sideways phone and could not be closed by tapping.
- **Saves:** the browser's Back and Forward return to your game, and the hint count survives a reload.
- **Fixes:** opening the rules after a game no longer brings the result back, and a bot worker that fails to load no longer hangs the game.

## Run it locally

```powershell
npm install
npm run dev        # http://127.0.0.1:5173
npm test           # engine, perft, bot and Fog of War rule tests
npm run build      # type-check and build to dist/ (with the offline service worker)
```

Build for a sub-path (what the Foundry Arcade does): `npx vite build --base=/play/fog-of-war-chess/`. You can also set `$env:BASE_PATH="/play/fog-of-war-chess/"` before `npm run build`.

## How it works

The game was copied from the Foundry [chess starter](https://github.com/Zach-Shirley/chess-starter) and adds one variant file on top: [`src/variant/fog.ts`](src/variant/fog.ts).

- **True board.** The engine keeps one true board. `royal: null` turns off check, so every pseudo-legal move is legal, and `outcome` ends the game when a king is gone.
- **Visibility.** `visibility(state, player)` is your own squares plus the destination of every pseudo-legal move. En passant counts only for the side to move.
- **Memory.** `applyMove` updates each player's memory of last-seen enemy pieces in `state.extra`. A memory is forgotten once its square is visible and the piece is gone.
- **View.** `view(state, viewer)` hides enemy pieces in the fog and adds the fog map. It also turns memories into "last seen" ghosts and masks the opponent's moves in the log.
- **Bot belief.** `botState` builds the bot's position from its own pieces and its memory.
- **Display.** The fog, ghosts and sight panel are in [`src/variant/ui.tsx`](src/variant/ui.tsx), [`src/variant/fogUi.tsx`](src/variant/fogUi.tsx) and [`src/theme/variant.css`](src/theme/variant.css). Starter changes:
  - `PlayerView.fog` and `Ghost.style` were added.
  - Under fog, the material lead is counted from captures, not the visible board.
  - Undo is off whenever information is hidden.

## Verification

- **Automated (`npm test`, 115 tests):** the starter's perft, rules and bot suites, plus 11 Fog of War tests:
  - **Visibility:** each side sees ranks 1 to 4 (or 5 to 8) at the start, with all 16 enemy pieces remembered. A capture you could make shows its target, and a blocked pawn does not see its blocker.
  - **No check:** a king may walk into attack, castling through attack is allowed, and capturing the king wins. Perft from the start is 20 / 400 / 8,902 (the same as standard chess at these depths, since no king can be taken yet).
  - **Memory and the log:** a piece that moves into the fog is remembered where it was last seen. The opponent's moves show as "?" and "?xP", and the full log appears at game end.
  - **Bot:** its belief, and its move, are the same whatever happened out of its sight. It captures a visible king. Bot-vs-bot games stay legal and plain JSON.
- **Browser:**
  - The starter's `npm run e2e` played a full UI game against the Hard bot.
  - `node scripts/screenshots.mjs` played games at desktop and phone width with no console errors.
  - A Claude Haiku browser tester played the live site and found no bugs:
    - It beat the Easy bot by capturing its king on move 6.
    - It checked the fog six times: every visible enemy piece was a capture it could make, and none appeared on a fogged square.
    - The move list hid Black's moves until the end, undo was disabled, phone width played by tap, and the console showed no errors.
    - From its notes, the rules card now explains the starting-square ghosts and castling, and the end screen labels the material score.
- **Second play-test (v1.1, 2026-12-04):** a Claude Haiku tester played the live site against Hard and Medium, with Pass & Play and phone width. Its findings:
  - It read "?xP" in the move list as a leak. It is intended: the piece taken was yours, so you already know. The rules card now says so.
  - It reported a White move it never made. Another tester was clicking in its tab at the time, so this was not a game bug.
  - Hard left its king open on a diagonal from a bishop it could not see, and lost it. That led to the king-cover term above.
  - No horizontal overflow at phone width; dialogs on a phone now scroll inside the screen.
- **Not tested:** real phones and tablets, installing the app on iOS.

## Known limitations

- No online play yet. The engine is ready for it: `view(state, seat)` is exactly what a server would send each player.
- The bot's memory model is simple. It assumes unseen pieces have not moved, and does not reason about where they could have gone.
- Threefold repetition is judged on the true board, so a player may not see a repetition coming.

## Story

Zach is building a family of chess variants for the Foundry Arcade, one repo per variant, all copied from a shared starter. Fog of War Chess was built on 2026-12-03, after Amnesia Chess and Atomic Chess. It reuses the hidden-information display (ghosts, masked log, hand-over screen) from Amnesia.

## AI assistance and Zach's role

Built by Claude (Anthropic) coding agents working in Zach's Foundry workflow. Zach chose the variant and set the requirements: tests, a bot that plays the variant, a rules card, an offline app with a configurable base path, a browser play-test and the publication standard. The agent wrote the rules, memory model, tests, effects and docs. An AI browser tester played the live build.

## Attribution

- **Fog of war chess** (also called dark chess) is a traditional chess variant, inspired by kriegspiel and made popular on online chess servers. The rules here follow the common server rules. This app is an independent implementation.
- Chess engine, bot, UI and art come from the Foundry chess starter. The renders are original three.js work. The bot's evaluation tables come from Tomasz Michniewski's "Simplified Evaluation Function" (Chess Programming Wiki).
- Fonts: Inter and Unbounded (SIL Open Font License), bundled via Fontsource.
- Icons: Lucide (ISC License).

## License

None. All rights reserved; source is public to read.
