#!/usr/bin/env python3
"""Sync modules/Cainiao.sgmodule from xingjiu29/Cainiao as a compat version.

Fixes applied on top of upstream Cainiao.sgmodule:
1. Strip rules that conflict with Taobao.sgmodule / DouyinFix:
   - `DOMAIN,guide-acs.m.taobao.com,DIRECT` & `DOMAIN-SUFFIX,alicdn.com,DIRECT`
     (would short-circuit Taobao's non-HTTPS 443 rule when Cainiao loads later)
   - `DOMAIN,tnc3-alisc1.zijieapi.com,REJECT-NO-DROP` (blocks Douyin TNC dispatch)
   - duplicate `amdc.m.taobao.com` / `guide-acs.m.taobao.com` UDP rules
2. Restore the missing TCP:443 non-HTTPS (Alibaba ACCS/SPDY proprietary
   long-connection) REJECT-NO-DROP rules present in upstream Loon Cainiao.plugin
   but dropped from upstream Surge Cainiao.sgmodule, and add `extended-matching`
   so raw-IP + SNI connections cannot bypass MITM via `DOMAIN-SUFFIX,cainiao.com,DIRECT`.
3. Add `nbcps-mtop.cainiao.com` (home feed ads) and `longquan-mtop.cainiao.com`
   (discover page ads) across [Rule], [Header Rewrite], [Map Local]/[Script], [MITM].
4. Complete uppercase `Available-Dictionary` / `X-Zstd` header deletions and
   pre-matching on Alipay AMDC HTTPDNS hosts.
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

EXTRA_CAINIAO_HOSTS = (
    "nbcps-mtop.cainiao.com",
    "longquan-mtop.cainiao.com",
)

NBCPS_MAP_LOCAL = (
    r'^https?:\/\/nbcps-mtop\.cainiao\.com\/(?:gw|h5)\/mtop\.cainiao\.nbcps\.presentation\.fetch(?:\.cn)?\/ '
    r'data-type=text data="{\"api\":\"mtop.cainiao.nbcps.presentation.fetch.cn\",\"data\":{},\"ret\":[\"SUCCESS::调用成功\"],\"v\":\"1.0\"}" '
    r'status-code=200 header="Content-Type: application/json; charset=utf-8"'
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

    # Upgrade Alipay AMDC HTTPDNS rules with extended-matching,pre-matching
    for amdc_host in ("amdc.alipay.com.cn", "amdc.alipay.com"):
        text = re.sub(
            r"(?m)^DOMAIN," + re.escape(amdc_host) + r",REJECT-NO-DROP$",
            f"DOMAIN,{amdc_host},REJECT-NO-DROP,extended-matching,pre-matching",
            text,
        )

    # Patch [Rule]: add extended-matching to UDP:443 rules, add missing extra hosts,
    # and inject TCP:443 non-HTTPS (ACCS/SPDY) REJECT-NO-DROP rules before DIRECT rules
    udp_pat = re.compile(
        r"^AND,\(\(PROTOCOL,UDP\),\(DEST-PORT,443\),\(DOMAIN,([^,)]+)(?:,extended-matching)?\)\),REJECT-NO-DROP$"
    )
    non_https_existing = set(
        re.findall(
            r"(?m)^AND,\(.*DOMAIN,([^,)]+).*NOT,\(\(PROTOCOL,HTTPS\)\)",
            text,
        )
    )

    def patch_rule_section(m):
        lines = m.group(1).splitlines()
        out = []
        hosts = []
        last_udp_idx = -1
        for ln in lines:
            um = udp_pat.match(ln.strip())
            if um:
                host = um.group(1)
                hosts.append(host)
                out.append(
                    f"AND,((PROTOCOL,UDP),(DEST-PORT,443),(DOMAIN,{host},extended-matching)),REJECT-NO-DROP"
                )
                last_udp_idx = len(out) - 1
            else:
                out.append(ln)
        assert last_udp_idx >= 0, "no UDP:443 Cainiao rules found - upstream restructured?"

        extra_udp = []
        for host in EXTRA_CAINIAO_HOSTS:
            if host not in hosts:
                hosts.append(host)
                extra_udp.append(
                    f"AND,((PROTOCOL,UDP),(DEST-PORT,443),(DOMAIN,{host},extended-matching)),REJECT-NO-DROP"
                )
        extra_tcp = [
            f"AND,((DOMAIN,{host},extended-matching),(DEST-PORT,443),(PROTOCOL,TCP),(NOT,((PROTOCOL,HTTPS)))),REJECT-NO-DROP"
            for host in hosts
            if host not in non_https_existing
        ]
        injected = extra_udp + extra_tcp
        out[last_udp_idx + 1 : last_udp_idx + 1] = injected
        return "[Rule]\n" + "\n".join(out) + "\n"

    text, n_rule = re.subn(
        r"(?ms)^\[Rule\]\n(.*?)(?=^\[|\Z)",
        patch_rule_section,
        text,
        count=1,
    )
    assert n_rule == 1, "failed to patch [Rule] section"

    # Ensure every non-HTTPS rule appears BEFORE DOMAIN-SUFFIX,cainiao.com,DIRECT
    direct_pos = text.index("DOMAIN-SUFFIX,cainiao.com,DIRECT")
    for host in ("cn-acs.m.cainiao.com", "e2e-mtop.cainiao.com", "netflow-mtop.cainiao.com") + EXTRA_CAINIAO_HOSTS:
        tcp_rule = f"AND,((DOMAIN,{host},extended-matching),(DEST-PORT,443),(PROTOCOL,TCP),(NOT,((PROTOCOL,HTTPS)))),REJECT-NO-DROP"
        assert tcp_rule in text, f"missing TCP non-HTTPS rule for {host}"
        assert text.index(tcp_rule) < direct_pos, f"TCP non-HTTPS rule for {host} placed after DIRECT"

    # Patch [Header Rewrite]: include nbcps-mtop & longquan-mtop, and add uppercase header-del variants
    def patch_header_section(m):
        body = m.group(1)
        if "nbcps-mtop" not in body:
            body, n_sub = re.subn(
                r"acs-m\\\.conso",
                r"acs-m\\.conso|nbcps-mtop|longquan-mtop",
                body,
            )
            assert n_sub >= 4, f"expected >=4 header rewrite lines updated with extra hosts, got {n_sub}"
        out_lines = []
        for ln in body.splitlines():
            out_lines.append(ln)
            if "header-del available-dictionary" in ln and "header-del Available-Dictionary" not in body:
                out_lines.append(ln.replace("header-del available-dictionary", "header-del Available-Dictionary"))
            elif "header-del x-zstd" in ln and "header-del X-Zstd" not in body:
                out_lines.append(ln.replace("header-del x-zstd", "header-del X-Zstd"))
        return "[Header Rewrite]\n" + "\n".join(out_lines) + "\n"

    text, n_hdr = re.subn(
        r"(?ms)^\[Header Rewrite\]\n(.*?)(?=^\[|\Z)",
        patch_header_section,
        text,
        count=1,
    )
    assert n_hdr == 1, "missing [Header Rewrite] section"
    assert "header-del Available-Dictionary" in text and "header-del X-Zstd" in text

    # Inject [Map Local] for nbcps-mtop home feed ads if absent
    if "nbcps-mtop\\.cainiao\\.com" not in text:
        if "[Map Local]\n" in text:
            text = text.replace("[Map Local]\n", "[Map Local]\n" + NBCPS_MAP_LOCAL + "\n", 1)
        else:
            text, n_ml = re.subn(
                r"(?m)^(\[Script\]\n)",
                "[Map Local]\n" + NBCPS_MAP_LOCAL + "\n\n" + r"\1",
                text,
                count=1,
            )
            assert n_ml == 1, "failed to inject [Map Local] before [Script]"

    # Patch [Script]: add longquan-mtop.cainiao.com to the http-request ad-block host alternation
    if "longquan-mtop\\.cainiao\\.com" not in text:
        text, n_sc = re.subn(
            r"(acs-m\\\.conso\\\.cainiao\\\.com\|guide-acs\\\.m\\\.taobao\\\.com)",
            r"longquan-mtop\\.cainiao\\.com|\1",
            text,
            count=1,
        )
        assert n_sc == 1, "failed to add longquan-mtop.cainiao.com to [Script]"

    # Patch [MITM]: append nbcps-mtop.cainiao.com and longquan-mtop.cainiao.com
    def patch_mitm(m):
        line = m.group(0).rstrip()
        for host in EXTRA_CAINIAO_HOSTS:
            if host not in line:
                line += f", {host}"
        return line

    text, n_mitm = re.subn(r"(?m)^hostname\s*=\s*.*$", patch_mitm, text, count=1)
    assert n_mitm == 1, "missing [MITM] hostname line"
    for host in EXTRA_CAINIAO_HOSTS:
        assert host in text, f"missing {host} in MITM"

    text, n_name = re.subn(
        r"(?m)^(#!name\s*=\s*)菜鸟去广告\s*$",
        r"\1菜鸟去广告（兼容淘宝版）",
        text,
        count=1,
    )
    assert n_name == 1, "failed to patch #!name"
    text, n_desc = re.subn(
        r"(?m)^(#!desc\s*=\s*)",
        r"\1【兼容版】已移除与淘宝/抖音冲突的规则、补齐上游 Surge 版漏掉的 TCP:443 非 HTTPS 私有协议拦截（含 extended-matching）、补全 nbcps-mtop/longquan-mtop 广告域及大小写压缩头降级，可与淘宝去广告模块任意顺序同时开启。",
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
