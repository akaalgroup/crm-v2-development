// notifications.js  (generated from the original single-file CRM; see REFACTOR-MAP.md)
import { AG } from "./state.js";
import { $, esc, today } from "./utils.js";
import { ckey, cstat, done, hidden, ntime, render } from "./leads.js";
import { toast } from "./components/toast.js";
import { ask } from "./components/modal.js";
import { lsg } from "./services/storage.js";
import { titleR } from "./components/header.js";
import { tcToggle } from "./employees.js";
import { setView } from "./navigation.js";
import { loadFin, loadLeads } from "./services/api.js";
import { boardR, isRed, lastMsg, moveTo, seenMap, sigOf } from "./dashboard.js";
import { openSide } from "./components/sidebar.js";
import { nfuOf } from "./ticketing.js";
import { SVKS, demandOf, svcAt } from "./ai.js";

function beep() {
  if (!AG.sndOn) return;
  try {
    var c = new (window.AudioContext || window.webkitAudioContext)(),
      o = c.createOscillator(),
      g = c.createGain();
    o.frequency.value = 880;
    g.gain.value = 0.04;
    o.connect(g);
    g.connect(c.destination);
    o.start();
    setTimeout(function () {
      o.stop();
      c.close();
    }, 150);
  } catch (e) {}
}

export function pushNtf(key, title, text, go, add) {
  var n = AG.ntfs[key];
  if (n) {
    n.c += add || 1;
    n.text = text;
    n.title = title;
    n.go = go;
  } else n = AG.ntfs[key] = { c: add || 1, title: title, text: text, go: go };
  clearTimeout(n.t);
  n.t = setTimeout(function () {
    rmNtf(key);
  }, 14000);
  ntfR();
  beep();
  try {
    if (document.hidden && window.Notification && Notification.permission === "granted") new Notification(title, { body: text });
  } catch (e) {}
}

function rmNtf(k) {
  if (AG.ntfs[k]) {
    clearTimeout(AG.ntfs[k].t);
    delete AG.ntfs[k];
    ntfR();
  }
}

function ntfR() {
  var ks = Object.keys(AG.ntfs).slice(-5);
  $("ntf").innerHTML = ks
    .map(function (k) {
      var n = AG.ntfs[k];
      return (
        '<div class="nc' +
        (n.big ? " big" : "") +
        '" data-nk="' +
        esc(k) +
        '"><div class="nct"><b>' +
        esc(n.title) +
        "</b>" +
        (n.c > 1 ? "<em>" + n.c + " new</em>" : "") +
        '<button data-nx="' +
        esc(k) +
        '" title="Close">×</button></div><div class="ncx">' +
        esc(n.text) +
        "</div></div>"
      );
    })
    .join("");
}

export function waAlerts(rows) {
  if (!AG.seenN) {
    AG.seenN = {};
    rows.forEach(function (n) {
      AG.seenN[n.id] = 1;
    });
    return;
  }
  rows.forEach(function (n) {
    if (AG.seenN[n.id]) return;
    AG.seenN[n.id] = 1;
    if (String(n.text || "").indexOf("WhatsApp ↙") !== 0) return;
    var l = AG.leads.filter(function (x) {
      return x.id === n.leadId;
    })[0];
    if (!l) return;
    if (!document.hidden && AG.spId && !$("sp").hidden && cstat(l).ids.indexOf(AG.spId) > -1) return;
    pushNtf("wa:" + ckey(l), l.name || l.phone || "Client", String(n.text).replace(/^WhatsApp ↙\s*/, ""), function () {
      openSide(l.id);
    });
  });
}

function sndR() {
  $("msnd").textContent = "Sound alerts: " + (AG.sndOn ? "on" : "off");
}

