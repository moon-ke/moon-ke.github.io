/* 中小学知识图谱 —— 前端
   纯静态：数据按学科分片，按需加载；图谱用 SVG 自绘，不依赖任何外部库。
   数据来自 cn-math-taxonomy（CC BY-NC 4.0，作者肖杨），界面与交互为独立重写。 */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return ESC[c]; });
  }
  function fmt(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function delay(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  /* ------------------------------------------------------------------ *
   *  数据获取：同域优先，失败自动回退到 jsDelivr / GitHub 源站
   * ------------------------------------------------------------------ */
  var BASES = ['data/'];
  if (/^https?:$/.test(location.protocol)) {
    BASES.push('https://cdn.jsdelivr.net/gh/moon-ke/moon-ke.github.io@master/k12-zhishitupu/');
    BASES.push('https://raw.githubusercontent.com/moon-ke/moon-ke.github.io/master/k12-zhishitupu/');
  }
  var GOOD_BASE = null;
  var cache = {};
  var pending = 0;

  function loading(on) {
    pending += on ? 1 : -1;
    if (pending < 0) pending = 0;
    $('loading-bar').classList.toggle('on', pending > 0);
  }

  function fetchJSON(url, ms) {
    var ctl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, ms || 12000);
    var opt = { cache: 'force-cache' };
    if (ctl) opt.signal = ctl.signal;
    return fetch(url, opt).then(function (r) {
      clearTimeout(timer);
      if (!r.ok) { var e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
      return r.json();
    }, function (err) { clearTimeout(timer); throw err; });
  }

  function tryBases(path, bases, bi, attempt) {
    if (bi >= bases.length) return Promise.reject(new Error('数据源都不可用'));
    var base = bases[bi];
    return fetchJSON(base + path).then(function (data) {
      if (!GOOD_BASE) GOOD_BASE = base;
      return data;
    }, function () {
      if (attempt < 1) return delay(400).then(function () { return tryBases(path, bases, bi, attempt + 1); });
      return tryBases(path, bases, bi + 1, 0);
    });
  }

  function getJSON(path) {
    if (cache[path]) return cache[path];
    var bases = GOOD_BASE ? [GOOD_BASE].concat(BASES.filter(function (b) { return b !== GOOD_BASE; })) : BASES.slice();
    loading(true);
    var p = tryBases(path, bases, 0, 0).then(function (d) { loading(false); return d; },
      function (e) { loading(false); throw e; });
    cache[path] = p;
    p.catch(function () { delete cache[path]; });
    return p;
  }

  /* ------------------------------------------------------------------ *
   *  全局状态
   * ------------------------------------------------------------------ */
  var S = {
    app: null,
    subject: null,
    subjectMeta: null,
    nodes: [],
    byId: {},
    order: {},
    up: {},
    down: {},
    text: null,
    sel: null,
    hist: [],
    upDepth: 2,
    stage: '全部',
    volume: '',
    gradeLv: '',
    edition: 'renjiao',
    edMap: null,
    edOrder: null,
    edErr: '',
    eds: null,
    domain: '',
    q: '',
    standards: null,
    questions: null,
    searchIndex: null,
    collapsedVol: {},
    collapsedUnit: {}
  };

  var NODE_W = 296;
  var FONT = 17;
  var view = { k: 1, tx: 0, ty: 0 };
  var lastGraph = null;
  var dragMoved = false;

  /* ------------------------------------------------------------------ *
   *  小工具
   * ------------------------------------------------------------------ */
  // 上游 chapter 形如「九上 第二十五章 一元二次方程 25.1」「七年级上册 第1单元 史前时期…」
  // 这里把 册 / 单元 / 小节号 拆开：册名统一（七上→七年级上册），单元去掉末尾的小节号。
  var VOL_ALIAS = {
    '七上': '七年级上册', '七下': '七年级下册', '八上': '八年级上册', '八下': '八年级下册',
    '九上': '九年级上册', '九下': '九年级下册'
  };
  function normVol(v) { return VOL_ALIAS[v] || v; }

  var GRADE_NAME = { 1: '一年级', 2: '二年级', 3: '三年级', 4: '四年级', 5: '五年级', 6: '六年级',
    7: '七年级', 8: '八年级', 9: '九年级', 10: '高一（必修一）', 11: '高二（必修二）',
    12: '选必一', 13: '选必二', 14: '选必三' };
  function gradeName(g) { return GRADE_NAME[g] || (g >= 10 ? '高中' : g + ' 年级'); }

  function splitChapter(chapter) {
    var s = String(chapter || '').trim();
    var sp = s.indexOf(' ');
    var vol = sp > 0 ? s.slice(0, sp) : s;
    var rest = sp > 0 ? s.slice(sp + 1).trim() : '';
    var sec = '';
    var m = rest.match(/^(.*?)\s+((?:\d+(?:\.\d+)*)(?:\s*[/／~～-]\s*\d+(?:\.\d+)*)?|第\d+课)$/);
    if (m) { rest = m[1]; sec = m[2]; }
    return { vol: normVol(vol) || '未分册', unit: rest || '未分单元', sec: sec };
  }
  function volumeOf(chapter) { return splitChapter(chapter).vol; }
  function unitOf(chapter) { return splitChapter(chapter).unit; }
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { t.classList.remove('show'); }, 2100);
  }
  function stageClass(st) {
    if (st === '小学' || st === '初中' || st === '高中') return 'stage-' + st;
    return '';
  }
  var TYPE_LABEL = {
    procedural: '程序性技能', conceptual: '概念理解', reasoning: '推理证明',
    application: '应用', modeling: '建模'
  };

  /* ------------------------------------------------------------------ *
   *  启动
   * ------------------------------------------------------------------ */
  function boot() {
    Promise.all([getJSON('app.json'), getJSON('editions.json').catch(function () { return null; })])
      .then(function (res) { startApp(res[0], res[1]); })
      .catch(function () {
        $('right-body').innerHTML = '<p class="detail-empty">数据加载失败。刷新重试；若持续失败，可能是网络受限。</p>';
        $('graph-status').textContent = '数据加载失败';
      });
  }

  function startApp(app, eds) {
      S.app = app;
      S.eds = eds || null;
      try {
        var saved = localStorage.getItem('kg_edition_v1');
        if (saved) S.edition = saved;
      } catch (e) {}
      renderSubjectMenu();
      renderVersionMenu();
      renderWrongBadge();
      bindGlobal();
      route();
      initStats();
  }

  function bindGlobal() {
    // 窄屏/收起目录后自动重新适配画面
var _ro = null;
function watchResize() {
  if (_ro || typeof ResizeObserver === 'undefined') return;
  _ro = new ResizeObserver(function () {
    if (!S.sel) return;
    clearTimeout(_rt);
    _rt = setTimeout(function () {
      var c = $('center');
      if (c.clientWidth > 80) fitGraph(S.upDepth);
    }, 180);
  });
  _ro.observe($('center'));
}
var _rt = null;

window.addEventListener('hashchange', route);
    window.addEventListener('keydown', function (e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openSearch(); }
      if (e.key === 'Escape') { closeSearch(); closeDx(); }
    });

    $('btn-subject').addEventListener('click', function (e) {
      e.stopPropagation();
      $('dd-subject').classList.toggle('open');
    });
    document.addEventListener('click', function () {
      ['dd-subject', 'dd-version', 'dd-member', 'dd-more'].forEach(function (id) {
        var el = $(id); if (el) el.classList.remove('open');
      });
    });

    $('btn-search').addEventListener('click', openSearch);
    $('search-close').addEventListener('click', closeSearch);
    $('search-overlay').addEventListener('click', function (e) {
      if (e.target === $('search-overlay')) closeSearch();
    });
    $('global-search').addEventListener('input', function () { renderSearchResults(this.value); });

    $('dx-close').addEventListener('click', closeDx);
    $('dx-overlay').addEventListener('click', function (e) {
      if (e.target === $('dx-overlay')) closeDx();
    });

    $('btn-back').addEventListener('click', function () {
      var prev = S.hist.pop();
      updateBackBtn();
      if (prev) selectTopic(prev, false, true);
    });
    $('btn-toggle-catalog').addEventListener('click', function () {
      var closed = $('app-body').classList.toggle('left-closed');
      this.textContent = closed ? '展开目录' : '收起目录';
      setTimeout(function () { fitView(); }, 80);
    });
    $('seg-up').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      S.upDepth = Number(b.dataset.up);
      Array.prototype.forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); });
      renderGraph();
      renderDetail();
    });
    $('btn-zoom-in').addEventListener('click', function () { zoomBy(1.22); });
    $('btn-zoom-out').addEventListener('click', function () { zoomBy(1 / 1.22); });
    $('btn-fit').addEventListener('click', function () { fitView(); });

    $('tree-search').addEventListener('input', function () {
      S.q = this.value.trim();
      renderTree();
    });
    $('tree').addEventListener('click', function (e) {
      var item = e.target.closest('.topic-item');
      if (item) { selectTopic(item.dataset.id, true); return; }
      var vh = e.target.closest('.vol-head');
      if (vh) { vh.parentNode.classList.toggle('collapsed'); return; }
      var uh = e.target.closest('.unit-head');
      if (uh) { uh.parentNode.classList.toggle('collapsed'); }
    });
    $('stage-tabs').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      S.stage = b.dataset.stage;
      Array.prototype.forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); });
      renderTree();
    });
    $('grade-filter').addEventListener('change', function () { S.gradeLv = this.value; S.gradeTouched = true; renderTree(); });
    $('edition-filter').addEventListener('change', function () { setEdition(this.value); });
    $('btn-version').addEventListener('click', function (e) {
      e.stopPropagation();
      $('dd-version').classList.toggle('open');
    });
    $('btn-member').addEventListener('click', function (e) { e.stopPropagation(); $('dd-member').classList.toggle('open'); });
    $('btn-more').addEventListener('click', function (e) { e.stopPropagation(); $('dd-more').classList.toggle('open'); });
    $('domain-filter').addEventListener('change', function () { S.domain = this.value; renderTree(); });

    bindGraph();
  }

  /* ------------------------------------------------------------------ *
   *  路由
   * ------------------------------------------------------------------ */
  function closeSheets() {
    ['dx-overlay', 'search-overlay'].forEach(function (id) {
      var el = $(id);
      if (el) { el.classList.remove('show'); el.style.display = ''; }
    });
  }

  function route() {
    closeSheets();
    var h = (location.hash || '').replace(/^#/, '');
    var parts = h.split('/').filter(Boolean);
    var page = parts[0] || '';

    if (page === 'about') { renderAbout(); return; }
    if (page === 'wrong') { renderWrong(); return; }
    if (page === 't' && parts[1]) { resolveTopic(parts[1]); return; }
    if (page === 's' && parts[1]) { location.replace('#/e/' + parts[1]); return; }
    if (page === 'chain' && parts[1]) { resolveTopic(parts[1]); return; }

    if (page === 'e' && parts[1]) {
      var code = parts[1];
      var tid = parts[2] || null;
      clearPage();
      if (S.subject !== code) {
        loadSubject(code).then(function () {
          buildFilters();
          applyEdition();
          selectTopic(tid || defaultTopicId(), false, true);
        });
      } else {
        buildFilters();
        applyEdition();
        selectTopic(tid || defaultTopicId(), false, true);
      }
      return;
    }
    renderHome();
  }

  function resolveTopic(id) {
    if (S.byId[id] && S.subject) {
      location.replace('#/e/' + S.subject + '/' + id);
      return;
    }
    getJSON('search.json').then(function (rows) {
      var hit = null;
      for (var i = 0; i < rows.length; i++) { if (rows[i][0] === id) { hit = rows[i]; break; } }
      if (hit) location.replace('#/e/' + hit[2] + '/' + id);
      else { location.replace('#/'); toast('没找到这个知识点'); }
    });
  }

  function defaultTopicId() {
    return null;
  }

  /* ------------------------------------------------------------------ *
   *  加载学科
   * ------------------------------------------------------------------ */
  function loadSubject(code) {
    var meta = null;
    (S.app.subjects || []).forEach(function (s) { if (s.code === code) meta = s; });
    if (!meta) return Promise.reject(new Error('未知学科'));

    $('right-body').innerHTML = '<p class="detail-empty">加载中…</p>';
    $('tree').innerHTML = '<div class="empty-hint">加载目录…</div>';
    return Promise.all([
      getJSON('nodes/' + code + '.json'),
      getJSON('deps/' + code + '.json'),
      getJSON('text/' + code + '.json')
    ]).then(function (res) {
      S.subject = code;
      S.subjectMeta = meta;
      S.sel = null;
      S.q = '';
      $('tree-search').value = '';
      S.nodes = res[0];
      S.text = res[2];
      S.byId = {};
      S.order = {};
      S.up = {};
      S.down = {};
      S.nodes.forEach(function (n, i) {
        S.byId[n[0]] = { id: n[0], name: n[1], stage: n[2], grade: n[3], semester: n[4], chapter: n[5], domain: n[6], type: n[7] };
        S.order[n[0]] = i;
      });
      res[1].forEach(function (e) {
        var t = e[0], p = e[1], isSoft = e[2] === 'soft', r = e[3];
        if (!S.byId[t] || !S.byId[p]) return;
        (S.up[t] = S.up[t] || []).push({ p: p, soft: isSoft, reason: r });
        (S.down[p] = S.down[p] || []).push({ t: t, soft: isSoft, reason: r });
      });
      updateSubjectUI();
    }).catch(function (e) {
      $('right-body').innerHTML = '<p class="detail-empty">这个学科的数据没加载出来（' + esc(e.message) + '）。<br>刷新页面，或稍后再试。</p>';
    });
  }

  function updateSubjectUI() {
    document.title = '知识图谱 · ' + (S.subjectMeta ? S.subjectMeta.name : '中小学·高中知识图谱');
    Array.prototype.forEach.call($('menu-subject').children, function (b) {
      if (b.dataset && b.dataset.code) b.classList.toggle('active', b.dataset.code === S.subject);
    });
  }

  function renderSubjectMenu() {
    var menu = $('menu-subject');
    menu.innerHTML = S.app.subjects.filter(function (s) { return s.topics > 0; }).map(function (s) {
      return '<button data-code="' + s.code + '">' + esc(s.name) +
        '<span style="color:#9aa1ae;font-size:11px"> · ' + fmt(s.topics) + '</span></button>';
    }).join('') + '<div class="sep"></div><button data-code="__home">全部学科概览</button>';
    menu.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-code]');
      if (!b) return;
      $('dd-subject').classList.remove('open');
      if (b.dataset.code === '__home') location.hash = '#/';
      else location.hash = '#/e/' + b.dataset.code;
    });
  }

  /* ------------------------------------------------------------------ *
   *  左栏筛选与目录
   * ------------------------------------------------------------------ */
  /* 教材版本 / 年级口径 -------------------------------------------------- */
  var GRADE_NUM_NAME = { 1: '一年级', 2: '二年级', 3: '三年级', 4: '四年级', 5: '五年级', 6: '六年级',
    7: '七年级', 8: '八年级', 9: '九年级' };

  function edMetaFor(code) { return (S.eds && S.eds.editions && S.eds.editions[code]) || null; }
  function gradeOptsFor(code) { return (S.eds && S.eds.grades && S.eds.grades[code]) || null; }
  function gradeOptLabel(g) {
    var opts = gradeOptsFor(S.subject) || [];
    for (var i = 0; i < opts.length; i++) { if (String(opts[i].v) === String(g)) return opts[i].t; }
    return '';
  }
  function volLabelOf(g, term) {
    if (g == null) return '未分册';
    if (g <= 9) {
      var n = GRADE_NUM_NAME[g];
      if (!n) return '未分册';
      return n + (Number(term) === 2 ? '下册' : '上册');
    }
    var key = g + '-' + term;
    if (S.eds && S.eds.seniorVol && S.eds.seniorVol[key]) return S.eds.seniorVol[key];
    var lbl = gradeOptLabel(g);
    if (lbl && lbl.indexOf('（') < 0 && lbl.indexOf('(') < 0) return lbl;
    return '高中';
  }
  function edEntry(t) {
    if (!S.edMap || !t) return null;
    var id = Array.isArray(t) ? t[0] : t.id;
    return S.edMap[id] || null;
  }
  function edVolOf(t) {
    var e = edEntry(t);
    return e ? volLabelOf(e[0], e[1]) : volumeOf(t.chapter);
  }

  var ALL_VERSIONS = [
    ['renjiao', '人教版'], ['beishida', '北师大版'], ['hujiao', '沪教版'], ['hukeji', '沪科技版'],
    ['jijiao', '冀教版'], ['lujiao', '鲁教版'], ['sujiao', '苏教版'], ['suke', '苏科版'],
    ['zhejiao', '浙教版'], ['waiyan', '外研版（新版）'], ['waiyan-old', '外研版（旧版）'],
    ['yilin', '译林版'], ['jiaoke', '教科版'], ['beijing', '北京版'], ['qingdao', '青岛版'],
    ['xiangjiao', '湘教版']
  ];
  function versionLabelOf(code) {
    for (var i = 0; i < ALL_VERSIONS.length; i++) { if (ALL_VERSIONS[i][0] === code) return ALL_VERSIONS[i][1]; }
    return '自定义';
  }
  function updateVersionLabel() {
    var el = $('version-label');
    if (el) el.textContent = S.edition === 'renjiao' ? '人教版' : versionLabelOf(S.edition);
    var sel = $('edition-filter');
    if (sel && sel.options.length) {
      for (var i = 0; i < sel.options.length; i++) {
        if (sel.options[i].value === S.edition) { sel.value = S.edition; break; }
      }
    }
    var m = $('menu-version');
    if (m) {
      Array.prototype.forEach.call(m.children, function (b) {
        b.classList.toggle('on', b.dataset && b.dataset.code === S.edition);
      });
    }
  }
  function renderVersionMenu() {
    var menu = $('menu-version');
    if (!menu) return;
    menu.innerHTML = ALL_VERSIONS.map(function (v) {
      return '<button data-code="' + v[0] + '">' + esc(v[1]) + '</button>';
    }).join('');
    menu.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      $('dd-version').classList.remove('open');
      setEdition(b.dataset.code);
    });
  }
  function setEdition(code, force) {
    if (!code) return;
    if (code === S.edition && !force) { updateVersionLabel(); return; }
    S.edition = code;
    try { localStorage.setItem('kg_edition_v1', code); } catch (e) {}
    updateVersionLabel();
    if (code === 'renjiao') {
      S.edMap = null;
      S.edErr = '';
      renderTree();
      renderDetail();
      return;
    }
    var em = edMetaFor(S.subject);
    var opt = null;
    (em && em.options || []).forEach(function (o) { if (o.code === code) opt = o; });
    if (!opt || !opt.file) {
      S.edMap = null;
      S.edErr = versionLabelOf(code) + '册次文件加载失败，请刷新后重试（不会退回人教版册次）。';
      renderTree();
      renderDetail();
      return;
    }
    S.edErr = '';
    var want = code;
    getJSON(opt.file).then(function (data) {
      if (S.edition !== want) return;
      S.edMap = data.entries || {};
      S.edOrder = {};
      var oi = 0;
      Object.keys(S.edMap).forEach(function (tid) {
        var e = S.edMap[tid];
        var k = e[0] + '|' + e[1] + '|' + (e[2] || '');
        if (S.edOrder[k] == null) { S.edOrder[k] = oi++; }
      });
      renderTree();
      renderDetail();
    }, function () {
      if (S.edition !== want) return;
      S.edMap = null;
      S.edErr = versionLabelOf(code) + '册次文件加载失败，请刷新后重试（不会退回人教版册次）。';
      renderTree();
      renderDetail();
    });
  }

  function applyEdition() {
    if (S.edition && S.edition !== 'renjiao') { setEdition(S.edition, true); }
    else { S.edMap = null; S.edErr = ''; renderTree(); }
  }

  function buildFilters() {
    var stages = {};
    var domains = [];
    S.nodes.forEach(function (n) {
      stages[n[2]] = 1;
      if (n[6] && domains.indexOf(n[6]) < 0) domains.push(n[6]);
    });
    var present = ['小学', '初中', '高中'].filter(function (s) { return stages[s]; });
    if (stages['全']) present.push('全');

    $('stage-tabs').innerHTML = ['全部'].concat(present).map(function (s) {
      return '<button data-stage="' + s + '"' + (s === S.stage ? ' class="on"' : '') + '>' + s + '</button>';
    }).join('');

    var gopts = gradeOptsFor(S.subject);
    if (gopts) {
      $('grade-filter').innerHTML = gopts.map(function (o) {
        return '<option value="' + esc(o.v) + '">' + esc(o.t) + '</option>';
      }).join('');
    } else {
      var grades = [];
      S.nodes.forEach(function (n) { if (grades.indexOf(n[3]) < 0) grades.push(n[3]); });
      grades.sort(function (a, b) { return a - b; });
      $('grade-filter').innerHTML = '<option value="">全部年级</option>' + grades.map(function (g) {
        return '<option value="' + g + '">' + esc(gradeName(g)) + '</option>';
      }).join('');
    }
    $('grade-filter').value = S.gradeLv;

    $('domain-filter').innerHTML = '<option value="">全部领域</option>' + domains.map(function (d) {
      return '<option value="' + esc(d) + '">' + esc(d) + '</option>';
    }).join('');
    $('domain-filter').value = S.domain;

    // 教材版本行：原站只有存在册次映射的学科才显示这一行
    var em = edMetaFor(S.subject);
    var row = document.querySelector('.edition-row');
    if (em && em.options && em.options.length) {
      row.style.display = '';
      var lab = row.querySelector('.ed-label');
      if (lab) lab.textContent = em.row || '';
      $('edition-filter').innerHTML = em.options.map(function (o) {
        return '<option value="' + o.code + '">' + esc(o.label) + '</option>';
      }).join('');
      var has = em.options.some(function (o) { return o.code === S.edition; });
      $('edition-filter').value = has ? S.edition : em.options[0].code;
    } else {
      row.style.display = 'none';
    }
    updateVersionLabel();
  }

  function filteredNodes() {
    var q = S.q.toLowerCase();
    return S.nodes.filter(function (n) {
      if (S.stage !== '全部' && n[2] !== S.stage) return false;
      if (S.gradeLv) {
        var e = edEntry(n);
        if (e) { if (String(e[0]) !== S.gradeLv) return false; }
        else if (S.edMap) return false;
        else if (String(n[3]) !== S.gradeLv) return false;
      }
      if (S.domain && n[6] !== S.domain) return false;
      if (q) {
        var hay = (n[1] + ' ' + n[5] + ' ' + n[0] + ' ' + (n[6] || '')).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
  }

  function renderTree() {
    if (!S.subject) return;
    var list = filteredNodes();
    $('count-line').textContent = '显示 ' + list.length + ' / ' + S.nodes.length;

    if (S.edErr) {
      $('tree').innerHTML = '<div class="ed-err">' + esc(S.edErr) +
        '<br><button class="mini-btn" id="ed-retry">重试</button></div>';
      var rb = $('ed-retry');
      if (rb) rb.addEventListener('click', function () { setEdition(S.edition, true); });
      return;
    }
    if (!list.length) {
      $('tree').innerHTML = '<div class="empty-hint">没有符合条件的知识点。清空搜索词，或把学段/年级切回「全部」。</div>';
      return;
    }

    var volOrder = [];
    var vols = {};
    list.forEach(function (n) {
      var e = edEntry(n);
      var key, name, unit, draft = false, order = 0;
      if (S.edMap) {
        if (e) {
          key = 'v' + e[0] + '-' + e[1];
          name = volLabelOf(e[0], e[1]);
          unit = e[2] || '未分单元';
          draft = true;
          order = Number(e[0]) * 10 + (Number(e[1]) || 0);
        } else {
          key = 'zzz';
          name = '该版本暂未覆盖';
          unit = unitOf(n[5]) || '未分单元';
          order = 9999;
        }
      } else {
        key = 'v-' + volumeOf(n[5]);
        name = volumeOf(n[5]);
        unit = unitOf(n[5]);
        order = 0;
      }
      if (!vols[key]) { vols[key] = { name: name, draft: draft, order: order, units: {}, unitOrder: [], count: 0 }; volOrder.push(key); }
      var vol = vols[key];
      if (!vol.units[unit]) {
        var uo = 0;
        if (S.edMap && e && S.edOrder) {
          var uk = e[0] + '|' + e[1] + '|' + (e[2] || '');
          uo = S.edOrder[uk] == null ? 1e6 : S.edOrder[uk];
        }
        vol.units[unit] = { name: unit, items: [], order: uo };
        vol.unitOrder.push(unit);
      }
      vol.units[unit].items.push(n);
      vol.count++;
    });

    volOrder.sort(function (a, b) { return vols[a].order - vols[b].order; });

    var searching = !!S.q;

    var html = volOrder.map(function (vkey) {
      var vol = vols[vkey];
      var vname = vol.name;
      var volClosed = (!searching && S.collapsedVol[vname]) ? ' collapsed' : '';
      var unitNames = vol.unitOrder.slice().sort(function (a, b) { return vol.units[a].order - vol.units[b].order; });
      var units = unitNames.map(function (uname) {
        var u = vol.units[uname];
        var key = vname + '|' + uname;
        var hasSel = S.sel && u.items.some(function (n) { return n[0] === S.sel.id; });
        var closed = (!searching && !hasSel) ? ' collapsed' : '';
        var items = u.items.map(function (n) {
          var sel = S.sel && S.sel.id === n[0] ? ' sel' : '';
          return '<button class="topic-item' + sel + '" data-id="' + n[0] + '">' + esc(n[1]) +
            (n[6] ? '<span class="sub">' + esc(n[6]) + '</span>' : '') + '</button>';
        }).join('');
        return '<div class="unit' + closed + '" data-unit="' + esc(key) + '">' +
          '<button class="unit-head"><span class="tri">▾</span><span class="t">' + esc(uname) + '</span></button>' +
          '<div class="unit-body">' + items + '</div></div>';
      }).join('');
      return '<div class="vol' + volClosed + '" data-vol="' + esc(vname) + '">' +
        '<button class="vol-head"><span class="tri">▾</span><span class="t">' + esc(vname) + '</span>' +
        '<span class="n">' + vol.count + '</span>' +
        (vol.draft ? '<span class="dra">· 册次依据为草稿</span>' : '') + '</button>' +
        '<div class="vol-body">' + units + '</div></div>';
    }).join('');

    $('tree').innerHTML = html;
    scrollTreeToSel();
  }

  function scrollTreeToSel() {
    var el = $('tree').querySelector('.topic-item.sel');
    if (!el) return;
    var box = $('tree');
    var unit = el.parentNode ? el.closest('.unit') : null;
    var head = unit ? unit.querySelector('.unit-head') : null;
    var brect = box.getBoundingClientRect();
    if (head) {
      // 先把选中所在的「单元」标题顶到可视区顶部，保持上下文（原站就是这样）
      var hrect = head.getBoundingClientRect();
      box.scrollTop = Math.max(0, box.scrollTop + (hrect.top - brect.top) - 44);
    }
    // 如果选中项仍不在视野内，再把它带进来
    var erect = el.getBoundingClientRect();
    if (erect.top < brect.top + 8 || erect.bottom > brect.bottom - 8) {
      box.scrollTop = Math.max(0, box.scrollTop + (erect.top - brect.top) - box.clientHeight / 2 + 40);
    }
  }

  /* ------------------------------------------------------------------ *
   *  选中
   * ------------------------------------------------------------------ */
  function selectTopic(id, pushHist, noHistPush) {
    if (!id || !S.byId[id]) {
      S.sel = null;
      renderGraph();
      renderDetail();
      return;
    }
    if (S.sel && S.sel.id === id) {
      renderDetail();
      return;
    }
    if (pushHist && S.sel) {
      S.hist.push(S.sel.id);
      if (S.hist.length > 40) S.hist.shift();
      updateBackBtn();
    }
    S.sel = S.byId[id];
    // 深链进来时把年级筛选收拢到该知识点所在年级（和原站默认一致）
    if (!S.gradeLv && !S.gradeTouched) {
      var ent = edEntry(S.sel);
      var g0 = ent ? ent[0] : S.sel.grade;
      if (g0 != null) {
        S.gradeLv = String(g0);
        var gf = $('grade-filter');
        if (gf) gf.value = S.gradeLv;
      }
    }
    if (S.collapsedVol) {
      var v = volumeOf(S.sel.chapter);
      delete S.collapsedVol[v];
    }
    var wantHash = '#/e/' + S.subject + '/' + id;
    if (location.hash !== wantHash) {
      if (pushHist) history.replaceState(null, '', wantHash);
      else history.replaceState(null, '', wantHash);
    }
    renderTree();
    renderGraph();
    renderDetail();
  }

  function updateBackBtn() {
    $('btn-back').disabled = !S.hist.length;
  }

  /* ------------------------------------------------------------------ *
   *  关系图
   * ------------------------------------------------------------------ */
  var MAX_UP_NODES = 40;

  function buildSubgraph(sel) {
    var limit = S.upDepth === 0 ? 999 : S.upDepth;
    var set = {};
    var truncated = false;
    set[sel.id] = { id: sel.id, level: 0 };

    var frontier = [sel.id];
    for (var d = 1; d <= limit && frontier.length; d++) {
      var next = [];
      for (var i = 0; i < frontier.length; i++) {
        var ups = S.up[frontier[i]] || [];
        for (var j = 0; j < ups.length; j++) {
          var pid = ups[j].p;
          if (set[pid] || !S.byId[pid]) continue;
          if (Object.keys(set).length >= MAX_UP_NODES) { truncated = true; break; }
          set[pid] = { id: pid, level: -d };
          next.push(pid);
        }
      }
      frontier = next;
    }

    (S.down[sel.id] || []).forEach(function (e) {
      if (!set[e.t] && S.byId[e.t]) set[e.t] = { id: e.t, level: 1 };
    });

    var edges = [];
    Object.keys(set).forEach(function (id) {
      (S.up[id] || []).forEach(function (e) {
        if (set[e.p]) edges.push({ from: e.p, to: id, soft: e.soft });
      });
    });
    return { nodes: Object.keys(set).map(function (k) { return set[k]; }), edges: edges, truncated: truncated };
  }

  function charW(ch) { return /[\x00-\xff]/.test(ch) ? FONT * 0.56 : FONT; }

  function wrapName(name, maxW) {
    var lines = [];
    var cur = '';
    var w = 0;
    for (var i = 0; i < name.length; i++) {
      var cw = charW(name[i]);
      if (w + cw > maxW && cur) { lines.push(cur); cur = ''; w = 0; }
      cur += name[i];
      w += cw;
    }
    if (cur) lines.push(cur);
    if (lines.length > 2) {
      lines = lines.slice(0, 2);
      lines[1] = lines[1].slice(0, Math.max(1, lines[1].length - 1)) + '…';
    }
    return lines;
  }

  function layoutGraph(g) {
    var nodes = g.nodes;
    var map = {};
    nodes.forEach(function (n) {
      var t = S.byId[n.id];
      n.stage = t.stage || '全';
      n.name = t.name;
      n.lines = wrapName(t.name, NODE_W - 34);
      n.w = NODE_W;
      n.h = 60;
      map[n.id] = n;
    });

    var levels = {};
    nodes.forEach(function (n) { (levels[n.level] = levels[n.level] || []).push(n); });
    var levelKeys = Object.keys(levels).map(Number).sort(function (a, b) { return a - b; });

    levelKeys.forEach(function (lv) {
      levels[lv].sort(function (a, b) { return S.order[a.id] - S.order[b.id]; });
      levels[lv].forEach(function (n, i) { n._idx = i; });
    });

    for (var pass = 0; pass < 3; pass++) {
      levelKeys.forEach(function (lv) {
        levels[lv].forEach(function (n) {
          var acc = 0, cnt = 0;
          g.edges.forEach(function (e) {
            var other = null;
            if (e.to === n.id) other = map[e.from];
            else if (e.from === n.id) other = map[e.to];
            if (other && other.level !== n.level && other._idx != null) { acc += other._idx; cnt++; }
          });
          n._bc = cnt ? acc / cnt : n._idx;
        });
        levels[lv].sort(function (a, b) { return (a._bc - b._bc) || (S.order[a.id] - S.order[b.id]); });
        levels[lv].forEach(function (n, i) { n._idx = i; });
      });
    }

    var rowH = {};
    levelKeys.forEach(function (lv) {
      rowH[lv] = levels[lv].reduce(function (m, n) { return Math.max(m, n.h); }, 0);
    });

    var yOf = { 0: 0 };
    var acc = 0;
    levelKeys.filter(function (lv) { return lv < 0; }).sort(function (a, b) { return b - a; }).forEach(function (lv) {
      acc -= ((rowH[lv] || 60) / 2 + 92 + (rowH[lv + 1] != null ? rowH[lv + 1] : rowH[0]) / 2);
      yOf[lv] = acc;
    });
    acc = 0;
    levelKeys.filter(function (lv) { return lv > 0; }).sort(function (a, b) { return a - b; }).forEach(function (lv) {
      acc += ((rowH[lv - 1] != null ? rowH[lv - 1] : rowH[0]) / 2 + 92 + (rowH[lv] || 60) / 2);
      yOf[lv] = acc;
    });

    var GAP = 20;
    levelKeys.forEach(function (lv) {
      var row = levels[lv];
      var totalW = row.reduce(function (s, n) { return s + n.w; }, 0) + GAP * (row.length - 1);
      var x = -totalW / 2;
      row.forEach(function (n) {
        n.x = x + n.w / 2;
        n.y = yOf[lv] || 0;
        x += n.w + GAP;
      });
    });
    return g;
  }

  function renderGraph() {
    var svg = $('gsvg');
    var empty = $('graph-empty');
    if (!S.sel) {
      svg.innerHTML = '';
      svg.style.display = 'none';
      empty.style.display = 'grid';
      empty.innerHTML = '<div class="ge">' +
        '<p>选一个知识点后，这里只画它附近的先修 <button class="lg-i" title="先修：学这个知识点之前需要先掌握的内容">ⓘ</button>，以及后面一层会用到它的知识点。</p>' +
        '<p class="ge-sub">不会一次铺开全部知识点。点节点可以换选中项，滚轮或拖动可以缩放、平移。长名称自动两行显示，超过两行时悬停或点按可看全名。</p>' +
        '<button class="btn-primary ge-cta" id="ge-cta">先看看「配方法」</button></div>';
      var gec = $('ge-cta');
      if (gec) gec.addEventListener('click', function () {
        var list = S.nodes || [];
        var t = list.filter(function (n) { return n[1] === '配方法'; })[0];
        if (!t) t = list.filter(function (n) { return S.up[n[0]] && S.up[n[0]].length >= 2; })[0];
        if (!t) t = list[0];
        if (t) selectTopic(t[0], true);
      });
      $('graph-status').textContent = '';
      return;
    }
    empty.style.display = 'none';
    svg.style.display = '';

    // 窄屏用更窄的节点，避免图挤成一团
    var cw = ($('center') || {}).clientWidth || 1200;
    NODE_W = cw < 520 ? 210 : cw < 760 ? 246 : 244;
    FONT = cw < 520 ? 14 : cw < 760 ? 15.5 : 17;

    var g = layoutGraph(buildSubgraph(S.sel));
    lastGraph = g;

    var map = {};
    g.nodes.forEach(function (n) { map[n.id] = n; });

    var parts = [];
    parts.push('<defs>' +
      '<marker id="arw" viewBox="0 0 10 10" refX="9.4" refY="5" markerWidth="7" markerHeight="7" orient="auto">' +
      '<path d="M0 0L10 5L0 10z" fill="#46536b"></path></marker>' +
      '<marker id="arws" viewBox="0 0 10 10" refX="9.4" refY="5" markerWidth="7" markerHeight="7" orient="auto">' +
      '<path d="M0 0L10 5L0 10z" fill="#8fa0b8"></path></marker>' +
      '</defs>');
    parts.push('<g id="vp">');

    g.edges.forEach(function (e) {
      var a = map[e.from], b = map[e.to];
      if (!a || !b) return;
      var y1 = a.y + a.h / 2;
      var y2 = b.y - b.h / 2;
      var mid = (y1 + y2) / 2;
      var d = 'M' + a.x + ',' + y1 + ' C' + a.x + ',' + mid + ' ' + b.x + ',' + mid + ' ' + b.x + ',' + (y2 - 3);
      parts.push('<path class="gedge' + (e.soft ? ' soft' : '') + '" d="' + d + '" marker-end="url(#' +
        (e.soft ? 'arws' : 'arw') + ')"></path>');
    });

    g.nodes.forEach(function (n) {
      var cur = n.id === S.sel.id ? ' cur' : '';
      parts.push('<g class="gnode' + cur + '" data-id="' + n.id + '" data-stage="' + esc(n.stage) + '">' +
        '<rect x="' + (n.x - n.w / 2).toFixed(1) + '" y="' + (n.y - n.h / 2).toFixed(1) +
        '" width="' + n.w + '" height="' + n.h + '" rx="12" ry="12"></rect>' +
        '<text x="' + n.x.toFixed(1) + '" text-anchor="middle">' +
        n.lines.map(function (ln, i) {
          var dy = (i - (n.lines.length - 1) / 2) * 22 + 5;
          return '<tspan x="' + n.x.toFixed(1) + '" y="' + (n.y + dy).toFixed(1) + '">' + esc(ln) + '</tspan>';
        }).join('') +
        '</text><title>' + esc(n.name) + '</title></g>');
    });

    parts.push('</g>');
    svg.innerHTML = parts.join('');

    var ups = g.nodes.filter(function (n) { return n.level < 0; }).length;
    var downs = g.nodes.filter(function (n) { return n.level > 0; }).length;
    var upTxt = S.upDepth === 0 ? '全部' : S.upDepth + ' 层';
    $('graph-status').textContent = '局部图 ' + g.nodes.length + ' 个知识点、' + g.edges.length +
      ' 条先修。向上 ' + upTxt + '，向下 1 层。长名称自动两行显示，超过两行时悬停或点按可看全名。' +
      (g.truncated ? '上游太多，图上只画最近的 ' + MAX_UP_NODES + ' 个，再往上的请在目录里点。' : '');

    fitView();
    bindNodeClick();
  }

  function bindNodeClick() {
    Array.prototype.forEach.call($('gsvg').querySelectorAll('.gnode'), function (el) {
      el.addEventListener('click', function (ev) {
        ev.stopPropagation();
        if (dragMoved) return;
        if (el.dataset.id) selectTopic(el.dataset.id, true);
      });
    });
  }

  function fitView() {
    if (!lastGraph || !lastGraph.nodes.length) return;
    var svg = $('gsvg');
    var W = svg.clientWidth || svg.parentNode.clientWidth || 800;
    var H = svg.clientHeight || svg.parentNode.clientHeight || 600;
    if (!W || !H) return;
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    lastGraph.nodes.forEach(function (n) {
      minX = Math.min(minX, n.x - n.w / 2);
      maxX = Math.max(maxX, n.x + n.w / 2);
      minY = Math.min(minY, n.y - n.h / 2);
      maxY = Math.max(maxY, n.y + n.h / 2);
    });
    var pad = 44;
    var k = Math.min((W - pad * 2) / Math.max(1, maxX - minX), (H - pad * 2) / Math.max(1, maxY - minY), 1.1);
    // 窄屏不再硬压缩到看不清，保持可读比例、让用户拖动查看
    var minK = (($('center') || {}).clientWidth || 1200) < 520 ? 0.56 : 0.46;
    k = Math.max(minK, Math.min(1.35, k));
    view.k = k;
    view.tx = W / 2 - ((minX + maxX) / 2) * k;
    view.ty = H / 2 - ((minY + maxY) / 2) * k;
    applyView();
  }

  function applyView() {
    var vp = $('gsvg').querySelector('#vp');
    if (vp) vp.setAttribute('transform', 'translate(' + view.tx.toFixed(1) + ',' + view.ty.toFixed(1) + ') scale(' + view.k.toFixed(3) + ')');
  }

  function zoomBy(f, cx, cy) {
    var svg = $('gsvg');
    var W = svg.clientWidth, H = svg.clientHeight;
    cx = (cx == null) ? W / 2 : cx;
    cy = (cy == null) ? H / 2 : cy;
    var k2 = Math.min(2.6, Math.max(0.2, view.k * f));
    var real = k2 / view.k;
    view.tx = cx - (cx - view.tx) * real;
    view.ty = cy - (cy - view.ty) * real;
    view.k = k2;
    applyView();
  }

  function bindGraph() {
    var svg = $('gsvg');
    var dragging = false;
    var sx = 0, sy = 0, startTx = 0, startTy = 0;

    svg.addEventListener('wheel', function (e) {
      e.preventDefault();
      var r = svg.getBoundingClientRect();
      zoomBy(Math.exp(-e.deltaY * 0.0016), e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });

    svg.addEventListener('pointerdown', function (e) {
      if (e.button !== 0) return;
      dragging = true;
      dragMoved = false;
      sx = e.clientX; sy = e.clientY;
      startTx = view.tx; startTy = view.ty;
      svg.classList.add('dragging');
      try { svg.setPointerCapture(e.pointerId); } catch (err) { }
    });
    svg.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      var dx = e.clientX - sx, dy = e.clientY - sy;
      if (Math.abs(dx) + Math.abs(dy) > 4) dragMoved = true;
      view.tx = startTx + dx;
      view.ty = startTy + dy;
      applyView();
    });
    svg.addEventListener('pointerup', function (e) {
      dragging = false;
      svg.classList.remove('dragging');
      try { svg.releasePointerCapture(e.pointerId); } catch (err) { }
      setTimeout(function () { dragMoved = false; }, 40);
    });
    svg.addEventListener('pointercancel', function () {
      dragging = false;
      svg.classList.remove('dragging');
    });

    var rt = null;
    window.addEventListener('resize', function () {
      clearTimeout(rt);
      rt = setTimeout(function () { if ($('gsvg').clientWidth) fitView(); }, 200);
    });
  }

  /* ------------------------------------------------------------------ *
   *  右栏详情
   * ------------------------------------------------------------------ */
  function renderDetail() {
    var body = $('right-body');
    if (!S.sel) {
      body.innerHTML = '<h2 class="detail-title">选择一个知识点</h2>' +
        '<p class="detail-empty">可以搜索，也可以按年级、册、章展开。选中之后，中间只画它附近的先修，以及后面一层会用到它的知识点。</p>';
      return;
    }
    var t = S.sel;
    var txt = (S.text || {})[t.id] || ['', [], {}, [], []];
    var desc = txt[0] || '';
    var mastery = txt[1] || [];
    var diag = txt[2] || {};
    var stdPairs = txt[4] || (txt[3] || []).map(function (id) { return [id, '']; });
    var e = edEntry(t);
    var volTxt = e ? volLabelOf(e[0], e[1]) + ' · 册次依据为草稿' : volumeOf(t.chapter);
    var chapTxt = e ? (e[2] + (e[3] ? ' · ' + e[3] : '')) : t.chapter;
    var ups = (S.up[t.id] || []).slice();
    var downs = (S.down[t.id] || []).slice();
    function curOrder(id) {
      var n = S.byId[id];
      if (!n) return 1e9;
      return n.grade * 100 + (n.semester === '下' ? 50 : 0) + (S.order[id] || 0) / 1e6;
    }
    ups.sort(function (a, b) { return curOrder(a.p) - curOrder(b.p); });
    downs.sort(function (a, b) { return curOrder(a.t) - curOrder(b.t); });

    if (stdPairs.length && !S.standards) {
      getJSON('standards.json').then(function (d) {
        S.standards = d;
        if (S.sel && S.sel.id === t.id) renderDetail();
      }, function () {});
    }

    function preCard(entry, id, reason) {
      var p = S.byId[id];
      var pv = p ? edVolOf(p) : '';
      return '<button class="pre-card" data-goto="' + id + '">' +
        '<span class="tag' + (entry.soft ? ' soft' : '') + '">' + (entry.soft ? '软先修' : '硬先修') + '</span>' +
        '<span class="nm">' + esc(p ? p.name : id) + '</span>' +
        '<span class="meta">' + esc(pv) + '</span>' +
        (reason ? '<span class="why">' + esc(reason) + '</span>' : '') +
        '</button>';
    }

    var html = [];
    html.push('<h2 class="detail-title">' + esc(t.name) + '</h2>');
    html.push('<div class="badges">' +
      '<span class="chip ' + stageClass(t.stage) + '">' + esc(t.stage) + '</span>' +
      '<span class="chip code">' + esc(t.id) + '</span>' +
      '</div>');

    html.push('<div class="btn-row"><button class="btn-primary" id="btn-diagnose">诊断这个知识点</button></div>');

    html.push('<ul class="meta-list">' +
      '<li><span class="k">年级册次</span><span class="v">' + esc(volTxt) + '</span></li>' +
      '<li><span class="k">领域</span><span class="v">' + esc(t.domain || '—') + '</span></li>' +
      '<li><span class="k">类型</span><span class="v">' + esc(TYPE_LABEL[t.type] || t.type || '—') + '</span></li>' +
      '<li><span class="k">章节</span><span class="v">' + esc(chapTxt) + '</span></li>' +
      '</ul>');

    if (desc) html.push('<p class="desc">' + esc(desc) + '</p>');

    html.push('<div class="dbox">' +
      '<button class="dbox-head"><span class="tri">▸</span>掌握标准</button>' +
      '<div class="dbox-body">' +
      (mastery.length ? '<ul class="dot-list">' + mastery.map(function (m) { return '<li>' + esc(m) + '</li>'; }).join('') + '</ul>'
        : '<span class="muted">这个知识点没写掌握标准。</span>') +
      '</div></div>');

    html.push('<div class="dbox">' +
      '<button class="dbox-head"><span class="tri">▸</span>课标条目</button>' +
      '<div class="dbox-body">' +
      (stdPairs.length ? stdPairs.map(function (pair) {
        var id = pair[0], conf = pair[1];
        var std = S.standards ? S.standards[id] : null;
        var rel = conf === 'exact' ? '直接对应' : (conf === 'partial' ? '部分对应' : '对应');
        return '<div class="std-item"><code>' + esc(id) + '</code>' +
          '<span class="rel">· ' + rel + '</span>' +
          (std && std.text ? '<p>' + esc(std.text) + '</p>' : '') + '</div>';
      }).join('') : '<span class="muted">这个知识点没挂课标条目。</span>') +
      '</div></div>');

    if (diag && diag.question) {
      html.push('<div class="dbox">' +
        '<button class="dbox-head"><span class="tri">▸</span>样题</button>' +
        '<div class="dbox-body">' +
        '<p class="qtext">' + esc(diag.question) + '</p>' +
        (diag.answer ? '<button class="mini-btn" id="btn-answer">查看答案</button>' +
          '<p class="qans" id="q-ans" style="display:none">' + esc(diag.answer) + '</p>' : '') +
        '</div></div>');
    }

    html.push('<section class="dsec"><h3>先修</h3>' +
      '<p class="sec-sum">直接 ' + ups.length + ' 个，全部上游 ' + countUpstream(t.id) + ' 个。' +
      '图上默认只画向上 ' + (S.upDepth === 0 ? '全部' : S.upDepth + ' 层') + '；选「全部」且超过 40 个时先按年级收起。</p>' +
      (ups.length ? ups.map(function (x) { return preCard(x, x.p, x.reason); }).join('')
        : '<p class="sec-sum">这是起点，没有登记更早的先修。</p>') +
      '</section>');

    html.push('<section class="dsec"><h3>被哪些知识点依赖</h3>' +
      '<p class="sec-sum">直接 ' + downs.length + ' 个，全部下游 ' + countDownstream(t.id) + ' 个。图上只画向下 1 层。</p>' +
      (downs.length ? downs.map(function (x) { return preCard(x, x.t, x.reason); }).join('')
        : '<p class="sec-sum">暂时没有依赖它的知识点。</p>') +
      '</section>');

    body.innerHTML = html.join('');
    body.scrollTop = 0;

    body.querySelectorAll('.dbox-head').forEach(function (h) {
      h.addEventListener('click', function () { h.parentNode.classList.toggle('open'); });
    });
    body.querySelectorAll('[data-goto]').forEach(function (b) {
      b.addEventListener('click', function () { selectTopic(b.dataset.goto, true); });
    });
    var db = $('btn-diagnose');
    if (db) db.addEventListener('click', function () { openDiagnosis(t); });
    var ab = $('btn-answer');
    if (ab) ab.addEventListener('click', function () {
      var ans = $('q-ans');
      var open = ans.style.display === 'none';
      ans.style.display = open ? '' : 'none';
      ab.textContent = open ? '收起答案' : '查看答案';
    });
  }

  function countDownstream(id) {
    var seen = {};
    var stack = [id];
    while (stack.length) {
      var cur = stack.pop();
      (S.down[cur] || []).forEach(function (e) {
        if (!seen[e.t]) { seen[e.t] = 1; stack.push(e.t); }
      });
    }
    return Object.keys(seen).length;
  }

  function countUpstream(id) {
    var seen = {};
    var stack = [id];
    while (stack.length) {
      var cur = stack.pop();
      (S.up[cur] || []).forEach(function (e) {
        if (!seen[e.p]) { seen[e.p] = 1; stack.push(e.p); }
      });
    }
    return Object.keys(seen).length;
  }

  function showStandard(id, btn) {
    var existing = btn.parentNode.querySelector('[data-std-text="' + id + '"]');
    if (existing) { existing.remove(); btn.textContent = '看条文'; return; }
    btn.disabled = true;
    var old = btn.textContent;
    btn.textContent = '加载中';
    var ensure = S.standards ? Promise.resolve(S.standards)
      : getJSON('standards.json').then(function (d) { S.standards = d; return d; });
    ensure.then(function (std) {
      var item = std[id];
      var div = document.createElement('div');
      div.setAttribute('data-std-text', id);
      div.style.cssText = 'margin:6px 0 2px;padding:8px 10px;background:#f7f8fb;border-radius:7px;line-height:1.7;font-size:12px;';
      div.textContent = item ? (item.text || '（条目没有正文）') : '（课标库里没有这条的正文）';
      btn.parentNode.appendChild(div);
      btn.disabled = false;
      btn.textContent = '收起';
    }).catch(function () {
      btn.disabled = false;
      btn.textContent = old;
      toast('课标条文加载失败，稍后再试');
    });
  }

  function loadSamples() {
    var box = $('q-body');
    if (!box || box.dataset.loaded === '1' || box.dataset.loading === '1') return;
    box.dataset.loading = '1';
    var ensure = S.questions ? Promise.resolve(S.questions)
      : getJSON('questions/' + S.subject + '.json').then(function (d) { S.questions = d; return d; });
    ensure.then(function (all) {
      var mine = all.filter(function (q) { return q.topicId === S.sel.id; });
      var order = { basic: 0, standard: 1, advanced: 2 };
      mine.sort(function (a, b) { return (order[a.difficulty] == null ? 3 : order[a.difficulty]) - (order[b.difficulty] == null ? 3 : order[b.difficulty]); });
      mine = mine.slice(0, 3);
      box.dataset.loaded = '1';
      delete box.dataset.loading;
      var cnt = $('q-count');
      if (cnt) cnt.textContent = mine.length + ' 道';
      if (!mine.length) {
        box.innerHTML = '<span style="color:#9aa1ae">这个知识点暂时没有配题。</span>';
        return;
      }
      box.innerHTML = mine.map(function (q, i) {
        var opts = (q.choices || []).map(function (c) {
          return '<li class="opt"><span class="key">' + esc(c.key || '') + '</span>' + esc(c.text || '') + '</li>';
        }).join('');
        return '<div class="q-item" data-q="' + i + '">' +
          '<div class="prompt">' + esc(q.prompt) + '</div>' +
          (opts ? '<ul class="opts">' + opts + '</ul>' : '') +
          '<div class="q-actions"><button class="mini-btn" data-reveal="' + i + '">显示答案</button>' +
          '<span style="font-size:11px;color:#9aa1ae;align-self:center">' + esc(q.difficulty || '') + '</span></div>' +
          '<div class="ans">答案：' + esc(q.answer) + (q.explanation ? '<br>解析：' + esc(q.explanation) : '') + '</div>' +
          '</div>';
      }).join('');
      box.querySelectorAll('[data-reveal]').forEach(function (b) {
        b.addEventListener('click', function () {
          var item = b.closest('.q-item');
          var on = item.classList.toggle('revealed');
          b.textContent = on ? '收起答案' : '显示答案';
        });
      });
    }).catch(function () {
      delete box.dataset.loading;
      box.innerHTML = '<span style="color:#9aa1ae">题库没加载出来，<button class="mini-btn" id="q-retry">重试</button></span>';
      var r = $('q-retry');
      if (r) r.addEventListener('click', function () { box.dataset.loaded = ''; loadSamples(); });
    });
  }

  function showChainPanel(t) {
    var chain = [];
    var cur = t.id;
    var guard = 0;
    while (cur && guard++ < 60) {
      chain.unshift(S.byId[cur]);
      var su = (S.up[cur] || []).slice().sort(function (a, b) {
        if (a.soft !== b.soft) return a.soft ? 1 : -1;
        return (S.order[a.p] || 0) - (S.order[b.p] || 0);
      });
      cur = su.length ? su[0].p : null;
    }
    var html = '<p class="dx-rule">沿「硬先修优先」的主干回溯，从最基础的一步排到这里，共 <b>' + chain.length + '</b> 步。</p>';
    html += '<ol class="dx-path" style="margin-top:0">' + chain.map(function (n, i) {
      var style = n.id === t.id ? ' style="color:#c2410c;font-weight:600"' : '';
      return '<li' + style + '><span class="m">' + (i + 1) + '</span><span class="nm">' + esc(n.name) +
        '<span style="color:#9aa1ae"> · ' + esc(volumeOf(n.chapter)) + '</span></span></li>';
    }).join('') + '</ol>';
    html += '<div class="dx-actions"><button class="mini-btn" id="chain-close">关闭</button></div>';
    $('dx-title').textContent = '先修链 · ' + t.name;
    $('dx-body').innerHTML = html;
    var ovx = $('dx-overlay'); if (ovx) ovx.style.display = '';
    $('dx-overlay').classList.add('show');
    $('chain-close').addEventListener('click', closeDx);
  }

  /* ------------------------------------------------------------------ *
   *  前置诊断
   * ------------------------------------------------------------------ */
  var DX = null;

  function openDiagnosis(t) {
    DX = { target: t, cur: t.id, path: [], asked: 0 };
    $('dx-title').textContent = '诊断 · ' + t.name;
    var ovx = $('dx-overlay'); if (ovx) ovx.style.display = '';
    $('dx-overlay').classList.add('show');
    $('dx-body').innerHTML = '<p class="dx-rule">正在加载题库…</p>';
    var ensure = S.questions ? Promise.resolve(S.questions)
      : getJSON('questions/' + S.subject + '.json').then(function (d) { S.questions = d; return d; });
    ensure.then(function () {
      DX.qmap = {};
      S.questions.forEach(function (q) {
        if (q.topicId) (DX.qmap[q.topicId] = DX.qmap[q.topicId] || []).push(q);
      });
      renderDxIntro();
    }).catch(function () {
      $('dx-body').innerHTML = '<p class="dx-rule">题库加载失败，换个时间再试。</p>';
    });
  }

  function closeDx() {
    $('dx-overlay').classList.remove('show');
    DX = null;
  }

  function dxPickQuestion(topicId) {
    var qs = (DX.qmap[topicId] || []).filter(function (q) {
      return q.type === 'choice' || q.type === 'numeric';
    });
    if (!qs.length) return null;
    var order = { basic: 0, standard: 1, advanced: 2 };
    qs.sort(function (a, b) { return (order[a.difficulty] == null ? 3 : order[a.difficulty]) - (order[b.difficulty] == null ? 3 : order[b.difficulty]); });
    var used = DX.path.map(function (p) { return p.qid; });
    for (var i = 0; i < qs.length; i++) if (used.indexOf(qs[i].id) < 0) return qs[i];
    return null;
  }

  function renderDxIntro() {
    var t = DX.target;
    var ups = (S.up[t.id] || []).length;
    $('dx-body').innerHTML = '<p class="dx-rule">规则：先问目标点自己的基础题。答对，说明这一层你会；' +
      '<b>答错就沿先修关系往下追一层</b>，继续问，直到某一层答对，或者追到最基础的起点。</p>' +
      (ups ? '<p class="dx-rule">这个知识点有 ' + ups + ' 个直接先修，最多往下追 6 层。</p>' : '') +
      '<div class="dx-actions"><button class="mini-btn" id="dx-start" style="background:#2b2f38;color:#fff;border-color:#2b2f38;padding:8px 16px">开始（约 1–4 题）</button></div>';
    $('dx-start').addEventListener('click', dxStep);
  }

  function dxStep() {
    var q = dxPickQuestion(DX.cur);
    if (!q) { dxConclude('noq'); return; }
    DX.current = q;
    DX.asked++;
    var t = S.byId[DX.cur];
    var depth = DX.path.length;
    var html = '<div class="dx-step">第 ' + DX.asked + ' 题 · ' +
      (depth === 0 ? '正在检查目标点本身' : '正在检查上游第 ' + depth + ' 层') +
      ' · ' + esc(t.stage) + '</div>' +
      '<div class="dx-q">' + esc(q.prompt) + '</div>';

    if (q.type === 'choice') {
      html += '<div class="dx-opts">' + (q.choices || []).map(function (c) {
        return '<button class="dx-opt" data-key="' + esc(c.key) + '"><b style="margin-right:5px">' + esc(c.key) + '</b>' + esc(c.text) + '</button>';
      }).join('') + '</div>';
    } else {
      html += '<div class="dx-input-row"><input id="dx-input" placeholder="填数字，多个答案用逗号隔开" autocomplete="off">' +
        '<button class="mini-btn" id="dx-submit">提交</button></div>';
    }

    html += '<div class="dx-path">' + DX.path.map(function (p) {
      return '<li class="' + (p.ok ? 'ok' : 'bad') + '"><span class="m">' + (p.ok ? '✓' : '✗') + '</span>' +
        '<span class="nm">' + esc(p.name) + '</span></li>';
    }).join('') + '</div>';

    html += '<div class="dx-actions"><button class="mini-btn" id="dx-quit">结束诊断</button>' +
      '<button class="mini-btn" id="dx-skip">这题跳过</button></div>';

    $('dx-body').innerHTML = html;

    if (q.type === 'choice') {
      $('dx-body').querySelectorAll('.dx-opt').forEach(function (b) {
        b.addEventListener('click', function () { dxJudge(b.dataset.key, b); });
      });
    } else {
      var input = $('dx-input');
      input.focus();
      input.addEventListener('keydown', function (e) { if (e.key === 'Enter') dxJudge(input.value); });
      $('dx-submit').addEventListener('click', function () { dxJudge(input.value); });
    }
    $('dx-quit').addEventListener('click', function () { dxConclude('quit'); });
    $('dx-skip').addEventListener('click', function () { dxEscalate(true); });
  }

  function normNum(s) {
    return String(s == null ? '' : s)
      .replace(/[，、;；]/g, ',')
      .replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 65248); })
      .replace(/\s+/g, '');
  }

  function dxJudge(answer, btn) {
    var q = DX.current;
    var right = String(q.answer == null ? '' : q.answer);
    var ok = false;

    if (q.type === 'choice') {
      ok = normNum(answer).toUpperCase() === normNum(right).toUpperCase();
      if (btn) {
        btn.classList.add(ok ? 'ok' : 'bad');
        $('dx-body').querySelectorAll('.dx-opt').forEach(function (b) {
          if (!ok && normNum(b.dataset.key).toUpperCase() === normNum(right).toUpperCase()) b.classList.add('ok');
          b.disabled = true;
        });
      }
    } else {
      var mine = normNum(answer).split(',').filter(function (x) { return x !== ''; });
      var want = normNum(right).split(',').filter(function (x) { return x !== ''; });
      if (mine.length === want.length && mine.length > 0) {
        ok = want.every(function (w, i) {
          var a = parseFloat(mine[i]), b = parseFloat(w);
          if (isNaN(a) || isNaN(b)) return normNum(mine[i]) === normNum(w);
          return Math.abs(a - b) < 1e-6;
        });
      }
    }

    var t = S.byId[DX.cur];
    DX.path.push({ id: DX.cur, name: t.name, ok: ok, qid: q.id });
    if (!ok) recordWrong(q, t, answer);

    var body = $('dx-body');
    var fb = document.createElement('div');
    fb.className = 'dx-feedback ' + (ok ? 'ok' : 'bad');
    fb.innerHTML = (ok ? '答对了：这一层你会。' : '答错了。正确答案：' + esc(right)) +
      (q.explanation ? '<span class="why">' + esc(q.explanation) + '</span>' : '');
    body.insertBefore(fb, body.firstChild);

    // 答完后等用户看完解析再走，别一秒就翻页
    var oldActions = body.querySelector('.dx-actions');
    if (oldActions) oldActions.remove();
    var nextWrap = document.createElement('div');
    nextWrap.className = 'dx-actions';
    var nextBtn = document.createElement('button');
    nextBtn.className = 'mini-btn';
    nextBtn.style.cssText = 'background:#2b2f38;color:#fff;border-color:#2b2f38;padding:7px 14px';
    nextBtn.textContent = ok ? '看结论' : '继续往下追一层';
    nextBtn.addEventListener('click', function () {
      if (!DX) return;
      if (ok) dxConclude('ok');
      else dxEscalate();
    });
    nextWrap.appendChild(nextBtn);
    body.appendChild(nextWrap);
  }

  function dxEscalate(skip) {
    if (!DX) return;
    var t = S.byId[DX.cur];
    var ups = (S.up[t.id] || []).slice().sort(function (a, b) {
      if (a.soft !== b.soft) return a.soft ? 1 : -1;
      return (S.order[a.p] || 0) - (S.order[b.p] || 0);
    });
    var next = null;
    for (var i = 0; i < ups.length; i++) {
      if (dxPickQuestion(ups[i].p)) { next = ups[i].p; break; }
    }
    if (DX.path.length >= 6 && next) { dxConclude('deep'); return; }
    if (!next) { dxConclude('bottom'); return; }
    DX.cur = next;
    dxStep();
  }

  function dxConclude(kind) {
    var path = DX.path;
    var lastBad = null, lastOk = null;
    path.forEach(function (p) { if (p.ok) lastOk = p; });
    for (var i = path.length - 1; i >= 0; i--) { if (!path[i].ok) { lastBad = path[i]; break; } }

    var html = '<p class="dx-rule">诊断结束，一路问到的结果：</p>';
    html += '<ol class="dx-path" style="margin-top:0">' + path.map(function (p) {
      return '<li class="' + (p.ok ? 'ok' : 'bad') + '"><span class="m">' + (p.ok ? '✓' : '✗') + '</span>' +
        '<span class="nm">' + esc(p.name) + '</span></li>';
    }).join('') + '</ol>';

    var concl;
    if (!path.length) {
      concl = '还没答题就结束了。';
    } else if (kind === 'ok') {
      concl = path.length === 1
        ? '<strong>' + esc(path[0].name) + '</strong> 这一层你会。如果平时还是卡在这一类题，问题多半不在先修链上，看看审题和计算。'
        : '缺口在 <strong>' + esc(lastBad.name) + '</strong>：它下面那一层你能做对，上面这一层没做对，问题就卡在这一步。';
    } else if (kind === 'bottom' || kind === 'deep') {
      concl = lastOk
        ? '一路往下追都答错了，最近一处能答对的是 <strong>' + esc(lastOk.name) + '</strong>，缺口在它后面这一层。'
        : '从目标点追到最基础的起点都没答对，先把 <strong>' + esc(path[path.length - 1].name) + '</strong> 这一层补起来。';
    } else if (kind === 'noq') {
      concl = '这条链上有知识点没配可判分的题，诊断只能到这里。可以点开详情看样题。';
    } else {
      concl = '诊断提前结束，答过的题都记进错题本了。';
    }

    html += '<div class="dx-conclusion">' + concl + '</div>';
    html += '<div class="dx-actions">' +
      '<button class="mini-btn" id="dx-again">再诊断一次</button>' +
      (lastBad ? '<button class="mini-btn" id="dx-goto">跳到「' + esc(lastBad.name) + '」</button>' : '') +
      '<button class="mini-btn" id="dx-done">关闭</button></div>';

    $('dx-body').innerHTML = html;
    $('dx-again').addEventListener('click', function () { openDiagnosis(DX.target); });
    $('dx-done').addEventListener('click', closeDx);
    var go = $('dx-goto');
    if (go && lastBad) {
      go.addEventListener('click', function () {
        var target = lastBad.id;
        closeDx();
        selectTopic(target, true);
      });
    }
    renderWrongBadge();
  }

  /* ------------------------------------------------------------------ *
   *  错题本
   * ------------------------------------------------------------------ */
  var WRONG_KEY = 'kg_wrong_v1';

  function readWrong() {
    try { return JSON.parse(localStorage.getItem(WRONG_KEY) || '[]'); } catch (e) { return []; }
  }
  function writeWrong(list) {
    try { localStorage.setItem(WRONG_KEY, JSON.stringify(list.slice(0, 300))); } catch (e) { }
    renderWrongBadge();
  }
  function recordWrong(q, topic, mine) {
    var list = readWrong();
    list.unshift({
      topicId: topic.id, topicName: topic.name, subject: S.subject,
      qid: q.id, prompt: q.prompt, answer: q.answer, mine: mine, ts: Date.now()
    });
    writeWrong(list);
  }
  function renderWrongBadge() {
    var n = readWrong().length;
    var b = $('wrong-badge');
    b.textContent = n;
    b.style.display = n ? 'inline-block' : 'none';
  }

  function renderWrong() {
    var list = readWrong();
    var html = '<div class="page-inner"><h1>错题本</h1>' +
      '<p class="lead">诊断时答错的题会自动记在这里，存在你自己的浏览器里（换设备不同步）。共 ' + list.length + ' 条。</p>';

    if (!list.length) {
      html += '<div class="prose"><p>还没有错题。随便进一个知识点，点「诊断这个知识点」，答错的题就会记到这里。</p>' +
        '<p><a href="#/" style="color:#2563eb">去看知识点 →</a></p></div>';
    } else {
      html += '<div class="dx-actions" style="margin-bottom:14px"><button class="mini-btn" id="wrong-clear">清空错题本</button></div>';
      html += list.map(function (w, i) {
        var d = new Date(w.ts);
        var when = (d.getMonth() + 1) + '月' + d.getDate() + '日 ' +
          ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
        return '<div class="wrong-item">' +
          '<div class="top"><a class="t" href="#/e/' + w.subject + '/' + w.topicId + '">' + esc(w.topicName) + '</a>' +
          '<span class="when">' + when + '</span></div>' +
          '<div class="q">' + esc(w.prompt) + '</div>' +
          '<div class="a">你答：<b>' + esc(w.mine || '（空）') + '</b>　正确答案：' + esc(w.answer) + '</div>' +
          '<div class="acts"><button class="mini-btn" data-del="' + i + '">删掉这条</button>' +
          '<a class="mini-btn" href="#/e/' + w.subject + '/' + w.topicId + '">回到知识点</a></div>' +
          '</div>';
      }).join('');
    }
    html += '</div>';
    mountPage(html);
    document.title = '错题本 · 中小学知识图谱';

    var clear = $('wrong-clear');
    if (clear) clear.addEventListener('click', function () {
      if (!confirm('清空后不可恢复，确定？')) return;
      writeWrong([]);
      renderWrong();
    });
    document.querySelectorAll('[data-del]').forEach(function (b) {
      b.addEventListener('click', function () {
        var l2 = readWrong();
        l2.splice(Number(b.dataset.del), 1);
        writeWrong(l2);
        renderWrong();
      });
    });
    renderWrongBadge();
  }

  /* ------------------------------------------------------------------ *
   *  页面挂载：首页 / 关于 / 错题本
   * ------------------------------------------------------------------ */
  function mountPage(innerHtml) {
    var appEl = document.querySelector('.app');
    var old = appEl.querySelector('.page');
    if (old) old.remove();
    var wrap = document.createElement('div');
    wrap.className = 'page';
    wrap.innerHTML = innerHtml;
    appEl.insertBefore(wrap, appEl.querySelector('.attrib'));
    $('app-body').style.display = 'none';
  }
  function clearPage() {
    var appEl = document.querySelector('.app');
    var old = appEl.querySelector('.page');
    if (old) old.remove();
    $('app-body').style.display = '';
  }

  function renderHome() {
    var app = S.app;
    var st = app.stats;
    var subjects = app.subjects.filter(function (s) { return s.topics > 0; });
    mountPage('<div class="page-inner">' +
      '<h1>中小学知识图谱</h1>' +
      '<p class="lead">13 个学科的知识点、先修关系与配套题，按国家课程标准逐条核对，人教/统编教材章节对应。<br>' +
      '选一个学科进去：左边目录按册和单元排，中间只画当前知识点附近的先修图，右边是详情与诊断。</p>' +
      '<div class="stat-row">' +
      '<div class="s"><b>' + subjects.length + '</b><span>个学科</span></div>' +
      '<div class="s"><b>' + fmt(st.topics) + '</b><span>个知识点</span></div>' +
      '<div class="s"><b>' + fmt(st.deps) + '</b><span>条先修关系</span></div>' +
      '<div class="s"><b>' + fmt(st.questions) + '</b><span>道题</span></div>' +
      '<div class="s"><b>' + fmt(st.standards) + '</b><span>条课标条目</span></div>' +
      '</div>' +
      '<div class="card-grid">' + subjects.map(function (s) {
        return '<a class="subj-card" href="#/e/' + s.code + '">' +
          '<div class="name">' + esc(s.name) + '</div>' +
          '<div class="stages">' + esc(s.stages) + '</div>' +
          '<div class="nums"><b>' + fmt(s.topics) + '</b> 知识点 · <b>' + fmt(s.questions) + '</b> 题</div>' +
          '</a>';
      }).join('') + '</div>' +
      '<p class="lead" style="margin-top:22px;font-size:12px">数据：cn-math-taxonomy（作者肖杨，CC BY-NC 4.0），本站已修改。<a href="#/about" style="color:#2563eb">出处、改动与质量提醒 →</a></p>' +
      '</div>');
    document.title = '中小学知识图谱 · 学习路径';
  }

  function renderAbout() {
    var app = S.app;
    var up = app.upstream || {};
    mountPage('<div class="page-inner"><h1>出处、改动与质量提醒</h1>' +
      '<div class="prose">' +
      '<h2>数据来源</h2>' +
      '<p>本站全部知识内容（知识点、先修关系、配套题、课标条目编号）来自开源项目 ' +
      '<a href="https://github.com/xiaoyang111222/cn-math-taxonomy" target="_blank" rel="noopener" style="color:#2563eb">cn-math-taxonomy</a>，' +
      '作者：' + esc(up.author || '肖杨') + '，以 <a href="' + esc(up.license_url || 'https://creativecommons.org/licenses/by-nc/4.0/deed.zh-hans') + '" target="_blank" rel="noopener" style="color:#2563eb">CC BY-NC 4.0</a> 授权使用。' +
      (up.commit ? '<br>取用的上游版本：<code>' + esc(up.commit) + '</code>（' + esc(up.commit_date || '') + '）。' : '') +
      '<br>本站数据生成时间：' + esc(app.generated) + '。</p>' +
      '<h2>本站改了什么</h2>' +
      '<ul><li>把上游单体 JSON 拆成按学科分片（节点、正文、先修边、题库分开存放），裁掉前端用不到的字段；</li>' +
      '<li>重写了整套界面与交互：三栏布局、局部先修关系图、前置诊断、错题本；</li>' +
      '<li>知识点原文、先修强度、题目的对错判定均未改动。</li></ul>' +
      '<h2>许可与使用边界</h2>' +
      '<div class="warn">CC BY-NC 4.0 要求署名、注明是否修改，并<b>禁止商业使用</b>。不得用于付费课程、付费应用、机构收费服务或售卖题库；商业使用须向原作者取得单独授权。</div>' +
      '<p>上游作者联系方式：X <code>@hassanyehiaa</code>、邮箱 <code>499749204@qq.com</code>，或在 GitHub 仓库提 Issue。</p>' +
      '<h2>质量提醒</h2><ul>' +
      (app.notice || []).slice(2).map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') +
      '</ul><p>本站是学习辅助工具，不替代教材、课标原文与老师判断。发现内容错误，以上游仓库为准反馈。</p>' +
      '</div></div>');
    document.title = '出处与授权 · 中小学知识图谱';
  }

  /* ------------------------------------------------------------------ *
   *  全站搜索
   * ------------------------------------------------------------------ */
  function openSearch() {
    var so = $('search-overlay'); if (so) so.style.display = '';
    $('search-overlay').classList.add('show');
    var inp = $('global-search');
    inp.value = '';
    setTimeout(function () { inp.focus(); }, 30);
    if (S.searchIndex) { renderSearchResults(''); return; }
    $('search-results').innerHTML = '<div class="sr-empty">正在加载索引…</div>';
    getJSON('search.json').then(function (rows) {
      S.searchIndex = rows;
      renderSearchResults('');
    }).catch(function () {
      $('search-results').innerHTML = '<div class="sr-empty">索引加载失败，稍后再试。</div>';
    });
  }
  function closeSearch() { $('search-overlay').classList.remove('show'); }

  function renderSearchResults(q) {
    if (!S.searchIndex) return;
    var box = $('search-results');
    q = (q || '').trim();
    var nameOf = {};
    (S.app.subjects || []).forEach(function (s) { nameOf[s.code] = s.name; });
    var rows = S.searchIndex;
    var hits = [];
    if (!q) {
      hits = rows.slice(0, 12);
    } else {
      var low = q.toLowerCase();
      for (var i = 0; i < rows.length && hits.length < 30; i++) {
        if (rows[i][1].toLowerCase().indexOf(low) >= 0) hits.push(rows[i]);
      }
    }
    if (!hits.length) {
      box.innerHTML = '<div class="sr-empty">没找到「' + esc(q) + '」。换个说法试试，只写关键词更容易命中。</div>';
      return;
    }
    box.innerHTML = hits.map(function (r) {
      var n = r[1];
      var label = esc(n);
      if (q) {
        var idx = n.toLowerCase().indexOf(q.toLowerCase());
        if (idx >= 0) {
          label = esc(n.slice(0, idx)) + '<mark>' + esc(n.slice(idx, idx + q.length)) + '</mark>' + esc(n.slice(idx + q.length));
        }
      }
      return '<button class="sr-item" data-subj="' + r[2] + '" data-id="' + r[0] + '">' +
        '<div class="n">' + label + '</div>' +
        '<div class="m">' + esc(nameOf[r[2]] || r[2]) + ' · ' + esc(r[0]) + '</div></button>';
    }).join('');
    box.querySelectorAll('.sr-item').forEach(function (b) {
      b.addEventListener('click', function () {
        closeSearch();
        location.hash = '#/e/' + b.dataset.subj + '/' + b.dataset.id;
      });
    });
  }

  boot();

  /* ------------------------------------------------------------------ *
   *  访问统计（跨访客共享的轻量计数；同一浏览器同一天只计一次）
   * ------------------------------------------------------------------ */
  var STAT_NS = 'k12zhishitupu-kg';
  var STAT_API = 'https://abacus.jasoncameron.dev/';

  function statToday() {
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }

  function statFetch(path) {
    return new Promise(function (res, rej) {
      var ctl = window.AbortController ? new AbortController() : null;
      var timer = setTimeout(function () { if (ctl) ctl.abort(); rej(new Error('timeout')); }, 6000);
      fetch(STAT_API + path, { cache: 'no-store', signal: ctl ? ctl.signal : undefined })
        .then(function (r) { return r.json(); })
        .then(function (d) { clearTimeout(timer); res(d); })
        .catch(function (e) { clearTimeout(timer); rej(e); });
    });
  }

  function renderStats(total, day, stale) {
    var el = $('stat-line');
    if (!el || total == null) return;
    el.innerHTML = '累计浏览 <b>' + fmtNum(total) + '</b> · 今日浏览 <b>' + fmtNum(day == null ? 0 : day) + '</b>' +
      (stale ? ' <span class="stale">（离线缓存）</span>' : '');
  }

  function fmtNum(n) {
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  function initStats() {
    var today = statToday();
    var dayKey = 'd-' + today.replace(/-/g, '');
    var cache = null, lastHit = '';
    try { cache = JSON.parse(localStorage.getItem('kg_stat_cache') || 'null'); } catch (e) { cache = null; }
    try { lastHit = localStorage.getItem('kg_stat_hit') || ''; } catch (e) { lastHit = ''; }
    if (cache && cache.date === today) renderStats(cache.total, cache.day, false);

    var first = lastHit !== today;
    var actions = [statFetch((first ? 'hit/' : 'get/') + STAT_NS + '/total')
      .then(function (d) { return d.value; }).catch(function () { return null; })];
    // 今日：第一次访问才自增；之前已计过就直接读
    actions.push(statFetch((first ? 'hit/' : 'get/') + STAT_NS + '/' + dayKey)
      .then(function (d) { return d.value; }).catch(function () { return null; }));

    Promise.all(actions).then(function (v) {
      var total = v[0], day = v[1];
      var ok = total != null || day != null;
      if (ok) {
        var rec = { date: today, total: total == null ? (cache ? cache.total : 0) : total, day: day == null ? 0 : day };
        try {
          localStorage.setItem('kg_stat_cache', JSON.stringify(rec));
          if (first) localStorage.setItem('kg_stat_hit', today);
        } catch (e) {}
        renderStats(rec.total, rec.day, false);
      } else if (cache) {
        renderStats(cache.total, cache.date === today ? cache.day : null, cache.date !== today);
      }
    });
  }

})();
