/* 우주 커뮤니티 (ujoo-community) - src/store.js
   유저별 localStorage 상태 관리, 게시글/댓글/북마크 CRUD, 백업/복원, 비우기 */
(function () {
  const NS = (window.__ujooCommModules = window.__ujooCommModules || {});

  let memState = null;
  let loadedKey = "";

  function uid(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function hashStr(str) {
    const s = String(str || "");
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function fakeIp(seed) {
    const h = hashStr(seed);
    const a = 110 + (h % 110);
    const b = 10 + ((h >>> 8) % 240);
    return `${a}.${b}`;
  }

  function storageKey() {
    const uidPart = window.__ujooSB?.getUser?.()?.id || "anon";
    return `${NS.config.STORAGE_KEY_BASE}_${uidPart}`;
  }

  function emptyState() {
    return {
      schemaVersion: NS.config.SCHEMA_VERSION,
      settings: NS.config.normalizeSettings({}),
      boards: {},      // chatId -> { posts: [], lastBatchAt: "", nextNo: 1 }
      bookmarks: [],   // [{ chatId, savedAt, post: <전체 사본> }]
      updatedAt: new Date().toISOString()
    };
  }

  function normalizeComment(raw, fallbackK = 0) {
    const c = raw && typeof raw === "object" ? raw : {};
    return {
      id: String(c.id || uid("cm")),
      body: String(c.body || "").trim(),
      author: String(c.author || "").trim().slice(0, 24),
      k: Number.isFinite(Number(c.k)) ? Number(c.k) : fallbackK,
      ip: String(c.ip || fakeIp(`cm:${c.id || fallbackK}:${c.k || 0}`)),
      op: c.op === true,
      me: c.me === true,
      parentId: String(c.parentId || ""),
      toId: String(c.toId || ""),
      up: Math.max(0, Math.round(Number(c.up) || 0)),
      down: Math.max(0, Math.round(Number(c.down) || 0)),
      createdAt: c.createdAt || new Date().toISOString()
    };
  }

  function normalizePost(raw, fallbackNo = 1) {
    const p = raw && typeof raw === "object" ? raw : {};
    const id = String(p.id || uid("po"));
    const comments = Array.isArray(p.comments)
      ? p.comments.map((cm, i) => normalizeComment(cm, i + 1)).filter((cm) => cm.body)
      : [];
    return {
      id,
      no: Number.isFinite(Number(p.no)) ? Number(p.no) : fallbackNo,
      cat: String(p.cat || "일반").trim().slice(0, 10) || "일반",
      title: String(p.title || "").trim().slice(0, 140),
      body: String(p.body || "").trim().slice(0, 8000),
      author: String(p.author || "").trim().slice(0, 24),
      ip: String(p.ip || fakeIp(`po:${id}`)),
      mine: p.mine === true,
      up: Math.max(0, Math.round(Number(p.up) || 0)),
      down: Math.max(0, Math.round(Number(p.down) || 0)),
      views: Math.max(1, Math.round(Number(p.views) || 1)),
      hot: p.hot === true,
      comments,
      createdAt: p.createdAt || new Date().toISOString(),
      updatedAt: p.updatedAt || p.createdAt || new Date().toISOString()
    };
  }

  function normalizeState(raw) {
    const base = emptyState();
    if (!raw || typeof raw !== "object") return base;
    base.settings = NS.config.normalizeSettings(raw.settings);
    if (raw.boards && typeof raw.boards === "object") {
      for (const [cid, b] of Object.entries(raw.boards)) {
        if (!b || typeof b !== "object") continue;
        const posts = Array.isArray(b.posts)
          ? b.posts.map((p, i) => normalizePost(p, i + 1)).filter((p) => p.title || p.body)
          : [];
        const maxNo = posts.reduce((m, p) => Math.max(m, Number(p.no) || 0), 0);
        base.boards[cid] = {
          posts,
          lastBatchAt: String(b.lastBatchAt || ""),
          nextNo: Math.max(maxNo + 1, Number(b.nextNo) || 1)
        };
      }
    }
    if (Array.isArray(raw.bookmarks)) {
      base.bookmarks = raw.bookmarks
        .filter((bm) => bm && bm.post && typeof bm.post === "object")
        .map((bm) => ({
          chatId: String(bm.chatId || ""),
          savedAt: bm.savedAt || new Date().toISOString(),
          post: normalizePost(bm.post)
        }));
    }
    base.updatedAt = raw.updatedAt || base.updatedAt;
    return base;
  }

  function load() {
    const key = storageKey();
    if (memState && loadedKey === key) return memState;
    loadedKey = key;
    try {
      const txt = localStorage.getItem(key);
      memState = txt ? normalizeState(JSON.parse(txt)) : emptyState();
    } catch (err) {
      console.warn("[UjooComm] 상태 로드 실패, 초기 상태로 시작:", err);
      memState = emptyState();
    }
    return memState;
  }

  function save() {
    const st = load();
    st.updatedAt = new Date().toISOString();
    try {
      localStorage.setItem(storageKey(), JSON.stringify(st));
    } catch (err) {
      throw new Error(`브라우저 저장 공간이 부족합니다. 오래된 게시글을 비우거나 백업해 주세요. (${err?.message || ""})`);
    }
    return st;
  }

  function getSettings() {
    return load().settings;
  }

  function updateSettings(patch) {
    const st = load();
    st.settings = NS.config.normalizeSettings({ ...st.settings, ...(patch || {}) });
    save();
    return st.settings;
  }

  function getBoard(chatId, create = false) {
    const st = load();
    const id = String(chatId || "");
    if (!st.boards[id] && create) {
      st.boards[id] = { posts: [], lastBatchAt: "", nextNo: 1 };
    }
    return st.boards[id] || { posts: [], lastBatchAt: "", nextNo: 1 };
  }

  function syncBookmarkIfExists(post) {
    const st = load();
    const bm = st.bookmarks.find((x) => x.post?.id === post?.id);
    if (bm) {
      bm.post = JSON.parse(JSON.stringify(post));
    }
  }

  function isBookmarked(postId) {
    return load().bookmarks.some((x) => x.post?.id === String(postId));
  }

  function toggleBookmark(chatId, post) {
    if (!post?.id) return false;
    const st = load();
    const idx = st.bookmarks.findIndex((x) => x.post?.id === post.id);
    if (idx >= 0) {
      st.bookmarks.splice(idx, 1);
      save();
      return false;
    }
    st.bookmarks.unshift({
      chatId: String(chatId || ""),
      savedAt: new Date().toISOString(),
      post: JSON.parse(JSON.stringify(post))
    });
    save();
    return true;
  }

  function findPost(chatId, postId) {
    const board = getBoard(chatId, false);
    const live = board.posts.find((p) => p.id === String(postId));
    if (live) return { post: live, fromBookmark: false };
    const bm = load().bookmarks.find((x) => x.post?.id === String(postId));
    if (bm) return { post: bm.post, fromBookmark: true };
    return { post: null, fromBookmark: false };
  }

  function deletePost(chatId, postId) {
    const board = getBoard(chatId, false);
    board.posts = board.posts.filter((p) => p.id !== String(postId));
    save();
  }

  /** 게시판 비우기 (북마크는 사본이라 영향 없음) */
  function clearBoard(chatId) {
    const st = load();
    const id = String(chatId || "");
    if (st.boards[id]) {
      st.boards[id] = { posts: [], lastBatchAt: "", nextNo: 1 };
    }
    save();
  }

  /** 모든 방 비우기 */
  function clearAllBoards(includeBookmarks = false) {
    const st = load();
    st.boards = {};
    if (includeBookmarks) st.bookmarks = [];
    save();
  }

  function exportBackup() {
    const st = load();
    return JSON.stringify(st, null, 2);
  }

  function importBackup(jsonText) {
    const parsed = JSON.parse(String(jsonText || ""));
    if (!parsed || typeof parsed !== "object") {
      throw new Error("올바른 백업 JSON 파일이 아닙니다.");
    }
    memState = normalizeState(parsed);
    loadedKey = storageKey();
    save();
    const boardCount = Object.keys(memState.boards).length;
    const postCount = Object.values(memState.boards).reduce((s, b) => s + (b.posts?.length || 0), 0);
    return { boardCount, postCount, bookmarkCount: memState.bookmarks.length };
  }

  function isHotPost(post) {
    return Boolean(post?.hot) || (Number(post?.up) || 0) >= NS.config.HOT_UP_THRESHOLD;
  }

  function displayAuthor(entity, fallbackAnon = "ㅇㅇ") {
    const nick = String(entity?.author || "").trim();
    if (nick) return nick;
    return fallbackAnon;
  }

  function resetMemoryCache() {
    memState = null;
    loadedKey = "";
  }

  NS.store = {
    uid,
    fakeIp,
    load,
    save,
    getSettings,
    updateSettings,
    getBoard,
    normalizePost,
    normalizeComment,
    syncBookmarkIfExists,
    isBookmarked,
    toggleBookmark,
    findPost,
    deletePost,
    clearBoard,
    clearAllBoards,
    exportBackup,
    importBackup,
    isHotPost,
    displayAuthor,
    resetMemoryCache
  };
})();
