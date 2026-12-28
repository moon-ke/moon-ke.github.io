#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把上游 cn-math-taxonomy 的原始 JSON 转成本站使用的分片数据。

用法：
    python3 tools/build_data.py --src /path/to/cn-math-taxonomy

上游数据许可：CC BY-NC 4.0（署名-非商业性使用）。本脚本只做格式转换与裁剪，
不改变任何知识点的文字内容。转出的文件放在本站 data/ 目录。

产物（都按学科分片，前端按需加载）：
    app.json            统计 + 学科清单
    nodes/<学科>.json   图谱/目录用的轻量节点（数组形式，省体积）
    text/<学科>.json    详情正文：描述、掌握标准、诊断提问、课标条目号
    deps/<学科>.json    先修边 [[topicId, prereqId, hard|soft, reason]]
    questions/<学科>.json 全部题目，诊断时按需加载
    search.json         全站搜索索引 [[id, name, 学科]]
    standards.json      课标条文正文
"""
import argparse
import json
import os
import subprocess
import sys
from datetime import datetime

# 学科顺序 = 首页卡片顺序
SUBJECTS = [
    ("math", "数学", "小学 · 初中 · 高中"),
    ("chinese", "语文", "小学 · 初中 · 高中"),
    ("english", "英语", "小学 · 初中 · 高中"),
    ("physics", "物理", "初中 · 高中"),
    ("chemistry", "化学", "初中 · 高中"),
    ("biology", "生物", "初中 · 高中"),
    ("history", "历史", "初中 · 高中"),
    ("geography", "地理", "初中 · 高中"),
    ("morality", "道德与法治", "小学 · 初中"),
    ("politics", "思想政治", "高中"),
    ("science", "科学", "小学 · 初中"),
    ("ai_literacy", "人工智能素养", "小学 · 初中 · 高中"),
    ("coding", "编程", "小学"),
]

PREFIX = {
    "cnm_": "math", "cne_": "english", "cnp_": "physics", "cnc_": "chinese",
    "cns_": "science", "cnd_": "morality", "cnh_": "history", "cng_": "geography",
    "cnb_": "biology", "cnk_": "chemistry", "cnz_": "politics",
    "cna_": "ai_literacy", "cnpr_": "coding",
}
SUBJECT_CODES = [s[0] for s in SUBJECTS]

Q_KEEP = ("id", "topicId", "type", "difficulty", "prompt", "choices", "answer",
          "explanation", "max_items")


def subject_of(topic):
    s = topic.get("subject")
    if s in SUBJECT_CODES:
        return s
    tid = str(topic.get("id", ""))
    for p, name in sorted(PREFIX.items(), key=lambda kv: -len(kv[0])):
        if tid.startswith(p):
            return name
    return "math"


def stage_of(grade):
    try:
        g = int(grade)
    except (TypeError, ValueError):
        return "全"
    if g <= 6:
        return "小学"
    if g <= 9:
        return "初中"
    return "高中"


def dump(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"))


def write(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(dump(obj) + "\n")
    size = os.path.getsize(path)
    print("  %-45s %7.1f KB" % (os.path.relpath(path, OUT), size / 1024.0))


def git_info(src):
    def run(args):
        try:
            return subprocess.check_output(args, cwd=src, stderr=subprocess.DEVNULL).decode().strip()
        except Exception:
            return ""
    return {
        "repo": "https://github.com/xiaoyang111222/cn-math-taxonomy",
        "author": "肖杨",
        "license": "CC BY-NC 4.0",
        "license_url": "https://creativecommons.org/licenses/by-nc/4.0/deed.zh-hans",
        "commit": run(["git", "rev-parse", "--short", "HEAD"]),
        "commit_date": run(["git", "log", "-1", "--format=%cI"]),
    }


def collect_standards(node, out):
    """递归收集所有带 id + text 的课标条目。"""
    if isinstance(node, dict):
        if "id" in node and "text" in node:
            out[node["id"]] = {
                "text": node.get("text", ""),
                "domain": node.get("domain") or node.get("section") or "",
                "ref": node.get("page_or_ref", ""),
            }
            return
        for v in node.values():
            collect_standards(v, out)
    elif isinstance(node, list):
        for v in node:
            collect_standards(v, out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True, help="cn-math-taxonomy 仓库路径")
    ap.add_argument("--out", default=None, help="输出目录，默认本站 data/")
    args = ap.parse_args()

    global OUT
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    SRC = os.path.abspath(args.src)
    OUT = os.path.abspath(args.out or os.path.join(here, "data"))
    if not os.path.isdir(os.path.join(SRC, "data")):
        sys.exit("找不到 %s/data，请确认 --src 指向上游仓库根目录" % SRC)

    print("读取上游数据：%s" % SRC)
    topics = json.load(open(os.path.join(SRC, "data", "topics.json"), encoding="utf-8"))
    deps = json.load(open(os.path.join(SRC, "data", "dependencies.json"), encoding="utf-8"))
    questions = json.load(open(os.path.join(SRC, "data", "questions.json"), encoding="utf-8"))
    std_raw = json.load(open(os.path.join(SRC, "data", "cn-curriculum-standards.json"), encoding="utf-8"))
    print("  topics=%d deps=%d questions=%d" % (len(topics), len(deps), len(questions)))

    code_of = {t["id"]: subject_of(t) for t in topics}

    by_subject = {c: [] for c in SUBJECT_CODES}
    for t in topics:
        by_subject[code_of[t["id"]]].append(t)

    deps_by_subject = {c: [] for c in SUBJECT_CODES}
    for d in deps:
        s = code_of.get(d.get("topicId"))
        if s:
            deps_by_subject[s].append([d["topicId"], d["prerequisiteId"],
                                       d.get("strength", "soft"), d.get("reason", "")])

    q_by_subject = {c: [] for c in SUBJECT_CODES}
    for q in questions:
        s = code_of.get(q.get("topicId"))
        if s:
            q_by_subject[s].append({k: q[k] for k in Q_KEEP if k in q})

    std = {}
    collect_standards(std_raw, std)

    subjects = []
    search = []
    for code, name, stages in SUBJECTS:
        ts = by_subject[code]
        grade_set = sorted({t.get("grade") for t in ts if isinstance(t.get("grade"), int)})
        subjects.append({
            "code": code,
            "name": name,
            "stages": stages,
            "topics": len(ts),
            "questions": len(q_by_subject[code]),
            "deps": len(deps_by_subject[code]),
            "grades": grade_set,
        })

        # 轻量节点：图谱与目录用
        nodes = [[t["id"], t["name"], stage_of(t.get("grade")), t.get("grade"),
                  t.get("semester", ""), t.get("chapter", ""), t.get("domain", ""),
                  t.get("type", "")] for t in ts]
        write(os.path.join(OUT, "nodes", code + ".json"), nodes)

        # 详情正文
        text = {}
        for t in ts:
            text[t["id"]] = [
                t.get("description", ""),
                t.get("mastery_criteria") or [],
                t.get("diagnostic_question") or {},
                [s.get("id") for s in (t.get("standards") or []) if isinstance(s, dict) and s.get("id")],
                [[s.get("id"), s.get("confidence") or ""]
                 for s in (t.get("standards") or []) if isinstance(s, dict) and s.get("id")],
            ]
        write(os.path.join(OUT, "text", code + ".json"), text)

        write(os.path.join(OUT, "deps", code + ".json"), deps_by_subject[code])
        write(os.path.join(OUT, "questions", code + ".json"), q_by_subject[code])

        for t in ts:
            search.append([t["id"], t["name"], code])

    stats = {
        "topics": len(topics),
        "deps": len(deps),
        "deps_hard": sum(1 for d in deps if d.get("strength") == "hard"),
        "questions": len(questions),
        "standards": len(std),
        "subjects": sum(1 for s in subjects if s["topics"] > 0),
    }

    app = {
        "generated": datetime.now().strftime("%Y-%m-%d %H:%M"),
        "upstream": git_info(SRC),
        "stats": stats,
        "subjects": subjects,
        "notice": [
            "知识点、先修关系、题库、课标条目均来自上游开源项目 cn-math-taxonomy（作者：肖杨），以 CC BY-NC 4.0 授权。",
            "本站仅做格式转换（按学科分片、字段裁剪）与前端界面重写，未改动知识内容的文字。",
            "上游明确说明：先修关系的 hard/soft 强度、诊断题难度均未经一线教师审核，题库由 AI 生成后另有一轮独立审校，不能替代正式测评。",
            "依许可要求，本站不得用于商业用途；如需商业使用，请联系原作者获取授权。",
        ],
    }

    print("写入 %s：" % OUT)
    write(os.path.join(OUT, "app.json"), app)
    write(os.path.join(OUT, "search.json"), search)
    write(os.path.join(OUT, "standards.json"), std)
    write(os.path.join(OUT, "meta.json"), {"generated": app["generated"], "upstream": app["upstream"],
                                           "stats": stats, "notice": app["notice"]})
    write(os.path.join(OUT, "subjects.json"), subjects)

    total = sum(os.path.getsize(os.path.join(dp, f))
                for dp, _, files in os.walk(OUT) for f in files)
    print("合计 %.1f MB（%d 知识点 / %d 先修边 / %d 题 / %d 课标条目）"
          % (total / 1048576.0, stats["topics"], stats["deps"], stats["questions"], stats["standards"]))


if __name__ == "__main__":
    main()
