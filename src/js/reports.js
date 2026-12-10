// reports.js  (generated from the original single-file CRM; see REFACTOR-MAP.md)
import { AG } from "./state.js";
import { $, RC, esc } from "./utils.js";
import { done, hidden, rstyle } from "./leads.js";
import { dkey } from "./whatsapp.js";

export const MN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function p2(n) {
  return String(n).padStart(2, "0");
}

export function pset() {
  var v = $("pv").value,
    d = new Date();
  $("pd").type = v === "day" ? "date" : v === "month" ? "month" : "number";
  $("pd").value = v === "day" ? dkey(d) : v === "month" ? d.getFullYear() + "-" + p2(d.getMonth() + 1) : d.getFullYear();
  if (v === "year") {
    $("pd").min = 2000;
    $("pd").max = 2100;
  }
}

function evt(l, k) {
  if (k === "call") return l.created;
  if (k === "pnr") return l.pnrAt || (l.status === "PNR created" || done(l) ? l.created : 0);
  if (k === "iss") return l.issuedAt || (done(l) ? l.created : 0);
  if (k === "pay") return l.paidAt || (l.status === "Payment received" ? l.created : 0);
  return 0;
}

function subR() {
  var nl = $("nl");
  if (nl)
    nl.textContent = AG.leads.filter(function (l) {
      return !hidden(l);
    }).length;
  var e = $("sub");
  if (e)
    e.textContent =
      new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) +
      " \u00b7 " +
      AG.leads.filter(function (l) {
        return !hidden(l);
      }).length +
      " open leads";
}

export function chartR() {
  subR();
  var el = $("chbody");
  if (!el) return;
  var v = $("pv").value,
    pv = $("pd").value,
    y,
    m,
    dd,
    lo,
    hi,
    N,
    lab,
    lbl;
  if (!pv) {
    pset();
    pv = $("pd").value;
  }
  if (v === "day") {
    var p = pv.split("-");
    y = +p[0];
    m = +p[1] - 1;
    dd = +p[2];
    lo = new Date(y, m, dd).getTime();
    hi = lo + 864e5;
    N = 24;
    lbl = function (i) {
      return p2(i);
    };
    lab = new Date(lo).toLocaleDateString();
  } else if (v === "month") {
    var q = pv.split("-");
    y = +q[0];
    m = +q[1] - 1;
    lo = new Date(y, m, 1).getTime();
    hi = new Date(y, m + 1, 1).getTime();
    N = new Date(y, m + 1, 0).getDate();
    lbl = function (i) {
      return String(i + 1);
    };
    lab = MN[m] + " " + y;
  } else {
    y = +pv;
    if (!y) return;
    lo = new Date(y, 0, 1).getTime();
    hi = new Date(y + 1, 0, 1).getTime();
    N = 12;
    lbl = function (i) {
      return MN[i];
    };
    lab = String(y);
  }
  function idx(t) {
    var d = new Date(t);
    return v === "day" ? d.getHours() : v === "month" ? d.getDate() - 1 : d.getMonth();
  }
  var inr = function (t) {
    return t && t >= lo && t < hi;
  };
  var calls = new Array(N).fill(0),
    iss = new Array(N).fill(0),
    T = { call: 0, pnr: 0, iss: 0, pay: 0, voidc: 0, info: 0 };
  AG.leads.forEach(function (l) {
    var t = evt(l, "call");
    if (inr(t)) {
      calls[idx(t)]++;
      T.call++;
      if (l.status === "VOID / issue") T.voidc++;
      if (l.status === "Info") T.info++;
    }
    if (inr(evt(l, "pnr"))) T.pnr++;
    var ti = evt(l, "iss");
    if (inr(ti)) {
      iss[idx(ti)]++;
      T.iss++;
    }
    if (inr(evt(l, "pay"))) T.pay++;
  });
  var mx = Math.max.apply(null, calls.concat(iss).concat([1])),
    rate = T.call ? Math.round((T.iss * 100) / T.call) : 0;
  var fun = [
    ["Calls", T.call, "#8b93a3"],
    ["PNR created", T.pnr, "#2f6fed"],
    ["Issued", T.iss, "#2f9e5b"],
    ["Payment received", T.pay, "#1a7f4b"],
    ["VOID / issue", T.voidc, "#d64545"],
    ["Info", T.info, "#6b7385"]
  ];
  var fm = Math.max.apply(
    null,
    fun
      .map(function (x) {
        return x[1];
      })
      .concat([1])
  );
  el.innerHTML =
    '<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><b>' +
    esc(lab) +
    "</b><span><b>" +
    T.call +
    "</b> calls \u00b7 <b>" +
    T.iss +
    "</b> issued \u00b7 <b>" +
    rate +
    "%</b></span></div>" +
    '<div style="margin-top:8px">' +
    fun
      .map(function (x) {
        return (
          '<div style="display:flex;align-items:center;gap:8px;margin:3px 0;font-size:13px"><span style="width:120px;color:var(--mut)">' +
          x[0] +
          '</span><div style="flex:1;background:var(--soft);border-radius:6px;height:10px"><div style="width:' +
          Math.round((x[1] * 100) / fm) +
          "%;min-width:" +
          (x[1] ? 3 : 0) +
          "px;height:10px;border-radius:6px;background:" +
          x[2] +
          '"></div></div><b style="width:32px;text-align:right">' +
          x[1] +
          "</b></div>"
        );
      })
      .join("") +
    "</div>" +
    '<div class="cg" style="overflow-x:auto">' +
    calls
      .map(function (c, i) {
        return (
          '<div style="min-width:' +
          (N > 12 ? "18" : "28") +
          'px" title="' +
          lbl(i) +
          ": " +
          c +
          " calls, " +
          iss[i] +
          ' issued"><div class="bars"><i style="height:' +
          Math.round((c * 90) / mx) +
          'px;background:#8b93a3"></i><i style="height:' +
          Math.round((iss[i] * 90) / mx) +
          'px;background:#2f9e5b"></i></div><span>' +
          lbl(i) +
          "</span></div>"
        );
      })
      .join("") +
    "</div>" +
    '<div class="lg"><span><b style="background:#8b93a3"></b>Calls</span><span><b style="background:#2f9e5b"></b>Issued</span></div>' +
    perf(lo, hi);
}

