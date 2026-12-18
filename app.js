/* ==========================================================================
   CHRONOS 4Q — メイン制御・タイマー・2種シールド・通知・GAS同期 (app.js)
   ファイル 6 / 6:
   - ポモドーロ（60+5 / 25+5 / 90+10）＆ ストップウォッチ（計測）
   - 2種のシールド: 就寝シールド（蒼・上限時間）＆ 授業シールド（紫銀・1日7回・50分固定）
   - 実時間独立シミュレーション ＆ アプリ再起動・復帰時の不在精算サマリー通知
   - 任意のブラウザ通知（Web Notification API・iframe/非対応環境安全保護）
   - まとめて時間を記録 ＋ 案B「純粋な総勉強時間」確認カード ＋ 1クリック取消
   - 3進法・無限位取り神格＆守護天使12種族UI ＋ 全種図鑑タブ ＋ 端末同行上限設定
   - 既存Googleドライブ（GAS）完全互換同期・セーブ呪文（C4Q:）・JSON入出力
   - 公開リポジトリ安全設計（URL・合言葉は端末 localStorage のみ保持）
   ========================================================================== */

(function () {
  'use strict';

  const Data = window.ChronosData;
  if (!Data) {
    console.error('[CHRONOS 4Q] data.js が読み込まれていません。');
    return;
  }

  // =========================================================================
  // 1. アプリ状態・タイマー状態・端末設定（公開ソースに秘密情報は一切持たない）
  // =========================================================================
  let appState = Data.createDefaultAppState();
  let displayPrefs = Data.createDefaultDisplayPrefs();

  const timerState = {
    timerType: 'pomodoro', // 'pomodoro' | 'stopwatch'
    isRunning: false,
    mode: 'work',          // 'work' | 'break'
    remainingSeconds: 60 * 60,
    stopwatchElapsedSeconds: 0,
    demoSpeed: false
  };

  const uiState = {
    isCompactMode: false,
    companionTab: 'roster',   // 'roster' | 'codex'
    codexFilter: 'all',       // 'all' | 'angel' | 'deity' | 'super' | 'higher'
    logScope: 'both',         // 'both' | 'seasonOnly'
    logSetsManuallyEdited: false,
    confirmCallback: null,
    celebrationTimerId: null
  };

  // Googleドライブ同期設定（端末の localStorage のみに保存）
  const gasConfig = {
    gasUrl: '',
    secretKey: ''
  };

  let world = null;
  let simClock = null;
  let simulationStarted = false;
  let heartbeatTimerId = null;
  let cloudPushDebounceId = null;
  let lastLogicTickMs = Date.now();
  let lastBackgroundSaveMs = Date.now();
  let lastCloudPushTickMs = Date.now();
  let lastSyncedAtTs = 0;
  let lastCloudPayloadTs = 0;
  let currentActionStateCache = 'abyssPull';
  let hasLocalSavedState = false;
  let hasCompletedInitialCloudCheck = false;
  let dirtyCloudSync = false;
  let isGasSyncing = false;
  let wasSeasonGoalReached = false;
  let lastTimerDomSignature = '';
  let lastProgressDomSignature = '';
  let lastWorldPushMs = 0;

  // =========================================================================
  // 2. DOMショートカット ＆ 音声エンジン（Tone.js 安全ラッパー）
  // =========================================================================
  function $(id) {
    return document.getElementById(id);
  }

  const AudioEngine = {
    ready: false,
    muted: false,
    synth: null,
    async init() {
      if (this.ready || typeof Tone === 'undefined') return;
      try {
        await Tone.start();
        this.synth = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'triangle' },
          envelope: { attack: 0.02, decay: 0.25, sustain: 0.16, release: 0.85 }
        }).toDestination();
        this.synth.volume.value = -10;
        this.ready = true;
      } catch (e) {
        this.ready = false;
      }
    },
    toggleMute() {
      this.muted = !this.muted;
      const onEl = $('icon-audio-on');
      const offEl = $('icon-audio-off');
      if (onEl && offEl) {
        onEl.classList.toggle('hidden', this.muted);
        offEl.classList.toggle('hidden', !this.muted);
      }
      return this.muted;
    },
    play(type) {
      if (!this.ready || this.muted || !this.synth || typeof Tone === 'undefined') return;
      try {
        const now = Tone.now();
        if (type === 'start') {
          this.synth.triggerAttackRelease(['D5', 'A5'], '8n', now);
        } else if (type === 'complete') {
          this.synth.triggerAttackRelease(['D5', 'F#5', 'A5', 'D6'], '4n', now);
        } else if (type === 'shield') {
          this.synth.triggerAttackRelease(['G4', 'D5', 'A5'], '4n', now);
        } else if (type === 'classShield') {
          this.synth.triggerAttackRelease(['A4', 'E5', 'B5'], '4n', now);
        } else if (type === 'taskDone') {
          this.synth.triggerAttackRelease(['F#5', 'C#6'], '16n', now);
        } else if (type === 'evolve') {
          this.synth.triggerAttackRelease(['D5', 'F#5', 'A5', 'D6', 'F#6'], '4n', now);
        } else if (type === 'apotheosis') {
          this.synth.triggerAttackRelease(['C5', 'G5', 'B5', 'D6', 'G6', 'B6'], '2n', now);
        } else if (type === 'major') {
          this.synth.triggerAttackRelease(['C5', 'G5', 'B5', 'D6'], '4n', now);
          this.synth.triggerAttackRelease(['E6', 'G6', 'B6', 'D7'], '2n', now + 0.16);
        }
      } catch (e) {}
    }
  };

  // =========================================================================
  // 3. 任意のブラウザ通知（Web Notification API・安全な隔離実装）
  // =========================================================================
  function isNotificationSupported() {
    try {
      return typeof window !== 'undefined' && 'Notification' in window && typeof window.Notification === 'function';
    } catch (e) {
      return false;
    }
  }

  function updateNotifyStatusUI() {
    const btn = $('btn-toggle-notify');
    const badge = $('notify-status-badge');
    if (!btn || !badge) return;

    if (!isNotificationSupported()) {
      badge.textContent = '非対応';
      btn.className = 'px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono-num font-bold text-slate-500 cursor-not-allowed shrink-0';
      btn.disabled = true;
      return;
    }

    const perm = Notification.permission;
    if (perm === 'denied') {
      displayPrefs.notificationsEnabled = false;
      badge.textContent = 'ブロック';
      btn.className = 'px-3 py-1.5 rounded-xl bg-rose-950/70 border border-rose-500/45 text-xs font-mono-num font-bold text-rose-200 shrink-0';
      return;
    }

    const active = displayPrefs.notificationsEnabled && perm === 'granted';
    badge.textContent = active ? 'ON' : 'OFF';
    btn.className = active
      ? 'px-3 py-1.5 rounded-xl bg-indigo-500/30 border border-indigo-400/65 text-xs font-mono-num font-extrabold text-indigo-100 active:scale-95 transition shrink-0'
      : 'px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-xs font-mono-num font-bold text-slate-300 active:scale-95 transition shrink-0';
  }

  async function toggleBrowserNotifications() {
    if (!isNotificationSupported()) {
      showToast('通知非対応', 'この環境ではブラウザ通知を利用できません');
      return;
    }
    if (displayPrefs.notificationsEnabled && Notification.permission === 'granted') {
      displayPrefs.notificationsEnabled = false;
      saveDisplayPrefs();
      updateNotifyStatusUI();
      showToast('通知OFF', 'ブラウザ通知を無効にしました');
      return;
    }
    try {
      let perm = Notification.permission;
      if (perm === 'default' && typeof Notification.requestPermission === 'function') {
        perm = await Notification.requestPermission();
      }
      if (perm === 'granted') {
        displayPrefs.notificationsEnabled = true;
        saveDisplayPrefs();
        updateNotifyStatusUI();
        showToast('通知ON', '集中完走・休憩終了・授業50分終了・就寝上限を通知します');
        sendBrowserNotification('CHRONOS 4Q', '通知が有効になりました');
      } else {
        displayPrefs.notificationsEnabled = false;
        saveDisplayPrefs();
        updateNotifyStatusUI();
        showToast('許可されませんでした', 'ブラウザまたは埋め込み枠の通知設定を確認してください');
      }
    } catch (e) {
      displayPrefs.notificationsEnabled = false;
      saveDisplayPrefs();
      updateNotifyStatusUI();
      showToast('通知制限', '埋め込み環境ではシステム通知が制限されることがあります');
    }
  }

  function sendBrowserNotification(title, body) {
    if (!displayPrefs.notificationsEnabled || !isNotificationSupported()) return;
    try {
      if (Notification.permission !== 'granted') return;
      const n = new Notification(title, {
        body: String(body || ''),
        tag: 'chronos-4q-event',
        renotify: true
      });
      setTimeout(function () {
        try { n.close(); } catch (e) {}
      }, 6500);
    } catch (e) {}
  }

  // =========================================================================
  // 4. トースト・祝祭バナー・アプリ内確認ダイアログ（alert/confirm完全不使用）
  // =========================================================================
  function showToast(title, message, durationMs) {
    const container = $('toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = 'toast-anim pointer-events-auto glass-hud-gold rounded-2xl px-4 py-2.5 flex items-center gap-2.5 shadow-2xl max-w-full';
    el.innerHTML =
      '<span class="w-2 h-2 rotate-45 bg-amber-300 shrink-0 shadow-[0_0_8px_rgba(251,191,36,0.9)]"></span>' +
      '<div class="min-w-0 text-xs leading-snug">' +
      '<span class="font-extrabold text-amber-200 mr-1.5">' + Data.escapeHtml(title) + '</span>' +
      '<span class="text-slate-100">' + Data.escapeHtml(message) + '</span>' +
      '</div>';
    container.appendChild(el);
    const ms = typeof durationMs === 'number' ? durationMs : 3600;
    setTimeout(function () {
      el.style.opacity = '0';
      el.style.transform = 'translate(-50%, -8px)';
      el.style.transition = 'all 0.25s ease';
      setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el);
      }, 260);
    }, ms);
    while (container.children.length > 3) {
      container.removeChild(container.firstChild);
    }
  }

  function showCelebrationBanner(eyebrow, title, subtitle) {
    const wrap = $('celebration-banner');
    const card = wrap ? wrap.querySelector('.celebration-card') : null;
    if (!wrap || !card) return;
    const eyeEl = $('celebration-eyebrow');
    const titleEl = $('celebration-title');
    const subEl = $('celebration-sub');
    if (eyeEl) eyeEl.textContent = eyebrow || 'ACHIEVED';
    if (titleEl) titleEl.textContent = title || '達成';
    if (subEl) subEl.textContent = subtitle || '';

    wrap.classList.remove('hidden');
    card.classList.remove('celebration-anim');
    // リフローでアニメーションを確実に先頭から再生
    void card.offsetWidth;
    card.classList.add('celebration-anim');

    if (uiState.celebrationTimerId) clearTimeout(uiState.celebrationTimerId);
    uiState.celebrationTimerId = setTimeout(function () {
      wrap.classList.add('hidden');
      card.classList.remove('celebration-anim');
    }, 2850);
  }

  function openConfirmModal(title, message, confirmLabel, onConfirm) {
    const titleEl = $('confirm-modal-title');
    const msgEl = $('confirm-modal-message');
    const okBtn = $('btn-confirm-ok');
    if (titleEl) titleEl.textContent = title;
    if (msgEl) msgEl.textContent = message;
    if (okBtn) okBtn.textContent = confirmLabel || '実行する';
    uiState.confirmCallback = onConfirm;
    const modal = $('confirm-modal');
    if (modal) modal.classList.remove('hidden');
  }

  function closeConfirmModal() {
    uiState.confirmCallback = null;
    const modal = $('confirm-modal');
    if (modal) modal.classList.add('hidden');
  }

  function openModal(id) {
    const m = $(id);
    if (m) m.classList.remove('hidden');
  }

  function closeModal(id) {
    const m = $(id);
    if (m) m.classList.add('hidden');
  }

  // =========================================================================
  // 5. 状態計算ヘルパー ＆ 3Dスナップショット生成
  // =========================================================================
  function clampNetProgress(sec) {
    const targetSec = Math.max(3600, (Number(appState.seasonTargetHours) || 50) * 3600);
    return Math.max(-targetSec * 0.92, Math.min(targetSec * 2.5, Number(sec) || 0));
  }

  function clampDailyProgress(sec) {
    const dailySec = Math.max(900, (Number(appState.dailyTargetMinutes) || 240) * 60);
    return Math.max(-dailySec * 0.92, Math.min(dailySec * 3.0, Number(sec) || 0));
  }

  function getGravityMult() {
    return Math.max(0.5, Number(appState.gravityMultiplier) || 2);
  }

  function getClassShieldRemainingUses() {
    const used = Math.max(0, Math.floor(Number(appState.classShieldUsedToday) || 0));
    return Math.max(0, Data.CLASS_SHIELD_MAX_PER_DAY - used);
  }

  function getClassShieldRemainingSec(nowMs) {
    if (!appState.classShieldActive) return Data.CLASS_SHIELD_DURATION_SEC;
    const start = Number(appState.classShieldStartTs) || (nowMs || Date.now());
    const elapsed = Math.max(0, ((nowMs || Date.now()) - start) / 1000);
    return Math.max(0, Data.CLASS_SHIELD_DURATION_SEC - elapsed);
  }

  function getSleepShieldRemainingHours(nowMs) {
    const limitSec = Math.max(1, Number(appState.sleepLimitHours) || 8) * 3600;
    const start = Number(appState.sleepShieldStartTs) || (nowMs || Date.now());
    const elapsed = Math.max(0, ((nowMs || Date.now()) - start) / 1000);
    return Math.max(0, (limitSec - elapsed) / 3600);
  }

  function resolveCurrentActionState() {
    if (appState.classShieldActive) return 'classShield';
    if (appState.sleepShieldActive) return 'sleepShield';
    if (!timerState.isRunning) return 'abyssPull';
    if (timerState.timerType === 'stopwatch') return 'running';
    return timerState.mode === 'work' ? 'running' : 'breakShield';
  }

  function getCurrentClockText(nowMs) {
    if (appState.classShieldActive) {
      return Data.formatClock(getClassShieldRemainingSec(nowMs));
    }
    if (timerState.timerType === 'stopwatch') {
      return Data.formatStopwatchClock(timerState.stopwatchElapsedSeconds);
    }
    return Data.formatClock(timerState.remainingSeconds);
  }

  function getActiveTaskText() {
    const tasks = Array.isArray(appState.todayTasks) ? appState.todayTasks : [];
    const active = tasks.find(function (t) { return !t.done; });
    return active ? active.text : '';
  }

  function ensureDailyRollover() {
    const todayKey = Data.getLocalDateKey();
    if (appState.lastDateKey !== todayKey) {
      appState.lastDateKey = todayKey;
      appState.dailyFocusSeconds = 0;
      appState.dailyNetSeconds = 0;
      appState.classShieldUsedToday = 0;
      return true;
    }
    return false;
  }

  function buildWorldSnapshot() {
    const dailyTargetSec = Math.max(900, (Number(appState.dailyTargetMinutes) || 240) * 60);
    const seasonTargetSec = Math.max(3600, (Number(appState.seasonTargetHours) || 50) * 3600);
    const netSec = Number(appState.netProgressSeconds) || 0;
    const pureSec = Number(appState.totalFocusSeconds) || 0;
    return {
      actionState: currentActionStateCache,
      dailyRatio: Math.max(-0.92, Math.min(1.0, (Number(appState.dailyNetSeconds) || 0) / dailyTargetSec)),
      seasonNetRatio: Math.max(0, netSec / seasonTargetSec),
      seasonPureRatio: Math.max(0, pureSec / seasonTargetSec),
      activeTaskText: getActiveTaskText(),
      goalTitle: appState.goalTitle || 'あと1ヶ月やり切る',
      judgementDate: appState.judgementDate || Data.getFutureDateKey(30),
      daysRemaining: Data.computeDaysUntilJudgement(appState.judgementDate),
      tasks: Array.isArray(appState.todayTasks) ? appState.todayTasks : [],
      completedTasksCount: Math.max(0, Math.floor(Number(appState.completedTasksCount) || 0)),
      displayCap: Data.sanitizeDisplayCap(displayPrefs.companionCap)
    };
  }

  function syncWorldContent() {
    if (world && world.available) {
      world.refreshContent(buildWorldSnapshot());
    }
  }

  // =========================================================================
  // 6. 永続化・端末表示設定・Googleドライブ（GAS）100%互換同期
  // =========================================================================
  function loadDisplayPrefs() {
    try {
      const raw = Data.safeStorageGet(Data.DISPLAY_PREFS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        displayPrefs.companionCap = Data.sanitizeDisplayCap(parsed.companionCap);
        displayPrefs.notificationsEnabled = Boolean(parsed.notificationsEnabled);
      }
    } catch (e) {
      displayPrefs = Data.createDefaultDisplayPrefs();
    }
    syncCapButtonsUI();
    updateNotifyStatusUI();
  }

  function saveDisplayPrefs() {
    Data.safeStorageSet(Data.DISPLAY_PREFS_KEY, JSON.stringify(displayPrefs));
  }

  function loadGasConfigFromStorage() {
    try {
      const raw = Data.safeStorageGet(Data.GAS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        gasConfig.gasUrl = Data.normalizeGasUrl(parsed.gasUrl || '');
        gasConfig.secretKey = String(parsed.secretKey || '').trim();
      }
    } catch (e) {}

    const urlInput = $('input-gas-url');
    const keyInput = $('input-gas-key');
    if (urlInput) urlInput.value = gasConfig.gasUrl;
    if (keyInput) keyInput.value = gasConfig.secretKey;
    updateGasUrlHint();
    updateCloudStatusUI(gasConfig.gasUrl ? 'ready' : 'local');
  }

  function saveGasConfigToStorage() {
    const urlInput = $('input-gas-url');
    const keyInput = $('input-gas-key');
    gasConfig.gasUrl = Data.normalizeGasUrl(urlInput ? urlInput.value : gasConfig.gasUrl);
    gasConfig.secretKey = (keyInput ? keyInput.value.trim() : gasConfig.secretKey);
    if (urlInput) urlInput.value = gasConfig.gasUrl;
    if (keyInput) keyInput.value = gasConfig.secretKey;
    Data.safeStorageSet(Data.GAS_STORAGE_KEY, JSON.stringify(gasConfig));
    updateGasUrlHint();
  }

  function updateGasUrlHint() {
    const hint = $('gas-url-hint');
    if (!hint) return;
    if (gasConfig.gasUrl && gasConfig.gasUrl.endsWith('/dev')) {
      hint.textContent = '警告: 末尾が /dev になっています。デプロイ完了画面の /exec URL を使用してください。';
      hint.className = 'text-[10px] text-rose-400 font-bold mt-1';
    } else {
      hint.textContent = '複数アカウントURL（/u/1/等）は自動補正されます。アクセス権は必ず「全員」にしてください。';
      hint.className = 'text-[10px] text-slate-400 mt-1';
    }
  }

  function updateCloudStatusUI(status, customLabel) {
    const iconEl = $('cloud-status-icon');
    const labelEl = $('cloud-status-label');
    const detailEl = $('drive-sync-detail-status');
    const metaEl = $('last-sync-meta');

    if (status === 'syncing') {
      if (iconEl) iconEl.className = 'flex items-center text-sky-300 animate-pulse';
      if (labelEl) labelEl.textContent = '同期中';
      if (detailEl) detailEl.textContent = '通信中...';
    } else if (status === 'synced') {
      const timeStr = new Date().toLocaleTimeString('ja-JP');
      if (lastSyncedAtTs <= 0) lastSyncedAtTs = Date.now();
      if (iconEl) iconEl.className = 'flex items-center text-emerald-300';
      if (labelEl) labelEl.textContent = '同期済';
      if (detailEl) detailEl.textContent = customLabel || ('同期済 (' + timeStr + ')');
      if (metaEl) metaEl.textContent = '最終同期: ' + new Date(lastSyncedAtTs).toLocaleTimeString('ja-JP');
    } else if (status === 'error') {
      if (iconEl) iconEl.className = 'flex items-center text-rose-400';
      if (labelEl) labelEl.textContent = 'エラー';
      if (detailEl) detailEl.textContent = customLabel || 'URL・合言葉を確認';
    } else if (status === 'ready') {
      if (iconEl) iconEl.className = 'flex items-center text-sky-300';
      if (labelEl) labelEl.textContent = '連携済';
      if (detailEl) detailEl.textContent = 'URL設定済';
      if (metaEl && !lastSyncedAtTs) metaEl.textContent = '起動時にドライブへ接続します';
    } else {
      if (iconEl) iconEl.className = 'flex items-center text-amber-300';
      if (labelEl) labelEl.textContent = '同期';
      if (detailEl) detailEl.textContent = '端末保存';
      if (metaEl) metaEl.textContent = '未同期（端末内保存のみ）';
    }
  }

  function buildSavePayload() {
    return {
      version: 4,
      appState: Object.assign({}, appState, {
        manualLogs: Array.isArray(appState.manualLogs) ? appState.manualLogs.slice(0, 20) : []
      }),
      timerState: {
        timerType: timerState.timerType === 'stopwatch' ? 'stopwatch' : 'pomodoro',
        isRunning: Boolean(timerState.isRunning),
        mode: timerState.mode === 'break' ? 'break' : 'work',
        remainingSeconds: Math.max(0, Number(timerState.remainingSeconds) || appState.workDurationMin * 60),
        stopwatchElapsedSeconds: Math.max(0, Number(timerState.stopwatchElapsedSeconds) || 0)
      }
    };
  }

  function scheduleCloudPushDebounced() {
    if (!gasConfig.gasUrl || !gasConfig.secretKey || !hasCompletedInitialCloudCheck) return;
    if (cloudPushDebounceId) clearTimeout(cloudPushDebounceId);
    cloudPushDebounceId = setTimeout(function () {
      if (!isGasSyncing && dirtyCloudSync) pushToGoogleDrive(false);
    }, 1200);
  }

  function saveState(markCloudDirty) {
    if (markCloudDirty) {
      appState.savedAtTimestamp = Date.now();
      dirtyCloudSync = true;
      hasLocalSavedState = true;
    } else if (hasLocalSavedState && (timerState.isRunning || appState.sleepShieldActive || appState.classShieldActive)) {
      appState.savedAtTimestamp = Date.now();
    }
    if (!hasLocalSavedState && !markCloudDirty) return;
    Data.safeStorageSet(Data.STORAGE_KEY, JSON.stringify(buildSavePayload()));
    if (markCloudDirty) scheduleCloudPushDebounced();
  }

  function applyLoadedPayload(rawPayload, isSilent, resetTickAnchor) {
    const incomingState = (rawPayload && rawPayload.appState) ? rawPayload.appState : (rawPayload || {});
    const incomingTimer = (rawPayload && rawPayload.timerState) ? rawPayload.timerState : null;
    const defaults = Data.createDefaultAppState();

    appState = Object.assign({}, defaults, incomingState, {
      seasonTargetHours: Math.max(1, Number(incomingState.seasonTargetHours) || defaults.seasonTargetHours),
      dailyTargetMinutes: Math.max(15, Number(incomingState.dailyTargetMinutes) || defaults.dailyTargetMinutes),
      workDurationMin: Math.max(1, Number(incomingState.workDurationMin) || defaults.workDurationMin),
      breakDurationMin: Math.max(1, Number(incomingState.breakDurationMin) || defaults.breakDurationMin),
      gravityMultiplier: Math.max(0.5, Number(incomingState.gravityMultiplier) || 2),
      sleepLimitHours: Math.max(1, Number(incomingState.sleepLimitHours) || 8),
      // 既存セーブに新フィールド（授業シールド）が無くても安全補完
      classShieldActive: Boolean(incomingState.classShieldActive),
      classShieldStartTs: incomingState.classShieldStartTs ? Number(incomingState.classShieldStartTs) : null,
      classShieldUsedToday: Math.max(0, Math.floor(Number(incomingState.classShieldUsedToday) || 0)),
      completedTasksCount: typeof incomingState.completedTasksCount === 'number'
        ? Math.max(0, Math.floor(incomingState.completedTasksCount))
        : (Array.isArray(incomingState.todayTasks) ? incomingState.todayTasks.filter(function (t) { return t.done; }).length : 0),
      manualLogs: Array.isArray(incomingState.manualLogs) ? incomingState.manualLogs.slice(0, 20) : [],
      todayTasks: Array.isArray(incomingState.todayTasks) ? incomingState.todayTasks : defaults.todayTasks
    });

    if (incomingTimer) {
      timerState.timerType = incomingTimer.timerType === 'stopwatch' ? 'stopwatch' : 'pomodoro';
      timerState.isRunning = Boolean(incomingTimer.isRunning);
      timerState.mode = incomingTimer.mode === 'break' ? 'break' : 'work';
      timerState.remainingSeconds = Math.max(0, Number(incomingTimer.remainingSeconds) || appState.workDurationMin * 60);
      timerState.stopwatchElapsedSeconds = Math.max(0, Number(incomingTimer.stopwatchElapsedSeconds) || 0);
    } else {
      timerState.timerType = 'pomodoro';
      timerState.remainingSeconds = appState.workDurationMin * 60;
      timerState.stopwatchElapsedSeconds = 0;
    }

    if (resetTickAnchor) {
      const savedTs = Number(appState.savedAtTimestamp) || 0;
      const now = Date.now();
      // 最大7日間（604,800秒）まで遡って精算できるようにアンカーを設定
      lastLogicTickMs = savedTs > 0 && savedTs <= now ? Math.max(now - 604800000, savedTs) : now;
    }

    const seasonTargetSec = Math.max(3600, (Number(appState.seasonTargetHours) || 50) * 3600);
    wasSeasonGoalReached = (Number(appState.netProgressSeconds) || 0) >= seasonTargetSec;

    currentActionStateCache = resolveCurrentActionState();
    syncPresetButtonsUI();
    renderSignboardTaskList();
    updateTimerUI(currentActionStateCache, Date.now());
    updateProgressUI();
    syncWorldContent();
    if (hasLocalSavedState) Data.safeStorageSet(Data.STORAGE_KEY, JSON.stringify(buildSavePayload()));
    if (!isSilent) showToast('復元完了', 'セーブデータを読み込みました');
  }

  async function pushToGoogleDrive(manual) {
    if (!gasConfig.gasUrl || !gasConfig.secretKey || isGasSyncing) return;
    if (!manual && !hasCompletedInitialCloudCheck) return;
    isGasSyncing = true;
    updateCloudStatusUI('syncing');
    const payload = buildSavePayload();
    const payloadStr = JSON.stringify(payload);
    try {
      let data = null;
      try {
        // ※ keepalive: true は GAS の 302 リダイレクトで失敗するため絶対に付けない
        const res = await fetch(gasConfig.gasUrl, {
          method: 'POST',
          redirect: 'follow',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ key: gasConfig.secretKey, payload: payload })
        });
        data = await res.json();
      } catch (postErr) {
        const sep = gasConfig.gasUrl.includes('?') ? '&' : '?';
        const fallbackUrl = gasConfig.gasUrl + sep + 'action=save&key=' + encodeURIComponent(gasConfig.secretKey) + '&payload=' + encodeURIComponent(payloadStr) + '&t=' + Date.now();
        if (fallbackUrl.length < 7800) {
          const getRes = await fetch(fallbackUrl, { redirect: 'follow' });
          data = await getRes.json();
        } else {
          throw postErr;
        }
      }

      if (data && data.ok) {
        hasCompletedInitialCloudCheck = true;
        dirtyCloudSync = false;
        lastSyncedAtTs = Date.now();
        lastCloudPayloadTs = payload.appState.savedAtTimestamp || lastSyncedAtTs;
        lastCloudPushTickMs = lastSyncedAtTs;
        updateCloudStatusUI('synced');
        if (manual) showToast('同期完了', 'Googleドライブに上書き保存しました');
      } else {
        updateCloudStatusUI('error', data && data.error ? data.error : '保存エラー');
        if (manual) showToast('同期エラー', (data && data.error) ? data.error : '合言葉・URLを確認してください');
      }
    } catch (err) {
      updateCloudStatusUI('error', '通信/CORSエラー');
      if (manual) showToast('通信失敗', 'URL末尾が /exec か、アクセス権「全員」かを確認してください');
    } finally {
      isGasSyncing = false;
    }
  }

  async function pullFromGoogleDrive(silent, autoCreateIfMissing, forceOverwriteLocal) {
    if (!gasConfig.gasUrl || !gasConfig.secretKey || isGasSyncing) return;
    isGasSyncing = true;
    if (!silent) updateCloudStatusUI('syncing');
    let needPushAfter = false;
    const hadPendingLocalChanges = dirtyCloudSync;
    const isInitialCheck = !hasCompletedInitialCloudCheck;
    try {
      const sep = gasConfig.gasUrl.includes('?') ? '&' : '?';
      const url = gasConfig.gasUrl + sep + 'action=load&key=' + encodeURIComponent(gasConfig.secretKey) + '&t=' + Date.now();
      const res = await fetch(url, { redirect: 'follow' });
      const data = await res.json();
      if (data && data.ok) {
        hasCompletedInitialCloudCheck = true;
        if (data.exists && data.payload) {
          const remoteState = data.payload.appState ? data.payload.appState : data.payload;
          const remoteTs = Number(remoteState.savedAtTimestamp) || 0;
          const localTs = Number(appState.savedAtTimestamp) || 0;
          const compareBaseTs = hasLocalSavedState ? Math.max(lastCloudPayloadTs, localTs) : lastCloudPayloadTs;
          const isRemoteNewer = remoteTs > compareBaseTs + 1500;
          const isLocalStrictlyNewer = hasLocalSavedState && localTs > remoteTs + 2000;
          const isActiveLocalSession = timerState.isRunning || appState.sleepShieldActive || appState.classShieldActive;

          // 初回 localStorage が空の環境では絶対に 0h00m で上書きせずドライブから復元
          const shouldApplyRemote = forceOverwriteLocal
            || !silent
            || (!hasLocalSavedState && !hadPendingLocalChanges)
            || (!hadPendingLocalChanges && isRemoteNewer && (isInitialCheck || !isActiveLocalSession));

          if (shouldApplyRemote) {
            hasLocalSavedState = true;
            applyLoadedPayload(data.payload, true, true);
            lastSyncedAtTs = Date.now();
            lastCloudPayloadTs = remoteTs || lastSyncedAtTs;
            dirtyCloudSync = false;
            updateCloudStatusUI('synced', 'ドライブ同期済');
            if (!silent) showToast('引き継ぎ完了', 'Googleドライブの既存データを読み込みました');
            else if (isRemoteNewer && !isInitialCheck) showToast('自動同期', '他端末の最新データを反映しました');
            // クラウド復元後にも閉じていた経過時間を精算して通知する
            tickSimulation(Date.now(), true);
          } else if (hadPendingLocalChanges || (isInitialCheck && isLocalStrictlyNewer)) {
            needPushAfter = true;
            lastSyncedAtTs = Date.now();
            updateCloudStatusUI('synced');
          } else {
            lastSyncedAtTs = Date.now();
            lastCloudPayloadTs = Math.max(lastCloudPayloadTs, remoteTs);
            updateCloudStatusUI('synced');
          }
        } else {
          needPushAfter = autoCreateIfMissing || hadPendingLocalChanges;
          updateCloudStatusUI('synced', needPushAfter ? '新規保存中...' : 'ドライブ未保存');
          if (!silent && !autoCreateIfMissing) {
            showToast('未保存', 'ドライブにまだセーブがありません。「上書き保存」で作成できます');
          }
        }
      } else {
        updateCloudStatusUI('error', data && data.error ? data.error : '読込エラー');
        if (!silent) showToast('読込エラー', (data && data.error) ? data.error : '合言葉を確認してください');
      }
    } catch (err) {
      updateCloudStatusUI('error', '通信/CORSエラー');
      if (!silent) showToast('通信失敗', 'URL末尾が /exec か、アクセス権「全員」かを確認してください');
    } finally {
      isGasSyncing = false;
    }
    if (needPushAfter) await pushToGoogleDrive(!silent && !hadPendingLocalChanges);
  }

  function refreshGasCodePreview() {
    const box = $('gas-code-preview');
    const keyInput = $('input-gas-key');
    if (box) box.value = Data.buildGasBackendScript(keyInput ? keyInput.value.trim() : gasConfig.secretKey);
  }

  function loadInitialState() {
    loadDisplayPrefs();
    loadGasConfigFromStorage();
    try {
      const raw = Data.safeStorageGet(Data.STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        hasLocalSavedState = true;
        applyLoadedPayload(parsed, true, true);
        return;
      }
    } catch (e) {}

    hasLocalSavedState = false;
    ensureDailyRollover();
    currentActionStateCache = resolveCurrentActionState();
    syncPresetButtonsUI();
    renderSignboardTaskList();
    updateTimerUI(currentActionStateCache, Date.now());
    updateProgressUI();
  }

  // =========================================================================
  // 7. UI レンダリング（タイマー / 2種シールド / 純粋勉強時間 / 3進法図鑑）
  // =========================================================================
  function syncPresetButtonsUI() {
    const isSw = timerState.timerType === 'stopwatch';
    document.querySelectorAll('.preset-btn').forEach(function (btn) {
      const w = parseInt(btn.dataset.work, 10);
      const b = parseInt(btn.dataset.break, 10);
      btn.classList.toggle('preset-btn-active', !isSw && w === appState.workDurationMin && b === appState.breakDurationMin);
    });
    const swBtn = $('btn-mode-stopwatch');
    if (swBtn) {
      swBtn.className = isSw
        ? 'px-2.5 py-1 rounded-lg font-bold bg-sky-400 text-slate-950 transition flex items-center gap-1 whitespace-nowrap shadow-sm'
        : 'px-2.5 py-1 rounded-lg font-semibold text-slate-400 hover:text-sky-200 transition flex items-center gap-1 whitespace-nowrap';
    }
  }

  function syncCapButtonsUI() {
    const cap = Data.sanitizeDisplayCap(displayPrefs.companionCap);
    document.querySelectorAll('.cap-btn').forEach(function (btn) {
      btn.classList.toggle('cap-btn-active', parseInt(btn.dataset.companionCap, 10) === cap);
    });
  }

  function updateTimerUI(actionState, nowMs) {
    const ts = nowMs || Date.now();
    const isSw = timerState.timerType === 'stopwatch';
    const remClassUses = getClassShieldRemainingUses();
    const clockStr = getCurrentClockText(ts);
    const gm = getGravityMult();
    const remSleepH = actionState === 'sleepShield' ? getSleepShieldRemainingHours(ts).toFixed(1) : '';
    const domSig = [
      actionState, clockStr, isSw ? 1 : 0, timerState.isRunning ? 1 : 0,
      remClassUses, gm.toFixed(1), appState.workDurationMin, appState.breakDurationMin,
      remSleepH, timerState.stopwatchElapsedSeconds > 0 ? 1 : 0
    ].join('|');

    if (domSig === lastTimerDomSignature) return;
    lastTimerDomSignature = domSig;

    const display = $('timer-display');
    const miniText = $('mini-timer-text');
    if (display) display.textContent = clockStr;
    if (miniText) miniText.textContent = clockStr;

    const toggleText = $('btn-toggle-text');
    const miniToggle = $('mini-btn-toggle');
    const iconPlay = $('icon-play');
    const iconPause = $('icon-pause');
    const sleepText = $('sleep-btn-text');
    const sleepBtn = $('btn-sleep-shield');
    const classBtn = $('btn-class-shield');
    const classLabel = $('class-shield-label');
    const classCountEl = $('class-shield-count');
    const miniClassBtn = $('mini-btn-class');
    const miniClassCount = $('mini-class-count');
    const settingsClassStatus = $('settings-class-status');

    const pausedLabel = isSw && timerState.stopwatchElapsedSeconds > 0 ? 'RESUME' : 'RUN';
    if (toggleText) toggleText.textContent = timerState.isRunning ? 'PAUSE' : pausedLabel;
    if (miniToggle) miniToggle.textContent = timerState.isRunning ? 'PAUSE' : 'RUN';
    if (iconPlay) iconPlay.classList.toggle('hidden', timerState.isRunning);
    if (iconPause) iconPause.classList.toggle('hidden', !timerState.isRunning);

    if (sleepText) sleepText.textContent = appState.sleepShieldActive ? 'WAKE' : 'SLEEP';
    if (sleepBtn) sleepBtn.classList.toggle('is-active', Boolean(appState.sleepShieldActive));

    // 授業シールド（1日7回・50分固定）のUI反映
    if (classCountEl) classCountEl.textContent = remClassUses + '/' + Data.CLASS_SHIELD_MAX_PER_DAY;
    if (miniClassCount) miniClassCount.textContent = String(remClassUses);
    if (classLabel) classLabel.textContent = appState.classShieldActive ? '解除' : (remClassUses > 0 ? 'CLASS' : '終了');
    if (classBtn) {
      classBtn.classList.toggle('is-active', Boolean(appState.classShieldActive));
      classBtn.disabled = !appState.classShieldActive && remClassUses <= 0;
    }
    if (miniClassBtn) {
      miniClassBtn.disabled = !appState.classShieldActive && remClassUses <= 0;
      miniClassBtn.style.opacity = (!appState.classShieldActive && remClassUses <= 0) ? '0.4' : '1';
    }
    if (settingsClassStatus) {
      settingsClassStatus.textContent = appState.classShieldActive
        ? '授業シールド: 発動中（残り ' + Data.formatClock(getClassShieldRemainingSec(ts)) + ' / 本日残 ' + remClassUses + '回）'
        : '授業シールド: 本日 残り ' + remClassUses + ' / ' + Data.CLASS_SHIELD_MAX_PER_DAY + ' 回（50分固定）';
    }

    const phaseBadge = $('phase-badge');
    const subtext = $('timer-subtext');
    const miniDot = $('mini-status-dot');
    const vignetteEl = $('status-vignette');
    const ichibyoCard = $('ichibyo-card');
    const gravityIconWrap = $('gravity-icon-wrap');
    const gravityRate = $('gravity-rate-label');
    const gravityBadge = $('gravity-state-badge');
    const summaryText = $('ichibyo-summary-text');

    if (gravityRate) {
      gravityRate.textContent = actionState === 'running'
        ? '+1.0x'
        : (actionState === 'abyssPull' ? '-' + gm.toFixed(1) + 'x' : '0.0x');
    }

    if (actionState === 'running') {
      if (phaseBadge) {
        phaseBadge.textContent = isSw ? 'STOPWATCH · UP' : ('FOCUS · ' + appState.workDurationMin + 'M');
        phaseBadge.className = isSw
          ? 'px-2.5 py-1 rounded-full text-[11px] font-mono-num font-extrabold tracking-wider bg-sky-500/20 text-sky-200 border border-sky-400/45 whitespace-nowrap'
          : 'px-2.5 py-1 rounded-full text-[11px] font-mono-num font-extrabold tracking-wider bg-amber-500/20 text-amber-200 border border-amber-400/45 whitespace-nowrap';
      }
      if (subtext) {
        subtext.textContent = isSw ? 'ELAPSED · ASCENDING +1.0x' : 'ASCENDING +1.0x';
        subtext.className = isSw
          ? 'text-[11px] font-mono-num text-sky-300 mt-1 font-bold tracking-wider whitespace-nowrap'
          : 'text-[11px] font-mono-num text-amber-300 mt-1 font-bold tracking-wider whitespace-nowrap';
      }
      if (miniDot) miniDot.className = isSw ? 'w-2.5 h-2.5 rounded-full bg-sky-400 animate-ping' : 'w-2.5 h-2.5 rounded-full bg-amber-400 animate-ping';
      if (vignetteEl) vignetteEl.className = 'fixed inset-0 pointer-events-none z-10 transition-opacity duration-700 vignette-focus';
      if (ichibyoCard) ichibyoCard.className = 'sm:col-span-5 pointer-events-auto glass-hud-focus rounded-2xl px-3.5 py-2 flex flex-col justify-center transition-all duration-300';
      if (gravityIconWrap) gravityIconWrap.className = 'flex items-center text-amber-300 shrink-0';
      if (gravityRate) gravityRate.className = 'text-amber-300 font-extrabold shrink-0';
      if (gravityBadge) {
        gravityBadge.textContent = 'ASCEND';
        gravityBadge.className = 'px-2 py-0.5 rounded font-mono-num text-[10px] font-extrabold bg-amber-500/20 text-amber-200 border border-amber-400/45 shrink-0';
      }
      if (summaryText) summaryText.textContent = isSw ? '計測中・聖域へ前進' : '聖域へ前進中';
    } else if (actionState === 'classShield') {
      if (phaseBadge) {
        phaseBadge.textContent = 'CLASS · ' + clockStr;
        phaseBadge.className = 'px-2.5 py-1 rounded-full text-[11px] font-mono-num font-extrabold tracking-wider bg-indigo-500/25 text-indigo-100 border border-violet-400/55 whitespace-nowrap';
      }
      if (subtext) {
        subtext.textContent = 'CLASS SHIELD · 0.0x · 残 ' + remClassUses + '/' + Data.CLASS_SHIELD_MAX_PER_DAY;
        subtext.className = 'text-[11px] font-mono-num text-indigo-200 mt-1 font-bold tracking-wider whitespace-nowrap';
      }
      if (miniDot) miniDot.className = 'w-2.5 h-2.5 rounded-full bg-violet-400';
      if (vignetteEl) vignetteEl.className = 'fixed inset-0 pointer-events-none z-10 transition-opacity duration-700 vignette-class';
      if (ichibyoCard) ichibyoCard.className = 'sm:col-span-5 pointer-events-auto glass-hud-class rounded-2xl px-3.5 py-2 flex flex-col justify-center transition-all duration-300';
      if (gravityIconWrap) gravityIconWrap.className = 'flex items-center text-violet-300 shrink-0';
      if (gravityRate) gravityRate.className = 'text-violet-200 font-extrabold shrink-0';
      if (gravityBadge) {
        gravityBadge.textContent = 'CLASS ' + remClassUses + '/' + Data.CLASS_SHIELD_MAX_PER_DAY;
        gravityBadge.className = 'px-2 py-0.5 rounded font-mono-num text-[10px] font-extrabold bg-indigo-500/25 text-indigo-100 border border-violet-400/50 shrink-0';
      }
      if (summaryText) summaryText.textContent = '授業結界で保護中';
    } else if (actionState === 'breakShield') {
      if (phaseBadge) {
        phaseBadge.textContent = 'SHIELD · ' + appState.breakDurationMin + 'M';
        phaseBadge.className = 'px-2.5 py-1 rounded-full text-[11px] font-mono-num font-extrabold tracking-wider bg-emerald-500/20 text-emerald-200 border border-emerald-400/45 whitespace-nowrap';
      }
      if (subtext) {
        subtext.textContent = 'SHIELDED 0.0x';
        subtext.className = 'text-[11px] font-mono-num text-emerald-300 mt-1 font-bold tracking-wider whitespace-nowrap';
      }
      if (miniDot) miniDot.className = 'w-2.5 h-2.5 rounded-full bg-emerald-400';
      if (vignetteEl) vignetteEl.className = 'fixed inset-0 pointer-events-none z-10 transition-opacity duration-700 vignette-break';
      if (ichibyoCard) ichibyoCard.className = 'sm:col-span-5 pointer-events-auto glass-hud-break rounded-2xl px-3.5 py-2 flex flex-col justify-center transition-all duration-300';
      if (gravityIconWrap) gravityIconWrap.className = 'flex items-center text-emerald-300 shrink-0';
      if (gravityRate) gravityRate.className = 'text-emerald-300 font-extrabold shrink-0';
      if (gravityBadge) {
        gravityBadge.textContent = 'SHIELD';
        gravityBadge.className = 'px-2 py-0.5 rounded font-mono-num text-[10px] font-extrabold bg-emerald-500/20 text-emerald-200 border border-emerald-400/40 shrink-0';
      }
      if (summaryText) summaryText.textContent = '休憩結界で保護中';
    } else if (actionState === 'sleepShield') {
      if (phaseBadge) {
        phaseBadge.textContent = 'AEGIS · ' + remSleepH + 'H';
        phaseBadge.className = 'px-2.5 py-1 rounded-full text-[11px] font-mono-num font-extrabold tracking-wider bg-sky-500/20 text-sky-200 border border-sky-400/45 whitespace-nowrap';
      }
      if (subtext) {
        subtext.textContent = 'AEGIS REM ' + remSleepH + 'h';
        subtext.className = 'text-[11px] font-mono-num text-sky-300 mt-1 font-bold tracking-wider whitespace-nowrap';
      }
      if (miniDot) miniDot.className = 'w-2.5 h-2.5 rounded-full bg-sky-400';
      if (vignetteEl) vignetteEl.className = 'fixed inset-0 pointer-events-none z-10 transition-opacity duration-700 vignette-sleep';
      if (ichibyoCard) ichibyoCard.className = 'sm:col-span-5 pointer-events-auto glass-hud-sleep rounded-2xl px-3.5 py-2 flex flex-col justify-center transition-all duration-300';
      if (gravityIconWrap) gravityIconWrap.className = 'flex items-center text-sky-300 shrink-0';
      if (gravityRate) gravityRate.className = 'text-sky-300 font-extrabold shrink-0';
      if (gravityBadge) {
        gravityBadge.textContent = 'AEGIS ' + remSleepH + 'h';
        gravityBadge.className = 'px-2 py-0.5 rounded font-mono-num text-[10px] font-extrabold bg-sky-500/25 text-sky-200 border border-sky-400/45 shrink-0';
      }
      if (summaryText) summaryText.textContent = '就寝結界を展開中';
    } else {
      if (phaseBadge) {
        phaseBadge.textContent = (isSw ? 'SW · -' : 'PULL · -') + gm.toFixed(1) + 'X';
        phaseBadge.className = 'px-2.5 py-1 rounded-full text-[11px] font-mono-num font-extrabold tracking-wider bg-rose-500/25 text-rose-200 border border-rose-400/50 animate-pulse whitespace-nowrap';
      }
      if (subtext) {
        subtext.textContent = (isSw ? 'STOPWATCH PAUSED · -' : 'ABYSS PULL -') + gm.toFixed(1) + 'x';
        subtext.className = 'text-[11px] font-mono-num text-rose-300 mt-1 font-bold tracking-wider whitespace-nowrap';
      }
      if (miniDot) miniDot.className = 'w-2.5 h-2.5 rounded-full bg-rose-500 animate-ping';
      if (vignetteEl) vignetteEl.className = 'fixed inset-0 pointer-events-none z-10 transition-opacity duration-700 vignette-abyss';
      if (ichibyoCard) ichibyoCard.className = 'sm:col-span-5 pointer-events-auto glass-hud-abyss rounded-2xl px-3.5 py-2 flex flex-col justify-center transition-all duration-300';
      if (gravityIconWrap) gravityIconWrap.className = 'flex items-center text-rose-400 shrink-0';
      if (gravityRate) gravityRate.className = 'text-rose-300 font-extrabold shrink-0';
      if (gravityBadge) {
        gravityBadge.textContent = '-' + gm.toFixed(1) + 'x';
        gravityBadge.className = 'px-2 py-0.5 rounded font-mono-num text-[10px] font-extrabold bg-rose-500/25 text-rose-200 border border-rose-400/45 shrink-0';
      }
      if (summaryText) summaryText.textContent = '停止で引き戻し中';
    }
  }

  function updateProgressUI() {
    const dailyTargetSec = Math.max(900, (Number(appState.dailyTargetMinutes) || 240) * 60);
    const dailyNet = Number(appState.dailyNetSeconds) || 0;
    const seasonTargetSec = Math.max(3600, (Number(appState.seasonTargetHours) || 50) * 3600);
    const seasonNet = Number(appState.netProgressSeconds) || 0;
    const seasonPure = Number(appState.totalFocusSeconds) || 0;
    const daysRem = Data.computeDaysUntilJudgement(appState.judgementDate);
    const tasksArr = Array.isArray(appState.todayTasks) ? appState.todayTasks : [];
    const doneCount = tasksArr.filter(function (t) { return t.done; }).length;
    const remCount = tasksArr.length - doneCount;
    const activeTaskText = getActiveTaskText();

    const pSig = [
      Math.floor(dailyNet / 15), dailyTargetSec,
      Math.floor(seasonNet / 15), Math.floor(seasonPure / 15), seasonTargetSec,
      appState.completedPomodoros, daysRem, appState.goalTitle,
      tasksArr.length, doneCount, activeTaskText,
      appState.completedTasksCount, displayPrefs.companionCap
    ].join('|');

    // 100% 目標到達フラッシュの立ち上がり検知
    const reachedNow = seasonNet >= seasonTargetSec;
    if (simulationStarted && reachedNow && !wasSeasonGoalReached) {
      showCelebrationBanner('MONTH GOAL 100%', '1ヶ月目標を達成しました！', Data.formatHoursMinutes(seasonNet) + ' 到達');
      if (world && world.available) world.triggerEvolutionBurst('major');
      AudioEngine.play('major');
      sendBrowserNotification('CHRONOS 4Q — 目標達成！', '1ヶ月目標（100%）に到達しました！');
    }
    wasSeasonGoalReached = reachedNow;

    if (pSig === lastProgressDomSignature) return;
    lastProgressDomSignature = pSig;

    const dailyPctRaw = (dailyNet / dailyTargetSec) * 100;
    const dailyPctBar = Math.max(0, Math.min(100, dailyPctRaw));
    if ($('today-progress-text')) $('today-progress-text').textContent = Data.formatHoursMinutes(dailyNet) + ' / ' + Data.formatHoursMinutes(dailyTargetSec);
    if ($('today-percent-text')) $('today-percent-text').textContent = dailyPctRaw.toFixed(1) + '%';
    if ($('today-track-fill')) $('today-track-fill').style.width = dailyPctBar + '%';
    if ($('today-sets-label')) $('today-sets-label').textContent = (appState.completedPomodoros || 0) + ' SET';

    const seasonPctRaw = (seasonNet / seasonTargetSec) * 100;
    const seasonPctBar = Math.max(0, Math.min(100, seasonPctRaw));
    const purePctBar = Math.max(0, Math.min(100, (seasonPure / seasonTargetSec) * 100));
    if ($('season-progress-text')) $('season-progress-text').textContent = Data.formatHoursMinutes(seasonNet) + ' / ' + Data.formatHoursMinutes(seasonTargetSec);
    if ($('season-percent-text')) $('season-percent-text').textContent = seasonPctRaw.toFixed(1) + '%';
    if ($('season-track-fill')) $('season-track-fill').style.width = seasonPctBar + '%';
    if ($('season-runner-marker')) $('season-runner-marker').style.left = seasonPctBar + '%';
    if ($('season-pure-marker')) $('season-pure-marker').style.left = purePctBar + '%';
    if ($('season-star-goal')) $('season-star-goal').classList.toggle('goal-reached', reachedNow);

    if ($('header-goal-subtitle')) $('header-goal-subtitle').textContent = appState.goalTitle || 'あと1ヶ月やり切る';
    if ($('signboard-modal-goal-title')) $('signboard-modal-goal-title').textContent = appState.goalTitle || 'あと1ヶ月やり切る';
    if ($('judgement-days-badge')) $('judgement-days-badge').textContent = '残 ' + daysRem + '日';

    const badgeEl = $('header-task-badge');
    if (badgeEl) {
      badgeEl.textContent = String(remCount);
      badgeEl.style.display = remCount > 0 ? 'inline-block' : 'none';
    }
    if ($('quest-completion-pill')) $('quest-completion-pill').textContent = doneCount + ' / ' + tasksArr.length + ' 達成';
    if ($('season-active-task-text')) {
      $('season-active-task-text').textContent = activeTaskText || (tasksArr.length > 0 ? '本日の誓約達成' : '誓約タスク未設定');
    }

    const roster = Data.computeCompanionRoster(appState.completedTasksCount || 0, displayPrefs.companionCap);
    const wingSvg = $('icon-companion-wing');
    const crownSvg = $('icon-companion-crown');
    const compLabel = $('header-companion-label');
    const altarMini = $('altar-companion-mini-status');
    if (wingSvg && crownSvg && compLabel) {
      if (roster.deityCount > 0) {
        wingSvg.classList.add('hidden');
        crownSvg.classList.remove('hidden');
        const highestTier = roster.maxTier;
        const tShort = Data.getTierMeta(highestTier).shortLabel;
        compLabel.textContent = roster.angels.length > 0
          ? (tShort + ' · ' + (roster.deityCount + roster.angels.length) + '体')
          : (tShort + ' ×' + roster.deityCount);
      } else {
        wingSvg.classList.remove('hidden');
        crownSvg.classList.add('hidden');
        const topStage = roster.angels.length > 0 ? Math.max.apply(null, roster.angels.map(function (a) { return a.stage; })) : 1;
        compLabel.textContent = roster.angels.length + '体 Lv.' + topStage;
      }
    }
    if (altarMini) {
      altarMini.textContent = roster.deityCount > 0
        ? ('神格' + roster.deityCount + '柱 / 天使' + roster.angels.length + '体')
        : ('守護天使' + roster.angels.length + '体 (覚醒' + roster.awakenedInCycle + '/3)');
    }

    // 記録モーダル表示中は純粋勉強時間カードもリアルタイム追従
    const logModal = $('log-time-modal');
    if (logModal && !logModal.classList.contains('hidden')) {
      updatePureStudyCard();
    }
  }

  function updatePureStudyCard() {
    const seasonTargetSec = Math.max(3600, (Number(appState.seasonTargetHours) || 50) * 3600);
    const pureTotal = Math.max(0, Number(appState.totalFocusSeconds) || 0);
    const pureToday = Math.max(0, Number(appState.dailyFocusSeconds) || 0);
    const netTotal = Number(appState.netProgressSeconds) || 0;
    const purePctRaw = (pureTotal / seasonTargetSec) * 100;
    const netPctBar = Math.max(0, Math.min(100, (netTotal / seasonTargetSec) * 100));
    const purePctBar = Math.max(0, Math.min(100, purePctRaw));
    const diffSec = netTotal - pureTotal;

    if ($('pure-total-time')) $('pure-total-time').textContent = Data.formatHoursMinutes(pureTotal);
    if ($('pure-month-rate')) $('pure-month-rate').textContent = purePctRaw.toFixed(1) + '%';
    if ($('pure-today-time')) $('pure-today-time').textContent = Data.formatHoursMinutes(pureToday);
    if ($('pure-vs-net-diff')) {
      $('pure-vs-net-diff').textContent = Math.abs(diffSec) < 60 ? '0h00m' : Data.formatHoursMinutes(diffSec);
      $('pure-vs-net-diff').className = diffSec < -60 ? 'font-bold text-rose-300' : 'font-bold text-emerald-300';
    }
    if ($('pure-card-pure-bar')) $('pure-card-pure-bar').style.width = purePctBar + '%';
    if ($('pure-card-net-bar')) $('pure-card-net-bar').style.width = netPctBar + '%';
  }

  // =========================================================================
  // 8. まとめて時間を記録・履歴取消
  // =========================================================================
  function addManualFocusTime(totalSeconds, opts) {
    tickSimulation(Date.now(), false);
    const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    if (sec <= 0) return false;
    const cfg = opts || {};
    const cleanSets = Math.max(0, Math.floor(Number(cfg.setsAdded) || 0));
    const cleanScope = cfg.scope === 'seasonOnly' ? 'seasonOnly' : 'both';
    const cleanMemo = String(cfg.memo || '').trim().slice(0, 60);

    appState.netProgressSeconds = clampNetProgress(appState.netProgressSeconds + sec);
    appState.totalFocusSeconds = (Number(appState.totalFocusSeconds) || 0) + sec;

    if (cleanScope === 'both') {
      appState.dailyFocusSeconds = (Number(appState.dailyFocusSeconds) || 0) + sec;
      appState.dailyNetSeconds = clampDailyProgress((appState.dailyNetSeconds || 0) + sec);
    }
    if (cleanSets > 0) {
      appState.completedPomodoros = (Number(appState.completedPomodoros) || 0) + cleanSets;
    }

    if (!Array.isArray(appState.manualLogs)) appState.manualLogs = [];
    appState.manualLogs.unshift({
      id: 'log_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
      ts: Date.now(),
      seconds: sec,
      scope: cleanScope,
      setsAdded: cleanSets,
      memo: cleanMemo
    });
    if (appState.manualLogs.length > 20) {
      appState.manualLogs = appState.manualLogs.slice(0, 20);
    }

    lastProgressDomSignature = '';
    updateProgressUI();
    updateTimerUI(currentActionStateCache, Date.now());
    syncWorldContent();
    saveState(true);

    if (cfg.triggerBurst !== false) {
      if (world && world.available) world.triggerEvolutionBurst(false);
      AudioEngine.init().then(function () { AudioEngine.play('complete'); }).catch(function () {});
    }
    return true;
  }

  function undoManualLogEntry(logId) {
    if (!Array.isArray(appState.manualLogs)) return;
    const idx = appState.manualLogs.findIndex(function (item) { return item.id === logId; });
    if (idx === -1) return;
    const entry = appState.manualLogs[idx];
    const sec = Math.max(0, Number(entry.seconds) || 0);
    const sets = Math.max(0, Number(entry.setsAdded) || 0);

    appState.netProgressSeconds = clampNetProgress((Number(appState.netProgressSeconds) || 0) - sec);
    appState.totalFocusSeconds = Math.max(0, (Number(appState.totalFocusSeconds) || 0) - sec);

    if (entry.scope === 'both') {
      appState.dailyFocusSeconds = Math.max(0, (Number(appState.dailyFocusSeconds) || 0) - sec);
      appState.dailyNetSeconds = clampDailyProgress((Number(appState.dailyNetSeconds) || 0) - sec);
    }
    if (sets > 0) {
      appState.completedPomodoros = Math.max(0, (Number(appState.completedPomodoros) || 0) - sets);
    }

    appState.manualLogs.splice(idx, 1);
    lastProgressDomSignature = '';
    updateProgressUI();
    updatePureStudyCard();
    updateLogTimeModalPreview();
    renderLogHistoryList();
    syncWorldContent();
    saveState(true);
    showToast('記録取消', Data.formatHoursMinutes(sec) + ' のまとめ記録を取り消しました');
  }

  function getLogInputSeconds() {
    const h = Math.max(0, parseInt($('input-log-hours') && $('input-log-hours').value, 10) || 0);
    const m = Math.max(0, parseInt($('input-log-minutes') && $('input-log-minutes').value, 10) || 0);
    return (h * 3600) + (m * 60);
  }

  function syncLogScopeButtonsUI() {
    document.querySelectorAll('.log-scope-btn').forEach(function (btn) {
      btn.classList.toggle('log-scope-active', btn.dataset.scope === uiState.logScope);
    });
  }

  function updateLogTimeModalPreview() {
    const totalSec = getLogInputSeconds();
    const workUnitSec = Math.max(60, (Number(appState.workDurationMin) || 60) * 60);
    const suggestedSets = Math.floor(totalSec / workUnitSec);

    const setsInput = $('input-log-sets');
    const chkSets = $('chk-log-add-sets');
    if (!uiState.logSetsManuallyEdited && setsInput && chkSets) {
      setsInput.value = String(suggestedSets);
      chkSets.checked = suggestedSets > 0;
    }

    const curDaily = Number(appState.dailyNetSeconds) || 0;
    const curSeason = Number(appState.netProgressSeconds) || 0;
    const nextDaily = uiState.logScope === 'both' ? clampDailyProgress(curDaily + totalSec) : curDaily;
    const nextSeason = clampNetProgress(curSeason + totalSec);

    if ($('log-preview-today')) {
      $('log-preview-today').textContent = uiState.logScope === 'both'
        ? (Data.formatHoursMinutes(curDaily) + ' → ' + Data.formatHoursMinutes(nextDaily))
        : (Data.formatHoursMinutes(curDaily) + '（変更なし）');
    }
    if ($('log-preview-month')) {
      $('log-preview-month').textContent = Data.formatHoursMinutes(curSeason) + ' → ' + Data.formatHoursMinutes(nextSeason);
    }
    const submitBtn = $('btn-submit-log-time');
    if (submitBtn) {
      submitBtn.disabled = totalSec <= 0;
      submitBtn.textContent = totalSec > 0
        ? ('まとめて記録する（+' + Data.formatHoursMinutes(totalSec) + '）')
        : '時間を入力してください';
    }
  }

  function renderLogHistoryList() {
    const listEl = $('log-history-list');
    const countEl = $('log-history-count');
    const logs = Array.isArray(appState.manualLogs) ? appState.manualLogs : [];
    if (countEl) countEl.textContent = logs.length + ' 件';
    if (!listEl) return;

    if (logs.length === 0) {
      listEl.innerHTML = '<div class="p-3 rounded-xl bg-slate-950/60 border border-slate-800/80 text-center text-[11px] text-slate-500">まだまとめ記録はありません</div>';
      return;
    }

    listEl.innerHTML = logs.map(function (entry) {
      const scopeLabel = entry.scope === 'seasonOnly' ? '月累計のみ' : '今日＋月';
      const scopeCls = entry.scope === 'seasonOnly'
        ? 'bg-sky-500/15 text-sky-200 border-sky-400/35'
        : 'bg-amber-500/15 text-amber-200 border-amber-400/35';
      const setBadge = entry.setsAdded > 0
        ? '<span class="font-mono-num text-[10px] text-emerald-300">+' + entry.setsAdded + 'SET</span>'
        : '';
      return '<div class="px-3 py-2 rounded-xl bg-slate-900/80 border border-slate-800 flex items-center justify-between gap-2 text-xs">' +
        '<div class="min-w-0 flex-1 space-y-0.5">' +
        '<div class="flex items-center gap-1.5 flex-wrap">' +
        '<span class="font-mono-num font-extrabold text-amber-200">+' + Data.formatHoursMinutes(entry.seconds) + '</span>' +
        '<span class="px-1.5 rounded border text-[9px] font-bold ' + scopeCls + '">' + scopeLabel + '</span>' +
        setBadge +
        '<span class="font-mono-num text-[10px] text-slate-500">' + Data.formatLogTimestamp(entry.ts) + '</span>' +
        '</div>' +
        (entry.memo ? '<div class="text-[11px] text-slate-300 truncate">' + Data.escapeHtml(entry.memo) + '</div>' : '') +
        '</div>' +
        '<button type="button" data-undo-log="' + Data.escapeHtml(entry.id) + '" class="px-2 py-1 rounded-lg bg-rose-950/70 hover:bg-rose-900/80 border border-rose-500/35 text-rose-200 text-[10px] font-bold shrink-0 active:scale-95 transition">取消</button>' +
        '</div>';
    }).join('');
  }

  function openLogTimeModal() {
    tickSimulation(Date.now(), false);
    uiState.logScope = 'both';
    uiState.logSetsManuallyEdited = false;
    if ($('input-log-hours')) $('input-log-hours').value = '1';
    if ($('input-log-minutes')) $('input-log-minutes').value = '0';
    if ($('input-log-memo')) $('input-log-memo').value = '';
    updatePureStudyCard();
    syncLogScopeButtonsUI();
    updateLogTimeModalPreview();
    renderLogHistoryList();
    openModal('log-time-modal');
  }

  // =========================================================================
  // 9. 誓約タスク祭壇 ＆ 守護天使・3進法無限神格＆全種図鑑モーダル
  // =========================================================================
  function renderSignboardTaskList() {
    const spotlight = $('active-quest-spotlight');
    const list = $('signboard-task-list');
    const tasks = Array.isArray(appState.todayTasks) ? appState.todayTasks : [];
    const active = tasks.find(function (t) { return !t.done; });

    if (spotlight) {
      if (active) {
        spotlight.innerHTML =
          '<div class="p-3.5 rounded-2xl bg-gradient-to-r from-amber-500/20 via-slate-900/90 to-slate-900 border border-amber-400/50 flex items-center justify-between gap-3">' +
          '<div class="min-w-0">' +
          '<div class="font-display text-[9px] tracking-[0.2em] text-amber-300 font-bold">ACTIVE QUEST</div>' +
          '<div class="text-sm font-black text-white mt-0.5 break-words">' + Data.escapeHtml(active.text) + '</div>' +
          '</div>' +
          '<button type="button" data-action="toggle" data-id="' + Data.escapeHtml(active.id) + '" class="btn-gold px-3.5 py-2 rounded-xl text-xs shrink-0">達成</button>' +
          '</div>';
      } else {
        spotlight.innerHTML =
          '<div class="p-3 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 text-xs font-bold text-emerald-200 text-center">' +
          (tasks.length > 0 ? 'すべての誓約タスクを達成しました！新しい誓約を刻めます。' : '下の入力欄から今日の誓約タスクを刻みましょう。') +
          '</div>';
      }
    }

    if (!list) return;
    if (tasks.length === 0) {
      list.innerHTML = '<div class="p-6 text-center text-xs text-slate-500">まだタスクがありません。</div>';
      return;
    }

    list.innerHTML = tasks.map(function (t, idx) {
      return '<div class="p-2.5 rounded-2xl border flex items-center gap-2 ' + (t.done ? 'bg-slate-950/60 border-slate-800/80 opacity-65' : 'bg-slate-900/85 border-slate-700/75') + '">' +
        '<button type="button" data-action="toggle" data-id="' + Data.escapeHtml(t.id) + '" class="w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 transition ' + (t.done ? 'bg-emerald-500/25 border-emerald-400 text-emerald-300' : 'bg-slate-950 border-amber-400/50 text-transparent hover:border-amber-300') + '" title="達成切替">✓</button>' +
        '<span class="flex-1 min-w-0 text-xs sm:text-sm break-words ' + (t.done ? 'line-through text-slate-400' : 'text-slate-100 font-semibold') + '">' + Data.escapeHtml(t.text) + '</span>' +
        '<div class="flex items-center gap-1 shrink-0">' +
        (idx > 0 && !t.done ? '<button type="button" data-action="promote" data-id="' + Data.escapeHtml(t.id) + '" class="px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 text-[10px] font-bold" title="最優先へ">最優先</button>' : '') +
        '<button type="button" data-action="up" data-id="' + Data.escapeHtml(t.id) + '" class="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px]" title="上へ">▲</button>' +
        '<button type="button" data-action="down" data-id="' + Data.escapeHtml(t.id) + '" class="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px]" title="下へ">▼</button>' +
        '<button type="button" data-action="delete" data-id="' + Data.escapeHtml(t.id) + '" class="p-1.5 rounded-lg bg-rose-950/70 hover:bg-rose-900/70 text-rose-300 text-[10px]" title="削除">✕</button>' +
        '</div></div>';
    }).join('');
  }

  function syncSignboardChanges(toastTitle, toastMsg) {
    lastProgressDomSignature = '';
    renderSignboardTaskList();
    updateProgressUI();
    syncWorldContent();
    saveState(true);
    if (toastTitle && toastMsg) showToast(toastTitle, toastMsg);
  }

  function handleTaskCompletedReward(taskObj) {
    AudioEngine.init().catch(function () {});
    if (!taskObj.rewarded) {
      taskObj.rewarded = true;
      const prevRoster = Data.computeCompanionRoster(appState.completedTasksCount || 0, displayPrefs.companionCap);
      appState.completedTasksCount = (appState.completedTasksCount || 0) + 1;
      const nextRoster = Data.computeCompanionRoster(appState.completedTasksCount, displayPrefs.companionCap);
      if (world && world.available) world.rebuildCompanionSquad(appState.completedTasksCount, displayPrefs.companionCap, true);

      const ev = Data.compareRosterUpgrade(prevRoster, nextRoster);
      if (ev.kind === 'omega' || ev.kind === 'tier5' || ev.kind === 'tier4' || ev.kind === 'tier3' || ev.kind === 'super') {
        if (world && world.available) world.triggerEvolutionBurst('major');
        AudioEngine.play('major');
        showCelebrationBanner('TERNARY ASCENSION · T' + ev.tier, Data.getTierMeta(ev.tier).shortLabel + ' 大合体！', ev.entity ? ev.entity.name : '');
        syncSignboardChanges('大合体降臨', (ev.entity ? ev.entity.name : '上位神格') + ' が降臨しました！');
        return;
      }
      if (ev.kind === 'deity') {
        if (world && world.available) world.triggerEvolutionBurst('apotheosis');
        AudioEngine.play('apotheosis');
        showCelebrationBanner('APOTHEOSIS', '神化合体！', ev.entity ? ev.entity.name : '');
        syncSignboardChanges('神化合体', '覚醒3体が融合し ' + (ev.entity ? ev.entity.name : '神格') + ' が降臨しました');
        return;
      }
      if (ev.kind === 'summon') {
        if (world && world.available) world.triggerEvolutionBurst(false);
        AudioEngine.play('evolve');
        syncSignboardChanges('新召喚', 'お供に「' + ev.entity.species.name + '」が加わりました');
        return;
      }
      if (ev.kind === 'evolve') {
        if (world && world.available) world.triggerEvolutionBurst(ev.entity.stage === 5 ? 'apotheosis' : false);
        AudioEngine.play(ev.entity.stage === 5 ? 'apotheosis' : 'evolve');
        if (ev.entity.stage === 5) {
          showCelebrationBanner('AWAKENED', ev.entity.species.name + ' 覚醒！', 'Lv.5 熾天使獣に到達');
        }
        syncSignboardChanges('進化', '「' + ev.entity.species.name + '」が【' + ev.entity.stageLabel + '】へ成長しました');
        return;
      }

      AudioEngine.play('taskDone');
      const nextTask = appState.todayTasks.find(function (t) { return !t.done; });
      const progNote = ev.entity ? ('（' + ev.entity.species.name + ' 霊力 ' + ev.entity.progressInAngel + '/4）') : '';
      syncSignboardChanges('達成', nextTask ? (progNote + ' 次は「' + nextTask.text + '」') : ('全タスク完了 ' + progNote));
    } else {
      AudioEngine.play('taskDone');
      syncSignboardChanges('達成', '誓約タスクを完了にしました');
    }
  }

  function renderTierRibbon(roster) {
    const ribbon = $('comp-tier-ribbon');
    if (!ribbon) return;
    ribbon.innerHTML = roster.tierRibbon.map(function (cell, idx) {
      const arrow = idx > 0 ? '<span class="text-slate-600 font-bold shrink-0">→</span>' : '';
      const cls = cell.active
        ? 'bg-amber-500/18 border-amber-400/50 text-amber-100'
        : 'bg-slate-950/75 border-slate-800 text-slate-500';
      return arrow +
        '<div class="px-2 py-1 rounded-lg border shrink-0 flex items-center gap-1 ' + cls + '">' +
        '<span class="font-bold">' + Data.escapeHtml(cell.shortLabel) + '</span>' +
        '<span class="font-black">' + cell.count + '/' + cell.radix + '</span>' +
        '</div>';
    }).join('');
  }

  function renderCompanionRosterPanel(roster) {
    if ($('companion-total-tasks-pill')) $('companion-total-tasks-pill').textContent = '累計達成 ' + roster.totalTasks + ' タスク';
    const capBadge = $('companion-cap-badge');
    if (capBadge) {
      capBadge.classList.toggle('hidden', roster.overflowCount <= 0);
      capBadge.textContent = '神核凝縮 +' + roster.overflowCount;
    }

    if ($('comp-next-evo-label')) $('comp-next-evo-label').textContent = 'あと ' + roster.tasksToNextStep + ' タスク';
    if ($('comp-next-evo-bar')) $('comp-next-evo-bar').style.width = roster.nextStepPct + '%';
    if ($('comp-apotheosis-title')) $('comp-apotheosis-title').textContent = roster.nextFusionLabel;
    if ($('comp-apotheosis-count')) $('comp-apotheosis-count').textContent = roster.awakenedInCycle + ' / 3 覚醒（あと' + roster.tasksToNextTier1 + '）';

    const slotsEl = $('comp-apotheosis-slots');
    if (slotsEl) {
      slotsEl.innerHTML = [0, 1, 2].map(function (idx) {
        const filled = idx < roster.awakenedInCycle;
        return '<div class="py-1.5 px-1 rounded-xl border text-center text-[10px] font-bold transition ' +
          (filled ? 'bg-amber-400/25 border-amber-300 text-amber-100' : 'bg-slate-950/75 border-slate-800 text-slate-500') + '">' +
          (filled ? '★ 覚醒完了' : ('枠 ' + (idx + 1))) + '</div>';
      }).join('');
    }

    const container = $('companion-roster-container');
    if (!container) return;

    const visDeityKeys = {};
    roster.visibleDeities.forEach(function (d) { visDeityKeys[d.key] = true; });
    const visAngelKeys = {};
    roster.visibleAngels.forEach(function (a) { visAngelKeys[a.key] = true; });

    let html = '';
    if (roster.deities.length > 0) {
      html += '<div class="space-y-2">' +
        '<div class="text-xs font-extrabold text-amber-300">降臨した神格（' + roster.deities.length + '柱 · 3D表示 ' + roster.visibleDeities.length + '柱）</div>' +
        '<div class="grid grid-cols-1 gap-2">' +
        roster.deities.map(function (d) {
          const isOrb = !visDeityKeys[d.key];
          return '<div class="p-3 rounded-2xl bg-gradient-to-r from-amber-500/18 via-slate-900/90 to-indigo-950/45 border border-amber-400/50 space-y-1">' +
            '<div class="flex items-center justify-between gap-2">' +
            '<div class="flex items-center gap-2 min-w-0">' +
            '<span class="px-2 py-0.5 rounded-md bg-amber-400 text-slate-950 text-[10px] font-black font-mono-num shrink-0">' + Data.escapeHtml(d.rankLabel) + '</span>' +
            '<span class="text-xs sm:text-sm font-black text-amber-100 truncate">' + Data.escapeHtml(d.name) + '</span>' +
            '</div>' +
            (isOrb ? '<span class="px-1.5 py-0.5 rounded bg-violet-500/25 border border-violet-400/40 text-[9px] font-bold text-violet-200 shrink-0">神核オーブ</span>' : '') +
            '</div>' +
            '<p class="text-[11px] text-slate-300 leading-relaxed">' + Data.escapeHtml(d.desc) + '</p>' +
            '</div>';
        }).join('') +
        '</div></div>';
    }

    html += '<div class="space-y-2">' +
      '<div class="text-xs font-extrabold text-sky-300">現役の守護天使（' + roster.angels.length + '体 · 上限 ' + roster.displayCap + '体）</div>' +
      (roster.angels.length === 0
        ? '<div class="p-4 rounded-2xl bg-slate-900/80 border border-amber-400/35 text-xs text-amber-100 text-center">直前の3体が大合体を果たしました！次のタスクを1つ達成すると新種の守護天使が召喚されます。</div>'
        : '<div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">' +
          roster.angels.map(function (a) {
            const stars = '★'.repeat(a.stage) + '☆'.repeat(5 - a.stage);
            const pct = Math.round((a.progressInAngel / a.maxProgress) * 100);
            const isOrb = !visAngelKeys[a.key];
            return '<div class="p-3 rounded-2xl bg-slate-900/85 border ' + (a.stage === 5 ? 'border-amber-400/60' : 'border-sky-500/35') + ' space-y-1.5">' +
              '<div class="flex items-center justify-between gap-2">' +
              '<span class="text-sm font-black text-white truncate">' + Data.escapeHtml(a.species.name) + '</span>' +
              '<span class="font-mono-num text-[11px] font-extrabold shrink-0 ' + (a.stage === 5 ? 'text-amber-300' : 'text-sky-300') + '">' + stars + '</span>' +
              '</div>' +
              '<div class="flex items-center justify-between gap-1 text-[10px]">' +
              '<span class="px-2 py-0.5 rounded bg-slate-950 text-amber-200 border border-slate-700 font-bold">Lv.' + a.stage + ' ' + Data.escapeHtml(a.stageShortLabel) + '</span>' +
              (isOrb ? '<span class="px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-200 font-bold">神核</span>' : '<span class="font-mono-num text-slate-400">霊力 ' + a.progressInAngel + '/' + a.maxProgress + '</span>') +
              '</div>' +
              '<div class="w-full h-1.5 bg-slate-950 rounded-full overflow-hidden"><div class="h-full bg-gradient-to-r from-sky-400 to-amber-400" style="width:' + pct + '%"></div></div>' +
              '<p class="text-[10px] text-slate-400 leading-snug">' + Data.escapeHtml(a.species.desc) + '</p>' +
              '</div>';
          }).join('') +
          '</div>') +
      '</div>';

    container.innerHTML = html;
  }

  function renderCodexPanel() {
    const container = $('companion-codex-container');
    if (!container) return;
    const cat = Data.getCodexCatalog(appState.completedTasksCount || 0);
    const f = uiState.codexFilter;

    function buildSection(title, entries, unlockedCount, totalLabel) {
      if (!entries || entries.length === 0) return '';
      return '<div class="space-y-2">' +
        '<div class="flex items-center justify-between text-xs">' +
        '<span class="font-extrabold text-amber-200">' + Data.escapeHtml(title) + '</span>' +
        '<span class="font-mono-num text-[10px] text-slate-400">' + unlockedCount + ' / ' + totalLabel + ' 解放</span>' +
        '</div>' +
        '<div class="grid grid-cols-1 sm:grid-cols-2 gap-2">' +
        entries.map(function (it) {
          if (!it.unlocked) {
            return '<div class="p-3 rounded-2xl bg-slate-950/80 border border-slate-800/90 opacity-75 space-y-1">' +
              '<div class="flex items-center justify-between gap-2">' +
              '<span class="text-xs font-bold text-slate-500">？？？</span>' +
              '<span class="font-mono-num text-[10px] text-slate-500 shrink-0">累計 ' + it.unlockAt.toLocaleString('ja-JP') + '</span>' +
              '</div>' +
              '<div class="text-[10px] text-slate-600">タスク達成で解放</div>' +
              '</div>';
          }
          return '<div class="p-3 rounded-2xl bg-slate-900/85 border border-slate-700/80 space-y-1" style="box-shadow:inset 0 0 18px ' + it.glowCss.replace(/[\d.]+\)$/, '0.09)') + '">' +
            '<div class="flex items-center justify-between gap-2">' +
            '<div class="flex items-center gap-2 min-w-0">' +
            '<span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:' + it.colorCss + ';box-shadow:0 0 8px ' + it.glowCss + '"></span>' +
            '<span class="text-xs font-black text-white truncate">' + Data.escapeHtml(it.name) + '</span>' +
            '</div>' +
            '<span class="font-mono-num text-[9px] text-emerald-300 font-bold shrink-0">解放済</span>' +
            '</div>' +
            '<p class="text-[10px] text-slate-400 leading-snug">' + Data.escapeHtml(it.desc) + '</p>' +
            '</div>';
        }).join('') +
        '</div></div>';
    }

    let html = '';
    if (f === 'all' || f === 'angel') html += buildSection('守護天使（全12種族）', cat.angel, cat.stats.angelUnlocked, '12');
    if (f === 'all' || f === 'deity') html += buildSection('第1位・神化（全12柱）', cat.deity, cat.stats.deityUnlocked, '12');
    if (f === 'all' || f === 'super') html += buildSection('第2位・超神化（全6柱）', cat.super, cat.stats.superUnlocked, '6');
    if (f === 'all' || f === 'higher') html += buildSection('第3位以上・天帝／次元／永劫／創世源神Ω', cat.higher, cat.stats.higherUnlocked, String(cat.higher.length));
    container.innerHTML = html;
  }

  function renderCompanionModal() {
    const roster = (world && world.available)
      ? world.rebuildCompanionSquad(appState.completedTasksCount || 0, displayPrefs.companionCap, false)
      : Data.computeCompanionRoster(appState.completedTasksCount || 0, displayPrefs.companionCap);

    renderTierRibbon(roster);
    const isCodex = uiState.companionTab === 'codex';
    if ($('companion-panel-roster')) $('companion-panel-roster').classList.toggle('hidden', isCodex);
    if ($('companion-panel-codex')) $('companion-panel-codex').classList.toggle('hidden', !isCodex);
    if ($('tab-btn-roster')) $('tab-btn-roster').classList.toggle('comp-tab-active', !isCodex);
    if ($('tab-btn-codex')) $('tab-btn-codex').classList.toggle('comp-tab-active', isCodex);

    if (isCodex) renderCodexPanel();
    else renderCompanionRosterPanel(roster);
  }

  function openSignboardModal() {
    renderSignboardTaskList();
    openModal('signboard-modal');
    setTimeout(function () {
      const inp = $('input-new-task');
      if (inp) inp.focus();
    }, 60);
  }

  function openCompanionModal() {
    renderCompanionModal();
    openModal('companion-modal');
  }

  function openSettingsModal() {
    if ($('input-goal-title')) $('input-goal-title').value = appState.goalTitle || '';
    if ($('input-season-target-h')) $('input-season-target-h').value = appState.seasonTargetHours || 50;
    if ($('input-daily-target-m')) $('input-daily-target-m').value = appState.dailyTargetMinutes || 240;
    if ($('input-gravity-mult')) $('input-gravity-mult').value = appState.gravityMultiplier || 2;
    if ($('input-sleep-limit-h')) $('input-sleep-limit-h').value = appState.sleepLimitHours || 8;
    if ($('input-judgement-date')) $('input-judgement-date').value = appState.judgementDate || Data.getFutureDateKey(30);
    syncCapButtonsUI();
    updateNotifyStatusUI();
    lastTimerDomSignature = '';
    updateTimerUI(currentActionStateCache, Date.now());
    openModal('settings-modal');
  }

  function openSaveModal() {
    if ($('input-gas-url')) $('input-gas-url').value = gasConfig.gasUrl;
    if ($('input-gas-key')) $('input-gas-key').value = gasConfig.secretKey;
    updateGasUrlHint();
    refreshGasCodePreview();
    openModal('save-modal');
  }

  function setCompactMode(enabled) {
    uiState.isCompactMode = Boolean(enabled);
    if ($('full-top-hud')) $('full-top-hud').classList.toggle('hidden', uiState.isCompactMode);
    if ($('full-bottom-hud')) $('full-bottom-hud').classList.toggle('hidden', uiState.isCompactMode);
    if ($('camera-presets-bar')) $('camera-presets-bar').classList.toggle('hidden', uiState.isCompactMode);
    if ($('mini-hud-capsule')) $('mini-hud-capsule').classList.toggle('hidden', !uiState.isCompactMode);
    if ($('btn-exit-theater')) $('btn-exit-theater').classList.toggle('hidden', !uiState.isCompactMode);
  }

  // =========================================================================
  // 10. 実時間独立シミュレーションエンジン（不在精算サマリー・授業50分自動解除）
  // =========================================================================
  function tickSimulation(nowMs, allowToast) {
    const now = typeof nowMs === 'number' ? nowMs : Date.now();
    const rawDeltaSec = Math.max(0, (now - lastLogicTickMs) / 1000);
    if (!isFinite(rawDeltaSec) || rawDeltaSec < 0.001) return currentActionStateCache;

    lastLogicTickMs = now;
    const speedMult = timerState.demoSpeed ? 60 : 1;
    const cappedRealDeltaSec = timerState.demoSpeed ? Math.min(10, rawDeltaSec) : Math.min(604800, rawDeltaSec);
    let remEffectiveSec = cappedRealDeltaSec * speedMult;
    const gm = getGravityMult();
    const isOfflineJump = !timerState.demoSpeed && rawDeltaSec >= 15;
    const notes = [];
    let notifyPayload = null;

    // 日付変更（1日の走行値・授業シールド7回を回復）
    const rolledOver = ensureDailyRollover();
    if (rolledOver) {
      lastTimerDomSignature = '';
      lastProgressDomSignature = '';
    }

    // 1. 授業シールド（50分固定・紫銀結界・自動解除＆超過精算）
    if (remEffectiveSec > 0 && appState.classShieldActive) {
      if (!appState.classShieldStartTs) appState.classShieldStartTs = now;
      if (speedMult > 1) {
        appState.classShieldStartTs -= (speedMult - 1) * cappedRealDeltaSec * 1000;
      }
      const classElapsed = Math.max(0, (now - appState.classShieldStartTs) / 1000);
      if (classElapsed >= Data.CLASS_SHIELD_DURATION_SEC) {
        const overSec = Math.min(remEffectiveSec, classElapsed - Data.CLASS_SHIELD_DURATION_SEC);
        appState.classShieldActive = false;
        appState.classShieldStartTs = null;
        if (overSec > 0) {
          const loss = overSec * gm;
          appState.netProgressSeconds = clampNetProgress(appState.netProgressSeconds - loss);
          appState.dailyNetSeconds = clampDailyProgress((appState.dailyNetSeconds || 0) - loss);
          notes.push('授業シールド50分終了（超過 ' + Data.formatCompactDuration(overSec).replace('+', '') + ' で ' + Data.formatCompactDuration(-loss) + '）');
        } else {
          notes.push('授業シールド50分が終了し解除されました');
        }
        notifyPayload = { title: 'CHRONOS 4Q — 授業終了', body: '50分の授業シールドが自動解除されました' };
        AudioEngine.play('start');
        currentActionStateCache = 'abyssPull';
        saveState(true);
      } else {
        if (isOfflineJump) {
          notes.push('授業シールドで ' + Data.formatCompactDuration(remEffectiveSec).replace('+', '') + ' 保護しました');
        }
        currentActionStateCache = 'classShield';
      }
      remEffectiveSec = 0;
    }

    // 2. 就寝シールド（蒼色結界・上限超過精算）
    if (remEffectiveSec > 0 && appState.sleepShieldActive) {
      if (!appState.sleepShieldStartTs) appState.sleepShieldStartTs = now;
      if (speedMult > 1) {
        appState.sleepShieldStartTs -= (speedMult - 1) * cappedRealDeltaSec * 1000;
      }
      const limitSec = Math.max(1, Number(appState.sleepLimitHours) || 8) * 3600;
      const sleepElapsed = Math.max(0, (now - appState.sleepShieldStartTs) / 1000);
      if (sleepElapsed >= limitSec) {
        const overSec = Math.min(remEffectiveSec, sleepElapsed - limitSec);
        appState.sleepShieldActive = false;
        appState.sleepShieldStartTs = null;
        if (overSec > 0) {
          const loss = overSec * gm;
          appState.netProgressSeconds = clampNetProgress(appState.netProgressSeconds - loss);
          appState.dailyNetSeconds = clampDailyProgress((appState.dailyNetSeconds || 0) - loss);
          notes.push('就寝上限(' + appState.sleepLimitHours + 'h)超過（' + Data.formatCompactDuration(-loss) + '）');
        } else {
          notes.push('就寝シールド上限(' + appState.sleepLimitHours + 'h)で解除されました');
        }
        notifyPayload = { title: 'CHRONOS 4Q — 就寝上限', body: '就寝シールド上限(' + appState.sleepLimitHours + '時間)を超過し解除されました' };
        AudioEngine.play('start');
        currentActionStateCache = 'abyssPull';
        saveState(true);
      } else {
        if (isOfflineJump) {
          notes.push('就寝シールドで ' + Data.formatCompactDuration(remEffectiveSec).replace('+', '') + ' 防御しました');
        }
        currentActionStateCache = 'sleepShield';
      }
      remEffectiveSec = 0;
    }

    // 3. 集中タイマー（ポモドーロ / ストップウォッチ）＆ 休憩結界
    if (remEffectiveSec > 0 && timerState.isRunning) {
      if (timerState.timerType === 'stopwatch') {
        const credit = remEffectiveSec;
        appState.netProgressSeconds = clampNetProgress(appState.netProgressSeconds + credit);
        appState.totalFocusSeconds = (Number(appState.totalFocusSeconds) || 0) + credit;
        appState.dailyFocusSeconds = (Number(appState.dailyFocusSeconds) || 0) + credit;
        appState.dailyNetSeconds = clampDailyProgress((appState.dailyNetSeconds || 0) + credit);
        timerState.stopwatchElapsedSeconds = (Number(timerState.stopwatchElapsedSeconds) || 0) + credit;
        remEffectiveSec = 0;
        currentActionStateCache = 'running';
        if (isOfflineJump) {
          notes.push('計測で ' + Data.formatCompactDuration(credit).replace('+', '') + ' 前進しました');
        }
      } else if (timerState.mode === 'work') {
        const workCredit = Math.min(remEffectiveSec, Math.max(0, timerState.remainingSeconds));
        appState.netProgressSeconds = clampNetProgress(appState.netProgressSeconds + workCredit);
        appState.totalFocusSeconds = (Number(appState.totalFocusSeconds) || 0) + workCredit;
        appState.dailyFocusSeconds = (Number(appState.dailyFocusSeconds) || 0) + workCredit;
        appState.dailyNetSeconds = clampDailyProgress((appState.dailyNetSeconds || 0) + workCredit);
        timerState.remainingSeconds -= workCredit;
        remEffectiveSec -= workCredit;

        if (timerState.remainingSeconds <= 0) {
          appState.completedPomodoros = (Number(appState.completedPomodoros) || 0) + 1;
          timerState.mode = 'break';
          timerState.remainingSeconds = appState.breakDurationMin * 60;
          AudioEngine.play('complete');
          notes.push('集中完走（計' + appState.completedPomodoros + 'SET・+' + Data.formatCompactDuration(workCredit).replace('+', '') + '）');
          notifyPayload = { title: 'CHRONOS 4Q — 集中完走！', body: '合計' + appState.completedPomodoros + 'セット達成！休憩結界を展開しました' };
          currentActionStateCache = 'breakShield';
          saveState(true);

          if (remEffectiveSec > 0) {
            const breakUsed = Math.min(remEffectiveSec, timerState.remainingSeconds);
            timerState.remainingSeconds -= breakUsed;
            remEffectiveSec -= breakUsed;
            if (timerState.remainingSeconds <= 0) {
              timerState.isRunning = false;
              timerState.mode = 'work';
              timerState.remainingSeconds = appState.workDurationMin * 60;
              currentActionStateCache = 'abyssPull';
              notes.push('休憩終了');
              notifyPayload = { title: 'CHRONOS 4Q — 休憩終了', body: '休憩結界が解除されました。次の集中を始めましょう' };
              saveState(true);
            }
          }
        } else {
          currentActionStateCache = 'running';
          if (isOfflineJump) {
            notes.push('集中で ' + Data.formatCompactDuration(workCredit).replace('+', '') + ' 前進しました');
          }
        }
      } else {
        const breakUsed = Math.min(remEffectiveSec, Math.max(0, timerState.remainingSeconds));
        timerState.remainingSeconds -= breakUsed;
        remEffectiveSec -= breakUsed;
        if (timerState.remainingSeconds <= 0) {
          timerState.isRunning = false;
          timerState.mode = 'work';
          timerState.remainingSeconds = appState.workDurationMin * 60;
          AudioEngine.play('complete');
          notes.push('休憩結界が解除されました');
          notifyPayload = { title: 'CHRONOS 4Q — 休憩終了', body: 'バリアが解除されました' };
          currentActionStateCache = 'abyssPull';
          saveState(true);
        } else {
          currentActionStateCache = 'breakShield';
          if (isOfflineJump) {
            notes.push('休憩結界で ' + Data.formatCompactDuration(breakUsed).replace('+', '') + ' 保護しました');
          }
        }
      }
    }

    // 4. 停止中の引き戻し（一秒永遠）
    if (remEffectiveSec > 0 && !appState.sleepShieldActive && !appState.classShieldActive) {
      currentActionStateCache = 'abyssPull';
      const pullDelta = remEffectiveSec * gm;
      appState.netProgressSeconds = clampNetProgress(appState.netProgressSeconds - pullDelta);
      appState.dailyNetSeconds = clampDailyProgress((appState.dailyNetSeconds || 0) - pullDelta);
      if (isOfflineJump) {
        notes.push(Data.formatCompactDuration(remEffectiveSec).replace('+', '') + ' 停止で ' + Data.formatCompactDuration(-pullDelta) + ' 引き戻し');
      }
    }

    updateTimerUI(currentActionStateCache, now);
    updateProgressUI();

    if (allowToast && notes.length > 0) {
      showToast(isOfflineJump ? '不在精算' : '状態更新', notes.join(' / '), isOfflineJump ? 5200 : 3600);
    }
    if (notifyPayload) {
      sendBrowserNotification(notifyPayload.title, notifyPayload.body);
    }

    // 定期ローカル保存（5秒ごと）
    if (now - lastBackgroundSaveMs >= 5000) {
      lastBackgroundSaveMs = now;
      saveState(false);
    }

    // 稼働中のクラウド自動保存（60秒ごと）
    if (
      gasConfig.gasUrl &&
      gasConfig.secretKey &&
      hasCompletedInitialCloudCheck &&
      !isGasSyncing &&
      (dirtyCloudSync || timerState.isRunning) &&
      now - lastCloudPushTickMs >= 60000
    ) {
      lastCloudPushTickMs = now;
      pushToGoogleDrive(false);
    }

    return currentActionStateCache;
  }

  // 描画ループ（裏タブ時は3D描画を休止して電池＆発熱を節約）
  function animate() {
    requestAnimationFrame(animate);
    if (document.hidden) return;
    const now = Date.now();
    tickSimulation(now, false);
    if (world && world.available && simClock) {
      const delta = Math.min(0.1, simClock.getDelta());
      const elapsed = simClock.getElapsedTime();
      if (now - lastWorldPushMs >= 16) {
        lastWorldPushMs = now;
        world.updateFrame(delta, elapsed, buildWorldSnapshot());
      }
    }
  }

  // =========================================================================
  // 11. メイン操作アクション（排他切替: RUN / 授業シールド / 就寝シールド）
  // =========================================================================
  function toggleTimerRun() {
    tickSimulation(Date.now(), false);
    let clearedNote = '';
    if (appState.classShieldActive) {
      appState.classShieldActive = false;
      appState.classShieldStartTs = null;
      clearedNote = '授業シールドを解除して集中へ切替';
    } else if (appState.sleepShieldActive) {
      appState.sleepShieldActive = false;
      appState.sleepShieldStartTs = null;
      clearedNote = '就寝シールドを解除して集中へ切替';
    }
    timerState.isRunning = !timerState.isRunning;
    lastLogicTickMs = Date.now();
    currentActionStateCache = resolveCurrentActionState();
    lastTimerDomSignature = '';
    updateTimerUI(currentActionStateCache, lastLogicTickMs);
    updateProgressUI();
    saveState(true);
    if (clearedNote) showToast('モード切替', clearedNote);
    AudioEngine.init().then(function () { AudioEngine.play('start'); }).catch(function () {});
  }

  function toggleClassShield() {
    const now = Date.now();
    tickSimulation(now, false);
    if (appState.classShieldActive) {
      appState.classShieldActive = false;
      appState.classShieldStartTs = null;
      currentActionStateCache = 'abyssPull';
      showToast('授業結界解除', '授業シールドを途中で解除しました（本日の使用回数は消費済）');
      AudioEngine.init().then(function () { AudioEngine.play('start'); }).catch(function () {});
    } else {
      const rem = getClassShieldRemainingUses();
      if (rem <= 0) {
        showToast('回数上限', '本日の授業シールド（7回）はすべて使い切りました');
        return;
      }
      timerState.isRunning = false;
      appState.sleepShieldActive = false;
      appState.sleepShieldStartTs = null;
      appState.classShieldUsedToday = (Number(appState.classShieldUsedToday) || 0) + 1;
      appState.classShieldActive = true;
      appState.classShieldStartTs = now;
      currentActionStateCache = 'classShield';
      const afterRem = getClassShieldRemainingUses();
      showToast('授業結界展開', '50分間シールド保護中（本日残り ' + afterRem + '/' + Data.CLASS_SHIELD_MAX_PER_DAY + ' 回）');
      AudioEngine.init().then(function () { AudioEngine.play('classShield'); }).catch(function () {});
    }
    lastLogicTickMs = now;
    lastTimerDomSignature = '';
    updateTimerUI(currentActionStateCache, now);
    updateProgressUI();
    saveState(true);
  }

  function toggleSleepShield() {
    const now = Date.now();
    tickSimulation(now, false);
    if (appState.sleepShieldActive) {
      appState.sleepShieldActive = false;
      appState.sleepShieldStartTs = null;
      currentActionStateCache = 'abyssPull';
      showToast('結界解除', '就寝シールドを解除しました');
      AudioEngine.init().then(function () { AudioEngine.play('start'); }).catch(function () {});
    } else {
      timerState.isRunning = false;
      const hadClass = appState.classShieldActive;
      appState.classShieldActive = false;
      appState.classShieldStartTs = null;
      appState.sleepShieldActive = true;
      appState.sleepShieldStartTs = now;
      currentActionStateCache = 'sleepShield';
      showToast('就寝結界', (hadClass ? '授業結界から切替・' : '') + 'シールドを展開しました（上限 ' + appState.sleepLimitHours + 'h）');
      AudioEngine.init().then(function () { AudioEngine.play('shield'); }).catch(function () {});
    }
    lastLogicTickMs = now;
    lastTimerDomSignature = '';
    updateTimerUI(currentActionStateCache, now);
    updateProgressUI();
    saveState(true);
  }

  // =========================================================================
  // 12. イベント登録（配列ループ・イベント委譲でスリム化）
  // =========================================================================
  function onClick(id, fn) {
    const el = $(id);
    if (el) el.addEventListener('click', fn);
  }

  function bindEvents() {
    onClick('btn-toggle-timer', toggleTimerRun);
    onClick('mini-btn-toggle', toggleTimerRun);
    onClick('btn-class-shield', toggleClassShield);
    onClick('mini-btn-class', toggleClassShield);
    onClick('btn-sleep-shield', toggleSleepShield);
    onClick('mini-btn-sleep', toggleSleepShield);

    onClick('btn-reset-timer', function () {
      const now = Date.now();
      tickSimulation(now, false);
      if (timerState.timerType === 'stopwatch') {
        const hadSec = Math.floor(Number(timerState.stopwatchElapsedSeconds) || 0);
        timerState.isRunning = false;
        timerState.stopwatchElapsedSeconds = 0;
        currentActionStateCache = resolveCurrentActionState();
        lastTimerDomSignature = '';
        updateTimerUI(currentActionStateCache, now);
        updateProgressUI();
        saveState(true);
        showToast('計測リセット', hadSec >= 60 ? ('表示を 00:00 に戻しました（' + Data.formatHoursMinutes(hadSec) + ' は記録済）') : 'ストップウォッチを 00:00 に戻しました');
      } else {
        timerState.isRunning = false;
        timerState.mode = 'work';
        timerState.remainingSeconds = appState.workDurationMin * 60;
        currentActionStateCache = resolveCurrentActionState();
        lastTimerDomSignature = '';
        updateTimerUI(currentActionStateCache, now);
        updateProgressUI();
        saveState(true);
      }
    });

    onClick('btn-demo-speed', function (e) {
      tickSimulation(Date.now(), false);
      timerState.demoSpeed = !timerState.demoSpeed;
      if ($('demo-speed-label')) $('demo-speed-label').textContent = timerState.demoSpeed ? '60X' : '1X';
      e.currentTarget.className = timerState.demoSpeed
        ? 'px-2 py-1 rounded-full text-[11px] font-mono-num font-extrabold bg-amber-500/25 text-amber-300 border border-amber-400 transition active:scale-95 flex items-center gap-1'
        : 'px-2 py-1 rounded-full text-[11px] font-mono-num font-bold bg-slate-900/90 hover:bg-slate-800 text-slate-300 border border-slate-700 transition active:scale-95 flex items-center gap-1';
    });

    document.querySelectorAll('.preset-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const now = Date.now();
        tickSimulation(now, false);
        timerState.timerType = 'pomodoro';
        appState.workDurationMin = parseInt(btn.dataset.work, 10) || 60;
        appState.breakDurationMin = parseInt(btn.dataset.break, 10) || 5;
        timerState.isRunning = false;
        timerState.mode = 'work';
        timerState.remainingSeconds = appState.workDurationMin * 60;
        currentActionStateCache = resolveCurrentActionState();
        syncPresetButtonsUI();
        lastTimerDomSignature = '';
        updateTimerUI(currentActionStateCache, now);
        updateProgressUI();
        saveState(true);
      });
    });

    onClick('btn-mode-stopwatch', function () {
      const now = Date.now();
      tickSimulation(now, false);
      if (timerState.timerType !== 'stopwatch') {
        timerState.timerType = 'stopwatch';
        timerState.isRunning = false;
        currentActionStateCache = resolveCurrentActionState();
        syncPresetButtonsUI();
        lastTimerDomSignature = '';
        updateTimerUI(currentActionStateCache, now);
        updateProgressUI();
        saveState(true);
        showToast('ストップウォッチ', 'カウントアップ計測モードに切り替えました');
      }
    });

    // ヘッダー・コンパクト・カメラ
    onClick('btn-toggle-audio', function () {
      const muted = AudioEngine.toggleMute();
      showToast('音声', muted ? '効果音をミュートしました' : '効果音をオンにしました');
    });
    onClick('btn-toggle-compact', function () { setCompactMode(!uiState.isCompactMode); });
    onClick('mini-btn-theater', function () { setCompactMode(false); });
    onClick('btn-exit-theater', function () { setCompactMode(false); });
    document.querySelectorAll('.cam-preset-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (world && world.available) world.setCameraPreset(btn.dataset.preset);
      });
    });

    // 記録モーダル & 純粋勉強時間
    onClick('btn-open-log-time', openLogTimeModal);
    onClick('btn-close-log-time', function () { closeModal('log-time-modal'); });
    onClick('btn-settings-to-log', function () { closeModal('settings-modal'); openLogTimeModal(); });
    document.querySelectorAll('.log-chip-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const addMin = parseInt(btn.dataset.addMin, 10) || 0;
        const hEl = $('input-log-hours');
        const mEl = $('input-log-minutes');
        const curMin = (parseInt(hEl.value, 10) || 0) * 60 + (parseInt(mEl.value, 10) || 0);
        const nextMin = Math.min(48 * 60 + 59, curMin + addMin);
        hEl.value = String(Math.floor(nextMin / 60));
        mEl.value = String(nextMin % 60);
        updateLogTimeModalPreview();
      });
    });
    onClick('btn-log-clear', function () {
      if ($('input-log-hours')) $('input-log-hours').value = '0';
      if ($('input-log-minutes')) $('input-log-minutes').value = '0';
      uiState.logSetsManuallyEdited = false;
      updateLogTimeModalPreview();
    });
    if ($('input-log-hours')) $('input-log-hours').addEventListener('input', updateLogTimeModalPreview);
    if ($('input-log-minutes')) $('input-log-minutes').addEventListener('input', updateLogTimeModalPreview);
    if ($('chk-log-add-sets')) $('chk-log-add-sets').addEventListener('change', function () { uiState.logSetsManuallyEdited = true; });
    if ($('input-log-sets')) $('input-log-sets').addEventListener('input', function () { uiState.logSetsManuallyEdited = true; });
    document.querySelectorAll('.log-scope-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        uiState.logScope = btn.dataset.scope === 'seasonOnly' ? 'seasonOnly' : 'both';
        syncLogScopeButtonsUI();
        updateLogTimeModalPreview();
      });
    });
    if ($('form-log-time')) {
      $('form-log-time').addEventListener('submit', function (e) {
        e.preventDefault();
        const totalSec = getLogInputSeconds();
        if (totalSec <= 0) {
          showToast('未入力', '記録する時間（時間または分）を入力してください');
          return;
        }
        const chkSets = $('chk-log-add-sets') && $('chk-log-add-sets').checked;
        const setsVal = chkSets ? Math.max(0, parseInt($('input-log-sets').value, 10) || 0) : 0;
        const memoVal = $('input-log-memo') ? $('input-log-memo').value.trim() : '';
        if (addManualFocusTime(totalSec, { scope: uiState.logScope, setsAdded: setsVal, memo: memoVal, triggerBurst: true })) {
          const scopeText = uiState.logScope === 'seasonOnly' ? '1ヶ月累計へ' : '今日＆1ヶ月へ';
          showToast('まとめ記録完了', scopeText + ' +' + Data.formatHoursMinutes(totalSec) + ' を記録しました');
          closeModal('log-time-modal');
        }
      });
    }
    if ($('log-history-list')) {
      $('log-history-list').addEventListener('click', function (e) {
        const btn = e.target.closest('button[data-undo-log]');
        if (btn) undoManualLogEntry(btn.dataset.undoLog);
      });
    }

    // 誓約タスク祭壇
    onClick('btn-open-signboard', openSignboardModal);
    onClick('btn-close-signboard', function () { closeModal('signboard-modal'); });
    onClick('btn-altar-to-companions', function () { closeModal('signboard-modal'); openCompanionModal(); });
    if ($('form-add-task')) {
      $('form-add-task').addEventListener('submit', function (e) {
        e.preventDefault();
        const input = $('input-new-task');
        const text = input ? input.value.trim() : '';
        if (!text) return;
        appState.todayTasks.push({ id: 'task_' + Date.now() + '_' + Math.floor(Math.random() * 1000), text: text, done: false, rewarded: false });
        input.value = '';
        syncSignboardChanges('登録完了', '誓約を石碑に刻みました');
      });
    }
    if ($('signboard-task-list')) {
      $('signboard-task-list').addEventListener('click', function (e) {
        const btn = e.target.closest('button[data-action]');
        if (!btn) return;
        const action = btn.dataset.action;
        const idx = appState.todayTasks.findIndex(function (t) { return t.id === btn.dataset.id; });
        if (idx === -1) return;
        if (action === 'toggle') {
          appState.todayTasks[idx].done = !appState.todayTasks[idx].done;
          if (appState.todayTasks[idx].done) handleTaskCompletedReward(appState.todayTasks[idx]);
          else syncSignboardChanges();
        } else if (action === 'promote' && idx > 0) {
          const item = appState.todayTasks.splice(idx, 1)[0];
          appState.todayTasks.unshift(item);
          syncSignboardChanges('最優先化', '「' + item.text + '」を旅人に投影しました');
        } else if (action === 'up' && idx > 0) {
          const tmp = appState.todayTasks[idx - 1];
          appState.todayTasks[idx - 1] = appState.todayTasks[idx];
          appState.todayTasks[idx] = tmp;
          syncSignboardChanges();
        } else if (action === 'down' && idx < appState.todayTasks.length - 1) {
          const tmp = appState.todayTasks[idx + 1];
          appState.todayTasks[idx + 1] = appState.todayTasks[idx];
          appState.todayTasks[idx] = tmp;
          syncSignboardChanges();
        } else if (action === 'delete') {
          appState.todayTasks.splice(idx, 1);
          syncSignboardChanges();
        }
      });
    }
    if ($('active-quest-spotlight')) {
      $('active-quest-spotlight').addEventListener('click', function (e) {
        const btn = e.target.closest('button[data-action="toggle"]');
        if (!btn) return;
        const idx = appState.todayTasks.findIndex(function (t) { return t.id === btn.dataset.id; });
        if (idx === -1) return;
        appState.todayTasks[idx].done = true;
        handleTaskCompletedReward(appState.todayTasks[idx]);
      });
    }

    // 守護天使・神格＆全種図鑑
    onClick('btn-open-companions', openCompanionModal);
    onClick('btn-close-companions', function () { closeModal('companion-modal'); });
    onClick('btn-companions-to-tasks', function () { closeModal('companion-modal'); openSignboardModal(); });
    onClick('btn-preview-evolution-burst', function () {
      AudioEngine.init().then(function () { AudioEngine.play('major'); }).catch(function () {});
      closeModal('companion-modal');
      if (world && world.available) {
        world.setCameraPreset('follow');
        world.triggerEvolutionBurst('major');
      }
      showCelebrationBanner('TERNARY BURST', '進化・神化・大合体', '光演出プレビュー');
    });
    document.querySelectorAll('.comp-tab-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        uiState.companionTab = btn.dataset.compTab === 'codex' ? 'codex' : 'roster';
        renderCompanionModal();
      });
    });
    document.querySelectorAll('.codex-filter-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        uiState.codexFilter = btn.dataset.codexFilter || 'all';
        document.querySelectorAll('.codex-filter-btn').forEach(function (b) {
          b.classList.toggle('codex-filter-active', b === btn);
        });
        renderCodexPanel();
      });
    });

    // セーブ・GAS同期・呪文・JSON入出力
    onClick('btn-open-save', openSaveModal);
    onClick('btn-close-save', function () { closeModal('save-modal'); });
    if ($('input-gas-url')) {
      $('input-gas-url').addEventListener('input', function () {
        gasConfig.gasUrl = Data.normalizeGasUrl($('input-gas-url').value);
        updateGasUrlHint();
      });
    }
    if ($('input-gas-key')) $('input-gas-key').addEventListener('input', refreshGasCodePreview);
    onClick('btn-toggle-key-vis', function () {
      const keyEl = $('input-gas-key');
      const btn = $('btn-toggle-key-vis');
      if (!keyEl || !btn) return;
      const isPw = keyEl.type === 'password';
      keyEl.type = isPw ? 'text' : 'password';
      btn.textContent = isPw ? '隠す' : '表示';
    });
    onClick('btn-gas-link', async function () {
      saveGasConfigToStorage();
      if (!gasConfig.gasUrl || !gasConfig.secretKey) {
        showToast('未入力', 'GASウェブアプリURL（/exec）と合言葉の両方を入力してください');
        return;
      }
      hasCompletedInitialCloudCheck = false;
      await pullFromGoogleDrive(false, true, false);
    });
    onClick('btn-gas-push', async function () {
      saveGasConfigToStorage();
      if (!gasConfig.gasUrl || !gasConfig.secretKey) {
        showToast('未入力', 'URLと合言葉を入力してください');
        return;
      }
      saveState(true);
      await pushToGoogleDrive(true);
    });
    onClick('btn-gas-pull', async function () {
      saveGasConfigToStorage();
      if (!gasConfig.gasUrl || !gasConfig.secretKey) {
        showToast('未入力', 'URLと合言葉を入力してください');
        return;
      }
      await pullFromGoogleDrive(false, false, true);
    });
    onClick('btn-toggle-gas-code', function () {
      const panel = $('gas-code-panel');
      const chev = $('gas-code-chevron');
      if (!panel) return;
      const willShow = panel.classList.contains('hidden');
      panel.classList.toggle('hidden', !willShow);
      if (chev) chev.textContent = willShow ? '▲' : '▼';
      if (willShow) refreshGasCodePreview();
    });
    onClick('btn-copy-gas-code', function () {
      refreshGasCodePreview();
      const ok = Data.copyTextSafe($('gas-code-preview') ? $('gas-code-preview').value : '');
      showToast(ok ? 'コピー完了' : '失敗', ok ? 'GASコードをコピーしました' : '手動で選択してコピーしてください');
    });
    onClick('btn-export-spell', function () {
      if ($('save-spell-box')) $('save-spell-box').value = Data.encodeSaveSpell(buildSavePayload());
      showToast('生成完了', 'バックアップ呪文（C4Q:...）を出力しました');
    });
    onClick('btn-copy-spell', function () {
      const box = $('save-spell-box');
      if (!box) return;
      if (!box.value.trim()) box.value = Data.encodeSaveSpell(buildSavePayload());
      const ok = Data.copyTextSafe(box.value);
      showToast(ok ? 'コピー完了' : '失敗', ok ? 'セーブ呪文をコピーしました' : '手動で選択してコピーしてください');
    });
    onClick('btn-import-spell', function () {
      const raw = $('save-spell-box') ? $('save-spell-box').value.trim() : '';
      if (!raw) { showToast('未入力', '復元するセーブ呪文を貼り付けてください'); return; }
      try {
        const decoded = Data.decodeSaveSpell(raw);
        hasLocalSavedState = true;
        applyLoadedPayload(decoded, false, true);
        saveState(true);
        closeModal('save-modal');
      } catch (err) {
        showToast('エラー', 'セーブ呪文の形式が正しくありません');
      }
    });
    onClick('btn-download-json', function () {
      try {
        const blob = new Blob([JSON.stringify(buildSavePayload(), null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'chronos4q_backup_' + Data.getLocalDateKey() + '.json';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
        showToast('保存完了', 'JSONバックアップを書き出しました');
      } catch (e) {
        showToast('エラー', 'JSONファイルの書き出しに失敗しました');
      }
    });
    if ($('input-import-json')) {
      $('input-import-json').addEventListener('change', function (e) {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = function () {
          try {
            const parsed = JSON.parse(String(reader.result || '{}'));
            hasLocalSavedState = true;
            applyLoadedPayload(parsed, false, true);
            saveState(true);
            closeModal('save-modal');
          } catch (err) {
            showToast('エラー', 'JSONファイルの形式が正しくありません');
          }
          e.target.value = '';
        };
        reader.readAsText(file);
      });
    }

    // 設定・同行上限・ブラウザ通知・初期化
    onClick('btn-open-settings', openSettingsModal);
    onClick('btn-close-settings', function () { closeModal('settings-modal'); });
    if ($('form-settings')) {
      $('form-settings').addEventListener('submit', function (e) {
        e.preventDefault();
        appState.goalTitle = $('input-goal-title').value.trim() || 'あと1ヶ月やり切る';
        appState.seasonTargetHours = Math.max(1, Number($('input-season-target-h').value) || 50);
        appState.dailyTargetMinutes = Math.max(15, Number($('input-daily-target-m').value) || 240);
        appState.gravityMultiplier = Math.max(0.5, Number($('input-gravity-mult').value) || 2);
        appState.sleepLimitHours = Math.max(1, Number($('input-sleep-limit-h').value) || 8);
        appState.judgementDate = $('input-judgement-date').value || Data.getFutureDateKey(30);
        lastTimerDomSignature = '';
        lastProgressDomSignature = '';
        updateTimerUI(currentActionStateCache, Date.now());
        updateProgressUI();
        syncWorldContent();
        saveState(true);
        closeModal('settings-modal');
        showToast('保存完了', '聖域パラメータを更新しました');
      });
    }
    document.querySelectorAll('.cap-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        displayPrefs.companionCap = Data.sanitizeDisplayCap(parseInt(btn.dataset.companionCap, 10));
        saveDisplayPrefs();
        syncCapButtonsUI();
        if (world && world.available) {
          world.rebuildCompanionSquad(appState.completedTasksCount || 0, displayPrefs.companionCap, true);
        }
        lastProgressDomSignature = '';
        updateProgressUI();
        showToast('表示設定', '3D同行表示上限を「' + displayPrefs.companionCap + '体」に変更しました');
      });
    });
    onClick('btn-toggle-notify', toggleBrowserNotifications);
    onClick('btn-add-30m', function () {
      addManualFocusTime(1800, { scope: 'both', setsAdded: 0, memo: 'クイック追加 (+30m)', triggerBurst: false });
      showToast('前進', '+30m 前進しました');
    });
    onClick('btn-add-60m', function () {
      addManualFocusTime(3600, { scope: 'both', setsAdded: 1, memo: 'クイック追加 (+60m)', triggerBurst: false });
      showToast('前進', '+60m (1 SET) 前進しました');
    });
    onClick('btn-reset-daily', function () {
      appState.dailyFocusSeconds = 0;
      appState.dailyNetSeconds = 0;
      lastProgressDomSignature = '';
      updateProgressUI();
      saveState(true);
      showToast('リセット', '今日の走行記録を 0h00m に戻しました');
    });
    onClick('btn-reset-all-open', function () {
      openConfirmModal(
        '全データ初期化',
        '累計時間・今日の走行・まとめ記録・守護天使・神格・誓約タスクをすべて初期状態に戻します。よろしいですか？',
        '初期化する',
        function () {
          Data.safeStorageRemove(Data.STORAGE_KEY);
          appState = Data.createDefaultAppState();
          timerState.timerType = 'pomodoro';
          timerState.isRunning = false;
          timerState.mode = 'work';
          timerState.remainingSeconds = appState.workDurationMin * 60;
          timerState.stopwatchElapsedSeconds = 0;
          lastLogicTickMs = Date.now();
          wasSeasonGoalReached = false;
          currentActionStateCache = 'abyssPull';
          lastTimerDomSignature = '';
          lastProgressDomSignature = '';
          syncPresetButtonsUI();
          renderSignboardTaskList();
          updateTimerUI(currentActionStateCache, lastLogicTickMs);
          updateProgressUI();
          syncWorldContent();
          saveState(true);
          closeModal('settings-modal');
          showToast('初期化', '全データを初期化しました');
        }
      );
    });

    // 確認ダイアログ & モーダル背景タップ & Esc
    onClick('btn-confirm-cancel', closeConfirmModal);
    onClick('btn-confirm-ok', function () {
      const fn = uiState.confirmCallback;
      closeConfirmModal();
      if (typeof fn === 'function') fn();
    });

    ['signboard-modal', 'companion-modal', 'save-modal', 'settings-modal', 'log-time-modal', 'confirm-modal'].forEach(function (id) {
      const m = $(id);
      if (!m) return;
      m.addEventListener('click', function (e) {
        if (e.target === m) {
          if (id === 'confirm-modal') closeConfirmModal();
          else closeModal(id);
        }
      });
    });

    window.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if ($('confirm-modal') && !$('confirm-modal').classList.contains('hidden')) closeConfirmModal();
      else ['signboard-modal', 'companion-modal', 'save-modal', 'settings-modal', 'log-time-modal'].forEach(closeModal);
    });

    // リサイズ・タブ復帰・バックグラウンド同期
    window.addEventListener('resize', function () {
      try { if (world && world.available) world.onResize(); } catch (e) {}
    });

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) {
        tickSimulation(Date.now(), true);
        if (gasConfig.gasUrl && gasConfig.secretKey && !isGasSyncing) {
          if (dirtyCloudSync && hasCompletedInitialCloudCheck) pushToGoogleDrive(false);
          else if (!timerState.isRunning && !appState.sleepShieldActive && !appState.classShieldActive) pullFromGoogleDrive(true, true, false);
        }
      } else {
        tickSimulation(Date.now(), false);
        saveState(false);
        if (gasConfig.gasUrl && gasConfig.secretKey && hasCompletedInitialCloudCheck && !isGasSyncing && (dirtyCloudSync || timerState.isRunning)) {
          pushToGoogleDrive(false);
        }
      }
    });

    window.addEventListener('pageshow', function () { tickSimulation(Date.now(), true); });
    window.addEventListener('pagehide', function () { tickSimulation(Date.now(), false); saveState(false); });
    window.addEventListener('focus', function () {
      tickSimulation(Date.now(), true);
      if (gasConfig.gasUrl && gasConfig.secretKey && !isGasSyncing) {
        if (dirtyCloudSync && hasCompletedInitialCloudCheck) pushToGoogleDrive(false);
        else if (!timerState.isRunning && !appState.sleepShieldActive && !appState.classShieldActive) pullFromGoogleDrive(true, false, false);
      }
    });

    setInterval(function () {
      if (!gasConfig.gasUrl || !gasConfig.secretKey || isGasSyncing || document.hidden) return;
      if (dirtyCloudSync && hasCompletedInitialCloudCheck) pushToGoogleDrive(false);
      else if (!timerState.isRunning && !appState.sleepShieldActive && !appState.classShieldActive) pullFromGoogleDrive(true, false, false);
    }, 45000);
  }

  // =========================================================================
  // 13. 起動シーケンス（3D生成 → 5大建造物装着 → 不在精算通知 → 自動同期）
  // =========================================================================
  async function bootApplication() {
    if (simulationStarted) return;
    simulationStarted = true;

    loadInitialState();

    // 3D聖域コア初期化 ＆ 5大ランドマーク建造物の装着
    if (window.ChronosWorldCore) {
      world = window.ChronosWorldCore.createWorld({
        canvasId: 'world-canvas',
        fallbackId: 'webgl-fallback',
        onSignboardTap: openSignboardModal,
        onCompanionTap: openCompanionModal,
        getInitialSnapshot: buildWorldSnapshot
      });
      if (world && world.available && window.ChronosLandmarks) {
        window.ChronosLandmarks.attach(world);
        world.refreshContent(buildWorldSnapshot());
        world.setCameraPreset('sketch');
      }
    }

    if (typeof THREE !== 'undefined') simClock = new THREE.Clock();

    bindEvents();

    const nowMs = Date.now();
    lastBackgroundSaveMs = nowMs;
    lastCloudPushTickMs = nowMs;

    // 再起動時の不在精算サマリートースト通知（savedAtTimestamp がある端末データのみ）
    const shouldNotifyOnBoot = hasLocalSavedState && (Number(appState.savedAtTimestamp) || 0) > 0;
    tickSimulation(nowMs, shouldNotifyOnBoot);

    if (heartbeatTimerId) clearInterval(heartbeatTimerId);
    heartbeatTimerId = setInterval(function () {
      tickSimulation(Date.now(), true);
    }, 500);

    animate();

    // GoogleドライブURLが端末に保存済なら起動時に自動引き継ぎ
    if (gasConfig.gasUrl && gasConfig.secretKey) {
      await pullFromGoogleDrive(true, true, false);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootApplication, { once: true });
  } else {
    bootApplication();
  }
  window.addEventListener('load', bootApplication, { once: true });
})();
