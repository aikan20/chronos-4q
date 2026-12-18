/* ==========================================================================
   CHRONOS 4Q — 進化データ・3進法神格計算・共通ユーティリティ (data.js)
   ファイル 3 / 6:
   - 既存Googleドライブ同期(GAS) / localStorage / セーブ呪文と100%完全互換
   - 公開リポジトリ安全設計（URL・合言葉は一切コード内に持たない）
   - 守護天使12種族 × 5段階成長
   - 3進法（無限位取り）神格繰り上がり（神化12 / 超神化6 / 天帝・次元・永劫 / Ω）
   - 同時表示上限キャップ（12 / 8 / 5体）＆ 余剰神格の神核オーブ凝縮
   ========================================================================== */

(function (global) {
  'use strict';

  // =========================================================================
  // 1. ストレージキー・運用定数（既存セーブデータ互換維持）
  // =========================================================================
  const STORAGE_KEY = 'chronos4q_state_v3';
  const GAS_STORAGE_KEY = 'chronos4q_gas_config_v1';
  const DISPLAY_PREFS_KEY = 'chronos4q_display_prefs_v1';

  const CLASS_SHIELD_MAX_PER_DAY = 7;        // 授業シールド: 1日最大7回
  const CLASS_SHIELD_DURATION_SEC = 50 * 60; // 授業シールド: 50分固定 (3000秒)
  const TASKS_PER_ANGEL = 4;                 // 4タスクで1体がLv.5覚醒完了
  const ANGELS_PER_DEITY = 3;                // 覚醒3体で神化合体（3進法基数）
  const TASKS_PER_DEITY = TASKS_PER_ANGEL * ANGELS_PER_DEITY; // 12タスク = 第1位 1柱
  const EVOLUTION_RADIX = 3;                 // 3進法繰り上がり
  const DEFAULT_COMPANION_CAP = 12;          // 3D同時表示初期上限（豪華12体）

  // =========================================================================
  // 2. 安全なストレージ・クリップボード・文字列・時刻フォーマット関数
  // =========================================================================
  function safeStorageGet(key) {
    try {
      return global.localStorage ? global.localStorage.getItem(key) : null;
    } catch (e) {
      return null;
    }
  }

  function safeStorageSet(key, value) {
    try {
      if (!global.localStorage) return false;
      global.localStorage.setItem(key, value);
      return true;
    } catch (e) {
      return false;
    }
  }

  function safeStorageRemove(key) {
    try {
      if (global.localStorage) global.localStorage.removeItem(key);
    } catch (e) {}
  }

  /**
   * iframe / Safari / iPad でも安全に動作するテキストコピー処理
   */
  function copyTextSafe(text) {
    const value = String(text == null ? '' : text);
    try {
      const ta = document.createElement('textarea');
      ta.value = value;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      ta.style.top = '0';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, ta.value.length);
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      if (ok) return true;
    } catch (e) {}

    // execCommand が不可な環境向けフォールバック（同期的に失敗しても例外を出さない）
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(value).catch(function () {});
        return true;
      }
    } catch (e) {}
    return false;
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getLocalDateKey(ts) {
    const d = new Date(ts === undefined ? Date.now() : ts);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function getFutureDateKey(daysAhead) {
    const days = typeof daysAhead === 'number' ? daysAhead : 30;
    const d = new Date();
    d.setDate(d.getDate() + days);
    return getLocalDateKey(d.getTime());
  }

  function computeDaysUntilJudgement(judgementDate) {
    if (!judgementDate) return 30;
    const parts = String(judgementDate).split('-').map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return 30;
    const target = new Date(parts[0], parts[1] - 1, parts[2], 23, 59, 59);
    return Math.max(0, Math.ceil((target.getTime() - Date.now()) / 86400000));
  }

  function formatClock(totalSeconds) {
    const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function formatStopwatchClock(totalSeconds) {
    const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) {
      return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function formatHoursMinutes(totalSeconds) {
    const val = Number(totalSeconds) || 0;
    const absSec = Math.floor(Math.abs(val));
    const h = Math.floor(absSec / 3600);
    const m = Math.floor((absSec % 3600) / 60);
    if (h === 0 && m === 0) return '0h00m';
    return `${val < 0 ? '-' : ''}${h}h${String(m).padStart(2, '0')}m`;
  }

  function formatCompactDuration(totalSeconds) {
    const val = Number(totalSeconds) || 0;
    const sign = val < 0 ? '-' : '+';
    const absSec = Math.floor(Math.abs(val));
    const h = Math.floor(absSec / 3600);
    const m = Math.floor((absSec % 3600) / 60);
    const s = absSec % 60;
    if (h > 0) return `${sign}${h}h${String(m).padStart(2, '0')}m`;
    if (m > 0) return `${sign}${m}m`;
    return `${sign}${s}s`;
  }

  function formatLogTimestamp(ts) {
    const d = new Date(ts || Date.now());
    const mm = d.getMonth() + 1;
    const dd = d.getDate();
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${mm}/${dd} ${hh}:${mi}`;
  }

  function normalizeGasUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim();
    if (!trimmed) return '';
    // 複数Googleアカウント時の /u/1/ 等を自動除去
    return trimmed.replace(/\/u\/\d+\//, '/');
  }

  /**
   * HSL（0〜360, 0〜1, 0〜1）を 0xRRGGBB 整数へ変換（第6位以降Ωの色相回転用）
   */
  function hslToHex(h, s, l) {
    const hue = ((h % 360) + 360) % 360;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
    const m = l - c / 2;
    let r = 0; let g = 0; let b = 0;
    if (hue < 60) { r = c; g = x; }
    else if (hue < 120) { r = x; g = c; }
    else if (hue < 180) { g = c; b = x; }
    else if (hue < 240) { g = x; b = c; }
    else if (hue < 300) { r = x; b = c; }
    else { r = c; b = x; }
    const ri = Math.round((r + m) * 255);
    const gi = Math.round((g + m) * 255);
    const bi = Math.round((b + m) * 255);
    return (ri << 16) | (gi << 8) | bi;
  }

  function hexToRgba(hexInt, alpha) {
    const r = (hexInt >> 16) & 255;
    const g = (hexInt >> 8) & 255;
    const b = hexInt & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function hexToCss(hexInt) {
    return '#' + (hexInt & 0xffffff).toString(16).padStart(6, '0');
  }

  // =========================================================================
  // 3. デフォルト状態スキーマ（version 4 完全互換 ＋ 授業シールド対応）
  // =========================================================================
  function createDefaultAppState() {
    return {
      goalTitle: 'あと1ヶ月やり切る',
      seasonTargetHours: 50,
      dailyTargetMinutes: 240,
      workDurationMin: 60,
      breakDurationMin: 5,
      gravityMultiplier: 2,
      sleepLimitHours: 8,
      judgementDate: getFutureDateKey(30),
      netProgressSeconds: 0,
      totalFocusSeconds: 0,
      dailyFocusSeconds: 0,
      dailyNetSeconds: 0,
      completedPomodoros: 0,
      lastDateKey: getLocalDateKey(),
      sleepShieldActive: false,
      sleepShieldStartTs: null,
      // 新規追加フィールド（既存セーブ読込時は安全にデフォルト補完される）
      classShieldActive: false,
      classShieldStartTs: null,
      classShieldUsedToday: 0,
      seasonStartTs: Date.now(),
      // 初回起動時にクラウド既存データを0h00mで上書きしないよう必ず 0
      savedAtTimestamp: 0,
      completedTasksCount: 0,
      manualLogs: [],
      todayTasks: [
        { id: 'task_init_1', text: '最重要タスクを1セット集中して完走する', done: false, rewarded: false },
        { id: 'task_init_2', text: '今日の目標4時間の走りを達成する', done: false, rewarded: false }
      ]
    };
  }

  function createDefaultDisplayPrefs() {
    return {
      companionCap: DEFAULT_COMPANION_CAP,
      notificationsEnabled: false
    };
  }

  // =========================================================================
  // 4. セーブ呪文（C4Q:...）＆ GAS backend Code.gs ビルダー
  // =========================================================================
  function encodeSaveSpell(obj) {
    const jsonStr = JSON.stringify(obj);
    const bytes = new TextEncoder().encode(jsonStr);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) {
      bin += String.fromCharCode(bytes[i]);
    }
    return 'C4Q:' + btoa(bin);
  }

  function decodeSaveSpell(spellStr) {
    const clean = String(spellStr || '').trim().replace(/^C4Q:/, '');
    if (!clean) throw new Error('EMPTY_SPELL');
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  /**
   * 既存の Google ドライブ同期用 Code.gs と100%互換のスクリプトを生成
   * ※公開ソースには合言葉の既定値を埋め込まない
   */
  function buildGasBackendScript(secretKey) {
    const rawKey = String(secretKey || '').trim() || 'CHANGE_ME_LONG_RANDOM_KEY';
    const safeKey = rawKey.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    return [
      `const SECRET_KEY = '${safeKey}';`,
      `const FILE_NAME = 'chronos4q_save.json';`,
      ``,
      `function jsonOut(obj) {`,
      `  return ContentService.createTextOutput(JSON.stringify(obj))`,
      `    .setMimeType(ContentService.MimeType.JSON);`,
      `}`,
      ``,
      `function getOrCreateFile() {`,
      `  const files = DriveApp.getFilesByName(FILE_NAME);`,
      `  return files.hasNext() ? files.next() : null;`,
      `}`,
      ``,
      `function savePayload(payloadObj) {`,
      `  const lock = LockService.getScriptLock();`,
      `  lock.waitLock(10000);`,
      `  try {`,
      `    const content = JSON.stringify(payloadObj);`,
      `    const existing = getOrCreateFile();`,
      `    if (existing) existing.setContent(content);`,
      `    else DriveApp.createFile(FILE_NAME, content, MimeType.PLAIN_TEXT);`,
      `    return { ok: true, savedAt: Date.now() };`,
      `  } finally {`,
      `    lock.releaseLock();`,
      `  }`,
      `}`,
      ``,
      `function doGet(e) {`,
      `  try {`,
      `    const p = (e && e.parameter) || {};`,
      `    if (p.key !== SECRET_KEY) return jsonOut({ ok: false, error: 'INVALID_KEY' });`,
      `    if (p.action === 'save' && p.payload) {`,
      `      return jsonOut(savePayload(JSON.parse(p.payload)));`,
      `    }`,
      `    const file = getOrCreateFile();`,
      `    if (!file) return jsonOut({ ok: true, exists: false });`,
      `    return jsonOut({ ok: true, exists: true, payload: JSON.parse(file.getBlob().getDataAsString('UTF-8')) });`,
      `  } catch (err) {`,
      `    return jsonOut({ ok: false, error: String(err) });`,
      `  }`,
      `}`,
      ``,
      `function doPost(e) {`,
      `  try {`,
      `    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');`,
      `    if (body.key !== SECRET_KEY) return jsonOut({ ok: false, error: 'INVALID_KEY' });`,
      `    return jsonOut(savePayload(body.payload));`,
      `  } catch (err) {`,
      `    return jsonOut({ ok: false, error: String(err) });`,
      `  }`,
      `}`
    ].join('\n');
  }

  // =========================================================================
  // 5. 守護天使 12種族 × 5段階成長定義（3Dシルエット差別化パラメータ付き）
  // =========================================================================
  const STAGE_NAMES = {
    1: '幼体（聖獣の雛）',
    2: '若体（光翼の使徒）',
    3: '成長体（翼の守護獣）',
    4: '極翔体（覚醒前夜）',
    5: '覚醒体（熾天使獣）'
  };

  const STAGE_SHORT_NAMES = {
    1: '幼体',
    2: '若体',
    3: '成長体',
    4: '極翔体',
    5: '覚醒体'
  };

  // 各要素は world-core.js のデータ駆動ビルダーでそのまま3D化される
  const COMPANION_SPECIES = [
    {
      id: 'kitsune',
      name: '白翼の天狐',
      title: 'Celestial Kitsune Angel',
      bodyHex: 0xfffdf5,
      accentHex: 0xfbbf24,
      wingHex: 0xfef3c7,
      glowCss: 'rgba(251, 191, 36, 0.78)',
      trait: 'kitsune', // 鋭耳・吻・進化で増える霊尾
      desc: '黄金の尾と聖なる光輪を纏う白狐の天使。成長ごとに霊尾と羽根が増していく。'
    },
    {
      id: 'owl',
      name: '星詠みの聖梟',
      title: 'Astral Owl Seraph',
      bodyHex: 0xe6f4ff,
      accentHex: 0x38bdf8,
      wingHex: 0xcbeafe,
      glowCss: 'rgba(56, 189, 248, 0.78)',
      trait: 'owl', // 嘴・三日月冠・丸身
      desc: '星辰の叡智を宿す蒼銀の梟天使。静謐な集中力で旅人の歩みを導く。'
    },
    {
      id: 'wolf',
      name: '雷光の天狼',
      title: 'Tempest Fenrir Angel',
      bodyHex: 0xf1f7ff,
      accentHex: 0x22d3ee,
      wingHex: 0xd9f9ff,
      glowCss: 'rgba(34, 211, 238, 0.78)',
      trait: 'wolf', // マズル・鋭耳・稲妻尾
      desc: '疾風の翼で深淵の重力を切り裂く銀狼の天使。迷いを払う鋭い眼差しを持つ。'
    },
    {
      id: 'dragon',
      name: '夢幻の天竜',
      title: 'Aether Sky Dragon',
      bodyHex: 0xdcfce7,
      accentHex: 0x34d399,
      wingHex: 0xb7f7d8,
      glowCss: 'rgba(52, 211, 153, 0.78)',
      trait: 'dragon', // 分岐角・長大な蛇尾
      desc: '翡翠の鱗と黄金の角を持つ東方の竜天使。天翔ける昇華の象徴。'
    },
    {
      id: 'griffin',
      name: '暁の聖獅',
      title: 'Solar Griffin Guardian',
      bodyHex: 0xfff2e2,
      accentHex: 0xfb923c,
      wingHex: 0xffdfb8,
      glowCss: 'rgba(251, 146, 60, 0.78)',
      trait: 'griffin', // 太陽の鬣・房尾
      desc: '太陽の鬣と鷲の翼を併せ持つ不屈の獅子天使。逆境に挑む勇気を授ける。'
    },
    {
      id: 'kirin',
      name: '月華の聖鹿',
      title: 'Lunar Kirin Seraph',
      bodyHex: 0xf6efff,
      accentHex: 0xc084fc,
      wingHex: 0xecdbff,
      glowCss: 'rgba(192, 132, 252, 0.78)',
      trait: 'kirin', // 結晶の枝角・流れる尾
      desc: '月光を映す結晶の角を戴く幻獣麒麟の天使。調和と持続をもたらす。'
    },
    {
      id: 'whale',
      name: '蒼海の聖鯨',
      title: 'Celestial Leviathan Calf',
      bodyHex: 0xdfeeff,
      accentHex: 0x60a5fa,
      wingHex: 0xbfe0ff,
      glowCss: 'rgba(96, 165, 250, 0.78)',
      trait: 'whale', // 流線胴・星光尾びれ・潮冠
      desc: '深い蒼穹を泳ぐ浮遊翼鯨の天使。広大な記憶と穏やかな呼吸を司る。'
    },
    {
      id: 'butterfly',
      name: '琉璃の聖蝶',
      title: 'Prismatic Morpho Spirit',
      bodyHex: 0xe6ffff,
      accentHex: 0x2dd4bf,
      wingHex: 0xa5f3fc,
      glowCss: 'rgba(45, 212, 191, 0.78)',
      trait: 'butterfly', // 双枚幻翼・繊細な触角
      desc: '虹彩の粉を散らす瑠璃色の精霊蝶。小さな習慣を大きな変革へと紡ぐ。'
    },
    {
      id: 'crane',
      name: '紅蓮の聖鶴',
      title: 'Crimson Dawn Crane',
      bodyHex: 0xfff7f5,
      accentHex: 0xf43f5e,
      wingHex: 0xffe4e6,
      glowCss: 'rgba(244, 63, 94, 0.78)',
      trait: 'crane', // 長嘴・紅冠・垂れる羽尾
      desc: '朱白の衣を纏う瑞鶴の天使。長い羽尾で暁の方角を示し続ける。'
    },
    {
      id: 'turtle',
      name: '翡翠の玄亀',
      title: 'Jade Aegis Tortoise',
      bodyHex: 0xeafdf4,
      accentHex: 0x10b981,
      wingHex: 0xa7f3d0,
      glowCss: 'rgba(16, 185, 129, 0.78)',
      trait: 'turtle', // 浮遊六角甲羅・双尾
      desc: '六角の翡翠結界甲羅を背負う守護亀の天使。揺るがない継続力の化身。'
    },
    {
      id: 'panther',
      name: '星影の聖豹',
      title: 'Nocturne Star Panther',
      bodyHex: 0x1e1b4b,
      accentHex: 0xa78bfa,
      wingHex: 0xc4b5fd,
      glowCss: 'rgba(167, 139, 250, 0.82)',
      trait: 'panther', // 鋭耳・流星斑点・三日月尾
      desc: '夜空を駆ける黒紫の豹天使。静かな夜の集中を何倍にも研ぎ澄ます。'
    },
    {
      id: 'pegasus',
      name: '白銀の聖馬',
      title: 'Astral Silver Pegasus',
      bodyHex: 0xf8fafc,
      accentHex: 0xfde047,
      wingHex: 0xe2e8f0,
      glowCss: 'rgba(253, 224, 71, 0.80)',
      trait: 'pegasus', // 螺旋一角・白金鬣・光羽尾
      desc: '螺旋の一角と白金の翼を持つ天馬の天使。目標の彼方へ真っ直ぐ駆け抜ける。'
    }
  ];

  // =========================================================================
  // 6. 上位神格マスターデータ（第1位神化12 / 第2位超神化6 / 第3〜5位 / Ω）
  // =========================================================================
  const TIER_META = {
    0: { tier: 0, label: '守護天使', shortLabel: '天使', unlockTasks: 0, badgeColor: 'sky' },
    1: { tier: 1, label: '神化（超越神獣）', shortLabel: '神化', unlockTasks: 12, badgeColor: 'amber' },
    2: { tier: 2, label: '超神化（創世神）', shortLabel: '超神化', unlockTasks: 36, badgeColor: 'rose' },
    3: { tier: 3, label: '天帝神（銀河神）', shortLabel: '天帝神', unlockTasks: 108, badgeColor: 'violet' },
    4: { tier: 4, label: '次元神（虚空王）', shortLabel: '次元神', unlockTasks: 324, badgeColor: 'indigo' },
    5: { tier: 5, label: '永劫神（時の支配者）', shortLabel: '永劫神', unlockTasks: 972, badgeColor: 'emerald' }
  };

  function getTierMeta(tier) {
    if (TIER_META[tier]) return TIER_META[tier];
    // 第6位以降: 12 * 3^(tier - 1)
    const unlockTasks = TASKS_PER_DEITY * Math.pow(EVOLUTION_RADIX, tier - 1);
    return {
      tier: tier,
      label: `創世源神 Ω · 第${tier}位`,
      shortLabel: `Ω${tier}`,
      unlockTasks: unlockTasks,
      badgeColor: 'amber'
    };
  }

  // 第1位：神化合体（12タスクごと・全12柱・6枚翼＋専用曼荼羅光背）
  const DEITY_TIER1 = [
    { id: 'd1_phoenix', name: '《天照・九尾の鳳凰神》', subtitle: 'Amaterasu Nine-Tailed Phoenix', primaryHex: 0xfbbf24, secondaryHex: 0xf43f5e, wingHex: 0xfef3c7, haloStyle: 'solar', tailCount: 5, desc: '3体の覚醒天使が合体し降臨した太陽と鳳凰の守護神。日輪光背と黄金の6枚翼を纏う。' },
    { id: 'd1_ouroboros', name: '《星界・神竜ウロボロス》', subtitle: 'Astral Ouroboros Sovereign', primaryHex: 0x38bdf8, secondaryHex: 0x818cf8, wingHex: 0xe0f2fe, haloStyle: 'astral', tailCount: 3, desc: '無限回帰の理を宿す星竜神。二重の天球儀光輪を背負い継続の環を守る。' },
    { id: 'd1_seraphim', name: '《創世・熾天使セラフィム》', subtitle: 'Genesis Seraphim Chimera', primaryHex: 0xfef08a, secondaryHex: 0x34d399, wingHex: 0xffffff, haloStyle: 'crown', tailCount: 4, desc: '三重王冠と虹彩の翼を持つ最高位熾天使獣。澄み渡る集中の光を放つ。' },
    { id: 'd1_leviathan', name: '《海淵・星鯨リヴァイアサン》', subtitle: 'Abyssal Star Leviathan', primaryHex: 0x2563eb, secondaryHex: 0x38bdf8, wingHex: 0xbae6fd, haloStyle: 'astral', tailCount: 3, desc: '深海と星河を繋ぐ巨大翼鯨神。幾重もの蒼き波紋光背を展開する。' },
    { id: 'd1_tsukuyomi', name: '《月詠・銀狐ツクヨミ》', subtitle: 'Tsukuyomi Silver Fox', primaryHex: 0xc084fc, secondaryHex: 0xe2e8f0, wingHex: 0xf5f3ff, haloStyle: 'crescent', tailCount: 5, desc: '静謐なる新月光輪を戴く銀狐神。夜の思索と記憶の定着を司る。' },
    { id: 'd1_indra', name: '《雷帝・天狼インドラ》', subtitle: 'Indra Tempest Fenrir', primaryHex: 0x22d3ee, secondaryHex: 0xfbbf24, wingHex: 0xecfeff, haloStyle: 'ring', tailCount: 3, desc: '閃光の雷環を背負う天狼神。迷いを一閃で断ち切り即座に行動へ導く。' },
    { id: 'd1_earthveil', name: '《翠嵐・玄武アースヴェイル》', subtitle: 'Jade Bastion Earthveil', primaryHex: 0x10b981, secondaryHex: 0xf59e0b, wingHex: 0xd1fae5, haloStyle: 'hex', tailCount: 2, desc: '六角の翡翠結界を巡らせる大地神。どんな誘惑にも崩れない習慣の礎。' },
    { id: 'd1_agni', name: '《朱雀・焔翼アグニ》', subtitle: 'Agni Crimson Suzaku', primaryHex: 0xf43f5e, secondaryHex: 0xfbbf24, wingHex: 0xffe4e6, haloStyle: 'solar', tailCount: 5, desc: '紅蓮と黄金の炎羽6枚を羽ばたかせる朱雀神。情熱の火種を燃やし続ける。' },
    { id: 'd1_morpho', name: '《幻蝶・夢神モルフォ》', subtitle: 'Morpho Astral Weaver', primaryHex: 0x2dd4bf, secondaryHex: 0xe879f9, wingHex: 0xcffafe, haloStyle: 'crescent', tailCount: 4, desc: '虹藍と桜紫の極大蝶翼を広げる夢神。理想のビジョンを鮮やかに描き出す。' },
    { id: 'd1_solaris', name: '《暁光・獅王ソラリス》', subtitle: 'Solaris Lion Sovereign', primaryHex: 0xfb923c, secondaryHex: 0xfef08a, wingHex: 0xffedd5, haloStyle: 'solar', tailCount: 3, desc: '日輪の鬣を輝かせる獅王神。新しい朝の一歩を力強く照らし出す。' },
    { id: 'd1_noctis', name: '《夜影・星豹ノクティス》', subtitle: 'Noctis Shadow Panther', primaryHex: 0x8b5cf6, secondaryHex: 0x38bdf8, wingHex: 0xddd6fe, haloStyle: 'astral', tailCount: 3, desc: '黒曜の衣に星辰の軌道を刻む夜豹神。研ぎ澄まされた静寂の守護者。' },
    { id: 'd1_artemis', name: '《白聖・天馬アルテミス》', subtitle: 'Artemis Silver Pegasus', primaryHex: 0xf8fafc, secondaryHex: 0xfde047, wingHex: 0xe0f2fe, haloStyle: 'crown', tailCount: 3, desc: '螺旋の聖角を掲げる白馬神。遥かな期限の頂へと一直線に駆ける。' }
  ];

  // 第2位：超神化（36タスクごと・全6柱・8枚翼＋三重アストロラーベ光背）
  const DEITY_TIER2 = [
    { id: 'd2_chronos', name: '《銀河創世神・アストラルクロノス》', subtitle: 'Astral Chronos Creator', primaryHex: 0xfbbf24, secondaryHex: 0x38bdf8, wingHex: 0xfef9c3, haloStyle: 'astrolabe', tailCount: 5, desc: '3柱の神化が融合した時の創世神。8枚翼と三重アストロラーベ光背を回転させる。' },
    { id: 'd2_solaris_legion', name: '《黎明の絶対神・ソラリスレギオン》', subtitle: 'Solaris Dawn Legion', primaryHex: 0xf59e0b, secondaryHex: 0xf43f5e, wingHex: 0xffedd5, haloStyle: 'solar', tailCount: 6, desc: '万丈の朝陽を統べる黎明の絶対神。深淵の影すら黄金の光へと塗り替える。' },
    { id: 'd2_eternity', name: '《永劫輪廻の主・エターニティ》', subtitle: 'Lord of Eternal Cycle', primaryHex: 0x818cf8, secondaryHex: 0x34d399, wingHex: 0xe0e7ff, haloStyle: 'astrolabe', tailCount: 4, desc: '積み上げた一秒一秒を永遠の結晶へ昇華する輪廻の守護神。' },
    { id: 'd2_celestia', name: '《蒼穹星帝・セレスティア》', subtitle: 'Celestia Azure Empress', primaryHex: 0x38bdf8, secondaryHex: 0xc084fc, wingHex: 0xe0f2fe, haloStyle: 'crown', tailCount: 5, desc: '数多の星座を冠として戴く蒼穹の女帝。果てしない高みを見渡す眼を持つ。' },
    { id: 'd2_ignis', name: '《紅蓮神威・イグニスアペックス》', subtitle: 'Ignis Apex Sovereign', primaryHex: 0xf43f5e, secondaryHex: 0xfb923c, wingHex: 0xfecdd3, haloStyle: 'solar', tailCount: 6, desc: '揺るがぬ意志の炎を8枚の灼熱翼へ宿した究極の覇神。' },
    { id: 'd2_lunarion', name: '《月虹夢幻・ルナリオン》', subtitle: 'Lunarion Prism Sovereign', primaryHex: 0xc084fc, secondaryHex: 0x2dd4bf, wingHex: 0xf3e8ff, haloStyle: 'crescent', tailCount: 5, desc: '月虹のプリズムを纏う幻影神。静けさの中に計り知れない霊力を秘める。' }
  ];

  // 第3位：天帝神（108タスクごと・10枚翼＋交差二重星環＆銀河コア）
  const DEITY_TIER3 = [
    { id: 'd3_asterion', name: '《星海天帝・アステリオン》', subtitle: 'Asterion Galaxy Emperor', primaryHex: 0x60a5fa, secondaryHex: 0xfbbf24, wingHex: 0xe0f2fe, haloStyle: 'galaxy', tailCount: 5, desc: '銀河そのものを冠とする天帝神。交差する二重星環と10枚翼が旅人を護衛する。' },
    { id: 'd3_helios', name: '《日輪天帝・ヘリオスレックス》', subtitle: 'Helios Rex Sovereign', primaryHex: 0xfde047, secondaryHex: 0xf43f5e, wingHex: 0xfefce8, haloStyle: 'galaxy', tailCount: 6, desc: '恒星群を従える太陽の天帝。圧倒的な光明が4象限すべてを祝福する。' },
    { id: 'd3_abyssal', name: '《蒼淵天帝・アビサルクラウン》', subtitle: 'Abyssal Crown Emperor', primaryHex: 0x2dd4bf, secondaryHex: 0x6366f1, wingHex: 0xccfbf1, haloStyle: 'galaxy', tailCount: 5, desc: '深淵すら秩序へ変える蒼淵の天帝。無限の集中領域を展開する。' }
  ];

  // 第4位：次元神（324タスクごと・12枚翼＋回転正八面体結界）
  const DEITY_TIER4 = [
    { id: 'd4_void', name: '《虚空の王・ボイドソヴリン》', subtitle: 'Void Sovereign Architect', primaryHex: 0xa78bfa, secondaryHex: 0x38bdf8, wingHex: 0xede9fe, haloStyle: 'tesseract', tailCount: 6, desc: '次元境界を自在に跨ぐ虚空王。回転する正八面体結界と12枚翼を操る。' },
    { id: 'd4_lumina', name: '《光界の主・ルミナアーキテクト》', subtitle: 'Lumina Dimension Master', primaryHex: 0xfef08a, secondaryHex: 0x818cf8, wingHex: 0xffffff, haloStyle: 'tesseract', tailCount: 6, desc: '純粋な光と幾何学で聖域を織り上げる次元設計神。' },
    { id: 'd4_chronova', name: '《時空の覇者・クロノヴァ》', subtitle: 'Chronova Spacetime Ruler', primaryHex: 0x34d399, secondaryHex: 0xfbbf24, wingHex: 0xd1fae5, haloStyle: 'tesseract', tailCount: 6, desc: '時間と空間の波を乗りこなす覇者。努力の軌跡を不滅の神話へ刻む。' }
  ];

  // 第5位：永劫神（972タスクごと・多層黄金翼＋太陽アストロラーベ冠＋虹彩オーラ）
  const DEITY_TIER5 = [
    { id: 'd5_omega_solar', name: '《永遠の黎明・オメガソーラー》', subtitle: 'Omega Solar Eternal', primaryHex: 0xfbbf24, secondaryHex: 0xfef08a, wingHex: 0xffffff, haloStyle: 'eternal', tailCount: 7, desc: '終わらない夜明けをもたらす永劫神。多層黄金翼と太陽冠で天蓋を統べる。' },
    { id: 'd5_infinia', name: '《無限星河・インフィニア》', subtitle: 'Infinia Astral Eternal', primaryHex: 0x38bdf8, secondaryHex: 0xe879f9, wingHex: 0xf5f3ff, haloStyle: 'eternal', tailCount: 7, desc: '無限に広がる星河の結晶体。途切れぬ歩みが生み出した奇跡の象徴。' },
    { id: 'd5_universe', name: '《万象の聖王・ユニヴァース》', subtitle: 'Universe Supreme Monarch', primaryHex: 0x34d399, secondaryHex: 0xf43f5e, wingHex: 0xfefce8, haloStyle: 'eternal', tailCount: 7, desc: 'あらゆる象限の均衡を極めた万象の聖王。神格の極致へと至る扉を開く。' }
  ];

  const TIER_POOLS = {
    1: DEITY_TIER1,
    2: DEITY_TIER2,
    3: DEITY_TIER3,
    4: DEITY_TIER4,
    5: DEITY_TIER5
  };

  /**
   * 位数に応じた神格定義を取得（第6位以降は色相・翼数・光輪数がプロシージャル進化）
   */
  function getDeityArchetype(tier, formationIndex) {
    const idx = Math.max(0, Math.floor(formationIndex) || 0);
    if (TIER_POOLS[tier]) {
      const pool = TIER_POOLS[tier];
      const base = pool[idx % pool.length];
      return Object.assign({}, base, {
        tier: tier,
        wingPairs: Math.min(7, 2 + tier), // T1:3対(6枚) T2:4対(8枚) T3:5対(10枚) T4:6対(12枚) T5:7対(14枚)
        haloRings: Math.min(5, tier),
        glowCss: hexToRgba(base.primaryHex, 0.85),
        isProcedural: false
      });
    }

    // 第6位以降：創世源神 Ω（位数とスロット番号から色相・装飾を無限生成）
    const baseHue = (tier * 53 + idx * 97) % 360;
    const primaryHex = hslToHex(baseHue, 0.90, 0.64);
    const secondaryHex = hslToHex((baseHue + 135) % 360, 0.88, 0.68);
    const wingHex = hslToHex((baseHue + 25) % 360, 0.85, 0.92);
    const rankNum = idx + 1;

    return {
      id: `omega_t${tier}_${rankNum}`,
      tier: tier,
      name: `《創世源神 Ω · 第${tier}位 #${rankNum}》`,
      subtitle: `Genesis Origin Omega — Tier ${tier}`,
      primaryHex: primaryHex,
      secondaryHex: secondaryHex,
      wingHex: wingHex,
      haloStyle: 'omega',
      wingPairs: 7,                       // 描画負荷を抑えつつ最大14枚翼
      haloRings: Math.min(6, 2 + (tier - 4)),
      tailCount: Math.min(8, 4 + (tier - 4)),
      orbitScaleBoost: Math.min(0.45, (tier - 5) * 0.08),
      glowCss: hexToRgba(primaryHex, 0.9),
      isProcedural: true,
      desc: `累計 ${ (TASKS_PER_DEITY * Math.pow(EVOLUTION_RADIX, tier - 1)).toLocaleString('ja-JP') } タスク到達によって顕現した第${tier}位の創世源神。位数に応じて色相・翼展開・回転光輪が無限に進化し続ける。`
    };
  }

  /**
   * 多層ピラミッド軌道配置パラメータ（最大12体でも旅人が隠れず圧倒的に映える）
   */
  function getOrbitParamsForTier(tier, stage) {
    if (tier === 0) {
      const st = Math.max(1, stage || 1);
      return {
        layer: 'near',
        baseRadius: 1.62 + (st >= 4 ? 0.14 : 0),
        baseHeight: 1.50 + (st - 1) * 0.07,
        orbitSpeed: 0.58
      };
    }
    if (tier === 1) {
      return { layer: 'mid', baseRadius: 2.55, baseHeight: 3.25, orbitSpeed: -0.34 };
    }
    if (tier === 2) {
      return { layer: 'high', baseRadius: 3.35, baseHeight: 4.85, orbitSpeed: 0.25 };
    }
    return {
      layer: 'canopy',
      baseRadius: Math.min(5.2, 3.95 + (tier - 3) * 0.35),
      baseHeight: Math.min(9.5, 6.45 + (tier - 3) * 0.95),
      orbitSpeed: (tier % 2 === 0 ? 1 : -1) * Math.max(0.12, 0.22 - (tier - 3) * 0.02)
    };
  }

  // =========================================================================
  // 7. 3進法（n進法）位取り計算 ＆ 表示キャップ凝縮エンジン
  // =========================================================================
  function sanitizeDisplayCap(cap) {
    const num = Math.floor(Number(cap) || DEFAULT_COMPANION_CAP);
    if (num <= 5) return 5;
    if (num <= 8) return 8;
    return 12;
  }

  /**
   * completedTasksCount のみから全神格・全天使・表示優先度・神核オーブ数を決定論的に算出
   */
  function computeCompanionRoster(rawTaskCount, displayCap) {
    const total = Math.max(0, Math.floor(Number(rawTaskCount) || 0));
    const cap = sanitizeDisplayCap(displayCap);

    // 第1位換算の総神化数（12タスク = 1）
    const tierUnits = Math.floor(total / TASKS_PER_DEITY);
    const cycleTasks = total % TASKS_PER_DEITY;
    const awakenedInCycle = Math.floor(cycleTasks / TASKS_PER_ANGEL); // 0, 1, 2
    const remInAngel = cycleTasks % TASKS_PER_ANGEL;                  // 0, 1, 2, 3

    // 3進法分解: tierDigits[0] = 第1位(0..2), tierDigits[1] = 第2位(0..2), ...
    const tierDigits = [];
    let q = tierUnits;
    while (q > 0) {
      tierDigits.push(q % EVOLUTION_RADIX);
      q = Math.floor(q / EVOLUTION_RADIX);
    }

    // 各桁の「累計形成回数」（図鑑解放と位上がり検知用）
    const formedByTier = {};
    const maxTier = tierDigits.length;
    for (let t = 1; t <= maxTier; t++) {
      formedByTier[t] = Math.floor(tierUnits / Math.pow(EVOLUTION_RADIX, t - 1));
    }

    // 現在存在する全神格（第1位以上）を構築
    const deities = [];
    let deityCount = 0;
    for (let t = maxTier; t >= 1; t--) {
      const countAtTier = tierDigits[t - 1] || 0;
      const baseFormed = formedByTier[t] || countAtTier;
      for (let s = 0; s < countAtTier; s++) {
        const formationIdx = Math.max(0, baseFormed - countAtTier + s);
        const arch = getDeityArchetype(t, formationIdx);
        const meta = getTierMeta(t);
        const orbit = getOrbitParamsForTier(t, 5);
        deities.push(Object.assign({}, arch, {
          key: `tier_${t}_${formationIdx}`,
          tier: t,
          tierLabel: meta.label,
          tierShortLabel: meta.shortLabel,
          rankLabel: `${meta.shortLabel} #${formationIdx + 1}`,
          slotInTier: s,
          totalInTier: countAtTier,
          formationIndex: formationIdx,
          orbit: orbit
        }));
        deityCount++;
      }
    }

    // 現役（第0位）守護天使の構築（種族は神化サイクルごとに順繰りで全12種登場）
    const angels = [];
    const baseSpeciesOffset = tierUnits * ANGELS_PER_DEITY;
    if (tierUnits === 0 && total === 0) {
      const sp = COMPANION_SPECIES[0];
      angels.push({
        key: 'angel_0_0',
        slotIndex: 0,
        species: sp,
        tier: 0,
        stage: 1,
        stageLabel: STAGE_NAMES[1],
        stageShortLabel: STAGE_SHORT_NAMES[1],
        progressInAngel: 0,
        maxProgress: TASKS_PER_ANGEL,
        isGrowing: true,
        orbit: getOrbitParamsForTier(0, 1)
      });
    } else {
      for (let i = 0; i < awakenedInCycle; i++) {
        const sp = COMPANION_SPECIES[(baseSpeciesOffset + i) % COMPANION_SPECIES.length];
        angels.push({
          key: `angel_${tierUnits}_${i}`,
          slotIndex: i,
          species: sp,
          tier: 0,
          stage: 5,
          stageLabel: STAGE_NAMES[5],
          stageShortLabel: STAGE_SHORT_NAMES[5],
          progressInAngel: TASKS_PER_ANGEL,
          maxProgress: TASKS_PER_ANGEL,
          isGrowing: false,
          orbit: getOrbitParamsForTier(0, 5)
        });
      }
      if (remInAngel > 0) {
        const sp = COMPANION_SPECIES[(baseSpeciesOffset + awakenedInCycle) % COMPANION_SPECIES.length];
        const stage = Math.min(4, remInAngel + 1); // rem 1->Lv.2, 2->Lv.3, 3->Lv.4
        angels.push({
          key: `angel_${tierUnits}_${awakenedInCycle}`,
          slotIndex: awakenedInCycle,
          species: sp,
          tier: 0,
          stage: stage,
          stageLabel: STAGE_NAMES[stage],
          stageShortLabel: STAGE_SHORT_NAMES[stage],
          progressInAngel: remInAngel,
          maxProgress: TASKS_PER_ANGEL,
          isGrowing: true,
          orbit: getOrbitParamsForTier(0, stage)
        });
      }
    }

    // 3D同時表示キャップ選抜（①最高位神優先 ＋ ②現役の成長中守護天使を必ず同行）
    const totalEntities = deities.length + angels.length;
    let visibleDeities = [];
    let visibleAngels = [];
    let overflowDeities = [];
    let overflowAngels = [];

    if (totalEntities <= cap) {
      visibleDeities = deities.slice();
      visibleAngels = angels.slice();
    } else {
      // 成長中の現役天使（最優先同行枠1体）を先に確保
      const growingAngel = angels.find(function (a) { return a.isGrowing; });
      const reservedAngels = [];
      if (growingAngel && cap >= 1) reservedAngels.push(growingAngel);
      else if (angels.length > 0 && cap >= 1) reservedAngels.push(angels[angels.length - 1]);

      const remForDeities = Math.max(0, cap - reservedAngels.length);
      visibleDeities = deities.slice(0, remForDeities);
      overflowDeities = deities.slice(remForDeities);

      const remForExtraAngels = Math.max(0, cap - reservedAngels.length - visibleDeities.length);
      const otherAngels = angels.filter(function (a) { return reservedAngels.indexOf(a) === -1; });
      const keptExtraAngels = otherAngels.slice(Math.max(0, otherAngels.length - remForExtraAngels));
      overflowAngels = otherAngels.slice(0, Math.max(0, otherAngels.length - remForExtraAngels));

      visibleAngels = keptExtraAngels.concat(reservedAngels);
    }

    const overflowCount = overflowDeities.length + overflowAngels.length;

    // 次の進化・召喚までの進捗（常に1タスクごとに視覚変化が起きる）
    const tasksToNextStep = 1;
    const nextStepPct = Math.round((remInAngel / TASKS_PER_ANGEL) * 100);

    // 次回3進法繰り上がり（どの位が次に大合体するか）を予告算出
    let nextFusionLabel = '第1位・神化合体';
    let tasksToNextTier1 = TASKS_PER_DEITY - cycleTasks;
    let carryTierPreview = 1;
    const nextTierUnits = tierUnits + 1;
    let checkQ = nextTierUnits;
    let level = 1;
    while (checkQ > 0 && checkQ % EVOLUTION_RADIX === 0) {
      level++;
      checkQ = Math.floor(checkQ / EVOLUTION_RADIX);
    }
    if (level >= 2) {
      carryTierPreview = level;
      nextFusionLabel = `第${level}位・${getTierMeta(level).shortLabel} 大合体`;
    }

    // UIリボン用の各桁表示配列
    const tierRibbon = [
      {
        tier: 0,
        shortLabel: '覚醒',
        count: awakenedInCycle,
        radix: ANGELS_PER_DEITY,
        active: awakenedInCycle > 0 || angels.length > 0
      }
    ];
    for (let t = 1; t <= Math.max(1, maxTier); t++) {
      tierRibbon.push({
        tier: t,
        shortLabel: getTierMeta(t).shortLabel,
        count: tierDigits[t - 1] || 0,
        radix: EVOLUTION_RADIX,
        active: (tierDigits[t - 1] || 0) > 0
      });
    }

    return {
      totalTasks: total,
      displayCap: cap,
      tierUnits: tierUnits,
      cycleTasks: cycleTasks,
      awakenedInCycle: awakenedInCycle,
      remInAngel: remInAngel,
      tierDigits: tierDigits,
      formedByTier: formedByTier,
      maxTier: maxTier,
      tierRibbon: tierRibbon,
      deities: deities,
      deityCount: deityCount,
      angels: angels,
      visibleDeities: visibleDeities,
      visibleAngels: visibleAngels,
      overflowCount: overflowCount,
      overflowDeities: overflowDeities,
      overflowAngels: overflowAngels,
      tasksToNextStep: tasksToNextStep,
      nextStepPct: nextStepPct,
      tasksToNextTier1: tasksToNextTier1,
      carryTierPreview: carryTierPreview,
      nextFusionLabel: nextFusionLabel,
      // 3D再構築判定用シグネチャ（変更がない時はメッシュを作り直さない）
      signature: `${total}_cap${cap}_d${tierDigits.join(',')}_a${angels.map(function (a) { return a.species.id + a.stage; }).join('.')}`
    };
  }

  /**
   * 前後の編成を比較し、発生した最上位の進化／合体イベントを判定
   */
  function compareRosterUpgrade(prevRoster, nextRoster) {
    const prevFormed = (prevRoster && prevRoster.formedByTier) || {};
    const nextFormed = (nextRoster && nextRoster.formedByTier) || {};
    const maxT = Math.max(
      (prevRoster && prevRoster.maxTier) || 0,
      (nextRoster && nextRoster.maxTier) || 0
    );

    // もっとも高い位で新規形成が起きたものを優先して祝う
    for (let t = maxT; t >= 1; t--) {
      if ((nextFormed[t] || 0) > (prevFormed[t] || 0)) {
        const deity = nextRoster.deities.find(function (d) { return d.tier === t; }) || nextRoster.deities[0];
        let kind = 'deity';
        if (t === 2) kind = 'super';
        else if (t === 3) kind = 'tier3';
        else if (t === 4) kind = 'tier4';
        else if (t === 5) kind = 'tier5';
        else if (t >= 6) kind = 'omega';
        return { kind: kind, tier: t, entity: deity, isMajor: t >= 2 };
      }
    }

    const prevAngels = (prevRoster && prevRoster.angels) || [];
    const nextAngels = (nextRoster && nextRoster.angels) || [];
    if (nextAngels.length > prevAngels.length) {
      return { kind: 'summon', tier: 0, entity: nextAngels[nextAngels.length - 1], isMajor: false };
    }

    const prevTop = prevAngels[prevAngels.length - 1];
    const nextTop = nextAngels[nextAngels.length - 1];
    if (prevTop && nextTop && nextTop.stage > prevTop.stage) {
      return { kind: 'evolve', tier: 0, entity: nextTop, isMajor: nextTop.stage === 5 };
    }

    return { kind: 'progress', tier: 0, entity: nextTop || null, isMajor: false };
  }

  // =========================================================================
  // 8. 全種図鑑カタログ生成（守護天使12 / 神化12 / 超神化6 / 高次神・Ω）
  // =========================================================================
  function getCodexCatalog(rawTaskCount) {
    const total = Math.max(0, Math.floor(Number(rawTaskCount) || 0));
    const roster = computeCompanionRoster(total, DEFAULT_COMPANION_CAP);
    const f = roster.formedByTier || {};

    const angelEntries = COMPANION_SPECIES.map(function (sp, idx) {
      // 種族登場タスク: idx=0 は0, 以降はサイクルと覚醒4タスクごと
      const unlockAt = idx === 0
        ? 0
        : (Math.floor(idx / ANGELS_PER_DEITY) * TASKS_PER_DEITY) + ((idx % ANGELS_PER_DEITY) * TASKS_PER_ANGEL) + 1;
      const unlocked = total >= unlockAt;
      return {
        category: 'angel',
        id: sp.id,
        name: sp.name,
        subtitle: sp.title,
        colorCss: hexToCss(sp.accentHex),
        glowCss: sp.glowCss,
        desc: sp.desc,
        unlockAt: unlockAt,
        unlocked: unlocked
      };
    });

    const deityEntries = DEITY_TIER1.map(function (d, idx) {
      const unlockAt = (idx + 1) * TASKS_PER_DEITY;
      const unlocked = (f[1] || 0) >= (idx + 1);
      return {
        category: 'deity',
        id: d.id,
        name: d.name,
        subtitle: d.subtitle,
        colorCss: hexToCss(d.primaryHex),
        glowCss: hexToRgba(d.primaryHex, 0.8),
        desc: d.desc,
        unlockAt: unlockAt,
        unlocked: unlocked
      };
    });

    const superEntries = DEITY_TIER2.map(function (d, idx) {
      const unlockAt = (idx + 1) * TASKS_PER_DEITY * 3; // 36, 72, 108...
      const unlocked = (f[2] || 0) >= (idx + 1);
      return {
        category: 'super',
        id: d.id,
        name: d.name,
        subtitle: d.subtitle,
        colorCss: hexToCss(d.primaryHex),
        glowCss: hexToRgba(d.primaryHex, 0.8),
        desc: d.desc,
        unlockAt: unlockAt,
        unlocked: unlocked
      };
    });

    const higherEntries = [];
    [3, 4, 5].forEach(function (tier) {
      const pool = TIER_POOLS[tier];
      const meta = getTierMeta(tier);
      pool.forEach(function (d, idx) {
        const unlockAt = (idx + 1) * meta.unlockTasks;
        const unlocked = (f[tier] || 0) >= (idx + 1);
        higherEntries.push({
          category: 'higher',
          tier: tier,
          tierLabel: meta.shortLabel,
          id: d.id,
          name: d.name,
          subtitle: d.subtitle,
          colorCss: hexToCss(d.primaryHex),
          glowCss: hexToRgba(d.primaryHex, 0.82),
          desc: d.desc,
          unlockAt: unlockAt,
          unlocked: unlocked
        });
      });
    });

    // 無限 Ω プレビュー（現在到達済みの最高第6位以降、または次回予告として第6位#1を表示）
    const omegaMaxTier = Math.max(6, roster.maxTier);
    for (let t = 6; t <= omegaMaxTier; t++) {
      const arch = getDeityArchetype(t, 0);
      const meta = getTierMeta(t);
      higherEntries.push({
        category: 'higher',
        tier: t,
        tierLabel: meta.shortLabel,
        id: arch.id,
        name: arch.name,
        subtitle: arch.subtitle,
        colorCss: hexToCss(arch.primaryHex),
        glowCss: arch.glowCss,
        desc: arch.desc,
        unlockAt: meta.unlockTasks,
        unlocked: (f[t] || 0) >= 1
      });
    }

    return {
      angel: angelEntries,
      deity: deityEntries,
      super: superEntries,
      higher: higherEntries,
      stats: {
        angelUnlocked: angelEntries.filter(function (x) { return x.unlocked; }).length,
        deityUnlocked: deityEntries.filter(function (x) { return x.unlocked; }).length,
        superUnlocked: superEntries.filter(function (x) { return x.unlocked; }).length,
        higherUnlocked: higherEntries.filter(function (x) { return x.unlocked; }).length
      }
    };
  }

  // =========================================================================
  // 9. グローバル公開
  // =========================================================================
  global.ChronosData = {
    STORAGE_KEY: STORAGE_KEY,
    GAS_STORAGE_KEY: GAS_STORAGE_KEY,
    DISPLAY_PREFS_KEY: DISPLAY_PREFS_KEY,
    CLASS_SHIELD_MAX_PER_DAY: CLASS_SHIELD_MAX_PER_DAY,
    CLASS_SHIELD_DURATION_SEC: CLASS_SHIELD_DURATION_SEC,
    TASKS_PER_ANGEL: TASKS_PER_ANGEL,
    ANGELS_PER_DEITY: ANGELS_PER_DEITY,
    TASKS_PER_DEITY: TASKS_PER_DEITY,
    EVOLUTION_RADIX: EVOLUTION_RADIX,
    DEFAULT_COMPANION_CAP: DEFAULT_COMPANION_CAP,
    STAGE_NAMES: STAGE_NAMES,
    STAGE_SHORT_NAMES: STAGE_SHORT_NAMES,
    COMPANION_SPECIES: COMPANION_SPECIES,
    DEITY_TIER1: DEITY_TIER1,
    DEITY_TIER2: DEITY_TIER2,
    DEITY_TIER3: DEITY_TIER3,
    DEITY_TIER4: DEITY_TIER4,
    DEITY_TIER5: DEITY_TIER5,
    safeStorageGet: safeStorageGet,
    safeStorageSet: safeStorageSet,
    safeStorageRemove: safeStorageRemove,
    copyTextSafe: copyTextSafe,
    escapeHtml: escapeHtml,
    getLocalDateKey: getLocalDateKey,
    getFutureDateKey: getFutureDateKey,
    computeDaysUntilJudgement: computeDaysUntilJudgement,
    formatClock: formatClock,
    formatStopwatchClock: formatStopwatchClock,
    formatHoursMinutes: formatHoursMinutes,
    formatCompactDuration: formatCompactDuration,
    formatLogTimestamp: formatLogTimestamp,
    normalizeGasUrl: normalizeGasUrl,
    hslToHex: hslToHex,
    hexToCss: hexToCss,
    hexToRgba: hexToRgba,
    createDefaultAppState: createDefaultAppState,
    createDefaultDisplayPrefs: createDefaultDisplayPrefs,
    encodeSaveSpell: encodeSaveSpell,
    decodeSaveSpell: decodeSaveSpell,
    buildGasBackendScript: buildGasBackendScript,
    getTierMeta: getTierMeta,
    getDeityArchetype: getDeityArchetype,
    getOrbitParamsForTier: getOrbitParamsForTier,
    sanitizeDisplayCap: sanitizeDisplayCap,
    computeCompanionRoster: computeCompanionRoster,
    compareRosterUpgrade: compareRosterUpgrade,
    getCodexCatalog: getCodexCatalog
  };
})(window);
