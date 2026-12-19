var WidgetMetadata = {
  id: "haorenfunia.platform-theater-tmdb",
  title: "平台剧场 · 爱优腾芒哔看点（TMDB 艺术字版）",
  version: "1.1.0",
  requiredVersion: "0.0.1",
  description: "豆瓣近期热门与平台频道精选，过滤低龄少儿内容，匹配原生 TMDB 身份、中文艺术标题 titleLogoPath 与无字高清横图 backdropPath。",
  author: "haorenfunia",
  site: "https://github.com/haorenfunia/surge-modules",
  detailCacheDuration: 60,
  modules: [
    {
      id: "platform_highlights",
      title: "爱优腾芒哔 · 平台看点",
      description: "按平台浏览剧集、国漫、综艺和纪录片。",
      functionName: "loadPlatformHighlights",
      requiresWebView: false,
      sectionMode: false,
      cacheDuration: 1800,
      params: [
        {
          name: "platform", title: "平台", type: "enumeration", value: "all",
          enumOptions: [
            { title: "全部五大平台", value: "all" },
            { title: "腾讯视频", value: "tencent" },
            { title: "爱奇艺", value: "iqiyi" },
            { title: "优酷", value: "youku" },
            { title: "芒果TV", value: "mango" },
            { title: "哔哩哔哩", value: "bilibili" }
          ]
        },
        {
          name: "category", title: "看点", type: "enumeration", value: "all",
          enumOptions: [
            { title: "全部看点", value: "all" },
            { title: "热门剧集", value: "drama" },
            { title: "国漫年番", value: "donghua" },
            { title: "热门综艺", value: "variety" },
            { title: "纪录片", value: "doc" }
          ]
        },
        {
          name: "sort_by", title: "排序", type: "enumeration", value: "popularity.desc",
          enumOptions: [
            { title: "综合热度", value: "popularity.desc" },
            { title: "最新开播", value: "first_air_date.desc" },
            { title: "高分精选", value: "vote_average.desc" }
          ]
        },
        {
          name: "only_with_logo", title: "艺术标题", type: "enumeration", value: "false",
          enumOptions: [
            { title: "全部展示（艺术字优先）", value: "false" },
            { title: "仅展示有艺术标题的作品", value: "true" }
          ]
        },
        { name: "page", title: "页码", type: "page", value: "1" }
      ]
    },
    {
      id: "guoman_annual",
      title: "国漫年番 · 艺术字精选",
      description: "浏览中国大陆动画剧集，可选择不限平台。",
      functionName: "loadGuomanAnnual",
      requiresWebView: false,
      sectionMode: false,
      cacheDuration: 1800,
      params: [
        {
          name: "platform", title: "平台", type: "enumeration", value: "all",
          enumOptions: [
            { title: "全部五大平台", value: "all" },
            { title: "腾讯视频", value: "tencent" },
            { title: "爱奇艺", value: "iqiyi" },
            { title: "优酷", value: "youku" },
            { title: "芒果TV", value: "mango" },
            { title: "哔哩哔哩", value: "bilibili" },
            { title: "不限平台", value: "cn_all" }
          ]
        },
        {
          name: "sort_by", title: "排序", type: "enumeration", value: "popularity.desc",
          enumOptions: [
            { title: "综合热度", value: "popularity.desc" },
            { title: "最新开播", value: "first_air_date.desc" },
            { title: "高分精选", value: "vote_average.desc" }
          ]
        },
        {
          name: "only_with_logo", title: "艺术标题", type: "enumeration", value: "false",
          enumOptions: [
            { title: "全部展示（艺术字优先）", value: "false" },
            { title: "仅展示有艺术标题的作品", value: "true" }
          ]
        },
        { name: "page", title: "页码", type: "page", value: "1" }
      ]
    },
    {
      id: "platform_dramas",
      title: "五大平台 · 剧集分类",
      description: "按题材筛选五大平台的剧集。",
      functionName: "loadPlatformDramas",
      requiresWebView: false,
      sectionMode: false,
      cacheDuration: 1800,
      params: [
        {
          name: "platform", title: "平台", type: "enumeration", value: "all",
          enumOptions: [
            { title: "全部五大平台", value: "all" },
            { title: "腾讯视频", value: "tencent" },
            { title: "爱奇艺", value: "iqiyi" },
            { title: "优酷", value: "youku" },
            { title: "芒果TV", value: "mango" },
            { title: "哔哩哔哩", value: "bilibili" }
          ]
        },
        {
          name: "genre", title: "题材", type: "enumeration", value: "all",
          enumOptions: [
            { title: "全部", value: "all" },
            { title: "剧情", value: "18" },
            { title: "悬疑", value: "9648" },
            { title: "科幻奇幻", value: "10765" },
            { title: "喜剧", value: "35" },
            { title: "动作冒险", value: "10759" },
            { title: "动画", value: "16" }
          ]
        },
        {
          name: "sort_by", title: "排序", type: "enumeration", value: "popularity.desc",
          enumOptions: [
            { title: "综合热度", value: "popularity.desc" },
            { title: "最新开播", value: "first_air_date.desc" },
            { title: "高分精选", value: "vote_average.desc" }
          ]
        },
        {
          name: "only_with_logo", title: "艺术标题", type: "enumeration", value: "false",
          enumOptions: [
            { title: "全部展示（艺术字优先）", value: "false" },
            { title: "仅展示有艺术标题的作品", value: "true" }
          ]
        },
        { name: "page", title: "页码", type: "page", value: "1" }
      ]
    }
  ]
};

