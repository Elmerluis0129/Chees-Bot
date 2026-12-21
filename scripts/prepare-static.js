const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.join(__dirname, "..");
spawnSync(process.execPath, [path.join(__dirname, "write-config.js")], { stdio: "inherit" });

function copy(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}

copy(
  path.join(root, "node_modules", "chess.js", "dist", "esm", "chess.js"),
  path.join(root, "public", "vendor", "chess.js")
);

const engineName = "stockfish-19-lite-single";
copy(
  path.join(root, "node_modules", "stockfish", "bin", `${engineName}.js`),
  path.join(root, "public", "engine", "cheesbot-engine.js")
);
copy(
  path.join(root, "node_modules", "stockfish", "bin", `${engineName}.wasm`),
  path.join(root, "public", "engine", "cheesbot-engine.wasm")
);
copy(
  path.join(root, "node_modules", "stockfish", "Copying.txt"),
  path.join(root, "public", "engine", "LICENSE.txt")
);

console.log("Archivos estáticos listos para Vercel");
