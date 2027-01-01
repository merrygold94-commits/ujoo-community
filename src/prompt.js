/* 우주 커뮤니티 (ujoo-community) - src/prompt.js
   웹소설 독자 버전 전용 시스템 프롬프트 & 참고 자료(캐릭터/페르소나/요약/최근 N턴 DB 조회) 조립 */
(function () {
  const NS = (window.__ujooCommModules = window.__ujooCommModules || {});

  function clip(text, max) {
    const s = String(text || "").trim();
    return s.length > max ? `${s.slice(0, max)}…` : s;
  }

  function getPersona(chara, ch) {
    if (typeof window.__ujooActivePersonaV52 === "function" && chara && ch) {
      return window.__ujooActivePersonaV52(chara, ch) || null;
    }
    if (typeof db !== "undefined" && Array.isArray(db.personas)) {
      return db.personas.find((p) => p.id === chara?.personaId) || db.personas[0] || null;
    }
    return null;
  }

  function getSummaryText(chara, ch) {
    if (!chara) return "";
    const sumEntry = ch?.id && chara.summaryByChat && typeof chara.summaryByChat === "object"
      ? chara.summaryByChat[ch.id]
      : null;
    if (sumEntry && typeof sumEntry === "object" && Object.prototype.hasOwnProperty.call(sumEntry, "body")) {
      return String(sumEntry.body ?? "").trim();
    }
    return String(chara.summary ?? chara.summaryConfig?.body ?? "").trim();
  }

  /** 무한 스크롤 상태와 무관하게 Supabase DB(user_messages)에서 최근 turnCount턴 조회 */
  async function loadRecentContext(chara, ch, turnCount) {
    const msgLimit = Math.max(4, Number(turnCount || 20) * 2);
    let source = [];
    if (ch?.id && window.__ujooSB?.fetchAllMessagesFromDB) {
      try {
        source = await window.__ujooSB.fetchAllMessagesFromDB(String(ch.id));
      } catch (err) {
        console.warn("[UjooComm] DB 전체 메시지 조회 실패, 현재 로드분으로 대체:", err);
        source = Array.isArray(ch.messages) ? ch.messages : [];
      }
    } else {
      source = Array.isArray(ch?.messages) ? ch.messages : [];
    }

    const valid = source.filter((m) => m && String(m.text || "").trim() && ["user", "ai", "assistant"].includes(m.role));
    const slice = valid.slice(-msgLimit);
    const persona = getPersona(chara, ch);
    const charName = chara?.name || "캐릭터";
    const userName = persona?.name || "주인공";
    return slice.map((m) => {
      const who = m.role === "user" ? userName : charName;
      return `${who}: ${clip(m.text, 1600)}`;
    }).join("\n\n");
  }

  async function loadMemoryText(chara, ch) {
    if (!ch?.id) return "";
    const mem = window.__ujooMemModules;
    if (!mem?.db || !mem?.core) return "";
    try {
      let entry = typeof mem.db.getCached === "function" ? mem.db.getCached(ch.id) : null;
      if (!entry && typeof mem.db.ensureLoaded === "function") {
        entry = await mem.db.ensureLoaded(ch.id);
      }
      if (!entry || !entry.ledger) return "";
      if (entry.ledger.settings?.enabled === false) return "";

      const persona = getPersona(chara, ch);
      const orderOpts = {
        charName: chara?.name || "",
        personaName: persona?.name || ""
      };
      const parts = [];
      const stable = mem.core.renderStableMemory(entry.ledger, orderOpts);
      if (stable) parts.push(stable);

      const scenes = Array.isArray(entry.scenes) ? entry.scenes : [];
      const recentMsgs = Array.isArray(ch.messages) ? ch.messages.slice(-6) : [];
      const lastUserText = [...recentMsgs].reverse().find((m) => m && m.role === "user")?.text || "";
      let recalledScenes = [];
      if (scenes.length && typeof mem.recall?.fastRecall === "function") {
        const picked = mem.recall.fastRecall(scenes, entry.ledger, recentMsgs, lastUserText, {
          maxRecallScenes: entry.ledger.settings?.maxRecallScenes || 3
        });
        recalledScenes = picked.map((x) => x.scene).filter(Boolean);
      }
      let extras = null;
      if (typeof mem.recall?.collectRecallExtras === "function") {
        extras = mem.recall.collectRecallExtras(entry.ledger.settings, recentMsgs, lastUserText);
        if (extras) {
          extras.orderOpts = orderOpts;
          extras.baseDate = entry.ledger.settings?.currentDate || "";
        }
      }
      const recalled = mem.core.renderRecalledMemory(recalledScenes, extras);
      if (recalled) parts.push(recalled);

      return parts.join("\n\n").trim();
    } catch (err) {
      console.warn("[UjooComm] 우주서재 기억 불러오기 실패:", err);
      return "";
    }
  }

  async function buildReferenceBlock(chara, ch, settings) {
    const parts = [];
    if (settings.characterRead && chara) {
      const charText = [chara.desc, chara.persona || chara.characterPrompt].filter(Boolean).join("\n");
      if (charText.trim()) {
        parts.push(`[캐릭터 정보 · ${chara.name || "캐릭터"}]\n${clip(charText, 3000)}`);
      }
    }
    if (settings.personaRead && chara) {
      const persona = getPersona(chara, ch);
      if (persona) {
        const pText = [`이름: ${persona.name || "사용자"}`, persona.content || ""].filter(Boolean).join("\n");
        if (pText.trim()) parts.push(`[주인공/페르소나 정보]\n${clip(pText, 1800)}`);
      }
    }
    if (settings.summaryRead && chara) {
      const sum = getSummaryText(chara, ch);
      if (sum) parts.push(`[지금까지의 줄거리 요약]\n${clip(sum, 4500)}`);
    }
    if (settings.memoryRead && ch) {
      const memText = await loadMemoryText(chara, ch);
      if (memText) parts.push(`[우주서재 장기기억]\n${clip(memText, 4000)}`);
    }
    return parts.join("\n\n");
  }

  function getDefaultBoardName(chara, ch) {
    const charName = String(chara?.name || "").trim();
    const persona = getPersona(chara, ch);
    const personaName = String(persona?.name || "").trim();
    if (charName && personaName) return `${charName} × ${personaName} 갤러리`;
    const base = charName || personaName || ch?.title || "웹소설";
    return /갤러리$/.test(base) ? base : `${base} 갤러리`;
  }

  function buildSystemPrompt(chara, ch, settings, outputContract) {
    const boardName = settings.boardName || getDefaultBoardName(chara, ch);
    const title = boardName;
    const genre = settings.genre || "웹소설";
    const nickGuide = settings.anonMode === "nick"
      ? "이용자들은 웹소설 독자 커뮤니티에 어울리는 짧고 자연스러운 랜덤 닉네임(2~8자, 예: 새벽정주행, 떡밥수집가, 연참기원 등)을 제각각 사용한다. author 칸에 각 작성자만의 짧은 닉네임을 채워 넣고 같은 글 안에서 너무 중복되지 않게 한다."
      : "기본 익명 닉네임은 'ㅇㅇ'다. author 칸은 비워 두고(''), 꼭 필요한 경우에만 드물게 짧은 닉네임을 쓴다.";

    return [
      String(settings.prompt || NS.config.DEFAULT_PROMPT).trim(),
      `[갤러리 정보]
- 갤러리 이름: ${boardName}
- 작품명: ${title}
- 장르: ${genre}
- 관점: 웹소설 애독자 전용 (DC 인사이드 갤러리 스타일)
- ${nickGuide}`,
      `[작성 주의]
- n0, c0 같은 참조 ID는 reply_to / same_as 필드에만 쓰고 title / body / author에는 절대 쓰지 않는다.
- 답글은 화면에 계층으로 표시되므로 body 앞에 '윗댓아', '@닉네임' 같은 강제 접두어를 붙이지 말고 자연스럽게 본론으로 답한다.
- 게시글 말머리는 '잡담', '감상', '분석', '주접', '스포', '질문', '드립' 등 6자 이내로 다양하게 단다.`,
      outputContract || ""
    ].filter(Boolean).join("\n\n");
  }

  function buildBoardFlowBlock(board) {
    const posts = Array.isArray(board?.posts) ? board.posts : [];
    if (!posts.length) return "";
    // 원작 LV-AnonCommunity 방식: 최근 6개 + 최근 활동(댓글/수정) 2개 = 최대 8개의 제목+본문+핵심 댓글
    const recent = posts.slice(0, 6);
    const active = [...posts]
      .sort((a, b) => Date.parse(b.updatedAt || b.createdAt) - Date.parse(a.updatedAt || a.createdAt))
      .slice(0, 2);
    const chosen = [...new Map([...recent, ...active].map((p) => [p.id, p])).values()].slice(0, 8);

    const blocks = chosen.map((p) => {
      const comments = Array.isArray(p.comments) ? p.comments : [];
      const selected = [
        ...new Set([
          ...comments.filter((c) => c.me).slice(-2),
          ...[...comments].sort((a, b) => (Number(b.up) || 0) - (Number(a.up) || 0)).slice(0, 2),
          ...comments.slice(-3)
        ])
      ].slice(0, 6);
      const cmtLines = selected.map((c) => `${NS.store.displayAuthor(c)}${c.me ? "(사용자)" : ""}: ${clip(c.body, 180)}`);
      return `제목: ${p.title}\n본문: ${clip(p.body, 400)}\n댓글: ${cmtLines.join("\n") || "없음"}`;
    });

    const olderTitles = posts.slice(8, 25).map((p) => `- [${p.cat}] ${p.title}`);
    const olderPart = olderTitles.length ? `\n\n[그 이전 글 제목 목록 — 반복 금지]\n${olderTitles.join("\n")}` : "";

    return `[현재 갤러리 이전 글 기록 — 아래 글만 실제 지난 글이다]\n${blocks.join("\n\n")}${olderPart}\n[이전 글 기록 끝]\n[흐름] 제목과 본문을 절대 그대로 반복하지 말고, 최근 글의 구체적인 주장·질문·댓글에 반응하는 후속 글(반박, 공감, 딴지, 추가 해석)과 완전히 별개의 새 화제를 섞어 논의를 한 단계 진행하라.`;
  }

  NS.prompt = {
    getPersona,
    getDefaultBoardName,
    getSummaryText,
    loadRecentContext,
    buildReferenceBlock,
    buildSystemPrompt,
    buildBoardFlowBlock
  };
})();
