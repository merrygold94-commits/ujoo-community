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

  async function callModel({ chara, settings, system, user, maxTokens = 8000, temperature = 0.9 }) {
    const conn = NS.config.resolveConnection(settings, chara);
    if (!conn || !conn.key) {
      throw new Error("먼저 [설정]에서 모델 연결(API Key 포함)을 선택해 주세요.");
    }
    const connEffort = String(conn.reasoningEffort || "default").trim().toLowerCase();
    const params = {
      max_tokens: maxTokens,
      temperature,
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

  const ANGLE_POOL = [
    "조연/주변 인물 시점 반응",
    "별거 아닌 사소한 디테일·소품·말투 앓이",
    "정주행하다가 다시 보인 과거 떡밥",
    "짧은 한줄평·드립·뻘글",
    "다음 화 전개 예측과 행복회로",
    "캐릭터 행동에 대한 찬반/온도차 토론",
    "작가님 문체·연출 칭찬 또는 연참 기원",
    "과몰입 주접글",
    "질문글 (설정/관계성/앞 내용 헷갈리는 점)",
    "직전 글 댓글 반응에 딴지·공감하는 후속 반응"
  ];

  function pickBatchAngles(count = 4) {
    const copy = ANGLE_POOL.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy.slice(0, Math.min(count, copy.length));
  }

  /** 실제 DC 갤러리처럼 배치 내 대부분은 일반 글(추천 0~38), 상위 0~1개만 개념글(50+)이 되도록 추천수 보정 */
  function rebalanceBatchVotes(posts) {
    if (!Array.isArray(posts) || !posts.length) return;
    const threshold = NS.config.HOT_UP_THRESHOLD || 50;
    const ranked = posts.map((p, idx) => ({ p, idx, origUp: Number(p.up) || 0 }))
      .sort((a, b) => b.origUp - a.origUp || a.idx - b.idx);
    const allowHotCount = posts.length >= 4 && Math.random() > 0.35 ? 1 : (posts.length >= 7 ? 2 : 0);
    ranked.forEach((row, rank) => {
      if (rank < allowHotCount) {
        const minH = threshold + 2;
        row.p.up = Math.max(minH, Math.min(180, row.origUp > threshold ? row.origUp : minH + Math.floor(Math.random() * 60)));
      } else {
        const maxNormal = Math.max(12, threshold - 12);
        const raw = row.origUp;
        if (raw >= threshold || raw <= 0) {
          row.p.up = Math.floor(Math.random() * (maxNormal + 1));
        } else {
          row.p.up = Math.min(maxNormal, raw);
        }
      }
      const minViews = Math.max(25, row.p.up * 10 + 30);
      if ((Number(row.p.views) || 0) < minViews) {
        row.p.views = minViews + Math.floor(Math.random() * 300);
      }
    });
  }

  function bigramsOf(text) {
    const cleaned = String(text || "").toLowerCase().replace(/[^가-힣a-z0-9]/g, "");
    const out = new Set();
    if (cleaned.length < 2) return out;
    for (let i = 0; i <= cleaned.length - 2; i++) out.add(cleaned.slice(i, i + 2));
    return out;
  }

  function simScore(a, b) {
    const ba = bigramsOf(a);
    const bb = bigramsOf(b);
    if (!ba.size || !bb.size) return 0;
    let inter = 0;
    for (const x of ba) if (bb.has(x)) inter++;
    return inter / Math.min(ba.size, bb.size);
  }

  function isDuplicatePost(candidate, existingList) {
    const tA = String(candidate?.title || "").trim();
    const bA = `${tA} ${String(candidate?.body || "").slice(0, 80)}`;
    if (!tA) return true;
    const normA = tA.toLowerCase().replace(/\s+/g, "");
    for (const ex of existingList) {
      const tB = String(ex?.title || "").trim();
      if (!tB) continue;
      if (normA === tB.toLowerCase().replace(/\s+/g, "")) return true;
      if (simScore(tA, tB) >= 0.58) return true;
      if (simScore(bA, `${tB} ${String(ex?.body || "").slice(0, 80)}`) >= 0.65) return true;
    }
    return false;
  }

  /** 1) 새글 받기 (중복 방지 필터 + 중복 많을 시 1회 자동 재요청) */
  async function generatePosts(chara, ch) {
    const settings = NS.store.getSettings();
    const board = NS.store.getBoard(ch.id, true);
    const n = settings.postMin + Math.floor(Math.random() * (settings.postMax - settings.postMin + 1));
    const recentText = await NS.prompt.loadRecentContext(chara, ch, settings.turnCount);
    const refs = await NS.prompt.buildReferenceBlock(chara, ch, settings);
    const flow = NS.prompt.buildBoardFlowBlock(board);
    const rejectedTitles = [];
    const accepted = [];

    for (let attempt = 0; attempt < 2; attempt++) {
      const need = Math.max(1, n - accepted.length);
      const angles = pickBatchAngles(Math.min(5, Math.max(3, need)));
      const seed = Math.random().toString(36).slice(2, 8).toUpperCase();
      const extraBan = rejectedTitles.length
        ? `\n[방금 중복으로 반려된 제목 — 비슷하게도 쓰지 말 것]\n${rejectedTitles.map((t) => `- ${t}`).join("\n")}`
        : "";

      const contract = `[출력 형식]
JSON 객체 하나만 출력한다.
{"posts":[{"cat":"말머리(6자 이내)","title":"제목","body":"본문","author":"","up":4,"down":0,"views":124,"comments":[${COMMENT_SHAPE}]}]}
- 게시글은 정확히 ${need}개. 각 글은 서로 **완전히 다른 화제·다른 말투·다른 길이**(짧은 1줄 글~긴 분석 글 혼합)로 작성한다.
- 글마다 댓글 ${settings.commentMin}~${settings.commentMax}개.
- 한 글 안의 댓글 번호는 n0, n1, n2... 순서. reply_to / same_as는 같은 글의 앞 댓글 번호만 사용.
- 추천수: 대부분은 평범한 일반 글(0~30), 정말 반응이 터질 법한 글만 드물게 높게(50~150) 준다.
- JSON 문자열 내부에서는 큰따옴표(") 대신 작은따옴표(')나 「」를 쓴다.`;

      const system = NS.prompt.buildSystemPrompt(chara, ch, settings, contract);
      // 후속 글 여부는 랜덤: 이전 글이 있어도 안 뜰 수 있음 (0개 ~ 절반 사이)
      const maxFollow = flow ? Math.max(1, Math.floor(need * 0.5)) : 0;
      const follow = flow && Math.random() < 0.65
        ? 1 + Math.floor(Math.random() * maxFollow)
        : 0;
      const followGuide = follow
        ? `그중 ${follow}개 정도만 위 이전 글의 구체적인 댓글·질문·논쟁에 자연스럽게 반응하는 후속 글(반박, 공감, 딴지, 추가 해석)로 쓰고, 나머지는 별개의 새 화제로 쓴다. 제목과 본문을 반복하지 말고 논의를 한 단계 진행하라.`
        : `이전 글 내용과 겹치지 않는, 서로 완전히 다른 새 화제들로만 써라.`;

      const user = [
        refs,
        recentText ? `[방금 공개된 최신 회차 (최근 ${settings.turnCount}턴)]\n${recentText}` : "",
        flow,
        extraBan,
        `[배치 시드 #${seed} · 이번 배치에서 꼭 섞어 쓸 독자 글 각도]\n- ${angles.join("\n- ")}`,
        `위 자료를 그대로 요약하지 말고 웹소설 독자 새 글 ${need}개와 댓글을 JSON으로 작성하라. ${followGuide}`
      ].filter(Boolean).join("\n\n");

      const text = await callModel({ chara, settings, system, user, maxTokens: 12000, temperature: 0.95 });
      const rawPosts = parseJsonList(text, "posts").slice(0, settings.postMax);
      const now = Date.now();
      const useRandomNick = settings.anonMode === "nick";

      for (let i = 0; i < rawPosts.length; i++) {
        const rp = rawPosts[i];
        const title = String(rp?.title || "").trim();
        const body = String(rp?.body || "").trim();
        if (!title && !body) continue;
        const candidate = { title: title || body.slice(0, 32), body };
        if (isDuplicatePost(candidate, [...board.posts, ...accepted])) {
          rejectedTitles.push(candidate.title);
          continue;
        }
        const postId = NS.store.uid("po");
        const postTime = now - (rawPosts.length - i) * 75000;
        const postAuthor = String(rp?.author || "").trim() || (useRandomNick ? pickRandomNick(`po:${postId}:${title}`) : "");
        const post = NS.store.normalizePost({
          id: postId,
          no: board.nextNo++,
          cat: rp?.cat || "잡담",
          title: candidate.title,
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
        accepted.push(post);
        if (accepted.length >= n) break;
      }

      if (accepted.length >= Math.max(1, Math.ceil(n * 0.6))) break;
    }

    if (!accepted.length) throw new Error("중복되지 않는 새 글을 받지 못했어요. 잠시 후 다시 시도해 주세요.");
    rebalanceBatchVotes(accepted);
    board.posts.unshift(...accepted.reverse());
    board.lastBatchAt = new Date().toISOString();
    NS.store.save();
    return accepted.length;
  }

  /** 2) AI 댓글 더 받기 */
  async function generateMoreComments(chara, ch, post) {
    const settings = NS.store.getSettings();
    const room = Math.max(0, settings.commentCap - (post.comments?.length || 0));
    if (room <= 0) throw new Error(`댓글 한도(${settings.commentCap}개)에 도달했어요. [설정]에서 한도를 늘릴 수 있습니다.`);

    const recentText = await NS.prompt.loadRecentContext(chara, ch, Math.min(12, settings.turnCount));
    const refsBlock = await NS.prompt.buildReferenceBlock(chara, ch, settings);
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
      `[게시글${post.mine ? " (작성자: 사용자 본인)" : ""}]\n[${post.cat}] ${post.title}\n${post.body}`,
      `[기존 댓글]\n${lines.join("\n") || "(없음)"}`,
      post.mine
        ? `사용자가 갤러리에 새 글을 올렸다. 글 내용에 맞춰 웹소설 독자들이 자연스럽게 반응·공감·드립·태클·질문하는 댓글만 JSON으로 작성하라.`
        : `이 글에 새로 달릴 독자 댓글만 JSON으로 작성하라.`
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

  /** 3) 내 댓글/답글에 AI가 받아치기 + 다른 댓글도 함께 생성
      - targetComment가 있으면(대댓글): 원 댓글 작성자의 반박 + 구경꾼/다른 댓글 (2~4개)
      - targetComment가 없으면(게시글에 일반 댓글): 내 댓글에 대댓글(1~3개) + 다른 일반 댓글(1~2개) = 총 2~5개 */
  async function generateBattleReply(chara, ch, post, targetComment, userComment) {
    const settings = NS.store.getSettings();
    const room = Math.max(0, settings.commentCap - (post.comments?.length || 0));
    if (room <= 0) return 0;

    const refsBlock = await NS.prompt.buildReferenceBlock(chara, ch, settings);
    const lines = threadLines(post);
    const mi = post.comments.indexOf(userComment);
    const ti = targetComment ? post.comments.indexOf(targetComment) : -1;
    const isTopComment = !targetComment || ti < 0;

    const contract = isTopComment
      ? `[출력 형식]
JSON 객체 하나만 출력한다.
{"comments":[${COMMENT_SHAPE}]}
- 총 2~5개를 작성한다.
- 반드시 **앞 1~3개**는 사용자 댓글(c${mi})에 다는 **대댓글**(reply_to: "c${mi}")로 작성한다. (글쓴이 op:true나 기존 댓글러 same_as, 또는 새 독자가 다양하게 공감·반박·드립·태클!)
- 나머지 **1~2개**는 사용자 댓글이 아닌 **게시글 자체에 달리는 별도의 새 댓글**(reply_to: "")이나 앞 댓글에 대한 반응으로 섞어 게시판이 자연스럽게 북적이게 한다.`
      : `[출력 형식]
JSON 객체 하나만 출력한다.
{"comments":[${COMMENT_SHAPE}]}
- 총 2~4개를 작성한다.
- 첫 번째 답글은 c${ti} 작성자가 사용자 답글(c${mi})에 바로 받아치는 반응(same_as: "c${ti}", reply_to: "c${mi}").
- 추가로 구경꾼 1~2명이 사용자 댓글이나 흐름에 끼어들거나(reply_to: "c${mi}" 또는 ""), 게시글 자체에 별도 새 댓글(reply_to: "")을 1개 정도 달아도 좋다.`;

    const ask = isTopComment
      ? `사용자가 게시글에 새 댓글(c${mi})을 달았다. 반드시 내 댓글(c${mi})에 대댓글 1~3개를 달아주고, 그 외에도 게시글에 어울리는 다른 독자 댓글 1~2개를 함께 JSON으로 작성하라. 혐오 표현이나 실존 인물 공격은 금지.`
      : `사용자가 c${ti}에게 c${mi}로 답글을 달았다. DC 갤러리 특유의 티격태격하는 말투로 받아치는 답글과 주변 독자 반응 2~4개를 JSON으로 작성하라. 혐오 표현이나 실존 인물 공격은 금지.`;

    const system = NS.prompt.buildSystemPrompt(chara, ch, settings, contract);
    const user = [
      refsBlock,
      `[게시글]\n[${post.cat}] ${post.title}\n${post.body}`,
      `[댓글 목록]\n${lines.join("\n")}`,
      ask
    ].filter(Boolean).join("\n\n");

    const text = await callModel({ chara, settings, system, user, maxTokens: 3000 });
    const refsMap = new Map(post.comments.map((c, i) => [`c${i}`, c]));
    const rawArr = parseJsonList(text, "comments");
    const made = buildCommentObjects(rawArr, {
      post, refs: refsMap, baseTime: Date.now() - 30000, defaultTo: null, useRandomNick: settings.anonMode === "nick"
    }).slice(0, Math.min(isTopComment ? 5 : 4, room));

    if (!made.length) return 0;

    // 대댓글(사용자/기존 스레드에 달린 답글)과 독립 일반 댓글 분리 배치
    const root = isTopComment ? userComment.id : (targetComment.parentId || targetComment.id);
    const replies = [];
    const extras = [];
    made.forEach((cm, idx) => {
      const explicitReplyTo = String(rawArr[idx]?.reply_to || "").trim();
      // 최소 첫 번째 댓글은 무조건 내 댓글(c${mi})에 대한 대댓글로 보장
      if (idx === 0 && !cm.parentId) {
        cm.parentId = root;
        cm.toId = userComment.id;
      }
      if (cm.parentId === root || (isTopComment && explicitReplyTo === `c${mi}`)) {
        cm.parentId = root;
        if (!cm.toId) cm.toId = userComment.id;
        replies.push(cm);
      } else if (cm.parentId) {
        extras.push(cm);
      } else {
        extras.push(cm);
      }
    });

    if (replies.length) {
      let at = post.comments.length;
      for (let i = post.comments.length - 1; i >= 0; i--) {
        if (post.comments[i].id === root || post.comments[i].parentId === root) { at = i + 1; break; }
      }
      post.comments.splice(at, 0, ...replies);
    }
    if (extras.length) {
      post.comments.push(...extras);
    }

    post.updatedAt = new Date().toISOString();
    NS.store.syncBookmarkIfExists(post);
    NS.store.save();
    return replies.length + extras.length;
  }

  NS.generator = {
    generatePosts,
    generateMoreComments,
    generateBattleReply
  };
})();
