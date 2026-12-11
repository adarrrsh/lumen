import { franc } from 'franc-min';

/** Split text into overlapping, paragraph-aware chunks. */
export function chunkText(text, { size = 900, overlap = 150 } = {}) {
  const clean = text.replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (!clean) return [];
  const paras = clean.split(/\n\n+/);
  const out = [];
  let cur = '';
  const pushCur = () => {
    if (cur.trim()) out.push(cur.trim());
    cur = cur.length > overlap ? cur.slice(-overlap) : '';
  };
  for (const p of paras) {
    if (p.length > size) {
      // Split very long paragraphs on sentence boundaries.
      const sentences = p.match(/[^.!?।。！？]+[.!?।。！？]*\s*/g) || [p];
      for (const s of sentences) {
        if ((cur + s).length > size) pushCur();
        cur += s.length > size ? s.slice(0, size) : s;
      }
      cur += '\n\n';
    } else {
      if ((cur + p).length > size) pushCur();
      cur += p + '\n\n';
    }
  }
  if (cur.trim().length > overlap || out.length === 0) out.push(cur.trim());
  return out.filter(Boolean);
}

export const LANGUAGES = {
  en: 'English', hi: 'Hindi', es: 'Spanish', fr: 'French', de: 'German', pt: 'Portuguese',
  it: 'Italian', nl: 'Dutch', ru: 'Russian', ar: 'Arabic', zh: 'Chinese', ja: 'Japanese',
  ko: 'Korean', bn: 'Bengali', ta: 'Tamil', te: 'Telugu', mr: 'Marathi', gu: 'Gujarati',
  pa: 'Punjabi', ur: 'Urdu', tr: 'Turkish', id: 'Indonesian', vi: 'Vietnamese', th: 'Thai',
  pl: 'Polish', uk: 'Ukrainian', fa: 'Persian', sw: 'Swahili',
};

const ISO3 = {
  eng: 'en', hin: 'hi', spa: 'es', fra: 'fr', deu: 'de', por: 'pt', ita: 'it', nld: 'nl',
  rus: 'ru', arb: 'ar', cmn: 'zh', jpn: 'ja', kor: 'ko', ben: 'bn', tam: 'ta', tel: 'te',
  mar: 'mr', guj: 'gu', pan: 'pa', urd: 'ur', tur: 'tr', ind: 'id', vie: 'vi', tha: 'th',
  pol: 'pl', ukr: 'uk', pes: 'fa', swh: 'sw',
};

/** Detect language code: script heuristics first (reliable for short text), then franc. */
export function detectLanguage(text) {
  const t = (text || '').trim();
  if (/[ऀ-ॿ]/.test(t)) return /[ळऱ]/.test(t) ? 'mr' : 'hi';
  if (/[ঀ-৿]/.test(t)) return 'bn';
  if (/[஀-௿]/.test(t)) return 'ta';
  if (/[ఀ-౿]/.test(t)) return 'te';
  if (/[઀-૿]/.test(t)) return 'gu';
  if (/[਀-੿]/.test(t)) return 'pa';
  if (/[぀-ヿ]/.test(t)) return 'ja';
  if (/[가-힯]/.test(t)) return 'ko';
  if (/[一-鿿]/.test(t)) return 'zh';
  if (/[฀-๿]/.test(t)) return 'th';
  if (/[؀-ۿ]/.test(t)) {
    if (/[ٹڈڑںے]/.test(t)) return 'ur';
    if (/[پچژگک]/.test(t)) return 'fa';
    return 'ar';
  }
  if (/[Ѐ-ӿ]/.test(t)) return /[їєґі]/i.test(t) ? 'uk' : 'ru';
  if (t.length < 20) return 'en';
  const code = ISO3[franc(t, { minLength: 10 })];
  return code || 'en';
}

const STOP = new Set(
  'the a an and or of to in on for is are was were be been with as at by from that this it its into about your you we they he she i not no but if then so than can could would should will what which who whom how why when where do does did has have had my our their there here also just more most other some such only own same too very'.split(' ')
);

export function tokenize(text) {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter((w) => w.length > 1 && !STOP.has(w));
}

export function topKeywords(text, n = 10) {
  const freq = new Map();
  for (const w of tokenize(text)) if (w.length > 3 && !/^\d+$/.test(w)) freq.set(w, (freq.get(w) || 0) + 1);
  return [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([w]) => w);
}

export function textStats(text) {
  const words = (text.match(/\S+/g) || []).length;
  return {
    characters: text.length,
    words,
    readingMinutes: Math.max(1, Math.round(words / 220)),
    language: detectLanguage(text.slice(0, 2000)),
    keywords: topKeywords(text),
  };
}
