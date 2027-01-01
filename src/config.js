/* 우주 커뮤니티 (ujoo-community) - src/config.js
   기본 설정, 웹소설 독자 전용 기본 생성 지침, 장르 목록, 댓글 한도 */
(function () {
  const NS = (window.__ujooCommModules = window.__ujooCommModules || {});

  const STORAGE_KEY_BASE = "ujoo_community_state_v1";
  const SCHEMA_VERSION = 1;
  const COMMENT_CAPS = [200, 300, 500, 1000, 2000];
  const HOT_UP_THRESHOLD = 50; // 원작 LV-AnonCommunity와 동일: 추천 50개 이상이면 개념글 탭에 자동 포함

  const GENRE_PRESETS = [
    "로판 웹소설",
    "현대 로맨스 웹소설",
    "BL 웹소설",
    "판타지 웹소설",
    "무협 웹소설",
    "현대 판타지 웹소설",
    "미스터리/스릴러 웹소설"
  ];

  const DEFAULT_PROMPT = `최근 대화와 작품 정보를 참고해, 이 웹소설을 보는 독자들이 디시인사이드 갤러리 스타일 익명 게시판에 실제로 올렸을 법한 글과 댓글을 작성한다.

핵심 원칙
- 이 게시판의 글쓴이와 댓글 작성자는 모두 이 작품을 연재로 챙겨 보는 애독자다.
- 최근 대화는 방금 공개된 최신 회차 내용이다. 독자들은 사건, 대사, 묘사, 문체, 관계성을 알고 이야기할 수 있다.
- 다음 전개는 모른다. 명장면 앓이, 과몰입 주접, 커플링/관계성 영업, 떡밥 해석과 전개 예측, 다음 화 기다림, 캐릭터 호감/불호 토론, 드립 같은 다양한 독자 글을 섞는다.
- 현재 장면을 그대로 처음부터 끝까지 요약·중계하지 말고, 독자 각자가 꽂힌 포인트 하나를 잡아 짧고 생동감 있게 쓴다.
- 등장인물은 작품 속 인물로 다룬다. 드라마·배우·촬영장 이야기나 AI·롤플레이·채팅·프롬프트 언급은 절대 하지 않는다.
- 제공된 자료에 없는 설정이나 확정 스포일러는 지어내지 않는다. 추측은 추측으로 말한다.
- 말투는 DC 갤러리 특유의 짧고 자연스러운 반말·음슴체·초성·드립을 적당히 섞되, 혐오 표현이나 욕설 도배는 피한다.
- JSON 문자열 내부에서는 큰따옴표(") 대신 작은따옴표(')나 「」를 사용한다.`;

  const DEFAULT_SETTINGS = {
    // 참고 설정
    characterRead: true,
    personaRead: true,
    summaryRead: true,
    memoryRead: false,
    // 장르 / 갤러리 설정
    boardName: "",        // 비우면 "{캐릭터명} × {페르소나명} 갤러리"
    genre: "로판 웹소설",
    // 익명 설정
    anonMode: "anon",     // "anon" ('ㅇㅇ') | "nick" (랜덤 닉네임 사용)
    userNickname: "",     // 내 작성자 닉네임 (anonMode === 'nick'일 때 기본 사용)
    // 새글 받기 설정
    postMin: 3,
    postMax: 8,
    commentMin: 3,
    commentMax: 8,
    commentCap: 200,
    turnCount: 20,        // 참고할 최근 턴 수 (1턴 = 유저+AI 2메시지)
    battle: true,         // 내 답글에 AI가 받아치기
    // 모델 & 생성 지침
    connectionId: "",
    prompt: DEFAULT_PROMPT
  };

  function clampInt(val, fallback, min, max) {
    const n = Math.round(Number(val));
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  }

  function normalizeSettings(raw) {
    const s = raw && typeof raw === "object" ? raw : {};
    const postMin = clampInt(s.postMin, DEFAULT_SETTINGS.postMin, 1, 10);
    const postMax = clampInt(s.postMax, DEFAULT_SETTINGS.postMax, postMin, 12);
    const commentMin = clampInt(s.commentMin, DEFAULT_SETTINGS.commentMin, 0, 20);
    const commentMax = clampInt(s.commentMax, DEFAULT_SETTINGS.commentMax, commentMin, 25);
    const capRaw = Number(s.commentCap);
    const commentCap = COMMENT_CAPS.includes(capRaw) ? capRaw : DEFAULT_SETTINGS.commentCap;
    return {
      characterRead: s.characterRead !== false,
      personaRead: s.personaRead !== false,
      summaryRead: s.summaryRead !== false,
      memoryRead: Boolean(s.memoryRead),
      boardName: String(s.boardName || "").trim().slice(0, 40),
      genre: String(s.genre || DEFAULT_SETTINGS.genre).trim().slice(0, 40) || DEFAULT_SETTINGS.genre,
      anonMode: s.anonMode === "nick" ? "nick" : "anon",
      userNickname: String(s.userNickname || "").trim().slice(0, 24),
      postMin,
      postMax,
      commentMin,
      commentMax,
      commentCap,
      turnCount: clampInt(s.turnCount, DEFAULT_SETTINGS.turnCount, 2, 100),
      battle: s.battle !== false,
      connectionId: String(s.connectionId || ""),
      prompt: typeof s.prompt === "string" && s.prompt.trim()
        ? s.prompt.slice(0, 15000)
        : DEFAULT_PROMPT
    };
  }

  function getSelectableConnections() {
    const conns = (typeof db !== "undefined" && Array.isArray(db.connections)) ? db.connections : [];
    const supported = Array.isArray(window.__ujooSupportedProviders)
      ? window.__ujooSupportedProviders
      : ["OpenRouter", "Google AI Studio", "NanoGPT"];
    return conns.filter((x) => {
      if (!x || !x.model) return false;
      const p = String(x.provider || "").trim();
      return supported.includes(p) || Boolean(x.base && /^https?:\/\//i.test(String(x.base).trim()));
    });
  }

  function findDefaultConnectionId() {
    const conns = getSelectableConnections();
    const usable = conns.filter((x) => x && x.key && x.model);
    const pool = usable.length ? usable : conns;
    if (!pool.length) return "";
    const g3f = pool.find((x) => /gemini[\s_-]*3[\s_-]*flash/i.test(`${x.name || ""} ${x.model || ""}`));
    return g3f ? g3f.id : pool[0].id;
  }

  function resolveConnection(settings) {
    const conns = (typeof db !== "undefined" && Array.isArray(db.connections)) ? db.connections : [];
    if (settings?.connectionId) {
      const picked = conns.find((x) => x && x.id === settings.connectionId);
      if (picked) return picked;
    }
    const defId = findDefaultConnectionId();
    return defId ? conns.find((x) => x && x.id === defId) || null : null;
  }

  NS.config = {
    STORAGE_KEY_BASE,
    SCHEMA_VERSION,
    COMMENT_CAPS,
    HOT_UP_THRESHOLD,
    GENRE_PRESETS,
    DEFAULT_PROMPT,
    DEFAULT_SETTINGS,
    clampInt,
    normalizeSettings,
    getSelectableConnections,
    findDefaultConnectionId,
    resolveConnection
  };
})();
