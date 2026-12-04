import { CATEGORIES, CATEGORY_KEYS, type Category, type Place } from "./domain.ts";

/** Search over one city's places. Pure; scored by scripts/search-score.mjs against the benchmark query set. */

const COMBINING = /[̀-ͯ]/g;
export const fold = (s: string | null | undefined): string =>
  (s ?? "").normalize("NFKC").toLowerCase().normalize("NFKD").replace(COMBINING, "").normalize("NFC");
/** Traditional to simplified for common characters, so 东方明珠 finds 東方明珠. Applied to both sides,
 *  so Japanese kanji that share a traditional form still match themselves. */
const TRAD = "東廣電視場匯門園館華國龍壽廟橋樓紀會廳書藝術歷寧樂長雲萬豐關興農鳳劉產亞來灣濱際運動車區縣鎮蘇陳張楊寶觀閣戰軍禪慶齡傳畫創聖納劇號灘黃舊屬噸圖濟經業開發鐘氣體歲線鐵廠師學島漢臺齊嚴獅熱鬧劍獸魚鳥馬龜貓蘭莊層礦煙頭隊歡愛時間現實驗員塢處總統紅綠藍銀錢陽陰澤濤聯誌記識讀詩話語說談謝豬貝買賣貨質趙軌輪辦遊過達遠選還邊郵醫釋針鋼錄鏡閘陸隱雙雜雞離難響頂順領風飛飯養驛髮鬥麗麥齋";
const SIMP = "东广电视场汇门园馆华国龙寿庙桥楼纪会厅书艺术历宁乐长云万丰关兴农凤刘产亚来湾滨际运动车区县镇苏陈张杨宝观阁战军禅庆龄传画创圣纳剧号滩黄旧属吨图济经业开发钟气体岁线铁厂师学岛汉台齐严狮热闹剑兽鱼鸟马龟猫兰庄层矿烟头队欢爱时间现实验员坞处总统红绿蓝银钱阳阴泽涛联志记识读诗话语说谈谢猪贝买卖货质赵轨轮办游过达远选还边邮医释针钢录镜闸陆隐双杂鸡离难响顶顺领风飞饭养驿发斗丽麦斋";
const HAN = new Map([...TRAD].map((c, i) => [c, [...SIMP][i]!]));
const hanFold = (s: string): string => (/[\u3400-\u9fff]/.test(s) ? [...s].map((c) => HAN.get(c) ?? c).join("") : s);
const tokens = (s: string | null | undefined): string[] => hanFold(fold(s)).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const STOP = new Set(["the", "of", "and", "de", "la", "le", "du", "des"]);

/** Generic words a traveller types in English for a name written in romanized Japanese or Chinese. */
const SYN: Record<string, readonly string[]> = {
  shrine: ["jinja", "jingu", "taisha", "gu", "myojin", "tenmangu", "hachimangu"],
  temple: ["ji", "dera", "tera", "in", "si", "miao", "an"],
  garden: ["teien", "en", "yuan", "gardens"],
  gardens: ["teien", "en", "yuan", "garden"],
  park: ["koen", "gongyuan", "park"],
  mount: ["san", "yama", "shan"],
  mountain: ["san", "yama", "shan"],
  mt: ["san", "yama", "shan", "mount"],
  street: ["dori", "lu", "jie", "road"],
  road: ["dori", "lu", "street"],
  river: ["gawa", "kawa", "jiang", "he"],
  bridge: ["bashi", "hashi", "qiao"],
  museum: ["bijutsukan", "hakubutsukan", "bowuguan", "museum"],
  market: ["ichiba", "shichang"],
  castle: ["jo"],
  tower: ["to", "ta"],
  valley: ["ravine"],
  ravine: ["valley"],
  cathedral: ["church", "basilica"],
  church: ["cathedral", "chapel", "basilica"],
};
const NAME_WORD = new Map<string, string[]>();
for (const [en, words] of Object.entries(SYN)) for (const w of words) NAME_WORD.set(w, [...(NAME_WORD.get(w) ?? []), en]);

