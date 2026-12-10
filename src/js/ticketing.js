// ticketing.js  (generated from the original single-file CRM; see REFACTOR-MAP.md)
import { AG } from "./state.js";
import { $, esc, waOpen } from "./utils.js";
import { ckey, cstat, done, hidden, ntime, render, setSt } from "./leads.js";
import { toast } from "./components/toast.js";
import { ask } from "./components/modal.js";
import { lsg } from "./services/storage.js";
import { spGrow } from "./components/forms.js";
import { copyTx } from "./vault.js";
import { ACT } from "./notifications.js";
import { boardR, fmtW, lastMsg, sigOf, thrOf, waitOf } from "./dashboard.js";
import { sendWa, spR, tmpRefresh, waWin } from "./whatsapp.js";
import { openSide } from "./components/sidebar.js";
import { pdExtract, pdGds, pdOpen, pdWarn, toolCall, toolErr } from "./documents.js";
import { ixLead, ixLine, ixNorm, ixRep } from "./ai.js";
import { regCsv } from "./components/tables.js";
import { prChange, prClick, prToggle } from "./payments.js";

const EVSEEN = {};

function evRow(a, l, detail, mins, ukey, sys) {
  var r = {
    action: a,
    user_id: sys ? null : AG.me || null,
    lead_id: l ? l.id : null,
    lead_name: l ? l.name || "" : "",
    detail: detail || "",
    staff_id: sys ? (l && l.assigneeId) || null : AG.me || null
  };
  if (mins != null) r.mins = mins;
  if (ukey) r.ukey = ukey;
  return r;
}

export function evLog(a, l, detail, mins, ukey, sys) {
  if (!AG.sb || !AG.me) return;
  try {
    AG.sb
      .from("activity_log")
      .insert(evRow(a, l, detail, mins, ukey, sys))
      .then(
        function (r) {
          if (r && r.error && String(r.error.code) !== "23505") {
            try {
              console.warn("activity log:", r.error.message);
            } catch (e) {}
          }
        },
        function () {}
      );
  } catch (e) {}
}

export function evSent(n) {
  var l = AG.leads.filter(function (x) {
    return x.id === n.leadId;
  })[0];
  if (!l) return;
  if (n.evr)
    evLog(
      "alert_resolved",
      l,
      "Replied after " + n.evr.mn + " min (" + (n.evr.mn > 60 ? "Red" : "Amber") + ")" + (n.evr.hot ? " · 🔥 hot lead" : ""),
      n.evr.mn,
      n.evr.key
    );
  if (n.evq) evLog("quote", l, "Quote sent to the client on WhatsApp");
}

export function evScan() {
  if (!AG.sb || !AG.me || !AG.leads.length) return;
  var now = Date.now(),
    seen = {},
    rows = [];
  AG.leads.forEach(function (l) {
    if (hidden(l) || done(l)) return;
    var k = ckey(l);
    if (seen[k]) return;
    seen[k] = 1;
    var lm = lastMsg(l);
    if (!lm || String(lm.text || "").indexOf("WhatsApp ↙") !== 0) return;
    var at = lm.at || 0,
      age = now - at,
      w = waitOf(l, lm),
      as = l.assignee ? " · Assigned: " + l.assignee : "";
    if (w && w.lv === "red" && age < 12 * 36e5) {
      var k1 = "red|" + l.id + "|" + at;
      if (!EVSEEN[k1]) {
        EVSEEN[k1] = 1;
        rows.push(evRow("alert_red", l, "Client waiting " + w.t + " for a reply (" + l.status + ")" + as, Math.round(age / 6e4), k1, true));
      }
    }
    var sg = sigOf(l);
    if (sg.hot && age < 6 * 36e5) {
      var k2 = "hot|" + l.id + "|" + at;
      if (!EVSEEN[k2]) {
        EVSEEN[k2] = 1;
        rows.push(evRow("alert_hot", l, sg.hot.why + as, null, k2, true));
      }
    }
  });
  if (rows.length)
    try {
      AG.sb
        .from("activity_log")
        .upsert(rows.slice(0, 60), { onConflict: "ukey", ignoreDuplicates: true })
        .then(
          function () {},
          function () {}
        );
    } catch (e) {}
}

const GHST = ["Quote Sent", "Waiting client", "Date Change", "New query", "Missed Call"];

export function ghostOf(l) {
  if (hidden(l) || done(l) || GHST.indexOf(l.status) < 0) return null;
  var a = thrOf(l),
    at = 0;
  if (a.length) {
    var z = a[a.length - 1];
    if (z.d !== 2) return null;
    at = z.at;
  } else if (l.status === "Quote Sent") at = l.qAt || 0;
  if (!at) return null;
  var ms = Date.now() - at;
  return ms >= 864e5 ? { lv: 24, t: fmtW(ms) } : ms >= 6 * 36e5 ? { lv: 6, t: fmtW(ms) } : null;
}

export function nfuOf(l) {
  return l.status === "Follow-up" || !!ghostOf(l);
}

function sfText(l) {
  var a = thrOf(l),
    lastIn = "";
  for (var i = a.length - 1; i >= 0; i--)
    if (a[i].d === 1) {
      lastIn = a[i].t;
      break;
    }
  var nm =
      String(l.name || "")
        .trim()
        .split(/\s+/)[0] || "",
    g = ghostOf(l) || { lv: 6 },
    q = l.status === "Quote Sent" || l.status === "Waiting client" || l.status === "Date Change",
    gu = /[਀-੿]/.test(lastIn),
    dv = /[ऀ-ॿ]/.test(lastIn);
  if (gu)
    return q
      ? "ਸਤ ਸ੍ਰੀ ਅਕਾਲ " + nm + " ਜੀ \ud83d\ude4f ਅਸੀਂ ਤੁਹਾਨੂੰ ਟਿਕਟ ਦਾ ਕੋਟ ਭੇਜਿਆ ਸੀ। ਕੀ ਤੁਸੀਂ ਬੁਕਿੰਗ ਕਰਵਾਉਣਾ ਚਾਹੋਗੇ? ਕਿਰਾਏ ਜਲਦੀ ਬਦਲ ਸਕਦੇ ਹਨ। - AKAAL GROUP"
      : "ਸਤ ਸ੍ਰੀ ਅਕਾਲ " +
          nm +
          " ਜੀ \ud83d\ude4f AKAAL GROUP ਨਾਲ ਸੰਪਰਕ ਕਰਨ ਲਈ ਧੰਨਵਾਦ। ਕਿਰਪਾ ਕਰਕੇ ਆਪਣਾ ਰੂਟ, ਸਫ਼ਰ ਦੀਆਂ ਤਾਰੀਖ਼ਾਂ ਅਤੇ ਯਾਤਰੀਆਂ ਦੀ ਗਿਣਤੀ ਦੱਸੋ।";
  if (dv)
    return q
      ? "नमस्ते " + nm + " जी 🙏 हमने आपको टिकट का कोट भेजा था। क्या आप बुकिंग करवाना चाहेंगे? किराए जल्दी बदल सकते हैं। - AKAAL GROUP"
      : "नमस्ते " + nm + " जी 🙏 AKAAL GROUP से संपर्क करने के लिए धन्यवाद। कृपया अपना रूट, यात्रा की तारीखें और यात्रियों की संख्या बताएं।";
  return q
    ? "Hello " +
        nm +
        " 🙏 " +
        (g.lv === 24 ? "Just a gentle reminder - " : "") +
        "we sent you the flight quote. Would you like us to go ahead and book it? Fares and seats can change quickly, so please let us know. - AKAAL GROUP"
    : "Hello " +
        nm +
        " 🙏 " +
        (g.lv === 24 ? "Just a gentle reminder - " : "") +
        "thank you for contacting AKAAL GROUP. Please share your route, travel dates and number of passengers, and we will send you the best fare.";
}

export function sfBox(l) {
  if (l.status === "Follow-up") return "";
  var g = ghostOf(l);
  if (!g) return "";
  var w = waWin(l),
    tx = sfText(l);
  var warn =
    w.open && w.left < 3 * 36e5
      ? '<div class="sfw">⏳ WhatsApp window closes in ' +
        esc(fmtW(w.left)) +
        ". Send now - after that you can only message from the WhatsApp app.</div>"
      : !w.open
        ? '<div class="sfw">The 24-hour WhatsApp window is closed. Open WhatsApp or copy the text.</div>'
        : "";
  return (
    '<div class="sfb"><b>✨ Send Smart Follow-up</b><small>no reply for ' +
    esc(g.t) +
    '</small><div class="sft">' +
    esc(tx) +
    "</div>" +
    warn +
    '<div class="sfr">' +
    (w.open
      ? '<button class="btn g s" data-sf="send">Send now</button><button class="btn s" data-sf="edit">Edit first</button>'
      : '<button class="btn g s" data-sf="wa">Open in WhatsApp</button><button class="btn s" data-sf="copy">Copy</button>') +
    "</div></div>"
  );
}

export function sfAct(k) {
  var l = AG.leads.filter(function (x) {
    return x.id === AG.spId;
  })[0];
  if (!l) return;
  var tx = sfText(l),
    g = ghostOf(l) || { lv: 6 };
  if (k === "copy") {
    copyTx(tx);
    return;
  }
  if (k === "wa") {
    waOpen(l.id, tx);
    return;
  }
  AG.spMode = "wa";
  spR();
  var i = $("ni_" + l.id);
  if (!i) return;
  i.value = tx;
  try {
    spGrow(i);
  } catch (e) {}
  if (k === "send") {
    AG.spCnt = -1;
    sendWa();
    evLog("followup", l, "Smart follow-up sent (" + g.lv + "h without reply)");
  } else i.focus();
}

const PIST = ["Ready to Issue", "Payment to confirm"];

export function piOf(l) {
  var pds = AG.docs.filter(function (d) {
      return d.leadId === l.id;
    }),
    bad = pds.some(function (d) {
      return pdWarn(d);
    }),
    ids = cstat(l).ids;
  var pp = !pds.length
    ? { ok: false, m: "No passport data yet. Extract it from the passport file." }
    : bad
      ? { ok: false, m: "A passport has expired or is valid for less than 6 months." }
      : {
          ok: true,
          m:
            pds.length +
            " passport" +
            (pds.length > 1 ? "s" : "") +
            " read, valid for more than 6 months. Names: " +
            pds
              .map(function (d) {
                return d.name;
              })
              .filter(Boolean)
              .join(", ")
        };
  var proof = AG.notesAll.some(function (n) {
    return ids.indexOf(n.leadId) > -1 && /Payment proof \(AI read\)/i.test(String(n.text || ""));
  });
  var pok = !!l.payOk || l.status === "Payment received" || (proof && !l.review && l.status !== "Payment to confirm");
  var pay = {
    ok: pok,
    m: pok
      ? l.payOk
        ? "Payment confirmed by staff."
        : "Payment proof was read and confirmed."
      : proof
        ? "Payment proof received - check the bank, then confirm."
        : "No payment proof yet."
  };
  var dt = {
    ok: !!l.dchk,
    m: l.dchk
      ? "Dates, sector and baggage checked" +
        (AG.names[String(l.dchk).split("|")[0]] ? " by " + AG.names[String(l.dchk).split("|")[0]] : "") +
        "."
      : "Compare dates, sector and baggage with the quote, then tick."
  };
  return { pp: pp, pay: pay, dt: dt, all: pp.ok && pay.ok && dt.ok, n: (pp.ok ? 1 : 0) + (pay.ok ? 1 : 0) + (dt.ok ? 1 : 0) };
}

export function piBox(l) {
  if (PIST.indexOf(l.status) < 0) return "";
  var c = piOf(l),
    id = esc(l.id);
  var chip = function (o, lab, btn) {
    return (
      '<span class="pic ' + (o.ok ? "ok" : "bad") + '" title="' + esc(o.m) + '">' + (o.ok ? "✓" : "⚠") + " " + lab + (btn || "") + "</span>"
    );
  };
  return (
    '<div class="pib' +
    (c.all ? " go" : "") +
    '"><b>' +
    (c.all ? "Ready to Issue ✓" : "Before issuing " + c.n + "/3") +
    "</b>" +
    chip(c.pp, "Passport &amp; name", c.pp.ok ? "" : '<button data-pd="' + id + '">Check</button>') +
    chip(c.pay, "Payment", c.pay.ok ? "" : '<button data-pi="pay">Confirm</button>') +
    '<span class="pic ' +
    (c.dt.ok ? "ok" : "bad") +
    '" title="' +
    esc(c.dt.m) +
    '">' +
    (c.dt.ok ? "✓" : "○") +
    ' <button class="pit" data-pi="dt">Dates, sector &amp; baggage</button></span></div>'
  );
}

export function piAct(k, id) {
  var l = AG.leads.filter(function (x) {
    return x.id === id;
  })[0];
  if (!l) return;
  var u;
  if (k === "dt") {
    var on = !l.dchk;
    u = { dchk: on ? (AG.me || "x") + "|" + Date.now() : "" };
    evLog("check", l, (on ? "Confirmed" : "Removed confirmation of") + " dates, sector and baggage");
  } else if (k === "pay") {
    u = { payOk: (AG.me || "x") + "|" + Date.now() };
    evLog("pay", l, "Payment confirmed by staff (pre-issue check)");
  } else return;
  Object.assign(l, u);
  if (AG.coll)
    AG.coll
      .doc(id)
      .update(u)
      .catch(function () {
        toast("Could not save the check.");
      });
  spR();
  render();
}

const GMON = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)";

function gistOf(t) {
  var f = [],
    m = t.match(/\b([A-Za-z]{3,})\s+(?:to|se|ton|tak|-|→)\s+([A-Za-z]{3,})\b/);
  if (m && !/^(how|want|need|you|the|and|can|will)$/i.test(m[1])) f.push(m[1] + " → " + m[2]);
  var ds = t.match(new RegExp("\\b\\d{1,2}(?:st|nd|rd|th)?\\s*" + GMON + "[a-z]*", "ig"));
  if (ds) f.push(ds.slice(0, 2).join(" / "));
  m = t.match(/(\d{1,2})\s*(?:pax|passengers?|persons?|people|adults?|log|bande|tickets?)\b/i);
  if (m) f.push(m[1] + " pax");
  m = t.match(/(?:€|eur|euro|budget)\s*\.?\s*(\d[\d.,]*)|(\d[\d.,]*)\s*(?:€|eur|euro)\b/i);
  if (m) f.push("€" + (m[1] || m[2]));
  var fs = t.split(/[.!?।\n]/)[0].trim();
  if (fs.length > 70) fs = fs.slice(0, 70) + "…";
  return (f.length ? f.join(" · ") + " · " : "") + fs;
}

export const VTR = {};

export const VTRY = {};

const VTE = {};

function loadVtr() {
  if (!AG.sb) return;
  try {
    AG.sb
      .from("voice_tr")
      .select("note_id,transcript,gist")
      .order("created_at", { ascending: false })
      .limit(1500)
      .then(
        function (r) {
          if (r.error || !r.data) return;
          var ch = false;
          r.data.forEach(function (x) {
            if (!VTR[x.note_id]) {
              VTR[x.note_id] = { t: x.transcript, g: x.gist };
              ch = true;
            }
          });
          if (ch) {
            try {
              spR();
              boardR();
            } catch (e) {}
          }
        },
        function () {}
      );
  } catch (e) {}
}

export function vtGo(id) {
  if (!AG.sb || !id) return;
  VTRY[id] = 2;
  var bad = function (m) {
    VTRY[id] = 3;
    VTE[id] = m;
    if (/not found|404|Failed to send|OPENAI_API_KEY/i.test(m)) AG.VTOFF = true;
    try {
      spR();
    } catch (e) {}
  };
  try {
    AG.sb.functions.invoke("voice-transcribe", { body: { note_id: id } }).then(
      function (r) {
        var d = r && r.data;
        if (d && d.ok) {
          VTR[id] = { t: d.transcript, g: d.gist };
          VTRY[id] = 0;
          try {
            spR();
            boardR();
          } catch (e) {}
        } else bad((d && d.error) || (r && r.error && r.error.message) || "Could not transcribe");
      },
      function (e) {
        bad(String((e && e.message) || e));
      }
    );
  } catch (e) {
    bad(String(e));
  }
}

export function gistH(n, tx, cls) {
  return gistH0(n, tx, cls) + ixLine(n, tx, cls);
}

