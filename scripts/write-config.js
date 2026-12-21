const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");

function readEnvFile() {
  const file = path.join(root, ".env");
  if (!fs.existsSync(file)) return {};
  const values = {};
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const index = trimmed.indexOf("=");
    if (index < 0) continue;
    values[trimmed.slice(0, index).trim()] = trimmed.slice(index + 1).trim();
  }
  return values;
}

const fileEnv = readEnvFile();
const url = process.env.SUPABASE_URL || fileEnv.SUPABASE_URL || "";
const key = process.env.SUPABASE_ANON_KEY || fileEnv.SUPABASE_ANON_KEY || "";
const target = path.join(root, "public", "supabase-runtime.js");

fs.writeFileSync(
  target,
  `export const SUPABASE_URL = ${JSON.stringify(url)};\nexport const SUPABASE_ANON_KEY = ${JSON.stringify(key)};\n`
);

console.log(url && key ? "Configuración de Supabase lista" : "Supabase sin configurar; se usa el guardado local");
