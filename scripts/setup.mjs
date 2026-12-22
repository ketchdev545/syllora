// npm run setup : installe TOUT (dépendances Node, Python, modèles) en une commande.
//   --sans-modeles : ne télécharge pas les modèles maintenant (ils le seront au 1er lancement)
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { BACKEND, IS_WIN, ROOT, VENV, VENV_PY, c, loadEnvLocal } from "./env.mjs";

const args = new Set(process.argv.slice(2));
const step = (n, t) => console.log("\n" + c.bold(c.cyan(`[${n}/7] ${t}`)));

function run(cmd, cmdArgs, opts = {}) {
  const r = spawnSync(cmd, cmdArgs, { stdio: "inherit", cwd: ROOT, shell: false, ...opts });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`Échec : ${cmd} ${cmdArgs.join(" ")}`);
}

function findPython() {
  const candidates = IS_WIN
    ? [["py", ["-3.12"]], ["py", ["-3.11"]], ["py", ["-3.13"]], ["py", ["-3"]], ["python", []], ["python3", []]]
    : [["python3.12", []], ["python3.11", []], ["python3", []], ["python", []]];
  for (const [cmd, pre] of candidates) {
    const r = spawnSync(cmd, [...pre, "-c", "import sys;print(f'{sys.version_info[0]}.{sys.version_info[1]}')"], { encoding: "utf8" });
    if (r.status === 0) {
      const [maj, min] = r.stdout.trim().split(".").map(Number);
      if (maj === 3 && min >= 10) return { cmd, pre, version: `${maj}.${min}` };
    }
  }
  return null;
}

try {
  console.log(c.bold("\nInstallation du Coach de langues\n"));

  // fichiers de la version 1 remplacés depuis (si on a dézippé par-dessus)
  for (const f of ["RecordButton.tsx", "Corrections.tsx", "PronunciationView.tsx"])
    fs.rmSync(path.join(ROOT, "components", f), { force: true });
  fs.rmSync(path.join(ROOT, ".next"), { recursive: true, force: true });

  step(1, "Fichier de configuration .env.local");
  const envFile = path.join(ROOT, ".env.local");
  if (!fs.existsSync(envFile)) {
    fs.copyFileSync(path.join(ROOT, ".env.example"), envFile);
    console.log(c.yellow("  .env.local créé. Ouvre-le et colle ta clé après GROQ_API_KEY="));
  } else console.log("  .env.local présent.");
  const env = loadEnvLocal();
  if (!env.GROQ_API_KEY) console.log(c.yellow("  ⚠ GROQ_API_KEY est vide : le prof IA ne répondra pas tant qu'elle manque."));

  step(2, "Dépendances Node (npm install)");
  run(IS_WIN ? "npm.cmd" : "npm", ["install", "--no-fund", "--no-audit"], { shell: IS_WIN });

  step(3, "Python");
  const py = findPython();
  if (!py) {
    console.log(c.red("  Python 3.10+ introuvable. Installe Python 3.12 depuis https://www.python.org/downloads/ (coche « Add to PATH »), puis relance npm run setup."));
    process.exit(1);
  }
  console.log(`  Python ${py.version} trouvé (${py.cmd} ${py.pre.join(" ")}).`);
  if (py.version === "3.14") console.log(c.yellow("  ⚠ Python 3.14 est très récent : si torch refuse de s'installer, installe Python 3.12."));

  step(4, "Environnement Python isolé (backend/.venv)");
  if (!fs.existsSync(VENV_PY)) run(py.cmd, [...py.pre, "-m", "venv", VENV]);
  else console.log("  Déjà créé.");

  step(5, "Dépendances Python (torch CPU ~200 Mo, puis le reste)");
  run(VENV_PY, ["-m", "pip", "install", "--upgrade", "pip", "--disable-pip-version-check"]);
  run(VENV_PY, ["-m", "pip", "install", "torch", "--index-url", "https://download.pytorch.org/whl/cpu", "--disable-pip-version-check"]);
  run(VENV_PY, ["-m", "pip", "install", "-r", path.join(BACKEND, "requirements.txt"), "--disable-pip-version-check"]);

  step(6, "Modèles (≈1,3 Go, une seule fois) + vérifications");
  if (args.has("--sans-modeles")) console.log("  Ignoré (--sans-modeles).");
  else run(VENV_PY, [path.join(BACKEND, "scripts", "telecharger_modeles.py")], { cwd: BACKEND, env: { ...process.env, ...env } });

  step(7, "Voix naturelles du prof (130 Mo, une seule fois)");
  run(VENV_PY, [path.join(BACKEND, "scripts", "telecharger_voix.py")], { cwd: BACKEND, env: { ...process.env, PYTHONIOENCODING: "utf-8" } });

  console.log(c.green(c.bold("\n✔ Installation terminée. Lance maintenant :  npm run dev\n")));
} catch (e) {
  console.error(c.red(`\n✖ ${e.message}`));
  console.error("Copie les dernières lignes ci-dessus et envoie-les pour qu'on corrige.");
  process.exit(1);
}
