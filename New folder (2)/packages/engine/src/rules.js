import { toWest } from '@terraflow/shared';

// Deterministic Arabic real-estate field extraction.
//
// The engine's AI stage normally asks an LLM to turn a free-text KMZ placemark
// description into structured `ai` fields. That introduces a hard dependency on
// an external provider (Groq) which is fragile: models get deprecated, keys
// expire, rate limits/credits run out. This module provides the SAME output
// schema entirely with hand-written rules, so the common case is parsed
// offline and for free. The AI stage uses it as the primary path and only
// falls back to the provider for low-confidence records.
//
// Output shape (identical to the provider contract):
//   { property_type, status, location, area_m2, price_in_million,
//     price_per_meter, price_note, owner_name, phone, notes,
//     confidence /* 0..1 */, parsed /* boolean */ }
//
// Field conventions mirror @terraflow/shared/price.js and the Groq prompt:
//   - price_in_million : number of "مليون" (1 = 1_000_000 centimes)
//   - price_per_meter  : small (<100) values mean thousands DA/m2, large are literal
//   - phone            : normalized ASCII digits, e.g. 0663723311
//   - status           : 'متوفر' | 'للإيجار'
//   - owner_name/location/notes keep the original Arabic text

const PROPERTY_KEYWORDS = [
  { type: 'محل تجاري', re: /محلات|محل\s*(?:تجارت|تجاري|ميكرو)/ },
  { type: 'كركاس', re: /كركاس|كركاسة|كاركاس/ },
  { type: 'مزرعة', re: /مزرعة|جنان/ },
  { type: 'شقة', re: /شقة|ابارتمو|ابارتمون|ابرتمو|ابارطمون|بارتمو/ },
  { type: 'كراج', re: /كراج|قراج|قاراج/ },
  { type: 'فيلا', re: /فيلا|فيلات/ },
  { type: 'منزل', re: /منزل|دار|منزلين|منازل/ },
  { type: 'محل', re: /محل|محلات/ },
  { type: 'أرض', re: /أرض|ارض(?!ي)|مفرغة/ },
];

// Words that mark a line as descriptive/filler rather than an owner name.
const NON_OWNER_WORDS = new Set([
  'ناحية', 'حي', 'عقد', 'العقد', 'سعر', 'السعر', 'طالب', 'سومي', 'فيني',
  'كركاس', 'دارة', 'كراج', 'غرف', 'غرفة', 'صالون', 'دورة', 'مياه', 'كوزينة',
  'مطبخ', 'حوش', 'لكاف', 'لاتيراس', 'لتيراس', 'سطح', 'تيراس', 'بيوندري',
  'اربتمو', 'ابارتمو', 'ابرتمو', 'متوفر', 'مخطط', 'السيارة', 'يقبل', 'مبادلة',
  'مليون', 'مليار', 'للمتر', 'هكتار', 'م', 'بوتيكي', 'بوتكي', 'مسجل', 'عرفي',
  'كارني', 'الارد', 'فصاد', 'واجهة', 'شارع', 'مفصل', 'فوق', 'تحت', 'ايجار',
  'للكراء', 'للإيجار', 'قابل', 'تفاوض', 'الكراء', 'للبيع', 'للنشر', 'النشر',
  'للتفاوض', 'قابلة', 'المرافق', 'متوفرة', 'مفتاح', 'بلاسيت', 'أخرى', 'اليوم',
  'العام', 'امام', 'منزلين', 'منازل', 'بيت', 'صاحب', 'عطاو', 'عطاه', 'قومت',
  'بيع', 'البيع', 'مباشرة', 'الشونطي', 'توزوز', 'التوزوز', 'بينها', 'معبر',
  'القسمة', 'للقسمة', 'مدبيه', 'مبادلة', 'الاخيرة', 'اطلق', 'غادي', 'خاص',
  'زوج', 'بزاف', 'بكري', 'مادري', 'مزروب', 'ممرق', 'مطلوب', 'سدة', 'ماء',
  'عين', 'فيها', 'عليها', 'بئر', 'نخيل', 'زيتونات', 'اشجار', 'حوامض', 'مشجرة',
  'مكتب', 'العقار', 'للعقار', 'تعديلات', 'قديم', 'شنابر', 'بعض', 'يخصه',
  'الاول', 'الثاني', 'لوحدو', 'ثالث', 'واما', 'اما', 'حالي', 'شاري', 'الشاري',
  'اخر', 'آخر', 'كلام', 'قريب', 'عند', 'ويوجد', 'توجد', 'واش', 'هاد', 'هاذ',
  'هده', 'هذي', 'وعدة', 'كتير', 'معاه', 'عندي', 'عندنا', 'يكفي', 'طريق',
  'القبلة', 'فوق', 'ام', 'و', 'او', 'ب', 'على',
  // document/notarial vocabulary (never an owner name)
  'كتابة', 'كتابه', 'المحضرة', 'محضرة', 'المحضر', 'محضر', 'العدل', 'عدل',
  'شهادة', 'شهادات', 'وكالة', 'وكالات', 'تفويض', 'التفويض', 'تجزئة', 'قسيمة',
  'رخصة', 'الرخصة', 'مخطط', 'المخطط', 'تكملة', 'تكمل', 'استمارة', 'ملاحفل',
]);

