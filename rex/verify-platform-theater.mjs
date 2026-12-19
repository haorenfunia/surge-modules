import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import vm from "node:vm";

const file = new URL("./platform-theater-tmdb.js", import.meta.url);
const bytes = readFileSync(file);
const source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
const script = new vm.Script(source, { filename: file.pathname });
const networks = {
  all: "2007|1330|1419|1631|1605",
  tencent: "2007", iqiyi: "1330", youku: "1419", mango: "1631", bilibili: "1605"
};
const defaults = { language: "zh-CN", page: 1, sort_by: "popularity.desc", with_networks: networks.all,
  without_genres: "10762,10751", "vote_count.gte": 15 };
const entries = [
  ["platform_highlights", "爱优腾芒哔 · 平台看点", "loadPlatformHighlights", "category"],
  ["guoman_annual", "国漫年番 · 艺术字精选", "loadGuomanAnnual"],
  ["platform_dramas", "五大平台 · 剧集分类", "loadPlatformDramas", "genre"]
];
const animation = { with_genres: "16", with_origin_country: "CN" };
const genres = ["18", "9648", "10765", "35", "10759", "16"];

// 保留每次请求记录，在沙箱外断言，避免图片接口的降级逻辑吞掉测试错误。
function host({ results = [], images = () => ({}), wrapped = false, http, search = () => [] } = {}) {
  const calls = [];
  const requests = [];
  const context = vm.createContext({
    setTimeout, clearTimeout,
    Widget: { http: http && { get(url, options) {
      requests.push({ url, ...structuredClone(options) });
      return http(url, options);
    } }, tmdb: {
      async get(path, options) {
        calls.push({ path, options: structuredClone(options) });
        const payload = path === "discover/tv" ? { results }
          : path === "search/tv" ? { results: await search(options.params) }
          : await images(Number(path.split("/")[1]));
        return wrapped ? { data: payload } : payload;
      }
    } }
  });
  script.runInContext(context);
  return { app: context, calls, requests };
}

