#!/usr/bin/env python3
"""Sync Taobao (xingjiu) + TaobaoFlash (Hey-sayiwanna) modules as compat versions.

The two upstream modules conflict when enabled together (double script
processing on ele.me flash-buy endpoints, HTTPDNS/CDN rule clashes).
This script fetches both upstreams and strips the conflicting parts:
  - Taobao.sgmodule      -> Taobao-main-app only (no ele.me/flash-buy)
  - TaobaoFlash.sgmodule -> flash-buy only (no amdc/httpdns/ossgw/hudong rejects)
Structural patching with final assertions; fails loudly if upstream
restructures in a way the patch cannot handle.
"""
import re
import sys
import urllib.request

XJ_URL = "https://raw.githubusercontent.com/xingjiu29/Taobao/main/Taobao.sgmodule"
FLASH_URL = "https://raw.githubusercontent.com/Hey-sayiwanna/Surge-Modules/main/TaobaoFlash/TaobaoFlashPure.sgmodule"


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "sync-taobao-flash"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("utf-8").replace("\r\n", "\n")


def patch_xj(text):
    # header rewrites: drop the ele.me alternative, keep the taobao part
    text = text.replace("|waimai-guide\\.ele\\.me", "")
    # drop every remaining waimai-guide line except the MITM hostname line
    lines = [
        ln for ln in text.splitlines(keepends=True)
        if "waimai-guide" not in ln or ln.startswith("hostname")
    ]
    text = "".join(lines)
    # MITM hostname: drop the waimai-guide entry
    text = text.replace("waimai-guide.ele.me, ", "").replace(", waimai-guide.ele.me", "")
    # Prevent REJECT -> REJECT-DROP auto-upgrade on all Taobao QUIC / non-HTTPS 443
    # rules (acs, guide-acs, trade-acs, and any poplayer/IP-CIDR rules)
    # so client falls back cleanly to HTTPS MITM without UDP NAT 300 exhaustion
    text, n_nodrop = re.subn(
        r"(?m)^(AND,\(.+(?:PROTOCOL,QUIC|NOT,\(\(PROTOCOL,HTTPS\)\)).+\)),REJECT$",
        r"\1,REJECT-NO-DROP",
        text,
    )
    assert n_nodrop >= 6, f"expected >=6 xj QUIC/non-HTTPS rules patched to REJECT-NO-DROP, got {n_nodrop}"
    # Add extended-matching to domain QUIC/non-HTTPS rules so raw-IP TLS with SNI
    # is also caught and forced onto standard HTTPS MITM
    text, n_ext = re.subn(
        r"(?m)(AND,\(\(DOMAIN,(?:acs|guide-acs|trade-acs)\.m\.taobao\.com|AND,\(\(DOMAIN,poplayer\.template\.alibaba\.com)\)",
        r"\1,extended-matching)",
        text,
    )
    assert n_ext >= 6, f"expected >=6 xj domain rules patched with extended-matching, got {n_ext}"
    # Block Alibaba HTTPDNS/AMDC at pre-matching level with REJECT-NO-DROP so
    # Taobao cannot bypass domain rules/MITM via HTTPS AMDC or httpdns.alicdn.com
    # (Taobao.sgmodule's URL Rewrite alone cannot intercept HTTPS amdc.m.taobao.com
    # because amdc.m.taobao.com is not in [MITM]). Also keep poplayer QUIC blocked.
    extra_rules = (
        "DOMAIN,amdc.m.taobao.com,REJECT-NO-DROP,extended-matching,pre-matching\n"
        "DOMAIN,httpdns.alicdn.com,REJECT-NO-DROP,extended-matching,pre-matching\n"
    )
    if "DOMAIN,poplayer.template.alibaba.com" not in text:
        extra_rules += "AND,((DOMAIN,poplayer.template.alibaba.com,extended-matching),(PROTOCOL,QUIC)),REJECT-NO-DROP\n"
    text, n_rule_hdr = re.subn(r"(?m)^(\[Rule\]\n)", r"\1" + extra_rules, text, count=1)
    assert n_rule_hdr == 1, "missing [Rule] section in xj"
    # Upgrade shared adash tracking rules to REJECT-NO-DROP,pre-matching
    # (duplicates are stripped from TaobaoFlash)
    for adash in (
        "adashx.m.taobao.com",
        "h-adashx.ut.taobao.com",
        "adashbc.ut.taobao.com",
        "adashxgc.ut.taobao.com",
    ):
        text = re.sub(
            r"(?m)^DOMAIN," + re.escape(adash) + r",REJECT$",
            f"DOMAIN,{adash},REJECT-NO-DROP,pre-matching",
            text,
        )
    # Cover both /gw/ and /h5/ in [Header Rewrite] and clear Alt-Svc on responses
    # so Alibaba gateways stay on gzip + HTTP/1.1/2 (preventing Surge zstd/dcz
    # encoding type 5 decompression errors and HTTP/3 QUIC upgrade loops)
    def patch_header_section(m):
        body = m.group(1)
        body = body.replace(r"\/gw\/", r"\/(?:gw|h5)\/")
        alt_svc = (
            r"http-response ^https?:\/\/(?:acs|guide-acs|trade-acs)\.m\.taobao\.com\/(?:gw|h5)\/ "
            r"header-replace Alt-Svc clear"
        )
        if "Alt-Svc clear" not in body:
            body = body.rstrip("\n") + "\n" + alt_svc + "\n\n"
        return "[Header Rewrite]\n" + body

    text, n_hdr_rw = re.subn(
        r"(?ms)^\[Header Rewrite\]\n(.*?)(?=^\[|\Z)",
        patch_header_section,
        text,
        count=1,
    )
    assert n_hdr_rw == 1, "missing [Header Rewrite] section in xj"
    assert "Alt-Svc clear" in text, "Alt-Svc clear header rewrite not injected in xj"
    # Strip Cart V5 feedflow anchor (feedflowSeparator/cartFeedflowSeparator) and
    # replace controlParas.feedFlowConfig with {} on mtop.trade.(query|update).bag
    # so ICart does not mount the bottom InfoFlow empty-state card ("没有推荐的商品").
    # Runs in [Body Rewrite] right before Taobao All Purify (Taobao.js).
    cart_bag_jq = (
        r"http-response-jq ^https?:\/\/(?:acs|guide-acs|trade-acs)\.m\.taobao\.com\/(?:gw|h5)\/mtop\.trade\.(?:query|update)\.bag\/ "
        r"""'if (type == "object" and (.data? | type) == "object") then (if (.data.global?.controlParas? | type) == "object" then .data.global.controlParas |= (.feedFlowConfig = {} | .invalidItemRecommendUrl = "" | .itemRecommendUrl = "" | if (.recomm? | type) == "object" then .recomm.num = 0 else . end) else . end) | (if (.data.data? | type) == "object" then .data.data |= with_entries(select((.key | ascii_downcase | contains("feedflowseparator")) | not)) else . end) | (if (.data.hierarchy?.structure? | type) == "object" then .data.hierarchy.structure |= (with_entries(select((.key | ascii_downcase | contains("feedflowseparator")) | not)) | with_entries(if (.value | type) == "array" then .value |= map(select((tostring | ascii_downcase | contains("feedflowseparator")) | not)) else . end)) else . end) else . end'"""
    )
    if "feedflowseparator" not in text:
        if "[Body Rewrite]\n" in text:
            text = text.replace("[Body Rewrite]\n", "[Body Rewrite]\n" + cart_bag_jq + "\n", 1)
        else:
            text, n_br = re.subn(
                r"(?m)^(\[Map Local\]\n)",
                lambda m: "[Body Rewrite]\n" + cart_bag_jq + "\n\n" + m.group(1),
                text,
                count=1,
            )
            assert n_br == 1, "failed to inject [Body Rewrite] before [Map Local] in xj"
    # Route Taobao Non-Home Feed Block to modules/taobao-nonhome-feed.js so cart/order/mine
    # recommend feeds receive the full InfoFlow/Stark empty base envelope (success:true,
    # starkErrorMsg:"no_error", full pageParams) and cover both newfacerecommend & awesome.recommend
    nonhome_line = (
        "Taobao Non-Home Feed Block = type=http-request, "
        r"pattern=^https?:\/\/(?:acs|guide-acs|trade-acs)\.m\.taobao\.com\/(?:gw|h5)\/mtop\.(?:relationrecommend\.newfacerecommend\.recommend|taobao\.wireless\.home\.awesome\.recommend)\/, "
        "requires-body=1, timeout=5, "
        "script-path=https://raw.githubusercontent.com/haorenfunia/surge-modules/main/modules/taobao-nonhome-feed.js"
    )
    text, n_nh = re.subn(
        r"(?m)^Taobao Non-Home Feed Block\s*=[^\n]*$",
        lambda _: nonhome_line,
        text,
        count=1,
    )
    assert n_nh == 1, "failed to patch Taobao Non-Home Feed Block script line in xj"
    text = wire_arguments(text)
    assert "ele.me" not in text, "xj still mentions ele.me after patch"
    assert "Taobao.js" in text, "xj core script missing - upstream restructured?"
    assert "taobao-nonhome-feed.js" in text, "taobao-nonhome-feed.js not wired in xj"
    assert "feedflowseparator" in text, "query.bag Body Rewrite missing in xj"
    assert "hostname = %APPEND% acs.m.taobao.com" in text, "xj MITM hosts missing - upstream restructured?"
    text = text.replace("#!name=淘宝去广告", "#!name=淘宝去广告（兼容闪购版）", 1)
    text = text.replace(
        "#!desc=",
        "#!desc=【兼容版 v3】已移除闪购/饿了么相关规则（交给淘宝闪购模块处理），QUIC/非HTTPS拦截已改为 REJECT-NO-DROP + extended-matching，补充 /h5/ 压缩头降级与 Alt-Svc 清除，购物车 query/update.bag 移除 feedflowSeparator 挂载节点并清空 feedFlowConfig，非首页推荐回空升级为完整 InfoFlow 空容器结构。",
        1,
    )
    return text


