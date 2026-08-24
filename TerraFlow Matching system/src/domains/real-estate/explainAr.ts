/* Explanation renderer: derives human-readable Arabic lines from ACTUAL scoring signals
 * (model factor contributions when a model is active, plus deterministic heuristic tags).
 * Never invents reasons post-hoc — every line maps to a real component contribution. */
import type { ExplanationRenderer } from "../../contracts.ts";

const OK_RE = /✓|ضمن|مطابق|قريب من الطريق/;
const WARN_RE = /قريبة من المطلوب|أقل قليلاً|أعلى بنسبة|نوع قريب|بدون تحديد|قريب من المدينة/;
const BAD_RE = /نوع مختلف|مستبعد|يتجاوز|أعلى من الميزانية/;

export function tagLinesAr(tags: string[] | undefined): string[] {
  if (!tags) return [];
  return tags.map((tag) => {
    if (BAD_RE.test(tag)) return `- ${tag}`;
    if (WARN_RE.test(tag)) return `~ ${tag}`;
    if (OK_RE.test(tag)) return `+ ${tag}`;
    return `• ${tag}`;
  });
}

export const renderExplanationAr: ExplanationRenderer = ({ factors, breakdown }) => {
  const lines: string[] = [];
  const components: [string, number][] = [
    ["الموقع", breakdown.loc],
    ["المساحة", breakdown.area],
    ["النوع", breakdown.type],
    ["السعر", breakdown.price],
  ];
  for (const [name, v] of components.sort((a, b) => b[1] - a[1])) {
    lines.push(`${v >= 0.8 ? "+" : v >= 0.5 ? "~" : "-"} ${name}: ${Math.round(v * 100)}%`);
  }
  if (factors && factors.length) {
    lines.push("مساهمة النموذج:");
    for (const f of factors.slice(0, 3)) {
      lines.push(`${f.contribution >= 0 ? "+" : "-"} ${f.feature} (${f.contribution >= 0 ? "" : ""}${f.contribution.toFixed(3)})`);
    }
  }
  return lines;
};
