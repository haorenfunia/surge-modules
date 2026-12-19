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
const defaults = { language: "zh-CN", page: 1, sort_by: "popularity.desc", with_networks: networks.all };
const entries = [
  ["platform_highlights", "爱优腾芒哔 · 平台看点", "loadPlatformHighlights", "category"],
  ["guoman_annual", "国漫年番 · 艺术字精选", "loadGuomanAnnual"],
  ["platform_dramas", "五大平台 · 剧集分类", "loadPlatformDramas", "genre"]
];
const animation = { with_genres: "16", with_origin_country: "CN" };
const genres = ["18", "9648", "10765", "35", "10759", "16"];

// 保留每次请求记录，在沙箱外断言，避免图片接口的降级逻辑吞掉测试错误。
function host({ results = [], images = () => ({}), wrapped = false } = {}) {
  const calls = [];
  const context = vm.createContext({
    Widget: { tmdb: {
      async get(path, options) {
        calls.push({ path, options: structuredClone(options) });
        const payload = path === "discover/tv" ? { results } : await images(Number(path.split("/")[1]));
        return wrapped ? { data: payload } : payload;
      }
    } }
  });
  script.runInContext(context);
  return { app: context, calls };
}

test("UTF-8 无 BOM、纯 LF、脚本语法及全局入口", () => {
  assert.deepEqual(Buffer.from(source), bytes);
  assert.doesNotMatch(source, /\r|\0/);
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
    version: "1.0.0", requiredVersion: "0.0.1", author: "haorenfunia",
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
    all: {}, drama: { without_genres: "10764,10767" }, donghua: animation,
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
    art("/cn.webp", "zh-CN", { vote_average: 8, vote_count: 2 }),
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
      { id: 3, genre_ids: [18, 35, 37, 80, 99, 9648, 10751, 10759, 10762, 10763, 10764, 10766, 10767, 10768] }
    ],
    images: () => null
  });
  const cards = await app.loadPlatformHighlights();
  assert.equal(cards.length, 3);
  assert.equal(cards[0].title, "原名");
  assert.equal(cards[1].title, "");
  assert.equal(cards[1].genreTitle, "动画 · 科幻奇幻");
  assert.equal(cards[2].genreTitle, "剧情 · 喜剧 · 西部 · 犯罪 · 纪录片 · 悬疑 · 家庭 · 动作冒险 · 儿童 · 新闻 · 真人秀 · 肥皂剧 · 脱口秀 · 战争政治");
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
