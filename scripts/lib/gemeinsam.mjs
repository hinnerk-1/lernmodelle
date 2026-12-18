import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const DIST = path.join(ROOT, "dist");

export function ladeManifest() {
  return JSON.parse(fs.readFileSync(path.join(ROOT, "modelle.json"), "utf8"));
}

/** Liest .deploy.env (KEY=VALUE, $HOME wird ersetzt). Nichts davon wird ausgegeben. */
export function ladeEnv() {
  const env = {};
  const p = path.join(ROOT, ".deploy.env");
  if (fs.existsSync(p)) {
    for (const z of fs.readFileSync(p, "utf8").split("\n")) {
      const m = z.match(/^\s*([A-Z_]+)=(.*)$/);
      if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "").replaceAll("$HOME", os.homedir());
    }
  }
  return env;
}

export function quellenOrdner() {
  return process.env.QUELLEN || ladeEnv().QUELLEN || path.join(os.homedir(), "Projekte");
}
