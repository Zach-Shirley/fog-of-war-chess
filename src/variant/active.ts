// THE ONE PLACE THAT PICKS THE GAME. The app, the bot (including its Web Worker) and the tests
// play whatever variant is exported here.
import type { Variant } from "../engine";
import { fogOfWarChess } from "./fog";

export const VARIANT: Variant = fogOfWarChess;
