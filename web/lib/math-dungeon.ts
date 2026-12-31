/**
 * 《奇幻算术塔》纯确定性游戏引擎
 * - 100% 本地数学规则与安全表达式求值（0 延迟、0 Token、绝不算错题）
 * - 每个关卡由真实可解表达式反向生成护盾值，保证 100% 有解
 * - 自动按小学 1–6 年级动态调节数字范围、运算符与护盾层数
 */

export type Operator = "+" | "-" | "×" | "÷";

export interface RuneCard {
  id: string;
  value: number;
  used: boolean;
}

export interface MonsterSpec {
  id: string;
  floor: number;
  name: string;
  emoji: string;
  title: string;
  isBoss: boolean;
  shields: number[];
  maxShields: number;
  taunt: string;
  defeatLine: string;
  tip: {
    front: string;
    back: string;
  };
}

export interface DungeonChallenge {
  target: number;
  cards: RuneCard[];
  allowedOps: Operator[];
  solutionExpr: string;
  hintFirstStep: string;
}

const FLOOR_1_MONSTERS = [
  {
    name: "史莱姆小兵",
    emoji: "🟢",
    title: "第一层 · 门厅守卫",
    taunt: "咕叽！想上塔先破我的护盾！",
    defeatLine: "呜哇，被你的算式击穿啦！",
    tip: {
      front: "破盾巧算：先找大数凑接近",
      back: "拼目标数字时，可以先看最大的两张牌，试试相加或相乘凑到目标附近，再用剩下的小数微调。",
    },
  },
  {
    name: "蘑菇小盾卫",
    emoji: "🍄",
    title: "第一层 · 苔藓守卫",
    taunt: "嘿嘿，我的护盾数字可不简单！",
    defeatLine: "好厉害的小骑士，路给你让开！",
    tip: {
      front: "破盾巧算：凑十法与好朋友数",
      back: "1+9、2+8、3+7、4+6、5+5 是「好朋友数」，先凑出整十再加减，又快又不容易出错。",
    },
  },
];

const FLOOR_2_MONSTERS = [
  {
    name: "猫头鹰算师",
    emoji: "🦉",
    title: "第二层 · 机关守门人",
    taunt: "咕咕～用上乘除或小括号，才能打开密门！",
    defeatLine: "妙啊！你的数感比我想象的还棒！",
    tip: {
      front: "运算优先级：括号是魔法加速器",
      back: "有括号时先算括号里面的！比如 (2+3)×4=20，而 2+3×4=14，巧用括号能瞬间凑出大数字。",
    },
  },
  {
    name: "发条石像鬼",
    emoji: "🗿",
    title: "第二层 · 回廊守卫",
    taunt: "咔嗒咔嗒，护盾值必须严丝合缝！",
    defeatLine: "齿轮卡住了……你通过啦！",
    tip: {
      front: "逆向思考：从目标倒推最后一步",
      back: "如果目标数很大（如 24、36），先想想「几 × 几 = 目标」，再把手牌凑出这两个因数。",
    },
  },
];

const FLOOR_3_BOSSES = [
  {
    name: "数字炎龙",
    emoji: "🐉",
    title: "塔顶 · 双盾小 Boss",
    taunt: "吼！本龙有两层魔法护盾，敢来挑战吗？",
    defeatLine: "嗷呜……你才是算术塔真正的小骑士！",
    tip: {
      front: "双步拆解：先凑核心再微调",
      back: "面对高护盾时，不用盯着所有牌一起算：先选 2~3 张凑出接近目标的「核心数」，剩下 1 张负责 + / - 补差。",
    },
  },
  {
    name: "星辰魔导士",
    emoji: "🧙",
    title: "塔顶 · 双盾大魔王",
    taunt: "两重星阵已开启，看你的算术魔法了！",
    defeatLine: "星阵竟被你破开了，收下这份秘籍吧！",
    tip: {
      front: "因数分解：把大目标拆小",
      back: "看见 18、24、30、36 这样的目标，优先拆成 3×6、4×6、5×6 或 6×6，解题速度直接翻倍。",
    },
  },
];

function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function pickOne<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function getAllowedOpsForGrade(grade: number): Operator[] {
  if (grade <= 1) return ["+", "-"];
  if (grade <= 3) return ["+", "-", "×"];
  return ["+", "-", "×", "÷"];
}

export function getGradeLabel(grade: number): string {
  const map: Record<number, string> = {
    1: "一年级 · 凑数启蒙",
    2: "二年级 · 乘法初探",
    3: "三年级 · 混合破盾",
    4: "四年级 · 括号巧算",
    5: "五年级 · 四则进阶",
    6: "六年级 · 塔顶试炼",
  };
  return map[Math.max(1, Math.min(6, grade))] || "小学 · 奇幻闯关";
}