export function unreadN(l) {
  var ids = cstat(l).ids,
    sn = seenMap()[ckey(l)];
  if (sn === undefined) {
    sn = +lsg("ag_init");
    if (!sn) {
      sn = Date.now();
      try {
        localStorage.setItem("ag_init", String(sn));
      } catch (e) {}
    }
  }
  var c = 0;
  AG.notesAll.forEach(function (n) {
    if (ids.indexOf(n.leadId) > -1 && String(n.text || "").indexOf("WhatsApp ↙") === 0 && (n.at || 0) > sn) c++;
  });
  return c;
}

export function waitingReply(l) {
  var m = lastMsg(l);
  return !!(m && String(m.text || "").indexOf("WhatsApp ↙") === 0 && Date.now() - (m.at || 0) > 20 * 60000 && !done(l) && !hidden(l));
}

export function attnR(rows) {
  var el = $("attn");
  if (!el) return;
  var t = today(),
    soon = Date.now() + 864e5,
    tl = 0,
    fu = 0,
    un = 0;
  rows.forEach(function (l) {
    if (l.tlimit && !done(l) && new Date(l.tlimit) <= soon) tl++;
    if (l.fdate && l.fdate <= t && !done(l)) fu++;
    if (waitingReply(l)) un++;
  });
  var fw = 0,
    rd = 0,
    ht = 0,
    dcN = 0,
    cxN = 0,
    rfN = 0,
    svN = { sv: 0, vi: 0, tp: 0 };
  rows.forEach(function (l) {
    SVKS.forEach(function (k) {
      if (svcAt(l, k) > 0) svN[k]++;
    });
    var _dm = demandOf(l);
    if (_dm) {
      if (_dm.k === "date") dcN++;
      else if (_dm.k === "cancel") cxN++;
      else rfN++;
    }
    if (nfuOf(l)) fw++;
    if (isRed(l)) rd++;
    if (sigOf(l).hot) ht++;
  });
  var p = function (k, n, txt, c) {
    return n || AG.bF === k
      ? '<button data-bf="' +
          k +
          '" class="' +
          (c || "") +
          (AG.bF === k ? " on" : "") +
          '"><b>' +
          n +
          "</b>" +
          txt +
          (AG.bF === k ? " \u2715" : "") +
          "</button>"
      : "";
  };
  var b = function (f, n, txt, c) {
    return n ? '<button data-af="' + f + '" class="' + (c || "") + '"><b>' + n + "</b>" + txt + "</button>" : "";
  };
  var h =
    p("red", rd, "Red alerts", "rd") +
    p("hot", ht, "\ud83d\udd25 Hot leads", "ht") +
    p("un", un, "waiting for your reply", "w") +
    p("fu", fw, "Needs follow-up", "w") +
    b("__tl", tl, "PNR time limit within 24h") +
    b("__fu", fu, "follow-ups due", "w");
  var pz = function (k, n, txt, c) {
    return (
      '<button data-bf="' +
      k +
      '" class="' +
      c +
      (n ? "" : " z") +
      (AG.bF === k ? " on" : "") +
      '" title="Clients who asked for this (language and script do not matter)"><b>' +
      n +
      "</b>" +
      txt +
      (AG.bF === k ? " \u2715" : "") +
      "</button>"
    );
  };
  el.innerHTML =
    (h || '<span class="ok">✓ All clear. Nothing needs attention right now.</span>') +
    pz("dc", dcN, "\ud83d\udd04 Date Change", "dmp dc") +
    pz("cx", cxN, "\u274c Cancellation", "dmp cx") +
    pz("rf", rfN, "\ud83d\udcb6 Refund", "dmp rf") +
    pz("sv", svN.sv, "\ud83d\udec2 Air Suvidha / e-Arrival", "dmp sv") +
    pz("vi", svN.vi, "\ud83d\udec2 Visa / e-Visa", "dmp vi") +
    pz("tp", svN.tp, "\ud83e\uddf3 Tour Package", "dmp tp");
}

