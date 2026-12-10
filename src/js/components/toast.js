// components/toast.js  (generated from the original single-file CRM; see REFACTOR-MAP.md)
import { AG } from "../state.js";
import { $ } from "../utils.js";

export function toast(m) {
  var e = $("toast");
  e.textContent = m;
  e.hidden = false;
  clearTimeout(AG.tt);
  AG.tt = setTimeout(function () {
    e.hidden = true;
  }, 4500);
}
