// payments.js  (generated from the original single-file CRM; see REFACTOR-MAP.md)
import { AG } from "./state.js";
import { $, esc } from "./utils.js";
import { toast } from "./components/toast.js";
import { hm } from "./whatsapp.js";
import { openSide } from "./components/sidebar.js";
import { ixLead } from "./ai.js";
import { dayK, vNow } from "./ticketing.js";

const PRURL = {};

const PRBANKS = ["BPER", "UniCredit", "Western Union", "MoneyGram", "Other"];

function prDay() {
  return $("prdt").value || dayK(vNow());
}

function prM(n, c) {
  if (n == null || n === "") return "-";
  var v = Number(n).toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return c === "EUR" || !c ? "€ " + v : v + " " + c;
}

function prSum(rows) {
  var m = {};
  rows.forEach(function (r) {
    if (r.amount == null) return;
    var c = r.currency || "EUR";
    m[c] = (m[c] || 0) + Number(r.amount);
  });
  var ks = Object.keys(m).sort(function (a, b) {
    return a === "EUR" ? -1 : b === "EUR" ? 1 : a < b ? -1 : 1;
  });
  return ks.length
    ? ks
        .map(function (c) {
          return prM(m[c], c);
        })
        .join(" + ")
    : "€ 0,00";
}

export function prInit() {
  if (!AG.sb || AG.prCh) return;
  try {
    AG.prCh = AG.sb
      .channel("pr-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "payment_receipts" }, function () {
        prBadge();
        if (!$("prd").hidden) prLoad();
      })
      .subscribe();
  } catch (e) {}
  prBadge();
}

function prRow(id) {
  return (
    AG.PR.filter(function (x) {
      return x.id === id;
    })[0] ||
    AG.PRV.filter(function (x) {
      return x.id === id;
    })[0]
  );
}

function prPend(r) {
  return !!r.needs_review && !r.verified;
}

function prBadge() {
  prRev();
  AG.sb
    .from("payment_receipts")
    .select("id", { count: "exact", head: true })
    .eq("received_day", dayK(vNow()))
    .then(function (r) {
      var e = $("prn2");
      if (e && !r.error) e.textContent = r.count || 0;
    });
}

function prRev() {
  AG.sb
    .from("payment_receipts")
    .select("*")
    .eq("needs_review", true)
    .eq("verified", false)
    .order("received_at", { ascending: true })
    .then(function (r) {
      if (r.error) return;
      AG.PRV = r.data || [];
      var e = $("prn3");
      if (e) {
        e.hidden = !AG.PRV.length;
        e.textContent = "\u26A0 " + AG.PRV.length;
      }
      if (!$("prd").hidden) prDraw();
    });
}

function prOpen() {
  if (!$("prdt").value) $("prdt").value = dayK(vNow());
  try {
    $("alg").hidden = true;
    $("rgd").hidden = true;
  } catch (e) {}
  $("prd").hidden = false;
  prLoad();
  prCfgLoad();
}

export function prToggle() {
  if ($("prd").hidden) prOpen();
  else $("prd").hidden = true;
}

function prLoad() {
  AG.sb
    .from("payment_receipts")
    .select("*")
    .eq(AG.PRBASE, prDay())
    .order("received_at", { ascending: true })
    .then(function (r) {
      if (r.error) {
        AG.PR = [];
        prDraw();
        $("prlist").innerHTML =
          '<div class="prem">Could not load receipts: ' +
          esc(r.error.message) +
          "<br>Run receipts-setup.sql (again) in Supabase SQL Editor. It adds the missing table and access rights.</div>";
        return;
      }
      AG.PR = r.data || [];
      prRev();
      if (AG.PRSEL && !prRow(AG.PRSEL)) AG.PRSEL = null;
      prDraw();
    });
}

function prCfgLoad() {
  AG.sb.rpc("pr_settings_get").then(function (r) {
    AG.PRCFG = r.error ? null : r.data || {};
    prWarn();
  });
}

function prWarn() {
  var c = AG.PRCFG || {},
    ok = (c.pr_bper_iban || c.pr_bper_name) && (c.pr_uni_iban || c.pr_uni_name);
  var w = $("prwarn");
  w.hidden = !!ok || AG.PRCFG === null;
  w.innerHTML =
    'Bank details are not set yet, so receipts land in "Other". ' +
    (AG.isAdmin
      ? "Press <b>Bank settings</b> and enter the end of each IBAN or the account holder name."
      : "Ask an admin to enter them (Receipts → Bank settings).");
  $("prset").hidden = !AG.isAdmin;
}

