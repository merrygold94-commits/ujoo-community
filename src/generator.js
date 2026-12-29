/* 우주 커뮤니티 (ujoo-community) - src/generator.js
   브라우저 직접 AI 호출(response_format + JSON 자동 복구 + 재시도):
   새글 받기 / AI 댓글 더 받기 / 내 답글에 AI 받아치기 */
(function () {
  const NS = (window.__ujooCommModules = window.__ujooCommModules || {});

  async function readSSE(response) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let out = "";
    const parse = (chunk) => {
      for (const line of chunk.split(/\r?\n/)) {
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (!data || data === "[DONE]") continue;
        let obj;
        try { obj = JSON.parse(data); } catch (_) { continue; }
        if (obj.error) throw new Error(obj.error.message || "모델 스트리밍 오류");
        const delta = obj.choices?.[0]?.delta?.content;
        if (typeof delta === "string") out += delta;
      }
    };
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const chunks = buffer.split(/\r?\n\r?\n/);
      buffer = chunks.pop() || "";
      chunks.forEach(parse);
    }
    if (buffer.trim()) parse(buffer);
    return out;
  }

  function repairJson(str) {
    let s = String(str || "").replace(/^\uFEFF/, "").trim();
    s = s.replace(/,\s*([}\]])/g, "$1");
    let out = "";
    let inStr = false;
    let escaped = false;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (escaped) { out += ch; escaped = false; continue; }
      if (inStr) {
        if (ch === "\\") { out += ch; escaped = true; continue; }
        if (ch === "\n") { out += "\\n"; continue; }
        if (ch === "\r") { out += "\\r"; continue; }
        if (ch === "\t") { out += "\\t"; continue; }
        if (ch === '"') {
          let j = i + 1;
          while (j < s.length && /\s/.test(s[j])) j++;
          const next = s[j] || "";
          if (next === ":" || next === "," || next === "}" || next === "]" || next === "") {
            inStr = false;
            out += ch;
          } else {
            out += '\\"';
          }
          continue;
        }
        out += ch;
      } else {
        if (ch === '"') inStr = true;
        out += ch;
      }
    }
    return out;
  }

  function extractObjects(raw, key) {
    const re = new RegExp(`"${key}"\\s*:\\s*\\[`);
    const m = re.exec(raw);
    if (!m) return [];
    const items = [];
    let depth = 0, start = -1, inStr = false, esc = false;
    for (let i = m.index + m[0].length; i < raw.length; i++) {
      const ch = raw[i];
      if (esc) { esc = false; continue; }
      if (inStr) { if (ch === "\\") esc = true; else if (ch === '"') inStr = false; continue; }
      if (ch === '"') { inStr = true; continue; }
      if (ch === "{") { if (depth === 0) start = i; depth++; }
      else if (ch === "}") {
        if (depth > 0) depth--;
        if (depth === 0 && start >= 0) {
          const chunk = raw.slice(start, i + 1);
          try { items.push(JSON.parse(chunk)); }
          catch (_) { try { items.push(JSON.parse(repairJson(chunk))); } catch (_) {} }
          start = -1;
        }
      } else if (ch === "]" && depth === 0) break;
    }
    return items;
  }

  function parseJsonList(rawText, key) {
    const text = String(rawText || "").trim();
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const body = fenced ? fenced[1].trim() : text;
    const first = body.indexOf("{");
    const last = body.lastIndexOf("}");
    const slice = first >= 0 && last > first ? body.slice(first, last + 1) : body;
    try {
      const obj = JSON.parse(slice);
      if (Array.isArray(obj?.[key])) return obj[key];
    } catch (_) {}
    const fixed = repairJson(slice);
    try {
      const obj = JSON.parse(fixed);
      if (Array.isArray(obj?.[key])) return obj[key];
    } catch (_) {}
    const salvaged = extractObjects(fixed, key);
    if (salvaged.length) return salvaged;
    throw new Error("AI 응답 JSON을 해석하지 못했어요. 다시 시도해 주세요.");
  }

  async function callModel({ chara, settings, system, user, maxTokens = 8000 }) {
    const conn = NS.config.resolveConnection(settings, chara);
    if (!conn || !conn.key) {
      throw new Error("먼저 [설정]에서 모델 연결(API Key 포함)을 선택해 주세요.");
    }
    const connEffort = String(conn.reasoningEffort || "default").trim().toLowerCase();
    const params = {
      max_tokens: maxTokens,
      temperature: 0.9,
      response_format: { type: "json_object" }
    };
    if (connEffort && connEffort !== "default") {
      params.reasoning = { effort: connEffort };
    }

    const run = async (p) => {
      try {
        return await window.__ujooChatFetch({
          connection: conn,
          messages: [
            { role: "system", content: system },
            { role: "user", content: user }
          ],
          parameters: p
        });
      } catch (err) {
        if (/response_format|json_object|unsupported|invalid.*parameter/i.test(String(err?.message || ""))) {
          const withoutFmt = { ...p };
          delete withoutFmt.response_format;
          return await window.__ujooChatFetch({
            connection: conn,
            messages: [
              { role: "system", content: system },
              { role: "user", content: user }
            ],
            parameters: withoutFmt
          });
        }
        throw err;
      }
    };

    for (let attempt = 0; attempt <= 1; attempt++) {
      try {
        const res = await run(params);
        const text = (await readSSE(res)).trim();
        if (!text) throw new Error("모델에서 빈 응답이 돌아왔어요.");
        return text;
      } catch (err) {
        if (attempt === 0 && /\b(429|500|502|503|504)\b|빈 응답|네트워크|Failed to fetch/i.test(String(err?.message || ""))) {
          await new Promise((r) => setTimeout(r, 2000));
          continue;
        }
        throw err;
      }
    }
  }

  const NICK_A = ["새벽", "밤샘", "과몰입", "연참", "떡밥", "정주행", "오열", "말랑", "조용한", "미친", "잠못드는", "행복한", "눈물의", "진심인", "구름"];
  const NICK_B = ["독자", "망령", "수집가", "기원", "요정", "러버", "고양이", "토끼", "감자", "강아지", "평론가", "유목민", "알림러", "지킴이", "팬"];

  function pickRandomNick(seedStr) {
    let h = 2166136261;
    const s = String(seedStr || Math.random());
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const u = h >>> 0;
    return `${NICK_A[u % NICK_A.length]}${NICK_B[(u >>> 5) % NICK_B.length]}`;
  }

  function buildCommentObjects(rawList, { post, refs, baseTime, defaultTo = null, useRandomNick = false }) {
    const made = [];
    const nMap = new Map();
    const now = Date.now();
    const rawArr = Array.isArray(rawList) ? rawList : [];
    const maxK = post.comments.reduce((m, c) => Math.max(m, Number(c.k) || 0), 0);
    let nextK = maxK + 1;

    rawArr.forEach((raw, idx) => {
      const body = String(raw?.body || "").trim();
      if (!body) return;

      const replyRef = String(raw?.reply_to || "").trim();
      const sameRef = String(raw?.same_as || "").trim();
      const refTarget = (replyRef && (nMap.get(replyRef) || refs.get(replyRef))) || defaultTo || null;
      const sameAuthor = sameRef ? (nMap.get(sameRef) || refs.get(sameRef) || null) : null;

      let k = nextK++;
      let author = String(raw?.author || "").trim().slice(0, 24);
      let ip = NS.store.fakeIp(`${post.id}:c:${k}`);
      let op = raw?.op === true;

      if (sameAuthor) {
        k = sameAuthor.k;
        author = sameAuthor.author || "";
        ip = sameAuthor.ip;
        op = sameAuthor.op === true;
      } else if (op) {
        k = 0;
        author = post.author || "";
        ip = post.ip;
      } else if (useRandomNick && !author) {
        author = pickRandomNick(`${post.id}:c:${k}:${body.slice(0, 12)}`);
      }

      const cm = NS.store.normalizeComment({
        id: NS.store.uid("cm"),
        body,
        author,
        k,
        ip,
        op,
        me: false,
        parentId: refTarget ? (refTarget.parentId || refTarget.id) : "",
        toId: refTarget ? refTarget.id : "",
        up: Math.max(0, Math.min(99, Math.round(Number(raw?.up) || 0))),
        down: Math.max(0, Math.min(30, Math.round(Number(raw?.down) || 0))),
        createdAt: new Date(Math.min(now, baseTime + (idx + 1) * 45000)).toISOString()
      });
      nMap.set(`n${idx}`, cm);
      made.push(cm);
    });
    return made;
  }

  function threadLines(post) {
    const all = post.comments.map((c, i) => {
      const who = c.me ? `${NS.store.displayAuthor(c)}(사용자)` : `${NS.store.displayAuthor(c)}(${c.ip})${c.op ? "[글쓴이]" : ""}`;
      const to = c.toId ? post.comments.findIndex((x) => x.id === c.toId) : -1;
      return `c${i} | ${who}${to >= 0 ? ` → c${to} 답글` : ""}: ${c.body.slice(0, 400)}`;
    });
    if (all.length <= 100) return all;
    return [...all.slice(0, 10), `(중간 ${all.length - 100}개 생략)`, ...all.slice(-90)];
  }

  const COMMENT_SHAPE = `{"body":"댓글 내용","reply_to":"답글 대상 번호(예: c0 또는 n0) 아니면 빈 문자열","same_as":"같은 사람 댓글 번호 아니면 빈 문자열","op":false,"author":"","up":0,"down":0}`;

  /** 1) 새글 받기 */
  async function generatePosts(chara, ch) {
    const settings = NS.store.getSettings();
    const board = NS.store.getBoard(ch.id, true);
    const n = settings.postMin + Math.floor(Math.random() * (settings.postMax - settings.postMin + 1));
    const recentText = await NS.prompt.loadRecentContext(chara, ch, settings.turnCount);
    const refs = NS.prompt.buildReferenceBlock(chara, ch, settings);
    const flow = NS.prompt.buildBoardFlowBlock(board);

    const contract = `[출력 형식]
JSON 객체 하나만 출력한다.
{"posts":[{"cat":"말머리(6자 이내)","title":"제목","body":"본문","author":"","up":12,"down":0,"views":184,"comments":[${COMMENT_SHAPE}]}]}
- 게시글은 정확히 ${n}개.
- 글마다 댓글 ${settings.commentMin}~${settings.commentMax}개.
- 한 글 안의 댓글 번호는 n0, n1, n2... 순서. reply_to / same_as는 같은 글의 앞 댓글 번호만 사용.
- 추천수(대부분 0~18, 정말 터질 화제 글만 25~120), 비추수(0~15), 조회수(30~4000)는 화제성에 맞게 제각각 설정.
- JSON 문자열 내부에서는 큰따옴표(") 대신 작은따옴표(')나 「」를 쓴다.`;

    const system = NS.prompt.buildSystemPrompt(chara, ch, settings, contract);
    const user = [
      refs,
      recentText ? `[방금 공개된 최신 회차 (최근 ${settings.turnCount}턴)]\n${recentText}` : "",
      flow,
      `위 회차 내용을 본 웹소설 독자들이 갤러리에 올린 새 글 ${n}개와 댓글을 JSON으로 작성하라.`
    ].filter(Boolean).join("\n\n");

    const text = await callModel({ chara, settings, system, user, maxTokens: 12000 });
    const rawPosts = parseJsonList(text, "posts").slice(0, settings.postMax);
    const now = Date.now();
    const made = [];

    rawPosts.forEach((rp, i) => {
      const title = String(rp?.title || "").trim();
      const body = String(rp?.body || "").trim();
      if (!title && !body) return;
      const postId = NS.store.uid("po");
      const postTime = now - (rawPosts.length - i) * 75000;
      const useRandomNick = settings.anonMode === "nick";
      const postAuthor = String(rp?.author || "").trim() || (useRandomNick ? pickRandomNick(`po:${postId}:${title}`) : "");
      const post = NS.store.normalizePost({
        id: postId,
        no: board.nextNo++,
        cat: rp?.cat || "잡담",
        title: title || body.slice(0, 32),
        body,
        author: postAuthor,
        ip: NS.store.fakeIp(`po:${postId}`),
        mine: false,
        up: rp?.up,
        down: rp?.down,
        views: rp?.views || 40 + Math.floor(Math.random() * 800),
        comments: [],
        createdAt: new Date(postTime).toISOString()
      });
      const built = buildCommentObjects(rp?.comments, { post, refs: new Map(), baseTime: postTime, useRandomNick });
      post.comments = built.slice(0, Math.min(settings.commentMax, settings.commentCap));
      made.push(post);
    });

    if (!made.length) throw new Error("생성된 게시글이 비어 있습니다. 다시 시도해 주세요.");
    board.posts.unshift(...made.reverse());
    board.lastBatchAt = new Date().toISOString();
    NS.store.save();
    return made.length;
  }

  /** 2) AI 댓글 더 받기 */
  async function generateMoreComments(chara, ch, post) {
    const settings = NS.store.getSettings();
    const room = Math.max(0, settings.commentCap - (post.comments?.length || 0));
    if (room <= 0) throw new Error(`댓글 한도(${settings.commentCap}개)에 도달했어요. [설정]에서 한도를 늘릴 수 있습니다.`);

    const recentText = await NS.prompt.loadRecentContext(chara, ch, Math.min(12, settings.turnCount));
    const refsBlock = NS.prompt.buildReferenceBlock(chara, ch, settings);
    const lines = threadLines(post);
    const cmin = Math.max(1, settings.commentMin);
    const cmax = Math.max(cmin, settings.commentMax);

    const contract = `[출력 형식]
JSON 객체 하나만 출력한다.
{"comments":[${COMMENT_SHAPE}]}
- 새 댓글 ${cmin}~${cmax}개.
- 기존 댓글은 c0, c1..., 새 댓글은 n0, n1... 순서.`;

    const system = NS.prompt.buildSystemPrompt(chara, ch, settings, contract);
    const user = [
      refsBlock,
      recentText ? `[최신 회차 참고]\n${recentText}` : "",
      `[게시글]\n[${post.cat}] ${post.title}\n${post.body}`,
      `[기존 댓글]\n${lines.join("\n") || "(없음)"}`,
      `이 글에 새로 달릴 독자 댓글만 JSON으로 작성하라.`
    ].filter(Boolean).join("\n\n");

    const text = await callModel({ chara, settings, system, user, maxTokens: 4000 });
    const refsMap = new Map(post.comments.map((c, i) => [`c${i}`, c]));
    const made = buildCommentObjects(parseJsonList(text, "comments"), {
      post, refs: refsMap, baseTime: Date.now() - 120000, useRandomNick: settings.anonMode === "nick"
    }).slice(0, Math.min(cmax, room));

    if (!made.length) throw new Error("빈 댓글만 돌아왔어요. 다시 시도해 주세요.");
    post.comments.push(...made);
    post.updatedAt = new Date().toISOString();
    NS.store.syncBookmarkIfExists(post);
    NS.store.save();
    return made.length;
  }

  /** 3) 내 답글에 AI가 받아치기 */
  async function generateBattleReply(chara, ch, post, targetComment, userComment) {
    const settings = NS.store.getSettings();
    const room = Math.max(0, settings.commentCap - (post.comments?.length || 0));
    if (room <= 0) return 0;

    const refsBlock = NS.prompt.buildReferenceBlock(chara, ch, settings);
    const lines = threadLines(post);
    const ti = post.comments.indexOf(targetComment);
    const mi = post.comments.indexOf(userComment);

    const contract = `[출력 형식]
JSON 객체 하나만 출력한다.
{"comments":[${COMMENT_SHAPE}]}
- 답글 1~3개.
- 첫 번째 답글은 c${ti} 작성자가 사용자 답글(c${mi})에 바로 받아치는 반응(same_as: "c${ti}", reply_to: "c${mi}").
- 필요하면 구경꾼 1~2명이 자연스럽게 끼어들어도 된다.`;

    const system = NS.prompt.buildSystemPrompt(chara, ch, settings, contract);
    const user = [
      refsBlock,
      `[게시글]\n[${post.cat}] ${post.title}\n${post.body}`,
      `[댓글 목록]\n${lines.join("\n")}`,
      `사용자가 c${ti}에게 c${mi}로 답글을 달았다. DC 갤러리 특유의 티격태격하는 말투로 받아치는 답글 1~3개를 JSON으로 작성하라. 혐오 표현이나 실존 인물 공격은 금지.`
    ].filter(Boolean).join("\n\n");

    const text = await callModel({ chara, settings, system, user, maxTokens: 2000 });
    const refsMap = new Map(post.comments.map((c, i) => [`c${i}`, c]));
    const made = buildCommentObjects(parseJsonList(text, "comments"), {
      post, refs: refsMap, baseTime: Date.now() - 30000, defaultTo: userComment, useRandomNick: settings.anonMode === "nick"
    }).slice(0, Math.min(3, room));

    if (!made.length) return 0;
    const root = targetComment.parentId || targetComment.id;
    for (const c of made) {
      if (!c.parentId) { c.parentId = root; c.toId = userComment.id; }
    }
    let at = post.comments.length;
    for (let i = post.comments.length - 1; i >= 0; i--) {
      if (post.comments[i].id === root || post.comments[i].parentId === root) { at = i + 1; break; }
    }
    post.comments.splice(at, 0, ...made);
    post.updatedAt = new Date().toISOString();
    NS.store.syncBookmarkIfExists(post);
    NS.store.save();
    return made.length;
  }

  NS.generator = {
    generatePosts,
    generateMoreComments,
    generateBattleReply
  };
})();
