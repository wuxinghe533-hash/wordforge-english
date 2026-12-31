import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const words = sqliteTable("words", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  word: text("word").notNull(),
  meaning: text("meaning").notNull().default(""),
  phonetic: text("phonetic").notNull().default(""),
  pos: text("pos").notNull().default(""),
  example: text("example").notNull().default(""),
  exampleCn: text("example_cn").notNull().default(""),
  synonyms: text("synonyms").notNull().default("[]"),
  root: text("root").notNull().default(""),
  correctCount: integer("correct_count").notNull().default(0),
  wrongCount: integer("wrong_count").notNull().default(0),
  streak: integer("streak").notNull().default(0),
  mastered: integer("mastered").notNull().default(0),
  lastResult: text("last_result").notNull().default(""),
  familiarity: integer("familiarity").notNull().default(0),
  intervalDays: integer("interval_days").notNull().default(0),
  ease: integer("ease").notNull().default(250),
  dueAt: integer("due_at").notNull().default(0),
  collocations: text("collocations").notNull().default("[]"),
  derivatives: text("derivatives").notNull().default("[]"),
  level: text("level").notNull().default(""),
  imageBlobKey: text("image_blob_key").notNull().default(""),
  // 词根高效记忆：服务器拆解的前缀/词根/后缀与联想记忆
  rootKey: text("root_key").notNull().default(""), // 归一化词根键，如 port / day / sept，同根词靠它串成家族
  rootMeaning: text("root_meaning").notNull().default(""),
  rootParts: text("root_parts").notNull().default("[]"), // JSON [{text,type,meaning}]，拼接须还原单词
  rootMnemonic: text("root_mnemonic").notNull().default(""), // 联想记忆法
  rootOrigin: text("root_origin").notNull().default(""), // 词源一句话
  rootFamily: text("root_family").notNull().default("[]"), // JSON [{word,meaning}] 同根词建议（词库外）
  // 音节·重音拆分与发音要点 + 词频/考频标注（服务器估计，非官方数据）
  syllables: text("syllables").notNull().default("[]"), // JSON [{text,phonetic}]，拼起来须还原单词
  stressIndex: integer("stress_index").notNull().default(-1), // 主重音音节下标，-1=未分析
  pronTips: text("pron_tips").notNull().default(""), // 中文发音要点（口型/舌位/易错音）
  freqBand: text("freq_band").notNull().default(""), // 核心1000/2000/3000/5000/5000+（服务器估计）
  examFreq: text("exam_freq").notNull().default(""), // 高/中/低（服务器估计，非真题统计）
  examLevels: text("exam_levels").notNull().default(""), // 适用考试级别，如 初中/高中/四级
  // 联想记忆钩子：谐音 + 画面场景 + 把释义串进去的联想句（记忆法，不是词源）
  hookSound: text("hook_sound").notNull().default(""),
  hookScene: text("hook_scene").notNull().default(""),
  hookStory: text("hook_story").notNull().default(""),
  stability: integer("stability").notNull().default(0),
  difficulty: integer("difficulty").notNull().default(0),
  lastReviewAt: integer("last_review_at").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const attempts = sqliteTable("attempts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  wordId: integer("word_id").notNull(),
  mode: text("mode").notNull().default("scramble"),
  correct: integer("correct").notNull().default(0),
  errorKind: text("error_kind").notNull().default(""), // 拼写/词义/听力/造句/大小写/其他（错词训练营分组）
  day: text("day").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull().default(""),
});

