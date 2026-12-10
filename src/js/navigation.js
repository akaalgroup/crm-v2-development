// navigation.js  (generated from the original single-file CRM; see REFACTOR-MAP.md)
import { AG } from "./state.js";
import { $, pend, waOpen } from "./utils.js";
import { chartR, pset } from "./reports.js";
import { addNote, del, delNote, fpv, openForm, openView, render, renderView, setClosed, setPend, setSt } from "./leads.js";
import { tcToggle, teamR } from "./employees.js";
import { vaultLoad } from "./vault.js";
import { saveFin } from "./services/api.js";
import { binR, logR } from "./notifications.js";
import { openSide } from "./components/sidebar.js";

export function setView(v) {
  AG.view = v;
  document.body.dataset.v = v;
  $("v-board").hidden = v !== "board";
  $("v-dash").hidden = v !== "dash";
  $("v-leads").hidden = !(v === "leads" || v === "closed");
  $("v-team").hidden = v !== "team";
  $("v-vault").hidden = v !== "vault";
  $("v-log").hidden = v !== "log";
  $("v-bin").hidden = v !== "bin";
  if (v === "vault") vaultLoad();
  if (v === "team") teamR();
  if (v === "log") logR();
  if (v === "bin") binR();
  if (v === "closed") {
    $("f").value = "__hidden";
    $("lt").textContent = "Closed & Info";
  } else if (v === "leads") {
    if ($("f").value === "__hidden") $("f").value = "";
    $("lt").textContent = "Leads";
  }
  document.querySelectorAll("#nav button,#bnav button,#umenu button[data-view]").forEach(function (b) {
    b.classList.toggle("on", b.dataset.view === v || (b.dataset.view === "chat" && AG.tcOpen));
  });
  syncChips();
  render();
}

export function syncChips() {
  var v = $("f").value;
  document.querySelectorAll("#chips button").forEach(function (b) {
    b.classList.toggle("on", b.dataset.c === v);
  });
}

function navGo(b) {
  if (!b || !b.dataset.view) return;
  if (b.dataset.view === "chat") {
    tcToggle();
    return;
  }
  setView(b.dataset.view);
  window.scrollTo(0, 0);
}

export function tlLabel() {
  $("ftll").textContent = $("fst").value === "PNR created" || $("fst").value === "PNR Hold" ? "Time limit *" : "Time limit";
}

export function viewAct(t) {
  if (t === $("vd") || t.dataset.vc) $("vd").close();
  if (t.dataset.ve) {
    var l = AG.leads.filter(function (x) {
      return x.id === t.dataset.ve;
    })[0];
    $("vd").close();
    if (l) openForm(l);
  }
  if (t.dataset.vx) del(t.dataset.vx);
  if (t.dataset.wa) waOpen(t.dataset.wa);
  if (t.dataset.fsv) saveFin(t.dataset.fsv);
  if (t.dataset.vi) setSt(t.dataset.vi, "Issued");
  if (t.dataset.sn) setSt(t.dataset.sn, "New query");
  if (t.dataset.vn) {
    var ll = AG.leads.filter(function (x) {
      return x.id === t.dataset.vn;
    })[0];
    $("vd").close();
    if (ll) {
      openForm(ll);
      $("fst").value = "PNR created";
      tlLabel();
      setTimeout(function () {
        ($("fpn").value ? $("ftl") : $("fpn")).focus();
      }, 50);
    }
  }
  if (t.dataset.vp) {
    setSt(t.dataset.vp, "Payment received");
    AG.cdId = t.dataset.vp;
    $("cd").showModal();
  }
  if (t.dataset.cl) setClosed(t.dataset.cl, true, true);
  if (t.dataset.ro) setClosed(t.dataset.ro, false);
  if (t.dataset.go) {
    AG.viewId = t.dataset.go;
    renderView();
  }
  if (t.dataset.na) addNote(t.dataset.na);
  if (t.dataset.pr) {
    delete pend[t.dataset.pr];
    render();
  }
  if (t.dataset.nd) delNote(t.dataset.nd, t.dataset.nl);
}

