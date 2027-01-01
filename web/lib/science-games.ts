/**
 * 理化生 + 史地政 6 科纯确定性互动游戏题库与规则
 * 灵感借鉴 HKUDS/Game-Anything（MIT）：知识即规则，实时反馈、0 延迟、0 Token
 */

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/* ==================== 物理 · 点亮小镇（电路与欧姆定律） ==================== */
export interface CircuitLevel {
  id: string;
  title: string;
  voltage: number; // U (V)
  fuseMax: number; // 熔断电流上限 (A)
  targetMin: number; // 最小安全点亮电流 (A)
  targetMax: number; // 最大安全工作电流 (A)
  r1: number; // 灯泡1 电阻 (Ω)
  r2: number; // 灯泡2 电阻 (Ω)
  hint: string;
  explain: string;
}

export const CIRCUIT_LEVELS: CircuitLevel[] = [
  {
    id: "c1",
    title: "街角书店（晚间照明）",
    voltage: 12,
    fuseMax: 3.5,
    targetMin: 1.4,
    targetMax: 2.5,
    r1: 6,
    r2: 6,
    hint: "两盏 6Ω 灯泡并联时总电阻变小为 3Ω（电流 4A 会烧保险丝！），试试串联！",
    explain: "串联总电阻 R = R₁ + R₂ = 12Ω，电流 I = 12V ÷ 12Ω = 1.0A（太暗）或单盏 6Ω 刚好 I = 2.0A 安全明亮！",
  },
  {
    id: "c2",
    title: "奶茶店（双倍亮灯）",
    voltage: 12,
    fuseMax: 5.0,
    targetMin: 3.5,
    targetMax: 4.5,
    r1: 6,
    r2: 6,
    hint: "单盏 6Ω 只有 2A，两盏 6Ω 并联总电阻为 3Ω，I = 12 ÷ 3 = 4A！",
    explain: "并联电路总电阻 1/R = 1/6 + 1/6 → R = 3Ω，电流 4A，刚好在 3.5~4.5A 黄金区间且不超保险丝 5A。",
  },
  {
    id: "c3",
    title: "面包房（省电护丝）",
    voltage: 24,
    fuseMax: 3.0,
    targetMin: 1.2,
    targetMax: 2.2,
    r1: 6,
    r2: 6,
    hint: "电压高达 24V，必须串联增大总电阻（12Ω），才能把电流压到 2A！",
    explain: "串联分压增阻：R = 6 + 6 = 12Ω，I = 24V ÷ 12Ω = 2.0A，稳稳保护 3A 保险丝！",
  },
  {
    id: "c4",
    title: "夜市灯笼摊（高功率）",
    voltage: 18,
    fuseMax: 6.5,
    targetMin: 4.0,
    targetMax: 5.5,
    r1: 6,
    r2: 12,
    hint: "6Ω 与 12Ω 并联：总电阻 R = (6×12)/(6+12) = 4Ω，I = 18÷4 = 4.5A！",
    explain: "并联公式 R = R₁R₂ / (R₁+R₂) = 4Ω，电流 I = 18V ÷ 4Ω = 4.5A，安全点亮整条夜市！",
  },
];

export type CircuitMode = "single1" | "series" | "parallel";

export function calcCircuit(level: CircuitLevel, mode: CircuitMode): { resistance: number; current: number } {
  let r = level.r1;
  if (mode === "series") r = level.r1 + level.r2;
  else if (mode === "parallel") r = (level.r1 * level.r2) / (level.r1 + level.r2);
  const current = Math.round((level.voltage / r) * 100) / 100;
  return { resistance: Math.round(r * 100) / 100, current };
}

/* ==================== 化学 · 一个原子都不浪费（方程式配平） ==================== */
export interface ChemEquation {
  id: string;
  title: string;
  left: { formula: string; atoms: Record<string, number> }[];
  right: { formula: string; atoms: Record<string, number> }[];
  answerLeft: number[];
  answerRight: number[];
  hint: string;
  explain: string;
}

