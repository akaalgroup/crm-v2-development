// ai.js  (generated from the original single-file CRM; see REFACTOR-MAP.md)
import { AG } from "./state.js";
import { $, STS, esc } from "./utils.js";
import { ckey, cstat, hidden, ntime, pushNote, render, setSt, stampSt } from "./leads.js";
import { toast } from "./components/toast.js";
import { ask } from "./components/modal.js";
import { lsg } from "./services/storage.js";
import { spGrow } from "./components/forms.js";
import { later, loadLeads } from "./services/api.js";
import { thrOf } from "./dashboard.js";
import { spR, waWin } from "./whatsapp.js";
import { toolCall, toolErr } from "./documents.js";
import { VTR, dayK, evLog, hmS, vNow } from "./ticketing.js";

export const STN = {
  "Document Received": "Document received",
  "Follow-up": "Follow-up",
  "Payment to confirm": "Payment to confirm",
  "Ready to Issue": "Ready to Issue",
  "New query": "New query",
  "Quote Sent": "Quote sent",
  "PNR created": "PNR created",
  "Payment received": "Payment received",
  "Date Change": "Date change",
  Cancellation: "Cancellation",
  Refund: "Refund",
  Issued: "Issued"
};

export function asBox(l) {
  var id = esc(l.id),
    h = "";
  if (l.review) {
    var pw = String(l.reviewWhy || "").indexOf("Payment Verification Needed") === 0,
      wy = String(l.reviewWhy || "unclear message")
        .replace(/^Payment Verification Needed:?\s*/, "")
        .replace(/[?.!\s]+$/, "");
    h +=
      '<div class="asbox r"><span><b>' +
      (pw ? "Payment Verification Needed:" : "Needs review:") +
      "</b> " +
      esc(wy) +
      (pw ? '. Check the bank first, then move the client to "Payment received" yourself.' : ". Please pick the right stage yourself.") +
      '</span><button class="btn s" data-au="dismiss" data-id="' +
      id +
      '">Dismiss</button></div>';
  }
  var a = l.autoStage;
  if (a && a.to === l.status && Date.now() - (a.at || 0) < 7 * 864e5)
    h +=
      '<div class="asbox a"><span><b>Auto-sorted</b> ' +
      esc(STN[a.from] || a.from || "") +
      " → " +
      esc(STN[a.to] || a.to || "") +
      " (" +
      esc(a.why || "") +
      ") · " +
      esc(ntime(a.at || 0)) +
      '</span><button class="btn s" data-au="undo" data-id="' +
      id +
      '">Undo</button></div>';
  return h;
}

export function asAct(btn) {
  var id = btn.dataset.id,
    k = btn.dataset.au;
  btn.disabled = true;
  if (k === "undo") {
    var _ul = ixLead(id);
    AG.sb.rpc("lead_undo_stage", { p_lead: id }).then(function (r) {
      if (r.error) {
        toast("Could not undo: " + r.error.message);
        btn.disabled = false;
        return;
      }
      try {
        if (_ul && _ul.req && _ul.req.by === "auto" && _ul.autoStage && IXST[_ul.autoStage.to]) {
          AG.coll.doc(id).update({ req: { k: "", by: AG.me || "staff", at: Date.now(), prev: _ul.req.prev || "" } });
          evLog("demand", _ul, "Demand tag removed together with the auto-sort undo");
        }
      } catch (e) {}
      toast("Back to the earlier stage. Auto-sort is paused for this client for 2 hours.");
      loadLeads();
    });
  } else {
    AG.sb
      .from("leads")
      .select("data")
      .eq("id", id)
      .single()
      .then(function (r) {
        var d = (r.data && r.data.data) || {};
        d.review = false;
        delete d.reviewWhy;
        delete d.reviewMsg;
        delete d.reviewAt;
        d.stLock = Date.now();
        return AG.sb.from("leads").update({ data: d }).eq("id", id);
      })
      .then(function () {
        loadLeads();
      });
  }
}