export function init() {
  $("nav").onclick = function (e) {
    navGo(e.target.closest("button"));
  };
  $("bnav").onclick = function (e) {
    navGo(e.target.closest("button"));
  };
  $("msb").onclick = function () {
    var h = document.querySelector("header.top");
    h.classList.toggle("sopen");
    if (h.classList.contains("sopen"))
      setTimeout(function () {
        $("q").focus();
      }, 50);
  };
  $("q").addEventListener("blur", function () {
    setTimeout(function () {
      if (!$("q").value) document.querySelector("header.top").classList.remove("sopen");
    }, 200);
  });
  $("stats").onclick = function (e) {
    var c = e.target.closest("[data-sf]");
    if (!c) return;
    $("f").value = c.dataset.sf;
    $("q").value = "";
    setView("leads");
  };
  $("chips").onclick = function (e) {
    var b = e.target.closest("button");
    if (!b) return;
    $("f").value = b.dataset.c;
    setView("leads");
  };
  $("f").onchange = function () {
    if ($("f").value === "__hidden") {
      setView("closed");
    } else {
      if (AG.view === "closed") AG.view = "leads";
      if (AG.view === "dash" || AG.view === "board") {
        setView("leads");
      } else {
        syncChips();
        render();
      }
    }
  };
  $("q").oninput = function () {
    if (AG.view === "dash" && $("q").value) setView("leads");
    else render();
  };
  $("list").onclick = function (e) {
    var t = e.target;
    if (t.dataset.e) {
      openForm(
        AG.leads.filter(function (l) {
          return l.id === t.dataset.e;
        })[0]
      );
    }
    if (t.dataset.d) del(t.dataset.d);
    if (t.dataset.nt) openView(t.dataset.nt);
    if (t.dataset.wa) waOpen(t.dataset.wa);
    if (t.dataset.na) addNote(t.dataset.na);
    if (t.dataset.nd) delNote(t.dataset.nd, t.dataset.nl);
    if (!t.closest("button,a,input")) {
      var cd = t.closest("[data-card]");
      if (cd) openSide(cd.dataset.card);
    }
  };
  $("list").onkeydown = function (e) {
    var t = e.target;
    if (e.key === "Enter" && t.hasAttribute && t.hasAttribute("data-ni")) addNote(t.id.slice(3));
  };
  $("vd").onkeydown = $("list").onkeydown;
  $("fst").onchange = tlLabel;
  $("fpv").onclick = function (e) {
    if (e.target.dataset.pr) {
      delete pend.form;
      fpv();
    }
  };
  $("ffi").onchange = function () {
    setPend("form", this.files[0]);
    this.value = "";
  };
  $("vd").onchange = function (e) {
    var t = e.target;
    if (t.dataset && t.dataset.pf) {
      setPend(t.dataset.pf, t.files[0]);
      t.value = "";
    }
  };
  document.addEventListener("paste", function (e) {
    var k = $("vd").open ? AG.viewId : $("dlg").open ? "form" : AG.spId && !$("sp").hidden ? AG.spId : null;
    if (!k) return;
    var it = (e.clipboardData && e.clipboardData.items) || [];
    for (var j = 0; j < it.length; j++) {
      if (it[j].type.indexOf("image") === 0) {
        setPend(k, it[j].getAsFile());
        e.preventDefault();
        return;
      }
    }
  });
  $("vd").onclose = function () {
    AG.viewId = null;
  };
  $("pv").onchange = function () {
    pset();
    chartR();
  };
  $("pd").onchange = chartR;
  $("pd").oninput = chartR;
  $("pt").onclick = function () {
    pset();
    chartR();
  };
  pset();
  $("cdo").onclick = function () {
    $("cd").close();
  };
  $("cdc").onclick = function () {
    $("cd").close();
    setClosed(AG.cdId, true, true);
  };
  $("vd").onclick = function (e) {
    viewAct(e.target);
  };
}
