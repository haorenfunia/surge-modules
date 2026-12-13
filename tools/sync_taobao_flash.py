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
        return r.read().decode("utf-8")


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
    text = wire_arguments(text)
    assert "ele.me" not in text, "xj still mentions ele.me after patch"
    assert "Taobao.js" in text, "xj core script missing - upstream restructured?"
    assert "hostname = %APPEND% acs.m.taobao.com" in text, "xj MITM hosts missing - upstream restructured?"
    text = text.replace("#!name=淘宝去广告", "#!name=淘宝去广告（兼容闪购版）", 1)
    text = text.replace(
        "#!desc=",
        "#!desc=【兼容版】已移除闪购/饿了么相关规则（交给淘宝闪购模块处理），可与淘宝闪购去广告模块同时开启。",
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
    for domain in (
        "amdc.m.taobao.com",
        "httpdns.alicdn.com",
        "ossgw.alicdn.com",
        "hudong.alicdn.com",
    ):
        text = re.sub(
            r"(?m)^DOMAIN," + re.escape(domain) + r",.*\n", "", text
        )
        assert f"DOMAIN,{domain}," not in text, f"flash still rejects {domain}"
    assert "TaobaoFlashPure-Core" in text, "flash core script missing - upstream restructured?"
    for old_name in ("#!name=淘宝闪购去广告与界面精简", "#!name=Hey淘宝闪购！"):
        if old_name in text:
            text = text.replace(
                old_name, "#!name=淘宝闪购去广告与界面精简（兼容版）", 1
            )
            break
    text = text.replace(
        "#!desc=",
        "#!desc=【兼容版】已移除与淘宝去广告（杏九）冲突的规则（amdc/httpdns/ossgw/hudong 的拦截），可与淘宝去广告模块同时开启。",
        1,
    )
    return text


def write_if_changed(path, content):
    try:
        with open(path, encoding="utf-8") as f:
            if f.read() == content:
                print(f"{path}: unchanged")
                return
    except FileNotFoundError:
        pass
    with open(path, "w", encoding="utf-8") as f:
        f.write(content)
    print(f"{path}: updated")


def main():
    write_if_changed("modules/Taobao.sgmodule", patch_xj(fetch(XJ_URL)))
    write_if_changed("modules/TaobaoFlash.sgmodule", patch_flash(fetch(FLASH_URL)))


if __name__ == "__main__":
    sys.exit(main())
