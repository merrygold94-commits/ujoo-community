/* 우주 커뮤니티 (ujoo-community) - index.js
   웹소설 독자 버전 DC 갤러리 스타일 커뮤니티 확장 진입점 */
(function () {
  if (typeof window.__ujooCommunityCleanup === "function") {
    try { window.__ujooCommunityCleanup(); } catch (_) {}
  }

  const MODULE_FILES = [
    "src/config.js",
    "src/store.js",
    "src/prompt.js",
    "src/generator.js",
    "src/ui.js"
  ];
  // 선택 모듈: 이 파일만 삭제하면 오류 없이 해당 기능만 깔끔하게 제거됨
  const OPTIONAL_FILES = [
    "src/alias-replace.js"
  ];

  const extCtx = window.__ujooExtContext || {};
  const extId = extCtx.id || null;

  function resolveBaseUrl() {
    if (extCtx.baseUrl) return extCtx.baseUrl;
    if (typeof db !== "undefined" && Array.isArray(db.extensions)) {
      const hit = db.extensions.find((e) =>
        e && e.enabled && e.repoFullName && /community|커뮤니티|gall/i.test(`${e.repoFullName} ${e.name || ""}`)
      );
      if (hit) return `https://raw.githubusercontent.com/${hit.repoFullName}/${hit.branch || "main"}/`;
    }
    return "";
  }

  let disposed = false;

  function cleanup() {
    disposed = true;
    try { window.__ujooCommModules?.ui?.unmount?.(); } catch (_) {}
    try { window.__ujooCommModules?.store?.resetMemoryCache?.(); } catch (_) {}
    if (window.__ujooCommunityCleanup === cleanup) {
      delete window.__ujooCommunityCleanup;
    }
  }

  window.__ujooCommunityCleanup = cleanup;
  if (extId) window[`__ujooExtCleanup_${extId}`] = cleanup;

  async function boot() {
    const baseUrl = resolveBaseUrl();
    if (!baseUrl) {
      console.error("[UjooCommunity] 확장 저장소 Base URL을 찾지 못했습니다.");
      return;
    }
    const ver = Date.now();
    window.__ujooCommModules = {};

    const codes = await Promise.all(
      MODULE_FILES.map(async (rel) => {
        const res = await fetch(`${baseUrl}${rel}?v=${ver}`);
        if (!res.ok) throw new Error(`${rel} 로드 실패 (HTTP ${res.status})`);
        return { rel, code: await res.text() };
      })
    );
    const optCodes = await Promise.all(
      OPTIONAL_FILES.map(async (rel) => {
        try {
          const res = await fetch(`${baseUrl}${rel}?v=${ver}`);
          if (!res.ok) return null;
          return { rel, code: await res.text() };
        } catch (_) {
          return null;
        }
      })
    );
    if (disposed) return;

    for (const item of [...codes, ...optCodes.filter(Boolean)]) {
      new Function(item.code)();
    }
    if (disposed) return;

    window.__ujooCommModules.ui.mount();
    console.log("[UjooCommunity] 웹소설 독자 커뮤니티 로드 완료");
  }

  boot().catch((err) => {
    console.error("[UjooCommunity] 초기화 실패:", err);
  });
})();
