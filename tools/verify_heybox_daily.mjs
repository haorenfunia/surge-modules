#!/usr/bin/env node
/**
 * 小黑盒 Surge 模块离线全量验收脚本
 *
 * 覆盖：
 * 1. 纯净 node:vm 沙箱隔离检测（显式屏蔽所有 Node / Web 非 JSC 全局 API）
 * 2. 密码学与签名逐字节对拍：
 *    - MD5 / 标准 SHA-512 / 标准 HMAC-SHA512 / AES-128-CBC / Gzip 对比 Node 原生实现
 *    - webSignature 对拍上游 Cansiny0320/heybox-daily (XiaHouSheng/heybox-core) 参考实现
 *    - signNative 对拍上游 test/fixtures/native-v14.json 全部 24 组样本 + nonceReplay
 *    - encryptReport 反向解包（AES-128-CBC + gunzipSync + RSA-1024 PKCS#1 v1.5 数学等价 & 密钥对实解 + androidBase64 + sid）
 * 3. Surge 端到端全场景模拟（场景 A/B/C/D/E）
 * 4. .sgmodule 与 .js 静态格式校验（LF 换行、参数占位符对应、Raw URL 等）
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const SCRIPT_PATH = path.join(REPO_ROOT, 'modules', 'heybox-daily.js');
const MODULE_PATH = path.join(REPO_ROOT, 'modules', 'HeyboxDailyBonus.sgmodule');

const SCRIPT_SOURCE = fs.readFileSync(SCRIPT_PATH, 'utf8');
const MODULE_SOURCE = fs.readFileSync(MODULE_PATH, 'utf8');

const UPSTREAM_PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDZgjVwAiKTjZ55nG+mW6r3TSU4
ECvNYqDMIS/bhCj2QaH5GI/KZb2TBp+CBvUj9SLFnmJQ0kzHzHoGZCQ88VevCffF7JePGF9cmKQqotlfTKbV4oxV5iLz7JSG6b/Vg7AXtrTolNtWsa8HiB0tI0YClYaQlOXm4UxLeSxQwSFETwIDAQAB
-----END PUBLIC KEY-----`;

// 上游 Cansiny0320/heybox-daily/test/fixtures/native-v14.json 全量 24 组样本 + nonceReplay
const NATIVE_V14_FIXTURE = {
  nativeAppVersion: '1.3.398',
  shaderVersion: '14',
  records: [
    {
      id: 'baseline',
      input: { path: '/account/login_code/', osVersion: '17', debugInfo: 'offline-recovery-probe-1', time: '1793040000', version: '1.3.398' },
      signature: { _time: '1793040000', _rnd: '14:8226521A', hkey: 'BFDB9883', nonce: 'QCEy6EpviiXkYJMovJrjpDhjQEqEJRoq' },
      observed: {
        nonceDay: 20261026,
        eE2hex: '1856075458675943475b58475e5947545877521827470e07070337070737',
        eE3hex: '1e17111d3e11145c510e120107141a085c71032651145c615e01615f421a424871',
        rndHash: '5c6c889958414a53442b3ff032995303a6a777b9702e6bca4ea3a97c1e5089ba524e914c640cd78e78ba87438d295b70f5bf026b1e3d6abbf2b75f7915601496',
      },
    },
    {
      id: 'same-input-repeat',
      input: { path: '/account/login_code/', osVersion: '17', debugInfo: 'offline-recovery-probe-1', time: '1793040000', version: '1.3.398' },
      signature: { _time: '1793040000', _rnd: '14:8226521A', hkey: 'BFDB9883', nonce: 'ZqrFoSYiMkw4DbXDkcFEXFEKoDiwvMQQ' },
      observed: {
        nonceDay: 20261026,
        eE2hex: '1856075458675943475b58475e5947545877521827470e07070337070737',
        eE3hex: '1e17111d3e11145c510e120107141a085c71032651145c615e01615f421a424871',
        rndHash: '5c6c889958414a53442b3ff032995303a6a777b9702e6bca4ea3a97c1e5089ba524e914c640cd78e78ba87438d295b70f5bf026b1e3d6abbf2b75f7915601496',
      },
    },
    {
      id: 'code-request',
      input: { path: '/account/get_login_code/', osVersion: '17', debugInfo: '0123456789abcdef0123456789abcdef', time: '1793052345', version: '1.3.398' },
      signature: { _time: '1793052345', _rnd: '14:DBE8F71C', hkey: 'E9CA35E1', nonce: 'LjqjYjYZxqqbd4QSK5ZjLyZvxb4K5hbb' },
      observed: {
        nonceDay: 20261026,
        eE2hex: '185607545867594347505277685b47505e5768544753524706472704076705047702',
        eE3hex: '414051424a214701717e105112155a1741614356314447017a486113121a141761015e11425f417e49',
        rndHash: 'c91d7cf92ad6156f106fe0687776c5ebea1c58c36ee220bde414cb9c531224539a38788f48121ddd4a184dff9b417c342bd074fe4f174f741cad7d4c93f97383',
      },
    },
    {
      id: 'sign-state',
      input: { path: '/task/sign_v4/get_sign_state', osVersion: '17', debugInfo: 'offline-recovery-probe-1', time: '1793040000', version: '1.3.398' },
      signature: { _time: '1793040000', _rnd: '14:5E536571', hkey: '29FAAC1E', nonce: '4jSMSjXkZXLvQhxjL5LRFhYdvLY6wSCr' },
      observed: {
        nonceDay: 20261026,
        eE2hex: '184327445c47445e47596857031847524347445e475968074356775206470e04370307370707',
        eE3hex: '1e17111d3e11145c510e120107141a085c71032651145c615e01615f421a424871',
        rndHash: '4b75b9b85b344a797d219845916166fc535b232e6c025e5f4469a0833c91fd3318f5e1135edef58866f7e6526cb0b783b1a0d03729e25a72dacd14fec583fd6e',
      },
    },
    {
      id: 'sign-task',
      input: { path: '/task/sign_v3/sign', osVersion: '14', debugInfo: 'offline-recovery-probe-1', time: '1793052346', version: '1.3.398' },
      signature: { _time: '1793052346', _rnd: '14:C5A4AF31', hkey: 'ACDCF3BB', nonce: 'ZbohCFpkjxkwCLJQiMc5cxQrJKywhM6C' },
      observed: {
        nonceDay: 20261026,
        eE2hex: '184327445c47445e475968570418075e505706472704076705047701',
        eE3hex: '1e17111d3e11145c510e120107141a085c71032651145c615e45615f421a424871',
        rndHash: 'e6f28452bf30dffd959b24041228e91253accfaef615f8885859351f9930cc3928ec638d6fe905069f078a7a42587f4ad35946bc79f32b6e93a2c8c5b48d45ea',
      },
    },
    {
      id: 'model-ignored',
      input: { path: '/account/login_code/', osVersion: '17', debugInfo: 'offline-recovery-probe-1', time: '1793040000', version: '1.3.398' },
      signature: { _time: '1793040000', _rnd: '14:8226521A', hkey: 'BFDB9883', nonce: 'dpjiQJFcQSLCpcJhLMkYLbrKJKpkobFD' },
      observed: {
        nonceDay: 20261026,
        eE2hex: '1856075458675943475b58475e5947545877521827470e07070337070737',
        eE3hex: '1e17111d3e11145c510e120107141a085c71032651145c615e01615f421a424871',
        rndHash: '5c6c889958414a53442b3ff032995303a6a777b9702e6bca4ea3a97c1e5089ba524e914c640cd78e78ba87438d295b70f5bf026b1e3d6abbf2b75f7915601496',
      },
    },
    {
      id: 'account-ignored',
      input: { path: '/account/login_code/', osVersion: '17', debugInfo: 'offline-recovery-probe-1', time: '1793040000', version: '1.3.398' },
      signature: { _time: '1793040000', _rnd: '14:8226521A', hkey: 'BFDB9883', nonce: '5iFiRpph6J5wwJcrcQoE4hdLdYDvhKLq' },
      observed: {
        nonceDay: 20261026,
        eE2hex: '1856075458675943475b58475e5947545877521827470e07070337070737',
        eE3hex: '1e17111d3e11145c510e120107141a085c71032651145c615e01615f421a424871',
        rndHash: '5c6c889958414a53442b3ff032995303a6a777b9702e6bca4ea3a97c1e5089ba524e914c640cd78e78ba87438d295b70f5bf026b1e3d6abbf2b75f7915601496',
      },
    },
    {
      id: 'changed-os',
      input: { path: '/account/login_code/', osVersion: '14', debugInfo: 'offline-recovery-probe-1', time: '1793040000', version: '1.3.398' },
      signature: { _time: '1793040000', _rnd: '14:C730D217', hkey: 'BFDB9883', nonce: 'RSMcrSiFXhcdZZKi6E4R5YhSwycLqjDh' },
      observed: {
        nonceDay: 20261026,
        eE2hex: '1856075458675943475b58475e5947545877521827470e07070337070737',
        eE3hex: '1e17111d3e11145c510e120107141a085c71032651145c615e45615f421a424871',
        rndHash: '132ad90a82adf0ea1cef76f438d47abbb3294216f5b19e29b75e574c900c8a3e9d84003b31c5f75c072a22b162833b8c5da22e90792bc0921e56f0c2d5f40258',
      },
    },
    {
      id: 'changed-version',
      input: { path: '/account/login_code/', osVersion: '17', debugInfo: 'offline-recovery-probe-1', time: '1793040000', version: '1.3.399' },
      signature: { _time: '1793040000', _rnd: '14:97BFB1B1', hkey: 'BFDB9883', nonce: 'kopRk5RkYDivk5Dqxj5ypvbKhoRZikvR' },
      observed: {
        nonceDay: 20261026,
        eE2hex: '1856075458675943475b58475e5947545877521827470e07070337070737',
        eE3hex: '1e17111d3e11145c510e120107141a085c71032651145c615e01615f421a424861',
        rndHash: 'eae898a7797da82fd477f9f4459766ea162b77aabc665fe881d898c0b1a5714d800bae4da709bb4ea4cb64273cd798847f130a2a2e62fa21e4914dcd86f1bd15',
      },
    },
    {
      id: 'utc-boundary-before',
      input: { path: '/account/login_code/', osVersion: '17', debugInfo: 'offline-recovery-probe-1', time: '1793059199', version: '1.3.398' },
      signature: { _time: '1793059199', _rnd: '14:F39300A9', hkey: '76737B6E', nonce: 'vyxjwJwbDFpiwDxoyKhoiExcK5X5EyhF' },
      observed: {
        nonceDay: 20261026,
        eE2hex: '1856075458675943475b58475e5947545877521827470e07070227060e27',
        eE3hex: '1e17111d3e11145c510e120107141a085c71032651145c615e01615f421a424871',
        rndHash: 'e6a752c5156948ee21192ddee6a60576998b9df614281ffa64f7ea19dbe44733c87af21f142412ee90f4eaf8ab739c9cab5898fa32caf9a279cd8d63326f1afe',
      },
    },
    {
      id: 'utc-boundary-after',
      input: { path: '/account/login_code/', osVersion: '17', debugInfo: 'offline-recovery-probe-1', time: '1793059200', version: '1.3.398' },
      signature: { _time: '1793059200', _rnd: '14:975689F6', hkey: '411DDEDA', nonce: 'cxKTkddLksyLiKcYFe77yZrejR7TM6zd' },
      observed: {
        nonceDay: 20261027,
        eE2hex: '1856075458675943475b58475e5947545877521827470e07070227050737',
        eE3hex: '1e17111d3e11145c510e120107141a085c71032651145c615e01615f421a424871',
        rndHash: '02c30f7b6eab34cbb3b4145f5118ca808d8f22a2bf5b751884ab8244ae3876df76dc5e7c5404320336628cd245bb643608f9715b639adca9d9f39523479b94dd',
      },
    },
    {
      id: 'ascii-127',
      input: { path: '/account/login_code/', osVersion: '17', debugInfo: 'a'.repeat(127), time: '1793040000', version: '1.3.398' },
      signature: { _time: '1793040000', _rnd: '14:D0F36597', hkey: '13F53E60', nonce: 'FkMxwyqqwLrqQjQpvFjkqYJ4wJoqcpkp' },
      observed: {
        nonceDay: 20261026,
        eE2hex: '1856075458675943475b58475e5947545877521827470e07070337070737',
        eE3hex: '101061101e611010611e106110105a101061101e611010611e106110105a101061101e611010611e106110105a101061101e611010611e106110105a101061101e611010611e106110105a101061101e611010611e106110105a101061101e611010611e106110105a101061101e611010611e106110105a101061101e6110',
        rndHash: '83ddb9adc955af0befaa8104bc9dfdf159eb7647f008801ad79e0bce3a5756d04ae1b533d6c56a7feff800139fe3ef0d0da7b5ecc35ca7daaa5ad85f31c0b3a7',
      },
    },
    {
      id: 'ascii-128',
      input: { path: '/account/login_code/', osVersion: '17', debugInfo: 'a'.repeat(128), time: '1793040000', version: '1.3.398' },
      signature: { _time: '1793040000', _rnd: '14:D0F36597', hkey: '867A416C', nonce: 'DLQoSMYYiYDwEECLXchdJqEy5XZQ4LXk' },
      observed: {
        nonceDay: 20261026,
        eE2hex: '1856075458675943475b58475e5947545877521827470e07070337070737',
        eE3hex: '101061101e611010611e106110105a101061101e611010611e106110105a101061101e611010611e106110105a101061101e611010611e106110105a101061101e611010611e106110105a101061101e611010611e106110105a101061101e611010611e106110105a101061101e611010611e106110105a101061101e6110',
        rndHash: '83ddb9adc955af0befaa8104bc9dfdf159eb7647f008801ad79e0bce3a5756d04ae1b533d6c56a7feff800139fe3ef0d0da7b5ecc35ca7daaa5ad85f31c0b3a7',
      },
    },
    {
      id: 'ascii-long',
      input: { path: '/account/login_code/', osVersion: '17', debugInfo: 'b'.repeat(260), time: '1793040000', version: '1.3.398' },
      signature: { _time: '1793040000', _rnd: '14:E3A3AD65', hkey: '2FAF1F38', nonce: 'vdRJCZKhdwSjCDMMYSDk4DSpwqjc4bdx' },
      observed: {
        nonceDay: 20261026,
        eE2hex: '1856075458675943475b58475e5947545877521827470e07070337070737',
        eE3hex: '13135113125113135112135113131a13135113125113135112135113131a13135113125113135112135113131a13135113125113135112135113131a13135113125113135112135113131a13135113125113135112135113131a13135113125113135112135113131a13135113125113135112135113131a13135113125113',
        rndHash: '663a792540d7c9b873ee21447fbc1e27a7c3406429f2083ae5d1d43ed31f21297b6bdc5a0002417c9f98f9302a703d385deef01ace04bebfb483bdd0dfe51944',
      },
    },
    {
      id: 'unicode',
      input: { path: '/account/login_code/', osVersion: '17', debugInfo: '测试设备αβ🤖', time: '1793040000', version: '1.3.398' },
      signature: { _time: '1793040000', _rnd: '14:1C77517D', hkey: 'A0C6467B', nonce: 'hQkv5RbbDoEcooS4XCwZXcjcFYQCLrDZ' },
      observed: {
        nonceDay: 20261026,
        eE2hex: '1856075458675943475b58475e5947545877521827470e07070337070737',
        eE3hex: '174441192621195f110e55013f401a430101554261014011565f414849',
        rndHash: 'e8d5586715560fda103632d7bb11455b904bb7bf34866c72e80d09e1a02cd5c1c6afd3a999eada87c5428d3b56b0d10a642faf31db4c9cae351bd1cb4bf4c9ef',
      },
    },
    {
      id: 'empty-debug',
      input: { path: '/account/login_code/', osVersion: '17', debugInfo: '', time: '1793040000', version: '1.3.398' },
      signature: { _time: '1793040000', _rnd: '14:D782664B', hkey: 'A4182B3E', nonce: 'Q46SyREr4ZjhrSFbKdcD6yRLqpDjMSKZ' },
      observed: {
        nonceDay: 20261026,
        eE2hex: '1856075458675943475b58475e5947545877521827470e07070337070737',
        eE3hex: '4001615f5611424871',
        rndHash: '4b8aba1064c4d35a22184c558de76ae300b2d070656e6388a89d1dc49d6340fb4b4db30636276b5b7e3a653e5b1c64eb1208f1481de49eb85423760afb17398a',
      },
    },
    {
      id: 'leading-zero-hkey',
      input: { path: '/account/login_code/', osVersion: '17', debugInfo: 'leading-zero-hkey-5', time: '1793040000', version: '1.3.398' },
      signature: { nonce: 'MqCiCd5kophLy4cjciZr5CCvXLiD4dSj', hkey: '2617E97', _rnd: '14:1D66A515', _time: '1793040000' },
      observed: {
        nonceDay: 20261026,
        eE2hex: '1856075458675943475b58475e5947545877521827470e07070337070737',
        eE3hex: '1d1461153e11165c510e03015c195a140821445e01405f4122426149',
        rndHash: '39b492018f185dceb62212b0b718c748cc24b775666c6400cc1b945b82c13d4fff65084c5b2f6dbfd6cb9e66087dfc8a921f737f5ea6c6f03d1f402f274be011',
      },
    },
    {
      id: 'leading-zero-_rnd',
      input: { path: '/account/login_code/', osVersion: '17', debugInfo: 'leading-zero-_rnd-18', time: '1793040000', version: '1.3.398' },
      signature: { nonce: 'LkDZLC5pkwyXRp4qjwR4ZhbFyibShckx', hkey: '1FADF5B9', _rnd: '14:EC30FD1', _time: '1793040000' },
      observed: {
        nonceDay: 20261026,
        eE2hex: '1856075458675943475b58475e5947545877521827470e07070337070737',
        eE3hex: '1d1461153e11165c510e03015c2e1a1f1521407a61014011565f414849',
        rndHash: '0a172b47deb1be10516deae09d3469c65de68fe3ce2598997f11b368d70c756423ec84514729d5536e930bab11d2598890115b4eba0cf46e65d5f03354a88775',
      },
    },
    {
      id: 'zero-transform-branches',
      input: { path: '/7q/', osVersion: '17', debugInfo: '7q7q7q7q7q7q7q7q7q7q7q7q7q7q7q', time: '1793040000', version: '1.3.398' },
      signature: { nonce: 'bZZxqDddcySLripK4SoyRCkk6ZhkKMCr', hkey: 'A947844D', _rnd: '14:BB7FAC0D', _time: '1793040000' },
      observed: {
        nonceDay: 20261026,
        eE2hex: '1847271806470e04370307370707',
        eE3hex: '015e015e5a61015e015e0161015e5a5e0161015e015e01615a5e015e015a4001615f5611424871',
        rndHash: 'ecd6da504c3217b6bf9bc59965be98a587ae7ef238263c7a214d57adcf4b3a83bbca3bed8f3a4a5e2351bb035ebf47480bf6eb875963466a3ec0ebf23bd7dc1c',
      },
    },
    {
      id: 'path-127',
      input: { path: '/' + 'p'.repeat(126), osVersion: '17', debugInfo: 'offline-recovery-probe-1', time: '1793040000', version: '1.3.398' },
      signature: { nonce: 'KoMhoipLvR6E4qx5cvk4bdcDKCQdcYho', hkey: 'C5E04D1B', _rnd: '14:B0BB8FBF', _time: '1793040000' },
      observed: {
        nonceDay: 20261026,
        eE2hex: '18473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747',
        eE3hex: '1e17111d3e11145c510e120107141a085c71032651145c615e01615f421a424871',
        rndHash: '15fcfc11af8526d91ce72d3fc22cdde132ccdb26f9bf0a508de2053d419443b5202f33a5e2e949f08a0fadc77e7e15f7def3165979c87da1b1849ed44fb2ee15',
      },
    },
    {
      id: 'path-128',
      input: { path: '/' + 'p'.repeat(127), osVersion: '17', debugInfo: 'offline-recovery-probe-1', time: '1793040000', version: '1.3.398' },
      signature: { nonce: 'QyjcScx4qFLhRiQMhr5FqbFhqRqiox4E', hkey: '3D1239CF', _rnd: '14:B0BB8FBF', _time: '1793040000' },
      observed: {
        nonceDay: 20261026,
        eE2hex: '18473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747473747',
        eE3hex: '1e17111d3e11145c510e120107141a085c71032651145c615e01615f421a424871',
        rndHash: '15fcfc11af8526d91ce72d3fc22cdde132ccdb26f9bf0a508de2053d419443b5202f33a5e2e949f08a0fadc77e7e15f7def3165979c87da1b1849ed44fb2ee15',
      },
    },
    {
      id: 'utf8-at-byte-limit',
      input: { path: '/account/login_code/', osVersion: '17', debugInfo: '测'.repeat(43), time: '1793040000', version: '1.3.398' },
      signature: { nonce: 'rhEq6YjKYLDojCL5wMbyDYF5yiiRKYDM', hkey: '41C4299C', _rnd: '14:46C6C248', _time: '1793040000' },
      observed: {
        nonceDay: 20261026,
        eE2hex: '1856075458675943475b58475e5947545877521827470e07070337070737',
        eE3hex: '174441174e4117444102444117445a174441174e4117444102444117445a174441174e4117444102444117445a174441174e4117444102444117445a174441174e4117444102444117445a174441174e4117444102444117445a174441174e4117444102444117445a174441174e4117444102444117445a174441174e4117',
        rndHash: 'fa27ba9d03a5b7af16b431d839105e52458ca5020dcfbf73fcd8825784bc5f7be2e855269eb4a79fc0d7276a2137604da1753dbfa896c3a5f59d8c079403f5c2',
      },
    },
    {
      id: 'next-month',
      input: { path: '/account/login_code/', osVersion: '17', debugInfo: 'offline-recovery-probe-1', time: '1793491200', version: '1.3.398' },
      signature: { nonce: 'SbochjRcWK4KZIDp3apoK4Lpab4R5qqP', hkey: '9F507364', _rnd: '14:513D2DA7', _time: '1793491200' },
      observed: {
        nonceDay: 20261101,
        eE2hex: '1856075458675943475b58475e5947545877521827470e07030e27050737',
        eE3hex: '1e17111d3e11145c510e120107141a085c71032651145c615e01615f421a424871',
        rndHash: '719bf53d70ec5560d3f096b619efd85899a209d72f7f85cd9c8c0169099bee9b8250b538812869a78fb325571bb0c171762fbbeca5a8835eda6381515d2ff422',
      },
    },
    {
      id: 'next-year',
      input: { path: '/account/login_code/', osVersion: '17', debugInfo: 'offline-recovery-probe-1', time: '1798761600', version: '1.3.398' },
      signature: { nonce: 'ANZSyAmM9NZyZrA0yzlN8S8EzyVlLmLr', hkey: '70810D41', _rnd: '14:51A3CE0D', _time: '1798761600' },
      observed: {
        nonceDay: 20270101,
        eE2hex: '1856075458675943475b58475e5947545877521827470e37470127010737',
        eE3hex: '1e17111d3e11145c510e120107141a085c71032651145c615e01615f421a424871',
        rndHash: '1505e8063381b39d60911794ca367d3098e4f624666cf94081a3f23dbb9831e4dc3534e116726c891a3f4600b81ac80612aee34e30d0b06eec2e24bad2d22008',
      },
    },
  ],
  nonceReplay: {
    timeSeconds: '1793040000',
    dateKey: 20261026,
    alphabet: 'hovCJQX4bipwDKRY5cjqxELSZ6dkryFM',
    indices: [14, 13, 11, 11, 25, 3, 5, 20, 26, 19, 23, 18, 20, 31, 29, 0, 11, 22, 20, 24, 12, 13, 28, 28, 12, 13, 24, 13, 20, 3, 22, 30],
    expected: 'RKww6CQxdqSjxMyhwLxZDKrrDKZKxCLF',
  },
};

// 严格纯净沙箱构造器：显式屏蔽全部非 Surge JSC API
const FORBIDDEN_GLOBALS = [
  'Buffer', 'process', 'require', 'module', 'exports', '__dirname', '__filename',
  'TextEncoder', 'TextDecoder', 'URL', 'URLSearchParams', 'crypto', 'fetch',
  'AbortController', 'btoa', 'atob', 'Headers', 'Request', 'Response', 'FormData',
];

function createPureSurgeSandbox(overrides = {}) {
  const logs = [];
  const notifications = [];
  const delays = [];
  const store = overrides.store || new Map();
  let doneCalled = false;
  let doneArgs = null;
  let resolveDone;
  const donePromise = new Promise((resolve) => { resolveDone = resolve; });

  const rawHttpClient = overrides.$httpClient || {
    get: () => { throw new Error('Unexpected $httpClient.get'); },
    post: () => { throw new Error('Unexpected $httpClient.post'); },
  };
  let httpRequestCount = 0;
  const wrappedHttpClient = {
    get: (opts, cb) => {
      assert.equal(opts && opts.policy, 'DIRECT', `$httpClient.get 必须携带 policy: 'DIRECT' (${opts && opts.url})`);
      httpRequestCount++;
      return rawHttpClient.get(opts, cb);
    },
    post: (opts, cb) => {
      assert.equal(opts && opts.policy, 'DIRECT', `$httpClient.post 必须携带 policy: 'DIRECT' (${opts && opts.url})`);
      httpRequestCount++;
      return rawHttpClient.post(opts, cb);
    },
  };

  const sandbox = {
    console: {
      log: (...args) => logs.push(args.map(String).join(' ')),
      warn: (...args) => logs.push(args.map(String).join(' ')),
      error: (...args) => logs.push(args.map(String).join(' ')),
    },
    setTimeout: (fn, ms) => {
      delays.push(ms);
      if (overrides.fastTimer !== false) {
        queueMicrotask(fn);
        return 1;
      }
      return globalThis.setTimeout(fn, ms);
    },
    clearTimeout: () => {},
    $persistentStore: {
      read: (key) => (store.has(key) ? store.get(key) : null),
      write: (val, key) => { store.set(key, String(val)); return true; },
    },
    $notification: {
      post: (title, subtitle, body) => {
        notifications.push({ title, subtitle, body });
      },
    },
    $httpClient: wrappedHttpClient,
    $done: (val) => {
      doneCalled = true;
      doneArgs = val;
      resolveDone(val);
    },
  };

  if ('$request' in overrides) sandbox.$request = overrides.$request;
  if ('$argument' in overrides) sandbox.$argument = overrides.$argument;
  if ('__HEYBOX_TEST_HOOK__' in overrides) sandbox.__HEYBOX_TEST_HOOK__ = overrides.__HEYBOX_TEST_HOOK__;

  // 显式将所有禁用全局属性设为 undefined，确保无法访问宿主或原型链
  for (const name of FORBIDDEN_GLOBALS) {
    sandbox[name] = undefined;
  }

  const context = vm.createContext(sandbox);
  return {
    context,
    logs,
    notifications,
    delays,
    store,
    donePromise,
    isDone: () => doneCalled,
    getDoneArgs: () => doneArgs,
    getHttpRequestCount: () => httpRequestCount,
  };
}

function loadApiInPureSandbox() {
  let api = null;
  const env = createPureSurgeSandbox({
    __HEYBOX_TEST_HOOK__: (exported) => { api = exported; },
  });
  vm.runInContext(SCRIPT_SOURCE, env.context, { filename: 'modules/heybox-daily.js' });
  assert.ok(api, '测试钩子应成功导出内部函数');
  return api;
}

// 上游 src/signature.ts 原版参考实现（用 Node crypto 对拍）
function upstreamWebSignature(p, time, nonce) {
  const alphabet = 'AB45STUVWZEFGJ6CH01D237IXYPQRKLMN89';
  const md5 = (v) => crypto.createHash('md5').update(v).digest('hex');
  const mapChars = (text, chars) => [...text].map((c) => chars[c.charCodeAt(0) % chars.length]).join('');
  const double = (n) => (n & 128 ? ((n << 1) ^ 27) & 255 : n << 1);
  const triple = (n) => double(n) ^ n;
  const k = (n) => triple(double(n));
  const c = (n) => k(triple(double(n)));
  const s = (n) => c(n) ^ k(n) ^ triple(n);
  const normPath = `/${p.split('/').filter(Boolean).join('/')}/`;
  const parts = [mapChars(String(time + 1), alphabet.slice(0, -2)), mapChars(normPath, alphabet), mapChars(nonce, alphabet)];
  let mixed = '';
  for (let i = 0; i < Math.max(...parts.map((x) => x.length)); i++) {
    for (const part of parts) mixed += part[i] ?? '';
  }
  const digest = md5(mixed.slice(0, 20));
  const input = [...digest.slice(-6)].map((ch) => ch.charCodeAt(0));
  const transforms = [s, c, k, triple];
  let total = input.slice(4).reduce((sum, n) => sum + n, 0);
  for (let row = 0; row < 4; row++) {
    total += input.slice(0, 4).reduce((n, val, col) => n ^ transforms[(col - row + 4) % 4](val), 0);
  }
  return { hkey: mapChars(digest.slice(0, 5), alphabet.slice(0, -4)) + String(total % 100).padStart(2, '0'), _time: String(time), nonce };
}

function makeTaskListPayload({ userid = '12345678', nickname = '测试盒友', exp = 120, level = 5, maxExp = 200, coin = 50, battery = 10, shareStates = { '1': 'waiting', '19': 'waiting', '31': 'waiting' } } = {}) {
  return {
    status: 'ok',
    result: {
      user: {
        userid,
        username: nickname,
        battery,
        level_info: { exp, level, max_exp: maxExp, coin },
      },
      task_list: [
        {
          title: '每日任务',
          tasks: [
            { title: '每日签到', state: 'waiting' },
            { title: '分享帖子', state: shareStates['1'], report_extra: { task_id: '1' } },
            { title: '分享游戏', state: shareStates['19'], report_extra: { task_id: '19' } },
            { title: '分享游戏评价', state: shareStates['31'], report_extra: { task_id: '31' } },
          ],
        },
      ],
    },
  };
}

function todayUtc8Day() {
  return Math.floor((Date.now() / 1000 + 8 * 3600) / 86400);
}

// ============================================================================
// 开始逐项验收
// ============================================================================

async function main() {
  const passed = [];

  // --------------------------------------------------------------------------
  // 1. 静态检查与 .sgmodule 校验
  // --------------------------------------------------------------------------
  assert.ok(!MODULE_SOURCE.includes('\r\n'), 'HeyboxDailyBonus.sgmodule 必须为 LF 换行');
  assert.ok(!SCRIPT_SOURCE.includes('\r\n'), 'heybox-daily.js 必须为 LF 换行');

  const expectedRawJsUrl = 'https://raw.githubusercontent.com/haorenfunia/surge-modules/main/modules/heybox-daily.js';
  const argLineMatch = MODULE_SOURCE.match(/^#!arguments=(.+)$/m);
  assert.ok(argLineMatch, '.sgmodule 缺少 #!arguments 声明');
  const declaredArgs = argLineMatch[1].split(',').map((seg) => seg.split(':')[0].trim());
  const placeholderMatches = [...MODULE_SOURCE.matchAll(/\{\{\{([^}]+)\}\}\}/g)].map((m) => m[1].trim());
  assert.deepEqual(
    [...new Set(placeholderMatches)].sort(),
    [...new Set(declaredArgs)].sort(),
    '.sgmodule 中 #!arguments 与 {{{...}}} 占位符必须一一对应'
  );
  const scriptPathMatches = [...MODULE_SOURCE.matchAll(/script-path=([^\s,]+)/g)].map((m) => m[1]);
  assert.equal(scriptPathMatches.length, 2, '.sgmodule 应包含 2 条 script-path');
  for (const url of scriptPathMatches) {
    assert.equal(url, expectedRawJsUrl, `script-path 必须指向 ${expectedRawJsUrl}`);
  }
  assert.match(MODULE_SOURCE, /^\[MITM\]\n\{\{\{禁用MITM\}\}\} = %APPEND% api\.xiaoheihe\.cn$/m, 'MITM 配置格式应严格匹配');

  // 确认源码中未出现禁用运行库调用
  const codeWithoutComments = SCRIPT_SOURCE.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  for (const forbidden of ['require(', 'Buffer.', 'TextEncoder', 'TextDecoder', 'URLSearchParams', 'new URL(', 'fetch(', 'AbortController', 'btoa(', 'atob(', 'process.', 'crypto.']) {
    assert.ok(!codeWithoutComments.includes(forbidden), `源码中禁止出现 ${forbidden}`);
  }
  passed.push('1. .sgmodule 静态校验 & LF 换行 & 零禁用 API 扫描');

  // --------------------------------------------------------------------------
  // 2. 纯净沙箱装载 & 基础密码学原语逐字节对拍
  // --------------------------------------------------------------------------
  const api = loadApiInPureSandbox();

  // MD5 对拍
  for (const sample of ['', 'a', 'abc', 'message digest', '测试中文🚀emoji', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), 'a'.repeat(200)]) {
    assert.equal(api.md5Hex(sample), crypto.createHash('md5').update(sample, 'utf8').digest('hex'), `MD5 不匹配: ${sample.slice(0, 16)}`);
  }

  // 标准 SHA-512 & HMAC-SHA512 对拍
  for (const sample of ['', 'abc', 'a'.repeat(111), 'a'.repeat(112), 'a'.repeat(128), '测试UTF-8αβ🤖']) {
    const gotHash = Buffer.from(api.stdSha512(api.utf8Encode(sample))).toString('hex');
    const expHash = crypto.createHash('sha512').update(sample, 'utf8').digest('hex');
    assert.equal(gotHash, expHash, `标准 SHA-512 不匹配: ${sample.slice(0, 16)}`);
  }
  for (const keyStr of ['short', 'LFEJGJJOKCEHODNMNFIKKONFBKIHJFKB', 'k'.repeat(128), 'k'.repeat(150)]) {
    const msg = 'path/1793040000/测试设备αβ🤖';
    const gotHmac = Buffer.from(api.stdHmacSha512(api.utf8Encode(keyStr), api.utf8Encode(msg))).toString('hex');
    const expHmac = crypto.createHmac('sha512', Buffer.from(keyStr, 'utf8')).update(msg, 'utf8').digest('hex');
    assert.equal(gotHmac, expHmac, `标准 HMAC-SHA512 不匹配 (keyLen=${keyStr.length})`);
  }

  // Gzip 对拍（gunzipSync 无损还原，包括空串、短 JSON、Unicode 与超长数据）
  for (const raw of ['', '{}', JSON.stringify({ events: [{ msg: '你好世界🤖', n: 42 }] }), 'x'.repeat(70000)]) {
    const gz = Buffer.from(api.gzipEncode(api.utf8Encode(raw)));
    const unzipped = zlib.gunzipSync(gz).toString('utf8');
    assert.equal(unzipped, raw, `Gzip 反向解压不匹配 (len=${raw.length})`);
  }

  // AES-128-CBC 对拍 Node createCipheriv & createDecipheriv
  const testIv = Buffer.from('abcdefghijklmnop', 'ascii');
  for (const len of [0, 1, 15, 16, 17, 31, 32, 129]) {
    const key = crypto.randomBytes(8).toString('hex');
    const plain = crypto.randomBytes(len);
    const gotEnc = Buffer.from(api.aes128CbcEncrypt(new Uint8Array(plain), api.utf8Encode(key), new Uint8Array(testIv)));
    const nodeCipher = crypto.createCipheriv('aes-128-cbc', Buffer.from(key, 'ascii'), testIv);
    const expEnc = Buffer.concat([nodeCipher.update(plain), nodeCipher.final()]);
    assert.equal(gotEnc.toString('hex'), expEnc.toString('hex'), `AES-128-CBC 密文不匹配 (len=${len})`);
  }

  // Form URL 编码对拍 URLSearchParams
  const formCases = { a: '1 2', b: 'x+y/z=\n', c: 'Asia/Shanghai', d: '中文!~*()' };
  assert.equal(api.encodeForm(formCases), new URLSearchParams(formCases).toString(), 'encodeForm 必须与 URLSearchParams 逐字节一致');

  passed.push('2. 纯净沙箱 + 基础密码学（MD5 / SHA-512 / HMAC-SHA512 / Gzip / AES-128-CBC / Form）对拍');

  // --------------------------------------------------------------------------
  // 3. webSignature 对拍上游 src/signature.ts
  // --------------------------------------------------------------------------
  const webCases = [
    ['/task/list_v2/', 1793040000, '0123456789ABCDEF0123456789ABCDEF'],
    ['/account/data_report/', 1793052345, 'FEDCBA9876543210FEDCBA9876543210'],
    ['/bbs/app/feeds', 1700000000, 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'],
    ['/game/all_recommend/v2', 1798761600, '9F8E7D6C5B4A39281706F5E4D3C2B1A0'],
    ['//game/comment/share_data//', 1793059199, '1234567890ABCDEF1234567890ABCDEF'],
  ];
  for (const [p, t, n] of webCases) {
    assert.deepEqual({ ...api.webSignature(p, t, n) }, upstreamWebSignature(p, t, n), `webSignature 不匹配: ${p}`);
  }
  passed.push(`3. webSignature 对拍上游参考实现（${webCases.length} 组向量 100% 匹配）`);

  // --------------------------------------------------------------------------
  // 4. signNative 对拍上游 test/fixtures/native-v14.json 全部 24 组样本
  // --------------------------------------------------------------------------
  for (const rec of NATIVE_V14_FIXTURE.records) {
    const eE2Hex = api.bytesToHex(api.eE2(rec.input.path + rec.input.time));
    const eE3Hex = api.bytesToHex(api.eE3(rec.input.debugInfo + rec.input.osVersion + rec.input.version));
    assert.equal(eE2Hex, rec.observed.eE2hex, `eE2 不匹配 [${rec.id}]`);
    assert.equal(eE3Hex, rec.observed.eE3hex, `eE3 不匹配 [${rec.id}]`);

    const rndHashHex = api.bytesToHex(
      api.customHmacSha512(
        api.eE2(rec.input.path + rec.input.time),
        api.eE3(rec.input.debugInfo + rec.input.osVersion + rec.input.version)
      )
    );
    assert.equal(rndHashHex, rec.observed.rndHash, `customHmacSha512 rndHash 不匹配 [${rec.id}]`);

    const sig = api.signNative(rec.input);
    assert.equal(sig._time, rec.signature._time, `_time 不匹配 [${rec.id}]`);
    assert.equal(sig.hkey, rec.signature.hkey, `hkey 不匹配 [${rec.id}]`);
    assert.equal(sig._rnd, rec.signature._rnd, `_rnd 不匹配 [${rec.id}]`);

    const dailyAlphabet = api.dailyNonceAlphabet(rec.input.time);
    assert.equal(sig.nonce.length, 32, `nonce 长度应为 32 [${rec.id}]`);
    for (const ch of sig.nonce) {
      assert.ok(dailyAlphabet.includes(ch), `生成 nonce 字符 ${ch} 不在每日字符集内 [${rec.id}]`);
    }
    for (const ch of rec.signature.nonce) {
      assert.ok(dailyAlphabet.includes(ch), `上游样本 nonce 字符 ${ch} 应属于每日字符集 [${rec.id}]`);
    }
  }

  // nonceReplay 精确回放校验
  assert.equal(api.dailyNonceAlphabet(NATIVE_V14_FIXTURE.nonceReplay.timeSeconds), NATIVE_V14_FIXTURE.nonceReplay.alphabet);
  let idxCursor = 0;
  const replayedNonce = api.makeNativeNonce(NATIVE_V14_FIXTURE.nonceReplay.timeSeconds, () => NATIVE_V14_FIXTURE.nonceReplay.indices[idxCursor++]);
  assert.equal(replayedNonce, NATIVE_V14_FIXTURE.nonceReplay.expected, 'nonceReplay 精确回放不匹配');

  passed.push(`4. signNative 对拍上游 native-v14.json 全部 ${NATIVE_V14_FIXTURE.records.length} 组样本 + nonceReplay 100% 匹配`);

  // --------------------------------------------------------------------------
  // 5. encryptReport 反向解包 + RSA-1024 PKCS#1 v1.5 数学等价 & 密钥对实解校验
  // --------------------------------------------------------------------------
  const pubJwk = crypto.createPublicKey(UPSTREAM_PUBLIC_KEY_PEM).export({ format: 'jwk' });
  const expectedN = BigInt('0x' + Buffer.from(pubJwk.n, 'base64url').toString('hex'));
  const expectedE = BigInt('0x' + Buffer.from(pubJwk.e, 'base64url').toString('hex'));
  assert.equal(api.REPORT_RSA_N, expectedN, 'RSA-1024 公钥模数 N 必须与上游 SPKI 公钥逐位一致');
  assert.equal(api.REPORT_RSA_E, expectedE, 'RSA-1024 公钥指数 E 必须与上游 SPKI 公钥逐位一致');

  // 5a. 用新生成的 RSA-1024 密钥对实测：纯 JS PKCS#1 v1.5 加密 -> Node privateDecrypt 无损还原
  const testPair = crypto.generateKeyPairSync('rsa', { modulusLength: 1024 });
  const testJwk = testPair.publicKey.export({ format: 'jwk' });
  const testN = BigInt('0x' + Buffer.from(testJwk.n, 'base64url').toString('hex'));
  const testE = BigInt('0x' + Buffer.from(testJwk.e, 'base64url').toString('hex'));
  const sampleAesKey = '0123456789abcdef';
  const rsaCipher = Buffer.from(api.rsaPkcs1v15Encrypt(api.utf8Encode(sampleAesKey), testN, testE, 128));
  assert.equal(rsaCipher.length, 128);
  const rsaDecrypted = crypto.privateDecrypt(
    { key: testPair.privateKey, padding: crypto.constants.RSA_PKCS1_PADDING },
    rsaCipher
  );
  assert.equal(rsaDecrypted.toString('utf8'), sampleAesKey, 'Node privateDecrypt 应无损还原纯 JS RSA-1024 PKCS#1 v1.5 密文');

  // 5b. 验证上游公钥下 encryptReport 的 data / key / sid / androidBase64
  const sampleSessionId = api.randomUUID();
  assert.match(sampleSessionId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  const sampleEvents = [
    api.shareEvent('show', { src: 'link', link_id: '987654', h_src: 'feed_home' }, sampleSessionId, 1793040000),
    api.shareEvent('tap', { src: 'game_detail', app_id: '730', h_src: 'recommend' }, sampleSessionId, 1793040001),
    api.shareEvent('success', { src: 'game_comment', link_id: '555666' }, sampleSessionId, 1793040003),
  ];
  const fixedAesKey = 'a1b2c3d4e5f60718';
  const fixedPs = (len) => new Uint8Array(len).fill(0x42);
  const rep = api.encryptReport(sampleEvents, '1793040005', { aesKey: fixedAesKey, psProvider: fixedPs });

  // 验证 androidBase64（76 列折行 + 尾换行）
  assert.ok(rep.data.endsWith('\n') && rep.key.endsWith('\n'), 'androidBase64 必须以 \\n 结尾');
  for (const line of rep.data.trimEnd().split('\n')) assert.ok(line.length <= 76, 'data 折行不得超过 76 列');
  for (const line of rep.key.trimEnd().split('\n')) assert.ok(line.length <= 76, 'key 折行不得超过 76 列');

  // 反向解包 data：base64 -> AES-128-CBC decrypt -> gunzip -> JSON
  const dataRaw = Buffer.from(rep.data.replace(/\n/g, ''), 'base64');
  const decipher = crypto.createDecipheriv('aes-128-cbc', Buffer.from(fixedAesKey, 'ascii'), Buffer.from('abcdefghijklmnop', 'ascii'));
  const gunzipped = zlib.gunzipSync(Buffer.concat([decipher.update(dataRaw), decipher.final()])).toString('utf8');
  assert.deepEqual(JSON.parse(gunzipped), JSON.parse(JSON.stringify({ events: sampleEvents })), 'data 反向解包后应与原始 { events } 完全一致');

  // 校验 key 数学等价性（对比确定性 EM^e mod n）和 Node publicEncrypt 输出格式一致性
  const keyRaw = Buffer.from(rep.key.replace(/\n/g, ''), 'base64');
  assert.equal(keyRaw.length, 128);
  const emBuf = Buffer.concat([Buffer.from([0x00, 0x02]), Buffer.alloc(128 - 16 - 3, 0x42), Buffer.from([0x00]), Buffer.from(fixedAesKey, 'ascii')]);
  const expectedKeyBig = (() => {
    let base = BigInt('0x' + emBuf.toString('hex')) % expectedN;
    let exp = expectedE;
    let res = 1n;
    while (exp > 0n) {
      if (exp & 1n) res = (res * base) % expectedN;
      exp >>= 1n;
      if (exp > 0n) base = (base * base) % expectedN;
    }
    return res.toString(16).padStart(256, '0');
  })();
  assert.equal(keyRaw.toString('hex'), expectedKeyBig, 'RSA 密文应与数学公式 EM^e mod n 逐字节一致');

  // 同时对比 Node publicEncrypt 的 androidBase64 形态（128 字节 -> 172 字符 -> 76+76+20 + \n）
  const nodePubKeyB64 = crypto.publicEncrypt(
    { key: UPSTREAM_PUBLIC_KEY_PEM, padding: crypto.constants.RSA_PKCS1_PADDING },
    Buffer.from(fixedAesKey, 'ascii')
  ).toString('base64').match(/.{1,76}/g).join('\n') + '\n';
  assert.equal(rep.key.split('\n').map((s) => s.length).join(','), nodePubKeyB64.split('\n').map((s) => s.length).join(','), 'key 折行结构应与 Node publicEncrypt + androidBase64 一致');

  // 校验 sid
  const expectedSid = crypto.createHash('md5').update(rep.key + rep.time).digest('hex') + crypto.createHash('md5').update(rep.data).digest('hex');
  assert.equal(rep.sid, expectedSid, 'sid 必须等于 md5(key + time) + md5(data)');

  passed.push('5. encryptReport 反向解包（AES-128-CBC + gunzip + RSA-1024 实解 & 数学等价 + sid + 76 列折行）');

  // --------------------------------------------------------------------------
  // 6. Surge 模拟端到端场景测试（在无测试钩子的纯生产路径下执行）
  // --------------------------------------------------------------------------

  // 场景 A：iOS 抓参测试
  {
    const store = new Map();
    const secretPkey = 'PKEY_SECRET_VAL==';
    const secretToken1 = 'TOKEN_XHH_SECRET_999';
    const secretToken2 = 'TOKEN_PLAIN_SECRET_888';

    // A1: 首次抓参（使用 x_xhh_tokenid + device_id + 大小写混合 cookie header + 含 '=' 的 base64 pkey）
    const env1 = createPureSurgeSandbox({
      store,
      $request: {
        url: 'https://api.xiaoheihe.cn/task/list_v2/?heybox_id=1008611&device_id=IOS-DEV-001',
        headers: { cookie: `hkey=ignored; pkey=PKEY_SECRET_VAL%3D%3D; x_xhh_tokenid=${secretToken1}` },
      },
    });
    vm.runInContext(SCRIPT_SOURCE, env1.context);
    assert.equal(env1.isDone(), true);
    assert.deepEqual({ ...env1.getDoneArgs() }, {});
    assert.equal(env1.notifications.length, 1);
    const saved1 = JSON.parse(store.get('heybox_daily_session'));
    assert.equal(saved1.heybox_id, '1008611');
    assert.equal(saved1.pkey, secretPkey);
    assert.equal(saved1.x_xhh_tokenid, secretToken1);
    assert.equal(saved1.device_id, 'IOS-DEV-001');
    assert.equal(saved1.token_source, 'x_xhh_tokenid');
    // 确认通知与日志零明文凭据泄露
    const leakBlob1 = JSON.stringify(env1.notifications) + '\n' + env1.logs.join('\n');
    assert.ok(!leakBlob1.includes(secretPkey) && !leakBlob1.includes(secretToken1) && !leakBlob1.includes('IOS-DEV-001'), '通知与日志严禁泄露明文凭据');
    assert.ok(env1.notifications[0].body.includes('x_xhh_tokenid'), '通知应标明 Token 来源键名');

    // A2: 重复相同凭据请求 -> 静默去重，不重复弹窗
    const env2 = createPureSurgeSandbox({
      store,
      $request: {
        url: 'https://api.xiaoheihe.cn/bbs/app/feeds?heybox_id=1008611&device_id=IOS-DEV-001',
        headers: { Cookie: `pkey=${secretPkey}; x_xhh_tokenid=${secretToken1}` },
      },
    });
    vm.runInContext(SCRIPT_SOURCE, env2.context);
    assert.equal(env2.isDone(), true);
    assert.equal(env2.notifications.length, 0, '重复凭据必须静默去重');

    // A3: 缺失必要字段或含非法 CRLF/分号 -> 忽略且绝不覆盖已有有效凭据
    const env3 = createPureSurgeSandbox({
      store,
      $request: {
        url: 'https://api.xiaoheihe.cn/task/list_v2/?heybox_id=1008611',
        headers: { Cookie: 'pkey=only_pkey_no_token' },
      },
    });
    vm.runInContext(SCRIPT_SOURCE, env3.context);
    assert.equal(env3.isDone(), true);
    assert.equal(env3.notifications.length, 0);
    assert.equal(JSON.parse(store.get('heybox_daily_session')).x_xhh_tokenid, secretToken1, '不完整请求绝不能覆盖已有凭据');

    const env3b = createPureSurgeSandbox({
      store,
      $request: {
        url: 'https://api.xiaoheihe.cn/task/list_v2/?heybox_id=1008611',
        headers: { Cookie: 'pkey=bad%0Aval; tokenid=bad%3Btok' },
      },
    });
    vm.runInContext(SCRIPT_SOURCE, env3b.context);
    assert.equal(env3b.isDone(), true);
    assert.equal(env3b.notifications.length, 0);
    assert.equal(JSON.parse(store.get('heybox_daily_session')).pkey, secretPkey, '含非法换行/分号的凭据必须被拒绝');

    // A4: 回退键名测试（x_pkey + tokenid + Cookie x_heybox_id + imei）
    const env4 = createPureSurgeSandbox({
      store,
      $request: {
        url: 'https://api.xiaoheihe.cn/task/list_v2/?imei=IMEI-FALLBACK-777',
        headers: { Cookie: `x_pkey=XPKEY_NEW; tokenid=${secretToken2}; x_heybox_id=2009988` },
      },
    });
    vm.runInContext(SCRIPT_SOURCE, env4.context);
    assert.equal(env4.isDone(), true);
    assert.equal(env4.notifications.length, 1);
    const saved4 = JSON.parse(store.get('heybox_daily_session'));
    assert.equal(saved4.heybox_id, '2009988');
    assert.equal(saved4.pkey, 'XPKEY_NEW');
    assert.equal(saved4.x_xhh_tokenid, secretToken2);
    assert.equal(saved4.device_id, 'IMEI-FALLBACK-777');
    assert.equal(saved4.token_source, 'tokenid');
    assert.ok(env4.notifications[0].body.includes('tokenid'));
    assert.ok(!(JSON.stringify(env4.notifications) + env4.logs.join('\n')).includes(secretToken2));

    // A5: 无 device_id 且无 imei 且无缓存 -> 生成并持久化 UUIDv4
    const emptyStore = new Map();
    const env5 = createPureSurgeSandbox({
      store: emptyStore,
      $request: {
        url: 'https://api.xiaoheihe.cn/account/info?heybox_id=3001122',
        headers: { Cookie: 'pkey=PK_UUID; tokenid=TK_UUID' },
      },
    });
    vm.runInContext(SCRIPT_SOURCE, env5.context);
    const saved5 = JSON.parse(emptyStore.get('heybox_daily_session'));
    assert.match(saved5.device_id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  }
  passed.push('6. 场景 A：iOS 抓参全分支（双键回退、非法值拒绝、防覆盖、静默去重、零泄露、UUID 兜底）');

  // 场景 B：完整任务执行（未签到 + 3 分享全待完成 -> 签到 + 轮询 + 3 分享 + 升级经验增量 + 最终核验）
  {
    const store = new Map();
    store.set('heybox_daily_session', JSON.stringify({
      heybox_id: '12345678',
      pkey: 'TEST_PKEY',
      x_xhh_tokenid: 'TEST_TOKEN',
      device_id: '11111111-2222-4333-8444-555555555555',
    }));

    const state = {
      signed: false,
      signPollCount: 0,
      shareStates: { '1': 'waiting', '19': 'waiting', '31': 'waiting' },
      exp: 190,
      level: 5,
      maxExp: 200,
      coin: 50,
      battery: 10,
      reportCountBySession: new Map(),
      requests: [],
      pendingShare: null,
      sharePollCount: 0,
    };

    const httpMock = {
      get: (opts, cb) => {
        const u = new URL(opts.url);
        state.requests.push({ method: 'GET', host: u.host, path: u.pathname, query: Object.fromEntries(u.searchParams), headers: opts.headers, policy: opts.policy });
        if (u.pathname === '/task/list_v2/') {
          if (state.pendingShare) {
            state.sharePollCount++;
            if (state.sharePollCount >= 2) {
              state.shareStates[state.pendingShare] = 'finish';
              state.exp += 10;
              if (state.exp >= state.maxExp) {
                state.exp -= state.maxExp;
                state.level += 1;
                state.maxExp = 300;
              }
              state.coin += 5;
              state.pendingShare = null;
              state.sharePollCount = 0;
            }
          }
          cb(null, { status: 200 }, JSON.stringify(makeTaskListPayload({
            exp: state.exp, level: state.level, maxExp: state.maxExp, coin: state.coin, battery: state.battery, shareStates: state.shareStates,
          })));
          return;
        }
        if (u.pathname === '/task/sign_v4/get_sign_state') {
          assert.ok(u.searchParams.get('_rnd')?.startsWith('14:'), 'native 接口必须携带 shader 14 _rnd');
          assert.ok(u.searchParams.get('hkey'), 'native 接口必须携带 hkey');
          if (state.signed) {
            state.signPollCount++;
            const ready = state.signPollCount >= 2;
            cb(null, { status: 200 }, JSON.stringify({
              status: 'ok',
              result: ready ? { state: 'ok', signed_date: todayUtc8Day() } : { state: 'waiting', signed_date: todayUtc8Day() - 1 },
            }));
          } else {
            cb(null, { status: 200 }, JSON.stringify({ status: 'ok', result: { state: 'waiting', signed_date: todayUtc8Day() - 1 } }));
          }
          return;
        }
        if (u.pathname === '/task/sign_v3/sign') {
          state.signed = true;
          state.exp += 15;
          if (state.exp >= state.maxExp) {
            state.exp -= state.maxExp;
            state.level += 1;
            state.maxExp = 300;
          }
          state.coin += 20;
          state.battery += 2;
          cb(null, { status: 200 }, JSON.stringify({ status: 'ok', result: { state: 'ok' } }));
          return;
        }
        if (u.pathname === '/bbs/app/feeds') {
          cb(null, { status: 200 }, JSON.stringify({ status: 'ok', result: { links: [{ linkid: '7001', h_src: 'home_feed' }] } }));
          return;
        }
        if (u.pathname === '/game/all_recommend/v2') {
          cb(null, { status: 200 }, JSON.stringify({ status: 'ok', result: { nested: [{ appid: 730, h_src: 'game_rec' }] } }));
          return;
        }
        if (u.pathname === '/bbs/app/link/game/comments') {
          cb(null, { status: 200 }, JSON.stringify({ status: 'ok', result: { links: [{ link_id: '8001', userid: '9999' }] } }));
          return;
        }
        if (u.pathname === '/game/comment/share_data/') {
          cb(null, { status: 200 }, JSON.stringify({ status: 'ok', result: { comment_detail: { linkid: '9001' } } }));
          return;
        }
        cb(new Error('Unexpected GET ' + u.pathname));
      },
      post: (opts, cb) => {
        const u = new URL(opts.url);
        state.requests.push({ method: 'POST', host: u.host, path: u.pathname, query: Object.fromEntries(u.searchParams), headers: opts.headers, body: opts.body, policy: opts.policy });
        assert.equal(u.host, 'data.xiaoheihe.cn');
        assert.equal(u.pathname, '/account/data_report/');
        assert.equal(u.searchParams.get('type'), '104');
        const form = new URLSearchParams(opts.body);
        const data = form.get('data');
        const key = form.get('key');
        const sid = form.get('sid');
        const time = u.searchParams.get('time_');
        const expectedSid2 = crypto.createHash('md5').update(key + time).digest('hex') + crypto.createHash('md5').update(data).digest('hex');
        assert.equal(sid, expectedSid2, '上报请求 sid 校验失败');

        const sessId = u.searchParams.get('session_id');
        const cnt = (state.reportCountBySession.get(sessId) || 0) + 1;
        state.reportCountBySession.set(sessId, cnt);
        if (cnt === 3) {
          // 按顺序 1 -> 19 -> 31 标记待结算
          const nextId = ['1', '19', '31'].find((id) => state.shareStates[id] === 'waiting');
          state.pendingShare = nextId;
          state.sharePollCount = 0;
        }
        cb(null, { status: 200 }, JSON.stringify({ status: 'ok', result: {} }));
      },
    };

    const env = createPureSurgeSandbox({ store, $argument: 'share=true', $httpClient: httpMock });
    vm.runInContext(SCRIPT_SOURCE, env.context);
    await env.donePromise;

    assert.equal(env.isDone(), true);
    assert.equal(env.notifications.length, 1);
    const notif = env.notifications[0];
    assert.equal(notif.title, '🎮 小黑盒每日任务完成');
    assert.ok(notif.subtitle.includes('测试盒友') && notif.subtitle.includes('12345678'));
    assert.ok(notif.body.includes('签到：完成'));
    assert.ok(notif.body.includes('分享帖子：完成'));
    assert.ok(notif.body.includes('分享游戏：完成'));
    assert.ok(notif.body.includes('分享游戏评价：完成'));
    // 签到 +15 exp（190 -> 5级升6级剩5，跨级 +15）+ 3次分享各 +10 exp = +45 exp；coin +20 + 15 = +35；battery +2
    assert.ok(notif.body.includes('经验 +45'), `期望经验 +45，实际：${notif.body}`);
    assert.ok(notif.body.includes('H币 +35'), `期望 H币 +35，实际：${notif.body}`);
    assert.ok(notif.body.includes('电池 +2'), `期望电池 +2，实际：${notif.body}`);
    assert.equal(state.reportCountBySession.size, 3, '应为 3 项分享各自生成独立 session_id');
    assert.ok(state.requests.length > 0 && env.getHttpRequestCount() === state.requests.length);
    assert.ok(state.requests.every((r) => r.policy === 'DIRECT'), '场景 B 所有请求必须携带 policy: DIRECT');
    assert.ok(state.requests.some((r) => r.host === 'api.xiaoheihe.cn' && r.policy === 'DIRECT'));
    assert.ok(state.requests.some((r) => r.host === 'data.xiaoheihe.cn' && r.policy === 'DIRECT'));
    // 轮询与 tap 等待均应命中 [2000, 3000] 与 2000
    assert.ok(env.delays.includes(2000) && env.delays.includes(3000));
  }
  passed.push('7. 场景 B：完整签到 + 3 项分享 + 轮询结算 + 跨级经验增量 + 全请求 policy=DIRECT 核验');

  // 场景 C：当日全部已完成时的幂等跳过
  {
    const store = new Map();
    store.set('heybox_daily_session', JSON.stringify({
      heybox_id: '12345678', pkey: 'TEST_PKEY', x_xhh_tokenid: 'TEST_TOKEN', device_id: 'DEV-C',
    }));
    let writeCalls = 0;
    const httpMock = {
      get: (opts, cb) => {
        const u = new URL(opts.url);
        if (u.pathname === '/task/list_v2/') {
          cb(null, { status: 200 }, JSON.stringify(makeTaskListPayload({
            shareStates: { '1': 'finish', '19': 'finish', '31': 'finish' },
          })));
          return;
        }
        if (u.pathname === '/task/sign_v4/get_sign_state') {
          cb(null, { status: 200 }, JSON.stringify({ status: 'ok', result: { state: 'ignore', signed_date: todayUtc8Day() } }));
          return;
        }
        writeCalls++;
        cb(new Error('不应触发写入接口 ' + u.pathname));
      },
      post: () => { writeCalls++; throw new Error('不应触发上报'); },
    };

    const env = createPureSurgeSandbox({ store, $argument: 'share=true', $httpClient: httpMock });
    vm.runInContext(SCRIPT_SOURCE, env.context);
    await env.donePromise;
    assert.equal(writeCalls, 0);
    assert.equal(env.notifications.length, 1);
    assert.equal(env.notifications[0].title, '🎮 小黑盒今日任务已完成');
    assert.ok(env.notifications[0].body.includes('签到：已跳过'));
    assert.ok(env.notifications[0].body.includes('分享帖子：已跳过'));
    assert.ok(env.notifications[0].body.includes('经验 +0 / H币 +0 / 电池 +0'));
  }
  passed.push('8. 场景 C：当日全部已完成幂等跳过');

  // 场景 D：$argument = 'share=false' 仅签到模式
  {
    const store = new Map();
    store.set('heybox_daily_session', JSON.stringify({
      heybox_id: '12345678', pkey: 'TEST_PKEY', x_xhh_tokenid: 'TEST_TOKEN', device_id: 'DEV-D',
    }));
    let signed = false;
    let shareCalled = false;
    const httpMock = {
      get: (opts, cb) => {
        const u = new URL(opts.url);
        if (u.pathname === '/task/list_v2/') {
          cb(null, { status: 200 }, JSON.stringify(makeTaskListPayload({ exp: signed ? 135 : 120, coin: signed ? 70 : 50 })));
          return;
        }
        if (u.pathname === '/task/sign_v4/get_sign_state') {
          cb(null, { status: 200 }, JSON.stringify({ status: 'ok', result: signed ? { state: 'ok', signed_date: todayUtc8Day() } : { state: 'waiting', signed_date: 0 } }));
          return;
        }
        if (u.pathname === '/task/sign_v3/sign') {
          signed = true;
          cb(null, { status: 200 }, JSON.stringify({ status: 'ok', result: { state: 'ok' } }));
          return;
        }
        shareCalled = true;
        cb(new Error('仅签到模式不应访问 ' + u.pathname));
      },
      post: () => { shareCalled = true; throw new Error('仅签到模式不应调用 POST'); },
    };

    const env = createPureSurgeSandbox({ store, $argument: 'share=false', $httpClient: httpMock });
    vm.runInContext(SCRIPT_SOURCE, env.context);
    await env.donePromise;
    assert.equal(shareCalled, false);
    assert.equal(env.notifications.length, 1);
    assert.equal(env.notifications[0].title, '🎮 小黑盒每日任务完成');
    assert.ok(env.notifications[0].body.includes('签到：完成'));
    assert.ok(env.notifications[0].body.includes('分享任务：已关闭'));
    assert.ok(env.notifications[0].body.includes('经验 +15 / H币 +20'));
  }
  passed.push('9. 场景 D：share=false 仅签到模式');

  // 场景 E：relogin / lack_token / 无凭据 / 网络异常均发出清晰提示且必定调用 $done()
  {
    // E1: 无凭据
    const envNoCred = createPureSurgeSandbox({ store: new Map() });
    vm.runInContext(SCRIPT_SOURCE, envNoCred.context);
    await envNoCred.donePromise;
    assert.equal(envNoCred.isDone(), true);
    assert.equal(envNoCred.notifications.length, 1);
    assert.ok(envNoCred.notifications[0].subtitle.includes('尚未获取登录凭据'));

    // E2: relogin
    const storeE = new Map([['heybox_daily_session', JSON.stringify({ heybox_id: '12345678', pkey: 'P', x_xhh_tokenid: 'T', device_id: 'D' })]]);
    const envRelogin = createPureSurgeSandbox({
      store: storeE,
      $httpClient: {
        get: (_opts, cb) => cb(null, { status: 200 }, JSON.stringify({ status: 'relogin', msg: 'expired' })),
        post: () => {},
      },
    });
    vm.runInContext(SCRIPT_SOURCE, envRelogin.context);
    await envRelogin.donePromise;
    assert.equal(envRelogin.isDone(), true);
    assert.ok(envRelogin.notifications[0].body.includes('relogin'));

    // E3: lack_token
    const envLack = createPureSurgeSandbox({
      store: storeE,
      $httpClient: {
        get: (_opts, cb) => cb(null, { status: 200 }, JSON.stringify({ status: 'lack_token', msg: 'invalid' })),
        post: () => {},
      },
    });
    vm.runInContext(SCRIPT_SOURCE, envLack.context);
    await envLack.donePromise;
    assert.equal(envLack.isDone(), true);
    assert.ok(envLack.notifications[0].body.includes('lack_token'));

    // E4: 网络异常
    const envNetErr = createPureSurgeSandbox({
      store: storeE,
      $httpClient: {
        get: (_opts, cb) => cb('network timeout'),
        post: () => {},
      },
    });
    vm.runInContext(SCRIPT_SOURCE, envNetErr.context);
    await envNetErr.donePromise;
    assert.equal(envNetErr.isDone(), true);
    assert.equal(envNetErr.notifications.length, 1);
    assert.ok(envNetErr.notifications[0].title.includes('异常'));

    // E5: 单项分享失败时不阻塞后续分享，最终正常汇总并调用 $done
    const partStates = { '1': 'finish', '19': 'waiting', '31': 'finish' };
    const envPartial = createPureSurgeSandbox({
      store: storeE,
      $argument: 'share=true',
      $httpClient: {
        get: (opts, cb) => {
          const u = new URL(opts.url);
          if (u.pathname === '/task/list_v2/') {
            cb(null, { status: 200 }, JSON.stringify(makeTaskListPayload({ shareStates: partStates })));
            return;
          }
          if (u.pathname === '/task/sign_v4/get_sign_state') {
            cb(null, { status: 200 }, JSON.stringify({ status: 'ok', result: { state: 'ok', signed_date: todayUtc8Day() } }));
            return;
          }
          if (u.pathname === '/game/all_recommend/v2') {
            cb(null, { status: 200 }, JSON.stringify({ status: 'ok', result: {} }));
            return;
          }
          cb(new Error('Unexpected ' + u.pathname));
        },
        post: () => {},
      },
    });
    vm.runInContext(SCRIPT_SOURCE, envPartial.context);
    await envPartial.donePromise;
    assert.equal(envPartial.isDone(), true);
    assert.equal(envPartial.notifications.length, 1);
    assert.equal(envPartial.notifications[0].title, '🎮 小黑盒任务部分失败');
    assert.ok(envPartial.notifications[0].body.includes('分享游戏：失败'));
  }
  passed.push('10. 场景 E：无凭据 / relogin / lack_token / 网络异常恢复与 $done 必达');

  // 场景 F：最终核验缓存抖动重试恢复 & 持续未完成负向断言
  {
    const runFinalVerifyScenario = async ({ recoverAtFinalAttempt }) => {
      const storeF = new Map([['heybox_daily_session', JSON.stringify({
        heybox_id: '12345678', pkey: 'TEST_PKEY', x_xhh_tokenid: 'TEST_TOKEN', device_id: 'DEV-F',
      })]]);
      let taskCallCount = 0;
      let reportedCount = 0;
      let settledPolled = false;
      let finalVerifyCalls = 0;

      const httpMock = {
        get: (opts, cb) => {
          const u = new URL(opts.url);
          if (u.pathname === '/task/list_v2/') {
            taskCallCount++;
            // 第 1 次：初始 inspect（分享游戏评价 31 待完成）
            if (taskCallCount === 1) {
              cb(null, { status: 200 }, JSON.stringify(makeTaskListPayload({
                exp: 120, level: 5, maxExp: 200, coin: 50, battery: 10,
                shareStates: { '1': 'finish', '19': 'finish', '31': 'waiting' },
              })));
              return;
            }
            // 第 2 次：分享游戏评价上报后的轮询 -> 确认 finish 且收益到账
            if (!settledPolled && reportedCount === 3) {
              settledPolled = true;
              cb(null, { status: 200 }, JSON.stringify(makeTaskListPayload({
                exp: 130, level: 5, maxExp: 200, coin: 55, battery: 11,
                shareStates: { '1': 'finish', '19': 'finish', '31': 'finish' },
              })));
              return;
            }
            // 后续调用：进入最终核验阶段（首次 + 退避重试）
            finalVerifyCalls++;
            const recovered = recoverAtFinalAttempt !== null && finalVerifyCalls >= recoverAtFinalAttempt;
            cb(null, { status: 200 }, JSON.stringify(makeTaskListPayload(
              recovered
                ? { exp: 130, level: 5, maxExp: 200, coin: 55, battery: 11, shareStates: { '1': 'finish', '19': 'finish', '31': 'finish' } }
                : { exp: 120, level: 5, maxExp: 200, coin: 50, battery: 10, shareStates: { '1': 'finish', '19': 'finish', '31': 'waiting' } }
            )));
            return;
          }
          if (u.pathname === '/task/sign_v4/get_sign_state') {
            cb(null, { status: 200 }, JSON.stringify({ status: 'ok', result: { state: 'ok', signed_date: todayUtc8Day() } }));
            return;
          }
          if (u.pathname === '/game/all_recommend/v2') {
            cb(null, { status: 200 }, JSON.stringify({ status: 'ok', result: { list: [{ appid: 730, h_src: 'game_rec' }] } }));
            return;
          }
          if (u.pathname === '/bbs/app/link/game/comments') {
            cb(null, { status: 200 }, JSON.stringify({ status: 'ok', result: { links: [{ link_id: '8001', userid: '9999' }] } }));
            return;
          }
          if (u.pathname === '/game/comment/share_data/') {
            cb(null, { status: 200 }, JSON.stringify({ status: 'ok', result: { comment_detail: { linkid: '9001' } } }));
            return;
          }
          cb(new Error('Unexpected GET ' + u.pathname));
        },
        post: (_opts, cb) => {
          reportedCount++;
          cb(null, { status: 200 }, JSON.stringify({ status: 'ok', result: {} }));
        },
      };

      const env = createPureSurgeSandbox({ store: storeF, $argument: 'share=true', $httpClient: httpMock });
      vm.runInContext(SCRIPT_SOURCE, env.context);
      await env.donePromise;
      return { env, finalVerifyCalls };
    };

    // F1: 最终核验首次与第 1 次重试命中旧缓存（waiting + 旧 exp/coin），第 2 次重试恢复 finish
    const f1 = await runFinalVerifyScenario({ recoverAtFinalAttempt: 3 });
    assert.equal(f1.env.isDone(), true);
    assert.equal(f1.finalVerifyCalls, 3, '应在首次 + 2 次重试后立即停止');
    // delays: tap(2000) + poll(2000) + verifyRetry1(2000) + verifyRetry2(3000)
    assert.deepEqual(f1.env.delays, [2000, 2000, 2000, 3000], '退避延迟序列应严格为 [2000, 3000] 且不再触发 5000ms');
    assert.equal(f1.env.notifications.length, 1);
    const n1 = f1.env.notifications[0];
    assert.equal(n1.title, '🎮 小黑盒每日任务完成');
    assert.ok(!n1.body.includes('异常'), `恢复后不应出现异常行：${n1.body}`);
    assert.ok(n1.body.includes('分享游戏评价：完成'));
    assert.ok(n1.body.includes('经验 +10 / H币 +5 / 电池 +1'), `收益不应被中间旧缓存污染：${n1.body}`);

    // F2: 最终核验 3 次退避重试全部耗尽仍为 waiting -> 仍正确报部分失败
    const f2 = await runFinalVerifyScenario({ recoverAtFinalAttempt: null });
    assert.equal(f2.env.isDone(), true);
    assert.equal(f2.finalVerifyCalls, 4, '应执行 1 次初始核验 + 3 次重试');
    assert.deepEqual(f2.env.delays, [2000, 2000, 2000, 3000, 5000], '退避延迟序列应覆盖 [2000, 3000, 5000]');
    assert.equal(f2.env.notifications.length, 1);
    const n2 = f2.env.notifications[0];
    assert.equal(n2.title, '🎮 小黑盒任务部分失败');
    assert.ok(n2.body.includes('异常：最终核验发现未完成分享项：分享游戏评价'), `应保留原始失败提示：${n2.body}`);
  }
  passed.push('11. 场景 F：最终核验缓存抖动退避重试恢复 + 持续未完成负向断言');

  console.log('=== 小黑盒 Surge 模块离线验收全部通过 ===');
  for (const item of passed) {
    console.log('[PASS] ' + item);
  }
}

main().catch((err) => {
  console.error('[FAIL]', err);
  process.exit(1);
});
