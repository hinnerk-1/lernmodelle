import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const laufe = promisify(execFile);
const git = async (dir, ...args) =>
  (await laufe("git", ["-C", dir, ...args], { encoding: "utf8", timeout: 30000, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } })).stdout.trim();

/**
 * Prüft, ob jedes Quell-Repo sauber ist und sein HEAD dem main auf GitHub entspricht.
 * Gefragt wird GitHub selbst (ls-remote): der lokal gemerkte Stand origin/main kann
 * veraltet sein, wenn auf einem anderen Rechner gearbeitet wurde. Verändert nichts.
 * Gibt eine Liste von Befunden zurück (leer = alles in Ordnung).
 */
export async function pruefeQuellstand(quellen, repos) {
  const befunde = await Promise.all([...new Set(repos)].map(async (repo) => {
    const pfad = path.join(quellen, repo);
    if (!fs.existsSync(pfad)) return [`${repo}: ${pfad} fehlt`];
    const dir = fs.realpathSync(pfad);
    let head, status;
    try {
      // Der Ordner muss selbst das Repo sein, nicht nur in einem anderen liegen
      if (await git(dir, "rev-parse", "--show-prefix")) return [`${repo}: kein eigenes Git-Repo`];
      [head, status] = await Promise.all([git(dir, "rev-parse", "HEAD"), git(dir, "status", "--porcelain")]);
    } catch {
      return [`${repo}: kein lesbares Git-Repo`];
    }
    const b = [];
    if (status) b.push(`${repo}: ${status.split("\n").length} uncommittete Änderung(en)`);
    try {
      const main = (await git(dir, "ls-remote", "origin", "refs/heads/main")).split(/\s/)[0];
      if (!main) b.push(`${repo}: origin hat keinen Branch main`);
      else if (main !== head) b.push(`${repo}: HEAD ${head.slice(0, 7)} ist nicht origin/main ${main.slice(0, 7)}`);
    } catch {
      b.push(`${repo}: origin nicht erreichbar, Stand von main nicht prüfbar`);
    }
    return b;
  }));
  return befunde.flat();
}
