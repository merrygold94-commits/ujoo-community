/* 우주 커뮤니티 (ujoo-community) - src/ui.js
   DC 인사이드 갤러리 느낌의 다크 웹소설 독자 커뮤니티 UI
   - 탭: 전체글 / 개념글 / 북마크 (RP 소재 탭 없음)
   - 상단 헤더 아이콘: window.__ujooHeaderOrder로 우주서재·카톡과 겹침 없이 동적 정렬 */
(function () {
  const NS = (window.__ujooCommModules = window.__ujooCommModules || {});

  const STYLE_ID = "ujoo-comm-style";
  const BTN_ID = "ujoo-comm-btn";
  const OVERLAY_ID = "ujoo-comm-overlay";

  let tab = 0; // 0: 전체글 | 1: 개념글 | 2: 북마크
  let view = "list"; // list | detail | write | edit | settings
  let activePostId = "";
  let replyToId = "";
  let busy = "";
  let rafId = null;
  let lastMenuBtn = null;

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // 표시 전용 텍스트 치환 (src/alias-replace.js가 있을 때만 동작, 삭제하면 원래 텍스트 그대로 표시)
  function tx(str) {
    const fn = NS.alias?.apply;
    return esc(typeof fn === "function" ? fn(str) : str);
  }

  function fmtShortTime(iso) {
    const d = new Date(iso || Date.now());
    if (Number.isNaN(d.getTime())) return "";
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const mi = String(d.getMinutes()).padStart(2, "0");
    return `${mm}.${dd} ${hh}:${mi}`;
  }

  function getActiveCtx() {
    const c = (typeof db !== "undefined" && Array.isArray(db.characters) && typeof selectedChar !== "undefined" && selectedChar)
      ? db.characters.find((x) => x.id === selectedChar) || null
      : null;
    const ch = c && Array.isArray(c.chats) && typeof activeChat !== "undefined" && activeChat
      ? c.chats.find((x) => x.id === activeChat) || null
      : null;
    return { c, ch };
  }

  function isChatViewOpen() {
    const hasOpenModal = Array.from(document.querySelectorAll(".modalfoot")).some(
      (el) => el.offsetParent !== null
    );
    return Boolean(document.getElementById("composer")) && document.body.classList.contains("chat-mode") && !hasOpenModal;
  }

  function notify(msg, isError = false) {
    if (isError && typeof window.ujooAlert === "function") {
      window.ujooAlert(msg, { title: "커뮤니티", danger: true });
    } else if (typeof toast === "function" && msg) {
      toast(msg);
    }
  }

  function askConfirm(msg, onYes, danger = false) {
    if (typeof window.ujooConfirm === "function") {
      window.ujooConfirm(msg, onYes, { title: "커뮤니티", yes: danger ? "비우기" : "확인", danger });
    }
  }

  // ---------------------------------------------------------
  // 상단 헤더 버튼 스택 (켜진 순서대로 오른쪽→왼쪽 정렬)
  // ---------------------------------------------------------
  function registerHeaderSlot() {
    const order = (window.__ujooHeaderOrder = Array.isArray(window.__ujooHeaderOrder) ? window.__ujooHeaderOrder : []);
    if (!order.includes(BTN_ID)) order.push(BTN_ID);
  }

  function unregisterHeaderSlot() {
    if (!Array.isArray(window.__ujooHeaderOrder)) return;
    window.__ujooHeaderOrder = window.__ujooHeaderOrder.filter((id) => id !== BTN_ID);
  }

  function findMenuBtn() {
    const found = Array.from(document.querySelectorAll(".chathead button, .chat-topless button, button")).find((b) => {
      if ([BTN_ID, "ujoo-mem-btn", "ujoo-talk-btn", "ujoo-ghost-toggle-btn", "ujoo-ghost-cfg-btn"].includes(b.id)) return false;
      const t = (b.textContent || "").trim();
      const label = b.getAttribute("aria-label") || "";
      const r = b.getBoundingClientRect();
      return (t === "≡" || label.includes("메뉴")) && r.width > 0 && r.height > 0 && r.right >= window.innerWidth * 0.6;
    });
    if (found) { lastMenuBtn = found; return found; }
    if (lastMenuBtn && document.contains(lastMenuBtn)) {
      const r = lastMenuBtn.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return lastMenuBtn;
    }
    return null;
  }

  function applyHeaderBtnStyle(btn, menuBtn) {
    const mr = menuBtn.getBoundingClientRect();
    const cs = window.getComputedStyle(menuBtn);
    const gap = 8;

    // 고정 기본 버튼(유령, 유령설정, 카톡) 중 가장 왼쪽 좌표를 기준점으로 잡음
    const fixedIds = ["ujoo-ghost-toggle-btn", "ujoo-ghost-cfg-btn", "ujoo-talk-btn"];
    let baseLeft = mr.left;
    for (const id of fixedIds) {
      const el = document.getElementById(id);
      if (!el || el.style.display === "none") continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.left < baseLeft) baseLeft = r.left;
    }

    // window.__ujooHeaderOrder에 등록된 확장 버튼들을 토글 ON 순서대로 왼쪽으로 쌓음
    // (구버전 우주서재 캐시 등으로 등록이 빠졌더라도 DOM에 있으면 자동으로 자리 예약 → 겹침 방지)
    const rawOrder = Array.isArray(window.__ujooHeaderOrder) ? window.__ujooHeaderOrder : [];
    const order = [];
    for (const id of ["ujoo-mem-btn", ...rawOrder, BTN_ID]) {
      const el = document.getElementById(id);
      if (el && el.style.display !== "none" && !order.includes(id)) {
        // 만약 rawOrder에 둘 다 들어있으면 rawOrder 순서를 우선
        if (rawOrder.includes("ujoo-mem-btn") && rawOrder.includes(BTN_ID) && id === "ujoo-mem-btn" && rawOrder.indexOf("ujoo-mem-btn") > rawOrder.indexOf(BTN_ID)) {
          continue;
        }
        order.push(id);
      }
    }
    const slot = Math.max(0, order.indexOf(BTN_ID));
    const leftPx = Math.max(8, baseLeft - (mr.width + gap) * (slot + 1));

    btn.style.setProperty("width", `${mr.width}px`, "important");
    btn.style.setProperty("height", `${mr.height}px`, "important");
    btn.style.setProperty("top", `${mr.top}px`, "important");
    btn.style.setProperty("left", `${leftPx}px`, "important");
    btn.style.setProperty("right", "auto", "important");
    btn.style.setProperty("background", cs.backgroundColor, "important");
    btn.style.setProperty("border", `${cs.borderTopWidth} ${cs.borderTopStyle} ${cs.borderTopColor}`, "important");
    btn.style.setProperty("border-radius", cs.borderTopLeftRadius, "important");
    btn.style.setProperty("color", cs.color, "important");
    btn.style.setProperty("box-shadow", cs.boxShadow, "important");
  }

  function ensureHeaderButton() {
    if (!isChatViewOpen()) {
      document.getElementById(BTN_ID)?.remove();
      return;
    }
    registerHeaderSlot();
    let btn = document.getElementById(BTN_ID);
    if (!btn) {
      btn = document.createElement("button");
      btn.id = BTN_ID;
      btn.type = "button";
      btn.title = "웹소설 독자 커뮤니티";
      btn.setAttribute("aria-label", "커뮤니티 열기");
      btn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16v14H4z"/><path d="M8 9h8"/><path d="M8 13h8"/><path d="M8 17h4"/></svg>`;
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        openModal();
      });
      document.body.appendChild(btn);
    } else if (btn.parentElement !== document.body) {
      document.body.appendChild(btn);
    }
    const menuBtn = findMenuBtn();
    if (menuBtn) {
      applyHeaderBtnStyle(btn, menuBtn);
    } else {
      btn.style.setProperty("width", "38px", "important");
      btn.style.setProperty("height", "38px", "important");
      btn.style.setProperty("top", "10px", "important");
      btn.style.setProperty("left", "auto", "important");
      btn.style.setProperty("right", "152px", "important");
    }
  }

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const st = document.createElement("style");
    st.id = STYLE_ID;
    st.textContent = `
      #${BTN_ID} {
        position: fixed !important;
        margin: 0 !important;
        padding: 0 !important;
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        z-index: 100 !important;
        cursor: pointer !important;
        box-sizing: border-box !important;
        transition: none !important;
      }
      #${OVERLAY_ID} {
        position: fixed;
        inset: 0;
        z-index: 2147483641;
        background: rgba(6, 7, 12, 0.74);
        backdrop-filter: blur(5px);
        display: none;
        align-items: center;
        justify-content: center;
        padding: 8px;
        box-sizing: border-box;
      }
      #${OVERLAY_ID}.show { display: flex; }
      #ujoo-comm-modal {
        width: 100%;
        max-width: 600px;
        height: 90vh;
        max-height: 780px;
        background: #14161c;
        color: #eceef4;
        border: 1px solid #2b2e3a;
        border-radius: 16px;
        box-shadow: 0 22px 60px rgba(0, 0, 0, 0.65);
        display: flex;
        flex-direction: column;
        overflow: hidden;
        font-family: -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif;
        word-break: keep-all;
      }
      .uc-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 12px 14px;
        background: #1a1d26;
        border-bottom: 2px solid #4e63b8;
        gap: 8px;
        flex-shrink: 0;
      }
      .uc-title-wrap {
        display: flex;
        align-items: baseline;
        gap: 7px;
        min-width: 0;
      }
      .uc-title {
        font-size: 16px;
        font-weight: 800;
        color: #eef1ff;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .uc-genre {
        font-size: 11px;
        color: #9ba8e3;
        white-space: nowrap;
      }
      .uc-close {
        width: 30px;
        height: 30px;
        border-radius: 8px;
        border: 1px solid #303444;
        background: #232734;
        color: #d6daea;
        font-size: 15px;
        cursor: pointer;
        flex-shrink: 0;
      }
      .uc-tabs {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        background: #1a1d26;
        border-bottom: 1px solid #2a2e3a;
        flex-shrink: 0;
      }
      .uc-tab {
        border: none;
        background: transparent;
        color: #969cb0;
        padding: 10px 4px;
        font-size: 13px;
        font-weight: 700;
        cursor: pointer;
        border-bottom: 2px solid transparent;
      }
      .uc-tab.active {
        color: #eef1ff;
        border-bottom-color: #7c92ff;
        background: #202432;
      }
      .uc-toolbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        padding: 9px 12px;
        background: #171921;
        border-bottom: 1px solid #262934;
        flex-wrap: wrap;
        flex-shrink: 0;
      }
      .uc-btn {
        border: 1px solid #323646;
        background: #232733;
        color: #e4e7f2;
        border-radius: 7px;
        padding: 6px 10px;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        white-space: nowrap;
      }
      .uc-btn.primary {
        background: #3e52a8;
        border-color: #5c73d6;
        color: #fff;
      }
      .uc-btn.danger {
        background: #3b2028;
        border-color: #823c4e;
        color: #ffbecb;
      }
      .uc-btn:disabled {
        opacity: 0.55;
        cursor: wait;
      }
      .uc-body {
        flex: 1;
        display: block;
        overflow-y: auto;
        overscroll-behavior: contain;
      }
      .uc-detail-head,
      .uc-detail-body,
      .uc-vote-bar,
      .uc-comments-head,
      .uc-cmt,
      .uc-row {
        flex-shrink: 0;
      }
      .uc-pad {
        padding: 14px;
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      /* DC 갤러리 리스트 */
      .uc-row {
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 10px 13px;
        border-bottom: 1px solid #222530;
        cursor: pointer;
      }
      .uc-row:active { background: #1d202b; }
      .uc-row-top {
        display: flex;
        align-items: baseline;
        gap: 6px;
        min-width: 0;
      }
      .uc-cat {
        font-size: 11px;
        font-weight: 700;
        color: #9aa7df;
        flex-shrink: 0;
      }
      .uc-cat.hot { color: #ffcf6d; }
      .uc-row-title {
        font-size: 13.8px;
        font-weight: 600;
        color: #f0f2f8;
        line-height: 1.38;
        word-break: break-word;
      }
      .uc-cmt-cnt {
        font-size: 12px;
        font-weight: 700;
        color: #ff9c6e;
        flex-shrink: 0;
      }
      .uc-row-meta {
        display: flex;
        align-items: center;
        gap: 7px;
        font-size: 11.2px;
        color: #888ea3;
        flex-wrap: wrap;
      }
      .uc-ip { color: #6f768a; }
      .uc-empty {
        padding: 36px 16px;
        text-align: center;
        color: #8b91a6;
        font-size: 13px;
        line-height: 1.6;
      }
      /* 글 상세 */
      .uc-detail-head {
        padding: 13px 14px;
        background: #1a1d26;
        border-bottom: 1px solid #282c38;
      }
      .uc-detail-title {
        font-size: 16px;
        font-weight: 700;
        color: #fff;
        line-height: 1.4;
        margin-bottom: 6px;
      }
      .uc-detail-body {
        padding: 16px 14px;
        font-size: 13.8px;
        line-height: 1.68;
        color: #e4e7f2;
        white-space: pre-wrap;
        word-break: break-word;
        border-bottom: 1px solid #262934;
        min-height: 80px;
      }
      .uc-vote-bar {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        padding: 12px;
        border-bottom: 1px solid #262934;
        flex-wrap: wrap;
      }
      .uc-comments-head {
        padding: 9px 14px;
        font-size: 12.5px;
        font-weight: 700;
        color: #cbd0e2;
        background: #181a23;
        border-bottom: 1px solid #252834;
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      .uc-cmt {
        padding: 9px 14px;
        border-bottom: 1px solid #21242e;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .uc-cmt.is-reply {
        padding-left: 28px;
        background: #171922;
      }
      .uc-cmt-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        font-size: 11.5px;
        color: #969cb0;
      }
      .uc-op-badge {
        display: inline-block;
        font-size: 10px;
        font-weight: 700;
        color: #c7d2ff;
        background: #2f3b6e;
        padding: 0 5px;
        border-radius: 4px;
        margin-left: 4px;
      }
      .uc-me-badge {
        display: inline-block;
        font-size: 10px;
        font-weight: 700;
        color: #ffe299;
        background: #47391e;
        padding: 0 5px;
        border-radius: 4px;
        margin-left: 4px;
      }
      .uc-cmt-body {
        font-size: 13px;
        line-height: 1.5;
        color: #e6e8f2;
        white-space: pre-wrap;
        word-break: break-word;
      }
      .uc-cmt-foot {
        display: flex;
        align-items: center;
        gap: 10px;
        font-size: 11px;
        color: #7e8499;
      }
      .uc-link-btn {
        border: none;
        background: transparent;
        color: #8f9bb8;
        font-size: 11px;
        padding: 0;
        cursor: pointer;
      }
      .uc-composer {
        padding: 10px 12px;
        border-top: 1px solid #282c38;
        background: #181b24;
        display: flex;
        flex-direction: column;
        gap: 6px;
        flex-shrink: 0;
      }
      .uc-reply-banner {
        font-size: 11.5px;
        color: #9cb0ff;
        display: flex;
        justify-content: space-between;
        align-items: center;
      }
      .uc-composer-row {
        display: flex;
        gap: 6px;
        align-items: center;
      }
      /* 폼 / 설정 */
      .uc-sec {
        background: #1a1d26;
        border: 1px solid #292d3a;
        border-radius: 10px;
        padding: 12px;
        display: flex;
        flex-direction: column;
        gap: 9px;
      }
      .uc-sec-title {
        font-size: 13px;
        font-weight: 800;
        color: #c7d1ff;
      }
      .uc-field { display: flex; flex-direction: column; gap: 4px; }
      .uc-field label { font-size: 11.8px; color: #a8aec4; font-weight: 600; }
      .uc-field input,
      .uc-field textarea,
      .uc-field select {
        width: 100%;
        box-sizing: border-box;
        background: #12141a;
        color: #eef0f7;
        border: 1px solid #303444;
        border-radius: 8px;
        padding: 8px 10px;
        font: inherit;
        font-size: 12.8px;
      }
      .uc-field textarea { min-height: 110px; resize: vertical; line-height: 1.5; }
      .uc-grid2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
      .uc-check {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 12.6px;
        color: #dcdfec;
        cursor: pointer;
      }
      .uc-check input { width: 16px; height: 16px; }
      .uc-muted { font-size: 11.5px; color: #8c92a8; line-height: 1.48; }
    `;
    document.head.appendChild(st);
  }

  function renderAuthorTag(entity, isOp = false, isMe = false) {
    const nick = NS.store.displayAuthor(entity, "ㅇㅇ");
    const ipPart = entity?.author ? "" : `<span class="uc-ip">(${esc(entity?.ip || "118.235")})</span>`;
    return `<b>${tx(nick)}</b>${ipPart}${isOp ? `<span class="uc-op-badge">글쓴이</span>` : ""}${isMe ? `<span class="uc-me-badge">나</span>` : ""}`;
  }

  function renderListView(c, ch) {
    const st = NS.store.load();
    const s = st.settings;
    const board = NS.store.getBoard(ch.id, false);
    let posts = [];
    if (tab === 0) posts = board.posts;
    else if (tab === 1) posts = board.posts.filter((p) => NS.store.isHotPost(p));
    else posts = st.bookmarks.map((bm) => bm.post);

    const rowsHtml = posts.map((p) => {
      const isHot = NS.store.isHotPost(p);
      return `
        <div class="uc-row" data-act="open-post" data-id="${esc(p.id)}">
          <div class="uc-row-top">
            <span class="uc-cat ${isHot ? "hot" : ""}">[${tx(isHot ? "개념" : p.cat)}]</span>
            <span class="uc-row-title">${tx(p.title)}</span>
            ${p.comments.length ? `<span class="uc-cmt-cnt">[${p.comments.length}]</span>` : ""}
          </div>
          <div class="uc-row-meta">
            <span>${renderAuthorTag(p, false, p.mine)}</span>
            <span>${esc(fmtShortTime(p.createdAt))}</span>
            <span>조회 ${p.views}</span>
            <span>추천 ${p.up}</span>
          </div>
        </div>`;
    }).join("");

    return `
      <div class="uc-toolbar">
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button type="button" class="uc-btn primary" data-act="fetch-posts" ${busy ? "disabled" : ""}>${busy === "posts" ? "새글 생성 중…" : "새글 받기"}</button>
          <button type="button" class="uc-btn" data-act="go-write">글쓰기</button>
        </div>
        <div style="display:flex;gap:6px">
          <button type="button" class="uc-btn danger" data-act="clear-board" ${busy ? "disabled" : ""}>게시판 비우기</button>
          <button type="button" class="uc-btn" data-act="go-settings">설정</button>
        </div>
      </div>
      <div class="uc-body">
        ${rowsHtml || `<div class="uc-empty">${
          tab === 0
            ? "아직 올라온 글이 없어요.<br>[새글 받기]를 누르면 최근 회차를 본 독자 글이 생성됩니다."
            : tab === 1
              ? `개념글이 없어요. (추천 ${NS.config.HOT_UP_THRESHOLD}개 이상이면 자동으로 올라옵니다)`
              : "북마크한 글이 없어요.<br>게시판을 비워도 북마크한 글은 여기에 남습니다."
        }</div>`}
      </div>`;
  }

  function renderDetailView(c, ch) {
    const s = NS.store.getSettings();
    const { post, fromBookmark } = NS.store.findPost(ch.id, activePostId);
    if (!post) {
      view = "list";
      return renderListView(c, ch);
    }
    const bookmarked = NS.store.isBookmarked(post.id);
    const replyTarget = replyToId ? post.comments.find((x) => x.id === replyToId) : null;

    const cmtsHtml = post.comments.map((cm) => {
      const isReply = Boolean(cm.parentId && cm.parentId !== cm.id);
      return `
        <div class="uc-cmt ${isReply ? "is-reply" : ""}">
          <div class="uc-cmt-head">
            <span>${isReply ? "↳ " : ""}${renderAuthorTag(cm, cm.op, cm.me)}</span>
            <span>${esc(fmtShortTime(cm.createdAt))}</span>
          </div>
          <div class="uc-cmt-body">${tx(cm.body)}</div>
          <div class="uc-cmt-foot">
            <span>추천 ${cm.up}</span>
            ${!fromBookmark ? `<button type="button" class="uc-link-btn" data-act="reply-target" data-id="${esc(cm.id)}">답글</button>` : ""}
            ${!fromBookmark ? `<button type="button" class="uc-link-btn" data-act="del-cmt" data-id="${esc(cm.id)}">삭제</button>` : ""}
          </div>
        </div>`;
    }).join("");

    const myNickLabel = s.anonMode === "nick" && s.userNickname ? s.userNickname : "ㅇㅇ";

    return `
      <div class="uc-toolbar">
        <button type="button" class="uc-btn" data-act="back-list">‹ 목록</button>
        <div style="display:flex;gap:6px">
          ${!fromBookmark ? `<button type="button" class="uc-btn" data-act="go-edit">수정</button>` : ""}
          ${!fromBookmark ? `<button type="button" class="uc-btn danger" data-act="del-post">삭제</button>` : ""}
        </div>
      </div>
      <div class="uc-body">
        <div class="uc-detail-head">
          <div class="uc-detail-title">[${tx(post.cat)}] ${tx(post.title)}</div>
          <div class="uc-row-meta">
            <span>${renderAuthorTag(post, false, post.mine)}</span>
            <span>${esc(fmtShortTime(post.createdAt))}</span>
            <span>조회 ${post.views}</span>
            <span>댓글 ${post.comments.length}</span>
          </div>
        </div>
        <div class="uc-detail-body">${tx(post.body)}</div>
        <div class="uc-vote-bar">
          <button type="button" class="uc-btn" data-act="vote-up">▲ 개념추 ${post.up}</button>
          <button type="button" class="uc-btn" data-act="vote-down">▼ 비추 ${post.down}</button>
          <button type="button" class="uc-btn ${bookmarked ? "primary" : ""}" data-act="toggle-bm">${bookmarked ? "북마크됨" : "북마크"}</button>
        </div>
        <div class="uc-comments-head">
          <span>전체 댓글 ${post.comments.length} / ${s.commentCap}</span>
          ${!fromBookmark ? `<button type="button" class="uc-btn primary" data-act="more-comments" ${busy ? "disabled" : ""}>${busy === "comments" ? "생성 중…" : "AI 댓글 더 받기"}</button>` : `<span class="uc-muted">북마크 사본</span>`}
        </div>
        ${cmtsHtml || `<div class="uc-empty" style="padding:20px">아직 댓글이 없어요.</div>`}
      </div>
      ${!fromBookmark ? `
        <div class="uc-composer">
          ${replyTarget ? `<div class="uc-reply-banner"><span>↳ ${esc(NS.store.displayAuthor(replyTarget))}님에게 답글 작성 중${s.battle ? " (AI가 받아쳐요)" : ""}</span><button type="button" class="uc-link-btn" data-act="cancel-reply">취소</button></div>` : ""}
          <div class="uc-composer-row">
            <span class="uc-muted" style="white-space:nowrap">${esc(myNickLabel)}</span>
            <input id="ucCmtInput" placeholder="댓글을 입력하세요…" style="flex:1;min-width:0;background:#12141a;color:#eef0f7;border:1px solid #303444;border-radius:8px;padding:7px 10px;font-size:12.8px">
            <button type="button" class="uc-btn primary" data-act="submit-cmt" ${busy ? "disabled" : ""}>${busy === "reply" ? "답글 중…" : "등록"}</button>
          </div>
        </div>` : ""}`;
  }

  function renderWriteView(ch, isEdit = false) {
    const existing = isEdit ? NS.store.findPost(ch.id, activePostId).post : null;
    const s = NS.store.getSettings();
    return `
      <div class="uc-toolbar">
        <button type="button" class="uc-btn" data-act="${isEdit ? "cancel-edit" : "back-list"}">‹ 취소</button>
        <button type="button" class="uc-btn primary" data-act="${isEdit ? "save-edit" : "save-write"}">${isEdit ? "수정 저장" : "글 등록"}</button>
      </div>
      <div class="uc-body">
        <div class="uc-pad">
          <div class="uc-grid2">
            <div class="uc-field"><label>말머리</label><input id="ucWrCat" value="${esc(existing?.cat || "잡담")}" placeholder="잡담, 감상, 스포…"></div>
            <div class="uc-field"><label>작성자</label><input id="ucWrAuthor" value="${esc(existing?.author ?? (s.anonMode === "nick" ? s.userNickname : ""))}" placeholder="비우면 ㅇㅇ"></div>
          </div>
          <div class="uc-field"><label>제목</label><input id="ucWrTitle" value="${esc(existing?.title || "")}" placeholder="제목을 입력하세요"></div>
          <div class="uc-field"><label>본문</label><textarea id="ucWrBody" style="min-height:220px" placeholder="내용을 입력하세요">${esc(existing?.body || "")}</textarea></div>
        </div>
      </div>`;
  }

  function renderSettingsView(c, ch) {
    const s = NS.store.getSettings();
    const conns = NS.config.getSelectableConnections();
    const capOpts = NS.config.COMMENT_CAPS.map((n) => `<option value="${n}" ${s.commentCap === n ? "selected" : ""}>${n}개</option>`).join("");
    const isPresetGenre = NS.config.GENRE_PRESETS.includes(s.genre);
    const genreOpts = NS.config.GENRE_PRESETS
      .map((g) => `<option value="${esc(g)}" ${s.genre === g ? "selected" : ""}>${esc(g)}</option>`)
      .join("") + `<option value="__custom__" ${!isPresetGenre ? "selected" : ""}>직접 입력</option>`;
    const defaultName = NS.prompt.getDefaultBoardName(c, ch);

    return `
      <div class="uc-toolbar">
        <button type="button" class="uc-btn" data-act="back-list">‹ 게시판으로</button>
        <button type="button" class="uc-btn primary" data-act="save-settings">설정 저장</button>
      </div>
      <div class="uc-body">
        <div class="uc-pad">
          <div class="uc-sec">
            <div class="uc-sec-title">인물 · 기억 참고</div>
            <label class="uc-check"><input type="checkbox" id="ucSetChar" ${s.characterRead ? "checked" : ""}> 캐릭터 프롬프트 참고하기</label>
            <label class="uc-check"><input type="checkbox" id="ucSetPersona" ${s.personaRead ? "checked" : ""}> 페르소나 프롬프트 참고하기</label>
            <label class="uc-check"><input type="checkbox" id="ucSetSummary" ${s.summaryRead ? "checked" : ""}> 활성 채팅 요약 참고하기</label>
            <label class="uc-check"><input type="checkbox" id="ucSetMemory" ${s.memoryRead ? "checked" : ""}> 우주서재 기억 참고하기</label>
          </div>

          <div class="uc-sec">
            <div class="uc-sec-title">장르 · 익명 설정</div>
            <div class="uc-field">
              <label>갤러리 이름 (비우면 기본: ${esc(defaultName)})</label>
              <input id="ucSetBoardName" value="${esc(s.boardName)}" placeholder="${esc(defaultName)}">
            </div>
            <div class="uc-field">
              <label>장르 (웹소설 독자 버전)</label>
              <select id="ucSetGenreSelect">${genreOpts}</select>
              <input id="ucSetGenreCustom" value="${esc(!isPresetGenre ? s.genre : "")}" placeholder="원하는 장르를 직접 입력" style="margin-top:6px;display:${!isPresetGenre ? "block" : "none"}">
            </div>
            <div class="uc-grid2">
              <div class="uc-field">
                <label>익명 설정</label>
                <select id="ucSetAnonMode">
                  <option value="anon" ${s.anonMode === "anon" ? "selected" : ""}>익명 닉네임 ('ㅇㅇ')</option>
                  <option value="nick" ${s.anonMode === "nick" ? "selected" : ""}>랜덤 닉네임 사용</option>
                </select>
              </div>
              <div class="uc-field"><label>내 닉네임 (비우면 ㅇㅇ)</label><input id="ucSetNick" value="${esc(s.userNickname)}" placeholder="예: 갤주"></div>
            </div>
          </div>

          <div class="uc-sec">
            <div class="uc-sec-title">새글 받기</div>
            <div class="uc-grid2">
              <div class="uc-field"><label>한 번에 받을 글 (최소)</label><input id="ucSetPostMin" type="number" min="1" max="10" value="${s.postMin}"></div>
              <div class="uc-field"><label>한 번에 받을 글 (최대)</label><input id="ucSetPostMax" type="number" min="1" max="12" value="${s.postMax}"></div>
            </div>
            <div class="uc-grid2">
              <div class="uc-field"><label>글마다 댓글 (최소)</label><input id="ucSetCmtMin" type="number" min="0" max="20" value="${s.commentMin}"></div>
              <div class="uc-field"><label>글마다 댓글 (최대)</label><input id="ucSetCmtMax" type="number" min="0" max="25" value="${s.commentMax}"></div>
            </div>
            <div class="uc-grid2">
              <div class="uc-field"><label>글마다 댓글 한도</label><select id="ucSetCmtCap">${capOpts}</select></div>
              <div class="uc-field"><label>참고할 최근 턴 수</label><input id="ucSetTurns" type="number" min="2" max="100" value="${s.turnCount}"></div>
            </div>
            <label class="uc-check"><input type="checkbox" id="ucSetBattle" ${s.battle ? "checked" : ""}> 내 답글에 AI가 받아치기</label>
          </div>

          <div class="uc-sec">
            <div class="uc-sec-title">모델 연결</div>
            <div class="uc-field">
              <select id="ucSetConn">
                ${(() => {
                  if (!conns.length) return `<option value="">사용 가능한 모델 연결이 없습니다.</option>`;
                  const selId = (s.connectionId && conns.some((x) => x.id === s.connectionId))
                    ? s.connectionId
                    : NS.config.findDefaultConnectionId();
                  return conns.map((x) => `<option value="${esc(x.id)}" ${selId === x.id ? "selected" : ""}>${esc(x.name || x.model)} · ${esc(x.model)}${x.key ? "" : " (Key 필요)"}</option>`).join("");
                })()}
              </select>
            </div>
          </div>

          <div class="uc-sec">
            <div class="uc-sec-title" style="display:flex;justify-content:space-between;align-items:center">
              <span>생성 지침</span>
              <button type="button" class="uc-btn" data-act="reset-prompt">기본값 복원</button>
            </div>
            <div class="uc-field"><textarea id="ucSetPrompt" style="min-height:160px">${esc(s.prompt)}</textarea></div>
          </div>

          <div class="uc-sec">
            <div class="uc-sec-title">데이터</div>
            <div class="uc-grid2">
              <button type="button" class="uc-btn" data-act="backup">백업 (JSON 저장)</button>
              <button type="button" class="uc-btn" data-act="restore">복원 (JSON 불러오기)</button>
            </div>
            <div class="uc-grid2">
              <button type="button" class="uc-btn danger" data-act="clear-board">지금 방 비우기</button>
              <button type="button" class="uc-btn danger" data-act="clear-all">모든 방 비우기</button>
            </div>
            <input type="file" id="ucRestoreFile" accept=".json,application/json" style="display:none">
            <div class="uc-muted">북마크한 글은 사본으로 저장되어 지금 방을 비워도 유지됩니다.</div>
          </div>

          ${typeof NS.alias?.renderSection === "function" ? NS.alias.renderSection() : ""}
        </div>
      </div>`;
  }

  function renderModal() {
    const modal = document.getElementById("ujoo-comm-modal");
    if (!modal) return;
    const { c, ch } = getActiveCtx();
    const s = NS.store.getSettings();
    const title = s.boardName || NS.prompt.getDefaultBoardName(c, ch);

    let inner = "";
    if (!c || !ch) {
      inner = `<div class="uc-body"><div class="uc-empty">대화방을 먼저 열어 주세요.</div></div>`;
    } else if (view === "detail") {
      inner = renderDetailView(c, ch);
    } else if (view === "write") {
      inner = renderWriteView(ch, false);
    } else if (view === "edit") {
      inner = renderWriteView(ch, true);
    } else if (view === "settings") {
      inner = renderSettingsView(c, ch);
    } else {
      inner = renderListView(c, ch);
    }

    modal.innerHTML = `
      <div class="uc-head">
        <div class="uc-title-wrap">
          <span class="uc-title">${tx(title)}</span>
        </div>
        <button type="button" class="uc-close" data-act="close" aria-label="닫기">✕</button>
      </div>
      ${view === "list" ? `
        <div class="uc-tabs">
          <button type="button" class="uc-tab ${tab === 0 ? "active" : ""}" data-tab="0">전체글</button>
          <button type="button" class="uc-tab ${tab === 1 ? "active" : ""}" data-tab="1">개념글</button>
          <button type="button" class="uc-tab ${tab === 2 ? "active" : ""}" data-tab="2">북마크</button>
        </div>` : ""}
      ${inner}
    `;
    bindEvents(c, ch);
  }

  function readSettingsForm() {
    const selGenre = document.getElementById("ucSetGenreSelect")?.value || "";
    const customGenre = document.getElementById("ucSetGenreCustom")?.value.trim() || "";
    const genre = selGenre === "__custom__" ? (customGenre || NS.config.DEFAULT_SETTINGS.genre) : (selGenre || NS.config.DEFAULT_SETTINGS.genre);
    return {
      characterRead: Boolean(document.getElementById("ucSetChar")?.checked),
      personaRead: Boolean(document.getElementById("ucSetPersona")?.checked),
      summaryRead: Boolean(document.getElementById("ucSetSummary")?.checked),
      memoryRead: Boolean(document.getElementById("ucSetMemory")?.checked),
      boardName: document.getElementById("ucSetBoardName")?.value || "",
      genre,
      anonMode: document.getElementById("ucSetAnonMode")?.value || "anon",
      userNickname: document.getElementById("ucSetNick")?.value || "",
      postMin: Number(document.getElementById("ucSetPostMin")?.value),
      postMax: Number(document.getElementById("ucSetPostMax")?.value),
      commentMin: Number(document.getElementById("ucSetCmtMin")?.value),
      commentMax: Number(document.getElementById("ucSetCmtMax")?.value),
      commentCap: Number(document.getElementById("ucSetCmtCap")?.value),
      turnCount: Number(document.getElementById("ucSetTurns")?.value),
      battle: Boolean(document.getElementById("ucSetBattle")?.checked),
      connectionId: document.getElementById("ucSetConn")?.value || "",
      prompt: document.getElementById("ucSetPrompt")?.value || NS.config.DEFAULT_PROMPT
    };
  }

  function bindEvents(c, ch) {
    const modal = document.getElementById("ujoo-comm-modal");
    if (!modal) return;

    if (typeof NS.alias?.bind === "function") {
      NS.alias.bind(modal, () => renderModal());
    }

    modal.querySelectorAll("[data-tab]").forEach((el) => {
      el.addEventListener("click", () => {
        tab = Number(el.dataset.tab) || 0;
        view = "list";
        renderModal();
      });
    });

    const genreSelect = modal.querySelector("#ucSetGenreSelect");
    const genreCustom = modal.querySelector("#ucSetGenreCustom");
    if (genreSelect && genreCustom) {
      genreSelect.addEventListener("change", () => {
        const isCustom = genreSelect.value === "__custom__";
        genreCustom.style.display = isCustom ? "block" : "none";
        if (isCustom) genreCustom.focus();
      });
    }

    const cmtInput = modal.querySelector("#ucCmtInput");
    if (cmtInput) {
      cmtInput.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" && !ev.isComposing) {
          ev.preventDefault();
          modal.querySelector("[data-act='submit-cmt']")?.click();
        }
      });
    }

    const restoreInput = modal.querySelector("#ucRestoreFile");
    if (restoreInput) {
      restoreInput.addEventListener("change", async (ev) => {
        const file = ev.target.files?.[0];
        if (!file) return;
        try {
          const text = await file.text();
          const res = NS.store.importBackup(text);
          notify(`복원 완료! 방 ${res.boardCount}개 · 글 ${res.postCount}개 · 북마크 ${res.bookmarkCount}개`);
          view = "list";
          renderModal();
        } catch (err) {
          notify(err?.message || "백업 파일 복원 실패", true);
        }
        ev.target.value = "";
      });
    }

    modal.querySelectorAll("[data-act]").forEach((el) => {
      el.addEventListener("click", async () => {
        const act = el.dataset.act;
        const id = el.dataset.id || "";
        if (act === "close") return closeModal();
        if (!c || !ch) return;

        try {
          if (act === "back-list") { view = "list"; replyToId = ""; return renderModal(); }
          if (act === "go-settings") { view = "settings"; return renderModal(); }
          if (act === "go-write") { view = "write"; return renderModal(); }
          if (act === "go-edit") { view = "edit"; return renderModal(); }
          if (act === "cancel-edit") { view = "detail"; return renderModal(); }
          if (act === "open-post") {
            activePostId = id;
            replyToId = "";
            const found = NS.store.findPost(ch.id, id);
            if (found.post && !found.fromBookmark) {
              found.post.views = (Number(found.post.views) || 0) + 1;
              NS.store.save();
            }
            view = "detail";
            return renderModal();
          }
          if (act === "fetch-posts") {
            busy = "posts";
            renderModal();
            try {
              const count = await NS.generator.generatePosts(c, ch);
              tab = 0;
              notify(`새 글 ${count}개가 올라왔어요.`);
            } finally {
              busy = "";
              renderModal();
            }
            return;
          }
          if (act === "clear-board") {
            return askConfirm("지금 방의 게시판을 비울까요?\n(북마크한 글은 유지돼요.)", () => {
              NS.store.clearBoard(ch.id);
              view = "list";
              notify("게시판을 비웠어요.");
              renderModal();
            }, true);
          }
          if (act === "clear-all") {
            return askConfirm("모든 방의 게시판과 북마크를 전부 비울까요?", () => {
              NS.store.clearAllBoards(true);
              view = "list";
              notify("모든 방 게시판을 비웠어요.");
              renderModal();
            }, true);
          }
          if (act === "save-write") {
            const title = document.getElementById("ucWrTitle")?.value.trim() || "";
            const body = document.getElementById("ucWrBody")?.value.trim() || "";
            if (!title || !body) return notify("제목과 본문을 입력해 주세요.", true);
            const board = NS.store.getBoard(ch.id, true);
            const postId = NS.store.uid("po");
            const p = NS.store.normalizePost({
              id: postId,
              no: board.nextNo++,
              cat: document.getElementById("ucWrCat")?.value.trim() || "잡담",
              title,
              body,
              author: document.getElementById("ucWrAuthor")?.value.trim() || "",
              ip: NS.store.fakeIp(`me:${postId}`),
              mine: true,
              up: 0, down: 0, views: 1, comments: []
            });
            board.posts.unshift(p);
            NS.store.save();
            activePostId = p.id;
            view = "detail";
            busy = "comments";
            notify("글을 등록했어요. AI 댓글을 받는 중…");
            renderModal();
            try {
              const cnt = await NS.generator.generateMoreComments(c, ch, p);
              notify(`댓글 ${cnt}개가 달렸어요.`);
            } catch (err) {
              notify(`글은 등록됐지만 AI 댓글을 받지 못했어요: ${err?.message || "오류"}`, true);
            } finally {
              busy = "";
              renderModal();
            }
            return;
          }
          if (act === "save-edit") {
            const found = NS.store.findPost(ch.id, activePostId);
            if (!found.post) return;
            const title = document.getElementById("ucWrTitle")?.value.trim() || "";
            const body = document.getElementById("ucWrBody")?.value.trim() || "";
            if (!title || !body) return notify("제목과 본문을 입력해 주세요.", true);
            found.post.cat = document.getElementById("ucWrCat")?.value.trim() || "잡담";
            found.post.author = document.getElementById("ucWrAuthor")?.value.trim() || "";
            found.post.title = title;
            found.post.body = body;
            found.post.updatedAt = new Date().toISOString();
            NS.store.syncBookmarkIfExists(found.post);
            NS.store.save();
            view = "detail";
            notify("글을 수정했어요.");
            return renderModal();
          }
          if (act === "del-post") {
            return askConfirm("이 글을 삭제할까요?", () => {
              NS.store.deletePost(ch.id, activePostId);
              view = "list";
              notify("글을 삭제했어요.");
              renderModal();
            }, true);
          }
          if (act === "vote-up" || act === "vote-down") {
            const found = NS.store.findPost(ch.id, activePostId);
            if (!found.post) return;
            if (act === "vote-up") found.post.up = (Number(found.post.up) || 0) + 1;
            else found.post.down = (Number(found.post.down) || 0) + 1;
            NS.store.syncBookmarkIfExists(found.post);
            NS.store.save();
            return renderModal();
          }
          if (act === "toggle-bm") {
            const found = NS.store.findPost(ch.id, activePostId);
            if (!found.post) return;
            const added = NS.store.toggleBookmark(ch.id, found.post);
            notify(added ? "북마크에 저장했어요." : "북마크를 해제했어요.");
            return renderModal();
          }
          if (act === "more-comments") {
            const found = NS.store.findPost(ch.id, activePostId);
            if (!found.post || found.fromBookmark) return;
            busy = "comments";
            renderModal();
            try {
              const cnt = await NS.generator.generateMoreComments(c, ch, found.post);
              notify(`댓글 ${cnt}개가 달렸어요.`);
            } finally {
              busy = "";
              renderModal();
            }
            return;
          }
          if (act === "reply-target") {
            replyToId = id;
            renderModal();
            document.getElementById("ucCmtInput")?.focus();
            return;
          }
          if (act === "cancel-reply") {
            replyToId = "";
            return renderModal();
          }
          if (act === "del-cmt") {
            const found = NS.store.findPost(ch.id, activePostId);
            if (!found.post) return;
            found.post.comments = found.post.comments.filter((x) => x.id !== id && x.parentId !== id);
            NS.store.syncBookmarkIfExists(found.post);
            NS.store.save();
            return renderModal();
          }
          if (act === "submit-cmt") {
            const found = NS.store.findPost(ch.id, activePostId);
            if (!found.post || found.fromBookmark) return;
            const txt = document.getElementById("ucCmtInput")?.value.trim() || "";
            if (!txt) return;
            const s = NS.store.getSettings();
            const target = replyToId ? found.post.comments.find((x) => x.id === replyToId) : null;
            const cm = NS.store.normalizeComment({
              id: NS.store.uid("cm"),
              body: txt,
              author: s.anonMode === "nick" ? s.userNickname : "",
              k: 900,
              ip: NS.store.fakeIp("me"),
              op: found.post.mine === true,
              me: true,
              parentId: target ? (target.parentId || target.id) : "",
              toId: target ? target.id : "",
              up: 0, down: 0
            });
            if (target) {
              const root = target.parentId || target.id;
              let at = found.post.comments.length;
              for (let i = found.post.comments.length - 1; i >= 0; i--) {
                if (found.post.comments[i].id === root || found.post.comments[i].parentId === root) { at = i + 1; break; }
              }
              found.post.comments.splice(at, 0, cm);
            } else {
              found.post.comments.push(cm);
            }
            NS.store.syncBookmarkIfExists(found.post);
            NS.store.save();
            replyToId = "";

            if (s.battle) {
              busy = "reply";
              renderModal();
              try {
                const cnt = await NS.generator.generateBattleReply(c, ch, found.post, target, cm);
                if (cnt > 0) notify(`댓글·답글 ${cnt}개가 달렸어요.`);
              } finally {
                busy = "";
                renderModal();
              }
            } else {
              renderModal();
            }
            return;
          }
          if (act === "save-settings") {
            NS.store.updateSettings(readSettingsForm());
            notify("설정을 저장했어요.");
            view = "list";
            return renderModal();
          }
          if (act === "reset-prompt") {
            const ta = document.getElementById("ucSetPrompt");
            if (ta) ta.value = NS.config.DEFAULT_PROMPT;
            notify("기본 생성 지침으로 되돌렸어요. [설정 저장]을 눌러 주세요.");
            return;
          }
          if (act === "backup") {
            const blob = new Blob([NS.store.exportBackup()], { type: "application/json;charset=utf-8" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `ujoo-community-backup-${new Date().toISOString().slice(0, 10)}.json`;
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            notify("백업 파일을 저장했어요.");
            return;
          }
          if (act === "restore") {
            document.getElementById("ucRestoreFile")?.click();
            return;
          }
        } catch (err) {
          notify(err?.message || "작업 중 오류가 발생했어요.", true);
        }
      });
    });
  }

  function ensureOverlay() {
    let ov = document.getElementById(OVERLAY_ID);
    if (ov) return ov;
    ov = document.createElement("div");
    ov.id = OVERLAY_ID;
    ov.innerHTML = `<div id="ujoo-comm-modal" role="dialog" aria-modal="true" aria-label="커뮤니티"></div>`;
    ov.addEventListener("click", (e) => { if (e.target === ov) closeModal(); });
    document.body.appendChild(ov);
    document.addEventListener("keydown", onKeyDown);
    return ov;
  }

  function onKeyDown(e) {
    if (e.key === "Escape" && document.getElementById(OVERLAY_ID)?.classList.contains("show")) {
      closeModal();
    }
  }

  function openModal() {
    injectStyles();
    const ov = ensureOverlay();
    ov.classList.add("show");
    view = "list";
    renderModal();
  }

  function closeModal() {
    document.getElementById(OVERLAY_ID)?.classList.remove("show");
    replyToId = "";
  }

  function tick() {
    injectStyles();
    ensureHeaderButton();
    rafId = requestAnimationFrame(tick);
  }

  function mount() {
    injectStyles();
    registerHeaderSlot();
    ensureHeaderButton();
    if (rafId == null) rafId = requestAnimationFrame(tick);
  }

  function unmount() {
    if (rafId != null) { cancelAnimationFrame(rafId); rafId = null; }
    unregisterHeaderSlot();
    document.removeEventListener("keydown", onKeyDown);
    document.getElementById(BTN_ID)?.remove();
    document.getElementById(OVERLAY_ID)?.remove();
    document.getElementById(STYLE_ID)?.remove();
  }

  NS.ui = { mount, unmount, openModal, closeModal };
})();
