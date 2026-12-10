// utils.js  (generated from the original single-file CRM; see REFACTOR-MAP.md)
import { AG } from "./state.js";
import { ask } from "./components/modal.js";
import { lsg } from "./services/storage.js";
import { imgc } from "./leads.js";

export function $(i) {
  return document.getElementById(i);
}

export const LK = "leads_v1";

const usr = null;

export const open = {};

export const pend = {};

export const STS = [
  "New query",
  "Ready to Issue",
  "PNR created",
  "Payment to confirm",
  "Waiting client",
  "Issued",
  "Payment received",
  "VOID / issue",
  "Info",
  "Missed Call",
  "Quote Sent",
  "PNR Hold",
  "Ticket Issued",
  "Date Change",
  "Cancellation",
  "Refund",
  "Cancelled",
  "Follow-up",
  "Document Received"
];

export function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}

export function today() {
  var d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

export function ns(x) {
  return STS.indexOf(x) > -1 ? x : "New query";
}

export function sc(x) {
  return String(x).replace(/[^A-Za-z0-9]+/g, "-");
}

export function isrc(n) {
  var m = String(n.img);
  if (m.indexOf("data:") === 0) return m;
  if (m.indexOf("sb:") === 0) return imgc[m.slice(3)] || "";
  return "/_blob/" + m;
}

export const RC = [
  [80, "#2f9e5b", "Good"],
  [60, "#f08c00", "Fair"],
  [40, "#e6c200", "Average"],
  [20, "#3b82f6", "Low"],
  [0, "#d64545", "Poor"]
];

export const SC = {
  "Document Received": "#6366f1",
  "Follow-up": "#d946ef",
  "Payment to confirm": "#0891b2",
  "Ready to Issue": "#f97316",
  "Total profit": "#047857",
  "Missed Call": "#f43f5e",
  "Quote Sent": "#0ea5e9",
  "PNR Hold": "#f59e0b",
  "Ticket Issued": "#10b981",
  "Date Change": "#a855f7",
  Cancellation: "#ef4444",
  Refund: "#0e9aa7",
  Cancelled: "#94a3b8",
  Total: "#667085",
  "New query": "#2563eb",
  "PNR created": "#0e9f6e",
  "Waiting client": "#d97706",
  Issued: "#16a34a",
  "Payment received": "#0f766e",
  "VOID / issue": "#dc2626",
  "Closed / Info": "#667085",
  "Follow-up due": "#ea580c",
  "Time limit (24h)": "#ea580c"
};

function openUrl(u) {
  var a = document.createElement("a");
  a.href = u;
  a.target = "_blank";
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function waOpen(id, txt) {
  var l = AG.leads.filter(function (x) {
    return x.id === id;
  })[0];
  if (!l) return;
  var raw = String(l.phone || "").trim(),
    pl = raw.charAt(0) === "+" || raw.indexOf("00") === 0,
    cc = lsg("wa_cc");
  var go = function (c) {
    var d = raw.replace(/\D/g, "");
    if (d.indexOf("00") === 0) d = d.slice(2);
    var n = pl ? d : c + d.replace(/^0+/, "");
    var t =
      txt ||
      "Hello " +
        (l.name || "") +
        "," +
        (l.pnr ? " your PNR is " + l.pnr + (l.tlimit ? " (valid till " + l.tlimit.replace("T", " ") + ")" : "") + "." : "");
    openUrl("https://wa.me/" + n + "?text=" + encodeURIComponent(t));
  };
  if (pl || cc) go(cc);
  else
    ask("Country code for numbers without + (39 for Italy, 91 for India):", { input: 1, ok: "Save and open", ph: "39" }, function (v) {
      v = (v || "").replace(/\D/g, "");
      if (!v) return;
      try {
        localStorage.setItem("wa_cc", v);
      } catch (e) {}
      go(v);
    });
}

export function staffList() {
  var o = {};
  AG.leads.forEach(function (l) {
    if (l.takenBy) o[l.takenBy] = 1;
  });
  return Object.keys(o).sort();
}

export function init() {
  AG.leads = [];
  AG.coll = null;
  AG.editId = null;
  AG.me = null;
  AG.names = {};
  AG.ncoll = null;
  AG.notesAll = [];
  AG.viewId = null;
  AG.isAdmin = false;
  AG.cdId = null;
  AG.cmap = {};
}

export function init2() {
  AG.askCb = null;
  AG.tt = null;
}
