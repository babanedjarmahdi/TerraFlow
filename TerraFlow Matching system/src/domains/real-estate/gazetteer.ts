import { norm } from "./text.ts";

/* canonical -> alias patterns (normalized). Ported verbatim from legacy engine. */
export const PLACES: Record<string, string[]> = {
  "صالوحة": ["صالوحة"],
  "شعبة بكة": ["شعبه بکه", "شعبة بكة", "شعبه بكة", "شعبة بكه"],
  "عبازة": ["عبازة", "عبازه"],
  "لازون": ["لازون", "لزون", "لازون عبازة"],
  "التوزوز": ["التوزوز", "توزوز", "التونزوز", "تونزوز", "التزوز"],
  "أوجرينت": ["اوجرينت", "اوجرينت"],
  "بوشمجان": ["بوشمجان", "بوشكجان"],
  "اتجامن": ["اتجامن", "اجامن"],
  "الشواهين": ["الشواهين", "شواهين"],
  "عوقبة": ["عوقبة", "عقبة"],
  "عطروش": ["عطروش"],
  "قاردباش": ["قاردباش", "غاردباش"],
  "اغوزة": ["اغوزة", "غوزة"],
  "بابانشاشة": ["بابانشاشة", "باب انشاشة"],
  "الأحباس": ["احباس", "الاحباس"],
  "بابسعد": ["بابسعد", "باب سعد"],
  "بين جبلين": ["بن جبلين", "بين جبلين", "بينجبلين"],
  "توغريفت": ["توغريفت", "توغريفت التوزوز"],
  "لشبور": ["لشبور"],
  "بايزي": ["بايزي"],
  "اخلخال": ["اخلخال", "اخلال"],
  "الغفران": ["الغفران", "غفران"],
  "أت نوح": ["ات نوح", "اتنوح"],
  "كركورة": ["كركورة", "كركاسه"],
  "معراض": ["معراض"],
  "الحمرية": ["الحمرية", "حمرية"],
  "أغرم": ["اغرم"],
  "بلغنم": ["بلغنم"],
  "إيولاولن": ["ايولاولن"],
  "توريرت": ["توريرت"],
  "الواد": ["الواد", "مطله علي الواد", "فوق الواد"],
  "وسط المدينة": ["وسط المدينة", "المدينة", "هنا"],
};

export function findPlaces(text: string, excluded: Set<string> = new Set()): Set<string> {
  const t = " " + norm(text) + " ";
  const found = new Set<string>();
  for (const [canon, aliases] of Object.entries(PLACES)) {
    if (excluded.has(canon)) continue;
    if (aliases.some((a) => t.includes(" " + norm(a)) || t.includes(norm(a)))) found.add(canon);
  }
  return found;
}

export function findExcluded(text: string): Set<string> {
  const ex = new Set<string>();
  const m = norm(text).match(/ماعد[يى]\s+(.*)/);
  if (!m) return ex;
  for (const [canon, aliases] of Object.entries(PLACES)) {
    if (aliases.some((a) => m[1].includes(norm(a)))) ex.add(canon);
  }
  return ex;
}
