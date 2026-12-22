// npm run dev : lance l'évaluateur (8000), la voix du prof (8001) et le site (3000).
// Ctrl+C arrête tout.  --api-only : seulement Python.  --test : tests Python.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { BACKEND, ROOT, VENV_PY, c, loadEnvLocal } from "./env.mjs";

const args = new Set(process.argv.slice(2));
const env = { PYTHONIOENCODING: "utf-8", ...process.env, ...loadEnvLocal() };
const port = env.PRONONCIA_PORT || "8000";
const voicePort = env.VOIX_PORT || "8001";

if (!fs.existsSync(VENV_PY)) {
  console.log(c.red("Python n'est pas installé pour ce projet. Lance d'abord :  npm run setup"));
  process.exit(1);
}
if (args.has("--test")) {
  const r = spawnSync(VENV_PY, ["-m", "pytest", "-q"], { cwd: BACKEND, stdio: "inherit", env });
  process.exit(r.status ?? 1);
}
if (!env.GROQ_API_KEY) console.log(c.yellow("⚠ GROQ_API_KEY vide dans .env.local : le prof IA ne pourra pas répondre."));

const children = [];
function prefix(stream, tag, color) {
  let buf = "";
  stream.on("data", (d) => {
    buf += d.toString();
    const lines = buf.split(/\r?\n/);
    buf = lines.pop() ?? "";
    for (const l of lines) if (l.trim()) console.log(color(tag) + " " + l);
  });
}
let stopping = false;
function start(tag, color, cmd, cmdArgs, cwd, restarts = 3) {
  const p = spawn(cmd, cmdArgs, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
  prefix(p.stdout, tag, color);
  prefix(p.stderr, tag, color);
  p.on("exit", (code) => {
    if (stopping) return;
    console.log(color(tag) + ` arrêté (code ${code}).`);
    if (tag !== "[web]" && restarts > 0) {
      console.log(color(tag) + " je le relance…");
      setTimeout(() => !stopping && start(tag, color, cmd, cmdArgs, cwd, restarts - 1), 2000);
    }
  });
  children.push(p);
  return p;
}

console.log(c.bold(`\nÉvaluateur : http://127.0.0.1:${port}   (premier démarrage : chargement du modèle ~30-60 s)`));
start("[api]", c.magenta, VENV_PY,
  ["-m", "uvicorn", "prononcia.api:app", "--host", "127.0.0.1", "--port", port, "--no-access-log"], BACKEND);

start("[voix]", c.green, VENV_PY,
  ["-m", "uvicorn", "prononcia.voix:app", "--host", "127.0.0.1", "--port", voicePort, "--no-access-log"], BACKEND);

if (!args.has("--api-only")) {
  console.log(c.bold("Site        : http://localhost:3000\n"));
  start("[web]", c.cyan, process.execPath,
    [path.join(ROOT, "node_modules", "next", "dist", "bin", "next"), "dev", "--port", "3000"], ROOT);
}

const stop = () => {
  stopping = true;
  for (const p of children) if (!p.killed) p.kill();
  setTimeout(() => process.exit(0), 300);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