function prDraw() {
  var cards = "";
  PRBANKS.forEach(function (b) {
    var rows = AG.PR.filter(function (r) {
        return r.bank === b;
      }),
      ok = rows.filter(function (r) {
        return !prPend(r);
      }),
      pn = rows.length - ok.length;
    cards +=
      '<button type="button" class="prc' +
      (AG.PRB === b ? " on" : "") +
      (b === "Other" ? " oth" : "") +
      '" data-pr="bank" data-b="' +
      b +
      '"><small>' +
      (b === "Other" ? "Other / unclear" : b) +
      "</small><b>" +
      rows.length +
      "</b><span>" +
      esc(prSum(ok)) +
      "</span>" +
      (pn ? '<em class="prwn">+ ' + pn + " to check (not counted)</em>" : "") +
      "</button>";
  });
  cards +=
    '<button type="button" class="prc prrvc' +
    (AG.PRV.length ? " hot" : "") +
    (AG.PRB === "REVIEW" ? " on" : "") +
    '" data-pr="bank" data-b="REVIEW"><small>&#9888; Needs check</small><b>' +
    AG.PRV.length +
    "</b><span>all days, waiting for you</span></button>";
  $("prcards").innerHTML = cards;
  var rv = AG.PRB === "REVIEW",
    rows = rv
      ? AG.PRV
      : AG.PR.filter(function (r) {
          return r.bank === AG.PRB;
        }),
    h = "";
  if (!rows.length)
    h =
      '<div class="prem">' +
      (rv
        ? "Nothing to check. All receipts are verified."
        : "No " + esc(AG.PRB === "Other" ? "other" : AG.PRB) + " receipts on " + esc(prDay()) + ".") +
      "</div>";
  else {
    h =
      '<table class="prt"><thead><tr>' +
      (rv ? "<th>Day</th><th>Bank</th>" : "") +
      "<th>Time</th><th>Client phone</th><th>Client</th><th>Amount paid</th>" +
      (rv ? "" : "<th>Receipt date</th>") +
      "<th></th></tr></thead><tbody>";
    rows.forEach(function (r) {
      var pn = prPend(r);
      h +=
        '<tr class="' +
        (r.id === AG.PRSEL ? "sel " : "") +
        (pn ? "rv" : "") +
        '">' +
        (rv ? "<td>" + esc(r.received_day || "") + "</td><td>" + esc(r.bank) + "</td>" : "") +
        "<td>" +
        esc(hm(Date.parse(r.received_at))) +
        '</td><td><button type="button" class="prph" data-pr="sel" data-id="' +
        esc(r.id) +
        '" title="Show this receipt">+' +
        esc(String(r.client_phone || "").replace(/^\+/, "")) +
        "</button></td><td>" +
        esc(r.client_name || "") +
        "</td><td><b>" +
        esc(prM(r.amount, r.currency)) +
        "</b>" +
        (pn
          ? ' <em class="prwn" title="' + esc(r.review_reason || "") + '">&#9888; check it yourself</em>'
          : r.verified
            ? ' <em class="prok" title="Verified by ' + esc(r.verified_by || "") + '">&#10003;</em>'
            : "") +
        (r.amount == null && !pn ? ' <em class="prwn">amount not readable</em>' : "") +
        (r.possible_dup ? ' <em class="prwn" title="Same reference and amount already saved">possible duplicate</em>' : "") +
        "</td>" +
        (rv ? "" : "<td>" + esc(r.receipt_date || "") + "</td>") +
        '<td><button type="button" class="btn s" data-pr="chat" data-id="' +
        esc(r.id) +
        '">💬 Chat</button></td></tr>';
    });
    h += "</tbody></table>";
  }
  $("prlist").innerHTML = h;
  prPrev();
}

