import * as linguist from "linguist-languages";

// GitHub's own language colours, looked up by name or alias, case-insensitively.
const LANGUAGE_COLORS = new Map<string, string>();
for (const lang of Object.values(linguist) as { name: string; color?: string; aliases?: string[] }[]) {
  if (!lang.color) continue;
  LANGUAGE_COLORS.set(lang.name.toLowerCase(), lang.color);
  for (const alias of lang.aliases ?? []) LANGUAGE_COLORS.set(alias.toLowerCase(), lang.color);
}

// WakaTime names a few languages differently from Linguist.
const WAKATIME_NAMES: Record<string, string> = {
  "vue.js": "vue",
  bash: "shell",
  "jsx": "javascript",
  "tsx": "typescript",
  "docker": "dockerfile",
};

function parse(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mix(hex: string, toward: string, amount: number): string {
  const a = parse(hex);
  const b = parse(toward);
  return `#${a
    .map((c, i) => Math.round(c + (b[i]! - c) * amount).toString(16).padStart(2, "0"))
    .join("")}`;
}

function luminance(hex: string): number {
  const [r, g, b] = parse(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * The language's GitHub colour, nudged so it stays visible on the card's background:
 * near-black colours are lifted on dark, near-white ones are deepened on light.
 */
export function languageColor(name: string, theme: "light" | "dark", fallback: string): string {
  const key = name.toLowerCase();
  const color = LANGUAGE_COLORS.get(WAKATIME_NAMES[key] ?? key);
  if (!color) return fallback;
  const lum = luminance(color);
  if (theme === "dark" && lum < 0.06) return mix(color, "#ffffff", 0.45);
  if (theme === "light" && lum > 0.75) return mix(color, "#000000", 0.2);
  return color;
}
