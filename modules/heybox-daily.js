/**
 * 小黑盒自动签到与每日分享任务（Surge 单文件零依赖版）
 *
 * 许可证：MIT License
 *
 * 上游致谢与来源说明：
 * - 协议、每日任务编排、数据上报加密与原生签名算法（APP 1.3.398 / build 1142 / shader 14）
 *   参考自 Cansiny0320/heybox-daily（MIT License）：
 *   https://github.com/Cansiny0320/heybox-daily
 * - Web 端 hkey 签名算法改写自 XiaHouSheng/heybox-core（MIT License）：
 *   https://github.com/XiaHouSheng/heybox-core
 *
 * 运行环境：Surge iOS / macOS JavaScriptCore（纯 ES2020，零外部依赖）。
 * 支持双模式：
 * 1. http-request 模式：拦截 api.xiaoheihe.cn 请求，自动提取并持久化登录凭据（防重复弹窗、零明文泄露）。
 * 2. cron / 手动模式：执行每日签到 + 3 项每日分享任务（分享帖子 / 分享游戏 / 分享游戏评价），并推送结果通知。
 */

(function () {
  'use strict';

  const STORE_KEY = 'heybox_daily_session';
  const DEFAULT_DEVICE = { model: 'PKJ110', osVersion: '17' };
  const DEFAULT_APP = { version: '1.3.398', build: '1142', shaderVersion: '14' };
  const SHARE_IDS = ['1', '19', '31'];
  const SHARE_NAMES = { '1': '分享帖子', '19': '分享游戏', '31': '分享游戏评价' };
  const POLL_DELAYS = [2000, 3000, 5000, 10000];
  const VERIFY_RETRY_DELAYS = [2000, 3000, 5000];
  const HTTP_TIMEOUT_SEC = 20;

  // ============================================================================
  // 1. 纯 JS 基础编码与工具函数（UTF-8 / Hex / Base64 / Form / Query / Cookie / UUID）
  // ============================================================================

  function utf8Encode(str) {
    const out = [];
    for (let i = 0; i < str.length; i++) {
      let code = str.charCodeAt(i);
      if (code >= 0xd800 && code <= 0xdbff) {
        if (i + 1 < str.length) {
          const next = str.charCodeAt(i + 1);
          if (next >= 0xdc00 && next <= 0xdfff) {
            code = ((code - 0xd800) << 10) + (next - 0xdc00) + 0x10000;
            i++;
          } else {
            code = 0xfffd;
          }
        } else {
          code = 0xfffd;
        }
      } else if (code >= 0xdc00 && code <= 0xdfff) {
        code = 0xfffd;
      }

      if (code < 0x80) {
        out.push(code);
      } else if (code < 0x800) {
        out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
      } else if (code < 0x10000) {
        out.push(
          0xe0 | (code >> 12),
          0x80 | ((code >> 6) & 0x3f),
          0x80 | (code & 0x3f)
        );
      } else {
        out.push(
          0xf0 | (code >> 18),
          0x80 | ((code >> 12) & 0x3f),
          0x80 | ((code >> 6) & 0x3f),
          0x80 | (code & 0x3f)
        );
      }
    }
    return new Uint8Array(out);
  }

  function concatBytes(arrays) {
    let total = 0;
    for (let i = 0; i < arrays.length; i++) total += arrays[i].length;
    const out = new Uint8Array(total);
    let offset = 0;
    for (let i = 0; i < arrays.length; i++) {
      out.set(arrays[i], offset);
      offset += arrays[i].length;
    }
    return out;
  }

  const HEX_LOWER = '0123456789abcdef';

  function bytesToHex(bytes) {
    let out = '';
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      out += HEX_LOWER[(b >>> 4) & 0x0f] + HEX_LOWER[b & 0x0f];
    }
    return out;
  }

  const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

  function base64Encode(bytes) {
    let out = '';
    const len = bytes.length;
    let i = 0;
    for (; i + 2 < len; i += 3) {
      const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
      out +=
        BASE64_CHARS[(n >>> 18) & 63] +
        BASE64_CHARS[(n >>> 12) & 63] +
        BASE64_CHARS[(n >>> 6) & 63] +
        BASE64_CHARS[n & 63];
    }
    const rem = len - i;
    if (rem === 1) {
      const n = bytes[i] << 16;
      out += BASE64_CHARS[(n >>> 18) & 63] + BASE64_CHARS[(n >>> 12) & 63] + '==';
    } else if (rem === 2) {
      const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
      out +=
        BASE64_CHARS[(n >>> 18) & 63] +
        BASE64_CHARS[(n >>> 12) & 63] +
        BASE64_CHARS[(n >>> 6) & 63] +
        '=';
    }
    return out;
  }

  function androidBase64(bytes) {
    const b64 = base64Encode(bytes);
    if (!b64) return '\n';
    const lines = [];
    for (let i = 0; i < b64.length; i += 76) {
      lines.push(b64.slice(i, i + 76));
    }
    return lines.join('\n') + '\n';
  }

  function randomBytes(length) {
    const out = new Uint8Array(length);
    for (let i = 0; i < length; i++) {
      out[i] = Math.floor(Math.random() * 256) & 0xff;
    }
    return out;
  }

  function randomNonZeroBytes(length) {
    const out = new Uint8Array(length);
    for (let i = 0; i < length; i++) {
      out[i] = (Math.floor(Math.random() * 255) + 1) & 0xff;
    }
    return out;
  }

  function randomInt(max) {
    return Math.floor(Math.random() * max);
  }

  function randomUUID() {
    const b = randomBytes(16);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = bytesToHex(b);
    return (
      h.slice(0, 8) + '-' +
      h.slice(8, 12) + '-' +
      h.slice(12, 16) + '-' +
      h.slice(16, 20) + '-' +
      h.slice(20, 32)
    );
  }

  // 与 WHATWG application/x-www-form-urlencoded 序列化保持逐字节一致
  function formUrlEncodeComponent(str) {
    const bytes = utf8Encode(String(str));
    let out = '';
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      if (
        (b >= 0x30 && b <= 0x39) ||
        (b >= 0x41 && b <= 0x5a) ||
        (b >= 0x61 && b <= 0x7a) ||
        b === 0x2a || b === 0x2d || b === 0x2e || b === 0x5f
      ) {
        out += String.fromCharCode(b);
      } else if (b === 0x20) {
        out += '+';
      } else {
        out += '%' + HEX_LOWER[(b >>> 4) & 0x0f].toUpperCase() + HEX_LOWER[b & 0x0f].toUpperCase();
      }
    }
    return out;
  }

  function encodeForm(params) {
    const keys = Object.keys(params);
    const parts = [];
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const v = params[k];
      if (v === undefined || v === null) continue;
      parts.push(formUrlEncodeComponent(k) + '=' + formUrlEncodeComponent(v));
    }
    return parts.join('&');
  }

  function safeDecodeQueryComponent(str) {
    const replaced = str.replace(/\+/g, ' ');
    try {
      return decodeURIComponent(replaced);
    } catch (_) {
      return replaced;
    }
  }

  function parseQueryParams(url) {
    const result = {};
    if (typeof url !== 'string' || !url) return result;
    const hashIdx = url.indexOf('#');
    const withoutHash = hashIdx >= 0 ? url.slice(0, hashIdx) : url;
    const qIdx = withoutHash.indexOf('?');
    if (qIdx < 0) return result;
    const queryStr = withoutHash.slice(qIdx + 1);
    if (!queryStr) return result;
    const pairs = queryStr.split('&');
    for (let i = 0; i < pairs.length; i++) {
      const pair = pairs[i];
      if (!pair) continue;
      const eqIdx = pair.indexOf('=');
      let key;
      let val;
      if (eqIdx < 0) {
        key = safeDecodeQueryComponent(pair);
        val = '';
      } else {
        key = safeDecodeQueryComponent(pair.slice(0, eqIdx));
        val = safeDecodeQueryComponent(pair.slice(eqIdx + 1));
      }
      if (key && (!(key in result) || !result[key])) {
        result[key] = val;
      }
    }
    return result;
  }

  function getHeaderCaseInsensitive(headers, targetName) {
    if (!headers || typeof headers !== 'object') return '';
    const lower = targetName.toLowerCase();
    const keys = Object.keys(headers);
    for (let i = 0; i < keys.length; i++) {
      if (keys[i].toLowerCase() === lower) {
        const val = headers[keys[i]];
        return typeof val === 'string' ? val : (val === undefined || val === null ? '' : String(val));
      }
    }
    return '';
  }

  function parseCookieHeader(cookieHeader) {
    const map = {};
    if (typeof cookieHeader !== 'string' || !cookieHeader) return map;
    const parts = cookieHeader.split(';');
    for (let i = 0; i < parts.length; i++) {
      const seg = parts[i].trim();
      if (!seg) continue;
      const eqIdx = seg.indexOf('=');
      if (eqIdx <= 0) continue;
      const name = seg.slice(0, eqIdx).trim();
      let val = seg.slice(eqIdx + 1).trim();
      if (val.length >= 2 && val[0] === '"' && val[val.length - 1] === '"') {
        val = val.slice(1, -1).trim();
      }
      if (/%[0-9A-Fa-f]{2}/.test(val)) {
        try {
          val = decodeURIComponent(val);
        } catch (_) {
          // 保留原始值
        }
      }
      if (name && (!(name in map) || !map[name])) {
        map[name] = val;
      }
    }
    return map;
  }

  function isValidCredentialValue(val) {
    if (typeof val !== 'string') return false;
    const trimmed = val.trim();
    if (!trimmed) return false;
    return !/[\r\n;\u0000-\u001f\u007f]/.test(trimmed);
  }

  // ============================================================================
  // 2. 纯 JS MD5（RFC 1321）
  // ============================================================================

  const MD5_S = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];

  const MD5_K = [
    0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee,
    0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
    0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be,
    0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
    0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa,
    0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
    0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed,
    0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
    0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c,
    0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
    0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05,
    0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
    0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039,
    0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
    0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1,
    0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391,
  ];

  function md5Bytes(inputBytes) {
    const msgLen = inputBytes.length;
    const totalLen = Math.ceil((msgLen + 9) / 64) * 64;
    const padded = new Uint8Array(totalLen);
    padded.set(inputBytes);
    padded[msgLen] = 0x80;
    const bitLenLo = (msgLen * 8) >>> 0;
    const bitLenHi = Math.floor((msgLen * 8) / 0x100000000) >>> 0;
    const view = new DataView(padded.buffer);
    view.setUint32(totalLen - 8, bitLenLo, true);
    view.setUint32(totalLen - 4, bitLenHi, true);

    let a0 = 0x67452301;
    let b0 = 0xefcdab89;
    let c0 = 0x98badcfe;
    let d0 = 0x10325476;

    const M = new Uint32Array(16);
    for (let offset = 0; offset < totalLen; offset += 64) {
      for (let i = 0; i < 16; i++) {
        M[i] = view.getUint32(offset + i * 4, true);
      }
      let A = a0;
      let B = b0;
      let C = c0;
      let D = d0;

      for (let i = 0; i < 64; i++) {
        let F;
        let g;
        if (i < 16) {
          F = (B & C) | (~B & D);
          g = i;
        } else if (i < 32) {
          F = (D & B) | (~D & C);
          g = (5 * i + 1) & 15;
        } else if (i < 48) {
          F = B ^ C ^ D;
          g = (3 * i + 5) & 15;
        } else {
          F = C ^ (B | ~D);
          g = (7 * i) & 15;
        }
        const sum = (A + F + MD5_K[i] + M[g]) >>> 0;
        const rot = MD5_S[i];
        const rotated = ((sum << rot) | (sum >>> (32 - rot))) >>> 0;
        A = D;
        D = C;
        C = B;
        B = (B + rotated) >>> 0;
      }

      a0 = (a0 + A) >>> 0;
      b0 = (b0 + B) >>> 0;
      c0 = (c0 + C) >>> 0;
      d0 = (d0 + D) >>> 0;
    }

    const out = new Uint8Array(16);
    const outView = new DataView(out.buffer);
    outView.setUint32(0, a0, true);
    outView.setUint32(4, b0, true);
    outView.setUint32(8, c0, true);
    outView.setUint32(12, d0, true);
    return out;
  }

  function md5Hex(str) {
    return bytesToHex(md5Bytes(utf8Encode(str)));
  }

  // ============================================================================
  // 3. 纯 JS 标准 SHA-512 / HMAC-SHA512 与 APP 1.3.398 魔改 SHA-512 / HMAC-SHA512
  // ============================================================================

  const U64_MASK = (1n << 64n) - 1n;

  const SHA512_IV = [
    0x6a09e667f3bcc908n, 0xbb67ae8584caa73bn, 0x3c6ef372fe94f82bn, 0xa54ff53a5f1d36f1n,
    0x510e527fade682d1n, 0x9b05688c2b3e6c1fn, 0x1f83d9abfb41bd6bn, 0x5be0cd19137e2179n,
  ];

  const STD_SHA512_K = [
    0x428a2f98d728ae22n, 0x7137449123ef65cdn, 0xb5c0fbcfec4d3b2fn, 0xe9b5dba58189dbbcn,
    0x3956c25bf348b538n, 0x59f111f1b605d019n, 0x923f82a4af194f9bn, 0xab1c5ed5da6d8118n,
    0xd807aa98a3030242n, 0x12835b0145706fben, 0x243185be4ee4b28cn, 0x550c7dc3d5ffb4e2n,
    0x72be5d74f27b896fn, 0x80deb1fe3b1696b1n, 0x9bdc06a725c71235n, 0xc19bf174cf692694n,
    0xe49b69c19ef14ad2n, 0xefbe4786384f25e3n, 0x0fc19dc68b8cd5b5n, 0x240ca1cc77ac9c65n,
    0x2de92c6f592b0275n, 0x4a7484aa6ea6e483n, 0x5cb0a9dcbd41fbd4n, 0x76f988da831153b5n,
    0x983e5152ee66dfabn, 0xa831c66d2db43210n, 0xb00327c898fb213fn, 0xbf597fc7beef0ee4n,
    0xc6e00bf33da88fc2n, 0xd5a79147930aa725n, 0x06ca6351e003826fn, 0x142929670a0e6e70n,
    0x27b70a8546d22ffcn, 0x2e1b21385c26c926n, 0x4d2c6dfc5ac42aedn, 0x53380d139d95b3dfn,
    0x650a73548baf63den, 0x766a0abb3c77b2a8n, 0x81c2c92e47edaee6n, 0x92722c851482353bn,
    0xa2bfe8a14cf10364n, 0xa81a664bbc423001n, 0xc24b8b70d0f89791n, 0xc76c51a30654be30n,
    0xd192e819d6ef5218n, 0xd69906245565a910n, 0xf40e35855771202an, 0x106aa07032bbd1b8n,
    0x19a4c116b8d2d0c8n, 0x1e376c085141ab53n, 0x2748774cdf8eeb99n, 0x34b0bcb5e19b48a8n,
    0x391c0cb3c5c95a63n, 0x4ed8aa4ae3418acbn, 0x5b9cca4f7763e373n, 0x682e6ff3d6b2b8a3n,
    0x748f82ee5defb2fcn, 0x78a5636f43172f60n, 0x84c87814a1f0ab72n, 0x8cc702081a6439ecn,
    0x90befffa23631e28n, 0xa4506cebde82bde9n, 0xbef9a3f7b2c67915n, 0xc67178f2e372532bn,
    0xca273eceea26619cn, 0xd186b8c721c0c207n, 0xeada7dd6cde0eb1en, 0xf57d4f7fee6ed178n,
    0x06f067aa72176fban, 0x0a637dc5a2c898a6n, 0x113f9804bef90daen, 0x1b710b35131c471bn,
    0x28db77f523047d84n, 0x32caab7b40c72493n, 0x3c9ebe0a15c9bebcn, 0x431d67c49c100d4cn,
    0x4cc5d4becb3e42b6n, 0x597f299cfc657e2an, 0x5fcb6fab3ad6faecn, 0x6c44198c4a475817n,
  ];

  // APP 1.3.398 / shader 14 魔改 SHA-512 轮常量（第 60-79 轮与标准不同）
  const CUSTOM_SHA512_K = [
    0x428a2f98d728ae22n, 0x7137449123ef65cdn, 0xb5c0fbcfec4d3b2fn, 0xe9b5dba58189dbbcn,
    0x3956c25bf348b538n, 0x59f111f1b605d019n, 0x923f82a4af194f9bn, 0xab1c5ed5da6d8118n,
    0xd807aa98a3030242n, 0x12835b0145706fben, 0x243185be4ee4b28cn, 0x550c7dc3d5ffb4e2n,
    0x72be5d74f27b896fn, 0x80deb1fe3b1696b1n, 0x9bdc06a725c71235n, 0xc19bf174cf692694n,
    0xe49b69c19ef14ad2n, 0xefbe4786384f25e3n, 0x0fc19dc68b8cd5b5n, 0x240ca1cc77ac9c65n,
    0x2de92c6f592b0275n, 0x4a7484aa6ea6e483n, 0x5cb0a9dcbd41fbd4n, 0x76f988da831153b5n,
    0x983e5152ee66dfabn, 0xa831c66d2db43210n, 0xb00327c898fb213fn, 0xbf597fc7beef0ee4n,
    0xc6e00bf33da88fc2n, 0xd5a79147930aa725n, 0x06ca6351e003826fn, 0x142929670a0e6e70n,
    0x27b70a8546d22ffcn, 0x2e1b21385c26c926n, 0x4d2c6dfc5ac42aedn, 0x53380d139d95b3dfn,
    0x650a73548baf63den, 0x766a0abb3c77b2a8n, 0x81c2c92e47edaee6n, 0x92722c851482353bn,
    0xa2bfe8a14cf10364n, 0xa81a664bbc423001n, 0xc24b8b70d0f89791n, 0xc76c51a30654be30n,
    0xd192e819d6ef5218n, 0xd69906245565a910n, 0xf40e35855771202an, 0x106aa07032bbd1b8n,
    0x19a4c116b8d2d0c8n, 0x1e376c085141ab53n, 0x2748774cdf8eeb99n, 0x34b0bcb5e19b48a8n,
    0x391c0cb3c5c95a63n, 0x4ed8aa4ae3418acbn, 0x5b9cca4f7763e373n, 0x682e6ff3d6b2b8a3n,
    0x748f82ee5defb2fcn, 0x78a5636f43172f60n, 0x84c87814a1f0ab72n, 0x8cc702081a6439ecn,
    0x7ba0ea2d98160007n, 0x7eabf2d0c21f964an, 0x8dbe8d038b409545n, 0x90bb1721582e8285n,
    0x99a2ad45936d4e61n, 0x9f86e289fe03e73an, 0xa84c4472faa9a82fn, 0xb3df34fce89e0532n,
    0xb99bb8d7b173534fn, 0xbc76cbab1aea1f9cn, 0xc226a69a780f3cc3n, 0xd304f19aa233957dn,
    0xde1be20a212129ddn, 0xe39bb43755141950n, 0xee84927cea48ddd2n, 0xf3edd2773c523b67n,
    0xfbfdfe53a8d32f2an, 0x0bee2c7ab77e9e25n, 0x0e90181cf1b09e56n, 0x25f57204c725bed8n,
  ];

  function ror64(x, bits) {
    const b = BigInt(bits);
    return ((x >> b) | (x << (64n - b))) & U64_MASK;
  }

  function readU64BE(buf, offset) {
    let val = 0n;
    for (let i = 0; i < 8; i++) {
      val = (val << 8n) | BigInt(buf[offset + i]);
    }
    return val;
  }

  function writeU64BE(buf, offset, val) {
    let v = val;
    for (let i = 7; i >= 0; i--) {
      buf[offset + i] = Number(v & 0xffn);
      v >>= 8n;
    }
  }

  function sha512Run(inputBytes, variant) {
    const size = Math.ceil((inputBytes.length + 1 + 16) / 128) * 128;
    const padded = new Uint8Array(size);
    padded.set(inputBytes);
    padded[inputBytes.length] = 0x80;
    const bits = BigInt(inputBytes.length) * 8n;
    writeU64BE(padded, size - 16, bits >> 64n);
    writeU64BE(padded, size - 8, bits & U64_MASK);

    const state = SHA512_IV.slice();
    const K = variant.K;
    const S0 = variant.S0;
    const S1 = variant.S1;
    const s0 = variant.s0;
    const s1 = variant.s1;
    const Ch = variant.Ch;
    const Maj = variant.Maj;
    const W = new Array(80);

    for (let offset = 0; offset < size; offset += 128) {
      for (let i = 0; i < 16; i++) {
        W[i] = readU64BE(padded, offset + i * 8);
      }
      for (let i = 16; i < 80; i++) {
        W[i] = (s1(W[i - 2]) + W[i - 7] + s0(W[i - 15]) + W[i - 16]) & U64_MASK;
      }
      let a = state[0];
      let b = state[1];
      let c = state[2];
      let d = state[3];
      let e = state[4];
      let f = state[5];
      let g = state[6];
      let h = state[7];

      for (let i = 0; i < 80; i++) {
        const t1 = (h + S1(e) + Ch(e, f, g) + K[i] + W[i]) & U64_MASK;
        const t2 = (S0(a) + Maj(a, b, c)) & U64_MASK;
        h = g;
        g = f;
        f = e;
        e = (d + t1) & U64_MASK;
        d = c;
        c = b;
        b = a;
        a = (t1 + t2) & U64_MASK;
      }

      state[0] = (state[0] + a) & U64_MASK;
      state[1] = (state[1] + b) & U64_MASK;
      state[2] = (state[2] + c) & U64_MASK;
      state[3] = (state[3] + d) & U64_MASK;
      state[4] = (state[4] + e) & U64_MASK;
      state[5] = (state[5] + f) & U64_MASK;
      state[6] = (state[6] + g) & U64_MASK;
      state[7] = (state[7] + h) & U64_MASK;
    }

    const out = new Uint8Array(64);
    for (let i = 0; i < 8; i++) {
      writeU64BE(out, i * 8, state[i]);
    }
    return out;
  }

  const STD_SHA512_VARIANT = {
    K: STD_SHA512_K,
    S0: (x) => ror64(x, 28) ^ ror64(x, 34) ^ ror64(x, 39),
    S1: (x) => ror64(x, 14) ^ ror64(x, 18) ^ ror64(x, 41),
    s0: (x) => ror64(x, 1) ^ ror64(x, 8) ^ (x >> 7n),
    s1: (x) => ror64(x, 19) ^ ror64(x, 61) ^ (x >> 6n),
    Ch: (x, y, z) => (x & y) ^ ((~x & U64_MASK) & z),
    Maj: (x, y, z) => (x & (y | z)) | (y & z),
  };

  const CUSTOM_SHA512_VARIANT = {
    K: CUSTOM_SHA512_K,
    S0: (x) => ror64(x, 21) ^ ror64(x, 31) ^ ror64(x, 39),
    S1: (x) => ror64(x, 14) ^ ror64(x, 18) ^ ror64(x, 41),
    s0: (x) => ror64(x, 1) ^ ror64(x, 8) ^ (x >> 7n),
    s1: (x) => ror64(x, 38) ^ ror64(x, 55) ^ (x >> 6n),
    Ch: (x, y, z) => (x & (y ^ z)) ^ y,
    Maj: (x, y, z) => (x & (y | z)) | (y & z),
  };

  function stdSha512(inputBytes) {
    return sha512Run(inputBytes, STD_SHA512_VARIANT);
  }

  function stdHmacSha512(keyBytes, dataBytes) {
    let key = keyBytes;
    if (key.length > 128) key = stdSha512(key);
    const ipad = new Uint8Array(128);
    const opad = new Uint8Array(128);
    ipad.fill(0x36);
    opad.fill(0x5c);
    for (let i = 0; i < key.length; i++) {
      ipad[i] ^= key[i];
      opad[i] ^= key[i];
    }
    const inner = stdSha512(concatBytes([ipad, dataBytes]));
    return stdSha512(concatBytes([opad, inner]));
  }

  function customSha512(inputBytes) {
    return sha512Run(inputBytes, CUSTOM_SHA512_VARIANT);
  }

  function customHmacSha512(keyBytes, dataBytes) {
    let key = keyBytes;
    if (key.length > 128) key = customSha512(key);
    const ipad = new Uint8Array(128);
    const opad = new Uint8Array(128);
    ipad.fill(0x52);
    opad.fill(0x6c);
    for (let i = 0; i < key.length; i++) {
      ipad[i] ^= key[i];
      opad[i] ^= key[i];
    }
    const inner = customSha512(concatBytes([ipad, dataBytes]));
    return customSha512(concatBytes([opad, inner]));
  }

  // ============================================================================
  // 4. 反射 CRC32 与 RFC 1952 Gzip（合法 DEFLATE Stored Block + CRC32 + ISIZE）
  // ============================================================================

  function reflectedCrc32(bytes, polynomial) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc ^= bytes[i];
      for (let bit = 0; bit < 8; bit++) {
        crc = (crc >>> 1) ^ ((crc & 1) ? polynomial : 0);
      }
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function gzipEncode(inputBytes) {
    const header = new Uint8Array([0x1f, 0x8b, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x03]);
    const chunks = [header];
    const maxBlock = 65535;
    if (inputBytes.length === 0) {
      chunks.push(new Uint8Array([0x01, 0x00, 0x00, 0xff, 0xff]));
    } else {
      for (let offset = 0; offset < inputBytes.length; offset += maxBlock) {
        const len = Math.min(maxBlock, inputBytes.length - offset);
        const isFinal = (offset + len === inputBytes.length) ? 1 : 0;
        const nlen = (~len) & 0xffff;
        const blockHeader = new Uint8Array([
          isFinal,
          len & 0xff,
          (len >>> 8) & 0xff,
          nlen & 0xff,
          (nlen >>> 8) & 0xff,
        ]);
        chunks.push(blockHeader, inputBytes.subarray(offset, offset + len));
      }
    }
    const crc = reflectedCrc32(inputBytes, 0xedb88320);
    const isize = inputBytes.length >>> 0;
    const trailer = new Uint8Array(8);
    const tView = new DataView(trailer.buffer);
    tView.setUint32(0, crc, true);
    tView.setUint32(4, isize, true);
    chunks.push(trailer);
    return concatBytes(chunks);
  }

  // ============================================================================
  // 5. 纯 JS AES-128-CBC（FIPS 197 + PKCS#7 填充）
  // ============================================================================

  const AES_SBOX = new Uint8Array([
    0x63, 0x7c, 0x77, 0x7b, 0xf2, 0x6b, 0x6f, 0xc5, 0x30, 0x01, 0x67, 0x2b, 0xfe, 0xd7, 0xab, 0x76,
    0xca, 0x82, 0xc9, 0x7d, 0xfa, 0x59, 0x47, 0xf0, 0xad, 0xd4, 0xa2, 0xaf, 0x9c, 0xa4, 0x72, 0xc0,
    0xb7, 0xfd, 0x93, 0x26, 0x36, 0x3f, 0xf7, 0xcc, 0x34, 0xa5, 0xe5, 0xf1, 0x71, 0xd8, 0x31, 0x15,
    0x04, 0xc7, 0x23, 0xc3, 0x18, 0x96, 0x05, 0x9a, 0x07, 0x12, 0x80, 0xe2, 0xeb, 0x27, 0xb2, 0x75,
    0x09, 0x83, 0x2c, 0x1a, 0x1b, 0x6e, 0x5a, 0xa0, 0x52, 0x3b, 0xd6, 0xb3, 0x29, 0xe3, 0x2f, 0x84,
    0x53, 0xd1, 0x00, 0xed, 0x20, 0xfc, 0xb1, 0x5b, 0x6a, 0xcb, 0xbe, 0x39, 0x4a, 0x4c, 0x58, 0xcf,
    0xd0, 0xef, 0xaa, 0xfb, 0x43, 0x4d, 0x33, 0x85, 0x45, 0xf9, 0x02, 0x7f, 0x50, 0x3c, 0x9f, 0xa8,
    0x51, 0xa3, 0x40, 0x8f, 0x92, 0x9d, 0x38, 0xf5, 0xbc, 0xb6, 0xda, 0x21, 0x10, 0xff, 0xf3, 0xd2,
    0xcd, 0x0c, 0x13, 0xec, 0x5f, 0x97, 0x44, 0x17, 0xc4, 0xa7, 0x7e, 0x3d, 0x64, 0x5d, 0x19, 0x73,
    0x60, 0x81, 0x4f, 0xdc, 0x22, 0x2a, 0x90, 0x88, 0x46, 0xee, 0xb8, 0x14, 0xde, 0x5e, 0x0b, 0xdb,
    0xe0, 0x32, 0x3a, 0x0a, 0x49, 0x06, 0x24, 0x5c, 0xc2, 0xd3, 0xac, 0x62, 0x91, 0x95, 0xe4, 0x79,
    0xe7, 0xc8, 0x37, 0x6d, 0x8d, 0xd5, 0x4e, 0xa9, 0x6c, 0x56, 0xf4, 0xea, 0x65, 0x7a, 0xae, 0x08,
    0xba, 0x78, 0x25, 0x2e, 0x1c, 0xa6, 0xb4, 0xc6, 0xe8, 0xdd, 0x74, 0x1f, 0x4b, 0xbd, 0x8b, 0x8a,
    0x70, 0x3e, 0xb5, 0x66, 0x48, 0x03, 0xf6, 0x0e, 0x61, 0x35, 0x57, 0xb9, 0x86, 0xc1, 0x1d, 0x9e,
    0xe1, 0xf8, 0x98, 0x11, 0x69, 0xd9, 0x8e, 0x94, 0x9b, 0x1e, 0x87, 0xe9, 0xce, 0x55, 0x28, 0xdf,
    0x8c, 0xa1, 0x89, 0x0d, 0xbf, 0xe6, 0x42, 0x68, 0x41, 0x99, 0x2d, 0x0f, 0xb0, 0x54, 0xbb, 0x16,
  ]);

  const AES_RCON = [0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1b, 0x36];

  function aesKeyExpand128(keyBytes) {
    if (keyBytes.length !== 16) throw new Error('AES-128 密钥长度必须为 16 字节');
    const rk = new Uint8Array(176);
    rk.set(keyBytes);
    for (let i = 4; i < 44; i++) {
      let t0 = rk[(i - 1) * 4];
      let t1 = rk[(i - 1) * 4 + 1];
      let t2 = rk[(i - 1) * 4 + 2];
      let t3 = rk[(i - 1) * 4 + 3];
      if (i % 4 === 0) {
        const tmp = t0;
        t0 = AES_SBOX[t1] ^ AES_RCON[i / 4 - 1];
        t1 = AES_SBOX[t2];
        t2 = AES_SBOX[t3];
        t3 = AES_SBOX[tmp];
      }
      rk[i * 4] = rk[(i - 4) * 4] ^ t0;
      rk[i * 4 + 1] = rk[(i - 4) * 4 + 1] ^ t1;
      rk[i * 4 + 2] = rk[(i - 4) * 4 + 2] ^ t2;
      rk[i * 4 + 3] = rk[(i - 4) * 4 + 3] ^ t3;
    }
    return rk;
  }

  function xtime(a) {
    return ((a << 1) ^ ((a & 0x80) ? 0x1b : 0)) & 0xff;
  }

  function aesEncryptBlock(block, rk) {
    const s = new Uint8Array(block);
    for (let i = 0; i < 16; i++) s[i] ^= rk[i];

    for (let round = 1; round <= 10; round++) {
      // SubBytes
      for (let i = 0; i < 16; i++) s[i] = AES_SBOX[s[i]];
      // ShiftRows
      let t = s[1]; s[1] = s[5]; s[5] = s[9]; s[9] = s[13]; s[13] = t;
      t = s[2]; s[2] = s[10]; s[10] = t;
      t = s[6]; s[6] = s[14]; s[14] = t;
      t = s[15]; s[15] = s[11]; s[11] = s[7]; s[7] = s[3]; s[3] = t;
      // MixColumns (rounds 1..9)
      if (round < 10) {
        for (let c = 0; c < 4; c++) {
          const idx = c * 4;
          const a0 = s[idx];
          const a1 = s[idx + 1];
          const a2 = s[idx + 2];
          const a3 = s[idx + 3];
          const u = a0 ^ a1 ^ a2 ^ a3;
          s[idx] = a0 ^ u ^ xtime(a0 ^ a1);
          s[idx + 1] = a1 ^ u ^ xtime(a1 ^ a2);
          s[idx + 2] = a2 ^ u ^ xtime(a2 ^ a3);
          s[idx + 3] = a3 ^ u ^ xtime(a3 ^ a0);
        }
      }
      // AddRoundKey
      const roff = round * 16;
      for (let i = 0; i < 16; i++) s[i] ^= rk[roff + i];
    }
    return s;
  }

  function aes128CbcEncrypt(plaintextBytes, keyBytes, ivBytes) {
    const rk = aesKeyExpand128(keyBytes);
    const padLen = 16 - (plaintextBytes.length % 16);
    const totalLen = plaintextBytes.length + padLen;
    const padded = new Uint8Array(totalLen);
    padded.set(plaintextBytes);
    padded.fill(padLen, plaintextBytes.length);

    const out = new Uint8Array(totalLen);
    let prev = ivBytes;
    const block = new Uint8Array(16);
    for (let offset = 0; offset < totalLen; offset += 16) {
      for (let i = 0; i < 16; i++) {
        block[i] = padded[offset + i] ^ prev[i];
      }
      const enc = aesEncryptBlock(block, rk);
      out.set(enc, offset);
      prev = enc;
    }
    return out;
  }

  // ============================================================================
  // 6. 纯 JS RSA-1024 PKCS#1 v1.5 公钥加密（BigInt 模幂）
  // ============================================================================

  // 对应上游 report.ts 中的官方 SPKI RSA-1024 公钥
  const REPORT_RSA_N =
    0xd98235700222938d9e799c6fa65baaf74d2538102bcd62a0cc212fdb8428f641n * (1n << 768n) +
    0xa1f9188fca65bd93069f8206f523f522c59e6250d24cc7cc7a0664243cf157afn * (1n << 512n) +
    0x09f7c5ec978f185f5c98a42aa2d95f4ca6d5e28c55e622f3ec9486e9bfd583b0n * (1n << 256n) +
    0x17b6b4e894db56b1af07881d2d23460295869094e5e6e14c4b792c50c121444fn;
  const REPORT_RSA_E = 65537n;
  const REPORT_RSA_KEY_BYTES = 128;

  function modPow(base, exp, mod) {
    let result = 1n;
    let b = base % mod;
    let e = exp;
    while (e > 0n) {
      if ((e & 1n) === 1n) result = (result * b) % mod;
      e >>= 1n;
      if (e > 0n) b = (b * b) % mod;
    }
    return result;
  }

  function rsaPkcs1v15Encrypt(dataBytes, modulus, exponent, keyBytes, psProvider) {
    const n = modulus !== undefined ? modulus : REPORT_RSA_N;
    const e = exponent !== undefined ? exponent : REPORT_RSA_E;
    const k = keyBytes !== undefined ? keyBytes : REPORT_RSA_KEY_BYTES;
    const psLen = k - dataBytes.length - 3;
    if (psLen < 8) throw new Error('RSA 明文过长');
    const ps = psProvider ? psProvider(psLen) : randomNonZeroBytes(psLen);
    const em = new Uint8Array(k);
    em[0] = 0x00;
    em[1] = 0x02;
    em.set(ps, 2);
    em[2 + psLen] = 0x00;
    em.set(dataBytes, 3 + psLen);

    let m = 0n;
    for (let i = 0; i < k; i++) {
      m = (m << 8n) | BigInt(em[i]);
    }
    let c = modPow(m, e, n);
    const out = new Uint8Array(k);
    for (let i = k - 1; i >= 0; i--) {
      out[i] = Number(c & 0xffn);
      c >>= 8n;
    }
    return out;
  }

  // ============================================================================
  // 7. 小黑盒协议签名与数据上报加密（与上游 Cansiny0320/heybox-daily 逐字节一致）
  // ============================================================================

  const WEB_ALPHABET = 'AB45STUVWZEFGJ6CH01D237IXYPQRKLMN89';

  function mapChars(text, chars) {
    let out = '';
    for (let i = 0; i < text.length; i++) {
      out += chars[text.charCodeAt(i) % chars.length];
    }
    return out;
  }

  function gfDouble(n) {
    return (n & 128) ? (((n << 1) ^ 27) & 255) : (n << 1);
  }
  function gfTriple(n) { return gfDouble(n) ^ n; }
  function gfK(n) { return gfTriple(gfDouble(n)); }
  function gfC(n) { return gfK(gfTriple(gfDouble(n))); }
  function gfS(n) { return gfC(n) ^ gfK(n) ^ gfTriple(n); }

  function normalizePath(path) {
    const parts = path.split('/').filter(Boolean);
    return '/' + parts.join('/') + '/';
  }

  function webSignature(path, time, nonce) {
    const ts = time !== undefined ? time : Math.floor(Date.now() / 1000);
    const nc = nonce !== undefined ? nonce : bytesToHex(randomBytes(16)).toUpperCase();
    const parts = [
      mapChars(String(ts + 1), WEB_ALPHABET.slice(0, -2)),
      mapChars(normalizePath(path), WEB_ALPHABET),
      mapChars(nc, WEB_ALPHABET),
    ];
    const maxLen = Math.max(parts[0].length, parts[1].length, parts[2].length);
    let mixed = '';
    for (let i = 0; i < maxLen; i++) {
      for (let p = 0; p < parts.length; p++) {
        if (i < parts[p].length) mixed += parts[p][i];
      }
    }
    const digest = md5Hex(mixed.slice(0, 20));
    const tailStr = digest.slice(-6);
    const input = [
      tailStr.charCodeAt(0), tailStr.charCodeAt(1), tailStr.charCodeAt(2),
      tailStr.charCodeAt(3), tailStr.charCodeAt(4), tailStr.charCodeAt(5),
    ];
    const transforms = [gfS, gfC, gfK, gfTriple];
    let total = input[4] + input[5];
    for (let row = 0; row < 4; row++) {
      let acc = 0;
      for (let col = 0; col < 4; col++) {
        acc ^= transforms[(col - row + 4) % 4](input[col]);
      }
      total += acc;
    }
    const suffix = String(total % 100).padStart(2, '0');
    return {
      hkey: mapChars(digest.slice(0, 5), WEB_ALPHABET.slice(0, -4)) + suffix,
      _time: String(ts),
      nonce: nc,
    };
  }

  // Native eE2 / eE3 回调：UTF-8 编码并在首个 NUL 或 127 字节处截断
  function eE2(input) {
    const bytes = utf8Encode(input);
    let nul = -1;
    for (let i = 0; i < bytes.length; i++) {
      if (bytes[i] === 0) { nul = i; break; }
    }
    const len = Math.min(127, nul < 0 ? bytes.length : nul);
    const output = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      const c = bytes[i];
      const x = (c & 0x7f) ^ 0x37;
      output[i] = (x === 0 || (i + 1) % 3 === 0) ? (((c & 7) << 4) ^ 0x37) : x;
    }
    return output;
  }

  function eE3(input) {
    const output = eE2(input);
    for (let i = 0; i < output.length; i++) {
      const c = output[i];
      const x = (c & 0x7f) ^ 0x46;
      output[i] = (x === 0 || (i + 1) % 5 === 0) ? (((c & 31) << 2) ^ 0x46) : x;
    }
    return output;
  }

  const DAILY_ALPHABET = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const HKEY_KEY = utf8Encode('LFEJGJJOKCEHODNMNFIKKONFBKIHJFKB');

  function utcDateKey(timeSeconds) {
    const date = new Date(Number(timeSeconds) * 1000);
    return date.getUTCFullYear() * 10000 + (date.getUTCMonth() + 1) * 100 + date.getUTCDate();
  }

  function dailyNonceAlphabet(timeSeconds) {
    const day = utcDateKey(timeSeconds);
    let out = '';
    for (let i = 0; i < 32; i++) {
      out += DAILY_ALPHABET[(day + 705 + i * 7) % 62];
    }
    return out;
  }

  function makeNativeNonce(timeSeconds, indexSource) {
    const src = indexSource || randomInt;
    const alphabet = dailyNonceAlphabet(timeSeconds);
    let out = '';
    for (let i = 0; i < 32; i++) {
      out += alphabet[src(32)];
    }
    return out;
  }

  function signNative(input) {
    const digest = stdHmacSha512(HKEY_KEY, utf8Encode(input.path + input.time + input.debugInfo));
    const rndHashBytes = customHmacSha512(
      eE2(input.path + input.time),
      eE3(input.debugInfo + input.osVersion + input.version)
    );
    const rndHashHex = bytesToHex(rndHashBytes);
    return {
      _time: input.time,
      nonce: makeNativeNonce(input.time),
      hkey: reflectedCrc32(digest, 0x88a4b5a0).toString(16).toUpperCase(),
      _rnd: '14:' + reflectedCrc32(utf8Encode(rndHashHex), 0xad350290).toString(16).toUpperCase(),
    };
  }

  function nativeSignature(endpoint, config, nowMs) {
    if (
      config.app.version !== '1.3.398' ||
      config.app.build !== '1142' ||
      config.app.shaderVersion !== '14'
    ) {
      throw new Error('原生签名仅支持 APP 1.3.398 / build 1142 / shader 14');
    }
    const ts = Math.floor((nowMs !== undefined ? nowMs : Date.now()) / 1000);
    return signNative({
      path: normalizePath(endpoint),
      time: String(ts),
      debugInfo: config.session.device_id + config.session.heybox_id,
      osVersion: config.device.osVersion,
      version: config.app.version,
    });
  }

  const REPORT_AES_IV = utf8Encode('abcdefghijklmnop');

  function encryptReport(events, time, options) {
    const opts = options || {};
    const ts = time !== undefined ? String(time) : String(Math.floor(Date.now() / 1000));
    const aesKeyStr = opts.aesKey !== undefined ? opts.aesKey : bytesToHex(randomBytes(8));
    const aesKeyBytes = utf8Encode(aesKeyStr);
    const jsonBytes = utf8Encode(JSON.stringify({ events: events }));
    const payload = gzipEncode(jsonBytes);
    const encryptedData = aes128CbcEncrypt(payload, aesKeyBytes, REPORT_AES_IV);
    const data = androidBase64(encryptedData);
    const encryptedKey = rsaPkcs1v15Encrypt(aesKeyBytes, REPORT_RSA_N, REPORT_RSA_E, REPORT_RSA_KEY_BYTES, opts.psProvider);
    const key = androidBase64(encryptedKey);
    return {
      data: data,
      key: key,
      sid: md5Hex(key + ts) + md5Hex(data),
      time: ts,
    };
  }

  function shareEvent(action, addition, sessionId, time) {
    if (action !== 'show' && action !== 'tap' && action !== 'success') {
      throw new Error('未知分享事件');
    }
    const ts = time !== undefined ? time : Math.floor(Date.now() / 1000);
    const merged = Object.assign({}, addition);
    if (action !== 'show') {
      merged.plat = 'WechatSession';
    }
    merged.h_session_id = sessionId;
    return {
      type: action === 'tap' ? '4' : '3',
      path: '/share/behavior/' + action,
      time: String(ts),
      addition: merged,
    };
  }

  // ============================================================================
  // 8. 凭据持久化与抓参模式（http-request）
  // ============================================================================

  function readStoredSession() {
    try {
      const raw = $persistentStore.read(STORE_KEY);
      if (!raw || typeof raw !== 'string') return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
      return parsed;
    } catch (_) {
      return null;
    }
  }

  function validateSession(session) {
    if (!session || typeof session !== 'object') return false;
    if (typeof session.heybox_id !== 'string' || !/^\d+$/.test(session.heybox_id)) return false;
    if (!isValidCredentialValue(session.pkey)) return false;
    if (!isValidCredentialValue(session.x_xhh_tokenid)) return false;
    if (!isValidCredentialValue(session.device_id)) return false;
    return true;
  }

  function handleCaptureRequest() {
    try {
      const url = ($request && typeof $request.url === 'string') ? $request.url : '';
      const headers = ($request && $request.headers && typeof $request.headers === 'object') ? $request.headers : {};
      const cookieHeader = getHeaderCaseInsensitive(headers, 'cookie');
      if (!cookieHeader) return;

      const cookies = parseCookieHeader(cookieHeader);
      const query = parseQueryParams(url);

      let pkey = '';
      let pkeySource = '';
      if (isValidCredentialValue(cookies.pkey)) {
        pkey = cookies.pkey.trim();
        pkeySource = 'pkey';
      } else if (isValidCredentialValue(cookies.x_pkey)) {
        pkey = cookies.x_pkey.trim();
        pkeySource = 'x_pkey';
      }

      let token = '';
      let tokenSource = '';
      if (isValidCredentialValue(cookies.x_xhh_tokenid)) {
        token = cookies.x_xhh_tokenid.trim();
        tokenSource = 'x_xhh_tokenid';
      } else if (isValidCredentialValue(cookies.tokenid)) {
        token = cookies.tokenid.trim();
        tokenSource = 'tokenid';
      }

      let heyboxId = '';
      const rawQueryId = typeof query.heybox_id === 'string' ? query.heybox_id.trim() : '';
      const rawCookieXId = typeof cookies.x_heybox_id === 'string' ? cookies.x_heybox_id.trim() : '';
      const rawCookieId = typeof cookies.heybox_id === 'string' ? cookies.heybox_id.trim() : '';
      if (/^[1-9]\d*$/.test(rawQueryId)) {
        heyboxId = rawQueryId;
      } else if (/^[1-9]\d*$/.test(rawCookieXId)) {
        heyboxId = rawCookieXId;
      } else if (/^[1-9]\d*$/.test(rawCookieId)) {
        heyboxId = rawCookieId;
      }

      // 仅当 pkey / token / heybox_id 三者齐全有效时写入，绝不覆盖已有有效凭据
      if (!pkey || !token || !heyboxId) return;

      const existing = readStoredSession();
      let deviceId = '';
      let deviceSource = '';
      if (isValidCredentialValue(query.device_id)) {
        deviceId = query.device_id.trim();
        deviceSource = 'device_id';
      } else if (isValidCredentialValue(query.imei)) {
        deviceId = query.imei.trim();
        deviceSource = 'imei';
      } else if (existing && isValidCredentialValue(existing.device_id)) {
        deviceId = existing.device_id.trim();
        deviceSource = 'cached';
      } else {
        deviceId = randomUUID();
        deviceSource = 'generated';
      }

      if (
        existing &&
        existing.heybox_id === heyboxId &&
        existing.pkey === pkey &&
        existing.x_xhh_tokenid === token &&
        existing.device_id === deviceId
      ) {
        return;
      }

      const payload = {
        heybox_id: heyboxId,
        pkey: pkey,
        x_xhh_tokenid: token,
        device_id: deviceId,
        pkey_source: pkeySource,
        token_source: tokenSource,
        device_source: deviceSource,
        updated_at: new Date().toISOString(),
      };

      const saved = $persistentStore.write(JSON.stringify(payload), STORE_KEY);
      if (saved === false) {
        console.log('[小黑盒] 凭据写入持久化存储失败（heybox_id=' + heyboxId + '）');
        return;
      }

      console.log(
        '[小黑盒] 凭据获取成功: heybox_id=' + heyboxId +
        ', pkey_source=' + pkeySource +
        ', token_source=' + tokenSource +
        ', device_source=' + deviceSource
      );

      $notification.post(
        '🎮 小黑盒凭据获取成功',
        '盒友 ID：' + heyboxId,
        '凭据已保存（Token 来源：' + tokenSource + '，设备标识：' + deviceSource + '）。\n建议前往模块参数将「禁用脚本」与「禁用MITM」改为 # 关闭抓包。'
      );
    } catch (err) {
      console.log('[小黑盒] 抓参解析异常: ' + (err && err.message ? err.message : String(err)));
    } finally {
      $done({});
    }
  }

  // ============================================================================
  // 9. HTTP 客户端封装与每日任务编排（cron / 手动模式）
  // ============================================================================

  function parseShareArgument(arg) {
    if (arg === undefined || arg === null) return true;
    if (typeof arg === 'boolean') return arg;
    if (typeof arg === 'object') {
      if ('share' in arg) return parseShareArgument(arg.share);
      return true;
    }
    const raw = String(arg).trim();
    if (!raw) return true;
    const lower = raw.toLowerCase();
    if (lower === 'false' || lower === '0' || lower === 'no') return false;
    if (lower === 'true' || lower === '1' || lower === 'yes') return true;

    const pairs = raw.split(/[&,\s]+/);
    for (let i = 0; i < pairs.length; i++) {
      const pair = pairs[i];
      if (!pair) continue;
      const eqIdx = pair.indexOf('=');
      if (eqIdx > 0) {
        const key = pair.slice(0, eqIdx).trim().toLowerCase();
        const val = pair.slice(eqIdx + 1).trim().toLowerCase();
        if (key === 'share') {
          if (val === 'false' || val === '0' || val === 'no') return false;
          if (val === 'true' || val === '1' || val === 'yes') return true;
        }
      }
    }
    return true;
  }

  function sleep(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  function createAuthError(code, message) {
    const err = new Error(message);
    err.category = 'auth';
    err.code = code;
    return err;
  }

  function createHeyboxClient(config) {
    function request(host, endpoint, query, headers, body) {
      const qs = encodeForm(query);
      const url = 'https://' + host + endpoint + (qs ? '?' + qs : '');
      const options = {
        url: url,
        headers: headers,
        timeout: HTTP_TIMEOUT_SEC,
        policy: 'DIRECT',
      };
      if (body !== undefined) {
        options.body = body;
      }

      return new Promise(function (resolve, reject) {
        const method = body !== undefined ? 'post' : 'get';
        $httpClient[method](options, function (error, response, data) {
          if (error) {
            reject(new Error('请求失败或超时：' + endpoint));
            return;
          }
          const status = response ? (response.status !== undefined ? response.status : response.statusCode) : 0;
          if (!status || status < 200 || status >= 300) {
            reject(new Error('HTTP ' + status + '：' + endpoint));
            return;
          }
          let parsed;
          try {
            parsed = (typeof data === 'string') ? JSON.parse(data) : data;
          } catch (_) {
            reject(new Error('接口返回了非 JSON 内容：' + endpoint));
            return;
          }
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            reject(new Error('接口返回格式异常：' + endpoint));
            return;
          }
          if (parsed.status === 'relogin') {
            reject(createAuthError('relogin', '小黑盒登录已过期（relogin），请重新开启抓包打开 App 更新凭据'));
            return;
          }
          if (parsed.status === 'lack_token') {
            reject(createAuthError('lack_token', '设备令牌无效（lack_token），请重新开启抓包打开 App 更新凭据'));
            return;
          }
          if (parsed.status !== 'ok') {
            const safeStatus = (typeof parsed.status === 'string' && /^[a-z_]{1,32}$/.test(parsed.status))
              ? parsed.status
              : 'unknown';
            reject(new Error('接口未成功：' + endpoint + '（' + safeStatus + '）'));
            return;
          }
          resolve(parsed.result);
        });
      });
    }

    function web(endpoint, extra, opts) {
      const session = config.session;
      const device = config.device;
      const app = config.app;
      const options = opts || {};
      const host = options.host || 'api.xiaoheihe.cn';
      const query = Object.assign(
        {
          app: 'heybox',
          os_type: 'web',
          x_app: 'heybox',
          x_client_type: 'web',
          x_os_type: 'Android',
          x_client_version: app.version,
          version: '999.0.4',
          heybox_id: session.heybox_id,
        },
        extra || {},
        webSignature(endpoint)
      );
      const headers = {
        'User-Agent':
          'Mozilla/5.0 (Linux; Android ' + device.osVersion + '; ' + device.model +
          '; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/143.0.7499.192 Mobile Safari/537.36',
        Accept: 'application/json, text/plain, */*',
        Origin: 'https://web.xiaoheihe.cn',
        Referer: 'https://web.xiaoheihe.cn/',
        'X-Requested-With': 'com.max.xiaoheihe',
        Cookie:
          'pkey=' + session.pkey +
          ';x_xhh_tokenid=' + session.x_xhh_tokenid +
          ';x_pkey=' + session.pkey +
          ';x_heybox_id=' + session.heybox_id,
      };
      let body;
      if (options.body !== undefined) {
        headers['Content-Type'] = 'application/x-www-form-urlencoded;charset=UTF-8';
        body = typeof options.body === 'string' ? options.body : encodeForm(options.body);
      }
      return request(host, endpoint, query, headers, body);
    }

    function native(endpoint, extra, bodyObj) {
      const session = config.session;
      const device = config.device;
      const app = config.app;
      const headers = {
        'User-Agent': 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko) Chrome/41.0.2272.118 Safari/537.36 ApiMaxJia/1.0',
        Accept: 'application/json',
        Referer: 'http://api.maxjia.com/',
        Cookie: 'pkey=' + session.pkey + '; x_xhh_tokenid=' + session.x_xhh_tokenid,
      };
      let body;
      if (bodyObj !== undefined) {
        headers['Content-Type'] = 'application/x-www-form-urlencoded';
        body = typeof bodyObj === 'string' ? bodyObj : encodeForm(bodyObj);
      }
      const query = Object.assign(
        {
          heybox_id: session.heybox_id,
          imei: session.device_id,
          device_info: device.model,
          os_type: 'Android',
          x_os_type: 'Android',
          x_client_type: 'mobile',
          os_version: device.osVersion,
          version: app.version,
          build: app.build,
          dw: '360',
          channel: 'heybox',
          x_app: 'heybox',
          time_zone: 'Asia/Shanghai',
        },
        extra || {},
        nativeSignature(endpoint, config)
      );
      return request('api.xiaoheihe.cn', endpoint, query, headers, body);
    }

    return {
      web: web,
      native: native,
      tasks: function () { return web('/task/list_v2/'); },
      signState: function () { return native('/task/sign_v4/get_sign_state'); },
      sign: function () { return native('/task/sign_v3/sign'); },
      report: function (event, sessionId) {
        const enc = encryptReport([event]);
        return web(
          '/account/data_report/',
          { type: '104', time_: enc.time, session_id: sessionId },
          { host: 'data.xiaoheihe.cn', body: encodeForm({ data: enc.data, key: enc.key, sid: enc.sid }) }
        );
      },
    };
  }

  function nonnegativeInteger(value, minimum) {
    const min = minimum !== undefined ? minimum : 0;
    if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return undefined;
    const num = Number(value);
    return Number.isSafeInteger(num) && num >= min ? num : undefined;
  }

  function extractNickname(user) {
    if (!user || typeof user !== 'object') return '';
    const rawName = user.nickname !== undefined ? user.nickname : user.username;
    if (typeof rawName !== 'string') return '';
    return rawName.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80);
  }

  function parseSnapshot(result, account, requireShareTasks) {
    if (!result || !result.user || String(result.user.userid) !== account) {
      throw new Error('任务列表账号不匹配或登录已过期');
    }
    const list = Array.isArray(result.task_list) ? result.task_list : [];
    let daily = null;
    for (let i = 0; i < list.length; i++) {
      if (list[i] && list[i].title === '每日任务') {
        daily = list[i].tasks;
        break;
      }
    }
    if (!Array.isArray(daily) || !daily.length) {
      throw new Error('每日任务列表为空');
    }
    const tasks = [];
    for (let i = 0; i < daily.length; i++) {
      const item = daily[i] || {};
      const taskId = item.report_extra && item.report_extra.task_id !== undefined
        ? String(item.report_extra.task_id)
        : 'sign';
      tasks.push({ id: taskId, title: item.title, state: item.state });
    }
    if (requireShareTasks) {
      for (let i = 0; i < SHARE_IDS.length; i++) {
        const id = SHARE_IDS[i];
        const found = tasks.find(function (t) { return t.id === id; });
        if (!found || (found.state !== 'waiting' && found.state !== 'finish')) {
          throw new Error('APP 任务 ' + id + ' 缺失或状态变化，请检查接口版本');
        }
      }
    }
    const level = result.user.level_info;
    if (!level || !Number.isFinite(Number(level.exp)) || !Number.isFinite(Number(level.coin))) {
      throw new Error('任务列表缺少经验或 H 币数据');
    }
    return {
      tasks: tasks,
      exp: Number(level.exp),
      coin: Number(level.coin),
      battery: nonnegativeInteger(result.user.battery, 0),
      nickname: extractNickname(result.user),
      level: nonnegativeInteger(level.level, 0),
      maxExp: nonnegativeInteger(level.max_exp, 1),
    };
  }

  function experienceDelta(before, after) {
    if (before.level === undefined || after.level === undefined) return undefined;
    let delta = after.exp - before.exp;
    if (after.level === before.level + 1 && before.maxExp !== undefined && before.exp <= before.maxExp) {
      delta += before.maxExp;
    } else if (after.level !== before.level) {
      return undefined;
    }
    return Number.isFinite(delta) && delta >= 0 ? delta : undefined;
  }

  function isSignedToday(state, nowMs) {
    if (!state || (state.state !== 'ok' && state.state !== 'ignore')) return false;
    const ts = nowMs !== undefined ? nowMs : Date.now();
    const utc8Day = Math.floor((ts / 1000 + 8 * 3600) / 86400);
    return Number(state.signed_date) === utc8Day;
  }

  function collectGames(node, output) {
    const out = output || [];
    if (!node || typeof node !== 'object') return out;
    if (node.appid && node.h_src) {
      const appId = String(node.appid);
      let exists = false;
      for (let i = 0; i < out.length; i++) {
        if (out[i].app_id === appId) { exists = true; break; }
      }
      if (!exists) {
        out.push({ app_id: appId, h_src: String(node.h_src) });
      }
    }
    const values = Object.values(node);
    for (let i = 0; i < values.length; i++) {
      collectGames(values[i], out);
    }
    return out;
  }

  async function selectShareContent(client, id) {
    if (id === '1') {
      const feed = await client.web('/bbs/app/feeds', {
        offset: '0',
        limit: '20',
        pull: '1',
        last_pull: '1',
      });
      const links = (feed && Array.isArray(feed.links)) ? feed.links : [];
      const post = links.find(function (item) {
        return item && (item.linkid || item.link_id) && item.h_src;
      });
      if (!post) throw new Error('没有找到可分享的帖子');
      return { src: 'link', link_id: String(post.linkid || post.link_id), h_src: String(post.h_src) };
    }

    const recommend = await client.web('/game/all_recommend/v2');
    const games = collectGames(recommend, []);
    if (!games.length) throw new Error('没有找到可分享的游戏');

    if (id === '19') {
      return { src: 'game_detail', app_id: games[0].app_id, h_src: games[0].h_src };
    }
    if (id !== '31') throw new Error('不支持的分享任务');

    const limit = Math.min(5, games.length);
    for (let i = 0; i < limit; i++) {
      const game = games[i];
      const comments = await client.web('/bbs/app/link/game/comments', {
        appid: game.app_id,
        api_version: '4',
        offset: '0',
        limit: '20',
      });
      const links = (comments && Array.isArray(comments.links)) ? comments.links : [];
      const review = links.find(function (item) {
        return item && (item.linkid || item.link_id) && item.userid;
      });
      if (!review) continue;
      const detail = await client.web('/game/comment/share_data/', {
        appid: game.app_id,
        userid: String(review.userid),
      });
      const linkId = detail && detail.comment_detail && detail.comment_detail.linkid;
      if (linkId) {
        return { src: 'game_comment', link_id: String(linkId) };
      }
    }
    throw new Error('没有找到可分享的游戏评价');
  }

  async function inspectAccount(client, account, requireShareTasks) {
    const taskRes = await client.tasks();
    const snap = parseSnapshot(taskRes, account, requireShareTasks);
    const signRes = await client.signState();
    return Object.assign({}, snap, { signed: isSignedToday(signRes, Date.now()) });
  }

  function formatStatusLabel(status) {
    if (status === 'executed') return '完成';
    if (status === 'skipped') return '已跳过';
    if (status === 'failed') return '失败';
    return '未执行';
  }

  function formatDelta(val) {
    if (val === undefined || !Number.isFinite(val)) return '未知';
    return (val >= 0 ? '+' : '') + String(val);
  }

  async function runDailyTasks() {
    const runShare = parseShareArgument(typeof $argument !== 'undefined' ? $argument : undefined);
    const session = readStoredSession();

    if (!validateSession(session)) {
      console.log('[小黑盒] 未找到有效凭据，跳过本次执行');
      $notification.post(
        '🎮 小黑盒签到失败',
        '尚未获取登录凭据',
        '请先保持模块的获取凭据脚本与 MITM 开启，打开小黑盒 App 点击「我」或任务中心后再重试。'
      );
      return;
    }

    const config = {
      session: {
        heybox_id: session.heybox_id,
        pkey: session.pkey,
        device_id: session.device_id,
        x_xhh_tokenid: session.x_xhh_tokenid,
      },
      device: DEFAULT_DEVICE,
      app: DEFAULT_APP,
    };

    const client = createHeyboxClient(config);
    const account = config.session.heybox_id;
    const execution = {};
    const failures = [];

    const before = await inspectAccount(client, account, runShare);
    let current = before;
    let expDelta = 0;

    function recordSnapshot(nextSnap) {
      const gain = experienceDelta(current, nextSnap);
      expDelta = (expDelta === undefined || gain === undefined) ? undefined : (expDelta + gain);
      current = nextSnap;
    }

    // 1. 每日签到
    if (!before.signed) {
      await client.sign();
      let verified = false;
      for (let i = 0; i < POLL_DELAYS.length; i++) {
        await sleep(POLL_DELAYS[i]);
        const state = await client.signState();
        if (isSignedToday(state, Date.now())) {
          verified = true;
          break;
        }
      }
      if (!verified) {
        execution.sign = 'failed';
        throw new Error('签到未确认到账，任务已停止');
      }
      execution.sign = 'executed';
      console.log('[小黑盒] 签到完成');
      recordSnapshot(parseSnapshot(await client.tasks(), account, runShare));
    } else {
      execution.sign = 'skipped';
      console.log('[小黑盒] 今天已签到，跳过');
    }

    // 2. 3 项每日分享任务
    if (runShare) {
      for (let idx = 0; idx < SHARE_IDS.length; idx++) {
        const id = SHARE_IDS[idx];
        const taskObj = current.tasks.find(function (t) { return t.id === id; });
        if (taskObj && taskObj.state === 'finish') {
          execution[id] = 'skipped';
          console.log('[小黑盒] ' + SHARE_NAMES[id] + '已完成，跳过');
          continue;
        }
        try {
          const addition = await selectShareContent(client, id);
          const sessionId = randomUUID();
          const actions = ['show', 'tap', 'success'];
          for (let a = 0; a < actions.length; a++) {
            const action = actions[a];
            const evt = shareEvent(action, addition, sessionId, Math.floor(Date.now() / 1000));
            await client.report(evt, sessionId);
            if (action === 'tap') {
              await sleep(2000);
            }
          }
          let settled = false;
          for (let p = 0; p < POLL_DELAYS.length; p++) {
            await sleep(POLL_DELAYS[p]);
            recordSnapshot(parseSnapshot(await client.tasks(), account, runShare));
            const latest = current.tasks.find(function (t) { return t.id === id; });
            if (latest && latest.state === 'finish') {
              settled = true;
              break;
            }
          }
          if (!settled) {
            throw new Error(SHARE_NAMES[id] + '上报后未结算');
          }
          execution[id] = 'executed';
          console.log('[小黑盒] ' + SHARE_NAMES[id] + '完成');
        } catch (err) {
          if (err && err.category === 'auth') throw err;
          execution[id] = 'failed';
          const msg = err && err.message ? err.message : String(err);
          failures.push(SHARE_NAMES[id] + '：' + msg);
          console.log('[小黑盒] ' + SHARE_NAMES[id] + '失败: ' + msg);
        }
      }
    }

    // 3. 最终状态核验与奖励统计（容忍后端短暂最终一致性缓存抖动）
    function findUnfinishedShares(snap) {
      if (!runShare) return [];
      return SHARE_IDS.filter(function (id) {
        const t = snap.tasks.find(function (item) { return item.id === id; });
        return !t || t.state !== 'finish';
      });
    }

    let after = await inspectAccount(client, account, runShare);
    if (failures.length === 0) {
      for (let r = 0; r < VERIFY_RETRY_DELAYS.length; r++) {
        if (after.signed && findUnfinishedShares(after).length === 0) {
          break;
        }
        console.log('[小黑盒] 最终核验检测到缓存尚未同步，' + VERIFY_RETRY_DELAYS[r] + 'ms 后进行第 ' + (r + 1) + ' 次重试');
        await sleep(VERIFY_RETRY_DELAYS[r]);
        after = await inspectAccount(client, account, runShare);
      }
    }

    recordSnapshot(after);

    if (!after.signed) {
      failures.push('最终核验未确认当日已签到');
    } else if (runShare && failures.length === 0) {
      const unfinished = findUnfinishedShares(after);
      if (unfinished.length > 0) {
        failures.push('最终核验发现未完成分享项：' + unfinished.map(function (id) { return SHARE_NAMES[id]; }).join('、'));
      }
    }

    const coinDelta = after.coin - before.coin;
    const batteryDelta = (before.battery !== undefined && after.battery !== undefined)
      ? (after.battery - before.battery)
      : undefined;

    const nickname = after.nickname || before.nickname;
    const subtitle = nickname ? (nickname + '（ID: ' + account + '）') : ('盒友 ID: ' + account);

    const statusItems = ['签到：' + formatStatusLabel(execution.sign)];
    if (runShare) {
      for (let i = 0; i < SHARE_IDS.length; i++) {
        const id = SHARE_IDS[i];
        statusItems.push(SHARE_NAMES[id] + '：' + formatStatusLabel(execution[id]));
      }
    } else {
      statusItems.push('分享任务：已关闭');
    }

    const rewardParts = [
      '经验 ' + formatDelta(expDelta),
      'H币 ' + formatDelta(coinDelta),
    ];
    if (batteryDelta !== undefined) {
      rewardParts.push('电池 ' + formatDelta(batteryDelta));
    }

    const executedAny = Object.keys(execution).some(function (k) { return execution[k] === 'executed'; });
    let title;
    if (failures.length > 0) {
      title = '🎮 小黑盒任务部分失败';
    } else if (!executedAny) {
      title = '🎮 小黑盒今日任务已完成';
    } else {
      title = '🎮 小黑盒每日任务完成';
    }

    const bodyLines = [
      statusItems.join(' | '),
      '本次收益：' + rewardParts.join(' / '),
    ];
    if (failures.length > 0) {
      bodyLines.push('异常：' + failures.join('；'));
    }

    const bodyText = bodyLines.join('\n');
    console.log('[小黑盒] ' + title + ' | ' + subtitle + ' | ' + bodyText.replace(/\n/g, ' | '));
    $notification.post(title, subtitle, bodyText);
  }

  // 测试钩子（仅离线校验脚本注入时触发，Surge 生产环境完全不生效）
  if (typeof __HEYBOX_TEST_HOOK__ === 'function') {
    __HEYBOX_TEST_HOOK__({
      utf8Encode: utf8Encode,
      bytesToHex: bytesToHex,
      base64Encode: base64Encode,
      androidBase64: androidBase64,
      randomUUID: randomUUID,
      encodeForm: encodeForm,
      parseQueryParams: parseQueryParams,
      parseCookieHeader: parseCookieHeader,
      md5Hex: md5Hex,
      stdSha512: stdSha512,
      stdHmacSha512: stdHmacSha512,
      customSha512: customSha512,
      customHmacSha512: customHmacSha512,
      reflectedCrc32: reflectedCrc32,
      gzipEncode: gzipEncode,
      aes128CbcEncrypt: aes128CbcEncrypt,
      rsaPkcs1v15Encrypt: rsaPkcs1v15Encrypt,
      normalizePath: normalizePath,
      webSignature: webSignature,
      eE2: eE2,
      eE3: eE3,
      dailyNonceAlphabet: dailyNonceAlphabet,
      makeNativeNonce: makeNativeNonce,
      signNative: signNative,
      nativeSignature: nativeSignature,
      encryptReport: encryptReport,
      shareEvent: shareEvent,
      parseShareArgument: parseShareArgument,
      isSignedToday: isSignedToday,
      experienceDelta: experienceDelta,
      REPORT_RSA_N: REPORT_RSA_N,
      REPORT_RSA_E: REPORT_RSA_E,
    });
    return;
  }

  // 主入口分流
  if (typeof $request !== 'undefined') {
    handleCaptureRequest();
  } else {
    runDailyTasks()
      .catch(function (err) {
        const msg = err && err.message ? err.message : String(err);
        console.log('[小黑盒] 任务执行异常: ' + msg);
        $notification.post('🎮 小黑盒签到异常', '执行中断', msg);
      })
      .finally(function () {
        $done();
      });
  }
})();
