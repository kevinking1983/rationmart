// Turbopack loader (next.config.ts, only with CONSOLE_EXTENSION): adds the built-in Console extension's
// folder to Tailwind's sources, so the classes only the extension uses get their CSS in the Console's
// one stylesheet. It runs before @tailwindcss/turbopack, on the CSS that imports Tailwind.
// Options: { folder }, relative to the code root (three levels above this file).
import path from "node:path";
import { fileURLToPath } from "node:url";

const codeRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

export default function extensionCssSource(source) {
  const { folder } = this.getOptions();
  if (!folder || !/@import\s+["']tailwindcss["']/.test(source)) return source;
  const rel = path.relative(path.dirname(this.resourcePath), path.resolve(codeRoot, folder)).split(path.sep).join("/");
  return `${source}\n@source ${JSON.stringify(rel)};\n`;
}
