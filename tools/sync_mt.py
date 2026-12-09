#!/usr/bin/env python3
"""Sync modules/MT.sgmodule from muktsoen's auto-converted Surge module.

Upstream (muktsoen/SurgeRules) converts ZenmoFeiShi's Qx MT.snippet daily but
cannot convert Qx `url reject` rewrite lines; it leaves them in trailing
"# 未转换：" comments. This script converts every such line into a Surge
[URL Rewrite] `- reject` rule, inserts the section before [Script], and
replaces the warning block with a fix note. Any unconverted line that is not
a plain `url reject` makes the script fail loudly so a human can look.
"""
import pathlib
import sys
import urllib.request

UPSTREAM = "https://raw.githubusercontent.com/muktsoen/SurgeRules/main/MT.sgmodule"
TARGET = pathlib.Path(__file__).resolve().parent.parent / "modules" / "MT.sgmodule"
NOTE = "# 修复说明（自动同步）：原自动转换未处理的 Qx url reject 已由 tools/sync_mt.py 转换为 Surge [URL Rewrite] 规则，功能与 Qx 版一致"


def fail(msg):
    print(f"ERROR: {msg}", file=sys.stderr)
    sys.exit(1)


def main():
    req = urllib.request.Request(UPSTREAM, headers={"User-Agent": "sync-mt"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        text = resp.read().decode("utf-8")

    lines = text.splitlines()
    unconverted = []
    kept = []
    for line in lines:
        stripped = line.strip()
        if stripped.startswith("# 未转换："):
            unconverted.append(stripped.split("：", 1)[1].strip())
        elif stripped.startswith("# 转换告警"):
            continue
        else:
            kept.append(line)

    rules = []
    for payload in unconverted:
        if payload.endswith(" url reject"):
            rules.append(payload[: -len(" url reject")] + " - reject")
        else:
            fail(f"unconverted line is not a plain url reject, manual check needed: {payload}")

    if not rules:
        result = text if text.endswith("\n") else text + "\n"
    else:
        out = []
        inserted = False
        for line in kept:
            if not inserted and line.strip() == "[Script]":
                out.append("[URL Rewrite]")
                out.extend(rules)
                out.append("")
                inserted = True
            out.append(line)
        if not inserted:
            fail("[Script] section not found in upstream module")
        out.append("")
        out.append(NOTE)
        result = "\n".join(out) + "\n"

    current = TARGET.read_text(encoding="utf-8") if TARGET.exists() else ""
    if current == result:
        print("MT.sgmodule already up to date")
    else:
        TARGET.write_text(result, encoding="utf-8")
        print(f"MT.sgmodule updated ({len(rules)} url-reject rule(s) converted)")


if __name__ == "__main__":
    main()
