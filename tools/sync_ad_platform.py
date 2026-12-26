#!/usr/bin/env python3
"""Sync modules/AdPlatformBlocker.sgmodule from QingRex/LoonKissSurge as a compat version.

Upstream 广告平台拦截器.beta.sgmodule includes pre-matching REJECT rules that override
Taobao.sgmodule's DIRECT allowlist (ossgw.alicdn.com, hudong.alicdn.com,
atoken.m.taobao.com) and a blanket amdc/mobileDispatch URL-REGEX that conflicts
with Taobao.sgmodule's appkey-scoped rewrite; upstream also contains duplicate
rule lines. This script strips those conflicts and deduplicates rules.
"""
import pathlib
import re
import sys
import urllib.parse
import urllib.request

UPSTREAM = (
    "https://raw.githubusercontent.com/QingRex/LoonKissSurge/main/Surge/Beta/"
    + urllib.parse.quote("广告平台拦截器.beta.sgmodule")
)
TARGET = (
    pathlib.Path(__file__).resolve().parent.parent
    / "modules"
    / "AdPlatformBlocker.sgmodule"
)

CONFLICT_DOMAINS = (
    "ossgw.alicdn.com",
    "hudong.alicdn.com",
    "atoken.m.taobao.com",
    # ByteDance/Douyin official HTTPDNS dispatch; pre-matching REJECT causes
    # Douyin image CDN scheduling fallback timeouts & slow image loading
    "dig.bdurl.net",
)


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "sync-ad-platform"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("utf-8").replace("\r\n", "\n")


def patch_ad_platform(text):
    # Remove Taobao-conflicting pre-matching REJECT rules
    for domain in CONFLICT_DOMAINS:
        text = re.sub(
            r"(?m)^DOMAIN," + re.escape(domain) + r",[^\n]*\n",
            "",
            text,
        )
        assert f"DOMAIN,{domain}," not in text, f"still rejects {domain}"

    # Remove blanket amdc/mobileDispatch rule (Taobao.sgmodule handles appkey=21380790)
    text = re.sub(
        r'(?m)^URL-REGEX,"[^"]*amdc\\/mobileDispatch"[^\n]*\n',
        "",
        text,
    )
    assert "amdc\\/mobileDispatch" not in text, "still has blanket amdc/mobileDispatch rule"

    # Remove adash + ut.taobao.com plain REJECT (Taobao.sgmodule handles ut.taobao.com
    # adash hosts with REJECT-NO-DROP,pre-matching to avoid REJECT-DROP retry storms)
    text = re.sub(
        r"(?m)^AND,\(\(DOMAIN-KEYWORD,adash,[^)]*\),\(DOMAIN-SUFFIX,ut\.taobao\.com,[^)]*\)\),[^\n]*\n",
        "",
        text,
    )
    assert "DOMAIN-SUFFIX,ut.taobao.com" not in text, "still has duplicate adash/ut.taobao.com rule"

    # Deduplicate identical non-empty, non-comment lines within each section
    out = []
    seen = set()
    in_section = False
    for line in text.splitlines(keepends=True):
        s = line.strip()
        if re.match(r"^\[[^\]]+\]$", s):
            in_section = True
            seen.clear()
            out.append(line)
            continue
        if in_section and s and not s.startswith("#"):
            if s in seen:
                continue
            seen.add(s)
        out.append(line)
    text = "".join(out)

    assert "[Rule]" in text, "missing [Rule] section - upstream restructured?"
    assert "DOMAIN-SUFFIX,pangle.io," in text, "core ad rules missing - upstream restructured?"

    text = text.replace("#!name=广告平台拦截器", "#!name=广告平台拦截器（兼容版）", 1)
    text = text.replace(
        "#!desc=",
        "#!desc=【兼容版】已移除与淘宝模块冲突的规则（ossgw/hudong/atoken、adash/ut.taobao.com 及全局 amdc/mobileDispatch）、移除误杀抖音 HTTPDNS 的 dig.bdurl.net 并清理上游重复规则。",
        1,
    )
    return text if text.endswith("\n") else text + "\n"


def write_if_changed(path, content):
    content = content.replace("\r\n", "\n")
    try:
        if path.read_text(encoding="utf-8") == content:
            print(f"{path.name}: unchanged")
            return
    except FileNotFoundError:
        pass
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(content)
    print(f"{path.name}: updated")


def main():
    write_if_changed(TARGET, patch_ad_platform(fetch(UPSTREAM)))


if __name__ == "__main__":
    sys.exit(main())