export const exams = sqliteTable("exams", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  level: text("level").notNull().default(""),
  title: text("title").notNull().default(""),
  paper: text("paper").notNull().default("{}"),
  result: text("result").notNull().default(""),
  draft: text("draft").notNull().default(""), // 中途作答草稿 JSON {answers,timeLeft}，刷新/重开恢复
  score: integer("score").notNull().default(-1),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 词根掌握进度：每个词根一条，词根练习答对/答错更新，连对3次掌握；
// 答错时同根家族词提前到期复习（遗忘复习联动）。
export const rootProgress = sqliteTable("root_progress", {
  rootKey: text("root_key").primaryKey(),
  rootMeaning: text("root_meaning").notNull().default(""),
  correctCount: integer("correct_count").notNull().default(0),
  wrongCount: integer("wrong_count").notNull().default(0),
  streak: integer("streak").notNull().default(0),
  mastered: integer("mastered").notNull().default(0),
  dueAt: integer("due_at").notNull().default(0),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const sentences = sqliteTable("sentences", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  en: text("en").notNull(),
  cn: text("cn").notNull().default(""),
  usedWords: text("used_words").notNull().default("[]"),
  favorite: integer("favorite").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 记忆调度字段（stability=稳定性天数×10，difficulty=难度×10(10-100)，
// lastReviewAt=上次复习时刻ms；0 表示尚未迁移，服务器按旧间隔/连对/对错数平滑初始化）

// 高频词书（服务器整理，非官方词表）：每级一份词表 JSON [word,...]
export const wordbooks = sqliteTable("wordbooks", {
  level: text("level").primaryKey(),
  words: text("words").notNull().default("[]"),
  updatedAt: integer("updated_at").notNull().default(0),
});
export const vocabTests = sqliteTable("vocab_tests", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  level: text("level").notNull().default(""),
  correctCount: integer("correct_count").notNull().default(0),
  totalCount: integer("total_count").notNull().default(0),
  estimateLow: integer("estimate_low").notNull().default(0),
  estimateHigh: integer("estimate_high").notNull().default(0),
  knownWords: text("known_words").notNull().default("[]"),
  createdAt: integer("created_at").notNull().default(0),
});
export const articles = sqliteTable("articles", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull().default(""),
  body: text("body").notNull().default(""),
  words: text("words").notNull().default("[]"),
  createdAt: integer("created_at").notNull().default(0),
});
export const conversations = sqliteTable("conversations", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  scene: text("scene").notNull().default(""),
  difficulty: text("difficulty").notNull().default(""),
  targetWords: text("target_words").notNull().default("[]"),
  usedWords: text("used_words").notNull().default("[]"),
  messages: text("messages").notNull().default("[]"),
  summary: text("summary").notNull().default(""),
  ended: integer("ended").notNull().default(0),
  createdAt: integer("created_at").notNull().default(0),
  updatedAt: integer("updated_at").notNull().default(0),
});
export const examExamples = sqliteTable("exam_examples", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  wordId: integer("word_id").notNull().default(0),
  word: text("word").notNull().default(""),
  level: text("level").notNull().default(""),
  en: text("en").notNull().default(""),
  cn: text("cn").notNull().default(""),
  note: text("note").notNull().default(""),
  createdAt: integer("created_at").notNull().default(0),
});

// 词文串学阅读短文（AI生成，目标词服务器逐词校验，读后理解+挖空判分存档）
export const readings = sqliteTable("readings", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull().default(""),
  level: text("level").notNull().default(""),
  theme: text("theme").notNull().default(""),
  passage: text("passage").notNull().default(""),
  passageCn: text("passage_cn").notNull().default(""),
  targetWords: text("target_words").notNull().default("[]"), // JSON [{id,word,meaning,pos,phonetic}]
  missingWords: text("missing_words").notNull().default("[]"), // 服务器校验没出现在文中的目标词
  questions: text("questions").notNull().default("[]"), // JSON [{q,options,answer,explain}]
  cloze: text("cloze").notNull().default("[]"), // JSON [{wordId,word,sentence,options,answer,explain}]
  result: text("result").notNull().default(""), // 交卷结果 JSON，空=未交
  score: integer("score").notNull().default(-1),
  createdAt: integer("created_at").notNull().default(0),
  updatedAt: integer("updated_at").notNull().default(0),
});
// 拼写挑战纪录（只跟自己的纪录比）：每局一行，state 存进行中队列/得分，finish 后定格
export const spellingRuns = sqliteTable("spelling_runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  mode: text("mode").notNull().default("listen"), // listen 听音拼写 / meaning 看义拼写
  seconds: integer("seconds").notNull().default(90),
  total: integer("total").notNull().default(0),
  correct: integer("correct").notNull().default(0),
  wrong: integer("wrong").notNull().default(0),
  score: integer("score").notNull().default(0),
  bestCombo: integer("best_combo").notNull().default(0),
  title: text("title").notNull().default(""),
  state: text("state").notNull().default("{}"), // JSON 进行中状态 {queue,passed,attempted,combo,results}
  finished: integer("finished").notNull().default(0),
  createdAt: integer("created_at").notNull().default(0),
  updatedAt: integer("updated_at").notNull().default(0),
});
// 难词定向突破（反复忘的词先诊断错因、
// 给易混淆对比词与辨析要点，再针对错因小练；连对达标且题型够多才毕业移出清单）
export const hardWords = sqliteTable("hard_words", {
  wordId: integer("word_id").primaryKey(),
  cause: text("cause").notNull().default(""), // 形近混淆/义近混淆/拼写易错/重音发音/搭配介词/词义记不住/其他
  confuseWord: text("confuse_word").notNull().default(""), // 易混淆对比词（词库内优先）
  confuseMeaning: text("confuse_meaning").notNull().default(""),
  confusePos: text("confuse_pos").notNull().default(""),
  confuseWordId: integer("confuse_word_id").notNull().default(0), // >0=在词库内，0=不在词库（界面明示）
  note: text("note").notNull().default(""), // 一句话辨析要点
  tip: text("tip").notNull().default(""), // 针对错因的记忆窍门
  streak: integer("streak").notNull().default(0), // 定向小练当前连对
  kindsDone: text("kinds_done").notNull().default("[]"), // 本轮连对里已通过的题型 JSON，毕业要题型够多防刷单一题型
  correctTotal: integer("correct_total").notNull().default(0),
  wrongTotal: integer("wrong_total").notNull().default(0),
  status: text("status").notNull().default("active"), // active 攻坚中 / graduated 已毕业
  manual: integer("manual").notNull().default(0), // 1=用户从预备难词手动加入
  graduatedAt: integer("graduated_at").notNull().default(0),
  diagnosedAt: integer("diagnosed_at").notNull().default(0),
  createdAt: integer("created_at").notNull().default(0),
  updatedAt: integer("updated_at").notNull().default(0),
});
// 极速刷词纪录（限时看词选义/听音选词，
// 服务器出题判分，个人最佳只跟自己比；答对只轻量记录不刷连对/掌握，答错进错题本。
export const speedRuns = sqliteTable("speed_runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  mode: text("mode").notNull().default("mixed"), // word 看词选义 / listen 听音选词 / mixed 混合
  seconds: integer("seconds").notNull().default(60),
  answered: integer("answered").notNull().default(0),
  correct: integer("correct").notNull().default(0),
  wrong: integer("wrong").notNull().default(0),
  score: integer("score").notNull().default(0),
  bestCombo: integer("best_combo").notNull().default(0),
  title: text("title").notNull().default(""),
  state: text("state").notNull().default("{}"), // JSON {queue,idx,current,combo,score,correct,wrong,accent,deadline}
  finished: integer("finished").notNull().default(0),
  createdAt: integer("created_at").notNull().default(0),
  updatedAt: integer("updated_at").notNull().default(0),
});