function buildRandomChallengeForGrade(grade: number, floor: number): DungeonChallenge {
  const g = Math.max(1, Math.min(6, grade));
  const allowedOps = getAllowedOpsForGrade(g);

  // 为保证 100% 有解且有趣，先构造 1 条“黄金解法”再混入 1~2 张干扰牌
  if (g === 1) {
    const a = randInt(2, 9);
    const b = randInt(2, 9);
    const c = randInt(1, 7);
    const d = randInt(1, 9);
    const usePlus = Math.random() > 0.35;
    let target = usePlus ? a + b : Math.abs(a - b) + c;
    let expr = usePlus ? `${a} + ${b}` : `${Math.max(a, b)} - ${Math.min(a, b)} + ${c}`;
    if (floor >= 2) {
      target = a + b + c;
      expr = `${a} + ${b} + ${c}`;
    }
    const nums = [a, b, c, d].sort(() => Math.random() - 0.5);
    return {
      target,
      cards: nums.map((v, i) => ({ id: `c-${Date.now()}-${i}-${Math.random()}`, value: v, used: false })),
      allowedOps,
      solutionExpr: expr,
      hintFirstStep: `试试先用数字 ${a} 和 ${b} 组合看看！`,
    };
  }

  if (g === 2) {
    const a = randInt(2, 6);
    const b = randInt(2, 7);
    const c = randInt(1, 8);
    const d = randInt(2, 9);
    const mode = randInt(0, 2);
    let target: number;
    let expr: string;
    let hint: string;
    if (mode === 0) {
      target = a * b;
      expr = `${a} × ${b}`;
      hint = `护盾数字刚好能被 ${a} 整除，试试乘法！`;
    } else if (mode === 1) {
      target = a * b + c;
      expr = `${a} × ${b} + ${c}`;
      hint = `先试试 ${a} × ${b}，看看距离目标还差多少？`;
    } else {
      target = Math.max(2, a * b - c);
      expr = a * b - c >= 2 ? `${a} × ${b} - ${c}` : `${a} × ${b} + ${c}`;
      if (a * b - c < 2) target = a * b + c;
      hint = `试试先把 ${a} 和 ${b} 相乘，再微调一下！`;
    }
    const nums = [a, b, c, d].sort(() => Math.random() - 0.5);
    return {
      target,
      cards: nums.map((v, i) => ({ id: `c-${Date.now()}-${i}-${Math.random()}`, value: v, used: false })),
      allowedOps,
      solutionExpr: expr,
      hintFirstStep: hint,
    };
  }

  if (g <= 4) {
    const a = randInt(2, 9);
    const b = randInt(2, 8);
    const c = randInt(1, 9);
    const d = randInt(2, 9);
    const e = randInt(1, 9);
    const useParens = g >= 4 && Math.random() > 0.4;
    let target: number;
    let expr: string;
    let hint: string;
    if (useParens) {
      const sum = a + c;
      target = sum * b;
      expr = `(${a} + ${c}) × ${b}`;
      hint = `试试用小括号把 ${a} 和 ${c} 先相加，再乘以 ${b}！`;
    } else if (floor >= 2) {
      const opSign = a * b > c ? "-" : "+";
      target = opSign === "-" ? a * b - c + d : a * b + c;
      expr = opSign === "-" ? `${a} × ${b} - ${c} + ${d}` : `${a} × ${b} + ${c}`;
      hint = `先算出 ${a} × ${b} = ${a * b}，离目标很近啦！`;
    } else {
      target = a * b + c;
      expr = `${a} × ${b} + ${c}`;
      hint = `先把最大的核心组合 ${a} × ${b} 算出来试试～`;
    }
    const nums = (floor >= 3 ? [a, b, c, d, e] : [a, b, c, d]).sort(() => Math.random() - 0.5);
    return {
      target,
      cards: nums.map((v, i) => ({ id: `c-${Date.now()}-${i}-${Math.random()}`, value: v, used: false })),
      allowedOps,
      solutionExpr: expr,
      hintFirstStep: hint,
    };
  }

  // 5–6 年级：含整除、括号与多步组合
  const b = randInt(2, 6);
  const k = randInt(3, 9);
  const a = b * k; // 保证整除可用
  const c = randInt(2, 9);
  const d = randInt(2, 8);
  const e = randInt(1, 9);
  const pattern = randInt(0, 2);
  let target: number;
  let expr: string;
  let hint: string;
  if (pattern === 0) {
    target = (a / b) * c;
    expr = `(${a} ÷ ${b}) × ${c}`;
    hint = `发现没有？${a} 正好能被 ${b} 整除！`;
  } else if (pattern === 1) {
    target = (c + d) * b + e;
    expr = `(${c} + ${d}) × ${b} + ${e}`;
    hint = `试试先用括号把 ${c} 和 ${d} 凑在一起，再乘 ${b}。`;
  } else {
    target = c * d + a / b;
    expr = `${c} × ${d} + ${a} ÷ ${b}`;
    hint = `先算 ${c} × ${d}，再用 ${a} ÷ ${b} 补上差值！`;
  }
  const nums = [a, b, c, d, e].sort(() => Math.random() - 0.5);
  return {
    target,
    cards: nums.map((v, i) => ({ id: `c-${Date.now()}-${i}-${Math.random()}`, value: v, used: false })),
    allowedOps,
    solutionExpr: expr,
    hintFirstStep: hint,
  };
}

