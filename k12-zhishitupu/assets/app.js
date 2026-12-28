/* 知识星球 · 中小学知识图谱
 * 纯静态前端：按学科懒加载 JSON 分片，无构建工具、无依赖。
 * 数据来源 cn-math-taxonomy（肖杨），CC BY-NC 4.0，非商业使用。
 */
(function () {
  'use strict';

  var DATA = 'data/';
  var app = document.getElementById('app');

  var TYPES = {
    conceptual: '概念性', procedural: '程序性', reasoning: '推理',
    application: '应用', modeling: '建模'
  };

  var S = {
    meta: null, subjects: [], sb: {}, index: [], byId: new Map(),
    tmap: {}, pre: {}, suc: {}, qmap: {}, std: null,
    stage: {}, query: '', ready: false
  };

  /* ===================== 工具 ===================== */

  function getJSON(p, tries) {
    tries = (tries == null) ? 3 : tries;
    return fetch(DATA + p).then(function (r) {
      if (!r.ok) throw new Error(p + ' → HTTP ' + r.status);
      return r.json();
    }).catch(function (e) {
      // 静态托管/CDN 偶发 5xx 或超时：退避重试，别直接把错误抛给用户
      if (tries <= 1) throw e;
      return new Promise(function (ok) { setTimeout(ok, 500); })
        .then(function () { return getJSON(p, tries - 1); });
    });
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function n3(n) {
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  function gradeLabel(g) {
    g = Number(g);
    if (!g) return '全学段';
    if (g >= 1 && g <= 6) return ['一', '二', '三', '四', '五', '六'][g - 1] + '年级';
    if (g >= 7 && g <= 9) return ['七', '八', '九'][g - 7] + '年级';
    if (g === 10) return '高一';
    if (g === 11) return '高二';
    if (g === 12) return '高三';
    return '高中';
  }

  function stageOf(t) {
    if (t.stage) return t.stage;
    var g = Number(t.grade);
    if (!g) return '全学段';
    if (g <= 6) return '小学';
    if (g <= 9) return '初中';
    return '高中';
  }

  function subjName(code) {
    var s = S.sb[code];
    return s ? s.name : code;
  }

  function tag(text, cls) {
    return '<span class="tag' + (cls ? ' ' + cls : '') + '">' + esc(text) + '</span>';
  }

  function fail(msg) {
    app.innerHTML = '<div class="panel"><h1>加载失败</h1><p class="desc">' +
      esc(msg) + '</p><p class="desc" style="font-size:13px;color:#6d7c91">' +
      '如果是从本地直接双击打开 index.html，浏览器会禁止读取 JSON 分片。' +
      '请用本地服务器预览：<code>python3 -m http.server 8000</code>，再访问 http://localhost:8000/</p></div>';
  }

  function scrollTop() { window.scrollTo(0, 0); }

  /* ===================== 数据加载 ===================== */

  function ensureTopics(code) {
    if (S.tmap[code]) return Promise.resolve(S.tmap[code]);
    return getJSON('topics/' + code + '.json').then(function (arr) {
      var m = new Map();
      arr.forEach(function (t) { m.set(t.id, t); });
      S.tmap[code] = m;
      return m;
    });
  }

  function ensureDeps(code) {
    if (S.pre[code]) return Promise.resolve();
    return getJSON('deps/' + code + '.json').then(function (arr) {
      var pre = new Map(), suc = new Map();
      arr.forEach(function (e) {
        if (!pre.has(e.t)) pre.set(e.t, []);
        pre.get(e.t).push(e);
        if (!suc.has(e.p)) suc.set(e.p, []);
        suc.get(e.p).push(e);
      });
      S.pre[code] = pre;
      S.suc[code] = suc;
    });
  }

  function ensureQs(code) {
    if (S.qmap[code]) return Promise.resolve();
    return getJSON('questions/' + code + '.json').then(function (arr) {
      var m = new Map();
      arr.forEach(function (q) {
        if (!m.has(q.topicId)) m.set(q.topicId, []);
        m.get(q.topicId).push(q);
      });
      S.qmap[code] = m;
    });
  }

  function ensureStd() {
    if (S.std) return Promise.resolve(S.std);
    return getJSON('standards.json').then(function (o) { S.std = o; return o; });
  }

  function topicById(id) {
    var s = S.byId.get(id);
    if (!s) return null;
    var m = S.tmap[s.subject];
    return (m && m.get(id)) || s;
  }

  /* ===================== 路由 ===================== */

  function route() {
    var h = (location.hash || '').replace(/^#/, '');
    if (!h || h === '/') return { v: 'home' };
    var seg = h.split('/').filter(Boolean);
    if (seg[0] === 's' && seg[1]) return { v: 'subject', code: seg[1] };
    if (seg[0] === 't' && seg[1]) return { v: 'topic', id: seg[1] };
    if (seg[0] === 'chain' && seg[1]) return { v: 'chain', id: seg[1] };
    if (seg[0] === 'dx' && seg[1]) return { v: 'dx', id: seg[1] };
    if (seg[0] === 'about') return { v: 'about' };
    return { v: 'home' };
  }

  function render() {
    var r = route();
    scrollTop();
    app.onclick = null;
    if (!S.ready) return;
    if (r.v === 'home') return vHome();
    if (r.v === 'subject') return vSubject(r.code);
    if (r.v === 'topic') return vTopic(r.id);
    if (r.v === 'chain') return vChain(r.id);
    if (r.v === 'dx') return vDx(r.id);
    if (r.v === 'about') return vAbout();
  }

  /* ===================== 视图：首页 ===================== */

  function vHome() {
    var st = S.meta.stats;
    var cards = S.subjects.map(function (s) {
      return '<a class="card' + (s.topics ? '' : ' empty') + '" href="#/s/' + s.code + '">' +
        '<h3>' + esc(s.name) + '</h3>' +
        '<p class="sub">' + esc(s.stages) + '</p>' +
        '<div class="nums"><span><b>' + n3(s.topics) + '</b> 知识点</span>' +
        '<span><b>' + n3(s.questions) + '</b> 题</span></div></a>';
    }).join('');

    app.innerHTML =
      '<section class="hero">' +
        '<h1>中小学知识图谱</h1>' +
        '<p class="lede"><b>' + st.subjects + ' 个学科</b> · <b>' + n3(st.topics) + '</b> 个知识点 · ' +
          '<b>' + n3(st.deps) + '</b> 条先修关系 · <b>' + n3(st.questions) + '</b> 道题<br>' +
          '按国家课程标准逐条核对，人教版/统编版教材章节对应。</p>' +
        '<div class="search"><input id="q" type="search" autocomplete="off" spellcheck="false" ' +
          'placeholder="搜知识点，如 配方法 / 二次函数 / 牛顿第一定律" value="' + esc(S.query) + '"></div>' +
        '<div class="sugs" id="sugs"></div>' +
        '<div id="res" class="res"></div>' +
        '<div class="cards" id="cards">' + cards + '</div>' +
      '</section>' +
      '<section class="how"><h2 class="sec">怎么用</h2><ol>' +
        '<li><b>查一个点</b>：搜到知识点，看它属于哪一册哪一章、课标怎么要求。</li>' +
        '<li><b>看先修链</b>：这个点之前要先会什么，一路回溯到小学。</li>' +
        '<li><b>做前置诊断</b>：答几道基础题，答错就往下追一层，找出真正的缺口。</li>' +
      '</ol></section>';

    var input = document.getElementById('q');
    var res = document.getElementById('res');
    var cardsEl = document.getElementById('cards');
    var sugs = document.getElementById('sugs');

    var hot = ['配方法', '二次函数', '导数', '分数除法', '一元二次方程', '牛顿第一定律', '化学方程式', '现在完成时'];
    sugs.innerHTML = hot.map(function (h) {
      return '<button type="button" data-hot="' + esc(h) + '">' + esc(h) + '</button>';
    }).join('');

    function run() {
      var q = input.value.trim();
      S.query = q;
      if (!q) {
        res.innerHTML = '';
        cardsEl.style.display = '';
        return;
      }
      var hits = search(q);
      cardsEl.style.display = hits.length ? 'none' : '';
      res.innerHTML = hits.length
        ? '<div class="res-meta">命中 ' + hits.length + ' 个知识点' + (hits.length >= 60 ? '（仅显示前 60 条，可再加关键词）' : '') + '</div>' +
          '<div class="res-list">' + hits.map(function (t) {
            return '<a class="res-item" href="#/t/' + t.id + '">' +
              '<span class="nm">' + esc(t.name) + '</span>' +
              '<span class="mt">' + esc(subjName(t.subject)) + ' · ' + esc(gradeLabel(t.grade)) + '</span></a>';
          }).join('') + '</div>'
        : '<div class="res-meta">没找到「' + esc(q) + '」。试试更短的关键词，或换个说法。</div>';
    }

    var timer = null;
    input.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(run, 120);
    });
    sugs.addEventListener('click', function (e) {
      var b = e.target.closest('[data-hot]');
      if (!b) return;
      input.value = b.getAttribute('data-hot');
      run();
    });
    if (S.query) run();
  }

  function search(q) {
    var key = q.toLowerCase().replace(/\s+/g, '');
    var out = [];
    for (var i = 0; i < S.index.length; i++) {
      var t = S.index[i];
      var n = t.name.toLowerCase();
      var s = 0;
      if (n === key) s = 100;
      else if (n.indexOf(key) === 0) s = 82;
      else if (n.indexOf(key) > 0) s = 62;
      else if (String(t.chapter).toLowerCase().indexOf(key) >= 0) s = 26;
      if (s) out.push([s, t]);
    }
    out.sort(function (a, b) {
      return b[0] - a[0] || a[1].name.length - b[1].name.length || (a[1].id < b[1].id ? -1 : 1);
    });
    return out.slice(0, 60).map(function (x) { return x[1]; });
  }

  /* ===================== 视图：学科 ===================== */

  function vSubject(code) {
    var sub = S.sb[code];
    if (!sub) { location.hash = '#/'; return; }
    app.innerHTML = '<div class="loading">加载 ' + esc(sub.name) + ' …</div>';
    ensureTopics(code).then(function () {
      var list = Array.from(S.tmap[code].values());
      var stage = S.stage[code] || '全部';
      var stages = ['全部'].concat(['小学', '初中', '高中'].filter(function (s) {
        return list.some(function (t) { return stageOf(t) === s; });
      }));

      var seg = '<div class="seg">' + stages.map(function (s) {
        return '<button data-stage="' + s + '" class="' + (s === stage ? 'on' : '') + '">' + s + '</button>';
      }).join('') + '</div>';

      var shown = list.filter(function (t) { return stage === '全部' || stageOf(t) === stage; });

      // 按「年级 → 册次(章)」归组：年级按数值升序，章按数据里的首次出现顺序（即教材顺序），
      // 不用 localeCompare —— 否则「第一章/第二章」会被按拼音排反。
      var gmap = new Map();
      shown.forEach(function (t) {
        var g = Number(t.grade) || 0;
        var gv = gmap.get(g);
        if (!gv) {
          gv = { grade: g, stage: stageOf(t), count: 0, cmap: new Map(), corder: [] };
          gmap.set(g, gv);
        }
        gv.count++;
        var c = t.chapter || '';
        var cv = gv.cmap.get(c);
        if (!cv) { cv = { name: c, topics: [] }; gv.cmap.set(c, cv); gv.corder.push(cv); }
        cv.topics.push(t);
      });

      var groups = Array.from(gmap.values()).sort(function (a, b) { return a.grade - b.grade; });

      var out = groups.map(function (g) {
        var chaps = g.corder.map(function (c) {
          return '<div class="chap"><div class="chap-h">' + esc(c.name) + '</div><div class="chips">' +
            c.topics.map(function (t) {
              return '<a class="chip" href="#/t/' + t.id + '">' + esc(t.name) + '</a>';
            }).join('') + '</div></div>';
        }).join('');
        return '<div class="grade"><h3>' + gradeLabel(g.grade) +
          '<span>' + esc(g.stage) + ' · ' + g.count + ' 个点</span></h3>' + chaps + '</div>';
      }).join('');

      app.innerHTML =
        '<div class="crumb"><a href="#/">首页</a><i>/</i>' + esc(sub.name) + '</div>' +
        '<h2 class="sec" style="margin-top:4px">' + esc(sub.name) +
          '<small>' + n3(sub.topics) + ' 个知识点 · ' + n3(sub.deps) + ' 条先修边 · ' + n3(sub.questions) + ' 道题</small></h2>' +
        '<p class="desc" style="font-size:13px;color:#6d7c91;margin-bottom:0">' + esc(sub.stages) + '</p>' +
        seg +
        '<div id="body">' + (shown.length ? out : '<p class="empty-note">该学段暂无知识点。</p>') + '</div>';

      app.querySelector('.seg').addEventListener('click', function (e) {
        var b = e.target.closest('[data-stage]');
        if (!b) return;
        S.stage[code] = b.getAttribute('data-stage');
        vSubject(code);
      });
    }).catch(function (e) { fail(e.message); });
  }

  /* ===================== 视图：知识点 ===================== */

  function vTopic(id) {
    var slim = S.byId.get(id);
    if (!slim) { app.innerHTML = '<div class="panel"><h1>没找到这个知识点</h1><p class="desc">id：' + esc(id) + '</p></div>'; return; }
    var code = slim.subject;
    app.innerHTML = '<div class="loading">加载中…</div>';
    Promise.all([ensureTopics(code), ensureDeps(code)]).then(function () {
      var t = S.tmap[code].get(id);
      if (!t) { fail('知识点 ' + id + ' 不在该学科数据里'); return; }
      var pre = (S.pre[code].get(id) || []).slice();
      var suc = (S.suc[code].get(id) || []).slice();
      pre.sort(function (a, b) { return (a.s === 'hard' ? 0 : 1) - (b.s === 'hard' ? 0 : 1); });
      suc.sort(function (a, b) { return (a.s === 'hard' ? 0 : 1) - (b.s === 'hard' ? 0 : 1); });

      function linkItem(e, otherId) {
        var o = S.byId.get(otherId);
        if (!o) return '';
        return '<a class="linkitem" href="#/t/' + otherId + '">' +
          tag(e.s === 'hard' ? '必需' : '建议', e.s === 'hard' ? 'hard' : '') +
          '<span class="nm">' + esc(o.name) + '</span>' +
          '<span class="why">' + esc(e.r || '') + '</span></a>';
      }

      var crit = (t.mastery_criteria || []).map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('');
      var stds = (t.standards || []).map(function (s) { return s.id; });

      app.innerHTML =
        '<div class="crumb"><a href="#/">首页</a><i>/</i><a href="#/s/' + code + '">' + esc(subjName(code)) + '</a>' +
          '<i>/</i>' + esc(gradeLabel(t.grade)) + '</div>' +

        '<div class="panel">' +
          '<h1>' + esc(t.name) + '</h1>' +
          '<div class="badges">' +
            tag(subjName(code)) + tag(stageOf(t)) + tag(gradeLabel(t.grade) + (t.semester && t.semester !== '全' ? t.semester : '')) +
            (t.domain ? tag(t.domain) : '') +
            (TYPES[t.type] ? tag(TYPES[t.type]) : '') +
            (t.external ? tag('外部关联') : '') +
          '</div>' +
          '<p class="desc" style="font-size:13px;color:#6d7c91">' + esc(t.chapter || '') + '</p>' +
          (t.description ? '<p class="desc" style="margin-top:12px">' + esc(t.description) + '</p>' : '') +

          '<div class="kv">' +
            (crit ? '<h4>掌握标准</h4><ul>' + crit + '</ul>' : '') +
            (t.diagnostic_question && t.diagnostic_question.question ?
              '<h4>诊断提问</h4><p class="desc" style="font-size:14px">' + esc(t.diagnostic_question.question) +
              ' <span style="color:#6d7c91">（参考答：' + esc(t.diagnostic_question.answer) + '）</span></p>' : '') +
            (stds.length ? '<h4>课标条目</h4><p class="desc" style="font-size:13px">' +
              stds.map(function (x) { return tag(x); }).join(' ') +
              ' <button class="btn btn-ghost" style="padding:2px 8px;font-size:12px" data-std="' + esc(stds[0]) + '">看条文</button>' +
              '</p><div id="stdbox"></div>' : '') +
          '</div>' +

          '<div class="btnrow">' +
            '<a class="btn btn-p" href="#/dx/' + id + '">做前置诊断</a>' +
            '<a class="btn" href="#/chain/' + id + '">看先修链</a>' +
          '</div>' +
        '</div>' +

        '<div class="panel">' +
          '<h4 style="margin-top:0">要先会（' + pre.length + '）</h4>' +
          (pre.length ? '<div class="linklist">' + pre.map(function (e) { return linkItem(e, e.p); }).join('') + '</div>'
            : '<p class="empty-note">没有登记的先修点，它是这条链的起点。</p>') +
          '<h4>学完能接上（' + suc.length + '）</h4>' +
          (suc.length ? '<div class="linklist">' + suc.map(function (e) { return linkItem(e, e.t); }).join('') + '</div>'
            : '<p class="empty-note">暂无登记的后继点。</p>') +
        '</div>';

      var btn = app.querySelector('[data-std]');
      if (btn) btn.addEventListener('click', function () {
        var box = document.getElementById('stdbox');
        if (box.dataset.on === '1') { box.innerHTML = ''; box.dataset.on = '0'; return; }
        ensureStd().then(function (std) {
          var ids = (t.standards || []).map(function (s) { return s.id; });
          box.innerHTML = ids.map(function (k) {
            var it = std[k];
            if (!it) return '<div class="explain"><span class="k">' + esc(k) + '（未收录条文）</span></div>';
            return '<div class="explain"><span class="k">' + esc(k) + ' · ' + esc(it.domain || '') +
              (it.verbatim ? '' : ' · 转述') + (it.ref ? ' · ' + esc(it.ref) : '') + '</span>' +
              esc(it.text) + '</div>';
          }).join('');
          box.dataset.on = '1';
        });
      });
    }).catch(function (e) { fail(e.message); });
  }

  /* ===================== 视图：先修链 ===================== */

  function vChain(id) {
    var slim = S.byId.get(id);
    if (!slim) { app.innerHTML = '<div class="panel"><h1>没找到这个知识点</h1></div>'; return; }
    var code = slim.subject;
    app.innerHTML = '<div class="loading">加载中…</div>';
    Promise.all([ensureTopics(code), ensureDeps(code)]).then(function () {
      var depthMemo = new Map(), guard = new Set();

      function depth(tid) {
        if (depthMemo.has(tid)) return depthMemo.get(tid);
        if (guard.has(tid)) return 0;
        guard.add(tid);
        var ps = (S.pre[code].get(tid) || []).filter(function (e) { return e.s === 'hard'; });
        var d = 0;
        ps.forEach(function (e) { d = Math.max(d, depth(e.p) + 1); });
        guard.delete(tid);
        depthMemo.set(tid, d);
        return d;
      }

      // 主干：每层取「往上最深」的 hard 先修
      var spine = [], cur = id, seen = {};
      while (cur && !seen[cur]) {
        seen[cur] = 1;
        spine.push(cur);
        var ps = (S.pre[code].get(cur) || []).filter(function (e) { return e.s === 'hard'; });
        if (!ps.length) break;
        ps.sort(function (a, b) { return depth(b.p) - depth(a.p); });
        cur = ps[0].p;
      }
      spine.reverse(); // 从最基础到目标

      var nodes = spine.map(function (tid, i) {
        var t = S.tmap[code].get(tid) || S.byId.get(tid);
        var isTarget = tid === id;
        var why = '';
        if (i > 0) {
          var from = spine[i - 1];
          var edges = (S.suc[code].get(from) || []).filter(function (e) { return e.t === tid; });
          if (edges.length) why = edges[0].r;
        }
        var divider = '';
        if (i === 0 || stageOf(S.byId.get(spine[i - 1]) || {}) !== stageOf(t)) {
          divider = '<div class="chain-div"><span>' + esc(stageOf(t)) + '</span></div>';
        }
        var side = '';
        if (i > 0) {
          var others = (S.pre[code].get(tid) || []).filter(function (e) {
            return e.s === 'hard' && spine.indexOf(e.p) < 0;
          });
          if (others.length) {
            side = '<div class="node side"><div class="box"><div class="nm" style="font-size:13px;color:#6d7c91">并列前置</div>' +
              others.map(function (e) {
                var o = S.byId.get(e.p);
                return o ? '<div style="margin-top:6px"><a class="chip" href="#/t/' + e.p + '">' + esc(o.name) + '</a></div>' : '';
              }).join('') + '</div></div>';
          }
        }
        return divider + side + '<div class="node' + (isTarget ? ' target' : '') + '">' +
          '<div class="box"><div class="nm">' + esc(t.name) + '</div>' +
          '<div class="meta">' + esc(gradeLabel(t.grade)) + ' · ' + esc(t.chapter || '') + '</div>' +
          (why ? '<p class="why">' + esc(why) + '</p>' : '') + '</div></div>';
      }).join('');

      app.innerHTML =
        '<div class="crumb"><a href="#/">首页</a><i>/</i><a href="#/t/' + id + '">' + esc(slim.name) + '</a><i>/</i>先修链</div>' +
        '<h2 class="sec" style="margin-top:4px">学它之前，要先走完这 ' + spine.length + ' 步</h2>' +
        '<p class="desc" style="font-size:13px;color:#6d7c91">只走「必需（hard）」关系的主干，从最基础的点一路排到目标。</p>' +
        '<div class="chain">' + nodes + '</div>' +
        '<div class="btnrow"><a class="btn btn-p" href="#/dx/' + id + '">直接做诊断</a>' +
          '<a class="btn" href="#/t/' + id + '">回到知识点</a></div>';
    }).catch(function (e) { fail(e.message); });
  }

  /* ===================== 视图：诊断 ===================== */

  var D = null;

  function dxSortedPre(code, id) {
    var ps = (S.pre[code].get(id) || []).slice();
    ps.sort(function (a, b) { return (a.s === 'hard' ? 0 : 1) - (b.s === 'hard' ? 0 : 1); });
    return ps;
  }

  function dxPick(code, id) {
    var all = (S.qmap[code].get(id) || []).slice();
    if (!all.length) return [];
    var auto = all.filter(function (q) { return q.type === 'choice' || q.type === 'numeric'; });
    var pool = auto.length ? auto : all;
    pool.sort(function (a, b) {
      return (a.difficulty === 'basic' ? 0 : 1) - (b.difficulty === 'basic' ? 0 : 1);
    });
    // 前两题：优先 basic
    return pool.slice(0, 2);
  }

  function vDx(id) {
    var slim = S.byId.get(id);
    if (!slim) { app.innerHTML = '<div class="panel"><h1>没找到这个知识点</h1></div>'; return; }
    var code = slim.subject;
    app.innerHTML = '<div class="loading">准备题目…</div>';
    Promise.all([ensureTopics(code), ensureDeps(code), ensureQs(code)]).then(function () {
      D = {
        target: id, code: code, path: [], cur: id, qs: [], qi: 0,
        phase: 'intro', last: null, gap: null, pickKey: null
      };
      renderDx();
    }).catch(function (e) { fail(e.message); });
  }

  function renderDx() {
    var code = D.code;
    var target = topicById(D.target) || S.byId.get(D.target);
    var head = '<div class="crumb"><a href="#/">首页</a><i>/</i><a href="#/t/' + D.target + '">' +
      esc(target.name) + '</a><i>/</i>前置诊断</div>';

    if (D.phase === 'intro') {
      app.innerHTML = head +
        '<div class="result"><h2>诊断：' + esc(target.name) + '</h2>' +
        '<p>规则：先问目标点自己的基础题。答对，说明这一层你会；<b>答错就沿先修关系往下追一层</b>，继续问，直到某一层答对，或者追到最基础的起点。</p>' +
        '<p>这样找出来的缺口，往往不是你以为的那个点。</p>' +
        '<div class="btnrow"><button class="btn btn-p" data-act="start">开始（约 1–4 题）</button>' +
        '<a class="btn" href="#/chain/' + D.target + '">先看看先修链</a></div></div>';
      bindDx();
      return;
    }

    if (D.phase === 'q' || D.phase === 'feedback') {
      var q = D.qs[D.qi];
      var meta = '<div class="qmeta">' + tag(subjName(code)) + tag(gradeLabel((S.byId.get(D.cur) || {}).grade)) +
        '<span>第 ' + (D.qi + 1) + ' / ' + D.qs.length + ' 题</span>' +
        '<span style="margin-left:auto">' + esc((S.byId.get(D.cur) || {}).name || '') + '</span></div>';

      var body = '';
      if (q.type === 'choice' && q.choices) {
        body = '<div class="opts">' + q.choices.map(function (c) {
          var cls = '';
          if (D.phase === 'feedback') {
            if (norm(q.answer) === norm(c.key)) cls = ' ok';
            else if (D.last && norm(D.last.user) === norm(c.key)) cls = ' bad';
          }
          return '<button class="opt' + cls + '" data-act="pick" data-key="' + esc(c.key) + '"' +
            (D.phase === 'feedback' ? ' disabled' : '') + '><b>' + esc(c.key) + '</b><span>' + esc(c.text) + '</span></button>';
        }).join('') + '</div>';
      } else {
        var val = D.last ? esc(D.last.user) : '';
        body = '<div class="ansrow"><input id="dxi" class="inp" autocomplete="off" ' +
          (D.phase === 'feedback' ? 'disabled ' : '') + 'placeholder="' + (q.type === 'numeric' ? '填数字，多个答案用逗号隔开' : '填答案') +
          '" value="' + val + '"><button class="btn btn-p" data-act="submit"' +
          (D.phase === 'feedback' ? ' disabled' : '') + '>提交</button></div>';
      }

      var fb = '';
      if (D.phase === 'feedback' && D.last) {
        fb = '<div class="verdict ' + (D.last.ok ? 'ok' : 'bad') + '">' +
          (D.last.ok ? '✓ 答对了' : '✗ 这题不对') + '</div>' +
          (D.last.ok ? '' : '<div class="explain"><span class="k">正确答案</span>' + esc(q.answer) +
            (q.explanation ? '<span class="k" style="margin-top:8px">解析</span>' + esc(q.explanation) : '') + '</div>') +
          (D.last.ok && q.explanation ? '<div class="explain"><span class="k">解析</span>' + esc(q.explanation) + '</div>' : '') +
          (D.last.manual ? '<p class="desc" style="font-size:12.5px;color:#6d7c91">系统判不准的题，由你自己判定：</p>' +
            '<div class="btnrow" style="margin-top:8px"><button class="btn" data-act="over-ok">我答对了</button>' +
            '<button class="btn" data-act="over-bad">我答错了</button></div>' : '') +
          '<div class="btnrow"><button class="btn btn-p" data-act="next">继续</button></div>';
      }

      var step = '<div class="prow"><span class="ic">·</span><span class="nm">' +
        '<a href="#/t/' + D.cur + '">' + esc((S.byId.get(D.cur) || {}).name || D.cur) + '</a></span>' +
        '<span class="gd">' + esc(gradeLabel((S.byId.get(D.cur) || {}).grade)) + '</span></div>';

      app.innerHTML = head +
        '<div class="dx-head"><span class="tag">正在检查</span><span class="desc" style="font-size:13px;color:#6d7c91">' +
          (D.path.length ? '沿先修回溯 ' + D.path.length + ' 层' : '目标点本身') + '</span></div>' +
        '<div class="qcard">' + meta + '<p class="qtext">' + esc(q.prompt) + '</p>' + body + '</div>' +
        fb +
        '<div style="margin-top:16px">' + step + '</div>';
      bindDx();
      var inp = document.getElementById('dxi');
      if (inp && D.phase === 'q') {
        inp.focus();
        inp.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') { e.preventDefault(); submitNum(); }
        });
      }
      return;
    }

    // phase === result
    renderDxResult(head, target);
  }

  function renderDxResult(head, target) {
    var path = D.path;
    var passIdx = -1;
    for (var i = 0; i < path.length; i++) if (path[i].status === 'pass') { passIdx = i; break; }

    var gapId = null, headline = '', body = '';
    if (passIdx === 0) {
      headline = '这一层你是会的';
      body = '「' + esc(target.name) + '」的基础题都答对了。可以直接开始练它；如果仍觉得吃力，说明卡在更细的运算或题型上，可以挑先修链里的点单独诊断。';
    } else if (passIdx > 0) {
      gapId = path[passIdx - 1].id;
      var gp = S.byId.get(gapId) || {};
      headline = '缺口在「' + esc(gp.name || gapId) + '」';
      body = '你答对了它的先修「' + esc((S.byId.get(path[passIdx].id) || {}).name) + '」，但「' + esc(gp.name || gapId) +
        '」这一层没答对。问题不在更基础的地方，就在这一个点上。';
    } else {
      var lastNode = path[path.length - 1];
      gapId = lastNode ? lastNode.id : D.target;
      var lp = S.byId.get(gapId) || {};
      headline = '一路追到了起点：' + esc(lp.name || gapId);
      body = '从目标到这里每一层都没答对，说明基础缺口在「' + esc(lp.name || gapId) + '」，建议从这里补起，再把下游的点逐个过一遍。';
    }

    var rows = path.map(function (p) {
      var o = S.byId.get(p.id) || {};
      var ic = p.status === 'pass' ? '✓' : (p.status === 'fail' ? '✗' : '–');
      return '<div class="prow ' + p.status + '"><span class="ic">' + ic + '</span>' +
        '<span class="nm"><a href="#/t/' + p.id + '">' + esc(o.name || p.id) + '</a></span>' +
        '<span class="gd">' + esc(gradeLabel(o.grade)) + '</span></div>';
    }).join('');

    app.innerHTML = head +
      '<div class="result"><h2>' + headline + '</h2>' +
      '<p>' + body + '</p>' +
      (gapId ? '<p style="margin-top:12px"><a class="btn btn-p" href="#/t/' + gapId + '">去看「' +
        esc((S.byId.get(gapId) || {}).name || gapId) + '」</a></p>' : '') +
      '<h4 style="font-size:12.5px;color:#6d7c91;margin:22px 0 8px">诊断路径</h4>' +
      '<div class="path">' + rows + '</div>' +
      '<div class="btnrow"><a class="btn" href="#/chain/' + D.target + '">看完整先修链</a>' +
      '<button class="btn" data-act="restart">重新诊断</button></div>' +
      '<p class="desc" style="font-size:12px;color:#6d7c91;margin-top:16px">题库由 AI 生成并经一轮独立审校，未经一线教师复核，结果只作线索，不作为测评结论。</p>' +
      '</div>';
    bindDx();
  }

  function bindDx() {
    var handlers = {
      start: function () { dxGo(D.target); },
      pick: function (el) { answerChoice(el.getAttribute('data-key')); },
      submit: function () { submitNum(); },
      next: function () { advance(); },
      'over-ok': function () { override(true); },
      'over-bad': function () { override(false); },
      restart: function () { vDx(D.target); }
    };
    app.onclick = function (e) {
      var el = e.target.closest('[data-act]');
      if (!el || el.disabled) return;
      var fn = handlers[el.getAttribute('data-act')];
      if (fn) { e.preventDefault(); fn(el); }
    };
  }

  function dxGo(id) {
    var guard = 0;
    while (guard++ < 60) {
      var qs = dxPick(D.code, id);
      if (qs.length) {
        D.cur = id; D.qs = qs; D.qi = 0; D.last = null; D.phase = 'q';
        renderDx();
        return;
      }
      D.path.push({ id: id, status: 'none' });
      var ps = dxSortedPre(D.code, id);
      if (!ps.length) { D.gap = id; D.phase = 'result'; renderDx(); return; }
      id = ps[0].p;
    }
    D.gap = id; D.phase = 'result'; renderDx();
  }

  function answerChoice(key) {
    var q = D.qs[D.qi];
    var ok = norm(q.answer) === norm(key);
    D.last = { ok: ok, user: key, manual: false };
    D.phase = 'feedback';
    renderDx();
  }

  function submitNum() {
    var inp = document.getElementById('dxi');
    if (!inp) return;
    var q = D.qs[D.qi];
    var user = inp.value.trim();
    if (!user) { inp.focus(); return; }
    var manual = (q.type !== 'choice' && q.type !== 'numeric');
    var ok = manual ? false : judge(q, user);
    D.last = { ok: ok, user: user, manual: manual };
    D.phase = 'feedback';
    renderDx();
  }

  function override(ok) {
    if (!D.last) return;
    D.last.ok = ok;
    renderDx();
  }

  function advance() {
    var ok = D.last && D.last.ok;
    if (!ok) {
      // 本层没答对：记为缺口，往下追一层
      D.path.push({ id: D.cur, status: 'fail' });
      var ps = dxSortedPre(D.code, D.cur);
      if (!ps.length) { D.gap = D.cur; D.phase = 'result'; renderDx(); return; }
      dxGo(ps[0].p);
      return;
    }
    if (D.qi + 1 < D.qs.length) { D.qi++; D.last = null; D.phase = 'q'; renderDx(); return; }
    D.path.push({ id: D.cur, status: 'pass' });
    D.phase = 'result';
    renderDx();
  }

  /* ---------- 判题 ---------- */

  function norm(s) {
    return String(s == null ? '' : s)
      .replace(/[\uff10-\uff19]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xfee0); })
      .replace(/[，、]/g, ',')
      .replace(/[．。]/g, '.')
      .replace(/[（]/g, '(').replace(/[）]/g, ')')
      .replace(/\s+/g, '')
      .toLowerCase();
  }

  function judge(q, user) {
    if (q.type === 'choice') return norm(q.answer) === norm(user);
    if (q.type === 'numeric') return numEqual(q.answer, user);
    return norm(q.answer) === norm(user);
  }

  function numEqual(a, b) {
    var A = norm(a).split(','), B = norm(b).split(',');
    if (!B.length || (B.length === 1 && !B[0])) return false;
    if (A.length !== B.length) return false;
    for (var i = 0; i < A.length; i++) {
      var x = parseFloat(A[i]), y = parseFloat(B[i]);
      if (!isNaN(x) && !isNaN(y)) { if (Math.abs(x - y) > 1e-6) return false; }
      else if (A[i] !== B[i]) return false;
    }
    return true;
  }

  /* ===================== 视图：关于 ===================== */

  function vAbout() {
    var up = (S.meta && S.meta.upstream) || {};
    var st = (S.meta && S.meta.stats) || {};
    app.innerHTML =
      '<div class="doc">' +
      '<h1>出处与授权</h1>' +
      '<p>本站是一个静态查询工具，知识点、先修关系、题库与课标条文全部来自开源项目 ' +
        '<a href="' + esc(up.repo || 'https://github.com/xiaoyang111222/cn-math-taxonomy') + '" target="_blank" rel="noopener">cn-math-taxonomy</a>' +
        '（作者：' + esc(up.author || '肖杨') + '），以 ' +
        '<a href="' + esc(up.license_url || 'https://creativecommons.org/licenses/by-nc/4.0/deed.zh-hans') + '" target="_blank" rel="noopener">' +
        esc(up.license || 'CC BY-NC 4.0') + '</a> 授权。</p>' +

      '<h2>本站做了什么改动</h2>' +
      '<ul>' +
        '<li>把上游的单体 JSON 按学科拆成分片，便于按需加载；</li>' +
        '<li>裁剪了前端用不到的字段，保留知识内容的原始文字；</li>' +
        '<li>界面、路由、诊断流程为独立重写，不复用上游站点（math.pansgo.com）的任何页面代码。</li>' +
      '</ul>' +
      '<p class="okbox">按 CC BY-NC 4.0 要求：保留作者署名、注明来源链接、标注本站做过修改，且<strong>不得用于商业用途</strong>' +
        '（付费课程、付费 App、机构收费服务、售卖题库等）。如需商业使用，须向原作者单独取得授权。</p>' +

      '<h2>数据规模</h2>' +
      '<ul><li>知识点 ' + n3(st.topics || 0) + ' 个，先修关系 ' + n3(st.deps || 0) + ' 条（其中必需 ' + n3(st.deps_hard || 0) + ' 条）</li>' +
        '<li>题目 ' + n3(st.questions || 0) + ' 道，课标条目 ' + n3(st.standards || 0) + ' 条</li>' +
        '<li>覆盖 ' + (st.subjects || 0) + ' 个学科，与义务教育/普通高中课程标准对应</li></ul>' +

      '<h2>内容质量提醒</h2>' +
      '<p class="warn">上游作者已明确说明：先修关系的必需/建议强度、诊断题难度均未经一线教师审核；题库由 AI 撰写后另有一轮独立审校，' +
        '但没有教师复核；高中题没有做盲解。本站的诊断结果只能当线索，不能代替正式测评或教师判断。</p>' +

      '<h2>本站信息</h2>' +
      '<p>数据版本：' + esc((S.meta && S.meta.generated) || '—') + ' 生成；上游提交 ' + esc(up.commit || '—') +
        '（' + esc(up.commit_date || '') + '）。</p>' +

      '<h2>联系原作者获取商业授权</h2>' +
      '<p>X 私信 <a href="https://x.com/hassanyehiaa" target="_blank" rel="noopener">@hassanyehiaa</a> · ' +
        '邮箱 <a href="mailto:499749204@qq.com">499749204@qq.com</a> · ' +
        '或在上游仓库提交 Issue 说明用途。</p>' +
      '</div>';
  }

  /* ===================== 启动 ===================== */

  function boot() {
    Promise.all([getJSON('meta.json'), getJSON('subjects.json'), getJSON('index.json')])
      .then(function (rs) {
        S.meta = rs[0];
        S.subjects = rs[1];
        rs[1].forEach(function (s) { S.sb[s.code] = s; });
        S.index = rs[2];
        S.index.forEach(function (t) { S.byId.set(t.id, t); });
        S.ready = true;
        render();
      })
      .catch(function (e) { fail(e.message); });
  }

  window.addEventListener('hashchange', render);
  document.addEventListener('DOMContentLoaded', boot);
  if (document.readyState !== 'loading') boot();
})();
