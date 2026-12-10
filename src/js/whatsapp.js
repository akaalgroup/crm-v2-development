// whatsapp.js  (generated from the original single-file CRM; see REFACTOR-MAP.md)
import { AG } from "./state.js";
import { $, esc, isrc, waOpen } from "./utils.js";
import { adm } from "./services/permissions.js";
import { addNote, badge, cstat, nextBox, notesOf, openView, pvh, render, rstyle, setPend, shrink } from "./leads.js";
import { toast } from "./components/toast.js";
import { ask, dismissBox, dsx } from "./components/modal.js";
import { d2b, lsg } from "./services/storage.js";
import { clkR } from "./components/header.js";
import { asAct, asBox, ixBar, ixBox, ixClick, svBox } from "./ai.js";
import { fmtWrap, spGrow } from "./components/forms.js";
import { copyTx } from "./vault.js";
import { viewAct } from "./navigation.js";
import { lat } from "./services/logger.js";
import { later, loadLeads } from "./services/api.js";
import { initials } from "./settings.js";
import { isPin, lastMsg, markSeen, sigOf, thrReset, togglePin, waitOf } from "./dashboard.js";
import { closeSide } from "./components/sidebar.js";
import { pdBox, pdExtract, pdOpen } from "./documents.js";
import {
  VTRY,
  alOpen,
  evSent,
  gistH,
  isQuoteTx,
  pfAct,
  pfToggle,
  piAct,
  piBox,
  qbAct,
  qbPv,
  qbTog,
  qbToggle,
  regAct,
  regBox,
  regOpen,
  sfAct,
  sfBox,
  vtGo
} from "./ticketing.js";
import { zdCard } from "./zadarma.js";

function qrLoad() {
  if (!AG.sb) return;
  AG.sb
    .from("quick_replies")
    .select("*")
    .order("created_at", { ascending: true })
    .then(function (r) {
      if (!r.error && r.data) {
        AG.qrs = r.data;
        qrR();
      }
    });
}

function qrR() {
  var el = $("qrp");
  if (!el || el.hidden) return;
  el.innerHTML =
    '<div class="qh"><span>Quick replies · tap to use</span>' +
    (AG.isAdmin ? '<button class="btn s" data-qra="1">+ Add</button>' : "") +
    "</div>" +
    (AG.qrs.length
      ? AG.qrs
          .map(function (q) {
            return (
              '<div class="qri" data-qr="' +
              esc(q.id) +
              '"><div><b>' +
              esc(q.title) +
              "</b><span>" +
              esc(q.text) +
              "</span></div>" +
              (AG.isAdmin ? '<button data-qrx="' + esc(q.id) + '" title="Delete">×</button>' : "") +
              "</div>"
            );
          })
          .join("")
      : '<div class="m" style="padding:10px">No quick replies yet.</div>');
}

function qrUse(id) {
  var q = AG.qrs.filter(function (x) {
      return x.id === id;
    })[0],
    l = AG.leads.filter(function (x) {
      return x.id === AG.spId;
    })[0];
  if (!q) return;
  var nm =
    String((l && l.name) || "")
      .split(/\s+/)
      .filter(function (w) {
        return /[A-Za-z\u00C0-\u024F\u0900-\u097F\u0A00-\u0A7F]/.test(w);
      })[0] || "";
  var i = $("ni_" + AG.spId);
  if (i) {
    i.value = nm ? q.text.replace(/\{name\}/g, nm) : q.text.replace(/\s*\{name\}/g, "");
    spGrow(i);
    i.focus();
  }
  $("qrp").hidden = true;
}

function dlUrl(u, nm) {
  return u + (u.indexOf("?") > -1 ? "&" : "?") + "download=" + encodeURIComponent(nm || "file");
}

export function mediaH(n) {
  var u = n.img ? isrc(n) : "";
  if (n.mt === "audio") {
    var an = n.fn || "voice-message.ogg";
    return u
      ? '<div class="aud"><audio controls preload="metadata" src="' +
          esc(u) +
          '"></audio><a href="' +
          esc(dlUrl(u, an)) +
          '" title="Download" aria-label="Download voice message">&#11015;</a></div>'
      : '<small class="m">Loading voice message…</small>';
  }
  if (n.mt === "video") {
    var vn = n.fn || "video.mp4";
    return u
      ? '<div class="mvd"><video controls preload="metadata" playsinline src="' +
          esc(u) +
          '"></video><a href="' +
          esc(dlUrl(u, vn)) +
          '">Download video</a></div>'
      : '<small class="m">Loading video\u2026</small>';
  }
  if (n.mt === "sticker")
    return u ? '<img class="stk" loading="lazy" src="' + esc(u) + '" alt="Sticker">' : '<small class="m">Loading sticker\u2026</small>';
  if (n.mt === "document") {
    var nm = n.fn || "Document",
      pdf = /pdf/i.test(n.mime || "") || /\.pdf$/i.test(nm),
      ext = ((nm.split(".").pop() || "file") + "").toUpperCase().slice(0, 4);
    return (
      '<div class="doc"><span class="di' +
      (pdf ? " pdf" : "") +
      '">' +
      (pdf ? "PDF" : esc(ext)) +
      '</span><span class="dn"><b title="' +
      esc(nm) +
      '">' +
      esc(nm) +
      "</b><small>" +
      (pdf ? "PDF document" : "Document") +
      "</small></span>" +
      (u
        ? '<span class="da"><a class="btn s" href="' +
          esc(u) +
          '" target="_blank" rel="noopener">View</a><a class="btn s" href="' +
          esc(dlUrl(u, nm)) +
          '">Download</a></span>'
        : '<small class="m">Loading…</small>') +
      "</div>"
    );
  }
  if (n.img && u)
    return (
      '<a class="mimg" href="' +
      esc(u) +
      '" data-lb="' +
      esc(u) +
      '" data-nm="' +
      esc(n.fn || "photo.jpg") +
      '"' +
      (String(n.img).indexOf("sb:") === 0 ? ' data-lp="' + esc(String(n.img).slice(3)) + '" data-ll="' + esc(n.leadId || "") + '"' : "") +
      '><img class="shot" loading="lazy" src="' +
      esc(u) +
      '" alt="' +
      esc(n.fn || "photo") +
      '"></a>'
    );
  if (n.mt === "image") return '<small class="m">Loading photo\u2026</small>';
  return "";
}

function locH(n, tx, cls) {
  var t = String(tx || ""),
    m = t.match(/https:\/\/www\.google\.com\/maps\?q=[-\d.,]+/);
  if (m) {
    var nm = t
      .replace(m[0], "")
      .replace(/^[\s\S]*?\ud83d\udccd\s*/, "")
      .replace(/^Location:?\s*/i, "")
      .trim();
    return (
      '<div class="mloc"><span>\ud83d\udccd <b>Location</b>' +
      (nm ? " \u00b7 " + esc(nm) : "") +
      '</span><a href="' +
      esc(m[0]) +
      '" target="_blank" rel="noopener">Open map</a></div>'
    );
  }
  if (/^\[location received/i.test(t))
    return '<span>\ud83d\udccd <b>Location</b> <small style="opacity:.7">(sent earlier \u2013 open WhatsApp to see the map)</small></span>';
  var um = t.match(/^\[Unsupported WhatsApp Message: ([^\]]+)\]$/) || t.match(/^\[([a-z_]+) received - open WhatsApp to see it\]$/i);
  if (um && /^(audio|voice|ptt)$/i.test(um[1]))
    return '<span class="unsb" title="The voice file was not saved (older message or media key missing)">\ud83c\udfa4 Voice message \u2013 file not saved, open WhatsApp to listen</span>';
  if (um)
    return (
      '<span class="unsb" title="Saved as it came. Admin can see the raw data in lead_notes.raw_payload">\u26a0 Unsupported WhatsApp message: ' +
      esc(um[1]) +
      "</span>"
    );
  if (t.indexOf("\ud83d\udc64 Contact:") === 0) {
    var cl = t.split("\n"),
      ok = cl.every(function (x) {
        return x.indexOf("\ud83d\udc64 Contact:") === 0;
      });
    if (ok)
      return cl
        .map(function (x) {
          var q = x.replace(/^\ud83d\udc64 Contact:\s*/, "").split(" \u00b7 "),
            ph = (q[1] || "").split(",")[0].replace(/[^\d+]/g, "");
          return (
            '<div class="mct"><i>\ud83d\udc64</i><span><b>' +
            esc(q[0] || "Contact") +
            "</b>" +
            (q[1] ? "<small>" + esc(q[1]) + "</small>" : "") +
            "</span>" +
            (ph ? '<a href="tel:' + esc(ph) + '">Call</a>' : "") +
            "</div>"
          );
        })
        .join("");
  }
  return cls === "note" ? esc(mtx(n, tx)) : waFmt(esc(mtx(n, tx)));
}

