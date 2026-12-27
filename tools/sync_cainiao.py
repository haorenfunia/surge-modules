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
3. Block Cainiao bare-IP HTTP AMDC (`Cainiao4iPhone*` / `appkey=23050476`) and
   `dorangesource.alicdn.com` QUIC/Alt-Svc so AMDC IP dispatch & Orange cloud
   config (`accs.network_policy_max_expire_seconds=1`) cannot bypass MITM.
4. Add `nbcps-mtop.cainiao.com` (home feed ads, `visible:false`) and
   `longquan-mtop.cainiao.com` (discover page ads) across [Rule], [Header Rewrite],
   [Map Local]/[Script], [MITM].
5. Route `mtop.cainiao.app.e2e.engine.page.fetch(.cn)?` and legacy
   `mtop.cainiao.app.mine.main(.cn)?` to `modules/cainiao-e2e-mine.js` so
   Mine-page `activity` / `banner` are overwritten with empty structures (evicting
   H5 localStorage cache instead of bare `delete`) and the `分享赚现金` promo card
   is stripped while preserving home-page cleaning.
6. Complete uppercase `Available-Dictionary` / `X-Zstd` header deletions and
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

CAINIAO_AMDC_RULE = (
    "AND,((URL-REGEX,^https?://.+/amdc/mobileDispatch),(USER-AGENT,Cainiao4iPhone*)),REJECT-NO-DROP"
)

DORANGE_UDP_RULE = (
    "AND,((PROTOCOL,UDP),(DEST-PORT,443),(DOMAIN,dorangesource.alicdn.com,extended-matching)),REJECT-NO-DROP"
)

CAINIAO_AMDC_URL_REWRITE = (
    r'^https?:\/\/(?:amdc\.(?:m|wapa)\.taobao\.com|\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?)\/amdc\/mobileDispatch\?.*appkey=23050476 - reject'
)

DORANGE_ALT_SVC_HEADER = (
    r'http-response ^https?:\/\/dorangesource\.alicdn\.com\/ header-replace Alt-Svc clear'
)

NBCPS_MAP_LOCAL = (
    r'^https?:\/\/nbcps-mtop\.cainiao\.com\/(?:gw|h5)\/mtop\.cainiao\.nbcps\.presentation\.fetch(?:\.cn)?\/ '
    r'data-type=text data="{\"api\":\"mtop.cainiao.nbcps.presentation.fetch.cn\",\"data\":{\"component\":{\"properties\":{\"visible\":\"false\"},\"type\":\"nbcps\"}},\"ret\":[\"SUCCESS::调用成功\"],\"v\":\"1.0\"}" '
    r'status-code=200 header="Content-Type: application/json; charset=utf-8"'
)

