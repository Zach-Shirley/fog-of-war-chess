// The engine bound to the active variant. App code imports game rules from here.
import { createEngine } from "./engine";
import { VARIANT } from "./variant/active";

export const engine = createEngine(VARIANT);
export * from "./engine";