function mtx(n, tx) {
  if (!n.mt) return tx;
  var t = String(tx || "");
  if (
    t === "📷 Photo" ||
    t === "🎤 Voice message" ||
    t === "\ud83c\udfac Video" ||
    t === "\ud83c\udff7 Sticker" ||
    ((n.mt === "document" || n.mt === "video") && t === "📄 " + (n.fn || "Document"))
  )
    return "";
  return t;
}

function lbRot(d, reset) {
  AG.lbDeg = reset ? 0 : (((AG.lbDeg + d) % 360) + 360) % 360;
  $("lbi").style.transform = AG.lbDeg ? "rotate(" + AG.lbDeg + "deg)" : "";
  $("lbx").setAttribute("data-r", String(AG.lbDeg));
}

export function waWin(l) {
  var ids = cstat(l).ids,
    t = 0;
  AG.notesAll.forEach(function (n) {
    if (ids.indexOf(n.leadId) > -1 && String(n.text || "").indexOf("WhatsApp \u2199") === 0 && (n.at || 0) > t) t = n.at;
  });
  var left = t ? t + 864e5 - Date.now() : 0;
  return { open: left > 0, left: left, has: !!t };
}

const AVC = ["#2563eb", "#7c3aed", "#db2777", "#ea580c", "#059669", "#0891b2", "#4f46e5", "#be123c"];

export function avc(n) {
  var h = 0,
    t = String(n || "");
  for (var i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) % 997;
  return AVC[h % AVC.length];
}

export function cav(n) {
  return '<span class="cav" style="background:' + avc(n) + '">' + esc(initials(n) || "?") + "</span>";
}

export function dkey(t) {
  var d = new Date(t);
  return d.getFullYear() + "-" + d.getMonth() + "-" + d.getDate();
}