export function generateDungeonRun(): MonsterSpec[] {
  const m1 = pickOne(FLOOR_1_MONSTERS);
  const m2 = pickOne(FLOOR_2_MONSTERS);
  const m3 = pickOne(FLOOR_3_BOSSES);
  return [
    { id: "f1", floor: 1, isBoss: false, shields: [1], maxShields: 1, ...m1 },
    { id: "f2", floor: 2, isBoss: false, shields: [1], maxShields: 1, ...m2 },
    { id: "f3", floor: 3, isBoss: true, shields: [1, 1], maxShields: 2, ...m3 },
  ];
}

export function generateChallenge(grade: number, floor: number): DungeonChallenge {
  return buildRandomChallengeForGrade(grade, floor);
}

/**
 * 安全的算术表达式求值器（无 eval，支持 + - × ÷ 和圆括号）
 */
export function evaluateTokens(tokens: string[]): number | null {
  if (tokens.length === 0) return null;
  let pos = 0;

  function peek(): string | undefined {
    return tokens[pos];
  }

  function consume(): string | undefined {
    return tokens[pos++];
  }

  function parseExpression(): number | null {
    let left = parseTerm();
    if (left === null) return null;
    while (peek() === "+" || peek() === "-") {
      const op = consume();
      const right = parseTerm();
      if (right === null) return null;
      left = op === "+" ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number | null {
    let left = parseFactor();
    if (left === null) return null;
    while (peek() === "×" || peek() === "÷" || peek() === "*" || peek() === "/") {
      const op = consume();
      const right = parseFactor();
      if (right === null) return null;
      if (op === "÷" || op === "/") {
        if (Math.abs(right) < 1e-9) return null;
        left = left / right;
      } else {
        left = left * right;
      }
    }
    return left;
  }

  function parseFactor(): number | null {
    const tok = peek();
    if (!tok) return null;
    if (tok === "(") {
      consume();
      const inner = parseExpression();
      if (inner === null || peek() !== ")") return null;
      consume();
      return inner;
    }
    if (/^\d+$/.test(tok)) {
      consume();
      return Number(tok);
    }
    return null;
  }

  const res = parseExpression();
  if (res === null || pos !== tokens.length || !Number.isFinite(res)) return null;
  return Math.round(res * 1000) / 1000;
}

/**
 * 极轻量 Web Audio API 合成音效（零外部音频文件依赖）
 */
export function playGameSound(
  type: "tap" | "hit" | "miss" | "victory" | "hint",
  muted = false
) {
  if (muted || typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const beep = (freq: number, start: number, dur: number, wave: OscillatorType = "sine", vol = 0.08) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(vol, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + dur);
    };

    if (type === "tap") {
      beep(520, now, 0.06, "triangle", 0.06);
    } else if (type === "hint") {
      beep(660, now, 0.09, "sine", 0.06);
      beep(880, now + 0.08, 0.12, "sine", 0.05);
    } else if (type === "hit") {
      beep(440, now, 0.08, "triangle", 0.1);
      beep(660, now + 0.06, 0.1, "triangle", 0.1);
      beep(880, now + 0.12, 0.18, "sine", 0.12);
    } else if (type === "miss") {
      beep(240, now, 0.12, "sawtooth", 0.05);
      beep(180, now + 0.09, 0.14, "sawtooth", 0.05);
    } else if (type === "victory") {
      [523, 659, 784, 1046].forEach((f, idx) => {
        beep(f, now + idx * 0.1, 0.25, "triangle", 0.1);
      });
    }
  } catch {
    // ignore audio autoplay restriction
  }
}
