// leads.js  (generated from the original single-file CRM; see REFACTOR-MAP.md)
import { AG } from "./state.js";
import { $, RC, SC, esc, ns, open, pend, sc, staffList, today } from "./utils.js";
import { lsSave, lsg, upImg } from "./services/storage.js";
import { adm } from "./services/permissions.js";
import { toast } from "./components/toast.js";
import { ask } from "./components/modal.js";
import { chartR } from "./reports.js";
import { csv } from "./components/tables.js";
import { fixPhone, spGrow } from "./components/forms.js";
import { mediaH, spR } from "./whatsapp.js";
import { waitingReply } from "./notifications.js";
import { tlLabel } from "./navigation.js";
import { finBlock, pfmt } from "./services/api.js";
import { actSort, boardR } from "./dashboard.js";
import { evLog, piOf, regCapture, regScan } from "./ticketing.js";

const ICO = {
  "Missed Call":
    '<path d="M16 2l6 6M22 2l-6 6"/><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>',
  "Quote Sent": '<path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4 20-7z"/>',
  "PNR Hold": '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  "Ticket Issued": '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  "Date Change":
    '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  Cancelled: '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6M9 9l6 6"/>'
};

export function badge(st) {
  var i = ICO[st];
  return (
    '<span class="tag ' +
    sc(st) +
    '">' +
    (i
      ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        i +
        "</svg>"
      : "") +
    esc(st) +
    "</span>"
  );
}

export function hidden(l) {
  return !!l.closed || l.status === "Info" || l.status === "Cancelled";
}

export function done(l) {
  return l.status === "Issued" || l.status === "Payment received" || l.status === "Ticket Issued";
}

export function ckey(l) {
  var p = String(l.phone || "")
    .replace(/\D/g, "")
    .slice(-10);
  return p.length >= 6 ? p : "id" + l.id;
}

function buildC() {
  AG.cmap = {};
  AG.leads.forEach(function (l) {
    var k = ckey(l),
      c = AG.cmap[k] || (AG.cmap[k] = { calls: 0, issued: 0, ids: [] });
    c.calls++;
    if (done(l)) c.issued++;
    c.ids.push(l.id);
  });
}

export function cstat(l) {
  var c = AG.cmap[ckey(l)] || { calls: 1, issued: done(l) ? 1 : 0, ids: [l.id] };
  var pct = c.calls ? Math.round((c.issued * 100) / c.calls) : 0;
  var r =
    c.calls < 3
      ? [0, "#8b93a3", "New client"]
      : RC.filter(function (x) {
          return pct >= x[0];
        })[0];
  return { calls: c.calls, issued: c.issued, pct: pct, color: r[1], label: r[2], ids: c.ids };
}

export function rstyle(c) {
  return "background:" + c + ";color:" + (c === "#e6c200" ? "#000" : "#fff");
}

function rbadge(l) {
  var s = cstat(l);
  return ' <span class="rt" style="' + rstyle(s.color) + '" title="' + s.label + '">' + s.issued + "/" + s.calls + "</span>";
}

function crow(l) {
  var s = cstat(l);
  return (
    '<div class="vr"><span>Client rating</span><b><span class="rt" style="' +
    rstyle(s.color) +
    '">' +
    s.label +
    " \u00b7 " +
    s.issued +
    " of " +
    s.calls +
    " calls issued</span></b></div>"
  );
}

function steps(l) {
  var S = [
    ["Call received", l.created, "", true],
    [
      "PNR created",
      l.pnrAt,
      l.tlimit ? "valid till " + l.tlimit.replace("T", " ") : "",
      !!l.pnrAt || l.status === "PNR created" || l.status === "PNR Hold" || done(l)
    ],
    ["Ticket issued", l.issuedAt, "", done(l)],
    ["Payment received", l.paidAt, "", l.status === "Payment received"]
  ];
  return (
    '<div style="margin-top:8px">' +
    S.map(function (x) {
      return (
        '<div class="stp' +
        (x[3] ? " ok" : "") +
        '"><span>' +
        (x[3] ? "\u2713" : "\u25CB") +
        "</span><div>" +
        x[0] +
        (x[2] ? " <small>(" + esc(x[2]) + ")</small>" : "") +
        '<small style="display:block">' +
        (x[1] ? esc(ntime(x[1])) : x[3] ? "" : "pending") +
        "</small></div></div>"
      );
    }).join("") +
    "</div>"
  );
}