function remLeft(ms) {
  var m = Math.max(0, Math.round(ms / 60000)),
    h = Math.floor(m / 60);
  return h ? h + "h " + (m % 60) + "m" : m + " min";
}

export function remCheck() {
  if (!AG.leads.length || !AG.me) return;
  var now = Date.now(),
    t = today(),
    ch = false;
  AG.leads.forEach(function (l) {
    if (hidden(l) || done(l)) return;
    if (!AG.isAdmin && l.assigneeId && l.assigneeId !== AG.me) return;
    if (l.tlimit) {
      var tm = new Date(l.tlimit).getTime(),
        left = tm - now;
      if (tm) {
        var st = left <= 0 ? (left > -6 * 36e5 ? "x" : "") : left <= 36e5 ? "h1" : left <= 3 * 36e5 ? "h3" : "";
        if (st) {
          var k = l.id + "|" + l.tlimit + "|" + st;
          if (!AG.remK[k]) {
            AG.remK[k] = now;
            pushNtf(
              "rem:" + k,
              (l.name || "Client") + " · PNR " + (l.pnr || ""),
              st === "x"
                ? "Time limit has passed. Issue the ticket or release the PNR."
                : "PNR expires in " + remLeft(left) + ". Confirm payment now.",
              function () {
                openSide(l.id);
              }
            );
            ch = true;
          }
        }
      }
    }
    if (l.fdate && l.fdate <= t) {
      var k2 = "fu|" + l.id + "|" + t;
      if (!AG.remK[k2]) {
        AG.remK[k2] = now;
        pushNtf(
          "rem:" + k2,
          (l.name || "Client") + " · follow-up due",
          "Follow-up date was " + l.fdate + ". Call or message the client.",
          function () {
            openSide(l.id);
          }
        );
        ch = true;
      }
    }
  });
  if (ch) {
    Object.keys(AG.remK).forEach(function (k) {
      if (now - AG.remK[k] > 3 * 864e5) delete AG.remK[k];
    });
    try {
      localStorage.setItem("ag_rem", JSON.stringify(AG.remK));
    } catch (e) {}
  }
}

export function loadNotif() {
  if (!AG.sb || !AG.coll) return Promise.resolve();
  return AG.sb
    .from("notifications")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(40)
    .then(function (r) {
      if (r.error) return;
      if (AG.nseen) {
        var fresh = r.data.filter(function (x) {
          return !x.is_read && !AG.nseen[x.id] && String(x.message || "").indexOf("Chat from ") !== 0;
        });
        fresh.forEach(function (x) {
          var m = String(x.message || ""),
            asg = m.indexOf(" assigned you") > -1,
            mv = m.indexOf(" moved ") > -1,
            key = "n:" + x.id;
          pushNtf(
            key,
            asg
              ? "\u2605 New client assigned to you"
              : mv
                ? "Client moved"
                : m.indexOf("Leave") === 0 || m.indexOf("Office closed") === 0
                  ? "Holiday / leave"
                  : "Notification",
            m,
            function () {
              if (
                x.lead_id &&
                AG.leads.some(function (l) {
                  return l.id === x.lead_id;
                })
              )
                openSide(x.lead_id);
            }
          );
          var nn = AG.ntfs[key];
          if (nn && asg) {
            clearTimeout(nn.t);
            nn.big = true;
            nn.t = setTimeout(function () {
              rmNtf(key);
            }, 90000);
            ntfR();
          }
        });
      }
      AG.nseen = {};
      r.data.forEach(function (x) {
        AG.nseen[x.id] = 1;
      });
      AG.nots = r.data;
      notifR();
    });
}

