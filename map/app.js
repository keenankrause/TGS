/* Global Migration Intelligence Map – static front end (Phase 7).
 *
 * Reads only the files in data/ (written by pipeline/p7_*.py). No libraries.
 * Rules carried from the build guide:
 *   - blank, not zero: a missing value is drawn hatched and its tooltip gives the reason
 *   - observed, modelled, imputed and projected values are drawn differently
 *     (dot overlay on the map, dashed arcs, badges) and named in every tooltip
 *   - every number on screen has a source tooltip (class "num" + data-tip)
 *   - shortage ratings are relative within one country; OECD and ILO ratings are
 *     never ranked or coloured on one scale, and the year is shown beside each
 */
(function () {
  "use strict";
  var M = MIM.meta, SNAP = MIM.snap, WORLD = MIM.world;
  var NS = "http://www.w3.org/2000/svg";
  // Palette: The Gumption Studio's deep tangerine is the accent; ocean teal (#00829B) is its
  // partner colour (checked with the dataviz palette validator: CVD and contrast pass).
  // Magnitude: one light-to-deep teal ramp. Signed values: tangerine below zero, teal above.
  // The selected country is pale tangerine, so dark arrows ending in it stay visible and it
  // never looks like the solid-tangerine "largest tie".
  var SEL_FILL = "#F9CDA8";
  var INK = "#14161F", TANGERINE = "#E85D04", TEAL = "#00829B", TEAL_DEEP = "#0B6D86";
  var SEQ = ["#E1F3F5", "#B7E1E7", "#84CAD5", "#4FADBF", "#1F8EA6", "#0B6D86", "#0A4A63"];
  var DIV_NEG = ["#B34A00", "#E85D04", "#F7C29B"], DIV_MID = "#EFEEEA", DIV_POS = ["#A6D9E1", "#2C98AF", "#0A5A74"];
  var SHORT_COL = { oecd_s4j_2026: TEAL, ilo_s4j: TANGERINE };
  var ARCS_MAX = 5;   // arrows drawn: the five largest partners only, so the map stays readable
  // Connections view: share of the country's total held by each partner.
  var CON_BREAKS = [0.01, 0.05, 0.2], CON_COLS = ["#D4EEF2", "#93D0DB", "#3FA4BA", "#0B6D86"], CON_NONE = "#F1F1ED";
  var CONN = {
    migrants: {
      out: { tie: "stock_out", label: "Where its emigrants live (its diaspora)", unit: "persons", outward: true, kicker: "Largest diaspora",
        plain: function (k) { return "Where people born in " + k + " live today, if they have moved abroad."; },
        say: function (k, p, sh) { return p + " is home to " + sh + " of the people born in " + k + " who live abroad."; } },
      "in": { tie: "stock_in", label: "Where its immigrants come from", unit: "persons", outward: false, kicker: "Largest group of immigrants",
        plain: function (k) { return "Where the people living in " + k + " who were born abroad come from."; },
        say: function (k, p, sh) { return sh + " of the people living in " + k + " who were born abroad were born in " + p + "."; } },
      order: ["out", "in"]
    },
    remit: {
      "in": { tie: "remit_in", label: "Where the money it receives comes from", unit: "current US$", outward: false, kicker: "Largest source of remittances",
        plain: function (k) { return "Which countries the money migrants send home to " + k + " comes from (estimated)."; },
        say: function (k, p, sh) { return "An estimated " + sh + " of the money migrants send home to " + k + " comes from " + p + "."; } },
      out: { tie: "remit_out", label: "Where money sent from here goes", unit: "current US$", outward: true, kicker: "Largest destination for remittances",
        plain: function (k) { return "Which countries receive the money migrants in " + k + " send home (estimated)."; },
        say: function (k, p, sh) { return "An estimated " + sh + " of the money migrants in " + k + " send abroad goes to " + p + "."; } },
      order: ["in", "out"]
    }
  };
  var SHORTAGE_ID = "__shortage";
  M.sources.pipeline = { institution: "This platform's pipeline", title: "Coverage score: share of the layer's headline indicators with a value in the last 5 years (data/coverage.csv)", url: "", downloaded: "" };

  var $ = function (s) { return document.querySelector(s); };
  var IND = {}; M.indicators.forEach(function (i) { IND[i.id] = i; });
  IND[SHORTAGE_ID] = { id: SHORTAGE_ID, layer: "06", label: "Published occupational shortage ratings: which source covers the country", unit: "", confidence: "", scale: "cat", plain: M.shortage_plain };
  var state = { view: "map", ind: "imm_share_pct", key: null, ctype: "stock_in", partner: null, method: 0, sort: ["value", -1], cmode: "migrants", cdir: "out" };

  /* ---------- formatting ---------- */
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function compact(v) {
    var a = Math.abs(v);
    if (a >= 1e9) return (v / 1e9).toFixed(a >= 1e10 ? 0 : 1) + " bn";
    if (a >= 1e6) return (v / 1e6).toFixed(a >= 1e7 ? 0 : 1) + " M";
    if (a >= 1e4) return Math.round(v / 1e3) + " k";
    return Math.round(v).toLocaleString("en");
  }
  function fmt(v, unit) {
    if (v == null) return "–";
    unit = unit || "";
    if (/US\$/.test(unit) && !/per person/.test(unit)) return "US$ " + compact(v);
    if (/per person/.test(unit)) return "US$ " + Math.round(v).toLocaleString("en");
    if (/^(persons|movements|deaths)/.test(unit)) return compact(v);
    if (unit === "count") return String(Math.round(v));
    var a = Math.abs(v), d = a >= 100 ? 0 : a >= 1 ? 1 : a >= 0.1 ? 2 : 3;
    var s = v.toLocaleString("en", { maximumFractionDigits: d, minimumFractionDigits: 0 });
    return /^%/.test(unit) ? s + "%" : s;
  }
  function fullNum(v) { return v == null ? "–" : v.toLocaleString("en", { maximumFractionDigits: 3 }); }
  function cname(k) { var c = M.countries[k]; return c ? c.name : (k === "OTHER" ? "Other or unknown origin" : k); }
  function when(year, period) { return period && String(period) !== String(year) ? period : String(year); }
  function pct(f) { var v = f * 100; return v >= 10 ? v.toFixed(0) + "%" : v >= 0.1 ? v.toFixed(1) + "%" : "<0.1%"; }

  /* ---------- tooltips ---------- */
  // A tooltip spec: {title, value, unit, year, period, flag, src, note, reason, extra}
  function tipAttr(spec) { return " data-tip='" + esc(JSON.stringify(spec)) + "'"; }
  function numSpan(text, spec) {
    if (!spec.src) throw new Error("number without source: " + text);
    return "<span class='num'" + tipAttr(spec) + ">" + esc(text) + "</span>";
  }
  function blankSpan(reason, spec) { return "<span class='blank'" + tipAttr(Object.assign({ reason: reason }, spec)) + ">no data</span>"; }
  function tipHTML(t) {
    var h = "<b>" + esc(t.title || "") + "</b>";
    if (t.label) h += "<div>" + esc(t.label) + "</div>";
    if (t.reason) {
      h += "<div class='t-v'>No data</div><div>" + esc(M.reasons[t.reason] || t.reason) + "</div>";
    } else if (t.value != null) {
      h += "<div class='t-v'>" + esc(t.display || fullNum(t.value)) + (t.unit ? " <span style='font-weight:400'>" + esc(t.unit) + "</span>" : "") + "</div>";
    }
    if (t.year) h += "<div>Year: " + esc(when(t.year, t.period)) + "</div>";
    if (t.flag) h += "<div>" + esc(M.flags[t.flag] || t.flag) + "</div>";
    if (t.extra) h += "<div>" + esc(t.extra) + "</div>";
    var note = typeof t.note === "number" ? M.notes[t.note] : t.note;
    if (note) h += "<div class='t-n'>" + esc(note) + "</div>";
    if (t.src) {
      var s = M.sources[t.src] || { institution: t.src, title: "" };
      h += "<div class='t-s'>Source: " + esc(s.institution) + (s.title ? ", " + esc(s.title) : "") + "</div>";
    }
    return h;
  }
  var tip = $("#tip");
  function showTip(html, ev) {
    tip.innerHTML = html; tip.hidden = false;
    var x = ev.clientX + 14, y = ev.clientY + 14, r = tip.getBoundingClientRect();
    if (x + r.width > innerWidth - 8) x = ev.clientX - r.width - 14;
    if (y + r.height > innerHeight - 8) y = ev.clientY - r.height - 14;
    tip.style.left = Math.max(4, x) + "px"; tip.style.top = Math.max(4, y) + "px";
  }
  function hideTip() { tip.hidden = true; }
  document.addEventListener("mousemove", function (ev) {
    var el = ev.target.closest && ev.target.closest("[data-tip]");
    if (el) showTip(tipHTML(JSON.parse(el.getAttribute("data-tip"))), ev);
    else if (!ev.target.closest || !ev.target.closest("#world path, #arcs path")) hideTip();
  });

  /* ---------- value lookup ---------- */
  function cell(ind, k) {
    // -> {v, year, period, flag, src, note} | {reason, note} | null
    if (ind === SHORTAGE_ID) {
      var s = M.countries[k] && M.countries[k].shortage;
      if (!s || !s.length) return { reason: "not_covered_by_source", note: "Published Skills for Jobs ratings cover 37 countries (OECD) and 28 (ILO).", src: "oecd_s4j_2026" };
      return { cat: s.map(function (x) { return x.source; }), year: s[0].year, src: s[0].source, flag: "observed", note: s.map(function (x) { return x.method + " (" + x.year + ")"; }).join("; ") + ". Ratings compare occupations within this country only." };
    }
    var r = SNAP[ind] && SNAP[ind][k];
    if (!r) return null;
    if (r[0] === null) return { reason: r[1], note: r[2], src: null };
    return { v: r[0], year: r[1], period: r[2], flag: r[3], src: r[4], note: r[5] };
  }
  function cellTip(ind, k, c) {
    var i = IND[ind];
    var t = { title: cname(k), label: i.label, unit: i.unit, note: c.note, src: c.src };
    if (c.reason) { t.reason = c.reason; t.src = t.src || indSource(ind); return t; }
    t.value = c.v; t.year = c.year; t.period = c.period; t.flag = c.flag;
    if (c.cat) { t.value = null; t.extra = "Rated by: " + c.cat.map(function (s) { return M.sources[s].institution; }).join(" and "); }
    if (i.confidence === "low") t.extra = "LOW CONFIDENCE: proxy, not a measurement of migration";
    return t;
  }
  var _indSrc = {};
  function indSource(ind) {
    if (_indSrc[ind] !== undefined) return _indSrc[ind];
    var s = null, d = SNAP[ind] || {};
    for (var k in d) if (d[k][0] !== null) { s = d[k][4]; break; }
    return (_indSrc[ind] = s);
  }

  /* ---------- colour scales ---------- */
  function quantileBreaks(vals, n) {
    vals = vals.slice().sort(function (a, b) { return a - b; });
    var br = [];
    for (var i = 1; i < n; i++) {
      var q = vals[Math.min(vals.length - 1, Math.floor(i * vals.length / n))];
      if (!br.length || q > br[br.length - 1]) br.push(q);
    }
    if (br.length && br[0] <= vals[0]) br.shift();
    return br;
  }
  function makeScale(ind) {
    var i = IND[ind];
    if (i.scale === "cat") return { type: "cat" };
    var d = SNAP[ind] || {}, vals = [];
    for (var k in d) if (d[k][0] !== null && M.countries[k]) vals.push(d[k][0]);
    if (!vals.length) return { type: "none" };
    if (i.scale === "div") {
      var neg = vals.filter(function (v) { return v < 0; }).map(Math.abs), pos = vals.filter(function (v) { return v > 0; });
      var nb = neg.length ? quantileBreaks(neg, 3) : [], pb = pos.length ? quantileBreaks(pos, 3) : [];
      return {
        type: "div", nb: nb, pb: pb, color: function (v) {
          if (v === 0) return DIV_MID;
          var b = v < 0 ? nb : pb, a = Math.abs(v), j = 0;
          while (j < b.length && a >= b[j]) j++;
          return v < 0 ? DIV_NEG[DIV_NEG.length - 1 - Math.min(j, 2) ] : DIV_POS[Math.min(j, 2)];
        }
      };
    }
    var br = quantileBreaks(vals, SEQ.length);
    var cols = br.length + 1 >= SEQ.length ? SEQ : SEQ.filter(function (_, j) { return j % Math.ceil(SEQ.length / (br.length + 1)) === 0; }).slice(0, br.length + 1);
    while (cols.length < br.length + 1) cols.push(SEQ[SEQ.length - 1]);
    return {
      type: "seq", breaks: br, cols: cols, min: Math.min.apply(null, vals), max: Math.max.apply(null, vals),
      color: function (v) { var j = 0; while (j < br.length && v >= br[j]) j++; return cols[j]; }
    };
  }

  /* ---------- map ---------- */
  var svg = $("#map"), gWorld = $("#world"), gOver = $("#overlay"), gArcs = $("#arcs"), gSel = $("#selected");
  var VB0 = WORLD.viewBox.slice(), vb = VB0.slice();
  var paths = [], byKey = {}, centre = {};
  function el(tag, attrs) { var e = document.createElementNS(NS, tag); for (var a in attrs) e.setAttribute(a, attrs[a]); return e; }
  WORLD.features.forEach(function (f) {
    var p = el("path", { d: f.d });
    p.__f = f;
    if (f.kind === "country") {
      p.setAttribute("class", "c"); p.setAttribute("data-key", f.key);
      (byKey[f.key] = byKey[f.key] || []).push(p);
      if (!centre[f.key] || f.d.length > centre[f.key].len) centre[f.key] = { len: f.d.length, c: f.c };
    } else p.setAttribute("class", f.kind);
    gWorld.appendChild(p); paths.push(p);
  });
  // Zoom to a set of points (corridor ends), keeping the frame's aspect ratio.
  function fitTo(pts) {
    if (pts.length < 2) return;
    var xs = pts.map(function (p) { return p[0]; }), ys = pts.map(function (p) { return p[1]; });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    var r = svg.getBoundingClientRect(), asp = r.height / r.width || 0.5;
    var w = Math.max(x1 - x0, (y1 - y0) / asp) * 1.25 + 40;
    w = Math.min(VB0[2], Math.max(VB0[2] / 14, w));
    var h = w * asp;
    vb = [(x0 + x1) / 2 - w / 2, (y0 + y1) / 2 - h / 2, w, h]; setVB();
  }
  function setVB() { svg.setAttribute("viewBox", vb.join(" ")); if (arcList && arcList.length) drawArcs(); }
  function fitInitial() { vb = VB0.slice(); vb[1] = VB0[3] * 0.04; vb[3] = VB0[3] * 0.86; setVB(); }
  fitInitial();
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");

  function zoomAt(f, cx, cy) {
    var w = Math.min(VB0[2], Math.max(VB0[2] / 14, vb[2] * f)), h = w * vb[3] / vb[2];
    vb = [cx - (cx - vb[0]) * w / vb[2], cy - (cy - vb[1]) * h / vb[3], w, h]; setVB();
  }
  function svgPoint(ev) { var pt = svg.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY; return pt.matrixTransform(svg.getScreenCTM().inverse()); }
  svg.addEventListener("wheel", function (ev) { ev.preventDefault(); var p = svgPoint(ev); zoomAt(ev.deltaY < 0 ? 0.8 : 1.25, p.x, p.y); }, { passive: false });
  $("#zoom-in").onclick = function () { zoomAt(0.7, vb[0] + vb[2] / 2, vb[1] + vb[3] / 2); };
  $("#zoom-out").onclick = function () { zoomAt(1.4, vb[0] + vb[2] / 2, vb[1] + vb[3] / 2); };
  $("#zoom-reset").onclick = fitInitial;
  var drag = null;
  svg.addEventListener("pointerdown", function (ev) { drag = { x: ev.clientX, y: ev.clientY, vb: vb.slice(), moved: false }; });
  window.addEventListener("pointermove", function (ev) {
    if (!drag) return;
    var dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
    drag.moved = true; svg.classList.add("dragging");
    var s = vb[2] / svg.getBoundingClientRect().width;
    vb[0] = drag.vb[0] - dx * s; vb[1] = drag.vb[1] - dy * s; setVB();
  });
  window.addEventListener("pointerup", function () { setTimeout(function () { drag = null; }, 0); svg.classList.remove("dragging"); });

  gWorld.addEventListener("click", function (ev) {
    if (drag && drag.moved) return;
    var p = ev.target.closest("path.c");
    if (p) selectCountry(p.getAttribute("data-key"));
  });
  gWorld.addEventListener("mousemove", function (ev) {
    var p = ev.target.closest("path"); if (!p) return;
    var f = p.__f;
    if (f.kind === "outside") return showTip("<b>" + esc(f.name) + "</b><div>Not among the 233 countries and areas in the UN migrant-stock data</div><div class='t-s'>Boundary: OpenStreetMap contributors (ODbL)</div>", ev);
    if (f.kind === "disputed") return showTip("<b>" + esc(f.name) + "</b><div>" + esc(f.status) + ": drawn as a neutral area, never assigned to a country</div><div class='t-s'>Boundary: OpenStreetMap contributors (ODbL)</div>", ev);
    if (state.view === "connections") return showTip(connTip(f.key), ev);
    var c = cell(state.ind, f.key);
    if (!c) return showTip("<b>" + esc(cname(f.key)) + "</b>", ev);
    var t = cellTip(state.ind, f.key, c);
    if (c.v != null) t.display = fmt(c.v, IND[state.ind].unit);
    var h = tipHTML(t);
    if (f.key !== f.name && cname(f.key) !== f.name) h += "<div class='t-s'>Map area: " + esc(f.name) + "</div>";
    showTip(h + "<div class='t-s'>Click for the country profile</div>", ev);
  });
  gWorld.addEventListener("mouseleave", hideTip);

  function paint() {
    var ind = state.ind, sc = makeScale(ind);
    var radio = document.querySelector("#layers input[value='" + ind + "']"); if (radio) radio.checked = true;
    gOver.textContent = "";
    paths.forEach(function (p) {
      var f = p.__f; if (f.kind !== "country") return;
      var c = cell(ind, f.key), fill;
      if (state.view === "corridors") fill = f.key === state.key ? SEL_FILL : (corrPartners[f.key] ? "#B7E1E7" : "#EEEDE8");
      else if (state.view === "connections") fill = connFill(f.key);
      else if (!c || c.reason) fill = "url(#hatch)";
      else if (sc.type === "cat") fill = c.cat.length > 1 ? "#6a4ce2" : SHORT_COL[c.cat[0]];
      else fill = sc.color(c.v);
      p.setAttribute("fill", fill);
      var plainMap = state.view !== "corridors" && state.view !== "connections";
      p.classList.toggle("is-blank", plainMap && (!c || !!c.reason));
      if (plainMap && c && !c.reason && c.flag && c.flag !== "observed")
        gOver.appendChild(el("path", { d: f.d, "data-flag": c.flag }));
    });
    legend(sc);
    var i = IND[ind];
    $("#map-title").textContent = state.view === "corridors" ? "Corridors" : i.label;
    $("#map-plain").textContent = i.plain || "";
    if (state.view === "corridors") $("#map-plain").textContent = "The largest links between the chosen country and others: people, refugees, estimated moves or money.";
    var years = {}, d = SNAP[ind] || {};
    for (var k in d) if (d[k][0] !== null) years[when(d[k][1], d[k][2])] = (years[when(d[k][1], d[k][2])] || 0) + 1;
    var ys = Object.keys(years).sort(function (a, b) { return years[b] - years[a]; });
    var sub = state.view === "corridors" ? (M.corridors[state.ctype] || "") :
      (i.unit ? i.unit + " · " : "") + (ys.length ? "mostly " + ys[0] + (ys.length > 1 ? " (years vary: see tooltip)" : "") : "") +
      (i.confidence === "low" ? " · LOW CONFIDENCE proxy" : "") +
      (ind === SHORTAGE_ID ? "Ratings compare occupations within one country; OECD and ILO methods differ and are never ranked together" : "");
    $("#map-sub").textContent = sub;
    if (state.view === "connections") connHead();
    drawSelected();
  }

  function legend(sc) {
    var L = $("#legend"), i = IND[state.ind], h = "";
    if (state.view === "connections") { L.innerHTML = connLegend(); return; }
    if (state.view === "corridors") {
      h = "<span class='key'><span class='sw' style='background:" + SEL_FILL + "'></span>Selected country</span><span class='key'><span class='line-sw'></span>Observed</span><span class='key'><span class='line-sw modelled'></span>Modelled estimate</span>" +
        "<span class='key'>Arrows: the " + ARCS_MAX + " largest partners · line width shows size</span>";
      L.innerHTML = h; return;
    }
    var src = indSource(state.ind) || "oecd_s4j_2026";
    if (sc.type === "seq") {
      var edges = [sc.min].concat(sc.breaks);
      h += "<div class='bins'>" + sc.cols.map(function (c, j) {
        return "<div class='bin'><span style='background:" + c + "'></span><span>" +
          numSpan((j === 0 ? "" : "≥ ") + fmt(edges[j], i.unit), { title: "Class " + (j + 1) + " of " + sc.cols.length + " (quantiles)", value: edges[j], unit: i.unit, src: src, extra: "Lower bound of the class; classes hold about equal numbers of countries" }) + "</span></div>";
      }).join("") + "</div>";
    } else if (sc.type === "div") {
      var parts = [];
      for (var j = DIV_NEG.length - 1; j >= 0; j--) if (j < sc.nb.length + 1) parts.push([DIV_NEG[DIV_NEG.length - 1 - j], j === 0 ? "< 0" : "≤ −" + fmt(sc.nb[j - 1], i.unit), j === 0 ? 0 : -sc.nb[j - 1]]);
      parts.push([DIV_MID, "0", 0]);
      for (var q = 0; q < DIV_POS.length; q++) if (q < sc.pb.length + 1) parts.push([DIV_POS[q], q === 0 ? "> 0" : "≥ " + fmt(sc.pb[q - 1], i.unit), q === 0 ? 0 : sc.pb[q - 1]]);
      h += "<div class='bins'>" + parts.map(function (p) {
        return "<div class='bin'><span style='background:" + p[0] + "'></span><span>" + numSpan(p[1], { title: "Diverging class", value: p[2], unit: i.unit, src: src, extra: "Below zero tangerine, above zero teal, zero grey" }) + "</span></div>";
      }).join("") + "</div>";
    } else if (sc.type === "cat") {
      h += "<span class='key'><span class='sw' style='background:" + SHORT_COL.oecd_s4j_2026 + "'></span>OECD Skills for Jobs 2026</span>" +
        "<span class='key'><span class='sw' style='background:" + SHORT_COL.ilo_s4j + "'></span>ILO Skills for Jobs</span>";
    }
    h += "<span class='key'><span class='sw'><svg width='18' height='12'><rect width='18' height='12' fill='url(#hatch)'/></svg></span>No data (hover for the reason)</span>";
    if (sc.type !== "cat") h += "<span class='key'><span class='sw' style='background:#84CAD5'><svg width='18' height='12'><rect width='18' height='12' fill='url(#dots)'/></svg></span>Modelled, imputed or projected</span>";
    h += "<span class='key'><span class='sw' style='background:var(--land-outside)'></span>Not in UN data</span>" +
      "<span class='key'><span class='sw'><svg width='18' height='12'><rect width='18' height='12' fill='url(#disputed)'/></svg></span>Disputed area</span>";
    L.innerHTML = h;
  }

  function drawSelected() {
    gSel.textContent = "";
    // No outline in Connections: the selected country is filled ink there, and an outline
    // clashes with a tangerine neighbour.
    if (!state.key || !byKey[state.key] || state.view === "connections") return;
    byKey[state.key].forEach(function (p) { gSel.appendChild(el("path", { d: p.getAttribute("d") })); });
  }

  /* ---------- layer switcher ---------- */
  function buildLayers() {
    var box = $("#layers"), h = "<h2>Layers</h2>";
    M.layers.forEach(function (L) {
      var inds = M.indicators.filter(function (i) { return i.layer === L.id; });
      if (L.id === "06") inds = inds.concat([IND[SHORTAGE_ID]]);
      var open = inds.some(function (i) { return i.id === state.ind; });
      h += "<div class='layer' data-layer='" + L.id + "'><button aria-expanded='" + open + "'><span class='id'>" + L.id + "</span>" + esc(L.name) + "</button>" +
        "<div class='body'" + (open ? "" : " hidden") + "><p class='plain'>" + esc(L.plain) + "</p><p class='about'>" + esc(L.about) + "</p><ul>" +
        inds.map(function (i) {
          var b = i.confidence === "low" ? "<span class='badge low'>low confidence</span>" : /MODELLED/.test(i.label) ? "<span class='badge modelled'>modelled</span>" : "";
          return "<li><label title='" + esc(i.plain || "") + "'><input type='radio' name='ind' value='" + i.id + "'" + (i.id === state.ind ? " checked" : "") + "><span>" + esc(i.label.replace(/ \((MODELLED|OBSERVED|PROXY)[^)]*\)/, "")) + b + "</span></label></li>";
        }).join("") + "</ul></div></div>";
    });
    box.innerHTML = h;
    box.querySelectorAll(".layer > button").forEach(function (b) {
      b.onclick = function () { var body = b.nextElementSibling, o = body.hidden; body.hidden = !o; b.setAttribute("aria-expanded", o); };
    });
    box.addEventListener("change", function (ev) {
      if (ev.target.name === "ind") { state.ind = ev.target.value; if (state.view === "corridors" || state.view === "connections") setView("map"); paint(); renderTable(); saveHash(); }
    });
  }

  /* ---------- country files ---------- */
  function loadCountry(k) {
    return new Promise(function (resolve, reject) {
      if (MIM.countries[k]) return resolve(MIM.countries[k]);
      (MIM.waiting[k] = MIM.waiting[k] || []).push(resolve);
      if (MIM.waiting[k].length > 1) return;
      var s = document.createElement("script");
      s.src = "data/country/" + k + ".js";
      s.onerror = function () { reject(new Error("missing country file " + k)); };
      document.head.appendChild(s);
    });
  }

  /* ---------- profile ---------- */
  function selectCountry(k) {
    if (!M.countries[k]) return;
    state.key = k; state.partner = null; state.method = 0;
    drawSelected(); saveHash();
    loadCountry(k).then(function (d) {
      renderProfile(d);
      if (state.view === "corridors") renderCorridors();
      if (state.view === "connections") renderConnections();
    });
  }

  function indRow(i, k) {
    var c = cell(i.id, k), v;
    if (!c) return "";
    var t = cellTip(i.id, k, c);
    if (c.reason) v = blankSpan(c.reason, t);
    else { t.display = fmt(c.v, i.unit); v = numSpan(fmt(c.v, i.unit), t); }
    var badge = c.flag && c.flag !== "observed" ? "<span class='badge " + c.flag + "'>" + c.flag + "</span>" : "";
    if (i.confidence === "low") badge += "<span class='badge low'>low confidence</span>";
    return "<tr><td>" + esc(i.label) + badge + "</td><td class='v'>" + v + "</td><td class='y'>" + (c.reason ? "" : esc(when(c.year, c.period))) + "</td></tr>";
  }

  function spark(series, label) {
    if (!series || series.length < 2) return "";
    var W = 330, H = 40, xs = series.map(function (s) { return s[0]; }), ys = series.map(function (s) { return s[1]; });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y1 = Math.max.apply(null, ys) || 1;
    var pts = series.map(function (s) { return [(s[0] - x0) / (x1 - x0) * (W - 70) + 2, H - 4 - s[1] / y1 * (H - 10)]; });
    var last = series[series.length - 1], first = series[0];
    return "<svg class='spark' width='" + W + "' height='" + H + "' role='img' aria-label='" + esc(label) + "'><polyline fill='none' stroke='#00829B' stroke-width='2' points='" +
      pts.map(function (p) { return p.map(function (n) { return n.toFixed(1); }).join(","); }).join(" ") + "'/>" +
      pts.map(function (p, j) { return "<circle cx='" + p[0].toFixed(1) + "' cy='" + p[1].toFixed(1) + "' r='3' fill='#00829B'" + tipAttr({ title: label, value: series[j][1], unit: "persons", year: series[j][0], flag: series[j][2], src: "undesa_ims_2024" }) + "/>"; }).join("") +
      "</svg><div class='hint'>" + esc(label) + ": " + numSpan(compact(first[1]), { title: label, value: first[1], unit: "persons", year: first[0], flag: first[2], src: "undesa_ims_2024" }) + " in " + first[0] + " → " +
      numSpan(compact(last[1]), { title: label, value: last[1], unit: "persons", year: last[0], flag: last[2], src: "undesa_ims_2024" }) + " in " + last[0] + "</div>";
  }

  function shortageHTML(d) {
    if (!d.shortage.length) return "<h3>Occupational shortages</h3><p>" + blankSpan("not_covered_by_source", { title: cname(d.key), label: "Published occupational shortage ratings", src: "oecd_s4j_2026", note: "Published Skills for Jobs ratings cover 37 countries (OECD) and 28 (ILO). Our own index, which needs labour microdata, is deferred past the MVP." }) + " No published rating for this country.</p>";
    var m = d.shortage[Math.min(state.method, d.shortage.length - 1)];
    var h = "<h3>Occupational shortages</h3>";
    if (d.shortage.length > 1) h += "<div class='method-tabs'>" + d.shortage.map(function (s, j) { return "<button data-method='" + j + "' aria-pressed='" + (s === m) + "'>" + esc(s.method) + "</button>"; }).join("") + "</div>";
    h += "<div class='hint'><b>" + esc(m.method) + ", " + esc(when(m.year, m.period)) + "</b> · ISCO-" + esc(m.isco) + "</div>";
    h += "<div class='note'>Relative within this country: a shortage rating says which occupations are tight compared with others here, not whether the country has a shortage overall. " + esc(m.confidence) + (M.notes[m.note] ? " " + esc(M.notes[m.note]) : "") + "</div>";
    function rows(list) {
      return "<table class='occ'>" + list.map(function (o) {
        return "<tr><td>" + esc(o[1]) + " <span class='hint'>(" + esc(o[0]) + ")</span></td><td class='s'>" +
          numSpan((o[2] > 0 ? "+" : "") + o[2].toFixed(2), { title: o[1], label: m.method + " rating (ISCO " + o[0] + ")", value: o[2], year: m.year, period: m.period, src: m.source, extra: "Published category: " + o[3] + ". Positive = shortage, negative = surplus; relative within the country.", flag: "observed" }) +
          "</td><td class='c'>" + esc(o[3]) + "</td></tr>";
      }).join("") + "</table>";
    }
    var sh = m.occs.filter(function (o) { return o[4] === "shortage"; }).slice(0, 5);
    var su = m.occs.filter(function (o) { return o[4] === "surplus"; }).slice(-5).reverse();
    h += "<div class='hint'>Top shortage occupations</div>" + rows(sh) + "<div class='hint' style='margin-top:8px'>Top surplus occupations</div>" + rows(su);
    h += "<details><summary class='hint'>All " + m.occs.length + " occupation groups</summary>" + rows(m.occs) + "</details>";
    return h;
  }

  function renderProfile(d) {
    var P = $("#profile"), c = M.countries[d.key];
    var h = "<button class='close' aria-label='Close profile'>×</button><h2 style='font-size:18px'>" + esc(c.name) + "</h2>";
    h += "<div class='meta'>" + esc([c.subregion, c.region].filter(Boolean).join(", ")) + " · " + esc(c.status) + "</div>";
    h += "<div class='chips'><span class='chip' title='Tier by data coverage (build guide; assumption)'>Tier " + c.tier + ": " + esc(M.tiers[c.tier]) + "</span>" +
      (c.priority ? "<span class='chip'>Priority list: " + esc(c.priority) + "</span>" : "") + "</div>";
    if (M.notes[c.note]) h += "<div class='note'>UN migrant-stock note: " + esc(M.notes[c.note]) + "</div>";
    h += "<h3>Data coverage</h3><div class='cov'>" + M.layers.map(function (L) {
      var v = c.coverage[L.id] || 0;
      return "<span>" + L.id + " " + esc(L.name) + "</span><span class='bar'><i style='width:" + Math.round(v * 100) + "%'></i></span><span>" +
        numSpan(Math.round(v * 100) + "%", { title: c.name, label: "Coverage, layer " + L.id + " " + L.name, value: Math.round(v * 100), unit: "%", src: "pipeline" }) + "</span>";
    }).join("") + "</div>";
    h += "<p class='go'>" + (state.view !== "connections" ? "<button class='link-btn' data-go='connections'>See " + esc(c.name) + "'s connections →</button><br>" : "") +
      (state.view !== "corridors" ? "<button class='link-btn' data-go='corridors'>Open corridors for " + esc(c.name) + " →</button>" : "") + "</p>";
    M.layers.forEach(function (L) {
      var rows = M.indicators.filter(function (i) { return i.layer === L.id; }).map(function (i) { return indRow(i, d.key); }).join("");
      h += "<h3>" + L.id + " " + esc(L.name) + "</h3>";
      if (L.id === "02") h += spark(d.series.imm_stock, "Immigrants (stock)") + spark(d.series.emig_stock, "Emigrants (stock)");
      h += "<table class='ind'>" + rows + "</table>";
      if (L.id === "06") h += shortageHTML(d);
    });
    P.innerHTML = h; P.hidden = false;
    P.querySelector(".close").onclick = function () { P.hidden = true; state.key = null; drawSelected(); clearArcs(); if (state.view === "connections") renderConnections(); saveHash(); };
    P.querySelectorAll("[data-go]").forEach(function (b) { b.onclick = function () { setView(b.getAttribute("data-go")); }; });
    P.querySelectorAll("[data-method]").forEach(function (b) { b.onclick = function () { state.method = +b.getAttribute("data-method"); renderProfile(d); }; });
  }

  /* ---------- corridors ---------- */
  var CTYPES = Object.keys(M.corridors);
  $("#corridor-type").innerHTML = CTYPES.map(function (t) { return "<option value='" + t + "'>" + esc(M.corridors[t]) + "</option>"; }).join("");
  $("#corridor-type").onchange = function (ev) { state.ctype = ev.target.value; state.partner = null; renderCorridors(); saveHash(); };

  /* Arrows: a curved line with a white halo and a large arrowhead. Widths are in screen
     pixels (non-scaling strokes) and the heads are redrawn at a fixed screen size whenever
     the map zooms or pans, so they stay readable at every zoom. Never tangerine: the map
     already uses tangerine for the largest tie. */
  var arcList = [];
  function clearArcs() { arcList = []; gArcs.textContent = ""; }
  // Every arrow joins the selected country (the hub) to one partner; outward says which way it points.
  function addArc(hub, partner, outward, cls, w, tip, onclick) {
    arcList.push({ h: hub, p: partner, out: outward, cls: cls, w: w, tip: tip, onclick: onclick });
  }
  function drawArcs() {
    gArcs.textContent = "";
    var R = svg.getBoundingClientRect(), px = Math.max(vb[2] / (R.width || 1), vb[3] / (R.height || 1));
    // Fan the arrows out around the hub: sort by bearing, and group arrows whose bearings are
    // within ~22 degrees. Inside a group, each arrow leaves the hub at a small sideways offset
    // and bends a little more than the one before, so the curves nest instead of crossing.
    var arcs = arcList.map(function (A) {
      var dx = A.p[0] - A.h[0], dy = A.p[1] - A.h[1], len = Math.hypot(dx, dy) || 1;
      return { A: A, ang: Math.atan2(dy, dx), len: len, ux: dx / len, uy: dy / len };
    }).sort(function (x, y) { return x.ang - y.ang; });
    var groups = [];
    arcs.forEach(function (a) {
      var g = groups[groups.length - 1];
      if (g && a.ang - g[g.length - 1].ang < 0.38) g.push(a); else groups.push([a]);
    });
    if (groups.length > 1) {   // bearings wrap around at ±180 degrees
      var first = groups[0], last = groups[groups.length - 1];
      if (first[0].ang + 2 * Math.PI - last[last.length - 1].ang < 0.38) { groups.pop(); groups[0] = last.concat(first); }
    }
    var GAP = 12 * px, RING = 18 * px;
    groups.forEach(function (g) {
      g.sort(function (x, y) { return x.len - y.len; });
      g.forEach(function (a, j) {
        a.off = (j - (g.length - 1) / 2) * GAP;
        // Gentle bend: less for short hops, more for long ones; nested within a group.
        a.k = (a.len < 60 * px ? 0.08 : 0.14) + 0.05 * j;
      });
    });
    arcs.forEach(function (a) {
      var A = a.A, nx = -a.uy, ny = a.ux;   // left-hand normal of the hub-to-partner direction
      var h = [A.h[0] + a.ux * RING + nx * a.off, A.h[1] + a.uy * RING + ny * a.off];
      var p = A.p, len = Math.hypot(p[0] - h[0], p[1] - h[1]);
      var c = [(h[0] + p[0]) / 2 + nx * a.k * len, (h[1] + p[1]) / 2 + ny * a.k * len];
      var s = A.out ? h : p, t = A.out ? p : h;   // draw from source to target
      var tx = t[0] - c[0], ty = t[1] - c[1], tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
      var L = (9 + A.w * 1.4) * px, W = (7.5 + A.w * 1.3) * px;
      var e = [t[0] - tx * L * 0.7, t[1] - ty * L * 0.7], base = [t[0] - tx * L, t[1] - ty * L], qx = -ty, qy = tx;
      var line = "M" + s[0] + " " + s[1] + "Q" + c[0] + " " + c[1] + " " + e[0] + " " + e[1];
      var head = "M" + t[0] + " " + t[1] + "L" + (base[0] + qx * W / 2) + " " + (base[1] + qy * W / 2) +
        "L" + (t[0] - tx * L * 0.74) + " " + (t[1] - ty * L * 0.74) + "L" + (base[0] - qx * W / 2) + " " + (base[1] - qy * W / 2) + "Z";
      var g = el("g", { "class": "arrow " + A.cls }), tip = JSON.stringify(A.tip);
      [["casing", line, A.w + 2.5], ["line", line, A.w], ["head", head, 0]].forEach(function (q) {
        var e2 = el("path", { d: q[1], "class": q[0] });
        if (q[2]) e2.setAttribute("stroke-width", q[2].toFixed(2));
        e2.setAttribute("data-tip", tip);
        g.appendChild(e2);
      });
      g.addEventListener("click", A.onclick);
      gArcs.appendChild(g);
    });
  }

  var corrPartners = {};
  function renderCorridors() {
    clearArcs(); corrPartners = {};
    var d0 = state.key && MIM.countries[state.key], c0 = d0 && d0.corridors[state.ctype];
    if (c0) c0.rows.slice(0, ARCS_MAX).forEach(function (r) { corrPartners[r[0]] = 1; });
    paint();
    var list = $("#partner-list"), hint = $("#corridor-hint");
    $("#corridor-type").value = state.ctype; $("#pathway").innerHTML = "";
    if (!state.key) { list.innerHTML = ""; hint.textContent = "Pick a country on the map or in the search box."; return; }
    var d = MIM.countries[state.key]; if (!d) return;
    var cor = d.corridors[state.ctype], name = cname(state.key);
    var opts = $("#corridor-type").options;
    for (var j = 0; j < opts.length; j++) opts[j].disabled = !d.corridors[opts[j].value];
    if (!cor) { list.innerHTML = ""; hint.innerHTML = blankSpan("not_covered_by_source", { title: name, label: M.corridors[state.ctype], src: "undesa_ims_2024", note: "No partner data for this corridor type." }) + " No data for " + esc(name) + "."; return; }
    var inbound = /_in$/.test(state.ctype);
    var unit = /remit/.test(state.ctype) ? "current US$" : "persons";
    var srcName = M.sources[cor.rows.length ? cor.rows[0][3] : "undesa_ims_2024"];
    hint.innerHTML = "<b>" + esc(name) + "</b> · " + esc(when(cor.year, cor.period)) + " · total " + esc(cor.label_total) + ": " +
      numSpan(fmt(cor.total, unit), { title: name, label: M.corridors[state.ctype] + ", total", value: cor.total, unit: unit, year: cor.year, period: cor.period, src: cor.rows.length ? cor.rows[0][3] : "", flag: cor.rows.length ? cor.rows[0][2] : "" }) +
      " (" + cor.n_partners + " partners; top " + cor.rows.length + " listed, " + Math.min(ARCS_MAX, cor.rows.length) + " largest drawn)" + (srcName ? "<br><span class='hint'>" + esc(srcName.institution) + "</span>" : "");
    var max = cor.rows.length ? cor.rows[0][1] : 1, me = centre[state.key] && centre[state.key].c;
    var drawn = cor.rows.filter(function (r) { return centre[r[0]] && r[0] !== state.key; }).slice(0, ARCS_MAX);
    list.innerHTML = cor.rows.map(function (r, j) {
      var t = { title: inbound ? cname(r[0]) + " → " + name : name + " → " + cname(r[0]), label: M.corridors[state.ctype], value: r[1], unit: unit, year: cor.year, period: cor.period, flag: r[2], src: r[3], note: r[4] };
      t.display = fmt(r[1], unit);
      var cls = [state.partner === r[0] ? "active" : "", drawn.indexOf(r) >= 0 ? "drawn" : ""].join(" ").trim();
      return "<li data-j='" + j + "'" + (cls ? " class='" + cls + "'" : "") + "><div class='row'><button data-partner='" + r[0] + "' title='" + esc(cname(r[0])) + "'>" + esc(cname(r[0])) + "</button><span class='v'>" + numSpan(fmt(r[1], unit), t) + "</span></div>" +
        (centre[r[0]] ? "" : "<div class='hint'>Not drawn: no single location</div>") + "</li>";
    }).join("");
    drawn.slice().reverse().forEach(function (r, j) {
      var them = centre[r[0]].c; if (!me) return;
      var a = inbound ? them : me, b = inbound ? me : them;
      var t = { title: inbound ? cname(r[0]) + " → " + name : name + " → " + cname(r[0]), label: M.corridors[state.ctype], value: r[1], unit: unit, year: cor.year, period: cor.period, flag: r[2], src: r[3], note: r[4], display: fmt(r[1], unit) };
      addArc(me, them, !inbound, r[2] === "observed" ? "observed" : "modelled", 1.6 + 2.6 * Math.sqrt(r[1] / max), t, function () { choosePartner(r[0]); });
    });
    list.querySelectorAll("[data-partner]").forEach(function (b) { b.onclick = function () { choosePartner(b.getAttribute("data-partner")); }; });
    fitTo([me].concat(drawn.map(function (r) { return centre[r[0]].c; })).filter(Boolean));
    drawArcs();
    if (state.partner) pathway();
  }

  function choosePartner(k) {
    if (!M.countries[k]) return;
    state.partner = k;
    document.querySelectorAll("#partner-list li").forEach(function (li) { li.classList.toggle("active", li.querySelector("[data-partner]").getAttribute("data-partner") === k); });
    pathway();
  }

  function codes(code) {
    var out = [];
    String(code).split(",").forEach(function (part) {
      var m = part.trim().match(/^(\d+)-(\d+)$/);
      if (m) for (var i = +m[1]; i <= +m[2]; i++) out.push(String(i));
      else out.push(part.trim());
    });
    return out;
  }

  // Pathway leads: an origin's surplus occupations next to a destination's shortage occupations.
  function pathway() {
    var box = $("#pathway"), k = state.key, p = state.partner, t = state.ctype;
    // Migrants move origin -> destination. Remittances flow the other way.
    var partnerIsOrigin = /_in$/.test(t) !== /^remit/.test(t);
    var origin = partnerIsOrigin ? p : k, dest = partnerIsOrigin ? k : p;
    box.innerHTML = "<h3>Pathway leads: " + esc(cname(origin)) + " → " + esc(cname(dest)) + "</h3><p class='hint'>Loading…</p>";
    Promise.all([loadCountry(origin), loadCountry(dest)]).then(function (r) {
      var o = r[0], d = r[1], h = "<h3>Pathway leads: " + esc(cname(origin)) + " → " + esc(cname(dest)) + "</h3>";
      h += "<div class='note'>Occupations in surplus in the origin and in shortage in the destination. This is a lead for pathway design, not proof that workers can move: licensing, language and visa rules are outside the index. Each rating is relative within its own country, so the two are matched by occupation, never compared in size.</div>";
      var miss = [o, d].filter(function (x) { return !x.shortage.length; }).map(function (x) { return cname(x.key); });
      if (miss.length) { box.innerHTML = h + "<p>" + blankSpan("not_covered_by_source", { title: miss.join(" and "), label: "Published occupational shortage ratings", src: "oecd_s4j_2026", note: "Published ratings cover 37 OECD-database countries and 28 ILO countries." }) + " No published rating for " + esc(miss.join(" or ")) + ".</p>"; return; }
      var om = o.shortage[0], dm = d.shortage[0];
      if (om.isco !== "08" || dm.isco !== "08") { box.innerHTML = h + "<p class='hint'>One side uses ISCO-88 occupation groups, which cannot be matched to ISCO-08 without a code bridge (a known gap).</p>"; return; }
      var leads = [];
      dm.occs.forEach(function (dd) {
        if (dd[4] !== "shortage") return;
        var dc = codes(dd[0]);
        om.occs.forEach(function (oo) {
          if (oo[4] !== "surplus") return;
          if (codes(oo[0]).some(function (c) { return dc.indexOf(c) >= 0; })) leads.push([dd, oo]);
        });
      });
      h += "<div class='hint'>" + esc(om.method) + " " + om.year + " (origin) · " + esc(dm.method) + " " + dm.year + " (destination)</div>";
      if (!leads.length) { box.innerHTML = h + "<p class='hint'>No occupation is in surplus in " + esc(cname(origin)) + " and in shortage in " + esc(cname(dest)) + ".</p>"; return; }
      h += "<table class='occ'><tr><td class='hint'>Occupation</td><td class='s hint'>Origin</td><td class='s hint'>Dest.</td></tr>" + leads.map(function (l) {
        var dd = l[0], oo = l[1];
        return "<tr><td>" + esc(dd[1]) + "</td><td class='s'>" +
          numSpan(oo[2].toFixed(2), { title: cname(origin) + ": " + oo[1], label: om.method + " rating", value: oo[2], year: om.year, period: om.period, src: om.source, extra: "Published category: " + oo[3] + " (relative within " + cname(origin) + ")" }) +
          "</td><td class='s'>" + numSpan("+" + dd[2].toFixed(2), { title: cname(dest) + ": " + dd[1], label: dm.method + " rating", value: dd[2], year: dm.year, period: dm.period, src: dm.source, extra: "Published category: " + dd[3] + " (relative within " + cname(dest) + ")" }) + "</td></tr>";
      }).join("") + "</table>";
      box.innerHTML = h;
    });
  }

  /* ---------- connections ---------- */
  // Click a country: colour every other country by its share of the chosen tie
  // (diaspora, immigrants' origins, remittances in or out). The largest tie is tangerine.
  function connCfg() { return CONN[state.cmode][state.cdir]; }
  function connTie() {
    var d = state.key && MIM.countries[state.key];
    return d && d.ties ? d.ties[connCfg().tie] || null : null;
  }
  var _conn = { key: null, tie: null, share: {}, val: {}, top: null };
  function connShares() {
    var t = connTie(), id = state.key + "|" + connCfg().tie;
    if (_conn.id === id && _conn.t) return _conn;
    _conn = { id: id, t: t, share: {}, val: {}, top: null };
    if (t) t.rows.forEach(function (r) {
      _conn.share[r[0]] = r[1] / t.total; _conn.val[r[0]] = r[1];
      if (!_conn.top && r[0] !== "OTHER" && M.countries[r[0]]) _conn.top = r[0];
    });
    return _conn;
  }
  function connFill(k) {
    if (!state.key) return CON_NONE;
    if (k === state.key) return SEL_FILL;
    var c = connShares(), s = c.share[k];
    if (s == null) return CON_NONE;
    if (k === c.top) return TANGERINE;
    var j = 0; while (j < CON_BREAKS.length && s >= CON_BREAKS[j]) j++;
    return CON_COLS[j];
  }
  function connSrc() { var t = connTie(); return t ? t.src : (state.cmode === "remit" ? "cgd_bilateral_remit" : "undesa_ims_2024"); }
  function connTitle(p) { var k = cname(state.key); return connCfg().outward ? k + " → " + cname(p) : cname(p) + " → " + k; }
  function connSpec(p) {
    var c = connShares(), t = c.t, cfg = connCfg();
    return { title: connTitle(p), label: cfg.label, value: c.val[p], unit: cfg.unit, display: fmt(c.val[p], cfg.unit), year: t.year, flag: t.flag, src: t.src,
      extra: pct(c.share[p]) + " of the total" + (p === c.top ? " (the largest)" : ""),
      note: state.cmode === "remit" ? "Estimated split of the World Bank total across countries (CGD 2024), not recorded transfers." : "" };
  }
  function connTip(k) {
    if (!state.key) return "<b>" + esc(cname(k)) + "</b><div>Click to see this country's connections</div>";
    if (k === state.key) return "<b>" + esc(cname(k)) + "</b><div>The selected country</div>";
    var c = connShares();
    if (!c.t) return "<b>" + esc(cname(k)) + "</b>";
    if (c.share[k] == null) return "<b>" + esc(cname(k)) + "</b><div>No recorded tie with " + esc(cname(state.key)) + " in this source</div><div class='t-s'>Click to see its own connections</div>";
    return tipHTML(connSpec(k)) + "<div class='t-s'>Click to see its own connections</div>";
  }
  function connHead() {
    var cfg = connCfg(), t = connTie();
    $("#map-title").textContent = state.key ? "Connections: " + cname(state.key) : "Connections";
    $("#map-plain").textContent = state.key ? cfg.plain(cname(state.key)) : "Click any country to see the countries it is most tied to, by migrants or by money sent home.";
    $("#map-sub").textContent = state.key ? cfg.label + (t ? " · " + t.year + " · share of the total" : "") : "";
  }
  function connLegend() {
    if (!state.key) return "<span class='key'>Click a country on the map</span>";
    var src = connSrc(), edges = [0].concat(CON_BREAKS), h = "<span class='key'><span class='sw' style='background:" + SEL_FILL + "'></span>Selected country</span>";
    h += "<span class='key'><span class='sw' style='background:" + TANGERINE + "'></span>Largest tie</span><div class='bins'>" + CON_COLS.map(function (c, j) {
      var lab = j === 0 ? "< " + pct(CON_BREAKS[0]) : "≥ " + pct(edges[j]);
      return "<div class='bin'><span style='background:" + c + "'></span><span>" + numSpan(lab, { title: "Share of the total", value: edges[j] * 100, unit: "%", src: src, extra: "Share of the selected country's total held by the partner" }) + "</span></div>";
    }).join("") + "</div><span class='key'><span class='sw' style='background:" + CON_NONE + "'></span>No recorded tie</span>";
    if (state.cmode === "remit") h += "<span class='key'><span class='line-sw modelled'></span>Estimated</span>";
    return h;
  }
  function renderConnections() {
    clearArcs();
    var dir = $("#connect-dir"), body = $("#connect-body"), cm = CONN[state.cmode];
    document.querySelectorAll("[data-cmode]").forEach(function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-cmode") === state.cmode); });
    dir.innerHTML = cm.order.map(function (d) {
      return "<label><input type='radio' name='cdir' value='" + d + "'" + (d === state.cdir ? " checked" : "") + "><span>" + esc(cm[d].label) + "</span></label>";
    }).join("");
    paint();
    if (!state.key) { body.innerHTML = "<p class='hint'>Click a country on the map, or find one in the search box.</p>"; return; }
    var cfg = connCfg(), c = connShares(), t = c.t, name = cname(state.key);
    if (!t) {
      body.innerHTML = "<p>" + blankSpan("not_covered_by_source", { title: name, label: cfg.label, src: connSrc(), note: "The source has no partner breakdown for this country." }) + " No partner data for " + esc(name) + ".</p>";
      return;
    }
    var h = "";
    if (c.top) {
      h += "<div class='callout'><div class='kicker'>" + esc(cfg.kicker) + "</div><div class='big'>" + esc(cname(c.top)) + "</div>" +
        "<div>" + numSpan(pct(c.share[c.top]), Object.assign(connSpec(c.top), { display: pct(c.share[c.top]) + " of the total", value: c.share[c.top] * 100, unit: "%" })) + " · " + numSpan(fmt(c.val[c.top], cfg.unit), connSpec(c.top)) + "</div>" +
        "<p>" + esc(cfg.say(name, cname(c.top), pct(c.share[c.top]))) + "</p></div>";
    }
    var named = t.rows.filter(function (r) { return r[0] !== "OTHER"; });
    var top3 = named.slice(0, 3).reduce(function (a, r) { return a + r[1]; }, 0) / t.total;
    h += "<p class='hint'>" + t.rows.length + " partner countries in total · the top 3 hold " +
      numSpan(pct(top3), { title: name, label: cfg.label + ": share held by the top 3 partners", value: top3 * 100, unit: "%", year: t.year, flag: t.flag, src: t.src }) + " · total " +
      numSpan(fmt(t.total, cfg.unit), { title: name, label: cfg.label + ", total", value: t.total, unit: cfg.unit, year: t.year, flag: t.flag, src: t.src }) + " (" + t.year + ")</p>";
    var max = t.rows[0][1];
    h += "<ol class='ties'>" + t.rows.slice(0, 10).map(function (r) {
      var sp = connSpec(r[0]);
      return "<li" + (r[0] === c.top ? " class='top'" : "") + "><button data-tie='" + r[0] + "' title='" + esc(cname(r[0])) + "'>" + esc(cname(r[0])) + "</button>" +
        "<span class='bar'><i style='width:" + Math.max(2, Math.round(r[1] / max * 100)) + "%'></i></span><span class='v'>" +
        numSpan(pct(c.share[r[0]]), Object.assign({}, sp, { display: pct(c.share[r[0]]) + " (" + fmt(r[1], cfg.unit) + ")" })) + "</span></li>";
    }).join("") + "</ol>";
    if (t.rows.length > 10) h += "<p class='hint'>…and " + (t.rows.length - 10) + " more. Hover the map for any country.</p>";
    var src = M.sources[t.src];
    h += "<p class='hint'>Source: " + esc(src ? src.institution + ", " + src.title : t.src) + "</p>";
    if (state.cmode === "remit") h += "<div class='note'>These links are estimates. The source splits each country's World Bank remittance total across partner countries, based on where its migrants live and what they earn there. Read them as likely patterns, not recorded transfers.</div>";
    else h += "<div class='note'>Counts people by country of birth, as recorded by the destination country. Some countries record citizenship instead, and a few report no breakdown.</div>";
    h += "<p><button class='link-btn' data-go-corr>See these links in Corridors, with pathway leads →</button></p>";
    body.innerHTML = h;
    body.querySelectorAll("[data-tie]").forEach(function (b) { b.onclick = function () { var k = b.getAttribute("data-tie"); if (M.countries[k]) selectCountry(k); }; });
    body.querySelector("[data-go-corr]").onclick = function () { state.ctype = cfg.tie; setView("corridors"); };
    // Arcs to the five largest partners that can be drawn.
    var me = centre[state.key] && centre[state.key].c, drawn = named.filter(function (r) { return centre[r[0]]; }).slice(0, ARCS_MAX);
    drawn.slice().reverse().forEach(function (r) {
      var them = centre[r[0]].c, a = cfg.outward ? me : them, b = cfg.outward ? them : me;
      if (!me) return;
      addArc(me, them, cfg.outward, t.flag === "observed" ? "observed" : "modelled", 1.6 + 2.6 * Math.sqrt(r[1] / max), connSpec(r[0]), function () { selectCountry(r[0]); });
    });
    fitTo([me].concat(drawn.map(function (r) { return centre[r[0]].c; })).filter(Boolean));
    drawArcs();
  }
  document.querySelectorAll("[data-cmode]").forEach(function (b) {
    b.onclick = function () { state.cmode = b.getAttribute("data-cmode"); state.cdir = CONN[state.cmode].order[0]; renderConnections(); saveHash(); };
  });
  $("#connect-dir").addEventListener("change", function (ev) { if (ev.target.name === "cdir") { state.cdir = ev.target.value; renderConnections(); saveHash(); } });

  /* ---------- table view ---------- */
  function renderTable() {
    if (state.view !== "table") return;
    var ind = state.ind, i = IND[ind];
    var rows = Object.keys(M.countries).map(function (k) { return { k: k, c: cell(ind, k) || { reason: "not_covered_by_source" } }; });
    var col = state.sort[0], dir = state.sort[1];
    rows.sort(function (a, b) {
      var x, y;
      if (col === "name") { x = cname(a.k); y = cname(b.k); return dir * x.localeCompare(y); }
      if (col === "year") { x = a.c.year || 0; y = b.c.year || 0; }
      else { x = a.c.v == null ? -Infinity : a.c.v; y = b.c.v == null ? -Infinity : b.c.v; }
      return dir * (x - y) || cname(a.k).localeCompare(cname(b.k));
    });
    var arrow = function (c) { return state.sort[0] === c ? (state.sort[1] > 0 ? " ▲" : " ▼") : ""; };
    var h = "<table><caption>" + esc(i.label) + (i.unit ? " <span>(" + esc(i.unit) + ")</span>" : "") + " · click a column to sort</caption>" +
      "<thead><tr><th data-sort='name' class='c-name'>Country or area" + arrow("name") + "</th><th data-sort='value' class='c-val' title='" + esc(i.label) + "'>Value" + arrow("value") + "</th><th data-sort='year' class='c-yr'>Year" + arrow("year") + "</th><th class='c-flag'>Flag</th><th class='c-src'>Source</th><th>Note or reason</th></tr></thead><tbody>";
    h += rows.map(function (r) {
      var c = r.c, t = cellTip(ind, r.k, c), v;
      if (c.reason) v = blankSpan(c.reason, t);
      else if (c.cat) v = numSpan(c.cat.map(function (s) { return M.sources[s].institution; }).join(" + "), t);
      else { t.display = fmt(c.v, i.unit); v = numSpan(fmt(c.v, i.unit), t); }
      var note = c.reason ? M.reasons[c.reason] : (typeof c.note === "number" ? M.notes[c.note] : c.note);
      var s = c.src ? M.sources[c.src] : null;
      return "<tr><td><button class='link-btn' data-key='" + r.k + "'>" + esc(cname(r.k)) + "</button></td><td class='v'>" + v + "</td><td>" + esc(c.year ? when(c.year, c.period) : "") + "</td><td>" + esc(c.flag || "") + "</td><td>" + esc(s ? s.institution : "") + "</td><td class='hint'>" + esc(note || "") + "</td></tr>";
    }).join("");
    var T = $("#table-view"); T.innerHTML = h + "</tbody></table>";
    T.querySelectorAll("th[data-sort]").forEach(function (th) { th.onclick = function () { var s = th.getAttribute("data-sort"); state.sort = [s, state.sort[0] === s ? -state.sort[1] : (s === "name" ? 1 : -1)]; renderTable(); }; });
    T.querySelectorAll("[data-key]").forEach(function (b) { b.onclick = function () { selectCountry(b.getAttribute("data-key")); }; });
  }

  /* ---------- views ---------- */
  function setView(v) {
    if ((state.view === "corridors" || state.view === "connections") && v !== state.view) fitInitial();
    state.view = v;
    document.querySelectorAll(".views button").forEach(function (b) { b.setAttribute("aria-selected", b.getAttribute("data-view") === v); });
    $("#layers").hidden = v === "corridors" || v === "connections"; $("#corridor-controls").hidden = v !== "corridors"; $("#connect-controls").hidden = v !== "connections";
    $("#map-wrap").hidden = v === "table"; $("#legend").hidden = v === "table"; $("#table-view").hidden = v !== "table";
    document.querySelector(".zoom").style.visibility = v === "table" ? "hidden" : "visible";
    if (v !== "corridors" && v !== "connections") clearArcs();
    paint();
    if (v === "corridors") renderCorridors();
    if (v === "connections") renderConnections();
    if (v === "table") { $("#map-title").textContent = IND[state.ind].label; renderTable(); }
    if (state.key && MIM.countries[state.key]) renderProfile(MIM.countries[state.key]);
    saveHash();
  }
  document.querySelectorAll(".views button").forEach(function (b) { b.onclick = function () { setView(b.getAttribute("data-view")); }; });

  /* ---------- search ---------- */
  var names = Object.keys(M.countries).map(function (k) { return [M.countries[k].name, k]; }).sort();
  $("#country-list").innerHTML = names.map(function (n) { return "<option value='" + esc(n[0]) + "'>"; }).join("");
  $("#search").addEventListener("change", function (ev) {
    var v = ev.target.value.trim().toLowerCase(), hit = names.filter(function (n) { return n[0].toLowerCase() === v || n[1].toLowerCase() === v; })[0] ||
      names.filter(function (n) { return n[0].toLowerCase().indexOf(v) === 0; })[0];
    if (hit) { selectCountry(hit[1]); ev.target.value = ""; }
  });

  /* ---------- about ---------- */
  $("#about-btn").onclick = function () {
    var h = "<h2>About the data</h2><p>This map brings together leading migration datasets, each from the institution that specialises in it. Every value carries its source, year and a quality flag. A blank is never a zero: hatched areas have no value, and the tooltip says why.</p>";
    h += "<h3>Quality flags</h3><ul>" + Object.keys(M.flags).map(function (f) { return "<li>" + esc(M.flags[f]) + "</li>"; }).join("") + "</ul>";
    h += "<h3>Why a value is blank</h3><ul>" + Object.keys(M.reasons).map(function (r) { return "<li>" + esc(M.reasons[r]) + "</li>"; }).join("") + "</ul>";
    h += "<h3>Read with care</h3><ul><li>Global bilateral flows are modelled from stock changes and end in 2020; they show net change over five years.</li><li>Bilateral remittance corridors are modelled allocations of World Bank totals, not reported transactions.</li><li>The urban shift is a low-confidence proxy, not a measurement of internal migration.</li><li>Shortage ratings are the published OECD (37 countries) and ILO (28) values. They compare occupations within one country, use different methods, and are never ranked against each other. Our own index is deferred past this release.</li><li>Tiers (Deep, Broad, Core, Minimal) follow data coverage and are an assumption to review.</li></ul>";
    h += "<h3>Sources</h3><table><tr><th>Institution</th><th>Dataset</th><th>Downloaded</th></tr>" + Object.keys(M.sources).filter(function (s) { return s !== "pipeline" && s !== "priority_list"; }).map(function (s) {
      var x = M.sources[s];
      return "<tr><td>" + esc(x.institution) + "</td><td>" + (/^https?:/.test(x.url) ? "<a href='" + esc(x.url) + "' target='_blank' rel='noopener'>" + esc(x.title) + "</a>" : esc(x.title)) + "</td><td>" + esc(x.downloaded) + "</td></tr>";
    }).join("") + "</table><p class='hint'>Boundaries © OpenStreetMap contributors (ODbL); names follow the UN. Map projection: Equal Earth.</p>";
    $("#about-body").innerHTML = h; $("#about").showModal();
  };

  /* ---------- dialogs: close with the x, Escape (built in) or a click outside ---------- */
  document.querySelectorAll("dialog").forEach(function (d) {
    d.querySelectorAll(".dlg-close").forEach(function (b) { b.onclick = function () { d.close(); }; });
    d.addEventListener("click", function (ev) {
      var r = d.getBoundingClientRect();
      if (ev.target === d && (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom)) d.close();
    });
  });

  /* ---------- how to use ---------- */
  $("#howto-btn").onclick = function () { $("#howto").showModal(); };
  try {
    if (!localStorage.getItem("mim_howto_seen") && !navigator.webdriver) { $("#howto").showModal(); localStorage.setItem("mim_howto_seen", "1"); }
  } catch (e) { /* storage blocked (e.g. opened from disk): skip the first-visit prompt */ }

  /* ---------- URL state ---------- */
  function saveHash() {
    var p = ["view=" + state.view, "ind=" + state.ind];
    if (state.key) p.push("c=" + state.key);
    if (state.view === "corridors") p.push("ct=" + state.ctype);
    if (state.view === "connections") p.push("cm=" + state.cmode, "cd=" + state.cdir);
    history.replaceState(null, "", "#" + p.join("&"));
  }
  function readHash() {
    location.hash.replace(/^#/, "").split("&").forEach(function (kv) {
      var a = kv.split("="), v = decodeURIComponent(a[1] || "");
      if (a[0] === "ind" && IND[v]) state.ind = v;
      if (a[0] === "view" && /^(map|connections|corridors|table)$/.test(v)) state.view = v;
      if (a[0] === "cm" && CONN[v]) state.cmode = v;
      if (a[0] === "cd" && /^(in|out)$/.test(v)) state.cdir = v;
      if (a[0] === "c" && M.countries[v]) state.key = v;
      if (a[0] === "ct" && M.corridors[v]) state.ctype = v;
    });
  }

  readHash();
  buildLayers();
  var startKey = state.key; state.key = null;
  setView(state.view);
  if (startKey) selectCountry(startKey);
  window.MIM_APP = { state: state, cell: cell, setView: setView, selectCountry: selectCountry, choosePartner: choosePartner, renderConnections: renderConnections, IND: IND, paint: paint, setInd: function (id) { state.ind = id; paint(); renderTable(); } };
})();