def wire_arguments(text):
    """Upstream declares #!arguments but hardcodes =true in script argument
    strings, so editing parameters in Surge has no effect. Replace each
    name=true inside argument="..." with name={{{name}}} and declare any
    argument keys missing from #!arguments."""
    m = re.search(r"(?m)^#!arguments=(.*)$", text)
    if not m:
        return text
    declared = [p.split(":")[0].strip() for p in m.group(1).split(",") if p.strip()]
    keys = []
    for arg in re.findall(r'argument="([^"]*)"', text):
        for kv in arg.split("&"):
            if "=" in kv:
                k = kv.split("=", 1)[0].strip()
                if k and k not in keys:
                    keys.append(k)
    missing = [k for k in keys if k not in declared]
    if missing:
        new_line = "#!arguments=" + m.group(1).rstrip() + "," + ",".join(
            f"{k}:true" for k in missing
        )
        text = text[: m.start()] + new_line + text[m.end():]
        declared += missing
    for k in declared:
        text = text.replace(f"{k}=true", k + "={{{" + k + "}}}")
    assert "{{{" in text, "argument placeholders not wired"
    return text


def patch_flash(text):
    # Remove rules conflicting with or duplicated by Taobao.sgmodule
    for domain in (
        "amdc.m.taobao.com",
        "httpdns.alicdn.com",
        "ossgw.alicdn.com",
        "hudong.alicdn.com",
        "adashx.m.taobao.com",
        "h-adashx.ut.taobao.com",
        "adashbc.ut.taobao.com",
        "adashxgc.ut.taobao.com",
    ):
        text = re.sub(
            r"(?m)^DOMAIN," + re.escape(domain) + r",.*\n", "", text
        )
        assert f"DOMAIN,{domain}," not in text, f"flash still rejects {domain}"
    # Remove broad taobao.com / alicdn.com DIRECT rules from TaobaoFlash:
    # when TaobaoFlash is sorted above Taobao.sgmodule, DOMAIN-SUFFIX,taobao.com,DIRECT
    # short-circuits guide-acs/trade-acs non-HTTPS 443 rules in Taobao.sgmodule so
    # Taobao stays on proprietary ACCS/SPDY and bypasses MITM completely!
    for broad_direct in ("taobao.com", "alicdn.com"):
        text = re.sub(
            r"(?m)^DOMAIN-SUFFIX," + re.escape(broad_direct) + r",DIRECT\n",
            "",
            text,
        )
        assert f"DOMAIN-SUFFIX,{broad_direct},DIRECT" not in text, (
            f"flash still has broad DOMAIN-SUFFIX,{broad_direct},DIRECT"
        )
    # Remove duplicate non-HTTPS 443 AND rules already handled in Taobao.sgmodule
    for dup_host in ("acs.m.taobao.com", "guide-acs.m.taobao.com", "trade-acs.m.taobao.com"):
        text = re.sub(
            r"(?m)^AND,\(\(DOMAIN," + re.escape(dup_host) + r",[^\n]*\n",
            "",
            text,
        )
        assert f"(DOMAIN,{dup_host}," not in text, f"flash still duplicates {dup_host} rule"
    # Remove duplicate Map Local entries already handled in Taobao.sgmodule
    text = re.sub(
        r"(?m)^\^https\?:\\/\\/poplayer\\\.template\\\.alibaba\\\.com\\/[^\n]*\n",
        "",
        text,
    )
    assert "poplayer\\.template\\.alibaba\\.com" not in text, "flash still duplicates poplayer Map Local"
    text = text.replace(", poplayer.template.alibaba.com", "").replace("poplayer.template.alibaba.com, ", "")
    text = text.replace("|taobao\\.wireless\\.home\\.splash", "")
    assert "taobao\\.wireless\\.home\\.splash" not in text, "flash still duplicates home.splash Map Local"
    # Switch TaobaoFlashPure-Core (max-size=2MB) from jsc to webview so large JSON
    # parsing runs in an isolated process and never trips iOS Surge NE 50MB OOM
    text, n_eng = re.subn(
        r"(?m)^(TaobaoFlashPure-Core\s*=.*?\bengine=)jsc\b",
        r"\1webview",
        text,
    )
    assert n_eng == 1, f"expected 1 TaobaoFlashPure-Core engine=jsc patch, got {n_eng}"
    assert "TaobaoFlashPure-Core" in text, "flash core script missing - upstream restructured?"
    for old_name in ("#!name=淘宝闪购去广告与界面精简", "#!name=Hey淘宝闪购！"):
        if old_name in text:
            text = text.replace(
                old_name, "#!name=淘宝闪购去广告与界面精简（兼容版）", 1
            )
            break
    text = text.replace(
        "#!desc=",
        "#!desc=【兼容版】已移除与淘宝去广告（杏九）冲突及重复规则，并将核心脚本切换为 webview 独立进程引擎以防 iOS 内存超限，可与淘宝去广告模块同时开启。",
        1,
    )
    return text


