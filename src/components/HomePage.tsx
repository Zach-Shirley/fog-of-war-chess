import { useState } from "react";
import { BookOpen, Bot, ChevronRight, Play, Users } from "lucide-react";
import type { BotLevel } from "../bot";
import { engine } from "../game";
import heroTall from "../assets/hero-tall.webp";
import heroWide from "../assets/hero.webp";
import { BotLevelPicker } from "../ui/BotLevelPicker";
import { ColorPicker, type ColorChoice } from "../ui/ColorPicker";
import { RulesDialog, SoundToggle } from "../ui/GameChrome";
import { Modal } from "../ui/Modal";

type HomePageProps = {
  onStartLocal: () => void;
  onStartBot: (level: BotLevel, color: ColorChoice) => void;
  // Present when a saved game can be continued.
  onContinue?: () => void;
};

type HomeDialog = "rules" | "bots" | null;

export function HomePage({ onStartLocal, onStartBot, onContinue }: HomePageProps) {
  const [dialog, setDialog] = useState<HomeDialog>(null);
  const [botLevel, setBotLevel] = useState<BotLevel>("medium");
  const [botColor, setBotColor] = useState<ColorChoice>("white");
  const { variant } = engine;
  const words = variant.name.split(" ");
  const lastWord = words.pop();

  return (
    <main className="home-page">
      <picture className="home-hero" aria-hidden="true">
        <source media="(max-aspect-ratio: 4/5)" srcSet={heroTall} />
        <img src={heroWide} alt="" draggable="false" />
      </picture>
      <div className="home-shade" aria-hidden="true" />

      <div className="home-corner">
        <SoundToggle />
      </div>

      <section className="home-menu" aria-labelledby="home-title">
        <p className="home-kicker">{variant.tagline ?? "Foundry Chess"}</p>
        <h1 id="home-title">
          {words.length ? <>{words.join(" ")} </> : null}
          <span>{lastWord}</span>
        </h1>
        {variant.summary ? <p className="home-summary">{variant.summary}</p> : null}

        <div className="home-actions" aria-label="Game modes">
          {onContinue ? (
            <button className="menu-button primary" type="button" onClick={onContinue}>
              <span className="menu-icon"><Play aria-hidden="true" size={22} /></span>
              <span className="menu-copy">
                <strong>Continue</strong>
                <small>Pick up your last game</small>
              </span>
              <ChevronRight className="menu-arrow" aria-hidden="true" size={20} />
            </button>
          ) : null}
          <button className={`menu-button ${onContinue ? "" : "primary"}`} type="button" onClick={() => setDialog("bots")}>
            <span className="menu-icon"><Bot aria-hidden="true" size={22} /></span>
            <span className="menu-copy">
              <strong>Play a Bot</strong>
              <small>Easy, medium or hard</small>
            </span>
            <ChevronRight className="menu-arrow" aria-hidden="true" size={20} />
          </button>
          <button className="menu-button" type="button" onClick={onStartLocal}>
            <span className="menu-icon"><Users aria-hidden="true" size={22} /></span>
            <span className="menu-copy">
              <strong>Pass &amp; Play</strong>
              <small>{variant.hiddenInformation ? "Two players, one device, no peeking" : "Two players, one screen"}</small>
            </span>
            <ChevronRight className="menu-arrow" aria-hidden="true" size={20} />
          </button>
        </div>

        <button className="rules-link" type="button" onClick={() => setDialog("rules")}>
          <BookOpen aria-hidden="true" size={18} />
          How to play
        </button>
      </section>

      {dialog === "bots" ? (
        <Modal title="Play a bot" description="Pick a difficulty and a side." onClose={() => setDialog(null)}>
          <span className="field-caption">Difficulty</span>
          <BotLevelPicker value={botLevel} onChange={setBotLevel} />
          <ColorPicker value={botColor} onChange={setBotColor} />
          <div className="modal-actions">
            <button className="button secondary" type="button" onClick={() => setDialog(null)}>
              Cancel
            </button>
            <button className="button primary" type="button" data-autofocus onClick={() => onStartBot(botLevel, botColor)}>
              Start game
            </button>
          </div>
        </Modal>
      ) : null}

      {dialog === "rules" ? <RulesDialog onClose={() => setDialog(null)} /> : null}
    </main>
  );
}