export const CHEM_EQUATIONS: ChemEquation[] = [
  {
    id: "ch1",
    title: "氢气燃烧合成水",
    left: [
      { formula: "H₂", atoms: { H: 2 } },
      { formula: "O₂", atoms: { O: 2 } },
    ],
    right: [{ formula: "H₂O", atoms: { H: 2, O: 1 } }],
    answerLeft: [2, 1],
    answerRight: [2],
    hint: "先看氧原子 O：左边 2 个，所以右边 H₂O 系数至少是 2。",
    explain: "2H₂ + O₂ = 2H₂O（点燃）：反应前后 H 都是 4 个，O 都是 2 个。",
  },
  {
    id: "ch2",
    title: "铁丝在氧气中燃烧",
    left: [
      { formula: "Fe", atoms: { Fe: 1 } },
      { formula: "O₂", atoms: { O: 2 } },
    ],
    right: [{ formula: "Fe₃O₄", atoms: { Fe: 3, O: 4 } }],
    answerLeft: [3, 2],
    answerRight: [1],
    hint: "右边 Fe₃O₄ 有 3 个 Fe 和 4 个 O，所以左边 Fe 取 3、O₂ 取 2。",
    explain: "3Fe + 2O₂ = Fe₃O₄（点燃）：火星四射生成黑色固体。",
  },
  {
    id: "ch3",
    title: "过氧化氢制氧气",
    left: [{ formula: "H₂O₂", atoms: { H: 2, O: 2 } }],
    right: [
      { formula: "H₂O", atoms: { H: 2, O: 1 } },
      { formula: "O₂", atoms: { O: 2 } },
    ],
    answerLeft: [2],
    answerRight: [2, 1],
    hint: "右边的 O₂ 是偶数，把 H₂O 也配成 2 试试！",
    explain: "2H₂O₂ = 2H₂O + O₂↑（MnO₂ 催化）：前后各 4 个 H、4 个 O。",
  },
  {
    id: "ch4",
    title: "甲烷（天然气）燃烧",
    left: [
      { formula: "CH₄", atoms: { C: 1, H: 4 } },
      { formula: "O₂", atoms: { O: 2 } },
    ],
    right: [
      { formula: "CO₂", atoms: { C: 1, O: 2 } },
      { formula: "H₂O", atoms: { H: 2, O: 1 } },
    ],
    answerLeft: [1, 2],
    answerRight: [1, 2],
    hint: "左边有 4 个 H，先把右边 H₂O 配成 2，再数 O 的总数！",
    explain: "CH₄ + 2O₂ = CO₂ + 2H₂O（点燃）：前后 C=1、H=4、O=4。",
  },
];

/* ==================== 生物 · 开什么花（孟德尔遗传杂交） ==================== */
export type Genotype = "AA" | "Aa" | "aa";

export interface GeneOrder {
  id: string;
  title: string;
  dominantTrait: string;
  recessiveTrait: string;
  targetDominantPct: number; // e.g. 100, 75, 50, 0
  hint: string;
  explain: string;
}

export const GENE_ORDERS: GeneOrder[] = [
  {
    id: "g1",
    title: "花店订单：全部开紫花（100%）",
    dominantTrait: "紫花 (A_)",
    recessiveTrait: "白花 (aa)",
    targetDominantPct: 100,
    hint: "只要至少有一株亲本是纯合显性 AA，后代就 100% 带有显性基因 A！",
    explain: "AA × 任意基因型（AA / Aa / aa），后代每个个体都至少拿到一个 A，全部表现紫花。",
  },
  {
    id: "g2",
    title: "实验订单：紫花 : 白花 = 3 : 1（75%）",
    dominantTrait: "紫花 (A_)",
    recessiveTrait: "白花 (aa)",
    targetDominantPct: 75,
    hint: "这是孟德尔最经典的「杂合自交」比例！",
    explain: "Aa × Aa → 1 AA : 2 Aa : 1 aa，显性（紫花）占 3/4 = 75%，隐性（白花）占 1/4 = 25%。",
  },
  {
    id: "g3",
    title: "育种订单：紫花 : 白花 = 1 : 1（50%）",
    dominantTrait: "紫花 (A_)",
    recessiveTrait: "白花 (aa)",
    targetDominantPct: 50,
    hint: "经典「测交」组合：杂合子 × 纯合隐性。",
    explain: "Aa × aa → 50% Aa（紫花）: 50% aa（白花），常用来检测亲本是不是纯合子。",
  },
  {
    id: "g4",
    title: "稀有订单：全部开白花（0% 紫花）",
    dominantTrait: "紫花 (A_)",
    recessiveTrait: "白花 (aa)",
    targetDominantPct: 0,
    hint: "隐性性状想 100% 稳定遗传，两株亲本都不能带 A！",
    explain: "aa × aa → 100% aa（白花），后代不发生性状分离。",
  },
];