function notifR() {
  var u = AG.nots.filter(function (x) {
    return !x.is_read;
  }).length;
  $("bn").textContent = u;
  $("bn").hidden = !u;
  titleR();
  $("np").innerHTML =
    '<div class="nh"><span>Notifications</span><button class="btn s" id="nread">Mark all read</button></div>' +
    (AG.nots.length
      ? AG.nots
          .map(function (x) {
            return (
              '<div class="ni' +
              (x.is_read ? "" : " u") +
              '" data-nid="' +
              esc(x.id) +
              '" data-nl="' +
              esc(x.lead_id || "") +
              '">' +
              esc(x.message || "New notification") +
              "<small>" +
              esc(ntime(Date.parse(x.created_at))) +
              "</small></div>"
            );
          })
          .join("")
      : '<div class="ni" style="cursor:default;color:var(--mut)">No notifications yet.</div>');
}

export const ACT = {
  alert_red: "🔴 Red alert",
  alert_hot: "🔥 Hot lead",
  alert_resolved: "✅ Alert resolved",
  followup: "✨ Follow-up sent",
  quote: "✈ Quote",
  void_pend: "\u23f3 Void pending",
  voided: "\u2705 Voided",
  reg_pay: "\ud83d\udcb5 Payment",
  reg_add: "\ud83c\udfab Register add",
  void_alarm: "\ud83d\udea8 Void alarm",
  pnr: "🧾 PNR formatted",
  ticket: "🎫 Ticket issued",
  check: "☑ Checklist",
  pay: "💶 Payment",
  created: "New lead",
  status: "Status changed",
  assigned: "Assigned",
  closed: "Lead closed",
  reopened: "Lead reopened",
  edited: "Lead edited",
  deleted: "Lead deleted",
  note: "Note added",
  note_deleted: "Note deleted",
  restored: "Restored",
  chat: "Team chat",
  wa_reply: "WhatsApp reply",
  auto_stage: "Auto-sort",
  auto_stage_undo: "Auto-sort undone",
  demand: "🏷 Demand tag",
  req_note: "📝 Request note"
};