function stm(s) {
  return s
    ? new Date(s).toLocaleString("en-GB", { timeZone: "Europe/Rome", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
    : "";
}

function aiOpen() {
  $("umenu").hidden = true;
  $("aidlg").showModal();
  aiLog();
  bfLoad();
}

function aiLog() {
  AG.sb.rpc("ai_log_list", { p_limit: 40 }).then(function (r) {
    var el = $("ailog");
    if (r.error) {
      el.innerHTML =
        '<div class="m">Cannot read the AI list: ' + esc(r.error.message) + ". Run autostage-setup.sql again in Supabase.</div>";
      return;
    }
    var a = r.data || [];
    el.innerHTML = a.length
      ? '<table class="wtb"><tr><th>Time</th><th>Client</th><th>Stage</th><th>Message</th><th>AI said</th><th>Result</th></tr>' +
        a
          .map(function (x) {
            return (
              "<tr><td>" +
              esc(stm(x.at)) +
              (x.src === "preview" ? " (old chats)" : "") +
              "</td><td>" +
              esc(x.lead_name || "") +
              "</td><td>" +
              esc(x.stage || "") +
              '</td><td style="max-width:240px;white-space:normal">' +
              esc(x.msg || "") +
              '</td><td style="max-width:240px;white-space:normal">' +
              (x.answer_cat ? esc(x.answer_cat + " / " + (x.answer_conf || "") + " - " + (x.answer_reason || "")) : "-") +
              "</td><td>" +
              esc(x.result || "") +
              "</td></tr>"
            );
          })
          .join("") +
        "</table>"
      : '<div class="m">No message has gone to the AI yet. (Good: it means no unclear message came, or the AI is not switched on.)</div>';
  });
}

function bfLoad() {
  AG.sb.rpc("wa_backfill_list").then(function (r) {
    var el = $("bflist");
    if (r.error) {
      el.innerHTML = '<div class="m">Preview not ready: ' + esc(r.error.message) + ". Run autostage-setup.sql again in Supabase.</div>";
      return;
    }
    AG.bfRows = r.data || [];
    var mv = AG.bfRows.filter(function (x) {
        return x.status === "proposed" && x.new_stage;
      }).length,
      rv = AG.bfRows.filter(function (x) {
        return x.status === "proposed" && !x.new_stage;
      }).length;
    $("bfsum").textContent = AG.bfRows.length ? mv + " stage moves, " + rv + " orange tags proposed" : "";
    el.innerHTML = AG.bfRows.length
      ? '<table class="wtb"><tr><th></th><th>Client</th><th>Now</th><th>Proposed</th><th>Why</th><th>Last message</th><th>By</th></tr>' +
        AG.bfRows
          .map(function (x) {
            var pr = x.status === "proposed";
            return (
              "<tr><td>" +
              (pr
                ? '<input type="checkbox" data-bf="' + esc(x.lead_id) + '"' + (x.new_stage ? " checked" : "") + ">"
                : '<span class="m">' + esc(x.status) + "</span>") +
              "</td><td>" +
              esc(x.lead_name || "") +
              '<div class="m" style="font-size:11.5px">' +
              esc(x.phone || "") +
              "</div></td><td>" +
              esc(x.cur_stage || "") +
              "</td><td><b>" +
              (x.new_stage ? esc(x.new_stage) : "Orange tag: needs review") +
              '</b></td><td style="max-width:240px;white-space:normal">' +
              esc(x.reason || "") +
              '</td><td style="max-width:220px;white-space:normal">' +
              esc(x.msg_text || "") +
              '<div class="m" style="font-size:11.5px">' +
              esc(stm(x.msg_at)) +
              "</div></td><td>" +
              (x.src === "ai" ? "AI" : "Rule") +
              "</td></tr>"
            );
          })
          .join("") +
        "</table>"
      : '<div class="m">No preview yet. Press "Make preview".</div>';
  });
}

const IXP = {};

const TRS = {};

const TRY = {};

const IXK = {
  date: { st: "Date Change", ic: "\ud83d\udd04", t: "Date Change", sh: "Date", c: "dc", w: "Wants to change the travel date" },
  cancel: { st: "Cancellation", ic: "\u274c", t: "Cancellation", sh: "Cancel", c: "cx", w: "Wants to cancel the ticket / booking" },
  refund: { st: "Refund", ic: "\ud83d\udcb6", t: "Refund", sh: "Refund", c: "rf", w: "Wants a refund (money back)" }
};

const IXST = { "Date Change": "date", Cancellation: "cancel", Refund: "refund" };

const IXBK = {
  "PNR created": 1,
  "PNR Hold": 1,
  "VOID / issue": 1,
  "Payment to confirm": 1,
  Issued: 1,
  "Ticket Issued": 1,
  "Payment received": 1,
  "Date Change": 1,
  Cancellation: 1,
  Refund: 1
};

const LGN = { EN: "English", IT: "Italian", HI: "Hindi", PA: "Punjabi", IN: "another Indian language" };

export function ixNorm(t) {
  t = String(t || "").toLowerCase();
  try {
    t = t.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  } catch (e) {}
  return t
    .replace(/[\u2019`\u00b4]/g, "'")
    .replace(/[_*~]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function ixRx(list) {
  return new RegExp(
    list
      .map(function (s) {
        return ixNorm(s)
          .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
          .replace(/ /g, "\\s*");
      })
      .join("|"),
    "g"
  );
}

const IXL = {
  date: [
    /\b(change|changing|changed|modify|modifica\w*|shift|move|moving|extend)\s+(\w+\s+){0,2}(date|dates|flight|day|days|departure|travel|trip|journey|ticket|booking|schedule|return)\b/g,
    /\b(date|dates|tarikh|tareekh|tareek|tarik|dt)\s+(\w+\s+){0,2}(change|chng|badal\w*|badl\w*|shift|aage|agge|aagey|piche|pichhe|peeche|pehle|pahle|extend|postpone|vadha\w*)/g,
    /\b(re-?schedul\w*|postpon\w*|prepon\w*)/g,
    /\b(cambi\w*|cambio|spost\w*|anticip\w*|posticip\w*|modific\w*|rinvi\w*|variar\w*|variazione)\s+(\w+\s+){0,3}(data|date|volo|voli|biglietto|prenotazione|partenza|ritorno|giorno)\b/g,
    /\b(data|date)\s+(\w+\s+){0,2}(cambiare|cambia|cambio|spostare|sposta|modificare|diversa|differente)/g,
    /\b(flight|ticket|booking|journey|safar|udaan)\s+(\w+\s+){0,2}(change|badal\w*|badl\w*|shift|aage|agge|piche|pichhe)\b/g,
    /\b(different|another|other|new|nayi|nai|nawi|dusri|doosri|dosri|agli|nave|navi)\s+(date|tarikh|tareekh|day)\b/g
  ],
  cancel: [
    /\b(cancel\w*|cancl\w*|cancal\w*|kansal\w*|kensal\w*|canc[ae]ll?\w*|annull\w*|disdi\w*|disdetta|stornar\w*)\b/g,
    /\bra+d+\s+(kar\w*|krn\w*|ho\b)/g,
    /\b(ticket|booking|flight)\s+(\w+\s+){0,1}(radd|rad|kat|kaat|kaatna|katna|kattni|kaatni)\b/g,
    /\b(non|nahi|nahin|nhi)\s+(\w+\s+){0,2}(parto|partire|viaggio|viaggiare|jana|jaana|jaunga|jaungi|jaunga|ja\s+sakta|ja\s+sakda|jana\s+hai)\b/g,
    /\b(ticket|booking|flight|trip|plan)\s+(\w+\s+){0,2}(nahi|nhi|nahin)\s+(chahida|chahiye|chahidi|chahie|chaida)\b/g
  ],
  refund: [
    /\b(re+fu?nd\w*|rifund\w*|rifond\w*|rimbors\w*|rembors\w*|restituz\w*|restituir\w*|rimborsar\w*)\b/g,
    /\b(money|amount|payment|paisa|paise|pese|paisay|paisai|rupay|rupaye|rupee|rupees|euro|euros|soldi|denaro)\s+(\w+\s+){0,2}(back|return\w*|wapas|vapas|waps|wapis|mod\w*|morh\w*|lauta\w*|indietro|restitu\w*|milna|milne|milenge|milega|milu)\b/g,
    /\b(back|return)\s+(my|the|our)\s+(money|amount|payment)\b/g,
    /\b(get|want|need|give|return)\s+(me\s+)?(my|the|our)\s+(money|amount|paise|paisa)\b/g,
    /\b(avere|rivoglio|riavere|voglio)\s+(\w+\s+){0,3}(soldi|denaro|indietro)\b/g
  ]
};

const IXNEG =
  /(\u0928\u0939\u0940\u0902|\u0928\u0939\u0940|\u092e\u0924|\u0a28\u0a39\u0a40\u0a02|\u0a28\u0a39\u0a40|\u0a28\u0a3e \u0a15\u0a30|\u0a2e\u0a24)/;

function ixNeg(t, s, e) {
  var b = t.slice(Math.max(0, s - 28), s),
    a = t.slice(e, e + 26);
  if (/(\bdont|\bdon't|\bdo not|\bnot|\bnever|\bno need to|\bnon|\bmat|\bwithout|\bsenza|\bnahi|\bnahin|\bnhi)\s+(\w+\s+){0,2}$/.test(b))
    return true;
  if (/^\s*(\w+\s+){0,2}(mat|nahi|nahin|nhi|na\s+kar\w*|not)\b/.test(a)) return true;
  return IXNEG.test(b.slice(-10) + "|" + a.slice(0, 12));
}

function ixFind(t, k) {
  var L = IXL[k],
    i,
    m,
    r;
  for (i = 0; i < L.length; i++) {
    r = L[i];
    r.lastIndex = 0;
    while ((m = r.exec(t))) {
      if (!ixNeg(t, m.index, m.index + m[0].length)) return m[0];
      if (!m[0].length) r.lastIndex++;
    }
  }
  r = AG.IXN[k];
  r.lastIndex = 0;
  while ((m = r.exec(t))) {
    if (!ixNeg(t, m.index, m.index + m[0].length)) return m[0];
  }
  return "";
}

function ixDetect(raw) {
  var t = ixNorm(raw);
  if (t.length < 4) return null;
  var out = null;
  ["refund", "cancel", "date"].forEach(function (x) {
    var h = ixFind(t, x);
    if (!h) return;
    if (!out) out = { k: x, hit: h, also: [] };
    else out.also.push(x);
  });
  return out;
}

const IXSC = [
  ["HI", /[\u0900-\u097F]/g],
  ["PA", /[\u0A00-\u0A7F]/g],
  ["IN", /[\u0980-\u09FF\u0A80-\u0AFF\u0B00-\u0B7F\u0B80-\u0BFF\u0C00-\u0C7F\u0C80-\u0CFF\u0D00-\u0D7F\u0600-\u06FF]/g]
];

function ixW(s) {
  var o = {};
  s.split(/\s+/).forEach(function (w) {
    if (w) o[w] = 1;
  });
  return o;
}

function ixLang(raw) {
  var s = String(raw || "").replace(/https?:\/\/\S+/g, " "),
    best = "",
    bn = 0,
    i,
    m;
  for (i = 0; i < IXSC.length; i++) {
    m = s.match(IXSC[i][1]);
    if (m && m.length > bn) {
      bn = m.length;
      best = IXSC[i][0];
    }
  }
  if (bn >= 2 || (bn === 1 && s.replace(/[^A-Za-z]/g, "").length < 4)) return best;
  var t = ixNorm(s).replace(/[^a-z\s']/g, " "),
    w = t.split(/\s+/).filter(Boolean);
  if (w.length < 1 || t.replace(/\s/g, "").length < 3) return "";
  var it = 0,
    en = 0,
    pa = 0,
    hi = 0,
    inn = 0;
  w.forEach(function (x) {
    if (AG.IXIT[x]) it++;
    if (AG.IXEN[x]) en++;
    if (AG.IXPA[x]) pa++;
    if (AG.IXHI[x]) hi++;
    if (AG.IXIN[x]) inn++;
  });
  if (/\bsat\s*sri\s*akal\b|\bsasriakal\b|\bssa\b/.test(t)) pa += 2;
  if (/\baa\b/.test(t)) pa++;
  var ind = pa + hi + (inn >= 2 ? inn : 0);
  if (it >= 2 && it > ind) return "IT";
  if (ind > 0 && ind * 2 >= en) {
    if (pa > hi) return "PA";
    if (hi > 0 && hi >= pa) return "HI";
    if (inn >= 2) return "IN";
    if (pa > 0) return "PA";
  }
  if (it >= 1 && it > en && w.length <= 4) return "IT";
  if (en >= 1 && w.length >= 2) return "EN";
  return "";
}

function msgLang(tx) {
  var k = String(tx || "").slice(0, 300);
  if (AG.LGM[k] !== undefined) return AG.LGM[k];
  if (++AG.LGMN > 4000) {
    AG.LGM = {};
    AG.LGMN = 0;
  }
  return (AG.LGM[k] = ixLang(k));
}

function lgOf(l) {
  var c = AG.LGC[l.id];
  if (c !== undefined) return c;
  var a = thrOf(l)
      .filter(function (m) {
        return m.d === 1 && m.t;
      })
      .slice(-8)
      .reverse(),
    v = {},
    best = "",
    bs = 0,
    i,
    g;
  for (i = 0; i < a.length; i++) {
    g = msgLang(a[i].t);
    if (g) v[g] = (v[g] || 0) + (i < 2 ? 2 : 1) + (i === 0 ? 0.1 : 0);
  }
  for (g in v)
    if (v[g] > bs) {
      bs = v[g];
      best = g;
    }
  return (AG.LGC[l.id] = best);
}

export function ixLead(id) {
  for (var i = 0; i < AG.leads.length; i++) if (AG.leads[i].id === id) return AG.leads[i];
  return null;
}

export function demandOf(l) {
  var ids = cstat(l).ids,
    best = null,
    i,
    x,
    c,
    rq;
  for (i = 0; i < ids.length; i++) {
    x = ids[i] === l.id ? l : ixLead(ids[i]);
    if (!x) continue;
    rq = x.req;
    c = null;
    if (IXST[x.status]) {
      var same = rq && rq.k === IXST[x.status];
      c = { k: IXST[x.status], by: same ? rq.by : "stage", at: same ? rq.at || 0 : x.stLock || x.upd || 0, req: same ? rq : null };
    } else if (rq && rq.k) c = { k: rq.k, by: rq.by, at: rq.at || 0, req: rq };
    if (c && (!best || c.at > best.at)) best = c;
  }
  return best;
}

function ixWho(dm) {
  if (!dm) return "";
  var t = dm.at ? " \u00b7 " + ntime(dm.at) : "";
  if (dm.by === "auto")
    return (
      "Set automatically" +
      (dm.req && dm.req.lang ? " (client wrote in " + (LGN[dm.req.lang] || dm.req.lang) + ")" : "") +
      (dm.req && dm.req.why ? ": \u201c" + dm.req.why + "\u201d" : "") +
      t
    );
  if (dm.by === "stage") return "Follows the stage" + t;
  return "Set by " + (AG.names[dm.by] || "staff") + t;
}

function ixSet(id, kind) {
  var l = ixLead(id);
  if (!l || !AG.coll) return;
  var cur = demandOf(l),
    now = Date.now(),
    from = l.status,
    rq = l.req || {},
    u;
  if (kind) {
    var prev = IXST[from] ? rq.prev || "" : from;
    u = { req: { k: kind, by: AG.me || "staff", at: now, prev: prev, lang: lgOf(l) }, status: IXK[kind].st, upd: now };
    if (AG.me) u.by = AG.me;
    stampSt(u, l);
  } else {
    u = { req: { k: "", by: AG.me || "staff", at: now, prev: rq.prev || "" } };
    if (IXST[from]) {
      var pv = rq.prev || "";
      if (!pv || IXST[pv] || STS.indexOf(pv) < 0) pv = "Quote Sent";
      u.status = pv;
      u.upd = now;
      if (AG.me) u.by = AG.me;
      stampSt(u, l);
    }
  }
  var tg = u.status && u.status !== from ? " \u00b7 stage " + from + " \u2192 " + u.status : "";
  evLog("demand", l, (kind ? "Demand set to " + IXK[kind].t : "Demand tag cleared") + (cur ? " (was " + IXK[cur.k].t + ")" : "") + tg);
  Object.assign(l, u);
  try {
    render();
  } catch (e) {}
  AG.coll
    .doc(id)
    .update(u)
    .catch(function () {
      toast("Could not save (view-only access?)");
    });
}

function ixStage(id, st) {
  var l = ixLead(id);
  if (!l || l.status === st) return;
  if (IXST[st]) ixSet(id, IXST[st]);
  else setSt(id, st);
}

export function ixRep(l) {
  var ids = cstat(l).ids,
    best = null;
  ids.forEach(function (id) {
    var x = ixLead(id);
    if (x && !hidden(x) && (!best || (x.created || 0) > (best.created || 0))) best = x;
  });
  return best;
}

function ixTxt(n) {
  var tx = String(n.text || "").replace(/^WhatsApp \u2199\s*/, "");
  if (n.mt === "audio") {
    var v = VTR[n.id];
    return v && v.t ? String(v.t) : "";
  }
  return tx;
}

function ixScan() {
  if (!AG.me || !AG.coll || !AG.leads.length || !AG.notesAll.length) return;
  var now = Date.now(),
    by = {},
    seen = {};
  AG.notesAll.forEach(function (n) {
    if (n.tmp || (n.at || 0) < now - 216e5 || IXP[n.id]) return;
    if (String(n.text || "").indexOf("WhatsApp \u2199") !== 0) return;
    (by[n.leadId] = by[n.leadId] || []).push(n);
  });
  Object.keys(by).forEach(function (lid) {
    var l = ixLead(lid);
    if (!l) return;
    var k = ckey(l);
    if (seen[k]) return;
    seen[k] = 1;
    var rep = ixRep(l);
    if (!rep) return;
    var msgs = [],
      cand = null;
    cstat(l).ids.forEach(function (id) {
      if (by[id]) msgs = msgs.concat(by[id]);
    });
    msgs.sort(function (a, b) {
      return a.at - b.at;
    });
    msgs.forEach(function (n) {
      var tx = ixTxt(n);
      if (!tx) {
        if (n.mt === "audio") return;
        IXP[n.id] = 1;
        return;
      }
      IXP[n.id] = 1;
      var d = ixDetect(tx);
      if (d) cand = { n: n, d: d, tx: tx };
    });
    if (cand) ixAuto(rep, cand);
  });
}

function ixAuto(rep, c) {
  var d = c.d,
    n = c.n,
    rq = rep.req || {},
    cur = demandOf(rep),
    lock = Math.max(rep.stLock || 0, rq.by && rq.by !== "auto" && rq.at ? rq.at : 0);
  if (n.at <= lock || (rq.mat || 0) >= n.at) return;
  var from = rep.status,
    tg = IXK[d.k].st,
    move = !!IXBK[from] && from !== tg,
    now = Date.now(),
    lg = msgLang(c.tx) || lgOf(rep) || "";
  var u = { req: { k: d.k, by: "auto", at: now, mat: n.at, lang: lg, why: d.hit, prev: IXST[from] ? rq.prev || "" : from } };
  if (move) {
    u.status = tg;
    u.upd = now;
    u.review = false;
    u.autoStage = { from: from, to: tg, why: "Client asked: " + IXK[d.k].t + (lg ? " (" + lg + ")" : ""), at: now };
  }
  var snip = String(c.tx).replace(/\s+/g, " ").slice(0, 70);
  Object.assign(rep, u);
  later("ix", render);
  AG.coll
    .doc(rep.id)
    .update(u)
    .catch(function () {});
  evLog(
    "auto_stage",
    rep,
    (move ? from + " -> " + tg : "Tag only, stage kept as " + from + " (not booked yet)") +
      " | " +
      IXK[d.k].t +
      (lg ? " (" + lg + ")" : "") +
      " \u00b7 \u201c" +
      snip +
      "\u201d",
    null,
    "ix|" + rep.id + "|" + n.at,
    true
  );
}

const AIK = {
  refund_request: ["rf", "\ud83d\udcb6 Refund"],
  date_reissue_change: ["dc", "\ud83d\udd04 Date change"],
  name_ssr_request: ["ai", "\u270f\ufe0f Name / SSR"],
  new_booking_inquiry: ["ai", "\u2708\ufe0f New booking"]
};

function aiOf(l, dm) {
  var a = l && l.aiIntent;
  if (!a || !(a.conf > 0.6) || !AIK[a.cat] || (a.at || 0) < Date.now() - 6048e5 || (a.at || 0) < (l.aiDone || 0)) return null;
  if (dm && (a.cat === "refund_request" || a.cat === "date_reissue_change")) return null;
  return AIK[a.cat];
}

export function ixCard(l) {
  var lg = lgOf(l),
    dm = demandOf(l),
    sv = SVKS.filter(function (k) {
      return svcAt(l, k) > 0;
    }),
    ai = aiOf(l, dm);
  if (!lg && !dm && !sv.length && !ai) return "";
  var id = esc(l.id);
  return (
    '<div class="ixc">' +
    (lg
      ? '<i class="lgb" data-ixp="' + id + '" title="Client writes in ' + esc(LGN[lg] || lg) + ' \u2013 click to adjust">' + lg + "</i>"
      : "") +
    (dm
      ? '<i class="dmb ' +
        IXK[dm.k].c +
        '" data-ixp="' +
        id +
        '" title="' +
        esc(ixWho(dm)) +
        ' \u2013 click to adjust">' +
        IXK[dm.k].ic +
        " " +
        IXK[dm.k].t +
        "</i>"
      : "") +
    (ai ? '<i class="dmb ai" data-ixp="' + id + '" title="AI tag: ' + esc(l.aiIntent.reason || "") + '">' + ai[1] + "</i>" : "") +
    sv
      .map(function (k) {
        return (
          '<i class="dmb ' +
          AG.SVK[k].c +
          '" data-ixp="' +
          id +
          '" title="Open request: ' +
          esc(AG.SVK[k].t) +
          '">' +
          AG.SVK[k].ic +
          " " +
          esc(AG.SVK[k].t) +
          "</i>"
        );
      })
      .join("") +
    "</div>"
  );
}

function ixM() {
  return lsg("ag_ixm") !== "0";
}

function ixChips(id, on, cls) {
  return (
    ["date", "cancel", "refund"]
      .map(function (k) {
        return (
          '<button class="' +
          cls +
          " " +
          IXK[k].c +
          (on === k ? " on" : "") +
          '" data-ixd="' +
          k +
          '" data-ixl="' +
          id +
          '" title="Mark as ' +
          IXK[k].t +
          ' (moves the stage)">' +
          IXK[k].ic +
          " " +
          IXK[k].sh +
          "</button>"
        );
      })
      .join("") + (on ? '<button class="' + cls + '" data-ixd="" data-ixl="' + id + '" title="Remove the tag">\u2715</button>' : "")
  );
}

function ixSel(l) {
  return (
    '<select class="ixsel" data-ixs="' +
    esc(l.id) +
    '" title="Change stage">' +
    STS.filter(function (s) {
      return s !== "Info" || l.status === "Info";
    })
      .map(function (s) {
        return "<option" + (s === l.status ? " selected" : "") + ">" + esc(s) + "</option>";
      })
      .join("") +
    "</select>"
  );
}

export function ixBar(l) {
  var dm = demandOf(l),
    lg = lgOf(l),
    id = esc(l.id);
  return (
    '<div class="ixb">' +
    (lg ? '<span class="lgb big" title="Client writes in ' + esc(LGN[lg] || lg) + '">' + lg + "</span>" : "") +
    (dm
      ? '<span class="dmb ' + IXK[dm.k].c + '" title="' + esc(ixWho(dm)) + '">' + IXK[dm.k].ic + " " + IXK[dm.k].t + "</span>"
      : '<span class="dmx">No change request</span>') +
    '<span class="ixch">' +
    ixChips(id, dm ? dm.k : "", "ixc2") +
    "</span>" +
    ixSel(l) +
    '<button class="sbt" data-ixm="1" title="Show or hide the quick meaning line under Hindi / Punjabi / Italian messages">\ud83c\udf10 ' +
    (ixM() ? "On" : "Off") +
    "</button></div>"
  );
}

function ixPop(id, a) {
  var l = ixLead(id);
  if (!l) return;
  ixPopX();
  var dm = demandOf(l),
    lg = lgOf(l),
    p = document.createElement("div");
  p.className = "ixp";
  p.id = "ixpop";
  p.innerHTML =
    "<b>" +
    esc(l.name) +
    "</b><small>" +
    (lg ? esc(LGN[lg] || lg) + " \u00b7 " : "") +
    (dm ? esc(ixWho(dm)) : "No change request") +
    '</small><div class="ixch">' +
    ixChips(esc(id), dm ? dm.k : "", "ixc2") +
    "</div>" +
    ixSel(l);
  document.body.appendChild(p);
  var r = a.getBoundingClientRect(),
    w = p.offsetWidth,
    h = p.offsetHeight;
  p.style.left = Math.max(6, Math.min(innerWidth - w - 6, r.left)) + "px";
  p.style.top = Math.max(6, r.bottom + h + 8 > innerHeight ? r.top - h - 6 : r.bottom + 4) + "px";
}

function ixPopX() {
  var p = $("ixpop");
  if (p) p.remove();
}

function ixMean(d, tx) {
  var p = [];
  if (d)
    p.push(
      IXK[d.k].w +
        (d.also.length
          ? " (also: " +
            d.also
              .map(function (x) {
                return IXK[x].t;
              })
              .join(", ") +
            ")"
          : "")
    );
  var m =
    /\b(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-](\d{2,4}))?\b/.exec(tx) ||
    /\b(\d{1,2})\s*(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|gen|mag|giu|lug|ago|set|ott|dic)\w*/i.exec(tx);
  if (m) p.push("date " + m[0]);
  var pn = /pnr[:\s#\-]*([A-Za-z0-9]{6})\b/i.exec(tx);
  if (pn) p.push("PNR " + pn[1].toUpperCase());
  var am = /(\d[\d.,]*)\s*(eur|euro|\u20ac|usd|inr|rs|rupees|\u20b9)/i.exec(tx);
  if (am) p.push(am[0].trim());
  return p.join(" \u00b7 ");
}

export function ixLine(n, tx, cls) {
  if (cls !== "in" || !ixM() || !n || n.tmp) return "";
  if (Date.now() - (n.at || 0) > 14 * 864e5) return "";
  var t = n.mt === "audio" ? (VTR[n.id] && VTR[n.id].t) || "" : String(tx || "");
  if (!t || t.length < 3) return "";
  var lg = msgLang(t);
  if (lg !== "HI" && lg !== "PA" && lg !== "IN" && lg !== "IT") return "";
  var d = ixDetect(t),
    mean = ixMean(d, t),
    id = esc(n.id),
    tr = TRS[n.id],
    h =
      '<div class="gst ixm"><i>\ud83c\udf10</i><b class="lgb">' +
      lg +
      "</b> " +
      (mean ? "<span>" + esc(mean) + "</span>" : '<span class="dmx">English meaning:</span>');
  if (tr) h += ' <span class="ixtr">\u201c' + esc(tr) + "\u201d</span>";
  else if (TRY[n.id] === 1) h += ' <span class="dmx">translating\u2026</span>';
  else
    h +=
      ' <button class="vtb" data-ixt="' +
      id +
      '" data-ixtx="' +
      esc(t.slice(0, 600)) +
      '" title="Full English translation by AI">Translate</button>';
  return h + "</div>";
}

function ixTrans(id, tx) {
  if (TRY[id] === 1) return;
  TRY[id] = 1;
  spR();
  toolCall({ action: "translate", text: tx }).then(
    function (r) {
      var d = r && r.data;
      TRY[id] = 0;
      if (!d || !d.ok || !d.message) {
        toast("Could not translate: " + toolErr(r, "deploy the updated crm-tools function"));
        spR();
        return;
      }
      TRS[id] = d.message;
      spR();
    },
    function () {
      TRY[id] = 0;
      toast("Could not translate.");
      spR();
    }
  );
}

const IXT = {
  date: {
    pnr: {
      l: "Ask PNR / ticket",
      EN: "Hello {n}, to change your date please send us your PNR / booking reference and the passenger name as on the ticket. Thank you.",
      IT: "Buongiorno {n}, per cambiare la data ci invii per favore il PNR / codice prenotazione e il nome del passeggero come sul biglietto. Grazie.",
      HI: "Namaste {n} ji, date change ke liye apna PNR / booking reference aur passenger ka naam (ticket jaisa) bhej dijiye. Dhanyavad.",
      PA: "Sat Sri Akal {n} ji, date change layi apna PNR / booking reference te passenger da naam (ticket wangu) bhej deo ji. Shukriya."
    },
    nd: {
      l: "Ask new date",
      EN: "Please tell us the new travel date (and, if possible, 1-2 alternative dates) so we can check availability and the airline change fee.",
      IT: "Ci indichi la nuova data di viaggio (se possibile anche 1-2 date alternative) cos\u00ec verifichiamo disponibilit\u00e0 e penale della compagnia.",
      HI: "Nayi travel date bata dijiye (ho sake to 1-2 aur date bhi) taaki hum availability aur airline ki change fees check kar sakein.",
      PA: "Nave travel di date dass deo ji (ho sake taan 1-2 hor date vi) tan ke asi availability te airline di change fees check kar sakiye."
    },
    ru: {
      l: "Fare rules / fee",
      EN: "We are checking the airline's fare rules for the date change (change fee and fare difference, if any). We will update you shortly.",
      IT: "Stiamo verificando le regole tariffarie della compagnia per il cambio data (penale ed eventuale differenza tariffa). Le facciamo sapere a breve.",
      HI: "Hum date change ke liye airline ke fare rules check kar rahe hain (change fee aur fare difference agar ho). Jaldi aapko bata denge.",
      PA: "Asi date change layi airline de fare rules check kar rahe haan (change fee te fare difference je hove). Jaldi tuhanu dass dawange."
    }
  },
  cancel: {
    pnr: {
      l: "Ask PNR / ticket",
      EN: "Hello {n}, to cancel please send us your PNR / booking reference and the passenger name as on the ticket.",
      IT: "Buongiorno {n}, per l'annullamento ci invii per favore il PNR / codice prenotazione e il nome del passeggero.",
      HI: "Namaste {n} ji, cancel karne ke liye apna PNR / booking reference aur passenger ka naam bhej dijiye.",
      PA: "Sat Sri Akal {n} ji, cancel karan layi apna PNR / booking reference te passenger da naam bhej deo ji."
    },
    cf: {
      l: "Confirm cancel",
      EN: "Please confirm that you want to cancel this booking. Cancellation charges depend on the airline fare rules and some tickets are non-refundable. Reply YES to proceed.",
      IT: "Ci confermi che vuole annullare la prenotazione. Le penali dipendono dalle regole tariffarie della compagnia e alcuni biglietti non sono rimborsabili. Risponda SI per procedere.",
      HI: "Kripya confirm kijiye ki aap booking cancel karna chahte hain. Cancellation charges airline ke fare rules par depend karte hain aur kuch tickets non-refundable hote hain. Aage badhne ke liye YES likh dijiye.",
      PA: "Kirpa karke confirm karo ji ke tusi booking cancel karni chahunde ho. Cancellation charges airline de fare rules te depend karde ne te kujh tickets non-refundable hunde ne. Agge vadhan layi YES likh deo."
    },
    ru: {
      l: "Fare rules",
      EN: "We are checking the airline's cancellation rules for your ticket. We will tell you the exact charges before doing anything.",
      IT: "Stiamo verificando le regole di cancellazione della compagnia per il suo biglietto. Le comunicheremo le penali esatte prima di procedere.",
      HI: "Hum aapki ticket ke liye airline ke cancellation rules check kar rahe hain. Kuch bhi karne se pehle exact charges bata denge.",
      PA: "Asi tuhadi ticket layi airline de cancellation rules check kar rahe haan. Kuj vi karan ton pehlan exact charges dass dawange."
    }
  },
  refund: {
    pnr: {
      l: "Ask PNR + proof",
      EN: "To process your refund request please send the PNR / booking reference, passenger name and the payment receipt.",
      IT: "Per la richiesta di rimborso ci invii per favore PNR / codice prenotazione, nome del passeggero e la ricevuta di pagamento.",
      HI: "Refund request ke liye PNR / booking reference, passenger ka naam aur payment receipt bhej dijiye.",
      PA: "Refund request layi PNR / booking reference, passenger da naam te payment receipt bhej deo ji."
    },
    ru: {
      l: "Refund rules",
      EN: "Refund depends on the airline fare rules. We are checking with the airline and will update you as soon as we have their answer.",
      IT: "Il rimborso dipende dalle regole tariffarie della compagnia. Stiamo verificando e le faremo sapere appena abbiamo la risposta.",
      HI: "Refund airline ke fare rules par depend karta hai. Hum airline se check kar rahe hain, jawab milte hi bata denge.",
      PA: "Refund airline de fare rules te depend karda hai. Asi airline ton check kar rahe haan, jawab milde hi dass dawange."
    },
    st: {
      l: "Refund status",
      EN: "Your refund request is in process. We will update you as soon as the airline confirms.",
      IT: "La sua richiesta di rimborso \u00e8 in lavorazione. La aggiorneremo appena la compagnia conferma.",
      HI: "Aapki refund request process mein hai. Airline ke confirm karte hi aapko update de denge.",
      PA: "Tuhadi refund request process vich hai. Airline de confirm karde hi tuhanu update de dawange."
    }
  }
};

const IXNT = {
  date: [
    ["rules", "Fare rules checked"],
    ["new", "Client sent new date"],
    ["quoted", "Change quoted to client"]
  ],
  cancel: [
    ["rules", "Fare rules checked"],
    ["conf", "Client confirmed cancellation"],
    ["done", "Cancelled with airline / GDS"]
  ],
  refund: [
    ["elig", "Refund eligibility checked"],
    ["req", "Refund requested from airline"],
    ["paid", "Refund paid to client"]
  ]
};

export function ixBox(l) {
  var dm = demandOf(l);
  if (!dm || (hidden(l) && !IXST[l.status])) return "";
  var k = dm.k,
    K = IXK[k],
    T = IXT[k],
    lg = lgOf(l),
    lk = lg === "IT" || lg === "HI" || lg === "PA" ? lg : "EN",
    ids = cstat(l).ids,
    day = dayK(vNow()),
    r = AG.REG.filter(function (x) {
      return ids.indexOf(x.lead_id) > -1 && x.day === day && x.status !== "Voided";
    })[0],
    vh = "";
  if (k !== "date") {
    vh = r
      ? r.status === "Void Pending"
        ? '<span class="ixv pend">\u23f3 Void pending' +
          (r.pnr ? " \u00b7 PNR " + esc(r.pnr) : "") +
          '</span><button class="btn g s" data-rg="void" data-rid="' +
          esc(r.id) +
          '">Confirm Voided \u2713</button>'
        : '<span class="ixv">\ud83c\udfab Issued today ' +
          esc(hmS(r.issued_at)) +
          (r.pnr ? " \u00b7 PNR " + esc(r.pnr) : "") +
          ' \u2013 same-day void possible</span><button class="btn s" data-rg="mark" data-rid="' +
          esc(r.id) +
          '">Mark for Void</button>'
      : '<span class="ixv">No ticket in today\u2019s register \u2013 follow the airline fare rules</span>';
  }
  return (
    '<div class="ixs ' +
    K.c +
    '"><div class="ixr"><b>' +
    K.ic +
    " " +
    K.t +
    "</b><small>" +
    esc(ixWho(dm)) +
    '</small></div><div class="ixr"><span class="ixl">Ask client</span>' +
    Object.keys(T)
      .map(function (x) {
        return (
          '<button class="btn s" data-ixq="' +
          k +
          "|" +
          x +
          '" title="Puts the message in the reply box (' +
          lk +
          ') \u2013 you can edit it before sending">' +
          esc(T[x].l) +
          "</button>"
        );
      })
      .join("") +
    '</div><div class="ixr"><span class="ixl">Note</span>' +
    IXNT[k]
      .map(function (x) {
        return (
          '<button class="btn s" data-ixn="' +
          k +
          "|" +
          x[0] +
          '" title="Adds an internal note and logs it">\u2713 ' +
          esc(x[1]) +
          "</button>"
        );
      })
      .join("") +
    "</div>" +
    (vh ? '<div class="ixr">' + vh + "</div>" : "") +
    "</div>"
  );
}

const SVRX = /air\s*su[bv]idh?a|e[\s-]*arrival|arrival\s*card|su[bv]idha\s*(form|bhar)|एयर\s*सुविधा|ਏਅਰ\s*ਸੁਵਿਧਾ/i;

const VIRX = /\bvisa\b|\be[\s-]?visa\b|वीज़?ा|ਵੀ(ਜ਼|ਜ਼?)ਾ/i;

const TPRX = /tour\s*package|holiday\s*package|honeymoon|\bpackage\b|family\s*trip|group\s*tour|\bumra\b|\bumrah\b|\bhajj\b|पैकेज|ਪੈਕੇਜ/i;

export const SVKS = ["sv", "vi", "tp"];

function svMap() {
  if (AG.SVC.n === AG.notesAll.length && Date.now() - AG.SVC.t < 5000) return AG.SVC.m;
  var m = { sv: {}, vi: {}, tp: {} },
    lim = Date.now() - 2592e6;
  AG.notesAll.forEach(function (n) {
    var tx = String(n.text || "");
    if (n.tmp || tx.indexOf("WhatsApp ↙") !== 0 || (n.at || 0) < lim) return;
    var c = tx.replace(/^WhatsApp ↙\s*/, ""),
      nc = ixNorm(c);
    SVKS.forEach(function (k) {
      if (AG.SVK[k].rx.test(c) || AG.SVK[k].rx.test(nc)) m[k][n.leadId] = Math.max(m[k][n.leadId] || 0, n.at || 0);
    });
  });
  AG.SVC = { n: AG.notesAll.length, t: Date.now(), m: m };
  return m;
}

export function svcAt(l, k) {
  if (!l) return 0;
  var K = AG.SVK[k],
    m = svMap()[k],
    at = 0,
    r = l.aiReq && l.aiReq[K.ai],
    a = l.aiIntent;
  cstat(l).ids.forEach(function (id) {
    if (m[id] > at) at = m[id];
  });
  if (r && r.conf > 0.6 && (r.at || 0) > at) at = r.at;
  if (a && a.cat === K.ai && a.conf > 0.6 && (a.at || 0) > at) at = a.at;
  var dn = Math.max((l.svDone && l.svDone[k]) || 0, k === "sv" ? l.svcDone || 0 : 0);
  return at > dn ? at : 0;
}

function svcOf(l) {
  return svcAt(l, "sv");
}

const SVQ = {
  sv: [
    [
      "info",
      "Ask details",
      {
        EN: "Hello {n}, for the Air Suvidha / e-Arrival form please send: passport copy, flight number and date, PNR, and the address where you will stay.",
        IT: "Buongiorno {n}, per il modulo Air Suvidha / e-Arrival ci servono: copia del passaporto, numero e data del volo, PNR e indirizzo dove alloggerete.",
        HI: "Hello {n}, Air Suvidha / e-Arrival form ke liye passport copy, flight number aur date, PNR aur rehne ka address bhej dijiye.",
        PA: "Hello {n}, Air Suvidha / e-Arrival form layi passport copy, flight number te date, PNR te rehan da address bhej deo."
      }
    ],
    [
      "done",
      "Form filled",
      {
        EN: "Your Air Suvidha / e-Arrival form is filled. The receipt is attached – please keep a copy with you when you travel.",
        IT: "Il modulo Air Suvidha / e-Arrival è compilato. In allegato la ricevuta: la conservi con sé durante il viaggio.",
        HI: "Aapka Air Suvidha / e-Arrival form bhar diya gaya hai. Receipt saath mein hai, safar mein copy apne paas rakhiye.",
        PA: "Tuhada Air Suvidha / e-Arrival form bhar ditta gaya hai. Receipt naal hai, safar vich copy apne kol rakho."
      }
    ]
  ],
  vi: [
    [
      "docs",
      "Ask passport & docs",
      {
        EN: "Hello {n}, for the visa please send: a clear passport copy (first and last page), a passport-size photo, your travel dates and the country you are applying for.",
        IT: "Buongiorno {n}, per il visto ci servono: copia chiara del passaporto (prima e ultima pagina), foto tessera, date di viaggio e il paese per cui richiede il visto.",
        HI: "Hello {n}, visa ke liye passport ki saaf copy (pehla aur aakhri page), passport size photo, travel dates aur country bhej dijiye.",
        PA: "Hello {n}, visa layi passport di saaf copy (pehla te aakhri page), passport size photo, travel dates te country bhej deo."
      }
    ],
    [
      "sub",
      "Visa submitted",
      {
        EN: "Your visa application has been submitted. We will update you as soon as we have news.",
        IT: "La sua richiesta di visto è stata inviata. La aggiorneremo appena avremo novità.",
        HI: "Aapki visa application submit ho gayi hai. Update aate hi bata denge.",
        PA: "Tuhadi visa application submit ho gayi hai. Update aunde hi dass dawange."
      }
    ]
  ],
  tp: [
    [
      "ask",
      "Ask dates & pax",
      {
        EN: "Hello {n}, for the package please tell us: destination, travel dates, number of people (adults / children) and your hotel category or budget.",
        IT: "Buongiorno {n}, per il pacchetto ci servono: destinazione, date di viaggio, numero di persone (adulti / bambini) e categoria hotel o budget.",
        HI: "Hello {n}, package ke liye destination, travel dates, kitne log (adult / bachche) aur hotel category ya budget bata dijiye.",
        PA: "Hello {n}, package layi destination, travel dates, kinne bande (adult / bachhe) te hotel category ja budget dass deo."
      }
    ],
    [
      "itin",
      "Send itinerary",
      {
        EN: "Hello {n}, please find the itinerary and package details attached. Let us know if you would like any change.",
        IT: "Buongiorno {n}, in allegato itinerario e dettagli del pacchetto. Ci faccia sapere se desidera modifiche.",
        HI: "Hello {n}, itinerary aur package details saath mein hain. Koi change chahiye to bata dijiye.",
        PA: "Hello {n}, itinerary te package details naal hann. Koi change chahida hove taan dass deo."
      }
    ]
  ]
};

const SVN = {
  sv: [
    ["got", "Details received"],
    ["fill", "Form filled"],
    ["sent", "Receipt sent to client"]
  ],
  vi: [
    ["docs", "Docs received"],
    ["app", "Applied"],
    ["sent", "Visa sent"]
  ],
  tp: [
    ["got", "Details received"],
    ["quo", "Quote sent"]
  ]
};

function svStrip(l, k) {
  var K = AG.SVK[k],
    lg = lgOf(l),
    lk = lg === "IT" || lg === "HI" || lg === "PA" ? lg : "EN";
  return (
    '<div class="ixs ' +
    K.c +
    '"><div class="ixr"><b>' +
    K.ic +
    " " +
    esc(K.t) +
    '</b><small>Client asked for it · service request, stage not changed</small></div><div class="ixr"><span class="ixl">Ask client</span>' +
    SVQ[k]
      .map(function (x) {
        return (
          '<button class="btn s" data-svk="' +
          k +
          '" data-svq="' +
          x[0] +
          '" title="Puts the message in the reply box (' +
          lk +
          ') – you can edit it before sending">' +
          esc(x[1]) +
          "</button>"
        );
      })
      .join("") +
    '</div><div class="ixr"><span class="ixl">Note</span>' +
    SVN[k]
      .map(function (x) {
        return '<button class="btn s" data-svk="' + k + '" data-svn="' + x[0] + '">✓ ' + esc(x[1]) + "</button>";
      })
      .join("") +
    '<button class="btn g s" data-svk="' +
    k +
    '" data-svd="1" title="Mark as done – it leaves the top pill count">Done ✓</button></div></div>'
  );
}

export function svBox(l) {
  if (!l || hidden(l)) return "";
  return SVKS.filter(function (k) {
    return svcAt(l, k) > 0;
  })
    .map(function (k) {
      return svStrip(l, k);
    })
    .join("");
}

export function ixClick(t) {
  if (t.dataset.svk && (t.dataset.svd || t.dataset.svq || t.dataset.svn)) {
    var k0 = t.dataset.svk,
      K0 = AG.SVK[k0],
      l0 = AG.leads.filter(function (x) {
        return x.id === AG.spId;
      })[0];
    if (!l0 || !K0) return true;
    if (t.dataset.svd) {
      var nd = Object.assign({}, l0.svDone || {});
      nd[k0] = Date.now();
      l0.svDone = nd;
      AG.SVC.n = -1;
      var up = { svDone: nd };
      if (k0 === "sv") {
        l0.svcDone = nd[k0];
        up.svcDone = nd[k0];
      }
      try {
        AG.coll.doc(l0.id).update(up);
      } catch (e) {}
      evLog("req_note", l0, K0.ic + " " + K0.t + " request marked done");
      spR();
      render();
      return true;
    }
    if (t.dataset.svn) {
      var nt = SVN[k0].filter(function (x) {
        return x[0] === t.dataset.svn;
      })[0];
      if (nt) {
        var tt = K0.ic + " " + K0.t + ": " + nt[1];
        pushNote(l0.id, tt, null, function () {});
        evLog("req_note", l0, tt);
      }
      return true;
    }
    var tp = SVQ[k0].filter(function (x) {
      return x[0] === t.dataset.svq;
    })[0];
    if (!tp) return true;
    var lg0 = lgOf(l0),
      lk0 = lg0 === "IT" || lg0 === "HI" || lg0 === "PA" ? lg0 : "EN",
      nm = String(l0.name || "").split(/\s+/)[0] || "";
    nm = nm ? nm.charAt(0).toUpperCase() + nm.slice(1).toLowerCase() : "";
    var tx0 = tp[2][lk0]
      .replace(/\{n\}\s?/g, nm ? nm + " " : "")
      .replace(/ ,/g, ",")
      .replace(/Hello ,/, "Hello,");
    AG.spMode = waWin(l0).open ? "wa" : "note";
    spR();
    var i0 = $("ni_" + l0.id);
    if (i0) {
      i0.value = tx0;
      try {
        spGrow(i0);
      } catch (e) {}
      i0.focus();
    }
    return true;
  }
  if (t.dataset.ixd !== undefined && t.dataset.ixl) {
    ixSet(t.dataset.ixl, t.dataset.ixd || "");
    return true;
  }
  if (t.dataset.ixm) {
    try {
      localStorage.setItem("ag_ixm", ixM() ? "0" : "1");
    } catch (e) {}
    spR();
    return true;
  }
  if (t.dataset.ixt) {
    ixTrans(t.dataset.ixt, t.dataset.ixtx || "");
    return true;
  }
  var l = AG.leads.filter(function (x) {
    return x.id === AG.spId;
  })[0];
  if (t.dataset.ixq && l) {
    var a = t.dataset.ixq.split("|"),
      tp = IXT[a[0]] && IXT[a[0]][a[1]];
    if (!tp) return true;
    var lg = lgOf(l),
      lk = lg === "IT" || lg === "HI" || lg === "PA" ? lg : "EN",
      nm = String(l.name || "").split(/\s+/)[0] || "";
    nm = nm ? nm.charAt(0).toUpperCase() + nm.slice(1).toLowerCase() : "";
    var tx = tp[lk]
      .replace(/\{n\}\s?/g, nm ? nm + " " : "")
      .replace(/ ,/g, ",")
      .replace(/Hello ,/, "Hello,");
    AG.spMode = waWin(l).open ? "wa" : "note";
    spR();
    var i = $("ni_" + l.id);
    if (i) {
      i.value = tx;
      try {
        spGrow(i);
      } catch (e) {}
      i.focus();
    }
    return true;
  }
  if (t.dataset.ixn && l) {
    var b = t.dataset.ixn.split("|"),
      nt = (IXNT[b[0]] || []).filter(function (x) {
        return x[0] === b[1];
      })[0];
    if (!nt) return true;
    var txt = IXK[b[0]].ic + " " + IXK[b[0]].t + ": " + nt[1];
    pushNote(l.id, txt, null, function () {});
    evLog("req_note", l, txt);
    return true;
  }
  return false;
}

export function init() {
  $("aitest").onclick = function () {
    var o = $("aires");
    o.textContent = "Testing...";
    o.style.color = "";
    AG.sb.functions.invoke("crm-ai", { body: { action: "health" } }).then(function (r) {
      var d = r.data || {};
      if (r.error || !d.ok) {
        o.style.color = "#c0392b";
        o.textContent = r.error
          ? "The crm-ai function is not deployed yet (Supabase > Edge Functions > deploy crm-ai.ts)."
          : d.error || "Failed";
        return;
      }
      if (!d.key) {
        o.style.color = "#c0392b";
        o.textContent =
          "No AI key found. Add ANTHROPIC_API_KEY in Edge Functions > Secrets, then Deploy whatsapp-webhook and crm-ai again.";
        return;
      }
      if (!d.works) {
        o.style.color = "#c0392b";
        o.textContent = "Key found (" + d.key_len + " letters) but the AI refused: " + d.error;
        return;
      }
      o.style.color = "#1a8f5a";
      o.textContent = "AI is working (key found, model " + d.model + "). Note: the webhook needs a redeploy after the key was added.";
    });
  };
  $("ailr").onclick = aiLog;
  AG.bfRows = [];
  $("bfmk").onclick = function () {
    var b = $("bfmk");
    b.disabled = true;
    $("bfsum").textContent = "Checking old chats...";
    AG.sb.rpc("wa_backfill_preview", { p_days: parseInt($("bfdays").value, 10) }).then(function (r) {
      b.disabled = false;
      if (r.error) {
        $("bfsum").textContent = "";
        toast("Preview failed: " + r.error.message);
        return;
      }
      toast(r.data + " proposals. Nothing has been changed yet.");
      bfLoad();
    });
  };
  $("bfai").onclick = function () {
    var b = $("bfai");
    b.disabled = true;
    var tot = 0,
      n = 0;
    (function go() {
      n++;
      $("bfsum").textContent = "Asking the AI... " + tot + " done";
      AG.sb.functions.invoke("crm-ai", { body: { action: "backfill_ai" } }).then(function (r) {
        var d = r.data || {};
        if (r.error || !d.ok) {
          b.disabled = false;
          toast(r.error ? "crm-ai is not deployed yet." : d.error || "AI failed");
          bfLoad();
          return;
        }
        tot += d.done || 0;
        if (d.errors && !d.done) {
          b.disabled = false;
          toast("AI error: " + (d.last_error || "unknown"));
          bfLoad();
          return;
        }
        if (d.remaining > 0 && n < 20) go();
        else {
          b.disabled = false;
          toast("AI looked at " + tot + " unclear chats. Nothing has been changed yet.");
          bfLoad();
          aiLog();
        }
      });
    })();
  };
  $("bfall").onclick = function () {
    document.querySelectorAll("#bflist [data-bf]").forEach(function (c) {
      var row = AG.bfRows.filter(function (x) {
        return x.lead_id === c.dataset.bf;
      })[0];
      c.checked = !!(row && row.new_stage);
    });
  };
  $("bfnone").onclick = function () {
    document.querySelectorAll("#bflist [data-bf]").forEach(function (c) {
      c.checked = false;
    });
  };
  $("bfapply").onclick = function () {
    var ids = [].slice.call(document.querySelectorAll("#bflist [data-bf]:checked")).map(function (c) {
      return c.dataset.bf;
    });
    if (!ids.length) {
      toast("Tick at least one chat first.");
      return;
    }
    ask(
      "Apply " +
        ids.length +
        " ticked changes now? Stages move forward only, each change is written in the lead's history and can be undone.",
      { ok: "Apply" },
      function () {
        AG.sb.rpc("wa_backfill_apply", { p_leads: ids }).then(function (r) {
          if (r.error) {
            toast("Apply failed: " + r.error.message);
            return;
          }
          var d = r.data || {};
          toast(
            "Done: " +
              (d.moved || 0) +
              " moved, " +
              (d.review_tags || 0) +
              " tags, " +
              (d.skipped || 0) +
              " skipped (locked / already there)."
          );
          loadLeads();
          bfLoad();
        });
      }
    );
  };
  $("maid").onclick = aiOpen;
  $("aix").onclick = function () {
    $("aidlg").close();
  };
  $("aidlg").addEventListener("click", function (e) {
    if (e.target === $("aidlg")) $("aidlg").close();
  });
  $("mchk").onclick = function () {
    $("umenu").hidden = true;
    toast("Checking...");
    AG.sb.rpc("crm_health").then(function (r) {
      if (r.error) {
        toast("Check failed: " + r.error.message + " - run chat-setup.sql again.");
        return;
      }
      var d = r.data || {},
        L = [
          ["Chat notifications trigger", d.chat_trigger],
          ["Assigned-client alert (alerts-setup.sql)", d.assign_alert],
          ["Stage-change alert (notify-setup.sql)", d.status_alert],
          ["Online & work hours (presence-setup.sql)", d.online_tracking],
          ["Holidays (holidays-setup.sql)", d.holidays],
          ["Auto stage sorting (autostage-setup.sql)", d.auto_sort],
          ["WhatsApp inbox", d.wa_inbox],
          ["WhatsApp ingest function", d.wa_ingest],
          ["Vault", d.vault_items],
          ["Quick replies", d.quick_replies],
          ["Notifications", d.notifications]
        ],
        bad = L.filter(function (x) {
          return !x[1];
        }).map(function (x) {
          return x[0];
        });
      var f = function (t) {
        return t ? new Date(t).toLocaleString("en-GB", { timeZone: "Europe/Rome" }) : "never";
      };
      ask(
        (bad.length
          ? "MISSING: " + bad.join(", ") + ".\nRun chat-setup.sql / whatsapp-setup.sql / vault-setup.sql again in Supabase SQL Editor.\n\n"
          : "All set-up parts are in place.\n\n") +
          "Last WhatsApp message received: " +
          f(d.last_incoming) +
          "\nLast WhatsApp message sent from CRM: " +
          f(d.last_outgoing),
        { ok: "OK" },
        function () {}
      );
    });
  };
}

export function init2() {
  AG.LGC = {};
  AG.LGM = {};
  AG.LGMN = 0;
  AG.IXN = {
    date: ixRx([
      "\u0924\u093e\u0930\u0940\u0916 \u092c\u0926\u0932",
      "\u0924\u093e\u0930\u0940\u0916\u093c \u092c\u0926\u0932",
      "\u0924\u093e\u0930\u0940\u0916 \u091a\u0947\u0902\u091c",
      "\u0924\u093e\u0930\u0940\u0916 \u0906\u0917\u0947",
      "\u0924\u093e\u0930\u0940\u0916 \u092a\u0940\u091b\u0947",
      "\u0921\u0947\u091f \u092c\u0926\u0932",
      "\u0921\u0947\u091f \u091a\u0947\u0902\u091c",
      "\u0921\u0947\u091f \u0906\u0917\u0947",
      "\u0921\u0947\u091f \u092a\u0940\u091b\u0947",
      "\u092b\u094d\u0932\u093e\u0907\u091f \u092c\u0926\u0932",
      "\u092b\u094d\u0932\u093e\u0907\u091f \u091a\u0947\u0902\u091c",
      "\u091f\u093f\u0915\u091f \u092c\u0926\u0932",
      "\u091f\u093f\u0915\u091f \u091a\u0947\u0902\u091c",
      "\u0909\u0921\u093c\u093e\u0928 \u092c\u0926\u0932",
      "\u0924\u093f\u0925\u093f \u092c\u0926\u0932",
      "\u0926\u093f\u0928\u093e\u0902\u0915 \u092c\u0926\u0932",
      "\u0930\u0940\u0936\u0947\u0921\u094d\u092f\u0942\u0932",
      "\u0a24\u0a3e\u0a30\u0a40\u0a16 \u0a2c\u0a26\u0a32",
      "\u0a24\u0a30\u0a40\u0a15 \u0a2c\u0a26\u0a32",
      "\u0a21\u0a47\u0a1f \u0a2c\u0a26\u0a32",
      "\u0a21\u0a47\u0a1f \u0a1a\u0a47\u0a02\u0a1c",
      "\u0a24\u0a3e\u0a30\u0a40\u0a16 \u0a1a\u0a47\u0a02\u0a1c",
      "\u0a24\u0a30\u0a40\u0a15 \u0a1a\u0a47\u0a02\u0a1c",
      "\u0a24\u0a3e\u0a30\u0a40\u0a16 \u0a05\u0a71\u0a17\u0a47",
      "\u0a24\u0a3e\u0a30\u0a40\u0a16 \u0a2a\u0a3f\u0a71\u0a1b\u0a47",
      "\u0a24\u0a30\u0a40\u0a15 \u0a05\u0a71\u0a17\u0a47",
      "\u0a24\u0a30\u0a40\u0a15 \u0a2a\u0a3f\u0a71\u0a1b\u0a47",
      "\u0a21\u0a47\u0a1f \u0a05\u0a71\u0a17\u0a47",
      "\u0a21\u0a47\u0a1f \u0a2a\u0a3f\u0a71\u0a1b\u0a47",
      "\u0a2b\u0a32\u0a3e\u0a08\u0a1f \u0a2c\u0a26\u0a32",
      "\u0a2b\u0a32\u0a3e\u0a08\u0a1f \u0a1a\u0a47\u0a02\u0a1c",
      "\u0a1f\u0a3f\u0a15\u0a1f \u0a2c\u0a26\u0a32",
      "\u0a1f\u0a3f\u0a15\u0a1f \u0a1a\u0a47\u0a02\u0a1c",
      "\u0a2e\u0a3f\u0a24\u0a40 \u0a2c\u0a26\u0a32",
      "\u09a4\u09be\u09b0\u09bf\u0996 \u09ac\u09a6\u09b2",
      "\u09a4\u09be\u09b0\u09bf\u0996 \u09aa\u09b0\u09bf\u09ac\u09b0\u09cd\u09a4\u09a8",
      "\u0ba4\u0bc7\u0ba4\u0bbf \u0bae\u0bbe\u0bb1\u0bcd\u0bb1",
      "\u0ba4\u0bc7\u0ba4\u0bbf\u0baf\u0bc8 \u0bae\u0bbe\u0bb1\u0bcd\u0bb1",
      "\u0c24\u0c47\u0c26\u0c40 \u0c2e\u0c3e\u0c30\u0c4d\u0c1a",
      "\u0c21\u0c47\u0c1f\u0c4d \u0c2e\u0c3e\u0c30\u0c4d\u0c1a",
      "\u0aa4\u0abe\u0ab0\u0ac0\u0a96 \u0aac\u0aa6\u0ab2",
      "\u0aa1\u0ac7\u0a9f \u0aac\u0aa6\u0ab2",
      "\u0d24\u0d40\u0d2f\u0d24\u0d3f \u0d2e\u0d3e\u0d31\u0d4d\u0d31",
      "\u0cb0\u0cbf\u0cb6\u0cc6\u0ca1\u0ccd\u0caf\u0cc2\u0cb2",
      "\u0ca6\u0cbf\u0ca8\u0cbe\u0c82\u0c95 \u0cac\u0ca6\u0cb2",
      "\u062a\u0627\u0631\u06cc\u062e \u0628\u062f\u0644",
      "\u0688\u06cc\u0679 \u0628\u062f\u0644",
      "\u062a\u0627\u0631\u06cc\u062e \u062a\u0628\u062f\u06cc\u0644"
    ]),
    cancel: ixRx([
      "\u0915\u0948\u0902\u0938\u0932",
      "\u0915\u0948\u0928\u094d\u0938\u0932",
      "\u0915\u0947\u0902\u0938\u0932",
      "\u0915\u0948\u0902\u0938\u093f\u0932",
      "\u0915\u0948\u0902\u0938\u0932\u0947\u0936\u0928",
      "\u0930\u0926\u094d\u0926",
      "\u0928\u093f\u0930\u0938\u094d\u0924",
      "\u0a15\u0a48\u0a02\u0a38\u0a32",
      "\u0a15\u0a48\u0a02\u0a38\u0a3f\u0a32",
      "\u0a15\u0a48\u0a28\u0a38\u0a32",
      "\u0a30\u0a71\u0a26",
      "\u09ac\u09be\u09a4\u09bf\u09b2",
      "\u0995\u09cd\u09af\u09be\u09a8\u09b8\u09c7\u09b2",
      "\u0ba4\u0bc2\u0bb0\u0bcd\u0ba4\u0bcd\u0ba4\u0bc1",
      "\u0bb0\u0ba4\u0bcd\u0ba4\u0bc1",
      "\u0b95\u0bc7\u0ba9\u0bcd\u0b9a\u0bb2\u0bcd",
      "\u0c30\u0c26\u0c4d\u0c26\u0c41",
      "\u0c15\u0c4d\u0c2f\u0c3e\u0c28\u0c4d\u0c38\u0c3f\u0c32\u0c4d",
      "\u0ab0\u0aa6 \u0a95\u0ab0",
      "\u0a95\u0ac7\u0aa8\u0acd\u0ab8\u0ab2",
      "\u0d31\u0d26\u0d4d\u0d26",
      "\u0d15\u0d4d\u0d2f\u0d3e\u0d7b\u0d38\u0d7d",
      "\u0cb0\u0ca6\u0ccd\u0ca6\u0cc1",
      "\u0c95\u0ccd\u0caf\u0cbe\u0ca8\u0ccd\u0cb8\u0cb2\u0ccd",
      "\u0645\u0646\u0633\u0648\u062e",
      "\u06a9\u06cc\u0646\u0633\u0644",
      "\u0b2c\u0b3e\u0b24\u0b3f\u0b32"
    ]),
    refund: ixRx([
      "\u0930\u093f\u092b\u0902\u0921",
      "\u0930\u093f\u092b\u0923\u094d\u0921",
      "\u0930\u0940\u092b\u0902\u0921",
      "\u0930\u093f\u092b\u0928\u094d\u0921",
      "\u092a\u0948\u0938\u0947 \u0935\u093e\u092a\u0938",
      "\u092a\u0948\u0938\u093e \u0935\u093e\u092a\u0938",
      "\u092a\u0948\u0938\u0947 \u0932\u094c\u091f",
      "\u092a\u0948\u0938\u0947 \u0935\u093e\u092a\u093f\u0938",
      "\u0930\u0941\u092a\u092f\u0947 \u0935\u093e\u092a\u0938",
      "\u0930\u093e\u0936\u093f \u0935\u093e\u092a\u0938",
      "\u0927\u0928\u0935\u093e\u092a\u0938\u0940",
      "\u0a30\u0a3f\u0a2b\u0a70\u0a21",
      "\u0a30\u0a40\u0a2b\u0a70\u0a21",
      "\u0a2a\u0a48\u0a38\u0a47 \u0a35\u0a3e\u0a2a\u0a38",
      "\u0a2a\u0a48\u0a38\u0a47 \u0a35\u0a3e\u0a2a\u0a3f\u0a38",
      "\u0a2a\u0a48\u0a38\u0a47 \u0a2e\u0a4b\u0a5c",
      "\u0a2a\u0a48\u0a38\u0a47 \u0a2e\u0a41\u0a5c",
      "\u0a2a\u0a48\u0a38\u0a47 \u0a35\u0a3e\u0a2a\u0a38\u0a40",
      "\u09b0\u09bf\u09ab\u09be\u09a8\u09cd\u09a1",
      "\u099f\u09be\u0995\u09be \u09ab\u09c7\u09b0\u09a4",
      "\u0bb0\u0bc0\u0baa\u0bcd\u0baa\u0ba3\u0bcd\u0b9f\u0bcd",
      "\u0bb0\u0bc0\u0b83\u0baa\u0ba3\u0bcd\u0b9f\u0bcd",
      "\u0baa\u0ba3\u0bae\u0bcd \u0ba4\u0bbf\u0bb0\u0bc1\u0bae\u0bcd\u0baa",
      "\u0c30\u0c40\u0c2b\u0c02\u0c21\u0c4d",
      "\u0c21\u0c2c\u0c4d\u0c2c\u0c41 \u0c24\u0c3f\u0c30\u0c3f\u0c17\u0c3f",
      "\u0ab0\u0abf\u0aab\u0a82\u0aa1",
      "\u0aaa\u0ac8\u0ab8\u0abe \u0aaa\u0abe\u0a9b\u0abe",
      "\u0d31\u0d40\u0d2b\u0d23\u0d4d\u0d1f\u0d4d",
      "\u0d2a\u0d23\u0d02 \u0d24\u0d3f\u0d30\u0d3f\u0d15\u0d46",
      "\u0cb0\u0cbf\u0cab\u0c82\u0ca1\u0ccd",
      "\u0cb9\u0ca3 \u0cb5\u0cbe\u0caa\u0cb8\u0ccd",
      "\u0631\u06cc\u0641\u0646\u0688",
      "\u067e\u06cc\u0633\u06d2 \u0648\u0627\u067e\u0633",
      "\u0631\u0642\u0645 \u0648\u0627\u067e\u0633"
    ])
  };
  AG.IXIT = ixW(
    "il lo la le gli un una uno del della dei delle che non per con sono vorrei voglio buongiorno buonasera grazie ciao biglietto biglietti volo voli prenotazione partenza ritorno posso possibile quando come anche mi sul nel nella nei questo questa quanto costa prezzo salve scusi scusa gentile cortesemente avete avrei sarebbe potete potrei andata soldi indietro rimborso annullare cancellare cambiare spostare cambio piu oggi domani vorremmo siamo abbiamo mio mia miei nostra"
  );
  AG.IXEN = ixW(
    "the is are am was i you your my we can could would should please want need wish have has will with this that what how when where which does did no yes and or but for from to of in on at it its if hi hello thanks thank sir madam dear available send let know any also get got just like there their them they our us by be been about today tomorrow"
  );
  AG.IXPA = ixW(
    "tusi tussi tuhanu tuhada tuhadi tuhade tuade mainu menu sanu saanu sada sadi sade kithe kive kiven kida haiga hega hegi chahida chahidi chaida chahide dasso dasseo dass ditta kitta kitti naal nal wich vich hanji hnji ohdi ohda ohnu ohna layi lyi paaji paji veere asi assi aunda auni aaunda sohni"
  );
  AG.IXHI = ixW(
    "hai hain hoon kya nahi nahin nhi mujhe muje mera meri mere mereko aap aapka aapki apka apki aapko chahiye chahie batao bataiye bataye kaise kitna kitne kab kyun kyu hum hamara hamari hamare tum tumhara kijiye kijiyega dijiye raha rahi rahe hoga hogi lekin aur bhai bhaiya namaste namaskar dhanyavad shukriya kripya"
  );
  AG.IXIN = ixW(
    "chhe chhu shu mane tamne tamaro tamaru nathi ami apni apnar korte kore chai lagbe naan nan enakku venum venam irukku pannunga nenu naaku naku kavali kavalsi cheyandi ledu undi mala aahe ahe pahije karaycha njan enikku ano nanage beku madi"
  );
  document.addEventListener(
    "click",
    function (e) {
      var b = e.target.closest && e.target.closest("[data-ixp]");
      if (b && $("board") && $("board").contains(b)) {
        e.stopPropagation();
        e.preventDefault();
        ixPop(b.dataset.ixp, b);
        return;
      }
      var d = e.target.closest && e.target.closest("#ixpop [data-ixd]");
      if (d) {
        ixSet(d.dataset.ixl, d.dataset.ixd || "");
        ixPopX();
        return;
      }
      if (!(e.target.closest && e.target.closest("#ixpop"))) ixPopX();
    },
    true
  );
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") ixPopX();
  });
  document.addEventListener("change", function (e) {
    var s = e.target && e.target.dataset && e.target.dataset.ixs;
    if (s) {
      ixStage(s, e.target.value);
      ixPopX();
    }
  });
  AG.SVK = {
    sv: { ai: "air_suvidha_e_arrival", rx: SVRX, ic: "🛂", t: "Air Suvidha / e-Arrival", c: "sv" },
    vi: { ai: "visa_evisa_request", rx: VIRX, ic: "🛂", t: "Visa / e-Visa", c: "vi" },
    tp: { ai: "tour_package_inquiry", rx: TPRX, ic: "🧳", t: "Tour Package", c: "tp" }
  };
  AG.SVC = { n: -1, t: 0, m: {} };
  setInterval(function () {
    if (document.body.classList.contains("authed"))
      try {
        ixScan();
      } catch (e) {}
  }, 4000);
  AG._ln2 = AG.loadNotes;
  AG.loadNotes = function () {
    var r = AG._ln2.apply(this, arguments);
    try {
      if (r && r.then)
        r.then(function () {
          setTimeout(ixScan, 300);
        });
    } catch (e) {}
    return r;
  };
}