function hist(l) {
  var s = cstat(l);
  var o = AG.leads
    .filter(function (x) {
      return s.ids.indexOf(x.id) > -1 && x.id !== l.id;
    })
    .sort(function (a, b) {
      return (b.created || 0) - (a.created || 0);
    });
  if (!o.length) return "";
  return (
    '<h4 style="margin:14px 0 4px">All calls from this client (' +
    (o.length + 1) +
    ")</h4>" +
    o
      .map(function (x) {
        var ns = notesOf(x);
        return (
          '<div class="hc"><div style="display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap"><div><b>' +
          esc(x.created ? new Date(x.created).toLocaleDateString() : "") +
          "</b>" +
          (x.pnr ? " · PNR " + esc(x.pnr) : "") +
          (x.takenBy ? " · " + esc(x.takenBy) : "") +
          "</div><div>" +
          badge(x.status) +
          ' <button class="btn s" data-go="' +
          esc(x.id) +
          '">Open</button></div></div>' +
          (ns.length
            ? ns
                .map(function (n) {
                  return (
                    '<div class="nt">' +
                    mediaH(n) +
                    esc(n.text) +
                    "<small><span>" +
                    esc(n.by ? AG.names[n.by] || "team member" : "") +
                    (n.at ? " · " + esc(ntime(n.at)) : "") +
                    "</span></small></div>"
                  );
                })
                .join("")
            : '<div class="m">No notes.</div>') +
          "</div>"
        );
      })
      .join("")
  );
}

export function nextBox(l) {
  var id = esc(l.id),
    st = l.status,
    lab,
    btn;
  if (l.closed) {
    lab = "This lead is closed.";
    btn = '<button class="btn g" data-ro="' + id + '">Reopen</button>';
  } else if (st === "Info" || st === "Cancelled") {
    lab = st + " – no booking in progress.";
    btn = '<button class="btn g" data-sn="' + id + '">Reopen as New query</button>';
  } else if (st === "Payment received") {
    lab = "Payment received. Last step: close the lead.";
    btn = '<button class="btn g" data-cl="' + id + '">Close lead</button>';
  } else if (st === "Issued" || st === "Ticket Issued") {
    lab = "Ticket issued. Next step: payment.";
    btn = '<button class="btn g" data-vp="' + id + '">Payment received</button>';
  } else if (st === "PNR created" || st === "PNR Hold") {
    lab = "PNR is ready. Next step: issue the ticket.";
    btn = '<button class="btn g" data-vi="' + id + '">Ticket issued</button>';
  } else if (st === "Payment to confirm") {
    lab = "Client says payment is done. Next step: check the bank, then mark it received.";
    btn = '<button class="btn g" data-vp="' + id + '">Payment received</button>';
  } else if (st === "Follow-up") {
    lab = "No reply for 24 hours. Next step: send a polite follow-up" + (l.sug ? " (AI draft is ready below the chat)." : ".");
    btn = '<button class="btn g" data-fu="use" data-fid="' + id + '">Use follow-up</button>';
  } else if (st === "Document Received") {
    lab = "Passport / ID received. Next step: create the PNR (PNR number and time limit).";
    btn = '<button class="btn g" data-vn="' + id + '">Create PNR</button>';
  } else if (st === "Ready to Issue") {
    lab = "Client accepted the fare. Next step: create the PNR (PNR number and time limit).";
    btn = '<button class="btn g" data-vn="' + id + '">Create PNR</button>';
  } else if (
    AG.CFG.stages.some(function (s) {
      return s.n === st;
    })
  ) {
    lab = "Stage: " + st + ". When this step is done, move the card on the board (drag it) or edit the lead.";
    btn = '<button class="btn g" data-ve="' + id + '">Edit lead</button>';
  } else {
    lab = "Next step: create the PNR (PNR number and time limit).";
    btn = '<button class="btn g" data-vn="' + id + '">Create PNR</button>';
  }
  if (lsg("ag_nx") === "1")
    return '<div class="nxm"><button class="btn s" data-nxt="0" title="Show the next-step bar again">&#9656; Next step</button></div>';
  return (
    '<div class="nx"><div><small>NEXT STEP</small><div>' +
    esc(lab) +
    "</div></div>" +
    btn +
    '<button class="nxx" data-nxt="1" title="Hide this bar" aria-label="Hide next step">&times;</button></div>'
  );
}

