const OPENINGS = [
  ["e4 e5 Nf3 Nc6 Bb5", "Apertura Española"],
  ["e4 e5 Nf3 Nc6 Bc4", "Apertura Italiana"],
  ["e4 e5 Nf3 Nc6 d4", "Apertura Escocesa"],
  ["e4 e5 Nf3 Nf6", "Defensa Petrov"],
  ["e4 e5 Nf3 d6", "Defensa Philidor"],
  ["e4 e5 Nc3", "Apertura Vienesa"],
  ["e4 e5 Bc4", "Apertura de Alfil"],
  ["e4 e5 f4", "Gambito de Rey"],
  ["e4 c5", "Defensa Siciliana"],
  ["e4 e6", "Defensa Francesa"],
  ["e4 c6", "Defensa Caro-Kann"],
  ["e4 d5", "Defensa Escandinava"],
  ["e4 d6", "Defensa Pirc"],
  ["e4 g6", "Defensa Moderna"],
  ["e4 Nf6", "Defensa Alekhine"],
  ["d4 d5 c4", "Gambito de Dama"],
  ["d4 d5 Nf3", "Apertura de Peón de Dama"],
  ["d4 Nf6 c4 g6", "Defensa India de Rey"],
  ["d4 Nf6 c4 e6", "Defensa India de Dama"],
  ["d4 Nf6 c4 c5", "Defensa Benoni"],
  ["d4 f5", "Defensa Holandesa"],
  ["d4 d5", "Peón de Dama"],
  ["c4", "Apertura Inglesa"],
  ["Nf3", "Apertura Réti"],
  ["e4 e5", "Apertura de Peón de Rey"],
  ["e4", "Peón de Rey"],
  ["d4", "Peón de Dama"],
];

export function openingName(moves) {
  const line = (moves || []).join(" ");
  if (!line) return "";
  const match = OPENINGS.find(([prefix]) => line === prefix || line.startsWith(`${prefix} `));
  return match ? match[1] : "";
}