// 听力短文 / AI批改结果存档（可回看）：kind=listening|grade，payload JSON
export const studyRecords = sqliteTable("study_records", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  kind: text("kind").notNull().default(""),
  title: text("title").notNull().default(""),
  payload: text("payload").notNull().default("{}"),
  createdAt: integer("created_at").notNull().default(0),
  updatedAt: integer("updated_at").notNull().default(0),
});

// 句子听写记录：出题时原文只存服务器不下发，交卷后逐词判分结果存 detail，可回看历史与个人最佳
export const dictationRuns = sqliteTable("dictation_runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  source: text("source").notNull().default("example"), // sentence 句子库 / example 词库例句
  sentenceId: integer("sentence_id").notNull().default(0),
  wordId: integer("word_id").notNull().default(0), // 例句所属词（句子库为 0）
  en: text("en").notNull().default(""),
  cn: text("cn").notNull().default(""),
  difficulty: text("difficulty").notNull().default("auto"),
  accent: text("accent").notNull().default("us"),
  answer: text("answer").notNull().default(""),
  score: integer("score").notNull().default(-1), // 逐词正确率 %，-1=未交卷
  correctWords: integer("correct_words").notNull().default(0),
  totalWords: integer("total_words").notNull().default(0),
  caseErrors: integer("case_errors").notNull().default(0),
  extraWords: integer("extra_words").notNull().default(0),
  detail: text("detail").notNull().default("{}"), // JSON {cells,targets}
  targetWordIds: text("target_word_ids").notNull().default("[]"),
  createdAt: integer("created_at").notNull().default(0),
  finishedAt: integer("finished_at").notNull().default(0),
});

// 语境辨析一局：多义辨析/搭配辨析混合或单选，题目全文（含答案与讲解）
// 只存服务器 state，答前只下发题面；可中断恢复，历史与个人统计按局存档。
export const contextRuns = sqliteTable("context_runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  mode: text("mode").notNull().default("mixed"), // mixed 混合 / sense 多义辨析 / collocation 搭配辨析
  total: integer("total").notNull().default(0),
  answered: integer("answered").notNull().default(0),
  correct: integer("correct").notNull().default(0),
  wrong: integer("wrong").notNull().default(0),
  state: text("state").notNull().default("{}"), // JSON {questions,idx,results}
  finished: integer("finished").notNull().default(0),
  createdAt: integer("created_at").notNull().default(0),
  updatedAt: integer("updated_at").notNull().default(0),
});

// 每日三词（高考常见简单词）：按日期生成，背下了记入正式词库 words，
// 没背下 status=pending 一直留着累积；word 唯一，与正式词库生成时去重。
export const dailyPicks = sqliteTable("daily_picks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  day: text("day").notNull().default(""), // 生成日期 YYYY-MM-DD（Asia/Shanghai）
  word: text("word").notNull(),
  meaning: text("meaning").notNull().default(""),
  phonetic: text("phonetic").notNull().default(""),
  pos: text("pos").notNull().default(""),
  example: text("example").notNull().default(""),
  exampleCn: text("example_cn").notNull().default(""),
  status: text("status").notNull().default("pending"), // pending 待背 / memorized 已背下入词库
  wordId: integer("word_id").notNull().default(0),
  createdAt: integer("created_at").notNull().default(0),
  memorizedAt: integer("memorized_at").notNull().default(0),
});
