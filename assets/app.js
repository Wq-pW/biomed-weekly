/* app.js — 每周论文导读站点交互（无依赖） */
(function () {
  "use strict";

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function textToHtml(t) {
    var s = String(t || "").trim();
    if (!s) return '<p class="muted">（本页无文字内容）</p>';
    return s.split(/\n{2,}/).map(function (para) {
      var lines = para.split("\n");
      var isList = lines.every(function (l) { return /^\s*[-•*]\s+/.test(l); });
      if (isList) {
        return "<ul>" + lines.map(function (l) { return "<li>" + esc(l.replace(/^\s*[-•*]\s+/, "")) + "</li>"; }).join("") + "</ul>";
      }
      return "<p>" + lines.map(esc).join("<br>") + "</p>";
    }).join("");
  }

  /* ---------- Tabs ---------- */
  function initTabs() {
    var btns = $all("[data-tab]");
    if (!btns.length) return;
    function show(name, push) {
      btns.forEach(function (b) { b.classList.toggle("active", b.getAttribute("data-tab") === name); });
      $all("[data-tabpanel]").forEach(function (p) {
        p.hidden = p.getAttribute("data-tabpanel") !== name;
      });
      if (push && history.replaceState) history.replaceState(null, "", "#" + name);
    }
    btns.forEach(function (b) {
      b.addEventListener("click", function () { show(b.getAttribute("data-tab"), true); });
    });
    var hash = (location.hash || "").replace("#", "");
    if (hash && $('[data-tabpanel="' + hash + '"]')) show(hash, false);
  }

  /* ---------- 逐页精读 ---------- */
  function initReader() {
    var root = $("#reader");
    if (!root) return;
    var dataFile = root.getAttribute("data-file");
    var imgBase = root.getAttribute("data-img");
    var kindNames = { main: "正文", methods: "方法", extended: "扩展数据", summary: "报告摘要", refs: "参考文献", blank: "空白页" };
    var page = 1, pages = [];

    function render() {
      if (!pages.length) return;
      var cur = pages[Math.min(Math.max(page, 1), pages.length) - 1];
      var n = cur.page;
      var img = $("#reader-img");
      img.src = imgBase + "page-" + String(n).padStart(2, "0") + ".jpg";
      img.alt = "第 " + n + " 页原文";
      var open = $("#reader-open");
      open.href = img.src;
      $("#reader-pos").textContent = "第 " + n + " / " + pages.length + " 页";
      $("#reader-label").textContent = cur.label || ("第 " + n + " 页");
      $("#reader-kind").textContent = kindNames[cur.kind] || cur.kind || "";
      $("#reader-title").textContent = cur.title || "";
      $("#reader-trans").innerHTML = textToHtml(cur.translation);
      var a = $("#reader-analysis");
      if (cur.analysis && String(cur.analysis).trim()) {
        a.innerHTML = '<div class="analysis-head">分析批注</div>' + textToHtml(cur.analysis);
      } else a.innerHTML = "";
      $("#reader-prev").disabled = (n <= 1);
      $("#reader-next").disabled = (n >= pages.length);
      $("#reader-select").value = String(n);
      try { localStorage.setItem("reader:" + dataFile, String(n)); } catch (e) {}
    }

    fetch(dataFile).then(function (r) { return r.json(); }).then(function (d) {
      pages = (d.pages || []).slice().sort(function (a, b) { return a.page - b.page; });
      var sel = $("#reader-select");
      sel.innerHTML = pages.map(function (p) {
        return '<option value="' + p.page + '">第 ' + p.page + " 页 · " + esc((p.label || "").replace(/^第\s*\d+\s*页\s*·?\s*/, "") || (kindNames[p.kind] || "")) + "</option>";
      }).join("");
      sel.addEventListener("change", function () { page = parseInt(sel.value, 10) || 1; render(); });
      $("#reader-prev").addEventListener("click", function () { if (page > 1) { page--; render(); } });
      $("#reader-next").addEventListener("click", function () { if (page < pages.length) { page++; render(); } });
      document.addEventListener("keydown", function (e) {
        if (!$("#tab-reader") || $("#tab-reader").hidden) return;
        if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
        if (e.key === "ArrowLeft" && page > 1) { page--; render(); }
        if (e.key === "ArrowRight" && page < pages.length) { page++; render(); }
      });
      var saved = 1;
      try { saved = parseInt(localStorage.getItem("reader:" + dataFile) || "1", 10) || 1; } catch (e) {}
      var q = new URLSearchParams(location.search).get("page");
      page = q ? parseInt(q, 10) : saved;
      if (!(page >= 1 && page <= pages.length)) page = 1;
      render();
    }).catch(function () {
      $("#reader-trans").innerHTML = '<p class="muted">逐页翻译数据加载失败，请刷新重试。</p>';
    });
  }

  /* ---------- 复习习题 ---------- */
  function initQuiz() {
    var root = $("#quiz");
    if (!root) return;
    var dataFile = root.getAttribute("data-file");
    var mcqEl = $("#quiz-mcq"), shortEl = $("#quiz-short"), scoreEl = $("#quiz-score");
    var data = null, mcqState = [];

    function renderMcq() {
      mcqEl.innerHTML = data.mcq.map(function (item, i) {
        var opts = item.options.map(function (o, j) {
          return '<label class="opt"><input type="radio" name="q' + i + '" value="' + j + '"> <span>' +
            String.fromCharCode(65 + j) + ". " + esc(o) + "</span></label>";
        }).join("");
        return '<div class="mcq" data-i="' + i + '">' +
          '<div class="mcq-q"><span class="qnum">' + (i + 1) + "</span>" + esc(item.q) + "</div>" +
          '<div class="opts">' + opts + "</div>" +
          '<div class="mcq-fb" hidden></div></div>';
      }).join("");
    }

    function grade() {
      var correct = 0, unanswered = 0;
      data.mcq.forEach(function (item, i) {
        var sel = $('input[name="q' + i + '"]:checked', mcqEl);
        var box = $('.mcq[data-i="' + i + '"]', mcqEl);
        var fb = $(".mcq-fb", box);
        var opts = $all(".opt", box);
        opts.forEach(function (o) { o.classList.remove("right", "wrong"); o.classList.add("locked"); });
        if (!sel) { unanswered++; fb.hidden = false; fb.className = "mcq-fb neutral"; fb.innerHTML = "未作答。正确答案：" + String.fromCharCode(65 + item.answer) + "。" + esc(item.explain || ""); return; }
        var val = parseInt(sel.value, 10);
        if (val === item.answer) {
          correct++;
          opts[val].classList.add("right");
          fb.hidden = false; fb.className = "mcq-fb ok";
          fb.innerHTML = "✓ 正确。" + esc(item.explain || "");
        } else {
          opts[val].classList.add("wrong");
          opts[item.answer].classList.add("right");
          fb.hidden = false; fb.className = "mcq-fb bad";
          fb.innerHTML = "✗ 你选了 " + String.fromCharCode(65 + val) + "，正确答案是 " + String.fromCharCode(65 + item.answer) + "。" + esc(item.explain || "");
        }
      });
      $all("input[type=radio]", mcqEl).forEach(function (r) { r.disabled = true; });
      var pct = Math.round(correct / data.mcq.length * 100);
      scoreEl.hidden = false;
      scoreEl.innerHTML = "选择题得分：<b>" + correct + " / " + data.mcq.length + "</b>（" + pct + "%）" + (unanswered ? "，有 " + unanswered + " 题未作答" : "") +
        (pct >= 80 ? " 🎉 掌握得不错！" : pct >= 60 ? " 再回看错题对应的原文页。" : " 建议回到「原文逐页精读」重读一遍再试。");
      $("#quiz-reset").hidden = false;
    }

    function reset() {
      $all("input[type=radio]", mcqEl).forEach(function (r) { r.checked = false; r.disabled = false; });
      $all(".mcq-fb", mcqEl).forEach(function (f) { f.hidden = true; });
      $all(".opt", mcqEl).forEach(function (o) { o.classList.remove("right", "wrong", "locked"); });
      scoreEl.hidden = true;
      $("#quiz-reset").hidden = true;
    }

    function renderShort() {
      shortEl.innerHTML = data.short.map(function (s, i) {
        return '<details class="short" data-i="' + i + '"><summary><span class="qnum">简答 ' + (i + 1) + "</span>" + esc(s.q) + "</summary>" +
          '<div class="short-body"><textarea placeholder="先自己写几句，再展开参考答案对照" rows="3"></textarea>' +
          (s.hint ? '<p class="hint">提示：' + esc(s.hint) + "</p>" : "") +
          '<div class="short-ans"><b>参考答案</b>' + textToHtml(s.answer) + "</div></div></details>";
      }).join("");
    }

    fetch(dataFile).then(function (r) { return r.json(); }).then(function (d) {
      data = d;
      $("#quiz-intro").textContent = d.intro || "";
      renderMcq(); renderShort();
      $("#quiz-submit").addEventListener("click", grade);
      $("#quiz-reset").addEventListener("click", reset);
    }).catch(function () {
      mcqEl.innerHTML = '<p class="muted">习题数据加载失败，请刷新重试。</p>';
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    initTabs(); initReader(); initQuiz();
    var y = $("#buy-me") ; // noop
    $all("[data-print]").forEach(function (b) { b.addEventListener("click", function () { window.print(); }); });
  });
})();