const networks = {
  tencent: "2007", iqiyi: "1330", youku: "1419", mango: "1631", bilibili: "1605"
};
const tvGenres = {
  16: "动画", 18: "剧情", 35: "喜剧", 37: "西部", 80: "犯罪", 99: "纪录片",
  9648: "悬疑", 10759: "动作冒险", 10762: "儿童", 10763: "新闻", 10764: "真人秀",
  10765: "科幻奇幻", 10766: "肥皂剧", 10767: "脱口秀", 10768: "战争政治", 10751: "家庭"
};
const excluded = "10762,10751";
const categories = {
  drama: { without_genres: excluded + ",10764,10767,16,99" },
  donghua: { with_genres: "16", with_origin_country: "CN" },
  variety: { with_genres: "10764|10767" },
  doc: { with_genres: "99" }
};

async function loadPlatformHighlights(params = {}) {
  const category = Object.keys(categories).includes(params.category) ? params.category : "all";
  return loadPage(params, category, categories[category] || {});
}

async function loadGuomanAnnual(params = {}) {
  return loadPage(params, "donghua", categories.donghua, params.platform === "cn_all");
}

async function loadPlatformDramas(params = {}) {
  const genre = String(params.genre);
  const selected = ["18", "9648", "10765", "35", "10759", "16"].includes(genre);
  return loadPage(params, genre === "16" ? "donghua" : "drama", selected ? { with_genres: genre } : {});
}

const kidsPatterns = [
  /少[儿兒]|[儿兒]童|幼[儿兒]|幼教|学前|儿歌|早教|益智|亲子|启蒙|低幼|preschool|\bkids\b/i,
  /猪猪侠|豬豬俠|开心宝贝|開心寶貝|开心超人|熊出[没沒]|喜羊羊|灰太狼|小猪佩奇|佩佩猪|汪汪队|超级飞侠|宝宝巴士/,
  /小马宝莉|小公主苏菲亚|海底小纵队|小猪唏哩呼噜|大头儿子|小头爸爸|小熊维尼|葫芦兄弟|黑猫警长|巴啦啦|叶罗丽/,
  /小鲤鱼历险记|虹猫蓝兔|海尔兄弟|果宝特攻|开心锤锤|奶龙|小品一家人|迷你特工队|龙战士星源|炫卡斗士|超迷你战士/,
  /汤姆猫|赛尔号|米奇妙妙屋|巧虎|朵拉历险记|蓝猫淘气|大耳朵图图|小鸡不好惹|百变校巴|萌鸡小队|小花仙|奥飞Q宠/,
  /peppapig|pawpatrol|ggbond|booniebears|babybus|superwings|pleasantgoat/i
];

function forKids(item) {
  if (Array.isArray(item.genre_ids) && item.genre_ids.some(id => [10762, 10751].includes(Number(id)))) return true;
  const labels = [item.name, item.original_name, item.title, item.card_subtitle, item.subTitle,
    item.tags, item.categories, item.kind, item.genres, item.labels, item.genreTitle, item.tag];
  const text = JSON.stringify(labels).replace(/[\s·._-]/g, "");
  return kidsPatterns.some(pattern => pattern.test(text));
}

