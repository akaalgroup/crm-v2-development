// services/storage.js  (generated from the original single-file CRM; see REFACTOR-MAP.md)
import { AG } from "../state.js";
import { LK } from "../utils.js";
import { imgc, render, shrink } from "../leads.js";

function lsLoad() {
  try {
    AG.leads = JSON.parse(localStorage.getItem(LK) || "[]");
  } catch (e) {
    AG.leads = [];
  }
}

export function lsSave() {
  try {
    localStorage.setItem(LK, JSON.stringify(AG.leads));
  } catch (e) {}
}

export function lsg(k) {
  try {
    return localStorage.getItem(k) || "";
  } catch (e) {
    return "";
  }
}

export function d2b(d) {
  var a = d.split(","),
    b = atob(a[1]),
    u = new Uint8Array(b.length);
  for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
  return new Blob([u], { type: "image/jpeg" });
}

export function upImg(p, lid) {
  return shrink(p.file).then(function (d) {
    if (!AG.sb || !AG.coll) return { img: d };
    var path = lid + "/" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + ".jpg";
    return AG.sb.storage
      .from("screenshots")
      .upload(path, d2b(d), { contentType: "image/jpeg" })
      .then(function (r) {
        if (r.error) throw r.error;
        imgc[path] = d;
        return { img: "sb:" + path };
      });
  });
}

export function signImgs() {
  if (!AG.sb || !AG.coll) return Promise.resolve();
  var need = [];
  AG.notesAll.forEach(function (n) {
    if (n.img && String(n.img).indexOf("sb:") === 0) {
      var q = n.img.slice(3);
      if (!imgc[q] && need.indexOf(q) < 0) need.push(q);
    }
  });
  if (!need.length) return Promise.resolve();
  return AG.sb.storage
    .from("screenshots")
    .createSignedUrls(need, 21600)
    .then(function (r) {
      if (r.data)
        r.data.forEach(function (x) {
          if (x.signedUrl) imgc[x.path] = x.signedUrl;
        });
      render();
    })
    .catch(function () {});
}
