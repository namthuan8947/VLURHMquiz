(() => {
  'use strict';

  const STORAGE_KEYS = {
    HISTORY: 'vlu_quiz_history_v1',
    LAST_USER: 'vlu_quiz_last_user_v1',
    SOUND: 'vlu_quiz_sound_v1'
  };

  // URL Web App Google Apps Script cho Bảng xếp hạng Global
  const GLOBAL_LEADERBOARD_URL = 'https://script.google.com/macros/s/AKfycbxyb7cFIX2R0jJxIqu-Q0XbqrhSPWGgppfVP-cS0AVJCo7uhkvkvB_f1sK1iyj6WMNb1A/exec';

  const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
  const QUIZZES = Array.isArray(window.VLU_QUIZZES) ? window.VLU_QUIZZES : [];

  // Application state
  const state = {
    selectedQuizId: QUIZZES[0] ? QUIZZES[0].id : null,
    selectedMode: 'exam', // 'exam' | 'practice'
    leaderboardQuizId: QUIZZES[0] ? QUIZZES[0].id : null,
    leaderboardMode: 'best',
    globalLeaderboardRecords: null,
    globalLeaderboardLoading: false,
    activeSession: null, // { quizId, quizTitle, mode, studentName, studentCode, questions, answers, flagged, currentIndex, startedAt, elapsedSec }
    timerId: null,
    viewingRecord: null,
    reviewFilter: 'all',
    modalConfirmCallback: null,
    pendingStartAfterLogin: false
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  const views = {
    home: $('viewHome'),
    quiz: $('viewQuiz'),
    result: $('viewResult'),
    leaderboard: $('viewLeaderboard'),
    stats: $('viewStats'),
    history: $('viewHistory')
  };

  // Web Audio lightweight sound effects (zero external files)
  let audioCtx = null;

  function loadSoundEnabled() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SOUND);
      return raw === null ? true : raw === '1';
    } catch {
      return true;
    }
  }

  let soundEnabled = loadSoundEnabled();

  function setSoundEnabled(enabled) {
    soundEnabled = Boolean(enabled);
    try {
      localStorage.setItem(STORAGE_KEYS.SOUND, soundEnabled ? '1' : '0');
    } catch {
      // ignore
    }
    renderSoundToggle();
  }

  function renderSoundToggle() {
    const btn = $('soundToggleBtn');
    if (!btn) return;
    btn.classList.toggle('is-muted', !soundEnabled);
    btn.setAttribute('aria-pressed', String(soundEnabled));
    btn.title = soundEnabled ? 'Âm thanh: Bật' : 'Âm thanh: Tắt';
    $('soundIconOn').hidden = !soundEnabled;
    $('soundIconOff').hidden = soundEnabled;
  }

  function ensureAudioCtx() {
    if (!soundEnabled) return null;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(freq, durationSec, type = 'sine', volume = 0.08, delaySec = 0) {
    const ctx = ensureAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.01);
  }

  function playSound(kind) {
    if (!soundEnabled) return;
    if (kind === 'select') {
      playTone(540, 0.055, 'sine', 0.06, 0);
    } else if (kind === 'nav') {
      playTone(420, 0.04, 'sine', 0.045, 0);
    } else if (kind === 'correct') {
      playTone(523.25, 0.09, 'triangle', 0.09, 0);
      playTone(659.25, 0.14, 'triangle', 0.09, 0.075);
    } else if (kind === 'wrong') {
      playTone(260, 0.09, 'triangle', 0.08, 0);
      playTone(205, 0.14, 'triangle', 0.08, 0.08);
    } else if (kind === 'finishGood') {
      playTone(523.25, 0.09, 'triangle', 0.08, 0);
      playTone(659.25, 0.09, 'triangle', 0.08, 0.08);
      playTone(783.99, 0.18, 'triangle', 0.09, 0.16);
    } else if (kind === 'finishLow') {
      playTone(349.23, 0.11, 'sine', 0.07, 0);
      playTone(293.66, 0.16, 'sine', 0.07, 0.1);
    }
  }

  function scrollToQuestionTop() {
    const card = document.querySelector('.question-card');
    if (!card) return;
    const header = document.querySelector('.site-header');
    const headerH = header ? header.getBoundingClientRect().height : 64;
    const cardTop = card.getBoundingClientRect().top + window.scrollY;
    const targetY = Math.max(0, cardTop - headerH - 12);
    // On mobile always bring question stem into view; on desktop scroll up if above viewport
    if (window.innerWidth <= 860 || window.scrollY > targetY) {
      window.scrollTo({ top: targetY, behavior: 'smooth' });
    }
  }

  function goToQuestion(nextIndex) {
    if (!state.activeSession) return;
    const total = state.activeSession.questions.length;
    if (nextIndex < 0 || nextIndex >= total) return;
    state.activeSession.currentIndex = nextIndex;
    playSound('nav');
    renderQuizQuestion();
    scrollToQuestionTop();
  }

  // Storage helpers
  function loadHistory() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.HISTORY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveHistory(list) {
    try {
      localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(list));
    } catch (err) {
      console.error('Không thể lưu lịch sử vào localStorage:', err);
    }
  }

  function loadLastUser() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.LAST_USER);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function saveLastUser(name, code) {
    try {
      localStorage.setItem(STORAGE_KEYS.LAST_USER, JSON.stringify({ name, code }));
    } catch {
      // ignore
    }
  }

  function clearLastUser() {
    try {
      localStorage.removeItem(STORAGE_KEYS.LAST_USER);
    } catch {
      // ignore
    }
  }

  function getInitials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return 'U';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function syncHeaderHeightVar() {
    const header = document.querySelector('.site-header');
    if (!header) return;
    document.documentElement.style.setProperty('--header-h', `${Math.ceil(header.getBoundingClientRect().height)}px`);
  }

  function renderAuthHeader() {
    const user = loadLastUser();
    const loggedIn = Boolean(user && user.name);
    $('openLoginBtn').hidden = loggedIn;
    $('authUserBox').hidden = !loggedIn;
    if (loggedIn) {
      $('authAvatar').textContent = getInitials(user.name);
      $('authUserName').textContent = user.code ? `${user.name} (${user.code})` : user.name;
    }
    syncHeaderHeightVar();
  }

  function openLoginModal(forStartQuiz = false) {
    state.pendingStartAfterLogin = Boolean(forStartQuiz);
    const user = loadLastUser();
    $('loginModalTitle').textContent = forStartQuiz
      ? 'Đăng nhập để làm bài'
      : (user && user.name ? 'Cập nhật tài khoản' : 'Đăng nhập');
    $('loginSubmitBtn').textContent = forStartQuiz
      ? 'Đăng nhập & Bắt đầu'
      : (user && user.name ? 'Lưu thay đổi' : 'Đăng nhập');
    $('loginNameInput').value = (user && user.name) || '';
    $('loginCodeInput').value = (user && user.code) || '';
    $('loginNameError').textContent = '';
    $('loginNameInput').classList.remove('input-error');
    $('loginModal').hidden = false;
    $('loginNameInput').focus();
  }

  function closeLoginModal() {
    $('loginModal').hidden = true;
    state.pendingStartAfterLogin = false;
  }

  // Highlight range helpers (per-question character offsets)
  function mergeRanges(ranges) {
    if (!ranges.length) return [];
    const sorted = ranges
      .filter(([s, e]) => e > s)
      .sort((a, b) => a[0] - b[0]);
    if (!sorted.length) return [];
    const merged = [sorted[0].slice()];
    for (let i = 1; i < sorted.length; i++) {
      const [s, e] = sorted[i];
      const last = merged[merged.length - 1];
      if (s <= last[1]) {
        last[1] = Math.max(last[1], e);
      } else {
        merged.push([s, e]);
      }
    }
    return merged;
  }

  function toggleHighlightRange(existing, selStart, selEnd) {
    const selLen = selEnd - selStart;
    if (selLen <= 0) return existing;

    let overlapLen = 0;
    for (const [s, e] of existing) {
      const os = Math.max(s, selStart);
      const oe = Math.min(e, selEnd);
      if (oe > os) overlapLen += (oe - os);
    }

    // If at least 50% of the selected text is already highlighted -> erase highlight on selection
    if (overlapLen / selLen >= 0.5) {
      const next = [];
      for (const [s, e] of existing) {
        if (e <= selStart || s >= selEnd) {
          next.push([s, e]);
        } else {
          if (s < selStart) next.push([s, selStart]);
          if (e > selEnd) next.push([selEnd, e]);
        }
      }
      return mergeRanges(next);
    }

    // Otherwise add & merge highlight
    return mergeRanges([...existing, [selStart, selEnd]]);
  }

  function renderHighlightedText(text, ranges) {
    if (!ranges || !ranges.length) return escapeHtml(text);
    const merged = mergeRanges(ranges);
    let html = '';
    let pos = 0;
    for (const [s, e] of merged) {
      const start = Math.max(0, Math.min(s, text.length));
      const end = Math.max(start, Math.min(e, text.length));
      if (start > pos) html += escapeHtml(text.slice(pos, start));
      if (end > start) html += `<mark class="q-hl">${escapeHtml(text.slice(start, end))}</mark>`;
      pos = end;
    }
    if (pos < text.length) html += escapeHtml(text.slice(pos));
    return html;
  }

  function getSelectionOffsets(container) {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    if (!container.contains(range.startContainer) || !container.contains(range.endContainer)) {
      return null;
    }
    const preStart = document.createRange();
    preStart.selectNodeContents(container);
    preStart.setEnd(range.startContainer, range.startOffset);
    const start = preStart.toString().length;

    const preEnd = document.createRange();
    preEnd.selectNodeContents(container);
    preEnd.setEnd(range.endContainer, range.endOffset);
    const end = preEnd.toString().length;

    return end > start ? [start, end] : null;
  }

  function handleQuestionHighlight() {
    if (!state.activeSession) return;
    const container = $('questionText');
    const offsets = getSelectionOffsets(container);
    if (!offsets) return;

    const [rawStart, rawEnd] = offsets;
    const q = state.activeSession.questions[state.activeSession.currentIndex];
    const selectedStr = q.question.slice(rawStart, rawEnd);
    if (!selectedStr.trim()) return;

    // Trim leading/trailing whitespace from selection
    const leadWs = selectedStr.length - selectedStr.trimStart().length;
    const trailWs = selectedStr.length - selectedStr.trimEnd().length;
    const start = rawStart + leadWs;
    const end = rawEnd - trailWs;
    if (end <= start) return;

    const idx = state.activeSession.currentIndex;
    const current = state.activeSession.highlights[idx] || [];
    state.activeSession.highlights[idx] = toggleHighlightRange(current, start, end);

    const sel = window.getSelection();
    if (sel) sel.removeAllRanges();

    container.innerHTML = renderHighlightedText(q.question, state.activeSession.highlights[idx]);
  }

  function renderExplanationHtml(explanation) {
    if (!explanation) return '';
    const splitRegex = /(?=(?:Loại trừ|Loại [A-D]\b|Phương án [A-D]\b|Các phương án|Thứ tự các phương án))/;
    const match = explanation.match(splitRegex);
    if (!match || match.index <= 0) {
      return `<div class="review-explain"><strong>Giải thích đáp án đúng:</strong> ${escapeHtml(explanation)}</div>`;
    }
    const correctPart = explanation.slice(0, match.index).trim();
    const wrongPart = explanation.slice(match.index).trim();
    return `
      <div class="explain-blocks">
        <div class="review-explain explain-correct">
          <div class="explain-title">Giải thích đáp án đúng</div>
          <div>${escapeHtml(correctPart)}</div>
        </div>
        <div class="review-explain explain-wrong">
          <div class="explain-title">Loại trừ đáp án sai</div>
          <div>${escapeHtml(wrongPart)}</div>
        </div>
      </div>
    `;
  }

  // Formatting helpers
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatDuration(totalSec) {
    const sec = Math.max(0, Math.floor(totalSec));
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }

  function formatDateTime(isoString) {
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    });
  }

  function scoreTier(score10) {
    if (score10 >= 8) return 'good';
    if (score10 >= 5) return 'mid';
    return 'low';
  }

  function gradeLabel(score10) {
    if (score10 >= 9) return 'Xuất sắc';
    if (score10 >= 8) return 'Giỏi';
    if (score10 >= 6.5) return 'Khá';
    if (score10 >= 5) return 'Đạt yêu cầu';
    return 'Cần ôn tập thêm';
  }

  function shuffleArray(items) {
    const arr = items.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  // Modal helpers
  function openModal(title, message, onConfirm, confirmText = 'Xác nhận') {
    $('modalTitle').textContent = title;
    $('modalMessage').textContent = message;
    $('modalConfirmBtn').textContent = confirmText;
    state.modalConfirmCallback = onConfirm;
    $('confirmModal').hidden = false;
  }

  function closeModal() {
    $('confirmModal').hidden = true;
    state.modalConfirmCallback = null;
  }

  function openLightbox(src) {
    $('lightboxMedia').innerHTML = `<img src="${escapeHtml(src)}" alt="Hình minh họa phóng to" />`;
    $('imageLightbox').hidden = false;
  }

  function closeLightbox() {
    $('imageLightbox').hidden = true;
    $('lightboxMedia').innerHTML = '';
  }

  // Navigation
  function showView(viewName) {
    Object.entries(views).forEach(([key, el]) => {
      el.classList.toggle('active', key === viewName);
    });

    $('navHomeBtn').classList.toggle('active', viewName === 'home' || viewName === 'quiz');
    $('navLeaderboardBtn').classList.toggle('active', viewName === 'leaderboard');
    $('navStatsBtn').classList.toggle('active', viewName === 'stats');
    $('navHistoryBtn').classList.toggle('active', viewName === 'history');

    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function updateHeaderBadge() {
    const history = loadHistory();
    $('historyCountBadge').textContent = String(history.length);
  }

  // Home rendering
  function renderQuizSelector() {
    const container = $('quizList');
    if (!QUIZZES.length) {
      container.innerHTML = '<div class="empty-state">Chưa có đề trắc nghiệm nào trong quizzes.js.</div>';
      return;
    }

    container.innerHTML = QUIZZES.map((quiz) => {
      const selected = quiz.id === state.selectedQuizId;
      return `
        <div
          class="quiz-option ${selected ? 'selected' : ''}"
          role="radio"
          aria-checked="${selected}"
          tabindex="0"
          data-quiz-id="${escapeHtml(quiz.id)}"
        >
          <div>
            <div class="quiz-option-title">${escapeHtml(quiz.title)}</div>
            <div class="quiz-option-meta">
              <span class="meta-chip">${escapeHtml(quiz.subject)}</span>
              <span class="meta-chip">${quiz.questions.length} câu hỏi</span>
            </div>
          </div>
        </div>
      `;
    }).join('');

    container.querySelectorAll('.quiz-option').forEach((el) => {
      const select = () => {
        state.selectedQuizId = el.dataset.quizId;
        renderQuizSelector();
      };
      el.addEventListener('click', select);
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          select();
        }
      });
    });
  }

  function renderHomeStatsAndRecent() {
    const history = loadHistory();
    updateHeaderBadge();

    const recentWrap = $('recentHistoryList');
    if (!history.length) {
      recentWrap.innerHTML = '<div class="empty-state">Chưa có lịch sử làm bài. Hãy làm thử đề đầu tiên!</div>';
      return;
    }

    recentWrap.innerHTML = history.slice(0, 5).map((rec) => `
      <div class="recent-item" data-record-id="${escapeHtml(rec.id)}" title="Nhấn để xem chi tiết bài làm">
        <div>
          <div class="recent-name">${escapeHtml(rec.studentName)}</div>
          <div class="recent-sub">${escapeHtml(rec.quizTitle)} • ${formatDateTime(rec.completedAt)}</div>
        </div>
        <span class="score-pill ${scoreTier(rec.score10)}">${rec.score10.toFixed(1)} đ</span>
      </div>
    `).join('');

    recentWrap.querySelectorAll('.recent-item').forEach((item) => {
      item.addEventListener('click', () => {
        const rec = loadHistory().find((r) => r.id === item.dataset.recordId);
        if (rec) openResultView(rec);
      });
    });
  }

  // Global Leaderboard sync (Google Apps Script Web App)
  async function submitGlobalScore(record) {
    if (!GLOBAL_LEADERBOARD_URL) return;
    try {
      const payload = {
        id: record.id,
        quizId: record.quizId,
        quizTitle: record.quizTitle,
        mode: record.mode || 'exam',
        studentName: record.studentName,
        studentCode: record.studentCode || '',
        correctCount: record.correctCount,
        totalQuestions: record.totalQuestions,
        score10: record.score10,
        durationSec: record.durationSec,
        completedAt: record.completedAt
      };
      await fetch(GLOBAL_LEADERBOARD_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload)
      });
      state.globalLeaderboardRecords = null;
    } catch (err) {
      console.warn('Không thể đồng bộ điểm lên bảng xếp hạng Global:', err);
    }
  }

  async function fetchGlobalLeaderboard(forceRefresh = false) {
    if (!GLOBAL_LEADERBOARD_URL) return null;
    if (!forceRefresh && Array.isArray(state.globalLeaderboardRecords)) {
      return state.globalLeaderboardRecords;
    }
    state.globalLeaderboardLoading = true;
    const refreshBtn = $('lbRefreshBtn');
    if (refreshBtn) {
      refreshBtn.hidden = false;
      refreshBtn.disabled = true;
      refreshBtn.textContent = 'Đang tải...';
    }
    try {
      const res = await fetch(`${GLOBAL_LEADERBOARD_URL}?t=${Date.now()}`, { method: 'GET' });
      const data = await res.json();
      if (data && data.ok && Array.isArray(data.records)) {
        state.globalLeaderboardRecords = data.records;
      }
    } catch (err) {
      console.warn('Không thể tải bảng xếp hạng Global:', err);
    } finally {
      state.globalLeaderboardLoading = false;
      if (refreshBtn) {
        refreshBtn.disabled = false;
        refreshBtn.textContent = 'Làm mới';
      }
    }
    return state.globalLeaderboardRecords;
  }

  function mergeLeaderboardRecords(localRecords, globalRecords) {
    if (!Array.isArray(globalRecords)) return localRecords;
    const byId = new Map();
    globalRecords.forEach((r) => {
      if (r && r.id) byId.set(r.id, r);
    });
    localRecords.forEach((r) => {
      if (r && r.id) byId.set(r.id, r);
    });
    return Array.from(byId.values());
  }

  // Leaderboard View
  function compareAttempts(a, b) {
    if (b.score10 !== a.score10) return b.score10 - a.score10;
    const durA = a.durationSec || 999999;
    const durB = b.durationSec || 999999;
    if (durA !== durB) return durA - durB;
    return new Date(a.completedAt).getTime() - new Date(b.completedAt).getTime();
  }

  function renderLeaderboardView(focusQuizId, forceRefresh = false) {
    const localHistory = loadHistory();
    const localIdSet = new Set(localHistory.map((r) => r.id));
    updateHeaderBadge();

    const refreshBtn = $('lbRefreshBtn');
    if (refreshBtn) refreshBtn.hidden = !GLOBAL_LEADERBOARD_URL;

    if (GLOBAL_LEADERBOARD_URL && (forceRefresh || state.globalLeaderboardRecords === null) && !state.globalLeaderboardLoading) {
      fetchGlobalLeaderboard(forceRefresh).then(() => {
        if (views.leaderboard.classList.contains('active')) {
          renderLeaderboardView(state.leaderboardQuizId, false);
        }
      });
    }

    const history = mergeLeaderboardRecords(localHistory, state.globalLeaderboardRecords);

    // Build list of quizzes (current quizzes + any archived quizId present in history)
    const quizList = QUIZZES.map((q) => ({ id: q.id, title: q.title }));
    history.forEach((r) => {
      if (!quizList.some((q) => q.id === r.quizId)) {
        quizList.push({ id: r.quizId, title: r.quizTitle });
      }
    });

    if (focusQuizId && quizList.some((q) => q.id === focusQuizId)) {
      state.leaderboardQuizId = focusQuizId;
    } else if (!state.leaderboardQuizId || !quizList.some((q) => q.id === state.leaderboardQuizId)) {
      state.leaderboardQuizId = quizList[0] ? quizList[0].id : null;
    }

    // Render quiz tabs
    const tabsWrap = $('lbQuizTabs');
    tabsWrap.innerHTML = quizList.map((q) => {
      const count = history.filter((r) => r.quizId === q.id).length;
      const active = q.id === state.leaderboardQuizId;
      return `
        <button type="button" class="lb-quiz-tab ${active ? 'active' : ''}" role="tab" aria-selected="${active}" data-lb-quiz="${escapeHtml(q.id)}">
          <span>${escapeHtml(q.title)}</span>
          <span class="lb-tab-count">${count}</span>
        </button>
      `;
    }).join('');

    tabsWrap.querySelectorAll('[data-lb-quiz]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.leaderboardQuizId = btn.dataset.lbQuiz;
        renderLeaderboardView();
      });
    });

    document.querySelectorAll('#lbModePills .pill').forEach((p) => {
      p.classList.toggle('active', p.dataset.lbMode === state.leaderboardMode);
    });

    const quizRecords = history.filter((r) => r.quizId === state.leaderboardQuizId);
    let ranked = [];

    if (state.leaderboardMode === 'best') {
      const bestByUser = new Map();
      quizRecords.forEach((rec) => {
        const key = `${(rec.studentName || '').trim().toLowerCase()}|${(rec.studentCode || '').trim().toLowerCase()}`;
        const existing = bestByUser.get(key);
        if (!existing || compareAttempts(rec, existing) < 0) {
          bestByUser.set(key, rec);
        }
      });
      ranked = Array.from(bestByUser.values()).sort(compareAttempts);
    } else {
      ranked = quizRecords.slice().sort(compareAttempts);
    }

    const isEmpty = ranked.length === 0;
    $('lbEmptyState').hidden = !isEmpty;
    $('lbContent').hidden = isEmpty;
    if (isEmpty) return;

    const currentUser = loadLastUser();
    const currentKey = currentUser && currentUser.name
      ? `${currentUser.name.trim().toLowerCase()}|${(currentUser.code || '').trim().toLowerCase()}`
      : '';

    // Top 3 podium
    const top3 = ranked.slice(0, 3);
    $('lbPodium').innerHTML = top3.map((rec, idx) => {
      const rank = idx + 1;
      return `
        <div class="podium-card rank-${rank}">
          <div class="podium-medal" aria-label="Hạng ${rank}">#${rank}</div>
          <div class="podium-name">${escapeHtml(rec.studentName)}</div>
          ${rec.studentCode ? `<div class="podium-code">${escapeHtml(rec.studentCode)}</div>` : ''}
          <div class="podium-score">${rec.score10.toFixed(1)} đ</div>
          <div class="podium-meta">${rec.correctCount}/${rec.totalQuestions} đúng • <span class="mono">${formatDuration(rec.durationSec)}</span></div>
        </div>
      `;
    }).join('');

    // Full table
    const tbody = $('lbTableBody');
    tbody.innerHTML = ranked.map((rec, idx) => {
      const rank = idx + 1;
      const recKey = `${(rec.studentName || '').trim().toLowerCase()}|${(rec.studentCode || '').trim().toLowerCase()}`;
      const isMe = Boolean(currentKey && recKey === currentKey);
      const rankClass = rank <= 3 ? `r${rank}` : '';
      const canReview = localIdSet.has(rec.id);
      return `
        <tr class="${isMe ? 'is-me' : ''}">
          <td><span class="lb-rank-badge ${rankClass}">#${rank}</span></td>
          <td>
            <div class="lb-student-cell">
              <span class="lb-mini-avatar">${escapeHtml(getInitials(rec.studentName))}</span>
              <div>
                <strong>${escapeHtml(rec.studentName)}</strong>${isMe ? '<span class="lb-you-tag">Bạn</span>' : ''}
                ${rec.studentCode ? `<div class="muted-small">${escapeHtml(rec.studentCode)}</div>` : ''}
              </div>
            </div>
          </td>
          <td><span class="score-pill ${scoreTier(rec.score10)}">${rec.score10.toFixed(1)} / 10</span></td>
          <td><strong>${rec.correctCount}</strong> / ${rec.totalQuestions}</td>
          <td class="mono">${formatDuration(rec.durationSec)}</td>
          <td class="muted-small">${formatDateTime(rec.completedAt)}</td>
          <td>${canReview ? `<button type="button" class="btn btn-secondary btn-sm" data-lb-view="${escapeHtml(rec.id)}">Xem bài</button>` : ''}</td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('[data-lb-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rec = loadHistory().find((r) => r.id === btn.dataset.lbView);
        if (rec) openResultView(rec);
      });
    });
  }

  // Stats View
  function populateStatsFilters(history) {
    const quizSelect = $('statsQuizFilter');
    const studentSelect = $('statsStudentFilter');
    const prevQuiz = quizSelect.value || 'all';
    const prevStudent = studentSelect.value || 'all';

    const quizMap = new Map();
    history.forEach((r) => {
      if (!quizMap.has(r.quizId)) quizMap.set(r.quizId, r.quizTitle);
    });
    const students = Array.from(new Set(history.map((r) => r.studentName).filter(Boolean))).sort();

    quizSelect.innerHTML = `<option value="all">Tất cả đề thi (${quizMap.size})</option>` +
      Array.from(quizMap.entries()).map(([id, title]) =>
        `<option value="${escapeHtml(id)}">${escapeHtml(title)}</option>`
      ).join('');
    quizSelect.value = quizMap.has(prevQuiz) ? prevQuiz : 'all';

    studentSelect.innerHTML = `<option value="all">Tất cả thí sinh (${students.length})</option>` +
      students.map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('');
    studentSelect.value = students.includes(prevStudent) ? prevStudent : 'all';
  }

  function pctTier(pct) {
    if (pct >= 80) return 'good';
    if (pct >= 50) return 'mid';
    return 'low';
  }

  function parseTagParts(tag) {
    if (!tag) return { clo: '', topic: '' };
    const parts = tag.split('—').map((s) => s.trim()).filter(Boolean);
    const clo = parts[0] && /^CLO\s*\d+/i.test(parts[0]) ? parts[0] : '';
    const topic = parts.length >= 2 ? parts[1] : '';
    return { clo, topic };
  }

  function renderStatsView() {
    const history = loadHistory();
    updateHeaderBadge();
    populateStatsFilters(history);

    const quizFilter = $('statsQuizFilter').value;
    const studentFilter = $('statsStudentFilter').value;

    const filtered = history.filter((r) => {
      if (quizFilter !== 'all' && r.quizId !== quizFilter) return false;
      if (studentFilter !== 'all' && r.studentName !== studentFilter) return false;
      return true;
    });

    const isEmpty = filtered.length === 0;
    $('statsEmptyState').hidden = !isEmpty;
    $('statsContent').hidden = isEmpty;
    if (isEmpty) return;

    // 1. KPI Summary
    const totalAttempts = filtered.length;
    const scores = filtered.map((r) => r.score10);
    const avgScore = scores.reduce((a, b) => a + b, 0) / totalAttempts;
    const bestScore = Math.max(...scores);
    const worstScore = Math.min(...scores);
    const totalCorrect = filtered.reduce((s, r) => s + r.correctCount, 0);
    const totalQuestions = filtered.reduce((s, r) => s + r.totalQuestions, 0);
    const overallAcc = totalQuestions ? Math.round((totalCorrect / totalQuestions) * 100) : 0;
    const totalDur = filtered.reduce((s, r) => s + (r.durationSec || 0), 0);
    const avgDur = Math.round(totalDur / totalAttempts);
    const secPerQ = totalQuestions ? (totalDur / totalQuestions).toFixed(1) : '0';
    const passCount = filtered.filter((r) => r.score10 >= 5).length;
    const passRate = Math.round((passCount / totalAttempts) * 100);

    $('statsKpiGrid').innerHTML = `
      <div class="kpi-card accent">
        <span class="kpi-label">Tổng lượt làm bài</span>
        <strong class="kpi-value">${totalAttempts}</strong>
        <span class="kpi-sub">${totalQuestions} lượt trả lời câu hỏi</span>
      </div>
      <div class="kpi-card accent">
        <span class="kpi-label">Điểm trung bình</span>
        <strong class="kpi-value">${avgScore.toFixed(2)} / 10</strong>
        <span class="kpi-sub">Cao nhất: ${bestScore.toFixed(1)} • Thấp nhất: ${worstScore.toFixed(1)}</span>
      </div>
      <div class="kpi-card accent">
        <span class="kpi-label">Tỷ lệ trả lời đúng</span>
        <strong class="kpi-value">${overallAcc}%</strong>
        <span class="kpi-sub">${totalCorrect} / ${totalQuestions} câu chính xác</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Tỷ lệ đạt (≥ 5.0 đ)</span>
        <strong class="kpi-value">${passRate}%</strong>
        <span class="kpi-sub">${passCount} / ${totalAttempts} lượt đạt</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Thời gian trung bình / bài</span>
        <strong class="kpi-value">${formatDuration(avgDur)}</strong>
        <span class="kpi-sub">Trung bình ${secPerQ} giây / câu</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Tổng thời gian ôn luyện</span>
        <strong class="kpi-value">${formatDuration(totalDur)}</strong>
        <span class="kpi-sub">Cập nhật gần nhất: ${formatDateTime(filtered[0].completedAt)}</span>
      </div>
    `;

    // 2. Trend chart (chronological, up to last 12)
    const recentChrono = filtered.slice(0, 12).reverse();
    $('trendSubtitle').textContent = `${recentChrono.length} lượt gần nhất`;
    $('statsTrendChart').innerHTML = recentChrono.map((r, idx) => {
      const hPct = Math.max(6, Math.round((r.score10 / 10) * 100));
      const dt = new Date(r.completedAt);
      const shortDate = Number.isNaN(dt.getTime())
        ? `#${idx + 1}`
        : `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}`;
      return `
        <div class="trend-col" title="${escapeHtml(r.studentName)} • ${escapeHtml(r.quizTitle)} • ${r.score10.toFixed(1)}/10 (${formatDateTime(r.completedAt)})">
          <span class="trend-score">${r.score10.toFixed(1)}</span>
          <div class="trend-bar-wrap">
            <div class="trend-bar ${scoreTier(r.score10)}" style="height: ${hPct}%"></div>
          </div>
          <span class="trend-label">${shortDate}</span>
        </div>
      `;
    }).join('');

    // 3. Breakdown by Quiz
    const quizStats = new Map();
    filtered.forEach((r) => {
      const cur = quizStats.get(r.quizId) || { title: r.quizTitle, count: 0, scoreSum: 0, best: 0, correct: 0, total: 0 };
      cur.count += 1;
      cur.scoreSum += r.score10;
      cur.best = Math.max(cur.best, r.score10);
      cur.correct += r.correctCount;
      cur.total += r.totalQuestions;
      quizStats.set(r.quizId, cur);
    });
    $('statsByQuiz').innerHTML = Array.from(quizStats.values()).map((q) => {
      const avg = q.scoreSum / q.count;
      const acc = q.total ? Math.round((q.correct / q.total) * 100) : 0;
      return `
        <div class="breakdown-item">
          <div class="breakdown-head">
            <span class="breakdown-name">${escapeHtml(q.title)}</span>
            <span class="breakdown-val">TB ${avg.toFixed(1)} đ • Cao nhất ${q.best.toFixed(1)} • ${q.count} lượt</span>
          </div>
          <div class="breakdown-track">
            <div class="breakdown-fill ${pctTier(acc)}" style="width: ${acc}%"></div>
          </div>
        </div>
      `;
    }).join('');

    // 4. Breakdown by CLO & Topic + Weak Questions
    const cloMap = new Map();
    const topicMap = new Map();
    const qMissMap = new Map();

    filtered.forEach((r) => {
      (r.details || []).forEach((d) => {
        const { clo, topic } = parseTagParts(d.tag);
        if (clo) {
          const c = cloMap.get(clo) || { correct: 0, total: 0 };
          c.total += 1;
          if (d.isCorrect) c.correct += 1;
          cloMap.set(clo, c);
        }
        if (topic) {
          const t = topicMap.get(topic) || { correct: 0, total: 0 };
          t.total += 1;
          if (d.isCorrect) t.correct += 1;
          topicMap.set(topic, t);
        }

        const qKey = d.question;
        const m = qMissMap.get(qKey) || {
          question: d.question,
          tag: d.tag || '',
          correctOptionText: d.options ? d.options[d.correctAnswer] : '',
          citations: d.citations || [],
          wrong: 0,
          total: 0
        };
        m.total += 1;
        if (!d.isCorrect) m.wrong += 1;
        qMissMap.set(qKey, m);
      });
    });

    const hasCloOrTopic = cloMap.size > 0 || topicMap.size > 0;
    $('statsCloTopicRow').hidden = !hasCloOrTopic;
    if (hasCloOrTopic) {
      const cloEntries = Array.from(cloMap.entries()).sort((a, b) => a[0].localeCompare(b[0]));
      $('statsByClo').innerHTML = cloEntries.length
        ? cloEntries.map(([name, v]) => {
            const pct = Math.round((v.correct / v.total) * 100);
            return `
              <div class="breakdown-item">
                <div class="breakdown-head">
                  <span class="breakdown-name">${escapeHtml(name)}</span>
                  <span class="breakdown-val">${v.correct}/${v.total} đúng (${pct}%)</span>
                </div>
                <div class="breakdown-track">
                  <div class="breakdown-fill ${pctTier(pct)}" style="width: ${pct}%"></div>
                </div>
              </div>
            `;
          }).join('')
        : '<div class="empty-state">Đề này không phân nhóm CLO.</div>';

      const topicEntries = Array.from(topicMap.entries())
        .map(([name, v]) => ({ name, ...v, pct: Math.round((v.correct / v.total) * 100) }))
        .sort((a, b) => a.pct - b.pct);
      $('statsByTopic').innerHTML = topicEntries.length
        ? topicEntries.map((t) => `
            <div class="breakdown-item">
              <div class="breakdown-head">
                <span class="breakdown-name">${escapeHtml(t.name)}</span>
                <span class="breakdown-val">${t.correct}/${t.total} đúng (${t.pct}%)</span>
              </div>
              <div class="breakdown-track">
                <div class="breakdown-fill ${pctTier(t.pct)}" style="width: ${t.pct}%"></div>
              </div>
            </div>
          `).join('')
        : '<div class="empty-state">Đề này không phân theo chủ đề.</div>';
    }

    // 5. Top Missed Questions
    const weakList = Array.from(qMissMap.values())
      .filter((x) => x.wrong > 0)
      .sort((a, b) => (b.wrong / b.total) - (a.wrong / a.total) || b.wrong - a.wrong)
      .slice(0, 8);

    $('statsWeakQuestions').innerHTML = weakList.length
      ? weakList.map((w) => {
          const wrongPct = Math.round((w.wrong / w.total) * 100);
          const linksHtml = w.citations && w.citations.length
            ? `<div class="citation-links">${w.citations.map((c) => `
                <a class="citation-chip" href="${escapeHtml(c.url)}" target="_blank" rel="noopener noreferrer">
                  <span>${escapeHtml(c.label)}</span> ↗
                </a>`).join('')}</div>`
            : '';
          const cleanWeakTag = (w.tag || '').replace(/\s*—\s*Câu gốc.*$/i, '').trim();
          return `
            <div class="weak-item">
              <div class="weak-head">
                <span class="question-badge">${escapeHtml(cleanWeakTag || 'Câu hỏi cần ôn lại')}</span>
                <span class="review-status wrong">Sai ${w.wrong}/${w.total} lần (${wrongPct}%)</span>
              </div>
              <div class="weak-q">${escapeHtml(w.question)}</div>
              <div class="weak-ans">Đáp án đúng: ${escapeHtml(w.correctOptionText)}</div>
              ${linksHtml}
            </div>
          `;
        }).join('')
      : '<div class="empty-state">Tuyệt vời! Chưa có câu nào bị làm sai trong bộ lọc hiện tại.</div>';
  }

  // Start quiz
  function prepareQuestions(rawQuestions, shuffleQ, shuffleOpt) {
    let prepared = rawQuestions.map((q) => {
      const indexedOpts = q.options.map((text, idx) => ({ text, isCorrect: idx === q.answer }));
      const finalOpts = shuffleOpt ? shuffleArray(indexedOpts) : indexedOpts;
      const newAnswerIndex = finalOpts.findIndex((o) => o.isCorrect);
      return {
        id: q.id,
        tag: q.tag || '',
        isSample: Boolean(q.isSample),
        question: q.question,
        images: Array.isArray(q.images) ? q.images : [],
        options: finalOpts.map((o) => o.text),
        answer: newAnswerIndex,
        explanation: q.explanation || '',
        sourceText: q.sourceText || '',
        citations: Array.isArray(q.citations) ? q.citations : []
      };
    });

    if (shuffleQ) {
      prepared = shuffleArray(prepared);
    }
    return prepared;
  }

  function startQuiz(quizId, studentName, studentCode, shuffleQ, shuffleOpt, mode = 'exam') {
    const quiz = QUIZZES.find((q) => q.id === quizId);
    if (!quiz) return;

    stopTimer();
    const questions = prepareQuestions(quiz.questions, shuffleQ, shuffleOpt);

    state.activeSession = {
      quizId: quiz.id,
      quizTitle: quiz.title,
      mode: mode === 'practice' ? 'practice' : 'exam',
      studentName,
      studentCode,
      questions,
      answers: new Array(questions.length).fill(null),
      flagged: new Array(questions.length).fill(false),
      highlights: new Array(questions.length).fill(null).map(() => []),
      currentIndex: 0,
      startedAt: Date.now(),
      elapsedSec: 0
    };

    const modeSuffix = state.activeSession.mode === 'practice' ? ' • Tập luyện' : '';
    $('quizTitleDisplay').textContent = quiz.title;
    $('quizStudentDisplay').textContent = (studentCode
      ? `Thí sinh: ${studentName} (${studentCode})`
      : `Thí sinh: ${studentName}`) + modeSuffix;
    $('examTimer').textContent = '00:00';

    state.timerId = window.setInterval(() => {
      if (!state.activeSession) return;
      state.activeSession.elapsedSec = Math.floor((Date.now() - state.activeSession.startedAt) / 1000);
      $('examTimer').textContent = formatDuration(state.activeSession.elapsedSec);
    }, 1000);

    renderQuizQuestion();
    showView('quiz');
    playSound('nav');
  }

  function stopTimer() {
    if (state.timerId) {
      clearInterval(state.timerId);
      state.timerId = null;
    }
  }

  // Render quiz question & palette
  function renderQuizQuestion() {
    const session = state.activeSession;
    if (!session) return;

    const { questions, currentIndex, answers, flagged } = session;
    const q = questions[currentIndex];
    const total = questions.length;
    const answeredCount = answers.filter((a) => a !== null).length;
    const pct = Math.round((answeredCount / total) * 100);

    $('progressText').textContent = `Đã trả lời ${answeredCount} / ${total} câu`;
    $('progressPercent').textContent = `${pct}%`;
    $('progressFill').style.width = `${pct}%`;

    $('questionNumberBadge').textContent = `Câu ${currentIndex + 1} / ${total}`;
    $('questionText').innerHTML = renderHighlightedText(q.question, session.highlights[currentIndex] || []);

    const mediaWrap = $('questionMedia');
    if (q.images && q.images.length) {
      mediaWrap.hidden = false;
      mediaWrap.innerHTML = q.images.map((src) => `
        <figure class="question-figure">
          <img src="${escapeHtml(src)}" alt="Hình minh họa câu ${currentIndex + 1}" loading="lazy" data-zoom-src="${escapeHtml(src)}" />
        </figure>
      `).join('');
      mediaWrap.querySelectorAll('[data-zoom-src]').forEach((img) => {
        img.addEventListener('click', () => openLightbox(img.dataset.zoomSrc));
      });
    } else {
      mediaWrap.hidden = true;
      mediaWrap.innerHTML = '';
    }

    const flagBtn = $('flagQuestionBtn');
    const isFlagged = flagged[currentIndex];
    flagBtn.classList.toggle('flagged', isFlagged);
    flagBtn.setAttribute('aria-pressed', String(isFlagged));
    $('flagQuestionLabel').textContent = isFlagged ? 'Đã đánh dấu' : 'Đánh dấu xem lại';

    const isPractice = session.mode === 'practice';
    const userAns = answers[currentIndex];
    const revealed = isPractice && userAns !== null;

    const optionsList = $('optionsList');
    optionsList.innerHTML = q.options.map((optText, idx) => {
      const selected = userAns === idx;
      const classes = ['option-btn'];
      if (revealed) {
        classes.push('is-locked');
        if (idx === q.answer) classes.push('is-correct');
        else if (selected) classes.push('is-wrong');
      } else if (selected) {
        classes.push('selected');
      }
      return `
        <button
          type="button"
          class="${classes.join(' ')}"
          role="radio"
          aria-checked="${selected}"
          data-opt-index="${idx}"
        >
          <span class="option-letter">${LETTERS[idx] || idx + 1}</span>
          <span class="option-text">${escapeHtml(optText)}</span>
        </button>
      `;
    }).join('');

    optionsList.querySelectorAll('.option-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectOption(Number(btn.dataset.optIndex));
      });
    });

    // Immediate feedback box in Practice mode
    const fbWrap = $('practiceFeedback');
    if (revealed) {
      const isCorrect = userAns === q.answer;
      fbWrap.hidden = false;
      fbWrap.className = `practice-feedback ${isCorrect ? 'correct' : 'wrong'}`;

      const explainHtml = renderExplanationHtml(q.explanation);

      const citations = Array.isArray(q.citations) ? q.citations : [];
      let sourceHtml = '';
      if (q.sourceText || citations.length) {
        const linksHtml = citations.length
          ? `<div class="citation-links">${citations.map((c) => `
              <a class="citation-chip" href="${escapeHtml(c.url)}" target="_blank" rel="noopener noreferrer" title="Mở file trên Google Drive">
                <span>${escapeHtml(c.label)}</span> ↗
              </a>`).join('')}</div>`
          : '';
        sourceHtml = `
          <div class="review-source">
            ${q.sourceText ? `<div class="review-source-text"><strong>Nguồn trích dẫn:</strong> ${escapeHtml(q.sourceText)}</div>` : ''}
            ${linksHtml}
          </div>
        `;
      }

      fbWrap.innerHTML = `
        <div class="practice-feedback-head">
          <span class="review-status ${isCorrect ? 'correct' : 'wrong'}">${isCorrect ? 'Chính xác' : `Chưa đúng — Đáp án đúng: ${LETTERS[q.answer]}`}</span>
        </div>
        ${explainHtml}
        ${sourceHtml}
      `;
    } else {
      fbWrap.hidden = true;
      fbWrap.innerHTML = '';
    }

    $('prevQuestionBtn').disabled = currentIndex === 0;
    const nextBtn = $('nextQuestionBtn');
    if (currentIndex === total - 1) {
      nextBtn.textContent = 'Nộp bài ✓';
      nextBtn.className = 'btn btn-primary';
    } else {
      nextBtn.textContent = 'Câu tiếp theo →';
      nextBtn.className = 'btn btn-navy';
    }

    renderQuestionPalette();
  }

  function renderQuestionPalette() {
    const session = state.activeSession;
    if (!session) return;

    const isPractice = session.mode === 'practice';
    const palette = $('questionPalette');
    palette.innerHTML = session.questions.map((q, idx) => {
      const classes = ['palette-btn'];
      if (session.answers[idx] !== null) {
        classes.push('answered');
        if (isPractice) {
          classes.push(session.answers[idx] === q.answer ? 'is-correct' : 'is-wrong');
        }
      }
      if (idx === session.currentIndex) classes.push('current');
      if (session.flagged[idx]) classes.push('flagged');
      return `<button type="button" class="${classes.join(' ')}" data-q-index="${idx}" aria-label="Câu ${idx + 1}">${idx + 1}</button>`;
    }).join('');

    palette.querySelectorAll('.palette-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        goToQuestion(Number(btn.dataset.qIndex));
      });
    });
  }

  function selectOption(optIndex) {
    if (!state.activeSession) return;
    const idx = state.activeSession.currentIndex;
    if (state.activeSession.mode === 'practice' && state.activeSession.answers[idx] !== null) {
      return;
    }
    state.activeSession.answers[idx] = optIndex;
    if (state.activeSession.mode === 'practice') {
      const q = state.activeSession.questions[idx];
      playSound(optIndex === q.answer ? 'correct' : 'wrong');
    } else {
      playSound('select');
    }
    renderQuizQuestion();
  }

  function requestSubmitQuiz() {
    const session = state.activeSession;
    if (!session) return;

    const unanswered = session.answers.filter((a) => a === null).length;
    const msg = unanswered > 0
      ? `Bạn còn ${unanswered} câu chưa trả lời. Bạn có chắc chắn muốn nộp bài ngay bây giờ không?`
      : 'Bạn đã trả lời tất cả các câu hỏi. Xác nhận nộp bài để chấm điểm?';

    openModal('Xác nhận nộp bài', msg, finishQuiz, 'Nộp bài');
  }

  function finishQuiz() {
    const session = state.activeSession;
    if (!session) return;

    stopTimer();
    const durationSec = Math.max(1, Math.floor((Date.now() - session.startedAt) / 1000));
    const total = session.questions.length;
    let correctCount = 0;

    const details = session.questions.map((q, idx) => {
      const userAnswer = session.answers[idx];
      const isCorrect = userAnswer === q.answer;
      if (isCorrect) correctCount += 1;
      return {
        tag: q.tag || '',
        isSample: Boolean(q.isSample),
        question: q.question,
        images: Array.isArray(q.images) ? q.images : [],
        options: q.options,
        correctAnswer: q.answer,
        userAnswer,
        isCorrect,
        explanation: q.explanation,
        sourceText: q.sourceText || '',
        citations: Array.isArray(q.citations) ? q.citations : []
      };
    });

    const score10 = Number(((correctCount / total) * 10).toFixed(2));
    const record = {
      id: `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      quizId: session.quizId,
      quizTitle: session.quizTitle,
      mode: session.mode || 'exam',
      studentName: session.studentName,
      studentCode: session.studentCode,
      correctCount,
      totalQuestions: total,
      score10,
      durationSec,
      completedAt: new Date().toISOString(),
      details
    };

    const history = loadHistory();
    history.unshift(record);
    saveHistory(history);
    submitGlobalScore(record);

    state.activeSession = null;
    renderHomeStatsAndRecent();
    openResultView(record);
    playSound(record.score10 >= 5 ? 'finishGood' : 'finishLow');
  }

  // Result & Review View
  function openResultView(record) {
    state.viewingRecord = record;
    state.reviewFilter = 'all';

    $('resultScoreValue').textContent = record.score10.toFixed(1);
    $('resultGradeBadge').textContent = gradeLabel(record.score10);
    $('resultHeading').textContent = record.quizTitle;

    const studentPart = record.studentCode
      ? `${record.studentName} (${record.studentCode})`
      : record.studentName;
    $('resultMetaText').textContent = `Thí sinh: ${studentPart} • Nộp lúc ${formatDateTime(record.completedAt)}`;

    $('resultCorrectCount').textContent = `${record.correctCount} / ${record.totalQuestions}`;
    const accuracy = Math.round((record.correctCount / record.totalQuestions) * 100);
    $('resultAccuracy').textContent = `${accuracy}%`;
    $('resultDuration').textContent = formatDuration(record.durationSec);

    document.querySelectorAll('#reviewFilterPills .pill').forEach((pill) => {
      pill.classList.toggle('active', pill.dataset.filter === 'all');
    });

    renderReviewList();
    showView('result');
  }

  function renderReviewList() {
    const rec = state.viewingRecord;
    if (!rec) return;

    const items = rec.details
      .map((d, idx) => ({ ...d, index: idx }))
      .filter((d) => {
        if (state.reviewFilter === 'correct') return d.isCorrect;
        if (state.reviewFilter === 'wrong') return !d.isCorrect;
        return true;
      });

    const wrap = $('reviewList');
    if (!items.length) {
      wrap.innerHTML = '<div class="empty-state">Không có câu hỏi nào khớp bộ lọc này.</div>';
      return;
    }

    wrap.innerHTML = items.map((item) => {
      const statusText = item.isCorrect
        ? 'Chính xác'
        : item.userAnswer === null
          ? 'Chưa trả lời'
          : 'Chưa đúng';

      const optsHtml = item.options.map((optText, optIdx) => {
        const classes = ['review-opt'];
        let tag = '';
        if (optIdx === item.correctAnswer) {
          classes.push('is-correct');
          tag = ' ✓ (Đáp án đúng)';
        } else if (optIdx === item.userAnswer && !item.isCorrect) {
          classes.push('is-wrong-pick');
          tag = ' ✗ (Bạn chọn)';
        }
        return `<div class="${classes.join(' ')}"><strong>${LETTERS[optIdx]}.</strong> ${escapeHtml(optText)}${tag}</div>`;
      }).join('');

      const explainHtml = renderExplanationHtml(item.explanation);

      const citations = Array.isArray(item.citations) ? item.citations : [];
      let sourceHtml = '';
      if (item.sourceText || citations.length) {
        const linksHtml = citations.length
          ? `<div class="citation-links">${citations.map((c) => `
              <a class="citation-chip" href="${escapeHtml(c.url)}" target="_blank" rel="noopener noreferrer" title="Mở file trên Google Drive">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                  <polyline points="14 2 14 8 20 8"></polyline>
                </svg>
                <span>${escapeHtml(c.label)}</span>
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
                  <polyline points="15 3 21 3 21 9"></polyline>
                  <line x1="10" y1="14" x2="21" y2="3"></line>
                </svg>
              </a>`).join('')}</div>`
          : '';
        sourceHtml = `
          <div class="review-source">
            ${item.sourceText ? `<div class="review-source-text"><strong>Nguồn trích dẫn:</strong> ${escapeHtml(item.sourceText)}</div>` : ''}
            ${linksHtml}
          </div>
        `;
      }

      const cleanTag = (item.tag || '').replace(/\s*—\s*Câu gốc.*$/i, '').trim();
      const tagLabel = cleanTag ? `Câu ${item.index + 1} • ${cleanTag}` : `Câu ${item.index + 1}`;

      const reviewMediaHtml = item.images && item.images.length
        ? `<div class="review-media">${item.images.map((src) => `
            <img src="${escapeHtml(src)}" alt="Hình minh họa câu ${item.index + 1}" loading="lazy" data-zoom-src="${escapeHtml(src)}" />
          `).join('')}</div>`
        : '';

      return `
        <article class="review-item ${item.isCorrect ? 'correct' : 'wrong'}">
          <div class="review-item-head">
            <span class="question-badge">${escapeHtml(tagLabel)}</span>
            <span class="review-status ${item.isCorrect ? 'correct' : 'wrong'}">${statusText}</span>
          </div>
          <div class="review-q-title">${escapeHtml(item.question)}</div>
          ${reviewMediaHtml}
          <div class="review-answers">${optsHtml}</div>
          ${explainHtml}
          ${sourceHtml}
        </article>
      `;
    }).join('');

    wrap.querySelectorAll('[data-zoom-src]').forEach((img) => {
      img.addEventListener('click', () => openLightbox(img.dataset.zoomSrc));
    });
  }

  // History View
  function renderHistoryView() {
    const query = ($('historySearchInput').value || '').trim().toLowerCase();
    const history = loadHistory();
    updateHeaderBadge();

    const filtered = history.filter((rec) => {
      if (!query) return true;
      const hay = `${rec.studentName} ${rec.studentCode || ''} ${rec.quizTitle}`.toLowerCase();
      return hay.includes(query);
    });

    const wrap = $('historyTableWrap');
    if (!filtered.length) {
      wrap.innerHTML = history.length
        ? '<div class="empty-state">Không tìm thấy lượt làm bài nào phù hợp với từ khóa.</div>'
        : '<div class="empty-state">Chưa có lịch sử làm bài nào được lưu.</div>';
      return;
    }

    wrap.innerHTML = filtered.map((rec) => {
      const student = rec.studentCode
        ? `${rec.studentName} (${rec.studentCode})`
        : rec.studentName;
      return `
        <div class="history-item">
          <div class="history-main">
            <h4>${escapeHtml(student)} — ${escapeHtml(rec.quizTitle)}${rec.mode === 'practice' ? '<span class="mode-tag">Tập luyện</span>' : ''}</h4>
            <div class="history-meta">
              <span>Đúng: <strong>${rec.correctCount}/${rec.totalQuestions}</strong></span>
              <span>Thời gian: <strong class="mono">${formatDuration(rec.durationSec)}</strong></span>
              <span>Ngày: ${formatDateTime(rec.completedAt)}</span>
            </div>
          </div>
          <div class="history-right">
            <span class="score-pill ${scoreTier(rec.score10)}">${rec.score10.toFixed(1)} / 10</span>
            <button type="button" class="btn btn-secondary btn-sm" data-view-rec="${escapeHtml(rec.id)}">Xem chi tiết</button>
            <button type="button" class="btn btn-ghost btn-sm" data-del-rec="${escapeHtml(rec.id)}" title="Xóa bản ghi này">Xóa</button>
          </div>
        </div>
      `;
    }).join('');

    wrap.querySelectorAll('[data-view-rec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rec = loadHistory().find((r) => r.id === btn.dataset.viewRec);
        if (rec) openResultView(rec);
      });
    });

    wrap.querySelectorAll('[data-del-rec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.delRec;
        openModal('Xóa bản ghi lịch sử', 'Bạn có chắc muốn xóa lượt làm bài này khỏi lịch sử?', () => {
          const next = loadHistory().filter((r) => r.id !== id);
          saveHistory(next);
          renderHomeStatsAndRecent();
          renderHistoryView();
        }, 'Xóa');
      });
    });
  }

  function exportHistoryCsv() {
    const history = loadHistory();
    if (!history.length) {
      openModal('Chưa có dữ liệu', 'Hiện chưa có lịch sử làm bài nào để xuất file CSV.', () => {}, 'Đóng');
      return;
    }

    const header = ['Ho va ten', 'MSSV/Lop', 'De thi', 'So cau dung', 'Tong so cau', 'Diem (thang 10)', 'Thoi gian (giay)', 'Thoi diem nop'];
    const csvEscape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = history.map((r) => [
      r.studentName,
      r.studentCode || '',
      r.quizTitle,
      r.correctCount,
      r.totalQuestions,
      r.score10.toFixed(2),
      r.durationSec,
      formatDateTime(r.completedAt)
    ].map(csvEscape).join(','));

    const csvContent = '\uFEFF' + [header.map(csvEscape).join(','), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `vlu-quiz-history-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  // Event bindings
  function bindEvents() {
    // Header navigation
    const handleGoHome = (e) => {
      if (e) e.preventDefault();
      if (state.activeSession) {
        openModal('Thoát bài làm đang mở?', 'Tiến độ bài làm hiện tại sẽ không được lưu nếu bạn rời đi.', () => {
          stopTimer();
          state.activeSession = null;
          renderHomeStatsAndRecent();
          showView('home');
        }, 'Rời khỏi bài');
        return;
      }
      renderHomeStatsAndRecent();
      showView('home');
    };

    $('navHomeBtn').addEventListener('click', handleGoHome);

    $('soundToggleBtn').addEventListener('click', () => {
      setSoundEnabled(!soundEnabled);
      if (soundEnabled) playSound('select');
    });

    // Basic login controls
    $('openLoginBtn').addEventListener('click', () => openLoginModal(false));
    $('editProfileBtn').addEventListener('click', () => openLoginModal(false));
    $('loginCancelBtn').addEventListener('click', closeLoginModal);
    $('loginModal').addEventListener('click', (e) => {
      if (e.target === $('loginModal')) closeLoginModal();
    });
    $('loginNameInput').addEventListener('input', () => {
      $('loginNameError').textContent = '';
      $('loginNameInput').classList.remove('input-error');
    });
    $('loginForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = $('loginNameInput').value.trim();
      const code = $('loginCodeInput').value.trim();
      if (!name) {
        $('loginNameError').textContent = 'Vui lòng nhập họ và tên để đăng nhập.';
        $('loginNameInput').classList.add('input-error');
        $('loginNameInput').focus();
        return;
      }
      const shouldStart = state.pendingStartAfterLogin;
      saveLastUser(name, code);
      renderAuthHeader();
      closeLoginModal();
      if (shouldStart && state.selectedQuizId) {
        startQuiz(
          state.selectedQuizId,
          name,
          code,
          $('shuffleQuestions').checked,
          false,
          state.selectedMode
        );
      }
    });
    $('logoutBtn').addEventListener('click', () => {
      openModal('Đăng xuất', 'Bạn muốn đăng xuất khỏi tài khoản hiện tại? Lịch sử làm bài trên trình duyệt vẫn được giữ nguyên.', () => {
        clearLastUser();
        renderAuthHeader();
      }, 'Đăng xuất');
    });

    $('navLeaderboardBtn').addEventListener('click', () => {
      if (state.activeSession) {
        openModal('Thoát bài làm đang mở?', 'Tiến độ bài làm hiện tại sẽ không được lưu nếu bạn chuyển sang bảng xếp hạng.', () => {
          stopTimer();
          state.activeSession = null;
          renderLeaderboardView();
          showView('leaderboard');
        }, 'Chuyển trang');
        return;
      }
      renderLeaderboardView();
      showView('leaderboard');
    });

    document.querySelectorAll('#lbModePills .pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        state.leaderboardMode = pill.dataset.lbMode;
        renderLeaderboardView();
      });
    });

    $('lbRefreshBtn').addEventListener('click', () => {
      renderLeaderboardView(state.leaderboardQuizId, true);
    });

    $('navStatsBtn').addEventListener('click', () => {
      if (state.activeSession) {
        openModal('Thoát bài làm đang mở?', 'Tiến độ bài làm hiện tại sẽ không được lưu nếu bạn chuyển sang trang thống kê.', () => {
          stopTimer();
          state.activeSession = null;
          renderStatsView();
          showView('stats');
        }, 'Chuyển trang');
        return;
      }
      renderStatsView();
      showView('stats');
    });

    $('statsQuizFilter').addEventListener('change', renderStatsView);
    $('statsStudentFilter').addEventListener('change', renderStatsView);

    $('navHistoryBtn').addEventListener('click', () => {
      if (state.activeSession) {
        openModal('Thoát bài làm đang mở?', 'Tiến độ bài làm hiện tại sẽ không được lưu nếu bạn chuyển sang trang lịch sử.', () => {
          stopTimer();
          state.activeSession = null;
          renderHistoryView();
          showView('history');
        }, 'Chuyển trang');
        return;
      }
      renderHistoryView();
      showView('history');
    });

    $('viewAllHistoryBtn').addEventListener('click', () => {
      renderHistoryView();
      showView('history');
    });

    // Quiz mode switch (Exam vs Practice)
    document.querySelectorAll('#quizModeSwitch .mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedMode = btn.dataset.mode;
        document.querySelectorAll('#quizModeSwitch .mode-btn').forEach((b) => {
          const active = b === btn;
          b.classList.toggle('active', active);
          b.setAttribute('aria-checked', String(active));
        });
      });
    });

    // Start quiz form
    $('startQuizForm').addEventListener('submit', (e) => {
      e.preventDefault();
      if (!state.selectedQuizId) return;

      const user = loadLastUser();
      if (!user || !user.name) {
        openLoginModal(true);
        return;
      }

      startQuiz(
        state.selectedQuizId,
        user.name,
        user.code || '',
        $('shuffleQuestions').checked,
        false,
        state.selectedMode
      );
    });

    // Quiz runner controls
    $('flagQuestionBtn').addEventListener('click', () => {
      if (!state.activeSession) return;
      const idx = state.activeSession.currentIndex;
      state.activeSession.flagged[idx] = !state.activeSession.flagged[idx];
      renderQuizQuestion();
    });

    $('prevQuestionBtn').addEventListener('click', () => {
      if (!state.activeSession || state.activeSession.currentIndex <= 0) return;
      goToQuestion(state.activeSession.currentIndex - 1);
    });

    $('nextQuestionBtn').addEventListener('click', () => {
      if (!state.activeSession) return;
      if (state.activeSession.currentIndex < state.activeSession.questions.length - 1) {
        goToQuestion(state.activeSession.currentIndex + 1);
      } else {
        requestSubmitQuiz();
      }
    });

    $('submitQuizTopBtn').addEventListener('click', requestSubmitQuiz);
    $('submitQuizSideBtn').addEventListener('click', requestSubmitQuiz);
    $('exitQuizBtn').addEventListener('click', handleGoHome);

    // Highlight text in question stem (drag once to highlight, drag again to remove)
    $('questionText').addEventListener('mouseup', handleQuestionHighlight);
    $('questionText').addEventListener('touchend', () => {
      window.setTimeout(handleQuestionHighlight, 10);
    });

    // Keyboard shortcuts during quiz
    document.addEventListener('keydown', (e) => {
      if (!state.activeSession || !$('confirmModal').hidden || !$('imageLightbox').hidden || !$('loginModal').hidden) return;
      if (e.target && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;

      const key = e.key.toUpperCase();
      if (key === 'ARROWLEFT' && state.activeSession.currentIndex > 0) {
        e.preventDefault();
        goToQuestion(state.activeSession.currentIndex - 1);
      } else if (key === 'ARROWRIGHT' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (state.activeSession.currentIndex < state.activeSession.questions.length - 1) {
          goToQuestion(state.activeSession.currentIndex + 1);
        } else if (e.key === 'Enter') {
          requestSubmitQuiz();
        }
      } else {
        let optIdx = LETTERS.indexOf(key);
        if (optIdx < 0 && /^[1-6]$/.test(key)) {
          optIdx = Number(key) - 1;
        }
        const currentQ = state.activeSession.questions[state.activeSession.currentIndex];
        if (optIdx >= 0 && optIdx < currentQ.options.length) {
          selectOption(optIdx);
        }
      }
    });

    // Result actions
    $('retryQuizBtn').addEventListener('click', () => {
      const rec = state.viewingRecord;
      if (!rec) return;
      startQuiz(
        rec.quizId,
        rec.studentName,
        rec.studentCode || '',
        $('shuffleQuestions').checked,
        false,
        rec.mode || state.selectedMode
      );
    });

    $('resultGoLeaderboardBtn').addEventListener('click', () => {
      const qid = state.viewingRecord ? state.viewingRecord.quizId : null;
      renderLeaderboardView(qid);
      showView('leaderboard');
    });

    $('resultGoHomeBtn').addEventListener('click', () => {
      renderHomeStatsAndRecent();
      showView('home');
    });

    $('resultGoHistoryBtn').addEventListener('click', () => {
      renderHistoryView();
      showView('history');
    });

    document.querySelectorAll('#reviewFilterPills .pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        state.reviewFilter = pill.dataset.filter;
        document.querySelectorAll('#reviewFilterPills .pill').forEach((p) => {
          p.classList.toggle('active', p === pill);
        });
        renderReviewList();
      });
    });

    // History actions
    $('historySearchInput').addEventListener('input', renderHistoryView);
    $('exportHistoryBtn').addEventListener('click', exportHistoryCsv);
    $('clearHistoryBtn').addEventListener('click', () => {
      if (!loadHistory().length) return;
      openModal('Xóa toàn bộ lịch sử?', 'Hành động này sẽ xóa vĩnh viễn tất cả các lượt làm bài đã lưu trên trình duyệt này.', () => {
        saveHistory([]);
        renderHomeStatsAndRecent();
        renderHistoryView();
      }, 'Xóa tất cả');
    });

    // Modal controls
    $('modalCancelBtn').addEventListener('click', closeModal);
    $('modalConfirmBtn').addEventListener('click', () => {
      const cb = state.modalConfirmCallback;
      closeModal();
      if (typeof cb === 'function') cb();
    });
    $('confirmModal').addEventListener('click', (e) => {
      if (e.target === $('confirmModal')) closeModal();
    });

    // Image lightbox controls
    $('lightboxCloseBtn').addEventListener('click', closeLightbox);
    $('imageLightbox').addEventListener('click', (e) => {
      if (e.target === $('imageLightbox')) closeLightbox();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!$('imageLightbox').hidden) closeLightbox();
        if (!$('loginModal').hidden) closeLoginModal();
      }
    });
  }

  // Init
  function init() {
    renderSoundToggle();
    renderAuthHeader();
    syncHeaderHeightVar();
    window.addEventListener('resize', syncHeaderHeightVar);
    renderQuizSelector();
    renderHomeStatsAndRecent();
    bindEvents();
  }

  init();
})();
