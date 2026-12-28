#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把上游 data/mappings/<version>-<subject>[-stage].json 合并成前端按需加载的
data/maps/<subject>-<version>.json，并写出 data/editions.json（各学科的教材版本清单
与年级下拉口径，口径照参考站 UI 抄录）。

用法：python3 tools/build_editions.py --src /tmp/up
"""
import argparse
import json
import os
import sys

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data")

# 各学科可选的教材版本（顺序、名称照参考站下拉抄录；renjiao 表示直接用校本数据，无映射文件）
EDITIONS = {
    "math": ("数学册次", [
        ("renjiao", "人教版"), ("hujiao", "沪教版"), ("hukeji", "沪科技版"),
        ("zhejiao", "浙教版"), ("beishida", "北师大版"), ("sujiao", "苏教版"),
        ("suke", "苏科版"), ("jijiao", "冀教版"), ("lujiao", "鲁教版"),
        ("beijing", "北京版"), ("qingdao", "青岛版"), ("xiangjiao", "湘教版"),
    ]),
    "english": ("英语版本", [
        ("renjiao", "人教版（PEP）"), ("hujiao", "沪教版"), ("waiyan", "外研版（新版）"),
        ("waiyan-old", "外研版（旧版）"), ("beishida", "北师大版"), ("yilin", "译林版"),
        ("lujiao", "鲁教版"), ("beijing", "北京版"),
    ]),
    "physics": ("数学册次", [("renjiao", "人教版"), ("hujiao", "沪教版")]),
    "chemistry": ("数学册次", [("renjiao", "人教版"), ("hujiao", "沪教版")]),
    "biology": ("数学册次", [("renjiao", "人教版"), ("hujiao", "沪教版")]),
    "history": ("数学册次", [("renjiao", "人教版"), ("hujiao", "沪教版")]),
    "geography": ("地理版本", [("renjiao", "人教版"), ("zhongtu", "中华中图版"), ("xiangjiao", "湘教版")]),
    "coding": ("数学册次", [("renjiao", "人教版"), ("hujiao", "沪教版")]),
}

# 年级下拉口径（照参考站各学科实际渲染抄录：value 是学科自己的册次分组值）
GRADES = {
    "math": [("", "全部年级"), ("1", "一年级"), ("2", "二年级"), ("3", "三年级"), ("4", "四年级"),
             ("5", "五年级"), ("6", "六年级"), ("7", "七年级"), ("8", "八年级"), ("9", "九年级"),
             ("10", "高一（必修一、必修二）"), ("11", "高二（选必一、选必二）")],
    "chinese": [("", "全部年级"), ("1", "一年级"), ("2", "二年级"), ("3", "三年级"), ("4", "四年级"),
                ("5", "五年级"), ("6", "六年级"), ("7", "七年级"), ("8", "八年级"), ("9", "九年级"),
                ("10", "必修上"), ("11", "必修下"), ("12", "选必上"), ("13", "选必中"), ("14", "选必下")],
    "english": [("", "全部年级"), ("3", "三年级"), ("4", "四年级"), ("5", "五年级"), ("6", "六年级"),
                ("7", "七年级"), ("8", "八年级"), ("9", "九年级"), ("10", "必修第一册"),
                ("11", "必修第二册"), ("12", "必修第三册"), ("13", "选择性必修第一册"),
                ("14", "选择性必修第二册"), ("15", "选择性必修第三册"), ("16", "选择性必修第四册")],
    "physics": [("", "全部年级"), ("8", "八年级（上、下册）"), ("9", "九年级全一册"),
                ("10", "必修第一册"), ("11", "必修第二册"), ("12", "必修第三册"),
                ("13", "选择性必修第一册"), ("14", "选择性必修第二册"), ("15", "选择性必修第三册")],
    "chemistry": [("", "全部年级"), ("9", "九年级"), ("10", "必修第一册"), ("11", "必修第二册"),
                  ("12", "选择性必修第一册"), ("13", "选择性必修第二册"), ("14", "选择性必修第三册")],
    "biology": [("", "全部年级"), ("7", "七年级"), ("8", "八年级"), ("10", "必修1 · 分子与细胞"),
                ("11", "必修2 · 遗传与进化"), ("12", "选择性必修1 · 稳态与调节"),
                ("13", "选择性必修2 · 生物与环境"), ("14", "选择性必修3 · 生物技术与工程")],
    "history": [("", "全部年级"), ("7", "七年级"), ("8", "八年级"), ("9", "九年级"),
                ("10", "必修一 · 中外历史纲要（上）"), ("11", "必修二 · 中外历史纲要（下）"),
                ("12", "选必一 · 国家制度与社会治理"), ("13", "选必二 · 经济与社会生活"),
                ("14", "选必三 · 文化交流与传播")],
    "geography": [("", "全部年级"), ("7", "七年级"), ("8", "八年级"), ("10", "必修第一册"),
                  ("11", "必修第二册"), ("12", "选择性必修第一册 · 自然地理基础"),
                  ("13", "选择性必修第二册 · 区域发展"),
                  ("14", "选择性必修第三册 · 资源、环境与国家安全")],
    "politics": [("", "全部册次"), ("10", "必修1 · 中国特色社会主义"), ("11", "必修2 · 经济与社会"),
                 ("12", "必修3 · 政治与法治"), ("13", "必修4 · 哲学与文化"),
                 ("14", "选择性必修1 · 当代国际政治与经济"), ("15", "选择性必修2 · 法律与生活"),
                 ("16", "选择性必修3 · 逻辑与思维")],
    "science": [("", "全部年级"), ("1", "一年级"), ("2", "二年级"), ("3", "三年级"), ("4", "四年级"),
                ("5", "五年级"), ("6", "六年级"), ("7", "七年级"), ("8", "八年级"), ("9", "九年级")],
    "morality": [("", "全部年级"), ("1", "一年级"), ("2", "二年级"), ("3", "三年级"), ("4", "四年级"),
                 ("5", "五年级"), ("6", "六年级"), ("7", "七年级"), ("8", "八年级"), ("9", "九年级")],
    "ai_literacy": [("", "全部学段"), ("1", "小学学段 · 感知体验"),
                    ("7", "初中学段 · 理解应用"), ("10", "高中学段 · 综合创新")],
    "coding": [("", "全部年级"), ("2", "二年级"), ("3", "三年级"), ("4", "四年级"), ("5", "五年级")],
}

# 高中册名（学科年级下拉只给「高一/高二」这种粗分组时使用）
SENIOR_VOL = {
    (10, 1): "必修一 · 必修第一册", (10, 2): "必修二 · 必修第二册",
    (11, 1): "选必一 · 选择性必修第一册", (11, 2): "选必二 · 选择性必修第二册",
    (11, 3): "选必三 · 选择性必修第三册",
}


def load_map(src, subject, version):
    base = os.path.join(src, "data", "mappings")
    entries = {}
    files = []
    for suffix in ("", "-junior", "-senior"):
        name = "%s-%s%s.json" % (version, subject, suffix)
        path = os.path.join(base, name)
        if not os.path.exists(path):
            continue
        try:
            d = json.load(open(path, encoding="utf-8"))
        except Exception:
            continue
        files.append(name)
        for tid, v in (d.get("entries") or {}).items():
            if not isinstance(v, dict):
                continue
            entries[tid] = [v.get("grade"), v.get("term"), v.get("unit") or "", v.get("chapter") or ""]
    return entries, files


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True)
    args = ap.parse_args()

    maps_dir = os.path.join(OUT, "maps")
    os.makedirs(maps_dir, exist_ok=True)
    if not os.path.isdir(os.path.join(args.src, "data", "mappings")):
        sys.exit("找不到 %s/data/mappings" % args.src)

    edition_meta = {}
    total_bytes = 0
    for subject, (row_label, options) in EDITIONS.items():
        out_opts = []
        for code, label in options:
            if code == "renjiao":
                out_opts.append({"code": code, "label": label, "file": None, "entries": 0})
                continue
            entries, files = load_map(args.src, subject, code)
            if not entries:
                out_opts.append({"code": code, "label": label, "file": None, "entries": 0})
                continue
            rel = "maps/%s-%s.json" % (subject, code)
            payload = {"subject": subject, "version": code, "label": label,
                       "status": "draft", "files": files, "entries": entries}
            p = os.path.join(OUT, rel)
            with open(p, "w", encoding="utf-8") as f:
                json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
            total_bytes += os.path.getsize(p)
            out_opts.append({"code": code, "label": label, "file": rel, "entries": len(entries),
                             "draft": True})
        edition_meta[subject] = {"row": row_label, "options": out_opts}

    # 各学科年级下拉
    grades = {k: [{"v": v, "t": t} for v, t in lst] for k, lst in GRADES.items()}

    data = {"editions": edition_meta, "grades": grades, "seniorVol": {"%d-%d" % k: v for k, v in SENIOR_VOL.items()}}
    with open(os.path.join(OUT, "editions.json"), "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    total_bytes += os.path.getsize(os.path.join(OUT, "editions.json"))

    for subj, meta in edition_meta.items():
        got = [o for o in meta["options"] if o["file"]]
        print("%-10s %s" % (subj, ", ".join("%s(%d)" % (o["label"], o["entries"]) for o in got) or "无映射文件"))
    print("映射数据合计 %.0f KB" % (total_bytes / 1024.0))


if __name__ == "__main__":
    main()
