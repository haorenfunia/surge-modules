var WidgetMetadata = {
  id: "haorenfunia.platform-theater-tmdb",
  title: "平台剧场 · 爱优腾芒哔看点（TMDB 艺术字版）",
  version: "1.0.0",
  requiredVersion: "0.0.1",
  description: "五大国产平台剧集、国漫与综艺看点，使用原生 TMDB 身份，自动补齐中文艺术标题 titleLogoPath 与无字高清横图 backdropPath。",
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
const donghua = { with_genres: "16", with_origin_country: "CN" };

async function loadPlatformHighlights(params = {}) {
  const categories = {
    drama: { without_genres: "10764,10767" },
    donghua,
    variety: { with_genres: "10764|10767" },
    doc: { with_genres: "99" }
  };
  return discoverPage(params, categories[params.category] || {});
}

async function loadGuomanAnnual(params = {}) {
  return discoverPage(params, donghua, params.platform === "cn_all");
}

async function loadPlatformDramas(params = {}) {
  const genre = String(params.genre);
  const selected = ["18", "9648", "10765", "35", "10759", "16"].includes(genre);
  return discoverPage(params, selected ? { with_genres: genre } : {});
}

// 兼容宿主直接返回 TMDB 数据和包装为 { data: ... } 的情况。
function listFrom(response, key) {
  if (response && Array.isArray(response[key])) return response[key];
  const data = response && response.data;
  return data && Array.isArray(data[key]) ? data[key] : [];
}

async function discoverPage(options, filters, unrestricted = false) {
  const sort = ["first_air_date.desc", "vote_average.desc"].includes(options.sort_by)
    ? options.sort_by : "popularity.desc";
  const page = Number(options.page);
  const params = {
    language: "zh-CN", page: Number.isInteger(page) && page > 0 ? page : 1,
    sort_by: sort, ...filters
  };
  if (!unrestricted) {
    const network = networks[options.platform];
    params.with_networks = typeof network === "string" ? network : Object.values(networks).join("|");
  }
  if (sort === "vote_average.desc") params["vote_count.gte"] = 20;
  const response = await Widget.tmdb.get("discover/tv", { params });
  const items = listFrom(response, "results").slice(0, 20)
    .filter(item => item && /^[1-9]\d*$/.test(String(item.id)));

  // 每个并发任务只取一条，完成后再取下一条；按原索引回填，避免请求耗时影响排序。
  const cards = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      cards[index] = await makeCard(items[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(items.length, 5) }, worker));
  const withLogo = cards.filter(card => card.titleLogoPath);
  const visible = String(options.only_with_logo) === "true"
    ? withLogo : withLogo.concat(cards.filter(card => !card.titleLogoPath));
  fitDescriptions(visible);
  return visible;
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
