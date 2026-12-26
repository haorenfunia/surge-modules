#!/usr/bin/env python3
"""Sync modules/Cainiao.sgmodule from xingjiu29/Cainiao as a compat version.

Upstream Cainiao.sgmodule places `DOMAIN,guide-acs.m.taobao.com,DIRECT` and
`DOMAIN-SUFFIX,alicdn.com,DIRECT` in [Rule]. In Surge, modules applied later
prepend their [Rule] entries above earlier modules, so Cainiao's DIRECT rule
short-circuits Taobao.sgmodule's non-HTTPS TCP-443 REJECT-NO-DROP rule on
guide-acs.m.taobao.com, causing Taobao's homepage top bar and cart feed to
bypass MITM over proprietary ACCS/SPDY TCP connections. Upstream also rejects
Douyin's `tnc3-alisc1.zijieapi.com` dispatch host and duplicates Taobao's
amdc/guide-acs UDP rules.
"""
import pathlib
import re
import sys
import urllib.request

UPSTREAM = "https://raw.githubusercontent.com/xingjiu29/Cainiao/refs/heads/main/Cainiao.sgmodule"
TARGET = (
    pathlib.Path(__file__).resolve().parent.parent
    / "modules"
    / "Cainiao.sgmodule"
)

REMOVE_EXACT_RULES = (
    # Short-circuits Taobao.sgmodule's guide-acs non-HTTPS 443 rule when Cainiao loads later
    "DOMAIN,guide-acs.m.taobao.com,DIRECT",
    # Short-circuits Taobao/AdPlatformBlocker alicdn.com rules (normal HTTPS uses China_Domain DIRECT)
    "DOMAIN-SUFFIX,alicdn.com,DIRECT",
    # Blocks ByteDance/Douyin tnc CDN scheduler node
    "DOMAIN,tnc3-alisc1.zijieapi.com,REJECT-NO-DROP",
    # Duplicated by Taobao.sgmodule (which uses pre-matching + extended-matching)
    "DOMAIN,amdc.m.taobao.com,REJECT-NO-DROP",
    "AND,((PROTOCOL,UDP),(DEST-PORT,443),(DOMAIN,guide-acs.m.taobao.com)),REJECT-NO-DROP",
)


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "sync-cainiao"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("utf-8").replace("\r\n", "\n")


def patch_cainiao(text):
    for rule in REMOVE_EXACT_RULES:
        text = re.sub(r"(?m)^" + re.escape(rule) + r"\s*\n", "", text)
        assert rule not in text, f"still contains conflicting rule: {rule}"

    assert "[Rule]" in text, "missing [Rule] section - upstream restructured?"
    assert "Cainiao.js" in text, "core Cainiao.js script missing - upstream restructured?"
    assert "cn-acs.m.cainiao.com" in text, "core cainiao MITM/rules missing - upstream restructured?"

    text, n_name = re.subn(
        r"(?m)^(#!name\s*=\s*)菜鸟去广告\s*$",
        r"\1菜鸟去广告（兼容淘宝版）",
        text,
        count=1,
    )
    assert n_name == 1, "failed to patch #!name"
    text, n_desc = re.subn(
        r"(?m)^(#!desc\s*=\s*)",
        r"\1【兼容版】已移除会抢先吞掉淘宝 guide-acs 非 HTTPS 拦截的 guide-acs/alicdn 直连规则、移除误杀抖音调度的 tnc3-alisc1.zijieapi.com 并清理与淘宝重复规则，可与淘宝去广告模块任意顺序同时开启。",
        text,
        count=1,
    )
    assert n_desc == 1, "failed to patch #!desc"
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
    write_if_changed(TARGET, patch_cainiao(fetch(UPSTREAM)))


if __name__ == "__main__":
    sys.exit(main())
