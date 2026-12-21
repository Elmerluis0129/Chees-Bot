const FILE = { k: "K", q: "Q", r: "R", b: "B", n: "N", p: "P" };
const GLYPH = {
  wk: "♔", wq: "♕", wr: "♖", wb: "♗", wn: "♘", wp: "♙",
  bk: "♚", bq: "♛", br: "♜", bb: "♝", bn: "♞", bp: "♟",
};

let pieceStyle = "fantasy";

export function setPieceStyle(style) {
  pieceStyle = style || "fantasy";
}

export function pieceMarkup(type, color) {
  if (pieceStyle === "symbols") {
    return `<span class="piece-glyph ${color}">${GLYPH[`${color}${type}`] || ""}</span>`;
  }
  const file = `${color}${FILE[type]}.svg`;
  const tone = pieceStyle === "fantasy" ? "" : ` ${pieceStyle}`;
  return `<img class="piece-svg ${color}${tone}" src="/pieces/fantasy/${file}" alt="" draggable="false" />`;
}