def write_if_changed(path, content):
    content = content.replace("\r\n", "\n")
    try:
        with open(path, encoding="utf-8", newline="") as f:
            if f.read() == content:
                print(f"{path}: unchanged")
                return
    except FileNotFoundError:
        pass
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(content)
    print(f"{path}: updated")


def verify_no_overlap(xj_text, flash_text):
    def section_lines(text, sec):
        m = re.search(rf"(?ms)^\[{re.escape(sec)}\]\n(.*?)(?:^\[|\Z)", text)
        if not m:
            return set()
        return {
            ln.strip() for ln in m.group(1).splitlines()
            if ln.strip() and not ln.strip().startswith("#")
        }

    for sec in ("Rule", "Map Local", "URL Rewrite"):
        overlap = section_lines(xj_text, sec) & section_lines(flash_text, sec)
        assert not overlap, f"overlapping [{sec}] entries between Taobao and TaobaoFlash: {overlap}"


def main():
    xj = patch_xj(fetch(XJ_URL))
    flash = patch_flash(fetch(FLASH_URL))
    verify_no_overlap(xj, flash)
    write_if_changed("modules/Taobao.sgmodule", xj)
    write_if_changed("modules/TaobaoFlash.sgmodule", flash)


if __name__ == "__main__":
    sys.exit(main())