CAINIAO_E2E_MINE_SCRIPT = (
    "菜鸟首页与我的页净化 = type=http-response, "
    r"pattern=^https?:\/\/(cn-acs\.m\.cainiao\.com|e2e-mtop\.cainiao\.com|guide-acs\.m\.taobao\.com)\/(gw|h5)\/(mtop\.cainiao\.app\.e2e\.engine\.page\.fetch|mtop\.cainiao\.app\.mine\.main)(\.cn)?(?:\/|\?|$), "
    "requires-body=1, max-size=-1, "
    "script-path=https://raw.githubusercontent.com/haorenfunia/surge-modules/main/modules/cainiao-e2e-mine.js"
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

    # Patch [Rule]: block Cainiao bare-IP HTTP AMDC, block dorangesource QUIC,
    # add extended-matching to UDP:443 rules, add missing extra hosts, and inject
    # TCP:443 non-HTTPS (ACCS/SPDY) REJECT-NO-DROP rules before DIRECT rules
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
        amdc_inserted = any(CAINIAO_AMDC_RULE == ln.strip() for ln in lines)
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
                if not amdc_inserted and ln.strip().startswith("DOMAIN,amdc.alipay.com,"):
                    out.append(CAINIAO_AMDC_RULE)
                    amdc_inserted = True
        assert last_udp_idx >= 0, "no UDP:443 Cainiao rules found - upstream restructured?"
        if not amdc_inserted:
            out.insert(0, CAINIAO_AMDC_RULE)
            last_udp_idx += 1

        extra_udp = []
        if "dorangesource.alicdn.com" not in hosts:
            extra_udp.append(DORANGE_UDP_RULE)
        for host in EXTRA_CAINIAO_HOSTS:
            if host not in hosts:
                hosts.append(host)
                extra_udp.append(
                    f"AND,((PROTOCOL,UDP),(DEST-PORT,443),(DOMAIN,{host},extended-matching)),REJECT-NO-DROP"
                )
        extra_tcp = [
            f"AND,((DOMAIN,{host},extended-matching),(DEST-PORT,443),(PROTOCOL,TCP),(NOT,((PROTOCOL,HTTPS)))),REJECT-NO-DROP"
            for host in hosts
            if host != "dorangesource.alicdn.com" and host not in non_https_existing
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

    # Ensure every non-HTTPS rule and AMDC rule appears BEFORE DOMAIN-SUFFIX,cainiao.com,DIRECT
    direct_pos = text.index("DOMAIN-SUFFIX,cainiao.com,DIRECT")
    assert text.index(CAINIAO_AMDC_RULE) < direct_pos, "CAINIAO_AMDC_RULE placed after DIRECT"
    assert text.index(DORANGE_UDP_RULE) < direct_pos, "DORANGE_UDP_RULE placed after DIRECT"
    for host in ("cn-acs.m.cainiao.com", "e2e-mtop.cainiao.com", "netflow-mtop.cainiao.com") + EXTRA_CAINIAO_HOSTS:
        tcp_rule = f"AND,((DOMAIN,{host},extended-matching),(DEST-PORT,443),(PROTOCOL,TCP),(NOT,((PROTOCOL,HTTPS)))),REJECT-NO-DROP"
        assert tcp_rule in text, f"missing TCP non-HTTPS rule for {host}"
        assert text.index(tcp_rule) < direct_pos, f"TCP non-HTTPS rule for {host} placed after DIRECT"

    # Inject [URL Rewrite] for Cainiao bare-IP AMDC appkey=23050476 if absent
    if "appkey=23050476" not in text:
        if "[URL Rewrite]\n" in text:
            text = text.replace("[URL Rewrite]\n", "[URL Rewrite]\n" + CAINIAO_AMDC_URL_REWRITE + "\n", 1)
        else:
            text, n_ur = re.subn(
                r"(?m)^(\[Header Rewrite\]\n)",
                lambda m: "[URL Rewrite]\n" + CAINIAO_AMDC_URL_REWRITE + "\n\n" + m.group(1),
                text,
                count=1,
            )
            assert n_ur == 1, "failed to inject [URL Rewrite] before [Header Rewrite]"

    # Patch [Header Rewrite]: include nbcps-mtop & longquan-mtop, add uppercase header-del variants,
    # and strip Alt-Svc on dorangesource.alicdn.com
    def patch_header_section(m):
        body = m.group(1)
        if "nbcps-mtop" not in body:
            body, n_sub = re.subn(
                r"acs-m\\\.conso",
                lambda _: r"acs-m\.conso|nbcps-mtop|longquan-mtop",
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
        if DORANGE_ALT_SVC_HEADER not in body:
            # Insert right before trailing blank lines so section spacing stays tidy
            insert_at = len(out_lines)
            while insert_at > 0 and not out_lines[insert_at - 1].strip():
                insert_at -= 1
            out_lines.insert(insert_at, DORANGE_ALT_SVC_HEADER)
        return "[Header Rewrite]\n" + "\n".join(out_lines) + "\n"

    text, n_hdr = re.subn(
        r"(?ms)^\[Header Rewrite\]\n(.*?)(?=^\[|\Z)",
        patch_header_section,
        text,
        count=1,
    )
    assert n_hdr == 1, "missing [Header Rewrite] section"
    assert "header-del Available-Dictionary" in text and "header-del X-Zstd" in text
    assert DORANGE_ALT_SVC_HEADER in text

    # Inject [Map Local] for nbcps-mtop home feed ads if absent
    if "nbcps-mtop\\.cainiao\\.com" not in text:
        if "[Map Local]\n" in text:
            text = text.replace("[Map Local]\n", "[Map Local]\n" + NBCPS_MAP_LOCAL + "\n", 1)
        else:
            text, n_ml = re.subn(
                r"(?m)^(\[Script\]\n)",
                lambda m: "[Map Local]\n" + NBCPS_MAP_LOCAL + "\n\n" + m.group(1),
                text,
                count=1,
            )
            assert n_ml == 1, "failed to inject [Map Local] before [Script]"

    # Patch [Script]:
    # 1. Add longquan-mtop.cainiao.com to the http-request ad-block host alternation
    if "longquan-mtop\\.cainiao\\.com" not in text:
        text, n_sc = re.subn(
            r"(acs-m\\\.conso\\\.cainiao\\\.com\|guide-acs\\\.m\\\.taobao\\\.com)",
            lambda m: r"longquan-mtop\.cainiao\.com|" + m.group(1),
            text,
            count=1,
        )
        assert n_sc == 1, "failed to add longquan-mtop.cainiao.com to [Script]"

    # 2. Hand off mtop.cainiao.app.e2e.engine.page.fetch & mine.main to dedicated
    #    modules/cainiao-e2e-mine.js (evicts H5 localStorage cache & removes 分享赚现金)
    if "cainiao-e2e-mine.js" not in text:
        text, n_rm = re.subn(
            re.escape(r"|mtop\.cainiao\.app\.e2e\.engine\.page\.fetch(\.cn)?"),
            "",
            text,
            count=1,
        )
        assert n_rm == 1, "failed to remove e2e.engine.page.fetch from upstream Cainiao.js pattern"
        text, n_ins = re.subn(
            r"(?m)^(菜鸟全场景去广告与净化\s*=)",
            lambda m: CAINIAO_E2E_MINE_SCRIPT + "\n" + m.group(1),
            text,
            count=1,
        )
        assert n_ins == 1, "failed to inject 菜鸟首页与我的页净化 script before 菜鸟全场景去广告与净化"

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
        r"\1【兼容版 v2】移除与淘宝/抖音冲突规则，补齐 TCP:443 非 HTTPS 私有协议与菜鸟裸 IP AMDC 拦截、dorangesource QUIC 降级，我的页改为覆写空结构清除 H5 缓存并移除「分享赚现金」卡片（含旧版 mine.main 兼容），补全 nbcps-mtop/longquan-mtop 与大小写压缩头降级。",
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
