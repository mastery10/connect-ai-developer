// The terminal banner: CONNECT AI LAB in block letters, black x gold (the brand gold #D6892A rising to #F2B45A and a pale
// gold, no rainbow; same as the other CONNECT AI LAB kits), then who made it. No color (NO_COLOR, or not a terminal): one plain line.
const FONT = {
  C: [' ██████╗', '██╔════╝', '██║     ', '██║     ', '╚██████╗', ' ╚═════╝'],
  O: [' ██████╗ ', '██╔═══██╗', '██║   ██║', '██║   ██║', '╚██████╔╝', ' ╚═════╝ '],
  N: ['███╗   ██╗', '████╗  ██║', '██╔██╗ ██║', '██║╚██╗██║', '██║ ╚████║', '╚═╝  ╚═══╝'],
  E: ['███████╗', '██╔════╝', '█████╗  ', '██╔══╝  ', '███████╗', '╚══════╝'],
  T: ['████████╗', '╚══██╔══╝', '   ██║   ', '   ██║   ', '   ██║   ', '   ╚═╝   '],
  A: [' █████╗ ', '██╔══██╗', '███████║', '██╔══██║', '██║  ██║', '╚═╝  ╚═╝'],
  I: ['██╗', '██║', '██║', '██║', '██║', '╚═╝'],
  L: ['██╗     ', '██║     ', '██║     ', '██║     ', '███████╗', '╚══════╝'],
  B: ['██████╗ ', '██╔══██╗', '██████╔╝', '██╔══██╗', '██████╔╝', '╚═════╝ '],
  ' ': ['  ', '  ', '  ', '  ', '  ', '  '],
};
const STOPS = [[214, 137, 42], [228, 160, 72], [242, 180, 90], [246, 210, 152], [238, 230, 216]];

export const colorOn = () => !process.env.NO_COLOR && (!!process.env.FORCE_COLOR || !!process.stdout.isTTY);
const rgb = ([r, g, b], t) => colorOn() ? `\x1b[38;2;${r};${g};${b}m${t}\x1b[0m` : t;
const bold = (t) => colorOn() ? `\x1b[1m${t}\x1b[0m` : t;
const dim = (t) => colorOn() ? `\x1b[2m${t}\x1b[0m` : t;
function at(x) {
  const p = Math.max(0, Math.min(1, x)) * (STOPS.length - 1), i = Math.min(Math.floor(p), STOPS.length - 2), f = p - i;
  return STOPS[i].map((v, k) => Math.round(v + (STOPS[i + 1][k] - v) * f));
}
function block(word) {
  const rows = Array.from({length: 6}, (_, r) => [...word].map((ch) => (FONT[ch] || FONT[' '])[r]).join(''));
  const w = Math.max(...rows.map((r) => [...r].length));
  return rows.map((row) => [...row].map((ch, x) => (ch === ' ' ? ' ' : rgb(at(x / w), ch))).join(''));
}
export const gold = (t) => rgb(STOPS[0], t);
export const dimmed = dim;
export const tint = (i, n, t) => rgb(at(n > 1 ? i / (n - 1) : 0), t);

export function banner(cols = process.stdout.columns || +process.env.COLUMNS || 80) {
  // a log file or an agent reading the output gets one line, not 12 rows of block letters
  if (!colorOn()) return '\n  CONNECT AI LAB   by AI Mentor Jay   ·   AI education for everyone   ·   모두를 위한 AI 교육\n';
  const lines = [''];
  const wide = cols >= 108;
  for (const word of wide ? ['CONNECT AI LAB'] : ['CONNECT', 'AI LAB']) for (const r of block(word)) lines.push('  ' + r);
  lines.push('');
  lines.push('  ' + bold('by AI Mentor Jay') + dim('   ·   ') + rgb(STOPS[2], 'AI education for everyone') + dim('   ·   모두를 위한 AI 교육'));
  lines.push('');
  return lines.join('\n');
}

// on-screen width: no color codes, Korean / CJK and full-width signs count 2
export const strip = (s) => String(s).replace(/\x1b\[[0-9;]*m/g, '');
export function width(s) {
  let w = 0;
  for (const ch of strip(s)) { const c = ch.codePointAt(0); w += (c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe4f) || (c >= 0xff00 && c <= 0xff60) || (c >= 0xffe0 && c <= 0xffe6) ? 2 : 1; }
  return w;
}
// cut plain text into lines that fit `w` columns (breaks at spaces when it can)
export function wrap(text, w) {
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(/(?<= )/)) {
      if (width(line + word) <= w) { line += word; continue; }
      if (line.trim()) out.push(line.trimEnd());
      line = word;
      while (width(line) > w) { let cut = ''; for (const ch of line) { if (width(cut + ch) > w) break; cut += ch; } out.push(cut); line = line.slice(cut.length); }
    }
    out.push(line.trimEnd());
  }
  return out;
}
export const white = (t) => (colorOn() ? `\x1b[1;38;2;245;242;235m${t}\x1b[0m` : t);
export const soft = (t) => rgb([242, 180, 90], t);
export const red = (t) => rgb([255, 112, 102], t);
export const cols = () => Math.max(60, Math.min(process.stdout.columns || +process.env.COLUMNS || 100, 120));
// a paragraph under a label: first line after `first`, the rest indented by `indent` columns, all inside the terminal
export const para = (first, text, indent, paint = (x) => x) => wrap(text, cols() - indent - 2).map((l, i) => (i ? ' '.repeat(indent) : first) + paint(l)).join('\n');
