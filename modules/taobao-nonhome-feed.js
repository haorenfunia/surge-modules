/**
 * 淘宝非首页推荐瀑布流本地回空脚本（Surge http-request）
 *
 * 覆盖场景：购物车（recommend_cart*）、订单列表/详情、待付款、支付成功、收藏夹、我的淘宝底部推荐。
 * 改进：
 * 1. 返回完整的 InfoFlow/Stark base 容器结构（含 success:true、dataChange:true、
 *    containerId、ext.starkErrorMsg:"no_error"、完整 pageParams 与顶层 UT 参数）。
 * 2. 针对购物车容器（recommend_cart*）：
 *    - 放入 1 个淘宝购物车自带的官方 193 字节空白 DinamicX 模板（icart_feedflow_separator），
 *      使 sections.length===1 绕过「没有推荐的商品」橙色小电视空态图；
 *    - 写入 loadMore/bottom footer 隐藏与空文案字段，并通过 marginTop 将原生末页提示
 *      （「猜中你的喜好有点难度呢，点我再尝试下吧」）推离首屏可视区域。
 * 3. 同时检查请求 URL 与 Body，兼容 GET/POST，覆盖 newfacerecommend 与 awesome.recommend。
 */
(() => {
  "use strict";

  const NON_HOME_CONTAINER_RE =
    /recommend_(?:orderlist|orderdetail|pay_success|collection|cart|my_taobao|waitpay|order)[a-z0-9_]*/gi;

  const CART_BLANK_TEMPLATE_URL =
    "https://dinamicx.alibabausercontent.com/pub/icart_feedflow_separator/1727073275080/icart_feedflow_separator.zip";

  function buildCartBlankSection() {
    return {
      sectionBizCode: "cart_blank_placeholder",
      index: "0",
      ext: {
        columnType: "one",
        marginTop: "520",
        marginBottom: "0",
      },
      item: {},
      args: {},
      subSection: {},
      exposureParam: {},
      template: {
        columnType: "one",
        name: "icart_feedflow_separator",
        version: "1",
        url: CART_BLANK_TEMPLATE_URL,
      },
    };
  }

  function buildEmptyBase(cid) {
    const isCart = cid.toLowerCase().includes("cart");
    const sections = isCart ? [buildCartBlankSection()] : [];
    const count = sections.length;

    const ext = {
      starkErrorMsg: "no_error",
      pageSceneCode: "stark_s_" + cid,
      isStark: true,
    };

    const globalExt = {};

    if (isCart) {
      ext.hideLoadMore = true;
      ext.hideLoadMoreView = true;
      ext.isHideLoadMore = "true";
      ext.showLoadMore = false;
      ext.enableLoadMore = false;
      ext.noMoreDataText = "";
      ext.loadMoreNoMoreDataText = "";
      ext.loadMoreTitle = "";
      ext.loadMoreErrorTitle = "";
      ext.bottomTips = "";
      ext.endTip = "";
      globalExt.hideLoadMore = true;
      globalExt.hideLoadMoreView = true;
      globalExt.noMoreDataText = "";
      globalExt.bottomTips = "";
    }

    return {
      base: {
        clientCache: {},
        containerDataType: cid + "_base",
        containerId: cid,
        dataChange: true,
        dataType: "base",
        expTimeInterval: 3600000,
        ext,
        extSections: {},
        globalExt,
        homePagePopDatas: [],
        insertSections: [],
        newfacePage0TimeOut: false,
        pageParams: {
          itemLastCount: count,
          pageTotal: count,
          isLastPage: "y",
          pageNum: 0,
        },
        passParams: {},
        rangerParams: {},
        sections,
        starkTracks: {},
        stayTimeParams: {},
        success: true,
        tips: "",
      },
    };
  }

  function safeDecode(text) {
    if (!text || typeof text !== "string") return "";
    let out = text;
    for (let i = 0; i < 2; i += 1) {
      if (!out.includes("%")) break;
      try {
        const next = decodeURIComponent(out);
        if (next === out) break;
        out = next;
      } catch (_) {
        break;
      }
    }
    return out;
  }

  function run() {
    if (typeof $request === "undefined" || !$request || !$request.url) {
      $done({});
      return;
    }

    const url = String($request.url);
    const apiMatch = url.match(
      /\/(?:gw|h5)\/(mtop\.(?:relationrecommend\.newfacerecommend\.recommend|taobao\.wireless\.home\.awesome\.recommend))\//i
    );
    if (!apiMatch) {
      $done({});
      return;
    }

    const apiName = apiMatch[1].toLowerCase();
    const rawBody = typeof $request.body === "string" ? $request.body : "";
    const combined = safeDecode(url) + "\n" + safeDecode(rawBody);

    const matched = combined.match(NON_HOME_CONTAINER_RE);
    if (!matched || matched.length === 0) {
      $done({});
      return;
    }

    const containers = {};
    const seen = new Set();
    for (let i = 0; i < matched.length; i += 1) {
      const cid = matched[i];
      if (seen.has(cid)) continue;
      seen.add(cid);
      containers[cid] = buildEmptyBase(cid);
    }

    const payload = {
      api: apiName,
      data: {
        containers,
        currentPageParams: {},
        currentUTParams: {},
        ext: {},
        globalUTParams: {},
      },
      ret: ["SUCCESS::\u8C03\u7528\u6210\u529F"],
      v: "1.0",
    };

    $done({
      response: {
        status: 200,
        headers: {
          "Content-Type": "application/json;charset=UTF-8",
          "Cache-Control": "no-store",
        },
        body: JSON.stringify(payload),
      },
    });
  }

  try {
    run();
  } catch (err) {
    console.log(
      "[taobao-nonhome-feed] error: " + String(err && err.message ? err.message : err)
    );
    $done({});
  }
})();
