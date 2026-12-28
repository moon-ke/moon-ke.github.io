# 知识星球 · 中小学知识图谱（静态站）

一个纯静态的「知识点 + 先修关系」查询工具，形态参照同类商业产品（左目录树 / 中局部先修图 / 右详情与诊断），
数据来自开源项目 [cn-math-taxonomy](https://github.com/xiaoyang111222/cn-math-taxonomy)（作者：肖杨，CC BY-NC 4.0）。

- **13 个学科**：数学、语文、英语、物理、化学、生物、历史、地理、道德与法治、思想政治、科学、人工智能素养、编程
- **4,422 个知识点**、**7,077 条先修关系**、**17,856 道题**、**1,158 条课标条目**
- 无框架、无构建、无后端、无需服务器：`index.html` + `assets/app.js` + `assets/style.css` + `data/*.json`

> ⚠️ **仅限非商业使用**。数据许可为 CC BY-NC 4.0，详见 [NOTICE.md](NOTICE.md)。付费课程、付费应用、机构收费服务、售卖题库均需向原作者单独取得授权。

## 界面与功能

三栏布局（窄屏自动改为上下竖排）：

| 区域 | 内容 |
| --- | --- |
| 左栏 | 学段筛选（全部/小学/初中/高中）、年级与领域下拉、教材版本下拉（数学 12 种 / 英语 8 种 / 地理 3 种，其余学科按上游映射文件有无）、按册/单元/知识点分组的目录树、`显示 N / 总数` 计数、本地搜索 |
| 中栏 | 「局部先修图」：向上 1 / 2 / 3 / 全部 层、缩放与适配画面、滚轮缩放与拖拽、硬先修实线 / 软先修虚线、节点按学段上色、点节点即换选 |
| 右栏 | 知识点详情：学段与编号、年级册次、领域、类型、章节、描述；展开的「掌握标准 / 课标条目（带对应强度）/ 样题（可看答案）」；「先修」与「被哪些知识点依赖」两段列表，每条带年级册次与理由 |

另有三项产品能力：

- **诊断这个知识点**：逐题作答，答错自动记入错题本并沿硬先修优先回溯一层，最多追 6 层，最后给出「这一层你会 / 问题在前置」的结论
- **先修链**：沿「硬先修优先」的主干，从最基础的一步一路排到当前知识点
- **错题本**：只存在浏览器本地（`localStorage`，键 `kg_wrong_v1`），换设备不同步，可单删或清空
- **全站搜索**：`⌘/Ctrl + K` 跨学科搜知识点名称，命中高亮，点击直接跳到该知识点的图谱

## 本地预览

JSON 分片必须走 HTTP，直接双击 `index.html` 会读不到数据。

```bash
cd k12-zhishitupu
python3 -m http.server 8000
# 打开 http://localhost:8000/
```

## 目录结构

```
index.html                  页面外壳（顶栏、三栏主体、诊断与搜索浮层、页脚署名）
assets/app.js               全部前端逻辑（hash 路由 + 目录树 + 图谱自绘 + 诊断状态机 + 搜索 + 错题本）
assets/style.css            样式（三栏 grid、按学段配色、折叠面板、<1000px 竖排）
data/app.json               统计、学科清单、上游提交与使用提醒
data/nodes/<学科>.json       知识点数组 [id,name,stage,grade,semester,chapter,domain,type]
data/text/<学科>.json        每个知识点的描述、掌握标准、诊断题、关联课标条目 id
data/deps/<学科>.json        先修边 [topicId, prerequisiteId, hard|soft, reason]
data/questions/<学科>.json   题库（题干、选项、答案、解析）
data/search.json            全站搜索索引 [id, name, 学科代码]
data/standards.json         课标条目正文（点「看条文」时才加载）
data/meta.json              兼容用的旧版元信息
tools/build_data.py         数据转换脚本（可复现，改数据后重跑）
```

数据加载带多源回退：同域 `data/` → jsDelivr → `raw.githubusercontent.com`，每个源 2 次重试，
自定义域名偶发 503 时不会卡在加载页。

## 更新数据

上游数据更新后，重新生成本站分片：

```bash
git clone --depth 1 https://github.com/xiaoyang111222/cn-math-taxonomy.git /tmp/up
python3 tools/build_data.py --src /tmp/up
```

脚本只做「归学科、拆文件、删无用字段」，不改任何知识内容的文字；跑完 `data/app.json`
里的上游提交与时间会自动更新，`/about` 页会显示新版本。

改完前端要破缓存：`index.html` 里 `assets/style.css?v=N` 与 `assets/app.js?v=N` 的 N 同时递增。

## 发布到 GitHub Pages

本站挂在主站仓库 `moon-ke/moon-ke.github.io` 的子目录 `k12-zhishitupu/` 下，随主站一起发布：

```bash
git clone --depth 1 git@github.com:moon-ke/moon-ke.github.io.git /tmp/mk-main
rm -rf /tmp/mk-main/k12-zhishitupu && cp -r . /tmp/mk-main/k12-zhishitupu
cd /tmp/mk-main && git add -A && git commit -m "更新知识图谱站" && git push origin master
```

发布后地址：`https://xn--xhq02y0gz4eg2fdt3k.cn/k12-zhishitupu/`
（`moon-ke.github.io` 已绑定该自定义域名）。目录根已放 `.nojekyll`，避免 GitHub Pages 用 Jekyll 处理 `data/`。

## 合规清单（改站时别删）

- [x] `LICENSE` 保留上游 CC BY-NC 4.0 原文
- [x] 每页页脚展示作者、上游链接、许可、以及「本站已修改」
- [x] `NOTICE.md` 说明改动内容
- [x] `/about` 页展示出处、改动、质量提醒、商业授权联系方式
- [x] 不使用 GitHub Sponsors / 付费墙 / 课程购买入口等商业化组件

## 已知局限（来自上游）

先修关系的 hard/soft 强度与诊断题难度未经一线教师审核；题库 AI 生成后有独立审校但无教师复核；
高中题未做盲解。诊断结果只作线索，不替代正式测评。

## 教材版本（册次映射）

`data/maps/<学科>-<版本>.json` 由 `tools/build_editions.py` 从上游 `data/mappings/*.json` 合并而来，
条目形如 `知识点 id → [年级, 学期, 单元, 章节]`。上游这些文件标注 `status: draft`，覆盖不全
（如北师大版数学 883 个知识点覆盖 704 个），因此：

- 册名后照原站标注「· 册次依据为草稿」；
- 该版本没覆盖到的知识点收进「该版本暂未覆盖」分组，仍然可以点开；
- 选了没有映射文件的版本时提示「X册次文件加载失败，请刷新后重试（不会退回人教版册次）」；
- 人教版 = 直接用上游校本数据（无映射文件），与原站一致。
