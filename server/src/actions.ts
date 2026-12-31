// WordForge 英语单词工坊 — 全部在服务器运行：
// 识别单词（服务器 AI，原形归一+分级）、造句/批改/听力短文/荐词（服务器 AI）、
// 发音音频（服务器合成+缓存，英/美音）、图片记词（服务器生成图）、
// 词库/错题/统计/句子/间隔重复调度/每日目标全部存服务器数据库。
import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";

const wordOut = z.object({
id: z.number(), word: z.string(), meaning: z.string(), phonetic: z.string(),
pos: z.string(), example: z.string(), exampleCn: z.string(),
synonyms: z.array(z.string()), root: z.string(),
collocations: z.array(z.string()), derivatives: z.array(z.string()),
level: z.string(), imageUrl: z.string(),
rootKey: z.string(), rootMeaning: z.string(),
rootParts: z.array(z.object({ text: z.string(), type: z.string(), meaning: z.string() })),
rootMnemonic: z.string(), rootOrigin: z.string(),
rootFamily: z.array(z.object({ word: z.string(), meaning: z.string() })),
syllables: z.array(z.object({ text: z.string(), phonetic: z.string() })),
stressIndex: z.number(), pronTips: z.string(),
freqBand: z.string(), examFreq: z.string(), examLevels: z.string(),
hookSound: z.string(), hookScene: z.string(), hookStory: z.string(),
correctCount: z.number(), wrongCount: z.number(), streak: z.number(),
mastered: z.boolean(), familiarity: z.number(), intervalDays: z.number(),
dueAt: z.number(), createdAt: z.string(), stability: z.number(), difficulty: z.number(), retrievability: z.number(), lastReviewAt: z.number(),
});
type WordRow = typeof schema.words.$inferSelect;
function parseArr(s: string): string[] { try { const v = JSON.parse(s); return Array.isArray(v)? v.filter((x) => typeof x === "string"): [];} catch { return [];}}
function parseParts(s: string): { text: string; type: string; meaning: string }[] {
try { const v = JSON.parse(s); return Array.isArray(v) ? v.filter((x) => x && typeof x.text === "string").map((x) => ({ text: x.text, type: String(x.type ?? "other"), meaning: String(x.meaning ?? "") })) : []; } catch { return []; }
}
function parseFamily(s: string): { word: string; meaning: string }[] {
try { const v = JSON.parse(s); return Array.isArray(v) ? v.filter((x) => x && typeof x.word === "string").map((x) => ({ word: x.word, meaning: String(x.meaning ?? "") })) : []; } catch { return []; }
}
function parseSyllables(r: WordRow): { text: string; phonetic: string }[] {
try { const v = JSON.parse(r.syllables);
if (!Array.isArray(v)) return [];
const parts = v.filter((x) => x && typeof x.text === "string" && x.text.trim())
.map((x) => ({ text: x.text.trim(), phonetic: String(x.phonetic ?? "") }));
// 校验：音节拼起来必须还原单词（忽略大小写/空格/连字符），对不上（如词条改名后旧拆分）不展示，待重新分析
const joined = parts.map((x) => x.text.toLowerCase().replace(/[^a-z]/g, "")).join("");
return joined === r.word.toLowerCase().replace(/[^a-z]/g, "") ? parts : [];
} catch { return []; }
}
// 记忆调度风格可提取率 R=(1+t/(9S))^-1：t=距上次复习天数，S=稳定性(天)。未复习过的新词记100%。
function retrievability(r: WordRow): number {
const S = r.stability / 10;
if (S <= 0 || r.lastReviewAt <= 0) return 100;
const t = Math.max(0, (Date.now() - r.lastReviewAt) / 86400000);
return Math.round(100 / (1 + t / (9 * S)));
}
async function toWord(ctx: Ctx, r: WordRow): Promise<z.infer<typeof wordOut>> {
return { id: r.id, word: r.word, meaning: r.meaning, phonetic: r.phonetic, pos: r.pos,
example: r.example, exampleCn: r.exampleCn, synonyms: parseArr(r.synonyms), root: r.root,
collocations: parseArr(r.collocations), derivatives: parseArr(r.derivatives),
level: r.level, imageUrl: r.imageBlobKey? await ctx.blobs.getUrl(r.imageBlobKey): "",
rootKey: r.rootKey, rootMeaning: r.rootMeaning, rootParts: parseParts(r.rootParts),
rootMnemonic: r.rootMnemonic, rootOrigin: r.rootOrigin, rootFamily: parseFamily(r.rootFamily),
syllables: parseSyllables(r),
stressIndex: parseSyllables(r).length && r.stressIndex >= 0 && r.stressIndex < parseSyllables(r).length ? r.stressIndex : -1,
pronTips: r.pronTips, freqBand: r.freqBand, examFreq: r.examFreq, examLevels: r.examLevels,
hookSound: r.hookSound, hookScene: r.hookScene, hookStory: r.hookStory,
correctCount: r.correctCount, wrongCount: r.wrongCount, streak: r.streak,
mastered: r.mastered === 1, familiarity: r.familiarity, intervalDays: r.intervalDays,
dueAt: r.dueAt, createdAt: r.createdAt.toISOString(), stability: r.stability/10, difficulty: r.difficulty/10, retrievability: retrievability(r), lastReviewAt: r.lastReviewAt};
}

// ---- 大小写规则（中国英语考试硬规则，服务器统一纠正，不靠模型自觉）----
// 月份/星期/语言/国家/民族/节日/专有名词首字母大写；代词 I 大写；句首大写。
// march/may/august 有普通词义（行进/可以/威严的），只在月份语境或释义为月份时大写。
const MONTHS: Record<string, string> = { january: "January", february: "February", march: "March", april: "April", may: "May", june: "June", july: "July", august: "August", september: "September", october: "October", november: "November", december: "December" };
const WEEKDAYS: Record<string, string> = { monday: "Monday", tuesday: "Tuesday", wednesday: "Wednesday", thursday: "Thursday", friday: "Friday", saturday: "Saturday", sunday: "Sunday" };
const PROPER: Record<string, string> = {
  ...WEEKDAYS,
  english: "English", chinese: "Chinese", french: "French", german: "German", japanese: "Japanese", korean: "Korean",
  spanish: "Spanish", russian: "Russian", arabic: "Arabic", italian: "Italian", portuguese: "Portuguese", hindi: "Hindi",
  china: "China", america: "America", britain: "Britain", england: "England", scotland: "Scotland", wales: "Wales",
  france: "France", germany: "Germany", japan: "Japan", korea: "Korea", russia: "Russia", india: "India",
  canada: "Canada", australia: "Australia", italy: "Italy", spain: "Spain", brazil: "Brazil", mexico: "Mexico",
  american: "American", british: "British", canadian: "Canadian", australian: "Australian", indian: "Indian",
  beijing: "Beijing", shanghai: "Shanghai", london: "London", paris: "Paris", tokyo: "Tokyo", "new york": "New York",
  christmas: "Christmas", easter: "Easter", halloween: "Halloween", thanksgiving: "Thanksgiving",
  "spring festival": "Spring Festival", "mid-autumn festival": "Mid-Autumn Festival", "dragon boat festival": "Dragon Boat Festival",
  "new year's day": "New Year's Day", "children's day": "Children's Day", "teachers' day": "Teachers' Day",
  "national day": "National Day", "mother's day": "Mother's Day", "father's day": "Father's Day",
  usa: "USA", uk: "UK", "united states": "United States", "united kingdom": "United Kingdom",
  "hong kong": "Hong Kong", "new zealand": "New Zealand", "south korea": "South Korea", "north korea": "North Korea",
  "south africa": "South Africa", "sri lanka": "Sri Lanka", "saudi arabia": "Saudi Arabia",
  thailand: "Thailand", vietnam: "Vietnam", philippines: "Philippines", malaysia: "Malaysia", singapore: "Singapore",
  indonesia: "Indonesia", myanmar: "Myanmar", cambodia: "Cambodia", laos: "Laos", mongolia: "Mongolia",
  pakistan: "Pakistan", bangladesh: "Bangladesh", nepal: "Nepal", egypt: "Egypt", turkey: "Turkey",
  greece: "Greece", portugal: "Portugal", netherlands: "Netherlands", belgium: "Belgium", switzerland: "Switzerland",
  austria: "Austria", poland: "Poland", sweden: "Sweden", norway: "Norway", denmark: "Denmark", finland: "Finland",
  ireland: "Ireland", iceland: "Iceland", argentina: "Argentina", chile: "Chile", peru: "Peru", colombia: "Colombia",
  taiwan: "Taiwan", tibet: "Tibet", xinjiang: "Xinjiang", guangzhou: "Guangzhou", shenzhen: "Shenzhen",
  chengdu: "Chengdu", hangzhou: "Hangzhou", nanjing: "Nanjing", wuhan: "Wuhan", xian: "Xi'an", "xi'an": "Xi'an",
  chongqing: "Chongqing", tianjin: "Tianjin", suzhou: "Suzhou", harbin: "Harbin", dalian: "Dalian",
  "new delhi": "New Delhi", bangkok: "Bangkok", seoul: "Seoul", sydney: "Sydney", toronto: "Toronto",
  "los angeles": "Los Angeles", "san francisco": "San Francisco", washington: "Washington", boston: "Boston",
  chicago: "Chicago", berlin: "Berlin", rome: "Rome", madrid: "Madrid", moscow: "Moscow", ottawa: "Ottawa",
  "valentine's day": "Valentine's Day", "april fool's day": "April Fool's Day", "labour day": "Labour Day",
  "labor day": "Labor Day", "may day": "May Day", "women's day": "Women's Day", "qingming festival": "Qingming Festival",
  "lantern festival": "Lantern Festival", "double ninth festival": "Double Ninth Festival",
  thai: "Thai", vietnamese: "Vietnamese", dutch: "Dutch", greek: "Greek", turkish: "Turkish", polish: "Polish",
  swedish: "Swedish", danish: "Danish", finnish: "Finnish", norwegian: "Norwegian",
};
// 无歧义月份（没有普通词义）在任何文本里都大写；march/may/august 只在月份语境大写
const UNAMBIG_MONTHS = ["january", "february", "april", "june", "july", "september", "october", "november", "december"];
const CAP_RULE = "大小写硬规则：月份（January…December）、星期（Monday…Sunday）、语言（English/Chinese）、国家与民族（China/Chinese）、节日（Christmas/Spring Festival）、人名地名等专有名词首字母必须大写，代词 I 必须大写，每句句首字母大写；普通单词小写。march/may/august 作普通词（行进/可以/威严的）时小写，作月份时大写 March/May/August。";
// 词条本身的正确大小写：结合释义判断（释义是月份才把 march->March）
function canonicalWord(word: string, meaning = ""): string {
  const w = word.trim().replace(/\s+/g, " ");
  const lower = w.toLowerCase();
  if (lower === "i") return "I";
  if (lower === "kungfu") return "kung fu";
  if (lower === "china" && /瓷/.test(meaning)) return "china"; // china=瓷器小写，China=中国大写
  if (PROPER[lower]) return PROPER[lower] as string;
  if (MONTHS[lower]) {
    const ambiguous = lower === "march" || lower === "may" || lower === "august";
    if (!ambiguous || /月/.test(meaning)) return MONTHS[lower] as string;
    return lower;
  }
  // 短语逐词处理（Spring Festival、New York、look forward to）
  return lower.split(" ").map((tok) => PROPER[tok] ?? (MONTHS[tok] && !["march", "may", "august"].includes(tok) ? MONTHS[tok] : tok)).join(" ");
}
// 文本内纠正：专有名词/I/句首大写。sentenceStart=true 时再做句首大写（例句/造句/短文）。
function fixCaseInText(text: string, sentenceStart = false): string {
  if (!text) return text;
  let t = text.replace(/\b(fine|bone)\s+china\b/gi, (_m, a: string) => `${a} \u0001porc`)
    .replace(/\bchina\s+(cup|plate|vase|doll|cabinet|shop)\b/gi, (_m, a: string) => `\u0001porc ${a}`);
  for (const [lower, proper] of Object.entries(PROPER)) {
    t = t.replace(new RegExp(`\\b${lower.replace(/[-']/g, "\\$&")}\\b`, "gi"), (m) => (m === proper ? m : proper));
  }
  for (const m of UNAMBIG_MONTHS) {
    t = t.replace(new RegExp(`\\b${m}\\b`, "gi"), MONTHS[m] as string);
  }
  // march/may/august 月份语境：in/last/next/this/early/late + 月份，或月份 + 日期数字
  t = t.replace(/\b(in|last|next|this|early|late|before|after|during|by)\s+(march|may|august)\b/gi,
    (_m, prep: string, mon: string) => `${prep} ${MONTHS[mon.toLowerCase()]}`);
  t = t.replace(/\b(march|may|august)\s+(\d{1,2})(st|nd|rd|th)?\b/gi,
    (_m, mon: string, d: string, suf?: string) => `${MONTHS[mon.toLowerCase()]} ${d}${suf ?? ""}`);
  // 代词 I 及其缩略
  t = t.replace(/\bi\b/g, "I").replace(/\bI'(m|ve|ll|d)\b/g, (_m, s: string) => `I'${s}`);
  t = t.replace(/\u0001porc/g, "china");
  if (sentenceStart) {
    t = t.replace(/(^\s*[a-z])|([.!?]\s+[a-z])/g, (m) => m.toUpperCase());
  }
  return t;
}
const fixList = (arr: string[]) => arr.map((s) => fixCaseInText(s));

const identifiedSchema = z.object({
valid: z.boolean().describe("输入是否为真实存在的英文单词/短语"),
lemma: z.string().describe("词典原形（词条形）：running->run，children->child，went->go，bridges->bridge，looking forward->look forward to，kungfu->kung fu；普通词小写，但月份/星期/语言/国家/节日等专有名词首字母大写（november->November，saturday->Saturday，english->English，china->China，christmas->Christmas），代词 I 大写；march/may/august 释义为月份时大写 March/May/August，为普通词义时小写"),
meaning: z.string().describe("中文释义，按使用频率从高到低排，义项用；分隔，简洁准确；不要带词性前缀（不要写 n. 桥、modal v. 能），词性只写在 pos 字段"),
phonetic: z.string().describe("原形的美式 IPA 音标，带斜杠，如 /ˈæpl/"),
pos: z.string().describe("词性缩写，如 n. / v. / adj.，多词性并列"),
example: z.string().describe("一个自然地道的英文例句，必须包含原形或其常见变形，难度适中、贴近日常/考试语境"),
exampleCn: z.string().describe("例句的中文翻译"),
synonyms: z.array(z.string()).max(5).describe("近义词，尽量同词性"),
root: z.string().describe("词根词缀或谐音/联想记忆法，中文一两句，要好记不要空泛"),
collocations: z.array(z.string()).max(4).describe("常用搭配，英文+中文，如 make a decision 做决定"),
derivatives: z.array(z.string()).max(4).describe("派生词，英文+词性+中文"),
rootKey: z.string().describe("归一化词根键：小写字母组成的词根本体，如 transport 的 port、Saturday 的 day、September 的 sept、useful 的 use；同根词必须给同一个 rootKey 才能串成家族；实在无构词规律填单词本身小写"),
rootMeaning: z.string().describe("词根含义中文，如 port=搬运、day=天/日子、sept=七"),
rootParts: z.array(z.object({ text: z.string(), type: z.enum(["prefix", "root", "suffix", "other"]), meaning: z.string() })).min(1).max(6)
.describe("把单词拆成前缀/词根/后缀/连接成分，每块给中文含义；各块 text 按顺序拼起来（忽略大小写）必须正好还原单词，如 transport = trans(横过,prefix)+port(搬运,root)；useful = use(使用,root)+ful(充满的,suffix)；没有构词规律就整词一块 type=root，含义写词义，不要编造不存在的词缀"),
rootMnemonic: z.string().describe("联想记忆法：用拆解块编一个画面感强、好记的中文联想句，如「trans 横过 + port 搬运 = 横过海洋搬运 = 运输」；无构词规律用谐音/画面联想，不要空泛"),
rootOrigin: z.string().describe("词源一句话：源自拉丁/希腊/古英语等及原义；不确定就写构词逻辑，不要编造具体年代人名"),
rootFamily: z.array(z.object({ word: z.string(), meaning: z.string() })).max(6)
.describe("同根家族词：与本词共享同一词根的其他常用英文单词+中文释义，如 port 家族 import/export/report；没有真同根词就给空数组，不要硬凑形近词"),
syllables: z.array(z.object({ text: z.string(), phonetic: z.string() })).min(1).max(8)
.describe("音节拆分：把单词按发音音节拆开，每块给该音节的美式音标（不带斜杠）；各块 text 按顺序拼起来忽略大小写必须正好还原单词，如 September = Sep(/sep/)+tem(/təm/)+ber(/bər/)，useful = use(/juːs/)+ful(/fəl/)；短语按词拆；单音节词就一块"),
stressIndex: z.number().int().min(0).max(7).describe("主重音落在第几个音节（从0数）：September 重音在 tem 是1，useful 重音在 use 是0，单音节填0"),
pronTips: z.string().describe("中文发音要点一两句：口型/舌位/易错音，针对中国学习者，如 th 舌尖轻咬、v 上齿咬下唇别读成 w、词尾辅音别加元音、重音音节要读重读长非重读弱化；没有特殊难点就写重音位置和弱读提醒，不要空泛"),
freqBand: z.string().describe("词频段估计，从这些里选一个：核心1000（最常用1000词内）、核心2000、核心3000、核心5000、5000+（较生僻）；按日常/考试英语常用程度估计"),
examFreq: z.string().describe("考频估计：高/中/低 三选一，指在中国英语考试（中考/高考/四六级/考研）阅读完形写作中出现的频繁程度估计"),
examLevels: z.string().describe("适用考试级别，用/连接，如 初中/高中/四级；从 小学 初中 高中 四级 六级 考研 雅思 托福 GRE 里选适用的"),
level: z.string().describe("考试分级标签，从这些里选适用的用/连接：小学 初中 高中 四级 六级 考研 雅思 托福 GRE；都不适用填'通用'"),
hookSound: z.string().describe("联想记忆的谐音钩子：把英文发音谐音成一句贴近真实读音的中文短语，如 ambulance 谐音「俺不能死」、umbrella 谐音「俺不热啦」；谐音必须贴近音标读音、朗朗上口。月份/星期/专有名词不适合谐音时留空字符串，不要硬凑"),
hookScene: z.string().describe("联想记忆的画面场景：一句话描绘一个具体、夸张、好记的画面，把谐音和词义演出来，如「救护车一路喊着俺不能死冲向医院」；专有名词/月份星期用场景联想（如 September 开学季背书包进校门）"),
hookStory: z.string().describe("联想记忆句：把谐音、画面和中文释义串成一句完整好记的话，读一遍就能记住词义；这是记忆法不是词源，不要写成词源考证，不要编造来源"),
});

// 服务器识别：用户只输英文，这里在服务器上认出中文/音标/例句等，并归一到原形。
async function identify(ctx: Ctx, word: string, hintMeaning = "") {
return ctx.inference.complete(
`识别英文单词或短语「${word}」${hintMeaning ? `，用户已指定释义为「${hintMeaning}」，全部字段必须按这个义项给（如 china 指定瓷器就只给瓷器义、lemma 小写 china，不要给中国义）` : ""}，为中文学习者给出词典原形、按频率排序的中文释义、美式音标、词性、例句及翻译、近义词、记忆法、常用搭配、派生词和考试分级。若输入是变形（复数/过去式/-ing/比较级等），lemma 填原形，其余字段都按原形给。释义、词性、音标、例句、搭配、近义词必须互相一致、同一义项（释义是「五月」词性就不能标情态动词，例句就必须用五月义，不能用情态动词 may 的句子；March 释义三月例句就写三月，不能写 march 行进；August 释义八月例句/搭配/近义词就只给八月义，不能混 august 威严的）。例句必须真的包含原形或其常见变形。音节拆分要按真实发音拆（Sep-tem-ber），各音节拼起来还原单词，主重音位置要准（音标里的 ˈ 在哪个音节 stressIndex 就指哪个），发音要点针对中国学习者易错音（th、v/w、词尾辅音、弱读）。词频段/考频是估计，按常用程度如实估，不要把生僻词标成核心1000。词根拆解要真实：前缀/词根/后缀必须真的是该词的构词成分，各块拼起来还原单词；月份星期等专有名词按词源拆（如 September=sept 七+ember，Saturday=Satur 土星+day 天）；无构词规律不要编造词缀，整词一块并用谐音/画面联想。联想记忆钩子（hookSound/hookScene/hookStory）要真好记：谐音贴近真实发音、画面具体夸张、联想句把释义串进去；月份星期专有名词不适合谐音就 hookSound 留空、只给场景联想；钩子是记忆法，不要冒充词源。${CAP_RULE}例句、搭配、派生词里同样遵守。若输入不是真实英文单词，valid=false 且其余字段尽量留空。`,
{ schema: identifiedSchema, timeout_secs: 60},
);
}

// 词根拆解校验：各块拼起来必须还原单词（忽略大小写/空格/连字符），否则退回整词一块，
// 不让编造的拆解进库；rootKey 只留小写字母，同根词靠它归家族。
const lettersOnly = (t: string) => t.toLowerCase().replace(/[^a-z]/g, "");
type Morph = { rootKey: string; rootMeaning: string; rootParts: { text: string; type: string; meaning: string }[]; rootMnemonic: string; rootOrigin: string; rootFamily: { word: string; meaning: string }[] };
function cleanMorph(word: string, meaning: string, m: Partial<Morph> | undefined): Morph {
const parts = (m?.rootParts ?? []).filter((x) => x.text.trim()).slice(0, 6);
const joined = parts.map((x) => lettersOnly(x.text)).join("");
const okParts = parts.length > 0 && joined === lettersOnly(word)
? parts.map((x) => ({ text: x.text.trim(), type: ["prefix", "root", "suffix", "other"].includes(x.type) ? x.type : "other", meaning: x.meaning.trim() }))
: [{ text: word, type: "root", meaning: meaning.split(/[；;]/)[0]?.trim() || meaning }];
const rootPart = okParts.find((x) => x.type === "root");
const rootKey = lettersOnly(m?.rootKey ?? "") || lettersOnly(rootPart?.text ?? "") || lettersOnly(word);
return {
rootKey,
rootMeaning: (m?.rootMeaning ?? "").trim() || rootPart?.meaning || "",
rootParts: okParts,
rootMnemonic: fixCaseInText((m?.rootMnemonic ?? "").trim()),
rootOrigin: fixCaseInText((m?.rootOrigin ?? "").trim()),
rootFamily: (m?.rootFamily ?? []).filter((f) => /^[A-Za-z][A-Za-z' -]*$/.test(f.word.trim()) && lettersOnly(f.word) !== lettersOnly(word))
.slice(0, 6).map((f) => ({ word: canonicalWord(f.word.trim(), f.meaning), meaning: f.meaning.trim() })),
};
}
const morphCols = (m: Morph) => ({
rootKey: m.rootKey, rootMeaning: m.rootMeaning, rootParts: JSON.stringify(m.rootParts),
rootMnemonic: m.rootMnemonic, rootOrigin: m.rootOrigin, rootFamily: JSON.stringify(m.rootFamily),
});

// 音节/重音/词频考频校验：音节拼不回单词就退回整词一块；词频考频只认白名单，防模型乱填。
const FREQ_BANDS = ["核心1000", "核心2000", "核心3000", "核心5000", "5000+"];
type PronFreq = { syllables: { text: string; phonetic: string }[]; stressIndex: number; pronTips: string; freqBand: string; examFreq: string; examLevels: string };
function cleanPronFreq(word: string, phonetic: string, m: Partial<PronFreq> | undefined): PronFreq {
const parts = (m?.syllables ?? []).filter((x) => x.text.trim()).slice(0, 8)
.map((x) => ({ text: x.text.trim(), phonetic: x.phonetic.trim().replace(/^\/|\/$/g, "") }));
const joined = parts.map((x) => lettersOnly(x.text)).join("");
const syllables = parts.length && joined === lettersOnly(word) ? parts
: [{ text: word, phonetic: phonetic.replace(/^\/|\/$/g, "") }];
const stressIndex = Math.min(syllables.length - 1, Math.max(0, Math.floor(m?.stressIndex ?? 0) || 0));
return {
syllables, stressIndex,
pronTips: fixCaseInText((m?.pronTips ?? "").trim()),
freqBand: FREQ_BANDS.includes((m?.freqBand ?? "").trim()) ? (m?.freqBand ?? "").trim() : "",
examFreq: ["高", "中", "低"].includes((m?.examFreq ?? "").trim()) ? (m?.examFreq ?? "").trim() : "",
examLevels: (m?.examLevels ?? "").trim(),
};
}
const pronCols = (m: PronFreq) => ({
syllables: JSON.stringify(m.syllables), stressIndex: m.stressIndex, pronTips: m.pronTips,
freqBand: m.freqBand, examFreq: m.examFreq, examLevels: m.examLevels,
});

async function findWordCI(ctx: Ctx, word: string) {
const db = ctx.db<typeof schema>();
const all = await db.select().from(schema.words);
return all.find((r) => r.word.toLowerCase() === word.toLowerCase());
}
async function upsertIdentified(ctx: Ctx, rawWord: string, manualMeaning?: string) {
const db = ctx.db<typeof schema>();
const word = rawWord.trim().replace(/[.,!?;:]+$/, "");
const existing = await findWordCI(ctx, word);
if (existing) {
// 已有词但大小写存错（如 november）顺手纠正
const canon = canonicalWord(existing.word, existing.meaning);
if (canon !== existing.word) await db.update(schema.words).set({ word: canon, updatedAt: new Date() }).where(eq(schema.words.id, existing.id));
return { word: await toWord(ctx, { ...existing, word: canon }), existed: true, valid: true, lemmaNote: canon !== existing.word ? `大小写已纠正：${existing.word} → ${canon}` : "" };
}
const info = await identify(ctx, word, manualMeaning ?? "");
if (!info.valid && !manualMeaning) return { word: null, existed: false, valid: false, lemmaNote: "" };
const meaning = manualMeaning?.trim() || info.meaning;
const lemma = canonicalWord((info.lemma || word).trim() || word, meaning);
const dup = await findWordCI(ctx, lemma);
if (dup) return { word: await toWord(ctx, dup), existed: true, valid: true, lemmaNote: `「${word}」是「${dup.word}」的变形，已按原形处理` };
const [row] = await db.insert(schema.words).values({
word: lemma, meaning, phonetic: info.phonetic,
pos: info.pos, example: fixCaseInText(info.example, true), exampleCn: info.exampleCn,
synonyms: JSON.stringify(fixList(info.synonyms)), root: fixCaseInText(info.root),
collocations: JSON.stringify(fixList(info.collocations)), derivatives: JSON.stringify(fixList(info.derivatives)),
level: info.level, dueAt: Date.now(),
hookSound: (info.hookSound ?? "").trim(), hookScene: fixCaseInText((info.hookScene ?? "").trim()),
hookStory: fixCaseInText((info.hookStory ?? "").trim()),
...morphCols(cleanMorph(lemma, meaning, info)),
...pronCols(cleanPronFreq(lemma, info.phonetic, info)),
}).returning();
if (!row) throw new Error("保存失败，请重试");
await warmWordAudio(ctx, lemma); // 新词录入即预生成读音缓存
const notes: string[] = [];
if (lemma.toLowerCase() !== word.toLowerCase()) notes.push(`「${word}」已按原形「${lemma}」加入`);
else if (lemma !== word) notes.push(`大小写已纠正：${word} → ${lemma}（专有名词首字母大写）`);
return { word: await toWord(ctx, row), existed: false, valid: true, lemmaNote: notes.join("；") };
}

// 服务器发音：合成 MP3 并缓存到服务器 blob，返回可直接 <audio> 播放的地址。
// 不依赖浏览器 speechSynthesis（Android WebView 常无英文语音/未加载，点喇叭没声）。
function audioKey(text: string, accent: string, slow = false) {
let h = 0; const s = text.toLowerCase().trim();
for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
return `tts/${accent}/${(h >>> 0).toString(36)}-${s.length}${slow ? "-slow" : ""}.mp3`;
}
// slow=true 时服务器直接合成慢速音频（ttsspeed 实测 0.24 时长约拉长 1.2 倍），
// 不靠浏览器 playbackRate 变速，更不靠 speechSynthesis。
async function pronounceUrl(ctx: Ctx, text: string, accent = "us", slow = false): Promise<string> {
const clean = text.trim();
const key = audioKey(clean, accent, slow);
const head = await ctx.blobs.head(key).catch(() => null);
if (!head) {
const tl = accent === "uk"? "en-GB": accent === "zh"? "zh-CN": "en";
const url = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(clean)}&tl=${tl}&client=tw-ob${slow ? "&ttsspeed=0.24" : ""}`;
const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36"}});
if (!res.ok) throw new Error(`发音合成失败（${res.status}），请稍后再试`);
const bytes = new Uint8Array(await res.arrayBuffer());
if (bytes.length < 500) throw new Error("发音合成失败（音频为空），请稍后再试");
await ctx.blobs.put(key, bytes, { contentType: "audio/mpeg"});
}
return ctx.blobs.getUrl(key);
}

// 长文发音：按句切成 <=170 字的段逐段合成，返回全部段地址，客户端顺序播完，绝不静默截断
function splitForTts(text: string): string[] {
const clean = text.trim();
if (clean.length <= 170) return [clean];
const sentences = clean.match(/[^.!?。！？]+[.!?。！？]+|\S[^.!?。！？]*$/g) ?? [clean];
const chunks: string[] = []; let cur = "";
for (const raw of sentences) {
let sent = raw.trim();
while (sent.length > 170) { // 单句超长按词切
const cut = sent.lastIndexOf(" ", 170);
const head = sent.slice(0, cut > 40 ? cut : 170).trim();
if (cur) { chunks.push(cur); cur = ""; }
chunks.push(head); sent = sent.slice(head.length).trim();
}
if (!sent) continue;
if ((cur + " " + sent).trim().length > 170) { if (cur) chunks.push(cur); cur = sent; }
else cur = (cur + " " + sent).trim();
}
if (cur) chunks.push(cur);
return chunks.length ? chunks : [clean.slice(0, 170)];
}
async function pronounceUrls(ctx: Ctx, text: string, accent = "us", slow = false): Promise<string[]> {
const parts = splitForTts(text);
const urls: string[] = [];
for (const part of parts) urls.push(await pronounceUrl(ctx, part, accent, slow));
return urls;
}

// 新词录入即预生成读音并缓存到服务器：之后播放直接用缓存，不再每次云端获取；
// 只有新单词才走云端合成。美音正常+慢速、英音正常各一份，失败不阻塞录入。
async function warmWordAudio(ctx: Ctx, word: string): Promise<void> {
await Promise.allSettled([
pronounceUrl(ctx, word, "us", false),
pronounceUrl(ctx, word, "us", true),
pronounceUrl(ctx, word, "uk", false),
]);
}
async function warmWordsAudio(ctx: Ctx, wordsToWarm: string[]): Promise<number> {
const uniq = [...new Set(wordsToWarm.map((w) => w.trim()).filter(Boolean))];
let i = 0; let warmed = 0;
const worker = async () => {
while (i < uniq.length) {
const w = uniq[i++] as string;
await warmWordAudio(ctx, w); warmed++;
}
};
await Promise.all([worker(), worker(), worker(), worker(), worker(), worker()]);
return warmed;
}

// 间隔重复调度（：
// grade 0=不认识(Again) 1=模糊(Hard) 2=认识(Good) 3=熟练(Easy)
function initFsrs(row: WordRow): { S: number; D: number } {
const S = row.stability > 0 ? row.stability / 10
: row.mastered === 1 ? 30
: row.intervalDays > 0 ? row.intervalDays
: row.correctCount > 0 ? Math.max(1, row.streak * 2) : 0.5;
const D = row.difficulty > 0 ? row.difficulty / 10
: Math.min(10, Math.max(1, 5 + row.wrongCount * 0.6 - row.streak * 0.4 - row.correctCount * 0.1));
return { S, D };
}
function schedule(row: WordRow, grade: number, retention = 0.9) {
const now = Date.now(); const day = 86400000;
let { S, D } = initFsrs(row);
const firstReview = row.correctCount + row.wrongCount === 0 && row.stability === 0;
if (grade === 0) { S = Math.max(0.1, S * 0.3); D = Math.min(10, D + 0.8); }
else if (grade === 1) { S = Math.max(0.4, S * 1.2); D = Math.min(10, D + 0.3); }
else if (grade === 2) { S = firstReview ? 1.2 : S * (1.5 + (10 - D) * 0.12); D = Math.max(1, D - 0.1); }
else { S = firstReview ? 3.5 : S * (2.2 + (10 - D) * 0.15); D = Math.max(1, D - 0.5); }
S = Math.min(365, S);
// 记忆调度 间隔公式 I = 9S(1/R - 1)，R=目标保持率（默认90%时 I=S）
const interval = grade === 0 ? 0 : Math.min(365, Math.max(1, Math.round(9 * S * (1 / retention - 1))));
const dueAt = grade === 0 ? now + 10 * 60000 : now + interval * day;
return { intervalDays: interval, ease: row.ease, dueAt, familiarity: grade,
stability: Math.round(S * 10), difficulty: Math.round(D * 10), lastReviewAt: now };
}
async function retentionOf(ctx: Ctx): Promise<number> {
const pct = Math.min(95, Math.max(80, parseInt(await getSetting(ctx, "retention", "90"), 10) || 90));
return pct / 100;
}

async function getSetting(ctx: Ctx, key: string, fallback: string): Promise<string> {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.settings).where(eq(schema.settings.key, key));
return rows[0]?.value?? fallback;
}

// 目标词是否出现在句中（服务器逐词核验，不靠模型自报）：
// 容忍常见变形（bridges/bridge、studies/study、making/make、running/run）与不规则变形
// （went/go、made/make、is good at/be good at），但后缀只认白名单——may 不能被 maybe 蒙混，
// use 不能被 useful 蒙混。短语允许中间插程度副词（is really good with）。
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
function partPattern(p: string): string {
const clean = p.toLowerCase().replace(/[^a-z'-]/g, "");
if (!clean) return "";
const stems = new Set([clean]);
if (clean.endsWith("ies") && clean.length > 3) stems.add(clean.slice(0, -3) + "y");
if (clean.endsWith("y") && clean.length > 2) stems.add(clean.slice(0, -1) + "i"); // study->studi 匹配 studies
if (clean.endsWith("es") && clean.length > 2) stems.add(clean.slice(0, -2));
if (clean.endsWith("s") && clean.length > 1) stems.add(clean.slice(0, -1));
if (clean.endsWith("e") && clean.length > 3) stems.add(clean.slice(0, -1)); // make->mak 匹配 making
if (clean.endsWith("ing") && clean.length > 5) { stems.add(clean.slice(0, -3)); stems.add(clean.slice(0, -3) + "e");} // thing/bring 本身以 ing 结尾，词干 th/br 太短会误认 the，必须留至少3字母
if (clean.endsWith("ed") && clean.length > 4) { stems.add(clean.slice(0, -2)); stems.add(clean.slice(0, -1));} // used->us 会误认代词 us，词干至少3字母
if (/[^aeiou][aeiou][^aeiouwxy]$/.test(clean)) stems.add(clean + clean.slice(-1)); // run->runn 匹配 running
const esc = (s: string) => s.replace(/[-']/g, "\\$&");
const stemAlt = [...stems].sort((a, b) => b.length - a.length).map(esc).join("|");
const irreg = (IRREGULAR[clean] ?? []).map(esc);
const alts = [...irreg, `(?:${stemAlt})(?:s|es|d|ed|ing|er|est|ly|'s)?`];
return `(?:${alts.join("|")})`;
}
function wordPattern(word: string): string {
const tokens = word.trim().split(/\s+/).filter(Boolean);
// 占位词 sb/sth 在句中是具体的人/物（be strict with sb -> be strict with their children），按任意词匹配
const parts = tokens.map((t) => /^(sb|sth|somebody|something)$/i.test(t) ? "(?:\\S+)" : partPattern(t)).filter(Boolean);
if (!parts.length) return "";
// between and 是 between ... and ... 的简写（between the school and the park），中间允许隔词
if (tokens.length >= 2 && tokens[tokens.length - 1]?.toLowerCase() === "and") {
const head = parts.slice(0, -1).join("(?:\\s+(?:very|really|so|quite|pretty|too|just))?\\s+");
return `\\b${head}(?:\\s+\\S+){1,5}?\\s+and\\b`;
}
// 可分短语动词中间可插宾语代词（call back -> call you back、wake up -> wake him up）
const PARTICLES = ["back", "up", "down", "out", "off", "on", "in", "away", "over"];
if (tokens.length === 2 && PARTICLES.includes(tokens[1]?.toLowerCase() ?? "")) {
return `\\b${parts[0]}(?:\\s+(?:me|you|him|her|us|them|it))?\\s+${parts[1]}\\b`;
}
return `\\b${parts.join("(?:\\s+(?:very|really|so|quite|pretty|too|just))?\\s+")}\\b`;
}
function wordPresent(text: string, word: string): boolean {
const pat = wordPattern(word);
if (!pat) return false;
const matches = text.match(new RegExp(pat, "gi"));
if (!matches?.length) return false;
// 专有名词大小写也要对：目标词首字母大写（May/November/English/I）时，句中只写小写不算用上
if (/^[A-Z]/.test(word.trim())) return matches.some((m) => /^[A-Z]/.test(m));
return true;
}


// ---- ：词书/文章提词辅助 ----
const BOOK_LEVELS = ["小学", "初中", "高中", "四级", "六级", "考研"];
// 摸底估计参照量级（该水平大致词汇量级，仅作估计区间换算，界面标注为估计）
const BOOK_SCALE: Record<string, number> = { "小学": 800, "初中": 1600, "高中": 3500, "四级": 4500, "六级": 6000, "考研": 5500 };
function shuffleArr<T>(a: T[]): T[] { const r = [...a]; for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = r[i] as T; r[i] = r[j] as T; r[j] = t; } return r; }
const IRREG_REVERSE: Record<string, string> = {};
for (const [lemma, forms] of Object.entries(IRREGULAR)) for (const f of forms) IRREG_REVERSE[f] = lemma;
const STOPWORDS = new Set("the a an and or but if then else when while of at by for with about into through after over between out against during without before under around among is am are was were be been being have has had do does did will would shall should can could may might must i you he she it we they me him her us them my your his its our their this that these those there here what which who whom whose why how all any both each few more most other some such no nor not only own same so than too very just as in on to from up down off again further once".split(" "));
// 文章分词归原形：不规则形查表（went->go），规则形去后缀（studies->study, running->run, making->make 近似）
function lemmatize(tok: string): string {
let t = tok.toLowerCase().replace(/'s$/, "").replace(/'$/, "");
if (IRREG_REVERSE[t]) return IRREG_REVERSE[t] as string;
// 只做有把握的归原形，宁可保留变形也不造假词（welcomed 不变 welcom、everything 不变 everyth）；
// 加入词库时服务器识别会再归原形（making->make、welcomed->welcome）
if (t.length > 4 && t.endsWith("ies")) t = t.slice(0, -3) + "y"; // studies->study
else if (t.length > 5 && t.endsWith("ied")) t = t.slice(0, -3) + "y"; // studied->study
else if (t.length > 6 && t.endsWith("ying")) t = t.slice(0, -3); // studying->study
else if (t.length > 6 && t.endsWith("ing") && /([^aeiou])\1ing$/.test(t)) t = t.slice(0, -4); // running->run
else if (t.length > 5 && t.endsWith("ed") && /([^aeiou])\1ed$/.test(t)) t = t.slice(0, -3); // stopped->stop
else if (t.length > 3 && /(ses|xes|zes|ches|shes)$/.test(t)) t = t.slice(0, -2);
else if (t.length > 3 && t.endsWith("s") && !/(ss|us|is)$/.test(t)) t = t.slice(0, -1);
return t;
}
async function articleStats(ctx: Ctx, text: string, words: { word: string; count: number }[]) {
const db = ctx.db<typeof schema>();
const bank = await db.select().from(schema.words);
const byLower = new Map(bank.map((r) => [r.word.toLowerCase(), r]));
const totalTokens = (text.toLowerCase().match(/[a-z][a-z'-]*/g) ?? []).length;
const enriched = words.map((w) => {
const row = byLower.get(w.word.toLowerCase());
const status = STOPWORDS.has(w.word) ? "common" : row ? (row.mastered === 1 ? "mastered" : "bank") : "unknown";
return { word: w.word, count: w.count, status };
}).sort((a, b) => b.count - a.count);
const unknownTokens = enriched.filter((w) => w.status === "unknown").reduce((a, w) => a + w.count, 0);
return {
totalTokens, uniqueWords: enriched.length,
unknownWords: enriched.filter((w) => w.status === "unknown").length,
unknownRate: totalTokens ? Math.round((unknownTokens / totalTokens) * 1000) / 10 : 0,
words: enriched,
};
}

// ---- ：共享辅助 ----
// 释义部分重叠判定：干扰项释义与目标释义重叠（包含/共享过半汉字）会造成双解，必须排除
function meaningOverlap(a: string, b: string): boolean {
const clean = (s: string) => s.replace(/(^|[；;]\s*)(?:modal\s+)?(?:vt|vi|adj|adv|prep|conj|pron|num|art|interj|aux|n|v)\.\s*/g, "$1").replace(/[\s；;，,、。·/（）()]/g, "");
const x = clean(a), y = clean(b);
if (x.length < 2 || y.length < 2) return x === y && x.length > 0;
if (x.includes(y) || y.includes(x)) return true;
const setY = new Set(y.split(""));
const shared = [...new Set(x.split(""))].filter((c) => setY.has(c)).length;
return shared >= 2 && shared >= Math.min(x.length, y.length) / 2;
}
function isSynonymOf(row: WordRow, other: WordRow): boolean {
return parseArr(row.synonyms).some((s) => s.toLowerCase() === other.word.toLowerCase())
|| parseArr(other.synonyms).some((s) => s.toLowerCase() === row.word.toLowerCase());
}
// 统一记一次练习结果：客观判分更新对错数/连对/掌握/错题降级；
// 自评（flash 熟悉度卡片、root-card 词根卡片）只影响排期，绝不刷连对/掌握/错题数。
async function applyAttempt(ctx: Ctx, row: WordRow, opts: { correct: boolean; mode: string; today: string; errorKind?: string; assisted?: boolean; grade?: number }) {
const db = ctx.db<typeof schema>();
const selfRated = opts.mode === "flash" || opts.mode === "root-card";
const assisted = !!opts.assisted || selfRated;
const grade = opts.grade ?? (opts.correct ? 2 : 0);
const effGrade = opts.correct ? (assisted && !selfRated ? Math.min(grade, 1) : Math.max(grade, selfRated ? 0 : 2)) : Math.min(grade, 1);
const sched = schedule(row, effGrade, await retentionOf(ctx));
const streak = selfRated ? row.streak : !opts.correct ? 0 : assisted ? row.streak : row.streak + 1;
const mastered = selfRated ? row.mastered : !opts.correct ? 0 : !assisted && streak >= 3 && effGrade >= 2 ? 1 : row.mastered;
const wrongCount = selfRated ? row.wrongCount
: opts.correct ? (streak >= 2 && !assisted ? Math.max(0, row.wrongCount - 1) : row.wrongCount)
: row.wrongCount + 1;
await db.batch([
db.insert(schema.attempts).values({ wordId: row.id, mode: opts.mode, correct: opts.correct ? 1 : 0, day: opts.today, errorKind: opts.correct ? "" : (opts.errorKind ?? "") }),
db.update(schema.words).set({
correctCount: selfRated ? row.correctCount : row.correctCount + (opts.correct ? 1 : 0),
wrongCount, streak, mastered,
lastResult: selfRated ? row.lastResult : opts.correct ? "correct" : "wrong",
updatedAt: new Date(), ...sched,
}).where(eq(schema.words.id, row.id)),
]);
return { mastered: mastered === 1, nextDueDays: sched.intervalDays, streak };
}
function splitSentences(text: string): string[] {
// 先保护 Ms./Mr./Dr. 等缩略与小数点，逐句朗读不能把一句话切成两半
const protectedText = text.replace(/\b(Ms|Mr|Mrs|Dr|St|Prof|Sr|Jr|vs|etc)\./g, "$1\u0001").replace(/(\d)\.(\d)/g, "$1\u0001$2");
return (protectedText.match(/[^.!?]+[.!?]+["'”)]?\s*|\S[^.!?]*$/g) ?? [protectedText])
.map((s) => s.replace(/\u0001/g, ".").trim()).filter(Boolean);
}
function blankInText(text: string, word: string): string {
const pat = wordPattern(word);
if (!pat) return text;
let done = false;
return text.replace(new RegExp(pat, "gi"), (m) => { if (done) return m; done = true; return "______"; });
}
type ClozeQ = { wordId: number; word: string; sentence: string; options: string[]; answer: number; explain: string };
// 词文串学挖空题：从文中真含目标词的句子挖空，干扰项排除近义词与释义重叠（防双解），
// 优先同词性、形近（同首字母/长度相近）；词不够时选项不足如实少给，不硬凑错项。
function buildCloze(passage: string, targets: WordRow[], all: WordRow[]): ClozeQ[] {
const sentences = splitSentences(passage);
const out: ClozeQ[] = [];
for (const t of targets) {
if (!wordPresent(passage, t.word)) continue;
const sent = sentences.find((s) => wordPresent(s, t.word));
if (!sent) continue;
const blanked = blankInText(sent, t.word);
if (blanked === sent) continue;
const cand = all.filter((x) => x.id !== t.id && !isSynonymOf(t, x) && !meaningOverlap(t.meaning, x.meaning)
&& x.word.toLowerCase() !== t.word.toLowerCase())
.map((x) => ({ x, score: (x.pos && x.pos === t.pos ? 0 : 3)
+ (/^[A-Z]/.test(x.word) === /^[A-Z]/.test(t.word) ? 0 : 2) // 专有名词题优先同类大写干扰项
+ (x.word[0]?.toLowerCase() === t.word[0]?.toLowerCase() ? 0 : 1)
+ Math.abs(x.word.length - t.word.length) / 3 + Math.random() }))
.sort((a, b) => a.score - b.score).slice(0, 3).map((c) => c.x.word);
const cap = /^[A-Z]/.test(t.word);
const opts = shuffleArr([t.word, ...cand.map((w) => cap ? w.charAt(0).toUpperCase() + w.slice(1) : w)]);
out.push({ wordId: t.id, word: t.word, sentence: blanked, options: opts, answer: opts.indexOf(t.word),
explain: `${t.word} ${t.pos} ${t.meaning}${t.phonetic ? ` ${t.phonetic}` : ""}` });
if (out.length >= 12) break;
}
return out;
}
// 拼写对齐高亮：逐字母标对/错/漏/多/大小写错（
function spellingDiff(answer: string, correct: string) {
const a = answer, b = correct;
const cells: { char: string; status: string }[] = [];
const extras: string[] = [];
if (a.length === b.length) {
for (let i = 0; i < b.length; i++) {
const ac = a[i] as string, bc = b[i] as string;
cells.push({ char: bc, status: ac === bc ? "ok" : ac.toLowerCase() === bc.toLowerCase() ? "case" : "wrong" });
}
return { cells, extras };
}
// LCS 对齐找漏掉/多写的字母
const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--)
dp[i]![j] = a[i]!.toLowerCase() === b[j]!.toLowerCase() ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
let i = 0, j = 0;
while (i < a.length && j < b.length) {
if (a[i]!.toLowerCase() === b[j]!.toLowerCase()) {
cells.push({ char: b[j] as string, status: a[i] === b[j] ? "ok" : "case" }); i++; j++;
} else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) { extras.push(a[i] as string); i++; }
else { cells.push({ char: b[j] as string, status: "missing" }); j++; }
}
while (j < b.length) { cells.push({ char: b[j] as string, status: "missing" }); j++; }
while (i < a.length) { extras.push(a[i] as string); i++; }
return { cells, extras };
}
function spellingTitle(score: number, correct: number, total: number): string {
const rate = total ? correct / total : 0;
if (score >= 1800 && rate >= 0.9) return "拼写王者";
if (score >= 1200 && rate >= 0.8) return "拼写高手";
if (score >= 700 && rate >= 0.6) return "拼写达人";
if (score >= 300) return "拼写新星";
return "拼写新手";
}
const readingTargetOut = z.object({ id: z.number(), word: z.string(), meaning: z.string(), pos: z.string(), phonetic: z.string() });
const readingOut = z.object({
id: z.number(), title: z.string(), level: z.string(), theme: z.string(),
passage: z.string(), passageCn: z.string(), sentences: z.array(z.string()),
targetWords: z.array(readingTargetOut), missingWords: z.array(z.string()),
questions: z.array(z.object({ q: z.string(), options: z.array(z.string()), answer: z.number(), explain: z.string() })),
cloze: z.array(z.object({ wordId: z.number(), word: z.string(), sentence: z.string(), options: z.array(z.string()), answer: z.number(), explain: z.string() })),
score: z.number(), result: z.string(), createdAt: z.number(),
});
function readingRowOut(r: typeof schema.readings.$inferSelect): z.infer<typeof readingOut> {
const parse = <T,>(s: string, fb: T): T => { try { return JSON.parse(s) as T; } catch { return fb; } };
return { id: r.id, title: r.title, level: r.level, theme: r.theme, passage: r.passage, passageCn: r.passageCn,
sentences: splitSentences(r.passage), targetWords: parse(r.targetWords, []), missingWords: parseArr(r.missingWords),
questions: parse(r.questions, []), cloze: parse(r.cloze, []), score: r.score, result: r.result, createdAt: r.createdAt };
}

// ---- 共享辅助 ----
// 积压分流计算（getRescueQueue 与首页复习提醒共用同一口径，防两处数字对不上）
function computeRescue(rows: WordRow[], today: string) {
const endToday = new Date(`${today}T23:59:59`).getTime();
const now = Date.now();
const backlogRows = rows.filter((r) => r.mastered !== 1 && r.dueAt <= endToday);
const examW: Record<string, number> = { "高": 12, "中": 6, "低": 0 };
const freqW: Record<string, number> = { "核心1000": 8, "核心2000": 6, "核心3000": 4, "核心5000": 2, "5000+": 0 };
return backlogRows.map((r) => {
const overdueDays = Math.max(0, Math.floor((now - r.dueAt) / 86400000));
const reviewed = r.correctCount + r.wrongCount > 0;
const R = (() => {
if (r.stability > 0 && r.lastReviewAt > 0) return retrievability(r);
const { S } = initFsrs(r);
const last = r.lastReviewAt || (r.intervalDays > 0 ? Math.max(0, r.dueAt - r.intervalDays * 86400000) : r.createdAt.getTime());
const t = Math.max(0, (now - last) / 86400000);
return Math.round(100 / (1 + t / (9 * Math.max(0.1, S))));
})();
const score = Math.round(((100 - R) + Math.min(overdueDays, 30) * 1.5 + Math.min(r.wrongCount, 10) * 4
+ (examW[r.examFreq] ?? 3) + (freqW[r.freqBand] ?? 2)) * 10) / 10;
const tier = (R <= 70 || overdueDays >= 7 || r.wrongCount >= 3) ? "优先"
: (R <= 88 || overdueDays >= 2 || r.wrongCount >= 1 || r.examFreq === "高") ? "今日优先" : "可缓";
const reasons: string[] = [`记得概率约${R}%`];
if (overdueDays > 0) reasons.push(`逾期${overdueDays}天`);
if (r.wrongCount > 0) reasons.push(`错过${r.wrongCount}次`);
if (r.examFreq) reasons.push(`考频${r.examFreq}`);
if (r.freqBand) reasons.push(r.freqBand);
if (!reviewed) reasons.push("还没练过");
return { r, R, overdueDays, score, tier, reason: reasons.join(" · ") };
}).sort((a, b) => b.score - a.score || a.R - b.R || b.overdueDays - a.overdueDays || a.r.id - b.r.id);
}
// 释义剥词性前缀（与客户端 meaningOf 同一规则，选项/题面不重复带词性）
function stripPosPrefix(meaning: string): string {
const cleaned = meaning.replace(/(^|[；;]\s*)(?:modal\s+)?(?:vt|vi|adj|adv|prep|conj|pron|num|art|interj|aux|n|v)\.\s*/g, "$1").trim();
return cleaned || meaning;
}
// 干扰项挑选：同词性优先，排除近义词、释义重叠（防双解）、同标签重复；选项不足如实少给
function pickDistractors(target: WordRow, all: WordRow[], n: number, labelOf: (r: WordRow) => string, excludeLabels: string[] = []): WordRow[] {
const seen = new Set([labelOf(target).toLowerCase(), ...excludeLabels.map((s) => s.toLowerCase())]);
const cand = all.filter((x) => {
if (x.id === target.id) return false;
if (isSynonymOf(target, x)) return false;
if (meaningOverlap(target.meaning, x.meaning)) return false;
const label = labelOf(x).toLowerCase();
if (!label || seen.has(label)) return false;
seen.add(label);
return true;
}).map((x) => ({ x, score: (x.pos && x.pos === target.pos ? 0 : 3)
+ (/^[A-Z]/.test(x.word) === /^[A-Z]/.test(target.word) ? 0 : 2)
+ Math.abs(x.word.length - target.word.length) / 4 + Math.random() }))
.sort((a, b) => a.score - b.score).slice(0, n).map((c) => c.x);
return cand;
}
// 难词判定（练过多次还反复忘才算难词，不是错一次就上榜）
const HARD_CRITERIA = "难词判定标准（按练习记录自动筛选）：未掌握，且满足任一——①累计答错≥3次且练过≥4次、正确率<70%；②当前错题本错次≥3；③练过≥6次、答错≥2次且记得概率≤60%。定向小练连对4题且至少通过3种题型（辨析/看义/拼写/听辨/挖空）才毕业移出清单（「已掌握」标记仍按全站连对3次规则，与难词毕业是两个标准）；答错连对清零、进错题本提前到期。预备难词=已练过、未上榜、记得概率最低的词，可手动加入攻坚。";
type AttStat = { total: number; wrongs: number; lastWrongAt: number };
function attStats(atts: { wordId: number; correct: number; createdAt: Date }[]): Map<number, AttStat> {
const m = new Map<number, AttStat>();
for (const a of atts) {
const s = m.get(a.wordId) ?? { total: 0, wrongs: 0, lastWrongAt: 0 };
s.total++;
if (a.correct === 0) { s.wrongs++; s.lastWrongAt = Math.max(s.lastWrongAt, a.createdAt.getTime()); }
m.set(a.wordId, s);
}
return m;
}
function hardReason(r: WordRow, st: AttStat | undefined): string {
if (r.mastered === 1 || !st) return "";
const acc = st.total ? Math.round(((st.total - st.wrongs) / st.total) * 100) : 100;
const R = retrievability(r);
if (st.wrongs >= 3 && st.total >= 4 && acc < 70) return `练过${st.total}次错了${st.wrongs}次，正确率${acc}%`;
if (r.wrongCount >= 3) return `错题本里已错${r.wrongCount}次`;
if (st.total >= 6 && st.wrongs >= 2 && R <= 60) return `练过${st.total}次仍错${st.wrongs}次，记得概率约${R}%`;
return "";
}
// 同步难词清单：新达标的自动上榜；已毕业/已移出的若之后又反复答错（≥2次）重新上榜攻坚
async function syncHardWords(ctx: Ctx) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.words);
const atts = await db.select().from(schema.attempts);
const stats = attStats(atts);
const existing = await db.select().from(schema.hardWords);
const byId = new Map(existing.map((h) => [h.wordId, h]));
const now = Date.now();
for (const r of rows) {
const reason = hardReason(r, stats.get(r.id));
const h = byId.get(r.id);
if (!h && reason) {
await db.insert(schema.hardWords).values({ wordId: r.id, status: "active", createdAt: now, updatedAt: now });
} else if (h && h.status !== "active" && reason) {
const st = stats.get(r.id);
const wrongsAfter = atts.filter((a) => a.wordId === r.id && a.correct === 0 && a.createdAt.getTime() > h.updatedAt).length;
if (st && wrongsAfter >= 2) {
await db.update(schema.hardWords).set({ status: "active", streak: 0, kindsDone: "[]", graduatedAt: 0, updatedAt: now })
.where(eq(schema.hardWords.wordId, r.id));
}
}
}
const hard = await db.select().from(schema.hardWords);
return { rows, atts, stats, hard };
}
const HARD_CAUSES = ["形近混淆", "义近混淆", "拼写易错", "重音发音", "搭配介词", "词义记不住", "其他"];
function speedTitle(score: number, correct: number, answered: number): string {
const rate = answered ? correct / answered : 0;
if (score >= 1500 && rate >= 0.9) return "极速王者";
if (score >= 1000 && rate >= 0.8) return "极速高手";
if (score >= 600 && rate >= 0.6) return "极速达人";
if (score >= 300) return "极速新星";
return "极速新手";
}
type SpeedQ = { wordId: number; kind: string; prompt: string; pos: string; phonetic: string; options: string[]; answer: number; audioUrl: string };
// 极速题面：看词选义给单词+词性+音标、选项是释义；听音选词只给服务器音频、选项是单词
// （不露目标词拼写/释义/音标；目标词首字母大写时选项统一大写首字母，防大小写泄答案）
async function buildSpeedQ(ctx: Ctx, target: WordRow, all: WordRow[], kind: string, accent: string): Promise<SpeedQ> {
if (kind === "listen") {
const cap = /^[A-Z]/.test(target.word);
const label = (w: string) => cap ? w.charAt(0).toUpperCase() + w.slice(1) : w;
const distractors = pickDistractors(target, all, 3, (r) => label(r.word)).map((r) => label(r.word));
const options = shuffleArr([label(target.word), ...distractors]);
return { wordId: target.id, kind, prompt: "", pos: "", phonetic: "", options,
answer: options.indexOf(label(target.word)), audioUrl: await pronounceUrl(ctx, target.word, accent) };
}
const distractors = pickDistractors(target, all, 3, (r) => stripPosPrefix(r.meaning)).map((r) => stripPosPrefix(r.meaning));
const options = shuffleArr([stripPosPrefix(target.meaning), ...distractors]);
return { wordId: target.id, kind: "word", prompt: target.word, pos: target.pos, phonetic: target.phonetic,
options, answer: options.indexOf(stripPosPrefix(target.meaning)), audioUrl: "" };
}
const speedQOut = z.object({ wordId: z.number(), kind: z.string(), prompt: z.string(), pos: z.string(), phonetic: z.string(), options: z.array(z.string()), audioUrl: z.string() });
const pubSpeedQ = (q: SpeedQ) => ({ wordId: q.wordId, kind: q.kind, prompt: q.prompt, pos: q.pos, phonetic: q.phonetic, options: q.options, audioUrl: q.audioUrl });

// 翻译研判：出题（词库自动/自由选词/按级别拓展词）→ 用户翻译 → 逐项研判解析。
// 题目与参考译文存 study_records(kind=translation)，参考译文答前不下发，防泄答案。
const transTargetOut = z.object({
word: z.string(), meaning: z.string(), pos: z.string(), phonetic: z.string(),
inBank: z.boolean(), wordId: z.number(),
});
type TransTarget = z.infer<typeof transTargetOut>;
const transResultOut = z.object({
score: z.number(), verdict: z.string(), meaningMatch: z.number(), summary: z.string(),
issues: z.array(z.object({
type: z.string(), sourcePart: z.string(), yourPart: z.string(),
explain: z.string(), fix: z.string(),
})),
wordChecks: z.array(z.object({ word: z.string(), status: z.string(), note: z.string() })),
structure: z.string(), keyPoints: z.array(z.string()),
reference: z.string(), alternative: z.string(), tip: z.string(),
});
type TransResult = z.infer<typeof transResultOut>;
type TransPayload = {
direction: string; source: string; level: string; theme: string;
prompt: string; reference: string; targets: TransTarget[]; missingWords: string[];
answer: string; result: TransResult | null;
};

// ---- 学习路径：按考试分级（低级优先）+ 词频（高频优先）+ 考频把词库编成由易到难的单元 ----
// 完成度以已掌握为准；解锁看前一单元已掌握过半或已练八成。到期词与错词永远可练，
// 路径只是顺序引导，绝不把到期复习锁死。进度由词库掌握/到期状态实时算出并存服务器，刷新不丢。
const LEVEL_RANK: Record<string, number> = { "小学": 0, "初中": 1, "高中": 2, "四级": 3, "六级": 4, "考研": 5, "雅思": 6, "托福": 7, "GRE": 8 };
const LEVEL_NAMES = ["小学", "初中", "高中", "四级", "六级", "考研", "雅思", "托福", "GRE"];
function levelRankOf(r: WordRow): number {
const parts = `${r.level}/${r.examLevels}`.split("/").map((s) => s.trim()).filter(Boolean);
const ranks = parts.map((p) => LEVEL_RANK[p]).filter((x): x is number => x !== undefined);
return ranks.length ? Math.min(...ranks) : 4;
}
function freqRankOf(r: WordRow): number {
return ({ "核心1000": 0, "核心2000": 1, "核心3000": 2, "核心5000": 3, "5000+": 4 } as Record<string, number>)[r.freqBand] ?? 5;
}
type PathUnit = {
index: number; name: string; levelLabel: string; total: number; mastered: number; practiced: number;
due: number; wrong: number; completion: number; status: string; locked: boolean; practicable: boolean;
wordIds: number[];
words: { id: number; word: string; meaning: string; pos: string; phonetic: string; mastered: boolean; due: boolean; wrongCount: number; streak: number }[];
};
function buildLearningPath(rows: WordRow[], today: string): { units: PathUnit[]; currentUnit: number; completedUnits: number } {
const endToday = new Date(`${today}T23:59:59`).getTime();
const sorted = [...rows].sort((a, b) =>
levelRankOf(a) - levelRankOf(b)
|| freqRankOf(a) - freqRankOf(b)
|| (a.examFreq === "高" ? 0 : a.examFreq === "中" ? 1 : 2) - (b.examFreq === "高" ? 0 : b.examFreq === "中" ? 1 : 2)
|| a.word.length - b.word.length || a.id - b.id);
const unitCount = Math.max(1, Math.ceil(sorted.length / 12));
const baseSize = Math.floor(sorted.length / unitCount);
const extra = sorted.length % unitCount;
const groups: WordRow[][] = [];
let at = 0;
for (let i = 0; i < unitCount; i++) {
const size = baseSize + (i < extra ? 1 : 0);
groups.push(sorted.slice(at, at + size)); at += size;
}
const stageWord = (avgFreq: number) => avgFreq <= 0.6 ? "核心" : avgFreq <= 1.6 ? "常用" : avgFreq <= 2.6 ? "进阶" : "拓展";
let prevUnlocked = true;
let currentUnit = -1;
const units: PathUnit[] = groups.map((g, i) => {
const total = g.length;
const mastered = g.filter((r) => r.mastered === 1).length;
const practiced = g.filter((r) => r.correctCount + r.wrongCount > 0).length;
const due = g.filter((r) => r.mastered !== 1 && r.dueAt <= endToday).length;
const wrong = g.filter((r) => r.mastered !== 1 && r.wrongCount > 0).length;
const completion = total ? Math.round((mastered / total) * 100) : 0;
const done = total > 0 && mastered >= Math.ceil(total * 0.8);
const locked = !done && !prevUnlocked;
const status = done ? "已完成" : locked ? "未解锁" : "进行中";
if (status === "进行中" && currentUnit < 0) currentUnit = i;
// 下一单元解锁：本单元已掌握过半，或已练八成（先走完一遍再回头巩固，不卡死在第一单元）
prevUnlocked = done || (total > 0 && (mastered >= total / 2 || practiced >= total * 0.8));
const ranks = g.map(levelRankOf).sort((a, b) => a - b);
const medianRank = ranks[Math.floor(ranks.length / 2)] ?? 4;
const avgFreq = total ? g.reduce((s, r) => s + freqRankOf(r), 0) / total : 0;
const levelLabel = LEVEL_NAMES[medianRank] ?? "通用";
return {
index: i, name: `${levelLabel}${stageWord(avgFreq)}`, levelLabel, total, mastered, practiced, due, wrong,
completion, status, locked,
// 到期词和错词永远可练：未解锁单元只要有到期/错词就能先练，不锁死复习
practicable: !locked || due > 0 || wrong > 0,
wordIds: g.map((r) => r.id),
words: g.map((r) => ({ id: r.id, word: r.word, meaning: stripPosPrefix(r.meaning), pos: r.pos, phonetic: r.phonetic, mastered: r.mastered === 1, due: r.mastered !== 1 && r.dueAt <= endToday, wrongCount: r.wrongCount, streak: r.streak })),
};
});
if (currentUnit < 0) currentUnit = units.findIndex((u) => u.status !== "已完成");
return { units, currentUnit, completedUnits: units.filter((u) => u.status === "已完成").length };
}

// ---- 联想记忆钩子：谐音 + 画面场景 + 联想句，批量生成并缓存进词条 ----
// 钩子是记忆法不是词源；月份/星期/专有名词不适合谐音时只给场景联想。
const HOOK_RULE = "联想记忆钩子要求：1) hookSound 谐音必须贴近英文真实发音（对照音标），谐音成一句中文短语，朗朗上口，如 ambulance「俺不能死」、panda「盼达」；月份、星期、国家、节日等专有名词不适合谐音，hookSound 留空，不要硬凑。2) hookScene 一句话具体夸张的画面，把谐音演出来并带出词义。3) hookStory 把谐音、画面、中文释义串成一句完整联想句，读一遍记住词义。4) 这是记忆法，不是词源：不要写「源自/来自某语言」之类考证，不要编造词源。5) 释义必须与给定释义一致，不要串义。";
async function generateHooksFor(ctx: Ctx, rows: WordRow[]): Promise<{ done: WordRow[]; failed: string[] }> {
const db = ctx.db<typeof schema>();
const hookSchema = z.object({ items: z.array(z.object({
word: z.string(),
hookSound: z.string().describe("谐音中文短语，贴近真实发音；专有名词不适合谐音留空"),
hookScene: z.string().describe("一句话具体夸张的画面场景，把谐音和词义演出来"),
hookStory: z.string().describe("把谐音、画面、释义串起来的一句联想记忆句"),
})).min(1).max(8) });
const batches: WordRow[][] = [];
for (let i = 0; i < rows.length; i += 3) batches.push(rows.slice(i, i + 3));
const done: WordRow[] = []; const failed: string[] = [];
let bi = 0;
const worker = async () => {
while (bi < batches.length) {
const batch = batches[bi++] as WordRow[];
try {
const out = await ctx.inference.complete(
`给中文学习者为这些英文单词编联想记忆钩子（word 字段原样回填）：\n${batch.map((r) => `- ${r.word} ${r.phonetic} ${r.pos} ${stripPosPrefix(r.meaning)}`).join("\n")}\n${HOOK_RULE}${CAP_RULE}`,
{ schema: hookSchema, timeout_secs: 60 },
);
const byWord = new Map(out.items.map((it) => [it.word.trim().toLowerCase(), it]));
for (const row of batch) {
const it = byWord.get(row.word.toLowerCase());
const story = fixCaseInText((it?.hookStory ?? "").trim());
const scene = fixCaseInText((it?.hookScene ?? "").trim());
if (!it || story.length < 8 || scene.length < 4) { failed.push(row.word); continue; }
const hookSound = (it.hookSound ?? "").trim().slice(0, 60);
await db.update(schema.words).set({ hookSound, hookScene: scene, hookStory: story, updatedAt: new Date() }).where(eq(schema.words.id, row.id));
done.push({ ...row, hookSound, hookScene: scene, hookStory: story });
}
} catch { for (const row of batch) failed.push(row.word); }
}
};
await Promise.all([worker(), worker()]);
return { done, failed };
}

// ---- 句子听写：逐词对齐判分（对/错/漏/多/大小写），标点不计分 ----
function dictationTokens(text: string): string[] {
return text.match(/[A-Za-z]+(?:'[A-Za-z]+)?|\d+(?:[.,]\d+)?/g) ?? [];
}
type DictCell = { expected: string; got: string; status: string; note: string };
function caseNote(expected: string, index: number): string {
const lower = expected.toLowerCase();
if (index === 0) return "句首字母要大写";
if (lower === "i") return "代词 I 必须大写";
if (MONTHS[lower] || WEEKDAYS[lower]) return "月份/星期首字母要大写";
if (PROPER[lower]) return "专有名词首字母要大写";
if (/^[A-Z]/.test(expected)) return "这里首字母要大写";
return "普通单词小写，不要大写首字母";
}
function gradeDictation(en: string, answer: string): { cells: DictCell[]; correct: number; total: number; caseErrors: number; extras: number; accuracy: number } {
const exp = dictationTokens(en);
const got = dictationTokens(answer);
// 词级编辑对齐：匹配(忽略大小写)=0，替换/漏/多=1，回溯得到逐词对错
const n = exp.length, m = got.length;
const dp: number[][] = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
const same = (exp[i - 1] as string).toLowerCase() === (got[j - 1] as string).toLowerCase();
dp[i]![j] = Math.min((dp[i - 1]![j - 1] as number) + (same ? 0 : 1), (dp[i - 1]![j] as number) + 1, (dp[i]![j - 1] as number) + 1);
}
const rev: DictCell[] = [];
let i = n, j = m;
while (i > 0 || j > 0) {
if (i > 0 && j > 0) {
const e = exp[i - 1] as string, g = got[j - 1] as string;
const same = e.toLowerCase() === g.toLowerCase();
if (dp[i]![j] === (dp[i - 1]![j - 1] as number) + (same ? 0 : 1)) {
rev.push(same
? (e === g ? { expected: e, got: g, status: "ok", note: "" } : { expected: e, got: g, status: "case", note: caseNote(e, i - 1) })
: { expected: e, got: g, status: "wrong", note: "" });
i--; j--; continue;
}
}
if (i > 0 && dp[i]![j] === (dp[i - 1]![j] as number) + 1) {
rev.push({ expected: exp[i - 1] as string, got: "", status: "missing", note: "" }); i--; continue;
}
rev.push({ expected: "", got: got[j - 1] as string, status: "extra", note: "" }); j--;
}
const cells = rev.reverse();
const correct = cells.filter((c) => c.status === "ok").length;
return {
cells, correct, total: n,
caseErrors: cells.filter((c) => c.status === "case").length,
extras: cells.filter((c) => c.status === "extra").length,
accuracy: n ? Math.round((correct / n) * 100) : 0,
};
}
// 句中出现的词库词（长短语优先，短词被长短语包含时不重复算，如 listen to 里的 listen）
function dictationTargets(en: string, rows: WordRow[]): WordRow[] {
const matched = rows.filter((r) => wordPresent(en, r.word))
.sort((a, b) => b.word.length - a.word.length);
const kept: WordRow[] = [];
for (const r of matched) {
const toks = r.word.toLowerCase().split(/\s+/);
const covered = kept.some((k) => {
const kt = k.word.toLowerCase().split(/\s+/);
return toks.every((t) => kt.includes(t));
});
if (!covered) kept.push(r);
}
return kept.slice(0, 12);
}
const dictCellOut = z.object({ expected: z.string(), got: z.string(), status: z.string(), note: z.string() });
const dictTargetOut = z.object({
wordId: z.number(), word: z.string(), pos: z.string(), phonetic: z.string(), meaning: z.string(),
hookStory: z.string(), status: z.string(),
});


// ---- 语境辨析：多义辨析（词在句中是哪个意思）+ 搭配辨析（跟谁搭配才成立）----
// 题目全文与答案只存服务器，答前只下发题面：多义题目标词可见（给音标/发音，不给词性以免泄义），
// 搭配题只给挖空句与选项；中文翻译、整句朗读、讲解、其他义项、联想钩子全部答后解锁。
// 生成后逐题校验：目标词真在句中、选项去重且不近义双解、正确项在选项中、挖空能还原原句，
// 校验不过丢弃换词重出，绝不下发假题。
type CtxKind = "sense" | "collocation";
type CtxQ = {
wordId: number; kind: CtxKind; word: string; phonetic: string; pos: string; meaning: string;
sentence: string; sentenceCn: string; blanked: string; targetForm: string;
options: string[]; answer: number; explain: string;
senses: { pos: string; meaning: string }[];
contrasts: { phrase: string; meaning: string; note: string }[];
};
type CtxState = {
questions: CtxQ[]; idx: number;
results: { wordId: number; kind: string; correct: boolean; chosen: number }[];
target: number; mode: string; usedWordIds: number[]; failRounds: number;
};
const ctxQOut = z.object({
kind: z.string(), word: z.string(), phonetic: z.string(),
sentence: z.string(), targetForm: z.string(), options: z.array(z.string()),
index: z.number(), total: z.number(),
});
function pubCtxQ(q: CtxQ, index: number, total: number): z.infer<typeof ctxQOut> {
return q.kind === "sense"
? { kind: q.kind, word: q.word, phonetic: q.phonetic, sentence: q.sentence, targetForm: q.targetForm, options: q.options, index, total }
: { kind: q.kind, word: "", phonetic: "", sentence: q.blanked, targetForm: "", options: q.options, index, total };
}
const normOpt = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
function senseOverlap(a: string, b: string): boolean {
const clean = (s: string) => stripPosPrefix(s).replace(/[\s；;，,、。·/（）()]/g, "");
const x = clean(a), y = clean(b);
if (!x || !y) return true;
if (x === y || x.includes(y) || y.includes(x)) return true;
const setY = new Set(y.split(""));
const shared = [...new Set(x.split(""))].filter((c) => setY.has(c)).length;
return shared >= 2 && shared >= Math.min(x.length, y.length) * 0.6;
}
function optionsValid(opts: string[]): boolean {
if (opts.length !== 4) return false;
const seen = new Set<string>();
for (const o of opts) {
const n = normOpt(o);
if (!n || o.length > 40 || seen.has(n)) return false;
seen.add(n);
}
return true;
}
// 选项大小写防泄：句首空全部首字母大写；句中只有一个大写开头时统一，避免「唯一大写=答案」
function normalizeOptionCase(opts: string[], blankAtStart: boolean): string[] {
const capFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const lowFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
if (blankAtStart) return opts.map(capFirst);
const capCount = opts.filter((o) => /^[A-Z]/.test(o)).length;
if (capCount === 1) {
const only = opts.find((o) => /^[A-Z]/.test(o)) ?? "";
const firstTok = (only.split(/\s+/)[0] ?? "").toLowerCase().replace(/[^a-z'-]/g, "");
// 专有名词不能小写化，那就把其余选项首字母也大写，同样不泄
if (PROPER[firstTok] || MONTHS[firstTok] || WEEKDAYS[firstTok] || /^[A-Z]{2,}/.test(only)) return opts.map(capFirst);
return opts.map((o) => (/^[A-Z]/.test(o) ? lowFirst(o) : o));
}
if (capCount === 3) return opts.map(capFirst);
return opts;
}
const senseItemSchema = z.object({
word: z.string(),
sentence: z.string().describe("一句自然英文，目标词（或其变形/短语变形）在句中出现，语境能明确判断它在此句的意思"),
sentenceCn: z.string().describe("整句中文翻译"),
targetForm: z.string().describe("目标词在句中的实际形式，原样抄句中出现的那串词"),
correctMeaning: z.string().describe("目标词在此句中的中文意思，简洁，不带词性标记"),
distractors: z.array(z.string()).min(3).max(4).describe("3个干扰义项：优先该词的其他真实义项，不足时用相近但不合此句的意思；绝不能与正确义项同义或近义，绝不能在此句中也成立；不带词性标记"),
senses: z.array(z.object({ pos: z.string(), meaning: z.string() })).min(2).max(4).describe("该词3-4个常用义项（词性+中文意思），包含本题正确义项"),
explain: z.string().describe("讲解一两句（70字内）：句中哪些词提示了这个意思，其他义项为什么不合此句"),
posInSentence: z.string().describe("目标词在此句中的词性，如 n. / v. / adj."),
});
const collocationItemSchema = z.object({
word: z.string(),
sentence: z.string().describe("一句自然英文，句中用到目标词的一个常用搭配/短语"),
sentenceCn: z.string().describe("整句中文翻译"),
blanked: z.string().describe("把句中搭配部分挖空后的句子：挖空处写 ______，其余与原句一字不差"),
correctOption: z.string().describe("填回空里能还原原句的正确搭配（带句中实际动词形式，如 is good at）"),
distractors: z.array(z.string()).min(3).max(4).describe("3个易混搭配干扰项：与正确项同形状（动词形式相同，只差介词/搭配词，如 is good with），但在此句中不成立；绝不能出现在此句中也说得通的搭配"),
contrasts: z.array(z.object({ phrase: z.string(), meaning: z.string(), note: z.string() })).min(3).max(5)
.describe("4个搭配逐个对比，顺序为正确项在前、干扰项按上面顺序在后；phrase 写词典形式（如 be good at），meaning 中文意思，note 一句话说清适用对象与区别（30字内）"),
explain: z.string().describe("讲解一两句（70字内）：为什么此句只能用正确搭配，其他搭配为什么不合"),
});
function validateSense(row: WordRow, it: z.infer<typeof senseItemSchema>): CtxQ | null {
const sentence = fixCaseInText(it.sentence.trim());
const targetForm = it.targetForm.trim();
const correct = stripPosPrefix(it.correctMeaning.trim());
if (!sentence || !targetForm || !correct) return null;
const wc = sentence.split(/\s+/).length;
if (wc < 4 || wc > 32) return null;
if (!wordPresent(sentence, row.word)) return null;
if (!sentence.toLowerCase().includes(targetForm.toLowerCase())) return null;
// 目标形式必须是目标词的真变形，不是句中随便一个词
const pat = wordPattern(row.word);
if (!pat || !new RegExp(`^${pat}$`, "i").test(targetForm)) return null;
if (!/[\u4e00-\u9fff]/.test(it.sentenceCn) || it.explain.trim().length < 10) return null;
const distractors: string[] = [];
for (const d of it.distractors) {
const t = stripPosPrefix(d.trim());
if (!t || senseOverlap(t, correct)) continue;
if (distractors.some((x) => senseOverlap(x, t))) continue;
distractors.push(t);
if (distractors.length >= 3) break;
}
if (distractors.length < 3) return null;
const senses = it.senses
.map((s) => ({ pos: s.pos.trim(), meaning: stripPosPrefix(s.meaning.trim()) }))
.filter((s) => s.meaning)
.filter((s, i, arr) => arr.findIndex((x) => normOpt(x.meaning) === normOpt(s.meaning)) === i)
.slice(0, 6);
if (senses.length < 2) return null;
if (!senses.some((s) => senseOverlap(s.meaning, correct))) {
senses.unshift({ pos: it.posInSentence.trim() || row.pos, meaning: correct });
}
const options = shuffleArr([correct, ...distractors]);
if (!optionsValid(options)) return null;
return {
wordId: row.id, kind: "sense", word: row.word, phonetic: row.phonetic,
pos: it.posInSentence.trim() || row.pos, meaning: stripPosPrefix(row.meaning),
sentence, sentenceCn: fixCaseInText(it.sentenceCn.trim()), blanked: "", targetForm,
options, answer: options.indexOf(correct), explain: fixCaseInText(it.explain.trim()),
senses, contrasts: [],
};
}
function validateCollocation(row: WordRow, it: z.infer<typeof collocationItemSchema>): CtxQ | null {
const sentence = fixCaseInText(it.sentence.trim());
const blankedRaw = fixCaseInText(it.blanked.trim());
const correct = it.correctOption.trim();
if (!sentence || !blankedRaw || !correct) return null;
const wc = sentence.split(/\s+/).length;
if (wc < 4 || wc > 32) return null;
if (!wordPresent(sentence, row.word)) return null;
const blanks = blankedRaw.match(/_{3,}/g) ?? [];
if (blanks.length !== 1) return null;
const blanked = blankedRaw.replace(/_{3,}/, "______");
const rebuilt = blanked.replace("______", correct).replace(/\s+/g, " ").trim();
const normSent = (s: string) => s.replace(/\s+/g, " ").trim().replace(/[.。]+$/, "").toLowerCase();
if (normSent(rebuilt) !== normSent(sentence)) return null;
if (!/[\u4e00-\u9fff]/.test(it.sentenceCn) || it.explain.trim().length < 10) return null;
const distractors: string[] = [];
for (const d of it.distractors) {
const t = d.trim();
if (!t || normOpt(t) === normOpt(correct)) continue;
if (distractors.some((x) => normOpt(x) === normOpt(t))) continue;
distractors.push(t);
if (distractors.length >= 3) break;
}
if (distractors.length < 3) return null;
const contrasts = it.contrasts
.map((c) => ({ phrase: fixCaseInText(c.phrase.trim()), meaning: c.meaning.trim(), note: fixCaseInText(c.note.trim()) }))
.filter((c) => c.phrase && c.meaning && c.note)
.filter((c, i, arr) => arr.findIndex((x) => normOpt(x.phrase) === normOpt(c.phrase)) === i)
.slice(0, 4);
if (contrasts.length < 4) return null;
const blankAtStart = blanked.trimStart().startsWith("______");
const normalized = normalizeOptionCase([correct, ...distractors], blankAtStart);
const options = shuffleArr(normalized);
if (!optionsValid(options)) return null;
return {
wordId: row.id, kind: "collocation", word: row.word, phonetic: row.phonetic, pos: row.pos,
meaning: stripPosPrefix(row.meaning),
sentence, sentenceCn: fixCaseInText(it.sentenceCn.trim()), blanked, targetForm: correct,
options, answer: options.indexOf(normalized[0] as string), explain: fixCaseInText(it.explain.trim()),
senses: [], contrasts,
};
}
async function genContextChunk(ctx: Ctx, picks: { row: WordRow; kind: CtxKind }[]): Promise<Map<number, CtxQ>> {
const out = new Map<number, CtxQ>();
const sensePicks = picks.filter((p) => p.kind === "sense");
const colPicks = picks.filter((p) => p.kind === "collocation");
const jobs: Promise<void>[] = [];
for (let i = 0; i < sensePicks.length; i += 3) {
const chunk = sensePicks.slice(i, i + 3);
jobs.push((async () => {
try {
const res = await ctx.inference.complete(
`为中文学习者出「多义辨析」题（word 字段原样回填，每词一题）：\n${chunk.map((p) => `- ${p.row.word} ${p.row.phonetic} ${p.row.pos} 已知释义：${stripPosPrefix(p.row.meaning)}${parseArr(p.row.collocations).length ? `；常用搭配：${parseArr(p.row.collocations).join("、")}` : ""}`).join("\n")}\n要求：每题一句自然英文，目标词或其变形在句中出现一次，语境明确锁定一个意思（优先选与已知释义不同或容易混淆、且是日常与考试常用义项来考，不要生僻专业义（如几何法线、拍卖术语这类），如 cool 的凉爽/酷/冷静、club 的俱乐部/社团、be good at 与 be good with 的对象区别）；问该词在此句中的意思。干扰义项优先该词其他真实义项，绝不与正确义项同义近义、绝不在此句也成立。senses 给该词常用义项清单。explain 讲清句中提示词与其他义项为什么不合。${CAP_RULE}`,
{ schema: z.object({ items: z.array(senseItemSchema).min(1).max(6) }), timeout_secs: 60 },
);
const byWord = new Map(res.items.map((it) => [it.word.trim().toLowerCase(), it]));
for (const p of chunk) {
const it = byWord.get(p.row.word.toLowerCase());
if (!it) continue;
const q = validateSense(p.row, it);
if (q) out.set(p.row.id, q);
}
} catch { /* 本批失败由上层换词重出 */ }
})());
}
for (let i = 0; i < colPicks.length; i += 3) {
const chunk = colPicks.slice(i, i + 3);
jobs.push((async () => {
try {
const res = await ctx.inference.complete(
`为中文学习者出「搭配辨析」题（word 字段原样回填，每词一题）：\n${chunk.map((p) => `- ${p.row.word} ${p.row.phonetic} ${p.row.pos} ${stripPosPrefix(p.row.meaning)}${parseArr(p.row.collocations).length ? `；已知搭配：${parseArr(p.row.collocations).join("、")}` : ""}`).join("\n")}\n要求：每题选目标词一个常用搭配出句挖空，正面对比易混搭配（如 be good at 擅长某事 与 be good with 善于应付某人/某物、be strict with sb 与 be strict in sth 这类介词与适用对象之别）。句子语境必须让四个选项里只有一个成立（靠空后对象/语境判定），干扰项与正确项同形状只差介词或搭配词，绝不能有第二个也说得通的。blanked 只把搭配部分换成 ______，其余与原句一字不差，correctOption 填回能还原原句。contrasts 逐个讲清四个搭配的意思、适用对象与区别。${CAP_RULE}`,
{ schema: z.object({ items: z.array(collocationItemSchema).min(1).max(6) }), timeout_secs: 60 },
);
const byWord = new Map(res.items.map((it) => [it.word.trim().toLowerCase(), it]));
for (const p of chunk) {
const it = byWord.get(p.row.word.toLowerCase());
if (!it) continue;
const q = validateCollocation(p.row, it);
if (q) out.set(p.row.id, q);
}
} catch { /* 本批失败由上层换词重出 */ }
})());
}
await Promise.all(jobs);
return out;
}
function contextCandidates(rows: WordRow[], hardIds: Set<number>, kind: CtxKind): WordRow[] {
const now = Date.now();
return rows.map((r) => {
let s = Math.random() * 12;
if (hardIds.has(r.id)) s += 50;
s += Math.min(r.wrongCount, 6) * 8;
if (r.mastered !== 1 && r.dueAt <= now) s += 20;
if (r.mastered === 1) s -= 30;
if (kind === "sense") {
if (stripPosPrefix(r.meaning).split(/[；;]/).filter(Boolean).length > 1) s += 15;
if (r.pos.includes("/")) s += 10;
if (r.word.includes(" ")) s += 4;
} else {
if (r.word.includes(" ")) s += 25;
if (parseArr(r.collocations).length > 0) s += 15;
if (/^(v|adj|prep)/.test(r.pos.trim())) s += 5;
}
return { r, s };
}).sort((a, b) => b.s - a.s).map((x) => x.r);
}
async function buildContextQuestions(ctx: Ctx, rows: WordRow[], hardIds: Set<number>, mode: string, count: number, startIndex = 0, excludeIds: number[] = []): Promise<CtxQ[]> {
const kinds: CtxKind[] = Array.from({ length: count + 1 }, (_, i) => {
const pos = startIndex + i;
return mode === "sense" ? "sense" : mode === "collocation" ? "collocation" : pos % 2 === 0 ? "sense" : "collocation";
});
const pools: Record<CtxKind, WordRow[]> = {
sense: contextCandidates(rows, hardIds, "sense"),
collocation: contextCandidates(rows, hardIds, "collocation"),
};
const used = new Set<number>(excludeIds);
const takeNext = (kind: CtxKind): WordRow | null => {
const next = pools[kind].find((r) => !used.has(r.id));
if (next) used.add(next.id);
return next ?? null;
};
let slots: ({ row: WordRow; kind: CtxKind } | null)[] = kinds.map((kind) => {
const row = takeNext(kind);
return row ? { row, kind } : null;
});
const done = new Map<number, CtxQ>();
for (let round = 0; round < 2; round++) {
const pending = slots.filter((s): s is { row: WordRow; kind: CtxKind } => !!s && !done.has(s.row.id));
if (!pending.length) break;
const got = await genContextChunk(ctx, pending);
for (const [id, q] of got) done.set(id, q);
// 校验不过/生成失败的槽位换一个词重出（不下发假题，也不拿同一词反复硬凑）
slots = slots.map((s) => {
if (!s || done.has(s.row.id)) return s;
if (round === 1) return s;
const repl = takeNext(s.kind);
return repl ? { row: repl, kind: s.kind } : s;
});
}
const questions = slots
.map((s) => (s ? done.get(s.row.id) : undefined))
.filter((q): q is CtxQ => !!q);
return questions.slice(0, count);
}
const ctxStatsOut = z.object({
totalRuns: z.number(), answered: z.number(), correct: z.number(), rate: z.number(),
senseAnswered: z.number(), senseCorrect: z.number(), senseRate: z.number(),
collocationAnswered: z.number(), collocationCorrect: z.number(), collocationRate: z.number(),
history: z.array(z.object({ id: z.number(), mode: z.string(), total: z.number(), answered: z.number(), correct: z.number(), rate: z.number(), createdAt: z.number() })),
});
async function contextStats(ctx: Ctx): Promise<z.infer<typeof ctxStatsOut>> {
const db = ctx.db<typeof schema>();
const [runs, atts] = await Promise.all([
db.select().from(schema.contextRuns).orderBy(desc(schema.contextRuns.id)),
db.select().from(schema.attempts),
]);
const pct = (c: number, n: number) => (n > 0 ? Math.round((c / n) * 100) : -1);
const sense = atts.filter((a) => a.mode === "context-sense");
const col = atts.filter((a) => a.mode === "context-collocation");
const answered = sense.length + col.length;
const correct = sense.filter((a) => a.correct === 1).length + col.filter((a) => a.correct === 1).length;
return {
totalRuns: runs.filter((r) => r.finished === 1).length,
answered, correct, rate: pct(correct, answered),
senseAnswered: sense.length, senseCorrect: sense.filter((a) => a.correct === 1).length,
senseRate: pct(sense.filter((a) => a.correct === 1).length, sense.length),
collocationAnswered: col.length, collocationCorrect: col.filter((a) => a.correct === 1).length,
collocationRate: pct(col.filter((a) => a.correct === 1).length, col.length),
history: runs.filter((r) => r.finished === 1).slice(0, 10).map((r) => ({
id: r.id, mode: r.mode, total: r.total, answered: r.answered, correct: r.correct,
rate: pct(r.correct, r.answered), createdAt: r.createdAt,
})),
};
}


export const Actions = {
getState: defineAction({
description: "读取服务器上的全部词库、句子、学习统计、遗忘预测和每日目标。",
request: z.object({ today: z.string().max(10).default("")}),
response: z.object({
words: z.array(wordOut),
sentences: z.array(z.object({ id: z.number(), en: z.string(), cn: z.string(), usedWords: z.array(z.string()), favorite: z.boolean()})),
stats: z.object({ total: z.number(), mastered: z.number(), wrongBook: z.number(), due: z.number(), todayCount: z.number(), todayCorrect: z.number(), totalAttempts: z.number(), totalCorrect: z.number(), objectiveAttempts: z.number(), objectiveCorrect: z.number(), selfAttempts: z.number(), selfCorrect: z.number(), streakDays: z.number(), dailyGoal: z.number()}),
daily: z.array(z.object({ day: z.string(), count: z.number(), correct: z.number()})),
forecast: z.array(z.object({ day: z.string(), due: z.number()})),
modeStats: z.array(z.object({ mode: z.string(), count: z.number(), correct: z.number(), kind: z.string() })),
retention: z.number(), wrongGroups: z.array(z.object({ kind: z.string(), count: z.number(), wordIds: z.array(z.number()) })),
rootStats: z.array(z.object({ rootKey: z.string(), rootMeaning: z.string(), wordCount: z.number(), masteredWords: z.number(), dueWords: z.number(), wrongWords: z.number(), correctCount: z.number(), wrongCount: z.number(), streak: z.number(), mastered: z.boolean(), dueAt: z.number() })),
reminder: z.object({ time: z.string(), enabled: z.boolean(), rescueCount: z.number(), backlog: z.number(), tomorrowDue: z.number() }),
}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.words).orderBy(desc(schema.words.id));
// 记忆调度 平滑迁移：旧词 stability=0 时用已有间隔/连对/对错数初始化，不清零进度
for (const r of rows) {
if (r.stability > 0) continue;
const { S, D } = initFsrs(r);
const lastReviewAt = r.lastReviewAt || (r.intervalDays > 0 ? Math.max(0, r.dueAt - r.intervalDays * 86400000) : r.createdAt.getTime());
r.stability = Math.round(S * 10); r.difficulty = Math.round(D * 10); r.lastReviewAt = lastReviewAt;
await db.update(schema.words).set({ stability: r.stability, difficulty: r.difficulty, lastReviewAt }).where(eq(schema.words.id, r.id));
}
const sents = await db.select().from(schema.sentences).orderBy(desc(schema.sentences.id)).limit(100);
const atts = await db.select().from(schema.attempts).orderBy(asc(schema.attempts.id));
const now = Date.now();
const today = args.today || new Date().toISOString().slice(0, 10);
const byDay = new Map<string, { count: number; correct: number}>();
const byMode = new Map<string, { count: number; correct: number}>();
for (const a of atts) {
const d = byDay.get(a.day)?? { count: 0, correct: 0}; d.count++; d.correct += a.correct; byDay.set(a.day, d);
const m = byMode.get(a.mode)?? { count: 0, correct: 0}; m.count++; m.correct += a.correct; byMode.set(a.mode, m);
}
// 近14天补齐无练习的日子，柱状图不缺口
const dayStr = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;};
const base = new Date(`${today}T12:00:00`).getTime();
const days = Array.from({ length: 14}, (_, i) => {
const day = dayStr(base - (13 - i) * 86400000);
const v = byDay.get(day)?? { count: 0, correct: 0};
return { day,...v};
});
const todayAtt = atts.filter((a) => a.day === today);
// 连续学习天数：今天没练不算断，从昨天往前数
let streakDays = 0;
let cursor = base;
if (!byDay.has(dayStr(cursor))) cursor -= 86400000;
while (byDay.has(dayStr(cursor))) { streakDays++; cursor -= 86400000; if (streakDays > 365) break;}
// 遗忘预测：未来7天每天到期词数（今天含已逾期）
const forecast = Array.from({ length: 7}, (_, i) => {
const dayStart = new Date(`${today}T00:00:00`).getTime() + i * 86400000;
const dayEnd = dayStart + 86400000;
const due = rows.filter((r) => r.mastered!== 1 && (i === 0? r.dueAt < dayEnd: r.dueAt >= dayStart && r.dueAt < dayEnd)).length;
return { day: dayStr(dayStart), due};
});
const dailyGoal = Math.max(1, parseInt(await getSetting(ctx, "dailyGoal", "20"), 10) || 20);
// 词根掌握统计：按 rootKey 归家族，合并词根练习进度与家族词的掌握/到期/错题情况
const progRows = await db.select().from(schema.rootProgress);
const progByKey = new Map(progRows.map((r) => [r.rootKey, r]));
const famMap = new Map<string, WordRow[]>();
for (const r of rows) { if (!r.rootKey) continue; const arr = famMap.get(r.rootKey) ?? []; arr.push(r); famMap.set(r.rootKey, arr); }
const rootStats = [...famMap.entries()].map(([rootKey, ws]) => {
const prog = progByKey.get(rootKey);
return {
rootKey,
rootMeaning: ws.find((w) => w.rootMeaning)?.rootMeaning || prog?.rootMeaning || "",
wordCount: ws.length,
masteredWords: ws.filter((w) => w.mastered === 1).length,
dueWords: ws.filter((w) => w.dueAt <= now && w.mastered !== 1).length,
wrongWords: ws.filter((w) => w.wrongCount > 0 && w.mastered !== 1).length,
correctCount: prog?.correctCount ?? 0, wrongCount: prog?.wrongCount ?? 0,
streak: prog?.streak ?? 0, mastered: prog?.mastered === 1, dueAt: prog?.dueAt ?? 0,
};
}).sort((a, b) => b.wordCount - a.wordCount || b.dueWords - a.dueWords);
const retentionPct = Math.round((await retentionOf(ctx)) * 100);
// 错词训练营分组：每个错题词按最近一次答错的错因归组（旧记录无错因时按题型推断）
const kindOf = (a: typeof atts[number]) => a.errorKind || (a.mode === "stress" ? "发音错" : a.mode === "choice" || a.mode === "wordChoice" || a.mode === "context-sense" ? "词义混淆" : a.mode === "context-collocation" ? "搭配错"
: a.mode.startsWith("listen") || a.mode === "dictation" ? "听力错" : a.mode === "chat" || a.mode === "sentence" ? "造句用错"
: a.mode === "exam" ? "其他" : "拼写错");
const lastWrongKind = new Map<number, string>();
for (const a of atts) if (a.correct === 0) lastWrongKind.set(a.wordId, kindOf(a));
const groupMap = new Map<string, number[]>();
for (const r of rows) {
if (r.wrongCount <= 0 || r.mastered === 1) continue;
const k = lastWrongKind.get(r.id) ?? "其他";
groupMap.set(k, [...(groupMap.get(k) ?? []), r.id]);
}
const wrongGroups = ["拼写错", "词义混淆", "搭配错", "听力错", "发音错", "造句用错", "大小写错", "其他"]
.map((kind) => ({ kind, wordIds: groupMap.get(kind) ?? [], count: (groupMap.get(kind) ?? []).length }))
.filter((g) => g.count > 0);
return {
retention: retentionPct, wrongGroups,
words: await Promise.all(rows.map((r) => toWord(ctx, r))),
sentences: sents.map((s) => ({ id: s.id, en: s.en, cn: s.cn, usedWords: parseArr(s.usedWords), favorite: s.favorite === 1})),
stats: {
total: rows.length, mastered: rows.filter((r) => r.mastered === 1).length,
wrongBook: rows.filter((r) => r.wrongCount > 0 && r.mastered!== 1).length,
due: forecast[0]?.due ?? 0, // 与遗忘预测「今天到期」同一口径：今天结束前到期（含已逾期）
todayCount: todayAtt.length, todayCorrect: todayAtt.filter((a) => a.correct === 1).length,
totalAttempts: atts.length, totalCorrect: atts.filter((a) => a.correct === 1).length,
objectiveAttempts: atts.filter((a) => a.mode !== "flash" && a.mode !== "root-card").length,
objectiveCorrect: atts.filter((a) => a.mode !== "flash" && a.mode !== "root-card" && a.correct === 1).length,
selfAttempts: atts.filter((a) => a.mode === "flash" || a.mode === "root-card").length,
selfCorrect: atts.filter((a) => (a.mode === "flash" || a.mode === "root-card") && a.correct === 1).length,
streakDays, dailyGoal,
},
daily: days,
forecast,
modeStats: [...byMode.entries()].map(([mode, v]) => ({ mode, ...v, kind: mode === "flash" || mode === "root-card" ? "自评" : "客观" })).sort((a, b) => b.count - a.count),
rootStats,
// 复习提醒（站内提醒）：设置存服务器；抢救数与救援队列同一口径，明日到期取遗忘预测第2天
reminder: await (async () => {
const scored = computeRescue(rows, today);
const time = await getSetting(ctx, "reminderTime", "20:00");
return {
time: /^\d{2}:\d{2}$/.test(time) ? time : "20:00",
enabled: (await getSetting(ctx, "reminderEnabled", "1")) !== "0",
rescueCount: scored.filter((x) => x.tier === "优先").length,
backlog: scored.length,
tomorrowDue: forecast[1]?.due ?? 0,
};
})(),
};
},
}),

setDailyGoal: defineAction({
description: "设置每日练习目标题数（存服务器）。",
request: z.object({ goal: z.number().int().min(5).max(200)}),
response: z.object({ ok: z.boolean(), goal: z.number()}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
await db.insert(schema.settings).values({ key: "dailyGoal", value: String(args.goal)})
.onConflictDoUpdate({ target: schema.settings.key, set: { value: String(args.goal)}});
ctx.invalidateQueries();
return { ok: true, goal: args.goal};
},
}),

addWord: defineAction({
description: "只输入英文，服务器识别中文释义/音标/词性/例句/近义词/词根/分级并存入词库（变形自动归原形）；也可附带手动中文释义。",
request: z.object({ word: z.string().trim().min(1).max(60), meaning: z.string().max(200).default("")}),
response: z.object({ ok: z.boolean(), existed: z.boolean(), message: z.string(), word: wordOut.nullable()}),
async handler(ctx, args) {
const w = args.word.trim();
if (!/^[A-Za-z][A-Za-z\s'-]*[.,!?;:]?$/.test(w)) return { ok: false, existed: false, message: "请输入英文单词（只输英文就行，中文我来认）", word: null};
const r = await upsertIdentified(ctx, w, args.meaning || undefined);
ctx.invalidateQueries();
if (!r.valid) return { ok: false, existed: false, message: `「${w}」不像一个英文单词，检查一下拼写`, word: null};
return { ok: true, existed: r.existed, message: r.lemmaNote || (r.existed? `「${w}」已在词库里`: `已识别并加入：${r.word?.word} ${r.word?.meaning}`), word: r.word};
},
}),

batchImport: defineAction({
description: "批量导入：每行一个英文单词（可带中文），服务器并发识别补全并存入。",
request: z.object({ text: z.string().min(1).max(30000)}),
response: z.object({ added: z.number(), skipped: z.number(), failed: z.array(z.string()), total: z.number(), remaining: z.number() }),
async handler(ctx, args) {
const seen = new Set<string>();
const lines = args.text.split(/\r?\n/).map((l) => l.trim()).filter((l) => {
if (!l) return false;
const k = l.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true;
});
const totalLines = lines.length;
const batchLines = lines.slice(0, 100); // 单次最多处理100行，剩余行数如实回报，客户端分批续导，绝不静默截断
let added = 0, skipped = 0; const failed: string[] = [];
// 4 路并发识别，60 个词不再串行等几分钟
let i = 0;
const worker = async () => {
while (i < batchLines.length) {
const line = batchLines[i++] as string;
const m = line.match(/^([A-Za-z][A-Za-z\s'-]*?)(?:\s+([^\x00-\x7F].*))?$/);
if (!m ||!m[1]) { failed.push(line); continue;}
try {
const r = await upsertIdentified(ctx, m[1].trim(), m[2]?.trim());
if (!r.valid) failed.push(line); else if (r.existed) skipped++; else added++;
} catch { failed.push(line);}
}
};
await Promise.all([worker(), worker(), worker(), worker()]);
ctx.invalidateQueries();
return { added, skipped, failed, total: totalLines, remaining: totalLines - batchLines.length };
},
}),

recommendWords: defineAction({
description: "按考试分级推荐一批词库里还没有的高频词（学习路径），点选后逐个识别加入。",
request: z.object({ level: z.string().max(10), count: z.number().int().min(5).max(20).default(10)}),
response: z.object({ words: z.array(z.object({ word: z.string(), meaning: z.string()}))}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const existing = (await db.select().from(schema.words)).map((r) => r.word);
const out = await ctx.inference.complete(
`给中文学习者推荐 ${args.count} 个「${args.level}」水平的高频核心英文单词，按重要性排序。不要推荐这些已在词库的词：${existing.slice(0, 200).join(", ") || "（词库为空）"}。每个给单词原形和简短中文释义。${CAP_RULE}`,
{ schema: z.object({ words: z.array(z.object({ word: z.string(), meaning: z.string()})).min(1).max(20)}), timeout_secs: 60},
);
const have = new Set(existing.map((w) => w.toLowerCase()));
return { words: out.words.filter((w) => /^[A-Za-z][A-Za-z'-]*$/.test(w.word.trim()) && !have.has(w.word.trim().toLowerCase()))
.map((w) => ({ word: canonicalWord(w.word.trim(), w.meaning), meaning: w.meaning })) };
},
}),

updateWord: defineAction({
description: "编辑词库中一个单词的释义/词性/音标/例句。",
request: z.object({ id: z.number(), meaning: z.string().max(300), pos: z.string().max(40).default(""), phonetic: z.string().max(80), example: z.string().max(400), exampleCn: z.string().max(400)}),
response: z.object({ ok: z.boolean()}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
await db.update(schema.words).set({ meaning: args.meaning, pos: args.pos, phonetic: args.phonetic, example: fixCaseInText(args.example, true), exampleCn: args.exampleCn, updatedAt: new Date()}).where(eq(schema.words.id, args.id));
ctx.invalidateQueries(); return { ok: true};
},
}),

enrichMissing: defineAction({
description: "服务器补齐词库里缺失的词性/音标/例句等（导入词常缺这些字段）：逐个识别，只填空白，不覆盖用户释义和进度。",
request: z.object({ limit: z.number().int().min(1).max(25).default(15)}),
response: z.object({ updated: z.number(), remaining: z.number()}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const all = await db.select().from(schema.words);
const missing = all.filter((r) => !r.pos.trim() || !r.phonetic.trim() || !r.rootKey.trim() || parseSyllables(r).length === 0 || !r.freqBand.trim() || !r.examFreq.trim());
const batch = missing.slice(0, args.limit);
let updated = 0; let i = 0;
const worker = async () => {
while (i < batch.length) {
const row = batch[i++] as WordRow;
try {
const info = await identify(ctx, row.word);
if (!info.valid) continue;
await db.update(schema.words).set({
word: canonicalWord(row.word, row.meaning),
pos: row.pos.trim() || info.pos,
phonetic: row.phonetic.trim() || info.phonetic,
example: fixCaseInText(row.example.trim() || info.example, true),
exampleCn: row.exampleCn.trim() || info.exampleCn,
synonyms: parseArr(row.synonyms).length ? JSON.stringify(fixList(parseArr(row.synonyms))) : JSON.stringify(fixList(info.synonyms)),
root: fixCaseInText(row.root.trim() || info.root),
collocations: parseArr(row.collocations).length ? JSON.stringify(fixList(parseArr(row.collocations))) : JSON.stringify(fixList(info.collocations)),
derivatives: parseArr(row.derivatives).length ? JSON.stringify(fixList(parseArr(row.derivatives))) : JSON.stringify(fixList(info.derivatives)),
level: row.level.trim() || info.level,
hookSound: row.hookSound.trim() || (info.hookSound ?? "").trim(),
hookScene: row.hookScene.trim() || fixCaseInText((info.hookScene ?? "").trim()),
hookStory: row.hookStory.trim() || fixCaseInText((info.hookStory ?? "").trim()),
...(row.rootKey.trim() ? {} : morphCols(cleanMorph(row.word, row.meaning, info))),
// 音节/重音/词频考频只补缺失，不覆盖已有标注，更不动进度
...(parseSyllables(row).length && row.freqBand.trim() && row.examFreq.trim() ? {} : (() => {
const pf = cleanPronFreq(row.word, row.phonetic || info.phonetic, info);
return {
...(parseSyllables(row).length ? {} : { syllables: JSON.stringify(pf.syllables), stressIndex: pf.stressIndex, pronTips: row.pronTips.trim() || pf.pronTips }),
freqBand: row.freqBand.trim() || pf.freqBand,
examFreq: row.examFreq.trim() || pf.examFreq,
examLevels: row.examLevels.trim() || pf.examLevels || row.level.trim() || info.level,
};
})()),
updatedAt: new Date(),
}).where(eq(schema.words.id, row.id));
updated++;
} catch { /* 单个失败跳过，下次再补 */ }
}
};
await Promise.all([worker(), worker(), worker(), worker()]);
if (updated > 0) ctx.invalidateQueries();
return { updated, remaining: missing.length - updated };
},
}),

setMastered: defineAction({
description: "手动标记/取消标记一个单词为已掌握。",
request: z.object({ id: z.number(), mastered: z.boolean()}),
response: z.object({ ok: z.boolean()}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
await db.update(schema.words).set({ mastered: args.mastered? 1: 0, updatedAt: new Date()}).where(eq(schema.words.id, args.id));
ctx.invalidateQueries(); return { ok: true};
},
}),

deleteWord: defineAction({
description: "从服务器词库删除一个单词。",
request: z.object({ id: z.number()}),
response: z.object({ ok: z.boolean()}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
await db.delete(schema.words).where(eq(schema.words.id, args.id));
ctx.invalidateQueries(); return { ok: true};
},
}),

wordImage: defineAction({
description: "为一个单词生成图片记词插图（服务器生成并缓存，已有则直接返回）。",
request: z.object({ id: z.number(), regenerate: z.boolean().default(false)}),
response: z.object({ url: z.string()}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.words).where(eq(schema.words.id, args.id));
const row = rows[0]; if (!row) throw new Error("单词不存在");
if (row.imageBlobKey &&!args.regenerate) return { url: await ctx.blobs.getUrl(row.imageBlobKey)};
const media = await ctx.tool.generate_media(
`A vivid, memorable flat illustration that visually explains the English word "${row.word}" meaning "${row.meaning}". One clear central scene, bright friendly colors, simple composition a language learner can remember at a glance. No text, no letters, no watermark.`,
{ orientation: "square"},
);
await db.update(schema.words).set({ imageBlobKey: media.blobKey, updatedAt: new Date()}).where(eq(schema.words.id, args.id));
ctx.invalidateQueries();
return { url: media.url};
},
}),

recordAttempt: defineAction({
description: "记录一次练习结果，更新错题/掌握/间隔重复调度（grade 0不认识1模糊2认识3熟练；连对3次才掌握，答错取消掌握；用了提示/第二次才对的 hinted=true 不记连对、不记掌握；flash 熟悉度卡片自评只影响排期，不刷连对/掌握/错题数）。",
request: z.object({ wordId: z.number(), mode: z.string().max(30), correct: z.boolean(), grade: z.number().int().min(0).max(3).default(2), hinted: z.boolean().default(false), today: z.string().max(10), errorKind: z.string().max(20).default("")}),
response: z.object({ ok: z.boolean(), mastered: z.boolean(), nextDueDays: z.number()}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.words).where(eq(schema.words.id, args.wordId));
const row = rows[0]; if (!row) return { ok: false, mastered: false, nextDueDays: 0};
const r = await applyAttempt(ctx, row, { correct: args.correct, mode: args.mode, today: args.today, errorKind: args.errorKind, assisted: args.hinted, grade: args.grade });
ctx.invalidateQueries();
return { ok: true, mastered: r.mastered, nextDueDays: r.nextDueDays};
},
}),

analyzeRoots: defineAction({
description: "服务器批量拆解词库单词的词根：前缀/词根/后缀+含义、词根键、联想记忆、词源、同根家族词；只拆还没拆的（force=true 全部重拆），拆完同根词自动串成家族。",
request: z.object({ limit: z.number().int().min(1).max(80).default(60), force: z.boolean().default(false) }),
response: z.object({
analyzed: z.number(), remaining: z.number(), total: z.number(),
families: z.array(z.object({ rootKey: z.string(), rootMeaning: z.string(), words: z.array(z.string()) })),
}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const all = await db.select().from(schema.words).orderBy(asc(schema.words.id));
const todo = (args.force ? all : all.filter((r) => !r.rootKey.trim() || parseParts(r.rootParts).length === 0)).slice(0, args.limit);
const morphSchema = z.object({ items: z.array(z.object({
word: z.string(),
rootKey: z.string().describe("归一化词根键小写字母，如 port/day/sept/use；同根词必须同键"),
rootMeaning: z.string().describe("词根中文含义"),
rootParts: z.array(z.object({ text: z.string(), type: z.enum(["prefix", "root", "suffix", "other"]), meaning: z.string() })).min(1).max(6)
.describe("前缀/词根/后缀拆解，各块 text 拼起来忽略大小写必须还原单词；无构词规律整词一块 type=root，不要编造词缀"),
rootMnemonic: z.string().describe("联想记忆法：用拆解块编画面感强的中文联想句；无构词规律用谐音/画面联想"),
rootOrigin: z.string().describe("词源一句话，不确定写构词逻辑，不编造年代人名"),
rootFamily: z.array(z.object({ word: z.string(), meaning: z.string() })).max(6)
.describe("真同根家族词+中文释义，没有就空数组，不要硬凑形近词"),
})).min(1).max(8) });
// 每批 6 个词一次推理，3 路并发：52 个词约 9 批，不逐词串行等
const batches: WordRow[][] = [];
for (let i = 0; i < todo.length; i += 4) batches.push(todo.slice(i, i + 4));
let analyzed = 0; let bi = 0;
const worker = async () => {
while (bi < batches.length) {
const batch = batches[bi++] as WordRow[];
try {
const out = await ctx.inference.complete(
`给中文学习者做词根高效记忆拆解。逐个拆解这些英文单词（word 字段原样回填）：\n${batch.map((r) => `- ${r.word}（${r.pos} ${r.meaning}）`).join("\n")}\n要求：1) 拆成前缀/词根/后缀/连接成分并给每块中文含义，各块拼起来必须还原单词（如 useful=use 使用+ful 充满的，transport=trans 横过+port 搬运）；2) rootKey 是词根本体小写，同根词同键（Saturday/Sunday/Monday 等星期词 rootKey 都是 day；September=sept 七、October=oct 八、November=nov 九、December=dec 十；月份星期等专有名词按词源拆）；3) 没有真实构词规律的词整词一块 type=root，用谐音/画面联想，绝不编造不存在的词缀或词源；4) 联想记忆要画面感强、能串起各块含义；5) 同根家族词只给真同根的常用词。${CAP_RULE}`,
{ schema: morphSchema, timeout_secs: 120 },
);
const byWord = new Map(out.items.map((it) => [it.word.trim().toLowerCase(), it]));
for (const row of batch) {
const it = byWord.get(row.word.toLowerCase());
if (!it) continue;
await db.update(schema.words).set({ ...morphCols(cleanMorph(row.word, row.meaning, it)), updatedAt: new Date() }).where(eq(schema.words.id, row.id));
analyzed++;
}
} catch { /* 单批失败跳过，remaining 如实回报，可再点一次补拆 */ }
}
};
await Promise.all([worker(), worker(), worker()]);
const after = await db.select().from(schema.words);
const fam = new Map<string, { rootKey: string; rootMeaning: string; words: string[] }>();
for (const r of after) {
if (!r.rootKey) continue;
const f = fam.get(r.rootKey) ?? { rootKey: r.rootKey, rootMeaning: r.rootMeaning, words: [] };
f.words.push(r.word); if (!f.rootMeaning && r.rootMeaning) f.rootMeaning = r.rootMeaning;
fam.set(r.rootKey, f);
}
if (analyzed > 0) ctx.invalidateQueries();
return {
analyzed,
remaining: after.filter((r) => !r.rootKey.trim()).length,
total: after.length,
families: [...fam.values()].sort((a, b) => b.words.length - a.words.length),
};
},
}),

recordRootAttempt: defineAction({
description: "记录一次词根练习（词根卡片/词根选择/拆词拼写）：更新词根掌握进度与该词的间隔重复；答错时同根家族词提前到期一起复习，词根连对3次标记掌握。",
request: z.object({ wordId: z.number(), mode: z.string().max(30), correct: z.boolean(), today: z.string().max(10) }),
response: z.object({ ok: z.boolean(), rootKey: z.string(), rootStreak: z.number(), rootMastered: z.boolean(), familyPulled: z.number() }),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.words).where(eq(schema.words.id, args.wordId));
const row = rows[0]; if (!row) return { ok: false, rootKey: "", rootStreak: 0, rootMastered: false, familyPulled: 0 };
// root-card 是自评：只影响排期，不刷词的连对/掌握/错题数，也不刷词根连对/掌握
const selfRated = args.mode === "root-card";
await applyAttempt(ctx, row, { correct: args.correct, mode: args.mode, today: args.today, grade: args.correct ? 2 : 0 });
// 词根进度：连对3次掌握，答错清零并安排明天复习词根
let rootStreak = 0; let rootMastered = false; let familyPulled = 0;
if (row.rootKey) {
const progRows = await db.select().from(schema.rootProgress).where(eq(schema.rootProgress.rootKey, row.rootKey));
const prog = progRows[0];
rootStreak = selfRated ? (prog?.streak ?? 0) : args.correct ? (prog?.streak ?? 0) + 1 : 0;
rootMastered = selfRated ? prog?.mastered === 1 : args.correct ? rootStreak >= 3 || prog?.mastered === 1 : false;
const dueAt = args.correct ? Date.now() + Math.min(30, 2 ** rootStreak) * 86400000 : Date.now() + 86400000;
await db.insert(schema.rootProgress).values({
rootKey: row.rootKey, rootMeaning: row.rootMeaning,
correctCount: (prog?.correctCount ?? 0) + (!selfRated && args.correct ? 1 : 0),
wrongCount: (prog?.wrongCount ?? 0) + (!selfRated && !args.correct ? 1 : 0),
streak: rootStreak, mastered: rootMastered ? 1 : 0, dueAt, updatedAt: new Date(),
}).onConflictDoUpdate({ target: schema.rootProgress.rootKey, set: {
rootMeaning: row.rootMeaning,
correctCount: (prog?.correctCount ?? 0) + (!selfRated && args.correct ? 1 : 0),
wrongCount: (prog?.wrongCount ?? 0) + (!selfRated && !args.correct ? 1 : 0),
streak: rootStreak, mastered: rootMastered ? 1 : 0, dueAt, updatedAt: new Date(),
} });
// 遗忘复习联动：词根答错，同根家族未掌握词提前到今天到期，串记一起复习
if (!args.correct && !selfRated) {
const fam = (await db.select().from(schema.words)).filter((r) => r.rootKey === row.rootKey && r.id !== row.id && r.mastered !== 1 && r.dueAt > Date.now());
for (const f of fam) { await db.update(schema.words).set({ dueAt: Date.now(), updatedAt: new Date() }).where(eq(schema.words.id, f.id)); familyPulled++; }
}
}
ctx.invalidateQueries();
return { ok: true, rootKey: row.rootKey, rootStreak, rootMastered, familyPulled };
},
}),

pronounce: defineAction({
description: "服务器合成英文发音音频（缓存，支持美音/英音与服务器慢速合成），返回可直接播放的音频地址。",
request: z.object({ text: z.string().trim().min(1).max(4000), accent: z.enum(["us", "uk", "zh"]).default("us"), slow: z.boolean().default(false)}),
response: z.object({ url: z.string(), urls: z.array(z.string()), segments: z.number() }),
async handler(ctx, args) { const urls = await pronounceUrls(ctx, args.text, args.accent, args.slow); return { url: urls[0] ?? "", urls, segments: urls.length }; },
}),

pronounceBatch: defineAction({
description: "批量预取发音音频并缓存，练习开始前预热，点喇叭秒播。",
request: z.object({ texts: z.array(z.string().trim().min(1).max(4000)).max(40), accent: z.enum(["us", "uk", "zh"]).default("us")}),
response: z.object({ urls: z.array(z.object({ text: z.string(), url: z.string()}))}),
async handler(ctx, args) {
const uniq = [...new Set(args.texts.map((t) => t.trim()))];
const urls: { text: string; url: string}[] = [];
let i = 0;
const worker = async () => {
while (i < uniq.length) {
const text = uniq[i++] as string;
try { urls.push({ text, url: await pronounceUrl(ctx, text, args.accent)});} catch { /* 预取失败不阻塞 */}
}
};
await Promise.all([worker(), worker(), worker(), worker()]);
return { urls};
},
}),

gradeCnToEn: defineAction({
description: "中译英判改：给中文意思，用户写英文；服务器核对词条/变形/近义词，不一致时研判是否为可接受译法。讲解非常详细，像手把手教：为什么对/错、正确拼写拆解、词性、中文意思对应、易错点、记忆方法、例句中英。",
request: z.object({ wordId: z.number(), answer: z.string().trim().min(1).max(120) }),
response: z.object({ correct: z.boolean(), verdict: z.string(), note: z.string(), teach: z.string(), accepted: z.string() }),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.words).where(eq(schema.words.id, args.wordId));
const row = rows[0];
if (!row) return { correct: false, verdict: "找不到这个词", note: "", teach: "", accepted: "" };
const ans = args.answer.trim().replace(/\s+/g, " ");
const meaning = stripPosPrefix(row.meaning);
const syll = parseSyllables(row).map((x) => x.text).join("-");
const parts = parseParts(row.rootParts).map((x) => `${x.text}（${x.meaning}）`).join(" + ");
const letters = row.word.replace(/[^A-Za-z]/g, "").split("").join(" · ");
const memory = [row.hookStory, row.rootMnemonic, row.root].filter((t) => t && t.trim()).join(" ");
const pitfalls = [
/^[A-Z]/.test(row.word) ? `首字母必须大写：${row.word} 是月份/星期/专有名词一类，写成小写就错了。` : `普通单词首字母小写：写 ${row.word}，不要写成 ${row.word.charAt(0).toUpperCase() + row.word.slice(1)}。`,
row.pronTips ? `发音易错点：${row.pronTips}` : "",
parseArr(row.synonyms).length ? `近义词别混用：${parseArr(row.synonyms).join("、")} 意思接近但用法场合不完全一样。` : "",
parseArr(row.collocations).length ? `常用搭配：${parseArr(row.collocations).slice(0, 3).join("；")}。` : "",
].filter(Boolean).join("\n");
const teachOf = (why: string) => [
`【为什么】${why}`,
`【正确拼写】${row.word}${row.phonetic ? ` ${row.phonetic}` : ""}，一个字母一个字母是：${letters}${syll ? `；按音节拆是 ${syll}` : ""}${parts ? `；构词拆解：${parts}` : ""}。`,
`【词性和意思】${row.pos || "词性待补"}，中文意思是「${meaning}」。题目给的中文就是这个意思，所以英文要写 ${row.word}。`,
pitfalls ? `【易错点】\n${pitfalls}` : "",
memory ? `【记忆方法】${memory}` : "",
row.example ? `【例句】${row.example}${row.exampleCn ? `\n中文：${row.exampleCn}` : ""}` : "",
].filter(Boolean).join("\n\n");
const caseOk = /^[A-Z]/.test(row.word) ? /^[A-Z]/.test(ans) : !/^[A-Z]/.test(ans) || ans === row.word;
const exact = ans === row.word;
const variant = new RegExp(`^${wordPattern(row.word)}$`, "i").test(ans)
|| ans.replace(/[\s-]/g, "").toLowerCase() === row.word.replace(/[\s-]/g, "").toLowerCase();
const syn = parseArr(row.synonyms).some((t) => t.toLowerCase() === ans.toLowerCase());
if ((exact || variant || syn) && caseOk) {
const why = exact
? `你写的 ${ans} 和正确答案一模一样，拼写、大小写全对，就是这个意思。`
: syn
? `你写的 ${ans} 是 ${row.word} 的近义词，表达「${meaning}」这个意思成立，所以算对。记住词库里的标准说法是 ${row.word}，考试和背诵时优先写它。`
: `你写的 ${ans} 是 ${row.word} 的变形/连写形式，意思对、拼写也对，所以算对。原形是 ${row.word}，背的时候记原形。`;
return { correct: true, verdict: exact ? "译得准确" : syn ? "近义词也成立" : "形式可接受",
note: exact ? "" : `词库里的说法是 ${row.word}，你的 ${ans} 意思也对。`, teach: teachOf(why), accepted: ans };
}
if ((exact || variant || syn) && !caseOk) {
const why = `你写的 ${ans} 字母全对，只错在大小写。正确写法是 ${row.word}：${/^[A-Z]/.test(row.word) ? "月份、星期、语言、国家、节日这类专有名词首字母必须大写，写小写就是错的。" : "普通单词首字母要小写，句首以外不要大写。"}这一题按大小写判错，下次先想一想这个词是不是专有名词再下笔。`;
return { correct: false, verdict: "大小写不对",
note: `应写 ${row.word}。`, teach: teachOf(why), accepted: "" };
}
try {
const out = await ctx.inference.complete(
`中文意思：「${meaning}」（词性 ${row.pos || "未标注"}，词库词条是 ${row.word} ${row.phonetic}）。学习者译成英文：「${ans}」。先研判：意思准确、词性对、拼写对、大小写合规（月份/星期/语言/国家/节日等专有名词首字母大写，普通词小写）才算对；近义词或同样成立的说法算对；意思偏了、词性不对、拼错、大小写错算错。再写非常详细的讲解，像手把手教小孩子一样：第一步讲为什么对或错（具体指出他的写法和 ${row.word} 差在哪、意思对不对得上），第二步讲这个词怎么记（拼写规律/发音/联想），第三步提醒最容易错的地方。note 是一句话结论，teach 是详细讲解（3-6 句，分点讲清，不要空话），verdict 从「译法成立/拼写不对/意思不对/词性不对/大小写不对」里选最贴切的一个。${CAP_RULE}`,
{ schema: z.object({ correct: z.boolean(), verdict: z.string().describe("译法成立/拼写不对/意思不对/词性不对/大小写不对"), note: z.string().describe("一句话结论"), teach: z.string().describe("详细讲解，像教小孩子一样手把手") }), timeout_secs: 90 },
);
const why = out.teach;
return { correct: out.correct, verdict: out.correct ? "译法成立" : (out.verdict || "意思不对"), note: out.note, teach: teachOf(why), accepted: out.correct ? ans : "" };
} catch {
const why = `你写的 ${ans} 和词库说法 ${row.word} 不一致，这个中文意思「${meaning}」对应的英文是 ${row.word}。先把 ${row.word} 的拼写拆开记牢，再对照例句看它怎么用。`;
return { correct: false, verdict: "与词库说法不一致", note: `词库里的说法是 ${row.word}（${meaning}）。`, teach: teachOf(why), accepted: "" };
}
},
}),

warmPronunciations: defineAction({
description: "为词库里还没有读音缓存的单词预生成美音/慢速/英音读音并缓存，之后播放直接用缓存；已缓存的跳过。",
request: z.object({ limit: z.number().int().min(1).max(500).default(300) }),
response: z.object({ checked: z.number(), warmed: z.number(), remaining: z.number() }),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.words).orderBy(asc(schema.words.id));
const missing: string[] = [];
for (const r of rows) {
const head = await ctx.blobs.head(audioKey(r.word, "us", false)).catch(() => null);
if (!head) missing.push(r.word);
}
const todo = missing.slice(0, args.limit);
const warmed = todo.length ? await warmWordsAudio(ctx, todo) : 0;
return { checked: rows.length, warmed, remaining: missing.length - warmed };
},
}),

getDailyWords: defineAction({
description: "每日三词：按 Asia/Shanghai 日期生成 3 个中国高考英语常见简单词（与正式词库、待背列表、历史每日词全部去重），含释义音标例句并预缓存读音；没背下的累积保留不消失，背下了用 memorizeDailyWord 记入正式词库。每天自动生成，打开应用也会补生成。",
request: z.object({}),
response: z.object({
today: z.string(),
pending: z.array(z.object({ id: z.number(), day: z.string(), word: z.string(), meaning: z.string(), phonetic: z.string(), pos: z.string(), example: z.string(), exampleCn: z.string(), isToday: z.boolean() })),
todayCount: z.number(), memorizedTotal: z.number(), generated: z.number(),
}),
async handler(ctx) {
const db = ctx.db<typeof schema>();
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
let generated = 0;
const picksBefore = await db.select().from(schema.dailyPicks).orderBy(asc(schema.dailyPicks.id));
const todayPicks = picksBefore.filter((p) => p.day === today);
if (todayPicks.length < 3) {
const bankRows = await db.select().from(schema.words);
const taken = new Set([...bankRows.map((r) => r.word.toLowerCase()), ...picksBefore.map((p) => p.word.toLowerCase())]);
const need = 3 - todayPicks.length;
for (let attempt = 0; attempt < 3 && generated < need; attempt++) {
try {
const out = await ctx.inference.complete(
`从中国高考英语常见词汇里选 ${need - generated + 3} 个简单、常用、适合背诵的英文单词（原形，高中/高考高频但不难，如 achieve、balance、challenge 这一档；不要太生僻，也不要 cat、book、school 这类过分基础的小学词，不要专有名词月份星期）。每个给：word 原形、meaning 简短中文释义、phonetic 美式音标、pos 词性、example 含该词的简单英文例句、exampleCn 例句中文翻译。绝对不要选这些已经有的词：${[...taken].slice(0, 400).join(", ")}。${CAP_RULE}`,
{ schema: z.object({ items: z.array(z.object({
word: z.string(), meaning: z.string(), phonetic: z.string(), pos: z.string(),
example: z.string(), exampleCn: z.string(),
})).min(1).max(8) }), timeout_secs: 90 },
);
for (const it of out.items) {
if (generated >= need) break;
const word = canonicalWord(it.word.trim(), it.meaning);
if (!/^[A-Za-z][A-Za-z' -]*$/.test(word) || taken.has(word.toLowerCase())) continue;
if (!it.meaning.trim() || !it.example.trim()) continue;
taken.add(word.toLowerCase());
await db.insert(schema.dailyPicks).values({
day: today, word, meaning: stripPosPrefix(it.meaning.trim()),
phonetic: it.phonetic.trim(), pos: it.pos.trim(),
example: fixCaseInText(it.example.trim(), true), exampleCn: it.exampleCn.trim(),
status: "pending", createdAt: Date.now(),
});
await warmWordAudio(ctx, word); // 每日词读音预缓存，点播直接用缓存
generated++;
}
} catch { /* 生成失败下次打开再补，不造假词 */ }
}
if (generated > 0) ctx.invalidateQueries();
}
const picks = await db.select().from(schema.dailyPicks).orderBy(asc(schema.dailyPicks.id));
return {
today,
pending: picks.filter((p) => p.status === "pending").map((p) => ({
id: p.id, day: p.day, word: p.word, meaning: p.meaning, phonetic: p.phonetic,
pos: p.pos, example: p.example, exampleCn: p.exampleCn, isToday: p.day === today,
})),
todayCount: picks.filter((p) => p.day === today).length,
memorizedTotal: picks.filter((p) => p.status === "memorized").length,
generated,
};
},
}),

memorizeDailyWord: defineAction({
description: "每日词背下了：记入正式词库（读音已预缓存），并从待背列表移走；没背下的不调用，继续留在待背列表。",
request: z.object({ id: z.number() }),
response: z.object({ ok: z.boolean(), word: z.string(), alreadyInBank: z.boolean() }),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.dailyPicks).where(eq(schema.dailyPicks.id, args.id));
const pick = rows[0];
if (!pick) return { ok: false, word: "", alreadyInBank: false };
if (pick.status === "memorized") return { ok: true, word: pick.word, alreadyInBank: true };
const existing = await findWordCI(ctx, pick.word);
let wordId = existing?.id ?? 0;
if (!existing) {
const [row] = await db.insert(schema.words).values({
word: pick.word, meaning: pick.meaning, phonetic: pick.phonetic, pos: pick.pos,
example: pick.example, exampleCn: pick.exampleCn,
level: "高中", dueAt: Date.now() + 86400000,
correctCount: 1, streak: 1, lastResult: "right", familiarity: 2,
}).returning();
wordId = row?.id ?? 0;
await warmWordAudio(ctx, pick.word);
}
await db.update(schema.dailyPicks).set({ status: "memorized", wordId, memorizedAt: Date.now() }).where(eq(schema.dailyPicks.id, pick.id));
ctx.invalidateQueries();
return { ok: true, word: pick.word, alreadyInBank: !!existing };
},
}),

makeSentences: defineAction({
description: "服务器用词库单词组合造句/短文：可多选最多100个目标词，生成的句子或短文包含全部所选词，带中文翻译并存入句子库；不选则不限定。",
request: z.object({
count: z.number().int().min(1).max(30).default(3),
focusWord: z.string().max(60).default(""),
focusWords: z.array(z.string().trim().min(1).max(60)).max(100).default([]),
}),
response: z.object({
sentences: z.array(z.object({ id: z.number(), en: z.string(), cn: z.string(), usedWords: z.array(z.string()), favorite: z.boolean()})),
selectedWords: z.array(z.string()),
missingWords: z.array(z.string()),
passage: z.string(), passageCn: z.string(),
}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.words).orderBy(desc(schema.words.wrongCount));
if (rows.length === 0) throw new Error("词库还是空的，先加几个单词我再造句");
const wanted = [...new Set([...args.focusWords, ...(args.focusWord ? [args.focusWord] : [])].map((w) => w.trim()).filter(Boolean))].slice(0, 100);
const byWord = new Map(rows.map((r) => [r.word.toLowerCase(), r]));
const selected = wanted.map((w) => byWord.get(w.toLowerCase())?.word ?? canonicalWord(w));
const descOf = (ws: string[]) => ws.map((w) => { const r = byWord.get(w.toLowerCase()); return r ? `${r.word}(${r.meaning})` : w; }).join(", ");
const pool = rows.slice(0, 24).map((r) => `${r.word}(${r.meaning})`).join(", ");
const genSchema = z.object({ sentences: z.array(z.object({ en: z.string(), cn: z.string(), usedWords: z.array(z.string())})).min(1).max(30) });
// 每句实际用到的目标词：只认服务器逐词核验（wordPresent，含不规则变形与大小写），
// 不信模型自报的 usedWords——may 不能被 maybe 蒙混，漏词如实检出并重造。
const usedIn = (en: string, claimed: string[], targets: string[]) => {
const used = targets.filter((w) => wordPresent(en, w));
for (const c of claimed) {
const t = c.trim();
if (t && !used.some((u) => u.toLowerCase() === t.toLowerCase()) && wordPresent(en, t)) used.push(canonicalWord(t));
}
return used;
};
// 一组词生成若干句（合计含全部组内词），漏词带清单重造一次
const genGroup = async (group: string[], nSent: number, eachMust: boolean) => {
const rule = group.length === 0
? "每句尽量用上 2-3 个词库单词。"
: eachMust
? `每一句都必须同时包含全部 ${group.length} 个所选词：${descOf(group)}。可以用常见变形（复数/过去式/-ing 等），但一个都不能漏，不要用近义词代替。`
: `全部 ${group.length} 个所选词必须在这 ${nSent} 句中合计全部出现，一个都不能漏：${descOf(group)}。合理分配到各句（每句 3-5 个），可以用常见变形，不要用近义词代替。`;
const generate = (extra: string) => ctx.inference.complete(
`用这些正在学习的英文单词造句。词库参考：${pool}。生成 ${nSent} 个自然、地道、像真人日常会说的英文句子，场景和时态各不相同，不要教科书腔，不要每句同一个句式，句子可以适当长一点但要通顺。${rule}${CAP_RULE}${extra}给出每句的中文翻译，并列出每句实际用到的所选词原形（usedWords 必须真的出现在句中，变形也按原形列，大小写按词条原样）。`,
{ schema: genSchema, timeout_secs: 120},
);
const missingOf = (sents: { en: string; usedWords: string[]}[]) => {
if (!group.length) return [];
if (eachMust) {
const miss = new Set<string>();
for (const s of sents) { const u = new Set(usedIn(s.en, s.usedWords, group).map((x) => x.toLowerCase())); for (const w of group) if (!u.has(w.toLowerCase())) miss.add(w); }
return [...miss];
}
const all = new Set(sents.flatMap((s) => usedIn(s.en, s.usedWords, group).map((x) => x.toLowerCase())));
return group.filter((w) => !all.has(w.toLowerCase()));
};
let out = await generate("");
let missing = missingOf(out.sentences);
if (missing.length) {
out = await generate(`上一稿漏掉了这些词：${missing.join(", ")}。这一稿务必把它们全部用上，并逐句自查。`);
missing = missingOf(out.sentences);
}
return { sents: out.sentences, missing };
};
let allSents: { en: string; cn: string; usedWords: string[]}[] = [];
let missing: string[] = [];
if (selected.length <= 6) {
const r = await genGroup(selected, Math.min(args.count, 5), selected.length > 0);
allSents = r.sents; missing = r.missing;
} else {
// 词多：每 8 个一组并发生成，拼成一篇短文/多句，合计包含全部所选词
const groups: string[][] = [];
for (let i = 0; i < selected.length; i += 8) groups.push(selected.slice(i, i + 8));
const results: ({ sents: { en: string; cn: string; usedWords: string[]}[]; missing: string[] } | null)[] = groups.map(() => null);
let gi = 0;
const worker = async () => {
while (gi < groups.length) {
const idx = gi++; const g = groups[idx] as string[];
results[idx] = await genGroup(g, Math.max(2, Math.ceil(g.length / 4)), false);
}
};
await Promise.all([worker(), worker(), worker(), worker()]);
for (const r of results) if (r) { allSents.push(...r.sents); missing.push(...r.missing); }
}
const saved = [];
for (const s of allSents) {
const en = fixCaseInText(s.en, true);
const used = usedIn(en, s.usedWords, selected);
const [row] = await db.insert(schema.sentences).values({ en, cn: s.cn, usedWords: JSON.stringify(used)}).returning();
if (row) saved.push({ id: row.id, en: row.en, cn: row.cn, usedWords: parseArr(row.usedWords), favorite: false});
}
ctx.invalidateQueries();
return {
sentences: saved, selectedWords: selected, missingWords: missing,
passage: saved.map((s) => s.en).join(" "), passageCn: saved.map((s) => s.cn).join(""),
};
},
}),

gradeSentence: defineAction({
description: "AI 批改用户自己造的句子/短文：可多选最多100个目标词，逐个检查是否正确用上（含大小写），评分、纠错、讲解、给更地道的说法。",
request: z.object({
word: z.string().trim().max(60).default(""),
meaning: z.string().max(200).default(""),
words: z.array(z.object({ word: z.string().trim().min(1).max(60), meaning: z.string().max(200).default("")})).max(100).default([]),
sentence: z.string().trim().min(3).max(4000),
}),
response: z.object({
id: z.number(),
score: z.number(), usesWord: z.boolean(), usedWords: z.array(z.string()), missingWords: z.array(z.string()),
corrected: z.string(), feedback: z.string(), better: z.string(),
}),
async handler(ctx, args) {
const targets = [...new Map(
[...args.words, ...(args.word ? [{ word: args.word, meaning: args.meaning }] : [])]
.map((t) => [t.word.toLowerCase(), { word: canonicalWord(t.word, t.meaning), meaning: t.meaning }] as const),
).values()].slice(0, 100);
if (!targets.length) throw new Error("先选至少一个目标单词再批改");
const list = targets.map((t) => `「${t.word}」(${t.meaning})`).join("、");
const many = targets.length > 10;
const gradeSchema = z.object({
score: z.number().min(0).max(100), usedWords: z.array(z.string()),
corrected: z.string(), feedback: z.string(), better: z.string(),
});
const askGrade = (extra: string) => ctx.inference.complete(
`批改中文学习者用这 ${targets.length} 个英文目标词造的${many ? "短文" : "句子"}。目标词：${list}。他写的是：「${args.sentence}」。给 0-100 分（语法、每个目标词是否正确贴切地用上、大小写是否正确、地道程度；漏用、用错或大小写错的目标词要扣分并指出，如月份星期写成小写是错误）；usedWords 列出他正确用上的目标词原形（变形算用上，用错义项/搭配/大小写不算；注意 maybe 不是 may、useful 不是 use，形近词不算用上目标词）；corrected 给改对后的全文，改后必须逐个包含全部目标词（原句没错就原样）；feedback 用中文点评：${many ? "先总评，再逐个列出漏用/用错/大小写错的词及原因，用得好的挑几个表扬，不要逐词流水账" : "逐个点评哪个词用得好、哪个漏了或用错了、错在哪为什么"}，不要空泛；better 给一个更地道自然、同样逐个包含全部目标词的说法。${CAP_RULE}${extra}`,
{ schema: gradeSchema, timeout_secs: 120},
);
let out = await askGrade("");
// 服务器逐词核验，不信模型自报：目标词必须真的出现在原句里（变形/不规则形算，
// maybe 之类形近词不算，专有名词大小写写错不算），且模型认定用对义项才算用上。
const verify = (o: z.infer<typeof gradeSchema>) => {
const claimed = new Set(o.usedWords.map((w) => w.trim().toLowerCase()));
const used = targets.filter((t) => claimed.has(t.word.toLowerCase()) && wordPresent(args.sentence, t.word)).map((t) => t.word);
const missing = targets.filter((t) => !used.includes(t.word)).map((t) => t.word);
const correctedMissing = targets.filter((t) => !wordPresent(o.corrected, t.word)).map((t) => t.word);
const betterMissing = targets.filter((t) => !wordPresent(o.better, t.word)).map((t) => t.word);
return { used, missing, correctedMissing, betterMissing };
};
let v = verify(out);
// 改后/地道说法漏了目标词：带漏词清单让模型重给一次，仍漏则如实标注
if (v.correctedMissing.length || v.betterMissing.length) {
out = await askGrade(`注意：上一稿的 corrected 漏了 ${v.correctedMissing.join(", ") || "无"}，better 漏了 ${v.betterMissing.join(", ") || "无"}。这一稿 corrected 与 better 必须逐个包含全部目标词，交稿前逐词自查。`);
v = verify(out);
}
const usedWords = v.used;
const missingWords = v.missing;
// 漏词封顶分数：漏得越多分越低，模型给再高也不放行
const cap = missingWords.length ? Math.max(30, Math.round((100 * usedWords.length) / targets.length)) : 100;
const score = Math.min(out.score, cap);
const notes: string[] = [];
const notInSentence = missingWords.filter((w) => !wordPresent(args.sentence, w));
if (notInSentence.length) notes.push(`逐词核验：${notInSentence.join("、")} 没有真正出现在你的句子里（形近词不算，如 maybe 不是 may；专有名词大小写写错也不算），按没用上处理。`);
if (v.correctedMissing.length) notes.push(`改后句仍漏了 ${v.correctedMissing.join("、")}，请对照目标词自己补上。`);
const result = {
score, usesWord: missingWords.length === 0, usedWords, missingWords,
corrected: fixCaseInText(out.corrected, true),
feedback: notes.length ? `${out.feedback}\n${notes.join("\n")}` : out.feedback,
better: fixCaseInText(out.better, true),
};
// 批改结果存服务器可回看
const db = ctx.db<typeof schema>();
const [saved] = await db.insert(schema.studyRecords).values({
kind: "grade", title: `${targets.map((t) => t.word).slice(0, 5).join("、")}${targets.length > 5 ? ` 等${targets.length}词` : ""} · ${score}分`,
payload: JSON.stringify({ targets: targets.map((t) => t.word), sentence: args.sentence, ...result }),
createdAt: Date.now(), updatedAt: Date.now(),
}).returning();
ctx.invalidateQueries();
return { id: saved?.id ?? 0, ...result };
},
}),

makeTranslationTask: defineAction({
description: "出一道翻译题：词库单词自动组合（优先到期与错词）、自由勾选词库单词、或按考试级别取词库外拓展词组合成句/短文，英译中或中译英；参考译文留在服务器，答后才给。",
request: z.object({
source: z.enum(["bank", "pick", "extend"]).default("bank"),
direction: z.enum(["en2cn", "cn2en"]).default("en2cn"),
count: z.number().int().min(2).max(12).default(5),
wordIds: z.array(z.number().int()).max(30).default([]),
level: z.enum(["小学", "初中", "高中", "四级", "六级", "考研"]).default("初中"),
theme: z.string().trim().max(20).default(""),
}),
response: z.object({
id: z.number(), direction: z.string(), source: z.string(), level: z.string(), theme: z.string(),
prompt: z.string(), targets: z.array(transTargetOut), missingWords: z.array(z.string()),
}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.words);
const byId = new Map(rows.map((r) => [r.id, r]));
const byLower = new Map(rows.map((r) => [r.word.toLowerCase(), r]));
let targets: TransTarget[] = [];
if (args.source === "pick") {
const picked = [...new Set(args.wordIds)].map((id) => byId.get(id)).filter((r): r is WordRow => !!r);
if (!picked.length) throw new Error("先勾选至少一个单词再出题");
targets = picked.map((r) => ({ word: r.word, meaning: r.meaning, pos: r.pos, phonetic: r.phonetic, inBank: true, wordId: r.id }));
} else if (args.source === "bank") {
if (rows.length < 2) throw new Error("词库里单词太少，先加几个单词，或改用拓展词汇出题");
const now = Date.now();
const scored = rows.map((r) => ({
r, s: r.wrongCount * 3 + (r.dueAt > 0 && r.dueAt <= now ? 5 : 0)
+ (r.mastered === 1 ? -10 : 0) + (1 - retrievability(r)) * 4 + Math.random() * 4,
})).sort((a, b) => b.s - a.s);
targets = scored.slice(0, Math.min(args.count, rows.length)).map(({ r }) => ({
word: r.word, meaning: r.meaning, pos: r.pos, phonetic: r.phonetic, inBank: true, wordId: r.id,
}));
}
const n = args.source === "extend" ? args.count : targets.length;
const shape = n <= 6 ? "一个完整的英文句子（25-40 词，信息量足，不要太简单）"
: n <= 12 ? "两到三个连贯的英文句子（合计 45-75 词）"
: "一小段连贯的英文短文（3-5 句，合计 80-130 词）";
const themeRule = args.theme && args.theme !== "不限" ? `场景主题：${args.theme}。` : "场景不限，日常、校园、旅行、工作、故事皆可，不要每次都同一个场景。";
const genSchema = z.object({
words: z.array(z.object({
word: z.string(), meaning: z.string(), pos: z.string(), phonetic: z.string(),
})).max(30).default([]),
en: z.string(), cn: z.string(),
});
const generate = (extra: string) => {
const head = args.source === "extend"
? `先挑 ${n} 个适合「${args.level}」水平的英文单词或短语（高频、值得背的，不要太生僻，也不要挑这些已在词库里的：${rows.map((r) => r.word).join(", ") || "无"}），给出每个词的中文释义（贴合句中义项）、词性、美式音标；再用这 ${n} 个词组合成${shape}，每个词都必须真出现在英文里（可用常见变形），不要用近义词代替。words 里按原形列出这 ${n} 个词。`
: `用这 ${n} 个正在学习的英文单词组合成${shape}：${targets.map((t) => `${t.word}(${t.meaning})`).join(", ")}。每个词都必须真出现在英文里（可用常见变形，如复数/过去式/-ing），一个都不能漏，不要用近义词代替。words 留空数组。`;
return ctx.inference.complete(
`${head}${themeRule}英文要自然地道、像真人写的，有真实语境和一点信息量，时态语态可有变化，不要教科书腔、不要把单词硬凑成清单式句子。cn 是这段英文准确自然的中文翻译（意译通顺，但信息不能增减）。${CAP_RULE}${extra}`,
{ schema: genSchema, timeout_secs: 120 },
);
};
let out = await generate("");
const adoptExtend = () => {
if (args.source !== "extend") return;
const seen = new Set<string>();
targets = out.words.filter((w) => {
const k = w.word.trim().toLowerCase();
if (!k || seen.has(k)) return false;
seen.add(k); return true;
}).slice(0, 30).map((w) => {
const word = canonicalWord(w.word.trim(), w.meaning);
const inBankRow = byLower.get(word.toLowerCase());
return {
word, meaning: w.meaning.trim(), pos: w.pos.trim(), phonetic: w.phonetic.trim(),
inBank: !!inBankRow, wordId: inBankRow?.id ?? 0,
};
});
};
adoptExtend();
if (!targets.length) throw new Error("出题失败，请再试一次");
let en = fixCaseInText(out.en.trim(), true);
let missing = targets.filter((t) => !wordPresent(en, t.word)).map((t) => t.word);
if (missing.length) {
out = await generate(`上一稿漏掉了这些词：${missing.join(", ")}。这一稿务必把它们全部用上，交稿前逐词自查。`);
adoptExtend();
en = fixCaseInText(out.en.trim(), true);
missing = targets.filter((t) => !wordPresent(en, t.word)).map((t) => t.word);
}
const cn = out.cn.trim();
const prompt = args.direction === "en2cn" ? en : cn;
const reference = args.direction === "en2cn" ? cn : en;
const payload: TransPayload = {
direction: args.direction, source: args.source,
level: args.source === "extend" ? args.level : "", theme: args.theme,
prompt, reference, targets, missingWords: missing, answer: "", result: null,
};
const dirLabel = args.direction === "en2cn" ? "英译中" : "中译英";
const srcLabel = args.source === "extend" ? `${args.level}拓展词` : args.source === "pick" ? "自选词" : "词库词";
const [saved] = await db.insert(schema.studyRecords).values({
kind: "translation",
title: `${dirLabel} · ${srcLabel} · ${targets.slice(0, 4).map((t) => t.word).join("、")}${targets.length > 4 ? ` 等${targets.length}词` : ""}`,
payload: JSON.stringify(payload), createdAt: Date.now(), updatedAt: Date.now(),
}).returning();
ctx.invalidateQueries();
// 参考译文不下发；英译中时目标词释义也先不给，答后逐词解析里再看
const pubTargets = targets.map((t) => args.direction === "en2cn" ? { ...t, meaning: "" } : t);
return {
id: saved?.id ?? 0, direction: args.direction, source: args.source,
level: payload.level, theme: args.theme, prompt, targets: pubTargets, missingWords: missing,
};
},
}),

gradeTranslation: defineAction({
description: "研判用户提交的翻译：判断意思是否符合原文，给分与符合程度；不符合时逐项指出问题类型、原文片段、你的译法、错因与改法，并逐词核对目标词、解析句子结构与语法搭配要点，给参考译文与另一种说法。词库内译错的词进错题本。",
request: z.object({
id: z.number().int(),
answer: z.string().trim().min(1).max(4000),
today: z.string().max(10).default(""),
}),
response: z.object({
id: z.number(), direction: z.string(), prompt: z.string(), answer: z.string(),
targets: z.array(transTargetOut), alreadyGraded: z.boolean(),
result: transResultOut,
}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.studyRecords).where(eq(schema.studyRecords.id, args.id));
const row = rows[0];
if (!row || row.kind !== "translation") throw new Error("这道题找不到了，请重新出题");
let payload: TransPayload;
try { payload = JSON.parse(row.payload) as TransPayload; } catch { throw new Error("这道题的数据读不出来，请重新出题"); }
if (payload.result) {
return {
id: row.id, direction: payload.direction, prompt: payload.prompt,
answer: payload.answer, targets: payload.targets, alreadyGraded: true, result: payload.result,
};
}
const en2cn = payload.direction === "en2cn";
const targetList = payload.targets.map((t) => `「${t.word}」(${t.meaning})`).join("、");
const gradeSchema = z.object({
score: z.number().min(0).max(100),
verdict: z.enum(["意思准确", "基本准确", "部分偏离", "意思不符"]),
meaningMatch: z.number().min(0).max(100),
summary: z.string(),
issues: z.array(z.object({
type: z.enum(["漏译", "误译", "词义理解", "时态语态", "语法", "搭配", "语序", "大小写", "语气程度", "表达不自然"]),
sourcePart: z.string(), yourPart: z.string(), explain: z.string(), fix: z.string(),
})).max(8),
wordChecks: z.array(z.object({
word: z.string(),
status: z.enum(["准确", "有偏差", "未译出", "误用"]),
note: z.string(),
})).max(30),
structure: z.string(),
keyPoints: z.array(z.string()).max(6),
reference: z.string(), alternative: z.string(), tip: z.string(),
});
const criteria = en2cn
? "研判标准（英译中）：只看意思是否忠实完整——信息有没有漏、关键意思有没有译反或译偏、时态语态和逻辑关系（因果/转折/条件）有没有传达到、中文是否通顺自然。换一种说法但意思对，不扣分；不要按字面逐词对答案。issues 逐项指出：type 问题类型、sourcePart 出问题的英文原文片段、yourPart 他对应的中文译法（漏译就写「（未译）」）、explain 用中文详细讲清为什么不对、原文到底是什么意思、容易错在哪，fix 给出这一处正确的中文译法。wordChecks 对每个目标词判断：他在译文里有没有把这个词在句中的意思准确译出来（准确/有偏差/未译出/误用），note 一句话说明，讲清该词在本句的义项。"
: "研判标准（中译英）：意思是否完整准确、语法是否正确（时态/语态/主谓一致/冠词/介词）、搭配是否地道、每个目标词是否真用上且用对义项与搭配、大小写是否正确（月份星期语言国家节日专有名词与 I 大写、句首大写）。issues 逐项指出：type 问题类型、sourcePart 出问题的中文原文片段、yourPart 他对应的英文写法（漏译就写「（未译）」）、explain 用中文详细讲清为什么不对、正确规则是什么、为什么容易错，fix 给出这一处正确的英文写法。wordChecks 对每个目标词判断是否用上且用对（准确/有偏差/未译出/误用；没写这个词算未译出，形近词不算用上，如 maybe 不是 may），note 一句话说明。";
const out = await ctx.inference.complete(
`你是严格但讲理的翻译研判老师。题目（${en2cn ? "英文原文，译成中文" : "中文原文，译成英文"}）：「${payload.prompt}」。参考译文（只作对照，不要要求他和参考译文一字不差）：「${payload.reference}」。目标词共 ${payload.targets.length} 个：${targetList}。学习者提交的译文：「${args.answer}」。
${criteria}
给 score 0-100 分与 meaningMatch 意思符合程度 0-100（意思全对给 95 以上；漏一处次要信息 80-90；关键意思偏离 50-75；大意都不对 50 以下），verdict 按符合程度选：意思准确/基本准确/部分偏离/意思不符。summary 用中文总评两三句：先说意思对不对、大问题在哪，再肯定译得好的地方，不要空泛套话。没有问题时 issues 给空数组。structure 用中文解析原句结构：主干是什么、从句/修饰成分怎么挂、翻译时语序怎么调整，讲给学习者听懂。keyPoints 列 3-6 条本句值得记的语法/搭配/词义要点，每条一句话带例子。reference 给一份准确自然的参考译文，alternative 给另一种同样正确的说法（换句式或换词），tip 给一条针对他这次问题的具体改进建议。${CAP_RULE}`,
{ schema: gradeSchema, timeout_secs: 150 },
);
// 逐词核对以服务器为准补齐：模型漏报的词补上；中译英没真写出的词不许算准确
const checkByWord = new Map(out.wordChecks.map((c) => [c.word.trim().toLowerCase(), c]));
const wordChecks = payload.targets.map((t) => {
const c = checkByWord.get(t.word.toLowerCase());
let status = c?.status ?? "未译出";
let note = c?.note ?? "这次没有核对到这个词，按未译出处理。";
if (!en2cn && !wordPresent(args.answer, t.word) && status === "准确") {
status = "未译出";
note = `译文里没有真正出现 ${t.word}（形近词不算，如 maybe 不是 may；专有名词大小写写错也不算），按未用上处理。`;
}
return { word: t.word, status, note };
});
const badWords = wordChecks.filter((c) => c.status !== "准确");
const cap = badWords.length
? Math.max(35, Math.round((100 * (wordChecks.length - badWords.length)) / Math.max(1, wordChecks.length)) + 15)
: 100;
const score = Math.round(Math.min(out.score, cap));
const result: TransResult = {
score, verdict: out.verdict, meaningMatch: Math.round(out.meaningMatch),
summary: out.summary, issues: out.issues, wordChecks,
structure: out.structure, keyPoints: out.keyPoints,
reference: en2cn ? out.reference : fixCaseInText(out.reference, true),
alternative: en2cn ? out.alternative : fixCaseInText(out.alternative, true),
tip: out.tip,
};
// 词库内的目标词：译错/没译出进错题本提前复习；译对只轻量记录，不刷连对与掌握
const today = args.today || new Date().toISOString().slice(0, 10);
const bankRows = await db.select().from(schema.words);
const bankById = new Map(bankRows.map((r) => [r.id, r]));
for (const t of payload.targets) {
if (!t.inBank || !t.wordId) continue;
const wordRow = bankById.get(t.wordId);
if (!wordRow) continue;
const check = wordChecks.find((c) => c.word === t.word);
const ok = check?.status === "准确";
await applyAttempt(ctx, wordRow, {
correct: ok, mode: "translation", today,
errorKind: ok ? "" : en2cn ? "词义混淆" : "造句用错",
assisted: ok,
});
}
payload.answer = args.answer;
payload.result = result;
await db.update(schema.studyRecords).set({
payload: JSON.stringify(payload), updatedAt: Date.now(),
title: `${row.title} · ${score}分`,
}).where(eq(schema.studyRecords.id, row.id));
ctx.invalidateQueries();
return {
id: row.id, direction: payload.direction, prompt: payload.prompt,
answer: args.answer, targets: payload.targets, alreadyGraded: false, result,
};
},
}),

makeListening: defineAction({
description: "服务器用词库单词生成一篇听力短文+3道理解题（可朗读、答题判分）。",
request: z.object({}),
response: z.object({
id: z.number(),
title: z.string(), passage: z.string(), passageCn: z.string(), usedWords: z.array(z.string()),
questions: z.array(z.object({ q: z.string(), options: z.array(z.string()), answer: z.number(), explain: z.string()})),
}),
async handler(ctx) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.words).orderBy(desc(schema.words.wrongCount));
if (rows.length < 3) throw new Error("词库至少要有 3 个单词才能生成听力短文");
const pool = rows.slice(0, 20).map((r) => `${r.word}(${r.meaning})`).join(", ");
const out = await ctx.inference.complete(
`用这些正在学习的英文单词写一篇 80-120 词的英文听力短文（小故事或日常场景，自然地道，尽量用上其中 5-8 个词）：${pool}。给标题、短文、中文翻译、用到的词库单词原形，再出 3 道英文理解选择题（每题 4 个选项，answer 是正确选项下标 0-3，explain 用中文讲解为什么）。题目要考听懂内容，不要考单词释义。${CAP_RULE}`,
{ schema: z.object({
title: z.string(), passage: z.string(), passageCn: z.string(), usedWords: z.array(z.string()),
questions: z.array(z.object({ q: z.string(), options: z.array(z.string()).min(2).max(4), answer: z.number().int().min(0).max(3), explain: z.string()})).min(1).max(3),
}), timeout_secs: 60},
);
const passage = fixCaseInText(out.passage, true);
// 用到的词库词服务器逐词核验，不信模型自报
const usedWords = rows.map((r) => r.word).filter((w) => wordPresent(passage, w));
const data = { title: out.title, passage, passageCn: out.passageCn, usedWords, questions: out.questions };
const [saved] = await db.insert(schema.studyRecords).values({
kind: "listening", title: out.title, payload: JSON.stringify({ ...data, picked: {} }),
createdAt: Date.now(), updatedAt: Date.now(),
}).returning();
ctx.invalidateQueries();
return { id: saved?.id ?? 0, ...data };
},
}),

toggleFavorite: defineAction({
description: "收藏/取消收藏一句服务器生成的句子。",
request: z.object({ id: z.number(), favorite: z.boolean()}),
response: z.object({ ok: z.boolean()}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
await db.update(schema.sentences).set({ favorite: args.favorite? 1: 0}).where(eq(schema.sentences.id, args.id));
ctx.invalidateQueries(); return { ok: true};
},
}),

deleteSentence: defineAction({
description: "删除一句已生成的句子。",
request: z.object({ id: z.number()}),
response: z.object({ ok: z.boolean()}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
await db.delete(schema.sentences).where(eq(schema.sentences.id, args.id));
ctx.invalidateQueries(); return { ok: true};
},
}),

importJson: defineAction({
description: "导入 JSON 词库到服务器（全字段往返无损：释义/词性/音标/例句/翻译/近义/搭配/派生/词根拆解/分级/进度都恢复；已有词更新内容字段，进度以文件为准恢复）。",
request: z.object({ words: z.array(z.object({
word: z.string().max(60), meaning: z.string().max(500).default(""), phonetic: z.string().max(80).default(""),
pos: z.string().max(60).default(""), example: z.string().max(600).default(""), exampleCn: z.string().max(600).default(""),
synonyms: z.array(z.string()).max(10).default([]), root: z.string().max(600).default(""),
collocations: z.array(z.string()).max(10).default([]), derivatives: z.array(z.string()).max(10).default([]),
level: z.string().max(60).default(""),
rootKey: z.string().max(40).default(""), rootMeaning: z.string().max(120).default(""),
rootParts: z.array(z.object({ text: z.string().max(40), type: z.string().max(20), meaning: z.string().max(120) })).max(8).default([]),
rootMnemonic: z.string().max(600).default(""), rootOrigin: z.string().max(600).default(""),
syllables: z.array(z.object({ text: z.string().max(40), phonetic: z.string().max(60) })).max(8).default([]),
stressIndex: z.number().int().min(-1).max(7).default(-1), pronTips: z.string().max(600).default(""),
freqBand: z.string().max(20).default(""), examFreq: z.string().max(10).default(""), examLevels: z.string().max(60).default(""),
rootFamily: z.array(z.object({ word: z.string().max(60), meaning: z.string().max(200) })).max(10).default([]),
hookSound: z.string().max(200).default(""), hookScene: z.string().max(600).default(""), hookStory: z.string().max(600).default(""),
correctCount: z.number().int().min(0).max(100000).optional(), wrongCount: z.number().int().min(0).max(100000).optional(),
streak: z.number().int().min(0).max(100000).optional(), mastered: z.boolean().optional(),
familiarity: z.number().int().min(0).max(3).optional(), intervalDays: z.number().int().min(0).max(3650).optional(),
dueAt: z.number().optional(), stability: z.number().min(0).max(3650).optional(), difficulty: z.number().min(0).max(10).optional(),
})).max(2000)}),
response: z.object({ added: z.number(), updated: z.number(), skipped: z.number()}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const existing = new Map((await db.select().from(schema.words)).map((r) => [r.word.toLowerCase(), r]));
let added = 0, updated = 0, skipped = 0;
const newlyAdded: string[] = [];
for (const w of args.words) {
const word = canonicalWord(w.word.trim(), w.meaning);
if (!word || !/^[A-Za-z]/.test(word)) { skipped++; continue; }
const content = {
word, meaning: w.meaning, phonetic: w.phonetic, pos: w.pos,
example: fixCaseInText(w.example, true), exampleCn: w.exampleCn,
synonyms: JSON.stringify(fixList(w.synonyms)), root: fixCaseInText(w.root),
collocations: JSON.stringify(fixList(w.collocations)), derivatives: JSON.stringify(fixList(w.derivatives)),
level: w.level, rootKey: w.rootKey, rootMeaning: w.rootMeaning,
rootParts: JSON.stringify(w.rootParts), rootMnemonic: w.rootMnemonic, rootOrigin: w.rootOrigin,
rootFamily: JSON.stringify(w.rootFamily),
hookSound: w.hookSound, hookScene: w.hookScene, hookStory: w.hookStory,
...pronCols(cleanPronFreq(word, w.phonetic, { syllables: w.syllables.length ? w.syllables : undefined, stressIndex: Math.max(0, w.stressIndex), pronTips: w.pronTips, freqBand: w.freqBand, examFreq: w.examFreq, examLevels: w.examLevels })),
...(w.syllables.length ? {} : { syllables: "[]", stressIndex: -1 }),
};
const progress: Record<string, number> = {};
if (w.correctCount !== undefined) progress.correctCount = w.correctCount;
if (w.wrongCount !== undefined) progress.wrongCount = w.wrongCount;
if (w.streak !== undefined) progress.streak = w.streak;
if (w.mastered !== undefined) progress.mastered = w.mastered ? 1 : 0;
if (w.familiarity !== undefined) progress.familiarity = w.familiarity;
if (w.intervalDays !== undefined) progress.intervalDays = w.intervalDays;
if (w.dueAt !== undefined) progress.dueAt = w.dueAt;
if (w.stability !== undefined) progress.stability = Math.round(w.stability * 10);
if (w.difficulty !== undefined) progress.difficulty = Math.round(w.difficulty * 10);
const old = existing.get(word.toLowerCase());
if (old) {
await db.update(schema.words).set({ ...content, ...progress, updatedAt: new Date() }).where(eq(schema.words.id, old.id));
updated++;
} else {
await db.insert(schema.words).values({ ...content, dueAt: Date.now(), ...progress });
existing.set(word.toLowerCase(), old as never); added++; newlyAdded.push(word);
}
}
if (newlyAdded.length) await warmWordsAudio(ctx, newlyAdded); // 新导入词预生成读音缓存
ctx.invalidateQueries();
return { added, updated, skipped };
},
}),

resetProgress: defineAction({
description: "清空服务器上的练习记录与掌握进度（保留词库）。",
request: z.object({}),
response: z.object({ ok: z.boolean()}),
async handler(ctx) {
const db = ctx.db<typeof schema>();
await db.delete(schema.attempts);
const rows = await db.select().from(schema.words);
for (const r of rows) await db.update(schema.words).set({ correctCount: 0, wrongCount: 0, streak: 0, mastered: 0, familiarity: 0, intervalDays: 0, ease: 250, dueAt: Date.now()}).where(eq(schema.words.id, r.id));
ctx.invalidateQueries(); return { ok: true};
},
}),
fixExistingWords: defineAction({
description: "全面检查并修正服务器词库现有全部单词与句子：拼写原形、释义/词性一致性、音标、月份星期专有名词大小写、例句句首与 I 大写；只改错误字段，不动学习进度。",
request: z.object({}),
response: z.object({ checked: z.number(), fixed: z.number(), fixes: z.array(z.string())}),
async handler(ctx) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.words);
const fixes: string[] = [];
// 已知错误逐个修正（逐词核查发现：原形/拼写/释义词性不一致/音标）
const SPECIAL: Record<string, Partial<{ word: string; meaning: string; pos: string; phonetic: string; example: string; exampleCn: string; synonyms: string[]; level: string; collocations: string[]; derivatives: string[]; root: string}>> = {
bridges: { word: "bridge"},
kungfu: { word: "kung fu"},
"looking forward": { word: "look forward to", pos: "v. phr."},
may: { word: "May", meaning: "五月", pos: "n.", phonetic: "/meɪ/", example: "My birthday is in May, when the weather is warm and sunny.", exampleCn: "我的生日在五月，那时天气温暖晴朗。", synonyms: [], level: "小学/初中", collocations: ["in May 在五月", "early May 五月初", "May Day 五一国际劳动节", "last May 去年五月"], derivatives: [], root: "May 源自罗马女神 Maia（迈亚），五月春意最盛；注意月份 May 首字母大写，与情态动词 may（可以）区分。"},
march: { word: "March", meaning: "三月", pos: "n.", phonetic: "/mɑːrtʃ/",
example: "Spring begins in March, and flowers start to bloom everywhere.",
exampleCn: "春天从三月开始，各处的花都开始绽放。",
synonyms: [], level: "小学/初中",
collocations: ["in March 在三月", "early March 三月初", "last March 去年三月", "March 8th 三月八日"],
derivatives: [],
root: "三月 March 源自罗马战神 Mars，首字母必须大写；小写 march 是动词「行进、游行」，如 march through the streets，别混。"},
august: { word: "August", meaning: "八月", pos: "n.", phonetic: "/ˈɔːɡəst/",
example: "We usually take a trip to the beach in August during the summer holiday.",
exampleCn: "我们通常在八月暑假去海边旅行。",
synonyms: [], level: "小学/初中",
collocations: ["in August 在八月", "early August 八月初", "last August 去年八月", "August 1st 八月一日"],
derivatives: [],
root: "八月 August 以罗马皇帝 Augustus（奥古斯都）命名，首字母必须大写；小写 august 是形容词「威严的、庄严的」，读音也不同，别混。"},
useful: { phonetic: "/ˈjuːsfəl/"},
july: { word: "July", phonetic: "/dʒuˈlaɪ/"},
talk: { phonetic: "/tɔːk/"},
};
const taken = new Set(rows.map((r) => r.word.toLowerCase()));
let fixed = 0;
for (const r of rows) {
// march/august 的月份修正只在释义含「月」时套用，用户若存的是行进/威严义不强改
const spRaw = SPECIAL[r.word.toLowerCase()]?? {};
const sp = (r.word.toLowerCase() === "march" || r.word.toLowerCase() === "august") && !/月/.test(r.meaning) ? {} : spRaw;
const meaning = sp.meaning?? r.meaning;
let word = sp.word?? canonicalWord(r.word, meaning);
if (word.toLowerCase()!== r.word.toLowerCase() && taken.has(word.toLowerCase())) word = r.word; // 与已有词重名则不改名
const posPrefix = meaning.match(/^((?:modal\s+)?(?:vt|vi|adj|adv|prep|conj|pron|num|art|interj|aux|n|v)\.)\s*/);
const cleanMeaning = meaning.replace(/(^|[；;]\s*)(?:modal\s+)?(?:vt|vi|adj|adv|prep|conj|pron|num|art|interj|aux|n|v)\.\s*/g, "$1").trim();
const next = {
word,
meaning: cleanMeaning,
pos: sp.pos ?? (r.pos.trim() || (posPrefix ? posPrefix[1] : r.pos)),
phonetic: sp.phonetic?? r.phonetic,
example: fixCaseInText(sp.example?? r.example, true),
exampleCn: sp.exampleCn?? r.exampleCn,
synonyms: JSON.stringify(fixList(sp.synonyms?? parseArr(r.synonyms))),
root: fixCaseInText(sp.root ?? r.root),
collocations: JSON.stringify(fixList(sp.collocations ?? parseArr(r.collocations))),
derivatives: JSON.stringify(fixList(sp.derivatives ?? parseArr(r.derivatives))),
level: sp.level?? r.level,
};
const changed: string[] = [];
if (next.word!== r.word) changed.push(`${r.word} → ${next.word}`);
if (next.meaning!== r.meaning) changed.push(`${next.word} 释义修正`);
if (next.pos!== r.pos) changed.push(`${next.word} 词性 ${r.pos} → ${next.pos}`);
if (next.phonetic!== r.phonetic) changed.push(`${next.word} 音标 ${r.phonetic} → ${next.phonetic}`);
if (next.example!== r.example) changed.push(`${next.word} 例句大小写修正`);
if (next.synonyms!== r.synonyms || next.collocations!== r.collocations || next.derivatives!== r.derivatives || next.root!== r.root) changed.push(`${next.word} 搭配/派生/记忆法大小写修正`);
if (changed.length) {
await db.update(schema.words).set({...next, updatedAt: new Date()}).where(eq(schema.words.id, r.id));
fixes.push(...changed); fixed++;
}
}
// 补齐缺失的月份词条（June/September 曾缺失；月份成套才好背，首字母大写）
const MONTH_ENTRIES: Record<string, { meaning: string; phonetic: string; example: string; exampleCn: string; collocations: string[]; root: string}> = {
June: { meaning: "六月", phonetic: "/dʒuːn/", example: "School ends in June, and the summer holiday begins.", exampleCn: "学校在六月放假，暑假开始了。", collocations: ["in June 在六月", "early June 六月初", "last June 去年六月", "June 1st 六月一日（儿童节）"], root: "June 源自罗马女神 Juno（朱诺），婚姻与家庭的守护神；月份首字母必须大写。" },
September: { meaning: "九月", phonetic: "/sepˈtembər/", example: "The new school year starts in September.", exampleCn: "新学年在九月开始。", collocations: ["in September 在九月", "early September 九月初", "last September 去年九月", "September 10th 九月十日（教师节）"], root: "源自拉丁语 septem（七），古罗马历中九月曾是第七个月；记 sept- 表示「七」，月份首字母必须大写。" },
};
const haveNow = new Set((await db.select().from(schema.words)).map((r) => r.word.toLowerCase()));
for (const [word, e] of Object.entries(MONTH_ENTRIES)) {
if (haveNow.has(word.toLowerCase())) continue;
await db.insert(schema.words).values({
word, meaning: e.meaning, pos: "n.", phonetic: e.phonetic, example: e.example, exampleCn: e.exampleCn,
synonyms: "[]", root: e.root, collocations: JSON.stringify(e.collocations), derivatives: "[]",
level: "小学/初中", dueAt: Date.now(),
});
await warmWordAudio(ctx, word);
fixes.push(`补齐缺失月份：${word} ${e.meaning}`); fixed++;
}
// 例句里找不到目标词本身（挖空会失效）：服务器重新识别例句，只换例句不动其他
const rowsNow = await db.select().from(schema.words);
for (const r of rowsNow) {
if (r.example && wordPresent(r.example, r.word)) continue;
try {
const info = await identify(ctx, r.word);
if (info.valid && wordPresent(info.example, r.word)) {
await db.update(schema.words).set({ example: fixCaseInText(info.example, true), exampleCn: info.exampleCn, updatedAt: new Date()}).where(eq(schema.words.id, r.id));
fixes.push(`${r.word} 例句不含目标词，已换新例句`); fixed++;
}
} catch { /* 单个失败跳过 */ }
}
// 已生成句子：句首/专有名词大小写 + usedWords 按服务器逐词核验重算（is good at 也认 be good at）
const sents = await db.select().from(schema.sentences);
const bankWords = (await db.select().from(schema.words)).map((r) => r.word);
const wordByLower = new Map(bankWords.map((w) => [w.toLowerCase(), w]));
for (const s of sents) {
const en = fixCaseInText(s.en, true);
const verified = bankWords.filter((w) => wordPresent(en, w));
const kept = parseArr(s.usedWords).map((u) => wordByLower.get(u.toLowerCase())?? canonicalWord(u)).filter((u) => wordPresent(en, u));
const used = [...new Set([...kept, ...verified])];
if (en!== s.en || JSON.stringify(used)!== s.usedWords) {
await db.update(schema.sentences).set({ en, usedWords: JSON.stringify(used)}).where(eq(schema.sentences.id, s.id));
fixes.push(`句子修正（大小写/用到词重算）：${en.slice(0, 40)}…`);
}
}
if (fixes.length) ctx.invalidateQueries();
return { checked: rows.length, fixed, fixes};
},
}),

generateExam: defineAction({
description: "按中国英语考试风格根据词库生成一套试卷：听力、单项选择、完形填空、阅读理解、选词填空、首字母填空、翻译、写作；难度小学/初中/高中/四级可选，含答案解析，存服务器。",
request: z.object({ level: z.enum(["小学", "初中", "高中", "四级"])}),
response: z.object({ id: z.number(), level: z.string(), title: z.string(), minutes: z.number(), paper: z.string()}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.words).orderBy(desc(schema.words.wrongCount));
if (rows.length < 8) throw new Error("词库至少要有 8 个单词才能根据词库出卷，先去加几个词");
const bank = rows.slice(0, 60).map((r) => `${r.word}(${r.meaning})`).join(", ");
const spec: Record<string, { minutes: number; desc: string}> = {
"小学": { minutes: 45, desc: "小学英语：词汇以课标小学词为主，句子简单现在时/一般过去时，听力短对话，阅读80词左右，写作5句左右"},
"初中": { minutes: 60, desc: "初中英语（中考风格）：词汇初中课标，语法覆盖时态/被动/宾语从句/比较级，完形与阅读各150-200词，写作80词左右"},
"高中": { minutes: 90, desc: "高中英语（高考风格）：词汇高中课标，语法覆盖非谓语/定语从句/虚拟语气，完形与阅读各250-300词，写作100词左右"},
"四级": { minutes: 90, desc: "大学英语四级风格：词汇四级大纲，听力长对话/短文，完形与阅读各300词左右，翻译中国文化/社会话题，写作120-180词议论文"},
};
const s = spec[args.level] as { minutes: number; desc: string};
const base = `你是中国英语考试命题老师。根据学生词库出「${args.level}」难度试卷。难度要求：${s.desc}。尽量自然用上词库单词（尤其错题词靠前）：${bank}。${CAP_RULE}题目不能有歧义，正确答案唯一，解析用中文讲清考点。`;
const mcq = z.object({ q: z.string(), options: z.array(z.string()).length(4), answer: z.number().int().min(0).max(3), explain: z.string(), word: z.string().describe("本题考查的词库单词原形，没有填空字符串")});
const normalizeBlanks = (passage: string) => { let n = 0; return passage.replace(/【\d+】|_{2,}\s*\d*\s*_{0,}|…|\.\.\./g, () => `【${++n}】`); };
const blankCount = (passage: string) => (normalizeBlanks(passage).match(/【\d+】/g) ?? []).length;
const uniqCI = (arr: string[]) => new Set(arr.map((x) => x.trim().toLowerCase())).size === arr.length;
const genPartB = (extra: string) => ctx.inference.complete(
`${base}出两部分：1) 完形填空：一篇英文短文挖恰好10个空，空号依次写成 【1】到【10】，每空4个选项（选项互不重复）。2) 阅读理解：一篇英文短文加5道选择题（每题4选项，选项互不重复）。${extra}`,
{ schema: z.object({
cloze: z.object({ passage: z.string(), passageCn: z.string(), questions: z.array(z.object({ options: z.array(z.string()).length(4), answer: z.number().int().min(0).max(3), explain: z.string(), word: z.string()})).length(10)}),
reading: z.object({ passage: z.string(), passageCn: z.string(), questions: z.array(mcq).length(5)}),
}), timeout_secs: 180},
);
const genPartC = (extra: string) => ctx.inference.complete(
`${base}出四部分：1) 选词填空：给10个互不重复的备选词（优先词库词），一篇短文挖恰好8个空（空号 【1】到【8】），每空从备选词选一个且每个词最多用一次，answers 按空号给正确词，8个答案互不重复且都必须在10个备选词里。2) 首字母填空：一篇短文挖恰好8个空（空号 【1】到【8】），每空给首字母提示（hints 与 answers 首字母一致），answers 给完整单词且8个互不重复。3) 翻译3句：中文句子译成英文，给参考译文与解析。4) 写作1题（满分20分，评分要点按20分写）：中文写作要求（题目、要点、词数），给范文与评分要点。翻译每句满分3分。${extra}`,
{ schema: z.object({
wordBank: z.object({ words: z.array(z.string()).length(10), passage: z.string(), passageCn: z.string(), answers: z.array(z.string()).length(8), explains: z.array(z.string()).length(8)}),
initials: z.object({ passage: z.string(), passageCn: z.string(), hints: z.array(z.string()).length(8), answers: z.array(z.string()).length(8), explains: z.array(z.string()).length(8)}),
translation: z.array(z.object({ cn: z.string(), reference: z.string(), explain: z.string()})).length(3),
writing: z.object({ prompt: z.string(), model: z.string(), rubric: z.string()}),
}), timeout_secs: 180},
);
const genPartA = (extra: string) => ctx.inference.complete(
`${base}出两部分：1) 听力：一段英文听力材料（对话或短文，朗读约1-2分钟），再出5道英文理解选择题（每题4选项，选项互不重复）。2) 单项选择10题：考词汇辨析与语法，题干含空格用 ____ 表示，每题4选项（选项互不重复，正确答案只能出现一次，不要把正确选项复制两遍充数）。${extra}`,
{ schema: z.object({
listening: z.object({ script: z.string(), scriptCn: z.string(), questions: z.array(mcq).length(5)}),
choice: z.array(mcq).length(10),
}), timeout_secs: 180},
);
const [partA0, partB0, partC0] = await Promise.all([genPartA(""), genPartB(""), genPartC("")]);
// 服务器校验命题质量：全卷每题选项互不重复、空号数对齐、选词备选/答案不重复且答案在备选内、
// 首字母答案不重复；不合格重出该部分一次
let partA = partA0;
if ([...partA.listening.questions, ...partA.choice].some((q) => !uniqCI(q.options))) {
partA = await genPartA(`上一稿有题目的选项重复（如 April/April）。这一稿每题4个选项必须互不相同，交稿前逐题检查。`);
}
let partB = partB0;
if (blankCount(partB.cloze.passage) !== 10 || [...partB.cloze.questions, ...partB.reading.questions].some((q) => !uniqCI(q.options))) {
partB = await genPartB(`上一稿完形空号数或选项重复不合格。这一稿完形必须恰好10个空 【1】到【10】，完形与阅读每题4个选项互不重复，交稿前数一遍。`);
}
let partC = partC0;
const partCOk = (c: typeof partC0) =>
blankCount(c.wordBank.passage) === 8 && blankCount(c.initials.passage) === 8 &&
uniqCI(c.wordBank.words) && uniqCI(c.wordBank.answers) && uniqCI(c.initials.answers) &&
c.wordBank.answers.every((a) => c.wordBank.words.some((w) => w.trim().toLowerCase() === a.trim().toLowerCase())) &&
c.initials.answers.every((a, i) => a.trim().toLowerCase().startsWith((c.initials.hints[i] ?? "").trim().toLowerCase().slice(0, 1)));
if (!partCOk(partC)) {
partC = await genPartC(`上一稿选词/首字母不合格（空号数、重复词或答案不在备选内）。这一稿逐项自查：选词备选10个互不重复、答案8个互不重复且都在备选里、两篇短文各恰好8个空、首字母答案8个互不重复且与提示首字母一致。`);
}
// 全卷大小写兜底纠正（选项里的专有名词、短文句首/I/月份星期）
const meaningByLower = new Map(rows.map((r) => [r.word.toLowerCase(), r.meaning]));
const canonBank = (w: string) => canonicalWord(w, meaningByLower.get(w.trim().toLowerCase()) ?? "");
const fixMcq = (q: z.infer<typeof mcq>) => ({...q, q: fixCaseInText(q.q, true), options: q.options.map((o) => fixCaseInText(o)), word: q.word? canonBank(q.word): ""});
const paper = {
listening: { script: fixCaseInText(partA.listening.script, true), scriptCn: partA.listening.scriptCn, questions: partA.listening.questions.map(fixMcq)},
choice: partA.choice.map(fixMcq),
cloze: { passage: normalizeBlanks(fixCaseInText(partB.cloze.passage, true)), passageCn: partB.cloze.passageCn, questions: partB.cloze.questions.map((q) => ({...q, options: q.options.map((o) => fixCaseInText(o)), word: q.word? canonBank(q.word): ""}))},
reading: { passage: fixCaseInText(partB.reading.passage, true), passageCn: partB.reading.passageCn, questions: partB.reading.questions.map(fixMcq)},
wordBank: { words: partC.wordBank.words.map((w) => canonBank(w)), passage: normalizeBlanks(fixCaseInText(partC.wordBank.passage, true)), passageCn: partC.wordBank.passageCn, answers: partC.wordBank.answers.map((w) => canonBank(w)), explains: partC.wordBank.explains},
initials: { passage: normalizeBlanks(fixCaseInText(partC.initials.passage, true)), passageCn: partC.initials.passageCn, hints: partC.initials.hints, answers: partC.initials.answers.map((w) => canonBank(w)), explains: partC.initials.explains},
translation: partC.translation.map((t) => ({...t, reference: fixCaseInText(t.reference, true)})),
writing: { prompt: partC.writing.prompt, model: fixCaseInText(partC.writing.model, true), rubric: partC.writing.rubric},
};
const title = `${args.level}英语试卷 · ${new Date().toISOString().slice(0, 10)}`;
const [row] = await db.insert(schema.exams).values({ level: args.level, title, paper: JSON.stringify(paper)}).returning();
if (!row) throw new Error("试卷保存失败，请重试");
ctx.invalidateQueries();
return { id: row.id, level: args.level, title, minutes: s.minutes, paper: JSON.stringify(paper)};
},
}),

gradeExamSubjective: defineAction({
description: "批改试卷翻译与写作：按中国考试评分标准给分、纠错、点评。",
request: z.object({
level: z.string().max(10),
translations: z.array(z.object({ cn: z.string().max(300), reference: z.string().max(500), answer: z.string().max(1000)})).max(3),
writing: z.object({ prompt: z.string().max(1000), model: z.string().max(3000), answer: z.string().max(4000)}),
}),
response: z.object({
translationScores: z.array(z.number()), translationFeedback: z.array(z.string()),
writingScore: z.number(), writingFeedback: z.string(),
}),
async handler(ctx, args) {
const out = await ctx.inference.complete(
`按中国「${args.level}」英语考试标准批改。翻译共${args.translations.length}句，每句满分3分（意思准确2分，语法拼写大小写1分；月份星期专有名词小写、I小写、句首小写都要扣分并指出）：${args.translations.map((t, i) => `第${i + 1}句中文「${t.cn}」参考「${t.reference}」学生译文「${t.answer || "（空白）"}」`).join("；")}。写作满分20分（内容要点、结构、语言准确与丰富、大小写标点）：要求「${args.writing.prompt}」，范文「${args.writing.model}」，学生作文「${args.writing.answer || "（空白）"}」。translationScores 每句0-3分可带0.5，translationFeedback 每句中文点评指出具体错误与改法；writingScore 0-20，writingFeedback 中文点评并给出改好的关键句。空白给0分。`,
{ schema: z.object({
translationScores: z.array(z.number().min(0).max(3)), translationFeedback: z.array(z.string()),
writingScore: z.number().min(0).max(20), writingFeedback: z.string(),
}), timeout_secs: 120},
);
return out;
},
}),

submitExam: defineAction({
description: "交卷存档：保存总分与答题详情，答错的词库单词记入错题本并按遗忘曲线排期，答对的记一次正确。",
request: z.object({
id: z.number(), score: z.number().min(0).max(100), detail: z.string().max(20000), today: z.string().max(10),
wrongWords: z.array(z.string().max(60)).max(60), correctWords: z.array(z.string().max(60)).max(60),
}),
response: z.object({ ok: z.boolean(), wrongBooked: z.number()}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const examRows = await db.select().from(schema.exams).where(eq(schema.exams.id, args.id));
if (examRows[0] && examRows[0].score >= 0) return { ok: true, wrongBooked: 0 }; // 已交过卷：不重复记分、不重复进错题本
await db.update(schema.exams).set({ score: Math.round(args.score), result: args.detail, draft: "" }).where(eq(schema.exams.id, args.id));
const rows = await db.select().from(schema.words);
const byLower = new Map(rows.map((r) => [r.word.toLowerCase(), r]));
let wrongBooked = 0;
const seen = new Set<number>();
for (const [list, correct] of [[args.wrongWords, false], [args.correctWords, true]] as [string[], boolean][]) {
for (const w of list) {
const row = byLower.get(w.trim().toLowerCase());
if (!row || seen.has(row.id)) continue;
seen.add(row.id);
const grade = correct? 2: 0;
const sched = schedule(row, grade, await retentionOf(ctx));
const streak = correct? row.streak + 1: 0;
await db.batch([
db.insert(schema.attempts).values({ wordId: row.id, mode: "exam", correct: correct? 1: 0, day: args.today}),
db.update(schema.words).set({
correctCount: row.correctCount + (correct? 1: 0), wrongCount: row.wrongCount + (correct? 0: 1), streak,
mastered:!correct? 0: streak >= 3? 1: row.mastered, lastResult: correct? "correct": "wrong", updatedAt: new Date(),...sched,
}).where(eq(schema.words.id, row.id)),
]);
if (!correct) wrongBooked++;
}
}
ctx.invalidateQueries();
return { ok: true, wrongBooked};
},
}),

listExams: defineAction({
description: "列出服务器上已生成的试卷与成绩（可重开查看/导出）。",
request: z.object({}),
response: z.object({ exams: z.array(z.object({ id: z.number(), level: z.string(), title: z.string(), score: z.number(), hasDraft: z.boolean(), createdAt: z.string()}))}),
async handler(ctx) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.exams).orderBy(desc(schema.exams.id)).limit(30);
return { exams: rows.map((r) => ({ id: r.id, level: r.level, title: r.title, score: r.score, hasDraft: !!r.draft && r.score < 0, createdAt: r.createdAt.toISOString()}))};
},
}),

getExam: defineAction({
description: "读取一张已生成试卷的全文与交卷结果。",
request: z.object({ id: z.number()}),
response: z.object({ id: z.number(), level: z.string(), title: z.string(), score: z.number(), paper: z.string(), result: z.string(), draft: z.string() }),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.exams).where(eq(schema.exams.id, args.id));
const r = rows[0]; if (!r) throw new Error("试卷不存在");
return { id: r.id, level: r.level, title: r.title, score: r.score, paper: r.paper, result: r.result, draft: r.draft };
},
}),


// ---- 新增：词书/摸底/文章提词/AI对话/真题风格例句/保持率 ----
setRetention: defineAction({
description: "设置记忆调度的目标保持率（80%–95%，默认 90%）。",
request: z.object({ percent: z.number().int().min(80).max(95) }),
response: z.object({ ok: z.boolean(), percent: z.number() }),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
await db.insert(schema.settings).values({ key: "retention", value: String(args.percent) })
.onConflictDoUpdate({ target: schema.settings.key, set: { value: String(args.percent) } });
ctx.invalidateQueries();
return { ok: true, percent: args.percent };
},
}),

lookupWord: defineAction({
description: "服务器识别一个英文单词/短语并返回中文释义/音标/词性/例句/词根（不存入词库，文章点词用）。",
request: z.object({ word: z.string().trim().min(1).max(60) }),
response: z.object({ valid: z.boolean(), word: z.string(), meaning: z.string(), phonetic: z.string(), pos: z.string(), example: z.string(), exampleCn: z.string(), rootMnemonic: z.string(), level: z.string(), inBank: z.boolean() }),
async handler(ctx, args) {
const existing = await findWordCI(ctx, args.word.trim());
if (existing) return { valid: true, word: existing.word, meaning: existing.meaning, phonetic: existing.phonetic, pos: existing.pos, example: existing.example, exampleCn: existing.exampleCn, rootMnemonic: existing.rootMnemonic, level: existing.level, inBank: true };
const info = await identify(ctx, args.word.trim());
const lemma = canonicalWord((info.lemma || args.word).trim(), info.meaning);
return { valid: info.valid, word: lemma, meaning: info.meaning, phonetic: info.phonetic, pos: info.pos, example: fixCaseInText(info.example, true), exampleCn: info.exampleCn, rootMnemonic: info.rootMnemonic, level: info.level, inBank: false };
},
}),

addWords: defineAction({
description: "批量加入指定英文单词（文章生词/失败重试用）：服务器并发识别存入，返回成功/已存在/失败清单。",
request: z.object({ words: z.array(z.string().trim().min(1).max(60)).max(100) }),
response: z.object({ added: z.number(), skipped: z.number(), failed: z.array(z.string()) }),
async handler(ctx, args) {
let added = 0, skipped = 0; const failed: string[] = []; let i = 0;
const list = [...new Set(args.words.map((w) => w.trim()).filter(Boolean))];
const worker = async () => {
while (i < list.length) {
const w = list[i++] as string;
try { const r = await upsertIdentified(ctx, w); if (!r.valid) failed.push(w); else if (r.existed) skipped++; else added++; }
catch { failed.push(w); }
}
};
await Promise.all([worker(), worker(), worker(), worker(), worker()]);
ctx.invalidateQueries();
return { added, skipped, failed };
},
}),

getWordbooks: defineAction({
description: "列出分级高频词书：每本总词量、已在词库数、已掌握数、完成进度。",
request: z.object({}),
response: z.object({ books: z.array(z.object({ level: z.string(), total: z.number(), inBank: z.number(), mastered: z.number(), generated: z.boolean() })) }),
async handler(ctx) {
const db = ctx.db<typeof schema>();
const bank = await db.select().from(schema.words);
const byLower = new Map(bank.map((r) => [r.word.toLowerCase(), r]));
const rows = await db.select().from(schema.wordbooks);
const byLevel = new Map(rows.map((r) => [r.level, parseArr(r.words)]));
return { books: BOOK_LEVELS.map((level) => {
const list = byLevel.get(level) ?? [];
const inBankRows = list.map((w) => byLower.get(w.toLowerCase())).filter((r): r is WordRow => !!r);
return { level, total: list.length, inBank: inBankRows.length, mastered: inBankRows.filter((r) => r.mastered === 1).length, generated: list.length > 0 };
}) };
},
}),

generateWordbook: defineAction({
description: "服务器生成/扩充一本分级高频词书词表（去重；more=true 在已有基础上再补一批新词）。",
request: z.object({ level: z.string().max(10), more: z.boolean().default(false) }),
response: z.object({ level: z.string(), total: z.number(), added: z.number() }),
async handler(ctx, args) {
if (!BOOK_LEVELS.includes(args.level)) throw new Error("级别不对");
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.wordbooks).where(eq(schema.wordbooks.level, args.level));
const existing = rows[0] ? parseArr(rows[0].words) : [];
if (existing.length && !args.more) return { level: args.level, total: existing.length, added: 0 };
const out = await ctx.inference.complete(
`给中文学习者整理「${args.level}」水平的高频核心英文词表，按重要性从高到低列 40 个单词原形（只要单词本身，不要释义）。${existing.length ? `不要重复这些已有的词：${existing.slice(0, 300).join(", ")}。` : ""}词要真的是该水平最常用、最该先背的实词（名词/动词/形容词/副词为主），不要代词、介词、连词、冠词、助动词等功能词，不要生僻词。${CAP_RULE}`,
{ schema: z.object({ words: z.array(z.string()).min(20).max(60) }), timeout_secs: 60 },
);
const have = new Set(existing.map((w) => w.toLowerCase()));
const fresh: string[] = [];
for (const raw of out.words) {
const w = canonicalWord(raw.trim());
if (!/^[A-Za-z][A-Za-z' -]*$/.test(w) || have.has(w.toLowerCase())) continue;
have.add(w.toLowerCase()); fresh.push(w);
}
const list = [...existing, ...fresh];
await db.insert(schema.wordbooks).values({ level: args.level, words: JSON.stringify(list), updatedAt: Date.now() })
.onConflictDoUpdate({ target: schema.wordbooks.level, set: { words: JSON.stringify(list), updatedAt: Date.now() } });
ctx.invalidateQueries();
return { level: args.level, total: list.length, added: fresh.length };
},
}),

importWordbookBatch: defineAction({
description: "分批导入词书：从词书里取下一批还没进词库的词，服务器并发识别补全释义/音标/词性/例句/词根/分级并排入复习；返回成功/跳过/失败与剩余，可暂停续导、失败重试。",
request: z.object({ level: z.string().max(10), batchSize: z.number().int().min(1).max(100).default(20) }),
response: z.object({ added: z.number(), skipped: z.number(), failed: z.array(z.string()), total: z.number(), inBank: z.number(), remaining: z.number() }),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.wordbooks).where(eq(schema.wordbooks.level, args.level));
const list = rows[0] ? parseArr(rows[0].words) : [];
if (!list.length) throw new Error("这本词书还没生成，先点生成词书");
const bank = new Set((await db.select().from(schema.words)).map((r) => r.word.toLowerCase()));
const todo = list.filter((w) => !bank.has(w.toLowerCase()));
const batch = todo.slice(0, args.batchSize);
let added = 0, skipped = 0; const failed: string[] = []; let i = 0;
const worker = async () => {
while (i < batch.length) {
const w = batch[i++] as string;
try { const r = await upsertIdentified(ctx, w); if (!r.valid) failed.push(w); else if (r.existed) skipped++; else added++; }
catch { failed.push(w); }
}
};
await Promise.all([worker(), worker(), worker(), worker(), worker()]);
const bankNow = new Set((await db.select().from(schema.words)).map((r) => r.word.toLowerCase()));
const inBank = list.filter((w) => bankNow.has(w.toLowerCase())).length;
ctx.invalidateQueries();
return { added, skipped, failed, total: list.length, inBank, remaining: list.length - inBank };
},
}),

startVocabTest: defineAction({
description: "词汇量摸底筛词：从该级词书抽20词，看词选义与拼写混合出题（服务器出题）。",
request: z.object({ level: z.string().max(10) }),
response: z.object({ level: z.string(), questions: z.array(z.object({ word: z.string(), type: z.string(), meaning: z.string(), pos: z.string(), phonetic: z.string(), example: z.string(), exampleCn: z.string(), options: z.array(z.string()) })) }),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.wordbooks).where(eq(schema.wordbooks.level, args.level));
const list = rows[0] ? parseArr(rows[0].words) : [];
if (list.length < 20) throw new Error("先生成这本词书再摸底");
const bank = new Set((await db.select().from(schema.words)).map((r) => r.word.toLowerCase()));
const pool = list.filter((w) => !bank.has(w.toLowerCase()));
const source = pool.length >= 20 ? pool : list;
const step = Math.max(1, Math.floor(source.length / 20));
const picked = Array.from({ length: 20 }, (_, i) => source[Math.min(source.length - 1, i * step)] as string);
const out = await ctx.inference.complete(
`给这 20 个英文单词各出摸底题素材：${picked.join(", ")}。每个给：word 原样回填、meaning 准确简短的中文释义（不带词性前缀）、pos 词性缩写、phonetic 美式音标、example 含该词或其变形的自然英文例句、exampleCn 例句中文翻译、distractors 5 个同水平其他单词的中文释义（不能和正确释义近义或部分重叠到也能算对，不能互相重复）。${CAP_RULE}`,
{ schema: z.object({ items: z.array(z.object({ word: z.string(), meaning: z.string(), pos: z.string(), phonetic: z.string(), example: z.string(), exampleCn: z.string(), distractors: z.array(z.string()).min(3).max(6) })).length(20) }), timeout_secs: 120 },
);
const byWord = new Map(out.items.map((it) => [it.word.trim().toLowerCase(), it]));
return { level: args.level, questions: picked.map((w, i) => {
const it = byWord.get(w.toLowerCase());
const meaning = it?.meaning ?? "";
// 干扰释义排除与正确释义部分重叠/近义的，防双解；过滤后不足3个就少给选项，界面明示
const cleanDistractors = [...new Set((it?.distractors ?? []).map((d) => d.trim()).filter(Boolean))]
.filter((d) => d !== meaning && !meaningOverlap(d, meaning)).slice(0, 3);
const options = i % 2 === 0 && it ? shuffleArr([meaning, ...cleanDistractors]) : [];
return { word: w, type: i % 2 === 0 ? "choice" : "spell", meaning,
pos: it?.pos ?? "", phonetic: it?.phonetic ?? "",
example: fixCaseInText(it?.example ?? "", true), exampleCn: it?.exampleCn ?? "", options };
}) };
},
}),

submitVocabTest: defineAction({
description: "提交摸底结果：存服务器，给出估计词汇量区间（标注为估计），返回大概率已会的词。",
request: z.object({ level: z.string().max(10), results: z.array(z.object({ word: z.string().max(60), correct: z.boolean() })).max(40) }),
response: z.object({ correct: z.number(), total: z.number(), estimateLow: z.number(), estimateHigh: z.number(), knownWords: z.array(z.string()) }),
async handler(ctx, args) {
const total = args.results.length;
const correct = args.results.filter((r) => r.correct).length;
const scale = BOOK_SCALE[args.level] ?? 3000;
const ratio = total ? correct / total : 0;
const estimateLow = Math.round(scale * Math.max(0, ratio - 0.15) / 50) * 50;
const estimateHigh = Math.round(scale * Math.min(1, ratio + 0.15) / 50) * 50;
const knownWords = args.results.filter((r) => r.correct).map((r) => r.word);
const db = ctx.db<typeof schema>();
await db.insert(schema.vocabTests).values({ level: args.level, correctCount: correct, totalCount: total, estimateLow, estimateHigh, knownWords: JSON.stringify(knownWords), createdAt: Date.now() });
ctx.invalidateQueries();
return { correct, total, estimateLow, estimateHigh, knownWords };
},
}),

markKnownWords: defineAction({
description: "把摸底测出已会的词一键标为已掌握跳过（服务器识别存入并标记掌握，不排进复习）。",
request: z.object({ words: z.array(z.string().trim().min(1).max(60)).max(60) }),
response: z.object({ marked: z.number(), failed: z.array(z.string()) }),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
let marked = 0; const failed: string[] = []; let i = 0;
const list = [...new Set(args.words)];
const worker = async () => {
while (i < list.length) {
const w = list[i++] as string;
try {
const r = await upsertIdentified(ctx, w);
if (!r.valid || !r.word) { failed.push(w); continue; }
await db.update(schema.words).set({ mastered: 1, stability: 300, difficulty: 30, familiarity: 3, intervalDays: 30, dueAt: Date.now() + 30 * 86400000, lastReviewAt: Date.now(), updatedAt: new Date() }).where(eq(schema.words.id, r.word.id));
marked++;
} catch { failed.push(w); }
}
};
await Promise.all([worker(), worker(), worker(), worker()]);
ctx.invalidateQueries();
return { marked, failed };
},
}),

extractChunk: defineAction({
description: "文章提词分段处理：对一段英文分词、归原形、统计词频（长文由客户端分段调用显示进度，不截断）。",
request: z.object({ text: z.string().min(1).max(8000) }),
response: z.object({ words: z.array(z.object({ word: z.string(), count: z.number() })), totalTokens: z.number() }),
async handler(ctx, args) {
void ctx;
const tokens = args.text.toLowerCase().match(/[a-z][a-z'-]*/g) ?? [];
const freq = new Map<string, number>();
for (const t of tokens) { const lemma = lemmatize(t); if (lemma.length >= 2) freq.set(lemma, (freq.get(lemma) ?? 0) + 1); }
return { words: [...freq.entries()].map(([word, count]) => ({ word, count })).sort((a, b) => b.count - a.count), totalTokens: tokens.length };
},
}),

saveArticle: defineAction({
description: "保存文章与提词结果到服务器（可重开），按词库标出已掌握/已在词库/生词并算生词率。",
request: z.object({ title: z.string().max(120).default(""), text: z.string().min(1).max(60000), words: z.array(z.object({ word: z.string().max(60), count: z.number().int().min(1).max(100000) })).max(20000) }),
response: z.object({ id: z.number(), totalTokens: z.number(), uniqueWords: z.number(), unknownWords: z.number(), unknownRate: z.number(), words: z.array(z.object({ word: z.string(), count: z.number(), status: z.string() })) }),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const [row] = await db.insert(schema.articles).values({ title: args.title || "未命名文章", body: args.text, words: JSON.stringify(args.words), createdAt: Date.now() }).returning();
if (!row) throw new Error("保存失败");
ctx.invalidateQueries();
return { id: row.id, ...(await articleStats(ctx, args.text, args.words)) };
},
}),

listArticles: defineAction({
description: "列出服务器上保存过的文章（可重开继续提词）。",
request: z.object({}),
response: z.object({ articles: z.array(z.object({ id: z.number(), title: z.string(), createdAt: z.number() })) }),
async handler(ctx) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.articles).orderBy(desc(schema.articles.id)).limit(30);
return { articles: rows.map((r) => ({ id: r.id, title: r.title, createdAt: r.createdAt })) };
},
}),

getArticle: defineAction({
description: "重开一篇保存的文章与提词结果（状态按当前词库重算）。",
request: z.object({ id: z.number() }),
response: z.object({ id: z.number(), title: z.string(), text: z.string(), totalTokens: z.number(), uniqueWords: z.number(), unknownWords: z.number(), unknownRate: z.number(), words: z.array(z.object({ word: z.string(), count: z.number(), status: z.string() })) }),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.articles).where(eq(schema.articles.id, args.id));
const r = rows[0]; if (!r) throw new Error("文章不存在");
let words: { word: string; count: number }[] = [];
try { words = JSON.parse(r.words) as { word: string; count: number }[]; } catch { words = []; }
return { id: r.id, title: r.title, text: r.body, ...(await articleStats(ctx, r.body, words)) };
},
}),

startChat: defineAction({
description: "开始 AI 对话陪练：选场景与难度，服务器把今日到期词与错词织入对话目标，开场白英文。",
request: z.object({ scene: z.string().trim().min(1).max(60), difficulty: z.string().max(20).default("初中") }),
response: z.object({ id: z.number(), targetWords: z.array(z.string()), reply: z.string() }),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.words);
const now = Date.now();
const due = rows.filter((r) => !r.mastered && r.dueAt <= now).sort((a, b) => retrievability(a) - retrievability(b));
const wrong = rows.filter((r) => !r.mastered && r.wrongCount > 0).sort((a, b) => b.wrongCount - a.wrongCount);
const targets = [...new Map([...wrong, ...due, ...rows.filter((r) => !r.mastered)].map((r) => [r.id, r])).values()].slice(0, 8);
const targetWords = targets.map((r) => r.word);
const out = await ctx.inference.complete(
`你是英文口语陪练，场景「${args.scene}」，难度「${args.difficulty}」。用英文开场：打招呼、进入场景、问一个开放问题引导学生多说。自然口语，2-4句。${targetWords.length ? `尽量自然地在开场里用上这些学生正在背的词中的1-2个：${targetWords.join(", ")}。` : ""}${CAP_RULE}`,
{ schema: z.object({ reply: z.string() }), timeout_secs: 60 },
);
const reply = fixCaseInText(out.reply, true);
const messages = [{ role: "ai", text: reply, correction: "", better: "", feedback: "" }];
const [row] = await db.insert(schema.conversations).values({
scene: args.scene, difficulty: args.difficulty, targetWords: JSON.stringify(targetWords),
usedWords: "[]", messages: JSON.stringify(messages), createdAt: Date.now(), updatedAt: Date.now(),
}).returning();
if (!row) throw new Error("创建对话失败");
ctx.invalidateQueries();
return { id: row.id, targetWords, reply };
},
}),

sendChat: defineAction({
description: "AI 对话陪练一轮：用户英文回复，服务器纠错（语法/用词/大小写+地道说法）、逐词校验目标词是否真用对、AI 英文接话，记录存服务器。",
request: z.object({ id: z.number(), message: z.string().trim().min(1).max(2000), today: z.string().max(10) }),
response: z.object({ reply: z.string(), correction: z.string(), better: z.string(), feedback: z.string(), usedNow: z.array(z.string()), usedWords: z.array(z.string()), targetWords: z.array(z.string()) }),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.conversations).where(eq(schema.conversations.id, args.id));
const conv = rows[0]; if (!conv) throw new Error("对话不存在");
if (conv.ended) throw new Error("这段对话已结束，开一段新的吧");
const targetWords = parseArr(conv.targetWords);
const usedBefore = parseArr(conv.usedWords);
type Msg = { role: string; text: string; correction: string; better: string; feedback: string };
let messages: Msg[] = [];
try { messages = JSON.parse(conv.messages) as Msg[]; } catch { messages = []; }
const remaining = targetWords.filter((w) => !usedBefore.includes(w));
const history = messages.slice(-8).map((m) => `${m.role === "ai" ? "陪练" : "学生"}: ${m.text}`).join("\n");
const out = await ctx.inference.complete(
`你是英文口语陪练，场景「${conv.scene}」，难度「${conv.difficulty}」。对话记录：\n${history}\n学生刚回复：「${args.message}」\n做四件事：1) reply：用英文自然接话推进对话并问下一个问题（2-4句），尽量自然织入还没用上的目标词：${remaining.join(", ") || "（已全部用上）"}；2) correction：把学生这句改对（没错就原样），大小写错误也要改（月份星期专有名词、I、句首）；3) better：更地道的说法；4) feedback：中文简短点评这句的语法/用词/大小写问题，没问题就表扬并指出用得好的地方；5) usedCorrectly：学生这句里真正正确用上的目标词原形（用错义项/搭配/大小写不算，maybe 不是 may）。目标词全表：${targetWords.join(", ") || "无"}。${CAP_RULE}`,
{ schema: z.object({ reply: z.string(), correction: z.string(), better: z.string(), feedback: z.string(), usedCorrectly: z.array(z.string()) }), timeout_secs: 120 },
);
// 服务器逐词校验：目标词必须真出现在学生句中（变形算、形近词不算、专有名词大小写错不算）且模型认定用对
const claimed = new Set(out.usedCorrectly.map((w) => w.trim().toLowerCase()));
const usedNow = targetWords.filter((w) => claimed.has(w.toLowerCase()) && wordPresent(args.message, w) && !usedBefore.includes(w));
const usedWords = [...usedBefore, ...usedNow];
const reply = fixCaseInText(out.reply, true);
messages.push({ role: "user", text: args.message, correction: fixCaseInText(out.correction, true), better: fixCaseInText(out.better, true), feedback: out.feedback });
messages.push({ role: "ai", text: reply, correction: "", better: "", feedback: "" });
await db.update(schema.conversations).set({ messages: JSON.stringify(messages), usedWords: JSON.stringify(usedWords), updatedAt: Date.now() }).where(eq(schema.conversations.id, args.id));
ctx.invalidateQueries();
return { reply, correction: fixCaseInText(out.correction, true), better: fixCaseInText(out.better, true), feedback: out.feedback, usedNow, usedWords, targetWords };
},
}),

endChat: defineAction({
description: "结束 AI 对话并生成小结：用对的目标词、犯的错、建议复习词；没用上/用错的目标词进错题本提前到期。",
request: z.object({ id: z.number(), today: z.string().max(10) }),
response: z.object({ summary: z.string(), usedWords: z.array(z.string()), missedWords: z.array(z.string()) }),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.conversations).where(eq(schema.conversations.id, args.id));
const conv = rows[0]; if (!conv) throw new Error("对话不存在");
const targetWords = parseArr(conv.targetWords);
const usedWords = parseArr(conv.usedWords);
const missedWords = targetWords.filter((w) => !usedWords.includes(w));
if (conv.ended) return { summary: conv.summary, usedWords, missedWords };
type Msg = { role: string; text: string; correction: string; better: string; feedback: string };
let messages: Msg[] = [];
try { messages = JSON.parse(conv.messages) as Msg[]; } catch { messages = []; }
const transcript = messages.map((m) => `${m.role === "ai" ? "陪练" : "学生"}: ${m.text}${m.feedback ? `（点评：${m.feedback}）` : ""}`).join("\n");
const out = await ctx.inference.complete(
`给这段英文对话陪练做中文小结。场景「${conv.scene}」。目标词：${targetWords.join(", ") || "无"}；学生正确用上的：${usedWords.join(", ") || "无"}；没用上的：${missedWords.join(", ") || "无"}。对话：\n${transcript}\n小结包括：用对了哪些目标词、犯的主要错误（语法/用词/大小写，举例）、建议重点复习的词、下次练习建议。简洁具体。`,
{ schema: z.object({ summary: z.string() }), timeout_secs: 120 },
);
// 没用上的目标词进错题本+提前到期；用对的记一次正确
const bank = await db.select().from(schema.words);
const byLower = new Map(bank.map((r) => [r.word.toLowerCase(), r]));
const retention = await retentionOf(ctx);
for (const w of targetWords) {
const row = byLower.get(w.toLowerCase()); if (!row) continue;
const correct = usedWords.includes(w);
const sched = schedule(row, correct ? 2 : 0, retention);
const streak = correct ? row.streak + 1 : 0;
await db.batch([
db.insert(schema.attempts).values({ wordId: row.id, mode: "chat", correct: correct ? 1 : 0, day: args.today, errorKind: correct ? "" : "造句用错" }),
db.update(schema.words).set({
correctCount: row.correctCount + (correct ? 1 : 0),
wrongCount: correct ? (streak >= 2 ? Math.max(0, row.wrongCount - 1) : row.wrongCount) : row.wrongCount + 1,
streak, mastered: !correct ? 0 : streak >= 3 ? 1 : row.mastered,
lastResult: correct ? "correct" : "wrong", updatedAt: new Date(), ...sched,
}).where(eq(schema.words.id, row.id)),
]);
}
await db.update(schema.conversations).set({ summary: out.summary, ended: 1, updatedAt: Date.now() }).where(eq(schema.conversations.id, args.id));
ctx.invalidateQueries();
return { summary: out.summary, usedWords, missedWords };
},
}),

listChats: defineAction({
description: "列出服务器上保存的 AI 对话（可续聊/看小结）。",
request: z.object({}),
response: z.object({ chats: z.array(z.object({ id: z.number(), scene: z.string(), difficulty: z.string(), ended: z.boolean(), updatedAt: z.number() })) }),
async handler(ctx) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.conversations).orderBy(desc(schema.conversations.id)).limit(30);
return { chats: rows.map((r) => ({ id: r.id, scene: r.scene, difficulty: r.difficulty, ended: r.ended === 1, updatedAt: r.updatedAt })) };
},
}),

getChat: defineAction({
description: "读取一段 AI 对话的全部记录（续聊用）。",
request: z.object({ id: z.number() }),
response: z.object({ id: z.number(), scene: z.string(), difficulty: z.string(), targetWords: z.array(z.string()), usedWords: z.array(z.string()), ended: z.boolean(), summary: z.string(), messages: z.array(z.object({ role: z.string(), text: z.string(), correction: z.string(), better: z.string(), feedback: z.string() })) }),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.conversations).where(eq(schema.conversations.id, args.id));
const r = rows[0]; if (!r) throw new Error("对话不存在");
let messages: { role: string; text: string; correction: string; better: string; feedback: string }[] = [];
try { messages = JSON.parse(r.messages) as typeof messages; } catch { messages = []; }
return { id: r.id, scene: r.scene, difficulty: r.difficulty, targetWords: parseArr(r.targetWords), usedWords: parseArr(r.usedWords), ended: r.ended === 1, summary: r.summary, messages };
},
}),

examExample: defineAction({
description: "为一个到期/错词生成考试语境例句（按考试级别编写，非真题原文），中英对照保存。",
request: z.object({ wordId: z.number(), level: z.string().max(10).default("初中") }),
response: z.object({ id: z.number(), word: z.string(), level: z.string(), en: z.string(), cn: z.string(), note: z.string() }),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.words).where(eq(schema.words.id, args.wordId));
const row = rows[0]; if (!row) throw new Error("单词不存在");
const out = await ctx.inference.complete(
`按中国「${args.level}」英语考试真题的风格，为单词「${row.word}」(${row.pos} ${row.meaning}) 仿写一个例句：像完形/阅读/单选里会出现的句子，语境真实、能考出这个词的用法，必须包含该词或其常见变形。给出英文例句、中文翻译、note 用中文讲这个词在此句中的考点/搭配。这是仿写，不要声称是真题原题。${CAP_RULE}`,
{ schema: z.object({ en: z.string(), cn: z.string(), note: z.string() }), timeout_secs: 60 },
);
const en = fixCaseInText(out.en, true);
const [saved] = await db.insert(schema.examExamples).values({ wordId: row.id, word: row.word, level: args.level, en, cn: out.cn, note: out.note, createdAt: Date.now() }).returning();
if (!saved) throw new Error("保存失败");
ctx.invalidateQueries();
return { id: saved.id, word: row.word, level: args.level, en, cn: out.cn, note: out.note };
},
}),

listExamExamples: defineAction({
description: "列出已生成的考试语境例句。",
request: z.object({}),
response: z.object({ examples: z.array(z.object({ id: z.number(), word: z.string(), level: z.string(), en: z.string(), cn: z.string(), note: z.string() })) }),
async handler(ctx) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.examExamples).orderBy(desc(schema.examExamples.id)).limit(50);
return { examples: rows.map((r) => ({ id: r.id, word: r.word, level: r.level, en: r.en, cn: r.cn, note: r.note })) };
},
}),


// ---- ：词文串学·阅读版（----
generateReading: defineAction({
description: "词文串学：用今日到期词与错词（或自选词）按难度/主题/长度生成分级阅读短文，逐词核验目标词确在文中，带 3 道理解题与目标词挖空题并保存。",
request: z.object({
level: z.enum(["小学", "初中", "高中", "四级"]).default("初中"),
theme: z.string().trim().max(30).default("随机"),
length: z.enum(["short", "medium", "long"]).default("medium"),
wordIds: z.array(z.number().int()).max(20).default([]),
}),
response: readingOut,
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const all = await db.select().from(schema.words);
if (all.length < 3) throw new Error("词库至少要有 3 个单词才能生成词文串学短文，先去加几个词");
const countByLength = { short: 6, medium: 8, long: 12 } as const;
const wordsByLength = { short: "90-130", medium: "140-200", long: "220-320" } as const;
let targets: WordRow[];
if (args.wordIds.length) {
const byId = new Map(all.map((r) => [r.id, r]));
targets = [...new Set(args.wordIds)].map((id) => byId.get(id)).filter((r): r is WordRow => !!r).slice(0, 20);
if (!targets.length) throw new Error("所选单词不在词库里，重新选一下");
} else {
const now = Date.now();
const dueWrong = all.filter((r) => !r.mastered && (r.wrongCount > 0 || r.dueAt <= now))
.sort((a, b) => retrievability(a) - retrievability(b) || b.wrongCount - a.wrongCount);
const rest = shuffleArr(all.filter((r) => !dueWrong.includes(r) && !r.mastered));
const mastered = shuffleArr(all.filter((r) => r.mastered === 1));
targets = [...dueWrong, ...rest, ...mastered].slice(0, Math.min(countByLength[args.length], all.length));
}
const targetList = targets.map((r) => `${r.word}(${r.pos} ${r.meaning})`).join(", ");
const themeText = args.theme && args.theme !== "随机" ? `主题是「${args.theme}」` : "主题自选一个贴近学生日常生活的（校园/家庭/旅行/运动/科技/自然等），不要老套";
const genSchema = z.object({
title: z.string(), passage: z.string(), passageCn: z.string(),
questions: z.array(z.object({ q: z.string(), options: z.array(z.string()).length(4), answer: z.number().int().min(0).max(3), explain: z.string() })).length(3),
});
const generate = (extra: string) => ctx.inference.complete(
`为中文学习者写一篇「${args.level}」难度的英文分级阅读短文，${themeText}，长度 ${wordsByLength[args.length]} 个英文词。必须把这 ${targets.length} 个目标词全部自然地织进文中（可以用常见变形，如 go 用 went、make 用 made，但每个词至少出现一次，不要用近义词代替，不要在文末罗列单词）：${targetList}。短文要有完整情节/逻辑、自然地道、难度符合${args.level}水平，不要教科书腔。给英文标题、短文、逐段对应的中文翻译，再出 3 道英文阅读理解选择题（每题4个互不重复的选项，answer 是正确下标0-3，explain 中文讲解，考理解内容不考单词释义）。${CAP_RULE}${extra}`,
{ schema: genSchema, timeout_secs: 150 },
);
let out = await generate("");
let passage = fixCaseInText(out.passage, true);
let missing = targets.filter((t) => !wordPresent(passage, t.word)).map((t) => t.word);
const questionsBad = out.questions.some((q) => new Set(q.options.map((o) => o.trim().toLowerCase())).size !== q.options.length);
// 服务器逐词校验：漏词或题目选项重复就带清单重生成一次，不信任模型自报
if (missing.length || questionsBad) {
out = await generate(`上一稿不合格：${missing.length ? `漏掉了目标词 ${missing.join(", ")}，这一稿务必逐个用上并自查；` : ""}${questionsBad ? "有理解题选项重复，每题4个选项必须互不相同；" : ""}`);
passage = fixCaseInText(out.passage, true);
missing = targets.filter((t) => !wordPresent(passage, t.word)).map((t) => t.word);
}
const cloze = buildCloze(passage, targets, all);
const [row] = await db.insert(schema.readings).values({
title: fixCaseInText(out.title, true), level: args.level, theme: args.theme || "随机",
passage, passageCn: out.passageCn,
targetWords: JSON.stringify(targets.map((r) => ({ id: r.id, word: r.word, meaning: r.meaning, pos: r.pos, phonetic: r.phonetic }))),
missingWords: JSON.stringify(missing),
questions: JSON.stringify(out.questions.map((q) => ({ ...q, q: fixCaseInText(q.q, true), options: q.options.map((o) => fixCaseInText(o)) }))),
cloze: JSON.stringify(cloze),
createdAt: Date.now(), updatedAt: Date.now(),
}).returning();
if (!row) throw new Error("短文保存失败，请重试");
ctx.invalidateQueries();
return readingRowOut(row);
},
}),

supplementReading: defineAction({
description: "词文串学补生成：把没出现在文中的目标词补写一段续进短文，服务器再逐词校验并重建挖空题。",
request: z.object({ id: z.number() }),
response: readingOut,
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.readings).where(eq(schema.readings.id, args.id));
const row = rows[0]; if (!row) throw new Error("短文不存在");
if (row.score >= 0) throw new Error("这篇已交卷，不能再补写；生成一篇新的吧");
const missing = parseArr(row.missingWords);
if (!missing.length) return readingRowOut(row);
const all = await db.select().from(schema.words);
const byLower = new Map(all.map((r) => [r.word.toLowerCase(), r]));
const missingRows = missing.map((w) => byLower.get(w.toLowerCase())).filter((r): r is WordRow => !!r);
const out = await ctx.inference.complete(
`下面是一篇「${row.level}」难度英文阅读短文的开头部分，请续写一段 40-90 词的英文（情节自然衔接），必须把这些词全部自然用上（可用常见变形，一个不能漏）：${missingRows.map((r) => `${r.word}(${r.pos} ${r.meaning})`).join(", ")}。给续写段落和它的中文翻译。短文已有内容：${row.passage.slice(-600)}。${CAP_RULE}`,
{ schema: z.object({ paragraph: z.string(), paragraphCn: z.string() }), timeout_secs: 120 },
);
const passage = `${row.passage.trim()}\n\n${fixCaseInText(out.paragraph, true)}`;
const passageCn = `${row.passageCn.trim()}\n${out.paragraphCn}`;
const targets = (JSON.parse(row.targetWords) as { id: number; word: string }[])
.map((t) => byLower.get(t.word.toLowerCase())).filter((r): r is WordRow => !!r);
const stillMissing = targets.filter((t) => !wordPresent(passage, t.word)).map((t) => t.word);
await db.update(schema.readings).set({
passage, passageCn, missingWords: JSON.stringify(stillMissing),
cloze: JSON.stringify(buildCloze(passage, targets, all)), updatedAt: Date.now(),
}).where(eq(schema.readings.id, args.id));
ctx.invalidateQueries();
const after = await db.select().from(schema.readings).where(eq(schema.readings.id, args.id));
return readingRowOut(after[0] as typeof schema.readings.$inferSelect);
},
}),

listReadings: defineAction({
description: "列出服务器上的词文串学历史短文与成绩（可重开）。",
request: z.object({}),
response: z.object({ readings: z.array(z.object({ id: z.number(), title: z.string(), level: z.string(), theme: z.string(), score: z.number(), targetCount: z.number(), missingCount: z.number(), createdAt: z.number() })) }),
async handler(ctx) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.readings).orderBy(desc(schema.readings.id)).limit(30);
return { readings: rows.map((r) => ({ id: r.id, title: r.title, level: r.level, theme: r.theme, score: r.score,
targetCount: parseArr(r.targetWords).length || (() => { try { return (JSON.parse(r.targetWords) as unknown[]).length; } catch { return 0; } })(),
missingCount: parseArr(r.missingWords).length, createdAt: r.createdAt })) };
},
}),

getReading: defineAction({
description: "重开一篇词文串学短文（全文/题目/交卷结果）。",
request: z.object({ id: z.number() }),
response: readingOut,
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.readings).where(eq(schema.readings.id, args.id));
const r = rows[0]; if (!r) throw new Error("短文不存在");
return readingRowOut(r);
},
}),

submitReading: defineAction({
description: "提交词文串学读后练（3道理解+目标词挖空）：服务器判分，挖空答错的目标词进错题本提前到期，答对记一次正确；结果存服务器，重复提交不重复记分。",
request: z.object({
id: z.number(), today: z.string().max(10),
compAnswers: z.array(z.number().int().min(-1).max(3)).max(10),
clozeAnswers: z.array(z.string().max(60)).max(20),
}),
response: z.object({
score: z.number(), compCorrect: z.number(), compTotal: z.number(),
clozeCorrect: z.number(), clozeTotal: z.number(),
wrongWords: z.array(z.string()), correctWords: z.array(z.string()), alreadySubmitted: z.boolean(),
}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.readings).where(eq(schema.readings.id, args.id));
const row = rows[0]; if (!row) throw new Error("短文不存在");
if (row.score >= 0 && row.result) {
const prev = JSON.parse(row.result) as { compCorrect: number; compTotal: number; clozeCorrect: number; clozeTotal: number; wrongWords: string[]; correctWords: string[] };
return { score: row.score, ...prev, alreadySubmitted: true };
}
const questions = JSON.parse(row.questions) as { answer: number }[];
const cloze = JSON.parse(row.cloze) as ClozeQ[];
const compCorrect = questions.filter((q, i) => args.compAnswers[i] === q.answer).length;
const all = await db.select().from(schema.words);
const byId = new Map(all.map((r) => [r.id, r]));
const wrongWords: string[] = []; const correctWords: string[] = [];
let clozeCorrect = 0;
for (let i = 0; i < cloze.length; i++) {
const q = cloze[i] as ClozeQ;
const ok = (args.clozeAnswers[i] ?? "") === q.word;
if (ok) { clozeCorrect++; correctWords.push(q.word); } else wrongWords.push(q.word);
const wordRow = byId.get(q.wordId);
if (wordRow) await applyAttempt(ctx, wordRow, { correct: ok, mode: "reading-cloze", today: args.today, errorKind: "词义混淆" });
}
const total = questions.length + cloze.length;
const score = total ? Math.round(((compCorrect + clozeCorrect) / total) * 100) : 0;
const result = { compCorrect, compTotal: questions.length, clozeCorrect, clozeTotal: cloze.length,
wrongWords, correctWords, compAnswers: args.compAnswers, clozeAnswers: args.clozeAnswers };
await db.update(schema.readings).set({ score, result: JSON.stringify(result), updatedAt: Date.now() }).where(eq(schema.readings.id, args.id));
ctx.invalidateQueries();
return { score, compCorrect, compTotal: questions.length, clozeCorrect, clozeTotal: cloze.length, wrongWords, correctWords, alreadySubmitted: false };
},
}),

// ---- ：拼写挑战（----
startSpelling: defineAction({
description: "开始拼写挑战：服务器出题（听音拼写播服务器发音不露单词，或看中文释义+词性拼写），限时闯关，成绩只跟自己的纪录比。",
request: z.object({
mode: z.enum(["listen", "meaning"]).default("listen"),
seconds: z.number().int().min(30).max(300).default(90),
count: z.number().int().min(5).max(30).default(10),
accent: z.enum(["us", "uk"]).default("us"),
}),
response: z.object({
runId: z.number(), mode: z.string(), seconds: z.number(), total: z.number(),
question: z.object({ wordId: z.number(), meaning: z.string(), pos: z.string(), audioUrl: z.string(), remaining: z.number(), passed: z.number() }).nullable(),
}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const all = await db.select().from(schema.words);
if (all.length < 3) throw new Error("词库至少要有 3 个单词才能玩拼写挑战");
const now = Date.now();
const prio = shuffleArr(all.filter((r) => !r.mastered && (r.wrongCount > 0 || r.dueAt <= now)));
const rest = shuffleArr(all.filter((r) => !prio.includes(r)));
const picked = [...prio, ...rest].slice(0, Math.min(args.count, all.length));
const state = { queue: picked.map((r) => r.id), passed: [] as number[], attempted: {} as Record<string, number>,
combo: 0, bestCombo: 0, score: 0, correct: 0, wrong: 0, accent: args.accent,
startedAt: Date.now(), deadline: Date.now() + args.seconds * 1000 };
const [run] = await db.insert(schema.spellingRuns).values({
mode: args.mode, seconds: args.seconds, total: picked.length, state: JSON.stringify(state),
createdAt: Date.now(), updatedAt: Date.now(),
}).returning();
if (!run) throw new Error("开局失败，请重试");
const first = picked[0] as WordRow;
return { runId: run.id, mode: args.mode, seconds: args.seconds, total: picked.length,
question: { wordId: first.id,
meaning: args.mode === "meaning" ? first.meaning : "",
pos: args.mode === "meaning" ? first.pos : "",
audioUrl: args.mode === "listen" ? await pronounceUrl(ctx, first.word, args.accent) : "",
remaining: picked.length, passed: 0 } };
},
}),

answerSpelling: defineAction({
description: "拼写挑战答一题：服务器判分（大小写错也算错并提示），拼错高亮错/漏字母并显示正确拼写，该词本局稍后重现拼对才过；连对与速度加分，答错进错题本提前到期。",
request: z.object({
runId: z.number(), wordId: z.number(), answer: z.string().max(80),
elapsedMs: z.number().int().min(0).max(300000).default(0), today: z.string().max(10),
}),
response: z.object({
correct: z.boolean(), caseError: z.boolean(), firstTry: z.boolean(),
word: z.string(), pos: z.string(), phonetic: z.string(), meaning: z.string(),
example: z.string(), exampleCn: z.string(),
cells: z.array(z.object({ char: z.string(), status: z.string() })), extras: z.array(z.string()),
scoreDelta: z.number(), score: z.number(), combo: z.number(), bestCombo: z.number(),
passed: z.number(), total: z.number(), remaining: z.number(), done: z.boolean(),
next: z.object({ wordId: z.number(), meaning: z.string(), pos: z.string(), audioUrl: z.string(), remaining: z.number(), passed: z.number() }).nullable(),
}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const runs = await db.select().from(schema.spellingRuns).where(eq(schema.spellingRuns.id, args.runId));
const run = runs[0]; if (!run) throw new Error("这一局不存在，重新开一局");
if (run.finished) throw new Error("这一局已结束");
type SState = { queue: number[]; passed: number[]; attempted: Record<string, number>; combo: number; bestCombo: number; score: number; correct: number; wrong: number; accent: string; startedAt: number; deadline: number };
const state = JSON.parse(run.state) as SState;
if (Date.now() > state.deadline + 15000) throw new Error("时间到了，这一局结束");
if (state.queue[0] !== args.wordId) throw new Error("题目对不上，刷新后重新开一局");
const rows = await db.select().from(schema.words).where(eq(schema.words.id, args.wordId));
const row = rows[0]; if (!row) throw new Error("单词不存在");
const answer = args.answer.trim();
const correct = answer === row.word;
const caseError = !correct && answer.toLowerCase() === row.word.toLowerCase();
const firstTry = !state.attempted[String(row.id)];
state.attempted[String(row.id)] = (state.attempted[String(row.id)] ?? 0) + 1;
state.queue.shift();
let scoreDelta = 0;
if (correct) {
const speedBonus = Math.max(0, 50 - Math.floor(args.elapsedMs / 1000) * 5);
scoreDelta = 100 + speedBonus + state.combo * 10;
state.score += scoreDelta;
state.combo += 1; state.bestCombo = Math.max(state.bestCombo, state.combo);
state.correct += 1; state.passed.push(row.id);
} else {
state.combo = 0; state.wrong += 1;
// 拼错的词本局稍后重现（隔2题），拼对才算过
state.queue.splice(Math.min(2, state.queue.length), 0, row.id);
}
// 记分：首答客观记（答错进错题本提前到期）；重现答对算辅助，不记连对/掌握；重现再错不重复记
if (firstTry) await applyAttempt(ctx, row, { correct, mode: `spelling-${run.mode}`, today: args.today, errorKind: caseError ? "大小写错" : "拼写错" });
else if (correct) await applyAttempt(ctx, row, { correct: true, mode: `spelling-${run.mode}`, today: args.today, assisted: true });
await db.update(schema.spellingRuns).set({
state: JSON.stringify(state), score: state.score, correct: state.correct,
wrong: state.wrong, bestCombo: state.bestCombo, updatedAt: Date.now(),
}).where(eq(schema.spellingRuns.id, run.id));
ctx.invalidateQueries();
const diff = spellingDiff(answer, row.word);
let next: { wordId: number; meaning: string; pos: string; audioUrl: string; remaining: number; passed: number } | null = null;
const nextId = state.queue[0];
if (nextId !== undefined) {
const nrows = await db.select().from(schema.words).where(eq(schema.words.id, nextId));
const nrow = nrows[0];
if (nrow) next = { wordId: nrow.id,
meaning: run.mode === "meaning" ? nrow.meaning : "",
pos: run.mode === "meaning" ? nrow.pos : "",
audioUrl: run.mode === "listen" ? await pronounceUrl(ctx, nrow.word, state.accent === "uk" ? "uk" : "us") : "",
remaining: state.queue.length, passed: state.passed.length };
}
return { correct, caseError, firstTry, word: row.word, pos: row.pos, phonetic: row.phonetic,
meaning: row.meaning, example: row.example, exampleCn: row.exampleCn,
cells: diff.cells, extras: diff.extras, scoreDelta, score: state.score,
combo: state.combo, bestCombo: state.bestCombo, passed: state.passed.length,
total: run.total, remaining: state.queue.length, done: state.queue.length === 0, next };
},
}),

finishSpelling: defineAction({
description: "结束拼写挑战并定格成绩：分数/对错/最高连对/等级称号存服务器，并与个人最佳纪录对比（不做假排行榜）。",
request: z.object({ runId: z.number() }),
response: z.object({
score: z.number(), correct: z.number(), wrong: z.number(), total: z.number(),
bestCombo: z.number(), title: z.string(), bestScore: z.number(), isBest: z.boolean(), mode: z.string(), seconds: z.number(),
}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const runs = await db.select().from(schema.spellingRuns).where(eq(schema.spellingRuns.id, args.runId));
const run = runs[0]; if (!run) throw new Error("这一局不存在");
const title = run.title || spellingTitle(run.score, run.correct, run.total);
if (!run.finished) {
await db.update(schema.spellingRuns).set({ finished: 1, title, updatedAt: Date.now() }).where(eq(schema.spellingRuns.id, run.id));
}
const finished = await db.select().from(schema.spellingRuns).where(eq(schema.spellingRuns.finished, 1));
const bestScore = Math.max(run.score, ...finished.map((r) => r.score));
ctx.invalidateQueries();
return { score: run.score, correct: run.correct, wrong: run.wrong, total: run.total,
bestCombo: run.bestCombo, title, bestScore, isBest: run.score >= bestScore && run.score > 0,
mode: run.mode, seconds: run.seconds };
},
}),

spellingHistory: defineAction({
description: "拼写挑战个人纪录：最佳分数与历史各局成绩（只跟自己比）。",
request: z.object({}),
response: z.object({
bestScore: z.number(), totalRuns: z.number(),
runs: z.array(z.object({ id: z.number(), mode: z.string(), seconds: z.number(), total: z.number(), correct: z.number(), wrong: z.number(), score: z.number(), bestCombo: z.number(), title: z.string(), createdAt: z.number() })),
}),
async handler(ctx) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.spellingRuns).where(eq(schema.spellingRuns.finished, 1)).orderBy(desc(schema.spellingRuns.id)).limit(30);
return { bestScore: rows.length ? Math.max(...rows.map((r) => r.score)) : 0, totalRuns: rows.length,
runs: rows.map((r) => ({ id: r.id, mode: r.mode, seconds: r.seconds, total: r.total, correct: r.correct, wrong: r.wrong, score: r.score, bestCombo: r.bestCombo, title: r.title, createdAt: r.createdAt })) };
},
}),

// ---- 完善：试卷草稿 / 学习记录回看 / 旧句子 used_words 修复 ----
saveExamDraft: defineAction({
description: "保存试卷中途作答草稿到服务器（答案+剩余时间），刷新或重开可恢复继续作答；已交卷的试卷不再存草稿。",
request: z.object({ id: z.number(), answers: z.record(z.string(), z.string().max(4000)), timeLeft: z.number().int().min(0).max(10000) }),
response: z.object({ ok: z.boolean() }),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.exams).where(eq(schema.exams.id, args.id));
const row = rows[0];
if (!row || row.score >= 0) return { ok: false };
await db.update(schema.exams).set({ draft: JSON.stringify({ answers: args.answers, timeLeft: args.timeLeft, savedAt: Date.now() }) }).where(eq(schema.exams.id, args.id));
return { ok: true };
},
}),

listStudyRecords: defineAction({
description: "列出服务器上保存的听力短文、造句批改与翻译研判记录（可回看，未答完的翻译题可继续作答）。",
request: z.object({ kind: z.enum(["listening", "grade", "translation", "all"]).default("all") }),
response: z.object({ records: z.array(z.object({ id: z.number(), kind: z.string(), title: z.string(), payload: z.string(), createdAt: z.number() })) }),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = (await db.select().from(schema.studyRecords).orderBy(desc(schema.studyRecords.id)).limit(60))
.filter((r) => args.kind === "all" || r.kind === args.kind).slice(0, 30);
// 未答完的翻译题：参考译文与目标词释义不下发，防从历史记录里提前看到答案
const pubPayload = (r: typeof rows[number]) => {
if (r.kind !== "translation") return r.payload;
try {
const p = JSON.parse(r.payload) as TransPayload;
if (p.result) return r.payload;
return JSON.stringify({
...p, reference: "",
targets: p.direction === "en2cn" ? p.targets.map((t) => ({ ...t, meaning: "" })) : p.targets,
});
} catch { return r.payload; }
};
return { records: rows.map((r) => ({ id: r.id, kind: r.kind, title: r.title, payload: pubPayload(r), createdAt: r.createdAt })) };
},
}),

saveListeningResult: defineAction({
description: "保存听力短文答题结果到服务器（与短文一起可回看成绩）。",
request: z.object({ id: z.number(), picked: z.record(z.string(), z.number().int().min(0).max(3)) }),
response: z.object({ ok: z.boolean(), correct: z.number(), total: z.number() }),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.studyRecords).where(eq(schema.studyRecords.id, args.id));
const row = rows[0];
if (!row || row.kind !== "listening") return { ok: false, correct: 0, total: 0 };
let payload: { questions?: { answer: number }[]; picked?: Record<string, number> } = {};
try { payload = JSON.parse(row.payload) as typeof payload; } catch { payload = {}; }
const questions = payload.questions ?? [];
const correct = questions.filter((q, i) => args.picked[String(i)] === q.answer).length;
payload.picked = args.picked;
await db.update(schema.studyRecords).set({ payload: JSON.stringify(payload), updatedAt: Date.now() }).where(eq(schema.studyRecords.id, args.id));
ctx.invalidateQueries();
return { ok: true, correct, total: questions.length };
},
}),

repairSentenceUsedWords: defineAction({
description: "逐词核验已生成句子的 used_words 并修正（只改 used_words 字段：删掉句中不存在的词、补上真出现的词库词，不动句子内容和学习进度）。",
request: z.object({}),
response: z.object({ checked: z.number(), fixed: z.number(), details: z.array(z.string()) }),
async handler(ctx) {
const db = ctx.db<typeof schema>();
const sents = await db.select().from(schema.sentences);
const bankWords = (await db.select().from(schema.words)).map((r) => r.word);
const wordByLower = new Map(bankWords.map((w) => [w.toLowerCase(), w]));
let fixed = 0; const details: string[] = [];
for (const s of sents) {
const before = parseArr(s.usedWords);
const verified = bankWords.filter((w) => wordPresent(s.en, w));
const kept = before.map((u) => wordByLower.get(u.toLowerCase()) ?? canonicalWord(u)).filter((u) => wordPresent(s.en, u));
const used = [...new Set([...kept, ...verified])];
if (JSON.stringify(used) !== JSON.stringify(before)) {
await db.update(schema.sentences).set({ usedWords: JSON.stringify(used) }).where(eq(schema.sentences.id, s.id));
const removed = before.filter((u) => !used.some((x) => x.toLowerCase() === u.toLowerCase()));
const added = used.filter((u) => !before.some((x) => x.toLowerCase() === u.toLowerCase()));
details.push(`句子「${s.en.slice(0, 40)}…」${removed.length ? `删掉句中不存在的：${removed.join("、")}` : ""}${added.length ? `补上真出现的：${added.join("、")}` : ""}`);
fixed++;
}
}
if (fixed) ctx.invalidateQueries();
return { checked: sents.length, fixed, details };
},
}),

analyzePronFreq: defineAction({
description: "批量分析音节、重音与发音要点，并标注词频段、考频与适用级别（参考标注）；只补缺失不覆盖已有标注和进度，force=true 全部重分析。",
request: z.object({ limit: z.number().int().min(1).max(80).default(60), force: z.boolean().default(false) }),
response: z.object({ analyzed: z.number(), remaining: z.number(), total: z.number() }),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const all = await db.select().from(schema.words).orderBy(asc(schema.words.id));
const needs = (r: WordRow) => parseSyllables(r).length === 0 || !r.freqBand.trim() || !r.examFreq.trim();
const todo = (args.force ? all : all.filter(needs)).slice(0, args.limit);
const schemaPF = z.object({ items: z.array(z.object({
word: z.string(),
syllables: z.array(z.object({ text: z.string(), phonetic: z.string() })).min(1).max(8)
.describe("音节拆分，各块 text 拼起来忽略大小写必须还原单词，如 September=Sep+tem+ber；每块给该音节美式音标不带斜杠；短语按词拆，单音节一块"),
stressIndex: z.number().int().min(0).max(7).describe("主重音音节下标从0数，September 是1，useful 是0"),
pronTips: z.string().describe("中文发音要点一两句：口型/舌位/易错音（th、v/w、词尾辅音、弱读、重音读重读长），针对中国学习者"),
freqBand: z.string().describe("词频段估计五选一：核心1000/核心2000/核心3000/核心5000/5000+"),
examFreq: z.string().describe("考频估计三选一：高/中/低（中国英语考试出现频繁程度）"),
examLevels: z.string().describe("适用考试级别用/连接，如 初中/高中/四级"),
})).min(1).max(8) });
const batches: WordRow[][] = [];
for (let i = 0; i < todo.length; i += 6) batches.push(todo.slice(i, i + 6));
let analyzed = 0; let bi = 0;
const worker = async () => {
while (bi < batches.length) {
const batch = batches[bi++] as WordRow[];
try {
const out = await ctx.inference.complete(
`给中文学习者做音节·重音拆分、发音要点和词频/考频标注。逐个分析这些英文单词（word 字段原样回填）：\n${batch.map((r) => `- ${r.word}（${r.phonetic} ${r.pos} ${r.meaning}）`).join("\n")}\n要求：1) 按真实发音拆音节（Sep-tem-ber），各音节拼起来必须还原单词，主重音位置与音标 ˈ 一致；2) 发音要点写口型/舌位/中国学习者易错音，不要空泛；3) 词频段与考频是估计，按日常与中国英语考试常用程度如实估，月份星期等基础词是核心1000、考频高，生僻词不要标高频；4) 适用级别如实给。${CAP_RULE}`,
{ schema: schemaPF, timeout_secs: 120 },
);
const byWord = new Map(out.items.map((it) => [it.word.trim().toLowerCase(), it]));
for (const row of batch) {
const it = byWord.get(row.word.toLowerCase());
if (!it) continue;
const pf = cleanPronFreq(row.word, row.phonetic, it);
await db.update(schema.words).set(args.force ? { ...pronCols(pf), updatedAt: new Date() } : {
// 只补缺失：已有音节拆分/标注不覆盖，进度字段一律不动
...(parseSyllables(row).length ? {} : { syllables: JSON.stringify(pf.syllables), stressIndex: pf.stressIndex, pronTips: row.pronTips.trim() || pf.pronTips }),
freqBand: row.freqBand.trim() || pf.freqBand,
examFreq: row.examFreq.trim() || pf.examFreq,
examLevels: row.examLevels.trim() || pf.examLevels || row.level,
updatedAt: new Date(),
}).where(eq(schema.words.id, row.id));
analyzed++;
}
} catch { /* 单批失败跳过，remaining 如实回报，可再点一次补 */ }
}
};
await Promise.all([worker(), worker(), worker(), worker()]);
const after = await db.select().from(schema.words);
if (analyzed > 0) ctx.invalidateQueries();
return { analyzed, remaining: after.filter(needs).length, total: after.length };
},
}),

getRescueQueue: defineAction({
description: "今日优先复习队列：按记得概率（越低越先）、逾期天数、错次、考频/词频算优先级分并分优先/今日优先/可缓三档；只排序不改到期时间、不重置进度。limit=0 时按每日目标生成今日队列。",
request: z.object({ limit: z.number().int().min(0).max(200).default(0), today: z.string().max(10).default("") }),
response: z.object({
backlog: z.number(), dailyGoal: z.number(), limit: z.number(), suggestPause: z.boolean(),
tiers: z.object({ rescue: z.number(), priority: z.number(), delay: z.number() }),
criteria: z.string(),
queue: z.array(z.object({
wordId: z.number(), word: z.string(), meaning: z.string(), pos: z.string(), phonetic: z.string(),
score: z.number(), tier: z.string(), retrievability: z.number(), overdueDays: z.number(),
wrongCount: z.number(), examFreq: z.string(), freqBand: z.string(), reason: z.string(),
})),
remainingAfterQueue: z.number(),
}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.words);
const today = args.today || new Date().toISOString().slice(0, 10);
const dailyGoal = Math.max(1, parseInt(await getSetting(ctx, "dailyGoal", "20"), 10) || 20);
const limit = args.limit > 0 ? args.limit : dailyGoal;
// 积压口径与首页「今天到期」、遗忘预测、练习今日计划、复习提醒一致（共用 computeRescue）
const scored = computeRescue(rows, today);
const tiers = {
rescue: scored.filter((x) => x.tier === "优先").length,
priority: scored.filter((x) => x.tier === "今日优先").length,
delay: scored.filter((x) => x.tier === "可缓").length,
};
return {
backlog: scored.length, dailyGoal, limit,
suggestPause: scored.length > dailyGoal * 2,
tiers,
criteria: "优先级分 = (100−记得概率) + 逾期天数×1.5（封顶30天）+ 错次×4（封顶10次）+ 考频权重（高12/中6/低0）+ 词频权重（核心1000最高8，5000+为0）；优先=记得概率≤70%或逾期≥7天或错≥3次，今日优先=记得概率≤88%或逾期≥2天或错过或考频高，其余可缓。只排序分流，不改到期时间、不重置进度。",
queue: scored.slice(0, limit).map((x) => ({
wordId: x.r.id, word: x.r.word, meaning: x.r.meaning, pos: x.r.pos, phonetic: x.r.phonetic,
score: x.score, tier: x.tier, retrievability: x.R, overdueDays: x.overdueDays,
wrongCount: x.r.wrongCount, examFreq: x.r.examFreq, freqBand: x.r.freqBand, reason: x.reason,
})),
remainingAfterQueue: Math.max(0, scored.length - limit),
};
},
}),

startStress: defineAction({
description: "重音选择小练出题：从已分析音节的多音节词里选题（到期/错题优先），题面不含重音答案（音标已去掉重音符号、发音答后解锁），服务器判分。",
request: z.object({ count: z.number().int().min(1).max(30).default(10) }),
response: z.object({
questions: z.array(z.object({
wordId: z.number(), word: z.string(), meaning: z.string(), pos: z.string(),
phonetic: z.string(), syllables: z.array(z.string()), exampleCn: z.string(),
})),
available: z.number(),
}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.words);
const now = Date.now();
const pool = rows.filter((r) => parseSyllables(r).length >= 2 && r.stressIndex >= 0)
.sort((a, b) => (a.dueAt <= now ? 0 : 1) - (b.dueAt <= now ? 0 : 1)
|| b.wrongCount - a.wrongCount || retrievability(a) - retrievability(b));
const picked = pool.slice(0, args.count);
return {
available: pool.length,
questions: picked.map((r) => ({
wordId: r.id, word: r.word, meaning: r.meaning, pos: r.pos,
// 去掉 ˈ/ˌ 重音符号，答前不泄重音位置
phonetic: r.phonetic.replace(/[ˈˌ]/g, ""),
syllables: parseSyllables(r).map((x) => x.text),
exampleCn: r.exampleCn,
})),
};
},
}),

answerStress: defineAction({
description: "重音选择小练判分（服务器判分）：答错进错题本提前到期，答对正常记录排期（mode=stress）。",
request: z.object({ wordId: z.number(), chosen: z.number().int().min(0).max(7), today: z.string().max(10) }),
response: z.object({
ok: z.boolean(), correct: z.boolean(), stressIndex: z.number(),
syllables: z.array(z.object({ text: z.string(), phonetic: z.string() })),
pronTips: z.string(), mastered: z.boolean(), nextDueDays: z.number(),
}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.words).where(eq(schema.words.id, args.wordId));
const row = rows[0];
if (!row || parseSyllables(row).length < 2 || row.stressIndex < 0)
return { ok: false, correct: false, stressIndex: -1, syllables: [], pronTips: "", mastered: false, nextDueDays: 0 };
const correct = args.chosen === row.stressIndex;
const r = await applyAttempt(ctx, row, { correct, mode: "stress", today: args.today, errorKind: "发音错", grade: correct ? 2 : 0 });
ctx.invalidateQueries();
return { ok: true, correct, stressIndex: row.stressIndex, syllables: parseSyllables(row), pronTips: row.pronTips, mastered: r.mastered, nextDueDays: r.nextDueDays };
},
}),

exportAnki: defineAction({
description: "导出 Anki 可导入文本（TSV / CSV）：单词、音标、词性、释义、例句、词根、分级、词频与考频，正确转义。",
request: z.object({ format: z.enum(["tsv", "csv"]).default("tsv") }),
response: z.object({ filename: z.string(), content: z.string(), count: z.number(), format: z.string() }),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.words).orderBy(asc(schema.words.id));
const now = Date.now();
const headers = ["单词", "音标", "词性", "中文释义", "英文例句", "中文翻译", "词根", "联想记忆", "分级", "词频", "考频", "标签"];
const tagOf = (r: WordRow) => {
const tags = new Set<string>();
for (const t of (r.examLevels || r.level).split("/")) { const x = t.trim(); if (x) tags.add(x.replace(/\s+/g, "_")); }
if (r.freqBand) tags.add(r.freqBand);
if (r.examFreq) tags.add(`考频${r.examFreq}`);
if (r.mastered === 1) tags.add("已掌握");
else if (r.wrongCount > 0) tags.add("错题");
else if (r.dueAt <= now) tags.add("待复习");
return [...tags].join(" ");
};
const rootText = (r: WordRow) => {
const parts = parseParts(r.rootParts);
const split = parts.map((x) => `${x.text}(${x.meaning})`).join("+");
return [split, r.rootMnemonic].filter(Boolean).join("；") || r.root;
};
const cells = rows.map((r) => [
r.word, r.phonetic, r.pos, r.meaning, r.example, r.exampleCn,
rootText(r), [r.hookSound, r.hookStory].filter(Boolean).join("；"), r.examLevels || r.level, r.freqBand, r.examFreq, tagOf(r),
]);
let content: string;
if (args.format === "tsv") {
// TSV 内字段不能含制表符/换行：替换为空格，保证 Anki/Excel 按列对齐
const esc = (v: string) => v.replace(/[\t\r\n]+/g, " ").trim();
content = "\uFEFF#separator:tab\n#html:false\n"
+ `#columns:${headers.join("\t")}\n`
+ cells.map((row) => row.map(esc).join("\t")).join("\n") + "\n";
} else {
const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
content = "\uFEFF" + [headers, ...cells].map((row) => row.map(esc).join(",")).join("\r\n") + "\r\n";
}
return { filename: `words-anki.${args.format}`, content, count: rows.length, format: args.format };
},
}),


// ---- ：难词定向突破（「难词突破」+ Anki 难词 机制）----
getHardWords: defineAction({
description: "难词清单：服务器按错次/正确率/记得概率自动挑出反复忘的难词（判定标准随结果返回），附错因诊断与易混淆对比词、预备难词和已毕业记录；没有符合标准的如实返回空清单。",
request: z.object({}),
response: z.object({
criteria: z.string(),
hard: z.array(z.object({
wordId: z.number(), word: z.string(), meaning: z.string(), pos: z.string(), phonetic: z.string(),
cause: z.string(), confuseWord: z.string(), confuseMeaning: z.string(), confusePos: z.string(), confuseInBank: z.boolean(),
note: z.string(), tip: z.string(), diagnosed: z.boolean(), manual: z.boolean(),
streak: z.number(), kindsDone: z.array(z.string()), correctTotal: z.number(), wrongTotal: z.number(),
attempts: z.number(), wrongs: z.number(), accuracy: z.number(), retrievability: z.number(), reason: z.string(),
})),
preparatory: z.array(z.object({
wordId: z.number(), word: z.string(), meaning: z.string(), pos: z.string(), phonetic: z.string(),
attempts: z.number(), wrongs: z.number(), accuracy: z.number(), retrievability: z.number(),
})),
graduated: z.array(z.object({
wordId: z.number(), word: z.string(), meaning: z.string(), graduatedAt: z.number(),
correctTotal: z.number(), wrongTotal: z.number(),
})),
}),
async handler(ctx) {
const { rows, stats, hard } = await syncHardWords(ctx);
const rowById = new Map(rows.map((r) => [r.id, r]));
const hardOut = hard.filter((h) => h.status === "active" && rowById.has(h.wordId)).map((h) => {
const r = rowById.get(h.wordId) as WordRow;
const st = stats.get(r.id) ?? { total: 0, wrongs: 0, lastWrongAt: 0 };
return {
wordId: r.id, word: r.word, meaning: stripPosPrefix(r.meaning), pos: r.pos, phonetic: r.phonetic,
cause: h.cause, confuseWord: h.confuseWord, confuseMeaning: h.confuseMeaning, confusePos: h.confusePos,
confuseInBank: h.confuseWordId > 0, note: h.note, tip: h.tip, diagnosed: h.diagnosedAt > 0,
manual: h.manual === 1, streak: h.streak, kindsDone: parseArr(h.kindsDone),
correctTotal: h.correctTotal, wrongTotal: h.wrongTotal,
attempts: st.total, wrongs: st.wrongs,
accuracy: st.total ? Math.round(((st.total - st.wrongs) / st.total) * 100) : 100,
retrievability: retrievability(r),
reason: h.manual === 1 && !hardReason(r, st) ? "手动加入攻坚" : hardReason(r, st) || "已上榜攻坚中",
};
}).sort((a, b) => b.wrongs - a.wrongs || a.retrievability - b.retrievability);
const activeIds = new Set(hard.filter((h) => h.status === "active").map((h) => h.wordId));
const preparatory = rows
.filter((r) => r.mastered !== 1 && !activeIds.has(r.id) && (stats.get(r.id)?.total ?? 0) >= 1)
.map((r) => {
const st = stats.get(r.id) as AttStat;
return { wordId: r.id, word: r.word, meaning: stripPosPrefix(r.meaning), pos: r.pos, phonetic: r.phonetic,
attempts: st.total, wrongs: st.wrongs,
accuracy: st.total ? Math.round(((st.total - st.wrongs) / st.total) * 100) : 100,
retrievability: retrievability(r) };
})
.sort((a, b) => a.retrievability - b.retrievability || b.wrongs - a.wrongs)
.slice(0, 8);
const graduated = hard.filter((h) => h.status === "graduated" && rowById.has(h.wordId)).map((h) => {
const r = rowById.get(h.wordId) as WordRow;
return { wordId: r.id, word: r.word, meaning: stripPosPrefix(r.meaning),
graduatedAt: h.graduatedAt, correctTotal: h.correctTotal, wrongTotal: h.wrongTotal };
}).sort((a, b) => b.graduatedAt - a.graduatedAt);
return { criteria: HARD_CRITERIA, hard: hardOut, preparatory, graduated };
},
}),

diagnoseHardWords: defineAction({
description: "服务器诊断难词错因（形近/义近/拼写/重音/搭配等），给出易混淆对比词（词库内优先，不在词库会标注）和一句话辨析要点；只诊断还没诊断的，force=true 重新诊断。",
request: z.object({ wordIds: z.array(z.number()).max(12).default([]), force: z.boolean().default(false) }),
response: z.object({ diagnosed: z.number(), remaining: z.number() }),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const { rows, stats, hard } = await syncHardWords(ctx);
const rowById = new Map(rows.map((r) => [r.id, r]));
const targets = hard.filter((h) => h.status === "active"
&& (args.wordIds.length === 0 || args.wordIds.includes(h.wordId))
&& (args.force || h.diagnosedAt === 0))
.map((h) => rowById.get(h.wordId)).filter((r): r is WordRow => !!r).slice(0, 12);
const diagSchema = z.object({ items: z.array(z.object({
word: z.string(),
cause: z.enum(["形近混淆", "义近混淆", "拼写易错", "重音发音", "搭配介词", "词义记不住", "其他"])
.describe("这个词最可能反复记错/忘掉的主因"),
confuseWord: z.string().describe("最容易与它混淆的对比词原形：优先从给定的词库词表里选真会混淆的；词库里没有合适的才给词库外常见易混词；实在没有易混词填空字符串，不要硬凑不相干的词"),
confuseMeaning: z.string().describe("对比词中文释义（不带词性前缀），无对比词填空"),
confusePos: z.string().describe("对比词词性缩写，无对比词填空"),
note: z.string().describe("一句话辨析要点：两个词到底差在哪、考试里怎么一眼分开；无对比词就写这个词本身最容易错的点"),
tip: z.string().describe("针对错因的记忆窍门一句话：形近看字母差异、拼写记易错字母、重音标位置、搭配记介词，不要空泛"),
})).min(1).max(6) });
const bankList = rows.map((r) => r.word).slice(0, 200).join(", ");
const batches: WordRow[][] = [];
for (let i = 0; i < targets.length; i += 4) batches.push(targets.slice(i, i + 4));
let diagnosed = 0; let bi = 0;
const worker = async () => {
while (bi < batches.length) {
const batch = batches[bi++] as WordRow[];
try {
const out = await ctx.inference.complete(
`给中文学习者做难词诊断：这些词在他的词库里被反复答错/忘掉，逐个诊断最可能的错因，给易混淆对比词和辨析要点（word 字段原样回填）：\n${batch.map((r) => { const st = stats.get(r.id); return `- ${r.word}（${r.phonetic} ${r.pos} ${r.meaning}；练过${st?.total ?? 0}次错${st?.wrongs ?? 0}次；例句：${r.example}）`; }).join("\n")}\n他的词库现有单词：${bankList}\n要求：1) 对比词优先从词库词表里选真会混淆的（形近如 quiet/quite、义近、音近、搭配介词不同），词库里没有合适的才给词库外常见易混词；2) 辨析要点一句话说清区别和考场分辨法；3) 记忆窍门针对错因具体可操作；4) 不要编造不存在的词。${CAP_RULE}`,
{ schema: diagSchema, timeout_secs: 120 },
);
const byWord = new Map(out.items.map((it) => [it.word.trim().toLowerCase(), it]));
for (const row of batch) {
const it = byWord.get(row.word.toLowerCase());
if (!it) continue;
let confuseWord = it.confuseWord.trim();
let confuseMeaning = stripPosPrefix(it.confuseMeaning.trim());
let confusePos = it.confusePos.trim();
let confuseWordId = 0;
if (confuseWord && /^[A-Za-z][A-Za-z' -]*$/.test(confuseWord)) {
confuseWord = canonicalWord(confuseWord, confuseMeaning);
const inBank = rows.find((r) => r.word.toLowerCase() === confuseWord.toLowerCase() && r.id !== row.id);
if (inBank) { confuseWordId = inBank.id; confuseWord = inBank.word; confuseMeaning = stripPosPrefix(inBank.meaning); confusePos = inBank.pos; }
if (confuseWord.toLowerCase() === row.word.toLowerCase()) { confuseWord = ""; confuseMeaning = ""; confusePos = ""; confuseWordId = 0; }
} else { confuseWord = ""; confuseMeaning = ""; confusePos = ""; }
await db.update(schema.hardWords).set({
cause: HARD_CAUSES.includes(it.cause) ? it.cause : "其他",
confuseWord, confuseMeaning, confusePos, confuseWordId,
note: fixCaseInText(it.note.trim()), tip: fixCaseInText(it.tip.trim()),
diagnosedAt: Date.now(), updatedAt: Date.now(),
}).where(eq(schema.hardWords.wordId, row.id));
diagnosed++;
}
} catch { /* 单批失败跳过，remaining 如实回报，可再点诊断 */ }
}
};
await Promise.all([worker(), worker(), worker()]);
const after = await db.select().from(schema.hardWords);
if (diagnosed > 0) ctx.invalidateQueries();
return { diagnosed, remaining: after.filter((h) => h.status === "active" && h.diagnosedAt === 0).length };
},
}),

addHardWord: defineAction({
description: "把预备难词手动加入难词清单（服务器随后可诊断错因并出定向小练）。",
request: z.object({ wordId: z.number() }),
response: z.object({ ok: z.boolean() }),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.words).where(eq(schema.words.id, args.wordId));
if (!rows[0]) return { ok: false };
const now = Date.now();
await db.insert(schema.hardWords).values({ wordId: args.wordId, status: "active", manual: 1, createdAt: now, updatedAt: now })
.onConflictDoUpdate({ target: schema.hardWords.wordId, set: { status: "active", manual: 1, streak: 0, kindsDone: "[]", graduatedAt: 0, updatedAt: now } });
ctx.invalidateQueries();
return { ok: true };
},
}),

removeHardWord: defineAction({
description: "把一个词移出难词清单（之后若又反复答错≥2次会重新上榜）。",
request: z.object({ wordId: z.number() }),
response: z.object({ ok: z.boolean() }),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
await db.update(schema.hardWords).set({ status: "dismissed", updatedAt: Date.now() })
.where(eq(schema.hardWords.wordId, args.wordId));
ctx.invalidateQueries();
return { ok: true };
},
}),

startHardPractice: defineAction({
description: "难词定向小练出题：按诊断错因排题型顺序（辨析选择/看义选择/拼写/听辨/例句挖空），对比词进选项；答前不泄答案（发音/翻译/例句按既有规则锁定，听辨题音频是题目本身）。",
request: z.object({ wordId: z.number(), accent: z.enum(["us", "uk"]).default("us") }),
response: z.object({
wordId: z.number(), cause: z.string(), streak: z.number(), kindsDone: z.array(z.string()),
questions: z.array(z.object({
kind: z.string(), prompt: z.string(), sub: z.string(), phonetic: z.string(),
options: z.array(z.string()), audioUrl: z.string(),
})),
}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const { rows, hard } = await syncHardWords(ctx);
const row = rows.find((r) => r.id === args.wordId);
if (!row) throw new Error("单词不存在");
const h = hard.find((x) => x.wordId === args.wordId && x.status === "active");
if (!h) throw new Error("这个词不在难词清单里，先在难词页加入攻坚");
const meaning = stripPosPrefix(row.meaning);
const confuse = h.confuseWord;
const cap = /^[A-Z]/.test(row.word);
const capLabel = (w: string) => cap ? w.charAt(0).toUpperCase() + w.slice(1) : w;
// 辨析/挖空选项：目标词 + 对比词 + 同词性干扰词（去重、防近义双解）；对比词释义与目标重叠时看义题不用它
const wordOptions = (transform: (w: string) => string) => {
const labels = [transform(row.word)];
if (confuse) labels.push(transform(confuse));
const extra = pickDistractors(row, rows, 4 - labels.length, (r) => transform(r.word), labels)
.map((r) => transform(r.word));
return shuffleArr([...labels, ...extra]);
};
const builders: Record<string, () => Promise<{ kind: string; prompt: string; sub: string; phonetic: string; options: string[]; audioUrl: string } | null>> = {
discriminate: async () => ({ kind: "discriminate", prompt: meaning, sub: "选出表示这个意思的词（注意和易混词分开）", phonetic: "", options: wordOptions((w) => w), audioUrl: "" }),
meaning: async () => {
const labels = [meaning];
if (confuse && h.confuseMeaning && !meaningOverlap(row.meaning, h.confuseMeaning)) labels.push(h.confuseMeaning);
const extra = pickDistractors(row, rows, 4 - labels.length, (r) => stripPosPrefix(r.meaning), labels)
.map((r) => stripPosPrefix(r.meaning));
const options = shuffleArr([...labels, ...extra]);
return options.length >= 2 ? { kind: "meaning", prompt: row.word, sub: `词性 ${row.pos || "待补"} · 选出正确释义`, phonetic: row.phonetic, options, audioUrl: "" } : null;
},
spelling: async () => ({ kind: "spelling", prompt: meaning, sub: `词性 ${row.pos || "待补"} · 拼出英文（大小写也要对）`, phonetic: row.phonetic, options: [], audioUrl: "" }),
listen: async () => ({ kind: "listen", prompt: "", sub: "听发音，选出听到的词", phonetic: "", options: wordOptions(capLabel), audioUrl: await pronounceUrl(ctx, row.word, args.accent) }),
cloze: async () => {
const blanked = row.example ? blankInText(row.example, row.word) : "";
if (!blanked || blanked === row.example) return null;
return { kind: "cloze", prompt: blanked, sub: "选词填空（注意搭配、易混词和动词形式）", phonetic: "", options: wordOptions((w) => w), audioUrl: "" };
},
};
// 题序防跨题泄答案：拼写/听辨等回忆题在前，「看义选择」题面直接给单词+释义选项，必须放最后，
// 否则先看义再拼写等于抄答案；辨析/挖空选项里有单词，也排在拼写之后（拼写易错/形近时）。
const orderByCause: Record<string, string[]> = {
"形近混淆": ["spelling", "listen", "discriminate", "cloze", "meaning"],
"义近混淆": ["spelling", "cloze", "discriminate", "listen", "meaning"],
"拼写易错": ["spelling", "listen", "discriminate", "cloze", "meaning"],
"重音发音": ["listen", "spelling", "discriminate", "cloze", "meaning"],
"搭配介词": ["spelling", "cloze", "discriminate", "listen", "meaning"],
};
const order = orderByCause[h.cause] ?? ["spelling", "listen", "discriminate", "cloze", "meaning"];
const questions: { kind: string; prompt: string; sub: string; phonetic: string; options: string[]; audioUrl: string }[] = [];
for (const kind of order) {
const build = builders[kind];
if (!build) continue;
const q = await build();
if (q) questions.push(q);
}
// 题型不足时用拼写/辨析补到5题（毕业看题型种类，重复题型刷不出毕业）
let pad = 0;
while (questions.length < 5 && pad < 4) {
const kind = pad % 2 === 0 ? "spelling" : "discriminate";
const build = builders[kind];
const q = build ? await build() : null;
if (q) questions.push(q);
pad++;
}
return { wordId: row.id, cause: h.cause, streak: h.streak, kindsDone: parseArr(h.kindsDone), questions };
},
}),

answerHard: defineAction({
description: "难词定向小练判分（服务器逐题判，大小写错也算错）：答错进错题本提前到期且连对清零；连对4题且至少通过3种题型毕业移出难词清单并留毕业记录；答后解锁辨析讲解与中英例句。",
request: z.object({
wordId: z.number(), kind: z.enum(["discriminate", "meaning", "spelling", "listen", "cloze"]),
chosen: z.string().max(200), today: z.string().max(10),
}),
response: z.object({
correct: z.boolean(), caseError: z.boolean(),
word: z.string(), pos: z.string(), phonetic: z.string(), meaning: z.string(),
example: z.string(), exampleCn: z.string(),
cause: z.string(), confuseWord: z.string(), confuseMeaning: z.string(), confusePos: z.string(), confuseInBank: z.boolean(),
note: z.string(), tip: z.string(),
streak: z.number(), kindsDone: z.array(z.string()), graduated: z.boolean(),
mastered: z.boolean(), nextDueDays: z.number(),
}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.words).where(eq(schema.words.id, args.wordId));
const row = rows[0]; if (!row) throw new Error("单词不存在");
const hardRows = await db.select().from(schema.hardWords).where(eq(schema.hardWords.wordId, args.wordId));
const h = hardRows[0];
const chosen = args.chosen.trim();
const capLabel = /^[A-Z]/.test(row.word) ? row.word : row.word;
const correct = args.kind === "meaning" ? chosen === stripPosPrefix(row.meaning)
: args.kind === "spelling" ? chosen === row.word
: args.kind === "listen" ? chosen === capLabel
: chosen === row.word;
const caseError = !correct && chosen.toLowerCase() === row.word.toLowerCase();
const errorKind = caseError ? "大小写错"
: args.kind === "listen" ? "听力错"
: args.kind === "spelling" ? "拼写错"
: h?.cause === "搭配介词" ? "造句用错" : "词义混淆";
const r = await applyAttempt(ctx, row, { correct, mode: `hard-${args.kind}`, today: args.today, errorKind, grade: correct ? 2 : 0 });
let streak = h?.streak ?? 0;
let kindsDone = parseArr(h?.kindsDone ?? "[]");
let graduated = false;
if (h && h.status === "active") {
if (correct) {
streak = h.streak + 1;
if (!kindsDone.includes(args.kind)) kindsDone = [...kindsDone, args.kind];
} else {
streak = 0; kindsDone = [];
}
graduated = correct && streak >= 4 && kindsDone.length >= 3; // 毕业只认定向小练标准，不走掌握捷径
await db.update(schema.hardWords).set({
streak, kindsDone: JSON.stringify(kindsDone),
correctTotal: h.correctTotal + (correct ? 1 : 0),
wrongTotal: h.wrongTotal + (correct ? 0 : 1),
status: graduated ? "graduated" : "active",
graduatedAt: graduated ? Date.now() : h.graduatedAt,
updatedAt: Date.now(),
}).where(eq(schema.hardWords.wordId, args.wordId));
}
ctx.invalidateQueries();
return {
correct, caseError, word: row.word, pos: row.pos, phonetic: row.phonetic,
meaning: stripPosPrefix(row.meaning), example: row.example, exampleCn: row.exampleCn,
cause: h?.cause ?? "", confuseWord: h?.confuseWord ?? "", confuseMeaning: h?.confuseMeaning ?? "",
confusePos: h?.confusePos ?? "", confuseInBank: (h?.confuseWordId ?? 0) > 0,
note: h?.note ?? "", tip: h?.tip ?? "",
streak, kindsDone, graduated, mastered: r.mastered, nextDueDays: r.nextDueDays,
};
},
}),

// ---- ：极速刷词（速听/组合训练 +  Match 快速识别）----
startSpeed: defineAction({
description: "开始极速刷词：限时快速看词选义/听音选词（可混合），服务器从到期词+错词优先抽题、干扰项同词性优先且防近义双解，服务器判分存个人纪录；答对只轻量记录不刷连对/掌握，答错进错题本。",
request: z.object({
mode: z.enum(["word", "listen", "mixed"]).default("mixed"),
seconds: z.number().int().min(10).max(300).default(60),
accent: z.enum(["us", "uk"]).default("us"),
}),
response: z.object({ runId: z.number(), mode: z.string(), seconds: z.number(), question: speedQOut.nullable() }),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const all = await db.select().from(schema.words);
if (all.length < 4) throw new Error("词库至少要有 4 个单词才能极速刷词（要凑干扰项）");
const now = Date.now();
const prio = shuffleArr(all.filter((r) => !r.mastered && (r.wrongCount > 0 || r.dueAt <= now)));
const rest = shuffleArr(all.filter((r) => !prio.includes(r)));
const pool = [...prio, ...rest];
// 队列给足（限时内答不完没关系），词少时循环复用但相邻不重复
const queue: number[] = [];
while (queue.length < 80) {
for (const r of shuffleArr(pool)) {
if (queue.length && queue[queue.length - 1] === r.id) continue;
queue.push(r.id);
if (queue.length >= 80) break;
}
if (pool.length <= 1) break;
}
const kindOf = (idx: number) => args.mode === "mixed" ? (idx % 2 === 0 ? "word" : "listen") : args.mode;
const first = all.find((r) => r.id === queue[0]) as WordRow;
const current = await buildSpeedQ(ctx, first, all, kindOf(0), args.accent);
const state = { queue, idx: 0, current, combo: 0, bestCombo: 0, score: 0, correct: 0, wrong: 0,
accent: args.accent, startedAt: Date.now(), deadline: Date.now() + args.seconds * 1000 };
const [run] = await db.insert(schema.speedRuns).values({
mode: args.mode, seconds: args.seconds, state: JSON.stringify(state),
createdAt: Date.now(), updatedAt: Date.now(),
}).returning();
if (!run) throw new Error("开局失败，请重试");
return { runId: run.id, mode: args.mode, seconds: args.seconds, question: pubSpeedQ(current) };
},
}),

answerSpeed: defineAction({
description: "极速刷词答一题：服务器判分，连对与速度加分；答对只轻量记录（不刷连对、不刷已掌握、不改排期），答错进错题本提前到期；返回讲解与下一题。",
request: z.object({
runId: z.number(), chosenIndex: z.number().int().min(0).max(7),
elapsedMs: z.number().int().min(0).max(300000).default(0), today: z.string().max(10),
}),
response: z.object({
correct: z.boolean(), correctLabel: z.string(),
word: z.string(), pos: z.string(), phonetic: z.string(), meaning: z.string(),
example: z.string(), exampleCn: z.string(),
scoreDelta: z.number(), score: z.number(), combo: z.number(), bestCombo: z.number(),
answered: z.number(), correctCount: z.number(), wrongCount: z.number(),
next: speedQOut.nullable(),
}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const runs = await db.select().from(schema.speedRuns).where(eq(schema.speedRuns.id, args.runId));
const run = runs[0]; if (!run) throw new Error("这一局不存在，重新开一局");
if (run.finished) throw new Error("这一局已结束");
type SState = { queue: number[]; idx: number; current: SpeedQ; combo: number; bestCombo: number; score: number; correct: number; wrong: number; accent: string; startedAt: number; deadline: number };
const state = JSON.parse(run.state) as SState;
if (Date.now() > state.deadline + 5000) throw new Error("时间到了，这一局结束");
const cur = state.current;
const all = await db.select().from(schema.words);
const row = all.find((r) => r.id === cur.wordId);
if (!row) throw new Error("单词不存在");
const correct = args.chosenIndex === cur.answer;
let scoreDelta = 0;
if (correct) {
const speedBonus = Math.max(0, 30 - Math.floor(args.elapsedMs / 1000) * 6);
scoreDelta = 100 + speedBonus + state.combo * 10;
state.score += scoreDelta;
state.combo += 1; state.bestCombo = Math.max(state.bestCombo, state.combo);
state.correct += 1;
// 轻量记录：只记一笔练习流水，不动连对/掌握/排期——极速刷不出已掌握
await db.insert(schema.attempts).values({ wordId: row.id, mode: `speed-${cur.kind}`, correct: 1, day: args.today, errorKind: "" });
} else {
state.combo = 0; state.wrong += 1;
// 答错进错题本提前到期（正常客观判分记录）
await applyAttempt(ctx, row, { correct: false, mode: `speed-${cur.kind}`, today: args.today,
errorKind: cur.kind === "listen" ? "听力错" : "词义混淆", grade: 0 });
}
state.idx += 1;
let next: SpeedQ | null = null;
const nextId = state.queue[state.idx];
if (nextId !== undefined && Date.now() <= state.deadline) {
const nrow = all.find((r) => r.id === nextId);
if (nrow) {
const kind = run.mode === "mixed" ? (state.idx % 2 === 0 ? "word" : "listen") : run.mode;
next = await buildSpeedQ(ctx, nrow, all, kind, state.accent === "uk" ? "uk" : "us");
state.current = next;
}
}
await db.update(schema.speedRuns).set({
state: JSON.stringify(state), score: state.score, correct: state.correct, wrong: state.wrong,
answered: state.correct + state.wrong, bestCombo: state.bestCombo, updatedAt: Date.now(),
}).where(eq(schema.speedRuns.id, run.id));
ctx.invalidateQueries();
return {
correct, correctLabel: cur.options[cur.answer] ?? "",
word: row.word, pos: row.pos, phonetic: row.phonetic, meaning: stripPosPrefix(row.meaning),
example: row.example, exampleCn: row.exampleCn,
scoreDelta, score: state.score, combo: state.combo, bestCombo: state.bestCombo,
answered: state.correct + state.wrong, correctCount: state.correct, wrongCount: state.wrong,
next: next ? pubSpeedQ(next) : null,
};
},
}),

finishSpeed: defineAction({
description: "结束极速刷词并定格成绩：分数/答题数/正确率/最高连对/称号存服务器，与同模式同时长个人最佳对比（不做假排行榜）。",
request: z.object({ runId: z.number() }),
response: z.object({
score: z.number(), answered: z.number(), correct: z.number(), wrong: z.number(),
bestCombo: z.number(), title: z.string(), bestScore: z.number(), isBest: z.boolean(),
mode: z.string(), seconds: z.number(),
}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const runs = await db.select().from(schema.speedRuns).where(eq(schema.speedRuns.id, args.runId));
const run = runs[0]; if (!run) throw new Error("这一局不存在");
const title = run.title || speedTitle(run.score, run.correct, run.answered);
if (!run.finished) {
await db.update(schema.speedRuns).set({ finished: 1, title, updatedAt: Date.now() }).where(eq(schema.speedRuns.id, run.id));
}
const finished = await db.select().from(schema.speedRuns).where(eq(schema.speedRuns.finished, 1));
const sameKind = finished.filter((r) => r.mode === run.mode && r.seconds === run.seconds);
const bestScore = Math.max(run.score, ...sameKind.map((r) => r.score));
ctx.invalidateQueries();
return { score: run.score, answered: run.answered, correct: run.correct, wrong: run.wrong,
bestCombo: run.bestCombo, title, bestScore, isBest: run.score >= bestScore && run.score > 0,
mode: run.mode, seconds: run.seconds };
},
}),

speedHistory: defineAction({
description: "极速刷词个人纪录：最佳分数与历史各局成绩（只跟自己比）。",
request: z.object({}),
response: z.object({
bestScore: z.number(), totalRuns: z.number(),
runs: z.array(z.object({ id: z.number(), mode: z.string(), seconds: z.number(), answered: z.number(), correct: z.number(), wrong: z.number(), score: z.number(), bestCombo: z.number(), title: z.string(), createdAt: z.number() })),
}),
async handler(ctx) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.speedRuns).where(eq(schema.speedRuns.finished, 1)).orderBy(desc(schema.speedRuns.id)).limit(30);
return { bestScore: rows.length ? Math.max(...rows.map((r) => r.score)) : 0, totalRuns: rows.length,
runs: rows.map((r) => ({ id: r.id, mode: r.mode, seconds: r.seconds, answered: r.answered, correct: r.correct, wrong: r.wrong, score: r.score, bestCombo: r.bestCombo, title: r.title, createdAt: r.createdAt })) };
},
}),

// ---- 综合分析：实时汇总全部学习记录，研判强弱 ----
// 数据来源：练习流水 attempts（每题正确率/题型/错因）、词库掌握与记得概率、
// 生成句子、造句批改与翻译研判记录、听力、试卷、词文阅读、拼写/极速纪录、
// 对话陪练、词汇量摸底、难词诊断。全部现算，不存快照；练完一题再打开即更新。
// 判定口径写进返回的 detail/basis，样本太少如实标「数据不足」，不硬下结论。
getAnalysis: defineAction({
description: "综合分析：实时汇总练习正确率、句子与翻译研判、试卷、听力、拼写等全部记录，研判各能力维度的强弱、错因分布、薄弱词与下一步建议。",
request: z.object({ today: z.string().max(10).default("") }),
response: z.object({
generatedAt: z.number(),
overview: z.object({
composite: z.number(), compositeBasis: z.string(),
totalWords: z.number(), mastered: z.number(), masteryRate: z.number(),
objectiveCount: z.number(), objectiveCorrect: z.number(), objectiveRate: z.number(),
todayCount: z.number(), todayCorrect: z.number(), todayRate: z.number(),
streakDays: z.number(), dueToday: z.number(), wrongBook: z.number(), avgRetrievability: z.number(),
}),
dimensions: z.array(z.object({ key: z.string(), label: z.string(), score: z.number(), count: z.number(), verdict: z.string(), detail: z.string() })),
skills: z.array(z.object({ key: z.string(), label: z.string(), count: z.number(), correct: z.number(), rate: z.number(), verdict: z.string(), advice: z.string() })),
trend: z.array(z.object({ day: z.string(), count: z.number(), correct: z.number(), rate: z.number() })),
trendCompare: z.object({ recentRate: z.number(), prevRate: z.number(), delta: z.number(), recentCount: z.number(), prevCount: z.number() }),
errorKinds: z.array(z.object({ kind: z.string(), count: z.number(), share: z.number() })),
sentence: z.object({
generated: z.number(), favorites: z.number(),
gradeCount: z.number(), gradeAvg: z.number(), gradeBest: z.number(),
transCount: z.number(), transAvg: z.number(),
transVerdicts: z.array(z.object({ label: z.string(), count: z.number() })),
issueTypes: z.array(z.object({ type: z.string(), count: z.number() })),
weakSentenceWords: z.array(z.object({ word: z.string(), count: z.number() })),
chatCount: z.number(), chatTargetRate: z.number(),
listeningCount: z.number(), listeningRate: z.number(),
}),
exams: z.object({
examCount: z.number(), examAvg: z.number(), examBest: z.number(), lastExamScore: z.number(), lastExamLevel: z.string(),
readingCount: z.number(), readingAvg: z.number(),
spellingRuns: z.number(), spellingBest: z.number(), spellingRate: z.number(),
speedRuns: z.number(), speedBest: z.number(), speedRate: z.number(),
dictationRuns: z.number(), dictationBest: z.number(), dictationAvg: z.number(),
contextRuns: z.number(), contextAnswered: z.number(), contextCorrect: z.number(), contextRate: z.number(),
contextSenseAnswered: z.number(), contextSenseRate: z.number(),
contextCollocationAnswered: z.number(), contextCollocationRate: z.number(),
vocabEstimate: z.string(),
}),
weakWords: z.array(z.object({ id: z.number(), word: z.string(), meaning: z.string(), pos: z.string(), phonetic: z.string(), wrongCount: z.number(), correctCount: z.number(), retrievability: z.number(), lastWrongKind: z.string() })),
strongWords: z.array(z.object({ id: z.number(), word: z.string(), meaning: z.string(), streak: z.number(), correctCount: z.number(), mastered: z.boolean() })),
structure: z.object({
levels: z.array(z.object({ label: z.string(), count: z.number(), mastered: z.number() })),
freq: z.array(z.object({ label: z.string(), count: z.number(), mastered: z.number() })),
examFreq: z.array(z.object({ label: z.string(), count: z.number(), mastered: z.number() })),
}),
recent: z.array(z.object({ at: z.number(), kind: z.string(), title: z.string(), detail: z.string(), score: z.number() })),
insights: z.array(z.object({ level: z.string(), title: z.string(), detail: z.string(), actionLabel: z.string(), tab: z.string() })),
diagnosis: z.string(),
}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const today = args.today || new Date().toISOString().slice(0, 10);
const now = Date.now();
const [wordRows, atts, sents, records, examRows, readingRows, spellingRows, speedRows, chatRows, vocabRows, hardRows, dictationRows, contextRows] = await Promise.all([
db.select().from(schema.words),
db.select().from(schema.attempts).orderBy(asc(schema.attempts.id)),
db.select().from(schema.sentences),
db.select().from(schema.studyRecords).orderBy(desc(schema.studyRecords.id)).limit(200),
db.select().from(schema.exams).orderBy(desc(schema.exams.id)),
db.select().from(schema.readings).orderBy(desc(schema.readings.id)),
db.select().from(schema.spellingRuns).where(eq(schema.spellingRuns.finished, 1)).orderBy(desc(schema.spellingRuns.id)),
db.select().from(schema.speedRuns).where(eq(schema.speedRuns.finished, 1)).orderBy(desc(schema.speedRuns.id)),
db.select().from(schema.conversations).orderBy(desc(schema.conversations.id)),
db.select().from(schema.vocabTests).orderBy(desc(schema.vocabTests.id)),
db.select().from(schema.hardWords),
db.select().from(schema.dictationRuns).orderBy(desc(schema.dictationRuns.id)),
db.select().from(schema.contextRuns).orderBy(desc(schema.contextRuns.id)),
]);
const pct = (c: number, n: number) => (n > 0 ? Math.round((c / n) * 100) : -1);
const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : -1);
const dayStr = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const base = new Date(`${today}T12:00:00`).getTime();
const endToday = new Date(`${today}T23:59:59`).getTime();

// ---- 练习流水：客观题与自评严格分开，自评不进正确率 ----
const objective = atts.filter((a) => a.mode !== "flash" && a.mode !== "root-card");
const objCorrect = objective.filter((a) => a.correct === 1).length;
const todayAtts = objective.filter((a) => a.day === today);
const todayCorrect = todayAtts.filter((a) => a.correct === 1).length;
const byDay = new Map<string, { count: number; correct: number }>();
for (const a of objective) {
const d = byDay.get(a.day) ?? { count: 0, correct: 0 };
d.count++; d.correct += a.correct; byDay.set(a.day, d);
}
const trend = Array.from({ length: 14 }, (_, i) => {
const day = dayStr(base - (13 - i) * 86400000);
const v = byDay.get(day) ?? { count: 0, correct: 0 };
return { day, count: v.count, correct: v.correct, rate: pct(v.correct, v.count) };
});
const sumDays = (fromAgo: number, toAgo: number) => {
let count = 0, correct = 0;
for (let i = fromAgo; i <= toAgo; i++) {
const v = byDay.get(dayStr(base - i * 86400000));
if (v) { count += v.count; correct += v.correct; }
}
return { count, correct };
};
const recent7 = sumDays(0, 6), prev7 = sumDays(7, 13);
const trendCompare = {
recentRate: pct(recent7.correct, recent7.count), prevRate: pct(prev7.correct, prev7.count),
delta: recent7.count >= 5 && prev7.count >= 5 ? pct(recent7.correct, recent7.count) - pct(prev7.correct, prev7.count) : 0,
recentCount: recent7.count, prevCount: prev7.count,
};
let streakDays = 0;
let cursor = base;
if (!byDay.has(dayStr(cursor))) cursor -= 86400000;
while (byDay.has(dayStr(cursor))) { streakDays++; cursor -= 86400000; if (streakDays > 365) break; }

// ---- 能力维度（按题型归类）：拼写/词义/听力/语境/发音/词根/运用/考试 ----
const SKILLS: { key: string; label: string; modes: string[]; advice: string }[] = [
{ key: "spelling", label: "拼写", modes: ["scramble", "type", "spelling-listen", "spelling-meaning", "hard-spelling"], advice: "去「拼写」限时练，或练习里选打乱拼写/键盘默写" },
{ key: "meaning", label: "词义识别", modes: ["choice", "cnToEn", "wordChoice", "wrong-camp", "hard-meaning", "hard-discriminate", "speed-word"], advice: "去练习选看词选义/中译英，或错词专项过一遍" },
{ key: "listening", label: "听力", modes: ["listenChoice", "listenType", "hard-listen", "speed-listen", "dictation"], advice: "去「句子听写」整句精听，或练习选听音选义，先听再看" },
{ key: "context", label: "语境运用", modes: ["cloze", "reading-cloze", "hard-cloze", "context-sense", "context-collocation"], advice: "去「语境辨析」练词在句中是哪个意思、跟谁搭配" },
{ key: "pron", label: "发音重音", modes: ["stress"], advice: "去练习里的重音小练，慢速跟读" },
{ key: "root", label: "词根构词", modes: ["root-choice", "root-assemble"], advice: "去「词根」串家族词再练" },
{ key: "use", label: "造句运用", modes: ["sentence", "chat", "translation"], advice: "去「造句」做翻译研判，逐项看解析" },
{ key: "exam", label: "考试实战", modes: ["exam"], advice: "去「试卷」限时做一套，交卷看解析" },
];
const verdictOf = (rate: number, count: number) =>
count === 0 ? "暂无数据" : count < 5 ? "数据不足" : rate >= 85 ? "强项" : rate >= 65 ? "稳定" : "薄弱";
const skills = SKILLS.map((s) => {
const rows = objective.filter((a) => s.modes.includes(a.mode));
const correct = rows.filter((a) => a.correct === 1).length;
const rate = pct(correct, rows.length);
return { key: s.key, label: s.label, count: rows.length, correct, rate, verdict: verdictOf(rate, rows.length), advice: s.advice };
});

// ---- 错因分布 ----
const kindOf = (a: typeof atts[number]) => a.errorKind || (a.mode === "stress" ? "发音错"
: a.mode === "choice" || a.mode === "wordChoice" || a.mode === "context-sense" ? "词义混淆" : a.mode === "context-collocation" ? "搭配错"
: a.mode.startsWith("listen") || a.mode === "dictation" ? "听力错"
: a.mode === "chat" || a.mode === "sentence" || a.mode === "translation" ? "造句用错"
: a.mode === "exam" ? "其他" : "拼写错");
const kindCount = new Map<string, number>();
const lastWrongKind = new Map<number, string>();
for (const a of objective) {
if (a.correct !== 0) continue;
const k = kindOf(a);
kindCount.set(k, (kindCount.get(k) ?? 0) + 1);
lastWrongKind.set(a.wordId, k);
}
const totalWrong = [...kindCount.values()].reduce((a, b) => a + b, 0);
const errorKinds = [...kindCount.entries()]
.map(([kind, count]) => ({ kind, count, share: totalWrong ? Math.round((count / totalWrong) * 100) : 0 }))
.sort((a, b) => b.count - a.count);

// ---- 句子与研判记录 ----
type GradePayload = { score?: number; missingWords?: string[] };
type TransPayloadLite = { result?: { score?: number; verdict?: string; issues?: { type?: string }[]; wordChecks?: { word?: string; status?: string }[] } | null };
type ListenPayload = { questions?: { answer: number }[]; picked?: Record<string, number> };
const parseJson = <T,>(s: string): T | null => { try { return JSON.parse(s) as T; } catch { return null; } };
const gradeScores: number[] = [];
const transScores: number[] = [];
const verdictCount = new Map<string, number>();
const issueCount = new Map<string, number>();
const sentWordBad = new Map<string, number>();
let listeningQ = 0, listeningC = 0, listeningCount = 0;
for (const r of records) {
if (r.kind === "grade") {
const p = parseJson<GradePayload>(r.payload);
if (p && typeof p.score === "number") gradeScores.push(p.score);
for (const w of p?.missingWords ?? []) sentWordBad.set(w, (sentWordBad.get(w) ?? 0) + 1);
} else if (r.kind === "translation") {
const p = parseJson<TransPayloadLite>(r.payload);
const res = p?.result;
if (res && typeof res.score === "number") {
transScores.push(res.score);
if (res.verdict) verdictCount.set(res.verdict, (verdictCount.get(res.verdict) ?? 0) + 1);
for (const it of res.issues ?? []) if (it.type) issueCount.set(it.type, (issueCount.get(it.type) ?? 0) + 1);
for (const wc of res.wordChecks ?? []) {
if (wc.word && wc.status && wc.status !== "准确") sentWordBad.set(wc.word, (sentWordBad.get(wc.word) ?? 0) + 1);
}
}
} else if (r.kind === "listening") {
const p = parseJson<ListenPayload>(r.payload);
const picked = p?.picked ?? {};
if (p?.questions && Object.keys(picked).length > 0) {
listeningCount++;
listeningQ += p.questions.length;
listeningC += p.questions.filter((q, i) => picked[String(i)] === q.answer).length;
}
}
}
let chatTarget = 0, chatUsed = 0;
for (const c of chatRows) {
chatTarget += parseArr(c.targetWords).length;
chatUsed += parseArr(c.usedWords).length;
}
const sentence = {
generated: sents.length, favorites: sents.filter((s) => s.favorite === 1).length,
gradeCount: gradeScores.length, gradeAvg: avg(gradeScores), gradeBest: gradeScores.length ? Math.max(...gradeScores) : -1,
transCount: transScores.length, transAvg: avg(transScores),
transVerdicts: [...verdictCount.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count),
issueTypes: [...issueCount.entries()].map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count).slice(0, 8),
weakSentenceWords: [...sentWordBad.entries()].map(([word, count]) => ({ word, count })).sort((a, b) => b.count - a.count).slice(0, 10),
chatCount: chatRows.length, chatTargetRate: pct(Math.min(chatUsed, chatTarget), chatTarget),
listeningCount, listeningRate: pct(listeningC, listeningQ),
};

// ---- 试卷 / 阅读 / 拼写 / 极速 / 摸底 ----
const doneExams = examRows.filter((e) => e.score >= 0);
const doneReadings = readingRows.filter((r) => r.score >= 0);
const spellC = spellingRows.reduce((a, r) => a + r.correct, 0);
const spellN = spellingRows.reduce((a, r) => a + r.correct + r.wrong, 0);
const speedC = speedRows.reduce((a, r) => a + r.correct, 0);
const speedN = speedRows.reduce((a, r) => a + r.answered, 0);
const doneDictation = dictationRows.filter((r) => r.score >= 0);
const senseAtts = objective.filter((a) => a.mode === "context-sense");
const colAtts = objective.filter((a) => a.mode === "context-collocation");
const contextAtts = [...senseAtts, ...colAtts];
const lastVocab = vocabRows[0];
const exams = {
examCount: doneExams.length, examAvg: avg(doneExams.map((e) => e.score)),
examBest: doneExams.length ? Math.max(...doneExams.map((e) => e.score)) : -1,
lastExamScore: doneExams[0]?.score ?? -1, lastExamLevel: doneExams[0]?.level ?? "",
readingCount: doneReadings.length, readingAvg: avg(doneReadings.map((r) => r.score)),
spellingRuns: spellingRows.length, spellingBest: spellingRows.length ? Math.max(...spellingRows.map((r) => r.score)) : -1,
spellingRate: pct(spellC, spellN),
speedRuns: speedRows.length, speedBest: speedRows.length ? Math.max(...speedRows.map((r) => r.score)) : -1,
speedRate: pct(speedC, speedN),
dictationRuns: doneDictation.length,
dictationBest: doneDictation.length ? Math.max(...doneDictation.map((r) => r.score)) : -1,
dictationAvg: avg(doneDictation.map((r) => r.score)),
contextRuns: contextRows.filter((r) => r.finished === 1).length,
contextAnswered: contextAtts.length,
contextCorrect: contextAtts.filter((a) => a.correct === 1).length,
contextRate: pct(contextAtts.filter((a) => a.correct === 1).length, contextAtts.length),
contextSenseAnswered: senseAtts.length,
contextSenseRate: pct(senseAtts.filter((a) => a.correct === 1).length, senseAtts.length),
contextCollocationAnswered: colAtts.length,
contextCollocationRate: pct(colAtts.filter((a) => a.correct === 1).length, colAtts.length),
vocabEstimate: lastVocab ? `约 ${lastVocab.estimateLow}–${lastVocab.estimateHigh} 词（${lastVocab.level}）` : "",
};

// ---- 词库掌握与结构 ----
const mastered = wordRows.filter((w) => w.mastered === 1).length;
const dueToday = wordRows.filter((w) => w.mastered !== 1 && w.dueAt <= endToday).length;
const wrongBook = wordRows.filter((w) => w.wrongCount > 0 && w.mastered !== 1).length;
const avgRetrievability = wordRows.length ? Math.round(wordRows.reduce((a, w) => a + retrievability(w), 0) / wordRows.length) : -1;
const groupBy = (keyOf: (w: WordRow) => string, order: string[], multi = false) => {
const m = new Map<string, { count: number; mastered: number }>();
for (const w of wordRows) {
// 级别字段常是「小学/初中/高中」式适用范围：拆开逐级计数，不把组合串当一类
const keys = multi ? (keyOf(w) || "未标注").split("/").map((s) => s.trim()).filter(Boolean) : [keyOf(w) || "未标注"];
for (const k of keys.length ? keys : ["未标注"]) {
const v = m.get(k) ?? { count: 0, mastered: 0 };
v.count++; if (w.mastered === 1) v.mastered++;
m.set(k, v);
}
}
return [...m.entries()].map(([label, v]) => ({ label, ...v }))
.sort((a, b) => {
const ia = order.indexOf(a.label), ib = order.indexOf(b.label);
if (ia >= 0 || ib >= 0) return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
return b.count - a.count;
});
};
const structure = {
levels: groupBy((w) => w.level, ["小学", "初中", "高中", "四级", "六级", "考研", "雅思", "托福", "GRE"], true),
freq: groupBy((w) => w.freqBand, ["核心1000", "核心2000", "核心3000", "核心5000", "5000+"]),
examFreq: groupBy((w) => w.examFreq, ["高", "中", "低"]),
};

// ---- 薄弱词 / 强项词 ----
const weakWords = wordRows
.filter((w) => w.mastered !== 1 && (w.wrongCount > 0 || (w.correctCount + w.wrongCount >= 2 && retrievability(w) <= 60)))
.map((w) => ({
id: w.id, word: w.word, meaning: w.meaning, pos: w.pos, phonetic: w.phonetic,
wrongCount: w.wrongCount, correctCount: w.correctCount,
retrievability: retrievability(w), lastWrongKind: lastWrongKind.get(w.id) ?? "",
score: w.wrongCount * 10 + (100 - retrievability(w)) / 5,
}))
.sort((a, b) => b.score - a.score).slice(0, 12)
.map(({ score: _score, ...rest }) => rest);
const strongWords = wordRows
.filter((w) => w.mastered === 1 || w.streak >= 2)
.sort((a, b) => Number(b.mastered) - Number(a.mastered) || b.streak - a.streak || b.correctCount - a.correctCount)
.slice(0, 10)
.map((w) => ({ id: w.id, word: w.word, meaning: w.meaning, streak: w.streak, correctCount: w.correctCount, mastered: w.mastered === 1 }));

// ---- 五维能力与综合评分（有数据的维度才计入） ----
const sentenceScores = [...gradeScores, ...transScores];
const examScores = [...doneExams.map((e) => e.score), ...doneReadings.map((r) => r.score)];
const dimsRaw = [
{ key: "vocab", label: "词汇掌握", score: wordRows.length ? Math.round((pct(mastered, wordRows.length) + Math.max(avgRetrievability, 0)) / 2) : -1, count: wordRows.length, detail: `已掌握 ${mastered}/${wordRows.length} 词 · 平均记得概率 ${avgRetrievability < 0 ? "—" : `${avgRetrievability}%`}` },
{ key: "accuracy", label: "练习正确率", score: pct(objCorrect, objective.length), count: objective.length, detail: `客观判分 ${objective.length} 题对 ${objCorrect} 题（自评不计）` },
{ key: "sentence", label: "句子运用", score: avg(sentenceScores), count: sentenceScores.length, detail: `造句批改 ${gradeScores.length} 次 · 翻译研判 ${transScores.length} 次` },
{ key: "listening", label: "听力理解", score: (() => { const parts: { v: number; w: number }[] = []; if (sentence.listeningRate >= 0) parts.push({ v: sentence.listeningRate, w: Math.max(1, listeningQ) }); if (doneDictation.length) parts.push({ v: avg(doneDictation.map((r) => r.score)), w: doneDictation.length * 2 }); return parts.length ? Math.round(parts.reduce((s2, p2) => s2 + p2.v * p2.w, 0) / parts.reduce((s2, p2) => s2 + p2.w, 0)) : -1; })(), count: listeningQ + doneDictation.length, detail: `听力短文 ${listeningCount} 篇 · 理解题 ${listeningQ} 道 · 句子听写 ${doneDictation.length} 次` },
{ key: "context", label: "语境运用", score: pct(contextAtts.filter((a) => a.correct === 1).length, contextAtts.length), count: contextAtts.length, detail: `语境辨析 ${contextAtts.length} 题（多义 ${senseAtts.length} · 搭配 ${colAtts.length}）对 ${contextAtts.filter((a) => a.correct === 1).length} 题` },
{ key: "exam", label: "考试阅读", score: avg(examScores), count: examScores.length, detail: `试卷 ${doneExams.length} 套 · 词文阅读 ${doneReadings.length} 篇` },
];
const dimensions = dimsRaw.map((d) => ({ ...d, verdict: d.score < 0 ? "暂无数据" : d.count < 3 && d.key !== "vocab" ? "数据不足" : d.score >= 85 ? "强项" : d.score >= 65 ? "稳定" : "薄弱" }));
const scoredDims = dimensions.filter((d) => d.score >= 0 && d.verdict !== "数据不足");
const composite = scoredDims.length ? Math.round(scoredDims.reduce((a, d) => a + d.score, 0) / scoredDims.length) : -1;
const compositeBasis = scoredDims.length
? `由 ${scoredDims.map((d) => d.label).join("、")} ${scoredDims.length} 个有足够数据的维度取平均`
: "还没有足够数据，先练几题、做一次翻译研判或试卷";

// ---- 最近动态（各板块记录合并，按时间倒序） ----
const recent: { at: number; kind: string; title: string; detail: string; score: number }[] = [];
for (const r of records.slice(0, 30)) {
if (r.kind === "grade") {
const p = parseJson<GradePayload>(r.payload);
recent.push({ at: r.createdAt, kind: "造句批改", title: r.title, detail: p?.missingWords?.length ? `漏用 ${p.missingWords.join("、")}` : "目标词全部用上", score: p?.score ?? -1 });
} else if (r.kind === "translation") {
const p = parseJson<TransPayloadLite>(r.payload);
recent.push({ at: r.createdAt, kind: "翻译研判", title: r.title, detail: p?.result?.verdict ?? "待作答", score: p?.result?.score ?? -1 });
} else if (r.kind === "listening") {
recent.push({ at: r.createdAt, kind: "听力短文", title: r.title, detail: "听力理解练习", score: -1 });
}
}
for (const e of doneExams.slice(0, 10)) recent.push({ at: e.createdAt.getTime(), kind: "试卷", title: e.title || `${e.level}试卷`, detail: `${e.level} · 已交卷`, score: e.score });
for (const r of doneReadings.slice(0, 10)) recent.push({ at: r.updatedAt || r.createdAt, kind: "词文阅读", title: r.title || "词文串学", detail: `${r.level} · 读后练完成`, score: r.score });
for (const r of spellingRows.slice(0, 10)) recent.push({ at: r.createdAt, kind: "拼写挑战", title: r.title || "拼写挑战", detail: `对 ${r.correct} · 错 ${r.wrong} · 最高连对 ${r.bestCombo}`, score: r.score });
for (const r of speedRows.slice(0, 10)) recent.push({ at: r.createdAt, kind: "极速刷词", title: r.title || "极速刷词", detail: `答 ${r.answered} 题对 ${r.correct} 题`, score: r.score });
for (const c of chatRows.slice(0, 10)) recent.push({ at: c.updatedAt || c.createdAt, kind: "对话陪练", title: c.scene || "对话练习", detail: `目标词用上 ${parseArr(c.usedWords).length}/${parseArr(c.targetWords).length}`, score: -1 });
for (const r of doneDictation.slice(0, 10)) recent.push({ at: r.finishedAt || r.createdAt, kind: "句子听写", title: r.en.slice(0, 48), detail: `听对 ${r.correctWords}/${r.totalWords} 词${r.caseErrors ? ` · 大小写错 ${r.caseErrors} 处` : ""}`, score: r.score });
for (const r of contextRows.filter((x) => x.finished === 1).slice(0, 10)) recent.push({ at: r.updatedAt || r.createdAt, kind: "语境辨析", title: r.mode === "sense" ? "多义辨析" : r.mode === "collocation" ? "搭配辨析" : "语境辨析 · 混合", detail: `答 ${r.answered}/${r.total} 题对 ${r.correct} 题`, score: r.answered ? Math.round((r.correct / r.answered) * 100) : -1 });
for (const v of vocabRows.slice(0, 5)) recent.push({ at: v.createdAt, kind: "词汇量摸底", title: `${v.level}摸底`, detail: `估计约 ${v.estimateLow}–${v.estimateHigh} 词`, score: -1 });
recent.sort((a, b) => b.at - a.at);

// ---- 诊断结论与行动建议（规则研判，每条都带数字依据） ----
const insights: { level: string; title: string; detail: string; actionLabel: string; tab: string }[] = [];
const judgedSkills = skills.filter((s) => s.count >= 5);
const strongest = [...judgedSkills].sort((a, b) => b.rate - a.rate)[0];
const weakest = [...judgedSkills].sort((a, b) => a.rate - b.rate)[0];
if (strongest && strongest.rate >= 80) insights.push({ level: "strong", title: `强项：${strongest.label} ${strongest.rate}%`, detail: `${strongest.count} 题对 ${strongest.correct} 题，是目前最稳的一环，保持手感即可。`, actionLabel: "保持练习", tab: "practice" });
if (weakest && weakest.rate < 65 && weakest.key !== strongest?.key) insights.push({ level: "weak", title: `薄弱：${weakest.label} ${weakest.rate}%`, detail: `${weakest.count} 题只对 ${weakest.correct} 题。${weakest.advice}。`, actionLabel: "去补这一项", tab: weakest.key === "spelling" ? "spelling" : weakest.key === "listening" ? "dictation" : weakest.key === "context" ? "context" : weakest.key === "root" ? "roots" : weakest.key === "use" ? "sentences" : weakest.key === "exam" ? "exam" : "practice" });
const topKind = errorKinds[0];
if (topKind && topKind.count >= 3) insights.push(topKind.kind === "词义混淆" || topKind.kind === "搭配错"
? { level: "warn", title: `错因第一位：${topKind.kind}（${topKind.count} 次，占全部错题 ${topKind.share}%）`, detail: "多半是词在句中选错了意思或搭配。去语境辨析里逐句分辨，答错的词会进错题本提前复习。", actionLabel: "语境辨析", tab: "context" }
: { level: "warn", title: `错因第一位：${topKind.kind}（${topKind.count} 次，占全部错题 ${topKind.share}%）`, detail: "错题本已按错因分组，先把这一组清掉，正确率提升最快。", actionLabel: "错词专项", tab: "camp" });
if (dueToday > 0) insights.push({ level: dueToday >= 30 ? "weak" : "warn", title: `待复习积压 ${dueToday} 词`, detail: `平均记得概率 ${avgRetrievability}%${avgRetrievability >= 0 && avgRetrievability < 70 ? "，再拖下去忘得更多" : ""}。先清今日优先队列，别急着加新词。`, actionLabel: "今日优先复习", tab: "home" });
const topIssue = sentence.issueTypes[0];
if (topIssue && topIssue.count >= 2) insights.push({ level: "warn", title: `翻译最常出问题：${topIssue.type}（${topIssue.count} 处）`, detail: "翻译研判逐项解析里反复出现这一类，下次翻译先盯住它。", actionLabel: "再练一次翻译", tab: "sentences" });
if (sentence.transCount === 0 && sentence.gradeCount === 0) insights.push({ level: "info", title: "句子运用还没有数据", detail: "做一次翻译研判或造句批改，这里就能研判你的句子哪里薄弱。", actionLabel: "去造句", tab: "sentences" });
if (trendCompare.delta !== 0 && trendCompare.recentCount >= 5 && trendCompare.prevCount >= 5) insights.push({
level: trendCompare.delta > 0 ? "strong" : "warn",
title: `近 7 天正确率 ${trendCompare.recentRate}%，比前 7 天${trendCompare.delta > 0 ? "高" : "低"} ${Math.abs(trendCompare.delta)} 个百分点`,
detail: `近 7 天练了 ${trendCompare.recentCount} 题，前 7 天 ${trendCompare.prevCount} 题。${trendCompare.delta > 0 ? "状态在往上走。" : "留意是不是题变难了，或积压太多在赶进度。"}`,
actionLabel: "继续练习", tab: "practice",
});
const activeHard = hardRows.filter((h) => h.status === "active").length;
if (activeHard > 0) insights.push({ level: "warn", title: `${activeHard} 个难词攻坚中`, detail: "反复忘的词已诊断错因，按错因小练，连对达标才毕业。", actionLabel: "难词突破", tab: "hard" });
if (todayAtts.length === 0) insights.push({ level: "info", title: "今天还没有练习记录", detail: `待复习 ${dueToday} 词，先练 10 题把今天的数据点亮。`, actionLabel: "开始练习", tab: "practice" });

const diagnosisParts: string[] = [];
if (composite >= 0) diagnosisParts.push(`综合评分 ${composite} 分。`);
if (strongest && weakest && strongest.key !== weakest.key) diagnosisParts.push(`最强是${strongest.label}（${strongest.rate}%），最弱是${weakest.label}（${weakest.rate}%）。`);
else if (judgedSkills.length === 1 && strongest) diagnosisParts.push(`目前只有${strongest.label}有足够样本（${strongest.rate}%），多练几个题型判断才准。`);
else diagnosisParts.push("各题型样本还太少，练满每项 5 题后强弱判断才可靠。");
if (topKind && topKind.count >= 3) diagnosisParts.push(`错题主要错在${topKind.kind}上。`);
if (sentenceScores.length) diagnosisParts.push(`句子运用平均 ${avg(sentenceScores)} 分${topIssue ? `，最常见问题是${topIssue.type}` : ""}。`);
if (dueToday > 0) diagnosisParts.push(`先复习 ${dueToday} 个待复习词。`);

return {
generatedAt: now,
overview: {
composite, compositeBasis,
totalWords: wordRows.length, mastered, masteryRate: pct(mastered, wordRows.length),
objectiveCount: objective.length, objectiveCorrect: objCorrect, objectiveRate: pct(objCorrect, objective.length),
todayCount: todayAtts.length, todayCorrect, todayRate: pct(todayCorrect, todayAtts.length),
streakDays, dueToday, wrongBook, avgRetrievability,
},
dimensions, skills, trend, trendCompare, errorKinds, sentence, exams,
weakWords, strongWords, structure,
recent: recent.slice(0, 14),
insights: insights.slice(0, 6),
diagnosis: diagnosisParts.join(""),
};
},
}),

// ---- ：复习提醒设置（/式任务规划；站内提醒，非系统推送）----
setReminder: defineAction({
description: "设置每日复习提醒时间与开关（存服务器）。这是打开本页时才看得到的站内提醒，网页空间做不到系统推送通知。",
request: z.object({ time: z.string().regex(/^\d{2}:\d{2}$/), enabled: z.boolean() }),
response: z.object({ ok: z.boolean(), time: z.string(), enabled: z.boolean() }),
async handler(ctx, args) {
const [hh = 20, mm = 0] = args.time.split(":").map(Number);
if (hh > 23 || mm > 59) throw new Error("提醒时间不对，填 00:00 到 23:59");
const db = ctx.db<typeof schema>();
await db.batch([
db.insert(schema.settings).values({ key: "reminderTime", value: args.time })
.onConflictDoUpdate({ target: schema.settings.key, set: { value: args.time } }),
db.insert(schema.settings).values({ key: "reminderEnabled", value: args.enabled ? "1" : "0" })
.onConflictDoUpdate({ target: schema.settings.key, set: { value: args.enabled ? "1" : "0" } }),
]);
ctx.invalidateQueries();
return { ok: true, time: args.time, enabled: args.enabled };
},
}),


// ---- 学习路径地图 ----
getLearningPath: defineAction({
description: "学习路径：服务器按考试分级与词频把词库编成由易到难的单元（每单元约12词），每单元给已掌握/已练/到期/错题数、完成度与已完成/进行中/未解锁状态和词表；到期词与错词永远可练，不锁死复习。",
request: z.object({ today: z.string().max(10).default("") }),
response: z.object({
units: z.array(z.object({
index: z.number(), name: z.string(), levelLabel: z.string(), total: z.number(), mastered: z.number(),
practiced: z.number(), due: z.number(), wrong: z.number(), completion: z.number(), status: z.string(),
locked: z.boolean(), practicable: z.boolean(), wordIds: z.array(z.number()),
words: z.array(z.object({ id: z.number(), word: z.string(), meaning: z.string(), pos: z.string(), phonetic: z.string(), mastered: z.boolean(), due: z.boolean(), wrongCount: z.number(), streak: z.number() })),
})),
summary: z.object({ totalWords: z.number(), mastered: z.number(), overallPct: z.number(), currentUnit: z.number(), completedUnits: z.number(), totalUnits: z.number(), dueToday: z.number(), lastUnit: z.number() }),
criteria: z.string(),
}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.words);
const today = args.today || new Date().toISOString().slice(0, 10);
const { units, currentUnit, completedUnits } = buildLearningPath(rows, today);
const mastered = rows.filter((r) => r.mastered === 1).length;
const lastUnit = parseInt(await getSetting(ctx, "pathLastUnit", "-1"), 10);
return {
units,
summary: {
totalWords: rows.length, mastered,
overallPct: rows.length ? Math.round((mastered / rows.length) * 100) : 0,
currentUnit, completedUnits, totalUnits: units.length,
dueToday: units.reduce((s, u) => s + u.due, 0),
lastUnit: Number.isNaN(lastUnit) ? -1 : lastUnit,
},
criteria: "路径按考试分级（小学→考研）与词频（核心1000→5000+）由易到难编排，每单元约 12 词。单元完成度=已掌握/总词数；已掌握八成算已完成；前一单元已掌握过半或已练八成，下一单元解锁。到期词与错词永远可练，未解锁单元里有到期/错词也能先练，不锁死复习。",
};
},
}),

recordPathPractice: defineAction({
description: "记录最近练习的学习路径单元（存服务器，刷新后路径页与首页能回到上次位置）。",
request: z.object({ unitIndex: z.number().int().min(0).max(200) }),
response: z.object({ ok: z.boolean(), unitIndex: z.number() }),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
await db.insert(schema.settings).values({ key: "pathLastUnit", value: String(args.unitIndex) })
.onConflictDoUpdate({ target: schema.settings.key, set: { value: String(args.unitIndex) } });
ctx.invalidateQueries();
return { ok: true, unitIndex: args.unitIndex };
},
}),

// ---- 联想记忆钩子 ----
generateHooks: defineAction({
description: "为单词生成联想记忆钩子（谐音+画面场景+把释义串进去的联想句，记忆法不是词源）并缓存进词条：scope=dueWrong 只给还没钩子的到期词/错词，all 给全部没钩子的，ids 指定词；分批生成，失败清单与剩余数如实回报可重试。",
request: z.object({
scope: z.enum(["dueWrong", "all", "ids"]).default("dueWrong"),
ids: z.array(z.number().int()).max(100).default([]),
limit: z.number().int().min(1).max(12).default(6),
force: z.boolean().default(false),
today: z.string().max(10).default(""),
}),
response: z.object({
generated: z.number(), remaining: z.number(), total: z.number(), failed: z.array(z.string()),
failedIds: z.array(z.number()), missingAll: z.number(), missingDueWrong: z.number(),
hooks: z.array(z.object({ wordId: z.number(), word: z.string(), hookSound: z.string(), hookScene: z.string(), hookStory: z.string() })),
}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const all = await db.select().from(schema.words).orderBy(asc(schema.words.id));
const today = args.today || new Date().toISOString().slice(0, 10);
const endToday = new Date(`${today}T23:59:59`).getTime();
const pool = args.scope === "ids"
? all.filter((r) => args.ids.includes(r.id))
: args.scope === "all" ? all
: all.filter((r) => r.mastered !== 1 && (r.dueAt <= endToday || r.wrongCount > 0))
.sort((a, b) => b.wrongCount - a.wrongCount || a.dueAt - b.dueAt || a.id - b.id);
const todoAll = args.force ? pool : pool.filter((r) => !r.hookStory.trim());
const todo = todoAll.slice(0, args.limit);
const { done, failed } = todo.length ? await generateHooksFor(ctx, todo) : { done: [] as WordRow[], failed: [] as string[] };
if (done.length) ctx.invalidateQueries();
const doneIds = new Set(done.map((r) => r.id));
const stillMissing = all.filter((r) => !r.hookStory.trim() && !doneIds.has(r.id));
return {
generated: done.length,
remaining: todoAll.length - done.length,
total: pool.length,
failed,
failedIds: todo.filter((r) => failed.includes(r.word)).map((r) => r.id),
missingAll: stillMissing.length,
missingDueWrong: stillMissing.filter((r) => r.mastered !== 1 && (r.dueAt <= endToday || r.wrongCount > 0)).length,
hooks: done.map((r) => ({ wordId: r.id, word: r.word, hookSound: r.hookSound, hookScene: r.hookScene, hookStory: r.hookStory })),
};
},
}),

// ---- 句子听写精听 ----
startDictation: defineAction({
description: "句子听写出题：从句子库与词库例句里选句（优先含到期词/错词，可按难度选句长），只下发服务器合成音频（正常+慢速）与词数，原文/翻译/目标词答前绝不下发。",
request: z.object({
difficulty: z.enum(["auto", "easy", "normal", "hard"]).default("auto"),
accent: z.enum(["us", "uk"]).default("us"),
today: z.string().max(10).default(""),
}),
response: z.object({
runId: z.number(), audioUrl: z.string(), slowAudioUrl: z.string(), wordCount: z.number(),
difficulty: z.string(), relaxed: z.boolean(), source: z.string(),
}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.words);
if (!rows.length) throw new Error("词库还是空的，先加几个单词再听写");
const sents = await db.select().from(schema.sentences).orderBy(desc(schema.sentences.id)).limit(100);
const today = args.today || new Date().toISOString().slice(0, 10);
const endToday = new Date(`${today}T23:59:59`).getTime();
const dueIds = new Set(rows.filter((r) => r.mastered !== 1 && r.dueAt <= endToday).map((r) => r.id));
const wrongIds = new Set(rows.filter((r) => r.mastered !== 1 && r.wrongCount > 0).map((r) => r.id));
type Cand = { en: string; cn: string; source: string; sentenceId: number; wordId: number; tokens: number; score: number };
const cands: Cand[] = [];
const scoreOf = (en: string) => {
const targets = dictationTargets(en, rows);
let s = Math.random() * 2;
for (const t of targets) { if (wrongIds.has(t.id)) s += 5; else if (dueIds.has(t.id)) s += 3; if (t.mastered === 1) s -= 1; }
return s;
};
for (const s of sents) {
const en = s.en.trim(); const tokens = dictationTokens(en).length;
if (tokens >= 4 && tokens <= 28) cands.push({ en, cn: s.cn, source: "sentence", sentenceId: s.id, wordId: 0, tokens, score: scoreOf(en) + 1 });
}
for (const r of rows) {
const en = r.example.trim(); const tokens = dictationTokens(en).length;
if (tokens >= 4 && tokens <= 28 && r.exampleCn.trim()) cands.push({ en, cn: r.exampleCn, source: "example", sentenceId: 0, wordId: r.id, tokens, score: scoreOf(en) });
}
if (!cands.length) throw new Error("还没有可听写的句子，先加单词或生成几句");
const inBand = (c: Cand) => args.difficulty === "auto" ? true
: args.difficulty === "easy" ? c.tokens <= 8
: args.difficulty === "normal" ? c.tokens >= 9 && c.tokens <= 14
: c.tokens >= 15;
let pool = cands.filter(inBand);
const relaxed = pool.length === 0;
if (relaxed) pool = cands;
// 避开上一句，避免连着听同一句
const lastRuns = await db.select().from(schema.dictationRuns).orderBy(desc(schema.dictationRuns.id)).limit(1);
const lastEn = lastRuns[0]?.en ?? "";
const fresh = pool.filter((c) => c.en !== lastEn);
const pickFrom = (fresh.length ? fresh : pool).sort((a, b) => b.score - a.score);
const pick = pickFrom[Math.floor(Math.random() * Math.min(5, pickFrom.length))] as Cand;
const targets = dictationTargets(pick.en, rows);
const [run] = await db.insert(schema.dictationRuns).values({
source: pick.source, sentenceId: pick.sentenceId, wordId: pick.wordId,
en: pick.en, cn: pick.cn, difficulty: args.difficulty, accent: args.accent,
targetWordIds: JSON.stringify(targets.map((t) => t.id)),
createdAt: Date.now(),
}).returning();
if (!run) throw new Error("出题失败，请重试");
const [audioUrl, slowAudioUrl] = await Promise.all([
pronounceUrl(ctx, pick.en, args.accent, false),
pronounceUrl(ctx, pick.en, args.accent, true),
]);
return { runId: run.id, audioUrl, slowAudioUrl, wordCount: pick.tokens, difficulty: args.difficulty, relaxed, source: pick.source };
},
}),

submitDictation: defineAction({
description: "句子听写交卷判分（服务器逐词比对）：显示逐词对/错/漏/多、正确率、大小写错误单独标出并说明规则，标点不计分；答后解锁原文、中英对照与句中词库词讲解；听写错的词库词进错题本提前到期，成绩存服务器。重复交卷返回原结果不重复记账。",
request: z.object({ runId: z.number().int(), answer: z.string().max(2000), today: z.string().max(10) }),
response: z.object({
ok: z.boolean(), alreadyDone: z.boolean(), accuracy: z.number(), correctWords: z.number(), totalWords: z.number(),
caseErrors: z.number(), extraWords: z.number(), en: z.string(), cn: z.string(), answer: z.string(),
cells: z.array(dictCellOut), targets: z.array(dictTargetOut),
personalBest: z.number(), isBest: z.boolean(), wrongBankWords: z.array(z.string()),
}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const runs = await db.select().from(schema.dictationRuns).where(eq(schema.dictationRuns.id, args.runId));
const run = runs[0];
if (!run) throw new Error("这道听写不存在或已过期，重新出题吧");
const rows = await db.select().from(schema.words);
const byId = new Map(rows.map((r) => [r.id, r]));
const targetIds = ((): number[] => { try { const v = JSON.parse(run.targetWordIds) as unknown; return Array.isArray(v) ? v.map(Number).filter((x) => x > 0) : []; } catch { return []; } })();
const buildTargets = (cells: DictCell[]) => targetIds.map((id) => byId.get(id)).filter((r): r is WordRow => !!r).map((r) => {
const toks = r.word.toLowerCase().split(/\s+/).filter((t) => !/^(sb|sth)$/.test(t));
const bad = cells.some((c) => c.status !== "ok" && c.status !== "extra" && toks.some((t) =>
c.expected.toLowerCase() === t || partPattern(t) !== "" && new RegExp(`^${partPattern(t)}$`, "i").test(c.expected)));
const caseOnly = bad && cells.every((c) => c.status === "ok" || c.status === "extra" || c.status === "case"
|| !toks.some((t) => new RegExp(`^${partPattern(t)}$`, "i").test(c.expected)));
return {
wordId: r.id, word: r.word, pos: r.pos, phonetic: r.phonetic, meaning: stripPosPrefix(r.meaning),
hookStory: r.hookStory, status: !bad ? "ok" : caseOnly ? "case" : "wrong",
};
});
if (run.score >= 0) {
const detail = (() => { try { return JSON.parse(run.detail) as { cells?: DictCell[] }; } catch { return {}; } })();
const cells = detail.cells ?? [];
const allDone = (await db.select().from(schema.dictationRuns)).filter((x) => x.score >= 0);
return {
ok: true, alreadyDone: true, accuracy: run.score, correctWords: run.correctWords, totalWords: run.totalWords,
caseErrors: run.caseErrors, extraWords: run.extraWords, en: run.en, cn: run.cn, answer: run.answer,
cells, targets: buildTargets(cells),
personalBest: allDone.length ? Math.max(...allDone.map((x) => x.score)) : run.score, isBest: false,
wrongBankWords: buildTargets(cells).filter((t) => t.status !== "ok").map((t) => t.word),
};
}
const graded = gradeDictation(run.en, args.answer);
const targets = buildTargets(graded.cells);
await db.update(schema.dictationRuns).set({
answer: args.answer, score: graded.accuracy, correctWords: graded.correct, totalWords: graded.total,
caseErrors: graded.caseErrors, extraWords: graded.extras,
detail: JSON.stringify({ cells: graded.cells, targets }), finishedAt: Date.now(),
}).where(eq(schema.dictationRuns.id, run.id));
// 句中词库词记账：听错/漏听/大小写错进错题本提前到期；听对只记流水不刷连对/掌握/排期
for (const t of targets) {
const row = byId.get(t.wordId); if (!row) continue;
if (t.status === "ok") {
await db.insert(schema.attempts).values({ wordId: row.id, mode: "dictation", correct: 1, day: args.today, errorKind: "" });
} else {
await applyAttempt(ctx, row, { correct: false, mode: "dictation", today: args.today, errorKind: t.status === "case" ? "大小写错" : "听力错", grade: 0 });
}
}
const allDone = (await db.select().from(schema.dictationRuns)).filter((x) => x.score >= 0);
const personalBest = allDone.length ? Math.max(...allDone.map((x) => x.score)) : graded.accuracy;
ctx.invalidateQueries();
return {
ok: true, alreadyDone: false, accuracy: graded.accuracy, correctWords: graded.correct, totalWords: graded.total,
caseErrors: graded.caseErrors, extraWords: graded.extras, en: run.en, cn: run.cn, answer: args.answer,
cells: graded.cells, targets, personalBest,
isBest: graded.accuracy >= personalBest && allDone.length > 1,
wrongBankWords: targets.filter((t) => t.status !== "ok").map((t) => t.word),
};
},
}),

dictationHistory: defineAction({
description: "句子听写历史与个人最佳：最近成绩、平均正确率、最佳正确率，可回看每句原文与逐词判分。",
request: z.object({ limit: z.number().int().min(1).max(50).default(20) }),
response: z.object({
runs: z.array(z.object({
id: z.number(), en: z.string(), cn: z.string(), answer: z.string(), accuracy: z.number(),
correctWords: z.number(), totalWords: z.number(), caseErrors: z.number(), difficulty: z.string(),
cells: z.array(dictCellOut), createdAt: z.number(),
})),
count: z.number(), best: z.number(), avgAccuracy: z.number(),
}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const all = (await db.select().from(schema.dictationRuns).orderBy(desc(schema.dictationRuns.id)))
.filter((r) => r.score >= 0);
return {
runs: all.slice(0, args.limit).map((r) => {
const detail = (() => { try { return JSON.parse(r.detail) as { cells?: DictCell[] }; } catch { return {}; } })();
return {
id: r.id, en: r.en, cn: r.cn, answer: r.answer, accuracy: r.score,
correctWords: r.correctWords, totalWords: r.totalWords, caseErrors: r.caseErrors,
difficulty: r.difficulty, cells: detail.cells ?? [], createdAt: r.finishedAt || r.createdAt,
};
}),
count: all.length,
best: all.length ? Math.max(...all.map((r) => r.score)) : -1,
avgAccuracy: all.length ? Math.round(all.reduce((s, r) => s + r.score, 0) / all.length) : -1,
};
},
}),

// ---- 语境辨析 ----
getContextHome: defineAction({
description: "语境辨析首页数据：未答完的一局（可中断恢复，答前只下发当前题面）、个人统计（总题数/正确率、多义与搭配分开）与历史各局。",
request: z.object({}),
response: z.object({
resume: z.object({
runId: z.number(), mode: z.string(), total: z.number(), answered: z.number(), correct: z.number(),
question: ctxQOut.nullable(),
}).nullable(),
stats: ctxStatsOut,
}),
async handler(ctx) {
const db = ctx.db<typeof schema>();
const open = await db.select().from(schema.contextRuns)
.where(eq(schema.contextRuns.finished, 0)).orderBy(desc(schema.contextRuns.id)).limit(1);
const run = open[0];
let resume: { runId: number; mode: string; total: number; answered: number; correct: number; question: z.infer<typeof ctxQOut> | null } | null = null;
if (run) {
try {
const state = JSON.parse(run.state) as CtxState;
const target = state.target || state.questions.length;
if (state.idx < target) {
const q = state.questions[state.idx];
resume = { runId: run.id, mode: run.mode, total: target, answered: run.answered, correct: run.correct, question: q ? pubCtxQ(q, state.idx, target) : null };
}
} catch { resume = null; }
}
return { resume, stats: await contextStats(ctx) };
},
}),

startContext: defineAction({
description: "开始语境辨析一局（默认10题）：多义辨析看词在句中是哪个意思，搭配辨析选唯一成立的搭配，可混合或单选；优先到期词、错词、难词与多义词。先出前几题开局，其余在答题间隙分批补齐，题目逐题校验、校验不过换词重出；未答完的旧局按已答进度存档。",
request: z.object({
mode: z.enum(["mixed", "sense", "collocation"]).default("mixed"),
count: z.number().int().min(5).max(15).default(10),
}),
response: z.object({
runId: z.number(), mode: z.string(), total: z.number(), question: ctxQOut,
}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.words);
if (rows.length < 8) throw new Error("词库至少要有 8 个单词才能语境辨析，先加几个词吧");
const hardRows = await db.select().from(schema.hardWords).where(eq(schema.hardWords.status, "active"));
const hardIds = new Set(hardRows.map((h) => h.wordId));
const questions = await buildContextQuestions(ctx, rows, hardIds, args.mode, Math.min(3, args.count));
if (questions.length < 2) {
throw new Error("这一局题目没能生成合格，请再点一次开始（不合格的题目不会下发）");
}
// 旧的未答完局按已答进度定格存档，不丢已答记录
const open = await db.select().from(schema.contextRuns).where(eq(schema.contextRuns.finished, 0));
for (const old of open) {
await db.update(schema.contextRuns).set({ finished: 1, updatedAt: Date.now() }).where(eq(schema.contextRuns.id, old.id));
}
const state: CtxState = {
questions, idx: 0, results: [], target: args.count, mode: args.mode,
usedWordIds: questions.map((q) => q.wordId), failRounds: 0,
};
const [run] = await db.insert(schema.contextRuns).values({
mode: args.mode, total: args.count, state: JSON.stringify(state),
createdAt: Date.now(), updatedAt: Date.now(),
}).returning();
if (!run) throw new Error("开局失败，请重试");
const first = questions[0] as CtxQ;
return { runId: run.id, mode: args.mode, total: args.count, question: pubCtxQ(first, 0, args.count) };
},
}),

answerContext: defineAction({
description: "语境辨析答一题（判分在服务器）：答错进错题本提前到期、连对清零，答对按客观题记录；答后解锁整句中英对照、义项或搭配讲解、其他义项与联想记忆，并给出下一题或本局成绩。重复提交同一题会被拒绝，不重复记账。",
request: z.object({
runId: z.number().int(), questionIndex: z.number().int().min(0).max(30),
chosenIndex: z.number().int().min(0).max(7), today: z.string().max(10),
}),
response: z.object({
correct: z.boolean(), correctIndex: z.number(), chosenIndex: z.number(),
kind: z.string(), word: z.string(), pos: z.string(), phonetic: z.string(), meaning: z.string(),
sentence: z.string(), sentenceCn: z.string(), targetForm: z.string(), options: z.array(z.string()),
explain: z.string(),
senses: z.array(z.object({ pos: z.string(), meaning: z.string() })),
contrasts: z.array(z.object({ phrase: z.string(), meaning: z.string(), note: z.string() })),
hookSound: z.string(), hookScene: z.string(), hookStory: z.string(),
mastered: z.boolean(), nextDueDays: z.number(), streak: z.number(),
answered: z.number(), correctCount: z.number(), total: z.number(), finished: z.boolean(),
next: ctxQOut.nullable(),
summary: z.object({ total: z.number(), answered: z.number(), correct: z.number(), rate: z.number(), senseCorrect: z.number(), senseTotal: z.number(), collocationCorrect: z.number(), collocationTotal: z.number() }).nullable(),
}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const runs = await db.select().from(schema.contextRuns).where(eq(schema.contextRuns.id, args.runId));
const run = runs[0];
if (!run) throw new Error("这一局不存在，重新开一局");
if (run.finished) throw new Error("这一局已结束，重新开一局");
let state: CtxState;
try { state = JSON.parse(run.state) as CtxState; } catch { throw new Error("这一局数据损坏，重新开一局"); }
if (args.questionIndex !== state.idx) throw new Error("这一题已经答过了，看下一题吧");
const q = state.questions[state.idx];
if (!q) throw new Error("这一局已答完");
if (args.chosenIndex >= q.options.length) throw new Error("选项不对，请重新选择");
const wordRows = await db.select().from(schema.words).where(eq(schema.words.id, q.wordId));
const row = wordRows[0];
if (!row) throw new Error("单词不存在");
const correct = args.chosenIndex === q.answer;
const r = await applyAttempt(ctx, row, {
correct, mode: q.kind === "sense" ? "context-sense" : "context-collocation",
today: args.today, errorKind: q.kind === "sense" ? "词义混淆" : "搭配错", grade: correct ? 2 : 0,
});
state.results.push({ wordId: q.wordId, kind: q.kind, correct, chosen: args.chosenIndex });
state.idx += 1;
const target = state.target || state.questions.length;
const finished = state.idx >= target;
const answered = state.results.length;
const correctCount = state.results.filter((x) => x.correct).length;
await db.update(schema.contextRuns).set({
state: JSON.stringify(state), answered, correct: correctCount, wrong: answered - correctCount,
total: target, finished: finished ? 1 : 0, updatedAt: Date.now(),
}).where(eq(schema.contextRuns.id, run.id));
ctx.invalidateQueries();
const nextQ = finished ? undefined : state.questions[state.idx];
const senseRes = state.results.filter((x) => x.kind === "sense");
const colRes = state.results.filter((x) => x.kind === "collocation");
return {
correct, correctIndex: q.answer, chosenIndex: args.chosenIndex,
kind: q.kind, word: q.word, pos: q.pos, phonetic: q.phonetic, meaning: q.meaning,
sentence: q.sentence, sentenceCn: q.sentenceCn, targetForm: q.targetForm, options: q.options,
explain: q.explain, senses: q.senses, contrasts: q.contrasts,
hookSound: row.hookSound, hookScene: row.hookScene, hookStory: row.hookStory,
mastered: r.mastered, nextDueDays: r.nextDueDays, streak: r.streak,
answered, correctCount, total: target, finished,
next: nextQ ? pubCtxQ(nextQ, state.idx, target) : null,
summary: finished ? {
total: target, answered, correct: correctCount,
rate: answered ? Math.round((correctCount / answered) * 100) : 0,
senseCorrect: senseRes.filter((x) => x.correct).length, senseTotal: senseRes.length,
collocationCorrect: colRes.filter((x) => x.correct).length, collocationTotal: colRes.length,
} : null,
};
},
}),

prepareContext: defineAction({
description: "为语境辨析补下一批题目（答题间隙调用）：已出题目不够时分批生成并逐题校验，返回当前可答的题；连续两批都生成不出合格题时按已出题数收尾并如实回报实际题数。",
request: z.object({ runId: z.number().int() }),
response: z.object({
ready: z.boolean(), finished: z.boolean(), total: z.number(), generated: z.number(),
question: ctxQOut.nullable(),
}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const runs = await db.select().from(schema.contextRuns).where(eq(schema.contextRuns.id, args.runId));
const run = runs[0];
if (!run) throw new Error("这一局不存在，重新开一局");
let state: CtxState;
try { state = JSON.parse(run.state) as CtxState; } catch { throw new Error("这一局数据损坏，重新开一局"); }
const target0 = state.target || state.questions.length;
if (run.finished || state.idx >= target0) {
return { ready: false, finished: true, total: target0, generated: state.questions.length, question: null };
}
// 已出题目够答一阵子就不重复生成（防并发重复补题把题数撑过目标）
if (state.questions.length >= target0 || state.questions.length - state.idx >= 3) {
const q = state.questions[state.idx];
return { ready: !!q, finished: false, total: target0, generated: state.questions.length, question: q ? pubCtxQ(q, state.idx, target0) : null };
}
const rows = await db.select().from(schema.words);
const hardRows = await db.select().from(schema.hardWords).where(eq(schema.hardWords.status, "active"));
const hardIds = new Set(hardRows.map((h) => h.wordId));
const need = Math.min(3, target0 - state.questions.length);
const batch = await buildContextQuestions(ctx, rows, hardIds, state.mode || run.mode, need, state.questions.length, state.usedWordIds ?? []);
// 补题期间用户可能已答了几题：写回前以最新状态为准合并，
// idx/results 绝不能被补题开始时的旧状态覆盖（否则会重答已答题、重复记账）
const freshRuns = await db.select().from(schema.contextRuns).where(eq(schema.contextRuns.id, run.id));
const fresh = freshRuns[0];
if (fresh && fresh.updatedAt !== run.updatedAt) {
try {
const freshState = JSON.parse(fresh.state) as CtxState;
const mergedQuestions = [...freshState.questions];
const knownIds = new Set(mergedQuestions.map((q) => q.wordId));
for (const q of state.questions) if (!knownIds.has(q.wordId)) mergedQuestions.push(q);
state = {
...freshState,
questions: mergedQuestions,
usedWordIds: [...new Set([...(freshState.usedWordIds ?? []), ...(state.usedWordIds ?? [])])],
};
} catch { /* 用当前状态继续 */ }
}
const target = state.target || target0;
const known = new Set(state.questions.map((q) => q.wordId));
const add = batch.filter((q) => !known.has(q.wordId)).slice(0, Math.max(0, target - state.questions.length));
if (add.length) {
state.questions.push(...add);
state.usedWordIds = [...(state.usedWordIds ?? []), ...add.map((q) => q.wordId)];
state.failRounds = 0;
} else {
state.failRounds = (state.failRounds ?? 0) + 1;
}
let finished = false;
if (state.failRounds >= 2 && state.questions.length < target) {
// 确实补不出合格题：按已出题数收尾，实际题数如实回报，不硬凑假题
state.target = state.questions.length;
finished = state.idx >= state.target;
}
await db.update(schema.contextRuns).set({
state: JSON.stringify(state), total: state.target || target,
finished: finished ? 1 : 0, updatedAt: Date.now(),
}).where(eq(schema.contextRuns.id, run.id));
ctx.invalidateQueries();
const q = state.questions[state.idx];
return {
ready: !!q, finished, total: state.target || target, generated: state.questions.length,
question: q ? pubCtxQ(q, state.idx, state.target || target) : null,
};
},
}),

finishContext: defineAction({
description: "结束当前语境辨析一局（中途退出）：按已答进度存档，未答题目不记账。",
request: z.object({ runId: z.number().int() }),
response: z.object({ ok: z.boolean(), answered: z.number(), correct: z.number(), total: z.number() }),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const runs = await db.select().from(schema.contextRuns).where(eq(schema.contextRuns.id, args.runId));
const run = runs[0];
if (!run) throw new Error("这一局不存在");
if (!run.finished) {
await db.update(schema.contextRuns).set({ finished: 1, updatedAt: Date.now() }).where(eq(schema.contextRuns.id, run.id));
}
ctx.invalidateQueries();
return { ok: true, answered: run.answered, correct: run.correct, total: run.total };
},
}),

// ---- 词库数据完整性检查（只查不改，问题清单如实回报）----
auditWordBank: defineAction({
description: "检查词库数据完整性：词性/音标/例句中英/词根/分级/音节重音/词频考频缺失、重复词、专有名词大小写、释义带词性前缀、例句不含目标词，逐项计数并列出问题词；只检查不修改、不动进度。",
request: z.object({}),
response: z.object({
total: z.number(),
missing: z.array(z.object({ field: z.string(), count: z.number(), words: z.array(z.string()) })),
duplicates: z.array(z.string()),
lowercaseProper: z.array(z.string()),
meaningPosPrefix: z.array(z.string()),
exampleMissingTarget: z.array(z.string()),
hookMissing: z.number(),
}),
async handler(ctx) {
const db = ctx.db<typeof schema>();
const rows = await db.select().from(schema.words);
const miss = (field: string, pred: (r: WordRow) => boolean) => {
const ws = rows.filter(pred).map((r) => r.word);
return { field, count: ws.length, words: ws.slice(0, 30) };
};
const seen = new Map<string, number>();
for (const r of rows) seen.set(r.word.toLowerCase(), (seen.get(r.word.toLowerCase()) ?? 0) + 1);
return {
total: rows.length,
missing: [
miss("词性", (r) => !r.pos.trim()),
miss("音标", (r) => !r.phonetic.trim()),
miss("英文例句", (r) => !r.example.trim()),
miss("例句翻译", (r) => !r.exampleCn.trim()),
miss("词根拆解", (r) => !r.rootKey.trim() || parseParts(r.rootParts).length === 0),
miss("考试分级", (r) => !r.level.trim()),
miss("音节重音", (r) => parseSyllables(r).length === 0 || r.stressIndex < 0),
miss("词频", (r) => !r.freqBand.trim()),
miss("考频", (r) => !r.examFreq.trim()),
],
duplicates: [...seen.entries()].filter(([, n]) => n > 1).map(([w]) => w),
lowercaseProper: rows.filter((r) => canonicalWord(r.word, r.meaning) !== r.word).map((r) => `${r.word} → ${canonicalWord(r.word, r.meaning)}`),
meaningPosPrefix: rows.filter((r) => /^((?:modal\s+)?(?:vt|vi|adj|adv|prep|conj|pron|num|art|interj|aux|n|v)\.)\s/.test(r.meaning)).map((r) => r.word),
exampleMissingTarget: rows.filter((r) => r.example.trim() && !wordPresent(r.example, r.word)).map((r) => r.word),
hookMissing: rows.filter((r) => !r.hookStory.trim()).length,
};
},
}),

} satisfies ActionsModule;