function prPrev() {
  var r = prRow(AG.PRSEL),
    b = $("prprev");
  if (!r) {
    b.innerHTML = '<div class="prem">Click a client phone number to see the receipt here.</div>';
    return;
  }
  var h =
    '<div class="prpt"><b>' +
    esc(r.client_name || "+" + r.client_phone) +
    "</b><small>" +
    esc(prM(r.amount, r.currency)) +
    " · " +
    esc(r.receipt_date || "") +
    '</small></div><div class="prfile" id="prfile"><div class="prem">Loading…</div></div>' +
    prRvBox(r) +
    '<div class="prrow"><button type="button" class="btn s" data-pr="full" data-id="' +
    esc(r.id) +
    '">⤢ Open full screen</button><button type="button" class="btn s" data-pr="dl" data-id="' +
    esc(r.id) +
    '">⬇ Download</button></div>' +
    '<div class="prfix"><label>Bank <select data-prf="bank" data-id="' +
    esc(r.id) +
    '">' +
    PRBANKS.map(function (x) {
      return "<option" + (x === r.bank ? " selected" : "") + ">" + x + "</option>";
    }).join("") +
    "</select></label>" +
    '<label>Amount <input type="number" step="0.01" min="0" data-prf="amount" data-id="' +
    esc(r.id) +
    '" value="' +
    (r.amount == null ? "" : esc(r.amount)) +
    '"></label><label>Currency <input data-prf="currency" data-id="' +
    esc(r.id) +
    '" maxlength="3" value="' +
    esc(r.currency || "EUR") +
    '" style="width:56px;text-transform:uppercase"></label></div>' +
    '<div class="prmeta">' +
    [
      r.provider ? "Via: " + r.provider : "",
      r.beneficiary_name ? "To: " + r.beneficiary_name : "",
      r.beneficiary_iban ? "IBAN …" + String(r.beneficiary_iban).slice(-6) : "",
      r.payer_name ? "From: " + r.payer_name : "",
      r.reference ? "Ref: " + r.reference : ""
    ]
      .filter(Boolean)
      .map(esc)
      .join(" · ") +
    (AG.isAdmin ? ' <button type="button" class="btn s" data-pr="del" data-id="' + esc(r.id) + '">Delete</button>' : "") +
    "</div>";
  b.innerHTML = h;
  prFile(r);
}

function prRvBox(r) {
  if (prPend(r))
    return (
      '<div class="prrv"><b>&#9888; Please check this receipt yourself</b><div>' +
      esc(r.review_reason || "The AI is not sure.") +
      '</div><small>Look at the file above. Fix the amount / bank / currency below if they are wrong, then press the green button. Until then it is NOT counted in the totals.</small><div class="prrow"><button type="button" class="btn g" data-pr="verify" data-id="' +
      esc(r.id) +
      '">&#10003; I checked it. Amount is correct</button></div></div>'
    );
  if (r.verified)
    return (
      '<div class="prrv ok"><span>&#10003; Verified by <b>' +
      esc(r.verified_by || "staff") +
      "</b>" +
      (r.verified_at ? " · " + esc(hm(Date.parse(r.verified_at))) + " " + esc(dayK(new Date(r.verified_at))) : "") +
      '</span> <button type="button" class="btn s" data-pr="flag" data-id="' +
      esc(r.id) +
      '">Check again</button></div>'
    );
  return (
    '<div class="prrv ok"><span>Read by AI (confidence: ' +
    esc(r.confidence || "-") +
    ')</span> <button type="button" class="btn s" data-pr="flag" data-id="' +
    esc(r.id) +
    '" title="If the amount looks wrong, send it to the Needs check list">&#9888; Not sure? Send to check</button></div>'
  );
}

function prSigned(path, cb, dl) {
  AG.sb.storage
    .from("screenshots")
    .createSignedUrl(path, 3600, dl ? { download: dl } : undefined)
    .then(
      function (x) {
        cb((x && x.data && x.data.signedUrl) || "");
      },
      function () {
        cb("");
      }
    );
}

function prFile(r) {
  var box = $("prfile");
  if (!r.file_path) {
    box.innerHTML = '<div class="prem">File not saved.</div>';
    return;
  }
  prSigned(r.file_path, function (u) {
    if (!$("prfile") || AG.PRSEL !== r.id) return;
    PRURL[r.id] = u;
    if (!u) {
      box.innerHTML = '<div class="prem">Could not open the file.</div>';
      return;
    }
    box.innerHTML = /pdf/i.test(r.mime_type || r.file_path)
      ? '<iframe src="' + esc(u) + '" title="Receipt" loading="lazy"></iframe>'
      : '<img src="' + esc(u) + '" alt="Receipt">';
  });
}

function prLeadOf(r) {
  if (r.lead_id && ixLead(r.lead_id)) return r.lead_id;
  var d = String(r.client_phone || "")
    .replace(/\D/g, "")
    .slice(-10);
  if (d.length < 6) return null;
  for (var i = 0; i < AG.leads.length; i++) {
    if (
      String(AG.leads[i].phone || "")
        .replace(/\D/g, "")
        .slice(-10) === d
    )
      return AG.leads[i].id;
  }
  return null;
}