function cbanner() {
  var el = $("cb"),
    q = $("q").value.replace(/\D/g, "");
  el.innerHTML = "";
  if (q.length < 4) return;
  var seen = {},
    out = [];
  AG.leads.forEach(function (l) {
    var k = ckey(l);
    if (seen[k]) return;
    if (
      String(l.phone || "")
        .replace(/\D/g, "")
        .indexOf(q) > -1
    ) {
      seen[k] = 1;
      out.push(l);
    }
  });
  el.innerHTML = out
    .slice(0, 3)
    .map(function (l) {
      var s = cstat(l);
      return (
        '<div class="cb" style="' +
        rstyle(s.color) +
        '"><b>' +
        esc(l.name) +
        "</b> \u00b7 " +
        esc(l.phone) +
        "<br>" +
        esc(s.label) +
        " \u00b7 " +
        s.issued +
        " of " +
        s.calls +
        " calls issued (" +
        s.pct +
        "%)</div>"
      );
    })
    .join("");
}

export function stampSt(d, o) {
  var t = Date.now(),
    st = d.status;
  o = o || {};
  if (o.status !== undefined && o.status !== st) {
    d.stLock = t;
    d.review = false;
  }
  if ((st === "PNR created" || st === "PNR Hold") && !o.pnrAt) d.pnrAt = t;
  if ((st === "Issued" || st === "Payment received" || st === "Ticket Issued") && !o.issuedAt) d.issuedAt = t;
  if (st === "Payment received" && !o.paidAt) d.paidAt = t;
}

export function notesOf(l) {
  var a = AG.notesAll
    .filter(function (n) {
      return n.leadId === l.id;
    })
    .sort(function (x, y) {
      return (x.at || 0) - (y.at || 0);
    });
  if (l.notes) a.unshift({ id: "old", text: l.notes, at: l.created, legacy: true });
  return a;
}

export function pvh(k) {
  var p = pend[k];
  return p
    ? '<div class="nt"><img class="shot" src="' +
        esc(p.data) +
        '"><small><span>Screenshot ready</span><button data-pr="' +
        esc(k) +
        '">Remove</button></small></div>'
    : "";
}

export function fpv() {
  var e = $("fpv");
  if (e) e.innerHTML = pvh("form");
}

export function setPend(k, file) {
  if (!file) return;
  if (file.size > 15728640) {
    toast("Image too large (max 15 MB)");
    return;
  }
  var r = new FileReader();
  r.onload = function () {
    pend[k] = { file: file, data: r.result };
    if (k === "form") fpv();
    else render();
  };
  r.readAsDataURL(file);
}

