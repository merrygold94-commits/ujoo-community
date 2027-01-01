/* 우주 커뮤니티 (ujoo-community) - src/alias-replace.js
   일회성 표시용 이름 치환 모듈 (이 파일만 삭제하면 기능이 완전히 사라지고 원래대로 돌아옵니다) */
(function () {
  const NS = (window.__ujooCommModules = window.__ujooCommModules || {});
  const KEY = "ujoo_comm_alias_rules_v1";

  function loadRules() {
    try {
      const arr = JSON.parse(localStorage.getItem(KEY) || "[]");
      if (!Array.isArray(arr)) return [];
      return arr
        .filter((r) => r && typeof r === "object")
        .map((r) => ({ from: String(r.from || ""), to: String(r.to || "") }));
    } catch (_) {
      return [];
    }
  }

  function saveRules(rules) {
    const clean = (Array.isArray(rules) ? rules : [])
      .map((r) => ({ from: String(r?.from || "").trim(), to: String(r?.to || "") }))
      .filter((r) => r.from);
    try { localStorage.setItem(KEY, JSON.stringify(clean)); } catch (_) {}
    return clean;
  }

  function apply(str) {
    let out = String(str ?? "");
    const rules = loadRules();
    if (!rules.length) return out;
    for (const r of rules) {
      if (!r.from) continue;
      out = out.split(r.from).join(r.to);
    }
    return out;
  }

  function escAttr(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderSection() {
    const rules = loadRules();
    const listHtml = rules.map((r, i) => `
      <div class="uc-alias-row" style="display:flex;gap:6px;align-items:center">
        <input class="uc-alias-from" data-idx="${i}" value="${escAttr(r.from)}" placeholder="바꿀 단어" style="flex:1;min-width:0;color:#111111;background:#ffffff;border:1px solid #303444;border-radius:8px;padding:7px 9px;font-size:12.8px">
        <span class="uc-muted">→</span>
        <input class="uc-alias-to" data-idx="${i}" value="${escAttr(r.to)}" placeholder="대체할 단어" style="flex:1;min-width:0;color:#111111;background:#ffffff;border:1px solid #303444;border-radius:8px;padding:7px 9px;font-size:12.8px">
        <button type="button" class="uc-btn danger" data-alias-del="${i}" style="padding:6px 8px">✕</button>
      </div>`).join("");

    return `
      <div class="uc-sec">
        <div class="uc-sec-title" style="display:flex;justify-content:space-between;align-items:center">
          <span>치환 (표시 전용)</span>
          <div style="display:flex;gap:5px">
            <button type="button" class="uc-btn" id="ucAliasAddBtn">＋ 추가</button>
            <button type="button" class="uc-btn primary" id="ucAliasSaveBtn">적용</button>
          </div>
        </div>
        <div id="ucAliasRows" style="display:flex;flex-direction:column;gap:6px">
          ${listHtml || `
            <div class="uc-alias-row" style="display:flex;gap:6px;align-items:center">
              <input class="uc-alias-from" data-idx="0" value="" placeholder="바꿀 단어" style="flex:1;min-width:0;color:#111111;background:#ffffff;border:1px solid #303444;border-radius:8px;padding:7px 9px;font-size:12.8px">
              <span class="uc-muted">→</span>
              <input class="uc-alias-to" data-idx="0" value="" placeholder="대체할 단어" style="flex:1;min-width:0;color:#111111;background:#ffffff;border:1px solid #303444;border-radius:8px;padding:7px 9px;font-size:12.8px">
              <button type="button" class="uc-btn danger" data-alias-del="0" style="padding:6px 8px">✕</button>
            </div>`}
        </div>
        <div class="uc-muted">화면에 보이는 글·댓글·갤러리명만 바뀝니다. 원문 데이터는 그대로 유지돼요.</div>
      </div>`;
  }

  function bind(modal, onUpdated) {
    const rowsWrap = modal.querySelector("#ucAliasRows");
    if (!rowsWrap) return;

    const readDom = () => {
      const out = [];
      rowsWrap.querySelectorAll(".uc-alias-row").forEach((row) => {
        out.push({
          from: row.querySelector(".uc-alias-from")?.value || "",
          to: row.querySelector(".uc-alias-to")?.value || ""
        });
      });
      return out;
    };

    const addBtn = modal.querySelector("#ucAliasAddBtn");
    if (addBtn) {
      addBtn.addEventListener("click", () => {
        const div = document.createElement("div");
        div.className = "uc-alias-row";
        div.style.cssText = "display:flex;gap:6px;align-items:center";
        div.innerHTML = `
          <input class="uc-alias-from" value="" placeholder="바꿀 단어" style="flex:1;min-width:0;color:#111111;background:#ffffff;border:1px solid #303444;border-radius:8px;padding:7px 9px;font-size:12.8px">
          <span class="uc-muted">→</span>
          <input class="uc-alias-to" value="" placeholder="대체할 단어" style="flex:1;min-width:0;color:#111111;background:#ffffff;border:1px solid #303444;border-radius:8px;padding:7px 9px;font-size:12.8px">
          <button type="button" class="uc-btn danger" data-alias-del style="padding:6px 8px">✕</button>`;
        div.querySelector("[data-alias-del]").addEventListener("click", () => div.remove());
        rowsWrap.appendChild(div);
      });
    }

    rowsWrap.querySelectorAll("[data-alias-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const row = btn.closest(".uc-alias-row");
        if (row) row.remove();
      });
    });

    const saveBtn = modal.querySelector("#ucAliasSaveBtn");
    if (saveBtn) {
      saveBtn.addEventListener("click", () => {
        const saved = saveRules(readDom());
        if (typeof toast === "function") toast(`치환 규칙 ${saved.length}개 적용했어요.`);
        onUpdated?.();
      });
    }
  }

  NS.alias = { loadRules, saveRules, apply, renderSection, bind };
})();
