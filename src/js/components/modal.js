// components/modal.js  (generated from the original single-file CRM; see REFACTOR-MAP.md)
import { AG } from "../state.js";
import { $ } from "../utils.js";
import { spR } from "../whatsapp.js";

export function ask(msg, o, cb) {
  $("adm").textContent = msg;
  var i = $("adi");
  i.hidden = !o.input;
  i.value = "";
  i.placeholder = o.ph || "";
  $("ado").textContent = o.ok || "OK";
  AG.askCb = cb;
  $("ad").showModal();
  if (o.input) i.focus();
}

function disH(h) {
  h = String(h)
    .replace(/<[^>]*>/g, "|")
    .replace(/\d+/g, "");
  var x = 0,
    i;
  for (i = 0; i < h.length; i++) x = (x * 31 + h.charCodeAt(i)) | 0;
  return String(x);
}

export function dsx(l, k, h) {
  if (!h || h.indexOf("VOID PENDING") > -1) return h;
  var key = l.id + "|" + k,
    sg = disH(h);
  if (AG.DIS[key] === sg) return "";
  return (
    '<div class="dsw">' +
    h +
    '<button type="button" class="bx" data-dis="' +
    k +
    '" data-dsig="' +
    sg +
    '" title="Hide this box. It comes back if something new happens.">\u2715</button></div>'
  );
}

export function dismissBox(t) {
  var key = AG.spId + "|" + t.dataset.dis;
  AG.DIS[key] = t.dataset.dsig;
  var ks = Object.keys(AG.DIS);
  if (ks.length > 400)
    ks.slice(0, ks.length - 300).forEach(function (x) {
      delete AG.DIS[x];
    });
  try {
    localStorage.setItem("ag_dis", JSON.stringify(AG.DIS));
  } catch (e) {}
  AG.spCnt = -1;
  spR();
}
