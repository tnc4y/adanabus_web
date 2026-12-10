// A colour per line. Kentkart sends no route colours for Adana, so each line gets a stable
// one from a palette that keeps white text readable on light and dark maps.

const PALETTE = [
  '#0A6CFF', // blue
  '#E5484D', // red
  '#13A35B', // green
  '#E8710A', // orange
  '#8E4EC6', // purple
  '#0B97A6', // teal
  '#D6409F', // pink
  '#3E63DD', // indigo
  '#B5740B', // amber
  '#0E9F8A', // jade
  '#6E56CF', // violet
  '#C23A5B', // crimson
]

export function routeColor(code: string): string {
  let h = 0
  for (const ch of code) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return PALETTE[h % PALETTE.length]
}