export function calcPunnett(p1: Genotype, p2: Genotype): {
  grid: string[];
  dominantPct: number;
} {
  const g1 = p1.split("");
  const g2 = p2.split("");
  const grid: string[] = [];
  let dom = 0;
  for (const a of g1) {
    for (const b of g2) {
      const sorted = [a, b].sort().join(""); // "AA", "Aa", "aa"
      grid.push(sorted);
      if (sorted.includes("A")) dom += 1;
    }
  }
  return { grid, dominantPct: Math.round((dom / 4) * 100) };
}

/* ==================== 历史 · 时空秩序官（事件排序） ==================== */
export interface HistoryRound {
  id: string;
  era: string;
  events: { label: string; year: string }[]; // ordered earliest -> latest
  summary: string;
}

export const HISTORY_ROUNDS: HistoryRound[] = [
  {
    id: "h1",
    era: "秦汉统一与开拓",
    events: [
      { label: "秦始皇统一六国", year: "前221年" },
      { label: "陈胜吴广起义", year: "前209年" },
      { label: "张骞第一次出使西域", year: "前138年" },
      { label: "蔡伦改进造纸术", year: "105年" },
    ],
    summary: "秦朝统一开启中央集权，汉武帝派张骞通西域开辟丝绸之路，东汉蔡伦改进造纸术推动世界文明。",
  },
  {
    id: "h2",
    era: "隋唐气象与开放",
    events: [
      { label: "隋朝开凿大运河", year: "605年" },
      { label: "唐太宗贞观之治", year: "627年" },
      { label: "玄奘西行天竺取经", year: "627-645年" },
      { label: "鉴真东渡日本", year: "754年" },
    ],
    summary: "隋朝奠定运河与科举基础，唐朝前期政治清明、对外交流空前繁荣。",
  },
  {
    id: "h3",
    era: "中国近代救亡探索",
    events: [
      { label: "虎门销烟", year: "1839年" },
      { label: "戊戌变法", year: "1898年" },
      { label: "辛亥革命爆发", year: "1911年" },
      { label: "五四运动", year: "1919年" },
    ],
    summary: "近代中国经历了从反侵略、制度改良、推翻帝制到思想觉醒与新民主主义开端的历程。",
  },
];

export function generateShuffledHistory(round: HistoryRound) {
  return shuffle(round.events.map((e, i) => ({ ...e, order: i })));
}

/* ==================== 地理 · 气候侦探 ==================== */
export interface ClimateClue {
  id: string;
  clues: string[];
  answer: string;
  options: string[];
  explain: string;
}

