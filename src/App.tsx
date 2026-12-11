import { useEffect, useState } from "react";
import { HomePage } from "./components/HomePage";
import { LocalGamePage, type BotOpponent } from "./components/LocalGamePage";
import type { BotLevel } from "./bot";
import { opponentOf, type GameState } from "./game";
import { clearSavedGame, loadSavedGame } from "./savedGame";
import { resolveColorChoice, type ColorChoice } from "./ui/ColorPicker";

type AppRoute = "/" | "/local" | "/bot";

// The app may be served under a sub-path (the Foundry Arcade hosts it at /play/<slug>/), so
// every route is relative to Vite's BASE_URL.
const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

function getRoute(): AppRoute {
  let pathname = window.location.pathname;
  if (BASE && pathname.startsWith(BASE)) pathname = pathname.slice(BASE.length);
  const path = pathname.replace(/\/$/, "") || "/";
  return path === "/local" || path === "/bot" ? path : "/";
}

type Session = { id: number; bot?: BotOpponent; resume?: GameState[]; hintsUsed?: number };

export function App() {
  const [route, setRoute] = useState<AppRoute>(getRoute);
  const [session, setSession] = useState<Session>(() => {
    // A reload in the middle of a game continues it.
    const saved = loadSavedGame();
    const wantsBot = getRoute() === "/bot";
    if (saved && getRoute() !== "/" && Boolean(saved.bot) === wantsBot) return { id: 0, bot: saved.bot ?? undefined, resume: saved.history, hintsUsed: saved.hintsUsed };
    return { id: 0 };
  });

  useEffect(() => {
    const handlePopState = () => {
      const next = getRoute();
      // Back/Forward into a game picks up the saved game instead of starting over.
      const saved = loadSavedGame();
      if (saved && next !== "/" && Boolean(saved.bot) === (next === "/bot")) {
        setSession((current) => ({ id: current.id + 1, bot: saved.bot ?? undefined, resume: saved.history, hintsUsed: saved.hintsUsed }));
      }
      setRoute(next);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  // A bot link without a bot (e.g. opened fresh) falls back to a medium bot as White.
  useEffect(() => {
    if (route === "/bot" && !session.bot) setSession((current) => ({ ...current, bot: { player: "black", level: "medium" } }));
  }, [route, session.bot]);

  function navigate(nextRoute: AppRoute) {
    if (nextRoute !== route) {
      window.history.pushState({}, "", BASE + nextRoute);
      setRoute(nextRoute);
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  }

  function startLocalGame() {
    clearSavedGame();
    setSession((current) => ({ id: current.id + 1 }));
    navigate("/local");
  }

  function startBotGame(level: BotLevel, color: ColorChoice) {
    clearSavedGame();
    setSession((current) => ({ id: current.id + 1, bot: { level, player: opponentOf(resolveColorChoice(color)) } }));
    navigate("/bot");
  }

  function continueGame() {
    const saved = loadSavedGame();
    if (!saved) return;
    setSession((current) => ({ id: current.id + 1, bot: saved.bot ?? undefined, resume: saved.history, hintsUsed: saved.hintsUsed }));
    navigate(saved.bot ? "/bot" : "/local");
  }

  if (route === "/local") {
    return <LocalGamePage key={`local-${session.id}`} resume={session.bot ? undefined : session.resume} hintsUsed={session.resume ? session.hintsUsed : 0} onExit={() => navigate("/")} />;
  }

  if (route === "/bot" && session.bot) {
    return <LocalGamePage key={`bot-${session.id}`} bot={session.bot} resume={session.resume} hintsUsed={session.resume ? session.hintsUsed : 0} onExit={() => navigate("/")} />;
  }

  return <HomePage onStartLocal={startLocalGame} onStartBot={startBotGame} onContinue={loadSavedGame() ? continueGame : undefined} />;
}
