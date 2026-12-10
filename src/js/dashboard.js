// dashboard.js  (generated from the original single-file CRM; see REFACTOR-MAP.md)
import { AG } from "./state.js";
import { $, esc, today } from "./utils.js";
import { ckey, cstat, done, hidden, openForm, render, setSt } from "./leads.js";
import { toast } from "./components/toast.js";
import { lsg } from "./services/storage.js";
import { avc, cav, dkey, hm, waWin } from "./whatsapp.js";
import { BCLR, colOf, initials, layApplyBoard, layApplyKpi } from "./settings.js";
import { attnR, unreadN, waitingReply } from "./notifications.js";
import { setView, tlLabel } from "./navigation.js";
import { openSide } from "./components/sidebar.js";
import { pdWarn } from "./documents.js";
import { VTR, evScan, ghostOf, nfuOf } from "./ticketing.js";
import { demandOf, ixCard, svcAt } from "./ai.js";

export function isPin(l) {
  return cstat(l).ids.some(function (i) {
    var x = AG.leads.filter(function (y) {
      return y.id === i;
    })[0];
    return x && x.pinned;
  });
}

export function togglePin(id) {
  var l = AG.leads.filter(function (x) {
    return x.id === id;
  })[0];
  if (!l) return;
  var on = !isPin(l),
    ids = on ? [id] : cstat(l).ids;
  ids.forEach(function (i) {
    var x = AG.leads.filter(function (y) {
      return y.id === i;
    })[0];
    if (x) x.pinned = on;
    if (AG.coll)
      AG.coll
        .doc(i)
        .update({ pinned: on })
        .catch(function () {
          toast("Could not pin");
        });
  });
  toast(on ? "Pinned to the top" : "Unpinned");
  render();
}

export function actSort(rows) {
  var m = {};
  AG.notesAll.forEach(function (n) {
    var k = n.leadId;
    if ((n.at || 0) > (m[k] || 0)) m[k] = n.at;
  });
  rows.forEach(function (l) {
    var t = Math.max(l.upd || 0, l.created || 0);
    cstat(l).ids.forEach(function (i) {
      if ((m[i] || 0) > t) t = m[i];
    });
    l._a = t;
  });
  rows.forEach(function (l) {
    l._p = isPin(l) ? 1 : 0;
  });
  rows.sort(function (a, b) {
    return b._p - a._p || b._a - a._a;
  });
}

export function seenMap() {
  try {
    return JSON.parse(lsg("ag_seen") || "{}");
  } catch (e) {
    return {};
  }
}

export function markSeen(l) {
  var m = seenMap();
  m[ckey(l)] = Date.now();
  try {
    localStorage.setItem("ag_seen", JSON.stringify(m));
  } catch (e) {}
}

function unread(l) {
  return unreadN(l) > 0;
}

function unread_old(l) {
  var ids = cstat(l).ids,
    t = 0;
  AG.notesAll.forEach(function (n) {
    if (ids.indexOf(n.leadId) > -1 && String(n.text || "").indexOf("WhatsApp \u2199") === 0 && (n.at || 0) > t) t = n.at;
  });
  var sn = seenMap()[ckey(l)];
  if (sn === undefined) {
    sn = +lsg("ag_init");
    if (!sn) {
      sn = Date.now();
      try {
        localStorage.setItem("ag_init", String(sn));
      } catch (e) {}
    }
  }
  return t > sn;
}

export function lastMsg(l) {
  var ids = cstat(l).ids,
    best = null;
  AG.notesAll.forEach(function (n) {
    if (ids.indexOf(n.leadId) > -1 && (!best || (n.at || 0) > (best.at || 0))) best = n;
  });
  return best;
}