// A snippet is a plausible owner name if it is 1-7 Arabic words with no
// digits/latin, and contains no feature/price/contract vocabulary.
const isPlausibleOwner = (s) => {
  s = (s || '').trim();
  if (!s || s.length > 55) return false;
  if (!/[\u0600-\u06FF]/.test(s)) return false;
  if (/[A-Za-z]/.test(s)) return false;
  if (/\d/.test(s)) return false;
  if (/[+\u066B\u066C]/.test(s)) return false;
  const words = s.split(/\s+/).filter(Boolean);
  if (words.length < 1 || words.length > 7) return false;
  if (words.some((w) => NON_OWNER_WORDS.has(w))) return false;
  if (
    /(كراج|قراج|ابارتمو|بارتمو|ابرتمو|غرفة?|صالون|دورة|مياه|كوزينة|مطبخ|حوش|لكاف|لتيراس|تيراس|بيوندري|مليون|مليار|للمتر|هكتار|الف|فصاد|واجهة|شارع|مفصل|عقد|سعر|السعر|طالب|متوفر|بيوندري|اكاف|فيني|سومي|فيه|زيتون|نخيل|اشجار|بئر|ماء|عين|حصة|بيوندري)/.test(s)
  ) {
    return false;
  }
  return true;
};

// Leading glue like "كركاس 156م توزوز التعويض", trailing separators, and any
// trailing phone are stripped from a line.
const stripJunk = (s) =>
  s
    .replace(/^[^\u0600-\u06FF]+/, '')
    .replace(/\s*[/،,ـ-]*\s*0?[5679][\s.\-،,]*\d{2}[\s.\-،,]*\d{2}[\s.\-،,]*\d{2}[\s.\-،,]*\d{2}.*$/, '')
    .replace(/[\s/،,ـ-]+$/g, '')
    .trim();

export function extractPhone(text) {
  if (!text) return null;
  const normalized = toWest(text);
  // Find 0[5679] followed by 8 digits, allowing dots/spaces/dashes (Libyan
  // phone style: 06.63.72.33.11, 05 49 00 54 42, 06980.66.801).
  const re = /(?:^|[^0-9])(0[5679])[\s.\-،,-]*(\d{2})[\s.\-،,]*(\d{2})[\s.\-،,]*(\d{2})[\s.\-،,]*(\d{2})/g;
  const found = [];
  let m;
  while ((m = re.exec(normalized))) {
    const digits = m.slice(1).join('');
    if (/^\d{10}$/.test(digits)) found.push(digits);
  }
  return found.length ? found[0] : null;
}

