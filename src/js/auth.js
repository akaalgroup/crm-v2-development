// auth.js  (generated from the original single-file CRM; see REFACTOR-MAP.md)
import { AG } from "./state.js";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./services/supabase.js";
import { $ } from "./utils.js";
import { toast } from "./components/toast.js";
import { render } from "./leads.js";
import { toEm } from "./components/forms.js";
import { presPing, presSub } from "./employees.js";
import { setView } from "./navigation.js";
import { loadFin, loadLeads, loadProfiles, makeColl, makeNotes, subscribe } from "./services/api.js";
import { binCount, loadNotif } from "./notifications.js";
import { cfgLoad } from "./settings.js";
import { closeSide } from "./components/sidebar.js";
import { loadDocs } from "./documents.js";
import { prInit } from "./payments.js";
import { zdInit, zdReset } from "./zadarma.js";

const IDLE_MS = 600000;

function idleChk() {
  if (!AG.me) return;
  var idle = Date.now() - AG.lastAct;
  if (idle >= IDLE_MS) {
    AG.idleWarn = false;
    bye("You were logged out after 10 minutes of no activity. Please log in again.");
    return;
  }
  if (idle >= IDLE_MS - 60000) {
    if (!AG.idleWarn) {
      AG.idleWarn = true;
      toast("No activity: you will be logged out in 1 minute. Move the mouse or press a key to stay logged in.");
    }
  } else AG.idleWarn = false;
}

function showApp(v) {
  document.body.classList.toggle("authed", v);
}

function reset() {
  try {
    zdReset();
  } catch (e) {}
  if (AG.rt && AG.sb) AG.sb.removeChannel(AG.rt);
  AG.rt = null;
  AG.REG = [];
  AG.REGBY = {};
  AG.REGPAY = {};
  AG.REGREADY = false;
  AG.REGERR = "";
  AG.REGWARN = 0;
  AG.docs = [];
  AG.leads = [];
  AG.notesAll = [];
  AG.fin = {};
  AG.pls = [];
  AG.nots = [];
  AG.nseen = null;
  AG.tcOpen = false;
  $("tcw").hidden = true;
  AG.seenN = null;
  AG.remK = {};
  AG.ntfs = {};
  AG.tcMsgs = [];
  AG.tcLast = 0;
  AG.tcTotal = 0;
  $("np").hidden = true;
  document.title = "AKAAL GROUP";
  AG.names = {};
  AG.coll = null;
  AG.ncoll = null;
  AG.isAdmin = false;
  AG.me = null;
  AG.profile = null;
  AG.myName = "";
  AG.viewId = null;
  closeSide();
  if ($("vd").open) $("vd").close();
  if ($("dlg").open) $("dlg").close();
  setView("board");
  render();
  showApp(false);
}

function bye(msg) {
  var pre = Promise.resolve();
  try {
    if (AG.me) pre = Promise.resolve(AG.sb.rpc("work_offline")).catch(function () {});
  } catch (e) {}
  return pre
    .then(function () {
      return AG.sb.auth.signOut();
    })
    .then(function () {
      reset();
      $("lerr").textContent = msg || "";
    });
}

function start(session) {
  AG.me = session.user.id;
  return AG.sb
    .from("profiles")
    .select("*")
    .eq("id", AG.me)
    .maybeSingle()
    .then(function (r) {
      if (r.error || !r.data) return bye("Your profile was not found. Ask your admin.");
      AG.profile = r.data;
      if (!AG.profile.active) return bye("Your account is waiting for admin approval.");
      try {
        if (window.WACall) WACall.init({ sb: AG.sb });
      } catch (e) {}
      try {
        prInit();
      } catch (e) {}
      try {
        zdInit();
      } catch (e) {}
      AG.isAdmin = AG.profile.role === "admin";
      AG.myName = AG.profile.full_name || AG.profile.email || "";
      $("who").textContent =
        AG.myName + (AG.profile.code ? " (" + AG.profile.code + ")" : "") + " \u00b7 " + (AG.isAdmin ? "Admin" : "Staff");
      $("navteam").hidden = !AG.isAdmin;
      $("navlog").hidden = !AG.isAdmin;
      $("navbin").hidden = !AG.isAdmin;
      AG.coll = makeColl();
      AG.ncoll = makeNotes();
      $("lerr").textContent = "";
      showApp(true);
      return Promise.all([cfgLoad(true), loadProfiles(), loadLeads(), AG.loadNotes(), loadFin(), loadNotif(), loadDocs()]).then(
        function () {
          subscribe();
          binCount();
          AG.lastAct = Date.now();
          AG.idleWarn = false;
          AG.lastPing = 0;
          AG.onlInit = false;
          presSub();
          presPing();
        }
      );
    });
}

export function init() {
  AG.idleWarn = false;
  setInterval(idleChk, 10000);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) idleChk();
  });
}

export function init2() {
  $("lf").onsubmit = function (e) {
    e.preventDefault();
    var b = $("lb");
    b.disabled = true;
    $("lerr").textContent = "";
    AG.sb.auth
      .signInWithPassword({ email: toEm($("le").value), password: $("lp").value })
      .then(function (r) {
        b.disabled = false;
        if (r.error) {
          $("lerr").textContent = "Wrong email or password.";
          return;
        }
        $("lp").value = "";
        return start(r.data.session);
      })
      .catch(function () {
        b.disabled = false;
        $("lerr").textContent = "Could not connect. Check your internet and try again.";
      });
  };
  $("out").onclick = function () {
    bye("");
  };
  if (SUPABASE_URL.indexOf("YOUR-PROJECT") > -1 || SUPABASE_ANON_KEY.indexOf("YOUR-ANON") > -1 || !window.supabase) {
    $("lerr").textContent = window.supabase
      ? "Setup needed: add your Supabase URL and anon key at the top of the script in index.html."
      : "Could not load the login library. Check your internet connection.";
    $("lb").disabled = true;
  } else {
    AG.sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
    AG.sb.auth.onAuthStateChange(function (ev) {
      if (ev === "SIGNED_OUT" && AG.me) reset();
    });
    AG.sb.auth.getSession().then(function (r) {
      if (r.data && r.data.session) start(r.data.session);
      else showApp(false);
    });
  }
  render();
}