function shortT(t) {
  if (!t) return "";
  var d = new Date(t);
  return dkey(t) === dkey(Date.now()) ? hm(t) : d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

export function thrReset() {
  AG.THR = null;
  AG.SIG = {};
  AG.LGC = {};
}

export function thrOf(l) {
  if (!AG.THR) {
    AG.THR = {};
    AG.notesAll.forEach(function (n) {
      var t = String(n.text || ""),
        d = t.indexOf("WhatsApp \u2199") === 0 ? 1 : t.indexOf("WhatsApp \u2197") === 0 ? 2 : 0;
      if (!d) return;
      (AG.THR[n.leadId] = AG.THR[n.leadId] || []).push({ at: n.at || 0, d: d, t: t.replace(/^WhatsApp [\u2199\u2197]\s*/, "") });
    });
    for (var k in AG.THR)
      AG.THR[k].sort(function (a, b) {
        return a.at - b.at;
      });
  }
  var ids = cstat(l).ids,
    a = [];
  ids.forEach(function (i) {
    if (AG.THR[i]) a = a.concat(AG.THR[i]);
  });
  if (ids.length > 1)
    a.sort(function (x, y) {
      return x.at - y.at;
    });
  return a;
}

const BUY =
  /(ok\s*(sir|ji)?\s*(kar|book|karo|kr)|book\s*(kar|karo|kr|it|now)|kar\s*do|karo\s*ji|\bconfirm(ed)?\b|\biban\b|account\s*(no|number|details|bhej)|bank\s*details|(passport|documents?)\s*(bhej|send|attach)|issue\s*(the\s*)?ticket|ticket\s*(issue|bana|kar)|pay(ment)?\s*(kar|done|ho\s*gaya)|let'?s\s*book|go\s*ahead|\bproceed\b|i\s*will\s*book)/i;

const TRV = /(ticket|flight|fly|travel|trip|journey|depart|jana|jaana|jaanda|chahid|book|visa|going|leave|leaving)/i;

const MONS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

function urgOf(tx, at, now) {
  if (!TRV.test(tx)) return null;
  var d0 = new Date(at);
  d0.setHours(12, 0, 0, 0);
  var b = d0.getTime(),
    s2 = tx.toLowerCase(),
    T = [],
    m;
  if (/\b(today|tonight|aaj|aj)\b/.test(s2)) T.push([b, "today"]);
  if (/\b(tomorrow|tmrw|kal)\b/.test(s2)) T.push([b + 864e5, "tomorrow"]);
  if (/\b(day after tomorrow|parso|parson)\b/.test(s2)) T.push([b + 2 * 864e5, "day after tomorrow"]);
  var re = /\b(\d{1,2})(?:st|nd|rd|th)?\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*/g,
    y = new Date(now).getFullYear();
  while ((m = re.exec(s2))) {
    var d = new Date(y, MONS[m[2]], +m[1], 12);
    if (d.getTime() < now - 90 * 864e5) d = new Date(y + 1, MONS[m[2]], +m[1], 12);
    T.push([d.getTime(), m[0]]);
  }
  var re2 = /\b(\d{1,2})\/(\d{1,2})\b/g;
  while ((m = re2.exec(s2))) {
    if (+m[2] >= 1 && +m[2] <= 12 && +m[1] >= 1 && +m[1] <= 31) {
      var d2 = new Date(y, +m[2] - 1, +m[1], 12);
      if (d2.getTime() < now - 90 * 864e5) d2 = new Date(y + 1, +m[2] - 1, +m[1], 12);
      T.push([d2.getTime(), m[0]]);
    }
  }
  for (var i = 0; i < T.length; i++) {
    var df = T[i][0] - now;
    if (df >= -12 * 36e5 && df <= 60 * 36e5) return T[i][1];
  }
  return null;
}

export function sigOf(l) {
  if (AG.SIG[l.id]) return AG.SIG[l.id];
  var r = { hot: null, pax: 0, urg: null };
  AG.SIG[l.id] = r;
  if (hidden(l) || done(l)) return r;
  var a = thrOf(l),
    now = Date.now(),
    D = 864e5;
  if (!a.length) return r;
  a.forEach(function (m) {
    if (m.d !== 1) return;
    var x =
      m.t.match(/(\d{1,2})\s*(pax|passengers?|persons?|people|adults?|members?|log|bande|tickets?)\b/i) ||
      m.t.match(/family\s*of\s*(\d{1,2})/i);
    if (x && +x[1] > r.pax && +x[1] <= 20) r.pax = +x[1];
    if (!r.urg && now - m.at < 3 * D) {
      var u = urgOf(m.t, m.at, now);
      if (u) r.urg = u;
    }
  });
  var ins = a
    .filter(function (m) {
      return m.d === 1 && now - m.at < D;
    })
    .slice(-6);
  for (var i = ins.length - 1; i >= 0; i--) {
    if (BUY.test(ins[i].t)) {
      r.hot = { k: "close", why: "Buying signal: client wrote \u201c" + ins[i].t.replace(/\s+/g, " ").slice(0, 50) + "\u201d" };
      return r;
    }
  }
  for (var k = a.length - 1; k > 0; k--) {
    if (now - a[k].at > 6 * 36e5) break;
    if (a[k].d === 1 && a[k - 1].d === 2 && a[k].at - a[k - 1].at < 5 * 6e4) {
      r.hot = { k: "hot", why: "Replied within " + Math.max(1, Math.round((a[k].at - a[k - 1].at) / 6e4)) + " min of our message" };
      return r;
    }
  }
  var n = a.length;
  if (
    n >= 3 &&
    a[n - 1].d === 1 &&
    a[n - 2].d === 1 &&
    a[n - 3].d === 1 &&
    a[n - 1].at - a[n - 3].at < 10 * 6e4 &&
    now - a[n - 1].at < 6 * 36e5
  )
    r.hot = { k: "hot", why: "3 messages in a row within " + Math.max(1, Math.round((a[n - 1].at - a[n - 3].at) / 6e4)) + " min" };
  return r;
}

function ttlF(ms) {
  var m = Math.floor(ms / 6e4);
  if (m < 60) return m + "m";
  var h = Math.floor(m / 60);
  return h < 24 ? h + "h " + (m % 60) + "m" : Math.floor(h / 24) + "d " + (h % 24) + "h";
}

export function fmtW(ms) {
  var m = Math.max(1, Math.floor(ms / 60000));
  if (m < 60) return m + "m";
  var h = Math.floor(m / 60);
  return h < 24 ? h + "h" : Math.floor(h / 24) + "d";
}

export function waitOf(l, lm) {
  if (
    !lm ||
    String(lm.text || "").indexOf("WhatsApp \u2199") !== 0 ||
    done(l) ||
    hidden(l) ||
    / reacted to a message$|^WhatsApp \u2199 reaction removed$/.test(String(lm.text || ""))
  )
    return null;
  var ms = Date.now() - (lm.at || 0),
    act = l.status === "Ready to Issue" || l.status === "Payment to confirm";
  return { ms: ms, t: fmtW(ms), act: act, lv: ms > 36e5 || act ? "red" : ms > 18e5 ? "amb" : "" };
}

function winLeft(l) {
  var ids = cstat(l).ids,
    t = 0;
  AG.notesAll.forEach(function (n) {
    if (ids.indexOf(n.leadId) > -1 && String(n.text || "").indexOf("WhatsApp \u2199") === 0 && (n.at || 0) > t) t = n.at;
  });
  return t ? t + 864e5 - Date.now() : 0;
}

export function isRed(l) {
  var w = waitOf(l, lastMsg(l));
  return !!(w && w.lv === "red");
}

function bcard(l, canon) {
  var s = cstat(l),
    t = today(),
    lm = lastMsg(l),
    pv = "",
    tm = l.upd || l.created,
    pl = [],
    ic = "";
  if (lm) {
    var tx = String(lm.text || "");
    if (tx.indexOf("WhatsApp \u2199") === 0) {
      tx = tx.replace(/^WhatsApp \u2199\s*/, "");
    } else if (tx.indexOf("WhatsApp \u2197") === 0) {
      ic = "You: ";
      tx = tx.replace(/^WhatsApp \u2197\s*/, "");
    }
    tx = tx.replace(/\s*https:\/\/www\.google\.com\/maps\?q=[-\d.,]+/, "").replace(/\s*\n\s*/g, " ");
    pv = ic + (tx || (lm.img ? "Photo" : ""));
    if (lm.mt === "audio" && VTR[lm.id]) pv = ic + "\ud83c\udfa4 " + (VTR[lm.id].g || VTR[lm.id].t);
    tm = lm.at || tm;
  }
  var P = function (pr, txt, cls, tt) {
    pl.push([txt, cls, tt, pr]);
  };
  if (l.review) {
    var rw = String(l.reviewWhy || ""),
      pw = rw.indexOf("Payment Verification Needed") === 0,
      am = rw.match(/(\d[\d.,]*)\s*(EUR|USD|GBP|INR|CHF)/i),
      rf = /\bref\s*[A-Za-z0-9-]{4,}/i.test(rw);
    if (pw)
      am && rf
        ? P(
            3,
            "Verify " + (CSYM[am[2].toUpperCase()] || "") + am[1].replace(/[.,]00$/, ""),
            "amb",
            "AI read the payment proof (" + rw.replace(/^Payment Verification Needed:?\s*/, "") + "). Check the bank, then confirm."
          )
        : P(3, "Check amount/ref", "amb", "AI could not read the amount or reference clearly. Open the proof and check it yourself. " + rw);
    else P(3, "Review", "amb", rw || "Needs review");
  }
  if (l.status === "Payment received") P(11, "\u2713 Verified", "grn", "Payment confirmed by staff");
  var pds = AG.docs.filter(function (d) {
      return d.leadId === l.id;
    }),
    pex = pds.some(function (d) {
      return pdWarn(d) === "expired";
    }),
    psn = pds.some(function (d) {
      return pdWarn(d);
    });
  if (pex) P(2, "\u26a0 Passport expired", "red", "A passport has already expired. The passenger cannot travel with it.");
  else if (psn)
    P(
      2,
      "\u26a0 Passport <6M",
      "red",
      "A passport is valid for less than 6 months. Many countries refuse entry - check the rules for the destination."
    );
  else if (pds.length)
    P(
      8,
      "Passport Ready",
      "grn",
      pds.length + " passport" + (pds.length > 1 ? "s" : "") + " read by AI - validity OK. Compare with the original once."
    );
  else if (l.status === "Document Received")
    P(8, "Check passport", "amb", "Document received but no passport data was read. Open it and check.");
  if (l.callLead || l.waTag) {
    var _hw = waWin(l).has;
    if (l.waTag === "none" && !_hw)
      P(
        3.5,
        "\ud83d\udcf5 No WhatsApp (Call Only)",
        "red",
        "This number is not on WhatsApp (the automatic message could not be delivered). Phone the client, do not message."
      );
    else if (l.callLead && !_hw)
      P(3.6, "\ud83d\udcde New Call Lead", "amb", "Created from a phone call (Zadarma). The client has not written on WhatsApp yet.");
    if (l.waTag === "active" && l.callLead)
      P(9.8, "WhatsApp Active", "grn", "The automatic WhatsApp message was delivered. The client can reply here.");
  }
  var sg = sigOf(l);
  if (sg.hot) P(4, sg.hot.k === "close" ? "\ud83d\udd25 Ready to Close" : "\ud83d\udd25 Hot", "hot", sg.hot.why);
  if (sg.urg)
    P(5, "\u2708 Urgent travel", "urg", "Travel looks urgent: client mentioned \u201c" + sg.urg + "\u201d (within about 48 hours).");
  var pax = Math.max(pds.length, sg.pax);
  if (pax >= 3) P(7, "\ud83d\udc65 " + pax + " Pax", "vip", pax + " passengers - group / family booking");
  var prior = s.issued - (done(l) ? 1 : 0);
  if (prior >= 1) P(10, "\u2b50 Repeat", "rep", "Repeat client: " + prior + " ticket" + (prior > 1 ? "s" : "") + " issued before");
  if (l.tlimit && !done(l)) {
    var tms = new Date(l.tlimit) - Date.now();
    if (tms <= 0) P(1, "PNR expired", "red", "PNR time limit passed");
    else {
      var tlv = tms < 90 * 6e4 ? "red" : tms < 4 * 36e5 ? "amb" : "";
      if (tlv || l.status === "PNR created" || l.status === "PNR Hold")
        P(
          tlv === "red" ? 1 : tlv === "amb" ? 5.5 : 9,
          "TTL " + ttlF(tms),
          tlv,
          "PNR time limit: " + ttlF(tms) + " left (" + l.tlimit.slice(5, 16).replace("T", " ") + ")"
        );
    }
  }
  if (l.status === "Follow-up")
    P(
      9.5,
      "Follow-up" + (l.fuN > 1 ? " #" + l.fuN : "") + (l.sug ? " \u00b7 draft" : ""),
      "amb",
      "No reply for 24 hours" + (l.sug ? " - a draft is ready" : "")
    );
  if (l.fdate && l.fdate <= t && !done(l)) P(6, "Due", "red", "Follow-up due");
  if (AG.REGBY[l.id] === "Void Pending")
    P(
      0.5,
      "\u23f3 Void pending",
      "red",
      "This ticket must be voided in GDS before 00:00. Open the chat and press Confirm Voided when done."
    );
  if (AG.REGPAY[l.id] === "Cash Paid")
    P(6.6, "\ud83d\udcb5 Cash paid", "grn", "Cash received for today\u2019s ticket (Daily Ticket Register)");
  else if (AG.REGPAY[l.id] === "Payment Pending")
    P(6.6, "\u231b Pay pending", "amb", "Ticket issued today \u2013 payment not marked yet (Daily Ticket Register)");
  var gh = l.status === "Follow-up" ? null : ghostOf(l);
  if (gh)
    P(6.2, "⏰ " + gh.lv + "h silent", "amb", "No reply from the client for " + gh.t + ". Open the chat and send the smart follow-up.");
  pl.sort(function (a, b) {
    return a[3] - b[3];
  });
  var tags = pl
    .slice(0, 3)
    .map(function (x) {
      return '<span class="btag ' + x[1] + '" title="' + esc(x[2] || "") + '">' + esc(x[0]) + "</span>";
    })
    .join("");
  var ex = pl
    .slice(3)
    .map(function (x) {
      return x[0];
    })
    .join(", ");
  var ico =
    (ex ? '<span class="bic" title="' + esc(ex) + '">+' + (pl.length - 3) + "</span>" : "") +
    (!l.review && l.autoStage && Date.now() - (l.autoStage.at || 0) < 864e5
      ? '<span class="bic" title="' +
        esc("Auto-sorted: " + (l.autoStage.from || "") + " \u2192 " + (l.autoStage.to || "") + " (" + (l.autoStage.why || "") + ")") +
        '">\u26a1</span>'
      : "") +
    (s.calls > 1 ? '<span class="bic" title="' + s.calls + ' calls from this client">\u260e ' + s.calls + "</span>" : "");
  var wi = waitOf(l, lm),
    wl = winLeft(l),
    wc = "";
  if (wi)
    wc =
      '<span class="wtc ' +
      wi.lv +
      '" title="' +
      esc("Waiting for our reply for " + wi.t + (wi.act ? " - this stage needs action" : "")) +
      '">\u23f1 ' +
      wi.t +
      "</span>";
  if (wl > 0 && wl < 3 * 36e5 && !done(l) && !hidden(l))
    wc +=
      '<span class="wnc" title="' +
      esc("WhatsApp reply window closes in " + fmtW(wl) + ". After that you can only reply from the WhatsApp app.") +
      '">\u23f3 ' +
      fmtW(wl) +
      "</span>";
  var unn = l.id === AG.spId ? 0 : unreadN(l),
    un = unn > 0;
  return (
    '<div class="bc' +
    (l.id === AG.spId ? " sel" : "") +
    (un ? " unr" : "") +
    (wi && wi.lv ? " w-" + wi.lv : "") +
    '" draggable="true" data-bid="' +
    esc(l.id) +
    '" style="border-left-color:' +
    s.color +
    '"><div class="bt">' +
    cav(l.name) +
    '<div class="bn">' +
    esc(l.name) +
    '<div class="bm">' +
    esc([l.phone, l.pnr ? "PNR " + l.pnr : ""].filter(Boolean).join(" \u00b7 ")) +
    "</div></div><time>" +
    esc(shortT(tm)) +
    (un ? '<i class="udot" title="' + unn + " unread message" + (unn === 1 ? "" : "s") + '">' + (unn > 99 ? "99+" : unn) + "</i>" : "") +
    '<b class="pinb' +
    (isPin(l) ? " on" : "") +
    '" data-pin="' +
    esc(l.id) +
    '" title="' +
    (isPin(l) ? "Unpin" : "Pin to top") +
    '">\ud83d\udccc</b></time></div>' +
    ixCard(l) +
    '<div class="bp' +
    (pv ? "" : " none") +
    '">' +
    (pv ? esc(pv) : "No messages yet") +
    '</div><div class="bf"><span>' +
    (canon === "" || l.status !== canon
      ? '<span class="bst" style="--sc:' +
        (BCLR[colOf(l.status)] || s.color) +
        '" title="Stage: ' +
        esc(l.status) +
        '"><i style="background:' +
        (BCLR[colOf(l.status)] || s.color) +
        '"></i>' +
        esc(l.status) +
        "</span>"
      : "") +
    tags +
    '</span><span class="bio">' +
    wc +
    ico +
    (l.assignee
      ? '<span class="av" title="' +
        esc(l.assignee) +
        '" style="background:' +
        avc(l.assignee) +
        '">' +
        esc(initials(l.assignee)) +
        "</span>"
      : "") +
    "</span></div></div>"
  );
}

const CSYM = { EUR: "\u20ac", USD: "$", GBP: "\u00a3", INR: "\u20b9", CHF: "CHF " };

function kpiHit(f, l) {
  var n = new Date(),
    c = l.created || 0,
    inM = c && new Date(c).getFullYear() + "-" + new Date(c).getMonth() === n.getFullYear() + "-" + n.getMonth();
  if (f === "calls") return !!c && dkey(c) === dkey(n.getTime());
  if (f === "tix") return !!inM && done(l);
  if (f === "month") return !!inM;
  if (f === "un") return waitingReply(l);
  if (f === "red") return isRed(l);
  if (f === "hot") return !!sigOf(l).hot;
  if (f === "fu") return nfuOf(l);
  if (f === "sv" || f === "vi" || f === "tp") return svcAt(l, f) > 0;
  if (f === "dc" || f === "cx" || f === "rf") {
    var _d = demandOf(l);
    return !!_d && _d.k === { dc: "date", cx: "cancel", rf: "refund" }[f];
  }
  return true;
}

function kpiR() {
  var n = new Date(),
    mk = n.getFullYear() + "-" + n.getMonth(),
    td = dkey(n.getTime()),
    open = 0,
    seen = {},
    calls = 0,
    iss = 0,
    mt = 0;
  AG.leads.forEach(function (l) {
    if (!hidden(l)) {
      var k = ckey(l);
      if (!seen[k]) {
        seen[k] = 1;
        open++;
      }
    }
    var c = l.created || 0;
    if (c && dkey(c) === td) calls++;
    if (c && new Date(c).getFullYear() + "-" + new Date(c).getMonth() === mk) {
      mt++;
      if (done(l)) iss++;
    }
  });
  var rate = mt ? Math.round((iss * 100) / mt) : 0,
    K = [
      ["Open clients", open, "#2563eb", "#dbeafe", "●"],
      ["Calls today", calls, "#7c3aed", "#ede9fe", "☎"],
      ["Tickets this month", iss, "#059669", "#d1fae5", "✓"],
      ["Conversion this month", rate + "%", "#ea580c", "#ffedd5", "%"]
    ];
  var KF = { "Open clients": "", "Calls today": "calls", "Tickets this month": "tix", "Conversion this month": "month" };
  $("kpis").innerHTML = K.map(function (k) {
    return (
      '<div class="kp' +
      (KF[k[0]] === AG.bF ? " on" : "") +
      '" role="button" tabindex="0" data-kid="' +
      esc(k[0]) +
      '" data-kf="' +
      KF[k[0]] +
      '"><i style="background:' +
      k[3] +
      ";color:" +
      k[2] +
      '">' +
      k[4] +
      "</i><div><small>" +
      k[0] +
      "</small><b>" +
      esc(k[1]) +
      "</b></div></div>"
    );
  }).join("");
  layApplyKpi();
}

function qWa(l) {
  return waWin(l).has;
}

function qCalls(l) {
  if (l.waTag === "none" && !waWin(l).has) return true;
  if (l.callLead && !waWin(l).has) return true;
  var ids = cstat(l).ids,
    lim = Date.now() - 7 * 864e5,
    miss = 0;
  Object.keys(AG.ZDC).forEach(function (k) {
    var c = AG.ZDC[k];
    if (c.direction === "inbound" && c.status === "missed" && c.lead_id && ids.indexOf(c.lead_id) > -1) {
      var at = Date.parse(c.ended_at || c.started_at) || 0;
      if (at > lim && at > miss) miss = at;
    }
  });
  if (!miss) return false;
  return !AG.notesAll.some(function (n) {
    return (
      (ids.indexOf(n.leadId) > -1 && String(n.text || "").indexOf("WhatsApp \u2199") === 0 && (n.at || 0) > miss) ||
      (ids.indexOf(n.leadId) > -1 && String(n.text || "").indexOf("WhatsApp \u2197") === 0 && (n.at || 0) > miss)
    );
  });
}

export function boardR() {
  if (!$("v-board") || $("v-board").hidden) return;
  thrReset();
  kpiR();
  var q = $("q").value.toLowerCase(),
    qd = q.replace(/\D/g, "");
  var bq = $("bq");
  if (bq && bq.value !== $("q").value && document.activeElement !== bq) bq.value = $("q").value;
  var st = $("bst");
  if (st) {
    var m = {};
    AG.leads.forEach(function (l) {
      if (!hidden(l) && l.assigneeId && l.assignee) m[l.assigneeId] = l.assignee;
    });
    var ids = Object.keys(m).sort(function (x, y) {
      return m[x] < m[y] ? -1 : 1;
    });
    var pc = {},
      sn = {};
    AG.leads.forEach(function (l) {
      if (hidden(l) || done(l) || !l.assigneeId) return;
      var k = ckey(l);
      if (sn[k]) return;
      sn[k] = 1;
      var c = pc[l.assigneeId] || (pc[l.assigneeId] = { r: 0, h: 0 });
      if (isRed(l)) c.r++;
      if (sigOf(l).hot) c.h++;
    });
    var pt = function (i) {
      var c = pc[i];
      return c && (c.r || c.h) ? " · 🔴" + c.r + " 🔥" + c.h : "";
    };
    if (AG.bStaff && !m[AG.bStaff]) AG.bStaff = "";
    var sig =
      ids
        .map(function (i) {
          return i + pt(i);
        })
        .join("|") +
      "#" +
      AG.bStaff;
    if (st.dataset.sig !== sig) {
      st.dataset.sig = sig;
      st.innerHTML =
        '<option value="">All staff</option>' +
        ids
          .map(function (i) {
            return '<option value="' + esc(i) + '">' + esc(m[i] + pt(i)) + "</option>";
          })
          .join("");
      st.value = AG.bStaff;
    }
    st.classList.toggle("on", !!AG.bStaff);
    var tg = AG.bStaff || AG.me,
      tc = pc[tg] || { r: 0, h: 0 },
      sc = $("stc");
    if (sc) {
      sc.hidden = !tg;
      sc.className = "stc" + (tc.r ? " r" : tc.h ? " h" : "");
      sc.innerHTML = "<i>🔴</i>" + tc.r + "<i>🔥</i>" + tc.h;
      sc.title =
        (AG.bStaff && AG.bStaff !== AG.me ? (m[AG.bStaff] || "This staff member") + " has " : "You have ") +
        tc.r +
        " pending red alert" +
        (tc.r === 1 ? "" : "s") +
        " and " +
        tc.h +
        " hot lead" +
        (tc.h === 1 ? "" : "s");
    }
  }
  var base = AG.leads.filter(function (l) {
    if (hidden(l)) return false;
    if (AG.onlyMine && l.assigneeId !== AG.me) return false;
    if (AG.bStaff && l.assigneeId !== AG.bStaff) return false;
    if (!q) return true;
    if ([l.name, l.phone, l.pnr, l.assignee, l.note].join(" ").toLowerCase().indexOf(q) > -1) return true;
    if (
      qd.length >= 4 &&
      String(l.phone || "")
        .replace(/\D/g, "")
        .indexOf(qd) > -1
    )
      return true;
    var lm = lastMsg(l);
    return !!(
      lm &&
      String(lm.text || "")
        .toLowerCase()
        .indexOf(q) > -1
    );
  });
  actSort(base);
  var seen = {};
  base = base.filter(function (l) {
    var k = ckey(l);
    if (seen[k]) return false;
    seen[k] = 1;
    return true;
  });
  attnR(base);
  var rows0 = AG.bF
    ? base.filter(function (l) {
        return kpiHit(AG.bF, l);
      })
    : base;
  var qn = { "": rows0.length, wa: 0, calls: 0 };
  rows0.forEach(function (l) {
    if (qWa(l)) qn.wa++;
    if (qCalls(l)) qn.calls++;
  });
  var rows = AG.bQ === "wa" ? rows0.filter(qWa) : AG.bQ === "calls" ? rows0.filter(qCalls) : rows0;
  var qe = $("qpills");
  if (qe)
    qe.innerHTML = [
      ["", "All"],
      ["wa", "\ud83d\udcac WhatsApp Chats"],
      ["calls", "\ud83d\udcde New / Missed Calls"]
    ]
      .map(function (x) {
        return (
          '<button type="button" class="qp' +
          (AG.bQ === x[0] ? " on" : "") +
          (x[0] === "calls" && qn.calls ? " hot" : "") +
          '" data-qp="' +
          x[0] +
          '">' +
          esc(x[1]) +
          " <em>" +
          qn[x[0]] +
          "</em></button>"
        );
      })
      .join("");
  var sets = AG.BCOL.map(function (c, ci) {
    return ci === 0
      ? rows.filter(function (l) {
          var k = colOf(l.status);
          return k === "" || k === c[1];
        })
      : rows.filter(function (l) {
          return c[2].indexOf(l.status) > -1;
        });
  });
  var un = function (a) {
    var seen = {},
      n = 0;
    a.forEach(function (l) {
      var k = ckey(l);
      if (!seen[k] && waitingReply(l)) {
        seen[k] = 1;
        n++;
      }
    });
    return Math.min(n, a.length);
  };
  if (
    AG.bTab &&
    !AG.BCOL.some(function (c) {
      return c[1] === AG.bTab;
    })
  )
    AG.bTab = "";
  var te = $("stabs"),
    sl = te.scrollLeft,
    tb = function (k, lab, col, n, u) {
      var wt = u + (u === 1 ? " person" : " persons") + " waiting for reply in " + (k === "" ? "All messages" : lab);
      return (
        '<button class="stab' +
        (AG.bTab === k ? " on" : "") +
        '" role="tab" aria-selected="' +
        (AG.bTab === k) +
        '" data-tab="' +
        esc(k) +
        '" style="--cc:' +
        col +
        '"><i class="sd"></i><span class="sl">' +
        esc(lab) +
        '</span><em class="sc" title="' +
        n +
        " total client" +
        (n === 1 ? "" : "s") +
        " in " +
        (k === "" ? "All messages" : esc(lab)) +
        '">' +
        n +
        "</em>" +
        (u > 0 ? '<b class="su" title="' + esc(wt) + '">' + (u > 99 ? "99+" : u) + "</b>" : "") +
        "</button>"
      );
    };
  te.innerHTML =
    tb("", "All messages", "#128c7e", rows.length, un(rows)) +
    AG.BCOL.map(function (c, ci) {
      return tb(c[1], c[0], BCLR[c[1]] || "#64748b", sets[ci].length, un(sets[ci]));
    }).join("");
  te.scrollLeft = sl;
  var ai = -1;
  AG.BCOL.forEach(function (c, ci) {
    if (c[1] === AG.bTab) ai = ci;
  });
  var list = ai < 0 ? rows : sets[ai];
  var _m0 = document.querySelector("#board .mdl"),
    _s0 = _m0 ? _m0.scrollTop : 0;
  $("board").innerHTML =
    '<div class="mdw"><div class="mdh"><b>' +
    esc(ai < 0 ? "All messages" : AG.BCOL[ai][0]) +
    "</b><span>" +
    list.length +
    '</span><button type="button" class="mdt" data-lw="1" title="Make the list narrower / wider (or drag the edge)">\u21d4</button></div><div class="mdl" data-col="' +
    (ai < 0 ? "" : esc(AG.bTab)) +
    '">' +
    (list.length
      ? list
          .map(function (l) {
            return bcard(l, ai < 0 ? "" : AG.BCOL[ai][1]);
          })
          .join("")
      : '<div class="m bempty">No clients here</div>') +
    '</div><div class="mdrs" title="Drag to resize \u00b7 double-click to reset"></div></div><div class="mdph"><div><span class="mdi">\ud83d\udcac</span><b>Select a client</b><span>Click a client on the left to read the chat and reply on WhatsApp.</span></div></div>';
  var _m1 = document.querySelector("#board .mdl");
  if (_m1 && _s0) _m1.scrollTop = _s0;
  layApplyBoard();
  var fl = {
    calls: "calls today",
    tix: "tickets this month",
    month: "this month",
    un: "waiting for your reply",
    fu: "needs follow-up",
    red: "red alerts",
    hot: "hot leads",
    dc: "Date Change",
    cx: "Cancellation",
    rf: "Refund",
    sv: "Air Suvidha / e-Arrival",
    vi: "Visa / e-Visa",
    tp: "Tour Package"
  }[AG.bF];
  try {
    evScan();
  } catch (e) {}
  $("bsub").textContent = rows.length + " client" + (rows.length === 1 ? "" : "s") + (fl ? " \u00b7 filter: " + fl : "");
  wsFit();
}

function wsFit() {
  var b = $("board");
  if (!b || !$("v-board") || $("v-board").hidden) return;
  var r = b.getBoundingClientRect(),
    st = document.documentElement.style,
    vw = window.innerWidth;
  var lw = Math.max(300, Math.min(AG.LW, Math.max(300, vw - 560)));
  st.setProperty("--lw", lw + "px");
  st.setProperty("--wst", Math.max(0, Math.round(r.top)) + "px");
  st.setProperty("--wsl", Math.round(r.left + lw + 12) + "px");
}

function wsLater() {
  if (AG.wsT) return;
  AG.wsT = requestAnimationFrame(function () {
    AG.wsT = 0;
    wsFit();
  });
}

function kpiApply() {
  var k = $("kpis");
  if (k) k.classList.toggle("hid", AG.kpiHid);
  var b = $("kpt");
  if (b)
    b.innerHTML = AG.kpiHid
      ? '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M1 8s2.5-4.5 7-4.5S15 8 15 8s-2.5 4.5-7 4.5S1 8 1 8z"/><circle cx="8" cy="8" r="2"/></svg> Show stats'
      : '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 2l12 12M6.6 3.7A7 7 0 0 1 8 3.5c4.5 0 7 4.5 7 4.5a12 12 0 0 1-2.2 2.7M3.7 5.4C2.2 6.6 1 8 1 8s2.5 4.5 7 4.5c1 0 1.9-.2 2.7-.6"/></svg> Hide stats';
  wsFit();
  setTimeout(wsFit, 230);
}

export function moveTo(id, st) {
  var l = AG.leads.filter(function (x) {
    return x.id === id;
  })[0];
  if (!l || colOf(l.status) === st) return;
  if (st === "PNR created" && (!l.pnr || !l.tlimit)) {
    openForm(l);
    $("fst").value = "PNR created";
    tlLabel();
    toast("Add the PNR and its time limit, then save.");
    return;
  }
  if (setSt(id, st) === false) return;
  toast(
    "Moved to " +
      (AG.BCOL.filter(function (c) {
        return c[1] === st;
      })[0] || [st])[0]
  );
}

export function init() {
  AG.THR = null;
  AG.SIG = {};
  AG.bF = "";
  AG.bStaff = "";
  AG.bTab = "";
  AG.bQ = "";
  try {
    AG.bTab = lsg("ag_tab") || "";
  } catch (e) {}
  document.addEventListener("click", function (e) {
    var q = e.target.closest && e.target.closest("[data-qp]");
    if (!q) return;
    AG.bQ = q.dataset.qp || "";
    boardR();
  });
  AG.LW = 420;
  try {
    AG.LW = Math.max(300, Math.min(640, +lsg("ag_lw") || 420));
  } catch (e) {}
  AG.kpiHid = true;
  try {
    AG._kh = lsg("ag_kpih");
    if (AG._kh === "0" || AG._kh === "1") AG.kpiHid = AG._kh === "1";
  } catch (e) {}
  AG.wsT = 0;
  window.addEventListener("resize", wsLater);
  window.addEventListener("scroll", wsLater, { passive: true });
  $("kpt").onclick = function () {
    AG.kpiHid = !AG.kpiHid;
    try {
      localStorage.setItem("ag_kpih", AG.kpiHid ? "1" : "0");
    } catch (e) {}
    kpiApply();
  };
  kpiApply();
  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-lw]");
    if (!t) return;
    var o = [340, 420, 540],
      i = 0;
    o.forEach(function (v, k) {
      if (Math.abs(v - AG.LW) < 30) i = k;
    });
    AG.LW = o[(i + 1) % 3];
    try {
      localStorage.setItem("ag_lw", String(AG.LW));
    } catch (x) {}
    wsFit();
  });
  document.addEventListener("pointerdown", function (e) {
    var h = e.target.closest && e.target.closest(".mdrs");
    if (!h) return;
    e.preventDefault();
    var w = h.parentNode.getBoundingClientRect(),
      x0 = e.clientX,
      l0 = w.width,
      mv = function (ev) {
        AG.LW = Math.max(300, Math.min(640, Math.round(l0 + ev.clientX - x0)));
        wsFit();
      },
      up = function () {
        document.removeEventListener("pointermove", mv);
        document.removeEventListener("pointerup", up);
        document.body.classList.remove("rsz");
        try {
          localStorage.setItem("ag_lw", String(AG.LW));
        } catch (x) {}
      };
    document.body.classList.add("rsz");
    document.addEventListener("pointermove", mv);
    document.addEventListener("pointerup", up);
  });
  document.addEventListener("dblclick", function (e) {
    if (e.target.closest && e.target.closest(".mdrs")) {
      AG.LW = 420;
      try {
        localStorage.setItem("ag_lw", "420");
      } catch (x) {}
      wsFit();
    }
  });
  setInterval(function () {
    if (document.body.classList.contains("authed") && !document.hidden && AG.view === "board") boardR();
  }, 60000);
  AG.dragId = null;
  $("board").ondragstart = function (e) {
    var c = e.target.closest("[data-bid]");
    if (!c) return;
    AG.dragId = c.dataset.bid;
    c.classList.add("drag");
    try {
      e.dataTransfer.setData("text/plain", AG.dragId);
      e.dataTransfer.effectAllowed = "move";
    } catch (x) {}
  };
  $("board").ondragend = function () {
    AG.dragId = null;
    document.querySelectorAll(".bc.drag,.bcol.over").forEach(function (x) {
      x.classList.remove("drag", "over");
    });
  };
  $("board").ondragover = function (e) {
    var c = e.target.closest("[data-col]");
    if (c && AG.dragId) {
      e.preventDefault();
      document.querySelectorAll(".bcol.over").forEach(function (x) {
        if (x !== c) x.classList.remove("over");
      });
      c.classList.add("over");
    }
  };
  $("board").ondrop = function (e) {
    var c = e.target.closest("[data-col]");
    if (!c || !AG.dragId) return;
    e.preventDefault();
    var id = AG.dragId;
    AG.dragId = null;
    document.querySelectorAll(".bcol.over").forEach(function (x) {
      x.classList.remove("over");
    });
    moveTo(id, c.dataset.col === "__inbox" ? "New query" : c.dataset.col);
  };
  $("board").onclick = function (e) {
    if (AG.layEdit) return;
    var pn = e.target.closest("[data-pin]");
    if (pn) {
      togglePin(pn.dataset.pin);
      return;
    }
    var cd = e.target.closest("[data-bid]");
    if (cd) openSide(cd.dataset.bid);
  };
  $("umb").onclick = function (e) {
    e.stopPropagation();
    $("umenu").hidden = !$("umenu").hidden;
  };
  document.addEventListener("click", function (e) {
    if (!e.target.closest("#umenu") && !e.target.closest("#umb")) $("umenu").hidden = true;
  });
  $("umenu").onclick = function (e) {
    var b = e.target.closest("button");
    if (!b) return;
    $("umenu").hidden = true;
    if (b.dataset.view) setView(b.dataset.view);
  };
}