/** Words that say what kind of place it is rather than which one. A query may add one the name lacks
 * ("Kaminarimon gate", "Ueno-kōen" for Ueno Park); it then counts only if the name has it in some language. */
const GENERIC = new Set([
  ...Object.keys(SYN), ...[...NAME_WORD.keys()].filter((w) => w.length >= 4),
  "gate", "mon", "statue", "building", "area", "island", "town", "district", "hall", "observatory", "station", "shotengai",
]);
const SYN_KEYS = Object.keys(SYN);
/** The word still being typed ("nezu sh") may be the start of an English generic word ("shrine" for jinja). */
const synPrefixMatch = (t: string, toks: readonly string[]): boolean => SYN_KEYS.some((k) => k.length > t.length && k.startsWith(t) && SYN[k]!.some((s) => toks.includes(s)));

const tokenMatch = (q: string, w: string): boolean => w.startsWith(q) || (q.length > 3 && q.endsWith("s") && w.startsWith(q.slice(0, -1)));

function editWithin1(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, e = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++e > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return e + (a.length - i) + (b.length - j) <= 1;
}

/** Can the compact query ("sensoji", "yugarden") be read as prefixes of the name's words in order,
 *  skipping words? Returns the share of words used, or 0. */
function compactCover(q: string, toks: readonly string[]): number {
  const memo = new Map<number, number>();
  const go = (qi: number, ti: number): number => {
    if (qi === q.length) return 0;
    if (ti === toks.length) return -Infinity;
    const key = qi * 64 + ti;
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    let best = go(qi, ti + 1);
    const w = toks[ti]!;
    for (let k = Math.min(w.length, q.length - qi); k >= 1; k--) {
      if (q.startsWith(w.slice(0, k), qi) && (k >= 2 || k === w.length || qi + k === q.length)) best = Math.max(best, 1 + go(qi + k, ti + 1));
    }
    if (q.startsWith(w + "s", qi)) best = Math.max(best, 1 + go(qi + w.length + 1, ti + 1));
    for (const en of NAME_WORD.get(w) ?? []) if (q.startsWith(en, qi)) best = Math.max(best, 1 + go(qi + en.length, ti + 1));
    memo.set(key, best);
    return best;
  };
  const used = go(0, 0);
  return used > 0 ? used / toks.length : 0;
}

type Field = { readonly toks: readonly string[]; readonly flat: string };
type Entry = { readonly p: Place; readonly fields: readonly Field[] };
export type SearchIndex = { readonly optional: ReadonlySet<string>; readonly entries: readonly Entry[]; readonly mustSee: readonly Place[] };

/** `cityWords` are words a query may carry without meaning anything ("tokyo skytree"). */
export function buildIndex(places: readonly Place[], cityWords: readonly string[] = []): SearchIndex {
  return {
    optional: new Set(cityWords.flatMap(tokens)),
    entries: places.map((p) => ({
      p,
      fields: [p.name, p.local, ...(p.aka ?? [])].filter((n): n is string => !!n).map((n) => {
        const toks = tokens(n);
        return { toks, flat: toks.join("") };
      }),
    })),
    mustSee: places.filter((p) => p.tier === "icon"),
  };
}

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

/** 玉佛寺 for 玉佛禅寺: a short form that drops a character or two of the full name. */
function isSubsequence(q: string, s: string): boolean {
  let i = 0;
  for (const c of s) if (c === q[i]) i++;
  return i === q.length;
}