export const CLIMATE_ROUNDS: ClimateClue[] = [
  {
    id: "geo1",
    clues: ["夏季炎热干燥", "冬季温和多雨（雨热不同期）", "盛产油橄榄、葡萄与柑橘"],
    answer: "地中海气候",
    options: ["地中海气候", "温带海洋性气候", "热带季风气候", "温带大陆性气候"],
    explain: "地中海气候分布在南北纬 30°–40° 大陆西岸，最典型标志就是「雨热不同期」。",
  },
  {
    id: "geo2",
    clues: ["全年温和湿润，冬无严寒夏无酷暑", "常年盛行西风", "伦敦、巴黎所在气候带"],
    answer: "温带海洋性气候",
    options: ["温带海洋性气候", "地中海气候", "亚热带季风气候", "热带雨林气候"],
    explain: "受西风带和海洋调节影响，温带海洋性气候全年降水均匀，非常适合发展乳畜业。",
  },
  {
    id: "geo3",
    clues: ["夏季高温多雨、冬季寒冷干燥", "四季分明、雨热同期", "北京、华北平原典型气候"],
    answer: "温带季风气候",
    options: ["温带季风气候", "亚热带季风气候", "温带大陆性气候", "高原山地气候"],
    explain: "最冷月均温低于 0℃ 且雨热同期，是中国北方最主要的季风气候。",
  },
  {
    id: "geo4",
    clues: ["全年高温多雨，无明显四季", "植被茂密形成多层森林", "亚马孙平原、刚果盆地"],
    answer: "热带雨林气候",
    options: ["热带雨林气候", "热带草原气候", "热带季风气候", "热带沙漠气候"],
    explain: "受赤道低气压带常年控制，气流上升易成对流雨，几乎每天午后雷阵雨。",
  },
];

/* ==================== 政治/道法 · 法治辩论庭 ==================== */
export interface LawCase {
  id: string;
  title: string;
  scenario: string;
  options: { label: string; correct: boolean }[];
  explain: string;
}

export const LAW_CASES: LawCase[] = [
  {
    id: "law1",
    title: "案件一：网购到“三无”零食",
    scenario: "小宇在网上买了一箱薯片，收到发现没有生产日期、保质期，商家拒绝退货。最合理合法的做法是？",
    options: [
      { label: "保留订单和实物证据，联系平台客服或拨打 12315 维权", correct: true },
      { label: "自认倒霉，直接把薯片扔掉算了", correct: false },
      { label: "在评论区辱骂商家家人并曝光商家家庭住址", correct: false },
      { label: "找朋友恶意刷差评敲诈商家十倍赔偿", correct: false },
    ],
    explain: "依法维权要「留证 + 走正规渠道」（协商、平台介入、12315 投诉）；曝光他人隐私或恶意敲诈本身反而违法。",
  },
  {
    id: "law2",
    title: "案件二：同学偷拍并制作恶搞表情包",
    scenario: "某同学未经同意拍下小美的丑照，做成表情包发到全班群里起外号嘲笑。这侵犯了小美的什么权利？",
    options: [
      { label: "肖像权与名誉权（人格尊严权）", correct: true },
      { label: "受教育权", correct: false },
      { label: "劳动权", correct: false },
      { label: "财产权", correct: false },
    ],
    explain: "未经同意使用他人肖像丑化、贬损形象，侵害了肖像权和名誉权；我们要尊重他人人格尊严，拒绝网络欺凌。",
  },
  {
    id: "law3",
    title: "案件三：未满 12 周岁能骑自行车上马路吗？",
    scenario: "10 岁的小明想周末自己骑共享单车去离家 3 公里的公园。根据《道路交通安全法实施条例》，正确判断是？",
    options: [
      { label: "不可以！驾驶自行车必须年满 12 周岁", correct: true },
      { label: "可以，只要戴好头盔就行", correct: false },
      { label: "可以，周末车少没关系", correct: false },
      { label: "只要家长在微信上同意就可以", correct: false },
    ],
    explain: "法规明确规定：驾驶自行车必须年满 12 周岁，驾驶电动自行车必须年满 16 周岁。",
  },
  {
    id: "law4",
    title: "案件四：宪法与普通法律的关系",
    scenario: "在学校「宪法晨读」辩论赛上，哪位同学的说法最准确？",
    options: [
      { label: "宪法是国家的根本法，具有最高的法律效力", correct: true },
      { label: "宪法只管国家机关，和普通公民生活没关系", correct: false },
      { label: "普通法律和宪法冲突时，按最新发布的算", correct: false },
      { label: "宪法的修改程序比普通法律更简单", correct: false },
    ],
    explain: "宪法是国家的根本法，是一切法律的立法基础和依据，其他法律不得与宪法相抵触。",
  },
];