export function logR() {
  if (!AG.isAdmin) return;
  $("logb").innerHTML = '<p class="sub">Loading...</p>';
  AG.sb
    .from("activity_log")
    .select("*")
    .order("at", { ascending: false })
    .limit(200)
    .then(function (r) {
      if (r.error) {
        $("logb").innerHTML = '<p class="sub">Could not load. Run alerts-setup.sql in Supabase first.</p>';
        return;
      }
      $("logb").innerHTML =
        '<div class="tbl2"><table class="tt"><tr><th>When</th><th>Who</th><th>Action</th><th>Lead</th><th>Details</th></tr>' +
        (r.data.length
          ? r.data
              .map(function (x) {
                return (
                  '<tr><td style="white-space:nowrap">' +
                  esc(ntime(Date.parse(x.at))) +
                  "</td><td>" +
                  esc(AG.names[x.user_id] || "") +
                  "</td><td" +
                  (x.action === "deleted" || x.action === "note_deleted" ? ' style="color:#dc2626;font-weight:600"' : "") +
                  ">" +
                  esc(ACT[x.action] || x.action) +
                  "</td><td>" +
                  esc(x.lead_name || "") +
                  "</td><td>" +
                  esc(String(x.detail || "").replace(/\s*#msg:[^#]*#\s*$/, "")) +
                  "</td></tr>"
                );
              })
              .join("")
          : '<tr><td colspan="5">Nothing yet.</td></tr>') +
        "</table></div>";
    });
}

export function binCount() {
  if (!AG.isAdmin) return;
  AG.sb
    .from("recycle_bin")
    .select("id", { count: "exact", head: true })
    .then(function (r) {
      var n = r.count || 0;
      $("nbn").textContent = n;
      $("nbn").hidden = !n;
    });
}

export function binR() {
  if (!AG.isAdmin) return;
  $("binb").innerHTML = '<p class="sub">Loading...</p>';
  AG.sb
    .from("recycle_bin")
    .select("*")
    .order("deleted_at", { ascending: false })
    .then(function (r) {
      if (r.error) {
        $("binb").innerHTML = '<p class="sub">Could not load. Run alerts-setup.sql in Supabase first.</p>';
        return;
      }
      $("nbn").textContent = r.data.length;
      $("nbn").hidden = !r.data.length;
      $("binb").innerHTML =
        '<div class="tbl2"><table class="tt"><tr><th>Deleted</th><th>By</th><th>Type</th><th>Item</th><th></th></tr>' +
        (r.data.length
          ? r.data
              .map(function (x) {
                return (
                  '<tr><td style="white-space:nowrap">' +
                  esc(ntime(Date.parse(x.deleted_at))) +
                  "</td><td>" +
                  esc(AG.names[x.deleted_by] || "") +
                  "</td><td>" +
                  (x.kind === "lead" ? "Lead" : "Note") +
                  "</td><td>" +
                  esc(x.title || "") +
                  '</td><td style="white-space:nowrap"><button class="btn s" data-rs="' +
                  esc(x.id) +
                  '">Restore</button> <button class="btn s" data-rf="' +
                  esc(x.id) +
                  '">Delete forever</button></td></tr>'
                );
              })
              .join("")
          : '<tr><td colspan="5">Recycle bin is empty.</td></tr>') +
        "</table></div>";
    });
}

export function init() {
  AG.ntfs = {};
  AG.sndOn = lsg("ag_snd") !== "0";
  AG.seenN = null;
  AG.onlyMine = false;
  AG.tcTotal = 0;
  $("ntf").onclick = function (e) {
    var x = e.target.closest("[data-nx]");
    if (x) {
      rmNtf(x.dataset.nx);
      return;
    }
    var c = e.target.closest("[data-nk]");
    if (!c) return;
    var n = AG.ntfs[c.dataset.nk];
    rmNtf(c.dataset.nk);
    if (n && n.go) n.go();
  };
  sndR();
  $("msnd").onclick = function () {
    AG.sndOn = !AG.sndOn;
    try {
      localStorage.setItem("ag_snd", AG.sndOn ? "1" : "0");
    } catch (e) {}
    sndR();
    if (AG.sndOn) beep();
  };
  $("mdsk").onclick = function () {
    if (!window.Notification) {
      toast("This browser does not support desktop alerts");
      return;
    }
    Notification.requestPermission().then(function (p) {
      toast(p === "granted" ? "Desktop alerts are on" : "Desktop alerts are blocked in the browser settings");
    });
  };
  $("attn").onclick = function (e) {
    var pb = e.target.closest("[data-bf]");
    if (pb) {
      AG.bF = AG.bF === pb.dataset.bf ? "" : pb.dataset.bf;
      boardR();
      return;
    }
    var b = e.target.closest("[data-af]");
    if (!b) return;
    $("f").value = b.dataset.af;
    $("q").value = "";
    setView("leads");
  };
  $("stabs").onclick = function (e) {
    var t = e.target.closest("[data-tab]");
    if (!t) return;
    AG.bTab = t.dataset.tab;
    try {
      localStorage.setItem("ag_tab", AG.bTab);
    } catch (x) {}
    boardR();
    var on = $("stabs").querySelector(".on");
    if (on && on.scrollIntoView)
      try {
        on.scrollIntoView({ block: "nearest", inline: "nearest" });
      } catch (x) {}
  };
  $("stabs").ondragover = function (e) {
    var t = e.target.closest("[data-tab]");
    if (t && AG.dragId && t.dataset.tab) {
      e.preventDefault();
      document.querySelectorAll(".stab.over").forEach(function (x) {
        if (x !== t) x.classList.remove("over");
      });
      t.classList.add("over");
    }
  };
  $("stabs").ondrop = function (e) {
    var t = e.target.closest("[data-tab]");
    document.querySelectorAll(".stab.over").forEach(function (x) {
      x.classList.remove("over");
    });
    if (!t || !AG.dragId || !t.dataset.tab) return;
    e.preventDefault();
    var id = AG.dragId;
    AG.dragId = null;
    moveTo(id, t.dataset.tab);
  };
  $("stabs").ondragleave = function (e) {
    if (!e.relatedTarget || !e.relatedTarget.closest || !e.relatedTarget.closest("#stabs"))
      document.querySelectorAll(".stab.over").forEach(function (x) {
        x.classList.remove("over");
      });
  };
  $("kpis").onclick = function (e) {
    if (AG.layEdit) return;
    var k = e.target.closest("[data-kf]");
    if (!k) return;
    var f = k.dataset.kf;
    AG.bF = f && AG.bF === f ? "" : f;
    if (!f) {
      AG.bStaff = "";
      AG.bTab = "";
      try {
        localStorage.setItem("ag_tab", "");
      } catch (x) {}
      AG.onlyMine = false;
      $("mine").checked = false;
      $("q").value = "";
      $("bq").value = "";
    }
    boardR();
  };
  $("kpis").onkeydown = function (e) {
    if (e.key === "Enter" || e.key === " ") {
      var k = e.target.closest && e.target.closest("[data-kf]");
      if (k) {
        e.preventDefault();
        k.click();
      }
    }
  };
  $("bq").oninput = function () {
    $("q").value = this.value;
    $("q").oninput();
  };
  $("bst").onchange = function () {
    AG.bStaff = this.value;
    boardR();
  };
  $("mine").onchange = function () {
    AG.onlyMine = this.checked;
    render();
  };
  AG.remK = {};
  try {
    AG.remK = JSON.parse(lsg("ag_rem") || "{}");
  } catch (e) {}
  setInterval(function () {
    if (document.body.classList.contains("authed")) remCheck();
  }, 60000);
}

export function init2() {
  AG.nots = [];
  AG.nseen = null;
  setInterval(function () {
    if (document.body.classList.contains("authed")) loadNotif();
  }, 30000);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && document.body.classList.contains("authed")) loadNotif();
  });
  $("bell").onclick = function (e) {
    e.stopPropagation();
    $("np").hidden = !$("np").hidden;
  };
  document.addEventListener("click", function (e) {
    if (!$("np").hidden && !e.target.closest("#np") && !e.target.closest("#bell")) $("np").hidden = true;
  });
  $("np").onclick = function (e) {
    var a = e.target.closest("#nread");
    if (a) {
      AG.sb.from("notifications").update({ is_read: true }).eq("user_id", AG.me).eq("is_read", false).then(loadNotif);
      return;
    }
    var it = e.target.closest("[data-nid]");
    if (!it) return;
    var id = it.dataset.nid,
      lid = it.dataset.nl;
    AG.sb.from("notifications").update({ is_read: true }).eq("id", id).then(loadNotif);
    $("np").hidden = true;
    if (!lid) {
      tcToggle(true);
      return;
    }
    if (
      AG.leads.some(function (l) {
        return l.id === lid;
      })
    )
      openSide(lid);
    else toast("This lead is no longer available.");
  };
  $("binb").onclick = function (e) {
    var a = e.target.closest("[data-rs]"),
      b = e.target.closest("[data-rf]");
    if (a) {
      a.disabled = true;
      AG.sb.rpc("restore_item", { p_id: a.dataset.rs }).then(function (x) {
        if (x.error) {
          toast("Could not restore: " + x.error.message);
          a.disabled = false;
          return;
        }
        toast("Restored.");
        binR();
        loadLeads();
        AG.loadNotes();
        loadFin();
      });
    }
    if (b) {
      ask("Delete this permanently? It cannot be restored after this.", { ok: "Delete forever" }, function () {
        AG.sb
          .from("recycle_bin")
          .delete()
          .eq("id", b.dataset.rf)
          .then(function (x) {
            if (x.error) toast("Could not delete.");
            else binR();
          });
      });
    }
  };
}