function scoreField(f: Field, qt: readonly string[], qflat: string, optional: ReadonlySet<string>): number {
  if (f.flat === qflat) return 100;
  if (f.flat.startsWith(qflat)) return 85 + 10 * (qflat.length / f.flat.length);
  if (CJK.test(qflat)) {
    if (f.flat.includes(qflat)) return 70 + 20 * (qflat.length / f.flat.length);
    if (f.flat.length >= 2 && qflat.includes(f.flat)) return 55 + 20 * (f.flat.length / qflat.length);
    if (qflat.length >= 3 && f.flat[0] === qflat[0] && f.flat.length - qflat.length <= 2 && isSubsequence(qflat, f.flat)) return 50 + 20 * (qflat.length / f.flat.length);
    return 0;
  }
  const qs = qt.filter((t) => !STOP.has(t));
  let hit = 0, fuzzy = 0, need = 0, bonus = 0;
  const last = qs[qs.length - 1];
  const specific = qs.some((t) => !GENERIC.has(t) && !optional.has(t));
  for (const t of qs) {
    const exact = f.toks.some((w) => tokenMatch(t, w)) || (SYN[t] ?? []).some((s) => f.toks.includes(s))
      || (NAME_WORD.get(t) ?? []).some((en) => f.toks.includes(en)) || (t === last && t.length >= 2 && synPrefixMatch(t, f.toks));
    if (optional.has(t) || (specific && GENERIC.has(t) && !exact)) {
      if (exact) bonus += 3;
      continue;
    }
    need++;
    if (exact) hit++;
    else if (t.length >= 4 && f.toks.some((w) => editWithin1(t, w.slice(0, t.length)) || editWithin1(t, w))) fuzzy++;
  }
  if (need === 0) return bonus ? 30 + bonus : 0;
  let s = 0;
  const cover = Math.min(1, (hit + 0.7 * fuzzy) / need);
  if (hit + fuzzy > 0 && hit + fuzzy >= Math.ceil(need * 0.6)) s = 40 + 40 * cover + bonus + (f.toks[0] && qs[0] && tokenMatch(qs[0], f.toks[0]) ? 5 : 0);
  if (qflat.length >= 4) {
    for (const q of [qflat, ...[...optional].filter((o) => qflat.startsWith(o) && qflat.length - o.length >= 4).map((o) => qflat.slice(o.length))]) {
      const c = compactCover(q, f.toks);
      if (c > 0) s = Math.max(s, 55 + 30 * c);
    }
  }
  if (qflat.length >= 6 && (editWithin1(qflat, f.flat) || editWithin1(qflat, f.flat.slice(0, qflat.length)) || editWithin1(qflat, f.flat.slice(0, qflat.length + 1)))) s = Math.max(s, 72);
  if (qflat.length >= 3 && f.flat.includes(qflat)) s = Math.max(s, 60 + 20 * (qflat.length / f.flat.length));
  return s;
}

/** Places ranked for the query. An empty query returns the must-see places. */
export function search(index: SearchIndex, query: string, limit = 8): Place[] {
  const qt = tokens(query), qflat = qt.join("");
  if (!qflat) return index.mustSee.slice(0, limit);
  const out: { p: Place; s: number }[] = [];
  for (const e of index.entries) {
    let best = 0;
    for (const f of e.fields) best = Math.max(best, scoreField(f, qt, qflat, index.optional));
    if (best > 0) out.push({ p: e.p, s: best - Math.log2(e.p.rank + 1) * 1.5 });
  }
  return out.sort((a, b) => b.s - a.s).slice(0, limit).map((x) => x.p);
}

const CATEGORY_WORDS: readonly (readonly [string, Category])[] = CATEGORY_KEYS.flatMap((c) =>
  [CATEGORIES[c].label, CATEGORIES[c].short, ...CATEGORIES[c].words].map((w) => [fold(w), c] as const),
);

/** The category a query names when the whole query is a category word or a 4+ letter start of one ("museu", "temples"). */
export function categoryFor(query: string): Category | null {
  const q = fold(query).replace(/[^\p{L}\p{N}& ]+/gu, " ").replace(/\s+/g, " ").trim();
  if (q.length < 3) return null;
  return (CATEGORY_WORDS.find(([w]) => w === q) ?? (q.length >= 4 ? CATEGORY_WORDS.find(([w]) => w.startsWith(q)) : undefined))?.[1] ?? null;
}