function gistH0(n, tx, cls) {
  if (cls !== "in") return "";
  if (n.mt === "audio") {
    var v = VTR[n.id],
      ok = n.id && String(n.id).indexOf("tmp") !== 0 && String(n.id).length > 20;
    if (v)
      return (
        '<div class="gst vt" title="Click to read / hide the full text"><i>🎤</i> ' +
        esc(v.g || String(v.t).slice(0, 110)) +
        '</div><div class="vtf" hidden>' +
        esc(v.t) +
        "</div>"
      );
    var stt = VTRY[n.id];
    if (stt === 2) return '<div class="gst"><i>🎤</i> Voice note · transcribing…</div>';
    if (stt === 3)
      return (
        '<div class="gst" title="' +
        esc(VTE[n.id] || "") +
        '"><i>🎤</i> Voice note · could not transcribe <button class="vtb" data-vtr="' +
        esc(n.id) +
        '">Retry</button></div>'
      );
    if (ok && !AG.VTOFF && Date.now() - (n.at || 0) < 3 * 864e5) {
      VTRY[n.id] = 2;
      setTimeout(function () {
        vtGo(n.id);
      }, 50);
      return '<div class="gst"><i>🎤</i> Voice note · transcribing…</div>';
    }
    return (
      '<div class="gst"><i>🎤</i> Voice note' +
      (ok ? ' <button class="vtb" data-vtr="' + esc(n.id) + '">Transcribe</button>' : "") +
      "</div>"
    );
  }
  var t = String(tx || "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (t.length < 180) return "";
  return '<div class="gst" title="Quick gist of this long message"><i>✨</i> ' + esc(gistOf(t)) + "</div>";
}

const QB = {};

const QBLAST = "";

const QCITY = {
  MXP: "MILAN",
  LIN: "MILAN",
  BGY: "BERGAMO",
  FCO: "ROME",
  CIA: "ROME",
  VCE: "VENICE",
  TSF: "TREVISO",
  BLQ: "BOLOGNA",
  TRN: "TURIN",
  VRN: "VERONA",
  NAP: "NAPLES",
  FLR: "FLORENCE",
  PSA: "PISA",
  GOA: "GENOA",
  BRI: "BARI",
  CTA: "CATANIA",
  PMO: "PALERMO",
  CAG: "CAGLIARI",
  OLB: "OLBIA",
  ATQ: "AMRITSAR",
  DEL: "DELHI",
  BOM: "MUMBAI",
  IXC: "CHANDIGARH",
  AMD: "AHMEDABAD",
  BLR: "BENGALURU",
  HYD: "HYDERABAD",
  MAA: "CHENNAI",
  CCU: "KOLKATA",
  COK: "KOCHI",
  TRV: "TRIVANDRUM",
  CCJ: "KOZHIKODE",
  GOI: "GOA",
  GOX: "GOA",
  JAI: "JAIPUR",
  LKO: "LUCKNOW",
  VNS: "VARANASI",
  PAT: "PATNA",
  PNQ: "PUNE",
  NAG: "NAGPUR",
  BDQ: "VADODARA",
  STV: "SURAT",
  SXR: "SRINAGAR",
  IXJ: "JAMMU",
  DED: "DEHRADUN",
  ISB: "ISLAMABAD",
  LHE: "LAHORE",
  KHI: "KARACHI",
  DAC: "DHAKA",
  KTM: "KATHMANDU",
  CMB: "COLOMBO",
  IXA: "AGARTALA",
  GAU: "GUWAHATI",
  IDR: "INDORE",
  BBI: "BHUBANESWAR",
  RPR: "RAIPUR",
  IXR: "RANCHI",
  VTZ: "VISAKHAPATNAM",
  IXM: "MADURAI",
  CJB: "COIMBATORE",
  IXE: "MANGALORE",
  UDR: "UDAIPUR",
  JDH: "JODHPUR",
  BHO: "BHOPAL",
  LUH: "LUDHIANA",
  PGH: "PANTNAGAR",
  AIP: "ADAMPUR",
  HSR: "HALWARA",
  DOH: "DOHA",
  DXB: "DUBAI",
  SHJ: "SHARJAH",
  AUH: "ABU DHABI",
  RUH: "RIYADH",
  JED: "JEDDAH",
  DMM: "DAMMAM",
  MED: "MADINAH",
  MCT: "MUSCAT",
  BAH: "BAHRAIN",
  KWI: "KUWAIT",
  AMM: "AMMAN",
  CAI: "CAIRO",
  IST: "ISTANBUL",
  SAW: "ISTANBUL",
  DWC: "DUBAI",
  RKT: "RAS AL KHAIMAH",
  TLV: "TEL AVIV",
  BEY: "BEIRUT",
  BGW: "BAGHDAD",
  IKA: "TEHRAN",
  ADD: "ADDIS ABABA",
  NBO: "NAIROBI",
  LHR: "LONDON",
  LGW: "LONDON",
  STN: "LONDON",
  LTN: "LONDON",
  LCY: "LONDON",
  MAN: "MANCHESTER",
  BHX: "BIRMINGHAM",
  EDI: "EDINBURGH",
  GLA: "GLASGOW",
  DUB: "DUBLIN",
  FRA: "FRANKFURT",
  MUC: "MUNICH",
  DUS: "DUSSELDORF",
  BER: "BERLIN",
  HAM: "HAMBURG",
  STR: "STUTTGART",
  CDG: "PARIS",
  ORY: "PARIS",
  LYS: "LYON",
  NCE: "NICE",
  MRS: "MARSEILLE",
  AMS: "AMSTERDAM",
  BRU: "BRUSSELS",
  ZRH: "ZURICH",
  GVA: "GENEVA",
  VIE: "VIENNA",
  MAD: "MADRID",
  BCN: "BARCELONA",
  LIS: "LISBON",
  OPO: "PORTO",
  ATH: "ATHENS",
  WAW: "WARSAW",
  PRG: "PRAGUE",
  BUD: "BUDAPEST",
  CPH: "COPENHAGEN",
  ARN: "STOCKHOLM",
  OSL: "OSLO",
  HEL: "HELSINKI",
  OTP: "BUCHAREST",
  SOF: "SOFIA",
  BEG: "BELGRADE",
  ZAG: "ZAGREB",
  TIA: "TIRANA",
  TAS: "TASHKENT",
  KBP: "KYIV",
  SVO: "MOSCOW",
  DME: "MOSCOW",
  YYZ: "TORONTO",
  YVR: "VANCOUVER",
  YUL: "MONTREAL",
  YYC: "CALGARY",
  YEG: "EDMONTON",
  YOW: "OTTAWA",
  YWG: "WINNIPEG",
  JFK: "NEW YORK",
  EWR: "NEW YORK",
  LGA: "NEW YORK",
  BOS: "BOSTON",
  IAD: "WASHINGTON",
  ORD: "CHICAGO",
  ATL: "ATLANTA",
  MIA: "MIAMI",
  DFW: "DALLAS",
  IAH: "HOUSTON",
  LAX: "LOS ANGELES",
  SFO: "SAN FRANCISCO",
  SEA: "SEATTLE",
  YYT: "ST JOHNS",
  SIN: "SINGAPORE",
  BKK: "BANGKOK",
  DMK: "BANGKOK",
  KUL: "KUALA LUMPUR",
  HKG: "HONG KONG",
  PEK: "BEIJING",
  PVG: "SHANGHAI",
  CAN: "GUANGZHOU",
  ICN: "SEOUL",
  NRT: "TOKYO",
  HND: "TOKYO",
  KIX: "OSAKA",
  MNL: "MANILA",
  CGK: "JAKARTA",
  DPS: "BALI",
  SGN: "HO CHI MINH",
  HAN: "HANOI",
  SYD: "SYDNEY",
  MEL: "MELBOURNE",
  BNE: "BRISBANE",
  PER: "PERTH",
  AKL: "AUCKLAND"
};

const QAIRC = {
  QR: "QATAR  AIR",
  EY: "ETIHAD AIRWAYS",
  EK: "EMIRATES",
  AI: "AIR INDIA",
  LH: "LUFTHANSA",
  TK: "TURKISH AIRLINES",
  AZ: "ITA AIRWAYS",
  SV: "SAUDIA",
  WY: "OMAN AIR",
  G9: "AIR ARABIA",
  FZ: "FLYDUBAI",
  AF: "AIR FRANCE",
  KL: "KLM",
  BA: "BRITISH AIRWAYS",
  LX: "SWISS",
  OS: "AUSTRIAN AIRLINES",
  SN: "BRUSSELS AIRLINES",
  IB: "IBERIA",
  TP: "TAP AIR PORTUGAL",
  A3: "AEGEAN AIRLINES",
  LO: "LOT POLISH AIRLINES",
  JU: "AIR SERBIA",
  ET: "ETHIOPIAN AIRLINES",
  MS: "EGYPTAIR",
  GF: "GULF AIR",
  KU: "KUWAIT AIRWAYS",
  RJ: "ROYAL JORDANIAN",
  XY: "FLYNAS",
  PK: "PAKISTAN INTERNATIONAL AIRLINES",
  "6E": "INDIGO",
  UK: "VISTARA",
  SG: "SPICEJET",
  IX: "AIR INDIA EXPRESS",
  UL: "SRILANKAN AIRLINES",
  BG: "BIMAN BANGLADESH",
  SQ: "SINGAPORE AIRLINES",
  TG: "THAI AIRWAYS",
  MH: "MALAYSIA AIRLINES",
  CX: "CATHAY PACIFIC",
  AC: "AIR CANADA",
  AA: "AMERICAN AIRLINES",
  DL: "DELTA AIR LINES",
  UA: "UNITED AIRLINES",
  QF: "QANTAS",
  W6: "WIZZ AIR",
  FR: "RYANAIR",
  U2: "EASYJET",
  VY: "VUELING",
  EW: "EUROWINGS",
  HY: "UZBEKISTAN AIRWAYS",
  J2: "AZERBAIJAN AIRLINES",
  PS: "UKRAINE INTERNATIONAL",
  KC: "AIR ASTANA",
  SU: "AEROFLOT"
};

const QBAGS = ["45+7 KG", "40+7 KG", "30+7 KG", "23+23+7 KG", "20+20+7 KG", "23+8 KG", "20+7 KG", "Hand Bag"];

function qCity(c) {
  return QCITY[c] || c;
}

function qbGds(raw) {
  var d = parsePnr(raw),
    g = d.segs;
  if (!g.length) return null;
  var MI = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 },
    dn = [],
    prev = -1,
    off = 0;
  g.forEach(function (x) {
    var p = x.date.split(" "),
      n = MI[p[1]] * 31 + +p[0] + off;
    if (prev >= 0 && n < prev - 100) {
      off += 372;
      n += 372;
    }
    dn.push(n);
    prev = n;
  });
  var o = g[0].sector.slice(0, 3),
    last = g[g.length - 1].sector.slice(3),
    ret = g.length > 1 && last === o,
    k = -1,
    mx = 0;
  if (ret) {
    for (var i = 0; i < g.length - 1; i++) {
      var gp = dn[i + 1] - dn[i];
      if (gp >= 1 && gp > mx) {
        mx = gp;
        k = i;
      }
    }
  }
  var dest = k >= 0 ? g[k].sector.slice(3) : last;
  var codes = [];
  g.forEach(function (x) {
    if (x.air && codes.indexOf(x.air) < 0) codes.push(x.air);
  });
  return {
    route: qCity(o) + " TO " + qCity(dest),
    dates: k >= 0 ? g[0].date + " TO " + g[k + 1].date : g[0].date,
    air: codes
      .map(function (c) {
        return QAIRC[c] || c;
      })
      .join(" / "),
    n: g.length
  };
}

function qbVal(v, kind) {
  v = String(v || "").trim();
  if (!v) return "";
  if (kind === "price") {
    var x = v.replace(/\s*(?:€|EUR)\s*/gi, "").trim();
    return /^[\d.,]+$/.test(x) ? x + " EUR" : v;
  }
  var y = v.replace(/(?:\s*KGS?\.?)+\s*$/i, "").trim();
  return /^\d{1,2}(?:\s*\+\s*\d{1,2}){0,2}$/.test(y) ? y.replace(/\s+/g, "") + " KG" : v;
}

function qbRead() {
  var o = {};
  ["route", "dates", "air", "price", "bag", "g", "cp", "ip"].forEach(function (k) {
    var e = $("qb_" + k);
    if (e) o[k] = e.value.trim();
  });
  if (o.bag === undefined && QB[AG.spId]) return QB[AG.spId];
  var cl = $("qb_cl"),
    il = $("qb_il");
  o.co = !!(cl && !cl.hidden);
  o.io = !!(il && !il.hidden);
  QB[AG.spId] = o;
  return o;
}