function cleanTitle(title) {
  return String(title || "").trim()
    .replace(/[\s（(【]*(?:更新至|更新到).+$/, "")
    .replace(/(?:[\s（(【·-]*(?:第[一二三四五六七八九十百零两\d]+[季部]|年番\d*|特别篇\d*|[48]K(?:超高清)?|纯享版|高清版|完整版)[）)】]*)+$/i, "")
    .trim();
}

function keyOf(title) {
  return cleanTitle(title).toLowerCase().replace(/[\s·:：，,。！!？?、-]/g, "");
}

// 公共榜单只提供检索线索，永远不把站外 ID 当作 TMDB ID。
async function feed(url, params, referer) {
  let timer;
  try {
    const headers = {
      "User-Agent": "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36",
      Referer: referer
    };
    const request = Widget.http.get(url, { headers, params, timeout: 5000 });
    const response = typeof setTimeout === "function" ? await Promise.race([
      request, new Promise(resolve => { timer = setTimeout(resolve, 5000); })
    ]) : await request;
    if (!response || (response.status && Number(response.status) !== 200)) return {};
    const json = typeof response.data === "string" ? JSON.parse(response.data) : response.data;
    return json || {};
  } catch {
    return {};
  } finally {
    if (timer && typeof clearTimeout === "function") clearTimeout(timer);
  }
}

const douban = "https://m.douban.com/rexxar/api/v2/";

function candidate(row, category) {
  if (!row || forKids(row)) return null;
  const title = cleanTitle(row.title || row.name);
  if (!title) return null;
  return { title, category, year: String(row.year || row.period || "").slice(0, 4) };
}

function availableOn(row, platform) {
  return Array.isArray(row.vendor_icons) && row.vendor_icons.some(icon =>
    Object.keys(networks).some(name => (platform === "all" || name === platform)
      && String(icon).split("?")[0].endsWith("/" + name + ".png")));
}

async function collection(category, platform) {
  const slug = { drama: "tv_domestic", variety: "tv_variety_show", doc: "tv_documentary" }[category];
  const json = await feed(douban + "subject_collection/" + slug + "/items",
    { start: 0, count: 50 }, "https://m.douban.com/");
  return listFrom(json, "subject_collection_items")
    .filter(row => row && availableOn(row, platform))
    .map(row => candidate(row, category)).filter(Boolean);
}

// 近期热度榜按季出条目，部分新季没有播放图标。按同名剧聚合各季的真实平台与热度信号。
async function annual(platform) {
  const groups = await Promise.all(["奇幻", "科幻", "冒险"].map(tag =>
    feed(douban + "tv/recommend", {
      tags: "中国大陆,动画," + tag + ",2020年代", sort: "U", start: 0, count: tag === "科幻" ? 18 : 50
    }, "https://m.douban.com/")));
  const shows = new Map();
  for (const json of groups) {
    for (const row of listFrom(json, "items")) {
      const entry = candidate(row, "donghua");
      if (!entry || row.type !== "tv" || !/中国大陆.*动画/.test(row.card_subtitle)) continue;
      const key = keyOf(entry.title);
      if (!shows.has(key)) shows.set(key, { entry, seasons: new Set(), annual: false, available: false });
      const show = shows.get(key);
      show.seasons.add(row.id || row.title);
      if (/年番/.test(row.title)) show.annual = true;
      if (availableOn(row, platform)) show.available = true;
      if (entry.year && (!show.entry.year || entry.year < show.entry.year)) show.entry.year = entry.year;
    }
  }
  return Array.from(shows.values()).filter(s => s.available || platform === "cn_all")
    .sort((a, b) => b.annual - a.annual || b.seasons.size - a.seasons.size).map(s => s.entry);
}

async function channel(platform, category, page) {
  let rows;
  if (platform === "bilibili") {
    const season_type = { drama: 5, variety: 7, donghua: 4, doc: 3 }[category];
    const json = await feed("https://api.bilibili.com/pgc/season/index/result",
      { season_type, type: 1, order: category === "donghua" ? 3 : 2, page, pagesize: 20 },
      "https://www.bilibili.com/");
    rows = listFrom(json, "list");
  } else if (category === "donghua") {
    return annual(platform);
  } else if (platform === "iqiyi") {
    const channel_id = { drama: 2, variety: 6, doc: 3 }[category];
    const json = await feed("https://pcw-api.iqiyi.com/search/recommend/list",
      { channel_id, data_type: 1, mode: 11, page_id: page, ret_num: 20 }, "https://www.iqiyi.com/");
    rows = listFrom(json, "list");
  } else if (platform === "mango") {
    const channelId = { drama: 2, variety: 1, doc: 51 }[category];
    const json = await feed("https://pianku.api.mgtv.com/rider/list/pcweb/v3",
      { channelId, pn: page, pc: 20 }, "https://www.mgtv.com/");
    rows = listFrom(json, "hitDocs");
  } else {
    return collection(category, platform);
  }
  return rows.slice(0, 20).map(row => candidate(row, category)).filter(Boolean);
}

// 兼容宿主直接返回 TMDB 数据和包装为 { data: ... } 的情况。
function listFrom(response, key) {
  if (response && Array.isArray(response[key])) return response[key];
  const data = response && response.data;
  return data && Array.isArray(data[key]) ? data[key] : [];
}

// 交错各榜并去重，再对合并后的榜单分页；单平台官方频道直接使用站点页码。
async function hotList(platform, category, page) {
  const direct = ["bilibili", "iqiyi", "mango"].includes(platform);
  if (direct && category !== "all" && (category !== "donghua" || platform === "bilibili")) {
    return channel(platform, category, page);
  }
  if (page > 10) return [];
  const feeds = [];
  if (category === "donghua") {
    feeds.push(annual(platform));
  } else if (platform === "all") {
    const section = category === "all" ? "drama" : category;
    feeds.push(collection(section, "all"));
    for (const name of ["iqiyi", "mango", "bilibili"]) feeds.push(channel(name, section, 1));
    if (category === "all") feeds.push(collection("variety", "all"), annual("all"));
  } else if (category === "all") {
    for (const section of ["drama", "variety", "doc"]) feeds.push(channel(platform, section, 1));
    if (!direct || platform === "bilibili") feeds.push(channel(platform, "donghua", 1));
  } else {
    feeds.push(channel(platform, category, 1));
  }
  const lists = await Promise.all(feeds);
  const seen = new Set();
  const merged = [];
  for (let i = 0; i < Math.max(...lists.map(list => list.length)); i++) {
    for (const list of lists) {
      const item = list[i];
      if (!item) continue;
      const key = keyOf(item.title);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
  }
  return merged.slice((page - 1) * 20, page * 20);
}

function eligible(item) {
  return item && /^[1-9]\d*$/.test(String(item.id)) && !forKids(item);
}

async function matchTv(entry, genre) {
  const params = { language: "zh-CN", query: entry.title, without_genres: excluded, "vote_count.gte": 15 };
  if (/^\d{4}$/.test(entry.year)) params.first_air_date_year = Number(entry.year);
  for (;;) {
    try {
      const json = await Widget.tmdb.get("search/tv", { params: { ...params } });
      const matches = listFrom(json, "results").filter(item => {
        if (!eligible(item) || ![item.name, item.original_name].some(name => keyOf(name) === keyOf(entry.title))) return false;
        const ids = Array.isArray(item.genre_ids) ? item.genre_ids.map(Number) : [];
        if (genre && !ids.includes(Number(genre))) return false;
        if (entry.category === "donghua") {
          return ids.includes(16) && (!item.origin_country?.length || item.origin_country.includes("CN"));
        }
        if (ids.includes(16)) return false;
        if (entry.category === "drama") return !ids.some(id => [99, 10764, 10767].includes(id));
        if (entry.category === "doc") return !ids.length || ids.includes(99);
        return !ids.length || ids.some(id => [10764, 10767].includes(id));
      });
      if (matches.length) {
        return matches.find(item => item.origin_country?.includes("CN")) || matches[0];
      }
    } catch {
      // 单条检索失败不影响同页其他作品。
    }
    if (!params.first_air_date_year) return null;
    delete params.first_air_date_year;
  }
}

async function discover(params) {
  try {
    const response = await Widget.tmdb.get("discover/tv", { params });
    return listFrom(response, "results").filter(item => eligible(item)
      && (item.vote_count == null || item.vote_count >= params["vote_count.gte"]));
  } catch {
    return [];
  }
}

async function loadPage(options, category, filters, unrestricted = false) {
  const sort = ["first_air_date.desc", "vote_average.desc"].includes(options.sort_by)
    ? options.sort_by : "popularity.desc";
  const page = Number(options.page);
  const params = {
    language: "zh-CN", page: Number.isInteger(page) && page > 0 ? page : 1,
    sort_by: sort, without_genres: excluded, "vote_count.gte": 15, ...filters
  };
  if (!unrestricted) {
    const network = networks[options.platform];
    params.with_networks = typeof network === "string" ? network : Object.values(networks).join("|");
  }
  if (sort === "vote_average.desc") params["vote_count.gte"] = 20;
  const platform = unrestricted ? "cn_all" : typeof networks[options.platform] === "string" ? options.platform : "all";
  let items = [];
  // 首播、高分排序交给 TMDB 全库，避免只在一页热榜内重排。
  if (sort === "popularity.desc" && Widget.http && Widget.http.get) {
    try {
      const hot = await hotList(platform, category, params.page);
      const genre = filters.with_genres && /^\d+$/.test(filters.with_genres) ? filters.with_genres : "";
      items = (await mapFive(hot, row => matchTv(row, genre))).filter(Boolean);
    } catch {
      // 外站异常时继续走原生发现页。
    }
  }
  if (!items.length) items = await discover(params);
  const unique = new Map();
  for (const item of items) if (!unique.has(String(item.id))) unique.set(String(item.id), item);
  const cards = await mapFive(Array.from(unique.values()).slice(0, 20), makeCard);
  const withLogo = cards.filter(card => card.titleLogoPath);
  const visible = String(options.only_with_logo) === "true"
    ? withLogo : withLogo.concat(cards.filter(card => !card.titleLogoPath));
  fitDescriptions(visible);
  return visible;
}

async function mapFive(items, fn) {
  // 每个并发任务只取一条，完成后再取下一条；按原索引回填，避免请求耗时影响排序。
  const cards = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      cards[index] = await fn(items[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(items.length, 5) }, worker));
  return cards;
}

// 保留正常简介。仅在整页过大时按 Unicode 码点缩短长简介，为宿主封装预留空间。
function fitDescriptions(cards) {
  const budget = 56 * 1024;
  for (let limit = 1024; limit >= 1; limit /= 2) {
    const json = JSON.stringify(cards);
    if (json.length * 3 <= budget) return;
    let bytes = 0;
    for (const char of json) {
      const cp = char.codePointAt(0);
      bytes += cp < 128 ? 1 : cp < 2048 ? 2 : cp < 65536 ? 3 : 4;
      if (bytes > budget) break;
    }
    if (bytes <= budget) return;
    for (const card of cards) {
      if (card.description.length > limit) {
        card.description = Array.from(card.description).slice(0, limit).join("");
      }
    }
  }
}

function logoLanguage(code) {
  if (code === "zh" || code === "zh-CN") return 0;
  if (code === "zh-TW" || code === "zh-HK") return 1;
  if (code === "en") return 2;
  return code === null ? 3 : 4;
}

function ratio(image) {
  return image.aspect_ratio || (image.height > 0 ? image.width / image.height : 0);
}

function hasPath(image) {
  return image && typeof image.file_path === "string" && image.file_path.length > 1;
}

function byVotes(a, b) {
  return (b.vote_average || 0) - (a.vote_average || 0)
    || (b.vote_count || 0) - (a.vote_count || 0);
}

function bestLogo(images) {
  const bitmap = /\.(png|webp)$/i;
  const logos = listFrom(images, "logos").filter(hasPath);
  logos.sort((a, b) => bitmap.test(b.file_path) - bitmap.test(a.file_path)
    || logoLanguage(a.iso_639_1) - logoLanguage(b.iso_639_1)
    || /\.png$/i.test(b.file_path) - /\.png$/i.test(a.file_path)
    || (ratio(b) >= 1.2) - (ratio(a) >= 1.2)
    || byVotes(a, b));
  return logos.length ? logos[0].file_path : "";
}

function bestBackdrop(images) {
  const backdrops = listFrom(images, "backdrops")
    .filter(image => hasPath(image) && image.iso_639_1 === null && ratio(image) >= 1.5);
  backdrops.sort((a, b) => (b.width >= 1280) - (a.width >= 1280)
    || byVotes(a, b) || (b.width || 0) - (a.width || 0));
  return backdrops.length ? backdrops[0].file_path : "";
}

async function makeCard(item) {
  let images;
  try {
    images = await Widget.tmdb.get("tv/" + item.id + "/images", {
      params: { include_image_language: "zh,zh-CN,zh-HK,zh-TW,en,null" }
    });
  } catch {
    // 单条图片请求失败时沿用发现页提供的封面和横图。
  }
  const genres = Array.isArray(item.genre_ids) ? item.genre_ids : [];
  return {
    id: String(item.id),
    type: "tmdb",
    mediaType: "tv",
    title: item.name || item.original_name || "",
    description: item.overview || "",
    releaseDate: item.first_air_date || "",
    rating: typeof item.vote_average === "number" && item.vote_average > 0
      ? Number(item.vote_average.toFixed(1)) : undefined,
    genreTitle: genres.map(id => tvGenres[id]).filter(Boolean).join(" · "),
    posterPath: item.poster_path || "",
    backdropPath: bestBackdrop(images) || item.backdrop_path || "",
    titleLogoPath: bestLogo(images)
  };
}
