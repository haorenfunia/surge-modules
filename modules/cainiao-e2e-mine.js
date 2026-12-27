/**
 * 菜鸟首页与「我的」页净化脚本（Surge http-response）
 *
 * 相比上游 xingjiu29/Cainiao.js 的改进：
 * 1. 「我的」页（mtop.cainiao.app.e2e.engine.page.fetch(.cn)?）将 activity / banner
 *    覆写为空结构（{ data: {} } / { data: { data: { items: [] } } }）而非直接 delete，
 *    确保覆盖菜鸟客户端 H5 localStorage 中已缓存的「热门活动」与「好物待领取」横幅。
 * 2. 精准移除「我的」页顶部卡片中的「分享赚现金」推广卡，保留「我的包裹」「包裹账单」
 *    「我的钱包」「我的订单」等正常功能。
 * 3. 兼容旧版「我的」页接口 mtop.cainiao.app.mine.main(.cn)?。
 * 4. 完整保留上游首页（2025 数组结构与旧版对象结构）的搜索词、气泡、弹窗、横幅与
 *    裹酱静态图标净化逻辑。
 */
(() => {
  "use strict";

  const GJJF_STATIC_ICON =
    "https://gw.alicdn.com/imgextra/i4/O1CN01qBWzQQ1uGAruk8xYt_!!6000000006009-2-tps-136-136.png";
  const DEFAULT_SEARCH_HINT = "\u8BF7\u8F93\u5165\u8981\u67E5\u8BE2\u7684\u8FD0\u5355\u53F7";

  const EMPTY_ACTIVITY = () => ({ data: {} });
  const EMPTY_BANNER = () => ({ data: { data: { items: [] } } });

  function isPlainObject(v) {
    return Boolean(v) && typeof v === "object" && !Array.isArray(v);
  }

  function cleanGuojiangIcon(mapper, key, title) {
    if (!isPlainObject(mapper)) return false;
    const k = String(key || "").trim().toLowerCase();
    const t = String(title || "").trim();
    if (!(k === "gjjf" || t === "\u88F9\u9171" || t === "\u88F9\u9171\u79EF\u5206")) {
      return false;
    }
    let changed = false;
    for (const field of ["imageUrl", "icon", "lottieUrl", "apngUrl", "dynamicIcon", "gifUrl"]) {
      if (!(field in mapper)) continue;
      if (field === "imageUrl" || field === "icon") {
        if (mapper[field] !== GJJF_STATIC_ICON) {
          mapper[field] = GJJF_STATIC_ICON;
          changed = true;
        }
      } else if (mapper[field]) {
        delete mapper[field];
        changed = true;
      }
    }
    return changed;
  }

  function isShareCashPromoCard(item) {
    if (!isPlainObject(item)) return false;
    const mapper = isPlainObject(item.materialContentMapper) ? item.materialContentMapper : null;
    const titles = [
      item.title,
      item.name,
      item.mainTitle,
      item.text,
      mapper && mapper.title,
      mapper && mapper.name,
      mapper && mapper.mainTitle,
      mapper && mapper.text,
    ]
      .filter((x) => typeof x === "string" && x)
      .join(" ");

    if (titles.includes("\u5206\u4EAB\u8D5A\u73B0\u91D1")) {
      return true;
    }

    const subTitles = [
      item.subTitle,
      item.desc,
      mapper && mapper.subTitle,
      mapper && mapper.desc,
    ]
      .filter((x) => typeof x === "string" && x)
      .join(" ");

    if (
      subTitles.includes("\u6700\u9AD81000\u5143") &&
      (titles.includes("\u8D5A\u73B0\u91D1") || titles.includes("\u5206\u4EAB") || titles.includes("\u9080\u8BF7"))
    ) {
      return true;
    }
    return false;
  }

  function stripShareCashCards(node, depth) {
    if (!node || typeof node !== "object" || depth > 8) return false;
    let changed = false;

    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i -= 1) {
        if (isShareCashPromoCard(node[i])) {
          node.splice(i, 1);
          changed = true;
        } else if (stripShareCashCards(node[i], depth + 1)) {
          changed = true;
        }
      }
      return changed;
    }

    for (const key of Object.keys(node)) {
      // Never touch order or wallet entries when scanning for share-cash promo cards
      if (key === "order" || key === "wallet") continue;
      if (stripShareCashCards(node[key], depth + 1)) {
        changed = true;
      }
    }
    return changed;
  }

  function cleanHome2025Array(dataContainer) {
    let changed = false;
    const beforeLen = dataContainer.data.length;
    dataContainer.data = dataContainer.data.filter((item) => {
      if (!isPlainObject(item)) return true;
      const key = String(item.key || "");
      const cfgType = String((item.config && item.config.type) || "");
      if (
        key === "todo" ||
        key === "newcomer" ||
        key === "activity" ||
        /banner|new_user_award|marketing/i.test(key) ||
        /banner|new_user_award|marketing/i.test(cfgType)
      ) {
        return false;
      }

      if ((key === "header" || cfgType === "search_2025") && isPlainObject(item.data)) {
        const searchData =
          item.data.search &&
          item.data.search.data &&
          item.data.search.data.data;
        if (searchData && Array.isArray(searchData.items) && searchData.items.length > 0) {
          const kept =
            searchData.items.find(
              (entry) =>
                entry &&
                entry.materialContentMapper &&
                String(entry.materialContentMapper.promotionHintText || "").includes(DEFAULT_SEARCH_HINT)
            ) || searchData.items[0];
          if (kept && kept.materialContentMapper) {
            kept.materialContentMapper.promotionHintText = DEFAULT_SEARCH_HINT;
            kept.materialContentMapper.hintText = DEFAULT_SEARCH_HINT;
          }
          searchData.items = kept ? [kept] : [];
          changed = true;
        }
      }

      if ((key === "app" || cfgType === "icons_2025") && isPlainObject(item.data)) {
        const bubbleData =
          item.data.bubble &&
          item.data.bubble.data &&
          item.data.bubble.data.data;
        if (bubbleData && Array.isArray(bubbleData.items) && bubbleData.items.length > 0) {
          bubbleData.items = [];
          changed = true;
        }
        const iconData =
          item.data.icon &&
          item.data.icon.data &&
          item.data.icon.data.data;
        if (iconData && Array.isArray(iconData.items)) {
          for (const iconEntry of iconData.items) {
            const mapper = iconEntry && iconEntry.materialContentMapper;
            if (mapper && cleanGuojiangIcon(mapper, mapper.key, mapper.title)) {
              changed = true;
            }
          }
        }
      }

      return true;
    });

    if (dataContainer.data.length !== beforeLen) {
      changed = true;
    }
    return changed;
  }

  function cleanE2EPage(doc) {
    const e = doc && doc.data;
    if (!isPlainObject(e)) return false;
    let changed = false;

    if (Array.isArray(e.data)) {
      return cleanHome2025Array(e);
    }

    const a = e.data;
    if (!isPlainObject(a)) return false;

    // 1. Legacy home page object structure (a.data)
    if (isPlainObject(a.data)) {
      if (
        a.data.mainSearch &&
        a.data.mainSearch.bizData &&
        Array.isArray(a.data.mainSearch.bizData.searchContents) &&
        a.data.mainSearch.bizData.searchContents.length > 0
      ) {
        a.data.mainSearch.bizData.searchContents = [];
        changed = true;
      }

      if (Array.isArray(a.data.operationList)) {
        const beforeLen = a.data.operationList.length;
        a.data.operationList = a.data.operationList.filter((item) => {
          if (!isPlainObject(item) || String(item.type || "") !== "kingkong") {
            return false;
          }
          if (item.bizData && Array.isArray(item.bizData.items)) {
            for (const sub of item.bizData.items) {
              if (!isPlainObject(sub)) continue;
              if ("bubbleText" in sub) {
                delete sub.bubbleText;
                changed = true;
              }
              if ("bubbleAdUtArgs" in sub) {
                delete sub.bubbleAdUtArgs;
                changed = true;
              }
            }
          }
          return true;
        });
        if (a.data.operationList.length !== beforeLen) {
          changed = true;
        }
      }

      for (const k of ["banner", "banners", "bannerList", "adBanner", "homeBanner", "todo", "newcomer"]) {
        if (k in a.data) {
          delete a.data[k];
          changed = true;
        }
      }
    }

    // 2. Modal popups
    if (
      a.modalList &&
      a.modalList.data &&
      a.modalList.data.data &&
      Array.isArray(a.modalList.data.data.items) &&
      a.modalList.data.data.items.length > 0
    ) {
      a.modalList.data.data.items = [];
      changed = true;
    }

    // 3. Mine page (full or partial response)
    const isMinePage = Boolean(
      (a.header && a.order) ||
        a.wallet ||
        a.vip ||
        (a.header && ("activity" in a || "banner" in a || "asset" in a))
    );

    if (isMinePage) {
      // Overwrite (not delete) activity & banner so Cainiao's H5 localStorage cache is evicted
      a.activity = EMPTY_ACTIVITY();
      a.banner = EMPTY_BANNER();
      changed = true;

      for (const extraKey of ["content", "marketing"]) {
        if (extraKey in a) {
          delete a[extraKey];
          changed = true;
        }
      }

      if (
        a.wallet &&
        a.wallet.data &&
        isPlainObject(a.wallet.data.data) &&
        "green" in a.wallet.data.data
      ) {
        delete a.wallet.data.data.green;
        changed = true;
      }

      if (a.vip && a.vip.data && isPlainObject(a.vip.data.data)) {
        const vipData = a.vip.data.data;
        if (Array.isArray(vipData.cardShowItems) && vipData.cardShowItems.length > 0) {
          vipData.cardShowItems = [];
          changed = true;
        }
        if (
          Array.isArray(vipData.memberGrowthValueBubbles) &&
          vipData.memberGrowthValueBubbles.length > 0
        ) {
          vipData.memberGrowthValueBubbles = [];
          changed = true;
        }
      }

      if (stripShareCashCards(a, 0)) {
        changed = true;
      }
    } else {
      // Partial/incremental Mine response carrying activity or banner without header/order
      if ("activity" in a) {
        a.activity = EMPTY_ACTIVITY();
        changed = true;
      }
      if ("banner" in a) {
        a.banner = EMPTY_BANNER();
        changed = true;
      }
    }

    return changed;
  }

  function cleanMineMain(doc) {
    const d = doc && doc.data;
    if (!isPlainObject(d)) return false;
    let changed = false;

    for (const k of ["activity", "banner", "content", "marketing", "vip"]) {
      if (k in d) {
        delete d[k];
        changed = true;
      }
    }

    if (stripShareCashCards(d, 0)) {
      changed = true;
    }

    return changed;
  }

  function run() {
    if (typeof $request === "undefined" || typeof $response === "undefined") {
      $done({});
      return;
    }
    const url = String($request.url || "");
    const rawBody = $response.body;
    if (!url || !rawBody || typeof rawBody !== "string") {
      $done({});
      return;
    }

    let doc;
    try {
      doc = JSON.parse(rawBody);
    } catch (_) {
      $done({});
      return;
    }
    if (!isPlainObject(doc)) {
      $done({});
      return;
    }

    let changed = false;
    if (/\/(?:gw|h5)\/mtop\.cainiao\.app\.e2e\.engine\.page\.fetch(?:\.cn)?(?:\/|\?|$)/i.test(url)) {
      changed = cleanE2EPage(doc);
    } else if (/\/(?:gw|h5)\/mtop\.cainiao\.app\.mine\.main(?:\.cn)?(?:\/|\?|$)/i.test(url)) {
      changed = cleanMineMain(doc);
    }

    $done(changed ? { body: JSON.stringify(doc) } : {});
  }

  try {
    run();
  } catch (err) {
    console.log("[cainiao-e2e-mine] error: " + String(err && err.message ? err.message : err));
    $done({});
  }
})();