function qbPax(raw) {
  var t = String(raw || ""),
    d = parsePnr(t),
    c = 0,
    i = 0,
    a = 0;
  d.pax.forEach(function (x) {
    if (/\(CHD\b/.test(x)) c++;
    else if (/\(INF\b/.test(x)) i++;
    else a++;
  });
  return {
    c: c > 0 || /\(CHD\b|\bSSR\s+CHLD\b|\bCHLD\b|\bCHD\b/.test(t),
    i: i > 0 || /\(INF\b|\bSSR\s+INFT\b|\bINFT\b|\bINF\b/.test(t),
    nc: c,
    ni: i,
    na: a
  };
}

function qbShow(k, on) {
  var l = $("qb_" + (k === "c" ? "cl" : "il")),
    b = $("qb_t" + k);
  if (!l) return;
  l.hidden = !on;
  if (!on) {
    var e = $("qb_" + (k === "c" ? "cp" : "ip"));
    if (e) e.value = "";
  }
  if (b) {
    b.classList.toggle("on", !!on);
    b.textContent = (on ? "\u2715 " : "+ ") + (k === "c" ? "Child" : "Infant") + " Price";
  }
}

export function qbTog(k) {
  var l = $("qb_" + (k === "c" ? "cl" : "il"));
  qbShow(k, !!(l && l.hidden));
  qbPv();
}

function qbDates(v) {
  return String(v || "")
    .trim()
    .replace(/\b0?(\d{1,2})\s+([A-Za-z]{3})[A-Za-z]*\b/g, function (m, d, mo) {
      return d + " " + mo[0].toUpperCase() + mo.slice(1, 3).toLowerCase();
    })
    .replace(/\s+(?:TO|to|To|-|–|—)\s+/g, " – ");
}

function qbPrice(v) {
  return String(v || "")
    .replace(/\s*(?:€|EUR)\s*/gi, " ")
    .trim();
}

function qbMsg(q) {
  var L = ["✈️ *AKAAL GROUP – Flight Quote*", "━━━━━━━━━━━━━━━"],
    r = String(q.route || "").trim(),
    d = qbDates(q.dates),
    a = String(q.air || "").trim(),
    b = qbVal(q.bag, "bag"),
    pr = qbPrice(q.price);
  if (r) L.push("🛫 Route: " + r);
  if (d) L.push("📅 Dates: " + d);
  if (a) L.push("🏢 Airline: " + a);
  if (b) L.push("🧳 Baggage: " + b);
  var cp = q.co ? qbPrice(q.cp) : "",
    ip = q.io ? qbPrice(q.ip) : "";
  if (cp || ip) {
    if (pr) L.push("\ud83d\udcb5 *Adult: EUR " + pr + "*");
    if (cp) L.push("\ud83e\uddd2 *Child: EUR " + cp + "*");
    if (ip) L.push("\ud83d\udc76 *Infant: EUR " + ip + "*");
  } else if (pr) L.push("\ud83d\udcb5 *Total: EUR " + pr + "*");
  L.push(
    "━━━━━━━━━━━━━━━",
    "Price and seats are not guaranteed until the ticket is issued.",
    "To confirm, reply *OK* and send the passport copy. 🙏"
  );
  return L.join("\n");
}

export function isQuoteTx(v) {
  return String(v || "").indexOf("AKAAL GROUP – Flight Quote") > -1;
}

function qbHtml(id) {
  var q = QB[id] || {},
    bag = q.bag === undefined ? "40+7 KG" : q.bag,
    f = function (k, lab, ph, v, w) {
      return (
        "<label" +
        (w ? ' class="' + w + '"' : "") +
        "><span>" +
        lab +
        '</span><input id="qb_' +
        k +
        '" value="' +
        esc(v) +
        '" placeholder="' +
        esc(ph) +
        '" autocomplete="off"></label>'
      );
    };
  return (
    '<div class="qbh"><b>✈️ Quick Quote &amp; PNR</b><button class="btn s" data-qbx="close">✕</button></div>' +
    '<textarea id="qb_g" rows="3" placeholder="Paste raw GDS / PNR text here - Route, Dates and Airline fill in by themselves">' +
    esc(q.g || "") +
    "</textarea>" +
    '<div class="qbg">' +
    f("route", "Route", "MILAN TO AMRITSAR", q.route || "", "w2") +
    f("dates", "Dates", "11 DEC TO 28 DEC", q.dates || "") +
    f("air", "Airline", "QATAR  AIR", q.air || "") +
    f("price", "Price (EUR)", "650", q.price || "") +
    f("bag", "Luggage", "40+7 KG", bag) +
    '<label id="qb_cl" ' +
    (q.co ? "" : "hidden ") +
    '><span>Child Price (EUR)</span><input id="qb_cp" value="' +
    esc(q.cp || "") +
    '" placeholder="CHD" autocomplete="off"></label><label id="qb_il" ' +
    (q.io ? "" : "hidden ") +
    '><span>Infant Price (EUR)</span><input id="qb_ip" value="' +
    esc(q.ip || "") +
    '" placeholder="INF" autocomplete="off"></label></div><div class="qbk"><span>Price for:</span><button type="button" id="qb_tc" data-qbt="c" class="' +
    (q.co ? "on" : "") +
    '">' +
    (q.co ? "\u2715 " : "+ ") +
    'Child Price</button><button type="button" id="qb_ti" data-qbt="i" class="' +
    (q.io ? "on" : "") +
    '">' +
    (q.io ? "\u2715 " : "+ ") +
    "Infant Price</button></div>" +
    "</div>" +
    '<div class="qbl">' +
    QBAGS.map(function (c) {
      return '<button type="button" data-qbl="' + esc(c) + '">' + esc(c) + "</button>";
    }).join("") +
    "</div>" +
    '<pre class="qbv" id="qb_pv"></pre><div class="qbf"><button class="btn g s" data-qbx="ins">Insert Quote</button><button class="btn s" data-qbx="pnr">Insert PNR</button><small id="qb_s"></small></div>'
  );
}

export function qbPv() {
  var q = qbRead(),
    pv = $("qb_pv");
  if (pv) pv.textContent = qbMsg(q);
}

function qbAuto() {
  var g = $("qb_g");
  if (!g) return;
  var r = qbGds(g.value),
    st = $("qb_s");
  if (r) {
    $("qb_route").value = r.route;
    $("qb_dates").value = r.dates;
    $("qb_air").value = r.air;
    var px = qbPax(g.value);
    if (px.c) {
      var cl = $("qb_cl");
      if (cl && cl.hidden) qbShow("c", true);
    }
    if (px.i) {
      var il = $("qb_il");
      if (il && il.hidden) qbShow("i", true);
    }
    if (st) {
      st.className = "";
      var pt = [];
      if (px.na) pt.push(px.na + " adult" + (px.na === 1 ? "" : "s"));
      if (px.nc) pt.push(px.nc + " child" + (px.nc === 1 ? "" : "ren"));
      if (px.ni) pt.push(px.ni + " infant" + (px.ni === 1 ? "" : "s"));
      st.textContent =
        "Filled from " +
        r.n +
        " flight line" +
        (r.n === 1 ? "" : "s") +
        (pt.length ? " \u00b7 " + pt.join(", ") : "") +
        (px.c || px.i
          ? ". Enter the " + (px.c ? "Child" : "") + (px.c && px.i ? " / " : "") + (px.i ? "Infant" : "") + " price."
          : ". Price and luggage are yours.");
    }
  } else if (st && g.value.trim().length > 20) {
    st.className = "pfe";
    st.textContent = "Could not detect PNR/flight segments—check pasted GDS text";
  }
  qbPv();
}

export function qbToggle() {
  var p = $("qbp");
  if (!p) return;
  if ($("pfp")) $("pfp").hidden = true;
  if (p.hidden) {
    p.innerHTML = qbHtml(AG.spId);
    p.hidden = false;
    qbPv();
    var e = $("qb_g");
    if (e) e.focus();
  } else p.hidden = true;
}

export function qbAct(k) {
  var id = AG.spId,
    l = AG.leads.filter(function (x) {
      return x.id === id;
    })[0];
  if (!l) return;
  if (k === "close") {
    qbRead();
    $("qbp").hidden = true;
    return;
  }
  if (k === "pnr") {
    var o2 = qbRead(),
      st2 = $("qb_s");
    if (!o2.g) {
      if (st2) {
        st2.className = "pfe";
        st2.textContent = "Paste the GDS / PNR text in the box first";
      }
      return;
    }
    if (pnrApply(o2.g, st2)) $("qbp").hidden = true;
    return;
  }
  if (k === "ins") {
    var q = qbRead();
    if (!q.route || !q.price) {
      var s3 = $("qb_s");
      if (s3) {
        s3.className = "pfe";
        s3.textContent = "Route and Price are needed";
      }
      return;
    }
    var msg = qbMsg(q),
      w = waWin(l);
    if (w.open) {
      AG.spMode = "wa";
      spR();
      var i = $("ni_" + id);
      if (i) {
        i.value = (i.value.trim() ? i.value.replace(/\s+$/, "") + "\n\n" : "") + msg;
        try {
          spGrow(i);
        } catch (e) {}
        i.focus();
      }
    } else {
      copyTx(msg);
      toast("WhatsApp window is closed - quote copied. Send it from the WhatsApp app.");
    }
    evLog(
      "quote",
      l,
      "Quote inserted: " +
        q.route +
        " \u00b7 EUR " +
        qbPrice(q.price) +
        (q.co && qbPrice(q.cp) ? " / CHD " + qbPrice(q.cp) : "") +
        (q.io && qbPrice(q.ip) ? " / INF " + qbPrice(q.ip) : "")
    );
    $("qbp").hidden = true;
  }
}

function alCat(a) {
  return /^(alert_|followup$|wa_reply$)/.test(a)
    ? "alerts"
    : /^(status|auto_stage|auto_stage_undo|assigned|demand|req_note)$/.test(a)
      ? "stage"
      : a === "quote" || a === "pnr"
        ? "quotes"
        : /^(ticket|check|pay|void_pend|voided|void_alarm|reg_pay|reg_add)$/.test(a)
          ? "tickets"
          : "other";
}

export function alOpen(cl) {
  var a = $("alg");
  a.hidden = false;
  if (cl != null) $("alc").value = cl;
  var u = $("alu"),
    cur = u.value;
  u.innerHTML =
    '<option value="">All staff</option>' +
    AG.pls
      .filter(function (p) {
        return p.active !== false;
      })
      .map(function (p) {
        return '<option value="' + esc(p.id) + '">' + esc(p.full_name || p.email || "Staff") + "</option>";
      })
      .join("");
  u.value = cur;
  alLoad();
}

function alLoad() {
  if (!AG.sb) return;
  $("algb").innerHTML = '<p class="sub">Loading…</p>';
  AG.sb
    .from("activity_log")
    .select("*")
    .order("at", { ascending: false })
    .limit(500)
    .then(
      function (r) {
        if (r.error) {
          $("algb").innerHTML =
            '<p class="sub">Could not load the log. Ask the admin to run <b>agency-modules-setup.sql</b> in Supabase.</p>';
          return;
        }
        AG.ALG = r.data || [];
        alR();
      },
      function () {
        $("algb").innerHTML = '<p class="sub">Network error.</p>';
      }
    );
}

function alR() {
  var u = $("alu").value,
    t = $("alt").value,
    c = ($("alc").value || "").trim().toLowerCase();
  var rows = AG.ALG.filter(function (x) {
    if (u && x.staff_id !== u && x.user_id !== u) return false;
    if (t && alCat(x.action) !== t) return false;
    if (
      c &&
      String(x.lead_name || "")
        .toLowerCase()
        .indexOf(c) < 0
    )
      return false;
    return true;
  });
  $("algb").innerHTML = rows.length
    ? rows
        .slice(0, 300)
        .map(function (x) {
          var cat = alCat(x.action),
            who = x.user_id ? AG.names[x.user_id] || "Staff" : /^(auto_stage|media_ai)/.test(x.action) ? "AI" : "System",
            sf = !x.user_id && x.staff_id && AG.names[x.staff_id] ? " → " + AG.names[x.staff_id] : "";
          return (
            '<div class="alr c-' +
            cat +
            '"><div class="al1"><b>' +
            esc(ACT[x.action] || x.action) +
            '</b><span class="alk">' +
            esc(x.lead_name || "") +
            "</span><time>" +
            esc(ntime(Date.parse(x.at))) +
            '</time></div><div class="al2"><i>' +
            esc(who + sf) +
            "</i>" +
            (x.mins != null ? "<em>" + x.mins + " min</em>" : "") +
            "<span>" +
            esc(
              String(x.detail || "")
                .replace(/\s+/g, " ")
                .slice(0, 220)
            ) +
            "</span></div></div>"
          );
        })
        .join("")
    : '<p class="sub">No activity found for this filter.</p>';
}

const PNR_MON = "JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC";

function pnrTime(t) {
  var m = /^(\d{2})(\d{2})([+-]\d)?$/.exec(String(t || ""));
  return m ? m[1] + ":" + m[2] + (m[3] || "") : String(t || "");
}

function parsePnr(raw) {
  var lines = String(raw || "")
      .replace(/\r/g, "")
      .split("\n"),
    pnr = "",
    pax = [],
    segs = [],
    seenP = {};
  var head = lines
      .filter(function (l) {
        return l.trim();
      })
      .slice(0, 4),
    m,
    i;
  for (i = 0; i < head.length && !pnr; i++) {
    if ((m = /^\s*([A-Z0-9]{6})\s*$/.exec(head[i]))) pnr = m[1];
  }
  for (i = 0; i < head.length && !pnr; i++) {
    if ((m = /(?:RLOC|PNR|LOCATOR|RECORD)[:\s#-]*([A-Z0-9]{6})\b/i.exec(head[i]))) pnr = m[1].toUpperCase();
  }
  for (i = 0; i < head.length && !pnr; i++) {
    var tk = head[i].toUpperCase().match(/\b[A-Z0-9]{6}\b/g) || [];
    for (var k = tk.length - 1; k >= 0; k--) {
      if (/\d/.test(tk[k]) && /[A-Z]/.test(tk[k]) && !/^\d{2}(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)/.test(tk[k])) {
        pnr = tk[k];
        break;
      }
    }
  }
  var segRe = new RegExp(
    "\\b(\\d{2})(" +
      PNR_MON +
      ")\\b.*?\\b([A-Z]{6})\\s+(?:[A-Z][A-Z ,.'/-]*?\\s+)?([A-Z]{2}\\d{1,2})((?:\\s+(?:\\d{4}(?:[+-]\\d)?|[A-Z0-9]{1,2})(?=\\s|$)){2,6})"
  );
  var skip = /^\s*(?:\d{1,3}\s+)?(?:SSR|AP|OSI|RM|FP|FA|FE|FV|FQ|FB|FM|FN|SK|OPW|OPC|TKT)\b/;
  var segHead = new RegExp("^\\s*\\d{1,3}\\s+[A-Z0-9]{2}\\s*\\d.*\\b\\d{2}(?:" + PNR_MON + ")\\b.*\\b[A-Z]{6}\\b");
  for (var li = 0; li < lines.length; li++) {
    var ln = lines[li],
      u = ln.toUpperCase();
    if (skip.test(u)) continue;
    /* a flight line that the GDS wrapped onto the next lines (city names, status and times) is glued back together */
    if (!segRe.test(u) && segHead.test(u)) {
      var jn = li + 1,
        acc = u;
      while (jn < lines.length && jn - li <= 3 && lines[jn].trim() && !/^\s*\d{1,3}\s+\S/.test(lines[jn])) {
        acc += " " + lines[jn].toUpperCase().replace(/\s+$/, "");
        jn++;
        if (segRe.test(acc)) break;
      }
      if (segRe.test(acc)) {
        u = acc;
        li = jn - 1;
      }
    }
    var sm = segRe.exec(u);
    if (sm) {
      var tms = sm[5]
        .trim()
        .split(/\s+/)
        .filter(function (x) {
          return /^\d{4}(?:[+-]\d)?$/.test(x);
        });
      if (tms.length >= 2) {
        segs.push({
          air: (/^\s*\d{1,3}\s+([A-Z0-9]{2})\s*\d{1,4}/.exec(u) || [])[1] || "",
          date: sm[1] + " " + sm[2],
          sector: sm[3],
          status: sm[4],
          dep: pnrTime(tms[tms.length - 2]),
          arr: pnrTime(tms[tms.length - 1])
        });
        continue;
      }
    }
    var pr = /\b(\d{1,2})\.\d?([A-Z][A-Z'-]*\/[A-Z][A-Z' .-]*?(?:\([^)]*\))?)(?=\s{2,}|\s+\d{1,2}\.\d?[A-Z]|\s*$)/g,
      pm;
    while ((pm = pr.exec(u))) {
      if (!seenP[pm[1]]) {
        seenP[pm[1]] = 1;
        pax.push(pm[1] + "." + pm[2].replace(/\s+$/, ""));
      }
    }
  }
  return { pnr: pnr, pax: pax, segs: segs };
}

function formatPnrMessage(rawText) {
  var d = parsePnr(rawText);
  if (!d.segs.length) return "";
  var L = [];
  L.push("✈️ *" + (d.pnr ? "PNR: " + d.pnr : "Flight itinerary") + "*");
  if (d.pax.length) {
    L.push("", "👥 *Passengers*", "```");
    for (var i = 0; i < d.pax.length; i += 2) L.push("  " + d.pax.slice(i, i + 2).join("   "));
    L.push("```");
  }
  L.push("", "🛫 *Itinerary*", "```");
  d.segs.forEach(function (g) {
    var pad = g.sector + " " + g.status;
    while (pad.length < 20) pad += " ";
    L.push("  " + g.date + "   " + pad + g.dep + "  " + g.arr);
  });
  L.push("```");
  return L.join("\n");
}

function pnrApply(raw, msgEl) {
  var out = formatPnrMessage(raw),
    l = AG.leads.filter(function (x) {
      return x.id === AG.spId;
    })[0];
  if (!out || !l) {
    if (msgEl) {
      msgEl.className = "pfe";
      msgEl.textContent = "Could not detect PNR/flight segments—check pasted GDS text";
    }
    return false;
  }
  var d = parsePnr(raw),
    w = waWin(l),
    i;
  if (w.open) {
    AG.spMode = "wa";
    spR();
    i = $("ni_" + l.id);
    if (i) {
      i.value = (i.value.trim() ? i.value.replace(/\s+$/, "") + "\n\n" : "") + out;
      try {
        spGrow(i);
      } catch (e) {}
      i.focus();
    }
  } else {
    copyTx(out);
    toast("WhatsApp window is closed - PNR message copied. Send it from the WhatsApp app.");
  }
  evLog(
    "pnr",
    l,
    "PNR " +
      (d.pnr || "(no code)") +
      " formatted · " +
      d.segs.length +
      " flight" +
      (d.segs.length === 1 ? "" : "s") +
      " · " +
      d.pax.length +
      " passenger" +
      (d.pax.length === 1 ? "" : "s")
  );
  return true;
}

export function pfToggle() {
  var p = $("pfp"),
    q = $("qbp");
  if (!p) return;
  if (q) q.hidden = true;
  if (p.hidden) {
    var i = $("ni_" + AG.spId),
      pre = i && formatPnrMessage(i.value) ? i.value : "";
    p.innerHTML =
      '<div class="qbh"><b>🧾 PNR Format</b><button class="btn s" data-pfx="close">✕</button></div><textarea id="pf_t" rows="5" placeholder="Paste the raw Sabre / Amadeus / 1A PNR text here">' +
      esc(pre) +
      '</textarea><div class="qbf"><button class="btn g s" data-pfx="ins">Format &amp; insert</button><small id="pf_s">Check the message before sending.</small></div>';
    p.hidden = false;
    var t = $("pf_t");
    if (t) t.focus();
  } else p.hidden = true;
}

export function pfAct(k) {
  var p = $("pfp");
  if (k === "close") {
    p.hidden = true;
    return;
  }
  var t = $("pf_t"),
    m = $("pf_s");
  if (t && pnrApply(t.value, m)) p.hidden = true;
}

const TKP = {};

const TKA = {};

const TKY = [
  /\b(e-?tickets?|tickets?|biglietto|biglietti)\s+(is\s+|are\s+|has\s+been\s+|have\s+been\s+)?(issued|ready|emess\w*)\b/,
  /\b(issued|emess\w*)\s+(your|il suo|il tuo)\s+(e-?ticket|ticket|biglietto)/,
  /\b(e-?ticket|ticket|biglietto)\s+(issue\s+)?(ho\s+gay\w*|ban\s+gay\w*|ban\s+gai|issue\s+ho\s+gay\w*|issue\s+kar\s+dit\w*|issue\s+kit\w*|kar\s+dit\w*|kar\s+diti)\b/,
  /\b(attached|attach\w*|allegat\w*|find)\s+(your\s+|il\s+suo\s+|il\s+tuo\s+)?(e-?ticket|ticket|biglietto)\b/,
  /\bhere\s+is\s+your\s+(e-?ticket|ticket)\b/
];

const TKN = /\b(will|shall|to be|once|after|when|if|before|not|nahi|nahin|dopo|appena|quando|non|jad|jadon|baad)\b/;

function tkIs(raw) {
  var t = ixNorm(raw);
  if (t.length < 8 || TKN.test(t)) return false;
  return TKY.some(function (r) {
    return r.test(t);
  });
}

function tkIsPdf(n) {
  return !!n && (n.mt === "document" || /\.pdf$/i.test(n.fn || "")) && String(n.img || "").indexOf("sb:") === 0;
}

function tkLoadPdfJs() {
  if (AG.PDFJS) return AG.PDFJS;
  var V = "3.11.174",
    B = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/" + V + "/";
  AG.PDFJS = new Promise(function (ok, no) {
    function ready() {
      var L = window.pdfjsLib;
      if (!L) {
        no(new Error("pdf.js missing"));
        return;
      }
      fetch(B + "pdf.worker.min.js")
        .then(function (r) {
          return r.text();
        })
        .then(
          function (t) {
            L.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([t], { type: "text/javascript" }));
            ok(L);
          },
          function () {
            L.GlobalWorkerOptions.workerSrc = B + "pdf.worker.min.js";
            ok(L);
          }
        );
    }
    if (window.pdfjsLib) {
      ready();
      return;
    }
    var s = document.createElement("script");
    s.src = B + "pdf.min.js";
    s.onload = ready;
    s.onerror = function () {
      AG.PDFJS = null;
      no(new Error("pdf.js could not be loaded"));
    };
    document.head.appendChild(s);
  });
  return AG.PDFJS;
}

function tkPdfText(path) {
  return AG.sb.storage
    .from("screenshots")
    .download(path)
    .then(function (r) {
      if (r.error || !r.data) throw new Error("download");
      return r.data.arrayBuffer();
    })
    .then(function (buf) {
      return tkLoadPdfJs().then(function (L) {
        return L.getDocument({ data: new Uint8Array(buf) }).promise;
      });
    })
    .then(function (doc) {
      var out = [],
        i,
        n = Math.min(doc.numPages, 4),
        P = [];
      for (i = 1; i <= n; i++)
        P.push(
          doc
            .getPage(i)
            .then(function (pg) {
              return pg.getTextContent();
            })
            .then(function (tc) {
              var rows = {};
              tc.items.forEach(function (it) {
                if (!it.str || !it.str.trim()) return;
                var y = Math.round(it.transform[5] / 3);
                (rows[y] = rows[y] || []).push([it.transform[4], it.str]);
              });
              return Object.keys(rows)
                .map(Number)
                .sort(function (a, b) {
                  return b - a;
                })
                .map(function (y) {
                  return rows[y]
                    .sort(function (a, b) {
                      return a[0] - b[0];
                    })
                    .map(function (x) {
                      return x[1];
                    })
                    .join(" ");
                })
                .join("\n");
            })
        );
      return Promise.all(P).then(function (a) {
        return a.join("\n");
      });
    });
}

const TKTITLE = { MR: 1, MRS: 1, MS: 1, MISS: 1, MSTR: 1, MSTR_: 1, CHD: 1, INF: 1, MASTER: 1, DR: 1 };

const TKSTOP =
  /^(TICKET|BOOKING|FLIGHT|DATE|PNR|EMAIL|E-MAIL|PHONE|FREQUENT|FARE|TOTAL|ISSUE|ISSUED|SEAT|CLASS|BAGGAGE|FROM|TO|DEPART|ARRIVE|NUMBER|NO|REF|REFERENCE|ETKT|PASSENGER|NAME|TYPE|STATUS|ADULT|CHILD|INFANT|ITINERARY|RECEIPT)$/;

function tkPnr(t) {
  var re =
      /(booking\s*(?:reference|ref|code|number|no)|record\s*locator|reservation\s*(?:code|number)|confirmation\s*(?:code|number|no)|codice\s*prenotazione|\bpnr\b)\.?/gi,
    m,
    tok;
  while ((m = re.exec(t))) {
    tok = /^[\s:#\-.]*(?:[A-Z0-9]{2,3}\/)?([A-Z0-9]{6})(?![A-Za-z0-9])/.exec(t.slice(re.lastIndex, re.lastIndex + 40));
    if (tok && /[A-Z]/.test(tok[1])) return tok[1];
  }
  return "";
}

function tkClean(w) {
  return w.replace(/[^A-Z' -]/g, "").trim();
}

const TKHEAD = {
  PTC: 1,
  TRAVELER: 1,
  TRAVELLER: 1,
  TRAVELERS: 1,
  TRAVELLERS: 1,
  NAME: 1,
  BIRTH: 1,
  DATE: 1,
  PHONE: 1,
  NUMBER: 1,
  GENDER: 1,
  DOB: 1,
  MOBILE: 1,
  CONTACT: 1,
  EMAIL: 1,
  PASSENGER: 1,
  PASSENGERS: 1,
  FARE: 1,
  PRICE: 1,
  TAX: 1,
  TAXES: 1,
  TOTAL: 1,
  TICKET: 1,
  TYPE: 1,
  STATUS: 1
};

const TKPTC = { ADT: 1, CHD: 1, CNN: 1, INF: 1, INS: 1, YTH: 1, SRC: 1, SNR: 1, STU: 1, MIL: 1, LBR: 1 };

function tkNameOk(n) {
  var w = String(n || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return (
    w.length > 0 &&
    w.some(function (x) {
      return !TKHEAD[x.toUpperCase()] && x.length > 1;
    }) &&
    !w.every(function (x) {
      return TKHEAD[x.toUpperCase()];
    })
  );
}

function tkNames(t) {
  var out = [],
    seen = {},
    add = function (n) {
      n = String(n || "")
        .replace(/\s+/g, " ")
        .trim()
        .toUpperCase();
      if (n && tkNameOk(n) && !seen[n] && !/\d/.test(n)) {
        seen[n] = 1;
        out.push(n);
      }
    };
  /* 1) passenger rows: PTC code (ADT / CHD / INF ...) followed by the name, e.g. "ADT SHARMA ARPITA 12MAR1985 +39..." - header cells are never used */
  var tk = t.split(/\s+/).filter(Boolean),
    i,
    j,
    nm,
    w;
  for (i = 0; i < tk.length; i++) {
    if (!TKPTC[tk[i]]) continue;
    nm = [];
    for (j = i + 1; j < tk.length && nm.length < 5; j++) {
      w = tk[j];
      if (!/^[A-Za-z][A-Za-z'.-]*$/.test(w)) break;
      if (TKPTC[w.toUpperCase()] || TKHEAD[w.toUpperCase()]) break;
      if (TKTITLE[w.toUpperCase().replace(/\./g, "")]) continue;
      nm.push(w);
    }
    while (nm.length > 1 && nm[nm.length - 1].length === 1) nm.pop();
    if (nm.length && !(nm.length === 1 && nm[0].length < 3)) add(nm.join(" "));
  }
  if (out.length) return out;
  /* 2) SURNAME/GIVEN TITLE (airline e-tickets) */
  var m,
    re =
      /\b([A-Z][A-Z'-]{1,24}(?: [A-Z][A-Z'-]{1,24})?)\/([A-Z][A-Z'-]{1,24}(?: [A-Z][A-Z'-]{1,24})?)(?: (?:MR|MRS|MS|MISS|MSTR|MASTER|CHD|INF|DR))?\b/g;
  while ((m = re.exec(t))) {
    var g = m[2]
      .split(" ")
      .filter(function (x) {
        return !TKTITLE[x];
      })
      .join(" ");
    add(g + " " + m[1]);
  }
  if (out.length) return out;
  /* 3) "Passenger: NAME" with a value (never a table header) */
  var lab = /(?:passenger(?:\s*name)?|nome\s*passeggero|traveller(?:\s*name)?|traveler(?:\s*name)?)\s*:\s*/gi,
    x;
  while ((x = lab.exec(t))) {
    var toks = t.slice(lab.lastIndex, lab.lastIndex + 70).split(/\s+/),
      n2 = [];
    for (var k = 0; k < toks.length && n2.length < 5; k++) {
      var u = toks[k].toUpperCase().replace(/\./g, "");
      if (!/^[A-Za-z'.-]+$/.test(toks[k]) || TKHEAD[u] || TKPTC[u]) break;
      if (TKTITLE[u]) continue;
      n2.push(u);
    }
    if (n2.length >= 2) add(n2.join(" "));
  }
  return out;
}

function tkRoute(t) {
  var codes = [],
    m,
    re = /\(([A-Z]{3})\)/g;
  while ((m = re.exec(t))) codes.push(m[1]);
  if (codes.length < 2) {
    codes = [];
    re = /\b([A-Z]{3})\b/g;
    while ((m = re.exec(t))) if (QCITY[m[1]]) codes.push(m[1]);
  }
  var d = [];
  codes.forEach(function (c) {
    if (d[d.length - 1] !== c) d.push(c);
  });
  if (d.length < 2) return "";
  var o = d[0],
    dst = d[d.length - 1] === o ? d[Math.floor(d.length / 2)] : d[d.length - 1];
  return dst && dst !== o ? o + "-" + dst : "";
}

function tkCons(t) {
  var re =
      /(?:consolidator|supplier|issuing\s+agen(?:cy|t)|issued\s+by|ticketing\s+agen(?:cy|t)|booked\s+(?:through|via|by)|agency\s*name|agency|agent)\s*[:\-]\s*([A-Za-z0-9&.,' \-]{3,60})/gi,
    m,
    v;
  while ((m = re.exec(t))) {
    v = m[1]
      .split(/\s+[-\u2013|]\s+/)[0]
      .replace(/\s+(date|time|no|number|ref|pnr)\b.*$/i, "")
      .replace(/[\s,.\-]+$/, "")
      .trim();
    if (v.length < 3 || /akaal/i.test(v)) continue;
    return v.slice(0, 60);
  }
  return "";
}

function tkAir(t) {
  var re = /\b([A-Z][A-Z0-9]|[A-Z0-9][A-Z])\s?(\d{2,4})\b/g,
    m;
  while ((m = re.exec(t))) if (QAIRC[m[1]] && /[A-Z]/.test(m[1])) return QAIRC[m[1]];
  return "";
}

function tkAirline(t) {
  var re = /\bFlight\s+([A-Za-z][A-Za-z &.'-]{1,40}?)\s*\(([A-Z0-9]{2})\)\s*[-\u2013:]?\s*(?:[A-Z0-9]{2}\s?)?\d{1,4}\b/g,
    m,
    out = [],
    seen = {};
  while ((m = re.exec(t))) {
    var nm = m[1].replace(/\s+/g, " ").trim();
    if (!nm || seen[m[2]]) continue;
    seen[m[2]] = 1;
    out.push(nm + " (" + m[2] + ")");
  }
  return out.length ? out.slice(0, 2).join(" / ") : tkAir(t);
}

function tkFile(fn) {
  var s = String(fn || "")
    .replace(/\.pdf$/i, "")
    .replace(/[_\-]+/g, " ")
    .replace(/\([^)]*\)/g, " ")
    .replace(
      /\b(e-?ticket|tickets?|itinerary|receipt|booking|copy|biglietto|final|pdf|new|invoice|fattura|ricevuta|payment|passport|passaporto|visa|scan|image|document)\b/gi,
      " "
    )
    .replace(/\s+/g, " ")
    .trim();
  if (!s || /\d/.test(s) || s.length < 3 || s.split(" ").length > 5 || !/^[A-Za-z' .]+$/.test(s)) return "";
  return s.toUpperCase();
}

const TKMON = {
  JAN: 1,
  FEB: 2,
  MAR: 3,
  APR: 4,
  MAY: 5,
  JUN: 6,
  JUL: 7,
  AUG: 8,
  SEP: 9,
  OCT: 10,
  NOV: 11,
  DEC: 12,
  GEN: 1,
  MAG: 5,
  GIU: 6,
  LUG: 7,
  AGO: 8,
  SET: 9,
  OTT: 10,
  DIC: 12
};

function tkIso(y, m, d) {
  y = +y;
  m = +m;
  d = +d;
  if (y < 100) y += 2000;
  if (!(y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return "";
  return y + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0");
}

function tkDateIn(s) {
  var m, k;
  if ((m = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(s))) return tkIso(m[1], m[2], m[3]);
  if ((m = /\b(\d{1,2})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(\d{4}|\d{2})\b/.exec(s))) return tkIso(m[3], m[2], m[1]);
  if ((m = /\b(\d{1,2})\s*[-\s]?\s*([A-Za-z]{3,9})\.?,?\s*[-\s]?\s*(\d{4}|\d{2})\b/.exec(s))) {
    k = TKMON[m[2].slice(0, 3).toUpperCase()];
    if (k) return tkIso(m[3], k, m[1]);
  }
  if ((m = /\b([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})\b/.exec(s))) {
    k = TKMON[m[1].slice(0, 3).toUpperCase()];
    if (k) return tkIso(m[3], k, m[2]);
  }
  return "";
}

function tkIssueDates(t) {
  var re =
      /(reservation\s*date|date\s*of\s*(?:issue|booking|reservation)|issue\s*date|issued\s*(?:on|date)|date\s*issued|issuing\s*date|booking\s*date|booked\s*on|ticketing\s*date|data\s*(?:di\s*)?(?:emissione|prenotazione)|emesso\s*il)\b[\s:.\-]*/gi,
    m,
    out = [],
    w,
    d;
  while ((m = re.exec(t))) {
    w = t.slice(re.lastIndex, re.lastIndex + 60).split(/departure|arrival|travel\s*date|flight|return/i)[0];
    d = tkDateIn(w);
    if (d) out.push(d);
  }
  return out;
}

function tkFmtD(iso) {
  var a = String(iso).split("-"),
    M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return a.length === 3 ? +a[2] + " " + M[+a[1] - 1] + " " + a[0] : iso;
}

function tkParse(text, fn) {
  var t = String(text || ""),
    names = tkNames(t),
    nm = names[0] || "";
  if (names.length > 1) nm += " +" + (names.length - 1);
  var o = { pnr: tkPnr(t), name: nm, route: tkRoute(t), air: tkAirline(t), cons: tkCons(t), fromPdf: !!nm };
  if (!nm) {
    nm = tkFile(fn);
    o.name = nm;
  }
  /* hard = this is clearly an issued ticket / itinerary; quote = clearly a price offer (and not a ticket) */
  o.hard = !!(
    /e-?ticket|electronic ticket|ticket number|ticket no\b|boarding pass|itinerary receipt|biglietto elettronico|record locator/i.test(t) ||
    (o.pnr && names.length)
  );
  o.quote = /\b(quotation|quote|preventivo|quotazione|proforma|estimate|offerta)\b/i.test(t);
  o.nontk =
    /arrival[\s_-]*card|e[\s_-]*arrival|air[\s_-]*suvidha|suvidha|embarkation|disembarkation|self[\s-]*declaration|declaration form|passport|visa application|insurance|assicurazione|invoice|fattura|receipt|ricevuta|bonifico|certificate|certificato|codice fiscale|permesso di soggiorno/i.test(
      t.slice(0, 600) + " " + String(fn || "")
    );
  o.ticketLike = !!(o.hard || (!o.quote && (o.pnr || (names.length && (o.route || o.air)))));
  o.text = t.length;
  var ds = tkIssueDates(t),
    td = dayK(vNow());
  o.issued = ds.indexOf(td) > -1 ? td : ds.length ? ds.slice().sort().pop() : "";
  return o;
}

function tkNote(l) {
  var a = tkNotes(l);
  return a.length ? a[a.length - 1] : null;
}

function tkNotes(l) {
  var ids = cstat(l).ids,
    st = new Date(vNow());
  st.setHours(0, 0, 0, 0);
  var a = [];
  AG.notesAll.forEach(function (n) {
    if (
      ids.indexOf(n.leadId) > -1 &&
      !n.tmp &&
      String(n.text || "").indexOf("WhatsApp \u2197") === 0 &&
      tkIsPdf(n) &&
      (n.at || 0) >= st.getTime()
    )
      a.push(n);
  });
  return a.sort(function (x, y) {
    return (x.at || 0) - (y.at || 0);
  });
}

function tkApply(l, n, force, manual) {
  if (!n || TKA[n.id] || !l) return;
  TKA[n.id] = 1;
  var path = String(n.img).slice(3),
    cap = String(n.text || "").replace(/^WhatsApp ↗\s*/, "");
  var fin = function (info, note) {
    if (!tkAdmit(l, n, info, manual)) {
      TKA[n.id] = 0;
      return;
    }
    delete TKPEND[n.id];
    delete TKS[n.id];
    tkRegister(l, n, info || { pnr: "", name: tkFile(n.fn), route: "", air: "" }, note);
  };
  tkPdfText(path).then(
    function (tx) {
      var info = tkParse(tx, n.fn);
      if (!info.ticketLike && !force && !tkIs(cap)) {
        TKA[n.id] = 0;
        TKN_[n.id] = 1;
        regCaptureChat(l);
        return;
      }
      fin(info, info.text ? "" : "no text layer in the PDF");
    },
    function () {
      fin(null, "PDF could not be read");
    }
  );
}

const TKN_ = {};

function tkNorm(x) {
  return String(x || "")
    .toUpperCase()
    .replace(/[^A-Z ]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .sort()
    .join(" ");
}

function tkNoteFn(r) {
  var m =
    r && r.src_note
      ? AG.notesAll.filter(function (n) {
          return n.id === r.src_note;
        })[0]
      : null;
  return m ? String(m.fn || "").toLowerCase() : "";
}

function tkRegister(l, n, info, note) {
  var day = dayK(vNow()),
    ids = cstat(l).ids,
    nm = info.name || l.name || "",
    nn = tkNorm(nm),
    pn = info.pnr || "",
    fn = String(n.fn || "").toLowerCase(),
    rows = AG.REG.filter(function (r) {
      return r.day === day && r.lead_id && ids.indexOf(r.lead_id) > -1;
    });
  if (
    AG.REG.some(function (r) {
      return r.src_note === n.id;
    })
  )
    return;
  var dup = AG.REG.filter(function (r) {
    if (r.day !== day) return false;
    if (pn) {
      if (r.pnr !== pn) return false;
      return r.src !== "pdf" || !nn || !tkNorm(r.client_name) || tkNorm(r.client_name) === nn;
    }
    return r.src === "pdf" && nn && tkNorm(r.client_name) === nn && fn && tkNoteFn(r) === fn;
  })[0];
  if (dup) {
    var f = {};
    if (!dup.route && info.route) f.route = info.route;
    if (!dup.consolidator && info.cons) f.consolidator = info.cons;
    if (!dup.airline && info.air) f.airline = info.air;
    if (!dup.pnr && pn) f.pnr = pn;
    if (dup.src !== "pdf") {
      f.src = "pdf";
      f.src_note = n.id;
      if (nm) f.client_name = nm;
      if (info.route) f.route = info.route;
      if (info.air) f.airline = info.air;
    }
    if (Object.keys(f).length) regUpd(dup.id, f, "reg_add", "Same ticket PDF again – register row updated" + (pn ? " · PNR " + pn : ""));
    return;
  }
  var old = rows.filter(function (r) {
    return r.src !== "pdf" && r.status === "Issued";
  })[0];
  if (
    old &&
    (!old.pnr ||
      !pn ||
      old.pnr === pn ||
      !rows.some(function (r) {
        return r.src === "pdf";
      }))
  ) {
    var p = { pnr: pn, client_name: nm, route: info.route || "", airline: info.air || "", src: "pdf", src_note: n.id };
    if (info.cons && !old.consolidator) p.consolidator = info.cons;
    regUpd(
      old.id,
      p,
      "reg_add",
      "Register updated from the ticket PDF" + (pn ? " · PNR " + pn : " · PNR not found in the PDF") + " (earlier chat details replaced)"
    );
    return;
  }
  var seq =
      rows.reduce(function (m, r) {
        return Math.max(m, r.seq || 1);
      }, 0) + 1,
    row = {
      id: uid_(),
      day: day,
      seq: seq,
      issued_at: new Date(n.at || Date.now()).toISOString(),
      lead_id: l.id,
      client_name: nm,
      phone: l.phone || "",
      pnr: pn,
      route: info.route || "",
      airline: info.air || "",
      consolidator: info.cons || "",
      issued_by: n.by || AG.me || null,
      status: "Issued",
      void_reason: "",
      pay_status: regPayOf(l),
      src: "pdf",
      src_note: n.id
    };
  AG.REG.unshift(Object.assign({ _tmp: 1 }, row));
  regCache();
  regR();
  regSend(Object.assign({}, row, { _tmp: 1 }));
  evLog(
    "reg_add",
    l,
    "Ticket PDF read" +
      (pn ? " · PNR " + pn : " · PNR not found in the PDF") +
      (nm ? " · " + nm : "") +
      (info.route ? " · " + info.route : "") +
      (note ? " (" + note + ")" : ""),
    null,
    "tp|" + n.id
  );
}

const TKD = {};

const TKU = {};

const TKL = {};

const TKNEAR = /(ticket|tkt|issued|issue|emess|biglietto|\bdone\b|ho gay|ho gai|ban gay|ban gai|ਟਿਕਟ|टिकट|टिकिट|ਹੋ ਗਿਆ|ਹੋ ਗਈ|हो गया|हो गई)/i;

const TKBADF =
  /arrival|suvidha|embarkation|declaration|certificate|certificato|passport|passaporto|visa|receipt|ricevuta|payment|bonifico|invoice|fattura|quote|quotation|preventivo|offer|offerta|insurance|assicurazione/i;

function tkNear(n, l) {
  var ids = cstat(l).ids,
    r = false;
  AG.notesAll.forEach(function (m) {
    if (r || m.id === n.id || m.tmp || ids.indexOf(m.leadId) < 0) return;
    var tx = String(m.text || "");
    if (tx.indexOf("WhatsApp ↗") !== 0 || tkIsPdf(m) || Math.abs((m.at || 0) - (n.at || 0)) > 6e5) return;
    var c = tx.replace(/^WhatsApp ↗\s*/, "");
    if (TKN.test(ixNorm(c))) return;
    if (TKNEAR.test(c.toLowerCase())) r = true;
  });
  return r;
}

const TKM = {};

const TKS = {};

const TKPEND = {};

function tkDisSet(id) {
  AG.TKDIS[id] = 1;
  try {
    var k = Object.keys(AG.TKDIS);
    if (k.length > 400) delete AG.TKDIS[k[0]];
    localStorage.setItem("ag_tkdis", JSON.stringify(AG.TKDIS));
  } catch (e) {}
}

function tkAdmit(rep, n, info, manual) {
  if (manual) return true;
  var d = (info && info.issued) || "";
  if (d && d === dayK(vNow())) return true;
  if (d) {
    TKS[n.id] = "old";
    delete TKPEND[n.id];
    if (!AG.TKDIS[n.id]) {
      tkDisSet(n.id);
      toast("Older ticket copy detected (" + tkFmtD(d) + ") — skipped from today's register");
    }
    tkPendDraw();
    return false;
  }
  TKS[n.id] = "none";
  if (!AG.TKDIS[n.id]) TKPEND[n.id] = { nid: n.id, info: info || null, fn: n.fn || "PDF", scan: !info || info.text === 0 };
  tkPendDraw();
  return false;
}

function tkPendDraw() {
  var el = $("tkpend");
  if (!el) {
    el = document.createElement("div");
    el.id = "tkpend";
    document.body.appendChild(el);
    el.addEventListener("click", function (ev) {
      var b = ev.target.closest ? ev.target.closest("[data-tka],[data-tkx],[data-tkv],[data-tko]") : null;
      if (!b) return;
      if (b.hasAttribute("data-tkv") || b.hasAttribute("data-tko")) {
        tkLook(b.getAttribute("data-tkv") || b.getAttribute("data-tko"), b.hasAttribute("data-tko"));
        return;
      }
      if (b.hasAttribute("data-tka")) tkManual(b.getAttribute("data-tka"));
      else {
        var id = b.getAttribute("data-tkx");
        if (id === "*")
          Object.keys(TKPEND).forEach(function (k) {
            tkDisSet(k);
            delete TKPEND[k];
          });
        else {
          tkDisSet(id);
          delete TKPEND[id];
        }
        tkPendDraw();
      }
    });
  }
  var ks = Object.keys(TKPEND).filter(function (id) {
    return !AG.REG.some(function (r) {
      return r.src_note === id;
    });
  });
  el.style.display = ks.length ? "flex" : "none";
  el.innerHTML =
    (ks.length > 2
      ? '<div class="tkp tkm"><b>' +
        ks.length +
        ' PDFs without a date</b> <button type="button" class="x" data-tkx="*">Dismiss all</button></div>'
      : "") +
    ks
      .slice(0, 2)
      .map(function (id) {
        var p = TKPEND[id],
          nn = AG.notesAll.filter(function (x) {
            return x.id === id;
          })[0],
          ll = nn && ixLead(nn.leadId);
        return (
          '<div class="tkp"><b>' +
          esc(p.fn) +
          "</b>" +
          (ll ? '<div class="tkc">' + esc(ll.name || "") + " \u00b7 <span>" + esc(ll.phone || "") + "</span></div>" : "") +
          (p.scan
            ? '<b style="color:#B45309">Scanned PDF \u2013 no text found.</b> Not added automatically; add it and fill PNR / route / airline / price by hand.'
            : "Not added automatically \u2014 date not found.") +
          '<div class="tkb"><button type="button" data-tkv="' +
          esc(id) +
          '" title="Open this client\'s chat">\ud83d\udc41 View chat</button><button type="button" data-tko="' +
          esc(id) +
          '" title="Open the PDF to check it">\ud83d\udcc4 Open PDF</button></div><div class="tkb"><button type="button" data-tka="' +
          esc(id) +
          '">+ Add to Today\'s Register</button><button type="button" class="x" data-tkx="' +
          esc(id) +
          '">Dismiss</button></div></div>'
        );
      })
      .join("");
}

function tkLook(id, pdf) {
  var n = AG.notesAll.filter(function (x) {
      return x.id === id;
    })[0],
    l = n && ixLead(n.leadId);
  if (!n || !l) {
    toast("Chat not found");
    return;
  }
  if (!pdf) {
    try {
      openSide((ixRep(l) || l).id);
    } catch (e) {
      openSide(l.id);
    }
    return;
  }
  var w = window.open("", "_blank");
  AG.sb.storage
    .from("screenshots")
    .createSignedUrl(String(n.img).slice(3), 600)
    .then(
      function (r) {
        var u = r && r.data && r.data.signedUrl;
        if (u && w) w.location = u;
        else {
          if (w) w.close();
          toast("Could not open the PDF");
        }
      },
      function () {
        if (w) w.close();
        toast("Could not open the PDF");
      }
    );
}

function tkManual(id) {
  var n = AG.notesAll.filter(function (x) {
      return x.id === id;
    })[0],
    l = n && ixLead(n.leadId);
  if (!n || !l) {
    delete TKPEND[id];
    tkPendDraw();
    return;
  }
  var p = TKPEND[id];
  delete TKPEND[id];
  tkFinish(ixRep(l) || l, n, p && p.info, "added by staff", true);
  tkPendDraw();
}

function tkFinish(rep, n, info, err, manual) {
  var from = rep.status;
  if (!tkAdmit(rep, n, info, manual)) return;
  TKA[n.id] = 1;
  delete TKPEND[n.id];
  delete TKS[n.id];
  tkRegister(
    rep,
    n,
    info || { pnr: "", name: tkFile(n.fn), route: "", air: "" },
    err || (info && !info.text ? "no text layer in the PDF" : "")
  );
  if (
    !done(rep) &&
    from !== "Issued" &&
    from !== "Ticket Issued" &&
    from !== "Payment received" &&
    !(TKM[rep.id] && Date.now() - TKM[rep.id] < 30000)
  ) {
    TKM[rep.id] = Date.now();
    if (setSt(rep.id, "Issued", true) === false) return;
    evLog(
      "ticket",
      rep,
      "Ticket PDF sent to the client → moved to Ticket issued (" + from + " → Issued)",
      null,
      "tk|" + rep.id + "|" + n.at
    );
    toast((rep.name || "Client") + ": ticket sent – moved to Ticket issued and added to the Daily Ticket Register.");
  } else toast((rep.name || "Client") + ": ticket PDF added to the Daily Ticket Register.");
  if ((info && info.text === 0) || !info)
    toast(
      "\u26a0 PDF \u201c" +
        String(n.fn || "") +
        "\u201d is a scanned image \u2013 no text found. Row added; please fill PNR / route / airline and the price by hand."
    );
}

function tkQuote(rep, n) {
  if (done(rep)) return;
  var s = rep.status;
  if (s === "New query" || s === "Missed Call") {
    if (setSt(rep.id, "Quote Sent") !== false) evLog("quote", rep, "PDF read as a quote → moved to Quote sent");
  }
}

function tkDecide(rep, n, info, err) {
  TKL[n.id] = 0;
  if (TKD[n.id] || TKA[n.id]) return;
  var cap = String(n.text || "").replace(/^WhatsApp ↗\s*/, ""),
    capT = tkIs(cap),
    near = capT || tkNear(n, rep),
    hard = !!(info && info.hard),
    quote = !!(info && info.quote && !hard && !capT);
  if (!hard && !capT && ((info && info.nontk) || TKBADF.test(String(n.fn || "")))) {
    TKD[n.id] = 1;
    return;
  } /* arrival card, passport, receipt ... : not a ticket, ignore */
  if (quote) {
    TKD[n.id] = 1;
    tkQuote(rep, n);
    return;
  }
  if (capT || hard || (info && info.ticketLike) || (near && !TKBADF.test(String(n.fn || "")) && tkFile(n.fn))) {
    TKD[n.id] = 1;
    tkFinish(rep, n, info, err);
    return;
  }
  TKU[n.id] = { info: info, err: err };
}

function tkScan() {
  if (!AG.me || !AG.coll || !AG.leads.length || !AG.notesAll.length || typeof AG.REGREADY === "undefined" || !AG.REGREADY) return;
  var now = Date.now(),
    seen = {},
    budget = 2;
  AG.notesAll.forEach(function (n) {
    if (n.tmp || (n.at || 0) < now - 216e5) return;
    var tx = String(n.text || "");
    if (tx.indexOf("WhatsApp ↗") !== 0) return;
    if (n.by && n.by !== AG.me) return;
    var cap = tx.replace(/^WhatsApp ↗\s*/, ""),
      isDoc = tkIsPdf(n);
    if (isDoc) {
      if (TKD[n.id] || TKA[n.id]) return;
      var l0 = ixLead(n.leadId);
      if (!l0) return;
      var r0 = ixRep(l0) || l0;
      if (
        AG.REG.some(function (r) {
          return r.src_note === n.id;
        })
      ) {
        TKD[n.id] = 1;
        return;
      }
      var u = TKU[n.id];
      if (u) {
        if (tkIs(cap) || tkNear(n, r0)) {
          var ok = !TKBADF.test(String(n.fn || "")) || tkIs(cap);
          if (ok) {
            TKD[n.id] = 1;
            tkFinish(r0, n, u.info, u.err);
          }
        }
        return;
      }
      if (TKL[n.id] || budget <= 0) return;
      budget--;
      TKL[n.id] = 1;
      tkPdfText(String(n.img).slice(3)).then(
        function (t) {
          tkDecide(r0, n, tkParse(t, n.fn), "");
        },
        function () {
          tkDecide(r0, n, null, "PDF could not be read");
        }
      );
      return;
    }
    if (TKP[n.id] || !tkIs(cap)) return;
    TKP[n.id] = 1;
    var l = ixLead(n.leadId);
    if (!l) return;
    var k = ckey(l) + "|" + n.id;
    if (seen[k]) return;
    seen[k] = 1;
    var rep = ixRep(l) || l;
    var from = rep.status,
      booked = {
        "Ready to Issue": 1,
        "Payment to confirm": 1,
        "PNR created": 1,
        "PNR Hold": 1,
        "VOID / issue": 1,
        "Date Change": 1,
        Cancellation: 1,
        Refund: 1,
        "Document Received": 1
      };
    if (!done(rep) && booked[from]) {
      if (setSt(rep.id, "Issued", true) === false) return;
      evLog(
        "ticket",
        rep,
        "Ticket message sent to the client → moved to Ticket issued (" + from + " → Issued)",
        null,
        "tk|" + rep.id + "|" + n.at
      );
      toast((rep.name || "Client") + ": ticket sent – moved to Ticket issued and added to the Daily Ticket Register.");
    } else if (rep.status === "Issued" || rep.status === "Ticket Issued" || rep.status === "Payment received") regCapture(rep);
  });
}

const VFAKE = 0;

const RGPAYS = ["Payment Pending", "Cash Paid", "Paid"];

export function vNow() {
  return VFAKE ? new Date(VFAKE) : new Date();
}

export function dayK(d) {
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

export function hmS(iso) {
  var d = new Date(iso);
  return isNaN(d) ? "" : String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
}

function uid_() {
  try {
    return crypto.randomUUID();
  } catch (e) {
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
      var r = (Math.random() * 16) | 0;
      return (c === "x" ? r : (r & 3) | 8).toString(16);
    });
  }
}

function regIndex() {
  AG.REGBY = {};
  AG.REGPAY = {};
  var d = dayK(vNow());
  AG.REG.forEach(function (r) {
    if (r.status === "Void Pending") AG.REGBY[r.lead_id] = "Void Pending";
    if (r.day === d && r.status !== "Voided" && r.lead_id) AG.REGPAY[r.lead_id] = r.pay_status || "Payment Pending";
  });
}

function regCache() {
  try {
    var lim = dayK(new Date(Date.now() - 14 * 864e5));
    localStorage.setItem(
      "ag_regc",
      JSON.stringify(
        AG.REG.filter(function (r) {
          return r.day >= lim;
        }).slice(0, 600)
      )
    );
  } catch (e) {}
}

function regCacheLoad() {
  try {
    var a = JSON.parse(lsg("ag_regc") || "[]");
    return Array.isArray(a) ? a : [];
  } catch (e) {
    return [];
  }
}

function regFail(err) {
  var m = String((err && err.message) || err || "");
  AG.REGERR = m || "unknown error";
  if (!AG.REGWARN) {
    AG.REGWARN = 1;
    toast("Ticket Register is not saved on the server yet – run register-setup.sql in Supabase (see the warning in the register).");
  }
  regDrawSoon();
}

function regRow(r) {
  return Object.assign({ pay_status: "Payment Pending", src: "", src_note: "", price: null, consolidator: "" }, r);
}

const REGOPT = ["pay_status", "pay_marked_by", "pay_marked_at", "src", "src_note", "price", "consolidator", "details", "pur_price"];

function regOptErr(e) {
  return !!e && (/^(PGRST204|42703)$/.test(String(e.code)) || /column/i.test(String(e.message || "")));
}

function regStrip(o) {
  var c = Object.assign({}, o);
  REGOPT.forEach(function (k) {
    delete c[k];
  });
  return c;
}

function regSend(row, retry) {
  if (!AG.sb) return;
  var o = Object.assign({}, row);
  delete o._tmp;
  try {
    AG.sb
      .from("ticket_register")
      .insert(retry ? regStrip(o) : o)
      .then(
        function (r) {
          var m = AG.REG.filter(function (x) {
            return x.id === row.id;
          })[0];
          if (r && r.error) {
            if (String(r.error.code) === "23505") {
              AG.REG = AG.REG.filter(function (x) {
                return x.id !== row.id;
              });
              regLoad();
            } else if (!retry && regOptErr(r.error)) {
              AG.REGERR = "old table version \u2013 payment / PDF columns missing";
              regSend(row, true);
            } else regFail(r.error);
          } else if (m) {
            delete m._tmp;
            if (!retry) AG.REGERR = "";
          }
          regCache();
        },
        function (e) {
          regFail(e);
        }
      );
  } catch (e) {
    regFail(e);
  }
}

function regDbUpd(id, patch) {
  if (!AG.sb) return;
  try {
    AG.sb
      .from("ticket_register")
      .update(patch)
      .eq("id", id)
      .then(
        function (x) {
          if (x && x.error) {
            if (regOptErr(x.error)) {
              var p = regStrip(patch);
              if (Object.keys(p).length)
                AG.sb
                  .from("ticket_register")
                  .update(p)
                  .eq("id", id)
                  .then(
                    function () {},
                    function () {}
                  );
              AG.REGERR = "old table version \u2013 run register-setup.sql again";
              regDrawSoon();
            } else regFail(x.error);
          }
        },
        function (e) {
          regFail(e);
        }
      );
  } catch (e) {
    regFail(e);
  }
}

export function regLoad() {
  if (!AG.sb) return;
  try {
    AG.sb
      .from("ticket_register")
      .select("*")
      .order("issued_at", { ascending: false })
      .limit(2000)
      .then(
        function (r) {
          if (r.error || !r.data) {
            AG.REGERR = String((r.error && r.error.message) || "cannot read the table");
            if (!AG.REGREADY) {
              AG.REG = regCacheLoad().map(regRow);
            }
            AG.REGREADY = true;
            if (AG.REGERR && !AG.REGWARN) {
              AG.REGWARN = 1;
              toast("Ticket Register is not saved on the server yet – run register-setup.sql in Supabase.");
            }
            regR();
            try {
              regScan();
            } catch (e) {}
            return;
          }
          AG.REGERR = "";
          var tmp = AG.REG.filter(function (x) {
            return (
              x._tmp &&
              !r.data.some(function (y) {
                return y.id === x.id || (y.lead_id === x.lead_id && y.day === x.day && y.seq === x.seq && x.lead_id);
              })
            );
          });
          AG.REG = r.data.map(regRow).concat(tmp);
          AG.REGREADY = true;
          tmp.forEach(regSend);
          regCache();
          regR();
          try {
            regScan();
          } catch (e) {}
        },
        function (e) {
          AG.REGREADY = true;
          AG.REG = AG.REG.length ? AG.REG : regCacheLoad().map(regRow);
          regFail(e);
          regR();
        }
      );
  } catch (e) {
    AG.REGREADY = true;
  }
}

function regInfo(l) {
  var ids = cstat(l).ids,
    ns = AG.notesAll
      .filter(function (n) {
        return ids.indexOf(n.leadId) > -1;
      })
      .sort(function (a, b) {
        return (b.at || 0) - (a.at || 0);
      })
      .slice(0, 120),
    pnr = String(l.pnr || "")
      .toUpperCase()
      .trim(),
    route = "",
    air = "",
    m,
    secs = null;
  ns.forEach(function (n) {
    var t = String(n.text || "");
    if (!pnr && (m = /PNR:\s*([A-Z0-9]{6})\b/.exec(t))) pnr = m[1];
    if (!pnr && (m = /\bPNR[:\s#-]*([A-Z0-9]{6})\b/i.exec(t))) pnr = m[1].toUpperCase();
    if (!route && (m = /Route:\s*([^\n]+)/.exec(t))) route = m[1].trim();
    if (!air && (m = /Airline:\s*([^\n]+)/.exec(t))) air = m[1].trim();
    if (!secs && /Itinerary/.test(t)) {
      var re = /^\s+\d{2} [A-Z]{3}\s+([A-Z]{6})\s/gm,
        x,
        a = [];
      while ((x = re.exec(t))) a.push(x[1]);
      if (a.length) secs = a;
    }
  });
  if (!route && secs) {
    var o = secs[0].slice(0, 3),
      dst = secs[secs.length - 1].slice(3) === o ? secs[Math.floor((secs.length - 1) / 2)].slice(3) : secs[secs.length - 1].slice(3);
    route = qCity(o) + " TO " + qCity(dst);
  }
  return { pnr: pnr, route: route, air: air };
}

function regPseudo(r) {
  var l = r.lead_id ? ixLead(r.lead_id) : null;
  return l || { id: r.lead_id || null, name: r.client_name, assigneeId: r.issued_by };
}

function regPayOf(l) {
  return l.status === "Payment received" || l.paidAt ? "Paid" : "Payment Pending";
}

export function regCapture(l, reissue, manual) {
  if (!l || !l.id) return;
  if (!reissue) {
    var go = 0,
      gated = 0;
    tkNotes(l).forEach(function (n) {
      if (
        AG.REG.some(function (r) {
          return r.src_note === n.id;
        })
      )
        return;
      if (manual) {
        TKA[n.id] = 0;
        go = 1;
        tkApply(l, n, !!TKS[n.id], true);
        return;
      }
      if (TKS[n.id]) {
        gated = 1;
        return;
      }
      if (TKN_[n.id] || TKA[n.id] || TKD[n.id]) return;
      go = 1;
      tkApply(l, n);
    });
    if (go || gated) return;
  }
  regCaptureChat(l, reissue);
}

function regCaptureChat(l, reissue) {
  if (!l || !l.id) return;
  var day = dayK(vNow()),
    ex = AG.REG.filter(function (r) {
      return r.lead_id === l.id && r.day === day;
    });
  if (ex.length && !reissue) return;
  var inf = regInfo(l);
  if (
    !reissue &&
    inf.pnr &&
    AG.REG.some(function (r) {
      return r.day === day && r.pnr && r.pnr === inf.pnr;
    })
  )
    return;
  var seq =
      ex.reduce(function (m, r) {
        return Math.max(m, r.seq || 1);
      }, 0) + 1,
    row = {
      id: uid_(),
      day: day,
      seq: seq,
      issued_at: new Date().toISOString(),
      lead_id: l.id,
      client_name: l.name || "",
      phone: l.phone || "",
      pnr: inf.pnr,
      route: inf.route,
      airline: inf.air,
      issued_by: AG.me || null,
      status: "Issued",
      void_reason: "",
      pay_status: regPayOf(l)
    };
  AG.REG.unshift(Object.assign({ _tmp: 1 }, row));
  regCache();
  regR();
  regSend(Object.assign({}, row, { _tmp: 1 }));
  evLog("ticket", l, (reissue ? "Ticket re-issued" : "Ticket added to the Daily Register") + (inf.pnr ? " · PNR " + inf.pnr : ""));
}

export function regScan() {
  if (!AG.leads.length || !AG.me || !AG.REGREADY) return;
  var day = dayK(vNow());
  AG.leads.forEach(function (l) {
    if (
      (l.status === "Issued" || l.status === "Ticket Issued") &&
      l.issuedAt &&
      dayK(new Date(l.issuedAt)) === day &&
      !AG.REG.some(function (r) {
        return r.lead_id === l.id && r.day === day;
      })
    )
      regCapture(l);
    if (l.status === "Payment received") {
      AG.REG.forEach(function (r) {
        if (r.lead_id === l.id && r.day === day && r.pay_status === "Payment Pending" && r.status !== "Voided")
          regUpd(
            r.id,
            { pay_status: "Paid", pay_marked_by: AG.me || null, pay_marked_at: new Date().toISOString() },
            "reg_pay",
            "Payment received – register set to Paid"
          );
      });
    }
  });
}

function regUpd(id, patch, act, detail) {
  var r = AG.REG.filter(function (x) {
    return x.id === id;
  })[0];
  if (!r) return;
  Object.assign(r, patch);
  regCache();
  regR();
  if (!r._tmp) regDbUpd(id, patch);
  if (act) evLog(act, regPseudo(r), detail || "");
}

function regEdit(id, f, v) {
  var o = {},
    r = AG.REG.filter(function (x) {
      return x.id === id;
    })[0];
  if (!r) return;
  o[f] = String(v || "").trim();
  if (f === "price" || f === "pur_price") {
    var pv = parseFloat(String(v || "").replace(",", "."));
    o[f] = isNaN(pv) || pv < 0 ? null : Math.round(pv * 100) / 100;
  }
  if (f === "pnr") o[f] = o[f].toUpperCase();
  if (f === "client_name" && !o[f]) return;
  if (f === "consolidator") o[f] = String(o[f] || "").slice(0, 60);
  Object.assign(r, o);
  regCache();
  if (!r._tmp) regDbUpd(id, o);
  if (f === "price" || f === "pur_price") {
    try {
      regCnt();
      var pe = document.querySelector('input[data-rf="price"][data-rid="' + id + '"]');
      if (pe) pe.classList.toggle("need", r.status !== "Voided" && !(+r.price > 0));
      var pf = document.querySelector('[data-rprof="' + id + '"]');
      if (pf) pf.innerHTML = regProfCell(r);
    } catch (e) {}
  }
  setTimeout(function () {
    try {
      regIndex();
      vPill();
      regBadge();
    } catch (e) {}
  }, 0);
}

function regPay(id, v) {
  var r = AG.REG.filter(function (x) {
    return x.id === id;
  })[0];
  if (!r || RGPAYS.indexOf(v) < 0 || r.pay_status === v) return;
  regUpd(
    id,
    { pay_status: v, pay_marked_by: AG.me || null, pay_marked_at: new Date().toISOString() },
    "reg_pay",
    "Payment: " + (r.pay_status || "Payment Pending") + " → " + v + (r.pnr ? " · PNR " + r.pnr : "")
  );
}

function regVoidMark(id) {
  var r = AG.REG.filter(function (x) {
    return x.id === id;
  })[0];
  if (!r) return;
  ask(
    "Mark " + (r.client_name || "this ticket") + " for VOID. It must be voided in GDS / BSP before 00:00. Short reason (optional):",
    { input: 1, ok: "Mark for Void", ph: "e.g. wrong name, client cancelled" },
    function (v) {
      regUpd(
        id,
        {
          status: "Void Pending",
          void_reason: String(v || "").trim(),
          void_marked_by: AG.me || null,
          void_marked_at: new Date().toISOString()
        },
        "void_pend",
        "Marked for void" + (r.pnr ? " · PNR " + r.pnr : "") + (v ? " · " + String(v).trim() : "")
      );
      vTick();
    }
  );
}

function regVoided(id) {
  var r = AG.REG.filter(function (x) {
    return x.id === id;
  })[0];
  if (!r) return;
  var mins = r.void_marked_at ? Math.max(0, Math.round((Date.now() - Date.parse(r.void_marked_at)) / 6e4)) : null;
  regUpd(
    id,
    { status: "Voided", voided_by: AG.me || null, voided_at: new Date().toISOString() },
    "voided",
    "Void confirmed" + (r.pnr ? " · PNR " + r.pnr : "") + (mins != null ? " · " + mins + " min after marking" : "")
  );
  vTick();
}

function regBack(id) {
  regUpd(
    id,
    { status: "Issued", void_reason: "", void_marked_by: null, void_marked_at: null },
    "void_pend",
    "Void cancelled - ticket stays active"
  );
  vTick();
}

function regDel(id) {
  var r = AG.REG.filter(function (x) {
    return x.id === id;
  })[0];
  if (!r) return;
  ask("Delete this register line (" + (r.client_name || "") + ")? Only for lines added by mistake.", { ok: "Delete" }, function () {
    AG.REG = AG.REG.filter(function (x) {
      return x.id !== id;
    });
    regCache();
    regR();
    if (AG.sb)
      try {
        AG.sb
          .from("ticket_register")
          .delete()
          .eq("id", id)
          .then(
            function (x) {
              if (x && x.error) toast("Only an admin can delete register lines.");
              regLoad();
            },
            function () {}
          );
      } catch (e) {}
  });
}

function regAddManual(f, bulk) {
  var nm = String(f.name || "").trim(),
    ph = String(f.phone || "").trim(),
    pnr = String(f.pnr || "")
      .trim()
      .toUpperCase();
  if (!nm) {
    toast("Write the client name.");
    return false;
  }
  var day = regDay(),
    lead = null,
    p = ph.replace(/\D/g, "");
  AG.leads.forEach(function (l) {
    if (lead) return;
    if (p.length >= 6 && String(l.phone || "").replace(/\D/g, "") === p) lead = l;
    else if (
      !p &&
      String(l.name || "")
        .trim()
        .toLowerCase() === nm.toLowerCase()
    )
      lead = l;
  });
  if (
    AG.REG.some(function (r) {
      return (
        r.day === day &&
        (bulk
          ? pnr &&
            r.pnr === pnr &&
            String(r.client_name || "")
              .trim()
              .toLowerCase() === nm.toLowerCase()
          : (pnr && r.pnr === pnr) || (lead && r.lead_id === lead.id && r.status !== "Voided"))
      );
    })
  ) {
    toast("This client / PNR is already in the register for " + day + ".");
    return false;
  }
  var seq =
      AG.REG.filter(function (r) {
        return lead && r.lead_id === lead.id && r.day === day;
      }).reduce(function (m, r) {
        return Math.max(m, r.seq || 1);
      }, 0) + 1,
    now = new Date(),
    iso = day === dayK(now) ? now.toISOString() : new Date(day + "T12:00:00").toISOString();
  var row = {
    id: uid_(),
    day: day,
    seq: seq,
    issued_at: iso,
    lead_id: lead ? lead.id : null,
    client_name: nm,
    phone: ph || (lead ? lead.phone : "") || "",
    pnr: pnr,
    route: String(f.route || "").trim(),
    airline: String(f.airline || "").trim(),
    issued_by: AG.me || null,
    status: "Issued",
    void_reason: "",
    pay_status: RGPAYS.indexOf(f.pay) > -1 ? f.pay : "Payment Pending",
    price: (function (x) {
      x = parseFloat(String(x || "").replace(",", "."));
      return isNaN(x) || x < 0 ? null : Math.round(x * 100) / 100;
    })(f.price),
    consolidator: String(f.cons || "")
      .trim()
      .slice(0, 60),
    pur_price: (function (x) {
      x = parseFloat(String(x || "").replace(",", "."));
      return isNaN(x) || x < 0 ? null : Math.round(x * 100) / 100;
    })(f.pur)
  };
  AG.REG.unshift(Object.assign({ _tmp: 1 }, row));
  regCache();
  regR();
  regSend(Object.assign({}, row, { _tmp: 1 }));
  evLog("reg_add", lead || { id: null, name: nm }, "Ticket added by hand in the Register" + (pnr ? " · PNR " + pnr : ""));
  return true;
}

export function regAct(k, id, leadId) {
  if (k === "mark") regVoidMark(id);
  else if (k === "void") regVoided(id);
  else if (k === "back") regBack(id);
  else if (k === "del") regDel(id);
  else if (k === "cash") regPay(id, "Cash Paid");
  else if (k === "pend") regPay(id, "Payment Pending");
  else if (k === "add") {
    var l = AG.leads.filter(function (x) {
      return x.id === leadId;
    })[0];
    if (l) regCapture(l, false, true);
  } else if (k === "re") {
    var r = AG.REG.filter(function (x) {
        return x.id === id;
      })[0],
      l2 =
        r &&
        r.lead_id &&
        AG.leads.filter(function (x) {
          return x.id === r.lead_id;
        })[0];
    if (l2) regCapture(l2, true);
    else toast("Client not found.");
  }
}

function regPayBtns(r) {
  var rid = esc(r.id),
    p = r.pay_status || "Payment Pending";
  return (
    '<span class="rgpy ' +
    (p === "Payment Pending" ? "pn" : "ok") +
    '">' +
    (p === "Cash Paid" ? "💵 Cash paid" : p === "Paid" ? "✓ Paid" : "⌛ Payment pending") +
    "</span>" +
    (p === "Cash Paid"
      ? '<button class="btn s" data-rg="pend" data-rid="' + rid + '">Payment Pending</button>'
      : p === "Paid"
        ? ""
        : '<button class="btn s" data-rg="cash" data-rid="' + rid + '">Cash Paid</button>')
  );
}

export function regBox(l) {
  var day = dayK(vNow()),
    ids = cstat(l).ids,
    rows = AG.REG.filter(function (r) {
      return ids.indexOf(r.lead_id) > -1 && (r.day === day || r.status === "Void Pending");
    }).sort(function (a, b) {
      return Date.parse(b.issued_at) - Date.parse(a.issued_at);
    }),
    r = rows[0],
    isI = l.status === "Issued" || l.status === "Ticket Issued";
  if (!r) {
    return isI
      ? '<div class="rgs"><b>🎫 Ticket issued</b><small>not in today’s register yet</small><button class="btn s" data-rg="add" data-rid="">Add to register</button><button class="btn s" data-rgx="open">Open register</button></div>'
      : "";
  }
  var rid = esc(r.id),
    inf = (r.pnr ? "PNR " + esc(r.pnr) : "no PNR") + (r.route ? " · " + esc(r.route) : "");
  if (r.status === "Void Pending")
    return (
      '<div class="rgs pend"><b>⏳ VOID PENDING</b><small>' +
      inf +
      " · void in GDS before 00:00" +
      (r.void_reason ? " · " + esc(r.void_reason) : "") +
      '</small><button class="btn g s" data-rg="void" data-rid="' +
      rid +
      '">Confirm Voided ✓</button><button class="btn s" data-rg="back" data-rid="' +
      rid +
      '">Cancel void</button>' +
      regPayBtns(r) +
      '<button class="btn s" data-rgx="open">Register</button></div>'
    );
  if (r.status === "Voided")
    return (
      '<div class="rgs vd"><b>✓ Voided</b><small>' +
      inf +
      " · " +
      esc(hmS(r.voided_at)) +
      '</small><button class="btn s" data-rg="re" data-rid="' +
      rid +
      '" title="Add a new register entry for a re-issued ticket">Re-issue</button><button class="btn s" data-rgx="open">Register</button></div>'
    );
  return (
    '<div class="rgs"><b>🎫 Issued ' +
    esc(hmS(r.issued_at)) +
    "</b><small>" +
    inf +
    '</small><button class="btn s" data-rg="mark" data-rid="' +
    rid +
    '">Mark for Void</button>' +
    regPayBtns(r) +
    '<button class="btn s" data-rgx="open" title="Open the Daily Ticket Register">Register</button></div>'
  );
}

function regDay() {
  var e = $("rgdt");
  return e && e.value ? e.value : dayK(vNow());
}

function regDrawSoon() {
  clearTimeout(AG._rgs);
  AG._rgs = setTimeout(function () {
    var d = $("rgd");
    if (d && !d.hidden) regDraw();
  }, 50);
}

function regBadge() {
  var d = dayK(vNow()),
    n = AG.REG.filter(function (r) {
      return r.day === d;
    }).length,
    p = AG.REG.filter(function (r) {
      return r.day === d && r.status === "Void Pending";
    }).length;
  ["rgn", "rgn2", "rgn3"].forEach(function (i) {
    var e = $(i);
    if (e) {
      e.textContent = n;
      e.classList.toggle("am", !!p);
    }
  });
  var b = $("rgb");
  if (b) b.title = "Daily Ticket Register – " + n + " ticket" + (n === 1 ? "" : "s") + " today" + (p ? ", " + p + " void pending" : "");
}

export function regSum(rows) {
  return rows.reduce(function (m, r) {
    return m + (+r.price || 0);
  }, 0);
}

export function regProfit(r) {
  return +r.price > 0 && +r.pur_price > 0 ? Math.round((+r.price - +r.pur_price) * 100) / 100 : null;
}

function regProfCell(r) {
  var v = regProfit(r);
  return v == null
    ? '<span class="sub" title="Fill both Pur \u20ac and Price \u20ac">-</span>'
    : '<b style="color:' + (v < 0 ? "#b3261e" : "#2f7d32") + '">' + regMoney(v) + "</b>";
}

export function regNet(rows) {
  return rows.reduce(function (m, r) {
    var v = regProfit(r);
    return m + (v || 0);
  }, 0);
}

export function regMoney(n) {
  n = Math.round((+n || 0) * 100) / 100;
  return n % 1 ? n.toFixed(2) : String(n);
}

function regConsList() {
  var o = {};
  AG.REG.forEach(function (r) {
    var c = String(r.consolidator || "").trim();
    if (c) o[c] = 1;
  });
  return Object.keys(o).sort();
}

function regCnt() {
  var day = regDay(),
    rows = AG.REG.filter(function (r) {
      return r.day === day;
    }),
    live = rows.filter(function (r) {
      return r.status !== "Voided";
    }),
    nT = rows.length,
    nV = rows.length - live.length,
    nPend = rows.filter(function (r) {
      return r.status === "Void Pending";
    }).length,
    nCash = live.filter(function (r) {
      return r.pay_status === "Cash Paid";
    }).length,
    nPP = live.filter(function (r) {
      return (r.pay_status || "Payment Pending") === "Payment Pending";
    }).length,
    nEur = regSum(live),
    miss = live.filter(function (r) {
      return !(+r.price > 0);
    }).length;
  $("rgc").innerHTML =
    "<div><b>" +
    nT +
    '</b><small>Total Issued</small></div><div class="' +
    (nPend ? "am" : "") +
    '"><b>' +
    nPend +
    "</b><small>Void Pending</small></div><div><b>" +
    nV +
    '</b><small>Voided</small></div><div class="gn" title="Total issued minus voided"><b>' +
    (nT - nV) +
    '</b><small>Net Active</small></div><div class="' +
    (nCash ? "gn" : "") +
    '"><b>' +
    nCash +
    '</b><small>Cash Paid</small></div><div class="' +
    (nPP ? "am" : "") +
    '"><b>' +
    nPP +
    '</b><small>Payment Pending</small></div><div class="' +
    (miss ? "am" : "") +
    '" title="Total price of tickets that are not voided"><b>' +
    regMoney(nEur) +
    "</b><small>Total EUR" +
    (miss ? " \u00b7 " + miss + " need price" : "") +
    '</small></div><div class="gn" title="Price minus Pur price, only for tickets that are not voided and have both filled"><b id="crm-net-profit">' +
    regMoney(regNet(live)) +
    "</b><small>Net Profit \u20ac" +
    (live.some(function (r) {
      return +r.price > 0 && !(+r.pur_price > 0);
    })
      ? " \u00b7 some need Pur"
      : "") +
    "</small></div>";
}

function regDraw() {
  var day = regDay(),
    rows = AG.REG.filter(function (r) {
      return r.day === day;
    }).sort(function (a, b) {
      return Date.parse(a.issued_at) - Date.parse(b.issued_at);
    }),
    live = rows.filter(function (r) {
      return r.status !== "Voided";
    }),
    nT = rows.length,
    nV = rows.length - live.length,
    nPend = rows.filter(function (r) {
      return r.status === "Void Pending";
    }).length,
    nCash = live.filter(function (r) {
      return r.pay_status === "Cash Paid";
    }).length,
    nPP = live.filter(function (r) {
      return (r.pay_status || "Payment Pending") === "Payment Pending";
    }).length,
    nEur = regSum(live);
  var dl = $("rgcons");
  if (dl)
    dl.innerHTML = regConsList()
      .map(function (c) {
        return '<option value="' + esc(c) + '">';
      })
      .join("");
  regCnt();
  var wn = $("rgwarn");
  wn.hidden = !AG.REGERR;
  wn.innerHTML = AG.REGERR
    ? "<b>⚠ Not saved on the server yet.</b> The register works on this computer only. Run the new <b>register-setup.sql</b> in Supabase → SQL Editor, then reload. <small>(" +
      esc(AG.REGERR.slice(0, 120)) +
      ")</small>"
    : "";
  var late = day < dayK(vNow()),
    red = vNow().getHours() * 60 + vNow().getMinutes() >= 1410 || late,
    adm_ = !!AG.isAdmin;
  $("rgb2").innerHTML = rows.length
    ? '<div class="tbl2"><table class="tt rgt"><tr><th>Time</th><th>Client</th><th>PNR</th><th>Route</th><th>Airline</th><th>By</th><th>Pur €</th><th>Price €</th><th>Profit €</th><th>Consolidator</th><th>Payment</th><th>Void status</th><th></th></tr>' +
      rows
        .map(function (r) {
          var id = esc(r.id),
            st = r.status,
            pay = r.pay_status || "Payment Pending";
          var chip =
            '<span class="rgp ' +
            (st === "Void Pending" ? (red ? "red" : "am") : st === "Voided" ? "vd" : "ok") +
            '">' +
            esc(st === "Void Pending" && late ? "Void missed" : st) +
            "</span>";
          var act =
            st === "Issued"
              ? '<button class="btn s" data-rg="mark" data-rid="' + id + '">Mark for Void</button>'
              : st === "Void Pending"
                ? '<button class="btn g s" data-rg="void" data-rid="' +
                  id +
                  '">Confirm Voided ✓</button><button class="btn s" data-rg="back" data-rid="' +
                  id +
                  '">Cancel</button>'
                : '<button class="btn s" data-rg="re" data-rid="' + id + '">Re-issue</button>';
          var ps =
            '<select class="rgi rgpy ' +
            (pay === "Payment Pending" ? "pn" : "ok") +
            '" data-rpay="' +
            id +
            '" aria-label="Payment status">' +
            RGPAYS.map(function (p) {
              return "<option" + (p === pay ? " selected" : "") + ">" + p + "</option>";
            }).join("") +
            "</select>";
          return (
            '<tr class="' +
            (st === "Void Pending" ? "rvp" : st === "Voided" ? "rvd" : "") +
            '"><td style="white-space:nowrap">' +
            esc(hmS(r.issued_at)) +
            (r.seq > 1 ? " <small>#" + r.seq + "</small>" : "") +
            (r._tmp ? ' <small title="Not saved on the server yet">⏳</small>' : "") +
            (r.src === "pdf" ? ' <small title="Read from the ticket PDF sent to the client">\ud83d\udcc4</small>' : "") +
            '</td><td><input class="rgi" data-rf="client_name" data-rid="' +
            id +
            '" value="' +
            esc(r.client_name) +
            '" placeholder="Client"><input class="rgi sm" data-rf="phone" data-rid="' +
            id +
            '" value="' +
            esc(r.phone) +
            '" placeholder="Phone">' +
            (r.void_reason ? "<small>Void: " + esc(r.void_reason) + "</small>" : "") +
            "</td>" +
            '<td><input class="rgi' +
            (r.src === "pdf" && !r.pnr ? " need" : "") +
            '" data-rf="pnr" data-rid="' +
            id +
            '" value="' +
            esc(r.pnr) +
            '" size="7" maxlength="8" placeholder="PNR"></td><td><input class="rgi' +
            (r.src === "pdf" && !r.route ? " need" : "") +
            '" data-rf="route" data-rid="' +
            id +
            '" value="' +
            esc(r.route) +
            '" placeholder="Route"></td><td><input class="rgi' +
            (r.src === "pdf" && !r.airline ? " need" : "") +
            '" data-rf="airline" data-rid="' +
            id +
            '" value="' +
            esc(r.airline) +
            '" placeholder="Airline"></td>' +
            "<td>" +
            esc(AG.names[r.issued_by] || "") +
            '</td><td><input class="rgi rgpr" type="number" min="0" step="0.01" inputmode="decimal" data-rf="pur_price" data-rid="' +
            id +
            '" value="' +
            (r.pur_price == null ? "" : esc(r.pur_price)) +
            '" placeholder="Pur" title="Purchase price from the consolidator (typed by hand)"></td><td><input class="rgi rgpr' +
            (st !== "Voided" && !(+r.price > 0) ? " need" : "") +
            '" type="number" min="0" step="0.01" inputmode="decimal" data-rf="price" data-rid="' +
            id +
            '" value="' +
            (r.price == null ? "" : esc(r.price)) +
            '" placeholder="' +
            (st !== "Voided" && !(+r.price > 0) ? "\u20ac ?" : "0.00") +
            '" title="' +
            (st !== "Voided" && !(+r.price > 0)
              ? "Price is not filled yet \u2013 type it by hand (never read from the PDF)"
              : "Price in EUR") +
            '"></td><td data-rprof="' +
            id +
            '">' +
            regProfCell(r) +
            '</td><td><input class="rgi rgco" list="rgcons" data-rf="consolidator" data-rid="' +
            id +
            '" value="' +
            esc(r.consolidator || "") +
            '" placeholder="Consolidator" maxlength="60"></td><td>' +
            ps +
            "</td><td>" +
            chip +
            '</td><td style="white-space:nowrap">' +
            act +
            (adm_ ? '<button class="btn s" data-rg="del" data-rid="' + id + '" title="Delete this line (admin)">🗑</button>' : "") +
            "</td></tr>"
          );
        })
        .join("") +
      "</table></div>"
    : '<p class="sub" style="padding:10px">No tickets in the register for this day. Tickets appear here by themselves when a client is moved to “Ticket issued”. If a ticket was issued outside the CRM, press “+ Add ticket”.</p>';
  $("rgadd").hidden = !AG.RGADD;
}

function regR() {
  regIndex();
  try {
    vPill();
  } catch (e) {}
  try {
    regBadge();
  } catch (e) {}
  var d = $("rgd");
  if (
    d &&
    !d.hidden &&
    !(document.activeElement && d.contains(document.activeElement) && /INPUT|SELECT/.test(document.activeElement.tagName))
  )
    regDraw();
  try {
    if (AG.view === "board") boardR();
  } catch (e) {}
  try {
    if (AG.spId) spR();
  } catch (e) {}
}

export function regOpen() {
  var d = $("rgd");
  if (!$("rgdt").value) $("rgdt").value = dayK(vNow());
  try {
    $("alg").hidden = true;
  } catch (e) {}
  d.hidden = false;
  regDraw();
  regLoad();
}

function regTxt(day) {
  var rows = AG.REG.filter(function (r) {
      return r.day === day;
    }).sort(function (a, b) {
      return Date.parse(a.issued_at) - Date.parse(b.issued_at);
    }),
    nV = rows.filter(function (r) {
      return r.status === "Voided";
    }).length,
    nP = rows.filter(function (r) {
      return r.status === "Void Pending";
    }).length,
    live = rows.filter(function (r) {
      return r.status !== "Voided";
    }),
    nC = live.filter(function (r) {
      return r.pay_status === "Cash Paid";
    }).length,
    nPP = live.filter(function (r) {
      return (r.pay_status || "Payment Pending") === "Payment Pending";
    }).length,
    by = {};
  live.forEach(function (r) {
    var c = String(r.consolidator || "").trim();
    if (c && +r.price) by[c] = (by[c] || 0) + +r.price;
  });
  var bl = Object.keys(by)
    .sort()
    .map(function (c) {
      return c + " EUR " + regMoney(by[c]);
    })
    .join(" | ");
  return (
    "AKAAL GROUP - DAILY TICKET REGISTER - " +
    day +
    "\nTotal issued: " +
    rows.length +
    " | Void pending: " +
    nP +
    " | Voided: " +
    nV +
    " | Net active: " +
    (rows.length - nV) +
    " | Cash paid: " +
    nC +
    " | Payment pending: " +
    nPP +
    " | Total price: EUR " +
    regMoney(regSum(live)) +
    " | Net profit: EUR " +
    regMoney(regNet(live)) +
    (bl ? "\nBy consolidator: " + bl : "") +
    "\n" +
    rows
      .map(function (r, i) {
        return (
          i +
          1 +
          ") " +
          hmS(r.issued_at) +
          " | " +
          r.client_name +
          " | " +
          (r.pnr || "-") +
          " | " +
          (r.route || "-") +
          (r.airline ? " | " + r.airline : "") +
          " | " +
          (r.price != null && r.price !== "" ? "EUR " + regMoney(r.price) : "-") +
          " | " +
          (r.consolidator || "-") +
          " | " +
          (AG.names[r.issued_by] || "-") +
          " | " +
          (r.pay_status || "Payment Pending").toUpperCase() +
          " | " +
          r.status.toUpperCase() +
          (r.void_reason ? " (" + r.void_reason + ")" : "")
        );
      })
      .join("\n")
  );
}

function regAddRead() {
  var g = function (i) {
    return $(i).value;
  };
  return {
    name: g("rga_n"),
    phone: g("rga_p"),
    pnr: g("rga_r"),
    route: g("rga_t"),
    airline: g("rga_a"),
    pay: g("rga_y"),
    price: g("rga_e"),
    pur: g("rga_u"),
    cons: g("rga_c")
  };
}

const RGXF = [
  ["n", "Client name", "text", 80],
  ["p", "Phone", "text", 30],
  ["r", "PNR", "text", 8],
  ["t", "Route", "text", 80],
  ["a", "Airline", "text", 60],
  ["u", "Pur EUR", "number", 0],
  ["e", "Price EUR", "number", 0],
  ["c", "Consolidator", "text", 60]
];

const RGXK = { n: "name", p: "phone", r: "pnr", t: "route", a: "airline", u: "pur", e: "price", c: "cons" };

function rgxRead() {
  var o = [];
  document.querySelectorAll("#rgxr .rgxrow").forEach(function (w) {
    var g = function (k) {
      var e = w.querySelector('[data-x="' + k + '"]');
      return e ? e.value : "";
    };
    o.push({
      name: g("n"),
      phone: g("p"),
      pnr: g("r"),
      route: g("t"),
      airline: g("a"),
      pur: g("u"),
      price: g("e"),
      cons: g("c"),
      pay: g("y")
    });
  });
  return o;
}

function rgxRow(v) {
  v = v || {};
  return (
    '<div class="rgxrow" style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px">' +
    RGXF.map(function (f) {
      var val = v[RGXK[f[0]]] || "";
      return (
        '<input data-x="' +
        f[0] +
        '" ' +
        (f[2] === "number"
          ? 'type="number" min="0" step="0.01" style="max-width:105px" '
          : f[0] === "r"
            ? 'style="text-transform:uppercase" '
            : "") +
        (f[0] === "c" ? 'list="rgcons" ' : "") +
        'placeholder="' +
        f[1] +
        (f[0] === "n" ? " *" : "") +
        '" ' +
        (f[3] ? 'maxlength="' + f[3] + '" ' : "") +
        'value="' +
        esc(val) +
        '">'
      );
    }).join("") +
    '<select data-x="y" aria-label="Payment">' +
    ["Payment Pending", "Cash Paid", "Paid"]
      .map(function (x) {
        return "<option" + (x === v.pay ? " selected" : "") + ">" + x + "</option>";
      })
      .join("") +
    "</select></div>"
  );
}

function rgxGo() {
  var n = Math.max(1, Math.min(25, parseInt($("rgn_").value, 10) || 1)),
    cur = rgxRead(),
    h = "";
  $("rgn_").value = n;
  for (var i = 0; i < n - 1; i++) h += rgxRow(cur[i]);
  $("rgxr").innerHTML = h;
}

function rgxCommon() {
  var f = regAddRead(),
    ex = document.querySelectorAll("#rgxr .rgxrow");
  if (!ex.length) {
    toast("Press Go first (No. of Tickets 2 or more).");
    return;
  }
  ex.forEach(function (w) {
    [
      ["p", f.phone],
      ["r", f.pnr],
      ["t", f.route],
      ["a", f.airline],
      ["c", f.cons],
      ["y", f.pay]
    ].forEach(function (x) {
      var e = w.querySelector('[data-x="' + x[0] + '"]');
      if (e) e.value = x[1];
    });
  });
  toast("Copied to " + ex.length + " line(s). Names and prices stay yours to fill.");
}

function regToggle() {
  if ($("rgd").hidden) regOpen();
  else $("rgd").hidden = true;
}

function vPend() {
  var day = dayK(vNow());
  return AG.REG.filter(function (r) {
    return r.day === day && r.status === "Void Pending";
  });
}

function vPill() {
  var b = $("vpill");
  if (!b) return;
  var n = vPend().length;
  if (!n) {
    b.hidden = true;
    return;
  }
  var t = vNow(),
    m = t.getHours() * 60 + t.getMinutes();
  b.hidden = false;
  b.className = "btn s vpill" + (m >= 1410 ? " red" : "");
  b.textContent = "⏳ " + n + " Ticket" + (n === 1 ? "" : "s") + " to Void before 00:00";
  b.title = "Open the Daily Ticket Register";
}

function vBeep(lvl) {
  try {
    var C = window.AudioContext || window.webkitAudioContext;
    if (!C) return;
    AG.VAC = AG.VAC || new C();
    if (AG.VAC.state === "suspended") AG.VAC.resume();
    var t = AG.VAC.currentTime,
      T =
        lvl === 2
          ? [
              [880, 0],
              [620, 0.26],
              [880, 0.52],
              [620, 0.78],
              [880, 1.04],
              [620, 1.3]
            ]
          : [
              [660, 0],
              [880, 0.24]
            ];
    T.forEach(function (x) {
      var o = AG.VAC.createOscillator(),
        g = AG.VAC.createGain();
      o.type = lvl === 2 ? "square" : "sine";
      o.frequency.value = x[0];
      g.gain.setValueAtTime(lvl === 2 ? 0.1 : 0.05, t + x[1]);
      g.gain.exponentialRampToValueAtTime(0.0001, t + x[1] + 0.22);
      o.connect(g);
      g.connect(AG.VAC.destination);
      o.start(t + x[1]);
      o.stop(t + x[1] + 0.24);
    });
  } catch (e) {}
}

function vLeftMs() {
  var n = vNow(),
    m = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1, 0, 0, 0);
  return Math.max(0, m - n);
}

function vCdTxt() {
  var ms = vLeftMs(),
    m = Math.ceil(ms / 6e4),
    s = Math.floor(ms / 1000);
  return ms <= 60000 ? s + " secs left until 00:00" : m + " mins left until 00:00";
}

function vRender(lvl) {
  var P = vPend(),
    fin = lvl === 2,
    c = $("vcard");
  c.className = "vcard " + (fin ? "fin" : "urg");
  c.innerHTML =
    '<div class="vh"><span class="vb">' +
    (fin ? "\ud83d\udea8" : "⏰") +
    "</span><b>" +
    (fin ? "FINAL ALARM — 5 MINS LEFT BEFORE 00:00 VOID CUTOFF" : "URGENT — VOID DEADLINE AT 00:00") +
    '</b></div><div class="vcd" id="vcd">' +
    esc(vCdTxt()) +
    '</div><p class="vp2">' +
    (fin
      ? "These tickets are STILL not voided. Void them in GDS / Sabre / Amadeus now, then press <b>Mark Voided ✓</b>."
      : "These tickets must be voided in GDS / BSP before midnight. Press <b>Mark Voided ✓</b> once it is done.") +
    '</p><div class="vl">' +
    P.map(function (r) {
      var l = AG.leads.filter(function (x) {
          return x.id === r.lead_id;
        })[0],
        as = (l && l.assignee) || AG.names[r.issued_by] || "";
      return (
        '<div class="vi"><div class="vi1"><b>' +
        esc(r.client_name) +
        "</b><span>" +
        esc(r.phone) +
        '</span></div><div class="vi2">PNR <b>' +
        esc(r.pnr || "-") +
        "</b> · " +
        esc(r.route || "route -") +
        (r.airline ? " · " + esc(r.airline) : "") +
        " · " +
        esc(r.pay_status || "Payment Pending") +
        " · Staff: " +
        esc(as || "-") +
        (r.void_reason ? "<br><i>" + esc(r.void_reason) + "</i>" : "") +
        '</div><button class="btn g s" data-vmv="' +
        esc(r.id) +
        '">Mark Voided ✓</button></div>'
      );
    }).join("") +
    '</div><div class="vf"><button class="btn s" data-vx="snooze">Snooze 1 min</button><button class="btn s" data-vx="open">Open Register</button></div>';
}

function vClose() {
  var m = $("vmod");
  if (m && !m.hidden) m.hidden = true;
}

function vTick() {
  var now = vNow(),
    day = dayK(now),
    mins = now.getHours() * 60 + now.getMinutes();
  if (AG.VA.day !== day) {
    AG.VA = { day: day, lvl: 0, lastKey: "", snooze: 0 };
  }
  var P = vPend();
  try {
    vPill();
  } catch (e) {}
  var lvl = mins >= 1435 ? 2 : mins >= 1430 ? 1 : 0;
  if (!P.length || !lvl) {
    if (!$("vmod").hidden) {
      vClose();
      if (!P.length && lvl) toast("All void tickets cleared ✓");
    }
    return;
  }
  if (!$("vmod").hidden) {
    vRender(lvl);
    if (lvl > AG.VA.lvl) {
      AG.VA.lvl = lvl;
      vBeep(lvl);
    }
    return;
  }
  var slot = lvl === 2 ? 9 : Math.floor((mins - 1430) / 2),
    key = lvl + "|" + slot,
    esc_ = lvl > AG.VA.lvl;
  if (!esc_ && now.getTime() < AG.VA.snooze) return;
  if (!esc_ && lvl === 1 && AG.VA.lastKey === key) return;
  AG.VA.lvl = Math.max(AG.VA.lvl, lvl);
  AG.VA.lastKey = key;
  vRender(lvl);
  $("vmod").hidden = false;
  vBeep(lvl);
  evLog(
    "void_alarm",
    null,
    (lvl === 2 ? "23:55 FINAL alarm" : "23:50 urgent alert") +
      " shown · " +
      P.length +
      " ticket" +
      (P.length === 1 ? "" : "s") +
      " still Void Pending",
    P.length,
    "va|" + day + "|" + lvl + "|" + AG.me + (lvl === 1 ? "|" + slot : "")
  );
}

function gdOpen(id) {
  AG.gdLead = id || AG.spId;
  var l = AG.leads.filter(function (x) {
    return x.id === AG.gdLead;
  })[0];
  if (!l) return;
  var lastIn = null;
  AG.notesAll.forEach(function (n) {
    if (cstat(l).ids.indexOf(n.leadId) > -1 && String(n.text || "").indexOf("WhatsApp \u2199") === 0 && (!lastIn || n.at > lastIn.at))
      lastIn = n;
  });
  var tx = lastIn ? String(lastIn.text) : "",
    lg = lsg("ag_gl") || "en";
  if (/[\u0A00-\u0A7F]/.test(tx)) lg = "pa-gur";
  else if (/[\u0900-\u097F]/.test(tx)) lg = "hi-dev";
  $("gdl").value = lg;
  $("gdo").hidden = true;
  $("gds").textContent = "";
  $("gdr").value = "";
  var okSt = ["New query", "Missed Call", "Follow-up", "Quote Sent", "Waiting client"].indexOf(l.status) > -1;
  $("gdml").hidden = !okSt;
  $("gdm").checked = okSt;
  $("gdlg").showModal();
  $("gdt").focus();
}

function gdMark() {
  var l = AG.leads.filter(function (x) {
    return x.id === AG.gdLead;
  })[0];
  if (!l || $("gdml").hidden || !$("gdm").checked || !AG.sb) return;
  if (l.status !== "Quote Sent") {
    var u = { status: "Quote Sent", upd: Date.now() };
    if (AG.me) u.by = AG.me;
    if (AG.coll)
      AG.coll
        .doc(AG.gdLead)
        .update(u)
        .catch(function () {
          toast("Could not update the status.");
        });
  } /* the database sets quoted_at = now */
  else
    AG.sb
      .from("leads")
      .update({ quoted_at: new Date().toISOString(), suggested_followup: null })
      .eq("id", AG.gdLead)
      .then(function (r) {
        if (r.error) toast("Could not restart the timer.");
      });
}

export function init() {
  setInterval(function () {
    if (document.body.classList.contains("authed") && !document.hidden)
      try {
        evScan();
      } catch (e) {}
  }, 120000);
  AG.VTOFF = false;
  document.addEventListener("click", function (e) {
    var g = e.target.closest && e.target.closest(".gst.vt");
    if (g && g.nextElementSibling && g.nextElementSibling.classList.contains("vtf"))
      g.nextElementSibling.hidden = !g.nextElementSibling.hidden;
  });
  AG.QBT = 0;
  $("sp").addEventListener("input", function (e) {
    var id = e.target && e.target.id;
    if (!id || id.indexOf("qb_") !== 0) return;
    if (id === "qb_g") {
      clearTimeout(AG.QBT);
      AG.QBT = setTimeout(qbAuto, 150);
    } else qbPv();
  });
  AG.ALG = [];
  $("actb").onclick = function () {
    if ($("alg").hidden) alOpen("");
    else $("alg").hidden = true;
  };
  $("algx").onclick = function () {
    $("alg").hidden = true;
  };
  $("algr").onclick = alLoad;
  $("alu").onchange = alR;
  $("alt").onchange = alR;
  $("alc").oninput = alR;
  AG._ln0 = AG.loadNotes;
  AG.loadNotes = function () {
    var r = AG._ln0.apply(this, arguments);
    try {
      loadVtr();
    } catch (e) {}
    return r;
  };
}

export function init2() {
  AG.PDFJS = null;
  AG.TKDIS = (function () {
    try {
      return JSON.parse(localStorage.getItem("ag_tkdis") || "{}") || {};
    } catch (e) {
      return {};
    }
  })();
  setInterval(function () {
    if (document.body.classList.contains("authed"))
      try {
        tkScan();
      } catch (e) {}
  }, 4000);
  AG.REG = [];
  AG.REGBY = {};
  AG.REGPAY = {};
  AG.REGREADY = false;
  AG.REGERR = "";
  AG.REGWARN = 0;
  AG.VA = { day: "", lvl: 0, lastKey: "", snooze: 0 };
  AG.VAC = null;
  AG.RGADD = false;
  AG._rgs = 0;
  $("rgd").onclick = function (e) {
    var t = e.target.closest("button");
    if (!t) return;
    if (t.dataset.rg) {
      regAct(t.dataset.rg, t.dataset.rid || "", null);
      return;
    }
    var k = t.dataset.rgx;
    if (k === "close") $("rgd").hidden = true;
    else if (k === "today") {
      $("rgdt").value = dayK(vNow());
      regDraw();
    } else if (k === "copy") copyTx(regTxt(regDay()));
    else if (k === "csv") regCsv(regDay());
    else if (k === "new") {
      AG.RGADD = !AG.RGADD;
      regDraw();
      if (AG.RGADD) $("rga_n").focus();
    } else if (k === "go") rgxGo();
    else if (k === "common") rgxCommon();
    else if (k === "save") {
      var ex = rgxRead().filter(function (o) {
          return String(o.name || "").trim();
        }),
        bulk = ex.length > 0;
      if (regAddManual(regAddRead(), bulk)) {
        ex.forEach(function (o) {
          regAddManual(o, true);
        });
        ["rga_n", "rga_p", "rga_r", "rga_t", "rga_a", "rga_e", "rga_u", "rga_c"].forEach(function (i) {
          $(i).value = "";
        });
        $("rgxr").innerHTML = "";
        $("rgn_").value = 1;
        AG.RGADD = false;
        regDraw();
        if (bulk) toast(ex.length + 1 + " tickets added. Pur and Price can still be edited in the table.");
      }
    } else if (k === "cancel") {
      AG.RGADD = false;
      regDraw();
    }
  };
  $("rgd").onchange = function (e) {
    var t = e.target;
    if (t.dataset && t.dataset.rf) regEdit(t.dataset.rid, t.dataset.rf, t.value);
    else if (t.dataset && t.dataset.rpay) {
      regPay(t.dataset.rpay, t.value);
      setTimeout(regDraw, 0);
    } else if (t.id === "rgdt") regDraw();
  };
}

export function init3() {
  $("rgb").onclick = regToggle;
  $("rgnav").onclick = regToggle;
  $("prnav").onclick = prToggle;
  $("prd").addEventListener("click", prClick);
  $("prd").addEventListener("change", prChange);
  $("rgb3").onclick = regToggle;
  setInterval(function () {
    if (document.body.classList.contains("authed") && AG.REGREADY)
      try {
        regScan();
      } catch (e) {}
  }, 10000);
  $("vpill").onclick = function () {
    regOpen();
  };
  document.addEventListener(
    "click",
    function () {
      try {
        var C = window.AudioContext || window.webkitAudioContext;
        if (C && !AG.VAC) AG.VAC = new C();
        if (AG.VAC && AG.VAC.state === "suspended") AG.VAC.resume();
      } catch (e) {}
    },
    { once: true }
  );
  $("vmod").onclick = function (e) {
    var b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.vmv) {
      regVoided(b.dataset.vmv);
      return;
    }
    if (b.dataset.vx === "snooze") {
      AG.VA.snooze = Date.now() + 60000;
      if (VFAKE) AG.VA.snooze = vNow().getTime() + 60000;
      vClose();
    } else if (b.dataset.vx === "open") {
      vClose();
      AG.VA.snooze = vNow().getTime() + 60000;
      regOpen();
    }
  };
  setInterval(function () {
    if (document.body.classList.contains("authed"))
      try {
        vTick();
      } catch (e) {}
  }, 5000);
  setInterval(function () {
    if (!$("vmod").hidden) {
      var d = $("vcd");
      if (d) d.textContent = vCdTxt();
    }
  }, 1000);
  setInterval(function () {
    if (document.body.classList.contains("authed") && !document.hidden) regLoad();
  }, 90000);
  AG._ln1 = AG.loadNotes;
  AG.loadNotes = function () {
    var r = AG._ln1.apply(this, arguments);
    try {
      regLoad();
    } catch (e) {}
    return r;
  };
  AG.gdLead = null;
  $("gdx").onclick = function () {
    $("gdlg").close();
  };
  $("gdf").onclick = function () {
    var raw = ($("gdt").value || "").trim();
    if (raw.length < 15) {
      toast("Paste the Sabre / Amadeus text first.");
      return;
    }
    if (!AG.sb) return;
    try {
      localStorage.setItem("ag_gl", $("gdl").value);
    } catch (e) {}
    $("gdf").disabled = true;
    $("gds").textContent = "Formatting\u2026";
    toolCall({ action: "gds", text: raw, lang: $("gdl").value }).then(
      function (r) {
        $("gdf").disabled = false;
        var d = r && r.data;
        if (r.error || !d || !d.ok) {
          $("gds").textContent = "";
          toast("Could not format: " + toolErr(r, "check that crm-tools is deployed"));
          return;
        }
        $("gds").textContent = "Check it, then copy.";
        $("gdr").value = d.message;
        $("gdo").hidden = false;
        var l = AG.leads.filter(function (x) {
          return x.id === AG.gdLead;
        })[0];
        $("gdu").disabled = !(l && waWin(l).open);
      },
      function (e) {
        $("gdf").disabled = false;
        $("gds").textContent = "";
        toast("Could not format: " + ((e && e.message) || "network error"));
      }
    );
  };
  $("gdc").onclick = function () {
    var v = $("gdr").value.trim();
    if (!v) return;
    copyTx(v);
    gdMark();
  };
  $("gdw").onclick = function () {
    var v = $("gdr").value.trim();
    if (!v) return;
    waOpen(AG.gdLead, v);
    gdMark();
  };
  $("gdu").onclick = function () {
    var v = $("gdr").value.trim();
    if (!v) return;
    var id = AG.gdLead;
    $("gdlg").close();
    AG.spMode = "wa";
    spR();
    var i = $("ni_" + id);
    if (i) {
      i.value = v;
      try {
        spGrow(i);
      } catch (e) {}
      i.focus();
    }
    gdMark();
  };
  document.addEventListener("click", function (e) {
    var sx = e.target.closest && e.target.closest(".asbox>span");
    if (sx) {
      sx.parentNode.classList.toggle("x");
      return;
    }
    var a = e.target.closest && e.target.closest("[data-pd],[data-gq],[data-pdx],[data-pdc],[data-pdt]");
    if (!a || a.closest("#pdlg")) return;
    if (a.dataset.pdt) {
      AG.pdExp = !AG.pdExp;
      try {
        localStorage.setItem("ag_pdx", AG.pdExp ? "1" : "0");
      } catch (e) {}
      tmpRefresh();
      return;
    }
    if (a.dataset.pdc) {
      var d = AG.docs.filter(function (x) {
        return x.id === a.dataset.pdc;
      })[0];
      if (d) copyTx(pdGds(d));
      return;
    }
    if (a.dataset.pdx) {
      pdOpen(a.dataset.pdx);
      pdExtract("");
      return;
    }
    if (a.dataset.pd) {
      pdOpen(a.dataset.pd);
      return;
    }
    if (a.dataset.gq) {
      gdOpen(a.dataset.gq);
    }
  });
}
