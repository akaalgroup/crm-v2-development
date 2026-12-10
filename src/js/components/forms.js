// components/forms.js  (generated from the original single-file CRM; see REFACTOR-MAP.md)
import { AG } from "../state.js";
import { $ } from "../utils.js";
import { lsg } from "../services/storage.js";

export function toEm(v) {
  v = (v || "").trim();
  return v.indexOf("@") < 0 ? v.toLowerCase() + "@crm.local" : v;
}

export function spGrow(t) {
  if (!t) return;
  if (!t.value) {
    t.style.height = "48px";
    t.style.overflowY = "hidden";
    return;
  }
  t.style.height = "auto";
  var h = t.scrollHeight + 2,
    mx = 184;
  t.style.height = Math.min(Math.max(h, 48), mx) + "px";
  t.style.overflowY = h > mx ? "auto" : "hidden";
}

export function fixPhone(v) {
  v = String(v || "").trim();
  if (!v) return v;
  var d = v.replace(/\D/g, "");
  if (d.length < 6) return v;
  if (v.charAt(0) === "+") return "+" + d;
  if (d.indexOf("00") === 0) return "+" + d.slice(2);
  var el = document.getElementById("fcc"),
    cc = (el && el.value) || lsg("wa_cc") || "39";
  if (d.length >= 11 && d.indexOf(cc) === 0) return "+" + d;
  try {
    localStorage.setItem("wa_cc", cc);
  } catch (e) {}
  return "+" + cc + d.replace(/^0+/, "");
}

export function fmtWrap(m) {
  var ta = $("ni_" + AG.spId);
  if (!ta || ta.disabled) return;
  var s = ta.selectionStart || 0,
    e = ta.selectionEnd || 0,
    v = ta.value,
    sel = v.slice(s, e);
  if (sel) {
    var lead = sel.match(/^\s*/)[0],
      trail = sel.match(/\s*$/)[0],
      core = sel.trim();
    ta.value = v.slice(0, s) + lead + m + core + m + trail + v.slice(e);
    var c = s + lead.length + core.length + 2 * m.length;
    ta.focus();
    try {
      ta.setSelectionRange(c, c);
    } catch (x) {}
  } else {
    ta.value = v.slice(0, s) + m + m + v.slice(s);
    ta.focus();
    try {
      ta.setSelectionRange(s + m.length, s + m.length);
    } catch (x) {}
  }
  spGrow(ta);
}
