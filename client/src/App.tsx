import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import {
  House, PenLine, BookOpenText, Keyboard, Crosshair, Zap, LibraryBig, BookMarked,
  Newspaper, MessagesSquare, Sprout, MessageSquareQuote, FileText,
  ChevronRight, Volume2, Languages, BarChart3, LayoutGrid, RefreshCw, TrendingUp, TrendingDown,
  Route, Ear, Lock, Check, Play, RotateCcw, Scale, type LucideIcon,
} from "lucide-react";
import { api, type ApiResponse } from "./api";
import { downloadSourceCode } from "./sourceExport";
import { actionFields } from "@hatch/space-sdk/fields"with { type: "macro"};
import type { Actions } from "../../server/src/actions";
const FIELDS = actionFields<typeof Actions>();
// 26 个字母真人美音（网上下载的真人录音）：打包进应用本地缓存，点字母即播，不向云端请求
import letterA from "./assets/letters/a.mp3";
import letterB from "./assets/letters/b.mp3";
import letterC from "./assets/letters/c.mp3";
import letterD from "./assets/letters/d.mp3";
import letterE from "./assets/letters/e.mp3";
import letterF from "./assets/letters/f.mp3";
import letterG from "./assets/letters/g.mp3";
import letterH from "./assets/letters/h.mp3";
import letterI from "./assets/letters/i.mp3";
import letterJ from "./assets/letters/j.mp3";
import letterK from "./assets/letters/k.mp3";
import letterL from "./assets/letters/l.mp3";
import letterM from "./assets/letters/m.mp3";
import letterN from "./assets/letters/n.mp3";
import letterO from "./assets/letters/o.mp3";
import letterP from "./assets/letters/p.mp3";
import letterQ from "./assets/letters/q.mp3";
import letterR from "./assets/letters/r.mp3";
import letterS from "./assets/letters/s.mp3";
import letterT from "./assets/letters/t.mp3";
import letterU from "./assets/letters/u.mp3";
import letterV from "./assets/letters/v.mp3";
import letterW from "./assets/letters/w.mp3";
import letterX from "./assets/letters/x.mp3";
import letterY from "./assets/letters/y.mp3";
import letterZ from "./assets/letters/z.mp3";

type State = ApiResponse<typeof api, "getState">;
type Word = State["words"][number];
type Sentence = State["sentences"][number];
type Tab = "home"| "practice"| "more"| "reading"| "spelling"| "hard"| "speed"| "words"| "books"| "article"| "chat"| "roots"| "sentences"| "exam"| "camp"| "stats"| "path"| "dictation"| "context";
type Mode = "scramble"| "cnToEn"| "type"| "choice"| "wordChoice"| "listenChoice"| "listenType"| "cloze"| "flash";
type Scope = "due"| "wrong"| "all"| "new";
type Difficulty = "easy"| "normal"| "hard";
type SpeakFn = (t: string, opts?: { slow?: boolean; lang?: "zh"; onProgress?: (frac: number) => void }) => Promise<void>;

const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const shuffle = <T,>(a: T[]): T[] => { const r = [...a]; for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = r[i] as T; r[i] = r[j] as T; r[j] = t; } return r; };
// 打乱拼写字母池：单词字母 + 干扰字母（不在单词里的字母，混淆用，不一定都用得上）。
// 简单=无干扰；普通=加 3~5 个；困难=加更多（随词长，封顶 8 个）。空格数仍等于单词长度。
function scramblePool(w: string, difficulty: Difficulty): { letters: string[]; distractors: number } {
  const target = w.replace(/[^a-zA-Z]/g, "").split(""); // 保留大小写：November 的 N 必须大写
  const want = difficulty === "easy"? 0
    : difficulty === "normal"? Math.min(5, Math.max(3, Math.ceil(target.length / 3)))
    : Math.min(8, Math.max(5, Math.ceil(target.length * 0.7)));
  const inWord = new Set(target.map((l) => l.toLowerCase()));
  const outside = shuffle("abcdefghijklmnopqrstuvwxyz".split("").filter((l) => !inWord.has(l)));
  const extra = outside.slice(0, Math.min(want, outside.length));
  for (let k = 0; k < 30; k++) {
    const s = shuffle([...target, ...extra]);
    if (s.slice(0, target.length).join("") !== target.join("")) return { letters: s, distractors: extra.length };
  }
  return { letters: shuffle([...target, ...extra]), distractors: extra.length };
}

// 词性兜底：导入的词常把词性写在释义里（如「n. 桥」「adj. 远的；adv. 远」）而 pos 字段为空，
// 题头要显示词性就先从释义里认出来； enrichMissing 会再把 pos/音标真正补进数据库。
const POS_TOKEN = "(?:vt|vi|adj|adv|prep|conj|pron|num|art|interj|aux|n|v)";
function posOf(w: Word): string {
  if (w.pos.trim()) return w.pos.trim();
  const found: string[] = [];
  const re = new RegExp(`(?:^|[；;]\\s*)(${POS_TOKEN})\\.`, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(w.meaning)) !== null) { const t = `${m[1]}.`; if (!found.includes(t)) found.push(t); }
  return found.join("/ ");
}
// 显示释义时去掉开头的词性标记（词性已单独成签显示，避免重复）
function meaningText(meaning: string): string {
  const cleaned = meaning.replace(new RegExp(`(^|[；;]\\s*)(?:modal\\s+)?(?:${POS_TOKEN})\\.\\s*`, "g"), "$1").trim();
  return cleaned || meaning;
}
function meaningOf(w: Word): string {
  // 剥净释义里所有词性标记（开头和每个义项前，如 modal v. 能；n. 罐 -> 能；罐），词性单独成签显示
  return meaningText(w.meaning);
}

// 例句中英对照：答题前英文例句里的目标词挖空（防泄拼写），答后完整显示并高亮。
// 变形匹配与同一套规则：常见变形（making/bridges/studies/running）+ 不规则变形
// （is good at 认 be good at、made friends 认 make friends、went 认 go），短语中间可插程度
// 副词（is really good with）；后缀只认白名单，may 不误挖 maybe、use 不误挖 useful。
const IRREGULAR: Record<string, string[]> = {
  be: ["is", "am", "are", "was", "were", "been", "being"],
  have: ["has", "had", "having"], do: ["does", "did", "done", "doing"],
  go: ["goes", "went", "gone", "going"], make: ["made", "making", "makes"],
  take: ["took", "taken", "taking", "takes"], come: ["came", "coming", "comes"],
  see: ["saw", "seen", "seeing", "sees"], bring: ["brought", "bringing", "brings"],
  buy: ["bought", "buying", "buys"], think: ["thought", "thinking", "thinks"],
  teach: ["taught", "teaching", "teaches"], catch: ["caught", "catching", "catches"],
  child: ["children"], man: ["men"], woman: ["women"], person: ["people"],
  foot: ["feet"], tooth: ["teeth"], mouse: ["mice"],
  good: ["better", "best"], bad: ["worse", "worst"],
  run: ["ran", "running", "runs"], swim: ["swam", "swimming", "swims"],
  begin: ["began", "begun", "beginning", "begins"], write: ["wrote", "written", "writing", "writes"],
  speak: ["spoke", "spoken", "speaking", "speaks"], break: ["broke", "broken", "breaking", "breaks"],
  choose: ["chose", "chosen", "choosing", "chooses"], drive: ["drove", "driven", "driving", "drives"],
  eat: ["ate", "eaten", "eating", "eats"], give: ["gave", "given", "giving", "gives"],
  know: ["knew", "known", "knowing", "knows"], leave: ["left", "leaving", "leaves"],
  meet: ["met", "meeting", "meets"], pay: ["paid", "paying", "pays"],
  say: ["said", "saying", "says"], sell: ["sold", "selling", "sells"],
  send: ["sent", "sending", "sends"], sit: ["sat", "sitting", "sits"],
  stand: ["stood", "standing", "stands"], tell: ["told", "telling", "tells"],
  understand: ["understood", "understanding", "understands"], win: ["won", "winning", "wins"],
  lose: ["lost", "losing", "loses"], find: ["found", "finding", "finds"],
  feel: ["felt", "feeling", "feels"], keep: ["kept", "keeping", "keeps"],
  sleep: ["slept", "sleeping", "sleeps"], spend: ["spent", "spending", "spends"],
  build: ["built", "building", "builds"], grow: ["grew", "grown", "growing", "grows"],
  draw: ["drew", "drawn", "drawing", "draws"], fly: ["flew", "flown", "flying", "flies"],
  forget: ["forgot", "forgotten", "forgetting", "forgets"], get: ["got", "gotten", "getting", "gets"],
  hear: ["heard", "hearing", "hears"], hold: ["held", "holding", "holds"],
  lead: ["led", "leading", "leads"], ride: ["rode", "ridden", "riding", "rides"],
  rise: ["rose", "risen", "rising", "rises"], sing: ["sang", "sung", "singing", "sings"],
  wear: ["wore", "worn", "wearing", "wears"],
};
function partPattern(part: string): string {
  const clean = part.toLowerCase().replace(/[^a-z'-]/g, "");
  if (!clean) return "";
  const stems = new Set([clean]);
  if (clean.endsWith("ies") && clean.length > 3) stems.add(clean.slice(0, -3) + "y");
  if (clean.endsWith("y") && clean.length > 2) stems.add(clean.slice(0, -1) + "i"); // study->studies
  if (clean.endsWith("es") && clean.length > 2) stems.add(clean.slice(0, -2));
  if (clean.endsWith("s") && clean.length > 1) stems.add(clean.slice(0, -1));
  if (clean.endsWith("e") && clean.length > 3) stems.add(clean.slice(0, -1)); // make->making
  // thing/bring 本身以 ing 结尾，词干 th/br 太短会误认 the；used->us 会误认代词。词干至少留 3 字母
  if (clean.endsWith("ing") && clean.length > 5) { stems.add(clean.slice(0, -3)); stems.add(clean.slice(0, -3) + "e"); }
  if (clean.endsWith("ed") && clean.length > 4) { stems.add(clean.slice(0, -2)); stems.add(clean.slice(0, -1)); }
  if (/[^aeiou][aeiou][^aeiouwxy]$/.test(clean)) stems.add(clean + clean.slice(-1)); // run->running
  const esc = (s: string) => s.replace(/[-']/g, "\\$&");
  const stemAlt = [...stems].sort((a, b) => b.length - a.length).map(esc).join("|");
  const alts = [...(IRREGULAR[clean] ?? []).map(esc), `(?:${stemAlt})(?:s|es|d|ed|ing|er|est|ly|'s)?`];
  return `(?:${alts.join("|")})`;
}
function wordPattern(word: string): string {
  const tokens = word.trim().split(/\s+/).filter(Boolean);
  const parts = tokens.map((t) => /^(sb|sth|somebody|something)$/i.test(t) ? "(?:\\S+)" : partPattern(t)).filter(Boolean);
  if (!parts.length) return "";
  if (tokens.length >= 2 && tokens[tokens.length - 1]?.toLowerCase() === "and") {
    const head = parts.slice(0, -1).join("(?:\\s+(?:very|really|so|quite|pretty|too|just))?\\s+");
    return `\\b${head}(?:\\s+\\S+){1,5}?\\s+and\\b`;
  }
  const PARTICLES = ["back", "up", "down", "out", "off", "on", "in", "away", "over"];
  if (tokens.length === 2 && PARTICLES.includes(tokens[1]?.toLowerCase() ?? "")) {
    return `\\b${parts[0]}(?:\\s+(?:me|you|him|her|us|them|it))?\\s+${parts[1]}\\b`;
  }
  return `\\b${parts.join("(?:\\s+(?:very|really|so|quite|pretty|too|just))?\\s+")}\\b`;
}
function blankTarget(text: string, word: string): string {
  const pat = wordPattern(word);
  if (!pat) return text;
  return text.replace(new RegExp(pat, "gi"), "______");
}

// ---- 发音：合成音频优先（<audio> 播放），浏览器语音仅兜底 ----
// 根因：Android WebView 的 speechSynthesis 常无英文语音、voices 未加载、cancel 竞态，点喇叭没声。
const audioCache = new Map<string, string>();
// 读音地址存本机：录入时云端已预生成缓存，之后播放直接用缓存地址，不再每次云端获取
try {
  const saved = JSON.parse(localStorage.getItem("audioUrlCacheV1") || "{}") as Record<string, string>;
  for (const [k, v] of Object.entries(saved)) if (typeof v === "string" && v) audioCache.set(k, v);
} catch { /* 缓存损坏就重取 */ }
let audioCacheSaveTimer: ReturnType<typeof setTimeout> | null = null;
function rememberAudio(key: string, url: string) {
  audioCache.set(key, url);
  if (audioCacheSaveTimer) clearTimeout(audioCacheSaveTimer);
  audioCacheSaveTimer = setTimeout(() => {
    try { localStorage.setItem("audioUrlCacheV1", JSON.stringify(Object.fromEntries([...audioCache.entries()].slice(-600)))); } catch { /* 存不下不影响播放 */ }
  }, 400);
}
let currentAudio: HTMLAudioElement | null = null;
// 字母音本地预加载：26 个真人美音录音打包在应用里，点击即播、零请求
const LETTER_AUDIO: Record<string, string> = { a: letterA, b: letterB, c: letterC, d: letterD, e: letterE, f: letterF, g: letterG, h: letterH, i: letterI, j: letterJ, k: letterK, l: letterL, m: letterM, n: letterN, o: letterO, p: letterP, q: letterQ, r: letterR, s: letterS, t: letterT, u: letterU, v: letterV, w: letterW, x: letterX, y: letterY, z: letterZ };
const letterPlayers = new Map<string, HTMLAudioElement>();
function preloadLetterAudio() {
  for (const [ch, src] of Object.entries(LETTER_AUDIO)) {
    if (letterPlayers.has(ch)) continue;
    const a = new Audio(src); a.preload = "auto"; letterPlayers.set(ch, a);
  }
}
function playLetter(letter: string) {
  const ch = letter.toLowerCase();
  const src = LETTER_AUDIO[ch]; if (!src) return;
  if (currentAudio) { const prev = currentAudio; currentAudio = null; prev.pause(); prev.dispatchEvent(new Event("ended")); }
  let a = letterPlayers.get(ch);
  if (!a) { a = new Audio(src); a.preload = "auto"; letterPlayers.set(ch, a); }
  try { a.currentTime = 0; } catch { /* 未加载完也能播 */ }
  void a.play().catch(() => {});
}
// 发音偏好：美音/英音 + 慢速，存本机
export const voicePref = {
  accent: (typeof localStorage !== "undefined"&& localStorage.getItem("accent") === "uk"? "uk": "us") as "us"| "uk",
  slow: typeof localStorage !== "undefined"&& localStorage.getItem("slowVoice") === "1",
};
const cacheKey = (t: string, slow = false, accent: string = voicePref.accent) => `${accent}:${slow ? "slow:" : ""}${t.toLowerCase()}`;
// 预取一批发音到缓存，练习时点喇叭秒播
export async function prefetchAudio(texts: string[], accent: "us" | "uk" | "zh" = voicePref.accent) {
  const need = [...new Set(texts.map((t) => t.trim()).filter(Boolean))].filter((t) => !audioCache.has(cacheKey(t, false, accent))).slice(0, 40);
  if (!need.length) return;
  try {
    const r = await api.pronounceBatch({ texts: need, accent });
    for (const u of r.urls) rememberAudio(cacheKey(u.text, false, accent), u.url);
  } catch { /* 预取失败不打扰 */ }
}
// 词库读音全部本地缓存：打开应用就把全部单词的美音下载进本机 Cache Storage，
// 之后播放直接读本地文件，不再云端获取；只有新单词才补下载。
const WORD_AUDIO_CACHE = "word-audio-v1";
async function localAudioUrl(url: string): Promise<string> {
  try {
    if (!("caches" in window)) return url;
    const cache = await caches.open(WORD_AUDIO_CACHE);
    const hit = await cache.match(url);
    if (!hit) return url;
    return URL.createObjectURL(await hit.blob());
  } catch { return url; }
}
let cachingAllWords = false;
async function cacheAllWordAudio(wordTexts: string[], onProgress: (done: number, total: number, failed: number) => void) {
  if (cachingAllWords) return;
  cachingAllWords = true;
  const texts = [...new Set(wordTexts.map((t) => t.trim()).filter(Boolean))];
  const okSet = new Set<string>();
  try {
    const cache = "caches" in window ? await caches.open(WORD_AUDIO_CACHE).catch(() => null) : null;
    if (!cache) { onProgress(0, texts.length, texts.length); return; }
    let pending = texts;
    for (let attempt = 0; attempt < 2 && pending.length; attempt++) {
      const failed: string[] = [];
      for (let i = 0; i < pending.length; i += 40) {
        const batch = pending.slice(i, i + 40);
        const needUrl = batch.filter((t) => !audioCache.has(cacheKey(t, false, "us")));
        if (needUrl.length) {
          try {
            const r = await api.pronounceBatch({ texts: needUrl, accent: "us" });
            for (const u of r.urls) rememberAudio(cacheKey(u.text, false, "us"), u.url);
          } catch { /* 本批取不到地址，下面逐个计失败并重试 */ }
        }
        for (const t of batch) {
          const url = audioCache.get(cacheKey(t, false, "us"));
          let ok = false;
          if (url) {
            try {
              if (await cache.match(url)) ok = true;
              else {
                const res = await fetch(url);
                if (res.ok) { await cache.put(url, res.clone()); ok = !!(await cache.match(url)); }
              }
            } catch { ok = false; }
          }
          if (ok) okSet.add(t); else failed.push(t);
        }
        onProgress(okSet.size, texts.length, attempt === 1 ? failed.length : 0);
      }
      pending = failed;
    }
    onProgress(okSet.size, texts.length, texts.length - okSet.size);
  } finally { cachingAllWords = false; }
}
export function useSpeak() {
  const [status, setStatus] = useState("");
  const speak = async (text: string, opts?: { slow?: boolean; lang?: "zh"; onProgress?: (frac: number) => void }): Promise<void> => {
    const clean = text.trim(); if (!clean) return;
    const accent = opts?.lang === "zh" ? "zh" : voicePref.accent;
    const slow = opts?.lang === "zh" ? false : (opts?.slow ?? voicePref.slow);
    if (!audioCache.has(cacheKey(clean, slow, accent))) setStatus("正在加载发音…");
    try {
      // 长文按句分段合成，返回全部段地址顺序播完，绝不截断；已缓存的直接播，不云端获取
      let urls: string[];
      const cached = audioCache.get(cacheKey(clean, slow, accent));
      if (cached) urls = [cached];
      else {
        const r = await api.pronounce({ text: clean, accent, slow });
        urls = r.urls.length ? r.urls : [r.url];
        if (urls.length === 1 && urls[0]) rememberAudio(cacheKey(clean, slow, accent), urls[0]);
      }
      if (currentAudio) { const prev = currentAudio; currentAudio = null; prev.pause(); prev.dispatchEvent(new Event("ended")); }
      for (let i = 0; i < urls.length; i++) {
        const url = await localAudioUrl(urls[i] as string); // 本地缓存优先，播本地文件
        await new Promise<void>((resolve) => {
          const a = new Audio(url); currentAudio = a;
          a.playbackRate = 1; // 慢速用服务器合成的慢速音频，不靠浏览器变速
          const progTimer = opts?.onProgress ? setInterval(() => { if (a.duration > 0) opts.onProgress?.(Math.min(1, a.currentTime / a.duration)); }, 80) : null;
          let settled = false;
          const done = () => { if (progTimer) clearInterval(progTimer); if (!settled) { settled = true; resolve(); } };
          a.onplaying = () => setStatus(`正在播放${urls.length > 1 ? `（第 ${i + 1}/${urls.length} 段）`: ""}：${clean.length > 40 ? clean.slice(0, 40) + "…": clean}`);
          a.onended = done;
          a.onpause = done; // 被新发音/停止打断时也 resolve，不挂死随身听/长文队列
          a.onerror = () => { setStatus("发音播放失败，请再点一次重试"); done(); };
          a.play().catch(() => { setStatus("发音播放被拦截，请再点一次"); done(); });
        });
        if (currentAudio === null) break;
      }
      setStatus("");
    } catch (e) {
      setStatus(`发音加载失败（${e instanceof Error ? e.message : "网络问题"}），请稍后重试`);
    }
  };
  return { speak, status };
}
// 释义部分重叠判定（与同一规则）：干扰项释义与目标重叠会双解，必须排除
function meaningOverlap(a: string, b: string): boolean {
  const clean = (t: string) => t.replace(new RegExp(`(^|[；;]\\s*)(?:modal\\s+)?(?:${POS_TOKEN})\\.\\s*`, "g"), "$1").replace(/[\s；;，,、。·/（）()]/g, "");
  const x = clean(a), y = clean(b);
  if (x.length < 2 || y.length < 2) return x === y && x.length > 0;
  if (x.includes(y) || y.includes(x)) return true;
  const setY = new Set(y.split(""));
  const shared = [...new Set(x.split(""))].filter((c) => setY.has(c)).length;
  return shared >= 2 && shared >= Math.min(x.length, y.length) / 2;
}
function isSynonymPair(a: Word, b: Word): boolean {
  return a.synonyms.some((t) => t.toLowerCase() === b.word.toLowerCase())
    || b.synonyms.some((t) => t.toLowerCase() === a.word.toLowerCase());
}
// 记录类请求失败自动重试（网络抖动不漏记），最终失败明确提示，不许静默吞掉
async function recordWithRetry<T>(fn: () => Promise<T>, notify: (m: string) => void, what = "练习记录"): Promise<T | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try { return await fn(); }
    catch {
      if (attempt < 2) { await new Promise((r) => setTimeout(r, 800 * (attempt + 1))); continue; }
      notify(`${what}保存失败（已重试3次），请检查网络后重新答一题或刷新页面`);
      return null;
    }
  }
  return null;
}
const btn = "rounded-[14px] px-5 py-3 text-[15px] font-semibold disabled:opacity-40";
const card = "panel rounded-[16px] p-5";

export function App() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>("home");
  const [campFocus, setCampFocus] = useState<"camp"| "examples">("camp");
  const [rescue, setRescue] = useState<{ ids: number[]; key: number; label?: string; returnTab?: Tab } | null>(null);
  const startRescue = (ids: number[], label?: string, returnTab?: Tab) => { setRescue({ ids, key: Date.now(), label, returnTab }); setTab("practice"); window.scrollTo({ top: 0 }); };
  const go = (t: Tab, focus?: "camp"| "examples") => { if (focus) setCampFocus(focus); setTab(t); window.scrollTo({ top: 0 }); };
  const [toast, setToast] = useState("");
  const { speak, status: speakStatus } = useSpeak();
  const state = useQuery({ queryKey: ["state", todayStr()], queryFn: () => api.getState({ today: todayStr() }) });
  const invalidate = () => { qc.invalidateQueries({ queryKey: ["state"] }); qc.invalidateQueries({ queryKey: ["analysis"] }); qc.invalidateQueries({ queryKey: ["path"] }); };
  const notify = (m: string) => { setToast(m); setTimeout(() => setToast(""), 3500); };
  const words = state.data?.words ?? [];
  const [audioCached, setAudioCached] = useState<{ done: number; total: number; failed: number }>({ done: 0, total: 0, failed: 0 });
  const audioCacheSigRef = useRef("");
  useEffect(() => {
    if (!words.length) return;
    const sig = words.map((w) => w.id).join(",");
    if (audioCacheSigRef.current === sig) return;
    audioCacheSigRef.current = sig;
    void cacheAllWordAudio(words.map((w) => w.word), (done, total, failed) => setAudioCached({ done, total, failed }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [words.length]);
  const sentences = state.data?.sentences ?? [];
  const stats = state.data?.stats;
  // 导入的词常缺词性/音标：打开后在后台自动补齐（只填空白，不动释义和进度），补完刷新显示
  const enrichStarted = useRef(false);
  useEffect(() => {
    if (!state.data || enrichStarted.current) return;
    const missing = state.data.words.filter((w) => !w.pos.trim() || !w.phonetic.trim()).length;
    if (!missing) return;
    enrichStarted.current = true;
    notify(`发现 ${missing} 个词缺词性/音标，正在补齐…`);
    void (async () => {
      let doneTotal = 0;
      for (let round = 0; round < 5; round++) {
        try {
          const r = await api.enrichMissing({ limit: 15 });
          doneTotal += r.updated;
          invalidate();
          if (r.remaining <= 0 || r.updated === 0) break;
        } catch { break; }
      }
      if (doneTotal > 0) notify(`已补齐 ${doneTotal} 个词的词性/音标`);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.data]);

  // 词根拆解：打开后后台批量拆还没拆的词（前缀/词根/后缀+联想），拆完词根页自动成家族图谱
  const rootsStarted = useRef(false);
  useEffect(() => {
    if (!state.data || rootsStarted.current) return;
    const missing = state.data.words.filter((w) => !w.rootKey).length;
    if (!missing) return;
    rootsStarted.current = true;
    notify(`发现 ${missing} 个词还没拆词根，正在拆解…`);
    void (async () => {
      let doneTotal = 0;
      for (let round = 0; round < 4; round++) {
        try {
          const r = await api.analyzeRoots({ limit: 60, force: false });
          doneTotal += r.analyzed;
          invalidate();
          if (r.remaining <= 0 || r.analyzed === 0) break;
        } catch { break; }
      }
      if (doneTotal > 0) notify(`已拆解 ${doneTotal} 个词的词根，去「词根」页串记`);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.data]);

  // 音节·重音/词频考频：打开后后台批量补还没分析的词（只补缺失，不动进度）
  const pronStarted = useRef(false);
  useEffect(() => {
    if (!state.data || pronStarted.current) return;
    const missing = state.data.words.filter((w) => !w.syllables.length || !w.freqBand || !w.examFreq).length;
    if (!missing) return;
    pronStarted.current = true;
    notify(`发现 ${missing} 个词还没做音节/词频标注，正在分析…`);
    void (async () => {
      let doneTotal = 0;
      for (let round = 0; round < 6; round++) {
        try {
          const r = await api.analyzePronFreq({ limit: 60, force: false });
          doneTotal += r.analyzed;
          invalidate();
          if (r.remaining <= 0 || r.analyzed === 0) break;
        } catch { break; }
      }
      if (doneTotal > 0) notify(`已分析 ${doneTotal} 个词的音节重音与词频考频`);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.data]);

  const navTabs: [Tab, LucideIcon, string][] = [
    ["home", House, "首页"], ["practice", PenLine, "练习"], ["words", LibraryBig, "词库"],
    ["sentences", MessageSquareQuote, "造句"], ["stats", BarChart3, "分析"], ["more", LayoutGrid, "更多"],
  ];
  const navFound = navTabs.findIndex(([t]) => t === tab);
  const navIndex = navFound >= 0 ? navFound : 5;
  return (
    <div className="min-h-screen text-[var(--text)]">
      <div aria-hidden="true" className="ambient-bg" />
      <SafeAreaTopScrim backgroundColor="var(--material)"/>
      <main className="relative z-[1] mx-auto max-w-3xl px-5 pb-32 pt-4 sm:px-6">
        {state.isPending && <p className="py-16 text-center text-[var(--dim)]">正在加载词库…</p>}
        {state.error && <div className={card}><p className="font-semibold text-[var(--danger)]">连接失败</p><p className="mt-1 text-sm text-[var(--dim)]">{String(state.error)}</p><button className={`${btn} mt-3 bg-[var(--accent)] text-white`} onClick={() => state.refetch()}>重试</button></div>}
        {state.data && (
        <div key={tab} className={["home", "practice", "words", "sentences", "stats", "more"].includes(tab) ? "page-in" : "push-in"}>
        {tab === "home"&& <Home words={words} stats={stats!} forecast={state.data.forecast} reminder={state.data.reminder} speak={speak} notify={notify} invalidate={invalidate} goPractice={() => setTab("practice")} go={go} onRescue={startRescue} audioCached={audioCached} />}
        {tab === "practice"&& <><PageTitle title="练习" subtitle="选择模式与范围，开始这一轮。" /><Practice words={words} sentences={sentences} speak={speak} notify={notify} invalidate={invalidate} go={go} rescue={rescue} /></>}
        {tab === "path"&& <PathPage notify={notify} invalidate={invalidate} onPractice={(ids, label) => startRescue(ids, label, "path")} />}
        {tab === "dictation"&& <DictationPage speak={speak} notify={notify} invalidate={invalidate} />}
        {tab === "context"&& <ContextPage words={words} speak={speak} notify={notify} invalidate={invalidate} />}
        {tab === "reading"&& <ReadingPage words={words} speak={speak} notify={notify} invalidate={invalidate} />}
        {tab === "spelling"&& <SpellingPage words={words} speak={speak} notify={notify} invalidate={invalidate} />}
        {tab === "hard"&& <HardPage words={words} speak={speak} notify={notify} invalidate={invalidate} />}
        {tab === "speed"&& <SpeedPage words={words} speak={speak} notify={notify} invalidate={invalidate} />}
        {tab === "camp"&& <div className="space-y-4"><WrongCamp words={words} wrongGroups={state.data.wrongGroups} speak={speak} notify={notify} invalidate={invalidate} focus={campFocus} /></div>}
        {tab === "words"&& <><PageTitle title="词库" subtitle="你加入的全部单词与复习状态。" /><Words words={words} wrongGroups={state.data.wrongGroups} speak={speak} notify={notify} invalidate={invalidate} /></>}
        {tab === "roots"&& <Roots words={words} rootStats={state.data.rootStats} speak={speak} notify={notify} invalidate={invalidate} />}
        {tab === "sentences"&& <><PageTitle title="造句" subtitle="用词库里的词造句、翻译与批改。" /><Sentences sentences={sentences} words={words} speak={speak} notify={notify} invalidate={invalidate} /></>}
        {tab === "exam"&& <Exam words={words} speak={speak} notify={notify} invalidate={invalidate} />}
        {tab === "books"&& <WordBooks words={words} stats={stats!} speak={speak} notify={notify} invalidate={invalidate} />}
        {tab === "article"&& <ArticlePage words={words} speak={speak} notify={notify} invalidate={invalidate} />}
        {tab === "chat"&& <ChatPage words={words} speak={speak} notify={notify} invalidate={invalidate} />}
        {tab === "more"&& <MorePage go={go} />}
        {tab === "stats"&& <div className="space-y-4"><PageTitle title="分析" subtitle="正确率、强弱项与薄弱词，一目了然。" /><AnalysisPage speak={speak} go={go} /><h2 className="px-1 pt-4">详细数据</h2><Stats data={state.data} speak={speak} notify={notify} invalidate={invalidate} onRescue={startRescue} /></div>}
        </div>
        )}
        {(speakStatus || toast) && <div role="status"className="glass-strong pop-in fixed inset-x-4 bottom-28 z-20 mx-auto max-w-md rounded-full px-5 py-3 text-center text-sm font-medium text-[var(--text)]">{speakStatus || toast}</div>}
      </main>
      <nav aria-label="主导航" className="tab-material fixed inset-x-0 bottom-0 z-10 pb-safe">
        <div className="relative mx-auto grid max-w-3xl grid-cols-6 px-2 pt-1.5">
          <span aria-hidden="true" className="glass-pill pointer-events-none absolute left-2 top-1.5 h-[52px] rounded-[14px]"
            style={{ width: "calc((100% - 16px) / 6)", transform: `translateX(${navIndex * 100}%)`, transition: "transform 0.48s cubic-bezier(0.32,1.08,0.32,1)" }} />
          {navTabs.map(([t, Icon, label], i) => {
            const selected = i === navIndex;
            return (
              <button key={t} aria-label={label} aria-current={selected ? "page" : undefined} onClick={() => go(t)}
                className={`relative z-10 flex min-h-[52px] flex-col items-center justify-center gap-0.5 rounded-[14px] text-[11px] ${selected ? "font-semibold text-[var(--accent)]" : "font-medium text-[var(--dim)]"}`}>
                <span key={selected ? "on" : "off"} className={selected ? "icon-pop" : ""}>
                  <Icon size={22} strokeWidth={selected ? 2.1 : 1.7} />
                </span>
                {label}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

function PageTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <header className="px-1 pb-4 pt-3">
      <h1 className="text-[34px] font-bold leading-[1.12]">{title}</h1>
      {subtitle && <p className="mt-1 text-[15px] leading-relaxed text-[var(--dim)]">{subtitle}</p>}
    </header>
  );
}

function MorePage({ go }: { go: (t: Tab, focus?: "camp" | "examples") => void }) {
  const groups: [string, [Tab, LucideIcon, string, string, ("camp" | "examples")?][]][] = [
    ["练习", [
      ["path", Route, "学习路径", "按分级与词频编好的单元，一步步往前走"],
      ["dictation", Ear, "句子听写", "整句精听，逐词判分，大小写单独标出"],
      ["context", Scale, "语境辨析", "词在句中是哪个意思、跟谁搭配"],
      ["reading", BookOpenText, "词文阅读", "到期词与错词织进短文，在语境中记"],
      ["spelling", Keyboard, "拼写挑战", "听音或看义，限时拼写"],
      ["hard", Crosshair, "难词突破", "反复忘的词，先诊断再练习"],
      ["speed", Zap, "快速复习", "限时看词选义、听音选词"],
      ["camp", PenLine, "错词专项", "按错因分组，按组练习", "camp"],
      ["camp", FileText, "考试语境例句", "按考试语境编写，挖空自测", "examples"],
    ]],
    ["学习", [
      ["books", BookMarked, "词书", "分级词表与词汇量摸底"],
      ["article", Newspaper, "文章提词", "粘贴文章，提取生词加入词库"],
      ["chat", MessagesSquare, "对话陪练", "在对话中用上目标词"],
      ["roots", Sprout, "词根", "拆解词根，同根词串起来记"],
      ["exam", FileText, "试卷", "按考试题型组卷，计时作答"],
    ]],
  ];
  return (
    <div>
      <PageTitle title="更多" subtitle="全部练习与学习方式。" />
      <div className="space-y-7">
        {groups.map(([group, items]) => (
          <section key={group}>
            <h2 className="px-1 pb-2 text-[13px] font-semibold text-[var(--dim)]">{group}</h2>
            <div className="panel overflow-hidden rounded-[16px]">
              <div className="divide-y divide-[var(--border)]">
                {items.map(([t, Icon, label, desc, focus]) => (
                  <button key={label} aria-label={label} onClick={() => go(t, focus)}
                    className="no-scale flex w-full items-center gap-3.5 px-4 py-3 text-left active:bg-[var(--fill-2)]">
                    <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[8px] bg-[var(--accent-soft)] text-[var(--accent)]">
                      <Icon size={17} strokeWidth={1.9} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[16px] font-medium leading-snug">{label}</span>
                      <span className="mt-0.5 block truncate text-[13px] text-[var(--dim)]">{desc}</span>
                    </span>
                    <ChevronRight size={17} className="shrink-0 text-[var(--dim)]" />
                  </button>
                ))}
              </div>
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

function QuickEntries({ go }: { go: (t: Tab, focus?: "camp" | "examples") => void }) {
  const items: [LucideIcon, string, string, () => void][] = [
    [Route, "学习路径", "按分级与词频编好的单元，一步步往前走", () => go("path")],
    [Ear, "句子听写", "整句精听，逐词判分，大小写单独标出", () => go("dictation")],
    [Scale, "语境辨析", "词在句中是哪个意思、跟谁搭配", () => go("context")],
    [BookOpenText, "词文阅读", "到期词与错词织进短文，在语境中记", () => go("reading")],
    [Keyboard, "拼写挑战", "听音或看义，限时拼写", () => go("spelling")],
    [Crosshair, "难词突破", "反复忘的词，先诊断再练习", () => go("hard")],
    [Zap, "快速复习", "限时看词选义、听音选词", () => go("speed")],
    [PenLine, "错词专项", "按错因分组，按组练习", () => go("camp", "camp")],
    [FileText, "考试语境例句", "按考试语境编写，挖空自测", () => go("camp", "examples")],
  ];
  return (
    <section aria-label="更多练习">
      <h2 className="px-1 pb-2 text-[13px] font-semibold text-[var(--dim)]">更多练习</h2>
      <div className="panel overflow-hidden rounded-[16px]">
        <div className="divide-y divide-[var(--border)]">
          {items.map(([Icon, label, desc, fn]) => (
            <button key={label} aria-label={label} onClick={fn}
              className="no-scale flex w-full items-center gap-3.5 px-4 py-3 text-left active:bg-[var(--fill-2)]">
              <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[8px] bg-[var(--accent-soft)] text-[var(--accent)]">
                <Icon size={17} strokeWidth={1.9} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[16px] font-medium leading-snug">{label}</span>
                <span className="mt-0.5 block truncate text-[13px] text-[var(--dim)]">{desc}</span>
              </span>
              <ChevronRight size={17} className="shrink-0 text-[var(--dim)]" />
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

// ---- 今日优先复习队列 ----
function RescueCard({ notify, onRescue }: { notify: (m: string) => void; onRescue: (ids: number[]) => void }) {
  const [limit, setLimit] = useState(0); // 0 = 按每日目标
  const q = useQuery({ queryKey: ["rescue", limit, todayStr()], queryFn: () => api.getRescueQueue({ limit, today: todayStr() }) });
  const d = q.data;
  const tierStyle: Record<string, string> = { "优先": "bg-[var(--danger-soft)] text-[var(--danger)]", "今日优先": "bg-[var(--warn-soft)] text-[var(--warn)]", "可缓": "bg-[var(--gold-soft)] text-[var(--gold)]"};
  return (
    <section className={card}>
      <h2 className="text-[17px] font-semibold">今日优先复习</h2>
      {q.isPending && <p className="mt-2 text-sm text-[var(--dim)]">正在按记得概率、逾期与错次排序…</p>}
      {q.error && <p className="mt-2 text-sm text-[var(--danger)]">优先队列加载失败 <button aria-label="重试加载优先队列"className="rounded-full bg-[var(--accent-soft)] px-3 py-1 font-semibold text-[var(--accent)]" onClick={() => q.refetch()}>重试</button></p>}
      {d && (
        <>
          <p className="mt-1.5 text-sm text-[var(--dim)]">待复习 <b className="font-serif text-xl text-[var(--text)]">{d.backlog}</b> 词（含已逾期）
            · <span className="font-semibold text-[var(--danger)]">优先 {d.tiers.rescue}</span>
            · <span className="font-semibold text-[var(--warn)]">今日优先 {d.tiers.priority}</span>
            · <span className="font-semibold text-[var(--gold)]">可缓 {d.tiers.delay}</span></p>
          {d.suggestPause && <p role="alert"className="mt-2 rounded-2xl bg-[var(--warn-soft)] p-3 text-sm font-semibold text-[var(--warn)] ">
             积压 {d.backlog} 词已超过每日目标 {d.dailyGoal} 题的 2 倍：建议暂缓加新词与导入词书，按今日优先队列的固定量逐步清完，清完再加新词。</p>}
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold">今日复习量</span>
            {([[0, `按每日目标 ${d.dailyGoal}`], [10, "10"], [20, "20"], [30, "30"], [50, "50"]] as [number, string][]).map(([n, l]) => (
              <button key={n} aria-label={`今日复习量 ${l}`} onClick={() => setLimit(n)}
                className={`rounded-full px-3.5 py-1.5 transition ${limit === n ? "bg-[var(--accent)] font-semibold text-white" : "border border-[var(--border)] text-[var(--dim)]"}`}>{l}</button>
            ))}
          </div>
          {d.queue.length > 0 ? (
            <ol className="mt-3 space-y-1.5 text-sm">
              {d.queue.slice(0, 8).map((x, i) => (
                <li key={x.wordId} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 py-0.5">
                  <span className="w-6 shrink-0 text-[var(--dim)]">{i + 1}.</span>
                  <span className="font-serif font-semibold">{x.word}</span>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${tierStyle[x.tier] ?? ""}`}>{x.tier}</span>
                  <span className="w-full pl-8 text-xs leading-relaxed text-[var(--dim)]">优先分 {x.score} · {x.reason}</span>
                </li>
              ))}
              {d.queue.length > 8 && <li className="pl-6 text-xs text-[var(--dim)]">…队列共 {d.queue.length} 词，按上面顺序练{d.remainingAfterQueue > 0 ? `；练完今日量还剩 ${d.remainingAfterQueue} 词积压，明天继续分流`: "；练完积压清零"}</li>}
            </ol>
          ) : <p className="mt-2 text-sm text-[var(--accent)]"> 没有积压，今天到期的都清完了。</p>}
          <details className="mt-2 text-xs text-[var(--dim)]">
            <summary className="cursor-pointer py-1">排序依据</summary>
            <p className="mt-1">{d.criteria}</p>
          </details>
          <button className={`${btn} mt-4 w-full bg-[var(--accent)] py-3.5 text-base text-white`} disabled={!d.queue.length}
            onClick={() => { onRescue(d.queue.map((x) => x.wordId)); notify(`优先队列 ${d.queue.length} 词，混合题型开始`); }}>
             开始优先复习 · {d.queue.length} 词
          </button>
        </>
      )}
    </section>
  );
}

// 词频/考频徽标（估计，非官方词频表、非真题统计）
function FreqBadges({ w }: { w: Word }) {
  if (!w.freqBand && !w.examFreq && !w.examLevels) return null;
  const examStyle = w.examFreq === "高"? "bg-[var(--danger-soft)] text-[var(--danger)]": w.examFreq === "中"? "bg-[var(--warn-soft)] text-[var(--warn)]": "bg-[var(--fill-2)] text-[var(--dim)]";
  return (
    <span className="inline-flex flex-wrap gap-1 align-middle">
      {w.freqBand && <span title="词频段（参考标注）"className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--accent)] ">{w.freqBand}</span>}
      {w.examFreq && <span title="考频（参考标注）"className={`rounded-full px-2 py-0.5 text-xs font-semibold ${examStyle}`}>考频{w.examFreq}</span>}
      {w.examLevels && <span className="rounded-full bg-[var(--gold-soft)] px-2 py-0.5 text-xs text-[var(--gold)]">{w.examLevels}</span>}
    </span>
  );
}

// 音节·重音拆分与发音要点：重音音节高亮，慢速整词音频播放时逐音节高亮（不逐音节拼读）
function SyllableBlock({ w, speak, compact = false }: { w: Word; speak: SpeakFn; compact?: boolean }) {
  const [active, setActive] = useState(-1);
  if (!w.syllables.length) return compact ? null : <p className="mt-2 text-xs text-[var(--dim)]"> 音节与重音待分析（打开页面会自动补全）</p>;
  const playSlow = async () => {
    setActive(0);
    await speak(w.word, { slow: true, onProgress: (f) => setActive(Math.min(w.syllables.length - 1, Math.floor(f * w.syllables.length))) });
    setTimeout(() => setActive(-1), 500);
  };
  return (
    <div className="mt-3 rounded-[16px] bg-[var(--fill-2)] p-3.5 text-left">
      <p className="text-xs font-semibold text-[var(--dim)]"> 音节 · 重音（<span className="text-[var(--accent)] ">蓝色</span>是主重音，读重读长；其余轻读弱化）</p>
      <div className="mt-2 flex flex-wrap items-end gap-1">
        {w.syllables.map((sy, i) => (
          <span key={i} className="inline-flex items-end gap-1">
            {i > 0 && <span className="pb-4 text-[var(--dim)]">-</span>}
            <span className={`rounded-xl px-2.5 py-1.5 text-center transition ${active === i ? "bg-[var(--accent)] text-white": i === w.stressIndex ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)] ": "bg-[var(--fill-2)]"}`}>
              <span className="block font-serif text-lg leading-tight">{i === w.stressIndex ? "ˈ": ""}{sy.text}</span>
              {sy.phonetic && <span className={`block text-xs ${active === i ? "text-white/75" : "text-[var(--dim)]"}`}>/{sy.phonetic.replace(/[ˈˌ]/g, "")}/</span>}
            </span>
          </span>
        ))}
        <button aria-label={`慢速跟读 ${w.word}`} className={`${btn} ml-1 bg-[var(--accent)] px-3 py-2 text-sm text-white`} onClick={() => void playSlow()}> 慢速跟读</button>
      </div>
      {w.pronTips && <p className="mt-2 text-sm"> 发音要点：{w.pronTips}</p>}
      {!compact && <p className="mt-1 text-xs text-[var(--dim)]">慢速播放整词发音，高亮随播放逐音节移动；词频与考频为参考标注。</p>}
    </div>
  );
}

// 重音选择小练：题面不露重音（音标去重音符号、发音答后解锁），判分，答错进错题本
function StressPractice({ speak, notify, invalidate }: { speak: SpeakFn; notify: (m: string) => void; invalidate: () => void }) {
  type Q = ApiResponse<typeof api, "startStress">["questions"][number];
  type R = ApiResponse<typeof api, "answerStress">;
  const [qs, setQs] = useState<Q[]>([]);
  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState(-1);
  const [result, setResult] = useState<R | null>(null);
  const [right, setRight] = useState(0);
  const [done, setDone] = useState(false);
  const start = useMutation({
    mutationFn: () => api.startStress({ count: 10 }),
    onSuccess: (r) => {
      if (!r.questions.length) { notify("还没有已分析音节的多音节词，稍等分析完成再练"); return; }
      setQs(r.questions); setIdx(0); setPicked(-1); setResult(null); setRight(0); setDone(false);
      notify(`重音小练 ${r.questions.length} 题（可练多音节词共 ${r.available} 个）`);
    },
    onError: () => notify("重音小练出题失败，请重试"),
  });
  const cur = qs[idx];
  const answer = async (i: number) => {
    if (!cur || result) return;
    setPicked(i);
    const r = await recordWithRetry(() => api.answerStress({ wordId: cur.wordId, chosen: i, today: todayStr() }), notify, "重音练习记录");
    if (!r) { setPicked(-1); return; }
    setResult(r); if (r.correct) setRight((x) => x + 1);
    invalidate();
  };
  const next = () => { if (idx + 1 >= qs.length) setDone(true); else { setIdx(idx + 1); setPicked(-1); setResult(null); } };
  return (
    <section className={card}>
      <h2 className="font-semibold"> 重音练习</h2>
      <p className="mt-1 text-sm text-[var(--dim)]">看单词和音节，选出主重音所在的音节。答题前不播放发音、不标重音；答错的词会提前安排复习。</p>
      {!qs.length || done ? (
        <>
          {done && <p className="mt-3 rounded-2xl bg-[var(--accent-soft)] p-3 text-center font-semibold">本轮重音小练 {right} / {qs.length} 对{right === qs.length && qs.length ? "，全对！": "，错的已进错题本"}</p>}
          <button className={`${btn} mt-3 w-full bg-[var(--accent)] py-3 text-white`} disabled={start.isPending} onClick={() => start.mutate()}>
            {start.isPending ? "出题中…": done ? "再来一轮重音小练": "开始重音小练（10 题）"}
          </button>
        </>
      ) : cur && (
        <div className="mt-3">
          <div className="flex justify-between text-sm text-[var(--dim)]"><span>第 {idx + 1} / {qs.length} 题</span><span>已对 {right}</span></div>
          <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-[var(--border)]"><div className="h-full bg-[var(--accent)] transition-all"style={{ width: `${(idx / qs.length) * 100}%`}} /></div>
          <div className="mt-3 text-center">
            <span className="font-serif text-4xl font-semibold">{cur.word}</span>
            <span className="ml-2 text-[var(--dim)]">{cur.phonetic} {cur.pos}</span>
            <div className="mt-1 text-lg">{meaningText(cur.meaning)}</div>
            {cur.exampleCn && <p className="mt-1 text-sm text-[var(--dim)]">例句翻译：{cur.exampleCn}</p>}
            <p className="mt-2 text-sm font-semibold">主重音在哪个音节？</p>
          </div>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            {cur.syllables.map((sy, i) => {
              const isAnswer = result && i === result.stressIndex;
              const isWrongPick = result && i === picked && !result.correct;
              return (
                <button key={i} aria-label={`重音选第 ${i + 1} 个音节 ${sy}`} disabled={!!result} onClick={() => void answer(i)}
                  className={`${btn} font-serif text-xl ${isAnswer ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": isWrongPick ? "border-[var(--danger)] bg-[var(--danger-soft)]": "bg-[var(--fill-2)]"}`}>
                  {result && i === result.stressIndex ? "ˈ": ""}{sy}
                  {result?.syllables[i]?.phonetic && <span className="block text-xs font-normal text-[var(--dim)]">/{result.syllables[i]!.phonetic.replace(/[ˈˌ]/g, "")}/</span>}
                </button>
              );
            })}
          </div>
          {!result && <p className="mt-3 text-center text-sm text-[var(--dim)]"> 发音与重音符号答后解锁（先自己判断）</p>}
          {result && (
            <div className={`mt-3 rounded-2xl p-3 text-center ${result.correct ? "bg-[var(--accent-soft)]": "bg-[var(--danger-soft)]"}`}>
              <p className="font-semibold">{result.correct ? "答对了": `重音在第 ${result.stressIndex + 1} 个音节，已进错题本提前复习`}</p>
              {result.pronTips && <p className="mt-1 text-sm"> {result.pronTips}</p>}
              <div className="mt-2 flex gap-2">
                <button aria-label={`播放 ${cur.word} 发音`} className={`${btn} flex-1 bg-[var(--accent)] text-white`} onClick={() => speak(cur.word, { slow: true })}> 慢速听一遍</button>
                <button className={`${btn} flex-1 bg-[var(--accent)] text-white`} onClick={next}>{idx + 1 >= qs.length ? "看结果": "下一题"}</button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

// 详细讲解面板（所有板块答后统一）：为什么、拼写拆解、词性意思、易错点、记忆法、例句中英
function TeachPanel({ w, why, teach }: { w: Word; why?: string; teach?: string }) {
  if (teach) return (
    <div className="mt-4 rounded-2xl bg-[var(--fill-2)] p-4 text-left" aria-label="详细讲解">
      <p className="text-[13px] font-semibold text-[var(--accent)]">详细讲解</p>
      <p className="mt-1.5 whitespace-pre-wrap text-[15px] leading-relaxed">{teach}</p>
    </div>
  );
  const letters = w.word.replace(/[^A-Za-z]/g, "").split("").join(" · ");
  const syll = w.syllables.map((x) => x.text).join("-");
  const parts = w.rootParts.map((x) => `${x.text}（${x.meaning}）`).join(" + ");
  const memory = [w.hookStory, w.rootMnemonic, w.root].filter((t) => t && t.trim()).join(" ");
  const rows: [string, string][] = [
    ...(why ? [["为什么", why] as [string, string]] : []),
    ["正确拼写", `${w.word}${w.phonetic ? ` ${w.phonetic}` : ""}，一个字母一个字母是：${letters}${syll ? `；按音节拆是 ${syll}` : ""}${parts ? `；构词拆解：${parts}` : ""}。`],
    ["词性和意思", `${posOf(w) || "词性待补"}，中文意思是「${meaningOf(w)}」。`],
    ["易错点", [
      /^[A-Z]/.test(w.word) ? `首字母必须大写：${w.word} 是月份/星期/专有名词一类，写小写就错。` : `普通单词首字母小写，写 ${w.word}，不要大写开头。`,
      w.pronTips ? `发音：${w.pronTips}` : "",
      w.synonyms.length ? `近义词 ${w.synonyms.join("、")} 意思接近但用法场合不完全一样，别混用。` : "",
      w.collocations.length ? `常用搭配：${w.collocations.slice(0, 3).join("；")}。` : "",
    ].filter(Boolean).join("\n")],
    ...(memory ? [["记忆方法", memory] as [string, string]] : []),
    ...(w.example ? [["例句", `${w.example}${w.exampleCn ? `\n中文：${w.exampleCn}` : ""}`] as [string, string]] : []),
  ];
  return (
    <div className="mt-4 rounded-2xl bg-[var(--fill-2)] p-4 text-left" aria-label="详细讲解">
      <p className="text-[13px] font-semibold text-[var(--accent)]">详细讲解</p>
      <div className="mt-1.5 space-y-2.5">
        {rows.map(([label, text]) => (
          <p key={label} className="whitespace-pre-wrap text-[15px] leading-relaxed"><b>【{label}】</b>{text}</p>
        ))}
      </div>
    </div>
  );
}

// 每日三词：高考常见简单词，每天 3 个新词；背下了记入正式词库，没背下留着累积
function DailyWordsCard({ speak, notify, invalidate }: { speak: SpeakFn; notify: (m: string) => void; invalidate: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["dailyWords"], queryFn: () => api.getDailyWords({}), staleTime: 5 * 60 * 1000 });
  const [testing, setTesting] = useState<number | null>(null);
  const [typed, setTyped] = useState("");
  const [testMsg, setTestMsg] = useState("");
  const memorize = useMutation({
    mutationFn: (id: number) => api.memorizeDailyWord({ id }),
    onSuccess: (r) => {
      notify(r.alreadyInBank ? `${r.word} 已在词库里` : `${r.word} 背下了，已记入词库`);
      setTesting(null); setTyped(""); setTestMsg("");
      qc.invalidateQueries({ queryKey: ["dailyWords"] }); invalidate();
    },
    onError: () => notify("记入词库失败，再试一次"),
  });
  const pending = q.data?.pending ?? [];
  return (
    <section className={card} aria-label="每日三词">
      <div className="flex items-baseline justify-between gap-2">
        <h2>每日三词</h2>
        <span className="text-[13px] text-[var(--dim)]">高考常见词 · 已背下 {q.data?.memorizedTotal ?? 0} 个</span>
      </div>
      <p className="mt-1 text-sm text-[var(--dim)]">每天给你 3 个新词。背下了就记入词库，没背下就留在这里，明天继续，不会消失。</p>
      {q.isPending && <p className="mt-3 text-sm text-[var(--dim)]">正在准备今天的 3 个词…</p>}
      {q.error && <p className="mt-3 text-sm text-[var(--danger)]">每日词加载失败 <button aria-label="重试加载每日词" className="rounded-full bg-[var(--accent-soft)] px-3 py-1 font-semibold text-[var(--accent)]" onClick={() => q.refetch()}>重试</button></p>}
      {q.data && pending.length === 0 && <p className="mt-3 rounded-2xl bg-[var(--accent-soft)] p-3 text-center text-sm font-semibold text-[var(--accent)]">待背的都背下了，明天再来 3 个新词。</p>}
      <div className="mt-3 space-y-3">
        {pending.map((d) => (
          <div key={d.id} className="rounded-2xl bg-[var(--fill-2)] p-4">
            <div className="flex items-center gap-2">
              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${d.isToday ? "bg-[var(--accent)] text-white" : "bg-[var(--warn-soft)] text-[var(--warn)]"}`}>{d.isToday ? "今日新词" : `还没背下 · ${d.day.slice(5)}`}</span>
              <button aria-label={`播放 ${d.word} 发音`} className="ml-auto flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-white" onClick={() => speak(d.word)}><Volume2 size={18} /></button>
            </div>
            {testing === d.id ? (
              <div className="mt-2">
                <p className="text-lg font-semibold">{d.meaning} <span className="text-sm font-normal text-[var(--dim)]">{d.pos}</span></p>
                <p className="mt-0.5 text-sm text-[var(--dim)]">不看单词，把英文写出来，写对就记入词库。</p>
                <div className="mt-2 flex gap-2">
                  <input aria-label={`默写每日词 ${d.meaning}`} value={typed} onChange={(e) => setTyped(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") document.getElementById(`daily-check-${d.id}`)?.click(); }}
                    placeholder="写出英文…" autoCapitalize="none" autoCorrect="off" autoFocus
                    className="min-w-0 flex-1 rounded-[12px] border border-transparent bg-[var(--fill)] px-4 py-3 text-[17px]" />
                  <button id={`daily-check-${d.id}`} aria-label="检查默写" className={`${btn} shrink-0 bg-[var(--accent)] text-white`} disabled={memorize.isPending}
                    onClick={() => {
                      if (typed.trim() === d.word) memorize.mutate(d.id);
                      else setTestMsg(/^[A-Z]/.test(d.word) && typed.trim().toLowerCase() === d.word.toLowerCase()
                        ? "就差大小写：这个词首字母要大写，再写一次。"
                        : "还不对，再想想，或者点「看一眼」复习后再默写。");
                    }}>确定</button>
                </div>
                {testMsg && <p role="alert" className="mt-2 text-sm font-semibold text-[var(--danger)]">{testMsg}</p>}
                <button aria-label="看一眼每日词" className={`${btn} mt-2 w-full bg-[var(--fill)]`} onClick={() => { setTesting(null); setTyped(""); setTestMsg(""); }}>看一眼（先复习）</button>
              </div>
            ) : (
              <>
                <p className="mt-1"><span className="font-serif text-[26px] font-semibold">{d.word}</span> <span className="text-[var(--dim)]">{d.phonetic} {d.pos}</span></p>
                <p className="text-[17px] font-medium">{d.meaning}</p>
                {d.example && <p className="mt-1.5 text-sm leading-relaxed">{d.example}<br /><span className="text-[var(--dim)]">{d.exampleCn}</span></p>}
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button aria-label={`默写检验 ${d.word}`} className={`${btn} bg-[var(--fill)]`} onClick={() => { setTesting(d.id); setTyped(""); setTestMsg(""); }}>默写检验</button>
                  <button aria-label={`背下了记入词库 ${d.word}`} className={`${btn} bg-[var(--accent)] text-white`} disabled={memorize.isPending} onClick={() => memorize.mutate(d.id)}>背下了，记入词库</button>
                </div>
              </>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

function Home({ words, stats, forecast, reminder, speak, notify, invalidate, goPractice, go, onRescue, audioCached }: { words: Word[]; stats: State["stats"]; forecast: State["forecast"]; reminder: State["reminder"]; speak: SpeakFn; notify: (m: string) => void; invalidate: () => void; goPractice: () => void; go: (t: Tab, focus?: "camp"| "examples") => void; onRescue: (ids: number[]) => void; audioCached: { done: number; total: number; failed: number } }) {
  const [, force] = useState(0);
  const [input, setInput] = useState("");
  const [last, setLast] = useState<Word | null>(null);
  const [err, setErr] = useState("");
  const add = useMutation({
    mutationFn: (w: string) => api.addWord({ word: w, meaning: ""}),
    onSuccess: (r) => { if (r.ok && r.word) { setLast(r.word); setInput(""); setErr(""); notify(r.message); } else setErr(r.message); invalidate(); },
    onError: (e) => setErr(`识别失败：${e instanceof Error ? e.message : "请重试"}`),
  });
  const submit = () => { const w = input.trim(); if (!w) { setErr("先输入一个英文单词，只输英文就行"); return; } add.mutate(w); };
  const acc = stats.todayCount ? Math.round((stats.todayCorrect / stats.todayCount) * 100) : 0;
  const suggestions = ["apple", "banana", "journey", "brave", "serendipity", "knowledge", "beautiful", "challenge"].filter((s) => !words.some((w) => w.word.toLowerCase() === s));
  return (
    <div className="space-y-4">
      <header className="px-1 pb-1 pt-3">
        <p className="text-[13px] font-semibold">{new Date().toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "long" })}</p>
        <h1 className="mt-1 text-[34px] font-bold leading-[1.12]">添加单词</h1>
        <p className="mt-1.5 text-[15px] leading-relaxed text-[var(--dim)]">只输入英文，释义、音标、词性、例句与词根会自动补全。</p>
      </header>
      <section className={card} aria-label="添加单词">
        <div className="flex gap-2.5">
          <input {...FIELDS.addWord.word} aria-label="英文单词" value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()}
            placeholder="serendipity" autoCapitalize="none" autoCorrect="off" className="min-w-0 flex-1 rounded-[12px] border border-transparent bg-[var(--fill)] px-4 py-3 text-[17px]" />
          <button className={`${btn} shrink-0 bg-[var(--accent)] px-6 text-white`} disabled={add.isPending} onClick={submit}>{add.isPending ? "添加中…" : "添加"}</button>
        </div>
        {err && <p role="alert" className="mt-2.5 text-sm text-[var(--danger)]">{err}</p>}
        {words.length === 0 && suggestions.length > 0 && (
          <div className="mt-4"><p className="text-[13px] text-[var(--dim)]">点一个试试</p>
            <div className="mt-2 flex flex-wrap gap-2">{suggestions.map((s) => <button key={s} aria-label={`添加 ${s}`} onClick={() => add.mutate(s)} className="rounded-full bg-[var(--fill-2)] px-3.5 py-2 text-sm font-medium">{s}</button>)}</div></div>
        )}
        {last && <WordDetail w={last} speak={speak} notify={notify} invalidate={invalidate} allWords={words} />}
      </section>

      <section className={`${card} !p-0`}>
        <div className="grid grid-cols-4 divide-x divide-[var(--border)] text-center">
          {[["今日练习", stats.todayCount], ["正确率", `${acc}%`], ["待复习", stats.due], ["已掌握", `${stats.mastered}/${stats.total}`]].map(([l, v]) => (
            <div key={l as string} className="px-1 py-4">
              <div className="text-[28px] font-semibold leading-none tabular-nums">{v}</div>
              <div className="mt-1.5 text-[12px] text-[var(--dim)]">{l}</div>
            </div>
          ))}
        </div>
        <p className="border-t border-[var(--border)] px-5 py-2.5 text-center text-[13px] text-[var(--dim)]">
          连续学习 {stats.streakDays} 天 · 错题本 {stats.wrongBook} 个 · 词库 {stats.total} 词
          {audioCached.total > 0 && <><br />{audioCached.done >= audioCached.total ? `全部 ${audioCached.total} 个单词读音已本地缓存，点播不用等云端` : audioCached.failed > 0 ? `单词读音已本地缓存 ${audioCached.done}/${audioCached.total}，${audioCached.failed} 个没缓存上，刷新页面自动重试` : `正在本地缓存单词读音 ${audioCached.done}/${audioCached.total}…`}</>}
        </p>
      </section>
      <DailyWordsCard speak={speak} notify={notify} invalidate={invalidate} />
      <AnalysisSummaryCard go={go} />
      <HomePathCard go={go} />
      <section className={card}>
        <div className="flex items-center justify-between text-sm">
          <span className="text-[15px] font-semibold">今日目标 <span className="font-serif">{stats.todayCount} / {stats.dailyGoal}</span></span>
          <span className="flex gap-1">{[10, 20, 30, 50].map((g) => <GoalBtn key={g} g={g} cur={stats.dailyGoal} invalidate={invalidate} />)}</span>
        </div>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[var(--border)]"><div className="h-full bg-[var(--accent)] transition-all"style={{ width: `${Math.min(100, (stats.todayCount / stats.dailyGoal) * 100)}%`}} /></div>
        <p className="mt-1 text-xs text-[var(--dim)]">{stats.todayCount >= stats.dailyGoal ? "今日目标达成": `还差 ${stats.dailyGoal - stats.todayCount} 题`} · 遗忘预测：{forecast.map((f, i) => `${i === 0 ? "今天": f.day.slice(5)}到期${f.due}`).join("· ")}</p>
        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          <button aria-label="切换美音英音"className={`${btn} bg-[var(--fill-2)] px-3 py-2`} onClick={() => { voicePref.accent = voicePref.accent === "us"? "uk": "us"; localStorage.setItem("accent", voicePref.accent); force((x) => x + 1); notify(voicePref.accent === "us"? "已切美音": "已切英音"); }}>{voicePref.accent === "us" ? "美音" : "英音"}</button>{voicePref.accent === "uk"&& <span className="self-center text-xs text-[var(--dim)]">发音为英音；词条音标标注的是美式音标</span>}
          <button aria-label="切换慢速发音"className={`${btn} px-3 py-2 ${voicePref.slow ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`} onClick={() => { voicePref.slow = !voicePref.slow; localStorage.setItem("slowVoice", voicePref.slow ? "1": "0"); force((x) => x + 1); }}> 慢速{voicePref.slow ? "开" : "关"}</button>
        </div>
      </section>
      <ReminderCard reminder={reminder} due={stats.due} go={go} onRescue={onRescue} notify={notify} invalidate={invalidate} />
      <RescueCard notify={notify} onRescue={onRescue} />
      <QuickEntries go={go} />
      <RecommendWords words={words} notify={notify} invalidate={invalidate} />
      <button className={`${btn} w-full bg-[var(--accent)] py-4 text-lg text-white`} onClick={goPractice} disabled={words.length === 0}>
        {words.length === 0 ? "先加几个单词再练习": `开始今日练习 · ${stats.due} 词待复习`}
      </button>
      <PortableListen words={words} speak={speak} />
      {words.length > 0 && (
        <section className={card}>
          <h2>最近加入</h2>
          <ul className="mt-2 divide-y divide-[var(--border)]">
            {words.slice(0, 6).map((w) => (
              <li key={w.id} className="flex items-center gap-2 py-2">
                <div className="min-w-0 flex-1"><span className="font-serif text-lg font-semibold">{w.word}</span> <span className="text-sm text-[var(--dim)]">{w.phonetic} {posOf(w)}</span><div className="truncate text-sm">{meaningOf(w)}</div></div>
                <button aria-label={`播放 ${w.word} 发音`} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]" onClick={() => speak(w.word)}><Volume2 size={18} /></button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function GoalBtn({ g, cur, invalidate }: { g: number; cur: number; invalidate: () => void }) {
  const mut = useMutation({ mutationFn: () => api.setDailyGoal({ goal: g }), onSuccess: invalidate, onError: () => {} });
  return <button aria-label={`每日目标 ${g} 题`} onClick={() => mut.mutate()} className={`rounded-full px-2.5 py-1 text-xs ${cur === g ? "bg-[var(--accent)] text-white": "bg-[var(--fill-2)]"}`}>{g}</button>;
}

// 分级荐词（学习路径）：按考试级别推高频词，点一个识别加入
function RecommendWords({ words, notify, invalidate }: { words: Word[]; notify: (m: string) => void; invalidate: () => void }) {
  const [level, setLevel] = useState("四级");
  const [recs, setRecs] = useState<{ word: string; meaning: string }[]>([]);
  const rec = useMutation({ mutationFn: () => api.recommendWords({ level, count: 10 }), onSuccess: (r) => setRecs(r.words), onError: (e) => notify(e instanceof Error ? e.message : "荐词失败") });
  const add = useMutation({ mutationFn: (w: string) => api.addWord({ word: w, meaning: ""}), onSuccess: (r) => { notify(r.message); setRecs((s) => s.filter((x) => x.word !== r.word?.word)); invalidate(); }, onError: () => notify("加入失败") });
  return (
    <section className={card}>
      <h2 className="font-semibold"> 分级荐词</h2>
      <p className="text-sm text-[var(--dim)]">选一个级别，为你推荐词库里还没有的高频词。</p>
      <div className="mt-2 flex gap-2">
        <select aria-label="荐词级别"value={level} onChange={(e) => setLevel(e.target.value)} className="min-w-0 flex-1 rounded-2xl border border-[var(--border)] bg-[var(--fill-2)] px-3 py-3">
          {["小学", "初中", "高中", "四级", "六级", "考研", "雅思", "托福", "GRE"].map((l) => <option key={l} value={l}>{l}</option>)}
        </select>
        <button className={`${btn} shrink-0 bg-[var(--accent)] text-white`} disabled={rec.isPending} onClick={() => rec.mutate()}>{rec.isPending ? "推荐中…": "推荐 10 个"}</button>
      </div>
      {recs.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{recs.filter((r) => !words.some((w) => w.word.toLowerCase() === r.word.toLowerCase())).map((r) => (
        <button key={r.word} aria-label={`加入推荐词 ${r.word}`} disabled={add.isPending} onClick={() => add.mutate(r.word)} className="rounded-full bg-[var(--accent-soft)] px-3 py-2 text-sm font-medium text-[var(--accent)]"><b>{r.word}</b> {r.meaning} ＋</button>
      ))}</div>}
    </section>
  );
}

const PART_STYLE: Record<string, string> = {
  prefix: "bg-[var(--gold-soft)] text-[var(--gold)] border-[var(--gold)]",
  root: "bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]",
  suffix: "bg-[var(--warn-soft)] text-[var(--warn)] border-[var(--warn)]",
  other: "bg-[var(--fill-2)] text-[var(--dim)] border-[var(--border)]",
};
const PART_LABEL: Record<string, string> = { prefix: "前缀", root: "词根", suffix: "后缀", other: "成分"};
// 拆解块：trans(横过) + port(搬运) 式彩色拼块
function RootParts({ w, maskRoot = false }: { w: Word; maskRoot?: boolean }) {
  if (!w.rootParts.length) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {w.rootParts.map((part, i) => (
        <span key={i} className="inline-flex items-center gap-1">
          {i > 0 && <span className="text-[var(--dim)]">+</span>}
          <span className={`rounded-lg border px-2 py-1 text-sm ${PART_STYLE[part.type] ?? PART_STYLE.other}`}>
            <b className="font-serif">{maskRoot && part.type === "root"? "？": part.text}</b>
            <span className="ml-1 text-xs">{PART_LABEL[part.type] ?? "成分"}{part.meaning && !(maskRoot && part.type === "root") ? `·${part.meaning}`: ""}</span>
          </span>
        </span>
      ))}
    </span>
  );
}

function WordDetail({ w, speak, notify, invalidate, allWords }: { w: Word; speak: SpeakFn; notify?: (m: string) => void; invalidate?: () => void; allWords?: Word[] }) {
  return (
    <div className="mt-4 rounded-2xl bg-[var(--fill-2)] p-4">
      <div className="flex items-center gap-3">
        <span className="font-serif text-3xl font-semibold">{w.word}</span>
        <span className="text-[var(--dim)]">{w.phonetic} {posOf(w)}</span>
        <button aria-label={`播放 ${w.word} 发音`} className="ml-auto rounded-full bg-[var(--accent)] px-4 py-2 text-white"onClick={() => speak(w.word)}>发音</button>
      </div>
      <p className="mt-2 text-lg">{meaningOf(w)} <FreqBadges w={w} /></p>
      <SyllableBlock w={w} speak={speak} />
      <WordImage w={w} notify={notify} invalidate={invalidate} />
      <ShadowRead w={w} speak={speak} notify={notify} />
      {w.example && <p className="mt-2 text-sm">{w.example} <button aria-label="播放例句"className="ml-1 rounded-full bg-[var(--accent-soft)] px-2 py-1 text-[var(--accent)]" onClick={() => speak(w.example)}><Volume2 size={16} className="inline-block align-[-2px]" /></button><br /><span className="text-[var(--dim)]">{w.exampleCn}</span></p>}
      {w.rootParts.length > 0 && (
        <div className="mt-3 rounded-2xl border border-[var(--accent)] p-3">
          <p className="text-xs font-semibold text-[var(--dim)]"> 词根拆解{ w.rootKey ? `· 词根 ${w.rootKey}${w.rootMeaning ? `（${w.rootMeaning}）`: ""}`: ""}</p>
          <div className="mt-2"><RootParts w={w} /></div>
          {w.rootMnemonic && <p className="mt-2 text-sm"> 联想记忆：{w.rootMnemonic}</p>}
          {w.rootOrigin && <p className="mt-1 text-xs text-[var(--dim)]">词源：{w.rootOrigin}</p>}
          {allWords && w.rootKey && (() => {
            const fam = allWords.filter((x) => x.rootKey === w.rootKey && x.id !== w.id);
            return fam.length ? <p className="mt-2 text-sm"> 同根家族：{fam.map((x) => `${x.word}（${meaningOf(x)}）`).join("、")}</p> : null;
          })()}
          {w.rootFamily.length > 0 && <p className="mt-1 text-sm text-[var(--dim)]">同根词扩展：{w.rootFamily.map((f) => `${f.word} ${f.meaning}`).join("、")}</p>}
        </div>
      )}
      <HookBlock w={w} notify={notify} invalidate={invalidate} />
      {w.root && <p className="mt-2 text-sm text-[var(--dim)]"> {w.root}</p>}
      {w.synonyms.length > 0 && <p className="mt-1 text-sm text-[var(--dim)]">近义：{w.synonyms.join("、")}</p>}
      {w.collocations.length > 0 && <p className="mt-1 text-sm text-[var(--dim)]">搭配：{w.collocations.join("；")}</p>}
      {w.derivatives.length > 0 && <p className="mt-1 text-sm text-[var(--dim)]">派生：{w.derivatives.join("；")}</p>}
    </div>
  );
}

// 图片记词：生成插图帮记忆
function WordImage({ w, notify, invalidate }: { w: Word; notify?: (m: string) => void; invalidate?: () => void }) {
  const [url, setUrl] = useState(w.imageUrl);
  const gen = useMutation({ mutationFn: (regen: boolean) => api.wordImage({ id: w.id, regenerate: regen }), onSuccess: (r) => { setUrl(r.url); invalidate?.(); }, onError: (e) => notify?.(e instanceof Error ? e.message : "生成图片失败") });
  useEffect(() => setUrl(w.imageUrl), [w.imageUrl]);
  if (url) return (
    <div className="mt-3">
      <img src={url} alt={`${w.word} 图片记词插图`} className="mx-auto max-h-56 w-auto rounded-2xl object-contain"/>
      <button aria-label="换一张图片"className={`${btn} mt-2 w-full bg-[var(--fill-2)] text-sm`} disabled={gen.isPending} onClick={() => gen.mutate(true)}>{gen.isPending ? "生成中…": "换一张"}</button>
    </div>
  );
  return <button aria-label={`生成 ${w.word} 图片记词`} className={`${btn} mt-3 bg-[var(--fill-2)] px-3 py-2 text-sm`} disabled={gen.isPending} onClick={() => gen.mutate(false)}>{gen.isPending ? "生成中…": "图片记词"}</button>;
}

// 跟读：录自己的声音，和标准发音对比回放
function ShadowRead({ w, speak, notify }: { w: Word; speak: SpeakFn; notify?: (m: string) => void }) {
  const [recording, setRecording] = useState(false);
  const [mine, setMine] = useState("");
  const recRef = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const toggle = async () => {
    if (recording) { recRef.current?.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream); recRef.current = rec; chunks.current = [];
      rec.ondataavailable = (e) => chunks.current.push(e.data);
      rec.onstop = () => { setRecording(false); stream.getTracks().forEach((t) => t.stop()); setMine(URL.createObjectURL(new Blob(chunks.current, { type: rec.mimeType || "audio/webm"}))); };
      rec.start(); setRecording(true);
    } catch { notify?.("录音不可用：需要麦克风权限，或此浏览器不支持录音"); }
  };
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
      <span className="font-semibold"> 跟读</span>
      <button aria-label="听标准发音"className={`${btn} bg-[var(--fill-2)] px-3 py-2`} onClick={() => speak(w.word)}>标准音</button>
      <button aria-label={recording ? "停止录音": "开始跟读录音"} className={`${btn} px-3 py-2 ${recording ? "bg-[var(--danger)] text-white" : "bg-[var(--fill-2)]"}`} onClick={() => void toggle()}>{recording ? "停止": "录我的"}</button>
      {mine && <audio aria-label="播放我的录音"controls src={mine} className="h-10 max-w-[180px]"/>}
    </div>
  );
}

// 随身听：循环播放词库发音
function PortableListen({ words, speak }: { words: Word[]; speak: SpeakFn }) {
  const [playing, setPlaying] = useState(false);
  const [idx, setIdx] = useState(0);
  const stopRef = useRef(false);
  const stop = () => { stopRef.current = true; setPlaying(false); if (currentAudio) { const a = currentAudio; currentAudio = null; a.pause(); } };
  const start = async () => {
    if (!words.length || playing) return;
    stopRef.current = false; setPlaying(true);
    let i = idx;
    // 按句播完再切下一个：等 speak 真正播完，不再 6 秒硬切长例句
    while (!stopRef.current) {
      const w = words[i % words.length];
      if (!w) break;
      setIdx(i % words.length);
      await speak(`${w.word}. ${w.example || w.word}`);
      if (stopRef.current) break;
      await new Promise((r) => setTimeout(r, 600));
      i++;
    }
    setPlaying(false);
  };
  useEffect(() => () => { stopRef.current = true; }, []);
  if (!words.length) return null;
  const cur = words[idx % words.length];
  return (
    <section className={card}>
      <div className="flex items-center gap-3">
        <button aria-label={playing ? "停止随身听": "开始随身听"} className={`${btn} bg-[var(--accent)] text-white`} onClick={playing ? stop : () => void start()}>{playing ? "停止": "随身听"}</button>
        <div className="min-w-0"><div className="truncate font-semibold">{playing && cur ? `${cur.word} · ${meaningOf(cur)}`: "循环朗读词库单词+例句"}</div>
        <div className="text-xs text-[var(--dim)]">每句播完再切下一句，循环播放</div></div>
      </div>
    </section>
  );
}

const MODES: [Mode, string][] = [["scramble", "打乱拼写"], ["cnToEn", "中译英"], ["type", "键盘默写"], ["choice", "中译英选择"], ["wordChoice", "看词选义"], ["listenChoice", "听音选义"], ["listenType", "听写"], ["cloze", "句子挖空"], ["flash", "熟悉度卡片"]];
const SCOPES: [Scope, string][] = [["due", "今日计划"], ["wrong", "错题本"], ["new", "新词"], ["all", "全部"]];

function Practice({ words, sentences, speak, notify, invalidate, go, rescue }: { words: Word[]; sentences: Sentence[]; speak: SpeakFn; notify: (m: string) => void; invalidate: () => void; go: (t: Tab, focus?: "camp"| "examples") => void; rescue: { ids: number[]; key: number; label?: string; returnTab?: Tab } | null }) {
  const [mode, setMode] = useState<Mode>("scramble");
  const [difficulty, setDifficulty] = useState<Difficulty>(() => {
    const d = typeof localStorage !== "undefined"? localStorage.getItem("scrambleDifficulty") : null;
    return d === "easy"|| d === "hard"? d : "normal";
  });
  const [scope, setScope] = useState<Scope>("due");
  const [size, setSize] = useState(10);
  const [queue, setQueue] = useState<Word[]>([]);
  const [pos, setPos] = useState(0);
  const [right, setRight] = useState(0);
  const [combo, setCombo] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [done, setDone] = useState(false);
  const [sprint, setSprint] = useState(false);
  const [timeLeft, setTimeLeft] = useState(0);
  const [requeued, setRequeued] = useState<Set<number>>(new Set());
  const [rescueMode, setRescueMode] = useState(false);
  // 优先队列混合客观题型轮换（答题走 recordAttempt 正常排期，mode 记实际题型）
  const MIXED: Mode[] = ["wordChoice", "scramble", "cnToEn", "choice", "type", "listenChoice", "cloze"];
  const queueLabel = rescue?.label || "优先队列";
  const curMode: Mode = rescueMode ? (MIXED[pos % MIXED.length] as Mode) : mode;
  const [savedSession, setSavedSession] = useState<null | { ids: number[]; pos: number; right: number; mode: Mode; scope: Scope; difficulty?: Difficulty; rescue?: boolean }>(() => {
    try { const s = localStorage.getItem("practiceSession"); return s ? JSON.parse(s) : null; } catch { return null; }
  });
  const record = useMutation({ mutationFn: async (a: { wordId: number; correct: boolean; grade: number; hinted: boolean; errorKind: string; modeUsed: Mode }) => {
    const r = await recordWithRetry(() => api.recordAttempt({ wordId: a.wordId, mode: a.modeUsed, correct: a.correct, grade: a.grade, hinted: a.hinted, today: todayStr(), errorKind: a.errorKind }), notify);
    if (!r) throw new Error("record failed");
    return r;
  }, onSettled: invalidate, onError: () => {} });
  // 中断恢复：本轮进度存本机，刷新/切走回来能接着练
  useEffect(() => {
    if (queue.length && !done) localStorage.setItem("practiceSession", JSON.stringify({ ids: queue.map((w) => w.id), pos, right, mode, scope, difficulty, rescue: rescueMode }));
    if (done) localStorage.removeItem("practiceSession");
  }, [queue, pos, right, mode, scope, difficulty, done, rescueMode]);
  // 限时冲刺倒计时
  useEffect(() => {
    if (!sprint || !queue.length || done || timeLeft <= 0) return;
    const t = setTimeout(() => { if (timeLeft === 1) { setDone(true); notify("时间到，本轮结束"); } setTimeLeft(timeLeft - 1); }, 1000);
    return () => clearTimeout(t);
  }, [sprint, queue.length, done, timeLeft, notify]);

  const poolFor = (s: Scope) => {
    if (s === "due") { const endToday = new Date(`${todayStr()}T23:59:59`).getTime(); const due = words.filter((w) => w.dueAt <= endToday && !w.mastered).sort((a, b) => a.retrievability - b.retrievability || a.dueAt - b.dueAt); const fresh = words.filter((w) => w.correctCount + w.wrongCount === 0); return [...due, ...fresh.filter((f) => !due.includes(f))]; }
    if (s === "wrong") return words.filter((w) => w.wrongCount > 0 && !w.mastered).sort((a, b) => b.wrongCount - a.wrongCount || a.retrievability - b.retrievability);
    if (s === "new") return words.filter((w) => w.correctCount + w.wrongCount === 0);
    return words;
  };
  const startRescueQueue = (ids: number[]) => {
    const q = ids.map((id) => words.find((w) => w.id === id)).filter((w): w is Word => !!w);
    if (!q.length) { notify("优先队列是空的，先回首页看积压"); return; }
    setRescueMode(true); setQueue(q); setPos(0); setRight(0); setCombo(0); setBestCombo(0);
    setDone(false); setRequeued(new Set()); setSprint(false); setSavedSession(null);
    void prefetchAudio(q.map((w) => w.word)); void prefetchAudio(q.map((w) => meaningOf(w)), "zh");
  };
  const rescueKeyRef = useRef(0);
  useEffect(() => {
    if (rescue && rescue.key !== rescueKeyRef.current && words.length) {
      rescueKeyRef.current = rescue.key;
      startRescueQueue(rescue.ids);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rescue, words.length]);
  const start = () => {
    setRescueMode(false);
    const pool = poolFor(scope);
    if (!pool.length) { notify(scope === "due"? "今天没有到期要复习的，换个范围或加新词": "这个范围还没有单词"); return; }
    const q = (scope === "due"|| scope === "wrong") && !sprint ? pool.slice(0, size) : shuffle(pool).slice(0, sprint ? 50 : size); // 到期/错题按可提取率从低到高，最快忘的先练
    setQueue(q); setPos(0); setRight(0); setCombo(0); setBestCombo(0); setDone(false); setRequeued(new Set());
    setTimeLeft(sprint ? 60 : 0); setSavedSession(null);
    void prefetchAudio(q.map((w) => w.word)); void prefetchAudio(q.map((w) => meaningOf(w)), "zh");
  };
  const resume = () => {
    if (!savedSession) return;
    const q = savedSession.ids.map((id) => words.find((w) => w.id === id)).filter((w): w is Word => !!w);
    if (!q.length) { setSavedSession(null); localStorage.removeItem("practiceSession"); return; }
    setMode(savedSession.mode); setScope(savedSession.scope); setRescueMode(!!savedSession.rescue);
    if (savedSession.difficulty) setDifficulty(savedSession.difficulty);
    setQueue(q); setPos(Math.min(savedSession.pos, q.length - 1)); setRight(savedSession.right);
    setCombo(0); setBestCombo(0); setDone(false); setSavedSession(null);
    void prefetchAudio(q.map((w) => w.word)); void prefetchAudio(q.map((w) => meaningOf(w)), "zh");
  };
  const cur = queue[pos];
  const answer = (correct: boolean, grade = correct ? 2 : 0, assisted = false, errorKind = "") => {
    if (!cur) return;
    record.mutate({ wordId: cur.id, correct, grade, hinted: assisted, errorKind, modeUsed: curMode });
    // 用了提示/第二次才对：算答对，但连对不涨（同样不记连对、不记掌握）
    if (correct) { setRight((r) => r + 1); if (!assisted) setCombo((c) => { const n = c + 1; setBestCombo((b) => Math.max(b, n)); return n; }); }
    else {
      setCombo(0);
      // 答错的词本轮末尾再出现一次（ Learn 式），只重现一次防死循环
      if (!requeued.has(cur.id)) { setRequeued((s) => new Set(s).add(cur.id)); setQueue((q) => [...q, cur]); }
    }
  };
  const next = () => { if (pos + 1 >= queue.length) setDone(true); else setPos(pos + 1); };

  if (!queue.length || done) return (
    <div className="space-y-4">
      <section className={card}>
        <h2>练习模式</h2>
        <div className="mt-2 grid grid-cols-2 gap-2">{MODES.map(([m, l]) => <button key={m} aria-label={l} onClick={() => setMode(m)} className={`${btn} ${mode === m ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`}>{l}</button>)}</div>
        {mode === "cnToEn" && <p className="mt-2 text-sm text-[var(--dim)]">给你中文意思，你把英文写出来；判改讲解非常详细，近义词写对也算对。</p>}
        {mode === "scramble" && <p className="mt-2 text-sm text-[var(--dim)]">每个单词先自动读一遍，点字母会念字母音；拼对后读两遍英文加一遍中文，不自动跳下一题。</p>}
        {mode === "scramble"&& (
          <>
            <h2 className="mt-4 font-semibold">打乱拼写难度（干扰字母）</h2>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {([["easy", "简单", "无干扰，字母全是单词里的"], ["normal", "普通", "混入 3~5 个干扰字母"], ["hard", "困难", "混入更多干扰字母"]] as [Difficulty, string, string][]).map(([d, l, desc]) => (
                <button key={d} aria-label={`难度${l}`} onClick={() => { setDifficulty(d); localStorage.setItem("scrambleDifficulty", d); }}
                  className={`${btn} px-2 ${difficulty === d ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`}>{l}<span className="block text-xs font-normal text-[var(--dim)]">{desc}</span></button>
              ))}
            </div>
          </>
        )}
        <h2 className="mt-4 font-semibold">学习范围</h2>
        <div className="mt-2 grid grid-cols-4 gap-2">{SCOPES.map(([s, l]) => <button key={s} aria-label={l} onClick={() => setScope(s)} className={`${btn} px-2 ${scope === s ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`}>{l}<span className="block text-xs font-normal text-[var(--dim)]">{poolFor(s).length} 词</span></button>)}</div>
        <h2 className="mt-4 font-semibold">每轮题数</h2>
        <div className="mt-2 flex gap-2">{[5, 10, 20, 50].map((n) => <button key={n} aria-label={`${n} 题`} onClick={() => setSize(n)} className={`${btn} flex-1 ${size === n ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`}>{n}</button>)}</div>
        <button aria-label="限时冲刺开关"onClick={() => setSprint(!sprint)} className={`${btn} mt-4 w-full ${sprint ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`}> 限时冲刺 60 秒{sprint ? "（开：不限题数，拼手速）": "（关）"}</button>
        {savedSession && !done && (
          <div className="mt-4 rounded-2xl bg-[var(--gold-soft)] p-4 text-center">
            <p className="font-semibold">上次练到第 {savedSession.pos + 1} / {savedSession.ids.length} 题</p>
            <div className="mt-2 flex gap-2">
              <button className={`${btn} flex-1 bg-[var(--accent)] text-white`} onClick={resume}>接着练</button>
              <button className={`${btn} flex-1 bg-[var(--fill-2)]`} onClick={() => { setSavedSession(null); localStorage.removeItem("practiceSession"); }}>放弃重开</button>
            </div>
          </div>
        )}
        {done && <div className="mt-4 rounded-2xl bg-[var(--accent-soft)] p-4 text-center"><div className="text-2xl font-semibold">{rescueMode ? `${queueLabel}完成 `: "本轮 "}{right} / {queue.length} 对</div><p className="text-sm text-[var(--dim)]">正确率 {queue.length ? Math.round((right / queue.length) * 100) : 0}% · 最高连对 {bestCombo} · 答错的已进错题本并按遗忘曲线排期</p>
          {rescue?.returnTab && <button aria-label="回学习路径看进度" className={`${btn} mt-3 bg-[var(--accent)] text-white`} onClick={() => go(rescue.returnTab as Tab)}>回学习路径看进度</button>}</div>}
        <button className={`${btn} mt-4 w-full bg-[var(--accent)] py-4 text-lg text-white`} onClick={start}>{done ? "再来一轮": "开始练习"}</button>
      </section>
      <section className={card}>
        <button aria-label="进入语境辨析" className="no-scale flex w-full items-center gap-3.5 text-left" onClick={() => go("context")}>
          <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[8px] bg-[var(--accent-soft)] text-[var(--accent)]"><Scale size={17} strokeWidth={1.9} /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-[16px] font-medium leading-snug">语境辨析</span>
            <span className="mt-0.5 block text-[13px] text-[var(--dim)]">多义词在句中是哪个意思、搭配跟谁才成立</span>
          </span>
          <ChevronRight size={17} className="shrink-0 text-[var(--dim)]" />
        </button>
      </section>
      <StressPractice speak={speak} notify={notify} invalidate={invalidate} />
      <QuickEntries go={go} />
    </div>
  );
  if (!cur) return null;
  return (
    <div className="space-y-4">
      <div>
        <div className="flex justify-between text-sm text-[var(--dim)]"><span>{rescueMode ? `${queueLabel}进度 ${pos} / ${queue.length} 已完成 · `: ""}第 {pos + 1} / 共 {queue.length} 题{sprint ? `· ${timeLeft}秒`: ""}</span><span>{combo >= 2 ? `连对 ${combo}`: ""} 已对 {right}</span></div>
        <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-[var(--border)]"><div className="h-full bg-[var(--accent)] transition-all"style={{ width: `${((pos) / queue.length) * 100}%`}} /></div>
      </div>
      <Question key={`${cur.id}-${pos}-${curMode}-${difficulty}`} w={cur} all={words} sentences={sentences} mode={curMode} difficulty={difficulty} speak={speak} onAnswer={answer} onNext={next} />
      <button className={`${btn} w-full bg-[var(--fill-2)] text-[var(--dim)]`} onClick={() => { setQueue([]); setDone(false); setRescueMode(false); }}>结束本轮</button>
    </div>
  );
}

function Question({ w, all, sentences, mode, difficulty, speak, onAnswer, onNext }: { w: Word; all: Word[]; sentences: Sentence[]; mode: Mode; difficulty: Difficulty; speak: SpeakFn; onAnswer: (c: boolean, g?: number, assisted?: boolean, errorKind?: string) => void; onNext: () => void }) {
  const [feedback, setFeedback] = useState<""| "right"| "wrong">("");
  const [showAnswer, setShowAnswer] = useState(false);
  const [assisted, setAssisted] = useState(false);
  const [teach, setTeach] = useState("");
  const replayRight = async () => { await speak(w.word); await speak(w.word); await speak(meaningOf(w), { lang: "zh" }); };
  const finish = (correct: boolean, grade?: number, usedHelp = false, errorKind = "") => {
    if (feedback) return;
    if (usedHelp) setAssisted(true);
    const kind = correct ? "": errorKind || (mode.startsWith("listen") ? "听力错": mode === "choice"|| mode === "wordChoice"|| mode === "cnToEn"? "词义混淆": "拼写错");
    setFeedback(correct ? "right": "wrong"); onAnswer(correct, grade, usedHelp, kind);
    if (correct && (mode === "scramble" || mode === "cnToEn")) {
      // 拼对/译对：读两遍英文读音加一遍中文，不自动跳转，自己点下一题
      void replayRight();
    } else if (correct) setTimeout(onNext, 1100);
  };
  const options = useMemo(() => {
    // 干扰项优先同词性、释义长度相近的词，不再一眼能排除
    const seenLabel = new Set([mode === "choice"? w.word.toLowerCase() : meaningOf(w)]);
    const cand = all.filter((x) => {
      if (x.id === w.id) return false;
      // 排除近义多解：干扰词是目标词近义词、或释义与目标词重合的不要，免得两个都对
      if (isSynonymPair(w, x)) return false;
      // 释义部分重叠也排除：中译英时两个词都贴合中文、看词选义时两个释义都对，都会双解
      if (meaningOverlap(w.meaning, x.meaning)) return false;
      const label = mode === "choice"? x.word.toLowerCase() : meaningOf(x);
      if (seenLabel.has(label)) return false;
      seenLabel.add(label);
      return true;
    }).map((x) => ({
      x, score: (x.pos && x.pos === w.pos ? 0 : 2) + Math.abs(x.meaning.length - w.meaning.length) / 20 + Math.random(),
    })).sort((a, b) => a.score - b.score).slice(0, 3).map((c) => c.x);
    return shuffle([w, ...cand]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w.id, mode]);
  // 听力/卡片题自动播发音（已预取，秒播）
  useEffect(() => {
    if (mode === "listenChoice"|| mode === "listenType"|| mode === "flash"|| mode === "scramble") void speak(w.word);
    if (mode === "scramble") preloadLetterAudio();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w.id, mode]);
  // 桌面键盘 1-4 选选项
  useEffect(() => {
    if (!(mode === "choice"|| mode === "wordChoice"|| mode === "listenChoice")) return;
    const h = (e: KeyboardEvent) => { const n = parseInt(e.key, 10); const o = options[n - 1]; if (o && !feedback) finish(o.id === w.id); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });
  const clozeSentence = useMemo(() => {
    // 只选真的能挖空的句子（is good at 也算 be good at 的句子）；挖不空的句子不用，免得答案明摆着
    const fromBank = sentences.find((s) => blankTarget(s.en, w.word) !== s.en);
    const en = fromBank?.en || w.example; const cn = fromBank?.cn || w.exampleCn;
    const blanked = blankTarget(en, w.word);
    return { en: blanked !== en ? blanked : "______", cn, raw: en, hasBlank: blanked !== en };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w.id]);

  // 防泄答案（答前）：选择/挖空/听力/打乱/默写题头不给发音（听力题的大喇叭就是题目本身，保留），
  // 例句不给朗读（朗读会把挖空的词念出来），中文翻译锁定（选择/挖空/听力/看词/卡片未翻面），
  // 音标只在打乱/默写给（拼写线索）；答后或翻面后全部解锁，中英对照完整显示。
  const answered = !!feedback || showAnswer;
  const wordVisible = mode === "wordChoice"|| mode === "flash"|| answered;
  const canHear = wordVisible || mode === "scramble"; // 打乱拼写先自动读一遍，发音按钮也解锁
  const cnLockedModes: Mode[] = ["choice", "cloze", "listenChoice", "listenType", "wordChoice", "flash"];
  const cnVisible = answered || !cnLockedModes.includes(mode);
  const metaRow = () => (
    <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
      <span className="rounded-full bg-[var(--gold-soft)] px-3 py-1.5 text-sm font-semibold text-[var(--gold)]">词性 {posOf(w) || "待补"}</span>
      {/^[A-Z]/.test(w.word) && <span className="rounded-full bg-[var(--warn-soft)] px-3 py-1.5 text-sm font-semibold text-[var(--warn)]">首字母大写（月份/星期/专有名词）</span>}
      {(mode === "scramble"|| mode === "type"|| answered) && w.phonetic && <span className="rounded-full bg-[var(--fill-2)] px-3 py-1.5 text-sm text-[var(--dim)]">音标 {w.phonetic}</span>}
      {canHear
        ? <button aria-label="播放发音"className="rounded-full bg-[var(--accent)] px-4 py-1.5 font-semibold text-white active:scale-[.98]"onClick={() => speak(w.word)}>发音</button>
        : <span className="rounded-full bg-[var(--fill-2)] px-3 py-1.5 text-sm text-[var(--dim)]"> 发音答后解锁</span>}
    </div>
  );
  // 例句中英对照（所有模式）：英文例句 + 中文翻译。答前英文目标词挖空、无朗读、中文翻译按模式锁定；
  // 答后完整高亮 + 中文翻译 + 朗读一起解锁。
  const exampleBlock = (w.example || w.exampleCn) ? (
    <div className="mt-3 rounded-2xl bg-[var(--fill-2)] p-3 text-center">
      <p className="text-xs font-semibold text-[var(--dim)]"> 例句 · 中英对照</p>
      {w.example && (
        <p className="mt-1 text-base leading-relaxed">
          {wordVisible ? <Highlighted text={w.example} targets={[w.word]} /> : blankTarget(w.example, w.word)}
          {canHear && <button aria-label="播放例句"className="ml-1 rounded-full bg-[var(--accent-soft)] px-2 py-1 text-[var(--accent)]" onClick={() => speak(w.example)}><Volume2 size={16} className="inline-block align-[-2px]" /></button>}
        </p>
      )}
      {w.exampleCn && (cnVisible
        ? <p className="mt-1 text-sm text-[var(--dim)]">{w.exampleCn}</p>
        : <p className="mt-1 text-sm text-[var(--dim)]"> 中文翻译答后显示（先自己想）</p>)}
    </div>
  ) : null;
  const header = (
    <>
      {mode !== "listenChoice"&& mode !== "listenType"&& mode !== "wordChoice"&& mode !== "flash"&& (
        <div className="text-center">
          <div className="text-2xl font-semibold">{meaningOf(w)}</div>
          {metaRow()}
          {mode === "cnToEn" && !answered
            ? (w.exampleCn ? <div className="mt-3 rounded-2xl bg-[var(--fill-2)] p-3"><p className="text-xs font-semibold text-[var(--dim)]">中文语境</p><p className="mt-1 text-base">{w.exampleCn}</p></div> : null)
            : mode !== "cloze" && exampleBlock}
        </div>
      )}
      {(mode === "wordChoice"|| mode === "flash") && (
        <div className="text-center">
          <div className="font-serif text-4xl font-semibold">{w.word}</div>
          {metaRow()}
          {exampleBlock}
        </div>
      )}
      {(mode === "listenChoice"|| mode === "listenType") && (
        <div className="text-center">
          <button aria-label="播放发音听题"className="flex h-[72px] w-[72px] items-center justify-center rounded-full bg-[var(--accent)] text-white"onClick={() => speak(w.word)}><Volume2 size={16} className="inline-block align-[-2px]" /></button>
          {metaRow()}
          <p className="mt-2 text-sm text-[var(--dim)]">点播放听发音{mode === "listenChoice"? "，选出意思": "，拼出单词"}</p>
          {exampleBlock}
        </div>
      )}
      {mode === "cloze"&& (
        <div className="mt-3 rounded-2xl bg-[var(--fill-2)] p-3 text-center">
          <p className="text-xs font-semibold text-[var(--dim)]"> 例句 · 中英对照</p>
          <p className="mt-1 text-lg leading-relaxed">
            {feedback ? <Highlighted text={clozeSentence.raw} targets={[w.word]} /> : clozeSentence.en}
            {feedback && clozeSentence.raw && <button aria-label="播放例句"className="ml-1 rounded-full bg-[var(--accent-soft)] px-2 py-1 text-[var(--accent)]" onClick={() => speak(clozeSentence.raw)}><Volume2 size={16} className="inline-block align-[-2px]" /></button>}
          </p>
          {!clozeSentence.hasBlank && !feedback && <p className="mt-1 text-sm text-[var(--dim)]">根据上面的中文意思拼出这个词</p>}
          {clozeSentence.cn && (feedback
            ? <p className="mt-1 text-sm text-[var(--dim)]">{clozeSentence.cn}</p>
            : <p className="mt-1 text-sm text-[var(--dim)]"> 中文翻译答后显示（先自己想）</p>)}
        </div>
      )}
    </>
  );

  return (
    <section className={`${card} question-in transition-colors ${feedback === "right" ? "!bg-[var(--accent-soft)]" : feedback === "wrong" ? "!bg-[var(--danger-soft)]" : ""}`}>
      {header}
      <div className="mt-4">
        {mode === "scramble"&& <Scramble w={w} difficulty={difficulty} feedback={feedback} finish={finish} />}
        {mode === "cnToEn"&& <CnToEnAnswer w={w} feedback={feedback} finish={finish} onTeach={setTeach} />}
        {(mode === "type"|| mode === "listenType"|| mode === "cloze") && <TypeAnswer w={w} feedback={feedback} finish={finish} />}
        {(mode === "choice"|| mode === "wordChoice"|| mode === "listenChoice") && (
          <div className="grid gap-2">
            {options.length < 4 && <p className="text-center text-sm text-[var(--warn)]">词库里可用的干扰词不够，本题只有 {options.length} 个选项</p>}
            {options.map((o) => {
              const label = mode === "choice"? (/^[A-Z]/.test(w.word) ? o.word.charAt(0).toUpperCase() + o.word.slice(1) : o.word) // 专有名词题干扰项也大写，防唯一大写泄答案
                : meaningOf(o);
              const isRight = o.id === w.id;
              return <button key={o.id} aria-label={`选项 ${label}`} disabled={!!feedback}
                onClick={() => finish(isRight)}
                className={`${btn} text-left ${feedback && isRight ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`}>{label}</button>;
            })}
          </div>
        )}
        {mode === "flash"&& !showAnswer && <button className={`${btn} w-full bg-[var(--fill-2)]`} onClick={() => setShowAnswer(true)}>想一想，点开看意思</button>}
        {mode === "flash"&& showAnswer && (
          <div>
            <p className="text-center text-xl font-semibold">{meaningOf(w)}</p>
            {w.rootParts.length > 0 && <div className="mt-2 text-center"><RootParts w={w} />{w.rootMnemonic && <p className="mt-1 text-sm"> {w.rootMnemonic}</p>}</div>}
            {w.root && <p className="mt-2 text-center text-sm text-[var(--dim)]"> {w.root}</p>}
            <HookBlock w={w} compact />
            <div className="mt-4 grid grid-cols-4 gap-2">
              {([["不认识", 0, "bg-[var(--danger)]"], ["模糊", 1, "bg-[var(--warn)]"], ["认识", 2, "bg-[var(--gold)]"], ["熟练", 3, "bg-[var(--accent)]"]] as [string, number, string][]).map(([l, g, c]) => (
                <button key={g} aria-label={`自评${l}`} className={`${btn} ${c} px-1 text-white`} onClick={() => { onAnswer(g >= 2, g); onNext(); }}>{l}</button>
              ))}
            </div>
            <p className="mt-2 text-center text-xs text-[var(--dim)]">自评只排复习间隔、不记连对不记掌握（防自评刷掌握，掌握仍需练习连对 3 次）；不认识 10 分钟后重现</p>
          </div>
        )}
      </div>
      {answered && <SyllableBlock w={w} speak={speak} compact />}
      {answered && mode !== "flash" && <TeachPanel w={w} teach={teach || undefined}
        why={feedback === "right" ? `你答对了。${mode === "scramble" ? "字母顺序、大小写都对。" : "这个中文意思对应的就是这个英文。"}把下面的拆解和例句再看一遍，记得更牢。`
          : `这题没答对，正确答案是 ${w.word}（${meaningOf(w)}）。别急，下面一步一步讲清这个词怎么拼、什么意思、怎么记，看完再点下一题。`} />}
      {feedback === "wrong"&& (
        <div className="mt-4 rounded-2xl bg-[var(--danger-soft)] p-3 text-center">
          <p>正确答案：<b className="font-serif text-xl">{w.word}</b> {w.phonetic} {posOf(w)} · {meaningOf(w)}
            <button aria-label={`播放 ${w.word} 发音`} className="ml-2 rounded-full bg-[var(--accent)] px-3 py-1 text-white"onClick={() => speak(w.word)}><Volume2 size={16} className="inline-block align-[-2px]" /></button></p>
          <div className="text-left"><HookBlock w={w} compact /></div>
          <button className={`${btn} mt-2 bg-[var(--accent)] text-white`} onClick={onNext}>下一题</button>
        </div>
      )}
      {feedback === "right"&& (mode === "scramble" || mode === "cnToEn" ? (
        <div className="mt-4 text-center">
          <p className="font-semibold text-[var(--accent)]">答对了{assisted ? "（用了提示/第二次才对，不记连对、不记掌握）" : ""}。正在读两遍英文加一遍中文，听完自己点下一题。</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button aria-label="再听一遍英文两遍加中文" className={`${btn} bg-[var(--fill-2)]`} onClick={() => void replayRight()}>再听一遍</button>
            <button aria-label="下一题" className={`${btn} bg-[var(--accent)] text-white`} onClick={onNext}>下一题</button>
          </div>
        </div>
      ) : <p className="mt-3 text-center font-semibold text-[var(--accent)]"> 答对了{assisted ? "（用了提示/第二次才对，不记连对、不记掌握）": ""}{mode !== "flash"? "，自动下一题": ""}</p>)}
      {!feedback && mode !== "flash"&& <button className={`${btn} mt-3 w-full bg-[var(--fill-2)] text-[var(--dim)]`} onClick={() => finish(false)}>跳过（算答错，进错题本）</button>}
    </section>
  );
}

const MAX_HINTS = 2; // 每题提示限次：不能一路点提示把完整词点出来还记连对/掌握
function Scramble({ w, difficulty, feedback, finish }: { w: Word; difficulty: Difficulty; feedback: string; finish: (c: boolean, g?: number, assisted?: boolean) => void }) {
  const target = w.word.replace(/[^a-zA-Z]/g, ""); // 大小写按词条：November 首字母 N 大写
  // 字母池 = 单词字母 + 干扰字母（普通/困难）；空格数仍等于单词长度
  const [pool] = useState(() => scramblePool(target, difficulty));
  const letters = pool.letters;
  const [picked, setPicked] = useState<number[]>([]);
  const [shake, setShake] = useState(false);
  const [tries, setTries] = useState(0);
  const [hintsUsed, setHintsUsed] = useState(0);
  const filled = picked.map((i) => letters[i]).join("");
  const pick = (i: number, viaHint = false) => {
    if (feedback || picked.includes(i)) return;
    playLetter(letters[i] as string); // 点每个字母念字母音（本地预下载，零请求）
    const nextPicked = [...picked, i]; setPicked(nextPicked);
    if (nextPicked.length === target.length) {
      const ok = nextPicked.map((x) => letters[x]).join("") === target;
      if (!ok && tries === 0) { setTries(1); setShake(true); setTimeout(() => { setShake(false); setPicked([]); }, 500); return; }
      if (!ok) { setShake(true); setTimeout(() => setShake(false), 500); }
      // 用过提示或第二次才拼对：不记连对、不记掌握
      finish(ok, undefined, viaHint || hintsUsed > 0 || tries > 0);
    }
  };
  const hint = () => {
    if (feedback || hintsUsed >= MAX_HINTS) return;
    const need = target[picked.length]; if (!need) return;
    const i = letters.findIndex((l, idx) => l === need && !picked.includes(idx));
    if (i >= 0) { setHintsUsed(hintsUsed + 1); pick(i, true); }
  };
  return (
    <div>
      <div className={`flex flex-wrap justify-center gap-1.5 ${shake ? "animate-[shake_.4s]": ""}`} style={shake ? { animation: "shake .4s"} : undefined}>
        {target.split("").map((_, i) => (
          <button key={i} aria-label={picked[i] !== undefined ? `退回字母 ${letters[picked[i] as number]}`: `空格 ${i + 1}`}
            onClick={() => { if (picked[i] !== undefined) playLetter(letters[picked[i] as number] as string); setPicked(picked.slice(0, i)); }}
            className={`h-14 w-11 rounded-xl border-2 text-2xl font-semibold ${picked[i] !== undefined ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "border-dashed border-[var(--border)]"}`}>
            {picked[i] !== undefined ? letters[picked[i] as number] : ""}
          </button>
        ))}
      </div>
      <style>{`@keyframes shake{0%,100%{transform:translateX(0)}25%{transform:translateX(-6px)}75%{transform:translateX(6px)}}`}</style>
      <div className="mt-4 flex flex-wrap justify-center gap-1.5">
        {letters.map((l, i) => (
          <button key={i} aria-label={`字母 ${l}`} disabled={picked.includes(i) || !!feedback} onClick={() => pick(i)}
            className="h-14 w-11 rounded-xl bg-[var(--fill-2)] border border-[var(--border)] text-2xl font-semibold disabled:opacity-25">{l}</button>
        ))}
      </div>
      <div className="mt-4 flex gap-2">
        <button className={`${btn} flex-1 bg-[var(--fill-2)]`} onClick={() => setPicked([])}>清空</button>
        <button className={`${btn} flex-1 bg-[var(--fill-2)]`} onClick={hint} disabled={!!feedback || hintsUsed >= MAX_HINTS}> 提示（剩 {MAX_HINTS - hintsUsed} 次）</button>
        <button className={`${btn} flex-1 bg-[var(--fill-2)]`} onClick={() => setPicked(picked.slice(0, -1))}>退格</button>
      </div>
      <p className="mt-2 text-center text-xs text-[var(--dim)]">
        {pool.distractors > 0 ? `字母池混有 ${pool.distractors} 个干扰字母，不一定都用得上；`: "简单难度：字母全部来自单词；"}
        点字母填入并念字母音，点已填字母可退回（选错干扰字母也能退）；提示每题最多 {MAX_HINTS} 次，用了提示答对不记连对、不记掌握
      </p>
      <p className="mt-1 text-center text-xs text-[var(--dim)]">{tries > 0 && !feedback ? "拼错了，再试一次（第二次错才算答错；第二次对不记连对/掌握）": `已填：${filled || "（还没填）"}`}</p>
    </div>
  );
}


// 中译英：给中文意思写英文，服务器判改并给非常详细的讲解
function CnToEnAnswer({ w, feedback, finish, onTeach }: { w: Word; feedback: string; finish: (c: boolean, g?: number, assisted?: boolean, errorKind?: string) => void; onTeach: (t: string) => void }) {
  const [v, setV] = useState("");
  const [hintsUsed, setHintsUsed] = useState(0);
  const [err, setErr] = useState("");
  const grade = useMutation({
    mutationFn: (answer: string) => api.gradeCnToEn({ wordId: w.id, answer }),
    onSuccess: (r) => {
      onTeach(r.teach);
      finish(r.correct, undefined, hintsUsed > 0, r.correct ? "" : r.verdict.includes("大小写") ? "大小写错" : r.verdict.includes("意思") ? "词义混淆" : "拼写错");
    },
    onError: (e) => setErr(`判改失败：${e instanceof Error ? e.message : "请重试"}`),
  });
  const check = () => {
    const t = v.trim();
    if (!t) { setErr("先把英文写出来再提交"); return; }
    setErr(""); grade.mutate(t);
  };
  return (
    <div>
      <div className="flex gap-2">
        <input {...FIELDS.gradeCnToEn.answer} aria-label="把中文翻译成英文" value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Enter" && check()}
          placeholder="把上面的中文翻译成英文…" autoCapitalize="none" autoCorrect="off" disabled={!!feedback || grade.isPending} autoFocus
          className="min-w-0 flex-1 rounded-2xl border border-[var(--border)] bg-[var(--fill-2)] px-4 py-3 text-lg outline-none focus:border-[var(--accent)]" />
        <button className={`${btn} shrink-0 bg-[var(--accent)] text-white`} onClick={check} disabled={!!feedback || grade.isPending}>
          {grade.isPending ? "判改中…" : "提交判改"}
        </button>
      </div>
      {err && <p role="alert" className="mt-2 text-center text-sm font-semibold text-[var(--danger)]">{err}</p>}
      <button className={`${btn} mt-2 w-full bg-[var(--fill-2)]`} disabled={!!feedback || hintsUsed >= MAX_HINTS}
        onClick={() => { setHintsUsed(hintsUsed + 1); setV(w.word.slice(0, Math.min(v.trim().length + 1, w.word.length))); }}>
        提示下一个字母（剩 {MAX_HINTS - hintsUsed} 次{hintsUsed > 0 ? "，用了提示答对不记连对、不记掌握" : ""}）
      </button>
    </div>
  );
}

function TypeAnswer({ w, feedback, finish }: { w: Word; feedback: string; finish: (c: boolean, g?: number, assisted?: boolean, errorKind?: string) => void }) {
  const [v, setV] = useState("");
  const [hintsUsed, setHintsUsed] = useState(0);
  const [caseErr, setCaseErr] = useState("");
  const check = () => {
    const t = v.trim(); if (!t) return;
    if (t === w.word) { finish(true, undefined, hintsUsed > 0); return; }
    // 容忍合理变体：复数/变形（bridges、studies）、空格连写（kungfu=kung fu）；但大小写写错仍判错
    const variant = new RegExp(`^${wordPattern(w.word)}$`, "i").test(t)
      || t.replace(/[\s-]/g, "").toLowerCase() === w.word.replace(/[\s-]/g, "").toLowerCase();
    const caseOk = /^[A-Z]/.test(w.word) ? /^[A-Z]/.test(t) : !/^[A-Z]/.test(t) || t === w.word;
    if (variant && caseOk) { finish(true, undefined, hintsUsed > 0); return; }
    if (variant && !caseOk) {
      setCaseErr(`大小写不对：月份、星期、语言、国家、节日等专有名词首字母要大写，普通词小写，应写 ${w.word}`);
      finish(false, undefined, false, "大小写错"); return;
    }
    finish(false);
  };
  return (
    <div>
      <div className="flex gap-2">
        <input aria-label="输入英文拼写"value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Enter"&& check()}
          placeholder="拼写这个单词…"autoCapitalize="none"autoCorrect="off"disabled={!!feedback}
          className="min-w-0 flex-1 rounded-2xl border border-[var(--border)] bg-[var(--fill-2)] px-4 py-3 text-lg outline-none focus:border-[var(--accent)]"/>
        <button className={`${btn} bg-[var(--accent)] text-white`} onClick={check} disabled={!!feedback}>确定</button>
      </div>
      {caseErr && <p role="alert"className="mt-2 text-center text-sm font-semibold text-[var(--danger)]">{caseErr}</p>}
      <button className={`${btn} mt-2 w-full bg-[var(--fill-2)]`} disabled={!!feedback || hintsUsed >= MAX_HINTS}
        onClick={() => { setHintsUsed(hintsUsed + 1); setV(w.word.slice(0, Math.min(v.trim().length + 1, w.word.length))); }}>
         提示下一个字母（剩 {MAX_HINTS - hintsUsed} 次{hintsUsed > 0 ? "，用了提示答对不记连对、不记掌握": ""}）
      </button>
    </div>
  );
}

function Words({ words, wrongGroups, speak, notify, invalidate }: { words: Word[]; wrongGroups: State["wrongGroups"]; speak: SpeakFn; notify: (m: string) => void; invalidate: () => void }) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"all"| "wrong"| "mastered"| "due">("all");
  const [batch, setBatch] = useState("");
  const [editing, setEditing] = useState<Word | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [sort, setSort] = useState<"recent"| "wrong"| "alpha"| "due"| "examFreq"| "freq">("recent");
  const [examFilter, setExamFilter] = useState<"all"| "高"| "中"| "低"| "none">("all");
  const [confirmDel, setConfirmDel] = useState<number | null>(null);
  const now = Date.now();
  const examRank = (w: Word) => w.examFreq === "高"? 0 : w.examFreq === "中"? 1 : w.examFreq === "低"? 2 : 3;
  const freqRank = (w: Word) => ({ "核心1000": 0, "核心2000": 1, "核心3000": 2, "核心5000": 3, "5000+": 4 } as Record<string, number>)[w.freqBand] ?? 5;
  const list = words.filter((w) =>
    (filter === "all"|| (filter === "wrong"&& w.wrongCount > 0 && !w.mastered) || (filter === "mastered"&& w.mastered) || (filter === "due"&& w.dueAt <= now && !w.mastered)) &&
    (examFilter === "all"|| (examFilter === "none"? !w.examFreq : w.examFreq === examFilter)) &&
    (!q || w.word.toLowerCase().includes(q.toLowerCase()) || w.meaning.includes(q)))
    .sort((a, b) => sort === "wrong"? b.wrongCount - a.wrongCount : sort === "alpha"? a.word.localeCompare(b.word)
      : sort === "due"? a.dueAt - b.dueAt : sort === "examFreq"? examRank(a) - examRank(b) || freqRank(a) - freqRank(b)
      : sort === "freq"? freqRank(a) - freqRank(b) || examRank(a) - examRank(b) : b.id - a.id);
  const masterMut = useMutation({ mutationFn: (w: Word) => api.setMastered({ id: w.id, mastered: !w.mastered }), onSuccess: invalidate, onError: () => notify("操作失败") });
  const [batchProgress, setBatchProgress] = useState("");
  const [batchFailed, setBatchFailed] = useState<string[]>([]);
  const batchMut = useMutation({
    mutationFn: async (text: string) => {
      const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      let added = 0, skipped = 0; const failed: string[] = [];
      // 分批全量导入（每批20行），显示进度，失败清单保留可重试，绝不静默截断
      for (let i = 0; i < lines.length; i += 20) {
        setBatchProgress(`导入中 ${Math.min(i + 20, lines.length)}/${lines.length} 行（新增 ${added}，已存在 ${skipped}，失败 ${failed.length}）…`);
        const r = await api.batchImport({ text: lines.slice(i, i + 20).join("\n") });
        added += r.added; skipped += r.skipped; failed.push(...r.failed);
        invalidate();
      }
      return { added, skipped, failed, total: lines.length };
    },
    onSuccess: (r) => { setBatchProgress(""); setBatchFailed(r.failed); notify(`导入完成（共 ${r.total} 行）：新增 ${r.added}，已存在 ${r.skipped}${r.failed.length ? `，失败 ${r.failed.length} 个见下方清单`: ""}`); if (!r.failed.length) setBatch(""); invalidate(); },
    onError: (e) => { setBatchProgress(""); notify(`导入失败：${e instanceof Error ? e.message : ""}，已导入的不受影响，可重试剩余`); },
  });
  const del = useMutation({ mutationFn: (id: number) => api.deleteWord({ id }), onSuccess: () => { notify("已删除"); invalidate(); }, onError: () => notify("删除失败") });
  const fixAll = useMutation({ mutationFn: () => api.fixExistingWords({}), onSuccess: (r) => { notify(r.fixes.length ? `检查 ${r.checked} 词，修正 ${r.fixed} 词`: `检查 ${r.checked} 词，没有发现错误`); invalidate(); }, onError: () => notify("纠错失败") });
  const save = useMutation({ mutationFn: (w: Word) => api.updateWord({ id: w.id, meaning: w.meaning, pos: w.pos, phonetic: w.phonetic, example: w.example, exampleCn: w.exampleCn }), onSuccess: () => { notify("已保存"); setEditing(null); invalidate(); }, onError: () => notify("保存失败") });
  const exportJson = () => {
    const blob = new Blob([JSON.stringify(words.map((w) => ({
      word: w.word, meaning: w.meaning, phonetic: w.phonetic, pos: w.pos, example: w.example, exampleCn: w.exampleCn,
      synonyms: w.synonyms, root: w.root, collocations: w.collocations, derivatives: w.derivatives, level: w.level,
      rootKey: w.rootKey, rootMeaning: w.rootMeaning, rootParts: w.rootParts, rootMnemonic: w.rootMnemonic,
      rootOrigin: w.rootOrigin, rootFamily: w.rootFamily,
      syllables: w.syllables, stressIndex: w.stressIndex, pronTips: w.pronTips,
      hookSound: w.hookSound, hookScene: w.hookScene, hookStory: w.hookStory,
      freqBand: w.freqBand, examFreq: w.examFreq, examLevels: w.examLevels,
      correctCount: w.correctCount, wrongCount: w.wrongCount, streak: w.streak, mastered: w.mastered,
      familiarity: w.familiarity, intervalDays: w.intervalDays, dueAt: w.dueAt, stability: w.stability, difficulty: w.difficulty,
    })), null, 2)], { type: "application/json"});
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "words.json"; a.click();
  };
  const exportAnki = useMutation({
    mutationFn: (format: "tsv"| "csv") => api.exportAnki({ format }),
    onSuccess: (r) => {
      const blob = new Blob([r.content], { type: "text/plain;charset=utf-8"});
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = r.filename; a.click();
      notify(`已导出 ${r.count} 词 · ${r.filename}`);
    },
    onError: () => notify("导出失败，请重试"),
  });
  const analyzePF = useMutation({
    mutationFn: async () => {
      let total = 0;
      for (let round = 0; round < 6; round++) {
        const r = await api.analyzePronFreq({ limit: 60, force: false });
        total += r.analyzed; invalidate();
        if (r.remaining <= 0 || r.analyzed === 0) return { total, remaining: r.remaining };
      }
      return { total, remaining: -1 };
    },
    onSuccess: (r) => notify(r.total ? `已补分析 ${r.total} 词的音节重音/词频考频${r.remaining > 0 ? `，还剩 ${r.remaining} 个再点一次`: ""}`: "音节/词频标注都齐了，不用补"),
    onError: () => notify("补标注失败，请重试"),
  });
  const importFile = async (f: File) => {
    try {
      const arr = JSON.parse(await f.text());
      const list = (Array.isArray(arr) ? arr : arr.words ?? []) as Parameters<typeof api.importJson>[0]["words"];
      let added = 0, updated = 0, skipped = 0;
      for (let i = 0; i < list.length; i += 200) {
        const r = await api.importJson({ words: list.slice(i, i + 200) });
        added += r.added; updated += r.updated; skipped += r.skipped;
      }
      notify(`导入完成（共 ${list.length} 词）：新增 ${added}，更新 ${updated}，跳过 ${skipped}（全字段恢复）`); invalidate();
    }
    catch { notify("导入失败：文件不是有效的词库 JSON"); }
  };
  return (
    <div className="space-y-4">
      <section className={card}>
        <h2 className="font-semibold">批量导入</h2>
        <p className="text-sm text-[var(--dim)]">每行一个英文单词就行，中文我来认；也可以写「apple 苹果」。</p>
        <textarea {...FIELDS.batchImport.text} aria-label="批量导入单词"value={batch} onChange={(e) => setBatch(e.target.value)} rows={4} placeholder={"apple\nbanana\njourney 旅程"}
          className="mt-2 w-full rounded-2xl border border-[var(--border)] bg-[var(--fill-2)] p-3 outline-none focus:border-[var(--accent)]"/>
        <div className="mt-2 flex flex-wrap gap-2">
          <button className={`${btn} bg-[var(--accent)] text-white`} disabled={batchMut.isPending || !batch.trim()} onClick={() => batchMut.mutate(batch)}>{batchMut.isPending ? "识别中…": "导入并识别"}</button></div>
          {batchProgress && <p className="mt-2 text-sm text-[var(--gold)]">{batchProgress}</p>}
        {batchFailed.length > 0 && <div className="mt-2 rounded-2xl bg-[var(--danger-soft)] p-3 text-sm"><b>失败清单（{batchFailed.length}）：</b>{batchFailed.join("、")}
          <button aria-label="重试失败的导入"className={`${btn} ml-2 bg-[var(--danger)] px-3 py-1.5 text-white`} disabled={batchMut.isPending} onClick={() => batchMut.mutate(batchFailed.join("\n"))}>重试失败项</button></div>}
        <div className="mt-2 flex flex-wrap gap-2">
          <button className={`${btn} bg-[var(--fill-2)]`} onClick={exportJson}>导出 JSON（全字段）</button>
          <button className={`${btn} bg-[var(--fill-2)]`} disabled={exportAnki.isPending} onClick={() => exportAnki.mutate("tsv")}>导出 Anki TSV</button>
          <button className={`${btn} bg-[var(--fill-2)]`} disabled={exportAnki.isPending} onClick={() => exportAnki.mutate("csv")}>导出 Anki CSV</button>
          <button className={`${btn} bg-[var(--accent-soft)] text-[var(--accent)]`} disabled={analyzePF.isPending} onClick={() => analyzePF.mutate()}>{analyzePF.isPending ? "分析中…": "补音节/词频标注"}</button>
          <label className={`${btn} cursor-pointer bg-[var(--fill-2)]`}>导入 JSON<input aria-label="导入 JSON 文件"type="file"accept=".json,application/json"className="hidden"onChange={(e) => { const f = e.target.files?.[0]; if (f) void importFile(f); }} /></label>
          <button aria-label="下载源代码文件"className={`${btn} bg-[var(--fill-2)]`} onClick={() => { void downloadSourceCode().then((n) => notify(`源代码已打包下载（${n} 个文件，ZIP）`)).catch(() => notify("源代码下载失败，请重试")); }}>下载源代码</button>
        </div>
        <HookGenerator words={words} notify={notify} invalidate={invalidate} />
        <p className="mt-2 text-xs text-[var(--dim)]">导出为 Anki 可导入的文本（TSV / CSV），在 Anki 中选择「导入文件」即可；字段含单词、音标、词性、释义、例句、词根与分级。词频与考频为参考标注。「下载源代码」把本软件全部源码（前端+后端+数据库结构，附说明）打包成 ZIP 下载，不含词库数据，不影响现有功能与进度。</p>
      </section>
      <section className={card}>
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1"><b> 全面纠错</b><p className="text-sm text-[var(--dim)]">逐个检查拼写原形、释义、词性、音标与大小写（月份、星期、语言、国家、节日首字母大写，如 November、Saturday、English、China、Christmas），直接修正。</p></div>
          <button className={`${btn} shrink-0 bg-[var(--accent)] text-white`} disabled={fixAll.isPending} onClick={() => fixAll.mutate()}>{fixAll.isPending ? "检查中…": "检查并修正"}</button>
        </div>
        {fixAll.data && (fixAll.data.fixes.length
          ? <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{fixAll.data.fixes.map((f, i) => <li key={i}>{f}</li>)}</ul>
          : <p className="mt-2 text-sm text-[var(--accent)]"> 检查了 {fixAll.data.checked} 个词，拼写/释义/词性/音标/大小写都没有错误。</p>)}
      </section>
      <div className="flex gap-2">
        <input aria-label="搜索单词"value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索英文或中文…"className="min-w-0 flex-1 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 outline-none"/>
        <select aria-label="词库排序"value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-2 py-3">
          <option value="recent">最近加入</option><option value="examFreq">考频优先</option><option value="freq">词频优先</option><option value="wrong">错得最多</option><option value="due">最先到期</option><option value="alpha">字母序</option>
        </select>
      </div>
      <div className="flex gap-2">{([["all", "全部"], ["due", "待复习"], ["wrong", "错题本"], ["mastered", "已掌握"]] as const).map(([f, l]) => (
        <button key={f} aria-label={`筛选${l}`} onClick={() => setFilter(f)} className={`${btn} flex-1 border px-1 ${filter === f ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`}>{l}</button>))}</div>
      <div className="flex flex-wrap items-center gap-2 text-sm"><span className="shrink-0 font-semibold">考频筛选</span>
        {([["all", "全部"], ["高", "考频高"], ["中", "考频中"], ["低", "考频低"], ["none", "未标注"]] as const).map(([f, l]) => (
          <button key={f} aria-label={`考频筛选${l}`} onClick={() => setExamFilter(f)} className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 ${examFilter === f ? "bg-[var(--accent)] font-semibold text-white": "border border-[var(--border)] bg-[var(--surface)]"}`}>{l}</button>))}
        <span className="text-xs text-[var(--dim)]">{list.length} 词</span></div>
      {filter === "wrong"&& <WrongCamp words={words} wrongGroups={wrongGroups} speak={speak} notify={notify} invalidate={invalidate} />}
      {list.length === 0 && <p className="py-8 text-center text-[var(--dim)]">这里还没有单词，去首页输入英文添加吧</p>}
      <ul className="space-y-2">
        {list.map((w) => (
          <li key={w.id} className={card}>
            <div className="flex items-center gap-2">
              <button aria-label={`展开 ${w.word}`} className="min-w-0 flex-1 text-left"onClick={() => setExpanded(expanded === w.id ? null : w.id)}>
                <span className="font-serif text-xl font-semibold">{w.word}</span> <span className="text-sm text-[var(--dim)]">{w.phonetic} {posOf(w)}</span>
                {w.mastered && <span className="ml-1 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-xs text-[var(--accent)]">已掌握</span>}
                {w.wrongCount > 0 && !w.mastered && <span className="ml-1 rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-xs text-[var(--danger)]">错 {w.wrongCount} 次</span>}
                <span className="ml-1"><FreqBadges w={w} /></span>
                <div className="truncate">{meaningOf(w)}</div>
                <div className="text-xs text-[var(--dim)]">对 {w.correctCount} · 连对 {w.streak}（连对2次错题数减1，连对3次掌握移出错题本）· {w.dueAt <= now ? "已到期": `${Math.ceil((w.dueAt - now) / 86400000)} 天后复习`}</div>
                <div className="mt-1 flex items-center gap-2 text-xs text-[var(--dim)]"><span className="shrink-0">记忆强度 {w.retrievability}%</span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--border)]"><span className={`block h-full ${w.retrievability >= 85 ? "bg-[var(--accent)]": w.retrievability >= 65 ? "bg-[var(--warn)]": "bg-[var(--danger)]"}`} style={{ width: `${w.retrievability}%`}} /></span>
                  <span className="shrink-0">稳定性 {w.stability}天 · 难度 {w.difficulty}/10</span></div>
              </button>
              <button aria-label={`播放 ${w.word} 发音`} className="rounded-full bg-[var(--accent-soft)] px-3 py-2 text-lg"onClick={() => speak(w.word)}><Volume2 size={16} className="inline-block align-[-2px]" /></button>
              <button aria-label={w.mastered ? `取消掌握 ${w.word}`: `标记掌握 ${w.word}`} className="px-2 py-2"onClick={() => masterMut.mutate(w)}>{w.mastered ? "": ""}</button>
              <button aria-label={`编辑 ${w.word}`} className="px-2 py-2"onClick={() => setEditing({ ...w })}></button>
              {confirmDel === w.id
                ? <button aria-label={`确认删除 ${w.word}`} className="rounded-xl bg-[var(--danger)] px-2 py-2 text-xs font-semibold text-white"onClick={() => { del.mutate(w.id); setConfirmDel(null); }}>确认删?</button>
                : <button aria-label={`删除 ${w.word}`} className="px-2 py-2"onClick={() => { setConfirmDel(w.id); setTimeout(() => setConfirmDel((c) => c === w.id ? null : c), 3000); }}></button>}
            </div>
            {expanded === w.id && <WordDetail w={w} speak={speak} notify={notify} invalidate={invalidate} allWords={words} />}
          </li>
        ))}
      </ul>
      {editing && (
        <div className="fixed inset-0 z-30 flex items-end bg-black/35 p-4 backdrop-blur-md sm:items-center sm:justify-center"role="dialog"aria-label={`编辑 ${editing.word}`}>
          <div className={`${card} glass-strong w-full max-w-md space-y-2`}>
            <h3 className="font-serif text-xl font-semibold">{editing.word}</h3>
            {(["meaning", "pos", "phonetic", "example", "exampleCn"] as const).map((k) => (
              <label key={k} className="block text-sm">{({ meaning: "中文释义", pos: "词性（如 n. / v.）", phonetic: "音标", example: "例句", exampleCn: "例句翻译"})[k]}
                <input aria-label={k} value={editing[k]} onChange={(e) => setEditing({ ...editing, [k]: e.target.value })} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--fill-2)] px-3 py-2"/></label>
            ))}
            <div className="flex gap-2 pt-2">
              <button className={`${btn} flex-1 bg-[var(--accent)] text-white`} onClick={() => save.mutate(editing)}>保存</button>
              <button className={`${btn} flex-1 bg-[var(--fill-2)]`} onClick={() => setEditing(null)}>取消</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// 联想记忆批量生成：小批量逐批生成（每批6个），进度实时显示，可暂停、续跑、重试失败项。
// 已生成的立即落库，暂停或关掉页面都不丢；剩余数按词库实际缺失如实显示。
function HookGenerator({ words, notify, invalidate }: { words: Word[]; notify: (m: string) => void; invalidate: () => void }) {
  const [scope, setScope] = useState<"dueWrong" | "all">("dueWrong");
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [generated, setGenerated] = useState(0);
  const [remaining, setRemaining] = useState(-1);
  const [failed, setFailed] = useState<{ id: number; word: string }[]>([]);
  const pauseRef = useRef(false);
  const now = Date.now();
  const missingDue = words.filter((w) => !w.mastered && (w.dueAt <= now || w.wrongCount > 0) && !w.hookStory).length;
  const missingAll = words.filter((w) => !w.hookStory).length;
  const scopeMissing = scope === "dueWrong" ? missingDue : missingAll;

  const runScope = async () => {
    if (running) return;
    pauseRef.current = false; setPaused(false); setRunning(true);
    let gen = generated;
    try {
      for (let round = 0; round < 60; round++) {
        if (pauseRef.current) { setPaused(true); break; }
        const r = await api.generateHooks({ scope, ids: [], limit: 6, force: false, today: todayStr() });
        gen += r.generated; setGenerated(gen); setRemaining(r.remaining);
        if (r.failed.length) {
          setFailed((prev) => {
            const seen = new Set(prev.map((f) => f.id));
            return [...prev, ...r.failedIds.map((id, i) => ({ id, word: r.failed[i] ?? "" })).filter((f) => f.id && !seen.has(f.id))];
          });
        }
        invalidate();
        if (r.remaining <= 0) { notify(gen ? `联想记忆已全部生成（本次 ${gen} 个）` : "都已有联想记忆了"); break; }
        if (r.generated === 0) { notify("这一批没生成成功，已停下，可点「重试失败项」再试"); break; }
      }
    } catch (e) {
      notify(`生成中断：${e instanceof Error ? e.message : "请重试"}，已生成的 ${gen} 个不受影响，可继续生成`);
    } finally { setRunning(false); }
  };
  const retryFailed = async () => {
    if (running || !failed.length) return;
    pauseRef.current = false; setPaused(false); setRunning(true);
    const queue = [...failed];
    setFailed([]);
    let gen = generated;
    const stillFailed: { id: number; word: string }[] = [];
    try {
      for (let i = 0; i < queue.length; i += 6) {
        if (pauseRef.current) { stillFailed.push(...queue.slice(i)); setPaused(true); break; }
        const chunk = queue.slice(i, i + 6);
        const r = await api.generateHooks({ scope: "ids", ids: chunk.map((f) => f.id), limit: 6, force: false, today: todayStr() });
        gen += r.generated; setGenerated(gen);
        const okIds = new Set(r.hooks.map((h) => h.wordId));
        stillFailed.push(...chunk.filter((f) => !okIds.has(f.id)));
        invalidate();
      }
      setFailed(stillFailed);
      notify(stillFailed.length ? `重试完成，还剩 ${stillFailed.length} 个没生成` : "失败项已全部生成");
    } catch (e) {
      setFailed((prev) => [...stillFailed, ...prev]);
      notify(`重试中断：${e instanceof Error ? e.message : "请重试"}，已生成的不受影响`);
    } finally { setRunning(false); }
  };
  const pct = generated + Math.max(remaining, 0) > 0 && remaining >= 0
    ? Math.round((generated / (generated + remaining)) * 100) : 0;
  return (
    <div className="mt-3 border-t border-[var(--border)] pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[15px] font-semibold">联想记忆</span>
        <span className="text-[13px] text-[var(--dim)]">到期/错词还差 {missingDue} 个 · 全部还差 {missingAll} 个</span>
      </div>
      <div className="mt-2 flex gap-2">
        {([["dueWrong", `到期/错词（${missingDue}）`], ["all", `全部未生成（${missingAll}）`]] as const).map(([v, l]) => (
          <button key={v} aria-label={`联想记忆生成范围${l}`} disabled={running}
            onClick={() => { setScope(v); setGenerated(0); setRemaining(-1); setPaused(false); }}
            className={`${btn} flex-1 px-2 py-2.5 text-sm ${scope === v ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]" : "bg-[var(--fill-2)]"}`}>{l}</button>
        ))}
      </div>
      {(running || paused || generated > 0 || remaining >= 0) && (
        <div className="mt-3" aria-label="联想记忆生成进度">
          <div className="h-1.5 overflow-hidden rounded-full bg-[var(--border)]">
            <div className="h-full bg-[var(--accent)] transition-all" style={{ width: `${remaining === 0 ? 100 : pct}%` }} />
          </div>
          <p className="mt-1.5 text-[13px] text-[var(--dim)]">
            已生成 {generated} 个{remaining >= 0 ? ` · 还剩 ${remaining} 个` : ""}{failed.length ? ` · 失败 ${failed.length} 个` : ""}
            {running ? " · 生成中…" : paused ? " · 已暂停" : ""}
          </p>
        </div>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        {running ? (
          <button aria-label="暂停生成联想记忆" className={`${btn} bg-[var(--fill-2)] px-4 py-2.5 text-sm`}
            onClick={() => { pauseRef.current = true; notify("将在这一批完成后暂停"); }}>暂停</button>
        ) : (
          <button aria-label="生成联想记忆" className={`${btn} bg-[var(--accent)] px-4 py-2.5 text-sm text-white`}
            disabled={scopeMissing === 0 && !paused} onClick={() => void runScope()}>
            {paused ? "继续生成" : scopeMissing === 0 ? "都已生成" : `生成联想记忆（还差 ${scopeMissing} 个）`}
          </button>
        )}
        {failed.length > 0 && !running && (
          <button aria-label="重试失败的联想记忆" className={`${btn} bg-[var(--danger-soft)] px-4 py-2.5 text-sm font-semibold text-[var(--danger)]`}
            onClick={() => void retryFailed()}>重试失败项（{failed.length}）</button>
        )}
      </div>
      {failed.length > 0 && (
        <p className="mt-2 text-[13px] leading-relaxed text-[var(--danger)]">
          没生成的：{failed.map((f) => f.word).filter(Boolean).join("、")}
        </p>
      )}
    </div>
  );
}

const MAX_PICK = 100;

// 多选词器：勾选多个词库单词一起造句/批改。支持搜索、全选（到100）、随机选可选数量、清空；一次最多 100 个。
function WordPicker({ words, selectedIds, onChange, notify, idPrefix, note }: {
  words: Word[]; selectedIds: number[]; onChange: (ids: number[]) => void; notify: (m: string) => void; idPrefix: string; note?: string;
}) {
  const [q, setQ] = useState("");
  const [randN, setRandN] = useState(5);
  const selected = new Set(selectedIds);
  const visible = words.filter((w) => !q || w.word.toLowerCase().includes(q.toLowerCase()) || w.meaning.includes(q));
  const toggle = (w: Word) => {
    if (selected.has(w.id)) onChange(selectedIds.filter((id) => id !== w.id));
    else if (selectedIds.length >= MAX_PICK) notify(`一次最多选 ${MAX_PICK} 个词造句，先取消一个再选`);
    else onChange([...selectedIds, w.id]);
  };
  const selectAll = () => {
    const ids = visible.map((w) => w.id);
    if (ids.length > MAX_PICK) notify(`一次最多选 ${MAX_PICK} 个，已选前 ${MAX_PICK} 个（可用搜索缩小范围再全选）`);
    onChange(ids.slice(0, MAX_PICK));
  };
  const randomPick = () => onChange(shuffle(words).slice(0, Math.min(randN, MAX_PICK, words.length)).map((w) => w.id));
  return (
    <div className="mt-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">已选 {selectedIds.length} 个词{selectedIds.length > 0 && `：${words.filter((w) => selected.has(w.id)).slice(0, 20).map((w) => w.word).join("、")}${selectedIds.length > 20 ? `…等共 ${selectedIds.length} 个`: ""}`}</span>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <button aria-label={`${idPrefix}全选`} className={`${btn} bg-[var(--fill-2)] px-3 py-2 text-sm`} onClick={selectAll} disabled={!visible.length}>全选</button>
        <span className="flex items-center gap-1">
          <select aria-label={`${idPrefix}随机选数量`} value={randN} onChange={(e) => setRandN(parseInt(e.target.value, 10))} className="rounded-2xl border border-[var(--border)] bg-[var(--fill-2)] px-2 py-2 text-sm">
            {[5, 10, 20, 30, 50, 80, 100].map((n) => <option key={n} value={n}>{n} 个</option>)}
          </select>
          <button aria-label={`${idPrefix}随机选`} className={`${btn} bg-[var(--fill-2)] px-3 py-2 text-sm`} onClick={randomPick} disabled={!words.length}> 随机选 {randN} 个</button>
        </span>
        <button aria-label={`${idPrefix}清空选择`} className={`${btn} bg-[var(--fill-2)] px-3 py-2 text-sm`} onClick={() => onChange([])} disabled={!selectedIds.length}>清空</button>
        <input aria-label={`${idPrefix}搜索要选的单词`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索单词…"className="min-w-[120px] flex-1 rounded-2xl border border-[var(--border)] bg-[var(--fill-2)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"/>
      </div>
      <div className="mt-2 flex max-h-56 flex-wrap gap-1.5 overflow-y-auto rounded-[16px] bg-[var(--fill-2)] p-2.5">
        {visible.length === 0 && <p className="p-2 text-sm text-[var(--dim)]">没有匹配的单词</p>}
        {visible.map((w) => {
          const on = selected.has(w.id);
          return (
            <button key={w.id} aria-label={`${idPrefix}${on ? "取消选择": "选择"} ${w.word}`} aria-pressed={on} onClick={() => toggle(w)}
              className={`rounded-full px-3 py-2 text-sm ${on ? "bg-[var(--accent)] font-semibold text-white" : "bg-[var(--fill-2)]"}`}>
              {on ? "": ""}{w.word}<span className={on ? "text-white/75" : "text-[var(--dim)]"}> {meaningOf(w).slice(0, 8)}</span>
            </button>
          );
        })}
      </div>
      <p className="mt-1 text-xs text-[var(--dim)]">{note ?? `点词勾选/取消，一次最多选 ${MAX_PICK} 个；选 6 个以内每句都含全部所选词，选更多则生成多句/短文合计含全部所选词。`}</p>
    </div>
  );
}

// 句子里高亮每个所选/用到的词（含常见变形，如 bridges 里的 bridge、joined 里的 join）
function Highlighted({ text, targets }: { text: string; targets: string[] }) {
  const parts = useMemo(() => {
    // 与挖空/核验同一套变形规则：is good at 高亮 be good at，maybe 不高亮 may
    const pats = targets.map((t) => t.trim()).filter(Boolean)
      .sort((a, b) => b.length - a.length)
      .map((t) => wordPattern(t).replace(/^\\b/, "").replace(/\\b$/, ""))
      .filter(Boolean);
    if (!pats.length) return [{ t: text, hit: false }];
    const re = new RegExp(`\\b(${pats.join("|")})\\b`, "gi");
    const out: { t: string; hit: boolean }[] = [];
    let last = 0; let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (m.index > last) out.push({ t: text.slice(last, m.index), hit: false });
      out.push({ t: m[0], hit: true });
      last = m.index + m[0].length;
      if (m[0].length === 0) re.lastIndex++;
    }
    if (last < text.length) out.push({ t: text.slice(last), hit: false });
    return out;
  }, [text, targets]);
  return <>{parts.map((part, i) => part.hit
    ? <mark key={i} className="rounded bg-[var(--accent)]/25 px-0.5 font-semibold text-inherit">{part.t}</mark>
    : <span key={i}>{part.t}</span>)}</>;
}

function Sentences({ sentences, words, speak, notify, invalidate }: { sentences: Sentence[]; words: Word[]; speak: SpeakFn; notify: (m: string) => void; invalidate: () => void }) {
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [clozeId, setClozeId] = useState<number | null>(null);
  const [revealed, setRevealed] = useState<Set<number>>(new Set());
  const selectedWords = words.filter((w) => selectedIds.includes(w.id));
  const make = useMutation({
    mutationFn: () => api.makeSentences({
      count: 3,
      focusWord: "",
      focusWords: selectedWords.map((w) => w.word),
    }),
    onSuccess: (r) => {
      notify(r.missingWords.length
        ? `造句完成，但这几个词没用上：${r.missingWords.join("、")}，可再生成一次`: r.selectedWords.length
          ? `造句完成，${r.selectedWords.length} 个所选词全部用上了`: "造句完成");
      invalidate();
    },
    onError: (e) => notify(e instanceof Error ? e.message : "造句失败"),
  });
  const fav = useMutation({ mutationFn: (s: Sentence) => api.toggleFavorite({ id: s.id, favorite: !s.favorite }), onSuccess: invalidate, onError: () => notify("操作失败") });
  const del = useMutation({ mutationFn: (id: number) => api.deleteSentence({ id }), onSuccess: invalidate, onError: () => notify("删除失败") });
  const daily = sentences[0];
  return (
    <div className="space-y-4">
      <section className={card}>
        <h2 className="font-semibold">用你的词库造句</h2>
        <p className="text-sm text-[var(--dim)]">勾选单词组合造句，最多选 100 个：选得少生成句子，选得多生成短文，全部所选词都会用上并高亮，带中文翻译。月份星期等专有名词首字母大写。不选则不限定、优先用错题词。</p>
        <WordPicker words={words} selectedIds={selectedIds} onChange={setSelectedIds} notify={notify} idPrefix="造句"/>
        <button className={`${btn} mt-3 w-full bg-[var(--accent)] py-4 text-lg text-white`} disabled={make.isPending || !words.length} onClick={() => make.mutate()}>
          {make.isPending ? "造句中（词多需稍等）…": selectedWords.length > 12 ? `用这 ${selectedWords.length} 个词生成短文（约 ${Math.ceil(selectedWords.length / 8) * 2} 句）`: selectedWords.length > 6 ? `用这 ${selectedWords.length} 个词生成多句`: selectedWords.length ? `用这 ${selectedWords.length} 个词生成 3 句`: "不限定单词，生成 3 句"}
        </button>
        {!words.length && <p className="mt-2 text-sm text-[var(--danger)]">词库还是空的，先去首页加单词</p>}
        {make.data && make.data.sentences.length > 3 && (
          <div className="mt-3 rounded-2xl bg-[var(--fill-2)] p-4">
            <div className="flex items-center gap-2"><b className="flex-1"> 生成的短文（{make.data.sentences.length} 句，含 {make.data.selectedWords.length} 个所选词）</b>
              <button aria-label="朗读短文"className={`${btn} bg-[var(--accent)] px-3 py-2 text-white`} onClick={() => void speak(make.data.passage)}>朗读</button></div>
            <p className="mt-2 leading-relaxed"><Highlighted text={make.data.passage} targets={make.data.selectedWords} /></p>
            <p className="mt-2 text-sm text-[var(--dim)]">{make.data.passageCn}</p>
          </div>
        )}
      </section>
      <GradeSentence words={words} speak={speak} notify={notify} />
      <TranslationPractice words={words} speak={speak} notify={notify} invalidate={invalidate} />
      <Listening words={words} speak={speak} notify={notify} />
      {daily && <section className={`${card} !border-[var(--warn)]`}><p className="text-xs text-[var(--warn)]"> 每日一句</p><p className="mt-1 text-lg"><Highlighted text={daily.en} targets={daily.usedWords} /></p><p className="text-sm text-[var(--dim)]">{daily.cn}</p></section>}
      {sentences.length === 0 && <p className="py-8 text-center text-[var(--dim)]">还没有句子，点上面生成</p>}
      <ul className="space-y-2">
        {sentences.map((s) => {
          const cloze = clozeId === s.id && !revealed.has(s.id);
          const shown = cloze ? s.usedWords.reduce((t, u) => blankTarget(t, u), s.en) : s.en;
          return (
            <li key={s.id} className={card}>
              <p className="text-lg">{cloze ? shown : <Highlighted text={s.en} targets={s.usedWords} />}</p>
              {cloze
                ? <p className="mt-1 text-sm text-[var(--dim)]"> 中文翻译、用到词清单答后显示（先自己想挖掉的词）</p>
                : <><p className="mt-1 text-sm text-[var(--dim)]">{s.cn}</p>
                  {s.usedWords.length > 0 && <p className="mt-1 text-xs text-[var(--dim)]">用到：{s.usedWords.join("、")}</p>}</>}
              <div className="mt-3 flex flex-wrap gap-2">
                {cloze
                  ? <button aria-label="朗读答后解锁"className={`${btn} bg-[var(--fill-2)] px-3 py-2 text-[var(--dim)]`} disabled> 朗读答后解锁</button>
                  : <button aria-label="朗读句子"className={`${btn} bg-[var(--accent)] px-3 py-2 text-white`} onClick={() => speak(s.en)}>朗读</button>}
                <button aria-label="挖空练习"className={`${btn} bg-[var(--fill-2)] px-3 py-2`} onClick={() => { setClozeId(cloze ? null : s.id); setRevealed((r) => { const n = new Set(r); n.delete(s.id); return n; }); }}>{cloze ? "取消挖空": "挖空"}</button>
                {cloze && <button aria-label="显示答案"className={`${btn} bg-[var(--fill-2)] px-3 py-2`} onClick={() => setRevealed((r) => new Set(r).add(s.id))}>看答案</button>}
                <button aria-label={s.favorite ? "取消收藏": "收藏句子"} className={`${btn} bg-[var(--fill-2)] px-3 py-2`} onClick={() => fav.mutate(s)}>{s.favorite ? "已收藏": "收藏"}</button>
                <button aria-label="删除句子"className={`${btn} bg-[var(--fill-2)] px-3 py-2`} onClick={() => del.mutate(s.id)}></button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// AI 造句批改：自己造句（可多选多个目标词），逐个检查、评分纠错
function GradeSentence({ words, speak, notify }: { words: Word[]; speak: SpeakFn; notify: (m: string) => void }) {
  const [selectedIds, setSelectedIds] = useState<number[]>(() => (words[0] ? [words[0].id] : []));
  const [sentence, setSentence] = useState("");
  const targets = words.filter((w) => selectedIds.includes(w.id));
  const [historyResult, setHistoryResult] = useState<null | { score: number; usedWords: string[]; missingWords: string[]; corrected: string; feedback: string; better: string; sentence: string }>(null);
  const gradeHistory = useQuery({ queryKey: ["studyRecords", "grade"], queryFn: () => api.listStudyRecords({ kind: "grade"}) });
  const grade = useMutation({
    mutationFn: () => api.gradeSentence({
      word: "", meaning: "",
      words: targets.map((w) => ({ word: w.word, meaning: w.meaning })),
      sentence,
    }),
    onSuccess: () => { setHistoryResult(null); void gradeHistory.refetch(); },
    onError: (e) => notify(e instanceof Error ? e.message : "批改失败"),
  });
  if (!words.length) return null;
  const r = historyResult ?? grade.data;
  return (
    <section className={card}>
      <h2 className="font-semibold">自己造句 · 批改</h2>
      <p className="text-sm text-[var(--dim)]">勾选多个词（最多 100 个），自己造句或写短文同时用上它们，逐个检查（含大小写），评分、纠错并给出地道说法。</p>
      <WordPicker words={words} selectedIds={selectedIds} onChange={setSelectedIds} notify={notify} idPrefix="批改"/>
      <textarea {...FIELDS.gradeSentence.sentence} aria-label="我造的句子"value={sentence} onChange={(e) => setSentence(e.target.value)} rows={targets.length > 10 ? 6 : 2}
        placeholder={targets.length ? (targets.length > 10 ? `用这 ${targets.length} 个词写一段短文…（注意月份星期专有名词首字母大写，I 大写）`: `用 ${targets.map((w) => w.word).join("、")} 造个句子…`) : "先勾选至少一个目标词…"}
        className="mt-2 w-full rounded-2xl border border-[var(--border)] bg-[var(--fill-2)] p-3 outline-none focus:border-[var(--accent)]"/>
      <button className={`${btn} mt-2 w-full bg-[var(--accent)] text-white`} disabled={grade.isPending || sentence.trim().length < 3 || !targets.length}
        onClick={() => grade.mutate()}>{grade.isPending ? "批改中…": targets.length ? `提交批改（${targets.length} 个目标词）`: "先勾选目标词"}</button>
      {r && (
        <div className="mt-3 rounded-2xl bg-[var(--fill-2)] p-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className={`text-3xl font-semibold ${r.score >= 85 ? "text-[var(--accent)]": r.score >= 60 ? "text-[var(--warn)]": "text-[var(--danger)]"}`}>{Math.round(r.score)}分</span>
            <span className="flex flex-wrap gap-1.5">
              {r.usedWords.map((w) => <span key={w} className="rounded-full bg-[var(--accent-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--accent)]"> {w}</span>)}
              {r.missingWords.map((w) => <span key={w} className="rounded-full bg-[var(--danger-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--danger)]"> 没用上 {w}</span>)}
            </span>
          </div>
          <p className="mt-2"><b>改后：</b><Highlighted text={r.corrected} targets={[...r.usedWords, ...r.missingWords]} /> <button aria-label="朗读改后句子"className="ml-1 rounded-full bg-[var(--accent-soft)] px-2 py-1 text-[var(--accent)]" onClick={() => speak(r.corrected)}><Volume2 size={16} className="inline-block align-[-2px]" /></button></p>
          <p className="mt-1 text-sm">{r.feedback}</p>
          <p className="mt-1 text-sm text-[var(--dim)]"><b>更地道：</b><Highlighted text={r.better} targets={[...r.usedWords, ...r.missingWords]} /> <button aria-label="朗读地道说法"className="ml-1 rounded-full bg-[var(--accent-soft)] px-2 py-1 text-[var(--accent)]" onClick={() => speak(r.better)}><Volume2 size={16} className="inline-block align-[-2px]" /></button></p>
          {historyResult && <p className="mt-2 text-sm text-[var(--dim)]">你当时写的：{historyResult.sentence}</p>}
        </div>
      )}
      {(gradeHistory.data?.records.length ?? 0) > 0 && (
        <div className="mt-3 border-t border-[var(--border)] pt-3">
          <p className="text-sm font-semibold"> 批改记录</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {gradeHistory.data?.records.slice(0, 10).map((rec) => (
              <button key={rec.id} aria-label={`回看批改 ${rec.title}`} className="rounded-full border border-[var(--border)] px-3 py-1.5 text-sm"onClick={() => { try { setHistoryResult(JSON.parse(rec.payload)); } catch { notify("这条记录读不出来"); } }}>{rec.title}</button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

// 翻译研判：词库词/自选词/拓展词组合成句，自己翻译后逐项研判意思是否符合、错在哪
function TranslationPractice({ words, speak, notify, invalidate }: { words: Word[]; speak: SpeakFn; notify: (m: string) => void; invalidate: () => void }) {
  type Task = ApiResponse<typeof api, "makeTranslationTask">;
  type Grade = ApiResponse<typeof api, "gradeTranslation">;
  type Target = Task["targets"][number];
  const [direction, setDirection] = useState<"en2cn" | "cn2en">("en2cn");
  const [source, setSource] = useState<"bank" | "pick" | "extend">("bank");
  const [count, setCount] = useState(5);
  const [level, setLevel] = useState<"小学" | "初中" | "高中" | "四级" | "六级" | "考研">("初中");
  const [theme, setTheme] = useState("不限");
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [task, setTask] = useState<Task | null>(null);
  const [answer, setAnswer] = useState("");
  const [grade, setGrade] = useState<Grade | null>(null);
  const history = useQuery({ queryKey: ["studyRecords", "translation"], queryFn: () => api.listStudyRecords({ kind: "translation" }) });
  const make = useMutation({
    mutationFn: () => api.makeTranslationTask({
      source, direction, count, level, theme,
      wordIds: source === "pick" ? selectedIds.slice(0, 30) : [],
    }),
    onSuccess: (r) => {
      setTask(r); setAnswer(""); setGrade(null);
      void history.refetch();
      if (r.missingWords.length) notify(`题目已出，但这几个词没织进句子：${r.missingWords.join("、")}`);
    },
    onError: (e) => notify(e instanceof Error ? e.message : "出题失败"),
  });
  const submit = useMutation({
    mutationFn: () => api.gradeTranslation({ id: task?.id ?? 0, answer, today: todayStr() }),
    onSuccess: (r) => { setGrade(r); void history.refetch(); invalidate(); },
    onError: (e) => notify(e instanceof Error ? e.message : "研判失败，请重试"),
  });
  const [addedWords, setAddedWords] = useState<Set<string>>(new Set());
  const addExtend = useMutation({
    mutationFn: (t: Target) => api.addWord({ word: t.word, meaning: t.meaning }),
    onSuccess: (r, t) => {
      notify(r.message);
      if (r.ok) { setAddedWords((s) => new Set(s).add(t.word)); invalidate(); }
    },
    onError: (e) => notify(e instanceof Error ? e.message : "加入词库失败"),
  });
  const startMake = () => {
    if (source === "pick" && selectedIds.length === 0) { notify("先勾选至少一个单词再出题"); return; }
    if (source === "pick" && selectedIds.length > 30) { notify(`翻译题一次最多用 30 个词，已选 ${selectedIds.length} 个，请减少一些`); return; }
    if (source === "bank" && words.length < 2) { notify("词库里单词太少，先加几个单词，或改用拓展词汇"); return; }
    make.mutate();
  };
  const openHistory = (payloadJson: string, id: number) => {
    try {
      const p = JSON.parse(payloadJson) as {
        direction: string; source: string; level: string; theme: string; prompt: string;
        targets: Target[]; missingWords: string[]; answer: string; result: Grade["result"] | null;
      };
      const en2cn = p.direction === "en2cn";
      setTask({
        id, direction: p.direction, source: p.source, level: p.level, theme: p.theme,
        prompt: p.prompt, missingWords: p.missingWords ?? [],
        targets: en2cn && !p.result ? p.targets.map((t) => ({ ...t, meaning: "" })) : p.targets,
      });
      setAnswer(p.answer ?? "");
      setGrade(p.result ? {
        id, direction: p.direction, prompt: p.prompt, answer: p.answer ?? "",
        targets: p.targets, alreadyGraded: true, result: p.result,
      } : null);
    } catch { notify("这条记录读不出来"); }
  };
  const seg = (active: boolean) => `flex-1 rounded-full px-3 py-2 text-sm ${active ? "border border-[var(--glass-border)] bg-[var(--surface)] font-semibold shadow-[0_2px_10px_rgba(31,45,71,0.12)]" : "font-medium text-[var(--dim)]"}`;
  const chip = (active: boolean) => `rounded-full px-3.5 py-2 text-sm ${active ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]" : "bg-[var(--fill-2)] font-medium text-[var(--dim)]"}`;
  const en2cn = (task?.direction ?? direction) === "en2cn";
  const r = grade?.result;
  const scoreColor = !r ? "" : r.score >= 85 ? "text-[var(--accent)]" : r.score >= 60 ? "text-[var(--warn)]" : "text-[var(--danger)]";
  const statusStyle = (s: string) => s === "准确"
    ? "bg-[var(--accent-soft)] text-[var(--accent)]"
    : s === "有偏差" ? "bg-[var(--warn-soft)] text-[var(--warn)]" : "bg-[var(--danger-soft)] text-[var(--danger)]";
  return (
    <section className={card}>
      <div className="flex items-center gap-2">
        <Languages size={19} className="text-[var(--accent)]" />
        <h2 className="font-semibold">翻译研判</h2>
      </div>
      <p className="mt-1 text-sm text-[var(--dim)]">把单词组合成一句，你来翻译；提交后逐项研判意思是否符合，不符合的地方讲清原因与改法。</p>

      <div className="mt-4 flex rounded-full bg-[var(--fill)] p-0.5" role="group" aria-label="翻译方向">
        <button aria-label="翻译方向英译中" aria-pressed={direction === "en2cn"} className={seg(direction === "en2cn")} onClick={() => setDirection("en2cn")}>英译中</button>
        <button aria-label="翻译方向中译英" aria-pressed={direction === "cn2en"} className={seg(direction === "cn2en")} onClick={() => setDirection("cn2en")}>中译英</button>
      </div>
      <div className="mt-2 flex rounded-full bg-[var(--fill)] p-0.5" role="group" aria-label="单词来源">
        <button aria-label="翻译来源词库单词" aria-pressed={source === "bank"} className={seg(source === "bank")} onClick={() => setSource("bank")}>词库单词</button>
        <button aria-label="翻译来源自由选词" aria-pressed={source === "pick"} className={seg(source === "pick")} onClick={() => setSource("pick")}>自由选词</button>
        <button aria-label="翻译来源拓展词汇" aria-pressed={source === "extend"} className={seg(source === "extend")} onClick={() => setSource("extend")}>拓展词汇</button>
      </div>

      {source === "bank" && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="text-sm text-[var(--dim)]">用词个数</span>
          {[3, 5, 8, 12].map((n) => (
            <button key={n} aria-label={`翻译词数${n}个`} aria-pressed={count === n} className={chip(count === n)} onClick={() => setCount(n)}>{n} 个</button>
          ))}
          <span className="w-full text-xs text-[var(--dim)]">从你的词库里组合，优先用到期与错过的词。</span>
        </div>
      )}
      {source === "extend" && (
        <div className="mt-3 space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-sm text-[var(--dim)]">级别</span>
            {(["小学", "初中", "高中", "四级", "六级", "考研"] as const).map((lv) => (
              <button key={lv} aria-label={`拓展词级别${lv}`} aria-pressed={level === lv} className={chip(level === lv)} onClick={() => setLevel(lv)}>{lv}</button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-sm text-[var(--dim)]">用词个数</span>
            {[3, 5, 8, 12].map((n) => (
              <button key={n} aria-label={`翻译词数${n}个`} aria-pressed={count === n} className={chip(count === n)} onClick={() => setCount(n)}>{n} 个</button>
            ))}
            <span className="w-full text-xs text-[var(--dim)]">按级别取词库之外值得背的词组合成句，译完逐词解析，遇到生词可加入词库。</span>
          </div>
        </div>
      )}
      {source === "pick" && (
        words.length
          ? <WordPicker words={words} selectedIds={selectedIds} onChange={setSelectedIds} notify={notify} idPrefix="翻译"
              note="从全部词库单词里自由勾选，一道题最多用 30 个词；选得少是一句，选得多是一小段。" />
          : <p className="mt-3 text-sm text-[var(--danger)]">词库还是空的，先加单词，或改用拓展词汇出题。</p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <span className="text-sm text-[var(--dim)]">场景</span>
        {["不限", "日常", "校园", "旅行", "工作", "故事"].map((t) => (
          <button key={t} aria-label={`翻译场景${t}`} aria-pressed={theme === t} className={chip(theme === t)} onClick={() => setTheme(t)}>{t}</button>
        ))}
      </div>
      <button className={`${btn} mt-4 w-full bg-[var(--accent)] py-3.5 text-white`} disabled={make.isPending} onClick={startMake}>
        {make.isPending ? "出题中…" : task ? "换一题" : "出题"}
      </button>

      {task && (
        <div className="mt-5 border-t border-[var(--border)] pt-4">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semiboldr text-[var(--gold)]">{en2cn ? "英文原文 · 译成中文" : "中文原文 · 译成英文"}</span>
            {en2cn && (
              <button aria-label="朗读英文原文" className="ml-auto flex items-center gap-1 rounded-full border border-[var(--border)] px-3 py-1.5 text-sm" onClick={() => void speak(task.prompt)}>
                <Volume2 size={15} /> 朗读
              </button>
            )}
          </div>
          <p className={`mt-2 text-lg leading-relaxed ${en2cn ? "font-serif" : ""}`}>
            {en2cn ? <Highlighted text={task.prompt} targets={task.targets.map((t) => t.word)} /> : task.prompt}
          </p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {(grade?.targets ?? task.targets).map((t) => (
              <span key={t.word} className="rounded-full bg-[var(--surface-2)] px-2.5 py-1 text-xs">
                <span className="font-serif font-semibold">{t.word}</span>
                {t.pos && <span className="text-[var(--dim)]"> {t.pos}</span>}
                {(grade || !en2cn) && t.meaning && <span className="text-[var(--dim)]"> {t.meaning}</span>}
                {!t.inBank && <span className="text-[var(--gold)]"> 拓展词</span>}
              </span>
            ))}
          </div>
          {task.missingWords.length > 0 && (
            <p className="mt-2 text-xs text-[var(--warn)]">这几个词没织进句子：{task.missingWords.join("、")}，研判时不计入。</p>
          )}
          <textarea {...FIELDS.gradeTranslation.answer} aria-label="我的翻译" value={answer} disabled={!!grade || submit.isPending}
            onChange={(e) => setAnswer(e.target.value)} rows={task.targets.length > 8 ? 5 : 3}
            placeholder={en2cn ? "把上面的英文译成中文，意思完整、表达通顺即可，不必逐词对应…" : "把上面的中文译成英文，尽量用上标出的目标词，注意时态与大小写…"}
            className="mt-3 w-full rounded-2xl border border-[var(--border)] bg-[var(--fill-2)] p-3 leading-relaxed outline-none focus:border-[var(--accent)] disabled:opacity-70" />
          {!grade && (
            <button className={`${btn} mt-2 w-full bg-[var(--accent)] py-3.5 text-white`}
              disabled={submit.isPending || !answer.trim()}
              onClick={() => { if (!answer.trim()) { notify("先写下你的翻译再提交"); return; } submit.mutate(); }}>
              {submit.isPending ? "研判中…" : "提交研判"}
            </button>
          )}
        </div>
      )}

      {r && grade && (
        <div className="mt-5 space-y-4">
          <div className="flex flex-wrap items-end gap-x-4 gap-y-1">
            <span className={`font-serif text-5xl font-semibold leading-none ${scoreColor}`}>{r.score}</span>
            <span className="pb-1 text-sm text-[var(--dim)]">分</span>
            <span className={`mb-0.5 rounded-full px-3 py-1 text-sm font-semibold ${r.meaningMatch >= 90 ? "bg-[var(--accent-soft)] text-[var(--accent)]" : r.meaningMatch >= 70 ? "bg-[var(--warn-soft)] text-[var(--warn)]" : "bg-[var(--danger-soft)] text-[var(--danger)]"}`}>{r.verdict}</span>
          </div>
          <div>
            <div className="flex justify-between text-xs text-[var(--dim)]"><span>意思符合程度</span><span>{r.meaningMatch}%</span></div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-[var(--fill)]">
              <div className="h-full rounded-full bg-[var(--accent)] transition-all" style={{ width: `${Math.min(100, Math.max(0, r.meaningMatch))}%` }} />
            </div>
          </div>
          <p className="leading-relaxed">{r.summary}</p>

          {r.issues.length > 0 ? (
            <div>
              <h3>问题逐项解析</h3>
              <div className="mt-2 space-y-2">
                {r.issues.map((it, i) => (
                  <div key={i} className="rounded-2xl bg-[var(--surface-2)] p-3.5">
                    <span className="rounded-full bg-[var(--gold-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--gold)]">{it.type}</span>
                    <p className="mt-2 text-sm"><span className="text-[var(--dim)]">原文：</span><span className={en2cn ? "font-serif" : ""}>{it.sourcePart}</span></p>
                    <p className="mt-0.5 text-sm"><span className="text-[var(--dim)]">你译的：</span><span className={!en2cn ? "font-serif" : ""}>{it.yourPart}</span></p>
                    <p className="mt-1.5 text-sm leading-relaxed">{it.explain}</p>
                    <p className="mt-1.5 text-sm"><span className="font-semibold text-[var(--accent)]">改法：</span><span className={!en2cn ? "font-serif" : ""}>{it.fix}</span></p>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="rounded-2xl bg-[var(--accent-soft)] p-3.5 text-sm text-[var(--accent)]">没有发现意思或表达上的问题，这一译是成立的。</p>
          )}

          <div>
            <h3>目标词逐词核对</h3>
            <ul className="mt-2 divide-y divide-[var(--border)]">
              {r.wordChecks.map((c) => {
                const t = grade.targets.find((x) => x.word === c.word);
                return (
                  <li key={c.word} className="py-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-serif font-semibold">{c.word}</span>
                      {t?.phonetic && <span className="text-xs text-[var(--dim)]">{t.phonetic}</span>}
                      {t?.meaning && <span className="text-sm text-[var(--dim)]">{t.meaning}</span>}
                      {t && !t.inBank && (addedWords.has(t.word)
                        ? <span className="text-xs text-[var(--accent)]">已加入词库</span>
                        : <button aria-label={`把拓展词 ${t.word} 加入词库`} disabled={addExtend.isPending}
                            className="rounded-full border border-[var(--border)] px-2.5 py-0.5 text-xs font-medium"
                            onClick={() => addExtend.mutate(t)}>加入词库</button>)}
                      <span className={`ml-auto rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusStyle(c.status)}`}>{c.status}</span>
                    </div>
                    <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">{c.note}</p>
                  </li>
                );
              })}
            </ul>
            <p className="mt-1 text-xs text-[var(--dim)]">词库内译错或没译出的词已进错题本，会提前安排复习。</p>
          </div>

          <div className="rounded-2xl bg-[var(--surface-2)] p-4">
            <h3>句子结构</h3>
            <p className="mt-1.5 text-sm leading-relaxed">{r.structure}</p>
            {r.keyPoints.length > 0 && (
              <>
                <h3 className="mt-3">要点</h3>
                <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm leading-relaxed">
                  {r.keyPoints.map((k, i) => <li key={i}>{k}</li>)}
                </ul>
              </>
            )}
          </div>

          <div>
            <div className="flex items-center gap-2">
              <h3>参考译文</h3>
              {!en2cn && (
                <button aria-label="朗读参考译文" className="ml-auto flex items-center gap-1 rounded-full border border-[var(--border)] px-3 py-1.5 text-sm" onClick={() => void speak(r.reference)}>
                  <Volume2 size={15} /> 朗读
                </button>
              )}
            </div>
            <p className={`mt-1.5 leading-relaxed ${!en2cn ? "font-serif text-lg" : ""}`}>
              {!en2cn ? <Highlighted text={r.reference} targets={grade.targets.map((t) => t.word)} /> : r.reference}
            </p>
            <p className="mt-2 text-sm text-[var(--dim)]"><span className="font-semibold text-[var(--text)]">另一种说法：</span><span className={!en2cn ? "font-serif" : ""}>{r.alternative}</span></p>
          </div>

          <p className="rounded-2xl bg-[var(--accent-soft)] p-3.5 text-sm leading-relaxed"><span className="font-semibold text-[var(--accent)]">下次注意：</span>{r.tip}</p>
          <button className={`${btn} w-full bg-[var(--fill-2)] py-3.5`} disabled={make.isPending} onClick={startMake}>
            {make.isPending ? "出题中…" : "再来一题"}
          </button>
        </div>
      )}

      {(history.data?.records.length ?? 0) > 0 && (
        <div className="mt-5 border-t border-[var(--border)] pt-3">
          <p className="text-sm font-semibold">翻译记录</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {history.data?.records.slice(0, 10).map((rec) => (
              <button key={rec.id} aria-label={`回看翻译 ${rec.title}`} className="rounded-full border border-[var(--border)] px-3 py-1.5 text-sm" onClick={() => openHistory(rec.payload, rec.id)}>{rec.title}</button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

// 听力短文：用词库生成短文+理解题，先听后答
function Listening({ words, speak, notify }: { words: Word[]; speak: SpeakFn; notify: (m: string) => void }) {
  type LQ = { q: string; options: string[]; answer: number; explain: string };
  type LData = { id: number; title: string; passage: string; passageCn: string; usedWords: string[]; questions: LQ[] };
  const [data, setData] = useState<LData | null>(null);
  const [picked, setPicked] = useState<Record<number, number>>({});
  const [showText, setShowText] = useState(false);
  const history = useQuery({ queryKey: ["studyRecords", "listening"], queryFn: () => api.listStudyRecords({ kind: "listening"}) });
  const make = useMutation({ mutationFn: () => api.makeListening({}),
    onSuccess: (r) => { setData(r); setPicked({}); setShowText(false); void history.refetch(); },
    onError: (e) => notify(e instanceof Error ? e.message : "生成失败") });
  const d = data;
  const allAnswered = !!d && d.questions.every((_, qi) => picked[qi] !== undefined);
  const pick = (qi: number, oi: number) => {
    if (!d || picked[qi] !== undefined) return;
    const next = { ...picked, [qi]: oi };
    setPicked(next);
    if (d.questions.every((_, i) => next[i] !== undefined)) {
      // 答完存（短文+成绩可回看），失败重试并提示
      void recordWithRetry(() => api.saveListeningResult({ id: d.id, picked: Object.fromEntries(Object.entries(next).map(([k, v]) => [k, v])) }), notify, "听力成绩")
        .then((r) => { if (r) { notify(`听力完成：${r.correct}/${r.total} 对，成绩已保存`); void history.refetch(); } });
    }
  };
  const openHistory = (payload: string, id: number) => {
    try {
      const parsed = JSON.parse(payload) as LData & { picked?: Record<string, number> };
      setData({ ...parsed, id });
      setPicked(Object.fromEntries(Object.entries(parsed.picked ?? {}).map(([k, v]) => [Number(k), v])));
      setShowText(false);
    } catch { notify("这条听力记录读不出来"); }
  };
  return (
    <section className={card}>
      <h2 className="font-semibold"> 听力短文</h2>
      <p className="text-sm text-[var(--dim)]">用你的词库生成短文，先听两遍再答题；原文、中文翻译、用到词和逐题讲解答完全部题后才解锁。短文与成绩会保存，可回看。</p>
      <button className={`${btn} mt-2 w-full bg-[var(--accent)] text-white`} disabled={make.isPending || words.length < 3} onClick={() => make.mutate()}>
        {make.isPending ? "生成中…": words.length < 3 ? "词库满 3 个词才能生成": d ? "换一篇": "生成听力短文"}
      </button>
      {(history.data?.records.length ?? 0) > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          <span className="self-center text-sm text-[var(--dim)]">历史短文：</span>
          {history.data?.records.slice(0, 8).map((rec) => (
            <button key={rec.id} aria-label={`回看听力 ${rec.title}`} className="rounded-full border border-[var(--border)] px-3 py-1.5 text-sm"onClick={() => openHistory(rec.payload, rec.id)}>{rec.title}</button>
          ))}
        </div>
      )}
      {d && (
        <div className="mt-3">
          <div className="flex items-center gap-2">
            <b className="flex-1">{d.title}</b>
            <button aria-label="播放听力短文"className={`${btn} bg-[var(--accent)] px-3 py-2 text-white`} onClick={() => void speak(d.passage)}>播放</button>
            {allAnswered
              ? <button aria-label="显示或隐藏原文"className={`${btn} bg-[var(--fill-2)] px-3 py-2`} onClick={() => setShowText(!showText)}>{showText ? "藏原文": "看原文"}</button>
              : <span className="rounded-2xl border border-[var(--border)] px-3 py-2 text-sm text-[var(--dim)]"> 原文答完题后解锁</span>}
          </div>
          {showText && allAnswered && <div className="mt-2 rounded-2xl bg-[var(--fill-2)] p-3"><p>{d.passage}</p><p className="mt-1 text-sm text-[var(--dim)]">{d.passageCn}</p>
            {d.usedWords.length > 0 && <p className="mt-1 text-xs text-[var(--dim)]">用到词库词：{d.usedWords.join("、")}</p>}</div>}
          <div className="mt-3 space-y-4">
            {d.questions.map((q, qi) => (
              <div key={qi}>
                <p className="font-semibold">{qi + 1}. {q.q}</p>
                <div className="mt-1 grid gap-1.5">
                  {q.options.map((o, oi) => {
                    const chosen = picked[qi] === oi; const answered = picked[qi] !== undefined;
                    return <button key={oi} aria-label={`第${qi + 1}题选项 ${o}`} disabled={answered} onClick={() => pick(qi, oi)}
                      className={`${btn} px-3 py-2 text-left text-sm ${allAnswered && oi === q.answer ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": answered && chosen && allAnswered ? "border-[var(--danger)] bg-[var(--danger-soft)]": chosen ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`}>{o}</button>;
                  })}
                </div>
                {picked[qi] !== undefined && !allAnswered && <p className="mt-1 text-sm text-[var(--dim)]"> 讲解答完全部题后一起显示（防泄后面题的答案）</p>}
                {allAnswered && <p className="mt-1 text-sm text-[var(--dim)]">{picked[qi] === q.answer ? "答对了。": "答错了。"}{q.explain}</p>}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

// ---- 学习分析 ----
type Analysis = ApiResponse<typeof api, "getAnalysis">;
const MINT = "#0a84ff";
const GOLD = "#ff9500";
const ROSE = "#ff3b30";
const verdictColor = (v: string) =>
  v === "强项" ? MINT : v === "稳定" ? GOLD : v === "薄弱" ? ROSE : "#8e8e93";
const scoreColor = (s: number) => (s < 0 ? "#8e8e93" : s >= 85 ? MINT : s >= 65 ? GOLD : ROSE);
const fmtTime = (t: number) => new Date(t).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
const EXPO = "cubic-bezier(0.32,1.08,0.32,1)";

function useCountUp(target: number, ms = 900): number {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (target < 0) { setValue(target); return; }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setValue(target); return; }
    let raf = 0;
    let start = -1;
    const tick = (t: number) => {
      if (start < 0) start = t;
      const p = Math.min(1, Math.max(0, (t - start) / ms));
      setValue(Math.round(target * (1 - Math.pow(2, -10 * p)) * (p === 1 ? 1 : 1)));
      if (p < 1) raf = requestAnimationFrame(tick);
      else setValue(target);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return value;
}

function CountNum({ value, suffix = "", className = "" }: { value: number; suffix?: string; className?: string }) {
  const shown = useCountUp(value);
  return <span className={`tabular-nums ${className}`}>{value < 0 ? "—" : `${shown}${suffix}`}</span>;
}

/* 综合评分环：单色圆环，分数以弹簧节奏计数 */
function ScoreRing({ score, size = 168 }: { score: number; size?: number }) {
  const shown = useCountUp(score, 1000);
  const r = 76;
  const circ = 2 * Math.PI * r;
  const frac = score < 0 ? 0 : Math.max(0, Math.min(100, shown)) / 100;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={score < 0 ? "综合评分暂无数据" : `综合评分 ${score} 分`}>
      <svg viewBox="0 0 180 180" className="h-full w-full -rotate-90">
        <circle cx="90" cy="90" r={r} fill="none" strokeWidth="13" style={{ stroke: "var(--fill)" }} />
        <circle cx="90" cy="90" r={r} fill="none" stroke={MINT} strokeWidth="13" strokeLinecap="round"
          strokeDasharray={circ} strokeDashoffset={circ * (1 - frac)}
          style={{ transition: "stroke-dashoffset 0.9s cubic-bezier(0.32,0.72,0,1)" }} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[54px] font-semibold leading-none tabular-nums">{score < 0 ? "—" : shown}</span>
        <span className="mt-1.5 text-[13px] text-[var(--dim)]">综合评分</span>
      </div>
    </div>
  );
}

function SectionHead({ title, aside }: { title: string; aside?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <h2>{title}</h2>
      {aside}
    </div>
  );
}

function AnalysisSummaryCard({ go }: { go: (t: Tab) => void }) {
  const q = useQuery({ queryKey: ["analysis", todayStr()], queryFn: () => api.getAnalysis({ today: todayStr() }) });
  const d = q.data;
  const judged = d?.skills.filter((s) => s.count >= 5) ?? [];
  const strongest = [...judged].sort((a, b) => b.rate - a.rate)[0];
  const weakest = [...judged].sort((a, b) => a.rate - b.rate)[0];
  const spark = (d?.trend ?? []).filter((t) => t.rate >= 0);
  const sparkPts = spark.map((t, i) => `${spark.length > 1 ? (i / (spark.length - 1)) * 120 : 60},${30 - (t.rate / 100) * 26}`).join(" ");
  return (
    <section className={card} aria-label="学习概览">
      <div className="flex items-center justify-between">
        <h2>学习概览</h2>
        <button aria-label="查看完整分析" onClick={() => go("stats")}
          className="flex items-center gap-0.5 text-[15px] font-medium text-[var(--accent)]">
          查看全部 <ChevronRight size={16} />
        </button>
      </div>
      {q.isPending && <p className="py-8 text-sm text-[var(--dim)]">正在汇总你的练习、句子与试卷记录…</p>}
      {q.error && <p className="py-4 text-sm text-[var(--dim)]">分析加载失败 <button aria-label="重试加载分析" className="rounded-full bg-[var(--accent-soft)] px-3 py-1 font-semibold text-[var(--accent)]" onClick={() => q.refetch()}>重试</button></p>}
      {d && (
        <>
          <div className="mt-4 flex items-start gap-5">
            <div className="shrink-0">
              <div className="text-[64px] font-semibold leading-none tabular-nums">
                {d.overview.composite < 0 ? "—" : <CountNum value={d.overview.composite} />}
              </div>
              <p className="mt-1.5 text-[13px] text-[var(--dim)]">综合评分</p>
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[15px] leading-relaxed">{d.diagnosis}</p>
              {spark.length > 1 && (
                <svg viewBox="0 0 120 34" className="mt-2.5 h-8 w-[120px]" role="img" aria-label="近14天正确率走势缩略图">
                  <polyline className="line-draw" pathLength={100} points={sparkPts} fill="none" stroke={MINT} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
                </svg>
              )}
            </div>
          </div>
          <div className="mt-5 grid grid-cols-4 divide-x divide-[var(--border)] border-t border-[var(--border)] pt-4 text-center">
            {([
              ["今日正确率", d.overview.todayRate < 0 ? "—" : `${d.overview.todayRate}%`],
              ["总正确率", d.overview.objectiveRate < 0 ? "—" : `${d.overview.objectiveRate}%`],
              ["强项", strongest ? strongest.label : "—"],
              ["薄弱", weakest && weakest.key !== strongest?.key ? weakest.label : "—"],
            ] as [string, string][]).map(([label, value]) => (
              <div key={label} className="px-1">
                <div className={`truncate text-[16px] font-semibold leading-none ${label === "薄弱" && value !== "—" ? "text-[var(--danger)]" : ""}`}>{value}</div>
                <div className="mt-1.5 text-[12px] text-[var(--dim)]">{label}</div>
              </div>
            ))}
          </div>
          {(d.errorKinds[0]?.kind === "词义混淆" || d.errorKinds[0]?.kind === "搭配错") && (
            <button aria-label="去语境辨析练词义与搭配" onClick={() => go("context")}
              className="mt-4 flex w-full items-center justify-between rounded-2xl bg-[var(--accent-soft)] px-4 py-3 text-left">
              <span className="text-[14px] leading-snug">错题多半错在{d.errorKinds[0].kind}（{d.errorKinds[0].count} 次）<span className="block text-[13px] text-[var(--dim)]">去语境辨析逐句分辨意思与搭配</span></span>
              <ChevronRight size={17} className="shrink-0 text-[var(--accent)]" />
            </button>
          )}
        </>
      )}
    </section>
  );
}

/* 能力图：点选维度查看详情 */
function RadarChart({ dims, selected, onSelect }: {
  dims: Analysis["dimensions"]; selected: number; onSelect: (i: number) => void;
}) {
  const C = 110, R = 74;
  const pt = (i: number, frac: number) => {
    const ang = (i / Math.max(1, dims.length)) * Math.PI * 2 - Math.PI / 2;
    return [C + Math.cos(ang) * R * frac, C + Math.sin(ang) * R * frac] as const;
  };
  const poly = (fracOf: (d: Analysis["dimensions"][number]) => number) =>
    dims.map((d, i) => pt(i, fracOf(d)).join(",")).join(" ");
  return (
    <svg viewBox="0 0 220 220" className="mx-auto w-full max-w-[280px]" role="img" aria-label="能力雷达图">
      {[0.25, 0.5, 0.75, 1].map((f) => (
        <polygon key={f} points={poly(() => f)} fill="none" stroke="rgba(128,128,128,0.22)" strokeWidth="1" />
      ))}
      {dims.map((d, i) => {
        const [x, y] = pt(i, 1);
        return <line key={d.key} x1={C} y1={C} x2={x} y2={y} stroke="rgba(128,128,128,0.22)" />;
      })}
      <polygon className="radar-in" points={poly((d) => Math.max(0.04, Math.max(d.score, 0) / 100))}
        fill={MINT} fillOpacity="0.1" stroke={MINT} strokeWidth="1.8" strokeLinejoin="round" />
      {dims.map((d, i) => {
        const [x, y] = pt(i, Math.max(0.04, Math.max(d.score, 0) / 100));
        const [lx, ly] = pt(i, 1.22);
        const active = i === selected;
        return (
          <g key={d.key} onClick={() => onSelect(i)} className="cursor-pointer" role="button" aria-label={`查看${d.label}详情`}>
            <circle cx={x} cy={y} r="16" fill="transparent" />
            <circle cx={x} cy={y} r={active ? 5 : 3.4} fill={MINT} stroke="#ffffff" strokeWidth="1.6"
              style={{ transition: `r 0.45s ${EXPO}` }} />
            <text x={lx} y={ly - 2} textAnchor="middle" fontSize="11.5" fontWeight={active ? 700 : 500}
              style={{ fill: active ? "var(--text)" : "var(--dim)" }}>{d.label}</text>
            <text x={lx} y={ly + 12} textAnchor="middle" fontSize="11" fontWeight="600"
              fill={scoreColor(d.score)} className="tabular-nums">{d.score < 0 ? "—" : d.score}</text>
          </g>
        );
      })}
    </svg>
  );
}

/* 走势：平滑曲线，触摸或滑动查看每日数据 */
function TrendChart({ trend }: { trend: Analysis["trend"] }) {
  const W = 640, H = 230, padL = 14, padR = 14, padT = 26, padB = 30;
  const [active, setActive] = useState(-1);
  const maxCount = Math.max(1, ...trend.map((t) => t.count));
  const x = (i: number) => padL + (i * (W - padL - padR)) / Math.max(1, trend.length - 1);
  const yRate = (r: number) => padT + (1 - r / 100) * (H - padT - padB);
  const pts = trend.map((t, i) => ({ ...t, i, x: x(i), y: t.rate >= 0 ? yRate(t.rate) : -1 })).filter((p) => p.y >= 0);
  const smooth = (ps: typeof pts) => {
    if (ps.length < 2) return "";
    let d = `M ${ps[0]?.x} ${ps[0]?.y}`;
    for (let i = 0; i < ps.length - 1; i++) {
      const p0 = ps[Math.max(0, i - 1)] as (typeof pts)[number];
      const p1 = ps[i] as (typeof pts)[number];
      const p2 = ps[i + 1] as (typeof pts)[number];
      const p3 = ps[Math.min(ps.length - 1, i + 2)] as (typeof pts)[number];
      const c1x = p1.x + (p2.x - p0.x) / 6, c1y = p1.y + (p2.y - p0.y) / 6;
      const c2x = p2.x - (p3.x - p1.x) / 6, c2y = p2.y - (p3.y - p1.y) / 6;
      d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2.x} ${p2.y}`;
    }
    return d;
  };
  const line = smooth(pts);
  const area = pts.length > 1 ? `${line} L ${pts[pts.length - 1]?.x} ${H - padB} L ${pts[0]?.x} ${H - padB} Z` : "";
  const cur = active >= 0 ? trend[active] : undefined;
  const scrub = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const fx = ((e.clientX - rect.left) / rect.width) * W;
    let best = 0, bd = Infinity;
    trend.forEach((_, i) => { const dd = Math.abs(x(i) - fx); if (dd < bd) { bd = dd; best = i; } });
    setActive(best);
  };
  return (
    <div>
      <div className="flex h-7 items-baseline gap-3 tabular-nums text-[12px] text-[var(--dim)]" aria-live="polite">
        {cur ? (
          <>
            <span className="text-[var(--dim)]">{cur.day.slice(5).replace("-", "月")}日</span>
            <span>正确率 <b className="text-[15px]" style={{ color: cur.rate >= 0 ? scoreColor(cur.rate) : undefined }}>{cur.rate < 0 ? "未练习" : `${cur.rate}%`}</b></span>
            <span>{cur.count} 题{cur.count ? ` · 对 ${cur.correct} 题` : ""}</span>
          </>
        ) : <span>触摸或滑动曲线，查看每一天</span>}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full touch-pan-y select-none" role="img" aria-label="近14天正确率走势，可触摸查看每日数据"
        onPointerDown={scrub} onPointerMove={(e) => { if (e.pointerType === "mouse" || e.buttons > 0) scrub(e); }}
        onPointerLeave={() => setActive(-1)}>
        {[0, 50, 100].map((g) => (
          <g key={g}>
            <line x1={padL} x2={W - padR} y1={yRate(g)} y2={yRate(g)} stroke="rgba(128,128,128,0.22)" strokeDasharray="2 6" />
            <text x={W - padR} y={yRate(g) - 5} textAnchor="end" fontSize="15" fill="#8e8e93" className="tabular-nums">{g}%</text>
          </g>
        ))}
        {trend.map((t, i) => {
          const bh = (t.count / maxCount) * (H - padT - padB) * 0.5;
          return (
            <rect key={t.day} x={x(i) - 11} y={H - padB - bh} width="22" height={bh} rx="5"
              fill={i === active ? "rgba(10,132,255,0.4)" : "rgba(128,128,128,0.18)"}
              style={{ transition: `fill 0.3s ease, y 0.8s ${EXPO}, height 0.8s ${EXPO}` }} />
          );
        })}
        {area && <path d={area} fill={MINT} fillOpacity="0.08" />}
        {line && <path className="line-draw" pathLength={100} d={line} fill="none" stroke={MINT} strokeWidth="2.5"
          strokeLinejoin="round" strokeLinecap="round" />}
        {active >= 0 && (
          <line x1={x(active)} x2={x(active)} y1={padT - 8} y2={H - padB} stroke="rgba(128,128,128,0.5)" strokeDasharray="3 5" />
        )}
        {pts.map((p, pi) => (
          <g key={p.day} className="dot-pop" style={{ animationDelay: `${0.3 + pi * 0.08}s` }}>
            <circle cx={p.x} cy={p.y} r={p.i === active ? 8 : 4.6} fill="#ffffff" stroke={MINT} strokeWidth="2.6"
              style={{ transition: `r 0.4s ${EXPO}` }} />
          </g>
        ))}
        {trend.map((t, i) => (i % 2 === 0 || i === trend.length - 1) && (
          <text key={`d-${t.day}`} x={x(i)} y={H - 8} textAnchor="middle" fontSize="15"
            fill={i === active ? MINT : "#8e8e93"} className="tabular-nums">{t.day.slice(5)}</text>
        ))}
      </svg>
    </div>
  );
}

function AnalysisPage({ speak, go }: { speak: SpeakFn; go: (t: Tab) => void }) {
  const q = useQuery({
    queryKey: ["analysis", todayStr()],
    queryFn: () => api.getAnalysis({ today: todayStr() }),
    refetchInterval: 20000,
  });
  const d = q.data;
  const [dimSel, setDimSel] = useState(-1);
  const [skillOrder, setSkillOrder] = useState<"strong" | "weak">("strong");
  if (q.isPending) return (
    <section className={card}>
      <p className="py-16 text-center text-[var(--dim)]">正在汇总全部学习记录…</p>
    </section>
  );
  if (q.error || !d) return (
    <section className={card}>
      <p className="font-semibold text-[var(--danger)]">分析加载失败</p>
      <button aria-label="重试加载完整分析" className={`${btn} mt-3 bg-[var(--accent)] text-white`} onClick={() => q.refetch()}>重试</button>
    </section>
  );
  const o = d.overview;
  const judged = d.skills.filter((s) => s.count >= 5);
  const strongestKey = [...judged].sort((a, b) => b.rate - a.rate)[0]?.key;
  const weakestKey = [...judged].sort((a, b) => a.rate - b.rate)[0]?.key;
  const skillsSorted = [...d.skills].sort((a, b) => {
    const av = a.count >= 5 ? a.rate : -1, bv = b.count >= 5 ? b.rate : -1;
    return skillOrder === "strong" ? bv - av : (av < 0 ? 999 : av) - (bv < 0 ? 999 : bv);
  });
  const dimIdx = dimSel >= 0 && dimSel < d.dimensions.length ? dimSel
    : Math.max(0, d.dimensions.findIndex((x) => x.score >= 0 && x.verdict === "薄弱"));
  const dim = d.dimensions[dimIdx];
  const heroMetrics: [string, number, string][] = [
    ["今日正确率", o.todayRate, "%"],
    ["总正确率", o.objectiveRate, "%"],
    ["已掌握词", o.mastered, `/${o.totalWords}`],
    ["待复习", o.dueToday, " 词"],
  ];
  let step = 0;
  const rise = () => ({ animationDelay: `${Math.min(step++ * 0.05, 0.3)}s` });
  return (
    <div className="space-y-4">
      <section className={`${card} blur-rise`} aria-label="综合评分">
        <div className="flex items-center justify-between gap-3">
          <h2>综合评分</h2>
          <button aria-label="刷新分析" onClick={() => q.refetch()}
            className="flex items-center gap-1.5 rounded-full bg-[var(--fill-2)] px-3.5 py-1.5 text-[13px] font-medium text-[var(--accent)]">
            <RefreshCw size={13} className={q.isFetching ? "animate-spin" : ""} /> 刷新
          </button>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-x-7 gap-y-4">
          <ScoreRing score={o.composite} />
          <div className="min-w-[230px] flex-1">
            <p className="text-[17px] leading-[1.55]">{d.diagnosis}</p>
            <p className="mt-3 text-[13px] leading-relaxed text-[var(--dim)]">
              {o.compositeBasis}
              <br />更新于 {new Date(d.generatedAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })} · 练完一题随之更新
            </p>
          </div>
        </div>
        <div className="mt-6 grid grid-cols-4 divide-x divide-[var(--border)] border-t border-[var(--border)] pt-4 text-center">
          {heroMetrics.map(([label, value, suffix]) => (
            <div key={label} className="px-1">
              <div className="text-[24px] font-semibold leading-none tabular-nums">
                <CountNum value={value} suffix={suffix} />
              </div>
              <div className="mt-1.5 text-[12px] text-[var(--dim)]">{label}</div>
            </div>
          ))}
        </div>
        <p className="mt-4 text-center text-[13px] text-[var(--dim)]">
          连续学习 {o.streakDays} 天 · 客观判分 {o.objectiveCount} 题 · 错题本 {o.wrongBook} 词 · 平均记得概率 {o.avgRetrievability < 0 ? "—" : `${o.avgRetrievability}%`}
        </p>
      </section>

      <div className="grid gap-4 sm:grid-cols-2">
        {/* —— 结论 —— */}
        {d.insights.length > 0 && (
          <section className="panel blur-rise rounded-[16px] p-5" style={rise()}>
            <SectionHead title="结论" />
            <div className="mt-1 divide-y divide-[var(--border)]">
              {d.insights.map((it, i) => (
                <div key={it.title} className="group flex items-start gap-3.5 py-3.5">
                  <span className="font-serif text-[15px] font-semibold tabular-nums" style={{ color: it.level === "strong" ? MINT : it.level === "weak" ? ROSE : it.level === "warn" ? GOLD : "rgba(128,128,128,0.45)" }}>
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-medium leading-snug">{it.title}</p>
                    <p className="mt-1 text-[13px] leading-relaxed text-[var(--dim)]">{it.detail}</p>
                  </div>
                  <button aria-label={it.actionLabel} onClick={() => go(it.tab as Tab)}
                    className="flex shrink-0 items-center gap-0.5 rounded-full bg-[var(--accent-soft)] px-3 py-1.5 text-[13px] font-semibold text-[var(--accent)]"
                    style={{ transitionTimingFunction: EXPO }}>
                    {it.actionLabel}<ChevronRight size={14} className="transition-transform duration-500" style={{ transitionTimingFunction: EXPO }} />
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* —— 能力雷达 —— */}
        <section className="panel blur-rise rounded-[16px] p-5" style={rise()}>
          <SectionHead title="能力维度" aside={<span className="text-[13px] text-[var(--dim)]">点选维度</span>} />
          <div className="mt-1"><RadarChart dims={d.dimensions} selected={dimIdx} onSelect={setDimSel} /></div>
          {dim && (
            <div key={dim.key} className="blur-rise rounded-2xl border border-[var(--border)] bg-[var(--fill-2)] px-4 py-3" style={{ animationDuration: "0.55s" }}>
              <div className="flex items-baseline gap-2.5">
                <span className="text-[15px] font-semibold">{dim.label}</span>
                <span className="text-[12px] font-medium" style={{ color: verdictColor(dim.verdict) }}>{dim.verdict}</span>
                <span className="ml-auto font-serif text-[26px] font-semibold leading-none tabular-nums" style={{ color: scoreColor(dim.score) }}>
                  {dim.score < 0 ? "—" : dim.score}
                </span>
              </div>
              <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--dim)]">{dim.detail}</p>
            </div>
          )}
        </section>

        {/* —— 走势 —— */}
        <section className="panel blur-rise rounded-[16px] p-5 sm:col-span-2" style={rise()}>
          <SectionHead title="正确率走势" aside={
            d.trendCompare.recentCount >= 5 && d.trendCompare.prevCount >= 5 ? (
              <span className="flex items-center gap-1 tabular-nums text-[13px] font-semibold" style={{ color: d.trendCompare.delta >= 0 ? MINT : ROSE }}>
                {d.trendCompare.delta >= 0 ? <TrendingUp size={16} /> : <TrendingDown size={16} />}
                {d.trendCompare.delta >= 0 ? "+" : ""}{d.trendCompare.delta} 个百分点
              </span>
            ) : <span className="text-[13px] text-[var(--dim)]">近 14 天</span>
          } />
          <p className="mt-1 text-[12px] text-[var(--dim)]">曲线为当日正确率，柱形为当日题量；近 7 天 {d.trendCompare.recentCount} 题，前 7 天 {d.trendCompare.prevCount} 题。</p>
          <div className="mt-1"><TrendChart trend={d.trend} /></div>
        </section>

        {/* —— 题型强弱账本 —— */}
        <section className="panel blur-rise rounded-[16px] p-5 sm:col-span-2" style={rise()}>
          <SectionHead title="各题型正确率" aside={
            <div className="flex rounded-full bg-[var(--fill)] p-0.5 text-[13px]">
              {([["strong", "强 → 弱"], ["weak", "弱 → 强"]] as const).map(([v, label]) => (
                <button key={v} aria-label={`按${label}排序`} aria-pressed={skillOrder === v} onClick={() => setSkillOrder(v)}
                  className={`rounded-full px-3 py-1 ${skillOrder === v ? "border border-[var(--glass-border)] bg-[var(--surface)] font-semibold shadow-[0_2px_10px_rgba(31,45,71,0.12)]" : "font-medium text-[var(--dim)]"}`}
                  style={{ transitionTimingFunction: EXPO }}>{label}</button>
              ))}
            </div>
          } />
          <p className="mt-1 text-[12px] text-[var(--dim)]">每项练满 5 题才下强弱结论；自评不计入正确率。</p>
          <div className="mt-3 grid gap-x-8 sm:grid-cols-2">
            {skillsSorted.map((s, si) => (
              <div key={s.key} className="blur-rise border-b border-[var(--border)] py-3 last:border-b-0" style={{ animationDelay: `${0.05 + si * 0.05}s`, animationDuration: "0.7s" }}>
                <div className="flex items-baseline gap-2">
                  <span className="text-[15px] font-medium">{s.label}</span>
                  {(s.key === strongestKey && s.verdict === "强项") && <span className="text-[11px] font-medium" style={{ color: MINT }}>最强</span>}
                  {(s.key === weakestKey && s.verdict === "薄弱") && <span className="text-[11px] font-medium" style={{ color: ROSE }}>最弱</span>}
                  <span className="ml-auto font-serif text-[24px] font-semibold leading-none tabular-nums" style={{ color: scoreColor(s.rate) }}>
                    {s.rate < 0 ? "—" : `${s.rate}%`}
                  </span>
                </div>
                <div className="relative mt-2 h-[3px] rounded-full bg-[var(--fill-2)]">
                  <div className="bar-elastic absolute inset-y-0 left-0 rounded-full"
                    style={{ width: `${Math.max(s.rate, 0)}%`, background: scoreColor(s.rate), animationDelay: `${0.15 + si * 0.06}s` }} />
                  {s.rate >= 0 && <span className="absolute top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#ffffff]"
                    style={{ left: `${s.rate}%`, background: scoreColor(s.rate) }} />}
                </div>
                <p className="mt-1.5 flex justify-between text-[12px] text-[var(--dim)]">
                  <span>{s.count ? `${s.count} 题对 ${s.correct} 题` : "还没练过"}</span>
                  <span style={{ color: verdictColor(s.verdict) }}>{s.verdict}</span>
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* —— 句子运用 —— */}
        <section className="panel blur-rise rounded-[16px] p-5" style={rise()}>
          <SectionHead title="句子运用" />
          <div className="mt-3 grid grid-cols-4 gap-2 text-center">
            {([
              ["生成句子", d.sentence.generated, ""],
              ["造句批改", d.sentence.gradeAvg, " 分"],
              ["翻译研判", d.sentence.transAvg, " 分"],
              ["听力理解", d.sentence.listeningRate, "%"],
            ] as [string, number, string][]).map(([label, value, suffix]) => (
              <div key={label} className="rounded-2xl border border-[var(--border)] bg-[var(--fill-2)] px-1 py-3.5 transition-colors duration-500 hover:border-[var(--accent)]">
                <div className="font-serif text-[20px] font-semibold leading-none"><CountNum value={value} suffix={suffix} /></div>
                <div className="mt-1.5 text-[12px] text-[var(--dim)]">{label}</div>
              </div>
            ))}
          </div>
          <p className="mt-3 text-[12px] leading-relaxed text-[var(--dim)]">
            收藏 {d.sentence.favorites} 句 · 批改 {d.sentence.gradeCount} 次{d.sentence.gradeBest >= 0 ? `（最高 ${d.sentence.gradeBest} 分）` : ""} · 翻译 {d.sentence.transCount} 次
            {d.sentence.transVerdicts.length ? `（${d.sentence.transVerdicts.map((v) => `${v.label} ${v.count}`).join(" · ")}）` : ""}
            {d.sentence.chatCount ? ` · 对话 ${d.sentence.chatCount} 次，目标词用上率 ${d.sentence.chatTargetRate < 0 ? "—" : `${d.sentence.chatTargetRate}%`}` : ""}
          </p>
          {d.sentence.issueTypes.length > 0 && (
            <div className="mt-4">
              <h3 className="text-[13px] font-semibold">翻译问题分布</h3>
              <div className="mt-2.5 space-y-2">
                {d.sentence.issueTypes.map((it, ii) => (
                  <div key={it.type} className="flex items-center gap-2.5 text-[13px]">
                    <span className="w-16 shrink-0 text-[var(--dim)]">{it.type}</span>
                    <div className="relative h-[3px] flex-1 rounded-full bg-[var(--fill-2)]">
                      <div className="bar-elastic absolute inset-y-0 left-0 rounded-full" style={{ width: `${(it.count / (d.sentence.issueTypes[0]?.count ?? 1)) * 100}%`, background: GOLD, animationDelay: `${0.1 + ii * 0.07}s` }} />
                    </div>
                    <span className="w-11 text-right tabular-nums text-[var(--dim)]">{it.count} 处</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {d.sentence.weakSentenceWords.length > 0 && (
            <div className="mt-4">
              <h3 className="text-[13px] font-semibold">句子里最常出问题的词</h3>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {d.sentence.weakSentenceWords.map((w) => (
                  <button key={w.word} aria-label={`播放 ${w.word} 发音`} onClick={() => speak(w.word)}
                    className="rounded-full border border-[var(--border)] px-3.5 py-1.5 text-sm transition-all duration-500 hover:border-[var(--accent)] active:scale-95"
                    style={{ transitionTimingFunction: EXPO }}>
                    <span className="font-serif font-semibold">{w.word}</span> <span style={{ color: ROSE }}>×{w.count}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {d.sentence.gradeCount === 0 && d.sentence.transCount === 0 && (
            <button aria-label="去做翻译研判" onClick={() => go("sentences")}
              className="mt-4 w-full rounded-full border border-[var(--border)] bg-[var(--accent-soft)] py-3 text-sm font-medium transition-all duration-500 hover:bg-[var(--accent-soft)] active:scale-[.98]"
              style={{ transitionTimingFunction: EXPO }}>
              做一次翻译研判，这里开始记录句子强弱
            </button>
          )}
        </section>

        {/* —— 错因 + 考试纪录 —— */}
        <div className="grid gap-4">
          <section className="panel blur-rise rounded-[16px] p-5" style={rise()}>
            <SectionHead title="错因分布" />
            {d.errorKinds.length === 0 ? <p className="mt-2 text-sm text-[var(--dim)]">还没有错题记录。</p> : (
              <div className="mt-3 space-y-2.5">
                {d.errorKinds.map((e, ei) => (
                  <div key={e.kind} className="flex items-center gap-2.5 text-[13px]">
                    <span className="w-[64px] shrink-0 text-[var(--dim)]">{e.kind}</span>
                    <div className="relative h-[3px] flex-1 rounded-full bg-[var(--fill-2)]">
                      <div className="bar-elastic absolute inset-y-0 left-0 rounded-full" style={{ width: `${e.share}%`, background: ROSE, animationDelay: `${0.1 + ei * 0.07}s` }} />
                    </div>
                    <span className="w-[76px] text-right tabular-nums text-[12px] text-[var(--dim)]">{e.count} 次 · {e.share}%</span>
                  </div>
                ))}
              </div>
            )}
          </section>
          <section className="panel blur-rise rounded-[16px] p-5" style={rise()}>
            <SectionHead title="考试与纪录" />
            <dl className="mt-1 divide-y divide-[var(--border)] text-sm">
              {([
                ["试卷", d.exams.examCount ? `${d.exams.examCount} 套 · 平均 ${d.exams.examAvg} · 最高 ${d.exams.examBest}` : "未交卷"],
                ["词文阅读", d.exams.readingCount ? `${d.exams.readingCount} 篇 · 平均 ${d.exams.readingAvg} 分` : "未完成"],
                ["拼写挑战", d.exams.spellingRuns ? `${d.exams.spellingRuns} 局 · 正确率 ${d.exams.spellingRate}% · 最佳 ${d.exams.spellingBest}` : "未挑战"],
                ["快速复习", d.exams.speedRuns ? `${d.exams.speedRuns} 局 · 正确率 ${d.exams.speedRate}% · 最佳 ${d.exams.speedBest}` : "未挑战"],
                ["句子听写", d.exams.dictationRuns ? `${d.exams.dictationRuns} 次 · 平均正确率 ${d.exams.dictationAvg}% · 最佳 ${d.exams.dictationBest}%` : "未听写"],
                ["语境辨析", d.exams.contextAnswered ? `${d.exams.contextAnswered} 题 · 正确率 ${d.exams.contextRate}%（多义 ${d.exams.contextSenseAnswered} 题${d.exams.contextSenseRate >= 0 ? ` ${d.exams.contextSenseRate}%` : ""} · 搭配 ${d.exams.contextCollocationAnswered} 题${d.exams.contextCollocationRate >= 0 ? ` ${d.exams.contextCollocationRate}%` : ""}）` : "未练习"],
                ["词汇量摸底", d.exams.vocabEstimate || "未摸底"],
              ] as [string, string][]).map(([label, value]) => (
                <div key={label} className="flex items-baseline justify-between gap-3 py-2.5">
                  <dt className="shrink-0 text-[var(--dim)]">{label}</dt>
                  <dd className="text-right font-medium text-[var(--dim)]">{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>

        {/* —— 薄弱词 —— */}
        <section className="panel blur-rise rounded-[16px] p-5 sm:col-span-2" style={rise()}>
          <SectionHead title="薄弱词" aside={<span className="text-[13px] text-[var(--dim)]">点喇叭听发音</span>} />
          {d.weakWords.length === 0 ? <p className="mt-2 text-sm text-[var(--dim)]">暂无薄弱词，继续保持。</p> : (
            <ul className="mt-1 grid gap-x-8 sm:grid-cols-2">
              {d.weakWords.map((w) => (
                <li key={w.id} className="flex items-center gap-3 border-b border-[var(--border)] py-3">
                  <button aria-label={`播放 ${w.word} 发音`} onClick={() => speak(w.word)}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--accent-soft)] text-[var(--accent)] transition-all duration-500 hover:bg-[var(--accent-soft)] active:scale-95"
                    style={{ transitionTimingFunction: EXPO }}>
                    <Volume2 size={16} />
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className="truncate"><span className="font-serif text-[18px] font-semibold tracking-[-0.01em]">{w.word}</span> <span className="text-xs text-[var(--dim)]">{w.phonetic} {w.pos}</span></p>
                    <p className="truncate text-[13px] text-[var(--dim)]">{w.meaning}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="tabular-nums text-sm font-semibold" style={{ color: ROSE }}>错 {w.wrongCount} 次</p>
                    <p className="text-xs text-[var(--dim)]">记得概率 {w.retrievability}%{w.lastWrongKind ? ` · ${w.lastWrongKind}` : ""}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {d.strongWords.length > 0 && (
            <>
              <h3 className="mt-4 text-[13px] font-semibold text-[var(--dim)]">已站稳的词</h3>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {d.strongWords.map((w) => (
                  <button key={w.id} aria-label={`播放 ${w.word} 发音`} onClick={() => speak(w.word)}
                    className="rounded-full border border-[var(--border)] bg-[var(--accent-soft)] px-3.5 py-1.5 text-sm text-[var(--accent)] transition-all duration-500 hover:bg-[var(--accent-soft)] active:scale-95"
                    style={{ transitionTimingFunction: EXPO }}>
                    <span className="font-serif font-semibold">{w.word}</span>{w.mastered ? " · 已掌握" : ` · 连对 ${w.streak}`}
                  </button>
                ))}
              </div>
            </>
          )}
        </section>

        {/* —— 词库结构 —— */}
        <section className="panel blur-rise rounded-[16px] p-5" style={rise()}>
          <SectionHead title="词库结构" />
          {([
            ["按级别", d.structure.levels],
            ["按词频", d.structure.freq],
            ["按考频", d.structure.examFreq],
          ] as [string, Analysis["structure"]["levels"]][]).map(([label, rows]) => rows.length > 0 && (
            <div key={label} className="mt-3.5">
              <h3 className="text-[13px] font-semibold">{label}</h3>
              <div className="mt-2 space-y-2">
                {rows.map((r, ri) => (
                  <div key={r.label} className="flex items-center gap-2.5 text-[13px]">
                    <span className="w-[72px] shrink-0 text-[var(--dim)]">{r.label}</span>
                    <div className="relative h-[5px] flex-1 overflow-hidden rounded-full bg-[var(--fill-2)]">
                      <div className="bar-elastic absolute inset-y-0 left-0 rounded-full bg-[var(--fill-2)]" style={{ width: `${o.totalWords ? (r.count / o.totalWords) * 100 : 0}%`, animationDelay: `${0.08 + ri * 0.06}s` }} />
                      <div className="bar-elastic absolute inset-y-0 left-0 rounded-full" style={{ width: `${o.totalWords ? (r.mastered / o.totalWords) * 100 : 0}%`, background: MINT, animationDelay: `${0.16 + ri * 0.06}s` }} />
                    </div>
                    <span className="w-[92px] text-right tabular-nums text-[12px] text-[var(--dim)]">{r.count} 词 · 掌握 {r.mastered}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
          <p className="mt-3 text-[12px] text-[var(--dim)]">亮绿为已掌握部分。词频、考频为参考标注。</p>
        </section>

        {/* —— 最近动态 —— */}
        {d.recent.length > 0 && (
          <section className="panel blur-rise rounded-[16px] p-5" style={rise()}>
            <SectionHead title="最近动态" />
            <ul className="mt-1 divide-y divide-[var(--border)]">
              {d.recent.map((r, i) => (
                <li key={`${r.at}-${i}`} className="flex items-baseline gap-3 py-2.5 text-sm">
                  <span className="w-[72px] shrink-0 rounded-full border border-[var(--border)] bg-[var(--fill-2)] px-2 py-0.5 text-center text-[11px] font-medium text-[var(--dim)]">{r.kind}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-[var(--dim)]">{r.title}</span>
                    <span className="block truncate text-xs text-[var(--dim)]">{r.detail} · {fmtTime(r.at)}</span>
                  </span>
                  {r.score >= 0 && <span className="shrink-0 font-serif text-[18px] font-semibold tabular-nums" style={{ color: scoreColor(r.score) }}>{r.score}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

function Stats({ data, speak, notify, invalidate, onRescue }: { data: State; speak: SpeakFn; notify: (m: string) => void; invalidate: () => void; onRescue: (ids: number[]) => void }) {
  const s = data.stats;
  const acc = s.totalAttempts ? Math.round((s.totalCorrect / s.totalAttempts) * 100) : 0;
  const maxDay = Math.max(1, ...data.daily.map((d) => d.count));
  const fam = [0, 1, 2, 3].map((g) => data.words.filter((w) => w.familiarity === g).length);
  const reset = useMutation({ mutationFn: () => api.resetProgress({}), onSuccess: () => { notify("进度已清空，词库保留"); invalidate(); }, onError: () => notify("清空失败") });
  const [confirmReset, setConfirmReset] = useState(false);
  return (
    <div className="space-y-4">
      <section className="grid grid-cols-3 gap-2 text-center">
        {[["词库", s.total], ["已掌握", s.mastered], ["错题本", s.wrongBook], ["今天到期", s.due], ["总练习", s.totalAttempts], ["总正确率", `${acc}%`]].map(([l, v]) => (
          <div key={l as string} className={card}><div className="text-2xl font-semibold">{v}</div><div className="mt-1 text-xs text-[var(--dim)]">{l}</div></div>
        ))}
      </section>
      <RescueCard notify={notify} onRescue={onRescue} />
      <section className={card}>
        <h2 className="font-semibold">熟悉度分布</h2>
        <div className="mt-3 space-y-2">
          {(["不认识", "模糊", "认识", "熟练"] as const).map((l, g) => (
            <div key={l} className="flex items-center gap-2 text-sm"><span className="w-14">{l}</span>
              <div className="h-4 flex-1 overflow-hidden rounded-full bg-[var(--border)]"><div className={`h-full ${["bg-[var(--danger)]", "bg-[var(--warn)]", "bg-[var(--gold)]", "bg-[var(--accent)]"][g]}`} style={{ width: `${s.total ? ((fam[g] ?? 0) / s.total) * 100 : 0}%`}} /></div>
              <span className="w-10 text-right">{fam[g]} 词</span></div>
          ))}
        </div>
        <p className="mt-2 text-xs text-[var(--dim)]">连对 3 次才标记已掌握，掌握后答错会取消；复习间隔按遗忘曲线拉长，不认识的 10 分钟后重现。熟悉度卡片自评只影响排期、不记连对不记掌握，统计里单独标注。</p>
        <p className="mt-1 text-sm text-[var(--dim)]">客观判分 {s.objectiveAttempts} 题对 {s.objectiveCorrect}（{s.objectiveAttempts ? Math.round((s.objectiveCorrect / s.objectiveAttempts) * 100) : 0}%） · 自评 {s.selfAttempts} 次认 {s.selfCorrect}（自评不计入掌握）</p>
      </section>
      <section className={card}>
        <h2 className="font-semibold">近 14 天练习量</h2>
        {data.daily.length === 0 ? <p className="mt-2 text-sm text-[var(--dim)]">还没有练习记录</p> : (
          <div className="mt-3 flex items-end gap-1"role="img"aria-label="近14天练习量柱状图">
            {data.daily.map((d) => (
              <div key={d.day} className="flex flex-1 flex-col items-center gap-1">
                <span className="text-[10px] text-[var(--dim)]">{d.count}</span>
                <div className="w-full rounded-t bg-[var(--accent)]"style={{ height: `${Math.max(6, (d.count / maxDay) * 90)}px`}} />
                <span className="text-[10px] text-[var(--dim)]">{d.day.slice(5)}</span>
              </div>
            ))}
          </div>
        )}
        <p className="mt-2 text-sm text-[var(--dim)]"> 连续学习 {s.streakDays} 天 · 今日 {s.todayCount} 题对 {s.todayCorrect} 题</p>
      </section>
      <section className={card}>
        <h2 className="font-semibold"> 遗忘预测（未来 7 天到期）</h2>
        <div className="mt-3 flex items-end gap-1"role="img"aria-label="未来7天到期词数">
          {data.forecast.map((f, i) => (
            <div key={f.day} className="flex flex-1 flex-col items-center gap-1">
              <span className="text-[10px] text-[var(--dim)]">{f.due}</span>
              <div className={`w-full rounded-t ${i === 0 && f.due > 0 ? "bg-[var(--danger)]": "bg-[var(--gold)]"}`} style={{ height: `${Math.max(6, (f.due / Math.max(1, ...data.forecast.map((x) => x.due))) * 70)}px`}} />
              <span className="text-[10px] text-[var(--dim)]">{i === 0 ? "今天": f.day.slice(5)}</span>
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-[var(--dim)]">按间隔重复排期预测；「今天到期」与首页、练习今日计划同一口径（今天结束前到期，含已逾期）。今天的先清掉，后面就不会堆积。</p>
      </section>
      {data.modeStats.length > 0 && (
        <section className={card}>
          <h2 className="font-semibold">各模式正确率</h2>
          <div className="mt-2 space-y-1.5 text-sm">
            {data.modeStats.map((m) => {
              const label = (MODES.find(([k]) => k === m.mode)?.[1] ?? ({ "root-card": "词根卡片", "root-choice": "词根选择", "root-assemble": "拆词拼写", "wrong-camp": "错词专项", "reading-cloze": "词文挖空", "spelling-listen": "拼写·听音", "spelling-meaning": "拼写·看义", "chat": "对话", "exam": "试卷", "stress": "重音小练", "context-sense": "语境·多义", "context-collocation": "语境·搭配"} as Record<string, string>)[m.mode] ?? m.mode) + (m.kind === "自评"? "（自评）": "");
              const pct = m.count ? Math.round((m.correct / m.count) * 100) : 0;
              return <div key={m.mode} className="flex items-center gap-2"><span className="w-28 shrink-0">{label}</span>
                <div className="h-3.5 flex-1 overflow-hidden rounded-full bg-[var(--border)]"><div className={`h-full ${pct >= 80 ? "bg-[var(--accent)]": pct >= 60 ? "bg-[var(--warn)]": "bg-[var(--danger)]"}`} style={{ width: `${pct}%`}} /></div>
                <span className="w-20 text-right text-[var(--dim)]">{pct}% · {m.count}题</span></div>;
            })}
          </div>
        </section>
      )}
      <section className={card}>
        <h2 className="font-semibold">记忆调度</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">每个词都有稳定性（记忆能维持多少天）、难度（1–10）与记得概率；练习按记得概率从低到高排，最容易忘的先练。</p>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm"><span className="font-semibold">目标保持率 {data.retention}%</span>
          {[80, 85, 90, 95].map((pct) => <RetentionBtn key={pct} pct={pct} cur={data.retention} notify={notify} invalidate={invalidate} />)}
          <span className="text-xs text-[var(--dim)]">越高复习越勤、记得越牢</span></div>
        <div className="mt-3 space-y-1.5 text-sm">
          {[...data.words].filter((w) => !w.mastered).sort((a, b) => a.retrievability - b.retrievability).slice(0, 8).map((w) => (
            <div key={w.id} className="flex items-center gap-2">
              <button aria-label={`播放 ${w.word} 发音`} className="w-28 shrink-0 truncate text-left font-serif font-semibold"onClick={() => speak(w.word)}>{w.word}</button>
              <div className="h-3.5 flex-1 overflow-hidden rounded-full bg-[var(--border)]"><div className={`h-full ${w.retrievability >= 85 ? "bg-[var(--accent)]": w.retrievability >= 65 ? "bg-[var(--warn)]": "bg-[var(--danger)]"}`} style={{ width: `${Math.max(w.retrievability, 3)}%`}} /></div>
              <span className="w-44 shrink-0 text-right text-xs text-[var(--dim)]">记得概率 {w.retrievability}% · 稳定 {w.stability}天 · {w.dueAt <= Date.now() ? "已到期": `${Math.ceil((w.dueAt - Date.now()) / 86400000)}天后到期`}</span>
            </div>
          ))}
          {data.words.length === 0 && <p className="text-[var(--dim)]">词库还是空的</p>}
        </div>
      </section>
      {confirmReset
        ? <div className="flex gap-2"><button className={`${btn} flex-1 bg-[var(--danger)] text-white`} onClick={() => reset.mutate()}>确认清空进度</button><button className={`${btn} flex-1 bg-[var(--fill-2)] bg-[var(--surface)]`} onClick={() => setConfirmReset(false)}>取消</button></div>
        : <button className={`${btn} w-full border border-[var(--danger)] bg-[var(--surface)] text-[var(--danger)]`} onClick={() => setConfirmReset(true)}>清空练习进度（保留词库）</button>}
    </div>
  );
}

// ---- 词根记忆：拆解图谱 + 同根家族串记 + 词根练习 + 掌握统计/遗忘联动 ----
type RootStat = State["rootStats"][number];
type RootMode = "card"| "choice"| "assemble";

function Roots({ words, rootStats, speak, notify, invalidate }: { words: Word[]; rootStats: RootStat[]; speak: SpeakFn; notify: (m: string) => void; invalidate: () => void }) {
  const [q, setQ] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [onlyFamily, setOnlyFamily] = useState(false);
  const analyze = useMutation({
    mutationFn: async (force: boolean) => {
      let total = 0; let remaining = 0;
      for (let round = 0; round < 4; round++) {
        const r = await api.analyzeRoots({ limit: 60, force: force && round === 0 });
        total += r.analyzed; remaining = r.remaining;
        if (remaining <= 0 || r.analyzed === 0) break;
      }
      return { total, remaining };
    },
    onSuccess: (r) => { notify(r.remaining ? `已拆 ${r.total} 个，还剩 ${r.remaining} 个，再点一次补拆`: `全部拆解完成，本次拆了 ${r.total} 个`); invalidate(); },
    onError: (e) => notify(e instanceof Error ? e.message : "拆解失败，请重试"),
  });
  const addFamily = useMutation({
    mutationFn: (w: string) => api.addWord({ word: w, meaning: ""}),
    onSuccess: (r) => { notify(r.message); invalidate(); },
    onError: () => notify("加入失败"),
  });
  const analyzed = words.filter((w) => w.rootKey);
  const families = useMemo(() => {
    const map = new Map<string, Word[]>();
    for (const w of analyzed) { const arr = map.get(w.rootKey) ?? []; arr.push(w); map.set(w.rootKey, arr); }
    return [...map.entries()].map(([rootKey, ws]) => ({
      rootKey, words: ws,
      meaning: ws.find((w) => w.rootMeaning)?.rootMeaning ?? "",
      stat: rootStats.find((r) => r.rootKey === rootKey),
      suggestions: [...new Map(ws.flatMap((w) => w.rootFamily).map((f) => [f.word.toLowerCase(), f])).values()]
        .filter((f) => !words.some((w) => w.word.toLowerCase() === f.word.toLowerCase())),
    })).sort((a, b) => b.words.length - a.words.length || (b.stat?.dueWords ?? 0) - (a.stat?.dueWords ?? 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [words, rootStats]);
  const bigFamilies = families.filter((f) => f.words.length >= 2);
  const totalRootAttempts = rootStats.reduce((a, r) => a + r.correctCount + r.wrongCount, 0);
  const totalRootCorrect = rootStats.reduce((a, r) => a + r.correctCount, 0);
  const masteredRoots = rootStats.filter((r) => r.mastered).length;
  const dueFamilyWords = rootStats.reduce((a, r) => a + r.dueWords, 0);
  const shown = families.filter((f) =>
    (!onlyFamily || f.words.length >= 2) &&
    (!q || f.rootKey.includes(q.toLowerCase()) || f.meaning.includes(q) || f.words.some((w) => w.word.toLowerCase().includes(q.toLowerCase()) || w.meaning.includes(q))));
  const weakRoots = [...rootStats].filter((r) => r.wrongCount > 0 || r.dueWords > 0)
    .sort((a, b) => (b.wrongCount + b.dueWords) - (a.wrongCount + a.dueWords)).slice(0, 8);

  return (
    <div className="space-y-4">
      <section className={card}>
        <h2 className="font-semibold"> 词根记忆</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">每个词拆成<span className="text-[var(--gold)]">前缀</span>+<span className="text-[var(--accent)]">词根</span>+<span className="text-[var(--warn)]">后缀</span>并给联想记忆法；同根词串成家族一起记，记一个词根带一串词。词根练习答错，同根家族词会提前到期一起复习。</p>
        <div className="mt-3 grid grid-cols-4 gap-2 text-center">
          {[["已拆解", `${analyzed.length}/${words.length}`], ["词根数", families.length], ["家族(≥2词)", bigFamilies.length], ["词根已掌握", masteredRoots]].map(([l, v]) => (
            <div key={l as string} className="rounded-2xl bg-[var(--fill-2)] p-2"><div className="text-xl font-semibold">{v}</div><div className="text-xs text-[var(--dim)]">{l}</div></div>
          ))}
        </div>
        <p className="mt-2 text-sm text-[var(--dim)]">词根练习 {totalRootAttempts} 次，正确率 {totalRootAttempts ? Math.round((totalRootCorrect / totalRootAttempts) * 100) : 0}% · 家族词今日到期 {dueFamilyWords} 个</p>
        <div className="mt-3 flex gap-2">
          <button className={`${btn} flex-1 bg-[var(--accent)] text-white`} disabled={analyze.isPending || !words.length} onClick={() => analyze.mutate(false)}>
            {analyze.isPending ? "拆解中…": analyzed.length < words.length ? `拆解剩下 ${words.length - analyzed.length} 个词`: "全部已拆解 "}
          </button>
          <button className={`${btn} bg-[var(--fill-2)]`} disabled={analyze.isPending || !words.length} onClick={() => analyze.mutate(true)}>全部重拆</button>
        </div>
      </section>

      <RootPractice words={analyzed} rootStats={rootStats} speak={speak} notify={notify} invalidate={invalidate} />

      {weakRoots.length > 0 && (
        <section className={card}>
          <h2 className="font-semibold"> 词根掌握</h2>
          <div className="mt-2 space-y-2 text-sm">
            {weakRoots.map((r) => {
              const pct = r.wordCount ? Math.round((r.masteredWords / r.wordCount) * 100) : 0;
              return (
                <div key={r.rootKey} className="flex items-center gap-2">
                  <span className="w-28 shrink-0"><b className="font-serif">{r.rootKey}</b> <span className="text-[var(--dim)]">{r.rootMeaning}</span></span>
                  <div className="h-3.5 flex-1 overflow-hidden rounded-full bg-[var(--border)]"><div className={`h-full ${pct >= 80 ? "bg-[var(--accent)]": pct >= 40 ? "bg-[var(--warn)]": "bg-[var(--danger)]"}`} style={{ width: `${Math.max(pct, 4)}%`}} /></div>
                  <span className="w-32 shrink-0 text-right text-xs text-[var(--dim)]">掌握 {r.masteredWords}/{r.wordCount} 词 · 错 {r.wrongCount} · 到期 {r.dueWords}</span>
                </div>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-[var(--dim)]">词根连对 3 次标记掌握；答错清零并把同根家族词提前到今天到期，串记补漏。</p>
        </section>
      )}

      <section className={card}>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="flex-1 font-semibold"> 词根家族图谱</h2>
          <button aria-label="只看家族"onClick={() => setOnlyFamily(!onlyFamily)} className={`${btn} px-3 py-2 text-sm ${onlyFamily ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`}>只看家族（≥2词）</button>
        </div>
        <input aria-label="搜索词根或单词"value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜词根 / 单词 / 中文，如 day、星期…"className="mt-2 w-full rounded-2xl border border-[var(--border)] bg-[var(--fill-2)] px-4 py-3 outline-none focus:border-[var(--accent)]"/>
        {shown.length === 0 && <p className="py-6 text-center text-[var(--dim)]">{words.length ? "没有匹配的词根": "词库还是空的，先去首页加单词"}</p>}
        <ul className="mt-3 space-y-3">
          {shown.map((f) => (
            <li key={f.rootKey} className="rounded-2xl border border-[var(--border)] p-3">
              <button aria-label={`展开词根 ${f.rootKey}`} className="w-full text-left"onClick={() => setExpanded(expanded === f.rootKey ? null : f.rootKey)}>
                <span className="font-serif text-2xl font-semibold text-[var(--accent)]">{f.rootKey}</span>
                <span className="ml-2">{f.meaning}</span>
                {f.stat?.mastered && <span className="ml-2 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-xs text-[var(--accent)]">词根已掌握</span>}
                {!!f.stat?.dueWords && <span className="ml-2 rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-xs text-[var(--danger)]">{f.stat.dueWords} 个到期</span>}
                <span className="float-right text-[var(--dim)]">{expanded === f.rootKey ? "收起 ▲": `展开 ${f.words.length} 词 ▼`}</span>
              </button>
              {/* 家族链：词根在左，同根词串成一条链 */}
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="rounded-full bg-[var(--accent)] px-2.5 py-1 text-xs font-semibold text-white">{f.rootKey}</span>
                {f.words.map((w) => (
                  <span key={w.id} className="inline-flex items-center gap-1.5">
                    <span className="h-0.5 w-3 bg-[var(--accent-soft)]0"/>
                    <button aria-label={`播放 ${w.word} 发音`} onClick={() => speak(w.word)}
                      className={`rounded-full border px-2.5 py-1 text-sm ${w.mastered ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "border-[var(--border)] bg-[var(--fill-2)]"}`}>
                      <b className="font-serif">{w.word}</b> <span className="text-xs text-[var(--dim)]">{meaningOf(w).slice(0, 10)}</span>
                    </button>
                  </span>
                ))}
              </div>
              {expanded === f.rootKey && (
                <div className="mt-3 space-y-3">
                  {f.words.map((w) => (
                    <div key={w.id} className="rounded-xl bg-[var(--fill-2)] p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <b className="font-serif text-lg">{w.word}</b><span className="text-sm text-[var(--dim)]">{w.phonetic} {posOf(w)}</span>
                        <span>{meaningOf(w)}</span>
                        <button aria-label={`播放 ${w.word} 发音`} className="ml-auto rounded-full bg-[var(--accent-soft)] px-3 py-1.5"onClick={() => speak(w.word)}><Volume2 size={16} className="inline-block align-[-2px]" /></button>
                      </div>
                      <div className="mt-2"><RootParts w={w} /></div>
                      {w.rootMnemonic && <p className="mt-1.5 text-sm"> {w.rootMnemonic}</p>}
                      {w.rootOrigin && <p className="mt-0.5 text-xs text-[var(--dim)]">词源：{w.rootOrigin}</p>}
                    </div>
                  ))}
                  {f.suggestions.length > 0 && (
                    <div>
                      <p className="text-sm font-semibold">同根扩展（点 ＋ 加入词库并拆解）：</p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {f.suggestions.map((sug) => (
                          <button key={sug.word} aria-label={`加入同根词 ${sug.word}`} disabled={addFamily.isPending} onClick={() => addFamily.mutate(sug.word)}
                            className="rounded-full bg-[var(--accent-soft)] px-3 py-2 text-sm font-medium text-[var(--accent)]"><b className="font-serif">{sug.word}</b> {sug.meaning} ＋</button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function RootPractice({ words, rootStats, speak, notify, invalidate }: { words: Word[]; rootStats: RootStat[]; speak: SpeakFn; notify: (m: string) => void; invalidate: () => void }) {
  const [mode, setMode] = useState<RootMode>("card");
  const [queue, setQueue] = useState<Word[]>([]);
  const [pos, setPos] = useState(0);
  const [right, setRight] = useState(0);
  const [done, setDone] = useState(false);
  const record = useMutation({
    mutationFn: async (a: { wordId: number; correct: boolean }) => {
      const r = await recordWithRetry(() => api.recordRootAttempt({ wordId: a.wordId, mode: `root-${mode}`, correct: a.correct, today: todayStr() }), notify, "词根练习记录");
      if (!r) throw new Error("record failed");
      return r;
    },
    onSuccess: (r) => { if (r.familyPulled > 0) notify(`词根 ${r.rootKey} 答错，同根 ${r.familyPulled} 个词已提前到期一起复习`); invalidate(); },
    onError: () => {},
  });
  const start = () => {
    const now = Date.now();
    const weakKeys = new Set(rootStats.filter((r) => r.wrongCount > 0 || r.dueWords > 0).map((r) => r.rootKey));
    let pool = words.filter((w) => w.rootParts.length > 0);
    if (mode === "assemble") pool = pool.filter((w) => w.rootParts.length >= 2);
    if (!pool.length) { notify(mode === "assemble"? "还没有可拆成多块的词，先拆解更多单词": "还没有拆解好的词，先点上面拆解"); return; }
    // 优先到期/错题/弱词根的词（遗忘复习联动），其余随机
    const prio = shuffle(pool.filter((w) => (w.dueAt <= now && !w.mastered) || w.wrongCount > 0 || weakKeys.has(w.rootKey)));
    const rest = shuffle(pool.filter((w) => !prio.includes(w)));
    const q = [...prio, ...rest].slice(0, 10);
    setQueue(q); setPos(0); setRight(0); setDone(false);
    void prefetchAudio(q.map((w) => w.word)); void prefetchAudio(q.map((w) => meaningOf(w)), "zh");
  };
  const cur = queue[pos];
  const answer = (correct: boolean) => {
    if (!cur) return;
    record.mutate({ wordId: cur.id, correct });
    if (correct) setRight((r) => r + 1);
  };
  const next = () => { if (pos + 1 >= queue.length) setDone(true); else setPos(pos + 1); };
  return (
    <section className={card}>
      <h2 className="font-semibold"> 词根练习</h2>
      <div className="mt-2 grid grid-cols-3 gap-2">
        {([["card", "词根卡片"], ["choice", "词根选择"], ["assemble", "拆词拼写"]] as [RootMode, string][]).map(([m, l]) => (
          <button key={m} aria-label={l} onClick={() => { setMode(m); setQueue([]); setDone(false); }}
            className={`${btn} px-1 ${mode === m ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`}>{l}</button>
        ))}
      </div>
      <p className="mt-1.5 text-xs text-[var(--dim)]">
        {mode === "card"? "看词根想含义和家族词，翻开自评；优先练到期/弱词根。": mode === "choice"? "拆解里词根被遮住，选出正确词根。": "按顺序点选前缀/词根/后缀拼出单词，混有干扰块。"}
        答错同根词提前到期串记复习，连对 3 次词根掌握。
      </p>
      {(!queue.length || done) && (
        <div className="mt-3">
          {done && <div className="mb-3 rounded-2xl bg-[var(--accent-soft)] p-4 text-center"><div className="text-2xl font-semibold">本轮 {right} / {queue.length} 对</div><p className="text-sm text-[var(--dim)]">答错的词根已把同根家族词提前到期，去练习页今日计划串记</p></div>}
          <button className={`${btn} w-full bg-[var(--accent)] py-3.5 text-lg text-white`} onClick={start} disabled={!words.length}>{done ? "再来一轮": "开始词根练习（10 题）"}</button>
        </div>
      )}
      {!!queue.length && !done && cur && (
        <div className="mt-3">
          <div className="flex justify-between text-sm text-[var(--dim)]"><span>第 {pos + 1} / 共 {queue.length} 题</span><span>已对 {right}</span></div>
          <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-[var(--border)]"><div className="h-full bg-[var(--accent)] transition-all"style={{ width: `${(pos / queue.length) * 100}%`}} /></div>
          <RootQuestion key={`${cur.id}-${pos}-${mode}`} w={cur} all={words} mode={mode} speak={speak} onAnswer={answer} onNext={next} />
          <button className={`${btn} mt-2 w-full bg-[var(--fill-2)] text-[var(--dim)]`} onClick={() => { setQueue([]); setDone(false); }}>结束本轮</button>
        </div>
      )}
    </section>
  );
}

function RootQuestion({ w, all, mode, speak, onAnswer, onNext }: { w: Word; all: Word[]; mode: RootMode; speak: SpeakFn; onAnswer: (c: boolean) => void; onNext: () => void }) {
  const [feedback, setFeedback] = useState<""| "right"| "wrong">("");
  const [revealed, setRevealed] = useState(false);
  const finish = (correct: boolean) => {
    if (feedback) return;
    setFeedback(correct ? "right": "wrong"); setRevealed(true); onAnswer(correct);
  };
  const family = all.filter((x) => x.rootKey === w.rootKey && x.id !== w.id);
  const options = useMemo(() => {
    // 干扰词根按形近（同首字母/长度相近/公共前缀）与义近挑，排除词根义重叠的防双解
    const uniq = [...new Map(all.filter((x) => x.rootKey && x.rootKey !== w.rootKey && !meaningOverlap(x.rootMeaning, w.rootMeaning)).map((x) => [x.rootKey, x])).values()];
    const commonPrefix = (a: string, b: string) => { let n = 0; while (n < a.length && n < b.length && a[n] === b[n]) n++; return n; };
    const others = uniq.map((x) => ({ x, score: -commonPrefix(x.rootKey, w.rootKey) * 2
      + (x.rootKey[0] === w.rootKey[0] ? 0 : 2) + Math.abs(x.rootKey.length - w.rootKey.length)
      + Math.abs(x.rootMeaning.length - w.rootMeaning.length) / 4 + Math.random() }))
      .sort((a, b) => a.score - b.score).slice(0, 3).map((c) => c.x);
    return shuffle([{ rootKey: w.rootKey, rootMeaning: w.rootMeaning }, ...others.map((x) => ({ rootKey: x.rootKey, rootMeaning: x.rootMeaning }))]);
  }, [w, all]);
  const revealBlock = revealed && (
    <div className="mt-3 rounded-2xl bg-[var(--fill-2)] p-3 text-center">
      <p><b className="font-serif text-xl">{w.word}</b> {w.phonetic} {posOf(w)} · {meaningOf(w)}
        <button aria-label={`播放 ${w.word} 发音`} className="ml-2 rounded-full bg-[var(--accent)] px-3 py-1 text-white"onClick={() => speak(w.word)}><Volume2 size={16} className="inline-block align-[-2px]" /></button></p>
      <div className="mt-2"><RootParts w={w} /></div>
      {w.example && <p className="mt-2 text-sm"><Highlighted text={w.example} targets={[w.word]} /> <button aria-label="播放例句"className="ml-1 rounded-full bg-[var(--accent-soft)] px-2 py-1 text-[var(--accent)]" onClick={() => speak(w.example)}><Volume2 size={16} className="inline-block align-[-2px]" /></button><br /><span className="text-[var(--dim)]">{w.exampleCn}</span></p>}
      {w.rootMnemonic && <p className="mt-2 text-sm"> 联想记忆：{w.rootMnemonic}</p>}
      {family.length > 0 && <p className="mt-1 text-sm"> 同根家族：{family.map((x) => `${x.word}（${meaningOf(x)}）`).join("、")}</p>}
      {feedback && <p className={`mt-2 font-semibold ${feedback === "right"? "text-[var(--accent)]": "text-[var(--danger)]"}`}>{feedback === "right"? "答对了": "答错了，同根词已提前到期一起复习"}</p>}
      {feedback && <TeachPanel w={w} why={feedback === "right" ? `你答对了。词根 ${w.rootKey} 的意思和 ${w.word} 的拼写都对上了，下面把拆解再巩固一遍。` : `这题没答对。同根词已经提前到期，会陪你一起复习；先把下面 ${w.word} 的拆解、意思和记忆方法看懂。`} />}
      <button className={`${btn} mt-3 bg-[var(--accent)] text-white`} onClick={onNext}>下一题</button>
    </div>
  );
  if (mode === "card") return (
    <div className="mt-3 text-center">
      <p className="text-sm text-[var(--dim)]">这个词根是什么意思？能想起哪些同根词？</p>
      <div className="font-serif text-5xl font-semibold text-[var(--accent)]">{w.rootKey}</div>
      <p className="mt-1 text-sm text-[var(--dim)]">家族共 {family.length + 1} 个词在你的词库里 · 自评只影响排期，不记连对不记掌握</p>
      {!revealed
        ? <button className={`${btn} mt-4 w-full bg-[var(--fill-2)]`} onClick={() => setRevealed(true)}>想好了，翻开看</button>
        : !feedback && (
          <div>
            <p className="mt-3 text-xl font-semibold">{w.rootKey} = {w.rootMeaning}</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button aria-label="词根不认识"className={`${btn} bg-[var(--danger)] text-white`} onClick={() => finish(false)}>不认识</button>
              <button aria-label="词根认识"className={`${btn} bg-[var(--accent)] text-white`} onClick={() => finish(true)}>认识</button>
            </div>
          </div>
        )}
      {revealBlock}
    </div>
  );
  if (mode === "choice") return (
    <div className="mt-3 text-center">
      <p className="text-sm text-[var(--dim)]">「{meaningOf(w)}」{posOf(w) ? `（${posOf(w)}）`: ""}这个词的拆解里，被遮住的词根是哪个？</p>
      <div className="mt-3"><RootParts w={w} maskRoot={!revealed} /></div>
      {!revealed && w.example && <p className="mt-2 text-sm text-[var(--dim)]">例句：{blankTarget(w.example, w.word)}<br /> 音标、发音、中文翻译答后解锁</p>}
      {options.length < 4 && <p className="mt-2 text-sm text-[var(--warn)]">可用的干扰词根不够，本题只有 {options.length} 个选项</p>}
      <div className="mt-4 grid gap-2">
        {options.map((o) => {
          const isRight = o.rootKey === w.rootKey;
          return <button key={o.rootKey} aria-label={`词根选项 ${o.rootKey}`} disabled={!!feedback} onClick={() => finish(isRight)}
            className={`${btn} text-left ${feedback && isRight ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`}>
            <b className="font-serif">{o.rootKey}</b> <span className="text-[var(--dim)]">{o.rootMeaning}</span></button>;
        })}
      </div>
      {revealBlock}
    </div>
  );
  return <AssembleQuestion w={w} all={all} feedback={feedback} finish={finish} revealBlock={revealBlock} />;
}

function AssembleQuestion({ w, all, feedback, finish, revealBlock }: { w: Word; all: Word[]; feedback: string; finish: (c: boolean) => void; revealBlock: ReactNode }) {
  const [pool] = useState(() => {
    const distractors = shuffle(all.filter((x) => x.id !== w.id).flatMap((x) => x.rootParts))
      .filter((part) => !w.rootParts.some((p) => p.text.toLowerCase() === part.text.toLowerCase()))
      .slice(0, 2);
    return shuffle([...w.rootParts.map((part) => ({ ...part, real: true })), ...distractors.map((part) => ({ ...part, real: false }))]);
  });
  const [picked, setPicked] = useState<number[]>([]);
  const pick = (i: number) => {
    if (feedback || picked.includes(i)) return;
    const nextPicked = [...picked, i]; setPicked(nextPicked);
    if (nextPicked.length === w.rootParts.length) {
      const ok = nextPicked.every((x, idx) => (pool[x]?.text ?? "").toLowerCase() === (w.rootParts[idx]?.text ?? "").toLowerCase());
      finish(ok);
    }
  };
  return (
    <div className="mt-3 text-center">
      <p className="text-sm text-[var(--dim)]">按顺序拼出「{meaningOf(w)}」{posOf(w) ? `${posOf(w)}`: ""}{w.phonetic ? `${w.phonetic}`: ""}（{w.rootParts.length} 块，混有干扰块）</p>
      {!feedback && w.example && <p className="mt-1 text-sm text-[var(--dim)]">例句：{blankTarget(w.example, w.word)}<br /> 发音、中文翻译答后解锁</p>}
      <div className="mt-3 flex flex-wrap justify-center gap-1.5">
        {w.rootParts.map((_, i) => (
          <button key={i} aria-label={picked[i] !== undefined ? `退回块 ${pool[picked[i] as number]?.text}`: `空位 ${i + 1}`}
            onClick={() => !feedback && setPicked(picked.slice(0, i))}
            className={`min-h-[52px] min-w-[72px] rounded-xl border-2 px-2 font-serif text-lg font-semibold ${picked[i] !== undefined ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "border-dashed border-[var(--border)]"}`}>
            {picked[i] !== undefined ? pool[picked[i] as number]?.text : ""}
          </button>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap justify-center gap-1.5">
        {pool.map((part, i) => (
          <button key={i} aria-label={`拆解块 ${part.text}`} disabled={picked.includes(i) || !!feedback} onClick={() => pick(i)}
            className={`rounded-xl border px-3 py-2.5 disabled:opacity-25 ${PART_STYLE[part.type] ?? PART_STYLE.other}`}>
            <b className="font-serif text-lg">{part.text}</b><span className="ml-1 text-xs">{part.meaning}</span>
          </button>
        ))}
      </div>
      {!feedback && <button className={`${btn} mt-3 bg-[var(--fill-2)]`} onClick={() => setPicked([])}>清空重拼</button>}
      {revealBlock}
    </div>
  );
}

// ---- 模拟试卷：听力/单选/完形/阅读/选词填空/首字母/翻译/写作 ----
// 满分100：听力10 单选10 完形20 阅读15 选词8 首字母8 翻译9 写作20。计时交卷，客观题即时判分+解析，
// 翻译写作AI按考试标准批改，答错的词库词进错题本，可导出可打印的试卷与答案解析。
type Mcq = { q: string; options: string[]; answer: number; explain: string; word: string};
type Paper = {
listening: { script: string; scriptCn: string; questions: Mcq[]};
choice: Mcq[];
cloze: { passage: string; passageCn: string; questions: { options: string[]; answer: number; explain: string; word: string}[]};
reading: { passage: string; passageCn: string; questions: Mcq[]};
wordBank: { words: string[]; passage: string; passageCn: string; answers: string[]; explains: string[]};
initials: { passage: string; passageCn: string; hints: string[]; answers: string[]; explains: string[]};
translation: { cn: string; reference: string; explain: string}[];
writing: { prompt: string; model: string; rubric: string};
};
const EXAM_MINUTES: Record<string, number> = { "小学": 45, "初中": 60, "高中": 90, "四级": 90};
const LETTERS = ["A", "B", "C", "D"];

function examHtml(title: string, level: string, paper: Paper, withAnswers: boolean): string {
const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const mcqHtml = (qs: Mcq[], start: number) => qs.map((q, i) =>
`<p>${start + i}. ${esc(q.q)}<br>${q.options.map((o, oi) => `${LETTERS[oi]}. ${esc(o)}`).join("&nbsp;&nbsp;")}${withAnswers? `<br><b>答案：${LETTERS[q.answer]}</b> 解析：${esc(q.explain)}`: ""}</p>`).join("");
return `<!doctype html><html lang="zh"><head><meta charset="utf-8"><title>${esc(title)}${withAnswers? "（答案解析）": ""}</title>
<style>body{font-family:serif;max-width:800px;margin:24px auto;padding:0 20px;line-height:1.7}h1{text-align:center}h2{margin-top:28px;border-bottom:1px solid #999;padding-bottom:4px}.passage{white-space:pre-wrap}</style></head><body>
<h1>${esc(title)}${withAnswers? "（答案解析）": ""}</h1><p style="text-align:center">难度：${level} · 满分100分 · 考试时间${EXAM_MINUTES[level]?? 60}分钟 · 姓名______ 班级______ 得分______</p>
<h2>一、听力（每题2分，共10分）</h2>${withAnswers? `<p class="passage"><b>听力原文：</b>${esc(paper.listening.script)}<br>${esc(paper.listening.scriptCn)}</p>`: "<p>（听录音，选出正确答案）</p>"}${mcqHtml(paper.listening.questions, 1)}
<h2>二、单项选择（每题1分，共10分）</h2>${mcqHtml(paper.choice, 6)}
<h2>三、完形填空（每题2分，共20分）</h2><p class="passage">${esc(paper.cloze.passage)}</p>${paper.cloze.questions.map((q, i) => `<p>【${i + 1}】${q.options.map((o, oi) => `${LETTERS[oi]}. ${esc(o)}`).join("&nbsp;&nbsp;")}${withAnswers? `<br><b>答案：${LETTERS[q.answer]}</b> 解析：${esc(q.explain)}`: ""}</p>`).join("")}
<h2>四、阅读理解（每题3分，共15分）</h2><p class="passage">${esc(paper.reading.passage)}</p>${mcqHtml(paper.reading.questions, 1)}
<h2>五、选词填空（每题1分，共8分）</h2><p>备选词：${paper.wordBank.words.map(esc).join("/ ")}</p><p class="passage">${esc(paper.wordBank.passage)}</p>${withAnswers? paper.wordBank.answers.map((a, i) => `<p>【${i + 1}】<b>${esc(a)}</b> ${esc(paper.wordBank.explains[i]?? "")}</p>`).join(""): ""}
<h2>六、首字母填空（每题1分，共8分）</h2><p class="passage">${esc(paper.initials.passage)}</p><p>${paper.initials.hints.map((h, i) => `【${i + 1}】${esc(h)}______`).join("&nbsp;&nbsp;")}</p>${withAnswers? paper.initials.answers.map((a, i) => `<p>【${i + 1}】<b>${esc(a)}</b> ${esc(paper.initials.explains[i]?? "")}</p>`).join(""): ""}
<h2>七、翻译（每题3分，共9分）</h2>${paper.translation.map((t, i) => `<p>${i + 1}. ${esc(t.cn)}<br>________________________________________________________________${withAnswers? `<br><b>参考：${esc(t.reference)}</b> 解析：${esc(t.explain)}`: ""}</p>`).join("")}
<h2>八、写作（20分）</h2><p class="passage">${esc(paper.writing.prompt)}</p>${withAnswers? `<p class="passage"><b>范文：</b>${esc(paper.writing.model)}<br><b>评分要点：</b>${esc(paper.writing.rubric)}</p>`: "<p>________________________________________________________________<br>________________________________________________________________<br>________________________________________________________________<br>________________________________________________________________</p>"}
</body></html>`;
}
function downloadHtml(name: string, html: string) {
const a = document.createElement("a");
a.href = URL.createObjectURL(new Blob([html], { type: "text/html"}));
a.download = name; a.click();
setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

function Exam({ words, speak, notify, invalidate}: { words: Word[]; speak: SpeakFn; notify: (m: string) => void; invalidate: () => void}) {
const [level, setLevel] = useState<"小学"| "初中"| "高中"| "四级">("初中");
const [exam, setExam] = useState<{ id: number; title: string; level: string; minutes: number; paper: Paper} | null>(null);
const [answers, setAnswers] = useState<Record<string, string>>({});
const [phase, setPhase] = useState<"setup"| "taking"| "done">("setup");
const [timeLeft, setTimeLeft] = useState(0);
const [confirmSubmit, setConfirmSubmit] = useState(false);
const [previouslySubmitted, setPreviouslySubmitted] = useState(false);
const [draftNote, setDraftNote] = useState("");
const timeLeftRef = useRef(0);
useEffect(() => { timeLeftRef.current = timeLeft; }, [timeLeft]);
// 中途作答自动存草稿：答案变化防抖保存，剩余时间一并存，刷新/重开恢复
useEffect(() => {
if (!exam || phase !== "taking") return;
const t = setTimeout(() => {
void api.saveExamDraft({ id: exam.id, answers, timeLeft: timeLeftRef.current })
.then((r) => { if (r.ok) setDraftNote(`草稿已自动保存 ${new Date().toLocaleTimeString()}`); })
.catch(() => setDraftNote("草稿保存失败，检查网络（答案还在本页，别刷新）"));
}, 900);
return () => clearTimeout(t);
// eslint-disable-next-line react-hooks/exhaustive-deps
}, [answers, exam?.id, phase]);
const [result, setResult] = useState<{ total: number; parts: [string, number, number][]; transScores: number[]; transFeedback: string[]; writingScore: number; writingFeedback: string; wrongBooked: number} | null>(null);
const history = useQuery({ queryKey: ["exams"], queryFn: () => api.listExams({})});
const gen = useMutation({
mutationFn: () => api.generateExam({ level}),
onSuccess: (r) => {
setExam({ id: r.id, title: r.title, level: r.level, minutes: r.minutes, paper: JSON.parse(r.paper) as Paper});
setAnswers({}); setResult(null); setPhase("taking"); setTimeLeft(r.minutes * 60); setConfirmSubmit(false); setPreviouslySubmitted(false);
notify(`试卷生成好了：${r.level}难度，${r.minutes} 分钟，计时开始`);
void history.refetch();
},
onError: (e) => notify(e instanceof Error? e.message: "出卷失败，请重试"),
});
const openOld = useMutation({
mutationFn: (id: number) => api.getExam({ id}),
onSuccess: (r) => {
const paper = JSON.parse(r.paper) as Paper;
setExam({ id: r.id, title: r.title, level: r.level, minutes: EXAM_MINUTES[r.level]?? 60, paper});
setPreviouslySubmitted(r.score >= 0);
if (r.score >= 0) {
  // 旧卷重开恢复答题与结果，不可重复交卷记分（也会拦截）
  let detail: { parts?: [string, number, number][]; answers?: Record<string, string>; transScores?: number[]; transFeedback?: string[]; writingScore?: number; writingFeedback?: string } = {};
  try { detail = JSON.parse(r.result || "{}"); } catch { detail = {}; }
  setAnswers(detail.answers ?? {});
  setResult({ total: r.score, parts: detail.parts ?? [], transScores: detail.transScores ?? [], transFeedback: detail.transFeedback ?? [], writingScore: detail.writingScore ?? 0, writingFeedback: detail.writingFeedback ?? "", wrongBooked: 0 });
  setPhase("done"); setTimeLeft(0);
  notify(`已恢复上次交卷结果（${r.score} 分），不可重复交卷；想再练请生成新卷`);
} else {
  // 有草稿就恢复中途作答（答案+剩余时间），刷新不丢
  let draft: { answers?: Record<string, string>; timeLeft?: number } = {};
  try { draft = JSON.parse(r.draft || "{}"); } catch { draft = {}; }
  const hasDraft = !!draft.answers && Object.keys(draft.answers).length > 0;
  setAnswers(draft.answers ?? {}); setResult(null); setPhase("taking");
  setTimeLeft(draft.timeLeft && draft.timeLeft > 0 ? draft.timeLeft : (EXAM_MINUTES[r.level]?? 60) * 60);
  setDraftNote(hasDraft ? "已恢复草稿，接着做": "");
  notify(hasDraft ? "已恢复上次草稿，接着作答": "已打开试卷，计时开始");
}
},
onError: () => notify("打开试卷失败"),
});
const submitMut = useMutation({
mutationFn: async () => {
if (!exam) throw new Error("没有试卷");
const p = exam.paper;
const wrongWords: string[] = []; const correctWords: string[] = [];
const judgeMcq = (qs: Mcq[], prefix: string, each: number) => {
let score = 0;
qs.forEach((q, i) => {
const ok = answers[`${prefix}${i}`] === String(q.answer);
if (ok) score += each;
if (q.word) (ok? correctWords: wrongWords).push(q.word);
});
return score;
};
const listening = judgeMcq(p.listening.questions, "L", 2);
const choice = judgeMcq(p.choice, "C", 1);
let cloze = 0;
p.cloze.questions.forEach((q, i) => {
const ok = answers[`Z${i}`] === String(q.answer);
if (ok) cloze += 2;
if (q.word) (ok? correctWords: wrongWords).push(q.word);
});
const reading = judgeMcq(p.reading.questions, "R", 3);
let wordBank = 0;
p.wordBank.answers.forEach((a, i) => {
const ok = (answers[`W${i}`]?? "") === a;
if (ok) wordBank += 1;
(ok? correctWords: wrongWords).push(a);
});
let initials = 0;
p.initials.answers.forEach((a, i) => {
const ok = (answers[`I${i}`]?? "").trim() === a; // 大小写也要对
if (ok) initials += 1;
(ok? correctWords: wrongWords).push(a);
});
const subjective = await api.gradeExamSubjective({
level: exam.level,
translations: p.translation.map((t, i) => ({ cn: t.cn, reference: t.reference, answer: answers[`T${i}`]?? ""})),
writing: { prompt: p.writing.prompt, model: p.writing.model, answer: answers["WR"]?? ""},
});
const transScore = subjective.translationScores.reduce((a, b) => a + b, 0);
const parts: [string, number, number][] = [
["听力", listening, 10], ["单项选择", choice, 10], ["完形填空", cloze, 20], ["阅读理解", reading, 15],
["选词填空", wordBank, 8], ["首字母填空", initials, 8], ["翻译", transScore, 9], ["写作", subjective.writingScore, 20],
];
const total = Math.round(parts.reduce((a, [, s]) => a + s, 0) * 2) / 2;
const saved = await api.submitExam({
id: exam.id, score: total, today: todayStr(),
detail: JSON.stringify({ parts, answers, transScores: subjective.translationScores, transFeedback: subjective.translationFeedback, writingScore: subjective.writingScore, writingFeedback: subjective.writingFeedback }),
wrongWords: [...new Set(wrongWords)].slice(0, 60), correctWords: [...new Set(correctWords)].slice(0, 60),
});
return { total, parts, transScores: subjective.translationScores, transFeedback: subjective.translationFeedback, writingScore: subjective.writingScore, writingFeedback: subjective.writingFeedback, wrongBooked: saved.wrongBooked};
},
onSuccess: (r) => { setResult(r); setPhase("done"); setConfirmSubmit(false); invalidate(); void history.refetch(); notify(`交卷完成：${r.total} 分，${r.wrongBooked} 个错词已进错题本`);},
onError: (e) => notify(e instanceof Error? `交卷批改失败：${e.message}，可再点交卷重试`: "交卷失败，请重试"),
});
// 计时：到点自动交卷
useEffect(() => {
if (phase!== "taking"|| timeLeft <= 0) return;
const t = setTimeout(() => {
if (timeLeft === 1) { notify("时间到，自动交卷"); submitMut.mutate();}
setTimeLeft(timeLeft - 1);
}, 1000);
return () => clearTimeout(t);
// eslint-disable-next-line react-hooks/exhaustive-deps
}, [phase, timeLeft]);

if (!exam || phase === "setup") return (
<div className="space-y-4">
<section className={card}>
<h2 className="font-semibold"> 模拟试卷</h2>
<p className="mt-1 text-sm text-[var(--dim)]">根据你的词库出卷，八大题型：听力、单项选择、完形填空、阅读理解、选词填空、首字母填空、翻译、写作。满分 100，计时交卷评分带解析，答错的词自动进错题本，试卷和答案可导出打印。</p>
<h3 className="mt-4 font-semibold">选择难度</h3>
<div className="mt-2 grid grid-cols-4 gap-2">
{(["小学", "初中", "高中", "四级"] as const).map((l) => (
<button key={l} aria-label={`难度${l}`} onClick={() => setLevel(l)} className={`${btn} px-1 ${level === l? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`}>{l}<span className="block text-xs font-normal text-[var(--dim)]">{EXAM_MINUTES[l]} 分钟</span></button>
))}
</div>
<button className={`${btn} mt-4 w-full bg-[var(--accent)] py-4 text-lg text-white`} disabled={gen.isPending || words.length < 8} onClick={() => gen.mutate()}>
{gen.isPending? "命题中（约半分钟）…": words.length < 8? "词库满 8 个词才能出卷": `生成一套${level}试卷（词库 ${words.length} 词）`}
</button>
</section>
{(history.data?.exams.length?? 0) > 0 && (
<section className={card}>
<h3 className="font-semibold">已生成的试卷</h3>
<ul className="mt-2 divide-y divide-[var(--border)]">
{history.data?.exams.map((e) => (
<li key={e.id} className="flex items-center gap-2 py-2">
<div className="min-w-0 flex-1"><div className="truncate font-semibold">{e.title}</div>
<div className="text-xs text-[var(--dim)]">{e.level} · {e.score >= 0? `得分 ${e.score}`: e.hasDraft ? "有草稿，可继续作答": "未交卷"}</div></div>
<button aria-label={`打开试卷 ${e.title}`} className={`${btn} bg-[var(--fill-2)] px-3 py-2 text-sm`} disabled={openOld.isPending} onClick={() => openOld.mutate(e.id)}>打开/重做</button>
</li>
))}
</ul>
</section>
)}
</div>
);

const p = exam.paper;
const done = phase === "done";
const answered = Object.values(answers).filter((v) => v.trim()).length;
const mm = String(Math.floor(timeLeft / 60)).padStart(2, "0"); const ss = String(timeLeft % 60).padStart(2, "0");
const setAns = (k: string, v: string) => {
if (done) return;
// 选词填空每词只用一次：已被其他空选走的词不许重复选
if (/^W\d+$/.test(k) && v && Object.entries(answers).some(([key, val]) => key !== k && /^W\d+$/.test(key) && val === v)) {
notify(`「${v}」已经填在别的空里了，选词填空每词只用一次`);
return;
}
setAnswers((a) => ({...a, [k]: v}));
};
const mcqBlock = (qs: Mcq[], prefix: string) => (
<div className="mt-3 space-y-4">
{qs.map((q, i) => (
<div key={i}>
<p className="font-semibold">{i + 1}. {q.q}</p>
<div className="mt-1 grid gap-1.5 sm:grid-cols-2">
{q.options.map((o, oi) => {
const chosen = answers[`${prefix}${i}`] === String(oi);
return <button key={oi} aria-label={`第${i + 1}题选项${LETTERS[oi]} ${o}`} disabled={done} onClick={() => setAns(`${prefix}${i}`, String(oi))}
className={`${btn} px-3 py-2 text-left text-sm ${done && oi === q.answer? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": done && chosen? "border-[var(--danger)] bg-[var(--danger-soft)]": chosen? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`}>{LETTERS[oi]}. {o}</button>;
})}
</div>
{done && <p className="mt-1 text-sm text-[var(--dim)]">{answers[`${prefix}${i}`] === String(q.answer)? "": `正确答案 ${LETTERS[q.answer]}`} 解析：{q.explain}</p>}
</div>
))}
</div>
);
const sectionHead = (t: string) => <h3 className="font-semibold">{t}</h3>;
return (
<div className="space-y-4">
<div className="glass-bar sticky top-0 z-10 -mx-4 px-4 py-2">
<div className="flex flex-wrap items-center gap-2 text-sm">
<b className="min-w-0 flex-1 truncate">{exam.title}</b>
{!done && <span className={`tabular-nums font-semibold ${timeLeft < 300? "text-[var(--danger)]": ""}`}>{mm}:{ss}</span>}
<span className="text-[var(--dim)]">已答 {answered}/50{draftNote ? `· ${draftNote}`: ""}</span>
</div>
<div className="mt-1 h-2 overflow-hidden rounded-full bg-[var(--border)]"><div className="h-full bg-[var(--accent)] transition-all"style={{ width: `${(answered / 50) * 100}%`}} /></div>
</div>
{done && result && (
<section className={`${card}!border-[var(--accent)] text-center`}>
<div className="text-4xl font-semibold">{result.total}<span className="text-lg text-[var(--dim)]"> / 100 分</span></div>
<div className="mt-3 grid grid-cols-4 gap-2 text-sm">
{result.parts.map(([name, s, full]) => <div key={name} className="rounded-xl bg-[var(--fill-2)] p-2"><div className="font-semibold">{s}/{full}</div><div className="text-xs text-[var(--dim)]">{name}</div></div>)}
</div>
<p className="mt-2 text-sm text-[var(--dim)]">{result.wrongBooked} 个答错的词库词已进错题本并按遗忘曲线排期，下面逐题看解析。</p>
</section>
)}
<section className={card}>
{sectionHead("一、听力（每题2分，共10分）")}
<div className="mt-2 flex flex-wrap gap-2">
<button aria-label="播放听力材料"className={`${btn} bg-[var(--accent)] px-4 py-2 text-white`} onClick={() => void speak(p.listening.script)}>播放听力材料</button>
<span className="self-center text-sm text-[var(--dim)]">可反复听；原文交卷后显示</span>
</div>
{done && <div className="mt-2 rounded-2xl bg-[var(--fill-2)] p-3"><p>{p.listening.script}</p><p className="mt-1 text-sm text-[var(--dim)]">{p.listening.scriptCn}</p></div>}
{mcqBlock(p.listening.questions, "L")}
</section>
<section className={card}>{sectionHead("二、单项选择（每题1分，共10分）")}{mcqBlock(p.choice, "C")}</section>
<section className={card}>
{sectionHead("三、完形填空（每题2分，共20分）")}
<p className="mt-2 whitespace-pre-wrap leading-relaxed">{p.cloze.passage}</p>
{done && <p className="mt-1 text-sm text-[var(--dim)]">{p.cloze.passageCn}</p>}
<div className="mt-3 space-y-3">
{p.cloze.questions.map((q, i) => (
<div key={i}>
<div className="flex flex-wrap items-center gap-1.5">
<b className="w-10">【{i + 1}】</b>
{q.options.map((o, oi) => {
const chosen = answers[`Z${i}`] === String(oi);
return <button key={oi} aria-label={`完形第${i + 1}空选项${LETTERS[oi]} ${o}`} disabled={done} onClick={() => setAns(`Z${i}`, String(oi))}
className={`${btn} px-3 py-2 text-sm ${done && oi === q.answer? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": done && chosen? "border-[var(--danger)] bg-[var(--danger-soft)]": chosen? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`}>{LETTERS[oi]}. {o}</button>;
})}
</div>
{done && <p className="mt-1 text-sm text-[var(--dim)]">{answers[`Z${i}`] === String(q.answer)? "": `正确答案 ${LETTERS[q.answer]}`} 解析：{q.explain}</p>}
</div>
))}
</div>
</section>
<section className={card}>
{sectionHead("四、阅读理解（每题3分，共15分）")}
<p className="mt-2 whitespace-pre-wrap leading-relaxed">{p.reading.passage}</p>
{done && <p className="mt-1 text-sm text-[var(--dim)]">{p.reading.passageCn}</p>}
{mcqBlock(p.reading.questions, "R")}
</section>
<section className={card}>
{sectionHead("五、选词填空（每题1分，共8分，每词只用一次）")}
<div className="mt-2 flex flex-wrap gap-1.5">{p.wordBank.words.map((w) => <span key={w} className={`rounded-full border px-3 py-1.5 text-sm ${Object.values(answers).includes(w)? "border-[var(--border)] text-[var(--dim)] line-through": "border-[var(--accent)]"}`}>{w}</span>)}</div>
<p className="mt-2 whitespace-pre-wrap leading-relaxed">{p.wordBank.passage}</p>
{done && <p className="mt-1 text-sm text-[var(--dim)]">{p.wordBank.passageCn}</p>}
<div className="mt-3 grid gap-2 sm:grid-cols-2">
{p.wordBank.answers.map((a, i) => (
<label key={i} className="flex items-center gap-2 text-sm"><b>【{i + 1}】</b>
<select aria-label={`选词填空第${i + 1}空`} disabled={done} value={answers[`W${i}`]?? ""} onChange={(e) => setAns(`W${i}`, e.target.value)}
className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--fill-2)] px-3 py-2.5">
<option value="">选择单词…</option>
{p.wordBank.words.map((w) => {
const usedElsewhere = p.wordBank.answers.some((_, j) => j !== i && answers[`W${j}`] === w);
return <option key={w} value={w} disabled={usedElsewhere}>{w}{usedElsewhere ? "（已用）": ""}</option>;
})}
</select>
{done && <span>{answers[`W${i}`] === a? "": `${a}`}</span>}
</label>
))}
</div>
{done && p.wordBank.explains.map((e, i) => <p key={i} className="mt-1 text-sm text-[var(--dim)]">【{i + 1}】{p.wordBank.answers[i]}：{e}</p>)}
</section>
<section className={card}>
{sectionHead("六、首字母填空（每题1分，共8分，大小写也要写对）")}
<p className="mt-2 whitespace-pre-wrap leading-relaxed">{p.initials.passage}</p>
{done && <p className="mt-1 text-sm text-[var(--dim)]">{p.initials.passageCn}</p>}
<div className="mt-3 grid gap-2 sm:grid-cols-2">
{p.initials.answers.map((a, i) => (
<label key={i} className="flex items-center gap-2 text-sm"><b>【{i + 1}】{p.initials.hints[i]}</b>
<input {...FIELDS.gradeExamSubjective.translations.answer} aria-label={`首字母填空第${i + 1}空`} disabled={done} value={answers[`I${i}`]?? ""} onChange={(e) => setAns(`I${i}`, e.target.value)}
placeholder="补全单词…"autoCapitalize="none"autoCorrect="off"className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--fill-2)] px-3 py-2.5 outline-none focus:border-[var(--accent)]"/>
{done && <span>{(answers[`I${i}`]?? "").trim() === a? "": `${a}`}</span>}
</label>
))}
</div>
{done && p.initials.explains.map((e, i) => <p key={i} className="mt-1 text-sm text-[var(--dim)]">【{i + 1}】{p.initials.answers[i]}：{e}</p>)}
</section>
<section className={card}>
{sectionHead("七、翻译（每题3分，共9分，汉译英）")}
<div className="mt-3 space-y-4">
{p.translation.map((t, i) => (
<div key={i}>
<p className="font-semibold">{i + 1}. {t.cn}</p>
<textarea {...FIELDS.gradeExamSubjective.translations.answer} aria-label={`翻译第${i + 1}句`} disabled={done} value={answers[`T${i}`]?? ""} onChange={(e) => setAns(`T${i}`, e.target.value)} rows={2}
placeholder="译成英文…（月份星期专有名词首字母大写，I 大写，句首大写）"autoCapitalize="sentences"className="mt-1 w-full rounded-2xl border border-[var(--border)] bg-[var(--fill-2)] p-3 outline-none focus:border-[var(--accent)]"/>
{done && result && <p className="mt-1 text-sm"><b>{result.transScores[i]?? 0}/3 分</b> 参考：{t.reference}<br /><span className="text-[var(--dim)]">{result.transFeedback[i]?? t.explain}</span></p>}
</div>
))}
</div>
</section>
<section className={card}>
{sectionHead("八、写作（20分）")}
<p className="mt-2 whitespace-pre-wrap">{p.writing.prompt}</p>
<textarea {...FIELDS.gradeExamSubjective.writing.answer} aria-label="写作"disabled={done} value={answers["WR"]?? ""} onChange={(e) => setAns("WR", e.target.value)} rows={8}
placeholder="在这里写作文…（注意大小写与标点）"autoCapitalize="sentences"className="mt-2 w-full rounded-2xl border border-[var(--border)] bg-[var(--fill-2)] p-3 outline-none focus:border-[var(--accent)]"/>
<p className="mt-1 text-right text-xs text-[var(--dim)]">{(answers["WR"]?? "").trim()? (answers["WR"] as string).trim().split(/\s+/).length: 0} 词</p>
{done && result && (
<div className="mt-2 rounded-2xl bg-[var(--fill-2)] p-3">
<p><b>{result.writingScore}/20 分</b></p>
<p className="mt-1 text-sm">{result.writingFeedback}</p>
<p className="mt-2 text-sm"><b>范文：</b>{p.writing.model}</p>
<p className="mt-1 text-sm text-[var(--dim)]"><b>评分要点：</b>{p.writing.rubric}</p>
</div>
)}
</section>
<div className="flex flex-wrap gap-2">
<button aria-label="导出试卷可打印"className={`${btn} flex-1 bg-[var(--fill-2)] bg-[var(--surface)]`} onClick={() => downloadHtml(`${exam.title}-试卷.html`, examHtml(exam.title, exam.level, p, false))}> 导出试卷（可打印）</button>
{done || previouslySubmitted
? <button aria-label="导出答案解析可打印"className={`${btn} flex-1 bg-[var(--fill-2)] bg-[var(--surface)]`} onClick={() => downloadHtml(`${exam.title}-答案解析.html`, examHtml(exam.title, exam.level, p, true))}> 导出答案解析（可打印）</button>
: <button aria-label="导出答案解析交卷后解锁"className={`${btn} flex-1 bg-[var(--fill-2)] bg-[var(--surface)] text-[var(--dim)]`} disabled> 答案解析交卷后可导出</button>}
</div>
<p className="text-center text-xs text-[var(--dim)]">导出的 HTML 文件用浏览器打开即可打印（Ctrl/⌘+P）。{!done && !previouslySubmitted ? "答案解析交卷前锁定，防止偷看。": ""}</p>
{!done && (confirmSubmit
? <div className="flex gap-2">
<button className={`${btn} flex-1 bg-[var(--danger)] py-4 text-lg text-white`} disabled={submitMut.isPending} onClick={() => submitMut.mutate()}>{submitMut.isPending? "批改中…": `确认交卷（已答 ${answered}/50）`}</button>
<button className={`${btn} flex-1 bg-[var(--fill-2)] bg-[var(--surface)]`} onClick={() => setConfirmSubmit(false)}>继续做</button>
</div>
: <button className={`${btn} w-full bg-[var(--accent)] py-4 text-lg text-white`} disabled={submitMut.isPending} onClick={() => setConfirmSubmit(true)}>{submitMut.isPending? "批改中…": "交卷评分"}</button>)}
<button className="w-full py-2 text-sm text-[var(--dim)]"onClick={() => { setPhase("setup"); setExam(null);}}>返回试卷首页</button>
</div>
);
}

// ---- 新增页面：词书 / 文章提词 / AI对话陪练 / 错词专项 ----
function RetentionBtn({ pct, cur, notify, invalidate }: { pct: number; cur: number; notify: (m: string) => void; invalidate: () => void }) {
  const mut = useMutation({ mutationFn: () => api.setRetention({ percent: pct }), onSuccess: () => { notify(`目标保持率已设为 ${pct}%`); invalidate(); }, onError: () => notify("设置失败") });
  return <button aria-label={`目标保持率 ${pct}%`} onClick={() => mut.mutate()} className={`rounded-full px-3 py-1.5 text-sm ${cur === pct ? "bg-[var(--accent)] text-white": "bg-[var(--fill-2)]"}`}>{pct}%</button>;
}

function WordBooks({ words, stats, speak, notify, invalidate }: { words: Word[]; stats: State["stats"]; speak: SpeakFn; notify: (m: string) => void; invalidate: () => void }) {
  const backlog = words.filter((w) => !w.mastered && w.dueAt <= new Date(`${todayStr()}T23:59:59`).getTime()).length;
  const books = useQuery({ queryKey: ["wordbooks"], queryFn: () => api.getWordbooks({}) });
  const [batchSize, setBatchSize] = useState(20);
  const [progress, setProgress] = useState<Record<string, string>>({});
  const [failedMap, setFailedMap] = useState<Record<string, string[]>>({});
  const pausedRef = useRef<Record<string, boolean>>({});
  const [importing, setImporting] = useState<string>("");
  const gen = useMutation({
    mutationFn: (a: { level: string; more: boolean }) => api.generateWordbook(a),
    onSuccess: (r) => { notify(`「${r.level}」词书共 ${r.total} 词${r.added ? `，新增 ${r.added} 词`: ""}`); void books.refetch(); invalidate(); },
    onError: (e) => notify(e instanceof Error ? e.message : "生成词书失败"),
  });
  const importBook = async (level: string) => {
    if (importing) return;
    setImporting(level); pausedRef.current[level] = false;
    let added = 0, skipped = 0; const failed: string[] = [];
    try {
      for (;;) {
        if (pausedRef.current[level]) { setProgress((p) => ({ ...p, [level]: `已暂停：本次新增 ${added}，已存在 ${skipped}，失败 ${failed.length}。点继续导入接着导`})); break; }
        const r = await api.importWordbookBatch({ level, batchSize });
        added += r.added; skipped += r.skipped; failed.push(...r.failed);
        setProgress((p) => ({ ...p, [level]: `导入中：词书 ${r.inBank}/${r.total} 已进词库（本次新增 ${added}，跳过已存在 ${skipped}，失败 ${failed.length}，还剩 ${r.remaining}）`}));
        void books.refetch(); invalidate();
        if (r.remaining <= 0 || (r.added === 0 && r.skipped === 0)) {
          setProgress((p) => ({ ...p, [level]: r.remaining <= 0 ? `整本导入完成：${r.inBank}/${r.total}（本次新增 ${added}，失败 ${failed.length}）`: `本批没进展（失败 ${failed.length}），可重试失败项`}));
          break;
        }
      }
    } catch (e) { notify(e instanceof Error ? e.message : "导入失败，可继续导入重试"); }
    setFailedMap((m) => ({ ...m, [level]: failed }));
    setImporting("");
  };
  const retryFailed = async (level: string) => {
    const failed = failedMap[level] ?? [];
    if (!failed.length) return;
    const r = await api.addWords({ words: failed });
    setFailedMap((m) => ({ ...m, [level]: r.failed }));
    notify(`重试完成：新增 ${r.added}，已存在 ${r.skipped}，仍失败 ${r.failed.length}`);
    void books.refetch(); invalidate();
  };
  return (
    <div className="space-y-4">
      {backlog > stats.dailyGoal * 2 && <p role="alert"className="rounded-[20px] bg-[var(--warn-soft)] p-4 text-sm font-semibold text-[var(--warn)] "> 复习积压 {backlog} 词已超过每日目标 {stats.dailyGoal} 题的 2 倍：建议先暂停导入词书/加新词，回首页按今日优先队列逐步清完。</p>}
      <section className={card}>
        <h2 className="font-semibold"> 分级词书</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">分级高频词表（学习参考，非考试官方发布）。整本分批导入，逐个补全释义、音标、词性、中英例句、词根与分级，导入后自动排入复习；可暂停续导，失败有清单可重试。</p>
        <VocabTestEntry books={books.data?.books ?? []} speak={speak} notify={notify} invalidate={invalidate} onDone={() => void books.refetch()} />
        <div className="mt-3 flex items-center gap-2 text-sm"><span className="font-semibold">每批导入</span>
          {[20, 50, 100].map((n) => <button key={n} aria-label={`每批 ${n} 词`} onClick={() => setBatchSize(n)} className={`rounded-full px-3 py-1.5 ${batchSize === n ? "bg-[var(--accent)] text-white": "bg-[var(--fill-2)]"}`}>{n} 词</button>)}
        </div>
      </section>
      {books.isPending && <p className="py-8 text-center text-[var(--dim)]">正在读词书…</p>}
      {(books.data?.books ?? []).map((b) => (
        <section key={b.level} className={card}>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg font-semibold">{b.level}词书</h3>
            <span className="text-sm text-[var(--dim)]">{b.generated ? `共 ${b.total} 词 · 已在词库 ${b.inBank} · 已掌握 ${b.mastered}`: "还没生成"}</span>
            <span className="ml-auto text-sm font-semibold text-[var(--accent)]">{b.total ? `${Math.round((b.mastered / b.total) * 100)}% 掌握`: ""}</span>
          </div>
          {b.total > 0 && <div className="mt-2 h-3 overflow-hidden rounded-full bg-[var(--border)]"><div className="h-full bg-[var(--accent)] transition-all"style={{ width: `${(b.inBank / b.total) * 100}%`}} /></div>}
          {progress[b.level] && <p className="mt-2 text-sm text-[var(--gold)]">{progress[b.level]}</p>}
          {(failedMap[b.level]?.length ?? 0) > 0 && (
            <div className="mt-2 rounded-2xl bg-[var(--danger-soft)] p-3 text-sm"><b>失败清单：</b>{(failedMap[b.level] ?? []).join("、")}
              <button aria-label={`重试 ${b.level} 失败词`} className={`${btn} ml-2 bg-[var(--danger)] px-3 py-1.5 text-white`} onClick={() => void retryFailed(b.level)}>重试失败项</button></div>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {!b.generated
              ? <button className={`${btn} bg-[var(--accent)] text-white`} disabled={gen.isPending} onClick={() => gen.mutate({ level: b.level, more: false })}>{gen.isPending ? "整理中…": "生成词书"}</button>
              : <>
                {importing === b.level
                  ? <button aria-label={`暂停导入 ${b.level}`} className={`${btn} bg-[var(--fill-2)]`} onClick={() => { pausedRef.current[b.level] = true; }}>暂停导入</button>
                  : <button aria-label={`导入 ${b.level} 词书`} className={`${btn} bg-[var(--accent)] text-white`} disabled={!!importing} onClick={() => void importBook(b.level)}>{b.inBank >= b.total ? "已整本导入 ": b.inBank > 0 ? `继续导入（还剩 ${b.total - b.inBank}）`: "整本分批导入"}</button>}
                <button aria-label={`扩充 ${b.level} 词书`} className={`${btn} bg-[var(--fill-2)]`} disabled={gen.isPending} onClick={() => gen.mutate({ level: b.level, more: true })}>扩充词表</button>
              </>}
          </div>
          <VocabTest level={b.level} generated={b.generated} speak={speak} notify={notify} invalidate={invalidate} onDone={() => void books.refetch()} />
        </section>
      ))}
    </div>
  );
}

function VocabTestEntry({ books, speak, notify, invalidate, onDone }: { books: { level: string; generated: boolean }[]; speak: SpeakFn; notify: (m: string) => void; invalidate: () => void; onDone: () => void }) {
  const [level, setLevel] = useState("初中");
  const generated = books.find((b) => b.level === level)?.generated ?? false;
  return (
    <div className="mt-3 rounded-2xl bg-[var(--gold)]/10 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <b className="flex-1"> 词汇量摸底（常驻入口）</b>
        <select aria-label="摸底级别"value={level} onChange={(e) => setLevel(e.target.value)} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm">
          {["小学", "初中", "高中", "四级", "六级", "考研"].map((l) => <option key={l} value={l}>{l}</option>)}
        </select>
      </div>
      <p className="mt-1 text-sm text-[var(--dim)]">选级别测 20 词估计词汇量（估计，仅供参考）；该级词书还没生成时点摸底会自动先生成词书。</p>
      <VocabTest key={level} level={level} generated={generated} speak={speak} notify={notify} invalidate={invalidate} onDone={onDone} />
    </div>
  );
}

function VocabTest({ level, generated, speak, notify, invalidate, onDone }: { level: string; generated: boolean; speak: SpeakFn; notify: (m: string) => void; invalidate: () => void; onDone: () => void }) {
  type Q = { word: string; type: string; meaning: string; pos: string; phonetic: string; example: string; exampleCn: string; options: string[] };
  const [qs, setQs] = useState<Q[]>([]);
  const [pos, setPos] = useState(0);
  const [results, setResults] = useState<{ word: string; correct: boolean }[]>([]);
  const [typed, setTyped] = useState("");
  const [feedback, setFeedback] = useState<null | { correct: boolean }>(null);
  const [result, setResult] = useState<{ correct: number; total: number; estimateLow: number; estimateHigh: number; knownWords: string[] } | null>(null);
  const start = useMutation({
    mutationFn: async () => {
      // 词书未生成时自动生成再摸底，入口永不消失
      if (!generated) { notify(`「${level}」词书还没生成，先整理词书再出摸底题…`); await api.generateWordbook({ level, more: false }); onDone(); }
      return api.startVocabTest({ level });
    },
    onSuccess: (r) => { setQs(r.questions); setPos(0); setResults([]); setResult(null); setTyped(""); setFeedback(null); },
    onError: (e) => notify(e instanceof Error ? e.message : "摸底出题失败"),
  });
  const submit = useMutation({
    mutationFn: (rs: { word: string; correct: boolean }[]) => api.submitVocabTest({ level, results: rs }),
    onSuccess: (r) => setResult(r),
    onError: () => notify("提交摸底失败"),
  });
  const mark = useMutation({
    mutationFn: (ws: string[]) => api.markKnownWords({ words: ws }),
    onSuccess: (r) => { notify(`已把 ${r.marked} 个已会词标为已掌握跳过${r.failed.length ? `，失败 ${r.failed.join("、")}`: ""}`); invalidate(); onDone(); },
    onError: () => notify("标记失败"),
  });
  const answer = (correct: boolean) => {
    const q = qs[pos]; if (!q || feedback) return;
    setResults([...results, { word: q.word, correct }]);
    setFeedback({ correct });
  };
  const next = () => {
    setTyped(""); setFeedback(null);
    if (pos + 1 >= qs.length) { const rs = results; setQs([]); submit.mutate(rs); }
    else setPos(pos + 1);
  };
  const cur = qs[pos];
  return (
    <div className="mt-3 border-t border-[var(--border)] pt-3">
      {!cur && !result && (
        <button aria-label={`${level}词汇量摸底`} className={`${btn} bg-[var(--gold-soft)] text-[var(--gold)]`} disabled={start.isPending} onClick={() => start.mutate()}>
          {start.isPending ? "出题中…": generated ? "导入前先摸底筛词（测 20 词）": "摸底筛词（自动生成词书后测 20 词）"}</button>
      )}
      {cur && (
        <div>
          <p className="text-sm text-[var(--dim)]">摸底 {pos + 1}/{qs.length} · {cur.type === "choice"? "看词选义": "看中文拼英文"}</p>
          {cur.type === "choice"? (
            <>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <span className="font-serif text-3xl font-semibold">{cur.word}</span>
                <span className="text-[var(--dim)]">{cur.phonetic} {cur.pos}</span>
                <button aria-label={`播放 ${cur.word} 发音`} className="rounded-full bg-[var(--accent)] px-3 py-1.5 text-white"onClick={() => speak(cur.word)}>发音</button>
              </div>
              {cur.options.length < 4 && <p className="mt-1 text-sm text-[var(--warn)]">可用干扰释义不足，本题只有 {cur.options.length} 个选项</p>}
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {cur.options.map((o) => <button key={o} aria-label={`摸底选项 ${o}`} disabled={!!feedback}
                  className={`${btn} text-left ${feedback && o === cur.meaning ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`}
                  onClick={() => answer(o === cur.meaning)}>{o}</button>)}
              </div>
            </>
          ) : (
            <>
              <div className="mt-1 text-2xl font-semibold">{cur.meaning} <span className="text-base font-normal text-[var(--dim)]">{cur.pos}</span></div>
              <p className="mt-1 text-sm text-[var(--dim)]"> 音标、发音、例句答后解锁（防泄拼写）</p>
              <div className="mt-2 flex gap-2">
                <input aria-label="摸底拼写"value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="拼出英文…（大小写也要对）"autoCapitalize="none"autoCorrect="off"disabled={!!feedback}
                  onKeyDown={(e) => e.key === "Enter"&& typed.trim() && answer(typed.trim() === cur.word)}
                  className="min-w-0 flex-1 rounded-2xl border border-[var(--border)] bg-[var(--fill-2)] px-4 py-3 text-lg outline-none focus:border-[var(--accent)]"/>
                <button className={`${btn} bg-[var(--accent)] text-white`} disabled={!typed.trim() || !!feedback} onClick={() => answer(typed.trim() === cur.word)}>确定</button>
              </div>
            </>
          )}
          {!feedback && <button className="mt-2 py-1 text-sm text-[var(--dim)]"onClick={() => answer(false)}>不会，跳过</button>}
          {feedback && (
            <div className={`mt-3 rounded-2xl p-3 ${feedback.correct ? "bg-[var(--accent-soft)]": "bg-[var(--danger-soft)]"}`}>
              <p className="font-semibold">{feedback.correct ? "答对了": "答错了"}：<span className="font-serif text-xl">{cur.word}</span> {cur.phonetic} {cur.pos} · {cur.meaning}
                <button aria-label={`播放 ${cur.word} 发音`} className="ml-2 rounded-full bg-[var(--accent)] px-3 py-1 text-white"onClick={() => speak(cur.word)}><Volume2 size={16} className="inline-block align-[-2px]" /></button></p>
              {cur.example && <p className="mt-1 text-sm"><Highlighted text={cur.example} targets={[cur.word]} /> <button aria-label="播放例句"className="ml-1 rounded-full bg-[var(--accent-soft)] px-2 py-1 text-[var(--accent)]" onClick={() => speak(cur.example)}><Volume2 size={16} className="inline-block align-[-2px]" /></button><br /><span className="text-[var(--dim)]">{cur.exampleCn}</span></p>}
              <button className={`${btn} mt-2 bg-[var(--accent)] text-white`} onClick={next}>{pos + 1 >= qs.length ? "看摸底结果": "下一题"}</button>
            </div>
          )}
        </div>
      )}
      {submit.isPending && <p className="text-sm text-[var(--dim)]">正在估算词汇量…</p>}
      {result && (
        <div className="rounded-2xl bg-[var(--gold)]/10 p-3">
          <p className="font-semibold">摸底 {result.correct}/{result.total} 对 · 估计词汇量约 {result.estimateLow}–{result.estimateHigh}（估计，仅供参考）</p>
          {result.knownWords.length > 0
            ? <><p className="mt-1 text-sm">大概率已会：{result.knownWords.join("、")}</p>
              <button aria-label="已会词标为已掌握"className={`${btn} mt-2 bg-[var(--accent)] text-white`} disabled={mark.isPending} onClick={() => mark.mutate(result.knownWords)}>
                {mark.isPending ? "标记中…": `一键标为已掌握跳过（${result.knownWords.length} 词）`}</button></>
            : <p className="mt-1 text-sm">这批词还不熟，照常整本导入学习。</p>}
          <button className="ml-2 py-2 text-sm text-[var(--dim)]"onClick={() => setResult(null)}>关闭</button>
        </div>
      )}
    </div>
  );
}

function ArticlePage({ words, speak, notify, invalidate }: { words: Word[]; speak: SpeakFn; notify: (m: string) => void; invalidate: () => void }) {
  void words;
  type AW = { word: string; count: number; status: string };
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [progress, setProgress] = useState("");
  const [article, setArticle] = useState<{ id: number; title: string; text: string; totalTokens: number; uniqueWords: number; unknownWords: number; unknownRate: number; words: AW[] } | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [showCount, setShowCount] = useState(300);
  const [lookup, setLookup] = useState<{ word: string; meaning: string; phonetic: string; pos: string; example: string; exampleCn: string; rootMnemonic: string; inBank: boolean } | null>(null);
  const history = useQuery({ queryKey: ["articles"], queryFn: () => api.listArticles({}) });
  const analyze = async () => {
    const body = text.trim();
    if (body.length < 20) { notify("先粘贴一段英文文章（至少几句话）"); return; }
    // 长文分段处理显示进度，不静默截断
    const chunks: string[] = [];
    for (let i = 0; i < body.length; i += 4000) chunks.push(body.slice(i, i + 4000));
    const freq = new Map<string, number>();
    try {
      for (let i = 0; i < chunks.length; i++) {
        setProgress(`提词中：第 ${i + 1}/${chunks.length} 段…`);
        const r = await api.extractChunk({ text: chunks[i] as string });
        for (const w of r.words) freq.set(w.word, (freq.get(w.word) ?? 0) + w.count);
      }
      const wordList = [...freq.entries()].map(([word, count]) => ({ word, count })).sort((a, b) => b.count - a.count); // 汇总词表不截断，全部存
      const saved = await api.saveArticle({ title: title.trim(), text: body, words: wordList });
      setArticle({ ...saved, title: title.trim() || "未命名文章", text: body });
      setChecked(new Set(saved.words.filter((w) => w.status === "unknown").slice(0, 50).map((w) => w.word)));
      setProgress("");
      void history.refetch(); invalidate();
      notify(`提词完成：生词 ${saved.unknownWords} 个，生词率 ${saved.unknownRate}%`);
    } catch (e) { setProgress(""); notify(e instanceof Error ? e.message : "提词失败"); }
  };
  const openOld = async (id: number) => {
    try {
      const r = await api.getArticle({ id });
      setArticle(r); setTitle(r.title); setText(r.text);
      setChecked(new Set(r.words.filter((w) => w.status === "unknown").slice(0, 50).map((w) => w.word)));
    } catch { notify("打开文章失败"); }
  };
  const addSelected = async (list: string[]) => {
    if (!list.length) { notify("先勾选生词"); return; }
    let added = 0, skipped = 0; const failed: string[] = [];
    for (let i = 0; i < list.length; i += 50) {
      setProgress(`加入词库中 ${Math.min(i + 50, list.length)}/${list.length}…`);
      const r = await api.addWords({ words: list.slice(i, i + 50) });
      added += r.added; skipped += r.skipped; failed.push(...r.failed);
    }
    setProgress("");
    notify(`已加入：新增 ${added}，已存在 ${skipped}${failed.length ? `，失败 ${failed.join("、")}`: ""}`);
    invalidate();
    if (article) void openOld(article.id);
  };
  const doLookup = async (w: string) => {
    setLookup(null);
    try { const r = await api.lookupWord({ word: w }); setLookup(r); }
    catch { notify("识别失败"); }
  };
  const unknowns = article?.words.filter((w) => w.status === "unknown") ?? [];
  const unknownSet = new Set(unknowns.map((w) => w.word));
  const fit = article ? (article.unknownRate <= 2 ? "太简单，可挑战更难的": article.unknownRate <= 5 ? "难度刚好，适合精读": article.unknownRate <= 10 ? "偏难，适合查词精读": "太难了，建议先降难度或先背词书") : "";
  return (
    <div className="space-y-4">
      <section className={card}>
        <h2 className="font-semibold"> 文章提词</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">粘贴任意英文文章，自动分词、归原形（went → go）、按词频排序并标出生词；点生词查看释义，勾选后批量加入词库。长文分段处理，不截断。</p>
        <input {...FIELDS.saveArticle.title} aria-label="文章标题"value={title} onChange={(e) => setTitle(e.target.value)} placeholder="标题（可空）"className="mt-2 w-full rounded-2xl border border-[var(--border)] bg-[var(--fill-2)] px-4 py-3 outline-none focus:border-[var(--accent)]"/>
        <textarea {...FIELDS.saveArticle.text} aria-label="英文文章"value={text} onChange={(e) => setText(e.target.value)} rows={7} placeholder="Paste an English article here…"className="mt-2 w-full rounded-2xl border border-[var(--border)] bg-[var(--fill-2)] p-3 outline-none focus:border-[var(--accent)]"/>
        <button className={`${btn} mt-2 w-full bg-[var(--accent)] py-3.5 text-lg text-white`} disabled={!!progress} onClick={() => void analyze()}>
          {progress || `提取生词（${text.trim().length} 字）`}</button>
        {(history.data?.articles.length ?? 0) > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            <span className="self-center text-sm text-[var(--dim)]">已保存：</span>
            {history.data?.articles.map((a) => <button key={a.id} aria-label={`打开文章 ${a.title}`} className="rounded-full border border-[var(--border)] px-3 py-1.5 text-sm"onClick={() => void openOld(a.id)}>{a.title}</button>)}
          </div>
        )}
      </section>
      {article && (
        <>
          <section className={card}>
            <h3 className="font-semibold">{article.title}</h3>
            <p className="mt-1 text-sm text-[var(--dim)]">共 {article.totalTokens} 词 · 不重复 {article.uniqueWords} · 生词 {article.unknownWords} 个 · 生词率 {article.unknownRate}% · {fit}</p>
            <div className="mt-3 max-h-72 overflow-y-auto rounded-2xl bg-[var(--fill-2)] p-3 leading-relaxed">
              {article.text.split(/(\b[A-Za-z][A-Za-z'-]*\b)/g).map((part, i) => {
                const lemma = part.toLowerCase();
                const isUnknown = unknownSet.has(lemma) || unknowns.some((u) => new RegExp(`^${wordPattern(u.word)}$`, "i").test(part));
                return isUnknown
                  ? <button key={i} aria-label={`查生词 ${part}`} className="rounded bg-[var(--warn)]/25 px-0.5 font-semibold"onClick={() => void doLookup(part)}>{part}</button>
                  : <span key={i}>{part}</span>;
              })}
            </div>
            <p className="mt-1 text-xs text-[var(--dim)]">高亮的是生词，点任意生词查看释义。</p>
            {lookup && (
              <div className="mt-2 rounded-2xl border border-[var(--warn)] p-3">
                <div className="flex flex-wrap items-center gap-2"><b className="font-serif text-2xl">{lookup.word}</b><span className="text-[var(--dim)]">{lookup.phonetic} {lookup.pos}</span>
                  <button aria-label={`播放 ${lookup.word} 发音`} className="rounded-full bg-[var(--accent)] px-3 py-1.5 text-white"onClick={() => speak(lookup.word)}><Volume2 size={16} className="inline-block align-[-2px]" /></button>
                  {lookup.inBank ? <span className="text-sm text-[var(--accent)]">已在词库</span>
                    : <button aria-label={`加入 ${lookup.word}`} className={`${btn} bg-[var(--accent)] px-3 py-1.5 text-white`} onClick={() => void addSelected([lookup.word])}>加入词库</button>}
                </div>
                <p className="mt-1 text-lg">{lookup.meaning}</p>
                {lookup.example && <p className="mt-1 text-sm">{lookup.example}<br /><span className="text-[var(--dim)]">{lookup.exampleCn}</span></p>}
                {lookup.rootMnemonic && <p className="mt-1 text-sm text-[var(--dim)]"> {lookup.rootMnemonic}</p>}
              </div>
            )}
          </section>
          <section className={card}>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="flex-1 font-semibold">生词表（按词频）</h3>
              <button aria-label="加入勾选生词"className={`${btn} bg-[var(--accent)] px-3 py-2 text-white`} disabled={!!progress} onClick={() => void addSelected([...checked])}>加入勾选（{checked.size}）</button>
              <button aria-label="加入全部生词"className={`${btn} bg-[var(--accent-soft)] px-3 py-2 text-[var(--accent)]`} disabled={!!progress || !unknowns.length} onClick={() => void addSelected(unknowns.map((w) => w.word))}>一键加入全部生词（{unknowns.length}）</button>
            </div>
            <p className="mt-1 text-xs text-[var(--dim)]">词表共 {article.words.filter((w) => w.status !== "common").length} 个（不含常用功能词），已显示 {Math.min(showCount, article.words.filter((w) => w.status !== "common").length)} 个；默认勾选词频最高的 50 个生词，可改勾选或一键加入全部。</p>
            <div className="mt-2 flex max-h-80 flex-wrap gap-1.5 overflow-y-auto">
              {article.words.filter((w) => w.status !== "common").slice(0, showCount).map((w) => {
                const on = checked.has(w.word);
                return (
                  <span key={w.word} className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1.5 text-sm ${w.status === "mastered"? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": w.status === "bank"? "border-[var(--gold)] bg-[var(--gold)]/10": on ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`}>
                    {w.status === "unknown"&& <input aria-label={`勾选生词 ${w.word}`} type="checkbox"checked={on} onChange={() => setChecked((c) => { const n = new Set(c); if (n.has(w.word)) n.delete(w.word); else n.add(w.word); return n; })} />}
                    <button aria-label={`查词 ${w.word}`} onClick={() => void doLookup(w.word)}><b className="font-serif">{w.word}</b> ×{w.count}</button>
                    <span className="text-xs text-[var(--dim)]">{w.status === "mastered"? "已掌握": w.status === "bank"? "词库中": "生词"}</span>
                  </span>
                );
              })}
            </div>
            {article.words.filter((w) => w.status !== "common").length > showCount && (
              <button aria-label="显示更多词表"className={`${btn} mt-2 w-full bg-[var(--fill-2)]`} onClick={() => setShowCount(showCount + 300)}>
                显示更多（还剩 {article.words.filter((w) => w.status !== "common").length - showCount} 个）
              </button>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function ChatPage({ words, speak, notify, invalidate }: { words: Word[]; speak: SpeakFn; notify: (m: string) => void; invalidate: () => void }) {
  void words;
  type Msg = { role: string; text: string; correction: string; better: string; feedback: string };
  const [scene, setScene] = useState("日常");
  const [custom, setCustom] = useState("");
  const [difficulty, setDifficulty] = useState("初中");
  const [chatId, setChatId] = useState<number | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [targets, setTargets] = useState<string[]>([]);
  const [used, setUsed] = useState<string[]>([]);
  const [input, setInput] = useState("");
  const [summary, setSummary] = useState("");
  const [ended, setEnded] = useState(false);
  const history = useQuery({ queryKey: ["chats"], queryFn: () => api.listChats({}) });
  const start = useMutation({
    mutationFn: () => api.startChat({ scene: scene === "自定义"? (custom.trim() || "日常") : scene, difficulty }),
    onSuccess: (r) => {
      setChatId(r.id); setTargets(r.targetWords); setUsed([]); setSummary(""); setEnded(false);
      setMessages([{ role: "ai", text: r.reply, correction: "", better: "", feedback: ""}]);
      void history.refetch(); invalidate();
    },
    onError: (e) => notify(e instanceof Error ? e.message : "开对话失败"),
  });
  const send = useMutation({
    mutationFn: () => api.sendChat({ id: chatId as number, message: input.trim(), today: todayStr() }),
    onSuccess: (r) => {
      setMessages((m) => [...m,
        { role: "user", text: input.trim(), correction: r.correction, better: r.better, feedback: r.feedback },
        { role: "ai", text: r.reply, correction: "", better: "", feedback: ""}]);
      setUsed(r.usedWords); setInput("");
      if (r.usedNow.length) notify(`目标词用对了：${r.usedNow.join("、")}`);
    },
    onError: (e) => notify(e instanceof Error ? e.message : "发送失败"),
  });
  const end = useMutation({
    mutationFn: () => api.endChat({ id: chatId as number, today: todayStr() }),
    onSuccess: (r) => { setSummary(r.summary); setEnded(true); invalidate(); void history.refetch(); notify(r.missedWords.length ? `没用上的目标词已进错题本：${r.missedWords.join("、")}`: "目标词全部用上了！"); },
    onError: (e) => notify(e instanceof Error ? e.message : "结束对话失败"),
  });
  const openOld = async (id: number) => {
    try {
      const r = await api.getChat({ id });
      setChatId(r.id); setMessages(r.messages); setTargets(r.targetWords); setUsed(r.usedWords);
      setSummary(r.summary); setEnded(r.ended); setScene(r.scene); setDifficulty(r.difficulty);
    } catch { notify("打开对话失败"); }
  };
  return (
    <div className="space-y-4">
      <section className={card}>
        <h2 className="font-semibold">对话陪练</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">用英文对话练习：今日到期词与错词会自然出现在对话里，你用英文回复，逐轮纠正语法、用词与大小写，目标词逐一核验是否用对。对话会保存，可随时续聊。</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {["日常", "校园", "购物", "旅行", "面试", "自定义"].map((sc) => (
            <button key={sc} aria-label={`场景${sc}`} onClick={() => setScene(sc)} className={`${btn} px-3 py-2 ${scene === sc ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`}>{sc}</button>
          ))}
          <select aria-label="对话难度"value={difficulty} onChange={(e) => setDifficulty(e.target.value)} className="rounded-2xl border border-[var(--border)] bg-[var(--fill-2)] px-3 py-2">
            {["小学", "初中", "高中", "四级", "六级"].map((d) => <option key={d} value={d}>{d}难度</option>)}
          </select>
        </div>
        {scene === "自定义"&& <input {...FIELDS.startChat.scene} aria-label="自定义场景"value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="例如：在机场改签机票"className="mt-2 w-full rounded-2xl border border-[var(--border)] bg-[var(--fill-2)] px-4 py-3 outline-none focus:border-[var(--accent)]"/>}
        <button className={`${btn} mt-3 w-full bg-[var(--accent)] py-3.5 text-lg text-white`} disabled={start.isPending} onClick={() => start.mutate()}>
          {start.isPending ? "陪练准备中…": chatId ? "开一段新对话": "开始对话"}</button>
        {(history.data?.chats.length ?? 0) > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            <span className="self-center text-sm text-[var(--dim)]">历史对话：</span>
            {history.data?.chats.slice(0, 8).map((c) => (
              <button key={c.id} aria-label={`打开对话 ${c.scene}`} className="rounded-full border border-[var(--border)] px-3 py-1.5 text-sm"onClick={() => void openOld(c.id)}>
                {c.scene}·{c.difficulty}{c.ended ? "（已结束）": "（续聊）"}</button>
            ))}
          </div>
        )}
      </section>
      {chatId !== null && (
        <section className={card}>
          {targets.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm font-semibold"> 本轮目标词（想办法在回复里用上）：</span>
              {targets.map((t) => <span key={t} className={`rounded-full px-2.5 py-1 text-sm font-semibold ${used.includes(t) ? "bg-[var(--accent)] text-white": "border border-[var(--warn)] bg-[var(--warn)]/10"}`}>{used.includes(t) ? "": ""}{t}</span>)}
            </div>
          )}
          <div className="mt-3 space-y-3">
            {messages.map((m, i) => m.role === "ai"? (
              <div key={i} className="max-w-[92%] rounded-[20px] rounded-bl-md bg-[var(--fill-2)] p-3">
                <p className="leading-relaxed"><Highlighted text={m.text} targets={targets} /></p>
                <button aria-label="朗读陪练回复"className="mt-1 rounded-full bg-[var(--accent-soft)] px-3 py-1.5 text-sm font-semibold text-[var(--accent)]" onClick={() => void speak(m.text)}>朗读</button>
              </div>
            ) : (
              <div key={i} className="ml-auto max-w-[92%]">
                <div className="rounded-[20px] rounded-br-md bg-[var(--accent-soft)] p-3"><p className="leading-relaxed">{m.text}</p></div>
                {(m.feedback || m.correction) && (
                  <div className="mt-1 rounded-2xl border border-[var(--border)] p-2.5 text-sm">
                    {m.correction && m.correction !== m.text && <p><b>改后：</b>{m.correction} <button aria-label="朗读改后句"className="ml-1 rounded-full bg-[var(--accent-soft)] px-2 py-1 text-[var(--accent)]" onClick={() => void speak(m.correction)}><Volume2 size={16} className="inline-block align-[-2px]" /></button></p>}
                    {m.better && m.better !== m.correction && <p className="mt-0.5"><b>更地道：</b>{m.better}</p>}
                    {m.feedback && <p className="mt-0.5 text-[var(--dim)]"> {m.feedback}</p>}
                  </div>
                )}
              </div>
            ))}
          </div>
          {summary && <div className="mt-3 rounded-2xl bg-[var(--gold)]/10 p-3"><b> 对话小结</b><p className="mt-1 whitespace-pre-wrap text-sm">{summary}</p></div>}
          {!ended ? (
            <>
              <div className="mt-3 flex gap-2">
                <input {...FIELDS.sendChat.message} aria-label="英文回复"value={input} onChange={(e) => setInput(e.target.value)} placeholder="Type your reply in English…"onKeyDown={(e) => e.key === "Enter"&& input.trim() && !send.isPending && send.mutate()}
                  className="min-w-0 flex-1 rounded-2xl border border-[var(--border)] bg-[var(--fill-2)] px-4 py-3 outline-none focus:border-[var(--accent)]"/>
                <button className={`${btn} shrink-0 bg-[var(--accent)] text-white`} disabled={!input.trim() || send.isPending} onClick={() => send.mutate()}>{send.isPending ? "陪练思考中…": "发送"}</button>
              </div>
              <button aria-label="结束对话生成小结"className={`${btn} mt-2 w-full bg-[var(--warn-soft)] text-[var(--warn)]`} disabled={end.isPending} onClick={() => end.mutate()}>
                {end.isPending ? "生成小结中…": "结束对话 · 生成小结（没用上的目标词进错题本）"}</button>
            </>
          ) : <p className="mt-3 text-center text-sm text-[var(--dim)]">这段对话已结束，上面开一段新的继续练。</p>}
        </section>
      )}
    </div>
  );
}

function WrongCamp({ words, wrongGroups, speak, notify, invalidate, focus = "camp"}: { words: Word[]; wrongGroups: State["wrongGroups"]; speak: SpeakFn; notify: (m: string) => void; invalidate: () => void; focus?: "camp"| "examples"}) {
  const [kind, setKind] = useState<string>("");
  const [queue, setQueue] = useState<Word[]>([]);
  const [pos, setPos] = useState(0);
  const [right, setRight] = useState(0);
  const [done, setDone] = useState(false);
  const [typed, setTyped] = useState("");
  const [feedback, setFeedback] = useState<""| "right"| "wrong">("");
  const start = (k: string, ids: number[]) => {
    const pool = ids.map((id) => words.find((w) => w.id === id)).filter((w): w is Word => !!w);
    if (!pool.length) { notify("这一组暂时没有错词"); return; }
    setKind(k); setQueue(shuffle(pool)); setPos(0); setRight(0); setDone(false); setTyped(""); setFeedback("");
    void prefetchAudio(pool.map((w) => w.word));
  };
  const cur = queue[pos];
  const finish = (correct: boolean) => {
    if (feedback || !cur) return;
    setFeedback(correct ? "right": "wrong");
    if (correct) setRight((r) => r + 1);
    // 记录失败自动重试并明确提示，不静默漏记
    void recordWithRetry(
      () => api.recordAttempt({ wordId: cur.id, mode: "wrong-camp", correct, grade: correct ? 2 : 0, hinted: false, today: todayStr(), errorKind: correct ? "": kind }),
      notify, "错词专项记录",
    ).then((r) => { if (r) invalidate(); });
  };
  const next = () => { setTyped(""); setFeedback(""); if (pos + 1 >= queue.length) setDone(true); else setPos(pos + 1); };
  const options = useMemo(() => {
    if (!cur) return [];
    // 干扰项排除近义词与释义部分重叠（防双解），优先同词性、释义长度相近
    const cand = words.filter((w) => w.id !== cur.id && meaningOf(w) !== meaningOf(cur)
      && !isSynonymPair(cur, w) && !meaningOverlap(cur.meaning, w.meaning))
      .map((w) => ({ w, score: (w.pos && w.pos === cur.pos ? 0 : 2) + Math.abs(w.meaning.length - cur.meaning.length) / 20 + Math.random() }))
      .sort((a, b) => a.score - b.score).slice(0, 3).map((c) => c.w);
    return shuffle([cur, ...cand]);
  }, [cur, words]);
  // 例句中英对照：答前英文挖空、中文翻译与朗读锁定；答后完整高亮解锁
  const exampleBlock = cur && (cur.example || cur.exampleCn) ? (
    <div className="mt-3 rounded-2xl bg-[var(--surface)] p-3 text-center">
      <p className="text-xs font-semibold text-[var(--dim)]"> 例句 · 中英对照</p>
      {cur.example && <p className="mt-1 leading-relaxed">
        {feedback || kind === "词义混淆" || kind === "搭配错"? <Highlighted text={cur.example} targets={[cur.word]} /> : blankTarget(cur.example, cur.word)}
        {feedback && <button aria-label="播放例句"className="ml-1 rounded-full bg-[var(--accent-soft)] px-2 py-1 text-[var(--accent)]" onClick={() => speak(cur.example)}><Volume2 size={16} className="inline-block align-[-2px]" /></button>}
      </p>}
      {cur.exampleCn && (feedback
        ? <p className="mt-1 text-sm text-[var(--dim)]">{cur.exampleCn}</p>
        : <p className="mt-1 text-sm text-[var(--dim)]"> 中文翻译、例句朗读答后解锁</p>)}
    </div>
  ) : null;
  const campSection = (
    <section className={card}>
      <h2 className="font-semibold"> 错词专项</h2>
      <p className="mt-1 text-sm text-[var(--dim)]">按错因分组专项练：拼写错多拼写、词义混淆与搭配错多辨析、大小写错专练大小写、听力错听音选义。连对 2 次错题数减 1，连对 3 次掌握移出错题本。</p>
      {wrongGroups.length === 0 && <p className="mt-2 text-sm text-[var(--accent)]"> 错题本是空的，没有要专项练的词。</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        {wrongGroups.map((g) => (
          <button key={g.kind} aria-label={`专项练 ${g.kind}`} className={`${btn} px-3 py-2 ${kind === g.kind && queue.length && !done ? "border-[var(--danger)] bg-[var(--danger-soft)]": "bg-[var(--fill-2)]"}`}
            onClick={() => start(g.kind, g.wordIds)}>{g.kind}（{g.count} 词）</button>
        ))}
      </div>
      {!!queue.length && !done && cur && (
        <div className="mt-3 rounded-2xl bg-[var(--fill-2)] p-3">
          <p className="text-sm text-[var(--dim)]">{kind}专项 · 第 {pos + 1}/{queue.length} 题 · 已对 {right}</p>
          {kind === "听力错"? (
            <>
              <div className="mt-2 text-center"><button aria-label="播放发音听题"className="flex h-[72px] w-[72px] items-center justify-center rounded-full bg-[var(--accent)] text-white"onClick={() => speak(cur.word)}><Volume2 size={16} className="inline-block align-[-2px]" /></button>
              <p className="mt-1 text-sm text-[var(--dim)]">听发音选意思（词性 {posOf(cur) || "待补"}； 音标答后显示）</p></div>
              {options.length < 4 && <p className="mt-1 text-center text-sm text-[var(--warn)]">可用干扰词不够，本题只有 {options.length} 个选项</p>}
              <div className="mt-2 grid gap-2">
                {options.map((o) => <button key={o.id} aria-label={`选项 ${meaningOf(o)}`} disabled={!!feedback} onClick={() => finish(o.id === cur.id)}
                  className={`${btn} text-left ${feedback && o.id === cur.id ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`}>{meaningOf(o)}</button>)}
              </div>
            </>
          ) : kind === "词义混淆" || kind === "搭配错"? (
            <>
              <div className="mt-2 text-center"><span className="font-serif text-4xl font-semibold">{cur.word}</span>
                <button aria-label={`播放 ${cur.word} 发音`} className="ml-2 rounded-full bg-[var(--accent)] px-3 py-1.5 text-white"onClick={() => speak(cur.word)}><Volume2 size={16} className="inline-block align-[-2px]" /></button>
                <p className="text-sm text-[var(--dim)]">{cur.phonetic} {posOf(cur)} · 选出正确意思（注意易混词）</p></div>
              {options.length < 4 && <p className="mt-1 text-center text-sm text-[var(--warn)]">可用干扰词不够，本题只有 {options.length} 个选项</p>}
              <div className="mt-2 grid gap-2">
                {options.map((o) => <button key={o.id} aria-label={`选项 ${meaningOf(o)}`} disabled={!!feedback} onClick={() => finish(o.id === cur.id)}
                  className={`${btn} text-left ${feedback && o.id === cur.id ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`}>{meaningOf(o)}</button>)}
              </div>
              {feedback && <p className="mt-2 text-sm">易混对比：{options.map((o) => `${o.word}=${meaningOf(o)}`).join("；")}</p>}
            </>
          ) : (
            <>
              <div className="mt-2 text-center">
                <div className="text-2xl font-semibold">{meaningOf(cur)}</div>
                <p className="text-sm text-[var(--dim)]">{posOf(cur)} {cur.phonetic}{/^[A-Z]/.test(cur.word) ? "· 首字母大写！": ""}</p>
              </div>
              <div className="mt-2 flex gap-2">
                <input aria-label="专项拼写"value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="拼出这个词…"autoCapitalize="none"autoCorrect="off"disabled={!!feedback}
                  onKeyDown={(e) => e.key === "Enter"&& typed.trim() && finish(typed.trim() === cur.word)}
                  className="min-w-0 flex-1 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-lg outline-none focus:border-[var(--accent)]"/>
                <button className={`${btn} bg-[var(--accent)] text-white`} disabled={!!feedback || !typed.trim()} onClick={() => finish(typed.trim() === cur.word)}>确定</button>
              </div>
            </>
          )}
          {exampleBlock}
          {feedback && (
            <div className="mt-3 text-center">
              <p className={`font-semibold ${feedback === "right"? "text-[var(--accent)]": "text-[var(--danger)]"}`}>
                {feedback === "right"? "答对了": `正确答案：${cur.word} ${cur.phonetic} ${posOf(cur)} · ${meaningOf(cur)}`}
                <button aria-label={`播放 ${cur.word} 发音`} className="ml-2 rounded-full bg-[var(--accent)] px-3 py-1 text-white"onClick={() => speak(cur.word)}><Volume2 size={16} className="inline-block align-[-2px]" /></button></p>
              <TeachPanel w={cur} why={feedback === "right" ? "你答对了，这个错词这次拿下了。把下面的拆解和例句再看一遍，连对几次就能移出错题本。" : `这题没答对，正确答案是 ${cur.word}。它本来就在错题本里，下面一步一步讲清怎么拼、什么意思、怎么记。`} />
              <button className={`${btn} mt-3 bg-[var(--accent)] text-white`} onClick={next}>下一题</button>
            </div>
          )}
        </div>
      )}
      {done && <div className="mt-3 rounded-2xl bg-[var(--accent-soft)] p-4 text-center"><div className="text-2xl font-semibold">{kind}专项 {right}/{queue.length} 对</div>
        <p className="text-sm text-[var(--dim)]">答对的已按遗忘曲线排期，连对的错题数会降级。</p></div>}
    </section>
  );
  const examplesSection = <ExamExamplesSection words={words} speak={speak} notify={notify} />;
  return focus === "examples"? <div className="space-y-4">{examplesSection}{campSection}</div>
    : <div className="space-y-4">{campSection}{examplesSection}</div>;
}

function ExamExamplesSection({ words, speak, notify }: { words: Word[]; speak: SpeakFn; notify: (m: string) => void }) {
  const [level, setLevel] = useState("初中");
  const examples = useQuery({ queryKey: ["examExamples"], queryFn: () => api.listExamExamples({}) });
  const genExample = useMutation({
    mutationFn: (w: Word) => api.examExample({ wordId: w.id, level }),
    onSuccess: (r) => { notify(`已生成「${r.word}」的考试语境例句`); void examples.refetch(); },
    onError: (e) => notify(e instanceof Error ? e.message : "生成例句失败"),
  });
  return (
    <section className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex-1 font-semibold">考试语境例句</h2>
        <select aria-label="例句考试级别"value={level} onChange={(e) => setLevel(e.target.value)} className="rounded-2xl border border-[var(--border)] bg-[var(--fill-2)] px-3 py-2 text-sm">
          {["小学", "初中", "高中", "四级", "六级", "考研"].map((l) => <option key={l} value={l}>{l}</option>)}
        </select>
      </div>
      <p className="mt-1 text-xs text-[var(--dim)]">按所选考试级别的语境编写（非真题原文），中英对照，目标词可挖空自测；挖空时中文翻译、考点与朗读锁定，答后解锁。</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {words.filter((w) => !w.mastered && (w.wrongCount > 0 || w.dueAt <= Date.now())).slice(0, 20).map((w) => (
          <button key={w.id} aria-label={`生成 ${w.word} 真题风格例句`} disabled={genExample.isPending} onClick={() => genExample.mutate(w)}
            className="rounded-full border border-[var(--gold)] px-3 py-1.5 text-sm"><b className="font-serif">{w.word}</b> 生成例句</button>
        ))}
      </div>
      <ul className="mt-3 space-y-2">
        {(examples.data?.examples ?? []).slice(0, 10).map((e) => <ExamExampleItem key={e.id} e={e} speak={speak} />)}
      </ul>
      {(examples.data?.examples.length ?? 0) === 0 && <p className="mt-2 text-sm text-[var(--dim)]">还没有例句，点上面到期/错词生成。</p>}
    </section>
  );
}

function ExamExampleItem({ e, speak }: { e: { id: number; word: string; level: string; en: string; cn: string; note: string }; speak: SpeakFn }) {
  const [cloze, setCloze] = useState(false);
  const [typed, setTyped] = useState("");
  const [revealed, setRevealed] = useState(false);
  const locked = cloze && !revealed;
  return (
    <li className="rounded-2xl bg-[var(--fill-2)] p-3">
      <p className="text-xs text-[var(--dim)]">{e.level} · 考试语境{locked ? "· 挖空自测中": `· ${e.word}`}</p>
      <p className="mt-1 leading-relaxed">{locked ? blankTarget(e.en, e.word) : <Highlighted text={e.en} targets={[e.word]} />}
        {locked
          ? <span className="ml-1 text-sm text-[var(--dim)]"> 朗读答后解锁</span>
          : <button aria-label="朗读例句"className="ml-1 rounded-full bg-[var(--accent-soft)] px-2 py-1 text-[var(--accent)]" onClick={() => speak(e.en)}><Volume2 size={16} className="inline-block align-[-2px]" /></button>}</p>
      {locked ? (
        <>
          <p className="mt-1 text-sm text-[var(--dim)]"> 中文翻译、考点答后显示（先自己想挖掉的词）</p>
          <div className="mt-2 flex gap-2">
            <input aria-label="挖空自测输入"value={typed} onChange={(e2) => setTyped(e2.target.value)} placeholder="填挖掉的词…"autoCapitalize="none"autoCorrect="off"onKeyDown={(e2) => e2.key === "Enter"&& typed.trim() && setRevealed(true)}
              className="min-w-0 flex-1 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 outline-none focus:border-[var(--accent)]"/>
            <button aria-label="提交挖空自测"className={`${btn} bg-[var(--accent)] px-3 py-2 text-white`} disabled={!typed.trim()} onClick={() => setRevealed(true)}>确定</button>
            <button aria-label="直接看答案"className={`${btn} bg-[var(--fill-2)] px-3 py-2`} onClick={() => setRevealed(true)}>看答案</button>
          </div>
        </>
      ) : (
        <>
          {cloze && revealed && <p className={`mt-1 font-semibold ${typed.trim() === e.word ? "text-[var(--accent)]": "text-[var(--danger)]"}`}>
            {typed.trim() ? (typed.trim() === e.word ? "填对了": `你填的是 ${typed.trim()}，正确是 ${e.word}`) : `答案：${e.word}`}</p>}
          <p className="mt-1 text-sm text-[var(--dim)]">{e.cn}</p>
          {e.note && <p className="mt-1 text-sm">考点：{e.note}</p>}
        </>
      )}
      <button aria-label={cloze ? "取消挖空": "挖空例句自测"} className="mt-1 py-1 text-sm text-[var(--gold)]"onClick={() => { setCloze(!cloze); setRevealed(false); setTyped(""); }}>{cloze ? "取消挖空": "挖空自测"}</button>
    </li>
  );
}

// ---- 词文串学·阅读版（词文串学 +  语境挖空）----
type Reading = ApiResponse<typeof api, "generateReading">;
function ReadingPage({ words, speak, notify, invalidate }: { words: Word[]; speak: SpeakFn; notify: (m: string) => void; invalidate: () => void }) {
  const [level, setLevel] = useState<"小学"| "初中"| "高中"| "四级">("初中");
  const [theme, setTheme] = useState("随机");
  const [customTheme, setCustomTheme] = useState("");
  const [length, setLength] = useState<"short"| "medium"| "long">("medium");
  const [source, setSource] = useState<"auto"| "pick">("auto");
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [reading, setReading] = useState<Reading | null>(null);
  const [phase, setPhase] = useState<"setup"| "read"| "comp"| "cloze"| "result">("setup");
  const [showCn, setShowCn] = useState(false);
  const [playingIdx, setPlayingIdx] = useState(-1);
  const stopRef = useRef(false);
  const [compAnswers, setCompAnswers] = useState<number[]>([]);
  const [clozeAnswers, setClozeAnswers] = useState<string[]>([]);
  const [result, setResult] = useState<{ score: number; compCorrect: number; compTotal: number; clozeCorrect: number; clozeTotal: number; wrongWords: string[]; correctWords: string[] } | null>(null);
  const [lookup, setLookup] = useState<null | { word: string; meaning: string; phonetic: string; pos: string; example: string; exampleCn: string; rootMnemonic: string; inBank: boolean }>(null);
  const history = useQuery({ queryKey: ["readings"], queryFn: () => api.listReadings({}) });
  const wordByLower = useMemo(() => new Map(words.map((w) => [w.word.toLowerCase(), w])), [words]);
  const openReading = (r: Reading) => {
    setReading(r); setShowCn(false); setLookup(null); setPlayingIdx(-1);
    if (r.score >= 0 && r.result) {
      try {
        const parsed = JSON.parse(r.result) as { compCorrect: number; compTotal: number; clozeCorrect: number; clozeTotal: number; wrongWords: string[]; correctWords: string[]; compAnswers?: number[]; clozeAnswers?: string[] };
        setResult({ score: r.score, ...parsed });
        setCompAnswers(parsed.compAnswers ?? []);
        setClozeAnswers(parsed.clozeAnswers ?? []);
      } catch { setResult(null); }
      setPhase("result");
    } else {
      setResult(null); setCompAnswers([]); setClozeAnswers([]); setPhase("read");
    }
    window.scrollTo({ top: 0 });
  };
  const gen = useMutation({
    mutationFn: () => {
      if (source === "pick"&& selectedIds.length === 0) throw new Error("先勾选要织进短文的词，或切回自动选词");
      if (source === "pick"&& selectedIds.length > 20) throw new Error(`词文串学一次最多选 20 个词，你选了 ${selectedIds.length} 个，先取消一些`);
      return api.generateReading({ level, theme: theme === "自定义"? (customTheme.trim() || "随机") : theme, length, wordIds: source === "pick"? selectedIds : [] });
    },
    onSuccess: (r) => {
      openReading(r); void history.refetch();
      notify(r.missingWords.length ? `短文生成了，但 ${r.missingWords.join("、")} 没织进去，可点补生成`: `短文生成，${r.targetWords.length} 个目标词全部织进文中（逐词校验）`);
    },
    onError: (e) => notify(e instanceof Error ? e.message : "生成短文失败，请重试"),
  });
  const supplement = useMutation({
    mutationFn: () => api.supplementReading({ id: reading?.id ?? 0 }),
    onSuccess: (r) => { setReading(r); notify(r.missingWords.length ? `补写后仍没用上：${r.missingWords.join("、")}，可再补一次`: "补写完成，目标词全部出现在文中"); },
    onError: (e) => notify(e instanceof Error ? e.message : "补生成失败"),
  });
  const submit = useMutation({
    mutationFn: async () => {
      const r = await recordWithRetry(
        () => api.submitReading({ id: reading?.id ?? 0, today: todayStr(), compAnswers, clozeAnswers }),
        notify, "词文串学成绩",
      );
      if (!r) throw new Error("submit failed");
      return r;
    },
    onSuccess: (r) => {
      setResult(r); setPhase("result"); invalidate(); void history.refetch();
      notify(`读后练 ${r.score} 分${r.wrongWords.length ? `，答错的 ${r.wrongWords.join("、")} 已进错题本提前到期`: "，目标词全对"}`);
      window.scrollTo({ top: 0 });
    },
    onError: () => {},
  });
  const doLookup = async (w: string) => {
    setLookup(null);
    try { const r = await api.lookupWord({ word: w }); setLookup(r); }
    catch { notify("识别失败，请再点一次"); }
  };
  const addLookup = useMutation({
    mutationFn: (w: string) => api.addWord({ word: w, meaning: ""}),
    onSuccess: (r) => { notify(r.message); setLookup((l) => l ? { ...l, inBank: true } : l); invalidate(); },
    onError: () => notify("加入词库失败"),
  });
  const playSentences = async (from = 0) => {
    if (!reading) return;
    stopRef.current = false;
    for (let i = from; i < reading.sentences.length; i++) {
      if (stopRef.current) break;
      setPlayingIdx(i);
      await speak(reading.sentences[i] as string);
    }
    setPlayingIdx(-1);
  };
  const stopPlay = () => {
    stopRef.current = true; setPlayingIdx(-1);
    if (currentAudio) { const a = currentAudio; currentAudio = null; a.pause(); }
  };
  useEffect(() => () => { stopRef.current = true; }, []);
  const targetWordsList = reading?.targetWords.map((t) => t.word) ?? [];
  // 点词查义：文中任意英文词可点，目标词高亮
  const renderSentence = (sent: string, idx: number) => (
    <p key={idx} className={`rounded-xl px-2 py-1 leading-relaxed transition ${playingIdx === idx ? "bg-[var(--accent-soft)]": ""}`}>
      {sent.split(/(\b[A-Za-z][A-Za-z'-]*\b)/g).map((part, i) => {
        if (!/^[A-Za-z]/.test(part)) return <span key={i}>{part}</span>;
        const isTarget = targetWordsList.some((t) => new RegExp(`^${wordPattern(t)}$`, "i").test(part)
          || t.toLowerCase().split(/\s+/).includes(part.toLowerCase()));
        return (
          <button key={i} aria-label={`查词 ${part}`} onClick={() => void doLookup(part)}
            className={`rounded px-0.5 ${isTarget ? "bg-[var(--accent)]/25 font-semibold": "hover:bg-[var(--gold-soft)]"}`}>{part}</button>
        );
      })}
      <button aria-label={`朗读第${idx + 1}句`} className="ml-1 px-1 text-sm"onClick={() => { stopRef.current = false; setPlayingIdx(idx); void speak(sent).then(() => setPlayingIdx(-1)); }}><Volume2 size={16} className="inline-block align-[-2px]" /></button>
    </p>
  );
  const lookupPanel = lookup && (
    <div className="mt-3 rounded-2xl border border-[var(--gold)] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <b className="font-serif text-2xl">{lookup.word}</b>
        <span className="text-[var(--dim)]">{lookup.phonetic} {lookup.pos}</span>
        <button aria-label={`播放 ${lookup.word} 发音`} className="rounded-full bg-[var(--accent)] px-3 py-1.5 text-white"onClick={() => void speak(lookup.word)}>发音</button>
        {(() => {
          const inBankWord = wordByLower.get(lookup.word.toLowerCase());
          if (lookup.inBank || inBankWord) return <span className="text-sm font-semibold text-[var(--accent)]">已在词库{inBankWord?.mastered ? "· 已掌握": inBankWord && inBankWord.wrongCount > 0 ? `· 错题本（错${inBankWord.wrongCount}次）`: ""}</span>;
          return <button aria-label={`加入 ${lookup.word} 到词库`} className={`${btn} bg-[var(--accent)] px-3 py-1.5 text-white`} disabled={addLookup.isPending} onClick={() => addLookup.mutate(lookup.word)}>加入词库</button>;
        })()}
        <button aria-label="关闭查词"className="ml-auto px-2 py-1 text-[var(--dim)]"onClick={() => setLookup(null)}></button>
      </div>
      <p className="mt-1 text-lg">{lookup.meaning}</p>
      {lookup.example && <p className="mt-1 text-sm"><Highlighted text={lookup.example} targets={[lookup.word]} /> <button aria-label="播放例句"className="ml-1 rounded-full bg-[var(--accent-soft)] px-2 py-1 text-[var(--accent)]" onClick={() => void speak(lookup.example)}><Volume2 size={16} className="inline-block align-[-2px]" /></button><br /><span className="text-[var(--dim)]">{lookup.exampleCn}</span></p>}
      {lookup.rootMnemonic && <p className="mt-1 text-sm text-[var(--dim)]"> {lookup.rootMnemonic}</p>}
    </div>
  );

  if (!reading || phase === "setup") return (
    <div className="space-y-4">
      <section className={card}>
        <h2 className="font-semibold"> 词文串学</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">把今日到期词与错词织进一篇分级短文，在语境中记词。目标词逐一核验确在文中，点任意词可查义加入词库，读后有理解题与挖空题。</p>
        <h3 className="mt-4 font-semibold">难度</h3>
        <div className="mt-2 grid grid-cols-4 gap-2">
          {(["小学", "初中", "高中", "四级"] as const).map((l) => (
            <button key={l} aria-label={`阅读难度${l}`} onClick={() => setLevel(l)} className={`${btn} px-1 ${level === l ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`}>{l}</button>
          ))}
        </div>
        <h3 className="mt-4 font-semibold">主题</h3>
        <div className="mt-2 flex flex-wrap gap-2">
          {["随机", "校园", "家庭", "旅行", "运动", "科技", "自然", "自定义"].map((t) => (
            <button key={t} aria-label={`主题${t}`} onClick={() => setTheme(t)} className={`${btn} px-3 py-2 ${theme === t ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`}>{t}</button>
          ))}
        </div>
        {theme === "自定义"&& <input {...FIELDS.generateReading.theme} aria-label="自定义主题"value={customTheme} onChange={(e) => setCustomTheme(e.target.value)} placeholder="例如：在图书馆的一天"className="mt-2 w-full rounded-2xl border border-[var(--border)] bg-[var(--fill-2)] px-4 py-3 outline-none focus:border-[var(--accent)]"/>}
        <h3 className="mt-4 font-semibold">短文长度</h3>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {([["short", "短篇", "约6个目标词"], ["medium", "中篇", "约8个目标词"], ["long", "长篇", "约12个目标词"]] as ["short"| "medium"| "long", string, string][]).map(([v, l, d]) => (
            <button key={v} aria-label={`长度${l}`} onClick={() => setLength(v)} className={`${btn} px-1 ${length === v ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`}>{l}<span className="block text-xs font-normal text-[var(--dim)]">{d}</span></button>
          ))}
        </div>
        <h3 className="mt-4 font-semibold">目标词来源</h3>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button aria-label="自动选词"onClick={() => setSource("auto")} className={`${btn} ${source === "auto"? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`}>自动：到期词+错词优先</button>
          <button aria-label="自选词"onClick={() => setSource("pick")} className={`${btn} ${source === "pick"? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`}>自选词（最多20个）</button>
        </div>
        {source === "pick"&& <WordPicker words={words} selectedIds={selectedIds} onChange={setSelectedIds} notify={notify} idPrefix="词文"/>}
        <button className={`${btn} mt-4 w-full bg-[var(--accent)] py-4 text-lg text-white`} disabled={gen.isPending || words.length < 3} onClick={() => gen.mutate()}>
          {gen.isPending ? "写短文中（约半分钟）…": words.length < 3 ? "词库满 3 个词才能生成": "生成词文串学短文"}
        </button>
      </section>
      {(history.data?.readings.length ?? 0) > 0 && (
        <section className={card}>
          <h3 className="font-semibold">历史短文</h3>
          <ul className="mt-2 divide-y divide-[var(--border)]">
            {history.data?.readings.map((r) => (
              <li key={r.id} className="flex items-center gap-2 py-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">{r.title}</div>
                  <div className="text-xs text-[var(--dim)]">{r.level} · {r.theme} · {r.targetCount} 个目标词{r.missingCount ? `· ${r.missingCount} 个没织进去`: ""} · {r.score >= 0 ? `读后练 ${r.score} 分`: "未做读后练"}</div>
                </div>
                <button aria-label={`打开短文 ${r.title}`} className={`${btn} bg-[var(--fill-2)] px-3 py-2 text-sm`}
                  onClick={() => { void api.getReading({ id: r.id }).then(openReading).catch(() => notify("打开短文失败")); }}>打开</button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );

  if (phase === "read") return (
    <div className="space-y-4">
      <section className={card}>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="flex-1 text-xl font-semibold">{reading.title}</h2>
          <span className="rounded-full bg-[var(--warn-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--warn)]">定制短文</span>
          <span className="rounded-full bg-[var(--gold-soft)] px-2.5 py-1 text-xs text-[var(--gold)]">{reading.level} · {reading.theme}</span>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          <span className="self-center text-sm font-semibold"> 目标词：</span>
          {reading.targetWords.map((t) => {
            const bw = wordByLower.get(t.word.toLowerCase());
            return <button key={t.id} aria-label={`查目标词 ${t.word}`} onClick={() => void doLookup(t.word)}
              className={`rounded-full border px-2.5 py-1.5 text-sm ${reading.missingWords.includes(t.word) ? "border-[var(--danger)] bg-[var(--danger-soft)]": "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]"}`}>
              <b className="font-serif">{t.word}</b> <span className="text-xs text-[var(--dim)]">{t.pos} {t.meaning}{bw?.mastered ? "· 已掌握": bw && bw.wrongCount > 0 ? `· 错${bw.wrongCount}次`: ""}</span>
            </button>;
          })}
        </div>
        {reading.missingWords.length > 0 && (
          <div className="mt-3 rounded-2xl bg-[var(--danger-soft)] p-3 text-sm">
            <b>核验：{reading.missingWords.join("、")} 没出现在文中</b>（挖空题只出确在文中的词）
            <button aria-label="补生成缺失目标词"className={`${btn} ml-2 bg-[var(--danger)] px-3 py-1.5 text-white`} disabled={supplement.isPending} onClick={() => supplement.mutate()}>
              {supplement.isPending ? "补写中…": "一键补生成"}
            </button>
          </div>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          {playingIdx >= 0
            ? <button aria-label="停止逐句朗读"className={`${btn} bg-[var(--danger)] px-4 py-2 text-white`} onClick={stopPlay}>停止朗读（第 {playingIdx + 1}/{reading.sentences.length} 句）</button>
            : <button aria-label="逐句朗读全文"className={`${btn} bg-[var(--accent)] px-4 py-2 text-white`} onClick={() => void playSentences(0)}>逐句朗读（{voicePref.accent === "uk"? "英音": "美音"}{voicePref.slow ? "·慢速": ""}）</button>}
          <button aria-label={showCn ? "隐藏中文翻译": "显示中文翻译"} className={`${btn} bg-[var(--fill-2)] px-4 py-2`} onClick={() => setShowCn(!showCn)}>{showCn ? "藏中文": "看中文翻译"}</button>
        </div>
        <p className="mt-2 text-xs text-[var(--dim)]">绿色高亮是目标词；点任意英文词查看词性、音标、释义与例句，生词可一键加入词库。</p>
        <div className="mt-2 text-lg">
          {reading.sentences.map((sent, i) => renderSentence(sent, i))}
        </div>
        {showCn && <div className="mt-3 whitespace-pre-wrap rounded-2xl bg-[var(--fill-2)] p-3 text-sm leading-relaxed">{reading.passageCn}</div>}
        {lookupPanel}
        <button className={`${btn} mt-4 w-full bg-[var(--accent)] py-4 text-lg text-white`} onClick={() => { stopPlay(); setPhase("comp"); window.scrollTo({ top: 0 }); }}>
          读完了，做读后练（理解 {reading.questions.length} 题 + 挖空 {reading.cloze.length} 题）
        </button>
        <button className="mt-1 w-full py-2 text-sm text-[var(--dim)]"onClick={() => { stopPlay(); setPhase("setup"); setReading(null); }}>返回词文串学首页</button>
      </section>
    </div>
  );

  if (phase === "comp") return (
    <div className="space-y-4">
      <section className={card}>
        <h2 className="font-semibold"> 读后练 · 阅读理解</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">可以回看英文原文；中文翻译和目标词清单已锁定，讲解答完全部题后一起显示。</p>
        <div className="mt-3 whitespace-pre-wrap rounded-2xl bg-[var(--fill-2)] p-3 leading-relaxed">{reading.passage}</div>
        <div className="mt-4 space-y-5">
          {reading.questions.map((q, qi) => (
            <div key={qi}>
              <p className="font-semibold">{qi + 1}. {q.q}</p>
              <div className="mt-1.5 grid gap-1.5">
                {q.options.map((o, oi) => (
                  <button key={oi} aria-label={`理解第${qi + 1}题选项 ${o}`} onClick={() => setCompAnswers((a) => { const n = [...a]; n[qi] = oi; return n; })}
                    className={`${btn} px-3 py-2 text-left text-sm ${compAnswers[qi] === oi ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`}>{LETTERS[oi]}. {o}</button>
                ))}
              </div>
            </div>
          ))}
        </div>
        <button className={`${btn} mt-4 w-full bg-[var(--accent)] py-4 text-lg text-white`}
          onClick={() => {
            if (reading.questions.some((_, i) => compAnswers[i] === undefined)) { notify("还有理解题没答，先答完再进入挖空"); return; }
            setPhase("cloze"); window.scrollTo({ top: 0 });
          }}>进入目标词挖空（原文将锁定）</button>
        <button className="mt-1 w-full py-2 text-sm text-[var(--dim)]"onClick={() => setPhase("read")}>返回重读短文</button>
      </section>
    </div>
  );

  if (phase === "cloze") return (
    <div className="space-y-4">
      <section className={card}>
        <h2 className="font-semibold"> 读后练 · 目标词挖空</h2>
        <p className="mt-1 text-sm text-[var(--dim)]"> 原文、中文翻译、目标词清单、完整朗读已锁定，凭记忆和语境选词；交卷后中英对照全文和逐题讲解一起解锁。答错的目标词进错题本提前到期。</p>
        <div className="mt-4 space-y-5">
          {reading.cloze.map((q, qi) => (
            <div key={qi}>
              <p className="text-lg leading-relaxed">{qi + 1}. {q.sentence}</p>
              {q.options.length < 4 && <p className="mt-1 text-sm text-[var(--warn)]">可用干扰词不够，本题只有 {q.options.length} 个选项</p>}
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {q.options.map((o) => (
                  <button key={o} aria-label={`挖空第${qi + 1}题选项 ${o}`} onClick={() => setClozeAnswers((a) => { const n = [...a]; n[qi] = o; return n; })}
                    className={`${btn} px-4 py-2 ${clozeAnswers[qi] === o ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`}><b className="font-serif">{o}</b></button>
                ))}
              </div>
            </div>
          ))}
          {reading.cloze.length === 0 && <p className="text-[var(--dim)]">目标词都没织进文中，没有挖空题；返回短文点补生成，或直接交卷看理解题成绩。</p>}
        </div>
        <button className={`${btn} mt-4 w-full bg-[var(--accent)] py-4 text-lg text-white`} disabled={submit.isPending}
          onClick={() => {
            if (reading.cloze.some((_, i) => !clozeAnswers[i])) { notify("还有挖空题没答，先答完再交卷"); return; }
            submit.mutate();
          }}>{submit.isPending ? "判分中…": "交卷判分"}</button>
      </section>
    </div>
  );

  // result
  return (
    <div className="space-y-4">
      <section className={`${card} !border-[var(--accent)] text-center`}>
        <div className="text-4xl font-semibold">{result?.score ?? reading.score}<span className="text-lg text-[var(--dim)]"> 分</span></div>
        <p className="mt-1 text-sm text-[var(--dim)]">理解 {result?.compCorrect}/{result?.compTotal} · 挖空 {result?.clozeCorrect}/{result?.clozeTotal}
          {result && result.wrongWords.length > 0 ? `· 答错的 ${result.wrongWords.join("、")} 已进错题本提前到期`: "· 目标词全对"}</p>
      </section>
      <section className={card}>
        <h2 className="font-semibold">{reading.title} </h2>
        <div className="mt-2 whitespace-pre-wrap leading-relaxed"><Highlighted text={reading.passage} targets={targetWordsList} /></div>
        <div className="mt-3 whitespace-pre-wrap rounded-2xl bg-[var(--fill-2)] p-3 text-sm leading-relaxed">{reading.passageCn}</div>
        <button aria-label="朗读全文"className={`${btn} mt-3 bg-[var(--accent)] px-4 py-2 text-white`} onClick={() => void speak(reading.passage)}>朗读全文</button>
        {lookupPanel}
      </section>
      <section className={card}>
        <h3 className="font-semibold">逐题讲解</h3>
        <div className="mt-3 space-y-4">
          {reading.questions.map((q, qi) => (
            <div key={qi}>
              <p className="font-semibold">{qi + 1}. {q.q}</p>
              <p className="mt-1 text-sm">{compAnswers[qi] === q.answer ? "答对了": `你选了 ${compAnswers[qi] !== undefined ? LETTERS[compAnswers[qi] as number] : "未答"}，正确是 ${LETTERS[q.answer]}. ${q.options[q.answer]}`}</p>
              <p className="mt-0.5 text-sm text-[var(--dim)]">{q.explain}</p>
            </div>
          ))}
          {reading.cloze.map((q, qi) => (
            <div key={`c${qi}`}>
              <p className="leading-relaxed">挖空 {qi + 1}. {q.sentence}</p>
              <p className="mt-1 text-sm">{clozeAnswers[qi] === q.word ? "答对了": `你选了 ${clozeAnswers[qi] ?? "未答"}，正确是 ${q.word}`} · {q.explain}
                <button aria-label={`播放 ${q.word} 发音`} className="ml-2 rounded-full bg-[var(--accent)] px-2.5 py-0.5 text-white"onClick={() => void speak(q.word)}><Volume2 size={16} className="inline-block align-[-2px]" /></button></p>
            </div>
          ))}
        </div>
        <div className="mt-4 flex gap-2">
          <button className={`${btn} flex-1 bg-[var(--accent)] text-white`} onClick={() => { setPhase("setup"); setReading(null); }}>再生成一篇</button>
          <button className={`${btn} flex-1 bg-[var(--fill-2)]`} onClick={() => setPhase("read")}>重读这篇</button>
        </div>
      </section>
    </div>
  );
}

// ---- 拼写挑战（ Spell + Match 限时自比）----
type SpellQuestion = { wordId: number; meaning: string; pos: string; audioUrl: string; remaining: number; passed: number };
type SpellFeedback = ApiResponse<typeof api, "answerSpelling">;
function SpellingPage({ words, speak, notify, invalidate }: { words: Word[]; speak: SpeakFn; notify: (m: string) => void; invalidate: () => void }) {
  const [mode, setMode] = useState<"listen"| "meaning">("listen");
  const [seconds, setSeconds] = useState(90);
  const [count, setCount] = useState(10);
  const [runId, setRunId] = useState<number | null>(null);
  const [question, setQuestion] = useState<SpellQuestion | null>(null);
  const [typed, setTyped] = useState("");
  const [feedback, setFeedback] = useState<SpellFeedback | null>(null);
  const [timeLeft, setTimeLeft] = useState(0);
  const [summary, setSummary] = useState<ApiResponse<typeof api, "finishSpelling"> | null>(null);
  const qStartRef = useRef(0);
  const history = useQuery({ queryKey: ["spellingHistory"], queryFn: () => api.spellingHistory({}) });
  const playAudio = (url: string) => {
    if (!url) return;
    if (currentAudio) { const prev = currentAudio; currentAudio = null; prev.pause(); }
    const a = new Audio(url); currentAudio = a;
    a.playbackRate = voicePref.slow ? 0.72 : 1;
    a.play().catch(() => notify("发音播放被拦截，再点一次播放"));
  };
  const start = useMutation({
    mutationFn: () => api.startSpelling({ mode, seconds, count, accent: voicePref.accent }),
    onSuccess: (r) => {
      setRunId(r.runId); setQuestion(r.question); setTyped(""); setFeedback(null); setSummary(null);
      setTimeLeft(r.seconds); qStartRef.current = Date.now();
      if (r.question?.audioUrl) playAudio(r.question.audioUrl);
    },
    onError: (e) => notify(e instanceof Error ? e.message : "开局失败"),
  });
  const finish = useMutation({
    mutationFn: (id: number) => api.finishSpelling({ runId: id }),
    onSuccess: (r) => { setSummary(r); setQuestion(null); setFeedback(null); invalidate(); void history.refetch(); },
    onError: (e) => notify(e instanceof Error ? e.message : "结算失败，可再点结束重试"),
  });
  const answer = useMutation({
    mutationFn: () => api.answerSpelling({
      runId: runId as number, wordId: question?.wordId ?? 0, answer: typed.trim(),
      elapsedMs: Math.min(300000, Date.now() - qStartRef.current), today: todayStr(),
    }),
    onSuccess: (r) => { setFeedback(r); invalidate(); },
    onError: (e) => notify(e instanceof Error ? `答题保存失败：${e.message}，可再点确定重试`: "答题失败，可再点确定重试"),
  });
  // 限时倒计时：到点自动结算
  useEffect(() => {
    if (!runId || summary || timeLeft <= 0) return;
    const t = setTimeout(() => {
      if (timeLeft === 1) { notify("时间到，结算成绩"); finish.mutate(runId); }
      setTimeLeft(timeLeft - 1);
    }, 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId, summary, timeLeft]);
  const nextQuestion = () => {
    if (!feedback) return;
    if (feedback.done || !feedback.next) { if (runId) finish.mutate(runId); return; }
    setQuestion(feedback.next); setFeedback(null); setTyped("");
    qStartRef.current = Date.now();
    if (feedback.next.audioUrl) playAudio(feedback.next.audioUrl);
  };
  const cellColor = (status: string) => status === "ok"? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": status === "case"? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": status === "missing"? "border-[var(--danger)] bg-[var(--danger-soft)] text-[var(--danger)]": "border-[var(--danger)] bg-[var(--danger-soft)]";

  if (summary) return (
    <div className="space-y-4">
      <section className={`${card} !border-[var(--warn)] text-center`}>
        <div className="text-5xl font-semibold">{summary.score}<span className="text-lg text-[var(--dim)]"> 分</span></div>
        <p className="mt-1 text-xl font-semibold"> {summary.title}</p>
        <p className="mt-1 text-sm text-[var(--dim)]">
          {summary.mode === "listen"? "听音拼写": "看义拼写"} · {summary.seconds}秒局 · 拼对 {summary.correct}/{summary.total} 词 · 拼错 {summary.wrong} 次 · 最高连对 {summary.bestCombo}
        </p>
        <p className="mt-1 font-semibold text-[var(--accent)]">{summary.isBest ? "新的个人最佳纪录！": `个人最佳 ${summary.bestScore} 分，还差 ${summary.bestScore - summary.score} 分`}</p>
        <p className="mt-1 text-xs text-[var(--dim)]">只跟自己的纪录比，没有假排行榜；答错的词已进错题本提前到期。</p>
        <button className={`${btn} mt-4 w-full bg-[var(--accent)] py-4 text-lg text-white`} disabled={start.isPending} onClick={() => start.mutate()}>再来一局</button>
        <button className="mt-1 w-full py-2 text-sm text-[var(--dim)]"onClick={() => { setSummary(null); setRunId(null); }}>返回挑战首页</button>
      </section>
      <SpellingHistoryList history={history.data} />
    </div>
  );

  if (!runId || !question) return (
    <div className="space-y-4">
      <section className={card}>
        <h2 className="font-semibold"> 拼写挑战</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">限时拼写：拼错会标出出错的字母，该词稍后重现，拼对才算过。连对与速度加分，大小写写错也算错（如 monday 应写 Monday）。成绩只与自己的纪录比较。</p>
        {(history.data?.bestScore ?? 0) > 0 && <p className="mt-2 font-semibold text-[var(--warn)]"> 个人最佳 {history.data?.bestScore} 分 · 共挑战 {history.data?.totalRuns} 局</p>}
        <h3 className="mt-4 font-semibold">子模式</h3>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button aria-label="听音拼写"onClick={() => setMode("listen")} className={`${btn} ${mode === "listen"? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`}> 听音拼写<span className="block text-xs font-normal text-[var(--dim)]">播发音，拼出单词</span></button>
          <button aria-label="看义拼写"onClick={() => setMode("meaning")} className={`${btn} ${mode === "meaning"? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`}> 看义拼写<span className="block text-xs font-normal text-[var(--dim)]">给中文释义+词性，拼出单词</span></button>
        </div>
        <h3 className="mt-4 font-semibold">限时</h3>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {[60, 90, 120].map((sec) => (
            <button key={sec} aria-label={`${sec}秒`} onClick={() => setSeconds(sec)} className={`${btn} ${seconds === sec ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`}>{sec} 秒</button>
          ))}
        </div>
        <h3 className="mt-4 font-semibold">每局词数</h3>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {[10, 20].map((n) => (
            <button key={n} aria-label={`${n}词一局`} onClick={() => setCount(n)} className={`${btn} ${count === n ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`}>{n} 词一局</button>
          ))}
        </div>
        <button className={`${btn} mt-4 w-full bg-[var(--accent)] py-4 text-lg text-white`} disabled={start.isPending || words.length < 3} onClick={() => start.mutate()}>
          {start.isPending ? "出题中…": words.length < 3 ? "词库满 3 个词才能挑战": `开始挑战（${mode === "listen"? "听音": "看义"} · ${seconds}秒 · ${count}词）`}
        </button>
        <p className="mt-2 text-xs text-[var(--dim)]">出题优先到期词和错词；挑战中不显示单词/例句，答后才给词性、音标、中英例句。发音为{voicePref.accent === "uk"? "英音": "美音"}{voicePref.slow ? "·慢速": ""}，首页可切换）。</p>
      </section>
      <SpellingHistoryList history={history.data} />
    </div>
  );

  return (
    <div className="space-y-4">
      <div>
        <div className="flex justify-between text-sm text-[var(--dim)]">
          <span>{timeLeft} 秒 · 已过 {feedback ? feedback.passed : question.passed}/{feedback ? feedback.total : count} 词 · 还剩 {feedback ? feedback.remaining : question.remaining} 题</span>
          <span>{feedback && feedback.combo >= 2 ? `连对 ${feedback.combo} · `: ""}得分 {feedback?.score ?? 0}</span>
        </div>
        <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-[var(--border)]">
          <div className={`h-full transition-all ${timeLeft <= 10 ? "bg-[var(--danger)]": "bg-[var(--warn)]"}`} style={{ width: `${(timeLeft / seconds) * 100}%`}} />
        </div>
      </div>
      <section className={`${card} ${feedback ? (feedback.correct ? "!bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "!border-[var(--danger)]") : ""}`}>
        {!feedback ? (
          <>
            {mode === "listen"? (
              <div className="text-center">
                <button aria-label="播放发音听题"className="flex h-20 w-20 items-center justify-center rounded-full bg-[var(--accent)] text-white"onClick={() => playAudio(question.audioUrl)}><Volume2 size={16} className="inline-block align-[-2px]" /></button>
                <p className="mt-2 text-sm text-[var(--dim)]">听发音，拼出这个词（可反复播放）</p>
              </div>
            ) : (
              <div className="text-center">
                <div className="text-3xl font-semibold">{question.meaning}</div>
                <p className="mt-1 text-sm text-[var(--dim)]">词性 {question.pos || "待补"} · 拼出英文（大小写也要对）</p>
              </div>
            )}
            <div className="mt-4 flex gap-2">
              <input {...FIELDS.answerSpelling.answer} aria-label="拼写挑战输入"value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="拼写…"autoCapitalize="none"autoCorrect="off"autoFocus
                onKeyDown={(e) => e.key === "Enter"&& typed.trim() && !answer.isPending && answer.mutate()}
                className="min-w-0 flex-1 rounded-2xl border border-[var(--border)] bg-[var(--fill-2)] px-4 py-3 text-lg outline-none focus:border-[var(--accent)]"/>
              <button className={`${btn} bg-[var(--accent)] text-white`} disabled={!typed.trim() || answer.isPending} onClick={() => answer.mutate()}>{answer.isPending ? "判分中…": "确定"}</button>
            </div>
          </>
        ) : (
          <div className="text-center">
            <p className={`text-xl font-semibold ${feedback.correct ? "text-[var(--accent)]": "text-[var(--danger)]"}`}>
              {feedback.correct ? `拼对了 +${feedback.scoreDelta} 分`: feedback.caseError ? "大小写不对：月份、星期、语言、国家、节日等专有名词首字母要大写": "拼错了，这个词本局稍后还会重现"}
            </p>
            <div className="mt-3 flex flex-wrap justify-center gap-1">
              {feedback.cells.map((c, i) => (
                <span key={i} className={`flex h-12 min-w-9 items-center justify-center rounded-lg border-2 px-1 font-serif text-2xl font-semibold ${cellColor(c.status)}`}>
                  {c.status === "missing"? <span className="text-base">漏{c.char}</span> : c.char}
                </span>
              ))}
              {feedback.extras.map((c, i) => (
                <span key={`x${i}`} className="flex h-12 min-w-9 items-center justify-center rounded-lg border-2 border-[var(--danger)] bg-[var(--danger-soft)] px-1 font-serif text-2xl font-semibold text-[var(--danger)] line-through">{c}</span>
              ))}
            </div>
            <p className="mt-1 text-xs text-[var(--dim)]">绿色=对 · 黄色=大小写错 · 红色=错/漏的字母{feedback.extras.length ? "· 删除线=多写的字母": ""}</p>
            <p className="mt-3"><b className="font-serif text-2xl">{feedback.word}</b> {feedback.phonetic} {feedback.pos} · {feedback.meaning}
              <button aria-label={`播放 ${feedback.word} 发音`} className="ml-2 rounded-full bg-[var(--accent)] px-3 py-1 text-white"onClick={() => void speak(feedback.word)}><Volume2 size={16} className="inline-block align-[-2px]" /></button></p>
            {feedback.example && <p className="mt-1 text-sm"><Highlighted text={feedback.example} targets={[feedback.word]} /> <button aria-label="播放例句"className="ml-1 rounded-full bg-[var(--accent-soft)] px-2 py-1 text-[var(--accent)]" onClick={() => void speak(feedback.example)}><Volume2 size={16} className="inline-block align-[-2px]" /></button><br /><span className="text-[var(--dim)]">{feedback.exampleCn}</span></p>}
            {(() => { const tw = words.find((x) => x.word.toLowerCase() === feedback.word.toLowerCase()); return tw ? <TeachPanel w={tw} why={feedback.correct ? "你答对了，拼写和大小写都对。把下面的拆解、意思和例句再巩固一遍。" : `这题没答对，正确拼写是 ${feedback.word}。下面一步一步讲清怎么拼、什么意思、易错点和记忆方法。`} /> : null; })()}
                        <button className={`${btn} mt-4 w-full bg-[var(--accent)] py-3.5 text-lg text-white`} onClick={nextQuestion}>
              {feedback.done ? "看成绩": "下一题"}
            </button>
          </div>
        )}
      </section>
      <button className={`${btn} w-full bg-[var(--fill-2)] text-[var(--dim)]`} onClick={() => { if (runId) finish.mutate(runId); }}>提前结束并结算</button>
    </div>
  );
}

function SpellingHistoryList({ history }: { history: ApiResponse<typeof api, "spellingHistory"> | undefined }) {
  if (!history?.runs.length) return null;
  return (
    <section className={card}>
      <h3 className="font-semibold"> 历史纪录（只跟自己比）</h3>
      <ul className="mt-2 divide-y divide-[var(--border)] text-sm">
        {history.runs.slice(0, 10).map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-2 py-2">
            <b className="text-lg">{r.score} 分</b>
            <span className="rounded-full bg-[var(--warn-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--warn)]">{r.title}</span>
            <span className="text-[var(--dim)]">{r.mode === "listen"? "听音": "看义"} · {r.seconds}秒 · 对 {r.correct}/{r.total} · 错 {r.wrong} 次 · 最高连对 {r.bestCombo}</span>
            <span className="ml-auto text-xs text-[var(--dim)]">{new Date(r.createdAt).toLocaleDateString()}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---- 复习提醒----
// ---- 联想记忆钩子：谐音 + 画面 + 联想句（记忆法，不是词源）；答前绝不展示，只在详情/答错讲解/翻面后出现 ----
function HookBlock({ w, notify, invalidate, compact = false }: { w: Word; notify?: (m: string) => void; invalidate?: () => void; compact?: boolean }) {
  const [local, setLocal] = useState<{ hookSound: string; hookScene: string; hookStory: string } | null>(null);
  const hook = local ?? (w.hookStory ? { hookSound: w.hookSound, hookScene: w.hookScene, hookStory: w.hookStory } : null);
  const gen = useMutation({
    mutationFn: () => api.generateHooks({ scope: "ids", ids: [w.id], limit: 1, force: !!hook, today: todayStr() }),
    onSuccess: (r) => {
      const h = r.hooks[0];
      if (h) { setLocal({ hookSound: h.hookSound, hookScene: h.hookScene, hookStory: h.hookStory }); invalidate?.(); }
      else notify?.("没生成出来，再点一次试试");
    },
    onError: (e) => notify?.(e instanceof Error ? e.message : "生成失败，请重试"),
  });
  if (!hook) {
    return (
      <div className="mt-3">
        <button aria-label={`生成 ${w.word} 的联想记忆`} className={`${btn} bg-[var(--fill-2)] px-3 py-2 text-sm`} disabled={gen.isPending} onClick={() => gen.mutate()}>
          {gen.isPending ? "正在编联想…" : "生成联想记忆"}
        </button>
      </div>
    );
  }
  return (
    <div className={`mt-3 rounded-2xl bg-[var(--accent-soft)] ${compact ? "p-3" : "p-4"}`}>
      <p className="text-xs font-semibold text-[var(--accent)]">联想记忆{hook.hookSound ? ` · 谐音「${hook.hookSound}」` : ""}</p>
      <p className="mt-1.5 text-[15px] leading-relaxed">{hook.hookStory}</p>
      {hook.hookScene && hook.hookScene !== hook.hookStory && <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">画面：{hook.hookScene}</p>}
      {!compact && (
        <button aria-label={`换一个 ${w.word} 的联想记忆`} className="mt-1.5 py-1 text-xs text-[var(--dim)]" disabled={gen.isPending} onClick={() => gen.mutate()}>
          {gen.isPending ? "正在换…" : "换一个"}
        </button>
      )}
    </div>
  );
}

// ---- 学习路径：首页概览卡 ----
function HomePathCard({ go }: { go: (t: Tab) => void }) {
  const q = useQuery({ queryKey: ["path", todayStr()], queryFn: () => api.getLearningPath({ today: todayStr() }) });
  const d = q.data;
  if (!d || d.summary.totalWords === 0) return null;
  const cur = d.units[d.summary.currentUnit];
  return (
    <section className={card} aria-label="学习路径">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[17px] font-semibold">学习路径</h2>
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            {cur ? `今天在第 ${cur.index + 1} 单元 · ${cur.name}，已掌握 ${cur.mastered}/${cur.total} 词` : "全部单元已完成"}
            {d.summary.dueToday > 0 ? ` · 今天到期 ${d.summary.dueToday} 词` : ""}
          </p>
        </div>
        <span className="shrink-0 text-[28px] font-semibold leading-none tabular-nums">{d.summary.overallPct}<span className="text-sm text-[var(--dim)]">%</span></span>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[var(--border)]">
        <div className="h-full bg-[var(--accent)] transition-all" style={{ width: `${d.summary.overallPct}%` }} />
      </div>
      <p className="mt-1.5 text-xs text-[var(--dim)]">已完成 {d.summary.completedUnits}/{d.summary.totalUnits} 个单元 · 已掌握 {d.summary.mastered}/{d.summary.totalWords} 词</p>
      <button aria-label="进入学习路径" className={`${btn} mt-3 w-full bg-[var(--accent)] text-white`} onClick={() => go("path")}>继续走路径</button>
    </section>
  );
}

// ---- 学习路径页：纵向节点线，点单元直接练（看词选义+拼写混合）----
function PathPage({ notify, invalidate, onPractice }: { notify: (m: string) => void; invalidate: () => void; onPractice: (ids: number[], label: string) => void }) {
  const q = useQuery({ queryKey: ["path", todayStr()], queryFn: () => api.getLearningPath({ today: todayStr() }) });
  const [expanded, setExpanded] = useState<number | null>(null);
  const d = q.data;
  const startUnit = (u: NonNullable<typeof d>["units"][number]) => {
    void api.recordPathPractice({ unitIndex: u.index }).catch(() => {});
    onPractice(u.wordIds, `第 ${u.index + 1} 单元 · ${u.name}`);
  };
  return (
    <div className="space-y-4">
      <PageTitle title="学习路径" subtitle="按分级与词频由易到难编好的单元，一步步往前走。到期词与错词永远可练。" />
      {q.isPending && <p className="py-10 text-center text-[var(--dim)]">正在编排路径…</p>}
      {q.error && <div className={card}><p className="font-semibold text-[var(--danger)]">路径加载失败</p><button className={`${btn} mt-3 bg-[var(--accent)] text-white`} onClick={() => q.refetch()}>重试</button></div>}
      {d && d.summary.totalWords === 0 && <div className={card}><p className="text-[var(--dim)]">词库还是空的，先回首页加几个单词，路径会自动编排。</p></div>}
      {d && d.summary.totalWords > 0 && (
        <>
          <section className={`${card} !p-0`}>
            <div className="grid grid-cols-3 divide-x divide-[var(--border)] text-center">
              {[[`已掌握`, `${d.summary.mastered}/${d.summary.totalWords}`], ["完成单元", `${d.summary.completedUnits}/${d.summary.totalUnits}`], ["今天到期", d.summary.dueToday]].map(([l, v]) => (
                <div key={l as string} className="px-1 py-4">
                  <div className="text-[24px] font-semibold leading-none tabular-nums">{v}</div>
                  <div className="mt-1.5 text-[12px] text-[var(--dim)]">{l}</div>
                </div>
              ))}
            </div>
            <div className="border-t border-[var(--border)] px-5 py-3">
              <div className="h-1.5 overflow-hidden rounded-full bg-[var(--border)]">
                <div className="h-full bg-[var(--accent)] transition-all" style={{ width: `${d.summary.overallPct}%` }} />
              </div>
              <p className="mt-1.5 text-center text-[13px] text-[var(--dim)]">
                {d.units[d.summary.currentUnit] ? `当前在第 ${(d.units[d.summary.currentUnit]?.index ?? 0) + 1} 单元 · ${d.units[d.summary.currentUnit]?.name}` : "全部单元已完成，继续复习保持手感"}
              </p>
            </div>
          </section>
          <div className="relative">
            <span aria-hidden="true" className="absolute bottom-6 left-[21px] top-6 w-px bg-[var(--border)]" />
            <div className="space-y-3">
              {d.units.map((u) => {
                const isCurrent = u.index === d.summary.currentUnit;
                const done = u.status === "已完成";
                return (
                  <section key={u.index} className={`relative pl-14 ${u.locked ? "opacity-75" : ""}`} aria-label={`第 ${u.index + 1} 单元 ${u.name}`}>
                    <span aria-hidden="true" className={`absolute left-0 top-4 flex h-[43px] w-[43px] items-center justify-center rounded-full border text-[15px] font-semibold ${done ? "border-transparent bg-[var(--accent)] text-white" : isCurrent ? "glass-pill text-[var(--accent)]" : "panel text-[var(--dim)]"}`}>
                      {done ? <Check size={19} strokeWidth={2.4} /> : u.locked ? <Lock size={16} /> : u.index + 1}
                    </span>
                    <div className={`${card} ${isCurrent ? "!border-[var(--accent)]" : ""}`}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="text-[16px] font-semibold leading-snug">第 {u.index + 1} 单元 · {u.name}</h3>
                          <p className="mt-0.5 text-[13px] text-[var(--dim)]">
                            已掌握 {u.mastered}/{u.total} · 已练 {u.practiced} · 到期 {u.due}{u.wrong > 0 ? ` · 错题 ${u.wrong}` : ""}
                          </p>
                        </div>
                        <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${done ? "bg-[var(--accent-soft)] text-[var(--accent)]" : u.locked ? "bg-[var(--fill-2)] text-[var(--dim)]" : "bg-[var(--warn-soft)] text-[var(--warn)]"}`}>{u.status}</span>
                      </div>
                      <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-[var(--border)]">
                        <div className="h-full bg-[var(--accent)] transition-all" style={{ width: `${u.completion}%` }} />
                      </div>
                      <div className="mt-3 flex gap-2">
                        <button aria-label={`练第 ${u.index + 1} 单元`} className={`${btn} flex-1 ${u.locked ? "bg-[var(--fill-2)]" : "bg-[var(--accent)] text-white"}`} disabled={!u.practicable}
                          onClick={() => startUnit(u)}>
                          {done ? "再练一遍" : u.locked ? (u.due > 0 || u.wrong > 0 ? `先练到期词（${u.due + u.wrong}）` : "未解锁") : "开始练这一单元"}
                        </button>
                        <button aria-label={`${expanded === u.index ? "收起" : "展开"}第 ${u.index + 1} 单元词表`} className={`${btn} bg-[var(--fill-2)] px-4`} onClick={() => setExpanded(expanded === u.index ? null : u.index)}>
                          {expanded === u.index ? "收起" : "词表"}
                        </button>
                      </div>
                      {expanded === u.index && (
                        <ul className="mt-3 divide-y divide-[var(--border)]">
                          {u.words.map((w) => (
                            <li key={w.id} className="flex items-center gap-2 py-2">
                              <span className={`h-2 w-2 shrink-0 rounded-full ${w.mastered ? "bg-[var(--accent)]" : w.wrongCount > 0 ? "bg-[var(--danger)]" : w.due ? "bg-[var(--warn)]" : "bg-[var(--border)]"}`} />
                              <span className="font-serif text-[16px] font-semibold">{w.word}</span>
                              <span className="text-[13px] text-[var(--dim)]">{w.phonetic} {w.pos}</span>
                              <span className="min-w-0 flex-1 truncate text-right text-[13px] text-[var(--dim)]">{w.meaning}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
          <p className="px-1 text-xs leading-relaxed text-[var(--dim)]">{d.criteria}</p>
          <button aria-label="刷新路径进度" className="w-full py-2 text-sm text-[var(--dim)]" onClick={() => { void q.refetch(); invalidate(); notify("路径进度已刷新"); }}>刷新进度</button>
        </>
      )}
    </div>
  );
}

// ---- 句子听写精听：只听音频写整句，逐词判分 ----
type DictResult = ApiResponse<typeof api, "submitDictation">;
// ---- 语境辨析：多义辨析（词在句中是哪个意思）+ 搭配辨析（跟谁搭配才成立）----
// 答前只给题面：多义题目标词可见（音标+发音，词性答后才给以免泄义），搭配题只给挖空句；
// 中文翻译、整句朗读、讲解、其他义项、联想记忆答后解锁。一局存服务器，中断回来接着答。
type CtxQuestion = ApiResponse<typeof api, "startContext">["question"];
type CtxResult = ApiResponse<typeof api, "answerContext">;
const CTX_MODE_LABEL: Record<string, string> = { mixed: "混合", sense: "多义辨析", collocation: "搭配辨析" };
function CtxSentence({ sentence, targetForm }: { sentence: string; targetForm: string }) {
  const idx = targetForm ? sentence.toLowerCase().indexOf(targetForm.toLowerCase()) : -1;
  if (idx < 0) {
    const parts = sentence.split("______");
    return (
      <p className="text-[19px] leading-relaxed">
        {parts.map((part, i) => (
          <span key={i}>{part}{i < parts.length - 1 && (
            <span className="mx-1 inline-block min-w-[72px] border-b-2 border-[var(--accent)] text-center align-baseline text-[var(--accent)]">？</span>
          )}</span>
        ))}
      </p>
    );
  }
  return (
    <p className="text-[19px] leading-relaxed">
      {sentence.slice(0, idx)}
      <mark className="font-semibold">{sentence.slice(idx, idx + targetForm.length)}</mark>
      {sentence.slice(idx + targetForm.length)}
    </p>
  );
}
function ContextPage({ words, speak, notify, invalidate }: { words: Word[]; speak: SpeakFn; notify: (m: string) => void; invalidate: () => void }) {
  const [mode, setMode] = useState<"mixed" | "sense" | "collocation">("mixed");
  const [count, setCount] = useState(10);
  const [runId, setRunId] = useState(0);
  const [question, setQuestion] = useState<CtxQuestion | null>(null);
  const [result, setResult] = useState<CtxResult | null>(null);
  const home = useQuery({ queryKey: ["context-home"], queryFn: () => api.getContextHome({}) });
  const refreshHome = () => { void home.refetch(); invalidate(); };
  const preparingRef = useRef(false);
  const prepare = async (id: number) => {
    if (!id || preparingRef.current) return null;
    preparingRef.current = true;
    try { return await api.prepareContext({ runId: id }); }
    catch { return null; }
    finally { preparingRef.current = false; }
  };
  const start = useMutation({
    mutationFn: () => api.startContext({ mode, count }),
    onSuccess: (r) => { setRunId(r.runId); setQuestion(r.question); setResult(null); refreshHome(); void prepare(r.runId); },
    onError: (e) => notify(e instanceof Error ? e.message : "出题失败，请重试"),
  });
  const answer = useMutation({
    mutationFn: (chosenIndex: number) => api.answerContext({ runId, questionIndex: question?.index ?? 0, chosenIndex, today: todayStr() }),
    onSuccess: (r) => { setResult(r); refreshHome(); if (!r.finished) void prepare(runId); },
    onError: (e) => notify(e instanceof Error ? e.message : "判分失败，请重试"),
  });
  const finish = useMutation({
    mutationFn: () => api.finishContext({ runId }),
    onSuccess: () => { setRunId(0); setQuestion(null); setResult(null); refreshHome(); notify("这一局已存档，已答的都记下了"); },
    onError: () => notify("结束失败，请重试"),
  });
  const [preparing, setPreparing] = useState(false);
  const fetchNext = async (id: number) => {
    setPreparing(true);
    try {
      for (let i = 0; i < 4; i++) {
        const r = await prepare(id);
        if (r?.question) { setQuestion(r.question); setResult(null); return; }
        if (r?.finished) {
          setResult(null); setQuestion(null); setRunId(0); refreshHome();
          notify("这一局已结束，成绩已存档");
          return;
        }
      }
      notify("下一题还在出，请再点一次下一题");
    } finally { setPreparing(false); }
  };
  const resume = () => {
    const r = home.data?.resume;
    if (!r) return;
    setRunId(r.runId); setResult(null);
    if (r.question) { setQuestion(r.question); void prepare(r.runId); }
    else void fetchNext(r.runId);
  };
  const next = () => {
    if (!result) return;
    if (result.next) { setQuestion(result.next); setResult(null); void prepare(runId); }
    else if (!result.finished) { void fetchNext(runId); }
    else { setQuestion(null); }
    window.scrollTo({ top: 0 });
  };
  const stats = home.data?.stats;
  const inRun = !!question || !!result?.finished || (runId > 0 && preparing);
  return (
    <div className="space-y-4">
      <PageTitle title="语境辨析" subtitle="同一个词在句中到底是哪个意思、跟谁搭配才成立，逐句分辨。" />
      {!inRun && (
        <>
          {home.data?.resume && (
            <section className={`${card} !bg-[var(--accent-soft)]`} aria-label="继续上一局">
              <h2 className="font-semibold">上一局还没答完</h2>
              <p className="mt-1 text-sm text-[var(--dim)]">
                {CTX_MODE_LABEL[home.data.resume.mode] ?? "混合"} · 已答 {home.data.resume.answered}/{home.data.resume.total} 题 · 对 {home.data.resume.correct} 题
              </p>
              <button aria-label="接着答语境辨析" className={`${btn} mt-3 w-full bg-[var(--accent)] py-3.5 text-white`} onClick={resume}>接着答</button>
            </section>
          )}
          <section className={card}>
            <h2 className="font-semibold">题型</h2>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {([["mixed", "混合", "两种题型交替"], ["sense", "多义辨析", "句中是哪个意思"], ["collocation", "搭配辨析", "选唯一成立的搭配"]] as const).map(([v, l, desc]) => (
                <button key={v} aria-label={`语境辨析题型${l}`} onClick={() => setMode(v)}
                  className={`${btn} px-2 ${mode === v ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]" : "bg-[var(--fill-2)]"}`}>
                  {l}<span className="block text-xs font-normal text-[var(--dim)]">{desc}</span>
                </button>
              ))}
            </div>
            <h2 className="mt-4 font-semibold">每局题数</h2>
            <div className="mt-2 flex gap-2">
              {[5, 10, 15].map((n) => (
                <button key={n} aria-label={`语境辨析 ${n} 题`} onClick={() => setCount(n)}
                  className={`${btn} flex-1 ${count === n ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]" : "bg-[var(--fill-2)]"}`}>{n} 题</button>
              ))}
            </div>
            <p className="mt-3 text-[13px] leading-relaxed text-[var(--dim)]">
              优先抽到期词、错词、难词与多义词。答前不给中文翻译与整句朗读，答后解锁中英对照、讲解与其他义项；答错进错题本提前复习。
            </p>
            <button aria-label="开始语境辨析" className={`${btn} mt-3 w-full bg-[var(--accent)] py-4 text-lg text-white`}
              disabled={start.isPending} onClick={() => start.mutate()}>
              {start.isPending ? "正在出题…" : home.data?.resume ? "开新的一局（上一局按已答存档）" : "开始辨析"}
            </button>
          </section>
          {stats && stats.answered > 0 && (
            <section className={card} aria-label="语境辨析成绩">
              <div className="flex items-baseline justify-between">
                <h2 className="font-semibold">我的成绩</h2>
                <span className="text-sm text-[var(--dim)]">共 {stats.totalRuns} 局</span>
              </div>
              <div className="mt-3 grid grid-cols-3 divide-x divide-[var(--border)] text-center">
                {([
                  ["总正确率", `${stats.rate}%`, `${stats.correct}/${stats.answered} 题`],
                  ["多义辨析", stats.senseRate < 0 ? "—" : `${stats.senseRate}%`, `${stats.senseCorrect}/${stats.senseAnswered} 题`],
                  ["搭配辨析", stats.collocationRate < 0 ? "—" : `${stats.collocationRate}%`, `${stats.collocationCorrect}/${stats.collocationAnswered} 题`],
                ] as [string, string, string][]).map(([label, value, sub]) => (
                  <div key={label} className="px-1">
                    <div className="text-[24px] font-semibold leading-none tabular-nums">{value}</div>
                    <div className="mt-1.5 text-[12px] text-[var(--dim)]">{label} · {sub}</div>
                  </div>
                ))}
              </div>
              {stats.history.length > 0 && (
                <ul className="mt-3 divide-y divide-[var(--border)]">
                  {stats.history.map((h) => (
                    <li key={h.id} className="flex items-center gap-2 py-2.5 text-sm">
                      <span className="w-20 shrink-0 font-medium">{CTX_MODE_LABEL[h.mode] ?? h.mode}</span>
                      <span className="min-w-0 flex-1 text-[var(--dim)]">答 {h.answered}/{h.total} 题 · 对 {h.correct} 题</span>
                      <span className="shrink-0 font-semibold tabular-nums">{h.rate < 0 ? "—" : `${h.rate}%`}</span>
                      <span className="shrink-0 text-xs text-[var(--dim)]">{new Date(h.createdAt).toLocaleDateString("zh-CN", { month: "numeric", day: "numeric" })}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}
      {preparing && !question && !result && (
        <section className={card} aria-label="语境辨析出题中">
          <p className="py-10 text-center text-[var(--dim)]">正在出题…</p>
        </section>
      )}
      {question && !result && (
        <section className={card} aria-label="语境辨析题目">
          <div className="flex items-center justify-between text-sm text-[var(--dim)]">
            <span className="font-semibold text-[var(--accent)]">{question.kind === "sense" ? "多义辨析" : "搭配辨析"}</span>
            <span>第 {question.index + 1} / {question.total} 题</span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--border)]">
            <div className="h-full bg-[var(--accent)] transition-all" style={{ width: `${(question.index / question.total) * 100}%` }} />
          </div>
          <div key={`${runId}-${question.index}`} className="question-in">
            {question.kind === "sense" ? (
              <>
                <div className="mt-4 flex items-center gap-2.5">
                  <span className="font-serif text-[28px] font-semibold leading-none">{question.word}</span>
                  {question.phonetic && <span className="text-[15px] text-[var(--dim)]">{question.phonetic}</span>}
                  <button aria-label={`播放 ${question.word} 发音`} className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]"
                    onClick={() => speak(question.word)}><Volume2 size={17} /></button>
                </div>
                <div className="mt-3 rounded-2xl bg-[var(--fill-2)] p-4">
                  <CtxSentence sentence={question.sentence} targetForm={question.targetForm} />
                </div>
                <p className="mt-3 text-[15px] font-medium">「{question.word}」在这句里是什么意思？</p>
              </>
            ) : (
              <>
                <div className="mt-4 rounded-2xl bg-[var(--fill-2)] p-4">
                  <CtxSentence sentence={question.sentence} targetForm="" />
                </div>
                <p className="mt-3 text-[15px] font-medium">选出能填入空里的搭配（只有一个成立）</p>
              </>
            )}
            <div className="mt-3 grid gap-2">
              {question.options.map((o, i) => (
                <button key={i} aria-label={`选项 ${"ABCD"[i]} ${o}`} disabled={answer.isPending}
                  onClick={() => answer.mutate(i)}
                  className={`${btn} flex items-center gap-3 text-left font-normal ${question.kind === "collocation" ? "font-serif text-[17px]" : "text-[16px]"} bg-[var(--fill-2)]`}>
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] text-[13px] font-semibold text-[var(--dim)]">{"ABCD"[i]}</span>
                  <span className="min-w-0 flex-1">{o}</span>
                </button>
              ))}
            </div>
            <p className="mt-3 flex items-center gap-1.5 text-[13px] text-[var(--dim)]">
              <Lock size={13} />中文翻译、整句朗读与讲解答后解锁
            </p>
          </div>
          <button aria-label="结束这一局语境辨析" className="mt-2 w-full py-2 text-sm text-[var(--dim)]"
            disabled={finish.isPending} onClick={() => finish.mutate()}>结束这一局（已答的会存档）</button>
        </section>
      )}
      {result && (
        <section className={card} aria-label="语境辨析讲解">
          <div className="flex items-center justify-between text-sm text-[var(--dim)]">
            <span className="font-semibold text-[var(--accent)]">{result.kind === "sense" ? "多义辨析" : "搭配辨析"}</span>
            <span>已答 {result.answered} / {result.total} 题 · 对 {result.correctCount} 题</span>
          </div>
          <p className={`mt-3 text-[20px] font-semibold ${result.correct ? "text-[var(--accent)]" : "text-[var(--danger)]"}`}>
            {result.correct ? "答对了" : "答错了"}
            <span className="ml-2 text-[15px] font-normal text-[var(--dim)]">
              {result.correct
                ? result.mastered ? "这个词已掌握" : `连对 ${result.streak} 次 · ${result.nextDueDays} 天后复习`
                : "已进错题本，提前复习"}
            </span>
          </p>
          <div className="mt-3 grid gap-2">
            {result.options.map((o, i) => (
              <div key={i} className={`flex items-center gap-3 rounded-[14px] px-4 py-3 ${result.kind === "collocation" ? "font-serif text-[17px]" : "text-[16px]"} ${
                i === result.correctIndex ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]"
                : i === result.chosenIndex ? "bg-[var(--danger-soft)] font-medium text-[var(--danger)]" : "bg-[var(--fill-2)] text-[var(--dim)]"}`}>
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] text-[13px] font-semibold">{"ABCD"[i]}</span>
                <span className="min-w-0 flex-1">{o}</span>
                {i === result.correctIndex && <Check size={17} className="shrink-0" />}
              </div>
            ))}
          </div>
          <div className="mt-4 rounded-2xl bg-[var(--fill-2)] p-4">
            <CtxSentence sentence={result.sentence} targetForm={result.targetForm} />
            <button aria-label="播放整句" className="mt-2 flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-3.5 py-1.5 text-[14px] font-semibold text-[var(--accent)]"
              onClick={() => speak(result.sentence)}><Volume2 size={16} />整句朗读</button>
            <p className="mt-1.5 text-[15px] leading-relaxed text-[var(--dim)]">{result.sentenceCn}</p>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="font-serif text-[22px] font-semibold">{result.word}</span>
            <span className="text-sm text-[var(--dim)]">{result.phonetic} {result.pos}</span>
            <button aria-label={`播放 ${result.word} 发音`} className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]"
              onClick={() => speak(result.word)}><Volume2 size={17} /></button>
            <span className="min-w-0 flex-1 text-right text-[15px]">{result.meaning}</span>
          </div>
          <p className="mt-3 text-[15px] leading-relaxed">{result.explain}</p>
          {(() => { const tw = words.find((x) => x.word.toLowerCase() === result.word.toLowerCase()); return tw ? <TeachPanel w={tw} why={result.correct ? "你答对了，这个词在句中的意思/搭配判断正确。下面把这个词本身的拼写、意思和记忆方法再巩固一遍。" : `这题没答对。先看上面的讲解为什么这个意思/搭配才成立，再把下面 ${result.word} 的拼写和记忆方法记牢。`} /> : null; })()}
          {result.senses.length > 0 && (
            <div className="mt-4">
              <h3 className="px-1">这个词的其他意思</h3>
              <ul className="mt-1 divide-y divide-[var(--border)]">
                {result.senses.map((s, i) => (
                  <li key={i} className="flex items-baseline gap-2.5 py-2 text-[15px]">
                    <span className="w-14 shrink-0 text-[13px] text-[var(--dim)]">{s.pos}</span>
                    <span className="min-w-0 flex-1">{s.meaning}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {result.contrasts.length > 0 && (
            <div className="mt-4">
              <h3 className="px-1">易混搭配对比</h3>
              <ul className="mt-1 divide-y divide-[var(--border)]">
                {result.contrasts.map((c, i) => (
                  <li key={i} className="py-2.5">
                    <p className="text-[15px]"><span className="font-serif font-semibold">{c.phrase}</span>
                      <span className="ml-2">{c.meaning}</span></p>
                    <p className="mt-0.5 text-[13px] leading-relaxed text-[var(--dim)]">{c.note}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {result.hookStory && (
            <p className="mt-4 rounded-2xl bg-[var(--accent-soft)] p-4 text-[15px] leading-relaxed">
              <span className="font-semibold">联想记忆</span>
              {result.hookSound ? ` · 谐音「${result.hookSound}」` : ""}：{result.hookStory}
            </p>
          )}
          {result.finished && result.summary ? (
            <div className="mt-5 text-center">
              <div className="text-[40px] font-semibold leading-none tabular-nums">{result.summary.rate}<span className="text-lg text-[var(--dim)]">%</span></div>
              <p className="mt-2 text-sm text-[var(--dim)]">
                本局对 {result.summary.correct}/{result.summary.answered} 题
                {result.summary.senseTotal > 0 && ` · 多义 ${result.summary.senseCorrect}/${result.summary.senseTotal}`}
                {result.summary.collocationTotal > 0 && ` · 搭配 ${result.summary.collocationCorrect}/${result.summary.collocationTotal}`}
              </p>
              <button aria-label="再来一局语境辨析" className={`${btn} mt-4 w-full bg-[var(--accent)] py-4 text-lg text-white`}
                disabled={start.isPending} onClick={() => { setResult(null); start.mutate(); }}>
                {start.isPending ? "正在出题…" : "再来一局"}
              </button>
              <button aria-label="回语境辨析首页" className="mt-1 w-full py-2 text-sm text-[var(--dim)]"
                onClick={() => { setResult(null); setQuestion(null); setRunId(0); refreshHome(); }}>看成绩与历史</button>
            </div>
          ) : (
            <button aria-label="下一题语境辨析" className={`${btn} mt-5 w-full bg-[var(--accent)] py-4 text-lg text-white`} disabled={preparing} onClick={next}>{preparing ? "正在出下一题…" : "下一题"}</button>
          )}
        </section>
      )}
    </div>
  );
}

function DictationPage({ speak, notify, invalidate }: { speak: SpeakFn; notify: (m: string) => void; invalidate: () => void }) {
  const [difficulty, setDifficulty] = useState<"auto" | "easy" | "normal" | "hard">("auto");
  const [run, setRun] = useState<ApiResponse<typeof api, "startDictation"> | null>(null);
  const [answer, setAnswer] = useState("");
  const [result, setResult] = useState<DictResult | null>(null);
  const [playing, setPlaying] = useState("");
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const history = useQuery({ queryKey: ["dictation-history"], queryFn: () => api.dictationHistory({ limit: 10 }) });
  const play = (url: string, label: string) => {
    if (audioRef.current) audioRef.current.pause();
    const a = new Audio(url); audioRef.current = a;
    setPlaying(label);
    a.onended = () => setPlaying("");
    a.onerror = () => { setPlaying(""); notify("音频播放失败，再点一次重试"); };
    void a.play().catch(() => { setPlaying(""); notify("播放被拦截，再点一次"); });
  };
  const start = useMutation({
    mutationFn: () => api.startDictation({ difficulty, accent: voicePref.accent, today: todayStr() }),
    onSuccess: (r) => {
      setRun(r); setAnswer(""); setResult(null);
      if (r.relaxed) notify("这个难度暂时没有合适的句子，先给你一句相近的");
      play(r.audioUrl, "normal");
    },
    onError: (e) => notify(e instanceof Error ? e.message : "出题失败，请重试"),
  });
  const submit = useMutation({
    mutationFn: () => api.submitDictation({ runId: run?.runId ?? 0, answer, today: todayStr() }),
    onSuccess: (r) => { setResult(r); invalidate(); void history.refetch(); },
    onError: (e) => notify(e instanceof Error ? e.message : "判分失败，请重试"),
  });
  const cellStyle: Record<string, string> = {
    ok: "bg-[var(--accent-soft)] text-[var(--accent)]",
    wrong: "bg-[var(--danger-soft)] text-[var(--danger)]",
    case: "bg-[var(--warn-soft)] text-[var(--warn)]",
    missing: "border border-dashed border-[var(--warn)] text-[var(--warn)]",
    extra: "bg-[var(--fill-2)] text-[var(--dim)] line-through",
  };
  const cellLabel: Record<string, string> = { ok: "对", wrong: "错", case: "大小写", missing: "漏听", extra: "多写" };
  return (
    <div className="space-y-4">
      <PageTitle title="句子听写" subtitle="听整句，写整句。逐词判分，大小写单独标出，标点不计分。" />
      <section className={card}>
        <h2 className="font-semibold">难度（按句长）</h2>
        <div className="mt-2 grid grid-cols-4 gap-2">
          {([["auto", "自动"], ["easy", "简单"], ["normal", "适中"], ["hard", "挑战"]] as const).map(([v, l]) => (
            <button key={v} aria-label={`听写难度${l}`} onClick={() => setDifficulty(v)}
              className={`${btn} px-2 ${difficulty === v ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]" : "bg-[var(--fill-2)]"}`}>{l}</button>
          ))}
        </div>
        <p className="mt-2 text-[13px] text-[var(--dim)]">优先选含到期词与错词的句子。简单 ≤8 词，适中 9–14 词，挑战 15 词以上。月份、星期、I、句首的大小写都计分。</p>
        {!run && (
          <button aria-label="开始听写" className={`${btn} mt-3 w-full bg-[var(--accent)] py-4 text-lg text-white`} disabled={start.isPending} onClick={() => start.mutate()}>
            {start.isPending ? "正在出题…" : "开始听写"}
          </button>
        )}
        {run && !result && (
          <div className="mt-4">
            <div className="flex items-center justify-center gap-3">
              <button aria-label="播放听写音频" className="flex h-[72px] w-[72px] items-center justify-center rounded-full bg-[var(--accent)] text-white" onClick={() => play(run.audioUrl, "normal")}>
                <Play size={28} fill="currentColor" />
              </button>
              <div className="flex flex-col gap-2">
                <button aria-label="重播听写音频" className={`${btn} bg-[var(--fill-2)] px-4 py-2 text-sm`} onClick={() => play(run.audioUrl, "normal")}>
                  <RotateCcw size={15} className="mr-1 inline-block align-[-2px]" />重播
                </button>
                <button aria-label="慢速播放听写音频" className={`${btn} px-4 py-2 text-sm ${playing === "slow" ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]" : "bg-[var(--fill-2)]"}`} onClick={() => play(run.slowAudioUrl, "slow")}>慢速播</button>
              </div>
            </div>
            <p className="mt-2 text-center text-sm text-[var(--dim)]">这一句共 {run.wordCount} 个词{playing ? " · 播放中…" : ""}，可以反复听。</p>
            <textarea {...FIELDS.submitDictation.answer} aria-label="听写输入" value={answer} onChange={(e) => setAnswer(e.target.value)} rows={3}
              placeholder="把听到的整句英文写在这里，注意大小写…"
              autoCapitalize="none" autoCorrect="off" spellCheck={false}
              className="mt-3 w-full rounded-2xl border border-[var(--border)] bg-[var(--fill-2)] p-3 text-[17px] leading-relaxed outline-none focus:border-[var(--accent)]" />
            <button aria-label="提交听写判分" className={`${btn} mt-3 w-full bg-[var(--accent)] py-4 text-lg text-white`} disabled={submit.isPending || !answer.trim()} onClick={() => submit.mutate()}>
              {submit.isPending ? "判分中…" : "提交判分"}
            </button>
            <button aria-label="换一句听写" className="mt-1 w-full py-2 text-sm text-[var(--dim)]" disabled={start.isPending} onClick={() => start.mutate()}>换一句</button>
          </div>
        )}
        {result && (
          <div className="mt-4">
            <div className="text-center">
              <div className="text-[44px] font-semibold leading-none tabular-nums">{result.accuracy}<span className="text-lg text-[var(--dim)]">%</span></div>
              <p className="mt-1.5 text-sm text-[var(--dim)]">
                听对 {result.correctWords}/{result.totalWords} 词
                {result.caseErrors > 0 ? ` · 大小写错 ${result.caseErrors} 处` : ""}
                {result.extraWords > 0 ? ` · 多写 ${result.extraWords} 词` : ""}
                {result.isBest ? " · 新的个人最佳" : result.personalBest >= 0 ? ` · 个人最佳 ${result.personalBest}%` : ""}
              </p>
            </div>
            <div className="mt-4 flex flex-wrap gap-1.5" aria-label="逐词判分">
              {result.cells.map((c, i) => (
                <span key={i} className={`rounded-lg px-2 py-1 text-[15px] font-medium ${cellStyle[c.status] ?? cellStyle.extra}`}>
                  {c.status === "extra" ? c.got : c.expected}
                  {c.status === "wrong" && c.got ? <span className="ml-1 text-xs line-through opacity-70">{c.got}</span> : null}
                  {c.status !== "ok" && <span className="ml-1 text-[11px]">{cellLabel[c.status]}</span>}
                </span>
              ))}
            </div>
            {result.cells.some((c) => c.status === "case") && (
              <ul className="mt-3 space-y-1 text-sm text-[var(--warn)]">
                {result.cells.filter((c) => c.status === "case").map((c, i) => (
                  <li key={i}>「{c.got}」应写「{c.expected}」：{c.note}（大小写错也算错）</li>
                ))}
              </ul>
            )}
            <div className="mt-4 rounded-2xl bg-[var(--fill-2)] p-4">
              <p className="text-[17px] leading-relaxed">{result.en}
                <button aria-label="播放听写原文" className="ml-1 px-1" onClick={() => speak(result.en)}><Volume2 size={16} className="inline-block align-[-2px]" /></button>
              </p>
              <p className="mt-1 text-sm text-[var(--dim)]">{result.cn}</p>
              <p className="mt-2 text-sm text-[var(--dim)]">你写的：{result.answer}</p>
            </div>
            {result.targets.length > 0 && (
              <div className="mt-4">
                <h3 className="px-1">句中词</h3>
                <ul className="mt-1 divide-y divide-[var(--border)]">
                  {result.targets.map((t) => (
                    <li key={t.wordId} className="py-2.5">
                      <div className="flex items-center gap-2">
                        <span className={`h-2 w-2 shrink-0 rounded-full ${t.status === "ok" ? "bg-[var(--accent)]" : t.status === "case" ? "bg-[var(--warn)]" : "bg-[var(--danger)]"}`} />
                        <span className="font-serif text-[17px] font-semibold">{t.word}</span>
                        <span className="text-[13px] text-[var(--dim)]">{t.phonetic} {t.pos}</span>
                        <span className="min-w-0 flex-1 truncate text-right text-sm">{t.meaning}</span>
                        <button aria-label={`播放 ${t.word} 发音`} className="shrink-0 rounded-full bg-[var(--accent-soft)] px-2.5 py-1.5 text-[var(--accent)]" onClick={() => speak(t.word)}><Volume2 size={15} /></button>
                      </div>
                      {t.status !== "ok" && <p className="mt-0.5 pl-4 text-xs text-[var(--dim)]">{t.status === "case" ? "大小写写错，已进错题本提前复习" : "没听对，已进错题本提前复习"}</p>}
                      {t.hookStory && <p className="mt-1 pl-4 text-sm leading-relaxed text-[var(--dim)]">联想记忆：{t.hookStory}</p>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <button aria-label="再听一句" className={`${btn} mt-4 w-full bg-[var(--accent)] py-4 text-lg text-white`} disabled={start.isPending} onClick={() => start.mutate()}>
              {start.isPending ? "正在出题…" : "再听一句"}
            </button>
          </div>
        )}
      </section>
      {history.data && history.data.count > 0 && (
        <section className={card} aria-label="听写历史">
          <div className="flex items-baseline justify-between">
            <h2 className="font-semibold">听写记录</h2>
            <span className="text-sm text-[var(--dim)]">共 {history.data.count} 次 · 平均 {history.data.avgAccuracy}% · 最佳 {history.data.best}%</span>
          </div>
          <ul className="mt-2 divide-y divide-[var(--border)]">
            {history.data.runs.map((r) => (
              <li key={r.id} className="py-2.5">
                <div className="flex items-center gap-2">
                  <span className="w-14 shrink-0 text-[17px] font-semibold tabular-nums">{r.accuracy}%</span>
                  <span className="min-w-0 flex-1 truncate text-[15px]">{r.en}</span>
                  <span className="shrink-0 text-xs text-[var(--dim)]">{new Date(r.createdAt).toLocaleDateString("zh-CN", { month: "numeric", day: "numeric" })}</span>
                </div>
                <p className="mt-0.5 pl-14 text-[13px] text-[var(--dim)]">听对 {r.correctWords}/{r.totalWords} 词{r.caseErrors > 0 ? ` · 大小写错 ${r.caseErrors} 处` : ""} · {r.cn}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function ReminderCard({ reminder, due, go, onRescue, notify, invalidate }: {
  reminder: State["reminder"]; due: number; go: (t: Tab, focus?: "camp"| "examples") => void;
  onRescue: (ids: number[]) => void; notify: (m: string) => void; invalidate: () => void;
}) {
  const [time, setTime] = useState(reminder.time);
  const [enabled, setEnabled] = useState(reminder.enabled);
  useEffect(() => { setTime(reminder.time); setEnabled(reminder.enabled); }, [reminder.time, reminder.enabled]);
  const now = new Date();
  const nowHHMM = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const pastTime = nowHHMM >= reminder.time;
  const triggered = (reminder.enabled && pastTime && due > 0) || reminder.rescueCount > 0;
  const estMinutes = Math.max(1, Math.ceil(due * 0.5)); // 约30秒/词估算
  const save = useMutation({
    mutationFn: () => api.setReminder({ time, enabled }),
    onSuccess: (r) => { notify(r.enabled ? `复习提醒已设为每天 ${r.time}`: "复习提醒已关闭"); invalidate(); },
    onError: (e) => notify(e instanceof Error ? e.message : "保存提醒失败"),
  });
  const startRescue = useMutation({
    mutationFn: () => api.getRescueQueue({ limit: 0, today: todayStr() }),
    onSuccess: (r) => { if (r.queue.length) { onRescue(r.queue.map((x) => x.wordId)); notify(`优先队列 ${r.queue.length} 词，混合题型开始`); } else notify("没有待复习"); },
    onError: () => notify("优先队列加载失败，再试一次"),
  });
  return (
    <section className={`${card} ${triggered ? "!border-transparent !bg-[var(--accent-soft)]" : ""}`} aria-label="复习提醒">
      {triggered ? (
        <>
          <h2 className="font-serif text-[22px] font-semibold">该复习了</h2>
          <p className="mt-1 text-sm">
            今日待复习 <b className="font-serif text-xl">{due}</b> 词
            {reminder.rescueCount > 0 && <> · 其中优先 {reminder.rescueCount} 词，先复习这些</>}
            · 约 {estMinutes} 分钟
          </p>
          <p className="mt-1 text-xs text-[var(--dim)]">
            {reminder.enabled && pastTime ? `已过你设的提醒时间 ${reminder.time}。`: ""}
            明日到期预告：{reminder.tomorrowDue} 词。
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button className={`${btn} bg-[var(--accent)] py-3.5 text-white`} disabled={startRescue.isPending} onClick={() => startRescue.mutate()}>
              {startRescue.isPending ? "排队中…": "开始优先复习"}
            </button>
            <button className={`${btn} glass-strong py-3.5 text-[var(--accent)]`} onClick={() => go("speed")}>快速复习</button>
          </div>
        </>
      ) : (
        <h2 className="text-[17px] font-semibold">复习提醒</h2>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold">每日提醒时间</span>
        <input aria-label="每日提醒时间"type="time"value={time} onChange={(e) => setTime(e.target.value)}
          className="rounded-xl border border-[var(--border)] bg-[var(--fill-2)] px-3 py-2"/>
        <button aria-label="开关复习提醒"onClick={() => setEnabled(!enabled)}
          className={`rounded-full px-3 py-1.5 font-semibold ${enabled ? "bg-[var(--accent)] text-white": "border border-[var(--border)] text-[var(--dim)]"}`}>
          {enabled ? "开": "关"}
        </button>
        <button aria-label="保存提醒设置"className={`${btn} bg-[var(--accent)] px-3 py-2 text-white`} disabled={save.isPending || !/^\d{2}:\d{2}$/.test(time)} onClick={() => save.mutate()}>
          {save.isPending ? "保存中…": "保存"}
        </button>
      </div>
      <p className="mt-2 text-xs text-[var(--dim)]">
        明日到期 {reminder.tomorrowDue} 词 · 今日待复习 {due} 词。打开本页时提醒。
      </p>
    </section>
  );
}

// ---- 难词突破（「难词突破」+ ：先诊断、做对比、再针对错因小练）----
const HARD_KIND_LABEL: Record<string, string> = {
  discriminate: "辨析选择", meaning: "看义选择", spelling: "拼写", listen: "听辨", cloze: "例句挖空",
};
function HardPage({ words, speak, notify, invalidate }: { words: Word[]; speak: SpeakFn; notify: (m: string) => void; invalidate: () => void }) {
  type HardData = ApiResponse<typeof api, "getHardWords">;
  type HardQ = ApiResponse<typeof api, "startHardPractice">["questions"][number];
  type HardR = ApiResponse<typeof api, "answerHard">;
  const q = useQuery({ queryKey: ["hardWords"], queryFn: () => api.getHardWords({}) });
  const d: HardData | undefined = q.data;
  const [practice, setPractice] = useState<{ wordId: number; word: string; questions: HardQ[]; idx: number } | null>(null);
  const [feedback, setFeedback] = useState<HardR | null>(null);
  const [typed, setTyped] = useState("");
  const [sessionDone, setSessionDone] = useState<HardR | null>(null);
  const diagStarted = useRef(false);
  const diagnose = useMutation({
    mutationFn: (args: { wordIds: number[]; force: boolean }) => api.diagnoseHardWords(args),
    onSuccess: (r) => { if (r.diagnosed) notify(`已诊断 ${r.diagnosed} 个难词的错因`); void q.refetch(); },
    onError: (e) => notify(e instanceof Error ? `诊断失败：${e.message}`: "诊断失败，可再点一次"),
  });
  // 打开页面发现未诊断难词，后台自动诊断（与补词性/拆词根同一套路）
  useEffect(() => {
    if (!d || diagStarted.current) return;
    const undiagnosed = d.hard.filter((h) => !h.diagnosed).map((h) => h.wordId);
    if (!undiagnosed.length) return;
    diagStarted.current = true;
    notify(`发现 ${undiagnosed.length} 个难词还没诊断，正在分析错因…`);
    diagnose.mutate({ wordIds: undiagnosed.slice(0, 12), force: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d]);
  const addHard = useMutation({
    mutationFn: (wordId: number) => api.addHardWord({ wordId }),
    onSuccess: () => { notify("已加入难词突破，随后自动诊断错因"); diagStarted.current = false; void q.refetch(); },
    onError: () => notify("加入失败，再试一次"),
  });
  const removeHard = useMutation({
    mutationFn: (wordId: number) => api.removeHardWord({ wordId }),
    onSuccess: () => { notify("已移出清单清单（再反复答错会重新上榜）"); void q.refetch(); },
    onError: () => notify("移出失败，再试一次"),
  });
  const start = useMutation({
    mutationFn: (h: { wordId: number; word: string }) => api.startHardPractice({ wordId: h.wordId, accent: voicePref.accent }).then((r) => ({ r, word: h.word })),
    onSuccess: ({ r, word }) => { setPractice({ wordId: r.wordId, word, questions: r.questions, idx: 0 }); setFeedback(null); setTyped(""); setSessionDone(null); window.scrollTo({ top: 0 }); },
    onError: (e) => notify(e instanceof Error ? e.message : "出题失败"),
  });
  const answer = useMutation({
    mutationFn: (chosen: string) => {
      const cur = practice?.questions[practice.idx];
      return api.answerHard({
        wordId: practice?.wordId ?? 0,
        kind: (cur?.kind ?? "discriminate") as "discriminate"| "meaning"| "spelling"| "listen"| "cloze",
        chosen, today: todayStr(),
      });
    },
    onSuccess: (r) => { setFeedback(r); invalidate(); },
    onError: (e) => notify(e instanceof Error ? `判分保存失败：${e.message}，可再答一次`: "判分失败，可再答一次"),
  });
  const curQ = practice?.questions[practice.idx];
  const playAudio = (url: string) => {
    if (!url) return;
    if (currentAudio) { const prev = currentAudio; currentAudio = null; prev.pause(); }
    const a = new Audio(url); currentAudio = a;
    a.playbackRate = voicePref.slow ? 0.72 : 1;
    a.play().catch(() => notify("发音播放被拦截，再点一次播放"));
  };
  // 听辨题自动播发音（题目本身）
  useEffect(() => {
    if (practice && curQ?.kind === "listen"&& !feedback) playAudio(curQ.audioUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [practice?.idx, practice?.wordId, feedback]);
  const nextQ = () => {
    if (!practice || !feedback) return;
    if (feedback.graduated || practice.idx + 1 >= practice.questions.length) {
      setSessionDone(feedback); setPractice(null); setFeedback(null); void q.refetch(); return;
    }
    setPractice({ ...practice, idx: practice.idx + 1 }); setFeedback(null); setTyped("");
  };

  if (sessionDone) return (
    <div className="space-y-4">
      <section className={`${card} text-center ${sessionDone.graduated ? "!bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": ""}`}>
        <p className="text-4xl">{sessionDone.graduated ? "": ""}</p>
        <h2 className="mt-2 text-xl font-semibold">{sessionDone.graduated ? `「${sessionDone.word}」毕业了！`: `本轮定向小练结束`}</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">
          {sessionDone.graduated
            ? "已移出难词清单，毕业记录在难词页可查；之后若又反复答错会重新上榜。": `当前连对 ${sessionDone.streak}/4 · 已通过题型 ${sessionDone.kindsDone.length}/3（${sessionDone.kindsDone.map((k) => HARD_KIND_LABEL[k] ?? k).join("、") || "暂无"}）。答错连对清零，继续练习。`}
        </p>
        <button className={`${btn} mt-4 w-full bg-[var(--accent)] py-3.5 text-white`} onClick={() => setSessionDone(null)}>返回难词清单</button>
      </section>
    </div>
  );

  if (practice && curQ) return (
    <div className="space-y-4">
      <div className="flex justify-between text-sm text-[var(--dim)]">
        <span> 难词突破 · 第 {practice.idx + 1}/{practice.questions.length} 题 · {HARD_KIND_LABEL[curQ.kind] ?? curQ.kind}</span>
        <button aria-label="结束定向小练"className="underline"onClick={() => { setPractice(null); setFeedback(null); void q.refetch(); }}>结束</button>
      </div>
      <section className={`${card} ${feedback ? (feedback.correct ? "!bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "!border-[var(--danger)]") : ""}`}>
        {!feedback ? (
          <>
            {curQ.kind === "listen"? (
              <div className="text-center">
                <button aria-label="播放发音听题"className="flex h-20 w-20 items-center justify-center rounded-full bg-[var(--accent)] text-white"onClick={() => playAudio(curQ.audioUrl)}><Volume2 size={16} className="inline-block align-[-2px]" /></button>
                <p className="mt-2 text-sm text-[var(--dim)]">{curQ.sub}（可反复播放；释义与例句答后解锁）</p>
              </div>
            ) : (
              <div className="text-center">
                <div className={`${curQ.kind === "cloze"? "text-xl leading-relaxed": "text-3xl font-semibold"}`}>{curQ.prompt}</div>
                <p className="mt-1 text-sm text-[var(--dim)]">{curQ.sub}{curQ.phonetic ? `· 音标 ${curQ.phonetic}`: ""}</p>
                {curQ.kind !== "meaning"&& <p className="mt-1 text-xs text-[var(--dim)]"> 发音与例句答后解锁</p>}
              </div>
            )}
            {curQ.kind === "spelling"? (
              <div className="mt-4 flex gap-2">
                <input {...FIELDS.answerHard.chosen} aria-label="难词拼写输入"value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="拼写…"autoCapitalize="none"autoCorrect="off"autoFocus
                  onKeyDown={(e) => e.key === "Enter"&& typed.trim() && !answer.isPending && answer.mutate(typed.trim())}
                  className="min-w-0 flex-1 rounded-2xl border border-[var(--border)] bg-[var(--fill-2)] px-4 py-3 text-lg outline-none focus:border-[var(--accent)]"/>
                <button className={`${btn} bg-[var(--accent)] text-white`} disabled={!typed.trim() || answer.isPending} onClick={() => answer.mutate(typed.trim())}>{answer.isPending ? "判分中…": "确定"}</button>
              </div>
            ) : (
              <div className="mt-4 grid gap-2">
                {curQ.options.map((o, i) => (
                  <button key={`${o}-${i}`} aria-label={`选项 ${o}`} disabled={answer.isPending} onClick={() => answer.mutate(o)}
                    className={`${btn} bg-[var(--fill-2)] text-left ${curQ.kind === "meaning"? "": "font-serif text-lg"}`}>
                    {String.fromCharCode(65 + i)}. {o}
                  </button>
                ))}
              </div>
            )}
          </>
        ) : (
          <div>
            <p className={`text-center text-xl font-semibold ${feedback.correct ? "text-[var(--accent)]": "text-[var(--danger)]"}`}>
              {feedback.correct ? "答对了": feedback.caseError ? "大小写不对：月份、星期、语言、国家、节日等专有名词首字母要大写": "答错了，已进错题本提前到期，连对清零"}
            </p>
            <p className="mt-3 text-center"><b className="font-serif text-2xl">{feedback.word}</b> {feedback.phonetic} {feedback.pos} · {feedback.meaning}
              <button aria-label={`播放 ${feedback.word} 发音`} className="ml-2 rounded-full bg-[var(--accent)] px-3 py-1 text-white"onClick={() => void speak(feedback.word)}><Volume2 size={16} className="inline-block align-[-2px]" /></button></p>
            {feedback.confuseWord && (
              <p className="mt-2 rounded-2xl bg-[var(--warn)]/10 p-3 text-sm">
                 易混对比：<b className="font-serif">{feedback.confuseWord}</b> {feedback.confusePos} {feedback.confuseMeaning}
                {feedback.confuseInBank ? "（在你的词库里）": "（不在你的词库里）"}
                <button aria-label={`播放 ${feedback.confuseWord} 发音`} className="ml-2 rounded-full bg-[var(--warn)] px-2.5 py-0.5 text-white"onClick={() => void speak(feedback.confuseWord)}><Volume2 size={16} className="inline-block align-[-2px]" /></button>
              </p>
            )}
            {feedback.note && <p className="mt-2 text-sm"> 辨析要点：{feedback.note}</p>}
            {feedback.tip && <p className="mt-1 text-sm"> 记忆窍门：{feedback.tip}</p>}
            {feedback.example && <p className="mt-2 text-sm"> <Highlighted text={feedback.example} targets={[feedback.word]} />
              <button aria-label="播放例句"className="ml-1 rounded-full bg-[var(--accent-soft)] px-2 py-1 text-[var(--accent)]" onClick={() => void speak(feedback.example)}><Volume2 size={16} className="inline-block align-[-2px]" /></button>
              <br /><span className="text-[var(--dim)]">{feedback.exampleCn}</span></p>}
            <p className="mt-2 text-center text-sm text-[var(--dim)]">
              {feedback.graduated ? "达到毕业标准！": `突破进度：连对 ${feedback.streak}/4 · 题型 ${feedback.kindsDone.length}/3`}
            </p>
            <button className={`${btn} mt-3 w-full bg-[var(--accent)] py-3.5 text-lg text-white`} onClick={nextQ}>
              {feedback.graduated || practice.idx + 1 >= practice.questions.length ? "看本轮结果": "下一题"}
            </button>
          </div>
        )}
      </section>
    </div>
  );

  return (
    <div className="space-y-4">
      <section className={card}>
        <h2 className="text-lg font-semibold"> 难词突破</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">
          反复忘的词，原样重刷没有用。先诊断错因（形近 / 义近 / 拼写 / 重音 / 搭配），
          给出易混淆对比词和辨析要点，再针对错因做辨析、拼写、听辨、挖空小练；连对达标才毕业移出清单。
        </p>
        <details className="mt-2 text-xs text-[var(--dim)]">
          <summary className="cursor-pointer py-1">难词判定与毕业标准</summary>
          <p className="mt-1">{d?.criteria ?? "加载中…"}</p>
        </details>
        {q.isPending && <p className="mt-2 text-sm text-[var(--dim)]">正在按练习记录筛选难词…</p>}
        {q.error && <p className="mt-2 text-sm text-[var(--danger)]">难词清单加载失败 <button aria-label="重试加载难词"className="rounded-full bg-[var(--accent-soft)] px-3 py-1 font-semibold text-[var(--accent)]" onClick={() => q.refetch()}>重试</button></p>}
        {d && d.hard.length === 0 && (
          <p className="mt-3 rounded-2xl bg-[var(--accent-soft)] p-3 text-sm">
             暂无难词：目前没有词达到上面的判定标准（练得还不够多，或没有反复答错的词）。
            下面「预备难词」是记得概率最低的已练词，想提前处理可手动加入；继续正常练习，反复答错的词会自动上榜。
          </p>
        )}
        {d && d.hard.length > 0 && (
          <p className="mt-2 text-sm">突破中 <b className="text-xl text-[var(--danger)]">{d.hard.length}</b> 个难词
            {d.hard.some((h) => !h.diagnosed) && <button aria-label="诊断难词"className="ml-2 underline"disabled={diagnose.isPending}
              onClick={() => diagnose.mutate({ wordIds: d.hard.filter((h) => !h.diagnosed).map((h) => h.wordId).slice(0, 12), force: false })}>
              {diagnose.isPending ? "诊断中…": "诊断未诊断的词"}</button>}
          </p>
        )}
      </section>
      {d?.hard.map((h) => {
        const w = words.find((x) => x.id === h.wordId);
        return (
          <section key={h.wordId} className={card}>
            <div className="flex flex-wrap items-center gap-2">
              <b className="font-serif text-2xl">{h.word}</b>
              <span className="text-sm text-[var(--dim)]">{h.phonetic} {h.pos}</span>
              {h.cause && <span className="rounded-full bg-[var(--danger-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--danger)]">{h.cause}</span>}
              {h.manual && <span className="rounded-full bg-[var(--fill-2)] px-2.5 py-0.5 text-xs text-[var(--dim)]">手动加入</span>}
              <button aria-label={`播放 ${h.word} 发音`} className="ml-auto rounded-full bg-[var(--accent-soft)] px-3 py-1.5"onClick={() => void speak(h.word)}><Volume2 size={16} className="inline-block align-[-2px]" /></button>
            </div>
            <p className="mt-1">{h.meaning}</p>
            <p className="mt-1 text-xs text-[var(--dim)]">上榜理由：{h.reason} · 练过 {h.attempts} 次错 {h.wrongs} 次 · 正确率 {h.accuracy}% · 记得概率约 {h.retrievability}%</p>
            {h.diagnosed ? (
              <>
                {h.confuseWord && <p className="mt-2 rounded-2xl bg-[var(--warn)]/10 p-3 text-sm">
                   易混对比：<b className="font-serif">{h.confuseWord}</b> {h.confusePos} {h.confuseMeaning}
                  {h.confuseInBank ? "（在你的词库里）": "（不在你的词库里）"}
                  <button aria-label={`播放 ${h.confuseWord} 发音`} className="ml-2 rounded-full bg-[var(--warn)] px-2.5 py-0.5 text-white"onClick={() => void speak(h.confuseWord)}><Volume2 size={16} className="inline-block align-[-2px]" /></button>
                </p>}
                {h.note && <p className="mt-2 text-sm"> 辨析要点：{h.note}</p>}
                {h.tip && <p className="mt-1 text-sm"> 记忆窍门：{h.tip}</p>}
                {h.cause === "重音发音"&& w && <SyllableBlock w={w} speak={speak} compact />}
              </>
            ) : <p className="mt-2 text-sm text-[var(--dim)]"> 错因待诊断…</p>}
            <div className="mt-3">
              <div className="flex justify-between text-xs text-[var(--dim)]">
                <span>毕业进度：连对 {h.streak}/4 · 题型 {h.kindsDone.length}/3{h.kindsDone.length ? `（${h.kindsDone.map((k) => HARD_KIND_LABEL[k] ?? k).join("、")}）`: ""}</span>
                <span>定向小练对 {h.correctTotal} · 错 {h.wrongTotal}</span>
              </div>
              <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-[var(--border)]">
                <div className="h-full bg-[var(--danger)] transition-all"style={{ width: `${Math.min(100, (h.streak / 4) * 50 + (Math.min(h.kindsDone.length, 3) / 3) * 50)}%`}} />
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button aria-label={`定向小练 ${h.word}`} className={`${btn} flex-1 bg-[var(--danger)] py-3 text-white`} disabled={start.isPending}
                onClick={() => start.mutate({ wordId: h.wordId, word: h.word })}>{start.isPending ? "出题中…": "开始定向小练（5题）"}</button>
              <button aria-label={`重新诊断 ${h.word}`} className={`${btn} bg-[var(--fill-2)] px-3 py-3 text-sm`} disabled={diagnose.isPending}
                onClick={() => diagnose.mutate({ wordIds: [h.wordId], force: true })}>重新诊断</button>
              <button aria-label={`移出清单 ${h.word}`} className={`${btn} bg-[var(--fill-2)] px-3 py-3 text-sm text-[var(--dim)]`} disabled={removeHard.isPending}
                onClick={() => removeHard.mutate(h.wordId)}>移出</button>
            </div>
          </section>
        );
      })}
      {d && d.preparatory.length > 0 && (
        <section className={card}>
          <h3 className="font-semibold"> 预备难词（记得概率最低的已练词）</h3>
          <p className="mt-1 text-xs text-[var(--dim)]">觉得哪个词总记不住，可手动加入清单，会自动诊断错因。</p>
          <ul className="mt-2 divide-y divide-[var(--border)]">
            {d.preparatory.map((p) => (
              <li key={p.wordId} className="flex items-center gap-2 py-2">
                <div className="min-w-0 flex-1">
                  <b className="font-serif">{p.word}</b> <span className="text-xs text-[var(--dim)]">{p.phonetic} {p.pos}</span>
                  <div className="truncate text-sm text-[var(--dim)]">{p.meaning} · 记得概率约 {p.retrievability}% · 练 {p.attempts} 次错 {p.wrongs} 次</div>
                </div>
                <button aria-label={`加入突破清单 ${p.word}`} className={`${btn} shrink-0 bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger)]`} disabled={addHard.isPending}
                  onClick={() => addHard.mutate(p.wordId)}>加入突破清单</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {d && d.graduated.length > 0 && (
        <section className={card}>
          <h3 className="font-semibold"> 难词毕业记录</h3>
          <ul className="mt-2 divide-y divide-[var(--border)] text-sm">
            {d.graduated.map((g) => (
              <li key={g.wordId} className="flex flex-wrap items-center gap-2 py-2">
                <b className="font-serif">{g.word}</b><span className="text-[var(--dim)]">{g.meaning}</span>
                <span className="ml-auto text-xs text-[var(--dim)]">{new Date(g.graduatedAt).toLocaleDateString()} 毕业 · 定向小练对 {g.correctTotal} 错 {g.wrongTotal}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

// ---- 快速复习（速听/组合训练 +  Match 快速识别）----
function SpeedPage({ words, speak, notify, invalidate }: { words: Word[]; speak: SpeakFn; notify: (m: string) => void; invalidate: () => void }) {
  type SpeedQ = ApiResponse<typeof api, "startSpeed">["question"];
  type SpeedR = ApiResponse<typeof api, "answerSpeed">;
  const [mode, setMode] = useState<"word"| "listen"| "mixed">("mixed");
  const [seconds, setSeconds] = useState(60);
  const [runId, setRunId] = useState<number | null>(null);
  const [question, setQuestion] = useState<SpeedQ>(null);
  const [feedback, setFeedback] = useState<SpeedR | null>(null);
  const [timeLeft, setTimeLeft] = useState(0);
  const [summary, setSummary] = useState<ApiResponse<typeof api, "finishSpeed"> | null>(null);
  const qStartRef = useRef(0);
  const finishingRef = useRef(false);
  const history = useQuery({ queryKey: ["speedHistory"], queryFn: () => api.speedHistory({}) });
  const playAudio = (url: string) => {
    if (!url) return;
    if (currentAudio) { const prev = currentAudio; currentAudio = null; prev.pause(); }
    const a = new Audio(url); currentAudio = a;
    a.playbackRate = voicePref.slow ? 0.72 : 1;
    a.play().catch(() => notify("发音播放被拦截，再点一次播放"));
  };
  const start = useMutation({
    mutationFn: () => api.startSpeed({ mode, seconds, accent: voicePref.accent }),
    onSuccess: (r) => {
      finishingRef.current = false;
      setRunId(r.runId); setQuestion(r.question); setFeedback(null); setSummary(null);
      setTimeLeft(r.seconds); qStartRef.current = Date.now();
      if (r.question?.audioUrl) playAudio(r.question.audioUrl);
    },
    onError: (e) => notify(e instanceof Error ? e.message : "开局失败"),
  });
  const finish = useMutation({
    mutationFn: (id: number) => api.finishSpeed({ runId: id }),
    onSuccess: (r) => { setSummary(r); setQuestion(null); setFeedback(null); invalidate(); void history.refetch(); },
    onError: (e) => notify(e instanceof Error ? e.message : "结算失败，可再点结束重试"),
  });
  const doFinish = () => {
    if (!runId || finishingRef.current) return;
    finishingRef.current = true;
    finish.mutate(runId);
  };
  const answer = useMutation({
    mutationFn: (chosenIndex: number) => api.answerSpeed({
      runId: runId as number, chosenIndex,
      elapsedMs: Math.min(300000, Date.now() - qStartRef.current), today: todayStr(),
    }),
    onSuccess: (r) => { setFeedback(r); invalidate(); },
    onError: (e) => {
      if (e instanceof Error && e.message.includes("时间到")) { notify("时间到，结算成绩"); doFinish(); }
      else notify(e instanceof Error ? `判分失败：${e.message}`: "判分失败");
    },
  });
  // 限时倒计时：到点自动结算（反馈停留期间也走表，极速就是抢时间）
  useEffect(() => {
    if (!runId || summary || timeLeft <= 0) return;
    const t = setTimeout(() => {
      if (timeLeft === 1) { notify("时间到，结算成绩"); doFinish(); }
      setTimeLeft(timeLeft - 1);
    }, 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId, summary, timeLeft]);
  // 答后短暂停留看讲解，自动下一题（答对快、答错多看一会儿）
  useEffect(() => {
    if (!feedback || summary) return;
    const t = setTimeout(() => {
      if (!feedback.next) { doFinish(); return; }
      setQuestion(feedback.next); setFeedback(null); qStartRef.current = Date.now();
      if (feedback.next.audioUrl) playAudio(feedback.next.audioUrl);
    }, feedback.correct ? 900 : 2000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feedback, summary]);
  const modeLabel = (m: string) => m === "word"? "看词选义": m === "listen"? "听音选词": "混合";

  if (summary) return (
    <div className="space-y-4">
      <section className={`${card} !border-[var(--accent)] text-center`}>
        <div className="text-5xl font-semibold">{summary.score}<span className="text-lg text-[var(--dim)]"> 分</span></div>
        <p className="mt-1 text-xl font-semibold"> {summary.title}</p>
        <p className="mt-1 text-sm text-[var(--dim)]">
          {modeLabel(summary.mode)} · {summary.seconds}秒局 · 答 {summary.answered} 题对 {summary.correct} 错 {summary.wrong}
          {summary.answered ? `· 正确率 ${Math.round((summary.correct / summary.answered) * 100)}%`: ""} · 最高连对 {summary.bestCombo}
        </p>
        <p className="mt-1 font-semibold text-[var(--accent)]">{summary.isBest ? "新的个人最佳纪录（同模式同时长）！": `同模式同时长个人最佳 ${summary.bestScore} 分，还差 ${summary.bestScore - summary.score} 分`}</p>
        <p className="mt-1 text-xs text-[var(--dim)]">只跟自己的纪录比，没有假排行榜；答错的词已进错题本，答对只轻量记录、不刷掌握。</p>
        <button className={`${btn} mt-4 w-full bg-[var(--accent)] py-4 text-lg text-white`} disabled={start.isPending} onClick={() => start.mutate()}>再来一局</button>
        <button className="mt-1 w-full py-2 text-sm text-[var(--dim)]"onClick={() => { setSummary(null); setRunId(null); }}>返回极速首页</button>
      </section>
      <SpeedHistoryList history={history.data} />
    </div>
  );

  if (!runId || !question) return (
    <div className="space-y-4">
      <section className={card}>
        <h2 className="text-lg font-semibold"> 快速复习</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">
          限时快速识别：看词选义、听音选词，优先抽到期词与错词，
          干扰项同词性优先且排除近义双解，连对和速度加分。
        </p>
        {(history.data?.bestScore ?? 0) > 0 && <p className="mt-2 font-semibold text-[var(--accent)] "> 个人最佳 {history.data?.bestScore} 分 · 共刷 {history.data?.totalRuns} 局</p>}
        <h3 className="mt-4 font-semibold">模式</h3>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {([["word", "看词选义"], ["listen", "听音选词"], ["mixed", "混合"]] as const).map(([m, l]) => (
            <button key={m} aria-label={l} onClick={() => setMode(m)} className={`${btn} px-2 ${mode === m ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`}>{l}</button>
          ))}
        </div>
        <h3 className="mt-4 font-semibold">限时</h3>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {[30, 60, 120].map((sec) => (
            <button key={sec} aria-label={`${sec}秒`} onClick={() => setSeconds(sec)} className={`${btn} ${seconds === sec ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "bg-[var(--fill-2)]"}`}>{sec} 秒</button>
          ))}
        </div>
        <button className={`${btn} mt-4 w-full bg-[var(--accent)] py-4 text-lg text-white`} disabled={start.isPending || words.length < 4} onClick={() => start.mutate()}>
          {start.isPending ? "抽题中…": words.length < 4 ? "词库满 4 个词才能开始": `开始快速复习（${modeLabel(mode)} · ${seconds}秒）`}
        </button>
        <p className="mt-2 text-xs text-[var(--dim)]">
           快速模式答对只轻量记录：不刷连对、不能单独刷出「已掌握」、不改复习排期——快速识别不等于真记住；
          答错照样进错题本提前到期。听音题不露单词拼写，发音为{voicePref.accent === "uk"? "英音": "美音"}{voicePref.slow ? "·慢速": ""}，首页可切换）。
        </p>
      </section>
      <SpeedHistoryList history={history.data} />
    </div>
  );

  return (
    <div className="space-y-4">
      <div>
        <div className="flex justify-between text-sm text-[var(--dim)]">
          <span>{timeLeft} 秒 · 已答 {feedback ? feedback.answered : 0} 题{feedback ? `（对 ${feedback.correctCount} 错 ${feedback.wrongCount}）`: ""}</span>
          <span>{feedback && feedback.combo >= 2 ? `连对 ${feedback.combo} · `: ""}得分 {feedback?.score ?? 0}</span>
        </div>
        <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-[var(--border)]">
          <div className={`h-full transition-all ${timeLeft <= 10 ? "bg-[var(--danger)]": "bg-[var(--accent)]"}`} style={{ width: `${(timeLeft / seconds) * 100}%`}} />
        </div>
      </div>
      <section className={`${card} ${feedback ? (feedback.correct ? "!bg-[var(--accent-soft)] font-semibold text-[var(--accent)]": "!border-[var(--danger)]") : ""}`}>
        {!feedback ? (
          <>
            {question.kind === "listen"? (
              <div className="text-center">
                <button aria-label="播放发音听题"className="flex h-20 w-20 items-center justify-center rounded-full bg-[var(--accent)] text-white"onClick={() => playAudio(question.audioUrl)}><Volume2 size={16} className="inline-block align-[-2px]" /></button>
                <p className="mt-2 text-sm text-[var(--dim)]">听发音，选出听到的词（可反复播放）</p>
              </div>
            ) : (
              <div className="text-center">
                <div className="font-serif text-4xl font-semibold">{question.prompt}</div>
                <p className="mt-1 text-sm text-[var(--dim)]">{question.phonetic} {question.pos} · 选出正确释义</p>
              </div>
            )}
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {question.options.map((o, i) => (
                <button key={`${o}-${i}`} aria-label={`选项 ${o}`} disabled={answer.isPending} onClick={() => answer.mutate(i)}
                  className={`${btn} bg-[var(--fill-2)] text-left ${question.kind === "listen"? "font-serif text-lg": ""}`}>
                  {String.fromCharCode(65 + i)}. {o}
                </button>
              ))}
            </div>
          </>
        ) : (
          <div className="text-center">
            <p className={`text-xl font-semibold ${feedback.correct ? "text-[var(--accent)]": "text-[var(--danger)]"}`}>
              {feedback.correct ? `答对了 +${feedback.scoreDelta} 分`: `答错了，正确答案：${feedback.correctLabel}（已进错题本）`}
            </p>
            <p className="mt-2"><b className="font-serif text-2xl">{feedback.word}</b> {feedback.phonetic} {feedback.pos} · {feedback.meaning}
              <button aria-label={`播放 ${feedback.word} 发音`} className="ml-2 rounded-full bg-[var(--accent)] px-3 py-1 text-white"onClick={() => void speak(feedback.word)}><Volume2 size={16} className="inline-block align-[-2px]" /></button></p>
            {feedback.example && <p className="mt-1 text-sm"><Highlighted text={feedback.example} targets={[feedback.word]} /><br /><span className="text-[var(--dim)]">{feedback.exampleCn}</span></p>}
            <p className="mt-2 text-xs text-[var(--dim)]">自动进入下一题…</p>
          </div>
        )}
      </section>
      <button className="w-full py-2 text-sm text-[var(--dim)]"onClick={doFinish}>提前结束并结算</button>
    </div>
  );
}

function SpeedHistoryList({ history }: { history: ApiResponse<typeof api, "speedHistory"> | undefined }) {
  if (!history?.runs.length) return null;
  const modeLabel = (m: string) => m === "word"? "看词选义": m === "listen"? "听音选词": "混合";
  return (
    <section className={card}>
      <h3 className="font-semibold"> 历史纪录（只跟自己比）</h3>
      <ul className="mt-2 divide-y divide-[var(--border)] text-sm">
        {history.runs.slice(0, 10).map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-2 py-2">
            <b className="text-lg">{r.score} 分</b>
            <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--accent)] ">{r.title}</span>
            <span className="text-[var(--dim)]">{modeLabel(r.mode)} · {r.seconds}秒 · 答 {r.answered} 对 {r.correct} 错 {r.wrong} · 最高连对 {r.bestCombo}</span>
            <span className="ml-auto text-xs text-[var(--dim)]">{new Date(r.createdAt).toLocaleDateString()}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