test("UTF-8 无 BOM、纯 LF、脚本语法及全局入口", () => {
  assert.deepEqual(Buffer.from(source), bytes);
  assert.doesNotMatch(source, /\r|\0/);
  const testBytes = readFileSync(new URL(import.meta.url));
  const testSource = new TextDecoder("utf-8", { fatal: true }).decode(testBytes);
  assert.deepEqual(Buffer.from(testSource), testBytes);
  assert.doesNotMatch(testSource, /\r|\0/);
  assert.match(source, /^var WidgetMetadata = \{/m);
  const { app, calls } = host();
  for (const [, , name] of entries) assert.equal(typeof app[name], "function");
  assert.deepEqual(calls, []);
});

test("元数据、缓存、参数默认值及枚举完整", () => {
  const { modules, description, ...metadata } = structuredClone(host().app.WidgetMetadata);
  assert.deepEqual(metadata, {
    id: "haorenfunia.platform-theater-tmdb",
    title: "平台剧场 · 爱优腾芒哔看点（TMDB 艺术字版）",
    version: "1.1.0", requiredVersion: "0.0.1", author: "haorenfunia",
    site: "https://github.com/haorenfunia/surge-modules", detailCacheDuration: 60
  });
  assert.match(description, /titleLogoPath.*backdropPath/);
  assert.equal(modules.length, entries.length);
  for (const [id, title, name, extra] of entries) {
    const mod = modules.find(m => m.id === id);
    assert.equal(mod.title, title);
    assert.equal(mod.functionName, name);
    assert.equal(mod.cacheDuration, 1800);
    const platforms = Object.keys(networks);
    if (id === "guoman_annual") platforms.push("cn_all");
    const expected = { platform: platforms };
    if (extra === "category") expected.category = ["all", "drama", "donghua", "variety", "doc"];
    if (extra === "genre") expected.genre = ["all", ...genres];
    expected.sort_by = ["popularity.desc", "first_air_date.desc", "vote_average.desc"];
    expected.only_with_logo = ["false", "true"];
    expected.page = ["1"];
    assert.deepEqual(mod.params.map(p => p.name), Object.keys(expected));
    for (const p of mod.params) {
      assert.ok(p.title);
      assert.equal(p.value, expected[p.name][0]);
      assert.equal(p.type, p.name === "page" ? "page" : "enumeration");
      if (p.type === "enumeration") {
        assert.deepEqual(p.enumOptions.map(option => option.value), expected[p.name]);
        assert.ok(p.enumOptions.every(option => option.title));
      }
    }
  }
});

async function checkDiscover(name, options, params) {
  const { app, calls } = host();
  const cards = await app[name](options);
  assert.deepEqual(structuredClone(cards), []);
  assert.deepEqual(calls, [{ path: "discover/tv", options: { params } }]);
}

for (const [id, , name] of entries) {
  test(`${id} 默认参数、五个平台、聚合、翻页及高分门槛`, async () => {
    const base = id === "guoman_annual" ? { ...defaults, ...animation } : defaults;
    await checkDiscover(name, undefined, base);
    for (const [platform, with_networks] of Object.entries(networks)) {
      await checkDiscover(name, { platform, page: "3" }, { ...base, page: 3, with_networks });
    }
    await checkDiscover(name, { sort_by: "vote_average.desc" },
      { ...base, sort_by: "vote_average.desc", "vote_count.gte": 20 });
    await checkDiscover(name, { sort_by: "first_air_date.desc" }, { ...base, sort_by: "first_air_date.desc" });
  });
}

test("看点分类和剧集题材准确透传", async () => {
  const categories = {
    all: {}, drama: { without_genres: "10762,10751,10764,10767,16,99" }, donghua: animation,
    variety: { with_genres: "10764|10767" }, doc: { with_genres: "99" }
  };
  for (const [category, filters] of Object.entries(categories)) {
    await checkDiscover("loadPlatformHighlights", { category }, { ...defaults, ...filters });
  }
  for (const genre of genres) {
    await checkDiscover("loadPlatformDramas", { genre }, { ...defaults, with_genres: genre });
  }
  await checkDiscover("loadPlatformDramas", { genre: "all" }, defaults);
});

test("仅国漫入口允许 cn_all 解除平台限制", async () => {
  const { with_networks, ...base } = defaults;
  await checkDiscover("loadGuomanAnnual", { platform: "cn_all" }, { ...base, ...animation });
  for (const name of ["loadPlatformHighlights", "loadPlatformDramas"]) {
    await checkDiscover(name, { platform: "cn_all" }, defaults);
  }
});

function show(id) {
  return {
    id, name: `剧集${id}`, original_name: "原名", first_air_date: "2024-05-06",
    overview: "一段简介", genre_ids: [18, 9648], vote_average: 8.76,
    poster_path: "/poster.jpg", backdrop_path: "/original.jpg"
  };
}

function art(file_path, iso_639_1, overrides = {}) {
  return { file_path, iso_639_1, aspect_ratio: 1.78, width: 1920, vote_average: 5, vote_count: 1, ...overrides };
}

for (const wrapped of [false, true]) {
  test(`${wrapped ? "data 包装" : "直接返回"}：请求路径、语言、原生 TMDB 身份和卡片字段`, async () => {
    const { app, calls } = host({
      wrapped, results: [show(12345)],
      images: () => ({ logos: [art("/title.png", "zh")], backdrops: [art("/clean.jpg", null)] })
    });
    const cards = await app.loadPlatformHighlights({});
    assert.deepEqual(calls[1], {
      path: "tv/12345/images", options: { params: { include_image_language: "zh,zh-CN,zh-HK,zh-TW,en,null" } }
    });
    assert.deepEqual(structuredClone(cards), [{
      id: "12345", type: "tmdb", mediaType: "tv", title: "剧集12345", description: "一段简介",
      releaseDate: "2024-05-06", rating: 8.8, genreTitle: "剧情 · 悬疑",
      posterPath: "/poster.jpg", backdropPath: "/clean.jpg", titleLogoPath: "/title.png"
    }]);
  });
}

test("标题按位图、语言、宽扁比、评分和票数选优，允许 SVG 兜底", async () => {
  const candidates = [
    art("/zh.png", "zh", { vote_average: 8, vote_count: 10 }),
    art("/cn.png", "zh-CN", { vote_average: 8, vote_count: 2 }),
    art("/less.png", "zh", { vote_average: 7, vote_count: 100 }),
    art("/square.png", "zh", { vote_average: 10, aspect_ratio: 1 }),
    art("/tw.png", "zh-TW", { vote_average: 9 }),
    art("/hk.png", "zh-HK"),
    art("/en.png", "en"),
    art("/neutral.png", null),
    art("/other.png", "ja"),
    art("/vector.svg", "zh", { vote_average: 10 })
  ];
  const { app } = host({
    results: candidates.map((_, i) => show(i + 1)),
    images: id => ({ logos: [null, {}, ...candidates.slice(id - 1).reverse()] })
  });
  const cards = await app.loadGuomanAnnual();
  assert.deepEqual(Array.from(cards, c => c.titleLogoPath), candidates.map(image => image.file_path));
});

test("无字横图优先高清和高分，拒绝带字、缺语言字段及竖图，支持回退", async () => {
  const unsuitable = [
    art("/zh.jpg", "zh", { width: 3840, vote_average: 10 }),
    art("/portrait.jpg", null, { aspect_ratio: 0.6 }),
    art("/unknown.jpg", undefined)
  ];
  const sd = art("/sd.jpg", null, { width: 1024, vote_average: 10 });
  const sets = [
    [...unsuitable, sd, art("/hd.jpg", null, { width: 1280, vote_average: 8 }), art("/low.jpg", null)],
    [...unsuitable, sd], unsuitable, []
  ];
  const { app } = host({ results: sets.map((_, i) => show(i + 1)), images: id => ({ backdrops: sets[id - 1] }) });
  const cards = await app.loadPlatformDramas();
  assert.deepEqual(Array.from(cards, c => c.backdropPath), ["/hd.jpg", "/sd.jpg", "/original.jpg", "/original.jpg"]);
});

test("缺失字段、无效身份和中文题材映射", async () => {
  const { app } = host({
    results: [
      null, {}, { id: null }, { id: 0 },
      { id: 1, name: null, original_name: "原名", vote_average: 0, overview: null },
      { id: 2, vote_average: "7", genre_ids: [16, 10765, 99999] },
      { id: 3, genre_ids: [18, 35, 37, 80, 99, 9648, 10759, 10763, 10764, 10766, 10767, 10768] }
    ],
    images: () => null
  });
  const cards = await app.loadPlatformHighlights();
  assert.equal(cards.length, 3);
  assert.equal(cards[0].title, "原名");
  assert.equal(cards[1].title, "");
  assert.equal(cards[1].genreTitle, "动画 · 科幻奇幻");
  assert.equal(cards[2].genreTitle, "剧情 · 喜剧 · 西部 · 犯罪 · 纪录片 · 悬疑 · 动作冒险 · 新闻 · 真人秀 · 肥皂剧 · 脱口秀 · 战争政治");
  for (const card of cards) {
    assert.equal(card.rating, undefined);
    for (const field of ["posterPath", "backdropPath", "description", "releaseDate", "titleLogoPath"]) {
      assert.equal(card[field], "");
    }
  }
});

test("全部入口均稳定优先展示有标题的作品，并可仅保留这些作品", async () => {
  for (const [, , name] of entries) {
    const { app } = host({
      results: [1, 2, 3, 4].map(show),
      images: async id => {
        if (id === 2) await setImmediate();
        return id % 2 ? {} : { logos: [art("/title.png", "zh")] };
      }
    });
    assert.deepEqual(Array.from(await app[name]({ only_with_logo: "false" }), c => c.id), ["2", "4", "1", "3"]);
    assert.deepEqual(Array.from(await app[name]({ only_with_logo: "true" }), c => c.id), ["2", "4"]);
  }
});

test("满页限制 20 条，图片并发峰值 5，单条失败仅回退该条，JSON 不超过 64 KiB", async t => {
  let active = 0;
  let peak = 0;
  const results = Array.from({ length: 21 }, (_, i) => ({
    ...show(i + 1), overview: "少年踏上旅程，寻找故乡的秘密。".repeat(20)
  }));
  const { app, calls } = host({
    results, wrapped: true,
    images: async id => {
      peak = Math.max(peak, ++active);
      await setImmediate();
      active--;
      if (id === 3) throw new Error("模拟单条图片接口失败");
      return { logos: [art(`/${id}.png`, "zh")], backdrops: [art(`/${id}.jpg`, null)] };
    }
  });
  const cards = await app.loadPlatformHighlights();
  assert.equal(peak, 5);
  assert.equal(active, 0);
  assert.equal(calls.length, 21);
  assert.equal(cards.length, 20);
  assert.deepEqual(Array.from(cards, c => c.id), [...results.slice(0, 20).filter(s => s.id !== 3).map(s => String(s.id)), "3"]);
  for (const c of cards) {
    assert.equal(c.description, results[0].overview);
    assert.equal(c.titleLogoPath, c.id === "3" ? "" : `/${c.id}.png`);
    assert.equal(c.backdropPath, c.id === "3" ? "/original.jpg" : `/${c.id}.jpg`);
  }
  const size = Buffer.byteLength(JSON.stringify(cards));
  t.diagnostic(`图片并发峰值 ${peak}，20 条 JSON 共 ${size} 字节`);
  assert.ok(size <= 64 * 1024);
});

test("超长中文简介仍保留整页身份和完整字符，JSON 不超过 64 KiB", async t => {
  const overview = "🌊剧集简介\n".repeat(500);
  const results = Array.from({ length: 20 }, (_, i) => ({ ...show(i + 1), overview }));
  results[0].overview = "短简介";
  const { app } = host({ results });
  const cards = await app.loadPlatformHighlights();
  const size = Buffer.byteLength(JSON.stringify(cards));
  t.diagnostic(`超长简介页 JSON 共 ${size} 字节`);
  assert.ok(size <= 64 * 1024);
  assert.equal(cards[0].description, "短简介");
  assert.deepEqual(Array.from(cards, c => c.id), results.map(s => String(s.id)));
  for (const card of cards.slice(1)) {
    assert.ok(card.description.length > 0 && card.description.isWellFormed());
    assert.ok(overview.startsWith(card.description));
  }
});

const blocked = ["猪猪侠", "开心宝贝", "熊出没", "喜羊羊", "小猪佩奇", "汪汪队", "超级飞侠", "宝宝巴士",
  "开心锤锤", "奶龙", "开心超人", "大头儿子", "叶罗丽", "小品一家人", "海底小纵队"];

test("豆瓣按播放图标分平台、跨季归并、拒绝儿童标签与同名真人剧，年份失配后重搜", async () => {
  const row = { type: "tv", title: "斗破苍穹 年番4", year: "2025", card_subtitle: "2025 / 中国大陆 / 动作 动画 奇幻" };
  const vendor_icons = ["https://img.example/pics/vendors/tencent.png"];
  const items = [row, { ...row, title: "斗破苍穹 年番1", year: "2022", vendor_icons },
    { ...row, title: "其他平台", vendor_icons: ["/youku.png"] },
    ...blocked.map(title => ({ ...row, title, vendor_icons })),
    ...["少儿", "幼教", "儿歌", "早教", "益智"].map(tag => ({ ...row, title: "早晨", tags: [tag], vendor_icons }))];
  const { app, calls, requests } = host({
    http: () => ({ data: JSON.stringify({ items }) }),
    search: ({ first_air_date_year }) => [
      { ...show(1), name: "斗破苍穹" },
      { ...show(2), name: "斗破苍穹", genre_ids: [16, 10762] },
      { ...show(3), name: "斗破苍穹", genre_ids: [16, 10751] },
      { ...show(4), name: "斗破苍穹", genre_ids: [16], origin_country: ["JP"] },
      { ...show(5), name: "斗破苍穹外传", genre_ids: [16] },
      ...(first_air_date_year ? [] : [{ ...show(93), name: "斗破苍穹", genre_ids: [16], origin_country: ["CN"] }])
    ],
    images: () => ({
      logos: [art("/en.png", "en"), art("/cn.webp", "zh", { vote_average: 10 }), art("/cn.png", "zh")],
      backdrops: [art("/text.jpg", "zh"), art("/hd.jpg", null)]
    })
  });
  const cards = await app.loadGuomanAnnual({ platform: "tencent" });
  assert.ok(requests.every(r => r.headers.Referer === "https://m.douban.com/" && r.params.sort === "U"));
  const params = { query: "斗破苍穹", language: "zh-CN", without_genres: "10762,10751", "vote_count.gte": 15 };
  assert.deepEqual(calls.map(c => c.path), ["search/tv", "search/tv", "tv/93/images"]);
  assert.deepEqual(calls[0].options.params, { ...params, first_air_date_year: 2022 });
  assert.deepEqual(calls[1].options.params, params);
  assert.deepEqual(Array.from(cards, c => [c.type, c.id, c.titleLogoPath, c.backdropPath]),
    [["tmdb", "93", "/cn.png", "/hd.jpg"]]);
});

test("爱奇艺对象响应、清理复合后缀、题材筛选、搜索并发峰值 5、单条失败隔离", async t => {
  let active = 0;
  let peak = 0;
  const list = Array.from({ length: 20 }, (_, i) => ({
    name: `剧集${i + 1} 第十二季（4K）纯享版 更新至24集`, period: "2026-12-15"
  }));
  const { app, requests, calls } = host({
    wrapped: true,
    http: () => ({ data: { code: "A00000", data: { list } } }),
    search: async ({ query }) => {
      peak = Math.max(peak, ++active);
      await setImmediate();
      active--;
      if (query === "剧集2") throw new Error("模拟单条搜索失败");
      return [{ ...show(999), name: query, genre_ids: [18] }, show(Number(query.slice(2)))];
    }
  });
  const cards = await app.loadPlatformDramas({ platform: "iqiyi", genre: "9648", page: 2 });
  assert.equal(requests[0].params.page_id, 2);
  assert.equal(requests[0].params.channel_id, 2);
  assert.equal(calls[0].options.params.first_air_date_year, 2026);
  assert.equal(calls[0].options.params.query, "剧集1");
  assert.equal(peak, 5);
  assert.deepEqual(Array.from(cards, c => c.id), list.map((_, i) => String(i + 1)).filter(id => id !== "2"));
  t.diagnostic(`搜索并发峰值 ${peak}`);
});

test("芒果、哔哩哔哩和豆瓣分类榜均按各自响应解析、正确区分平台", async () => {
  const { app, requests } = host({
    http(url) {
      if (url.includes("mgtv.com")) return { data: { data: { hitDocs: [
        { title: "后会友期", year: "2026" }, { title: "坏样本", kind: ["少儿"] }
      ] } } };
      if (url.includes("bilibili.com")) return { data: JSON.stringify({ data: { list: [
        { title: "凡人修仙传" }, { title: "奶龙" }, { title: "坏样本", subTitle: "启蒙" }
      ] } }) };
      return { data: { subject_collection_items: [
        { title: "云初令", vendor_icons: ["/iqiyi.png"] }, { title: "隐瞒之事", vendor_icons: ["/youku.png"] }
      ] } };
    }
  });
  assert.deepEqual(Array.from(await app.hotList("mango", "variety", 2), r => r.title), ["后会友期"]);
  assert.deepEqual(requests[0].params, { channelId: 1, pn: 2, pc: 20 });
  assert.deepEqual(Array.from(await app.hotList("bilibili", "donghua", 1), r => r.title), ["凡人修仙传"]);
  assert.equal(requests[1].params.season_type, 4);
  assert.equal(requests[1].params.order, 3);
  assert.deepEqual(Array.from(await app.hotList("youku", "drama", 1), r => r.title), ["隐瞒之事"]);
  assert.match(requests[2].url, /tv_domestic\/items$/);
});

test("超时、拦截、空榜、无匹配均降级；所有入口拦截少儿片名、标签、Kids 与 Family", async () => {
  const results = [
    ...blocked.map((name, i) => ({ ...show(i + 1), name, genre_ids: [16] })),
    { ...show(80), genre_ids: [16, 10762] }, { ...show(81), genre_ids: ["10751"] },
    { ...show(82), original_name: "熊 出 没" }, { ...show(83), tags: ["幼教"] },
    { ...show(85), genre_ids: [16], vote_count: 2 },
    { ...show(84), name: "仙逆", genre_ids: [16] }
  ];
  for (const http of [() => { throw new Error("timeout"); }, () => ({ status: 403, data: {} }),
    () => ({ data: "<html>captcha</html>" }), () => ({ data: { data: { list: [] } } }),
    () => ({ data: { data: { list: [{ title: "无匹配" }] } } })]) {
    for (const [, , name] of entries) {
      const { app, calls, requests } = host({ http, results });
      const cards = await app[name]({ platform: "bilibili", category: "donghua", genre: "16" });
      assert.equal(requests.length, 1);
      const { params } = calls.find(c => c.path === "discover/tv").options;
      assert.equal(params.with_networks, "1605");
      assert.equal(params.without_genres, "10762,10751");
      assert.equal(params["vote_count.gte"], 15);
      assert.deepEqual(Array.from(cards, c => c.title), ["仙逆"]);
      assert.deepEqual(calls.filter(c => c.path.endsWith("/images")).map(c => c.path), ["tv/84/images"]);
    }
  }
});

if (process.argv.includes("--live")) {
  test("实网：五大平台及国漫年番，核对真实热榜候选（不调用 TMDB）", async t => {
    const errors = [];
    const { app, requests } = host({
      async http(url, { headers, params }) {
        const target = new URL(url);
        target.search = new URLSearchParams(params);
        try {
          const response = await fetch(target, { headers, signal: AbortSignal.timeout(4800), redirect: "error" });
          assert.equal(response.status, 200);
          const data = await response.json();
          assert.ok((data.items || data.subject_collection_items || data.data?.list || data.data?.hitDocs)?.length);
          return { data };
        } catch (error) {
          errors.push(`${target}: ${error.message}`);
          throw error;
        }
      }
    });
    for (const platform of ["tencent", "iqiyi", "youku", "mango", "bilibili", "all"]) {
      const rows = await app.hotList(platform, platform === "all" ? "donghua" : "all", 1);
      const titles = Array.from(rows, row => row.title);
      const name = platform === "all" ? "国漫年番" : platform;
      t.diagnostic(`${name} Top 10：${titles.slice(0, 10).join("、")}；11–15：${titles.slice(10, 15).join("、")}`);
      assert.ok(titles.length >= 15, `${name} 不足 15 部：${errors.join("；")}`);
      assert.deepEqual(titles.filter(title => blocked.some(word => title.includes(word))), []);
      assert.equal(new Set(titles).size, titles.length);
    }
    assert.deepEqual(errors, []);
    t.diagnostic(`${requests.length} 次公开 JSON 请求，低龄少儿命中 0`);
  });
}
