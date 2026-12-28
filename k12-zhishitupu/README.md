# 知识星球 · 中小学知识图谱（静态站）

一个纯静态的知识点查询站，数据来自 [cn-math-taxonomy](https://github.com/xiaoyang111222/cn-math-taxonomy)（作者：肖杨，CC BY-NC 4.0）。

- **13 个学科**：数学、语文、英语、物理、化学、生物、历史、地理、道德与法治、思想政治、科学、人工智能素养、编程
- **4,422 个知识点**、**7,077 条先修关系**、**17,856 道题**、**1,158 条课标条目**
- 三个功能：搜知识点 / 看先修链（一路回溯到小学）/ 做前置诊断（答错往下追一层，定位真正的缺口）
- 无框架、无构建、无后端：`index.html` + `assets/app.js` + `assets/style.css` + `data/*.json`

> ⚠️ **仅限非商业使用**。数据许可为 CC BY-NC 4.0，详见 [NOTICE.md](NOTICE.md)。付费课程、付费应用、机构收费服务、售卖题库均需向原作者单独取得授权。

## 本地预览

JSON 分片必须走 HTTP，直接双击 `index.html` 会读不到数据。

```bash
cd k12-zhishitupu
python3 -m http.server 8000
# 打开 http://localhost:8000/
```

## 目录结构

```
index.html              页面外壳（顶栏、页脚署名、入口）
assets/app.js           全部前端逻辑（hash 路由 + 三个视图 + 诊断状态机）
assets/style.css        样式（墨蓝 + 琥珀，移动端优先）
data/meta.json          数据版本、上游提交、规模统计、使用提醒
data/subjects.json      学科元信息（点位数、题量、学段）
data/index.json         4,422 条精简索引（首页搜索与统计，约 750 KB）
data/topics/<学科>.json  完整知识点（按学科懒加载）
data/deps/<学科>.json    先修边 t→p，含 hard/soft 与理由
data/questions/<学科>.json 题库（题干、选项、答案、解析）
data/standards.json     课标条目（点「看条文」时才加载）
tools/build_data.py     数据转换脚本（可复现，改数据后重跑）
```

## 更新数据

上游数据更新后，重新生成本站分片：

```bash
git clone --depth 1 https://github.com/xiaoyang111222/cn-math-taxonomy.git /tmp/up
python3 tools/build_data.py --src /tmp/up
```

脚本只做「归学科、拆文件、删无用字段」，不改任何知识内容的文字。跑完 `data/meta.json`
里的 `upstream.commit` 会自动更新，`/about` 页面会显示新版本。

## 发布到 GitHub Pages

```bash
./deploy.sh            # 首次会提示仓库名，默认 k12-zhishitupu
```

或手动：

```bash
git init -b main
git add -A && git commit -m "初始化知识图谱站"
git remote add origin git@github.com:moon-ke/k12-zhishitupu.git
git push -u origin main
```

然后在仓库 **Settings → Pages** 里把 Source 设为 `main` 分支根目录。发布后地址形如
`https://moon-ke.github.io/k12-zhishitupu/`；如果 `moon-ke.github.io` 已绑定自定义域名
（本站对应 `知识星球.top`），则是 `https://xn--xhq02y0gz4eg2fdt3k.cn/k12-zhishitupu/`。

仓库根目录已放 `.nojekyll`，避免 GitHub Pages 用 Jekyll 处理 `data/` 目录。

## 合规清单（改站时别删）

- [x] `LICENSE` 保留上游 CC BY-NC 4.0 原文
- [x] 每页页脚展示作者、上游链接、许可、以及「本站已修改」
- [x] `NOTICE.md` 说明改动内容
- [x] `/about` 页展示出处、改动、质量提醒、商业授权联系方式
- [x] 不使用 GitHub Sponsors / 付费墙 / 课程购买入口等商业化组件

## 已知局限（来自上游）

先修关系的 hard/soft 强度与诊断题难度未经一线教师审核；题库 AI 生成后有独立审校但无教师复核；
高中题未做盲解。诊断结果只作线索，不替代正式测评。