export function shrink(file) {
  return new Promise(function (res, rej) {
    var r = new FileReader();
    r.onload = function () {
      var im = new Image();
      im.onload = function () {
        var m = 1400,
          k = Math.min(1, m / Math.max(im.width, im.height)),
          c = document.createElement("canvas");
        c.width = Math.round(im.width * k);
        c.height = Math.round(im.height * k);
        c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
        res(c.toDataURL("image/jpeg", 0.72));
      };
      im.onerror = rej;
      im.src = r.result;
    };
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}

export const imgc = {};

export function pushNote(id, v, p, done) {
  var n = { leadId: id, text: v || "", at: Date.now() };
  if (AG.me) n.by = AG.me;
  return (p ? upImg(p, id) : Promise.resolve({}))
    .then(function (x) {
      if (x.img) n.img = x.img;
      if (AG.ncoll) return AG.ncoll.add(n);
      n.id = "n" + Date.now().toString(36);
      AG.notesAll.push(n);
      try {
        localStorage.setItem("notes_v1", JSON.stringify(AG.notesAll));
      } catch (e) {}
    })
    .then(function () {
      if (done) done();
      render();
    })
    .catch(function (e) {
      $("note").textContent =
        e && e.message === "noassets"
          ? "Image upload is not available for your access level."
          : "Could not save note/screenshot: " + ((e && e.message) || "unknown error");
    });
}

export function setSt(id, st, force) {
  var l =
    AG.leads.filter(function (x) {
      return x.id === id;
    })[0] || {};
  var isIs = st === "Issued" || st === "Ticket Issued";
  if (isIs && !force && l.id && l.status !== "Issued" && l.status !== "Ticket Issued") {
    var ck = piOf(l);
    if (!ck.all) {
      var miss = [!ck.pp.ok && "passport", !ck.pay.ok && "payment", !ck.dt.ok && "dates / sector / baggage"].filter(Boolean).join(", ");
      ask("Pre-issue checklist is not complete (" + miss + "). Issue the ticket anyway?", { ok: "Issue anyway" }, function () {
        setSt(id, st, true);
      });
      return false;
    }
  }
  if (l.id && l.status !== st) {
    if (isIs) {
      evLog("ticket", l, "Ticket issued" + (force ? " · checklist skipped" : ""));
      regCapture(l);
    }
    if (st === "Payment received") {
      evLog("pay", l, "Payment marked as received");
      setTimeout(function () {
        try {
          regScan();
        } catch (e) {}
      }, 1800);
    }
  }
  var u = { status: st, upd: Date.now() };
  if (AG.me) u.by = AG.me;
  stampSt(u, l);
  if (AG.coll) {
    AG.coll
      .doc(id)
      .update(u)
      .catch(function () {
        $("note").textContent = "Could not update status (view-only access?)";
      });
  } else {
    Object.assign(l, u);
    lsSave();
    render();
  }
}

export function setClosed(id, v, cv) {
  var l =
    AG.leads.filter(function (x) {
      return x.id === id;
    })[0] || {};
  var u = { closed: v, upd: Date.now() };
  if (AG.me) u.by = AG.me;
  if (AG.coll) {
    AG.coll
      .doc(id)
      .update(u)
      .catch(function () {
        $("note").textContent = "Could not update lead (view-only access?)";
      });
  } else {
    Object.assign(l, u);
    lsSave();
    render();
  }
  if (v && cv && $("vd").open) $("vd").close();
}

export function openView(id) {
  AG.viewId = id;
  $("vd").showModal();
  renderView();
}

function bub(n, l) {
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
    return (
      '<div class="nt waout tmp ' +
      n.tmp +
      '">' +
      esc(n.text) +
      "<small><span>" +
      esc(AG.names[n.by] || "") +
      " \u00b7 " +
      esc(ntime(n.at)) +
      " \u00b7 </span>" +
      st +
      "</small></div>"
    );
  }
  var wa = String(n.text || "").indexOf("WhatsApp \u2199") === 0,
    wo = String(n.text || "").indexOf("WhatsApp \u2197") === 0;
  return (
    '<div class="nt' +
    (wa ? " wain" : wo ? " waout" : "") +
    '">' +
    mediaH(n) +
    esc(n.text) +
    "<small><span>" +
    esc(n.by ? AG.names[n.by] || "team member" : wa || wo ? "WhatsApp" : "") +
    (n.at ? " · " + esc(ntime(n.at)) : "") +
    "</span>" +
    (adm() ? '<button data-nd="' + esc(n.id) + '" data-nl="' + esc(l.id) + '">Delete</button>' : "") +
    "</small></div>"
  );
}

export function renderView() {
  var d = $("vd");
  if (!AG.viewId || !d.open) return;
  var l = AG.leads.filter(function (x) {
    return x.id === AG.viewId;
  })[0];
  if (!l) {
    d.close();
    return;
  }
  var row = function (a, b) {
    return b ? '<div class="vr"><span>' + a + "</span><b>" + esc(b) + "</b></div>" : "";
  };
  var ex = l.tlimit && new Date(l.tlimit) <= new Date() && !done(l),
    sc_ = cstat(l);
  var top =
    '<div class="vtop"><button class="btn s" data-vc="1">← Back to leads</button><div style="min-width:0"><h3 style="margin:0">' +
    esc(l.name) +
    '</h3><div class="m">' +
    esc(l.phone || "") +
    (l.assignee ? " · Assigned: " + esc(l.assignee) : "") +
    '</div></div><div style="margin-left:auto;text-align:right">' +
    badge(l.status) +
    '<div style="margin-top:4px"><span class="rt" style="' +
    rstyle(sc_.color) +
    '">' +
    sc_.label +
    " · " +
    sc_.issued +
    " of " +
    sc_.calls +
    " calls issued</span></div></div></div>";
  var left =
    nextBox(l) +
    steps(l) +
    row("Call taken by", l.takenBy) +
    finBlock(l) +
    row("Lead", l.closed ? "Closed (hidden from list)" : "") +
    row("Phone", l.phone) +
    row("PNR", l.pnr) +
    row("Time limit", l.tlimit ? l.tlimit.replace("T", " ") + (ex ? " (expired)" : "") : "") +
    row("Follow-up", l.fdate) +
    row("Created by", l.cby ? AG.names[l.cby] || "team member" : "") +
    row("Last edit", l.by ? (AG.names[l.by] || "team member") + (l.upd ? " · " + ntime(l.upd) : "") : "") +
    '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">' +
    (l.phone
      ? '<a class="btn s" href="tel:' +
        esc(l.phone) +
        '" style="text-decoration:none">Call</a><button class="btn s" data-wa="' +
        esc(l.id) +
        '">WhatsApp</button>'
      : "") +
    '<button class="btn s" data-ve="' +
    esc(l.id) +
    '">Edit</button>' +
    (adm() ? '<button class="btn s" data-vx="' + esc(l.id) + '">Delete</button>' : "") +
    "</div>";
  var calls = AG.leads
    .filter(function (x) {
      return sc_.ids.indexOf(x.id) > -1;
    })
    .sort(function (a, b) {
      return (a.created || 0) - (b.created || 0);
    });
  var right =
    '<h4 style="margin:0 0 4px">Conversation with this client (' +
    calls.length +
    " call" +
    (calls.length > 1 ? "s" : "") +
    ')</h4><div class="m">Oldest at top, newest at bottom.</div>';
  calls.forEach(function (x) {
    var cur = x.id === l.id,
      ns = notesOf(x);
    right +=
      '<div class="hc' +
      (cur ? " cur" : "") +
      '"><div style="display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap"><div><b>' +
      esc(x.created ? ntime(x.created) : "") +
      "</b>" +
      (x.pnr ? " · PNR " + esc(x.pnr) : "") +
      (x.takenBy ? " · Call: " + esc(x.takenBy) : "") +
      "</div><div>" +
      badge(x.status) +
      " " +
      (cur ? '<span class="m">Viewing</span>' : '<button class="btn s" data-go="' + esc(x.id) + '">Open this call</button>') +
      "</div></div>" +
      (ns.length
        ? ns
            .map(function (n) {
              return bub(n, x);
            })
            .join("")
        : '<div class="m" style="margin-top:6px">No notes in this call.</div>') +
      (cur
        ? pvh(x.id) +
          '<div class="nadd"><input data-ni id="ni_' +
          esc(x.id) +
          '" placeholder="Write a note for this call (paste screenshot with Ctrl+V)"><label class="btn s">Image<input type="file" accept="image/*" hidden data-pf="' +
          esc(x.id) +
          '"></label><button class="btn" data-na="' +
          esc(x.id) +
          '">Add</button></div>'
        : "") +
      "</div>";
  });
  $("vb").innerHTML = top + '<div class="vgrid"><div class="vcl">' + left + '</div><div class="vcr">' + right + "</div></div>";
}

export function ntime(t) {
  return t ? new Date(t).toLocaleString() : "";
}

function nb(l) {
  var ns = notesOf(l),
    o = open[l.id],
    h = '<div class="act"><button data-nt="' + esc(l.id) + '">' + (o ? "Hide notes" : "Notes") + " (" + ns.length + ")</button></div>";
  if (!o) {
    if (ns.length) {
      var last = ns[ns.length - 1];
      h +=
        '<div class="m">Latest: ' +
        esc(last.text ? (last.text.length > 90 ? last.text.slice(0, 90) + "\u2026" : last.text) : last.img ? "[Screenshot]" : "") +
        "</div>";
    }
    return h;
  }
  ns.forEach(function (n) {
    h +=
      '<div class="nt">' +
      esc(n.text) +
      "<small><span>" +
      esc(n.by ? AG.names[n.by] || "team member" : "") +
      (n.at ? " \u00b7 " + esc(ntime(n.at)) : "") +
      '</span><button data-nd="' +
      esc(n.id) +
      '" data-nl="' +
      esc(l.id) +
      '">Delete</button></small></div>';
  });
  h +=
    '<div class="nadd"><input data-ni id="ni_' +
    esc(l.id) +
    '" placeholder="Write a new note\u2026"><button class="btn" data-na="' +
    esc(l.id) +
    '">Add</button></div>';
  return h;
}

export function addNote(id) {
  var i = $("ni_" + id),
    v = i && i.value.trim(),
    p = pend[id];
  if (!v && !p) return;
  pushNote(id, v, p, function () {
    if (i) {
      i.value = "";
      spGrow(i);
    }
    delete pend[id];
  });
}

export function delNote(id, lid) {
  if (!adm()) return;
  ask("Delete this note?", { ok: "Delete" }, function () {
    delNote2(id, lid);
  });
}

function delNote2(id, lid) {
  if (id === "old") {
    if (AG.coll)
      AG.coll
        .doc(lid)
        .update({ notes: "" })
        .catch(function () {});
    else {
      AG.leads.forEach(function (l) {
        if (l.id === lid) l.notes = "";
      });
      lsSave();
      render();
    }
    return;
  }
  if (AG.ncoll) {
    AG.ncoll
      .doc(id)
      .delete()
      .catch(function () {
        $("note").textContent = "Could not delete note";
      });
  } else {
    AG.notesAll = AG.notesAll.filter(function (n) {
      return n.id !== id;
    });
    try {
      localStorage.setItem("notes_v1", JSON.stringify(AG.notesAll));
    } catch (e) {}
    render();
  }
}

export function render() {
  try {
    document.body.dataset.v = AG.view;
  } catch (e) {}
  try {
    $("mchk").hidden = !AG.isAdmin;
    $("maid").hidden = !AG.isAdmin;
    $("mbc").hidden = !AG.isAdmin;
    $("bcb").hidden = !AG.isAdmin;
  } catch (e) {}
  buildC();
  var keep = {},
    fid = document.activeElement && document.activeElement.id;
  document.querySelectorAll("[data-ni],[data-keep]").forEach(function (i) {
    keep[i.id] = i.value;
  });
  render0();
  boardR();
  chartR();
  cbanner();
  renderView();
  spR();
  for (var k in keep) {
    var e = document.getElementById(k);
    if (e) {
      e.value = keep[k];
      if (e.tagName === "TEXTAREA") spGrow(e);
    }
  }
  if (fid) {
    var f = document.getElementById(fid);
    if (f && (f.hasAttribute("data-ni") || f.hasAttribute("data-keep"))) f.focus();
  }
}

function matchF(l, f) {
  if (f === "Issued") return l.status === "Issued" || l.status === "Ticket Issued";
  if (f === "__un") return waitingReply(l);
  if (f === "__fu") return !!(l.fdate && l.fdate <= today() && !done(l));
  if (f === "__tl") return !!(l.tlimit && !done(l) && new Date(l.tlimit) <= new Date(Date.now() + 864e5));
  return l.status === f;
}

function render0() {
  var q = $("q").value.toLowerCase(),
    f = $("f").value,
    t = today();
  var c = { New: 0, Contacted: 0, "Follow-up": 0, Won: 0, Lost: 0 },
    tl = 0,
    due = 0,
    soon = new Date(Date.now() + 864e5);
  AG.leads.forEach(function (l) {
    c[ns(l.status)] = (c[ns(l.status)] || 0) + 1;
    if (l.tlimit && !done(l) && new Date(l.tlimit) <= soon) tl++;
    if (l.fdate && l.fdate <= t && !done(l)) due++;
  });
  $("stats").innerHTML = [
    ["Total", AG.leads.length, "Total"],
    ["New query", c["New query"] || 0, "New query"],
    ["Quote Sent", c["Quote Sent"] || 0, "Quote Sent"],
    ["Follow-up", c["Follow-up"] || 0, "Follow-up"],
    ["Ready to Issue", c["Ready to Issue"] || 0, "Ready to Issue"],
    ["Document received", c["Document Received"] || 0, "Document Received"],
    ["PNR created", c["PNR created"] || 0, "PNR created"],
    ["Payment to confirm", c["Payment to confirm"] || 0, "Payment to confirm"],
    ["Waiting for confirmation", c["Waiting client"] || 0, "Waiting client"],
    ["Payment received", c["Payment received"] || 0, "Payment received"],
    ["Ticket issued", (c.Issued || 0) + (c["Ticket Issued"] || 0), "Issued"],
    ["VOID / issue", c["VOID / issue"] || 0, "VOID / issue"],
    ["Reissue", c["Date Change"] || 0, "Date Change"],
    ["Follow up", due, "Follow-up due"],
    ["Time limit (24h)", tl, "Time limit (24h)"]
  ]
    .concat(
      AG.CFG.stages.map(function (s) {
        return [s.n, c[s.n] || 0, s.n];
      })
    )
    .concat(AG.isAdmin ? [["Total profit", pfmt(), "Total profit"]] : [])
    .map(function (x) {
      var fv = { Total: "", "Follow-up due": "__fu", "Time limit (24h)": "__tl", "Total profit": null }[x[2]];
      if (fv === undefined) fv = x[2];
      return (
        '<div class="st' +
        (fv === null ? "" : " stc") +
        '"' +
        (fv === null ? "" : ' data-sf="' + esc(fv) + '" title="Open this list"') +
        '><span><i style="background:' +
        (SC[x[2] || x[0]] || "#98a2b3") +
        '"></i>' +
        x[0] +
        "</span><b>" +
        esc(x[1]) +
        "</b></div>"
      );
    })
    .join("");
  var rows = AG.leads.filter(function (l) {
    if (f === "__hidden") {
      if (!hidden(l)) return false;
    } else {
      if (hidden(l) && !q && f !== "Info" && f !== "Cancelled") return false;
      if (f && !matchF(l, f)) return false;
    }
    var qd = q.replace(/\D/g, "");
    return (
      !q ||
      [l.name, l.phone, l.pnr, l.assignee].join(" ").toLowerCase().indexOf(q) > -1 ||
      (qd.length >= 4 &&
        String(l.phone || "")
          .replace(/\D/g, "")
          .indexOf(qd) > -1)
    );
  });
  actSort(rows);
  var seenK = {};
  rows = rows.filter(function (l) {
    var k = ckey(l);
    if (seenK[k]) return false;
    seenK[k] = 1;
    return true;
  });
  $("list").innerHTML = rows.length
    ? '<div class="tbl2"><table class="tt"><tr><th>Client</th><th>Status</th><th>Assigned</th><th>Calls</th><th>Updated</th></tr>' +
      rows
        .map(function (l) {
          var tlo = l.tlimit && new Date(l.tlimit) <= new Date() && !done(l);
          return (
            '<tr data-card="' +
            esc(l.id) +
            '" style="cursor:pointer;box-shadow:inset 4px 0 0 ' +
            cstat(l).color +
            '"><td><b>' +
            esc(l.name) +
            "</b> " +
            rbadge(l) +
            '<div class="m">' +
            esc([l.phone, l.pnr ? "PNR " + l.pnr : ""].filter(Boolean).join(" \u00b7 ")) +
            (tlo ? ' <span class="btag red">PNR expired</span>' : "") +
            "</div></td><td>" +
            badge(l.status) +
            "</td><td>" +
            esc(l.assignee || "") +
            "</td><td>" +
            cstat(l).calls +
            '</td><td style="white-space:nowrap">' +
            esc(ntime(l.upd || l.created || 0)) +
            "</td></tr>"
          );
        })
        .join("") +
      "</table></div>"
    : '<div class="empty">No leads here. Tap \u201c+ New lead\u201d.</div>';
}

export function openForm(l) {
  l = l || {};
  AG.editId = l.id || null;
  $("dt").textContent = l.id ? "Edit lead" : "New lead";
  $("fn").value = l.name || "";
  $("fp").value = l.phone || "";
  try {
    var _c = lsg("wa_cc") || "39";
    if ($("fcc").querySelector('option[value="' + _c + '"]')) $("fcc").value = _c;
  } catch (e) {}
  $("fpn").value = l.pnr || "";
  $("fnt").value = "";
  $("fst").value = ns(l.status);
  tlLabel();
  delete pend.form;
  fpv();
  $("ftl").value = l.tlimit || "";
  (function () {
    var h = '<option value="">\u2014 Unassigned \u2014</option>',
      sel = "";
    AG.pls
      .filter(function (x) {
        return x.active;
      })
      .forEach(function (x) {
        h += '<option value="' + esc(x.id) + '">' + esc((x.full_name || x.email) + (x.code ? " (" + x.code + ")" : "")) + "</option>";
        if (l.assigneeId === x.id || (!l.assigneeId && l.assignee && l.assignee === (x.full_name || x.email))) sel = x.id;
      });
    if (!sel && l.assignee) {
      h += '<option value="txt:' + esc(l.assignee) + '">' + esc(l.assignee) + "</option>";
      sel = "txt:" + l.assignee;
    }
    $("fa").innerHTML = h;
    $("fa").value = sel;
  })();
  $("stl").innerHTML = staffList()
    .map(function (n) {
      return '<option value="' + esc(n) + '">';
    })
    .join("");
  $("ftb").value = l.takenBy || (l.id && !AG.coll ? "" : AG.myName || lsg("staff_me"));
  $("ftb").readOnly = !!AG.coll && !AG.isAdmin;
  $("fd").value = l.fdate || "";
  $("dlg").showModal();
}

export function lid(e) {
  e = e || "";
  return e.slice(-10) === "@crm.local" ? e.slice(0, -10) : e;
}

function asgId(v) {
  return v && v.indexOf("txt:") !== 0 ? v : "";
}

function asgName(v) {
  if (!v) return "";
  if (v.indexOf("txt:") === 0) return v.slice(4);
  return AG.names[v] || "";
}

function save() {
  var name = $("fn").value.trim();
  if (!name) {
    $("fn").focus();
    return;
  }
  if (!$("ftb").value.trim()) {
    toast("Please enter who took the call (your name or code).");
    $("ftb").focus();
    return;
  }
  try {
    localStorage.setItem("staff_me", $("ftb").value.trim());
  } catch (e) {}
  if (($("fst").value === "PNR created" || $("fst").value === "PNR Hold") && !$("ftl").value) {
    toast("Time limit is required when status is PNR created.");
    $("ftl").focus();
    return;
  }
  var d = {
    name: name,
    phone: fixPhone($("fp").value),
    pnr: $("fpn").value.trim().toUpperCase(),
    status: $("fst").value,
    tlimit: $("ftl").value,
    assignee: asgName($("fa").value),
    assigneeId: asgId($("fa").value),
    takenBy: $("ftb").value.trim(),
    fdate: $("fd").value
  };
  var old = AG.leads.filter(function (l) {
    return l.id === AG.editId;
  })[0];
  d.created = old ? old.created : Date.now();
  var id = AG.editId || uuid();
  d.id = id;
  $("dlg").close();
  d.upd = Date.now();
  if (AG.me) d.by = AG.me;
  stampSt(d, old);
  if (AG.coll) {
    var ref = AG.coll.doc(id),
      p;
    if (old) {
      delete d.created;
      p = ref.update(d);
    } else {
      p = ref.set(d);
    }
    p.catch(function (e) {
      var c = e && e.code;
      $("note").textContent =
        c === "not_found"
          ? "This lead was deleted by someone else."
          : c === "permission_denied" || c === "not_granted"
            ? "You have view-only access. Ask the owner for Contributor access."
            : "Could not save: " + ((e && e.message) || e);
    });
  } else {
    AG.leads = AG.leads
      .filter(function (l) {
        return l.id !== id;
      })
      .concat([d]);
    lsSave();
    render();
  }
  var nt = $("fnt").value.trim(),
    pf = pend.form;
  delete pend.form;
  if (nt || pf) {
    if (typeof p !== "undefined" && p)
      p.then(function () {
        pushNote(id, nt, pf);
      }).catch(function () {});
    else pushNote(id, nt, pf);
  }
}

export function del(id) {
  if (!adm()) return;
  ask("Delete this lead and its notes?", { ok: "Delete" }, function () {
    del2(id);
  });
}

function del2(id) {
  if ($("vd").open) $("vd").close();
  if (AG.coll) {
    AG.coll
      .doc(id)
      .delete()
      .then(function () {
        AG.notesAll
          .filter(function (n) {
            return n.leadId === id;
          })
          .forEach(function (n) {
            AG.ncoll
              .doc(n.id)
              .delete()
              .catch(function () {});
          });
      })
      .catch(function () {
        $("note").textContent = "Could not delete (view-only access?)";
      });
  } else {
    AG.leads = AG.leads.filter(function (l) {
      return l.id !== id;
    });
    lsSave();
    render();
  }
}

function uuid() {
  return window.crypto && crypto.randomUUID
    ? crypto.randomUUID()
    : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
        var r = (Math.random() * 16) | 0;
        return (c === "x" ? r : (r & 3) | 8).toString(16);
      });
}

export function init() {
  $("add").onclick = function () {
    openForm();
  };
  $("cx").onclick = function () {
    $("dlg").close();
  };
  $("sv").onclick = save;
  $("exp").onclick = csv;
  $("ado").onclick = function () {
    var v = $("adi").value;
    $("ad").close();
    if (AG.askCb) AG.askCb(v);
  };
  $("adx").onclick = function () {
    $("ad").close();
  };
  AG.view = "board";
}
