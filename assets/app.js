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

  /* ---------- 数学公式（MathJax）---------- */
  function typesetMath(el) {
    if (!el) return;
    var run = function () {
      if (window.MathJax && window.MathJax.typesetPromise) {
        window.MathJax.typesetPromise([el]).catch(function () {});
      }
    };
    if (window.MathJax && window.MathJax.startup && window.MathJax.startup.promise) {
      window.MathJax.startup.promise.then(run).catch(function () {});
    } else {
      setTimeout(run, 600);
    }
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
    var kindNames = { main: "正文", methods: "方法", extended: "扩展数据", summary: "报告摘要", refs: "参考文献", blank: "空白页", appendix: "附录" };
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
      typesetMath($("#tab-reader"));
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
      typesetMath(mcqEl);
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
      typesetMath(mcqEl);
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
        return '<div class="short-card" data-i="' + i + '">' +
          '<div class="short-q"><span class="qnum">简答 ' + (i + 1) + "</span>" + esc(s.q) + "</div>" +
          '<textarea placeholder="先自己写几句，然后再看参考答案" rows="3"></textarea>' +
          (s.hint ? '<p class="hint">提示：' + esc(s.hint) + "</p>" : "") +
          '<button type="button" class="btn ghost sm short-toggle" aria-expanded="false">点击展开参考答案</button>' +
          '<div class="short-ans" hidden><b>参考答案</b>' + textToHtml(s.answer) + "</div></div>";
      }).join("");
      $all(".short-toggle", shortEl).forEach(function (btn) {
        btn.addEventListener("click", function () {
          var card = btn.closest(".short-card");
          var ans = $(".short-ans", card);
          var show = ans.hidden;
          ans.hidden = !show;
          btn.setAttribute("aria-expanded", show ? "true" : "false");
          btn.textContent = show ? "收起参考答案" : "点击展开参考答案";
        });
      });
      typesetMath(shortEl);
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

  /* ---------- 全站搜索 ---------- */
  function initSearch() {
    var form = document.getElementById("search-form");
    var input = document.getElementById("search-input");
    var resultsEl = document.getElementById("search-results");
    if (!form || !input || !resultsEl) return;
    var statusEl = document.getElementById("search-status");
    var chips = $all("#search-chips .chip");
    var sortSel = document.getElementById("search-sort");
    var yearSel = document.getElementById("search-year");
    var issueSel = document.getElementById("search-issue");
    var areaSel = document.getElementById("search-area");
    var resetBtn = document.getElementById("search-reset");
    var entries = [], typeFilter = "all", sortMode = "relevance";
    var yearFilter = "all", issueFilter = "all", areaFilter = "all";

    function norm(s) { return String(s == null ? "" : s).toLowerCase(); }
    function termsOf(q) {
      var t = String(q || "").trim();
      t = t.replace(/第\s*(\d+)\s*期/g, "第$1期").replace(/issue\s*(\d+)/gi, "第$1期");
      return t.split(/\s+/).filter(Boolean).map(norm);
    }
    function field(entry, name) {
      if (name === "title") return norm((entry.title || "") + " " + (entry.title_en || ""));
      if (name === "meta") return norm((entry.meta || "") + " " + ((entry.tags || []).join(" ")));
      return norm(entry.text || "");
    }
    function scoreEntry(e, terms) {
      var total = 0, title = field(e, "title"), meta = field(e, "meta"), text = field(e, "text");
      for (var i = 0; i < terms.length; i++) {
        var t = terms[i], sc = 0;
        var mIssue = /^第(\d+)期$/.exec(t);
        if (mIssue && e.issue === parseInt(mIssue[1], 10)) sc += 16;
        if (/^(19|20)\d{2}$/.test(t)) {
          if (String(e.year || "") === t || (e.date || "").indexOf(t) === 0) sc += 10;
        }
        if (title.indexOf(t) >= 0) sc += 12;
        else if (meta.indexOf(t) >= 0) sc += 7;
        else if (text.indexOf(t) >= 0) {
          var cnt = text.split(t).length - 1;
          sc += 3 + Math.min(cnt, 6);
        }
        if (sc === 0) return -1;
        total += sc;
      }
      if (e.type === "paper") total += 1;
      return total;
    }
    function escRe(x) { return x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
    function hl(s, terms) {
      var out = esc(s);
      terms.forEach(function (t) {
        if (!t) return;
        var tt = t.replace(/^第(\d+)期$/, "$1");
        try {
          var re = new RegExp(escRe(tt), "gi");
          out = out.replace(re, function (m) { return "<mark>" + m + "</mark>"; });
        } catch (err) {}
      });
      return out;
    }
    function snippet(e, terms) {
      var raw = String(e.text || "");
      var low = norm(raw), pos = -1;
      for (var i = 0; i < terms.length; i++) {
        var p = low.indexOf(terms[i]);
        if (p >= 0) { pos = p; break; }
      }
      var start = 0, end = Math.min(raw.length, 150);
      if (pos > 60) { start = pos - 50; end = Math.min(raw.length, start + 170); }
      var snip = raw.slice(start, end).replace(/\s+/g, " ");
      return (start > 0 ? "…" : "") + hl(snip, terms) + (end < raw.length ? "…" : "");
    }
    var TYPE_LABEL = { paper: "论文", page: "原文页", issue: "期刊", term: "术语" };
    function activeFilterCount() {
      var n = 0;
      if (typeFilter !== "all") n++;
      if (yearFilter !== "all") n++;
      if (issueFilter !== "all") n++;
      if (areaFilter !== "all") n++;
      return n;
    }
    function passFilters(e) {
      if (typeFilter !== "all" && e.type !== typeFilter) return false;
      if (yearFilter !== "all" && String(e.year) !== yearFilter) return false;
      if (issueFilter !== "all" && String(e.issue) !== issueFilter) return false;
      if (areaFilter !== "all" && (e.areas || []).indexOf(areaFilter) < 0) return false;
      return true;
    }
    function run() {
      var q = input.value.trim();
      var terms = termsOf(q);
      var hasFilter = activeFilterCount() > 0;
      if (!terms.length && !hasFilter) {
        statusEl.textContent = "输入关键词开始搜索，或直接用下方筛选（期号 / 年份 / 学科分区 / 内容类型）。";
        resultsEl.innerHTML = "";
        return;
      }
      var hits = [];
      entries.forEach(function (e) {
        if (!passFilters(e)) return;
        var sc = terms.length ? scoreEntry(e, terms) : 1;
        if (sc > 0) hits.push({ e: e, score: sc });
      });
      if (sortMode === "relevance") hits.sort(function (a, b) { return b.score - a.score; });
      else if (sortMode === "newest") hits.sort(function (a, b) { return (b.e.date || "").localeCompare(a.e.date || ""); });
      else if (sortMode === "oldest") hits.sort(function (a, b) { return (a.e.date || "").localeCompare(b.e.date || ""); });
      else if (sortMode === "issue_desc") hits.sort(function (a, b) { return (b.e.issue || 0) - (a.e.issue || 0); });
      else if (sortMode === "issue_asc") hits.sort(function (a, b) { return (a.e.issue || 0) - (b.e.issue || 0); });
      var head = q ? ("「" + q + "」") : "筛选";
      statusEl.textContent = head + "：找到 " + hits.length + " 条结果" + (hasFilter ? "（已启用 " + activeFilterCount() + " 个筛选）" : "");
      if (!hits.length) {
        resultsEl.innerHTML = '<div class="card"><p>没有找到匹配内容。建议：换更短的关键词（如「凋亡」而不是整句）、英文缩写（PDIA6 / WGS）、或用「第 9 期」「2025」按期/年份找。</p></div>';
        return;
      }
      var html = hits.slice(0, 80).map(function (h) {
        var e = h.e;
        var badge = '<span class="badge ' + (e.type === "paper" ? "blue" : (e.type === "page" ? "" : "gold")) + '">' + TYPE_LABEL[e.type] + "</span>";
        return '<article class="result card">' +
          '<div class="result-head">' + badge + '<h3><a href="' + esc(e.url) + '">' + hl(e.title || "", terms) + "</a></h3></div>" +
          '<div class="meta small muted">' + hl(e.meta || "", terms) + "</div>" +
          '<p class="result-snip">' + snippet(e, terms) + "</p></article>";
      }).join("");
      resultsEl.innerHTML = (hits.length > 80 ? '<p class="small muted">只显示前 80 条，请缩小关键词范围。</p>' : "") + html;
      typesetMath(resultsEl);
      try {
        var qs = "?q=" + encodeURIComponent(q) + (typeFilter !== "all" ? "&type=" + typeFilter : "") + (sortMode !== "relevance" ? "&sort=" + sortMode : "") + (yearFilter !== "all" ? "&year=" + yearFilter : "") + (issueFilter !== "all" ? "&issue=" + issueFilter : "") + (areaFilter !== "all" ? "&area=" + areaFilter : "");
        history.replaceState(null, "", qs);
      } catch (err) {}
    }
    chips.forEach(function (c) {
      c.addEventListener("click", function () {
        chips.forEach(function (x) { x.classList.remove("active"); });
        c.classList.add("active");
        typeFilter = c.getAttribute("data-type");
        run();
      });
    });
    if (sortSel) sortSel.addEventListener("change", function () { sortMode = sortSel.value; run(); });
    if (yearSel) yearSel.addEventListener("change", function () { yearFilter = yearSel.value; run(); });
    if (issueSel) issueSel.addEventListener("change", function () { issueFilter = issueSel.value; run(); });
    if (areaSel) areaSel.addEventListener("change", function () { areaFilter = areaSel.value; run(); });
    if (resetBtn) resetBtn.addEventListener("click", function () {
      input.value = ""; typeFilter = "all"; yearFilter = "all"; issueFilter = "all"; areaFilter = "all"; sortMode = "relevance";
      chips.forEach(function (x) { x.classList.toggle("active", x.getAttribute("data-type") === "all"); });
      if (sortSel) sortSel.value = "relevance";
      if (yearSel) yearSel.value = "all"; if (issueSel) issueSel.value = "all"; if (areaSel) areaSel.value = "all";
      try { history.replaceState(null, "", location.pathname); } catch (e) {}
      run();
    });
    form.addEventListener("submit", function (ev) { ev.preventDefault(); run(); });
    var params = new URLSearchParams(location.search);
    if (params.get("q")) input.value = params.get("q");
    if (params.get("type")) {
      typeFilter = params.get("type");
      chips.forEach(function (x) { x.classList.toggle("active", x.getAttribute("data-type") === typeFilter); });
    }
    if (params.get("sort") && sortSel) { sortMode = params.get("sort"); sortSel.value = sortMode; }
    if (params.get("year")) yearFilter = params.get("year");
    if (params.get("issue")) issueFilter = params.get("issue");
    if (params.get("area")) areaFilter = params.get("area");
    fetch("data/search-index.json").then(function (r) { return r.json(); }).then(function (d) {
      entries = d.entries || [];
      if (yearSel) {
        var ys = {};
        entries.forEach(function (e) { if (e.year) ys[String(e.year)] = 1; });
        Object.keys(ys).sort(function (a, b) { return b.localeCompare(a); }).forEach(function (y) {
          var o = document.createElement("option"); o.value = y; o.textContent = y + " 年"; yearSel.appendChild(o);
        });
        if (yearFilter !== "all") yearSel.value = yearFilter;
      }
      if (issueSel && issueFilter !== "all") issueSel.value = issueFilter;
      if (areaSel && areaFilter !== "all") areaSel.value = areaFilter;
      run();
    }).catch(function () { statusEl.textContent = "搜索索引加载失败，请刷新重试。"; });
  }

  /* ---------- 许愿箱 ---------- */
  var WISH_NTFY_TOPIC = "bw-wish-7k3m9q2x";
  var WISH_REPO = "https://github.com/Wq-pW/biomed-weekly/issues/new";
  function initWish() {
    var fab = document.getElementById("wish-fab");
    var modal = document.getElementById("wish-modal");
    if (!fab || !modal) return;
    var closeBtn = document.getElementById("wish-close");
    var typeBtns = $all("#wish-types .chip");
    var textEl = document.getElementById("wish-text");
    var contactEl = document.getElementById("wish-contact");
    var sendBtn = document.getElementById("wish-send");
    var copyBtn = document.getElementById("wish-copy");
    var ghLink = document.getElementById("wish-gh");
    var mailLink = document.getElementById("wish-mail");
    var msgEl = document.getElementById("wish-msg");
    var wtype = "内容建议";

    function currentMessage() {
      return "【" + wtype + "】" + textEl.value.trim() +
        "\n—— 来自 " + (contactEl.value.trim() || "匿名读者") +
        " · 页面：" + location.pathname + location.hash.replace(/&/g, "") ;
    }
    function refreshGh() {
      var title = "[许愿] " + wtype;
      var body = textEl.value.trim() + "\n\n—— " + (contactEl.value.trim() || "匿名读者") + "\n页面：" + location.href;
      ghLink.href = WISH_REPO + "?title=" + encodeURIComponent(title) + "&body=" + encodeURIComponent(body) + "&labels=wish";
      if (mailLink) mailLink.href = "mailto:13212136037@163.com?subject=" + encodeURIComponent("[许愿箱] " + wtype) + "&body=" + encodeURIComponent(currentMessage());
    }
    function open() {
      modal.hidden = false;
      fab.style.display = "none";
      setTimeout(function () { textEl.focus(); }, 50);
      try { textEl.value = localStorage.getItem("wish-draft") || ""; } catch (e) {}
      refreshGh();
    }
    function close() {
      modal.hidden = true;
      fab.style.display = "";
      try { localStorage.setItem("wish-draft", textEl.value); } catch (e) {}
    }
    fab.addEventListener("click", open);
    fab.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
    closeBtn.addEventListener("click", close);
    modal.addEventListener("click", function (e) { if (e.target === modal) close(); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !modal.hidden) close(); });
    typeBtns.forEach(function (b) {
      b.addEventListener("click", function () {
        typeBtns.forEach(function (x) { x.classList.remove("active"); });
        b.classList.add("active");
        wtype = b.getAttribute("data-wtype");
        refreshGh();
      });
    });
    textEl.addEventListener("input", refreshGh);
    contactEl.addEventListener("input", refreshGh);
    function say(t, isErr) { msgEl.textContent = t; msgEl.className = "small " + (isErr ? "wish-err" : "wish-ok"); }
    sendBtn.addEventListener("click", function () {
      var text = textEl.value.trim();
      if (text.length < 3) { say("先写几个字再发送吧～", true); textEl.focus(); return; }
      if (text.length > 1000) { say("内容太长了，请控制在 1000 字以内。", true); return; }
      sendBtn.disabled = true;
      say("正在发送…", false);
      var payload = JSON.stringify({
        topic: WISH_NTFY_TOPIC,
        title: "许愿箱 · " + wtype,
        message: currentMessage(),
        tags: ["love_letter"],
        priority: 3
      });
      fetch("https://ntfy.sh/", { method: "POST", headers: { "Content-Type": "application/json" }, body: payload })
        .then(function (r) { if (!r.ok) throw new Error("http " + r.status); return r.json(); })
        .then(function () {
          say("已收到，谢谢你的许愿！会在每周日更新时汇总给站主。", false);
          textEl.value = "";
          try { localStorage.removeItem("wish-draft"); } catch (e) {}
          refreshGh();
        })
        .catch(function () {
          say("没发出去（网络可能受限）。可以点「复制内容」发给站主，或点「用 GitHub Issue 提交」。", true);
        })
        .then(function () { sendBtn.disabled = false; });
    });
    copyBtn.addEventListener("click", function () {
      var t = currentMessage();
      if (!textEl.value.trim()) { say("还没有内容可以复制。", true); return; }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(t).then(function () { say("已复制，可以粘贴发给站主。", false); }, function () { say("复制失败，请手动选中复制。", true); });
      } else { say("当前浏览器不支持自动复制，请手动选中复制。", true); }
    });
  }

  /* ---------- 主页：学科分区筛选 ---------- */
  function initAreaFilter() {
    var bar = document.getElementById("area-bar");
    if (!bar) return;
    var btns = $all("[data-area-btn]", bar);
    var cards = $all("#paper-grid .paper-card");
    var countEl = document.getElementById("area-count");
    function apply(k, push) {
      var n = 0;
      cards.forEach(function (c) {
        var show = (k === "all" || c.getAttribute("data-area") === k);
        c.style.display = show ? "" : "none";
        if (show) n++;
      });
      btns.forEach(function (b) { b.classList.toggle("active", b.getAttribute("data-area-btn") === k); });
      if (countEl) countEl.textContent = "共 " + n + " 篇";
      if (push) {
        try {
          var u = new URL(location.href);
          if (k === "all") u.searchParams.delete("area"); else u.searchParams.set("area", k);
          history.replaceState(null, "", u.pathname + (u.search || "") + u.hash);
        } catch (e) {}
      }
    }
    btns.forEach(function (b) { b.addEventListener("click", function () { apply(b.getAttribute("data-area-btn"), true); }); });
    var params = new URLSearchParams(location.search);
    var init = params.get("area") || "all";
    if (!btns.some(function (b) { return b.getAttribute("data-area-btn") === init; })) init = "all";
    apply(init, false);
  }

  /* ---------- 术语速查：搜索 + 分区筛选 ---------- */
  function initGlossary() {
    var list = document.getElementById("glossary-list");
    if (!list) return;
    var input = document.getElementById("glossary-q");
    var clearBtn = document.getElementById("glossary-clear");
    var countEl = document.getElementById("glossary-count");
    var emptyEl = document.getElementById("glossary-empty");
    var areaChips = $all("#glossary-areas .chip");
    var cards = $all(".term-card", list);
    var total = cards.length;
    cards.forEach(function (c) { c._blob = (c.textContent || "").toLowerCase(); });
    var area = "all";
    function apply(push) {
      var q = (input.value || "").trim().toLowerCase();
      var kws = q.split(/\s+/).filter(Boolean);
      var n = 0;
      cards.forEach(function (c) {
        var okArea = (area === "all") || (" " + (c.getAttribute("data-areas") || "") + " ").indexOf(" " + area + " ") >= 0;
        var okKw = kws.every(function (k) { return c._blob.indexOf(k) >= 0; });
        var show = okArea && okKw;
        c.style.display = show ? "" : "none";
        if (show) n++;
      });
      if (countEl) countEl.textContent = (kws.length || area !== "all") ? ("找到 " + n + " 个术语（共 " + total + " 个）") : ("共 " + total + " 个术语");
      if (emptyEl) emptyEl.hidden = (n !== 0);
      if (push) {
        try {
          var u = new URL(location.href);
          if (q) u.searchParams.set("q", input.value.trim()); else u.searchParams.delete("q");
          if (area !== "all") u.searchParams.set("area", area); else u.searchParams.delete("area");
          history.replaceState(null, "", u.pathname + (u.search || "") + u.hash);
        } catch (e) {}
      }
    }
    areaChips.forEach(function (b) {
      b.addEventListener("click", function () {
        areaChips.forEach(function (x) { x.classList.remove("active"); });
        b.classList.add("active");
        area = b.getAttribute("data-garea") || "all";
        apply(true);
      });
    });
    if (input) {
      input.addEventListener("input", function () { apply(true); });
      var form = input.closest("form");
      if (form) form.addEventListener("submit", function (ev) { ev.preventDefault(); apply(true); });
    }
    if (clearBtn) clearBtn.addEventListener("click", function () { input.value = ""; apply(true); input.focus(); });
    var params = new URLSearchParams(location.search);
    if (params.get("q") && input) input.value = params.get("q");
    if (params.get("area")) {
      area = params.get("area");
      areaChips.forEach(function (x) { x.classList.toggle("active", x.getAttribute("data-garea") === area); });
    }
    apply(false);
  }

  document.addEventListener("DOMContentLoaded", function () {
    initTabs(); initReader(); initQuiz(); initSearch(); initWish(); initAreaFilter(); initGlossary();
    var y = $("#buy-me") ; // noop
    $all("[data-print]").forEach(function (b) { b.addEventListener("click", function () { window.print(); }); });
  });
})();