function prUpd(id, patch) {
  AG.sb
    .from("payment_receipts")
    .update(patch)
    .eq("id", id)
    .then(function (x) {
      if (x.error) toast("Could not save: " + x.error.message);
      else {
        toast("Saved");
        prLoad();
      }
    });
}

export function prClick(e) {
  var b = e.target.closest && e.target.closest("[data-pr]");
  if (!b) return;
  var k = b.dataset.pr,
    id = b.dataset.id,
    r = prRow(id);
  if (k === "bank") {
    AG.PRB = b.dataset.b;
    prDraw();
  } else if (k === "sel") {
    AG.PRSEL = id;
    prDraw();
  } else if (k === "verify" && r) {
    if (r.amount == null || Number(r.amount) <= 0) {
      toast("Type the correct amount first, then press the green button.");
      return;
    }
    prUpd(id, { verified: true, needs_review: true, verified_by: AG.myName || "staff", verified_at: new Date().toISOString() });
  } else if (k === "flag" && r)
    prUpd(id, {
      needs_review: true,
      verified: false,
      verified_by: null,
      verified_at: null,
      review_reason: "sent to check by " + (AG.myName || "staff")
    });
  else if (k === "chat" && r) {
    var l = prLeadOf(r);
    if (!l) {
      toast("No client with this phone number in the CRM.");
      return;
    }
    $("prd").hidden = true;
    openSide(l);
  } else if (k === "full" && PRURL[id]) window.open(PRURL[id], "_blank", "noopener");
  else if (k === "dl" && r)
    prSigned(
      r.file_path,
      function (u) {
        if (u) window.location.href = u;
        else toast("Could not download");
      },
      r.file_name || "receipt"
    );
  else if (k === "del" && r && AG.isAdmin && window.confirm("Delete this receipt record? (the file itself stays in Storage)"))
    AG.sb
      .from("payment_receipts")
      .delete()
      .eq("id", id)
      .then(function (x) {
        if (x.error) toast("Could not delete: " + x.error.message);
        else {
          AG.PRSEL = null;
          prLoad();
        }
      });
  else if (k === "today") {
    $("prdt").value = dayK(vNow());
    prLoad();
  } else if (k === "prev" || k === "next") {
    var d = new Date($("prdt").value + "T12:00:00");
    d.setDate(d.getDate() + (k === "next" ? 1 : -1));
    $("prdt").value = d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
    prLoad();
  } else if (k === "close") $("prd").hidden = true;
  else if (k === "set") {
    var c = AG.PRCFG || {},
      p = $("prsp");
    p.hidden = !p.hidden;
    ["pr_bper_iban", "pr_bper_name", "pr_uni_iban", "pr_uni_name"].forEach(function (x) {
      $(x).value = c[x] || "";
    });
  } else if (k === "saveset") {
    var o = {};
    ["pr_bper_iban", "pr_bper_name", "pr_uni_iban", "pr_uni_name"].forEach(function (x) {
      o[x] = $(x).value;
    });
    AG.sb.rpc("pr_settings_set", { p: o }).then(function (x) {
      if (x.error) {
        toast("Could not save: " + x.error.message);
        return;
      }
      AG.PRCFG = o;
      prWarn();
      return AG.sb.rpc("pr_reclassify").then(function (y) {
        toast(y.error ? "Saved. Re-check failed: " + y.error.message : "Saved. " + (y.data || 0) + " receipt(s) re-sorted.");
        prLoad();
      });
    });
  }
}

export function prChange(e) {
  var t = e.target;
  if (t.id === "prdt" || t.id === "prbase") {
    if (t.id === "prbase") AG.PRBASE = t.value;
    prLoad();
    return;
  }
  var f = t.dataset && t.dataset.prf;
  if (!f) return;
  var id = t.dataset.id;
  if (f === "bank") prUpd(id, { bank: t.value, bank_manual: true });
  else if (f === "amount") {
    var v = parseFloat(t.value);
    prUpd(id, { amount: isNaN(v) || v < 0 ? null : Math.round(v * 100) / 100 });
  } else if (f === "currency")
    prUpd(id, {
      currency:
        String(t.value || "EUR")
          .toUpperCase()
          .replace(/[^A-Z]/g, "")
          .slice(0, 3) || "EUR"
    });
}

export function init() {
  AG.PR = [];
  AG.PRV = [];
  AG.PRB = "BPER";
  AG.PRSEL = null;
  AG.PRBASE = "received_day";
  AG.PRCFG = null;
  AG.prCh = null;
}
