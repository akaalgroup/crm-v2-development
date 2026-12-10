// components/header.js  (generated from the original single-file CRM; see REFACTOR-MAP.md)
import { AG } from "../state.js";
import { $ } from "../utils.js";

export function clkR() {
  var e = $("clk");
  if (!e) return;
  var d = new Date();
  var one = function (z, lab) {
    var t = "--:--",
      h = -1,
      full = "";
    try {
      t = d.toLocaleTimeString("en-GB", { timeZone: z, hour: "2-digit", minute: "2-digit" });
      h = +t.slice(0, 2);
      full = d.toLocaleDateString("en-GB", { timeZone: z, weekday: "long", day: "numeric", month: "short" });
    } catch (x) {}
    var on = h >= 9 && h < 19;
    return (
      '<div class="ck" title="' +
      lab +
      " \u00b7 " +
      full +
      " \u00b7 " +
      t +
      (on ? " (office hours)" : " (outside office hours)") +
      '"><span>' +
      lab +
      "</span><b>" +
      t +
      "</b></div>"
    );
  };
  e.innerHTML = one("Europe/Rome", "Italy") + one("Asia/Kolkata", "Punjab");
}

export function titleR() {
  var u =
    AG.nots.filter(function (x) {
      return !x.is_read;
    }).length + AG.tcTotal;
  document.title = (u ? "(" + u + ") " : "") + "AKAAL GROUP";
}