function dlabel(t) {
  var d = new Date(t),
    n = new Date();
  if (dkey(t) === dkey(n)) return "Today";
  var y = new Date(n.getTime() - 864e5);
  if (dkey(t) === dkey(y)) return "Yesterday";
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export function hm(t) {
  return t ? new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
}

export function spR() {
  try {
    var _l = AG.leads.filter(function (x) {
      return x.id === AG.spId;
    })[0];
    if (_l && !$("sp").hidden) markSeen(_l);
  } catch (e) {}
  if (!AG.spId || $("sp").hidden) return;
  var l = AG.leads.filter(function (x) {
    return x.id === AG.spId;
  })[0];
  if (!l) {
    closeSide();
    return;
  }
  var sc_ = cstat(l);
  $("sph").innerHTML =
    cav(l.name) +
    '<div class="spn"><b>' +
    esc(l.name) +
    ' <button class="spedit" data-ve="' +
    esc(l.id) +
    '" title="Edit name and details">\u270e</button></b><small>' +
    esc([l.phone, l.pnr ? "PNR " + l.pnr : "", l.assignee ? "Assigned: " + l.assignee : ""].filter(Boolean).join(" · ")) +
    '</small></div><div class="spx">' +
    (l.phone
      ? '<button data-wap="' +
        esc(l.id) +
        '" title="Request Call Permission (client must allow WhatsApp calls first)">\ud83d\udd14</button><button data-wacall="' +
        esc(l.id) +
        '" data-wan="' +
        esc(l.name) +
        '" title="WhatsApp Call">\ud83d\udcde</button>'
      : "") +
    '<button data-sx="log" title="Activity log for this client">🕓</button><button data-sx="exp" title="Open full page">⤢</button><button data-sx="close" title="Close">✕</button></div>';
  $("spbar").setAttribute("data-z", lsg("ag_sbz") || "m");
  $("spbar").innerHTML =
    '<div class="row1">' +
    badge(l.status) +
    '<span class="rt" style="' +
    rstyle(sc_.color) +
    '">' +
    sc_.label +
    " · " +
    sc_.issued +
    " of " +
    sc_.calls +
    ' calls issued</span><button class="sbt" data-sbz="1" title="Bar size: small / medium / large">Aa ' +
    ({ s: "S", l: "L" }[lsg("ag_sbz")] || "M") +
    '</button><button class="sbt" data-sbt="' +
    (lsg("ag_sb") === "1" ? "0" : "1") +
    '" title="' +
    (lsg("ag_sb") === "1" ? "Show the buttons and next step" : "Hide the buttons and next step") +
    '">' +
    (lsg("ag_sb") === "1" ? "&#9656; Show" : "&#9662; Hide") +
    "</button></div>" +
    ixBar(l) +
    asBox(l) +
    (lsg("ag_sb") === "1"
      ? ""
      : nextBox(l) +
        '<div class="spq">' +
        (l.phone
          ? '<a class="btn s" href="tel:' +
            esc(l.phone) +
            '" style="text-decoration:none">Call</a><button class="btn s" data-wa="' +
            esc(l.id) +
            '">WhatsApp</button>'
          : "") +
        '<button class="btn s" data-pin="' +
        esc(l.id) +
        '">' +
        (isPin(l) ? "Unpin" : "Pin") +
        '</button><button class="btn s" data-ve="' +
        esc(l.id) +
        '">Edit</button><button class="btn s" data-pd="' +
        esc(l.id) +
        '">Passport</button><button class="btn s" data-gq="' +
        esc(l.id) +
        '">GDS quote</button></div>');
  var calls = AG.leads
      .filter(function (x) {
        return sc_.ids.indexOf(x.id) > -1;
      })
      .sort(function (a, b) {
        return (a.created || 0) - (b.created || 0);
      }),
    h = "",
    last = "",
    cnt = 0,
    pk = "",
    pt = 0;
  calls.forEach(function (c) {
    pk = "";
    h +=
      '<div class="cdiv"><span>Call · ' +
      esc(new Date(c.created || 0).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })) +
      " · " +
      esc(c.status) +
      (c.takenBy ? " · by " + esc(c.takenBy) : "") +
      "</span></div>";
    notesOf(c).forEach(function (n) {
      cnt++;
      var t = n.at || c.created,
        k = dkey(t);
      if (k !== last) {
        h += '<div class="dday"><span>' + esc(dlabel(t)) + "</span></div>";
        last = k;
        pk = "";
      }
      var tx = String(n.text || ""),
        cls = "note",
        who = n.by ? AG.names[n.by] || "team member" : "Note";
      if (tx.indexOf("WhatsApp ↙") === 0) {
        cls = "in";
        who = "";
        tx = tx.replace(/^WhatsApp ↙\s*/, "");
      } else if (tx.indexOf("WhatsApp ↗") === 0) {
        cls = "out";
        who = n.by ? AG.names[n.by] || "team member" : "You (phone)";
        tx = tx.replace(/^WhatsApp ↗\s*/, "");
      }
      if (String(n.wa || "").indexOf("zd:") === 0) {
        pk = "";
        h += zdCard(n, t);
        return;
      }
      var gk = cls + "|" + who,
        grp = pk === gk && Math.abs(t - pt) < 300000;
      pk = gk;
      pt = t;
      if (grp) who = "";
      if (n.tmp) {
        var st =
          n.tmp === "sending"
            ? '<em class="snd">Sending\u2026</em>'
            : n.tmp === "sent"
              ? '<em class="snd ok">\u2713 Sent</em>'
              : '<em class="fld">Failed: ' +
                esc(n.err || "not sent") +
                '</em> <button data-tr="' +
                esc(n.id) +
                '">Retry</button> <button data-tx="' +
                esc(n.id) +
                '">Remove</button>';
        h +=
          '<div class="mb out tmp ' +
          n.tmp +
          (grp ? " g" : "") +
          '">' +
          (who ? '<span class="who2">' + esc(who) + "</span>" : "") +
          quoteH(n) +
          waFmt(esc(tx)) +
          '<span class="tm">' +
          esc(hm(t)) +
          " \u00b7 " +
          st +
          "</span></div>";
        return;
      }
      h +=
        '<div class="mb ' +
        cls +
        (cls === "note" && !n.by ? " auto" : "") +
        (grp ? " g" : "") +
        '">' +
        (who ? '<span class="who2">' + esc(who) + "</span>" : "") +
        quoteH(n) +
        mediaH(n) +
        locH(n, tx, cls) +
        gistH(n, tx, cls) +
        rxH(n) +
        actH(n, cls) +
        '<span class="tm">' +
        esc(hm(t)) +
        (cls === "out" && n.wa ? tickH(n.st) : "") +
        (adm() && n.id !== "old" ? '<button data-nd="' + esc(n.id) + '" data-nl="' + esc(c.id) + '">Delete</button>' : "") +
        "</span></div>";
    });
  });
  if (!cnt) h += '<div class="dday"><span>No messages yet</span></div>';
  var ch = $("spch"),
    atB = AG.spCnt < 0 || ch.scrollHeight - ch.scrollTop - ch.clientHeight < 80 || cnt > AG.spCnt,
    top = ch.scrollTop;
  ch.innerHTML = h;
  ch.scrollTop = atB ? ch.scrollHeight : top;
  AG.spCnt = cnt;
  thrReset();
  $("sppv").innerHTML =
    pvh(AG.spId) +
    dsx(l, "pd", pdBox(l)) +
    dsx(l, "fu", fuBox(l)) +
    dsx(l, "sf", sfBox(l)) +
    dsx(l, "pi", piBox(l)) +
    dsx(l, "rg", regBox(l)) +
    dsx(l, "ix", ixBox(l)) +
    dsx(l, "sv", svBox(l));
  var w = waWin(l),
    canWa = !!l.phone;
  if (!canWa) AG.spMode = "note";
  if (AG.spMode === null) AG.spMode = w.open ? "wa" : "note";
  $("sp").dataset.mode = AG.spMode;
  $("sp").setAttribute("data-cz", lsg("ag_cz") || "m");
  $("sp").setAttribute("data-ch", lsg("ag_ch") === "1" && !AG.waFile ? "1" : "");
  $("sptabs").innerHTML = canWa
    ? '<button data-sm="wa" class="' +
      (AG.spMode === "wa" ? "on wa" : "") +
      '">WhatsApp reply</button><button data-sm="note" class="' +
      (AG.spMode === "note" ? "on" : "") +
      '">Internal note</button><span class="spw ' +
      (w.open ? "wok" : w.has ? "wno" : "") +
      '">' +
      (w.open
        ? "Window open \u00b7 " + Math.max(1, Math.floor(w.left / 36e5)) + "h left"
        : w.has
          ? "Window closed \u00b7 template only"
          : "") +
      '</span><button class="sbt" data-czz="1" title="Reply box size: small / medium / large">Aa ' +
      ({ s: "S", l: "L" }[lsg("ag_cz")] || "M") +
      '</button><button class="sbt" data-czh="' +
      (lsg("ag_ch") === "1" ? "0" : "1") +
      '" title="' +
      (lsg("ag_ch") === "1" ? "Show the small help line under the tabs" : "Hide the small help line under the tabs") +
      '">' +
      (lsg("ag_ch") === "1" ? "&#9656;" : "&#9662;") +
      "</button>"
    : "";
  var blocked = AG.spMode === "wa" && !w.open,
    inp = $("ni_" + AG.spId),
    sbtn = $("spsend");
  if (AG.spMode === "wa" && !w.open)
    $("sphint").innerHTML =
      esc(
        w.has
          ? "More than 24 hours since the client\u2019s last message: free text is not allowed. "
          : "This client has not written on WhatsApp yet. "
      ) + '<button type="button" class="btn s" data-wtpl="1">Send an approved template</button>';
  else
    $("sphint").textContent =
      AG.spMode === "wa"
        ? "This message is sent to the client on WhatsApp. " + AG.ENT_W
        : "Notes here are for your team only. They are not sent to the client. " + AG.ENT_N;
  if (AG.waFile && AG.spMode === "wa") {
    $("sphint").innerHTML =
      '<span class="spchip">' +
      esc(AG.waFile.name) +
      ' <button data-wfx="1" title="Remove">\u00d7</button></span>' +
      esc(w.open ? "Add a caption if you like, then Send." : "");
  }
  if (inp) {
    inp.placeholder = AG.spMode === "wa" ? (AG.waFile ? "Caption (optional)..." : "Reply on WhatsApp...") : "Write a note...";
    inp.disabled = blocked;
    spGrow(inp);
  }
  ["[data-wemo]", "[data-wfmt]", "[data-wmic]"].forEach(function (q) {
    var els = $("sp").querySelectorAll(q);
    for (var z = 0; z < els.length; z++) els[z].disabled = blocked;
  });
  rqDraw();
  if (sbtn) {
    sbtn.disabled = blocked;
    sbtn.textContent = AG.spMode === "wa" ? "Send" : "Add";
    sbtn.classList.toggle("wag", AG.spMode === "wa");
  }
}

function tickH(s) {
  if (s === "failed") return ' <i class="tk bad" title="Not delivered">!</i>';
  var r = s === "read" ? 3 : s === "delivered" ? 2 : 1;
  return (
    ' <i class="tk' +
    (r === 3 ? " rd" : "") +
    '" title="' +
    (r === 3 ? "Read" : r === 2 ? "Delivered" : "Sent") +
    '">' +
    (r > 1 ? "\u2713\u2713" : "\u2713") +
    "</i>"
  );
}

function fuBox(l) {
  if (l.status !== "Follow-up") return "";
  var id = esc(l.id),
    w = waWin(l),
    n = l.fuN > 1 ? " #" + l.fuN : "";
  if (!l.sug)
    return (
      '<div class="fub"><b>Follow-up' +
      n +
      '</b> <small>no reply for 24 hours</small><div class="fuh">' +
      (l.fuDue && Date.now() - l.fuDue < 20 * 6e4 ? "AI is writing a draft\u2026 (up to a few minutes)" : "No AI draft yet.") +
      '</div><div class="fur"><button class="btn s" data-fu="make" data-fid="' +
      id +
      '">Write draft with AI</button></div></div>'
    );
  return (
    '<div class="fub"><b>Suggested follow-up' +
    n +
    "</b> <small>AI draft" +
    (l.fuLang ? " \u00b7 " + esc({ pa: "Punjabi", hi: "Hindi", en: "English" }[l.fuLang] || l.fuLang) : "") +
    '</small><div class="fut">' +
    esc(l.sug) +
    '</div><div class="fur">' +
    (w.open
      ? '<button class="btn g s" data-fu="send" data-fid="' +
        id +
        '">Send now</button><button class="btn s" data-fu="use" data-fid="' +
        id +
        '">Edit first</button>'
      : '<button class="btn g s" data-fu="wa" data-fid="' +
        id +
        '">Open in WhatsApp</button><button class="btn s" data-fu="copy" data-fid="' +
        id +
        '">Copy</button>') +
    '<button class="btn s" data-fu="no" data-fid="' +
    id +
    '">Dismiss</button></div>' +
    (w.open
      ? ""
      : '<div class="fuh">The 24-hour WhatsApp window is closed, so the CRM cannot send free text. Send it from WhatsApp.</div>') +
    "</div>"
  );
}