function perf(lo, hi) {
  var P = {},
    inr = function (t) {
      return t && t >= lo && t < hi;
    };
  AG.leads.forEach(function (l) {
    var k = l.takenBy || "Not set",
      p = P[k] || (P[k] = { c: 0, pn: 0, i: 0, py: 0, v: 0 });
    if (inr(evt(l, "call"))) {
      p.c++;
      if (l.status === "VOID / issue") p.v++;
    }
    if (inr(evt(l, "pnr"))) p.pn++;
    if (inr(evt(l, "iss"))) p.i++;
    if (inr(evt(l, "pay"))) p.py++;
  });
  var rows = Object.keys(P)
    .filter(function (k) {
      var p = P[k];
      return p.c || p.pn || p.i || p.py;
    })
    .map(function (k) {
      var p = P[k];
      p.n = k;
      p.r = p.c ? Math.round((p.i * 100) / p.c) : 0;
      return p;
    })
    .sort(function (a, b) {
      return b.i - a.i || b.c - a.c;
    });
  if (!rows.length) return '<h4 style="margin:14px 0 4px">Staff performance</h4><div class="m">No calls in this period.</div>';
  return (
    '<h4 style="margin:14px 0 4px">Staff performance</h4><div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px"><tr style="color:var(--mut);text-align:right"><th style="text-align:left;padding:4px">Staff</th><th>Calls</th><th>PNR</th><th>Issued</th><th>Paid</th><th>VOID</th><th>Conv.</th></tr>' +
    rows
      .map(function (p) {
        var c =
          p.c < 3
            ? "#8b93a3"
            : RC.filter(function (x) {
                return p.r >= x[0];
              })[0][1];
        return (
          '<tr style="text-align:right;border-top:1px solid var(--bd)"><td style="text-align:left;padding:5px 4px">' +
          esc(p.n) +
          "</td><td>" +
          p.c +
          "</td><td>" +
          p.pn +
          "</td><td>" +
          p.i +
          "</td><td>" +
          p.py +
          "</td><td>" +
          p.v +
          '</td><td><span class="rt" style="' +
          rstyle(c) +
          '">' +
          p.r +
          "%</span></td></tr>"
        );
      })
      .join("") +
    '</table></div><div class="m" style="font-size:11px">Conv. = issued \u00f7 calls taken (grey = fewer than 3 calls). Same colours as client rating.</div>'
  );
}
