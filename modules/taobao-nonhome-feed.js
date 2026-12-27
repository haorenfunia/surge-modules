/**
 * 淘宝非首页推荐瀑布流本地回空脚本（Surge http-request）
 *
 * 覆盖场景：购物车（recommend_cart*）、订单列表/详情、待付款、支付成功、收藏夹、我的淘宝底部推荐。
 * 相比上游 xingjiu29/Taobao.js 的改进：
 * 1. 返回完整的 InfoFlow/Stark base 容器结构（含 success:true、dataChange:true、
 *    containerId、ext.starkErrorMsg:"no_error"、完整 pageParams 与顶层 UT 参数），
 *    避免客户端把精简回空误判为加载异常而弹出「没有推荐的商品 / 刷新一下页面试试看」。
 * 2. 同时检查请求 URL 与 Body，兼容 GET/POST 两种 MTOP 传参，并同时覆盖
 *    mtop.relationrecommend.newfacerecommend.recommend 与
 *    mtop.taobao.wireless.home.awesome.recommend（首页容器放行给 http-response 净化）。
 */
(() => {
  "use strict";

  const NON_HOME_CONTAINER_RE =
    /recommend_(?:orderlist|orderdetail|pay_success|collection|cart|my_taobao|waitpay|order)[a-z0-9_]*/gi;

  function buildEmptyBase(cid) {
    return {
      base: {
        clientCache: {},
        containerDataType: cid + "_base",
        containerId: cid,
        dataChange: true,
        dataType: "base",
        expTimeInterval: 3600000,
        ext: {
          starkErrorMsg: "no_error",
          pageSceneCode: "stark_s_" + cid,
          isStark: true,
        },
        extSections: {},
        globalExt: {},
        homePagePopDatas: [],
        insertSections: [],
        newfacePage0TimeOut: false,
        pageParams: {
          itemLastCount: 0,
          pageTotal: 0,
          isLastPage: "y",
          pageNum: 0,
        },
        passParams: {},
        rangerParams: {},
        sections: [],
        starkTracks: {},
        stayTimeParams: {},
        success: true,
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
      // Home feed or unknown container: let upstream server + Taobao Home Purify handle it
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