export function extractStatus(text) {
  if (!text) return 'متوفر';
  if (/للإيجار|للايجار|للكراء|للكرماء|للكرام|كراء|إيجار|ايجار/.test(text)) return 'للإيجار';
  return 'متوفر';
}

// The advertised property's primary type is the one mentioned FIRST in the
// text (e.g. "كراج + ابرتمو" is a كراج, "منزل كركاس" is a منزل). When multiple
// keywords sit at the same spot, the longer/more specific one wins (محل تجاري
// over محل).
export function extractPropertyType(text) {
  if (!text) return null;
  let best = null;
  for (const { type, re } of PROPERTY_KEYWORDS) {
    const m = re.exec(text);
    if (!m) continue;
    if (
      !best ||
      m.index < best.index ||
      (m.index === best.index && m[0].length > best.matchLen)
    ) {
      best = { type, index: m.index, matchLen: m[0].length };
    }
  }
  if (best) return best.type;
  // Fallback: strong land indicators, as long as no building vocabulary is
  // present (فصاد/للقسمة/هكتار without لكاف، غرف، طابق... => أرض).
  if (
    /(لافصاد|فصاد|قابل\s*(?:ة)?\s*للقسمة|هكتار)/.test(text) &&
    !/(لكاف|وسط الدار|طابق|لتيراس|لاتيراس|تيراس|غرف|حوش|مطبخ|كوزينة|فيني|سومي|السيارة|ابارتمو|ابرتمو)/.test(text)
  ) {
    return 'أرض';
  }
  return null;
}

// Pulls the neighborhood from "ناحية X", "حي X", or a known place name.
// `owner` (optional) lets the fallback reject a line that is actually the
// owner's name (e.g. a bare "عجرود محمد" at the bottom of the description).
export function extractLocation(text, owner = null) {
  if (!text) return null;
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);

  const naha = text.match(/(?:ناحية|ناحيت|نحية|حي)\s+([^\n,،]+)/);
  if (naha) {
    let loc = naha[1].trim();
    loc = loc.replace(/\s+(عقد|سعر|طالب|السومة|3|2|1)\s*.*$/i, '').trim();
    loc = loc.replace(/\s+(?:تبعد|يبعد|قرب|قريب)(?![\u0600-\u06FF]).*$/i, '').trim();
    loc = loc.replace(/\s+(?:مشجر|محوط)(?![\u0600-\u06FF]).*$/i, '').trim();
    loc = loc.replace(/^[^A-Za-z\u0600-\u06FF]+/, '').trim();
    if (loc && /[\u0600-\u06FF]/.test(loc)) return loc;
  }

  // Fallback: a short Arabic line that looks like a place name (no digits,
  // not a keyword/measure line).
  for (const line of lines) {
    if (!line || line.length > 30) continue;
    if (/\d/.test(line)) continue;
    if (!/[\u0600-\u06FF]/.test(line)) continue;
    if (/^(عقد|العقد|عقود|كتابة|كتابه|التفويض|المحضرة|سعر|طالب|خلاص|مع|اقبل|يقبل)/.test(line)) continue;
    if (/(مليون|مليار|للمتر|هكتار|الف)/.test(line)) continue;
    if (/(?:كراج|قراج|ابارتمو|ابرتمو|منزل|ارض|محل|كركاس)(?![\u0600-\u06FF])/.test(line)) continue;
    if (owner && line === owner) continue;
    return line;
  }
  return null;
}