function fuCall(id) {
  return AG.sb.functions.invoke("crm-followup", { body: { lead_id: id } }).then(function (r) {
    if (r && r.error && /Failed to send|not found|404/i.test(String(r.error.message || ""))) {
      return AG.sb.functions.invoke("crm-followup-ts", { body: { lead_id: id } });
    }
    return r;
  });
}

function fuClear(id) {
  var l = AG.leads.filter(function (x) {
    return x.id === id;
  })[0];
  if (l) l.sug = "";
  if (AG.sb)
    AG.sb
      .from("leads")
      .update({ suggested_followup: null })
      .eq("id", id)
      .then(function (r) {
        if (r.error) toast("Could not remove the draft.");
      });
  AG.spCnt = -1;
  render();
  try {
    spR();
  } catch (e) {}
}

function fuAct(a, id) {
  var l = AG.leads.filter(function (x) {
    return x.id === id;
  })[0];
  if (!l) return;
  if (a === "no") {
    fuClear(id);
    return;
  }
  if (a === "copy") {
    copyTx(l.sug);
    return;
  }
  if (a === "wa") {
    waOpen(id, l.sug);
    return;
  }
  if (a === "make") {
    toast("Writing the draft\u2026");
    fuCall(id).then(
      function (r) {
        var d = r && r.data;
        if (r.error || !d || !d.ok) {
          var why = (d && d.error) || "";
          if (!why && r.error) {
            var cx = r.error.context;
            if (cx && cx.text) {
              cx.text().then(
                function (tx) {
                  toast("crm-followup: " + (cx.status || "") + " " + String(tx).slice(0, 140));
                },
                function () {
                  toast("crm-followup: " + (r.error.message || "error"));
                }
              );
              return;
            }
            why = r.error.message || "";
          }
          toast("Could not write the draft" + (why ? ": " + why : "") + ". Check that crm-followup is deployed.");
          return;
        }
        toast("Draft ready.");
        later("l", loadLeads);
      },
      function (e) {
        toast("Could not write the draft: " + ((e && e.message) || "network error"));
      }
    );
    return;
  }
  var i = $("ni_" + id);
  if (!l.sug && a !== "use") return;
  if (a === "use") {
    if (!l.sug) {
      var w0 = waWin(l);
      if (!w0.open) {
        toast("The 24-hour window is closed. Use WhatsApp on the phone.");
        return;
      }
      AG.spMode = "wa";
      spR();
      return;
    }
    AG.spMode = "wa";
    spR();
    i = $("ni_" + id);
    if (i) {
      i.value = l.sug;
      try {
        spGrow(i);
      } catch (e) {}
      i.focus();
    }
    return;
  }
  if (a === "send") {
    AG.spMode = "wa";
    spR();
    i = $("ni_" + id);
    if (i) {
      i.value = l.sug;
      sendWa();
      fuClear(id);
    }
  }
}

export const REC = { mr: null, ch: [], st: 0, tm: null, stream: null, send: false };