// Returns { priceNote, priceInMillion, pricePerMeter } or null.
export function extractPrice(text) {
  if (!text) return null;
  const normalized = text.replace(/\n/g, ' ');
  const result = { priceNote: null, priceInMillion: null, pricePerMeter: null };
  let found = false;

  // Range like "السومة بين 35000 الى 40000 للمترا" / "X الى Y للمتر"
  const rangeMeter = normalized.match(/(\d+(?:\.\d+)?)\s*(?:الى|إلى|ال)\s*(\d+(?:\.\d+)?)\s*للمتر/);
  if (rangeMeter) {
    result.pricePerMeter = parseFloat(toWest(rangeMeter[2]));
    result.priceNote = rangeMeter[0].trim();
    found = true;
  } else {
    const perMeter = normalized.match(/(\d+(?:\.\d+)?)\s*للمترا?/);
    if (perMeter) {
      result.pricePerMeter = parseFloat(toWest(perMeter[1]));
      result.priceNote = perMeter[0].trim();
      found = true;
    }
  }

  // Billion: "X مليار" -> X * 1000 million (handles "X ملاير و Y مليون")
  const billion = normalized.match(/(\d+(?:\.\d+)?)\s*(?:مليار|ملاير|ميليار)/);
  if (billion) {
    let value = parseFloat(toWest(billion[1])) * 1000;
    const after = normalized.slice(billion.index + billion[0].length);
    const plusM = after.match(/^\s*و\s*(\d+(?:\.\d+)?)\s*مليون/);
    if (plusM) value += parseFloat(toWest(plusM[1]));
    result.priceInMillion = value;
    if (!result.priceNote) result.priceNote = (billion[0] + ' ' + (plusM ? plusM[0] : '')).trim();
    found = true;
  }

  // Million: "X مليون" / "X ملاين" / "X م" (before قابل/،/end)
  if (!billion) {
    const million = normalized.match(/(\d+(?:\.\d+)?)\s*(?:مليون|ملاين|مليو)/);
    if (!million) {
      let m;
      const re = /(\d+)\s*م(?=\s*(?:قابل|،|$|\n|مليون))/g;
      while ((m = re.exec(normalized))) {
        // skip if the number is tiny or followed by a per-meter unit
        const v = parseFloat(toWest(m[1]));
        if (v >= 10 && !/متر/.test(normalized.slice(m.index, m.index + 20))) {
          result.priceInMillion = v;
          result.priceNote = m[0];
          found = true;
          break;
        }
      }
    } else {
      const value = parseFloat(toWest(million[1]));
      result.priceInMillion = value;
      if (!result.priceNote) result.priceNote = million[0].trim();
      found = true;
    }
  }

  return found ? result : null;
}

// Extracts area (m2) from the description, distinct from per-meter price.
export function extractArea(text, nameArea) {
  if (!text && nameArea != null) return nameArea;
  if (!text) return null;

  const meter = text.match(/(\d+(?:\.\d+)?)\s*م(?:²|2|تر)?(?![ا-ي]|\d)/);
  if (meter) {
    const v = parseFloat(toWest(meter[1]));
    if (v > 0 && v < 20000) return Math.round(v);
  }
  if (nameArea != null) return nameArea;
  return null;
}

// Extract the owner's name. Heuristics, strongest first:
//   0. "صاحب المنزل/الأرض X" explicit owner
//   1. line starting with "مع X" (X is almost always a person)
//   2. line immediately before a phone number
//   3. line with the phone number on the SAME line ("كبش صالح / 05.49.00.54.42")
//   4. line immediately before a contract/price trigger line
//   5. the last short Arabic line that isn't a feature/keyword line
export function extractOwner(text) {
  if (!text) return null;
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);

  const looksPhone = (s) => /^0?[5679][\s.\-،,]*\d{2}[\s.\-،,]*\d{2}[\s.\-،,]*\d{2}[\s.\-،,]*\d{2}/.test(toWest(s || ''));
  const hasPhone = (s) => /0?[5679][\s.\-،,]*\d{2}[\s.\-،,]*\d{2}[\s.\-،,]*\d{2}[\s.\-،,]*\d{2}/.test(toWest(s || ''));
  const isTrigger = (s) => /^(?:لا?)?(?:عقد|سعر|السعر|طالب|السومة|متوفر|مفتاح|خلاص|يبيع|عطاو|آخر|اخر|قابل|النشر|يقبل)/.test(s || '');

  // Heuristic 0: "صاحب المنزل X" / "صاحب الارض X"
  const saheb = text.match(/صاحب\s+(?:المنزل|الارض|الأرض)\s+([^\n0-9]+)/);
  if (saheb) {
    const cand = stripJunk(saheb[1]);
    if (isPlausibleOwner(cand)) return cand;
  }

  // Heuristic 0b: a name glued to a line tail: "...سيارةحواش عبدالرحمان" or
  // "...التعويض بابكر حسين"
  for (const line of lines) {
    const g = line.match(/(?:التعويض|سيارة)\s*([^\d]+)$/);
    if (!g) continue;
    if (line.indexOf('السيارة') !== -1) continue; // "السيارة تصل امام المنزل"
    const cand = stripJunk(g[1]);
    if (isPlausibleOwner(cand)) return cand;
  }

  // Heuristic 1: "مع X"
  for (const line of lines) {
    if (line.indexOf('مع ') !== 0) continue;
    const rest = line.slice(2).trim();
    if (isPlausibleOwner(rest)) return rest;
  }

  // Heuristic 2: line immediately before a phone number
  for (let i = 0; i < lines.length; i++) {
    if (!looksPhone(lines[i + 1] || '')) continue;
    if (isPlausibleOwner(lines[i])) return lines[i];
  }

  // Heuristic 3: phone on the same line, name in front
  for (const line of lines) {
    if (!hasPhone(line)) continue;
    const cand = stripJunk(line);
    if (isPlausibleOwner(cand)) return cand;
  }

  // Heuristic 4: line immediately before a trigger line
  for (let i = 0; i < lines.length - 1; i++) {
    if (!isTrigger(lines[i + 1] || '')) continue;
    if (isPlausibleOwner(lines[i])) return lines[i];
  }

  // Heuristic 5: last plausible short Arabic line
  for (let i = lines.length - 1; i >= 0; i--) {
    if (isPlausibleOwner(lines[i])) return lines[i];
  }

  return null;
}

// Compute confidence (0..1): how completely the record was resolved. If a price
// was found AND type+owner+area are present, we're very confident; a bare name
// with no price is low confidence (likely needs the LLM).
function confidenceOf(ai) {
  let score = 0;
  const hasPrice = ai.price_in_million != null || ai.price_per_meter != null;
  if (ai.property_type) score += 1;
  if (ai.location) score += 1;
  if (ai.owner_name) score += 1;
  if (ai.area_m2 != null) score += 1;
  if (hasPrice) score += 2;
  if (ai.phone) score += 1;
  return score / 7;
}

// Extracts all fields from a placemark entry { name, description, areaM2 }.
export function extractFromRules(entry = {}) {
  const name = entry.name || '';
  const text = entry.description || '';
  const nameArea = entry.areaM2 != null ? entry.areaM2 : null;

  const price = extractPrice(text);
  const owner_name = extractOwner(text);
  const ai = {
    property_type: extractPropertyType(name + ' ' + text),
    status: extractStatus(text),
    location: extractLocation(text, owner_name),
    area_m2: extractArea(text, nameArea),
    price_in_million: price ? price.priceInMillion : null,
    price_per_meter: price ? price.pricePerMeter : null,
    price_note: price ? price.priceNote : null,
    owner_name,
    phone: extractPhone(text),
    notes: buildNotes(text, price),
  };
  const confidence = confidenceOf(ai);
  return { ...ai, confidence, parsed: true };
}

// Notes = the raw description minus the price phrase, trimmed to a reasonable
// length and Arabic-only (drops stray ascii like trailing "GPT").
function buildNotes(text, price) {
  if (!text) return null;
  let notes = text.replace(/\n/g, ' ').replace(/\s+/g, ' ').trim();
  if (price?.priceNote) notes = notes.replace(price.priceNote, ' ').replace(/\s+/g, ' ').trim();
  notes = notes.replace(/\s*GPT\s*$/i, '').replace(/\s+/g, ' ').trim();
  return notes || null;
}

// Convenience: confidence threshold for skipping the LLM entirely.
export const RULES_CONFIDENCE_THRESHOLD = 0.55;