function waFmt(h) {
  /* h = text that is ALREADY html-escaped. WhatsApp style: *bold* _italic_ ~strike~ `mono` ```block``` and links */
  var codes = [];
  h = h.replace(/```([\s\S]+?)```|`([^`\n]+)`/g, function (m, a, b) {
    codes.push(a != null ? a : b);
    return "\u0001" + (codes.length - 1) + "\u0001";
  });
  var parts = h.split(/(https?:\/\/[^\s<]+)/g);
  for (var i = 0; i < parts.length; i++) {
    if (i % 2) {
      var u = parts[i],
        tail = (u.match(/[.,;:!?)]+$/) || [""])[0];
      if (tail) u = u.slice(0, -tail.length);
      parts[i] = '<a href="' + u + '" target="_blank" rel="noopener">' + u + "</a>" + tail;
    } else
      parts[i] = parts[i]
        .replace(/(^|[\s(>])\*([^\s*](?:[^*\n]*[^\s*])?)\*(?=$|[\s.,!?;:)<])/g, "$1<b>$2</b>")
        .replace(/(^|[\s(>])_([^\s_](?:[^_\n]*[^\s_])?)_(?=$|[\s.,!?;:)<])/g, "$1<i>$2</i>")
        .replace(/(^|[\s(>])~([^\s~](?:[^~\n]*[^\s~])?)~(?=$|[\s.,!?;:)<])/g, "$1<s>$2</s>");
  }
  return parts.join("").replace(/\u0001(\d+)\u0001/g, function (m, i) {
    return '<code class="wm">' + codes[+i] + "</code>";
  });
}

function waSnip(x) {
  var t = String(x || "")
    .replace(/^WhatsApp [↙↗]\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
  return t.length > 90 ? t.slice(0, 90) + "…" : t;
}

function quoteH(n) {
  if (!n.rt) return "";
  var o = null;
  for (var i = 0; i < AG.notesAll.length; i++)
    if (AG.notesAll[i].wa === n.rt) {
      o = AG.notesAll[i];
      break;
    }
  var tx = o ? o.text : n.qt;
  if (!tx) return '<div class="mq"><span>Replied to an earlier message</span></div>';
  var mine = o ? String(o.text).indexOf("WhatsApp ↗") === 0 : false;
  return (
    '<div class="mq' +
    (mine ? " me" : "") +
    '">' +
    (o ? "<b>" + (mine ? "You" : "Client") + "</b>" : "") +
    "<span>" +
    esc(waSnip(tx) || "…") +
    "</span></div>"
  );
}

function rxH(n) {
  var r = n.rx;
  if (!r) return "";
  var a = [];
  if (r.in) a.push(r.in);
  if (r.out) a.push(r.out);
  return a.length
    ? '<span class="rxb" title="' +
        esc((r.in ? "Client reacted" : "") + (r.in && r.out ? " · " : "") + (r.out ? "You reacted" : "")) +
        '">' +
        esc(a.join(" ")) +
        "</span>"
    : "";
}

function actH(n, cls) {
  if (!n.wa || n.tmp || cls === "note" || String(n.wa).indexOf("zd:") === 0) return "";
  var w = esc(n.wa);
  return (
    '<span class="mact"><button type="button" data-wr="reply" data-wid="' +
    w +
    '" title="Reply to this message">↩</button><button type="button" data-wr="react" data-wid="' +
    w +
    '" title="React with an emoji">☺</button></span>'
  );
}

function waKind(f) {
  var t = f.type || "",
    nm = f.name || "";
  if (/^image\//.test(t)) return "image";
  if (/^audio\//.test(t) || /\.(mp3|ogg|opus|m4a|aac|amr)$/i.test(nm)) return "audio";
  if (/^video\//.test(t) || /\.(mp4|3gp|mov)$/i.test(nm)) return "video";
  return "document";
}

function fixMime(f) {
  var t = String(f.type || "")
      .toLowerCase()
      .split(";")[0],
    nm = String(f.name || "").toLowerCase();
  if (t === "audio/x-m4a" || t === "audio/m4a" || (!t && /\.m4a$/.test(nm))) return "audio/mp4";
  if (t === "audio/mp3") return "audio/mpeg";
  if (!t) {
    var e = nm.split(".").pop();
    return (
      {
        pdf: "application/pdf",
        mp3: "audio/mpeg",
        ogg: "audio/ogg",
        aac: "audio/aac",
        amr: "audio/amr",
        mp4: "video/mp4",
        "3gp": "video/3gpp",
        doc: "application/msword",
        docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        xls: "application/vnd.ms-excel",
        xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        ppt: "application/vnd.ms-powerpoint",
        pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        txt: "text/plain",
        csv: "text/csv"
      }[e] || ""
    );
  }
  return t;
}

function waFileOk(f) {
  var k = waKind(f),
    m = fixMime(f),
    mb = f.size / 1048576;
  if (k === "image") return mb > 15 ? "Photo is too big (max 15 MB)." : "";
  if (k === "audio")
    return !/^audio\/(ogg|mpeg|mp4|aac|amr)$/.test(m)
      ? "WhatsApp accepts voice/audio as OGG, MP3, M4A, AAC or AMR."
      : mb > 16
        ? "Audio is too big (max 16 MB)."
        : "";
  if (k === "video")
    return !/^video\/(mp4|3gpp)$/.test(m) ? "WhatsApp accepts video as MP4 or 3GP only." : mb > 16 ? "Video is too big (max 16 MB)." : "";
  if (
    !/^(application\/(pdf|msword|vnd\.ms-excel|vnd\.ms-powerpoint|vnd\.openxmlformats-officedocument\.[a-z.]+)|text\/(plain|csv))$/.test(m)
  )
    return "This file type cannot be sent. Use PDF, Word, Excel, PowerPoint, TXT or CSV.";
  return mb > 10 ? "File is too big (max 10 MB)." : "";
}

function rqDraw() {
  var b = $("rqb");
  if (!b) return;
  if (!AG.ZR || AG.spMode !== "wa") {
    b.hidden = true;
    return;
  }
  b.hidden = false;
  b.innerHTML =
    '<div class="qbh"><span>↩ Replying to <b>' +
    esc(AG.ZR.who) +
    "</b>: " +
    esc(AG.ZR.text) +
    '</span><button type="button" class="btn s" data-wr="rqx">✕</button></div>';
}

function waAct(t) {
  var k = t.dataset.wr,
    wid = t.dataset.wid;
  if (k === "rqx") {
    AG.ZR = null;
    rqDraw();
    return;
  }
  var o = null;
  for (var i = 0; i < AG.notesAll.length; i++)
    if (AG.notesAll[i].wa === wid) {
      o = AG.notesAll[i];
      break;
    }
  if (!o) return;
  if (k === "reply") {
    var mine = String(o.text).indexOf("WhatsApp ↗") === 0;
    AG.ZR = { wa: wid, text: waSnip(o.text), who: mine ? "yourself" : "the client" };
    AG.spMode = "wa";
    rqDraw();
    var ii = $("ni_" + AG.spId);
    if (ii && !ii.disabled) ii.focus();
  } else if (k === "react") rxOpen(t, o);
}

function rxOpen(t, o) {
  var l = AG.leads.filter(function (x) {
    return x.id === AG.spId;
  })[0];
  if (!l || !waWin(l).open) {
    toast("The 24-hour WhatsApp window is closed. Reactions need an open window.");
    return;
  }
  var p = $("rxp");
  if (!p) {
    p = document.createElement("div");
    p.id = "rxp";
    p.hidden = true;
    document.body.appendChild(p);
    p.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-wrx]");
      if (b) {
        sendReact(p.dataset.wid, b.dataset.wrx);
      }
      p.hidden = true;
    });
  }
  p.dataset.wid = o.wa;
  p.innerHTML =
    ["👍", "❤️", "😂", "😮", "😢", "🙏"]
      .map(function (e) {
        return '<button type="button" data-wrx="' + e + '">' + e + "</button>";
      })
      .join("") + (o.rx && o.rx.out ? '<button type="button" data-wrx="" title="Remove my reaction">✕</button>' : "");
  var r = t.getBoundingClientRect();
  p.style.top = Math.max(8, r.top - 46) + "px";
  p.style.left = Math.max(8, Math.min(window.innerWidth - 260, r.left - 110)) + "px";
  p.hidden = false;
}

function sendReact(wid, emoji) {
  var o = null;
  for (var i = 0; i < AG.notesAll.length; i++)
    if (AG.notesAll[i].wa === wid) {
      o = AG.notesAll[i];
      break;
    }
  if (!o || !AG.sb) return;
  var old = o.rx,
    nr = {};
  if (old) for (var k in old) nr[k] = old[k];
  if (emoji) nr.out = emoji;
  else delete nr.out;
  o.rx = nr["in"] || nr.out ? nr : null;
  render();
  AG.sb.functions.invoke("whatsapp-send", { body: { lead_id: AG.spId, react: { wa_id: wid, emoji: emoji } } }).then(
    function (r) {
      var d = r && r.data;
      if (r.error || !d || !d.ok) {
        o.rx = old;
        render();
        toast((d && d.error) || "Reaction not sent");
      }
    },
    function () {
      o.rx = old;
      render();
      toast("Reaction not sent");
    }
  );
}

const EMO = [
  ["Faces", "😀 😃 😄 😁 😆 😅 😂 🤣 🙂 😉 😊 😇 🥰 😍 🤩 😘 😋 😜 🤗 🤔 😐 🙄 😏 😴 😌 😔 😢 😭 😤 😡 🥺 😳 😱 😎 🤓 🥳 😬"],
  ["Hands & hearts", "👍 👎 👌 ✌️ 🤞 👏 🙌 🙏 🤝 💪 👋 ☝️ 👇 👉 ❤️ 🧡 💛 💚 💙 💜 🖤 💔 💕 ✨ 🔥 🎉 🎊 🌹"],
  ["Travel & office", "✈️ 🛫 🛬 🧳 🎫 🛂 🛃 🌍 🌏 🏖️ 🗺️ 🚕 🚆 🚢 🏨 📍 🕐 📅 📞 📱 💳 💶 💰 🧾 📄 📎 📷 📋 🔑"],
  ["Symbols", "✅ ❌ ❗ ❓ ⭐ 💯 ⚠️ ✔️ ➕ ➖ ➡️ ⬅️ ⬆️ ⬇️ 🔴 🟢 🟡 🔵 🔔 💬 📢 🆗 🔜 ⌛ ⏰"]
];

function popClose(except) {
  ["emop", "vcp", "tpp"].forEach(function (id) {
    if (id !== except) {
      var e = $(id);
      if (e) e.hidden = true;
    }
  });
}

function emoDraw() {
  var p = $("emop");
  if (!p) return;
  p.innerHTML =
    '<div class="emot">' +
    EMO.map(function (g, i) {
      return '<button type="button" class="btn s' + (i === AG.EMOG ? " on" : "") + '" data-wemo="' + i + '">' + esc(g[0]) + "</button>";
    }).join("") +
    '<button type="button" class="btn s" data-wemo="x" style="margin-left:auto">✕</button></div><div class="emog">' +
    EMO[AG.EMOG][1]
      .split(" ")
      .map(function (e) {
        return '<button type="button" data-wem="' + e + '">' + e + "</button>";
      })
      .join("") +
    "</div>";
}

function emoAct(k) {
  var p = $("emop");
  if (k === "1") {
    if (!p.hidden) {
      p.hidden = true;
      return;
    }
    popClose("emop");
    AG.EMOG = 0;
    emoDraw();
    p.hidden = false;
    return;
  }
  if (k === "x") {
    p.hidden = true;
    return;
  }
  AG.EMOG = +k || 0;
  emoDraw();
}

function emoPut(ch) {
  var ta = $("ni_" + AG.spId);
  if (!ta || ta.disabled) return;
  var s = ta.selectionStart == null ? ta.value.length : ta.selectionStart,
    e = ta.selectionEnd == null ? s : ta.selectionEnd;
  ta.value = ta.value.slice(0, s) + ch + ta.value.slice(e);
  var c = s + ch.length;
  ta.focus();
  try {
    ta.setSelectionRange(c, c);
  } catch (x) {}
  spGrow(ta);
}

function loadJs(src) {
  return new Promise(function (ok, no) {
    var e = document.createElement("script");
    e.src = src;
    e.onload = ok;
    e.onerror = function () {
      no(new Error("load"));
    };
    document.head.appendChild(e);
  });
}

function mp3Encode(blob) {
  return (window.lamejs ? Promise.resolve() : loadJs("https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js"))
    .then(function () {
      return blob.arrayBuffer();
    })
    .then(function (ab) {
      var AC = window.AudioContext || window.webkitAudioContext,
        ac = new AC();
      return new Promise(function (ok, no) {
        ac.decodeAudioData(ab, ok, no);
      }).then(function (buf) {
        try {
          ac.close();
        } catch (e) {}
        var ch0 = buf.getChannelData(0),
          sr = buf.sampleRate,
          pcm = new Int16Array(ch0.length);
        for (var i = 0; i < ch0.length; i++) {
          var s = Math.max(-1, Math.min(1, ch0[i]));
          pcm[i] = s < 0 ? s * 32768 : s * 32767;
        }
        var enc = new lamejs.Mp3Encoder(1, sr, 64),
          out = [],
          bs = 1152;
        for (var p = 0; p < pcm.length; p += bs) {
          var b = enc.encodeBuffer(pcm.subarray(p, p + bs));
          if (b.length) out.push(new Int8Array(b));
        }
        var f = enc.flush();
        if (f.length) out.push(new Int8Array(f));
        return new Blob(out, { type: "audio/mpeg" });
      });
    });
}

function waAudioFile(blob, type) {
  var b = String(type).split(";")[0];
  if (b === "audio/ogg") return Promise.resolve(new File([blob], "voice-note.ogg", { type: "audio/ogg" }));
  if (b === "audio/mp4") return Promise.resolve(new File([blob], "voice-note.m4a", { type: "audio/mp4" }));
  return mp3Encode(blob).then(function (m) {
    return new File([m], "voice-note.mp3", { type: "audio/mpeg" });
  });
}

function recStart() {
  if (!navigator.mediaDevices || !window.MediaRecorder) {
    toast("This browser cannot record. Use Attach to send an audio file.");
    return;
  }
  navigator.mediaDevices
    .getUserMedia({ audio: true })
    .then(function (st) {
      REC.stream = st;
      REC.ch = [];
      var mt = "";
      ["audio/ogg;codecs=opus", "audio/mp4", "audio/webm;codecs=opus", "audio/webm"].some(function (c) {
        try {
          if (MediaRecorder.isTypeSupported(c)) {
            mt = c;
            return true;
          }
        } catch (e) {}
        return false;
      });
      var mr = mt ? new MediaRecorder(st, { mimeType: mt }) : new MediaRecorder(st);
      REC.mr = mr;
      REC.st = Date.now();
      REC.send = false;
      mr.ondataavailable = function (e) {
        if (e.data && e.data.size) REC.ch.push(e.data);
      };
      mr.onstop = recFinish;
      mr.start(250);
      popClose("");
      recDraw();
      REC.tm = setInterval(recDraw, 500);
    })
    .catch(function () {
      toast("The microphone is blocked. Allow it in the browser address bar.");
    });
}

function recDone(send) {
  if (!REC.mr) return;
  REC.send = !!send;
  try {
    REC.mr.stop();
  } catch (e) {
    recFinish();
  }
}

function recFinish() {
  clearInterval(REC.tm);
  REC.tm = null;
  try {
    if (REC.stream)
      REC.stream.getTracks().forEach(function (t) {
        t.stop();
      });
  } catch (e) {}
  var mr = REC.mr,
    send = REC.send,
    secs = (Date.now() - REC.st) / 1000,
    type = (mr && mr.mimeType) || "audio/webm",
    ch = REC.ch;
  REC.mr = null;
  REC.stream = null;
  REC.ch = [];
  recDraw();
  if (!send) return;
  if (secs < 1 || !ch.length) {
    toast("The recording was too short.");
    return;
  }
  waAudioFile(new Blob(ch, { type: type }), type)
    .then(function (f) {
      sendWa({ f: f });
    })
    .catch(function () {
      toast("Could not prepare the voice note.");
    });
}

function recDraw() {
  var b = $("recb");
  if (!b) return;
  if (!REC.mr) {
    b.hidden = true;
    return;
  }
  var s = (Date.now() - REC.st) / 1000;
  if (s > 300) {
    recDone(true);
    return;
  }
  b.hidden = false;
  b.innerHTML =
    '<div class="qbh"><span><i class="recdot"></i> Recording <b>' +
    Math.floor(s / 60) +
    ":" +
    ("0" + Math.floor(s % 60)).slice(-2) +
    '</b></span><span><button type="button" class="btn s" data-wrec="cancel">Cancel</button> <button type="button" class="btn g s" data-wrec="send">Send</button></span></div>';
}

function tplAct(k) {
  var p = $("tpp");
  if (k === "1") {
    if (!p.hidden) {
      p.hidden = true;
      return;
    }
    popClose("tpp");
    var nm = "",
      lg = "";
    try {
      nm = localStorage.getItem("ag_tpn") || "";
      lg = localStorage.getItem("ag_tpl") || "";
    } catch (e) {}
    p.innerHTML =
      '<div class="qbh"><b>Send an approved template</b><button type="button" class="btn s" data-wtpl="x">✕</button></div><div class="qbg"><label>Template name (exactly as in Meta)<input id="tp_n" value="' +
      esc(nm) +
      '" placeholder="e.g. hello_world"></label><label>Language code<input id="tp_l" value="' +
      esc(lg || "en_US") +
      '" placeholder="en_US, it, hi, pa"></label></div><label style="display:block;font-size:11.5px;margin-top:6px">Variables {{1}}, {{2}}… (one per line, optional)<textarea id="tp_p" rows="2" style="width:100%;box-sizing:border-box"></textarea></label><div class="qba" style="margin-top:6px"><button type="button" class="btn g s" data-wtpl="go" style="width:auto">Send template</button></div><div class="fuh">Only templates approved in Meta Business Manager work. Templates can be sent outside the 24-hour window.</div>';
    p.hidden = false;
    return;
  }
  if (k === "x") {
    p.hidden = true;
    return;
  }
  if (k === "go") {
    var n1 = ($("tp_n").value || "").trim(),
      l1 = ($("tp_l").value || "").trim() || "en_US",
      pr = ($("tp_p").value || "")
        .split("\n")
        .map(function (x) {
          return x.trim();
        })
        .filter(Boolean);
    if (!/^[a-z0-9_]{1,80}$/i.test(n1)) {
      toast("Type the exact template name from Meta (letters, numbers, underscore).");
      return;
    }
    try {
      localStorage.setItem("ag_tpn", n1);
      localStorage.setItem("ag_tpl", l1);
    } catch (e) {}
    var n = {
      id: "tmp" + ++AG.tmpN + "_" + Date.now(),
      leadId: AG.spId,
      text: "WhatsApp ↗ [Template] " + n1 + (pr.length ? ": " + pr.join(" | ") : ""),
      at: Date.now(),
      by: AG.me,
      tmp: "sending",
      err: "",
      wa: "",
      t0: Date.now(),
      job: { v: "", f: null, path: "", up: false, tpl: { name: n1, lang: l1, params: pr } }
    };
    AG.notesAll.push(n);
    p.hidden = true;
    tmpRefresh();
    runSend(n);
  }
}

export function tmpRefresh() {
  AG.spCnt = -1;
  render();
  try {
    spR();
  } catch (e) {}
}

export function sendWa(fo) {
  var id = AG.spId,
    i = $("ni_" + id),
    v = fo
      ? ""
      : i &&
        i.value
          .replace(/\r\n?/g, "\n")
          .replace(/[ \t]+\n/g, "\n")
          .replace(/\n{3,}/g, "\n\n")
          .trim(),
    f = fo ? fo.f : AG.waFile;
  if (!v && !f) {
    return;
  }
  if (!AG.sb) {
    return;
  }
  var kd = f ? waKind(f) : "",
    two = kd === "audio" && !!v,
    cap = two ? "" : v,
    rq = AG.ZR,
    tx =
      "WhatsApp \u2197 " +
      (f
        ? (kd === "image"
            ? "\ud83d\udcf7 Photo"
            : kd === "audio"
              ? "\ud83c\udfa4 Voice message"
              : kd === "video"
                ? "\ud83c\udfac Video"
                : "\ud83d\udcc4 " + f.name) + (cap ? " \u2013 " : "")
        : "") +
      cap;
  /* show the message at once as "Sending..." - do not wait for the server */
  var n = {
    id: "tmp" + ++AG.tmpN + "_" + Date.now(),
    leadId: id,
    text: tx,
    at: Date.now(),
    by: AG.me,
    tmp: "sending",
    err: "",
    wa: "",
    t0: Date.now(),
    job: { v: cap, f: f, path: "", up: false, rt: rq ? rq.wa : "" }
  };
  if (rq) {
    n.rt = rq.wa;
    n.qt = rq.text;
  }
  if (two)
    n.after = {
      id: "tmp" + ++AG.tmpN + "_" + Date.now(),
      leadId: id,
      text: "WhatsApp \u2197 " + v,
      at: Date.now(),
      by: AG.me,
      tmp: "sending",
      err: "",
      wa: "",
      t0: Date.now(),
      job: { v: v, f: null, path: "", up: false, rt: "" }
    }; /* audio cannot have a caption: the text goes as the next message */
  try {
    var l0 = AG.leads.filter(function (x) {
        return x.id === id;
      })[0],
      lm0 = l0 && lastMsg(l0),
      wi0 = l0 && waitOf(l0, lm0);
    if (l0 && lm0 && wi0) {
      var mn = Math.round(wi0.ms / 6e4),
        sg0 = sigOf(l0);
      if (mn >= 30 || sg0.hot) n.evr = { l: l0, mn: mn, hot: !!sg0.hot, key: "res|" + l0.id + "|" + lm0.at };
      if (isQuoteTx(v)) n.evq = 1;
    } else if (l0 && isQuoteTx(v)) n.evq = 1;
  } catch (e) {}
  AG.notesAll.push(n);
  if (!fo) {
    if (i) i.value = "";
    AG.waFile = null;
  }
  AG.ZR = null;
  rqDraw();
  tmpRefresh();
  runSend(n);
}

function sendLoc() {
  var id = AG.spId;
  if (!AG.sb || !id) return;
  ask("Send the office location (map pin) to this client on WhatsApp?", { ok: "Send location" }, function () {
    var n = {
      id: "tmp" + ++AG.tmpN + "_" + Date.now(),
      leadId: id,
      text: "WhatsApp \u2197 \ud83d\udccd Office location",
      at: Date.now(),
      by: AG.me,
      tmp: "sending",
      err: "",
      wa: "",
      t0: Date.now(),
      job: { v: "", f: null, path: "", up: false, loc: 1 }
    };
    AG.notesAll.push(n);
    tmpRefresh();
    runSend(n);
  });
}

function runSend(n) {
  var j = n.job,
    id = n.leadId;
  n.tmp = "sending";
  n.err = "";
  n.t0 = Date.now();
  tmpRefresh();
  var fail = function (m) {
    n.tmp = "failed";
    n.err = m;
    toast(m);
    tmpRefresh();
  };
  var go = function () {
    var body = { lead_id: id, text: j.v };
    if (j.loc) body.loc = "office";
    if (j.rt) body.reply_to = j.rt;
    if (j.tpl) body.template = j.tpl;
    if (j.f) {
      body.path = j.path;
      body.kind = waKind(j.f);
      body.filename = j.f.name;
      body.mime = fixMime(j.f);
    }
    return AG.sb.functions.invoke("whatsapp-send", { body: body }).then(
      function (r) {
        var d = r && r.data;
        if (r.error || !d) {
          fail("Could not send. Check that the whatsapp-send function is deployed.");
          return;
        }
        if (!d.ok) {
          fail(d.error || "Not sent");
          return;
        }
        lat("OUTBOUND click -> provider confirmed", Date.now() - n.t0, j.f ? "with file" : "text");
        n.tmp = "sent";
        n.wa = d.id || "";
        evSent(n);
        if (n.after) {
          var nx = n.after;
          n.after = null;
          AG.notesAll.push(nx);
          setTimeout(function () {
            runSend(nx);
          }, 300);
        }
        if (
          n.wa &&
          AG.notesAll.some(function (x) {
            return !x.tmp && x.wa === n.wa;
          })
        )
          AG.notesAll = AG.notesAll.filter(function (x) {
            return x !== n;
          });
        else
          setTimeout(function () {
            if (AG.notesAll.indexOf(n) > -1) {
              AG.notesAll = AG.notesAll.filter(function (x) {
                return x !== n;
              });
              AG.loadNotes();
            }
          }, 6000);
        tmpRefresh();
      },
      function () {
        fail("Could not send. Try again.");
      }
    );
  };
  if (!j.f) {
    go();
    return;
  }
  if (j.up) {
    go();
    return;
  }
  var f = j.f,
    isImg = waKind(f) === "image",
    ext = isImg
      ? "jpg"
      : (f.name.split(".").pop() || "")
          .toLowerCase()
          .replace(/[^a-z0-9]/g, "")
          .slice(0, 5) || "bin";
  j.path = "wa/" + id + "/" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + "." + ext;
  var prep = isImg
    ? shrink(f).then(function (d) {
        return d2b(d);
      })
    : Promise.resolve(f);
  prep
    .then(function (blob) {
      return AG.sb.storage
        .from("screenshots")
        .upload(j.path, blob, { contentType: isImg ? "image/jpeg" : fixMime(f) || "application/octet-stream" });
    })
    .then(function (u) {
      if (u.error) throw u.error;
      j.up = true;
      return go();
    })
    .catch(function () {
      fail("Could not upload the file. Try again.");
    });
}

export function init() {
  clkR();
  setInterval(clkR, 15000);
  AG.qrs = [];
}

export function init2() {
  $("sp").addEventListener("input", function (e) {
    var t = e.target;
    if (t && t.matches && t.matches("textarea[data-ni]")) spGrow(t);
  });
  document.addEventListener("click", function (e) {
    var fu = e.target.closest && e.target.closest("[data-fu]");
    if (fu) {
      e.preventDefault();
      fuAct(fu.dataset.fu, fu.dataset.fid);
      return;
    }
    var tr = e.target.closest && e.target.closest("[data-tr],[data-tx]");
    if (tr) {
      e.preventDefault();
      var tid = tr.dataset.tr || tr.dataset.tx,
        tn = AG.notesAll.filter(function (x) {
          return x.id === tid;
        })[0];
      if (tn) {
        if (tr.dataset.tr) runSend(tn);
        else {
          AG.notesAll = AG.notesAll.filter(function (x) {
            return x !== tn;
          });
          tmpRefresh();
        }
      }
      return;
    }
    var czz = e.target.closest && e.target.closest("[data-czz]");
    if (czz) {
      e.preventDefault();
      var cc = lsg("ag_cz") || "m";
      try {
        localStorage.setItem("ag_cz", { s: "m", m: "l", l: "s" }[cc] || "m");
      } catch (x) {}
      render();
      return;
    }
    var czh = e.target.closest && e.target.closest("[data-czh]");
    if (czh) {
      e.preventDefault();
      try {
        localStorage.setItem("ag_ch", czh.dataset.czh);
      } catch (x) {}
      render();
      return;
    }
    var sbz = e.target.closest && e.target.closest("[data-sbz]");
    if (sbz) {
      e.preventDefault();
      var cz = lsg("ag_sbz") || "m";
      try {
        localStorage.setItem("ag_sbz", { s: "m", m: "l", l: "s" }[cz] || "m");
      } catch (x) {}
      render();
      return;
    }
    var sbt = e.target.closest && e.target.closest("[data-sbt]");
    if (sbt) {
      e.preventDefault();
      try {
        localStorage.setItem("ag_sb", sbt.dataset.sbt);
      } catch (x) {}
      render();
      return;
    }
    var nx = e.target.closest && e.target.closest("[data-nxt]");
    if (nx) {
      e.preventDefault();
      try {
        localStorage.setItem("ag_nx", nx.dataset.nxt);
      } catch (x) {}
      render();
      return;
    }
    var a = e.target.closest && e.target.closest("[data-lb]");
    if (!a) return;
    e.preventDefault();
    lbRot(0, true);
    AG.lbPath = a.dataset.lp || "";
    AG.lbLead = a.dataset.ll || "";
    $("lbp").hidden = !AG.lbPath;
    $("lbi").src = a.dataset.lb;
    $("lbd").href = dlUrl(a.dataset.lb, a.dataset.nm);
    $("lbx").showModal();
  });
  AG.lbPath = "";
  AG.lbLead = "";
  AG.lbDeg = 0;
  $("lbx").addEventListener("click", function (e) {
    var tg = e.target.closest && e.target.closest("#lbl,#lbr,#lbp");
    if (tg && tg.id === "lbp") {
      e.stopPropagation();
      var lp = AG.lbPath,
        ll = AG.lbLead;
      $("lbx").close();
      pdOpen(ll);
      pdExtract(lp);
      return;
    }
    if (tg) {
      e.stopPropagation();
      lbRot(tg.id === "lbl" ? -90 : 90);
      return;
    }
    if (e.target.closest && e.target.closest("#lbd")) return;
    $("lbx").close();
  });
  document.addEventListener("keydown", function (e) {
    if (!$("lbx").open) return;
    if (e.key === "r" || e.key === "R" || e.key === "ArrowRight") lbRot(90);
    else if (e.key === "ArrowLeft") lbRot(-90);
  });
  $("lbx").addEventListener("close", function () {
    $("lbi").removeAttribute("src");
  });
}

export function init3() {
  AG.spId = null;
  AG.spCnt = 0;
  AG.spMode = null;
  AG.waFile = null;
  AG.DIS = (function () {
    try {
      return JSON.parse(localStorage.getItem("ag_dis") || "{}") || {};
    } catch (e) {
      return {};
    }
  })();
}

export function init4() {
  AG.ZR = null;
  AG.EMOG = 0;
  document.addEventListener("click", function (e) {
    var el = e.target;
    if (!el || !el.closest) return;
    if (!el.closest("#rxp") && !el.closest("[data-wr=react]")) {
      var r = $("rxp");
      if (r) r.hidden = true;
    }
    if (!el.closest("#emop,#tpp,[data-wemo],[data-wtpl]")) popClose("");
  });
}

export function init5() {
  AG.tmpN = 0;
  $("sp").onclick = function (e) {
    var t = e.target.closest("button,[data-sx],[data-qr]");
    if (!t) return;
    if (t.dataset.dis) {
      dismissBox(t);
      return;
    }
    if (t.dataset.wr) {
      waAct(t);
      return;
    }
    if (t.dataset.wemo) {
      emoAct(t.dataset.wemo);
      return;
    }
    if (t.dataset.wem) {
      emoPut(t.dataset.wem);
      return;
    }
    if (t.dataset.wfmt) {
      fmtWrap(t.dataset.wfmt);
      return;
    }
    if (t.dataset.wmic) {
      if (REC.mr) recDone(true);
      else recStart();
      return;
    }
    if (t.dataset.wrec) {
      recDone(t.dataset.wrec === "send");
      return;
    }
    if (t.dataset.wtpl) {
      tplAct(t.dataset.wtpl);
      return;
    }
    if (ixClick(t)) return;
    if (t.dataset.au) {
      asAct(t);
      return;
    }
    if (t.dataset.sx === "close") {
      closeSide();
      render();
      return;
    }
    if (t.dataset.sx === "log") {
      var _ll = AG.leads.filter(function (x) {
        return x.id === AG.spId;
      })[0];
      alOpen(_ll ? _ll.name : "");
      return;
    }
    if (t.dataset.vtr) {
      VTRY[t.dataset.vtr] = 0;
      AG.VTOFF = false;
      vtGo(t.dataset.vtr);
      spR();
      return;
    }
    if (t.dataset.rg) {
      regAct(t.dataset.rg, t.dataset.rid || "", AG.spId);
      return;
    }
    if (t.dataset.rgx === "open") {
      regOpen();
      return;
    }
    if (t.dataset.qbt) {
      qbTog(t.dataset.qbt);
      return;
    }
    if (t.dataset.qbl) {
      var lb = $("qb_bag");
      if (lb) {
        lb.value = t.dataset.qbl;
        qbPv();
      }
      return;
    }
    if (t.dataset.pnr) {
      pfToggle();
      return;
    }
    if (t.dataset.pfx) {
      pfAct(t.dataset.pfx);
      return;
    }
    if (t.dataset.qb) {
      qbToggle();
      return;
    }
    if (t.dataset.qbx) {
      qbAct(t.dataset.qbx);
      return;
    }
    if (t.dataset.pi) {
      piAct(t.dataset.pi, AG.spId);
      return;
    }
    if (t.dataset.sf) {
      sfAct(t.dataset.sf);
      return;
    }
    if (t.dataset.sx === "exp") {
      var id = AG.spId;
      closeSide();
      render();
      openView(id);
      return;
    }
    if (t.dataset.loc) {
      sendLoc();
      return;
    }
    if (t.dataset.qrt) {
      var q = $("qrp");
      q.hidden = !q.hidden;
      if (!q.hidden) {
        qrR();
        qrLoad();
      }
      return;
    }
    if (t.dataset.qrx) {
      var xid = t.dataset.qrx;
      AG.sb
        .from("quick_replies")
        .delete()
        .eq("id", xid)
        .then(function () {
          qrLoad();
        });
      return;
    }
    if (t.dataset.qra) {
      ask(
        "Write the new quick reply. Use {name} for the client's first name.",
        { input: 1, ok: "Save", ph: "Hello {name}, ..." },
        function (v) {
          v = (v || "").trim();
          if (!v) return;
          AG.sb
            .from("quick_replies")
            .insert({ title: v.slice(0, 28), text: v })
            .then(function (r) {
              if (r.error) toast("Could not save");
              else qrLoad();
            });
        }
      );
      return;
    }
    var qi = t.closest && t.closest("[data-qr]");
    if (qi) {
      qrUse(qi.dataset.qr);
      return;
    }
    if (t.dataset.pin) {
      togglePin(t.dataset.pin);
      return;
    }
    if (t.dataset.wfx) {
      AG.waFile = null;
      spR();
      return;
    }
    if (t.dataset.sm) {
      AG.spMode = t.dataset.sm;
      spR();
      var ii = $("ni_" + AG.spId);
      if (ii && !ii.disabled) ii.focus();
      return;
    }
    if (t.dataset.na) {
      AG.spCnt = -1;
      if (AG.spMode === "wa") {
        sendWa();
        return;
      }
    }
    viewAct(t);
  };
  $("sp").onchange = function (e) {
    var t = e.target;
    if (t.dataset && t.dataset.pf) {
      setPend(t.dataset.pf, t.files[0]);
      t.value = "";
    }
    if (t.dataset && t.dataset.wf) {
      var f = t.files[0];
      t.value = "";
      if (!f) return;
      var why = waFileOk(f);
      if (why) {
        toast(why);
        return;
      }
      AG.waFile = f;
      spR();
      var ii = $("ni_" + AG.spId);
      if (ii) ii.focus();
    }
  };
  AG.ENT_COARSE = false;
  try {
    AG.ENT_COARSE = !!(window.matchMedia && matchMedia("(pointer:coarse)").matches);
  } catch (e) {}
  AG.ENT_W = AG.ENT_COARSE ? "Enter = new line, Send button = send." : "Enter = send, Shift+Enter = new line.";
  AG.ENT_N = AG.ENT_COARSE ? "Enter = new line, Add button = add." : "Enter = add, Shift+Enter = new line.";
  $("sp").onkeydown = function (e) {
    var t = e.target;
    if (e.key !== "Enter" || e.isComposing || e.keyCode === 229 || !t.hasAttribute || !t.hasAttribute("data-ni")) return;
    var go = e.ctrlKey || e.metaKey || (!e.shiftKey && !e.altKey && !AG.ENT_COARSE);
    if (!go) return;
    e.preventDefault();
    AG.spCnt = -1;
    if (AG.spMode === "wa") sendWa();
    else addNote(t.id.slice(3));
  };
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && AG.spId && !document.querySelector("dialog[open]")) {
      closeSide();
      render();
    }
  });
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-wacall],[data-wap]");
    if (!b || !window.WACall) return;
    if (b.dataset.wacall) WACall.call(b.dataset.wacall, b.dataset.wan || "");
    else WACall.requestPermission(b.dataset.wap);
  });
}
