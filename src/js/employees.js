// employees.js  (generated from the original single-file CRM; see REFACTOR-MAP.md)
import { AG } from "./state.js";
import { $, esc } from "./utils.js";
import { done, lid } from "./leads.js";
import { toast } from "./components/toast.js";
import { ask } from "./components/modal.js";
import { lsg } from "./services/storage.js";
import { toEm } from "./components/forms.js";
import { pushNtf } from "./notifications.js";
import { titleR } from "./components/header.js";
import { later, loadProfiles } from "./services/api.js";
import { cav, hm } from "./whatsapp.js";

function isOn(id) {
  return !!AG.onl[id];
}

function presLoad() {
  if (!AG.sb || !AG.me) return;
  AG.sb
    .from("presence")
    .select("user_id,last_seen")
    .then(function (r) {
      if (r.error) {
        presFail(r.error);
        return;
      }
      if (!r.data) return;
      var n = {},
        now = Date.now();
      r.data.forEach(function (x) {
        if (now - new Date(x.last_seen).getTime() < 150000) n[x.user_id] = new Date(x.last_seen).getTime();
      });
      presNew(n);
      AG.onl = n;
      var c = Object.keys(AG.onl).length;
      var b = $("wcnt");
      if (b) b.innerHTML = '<span class="pdot on"></span>' + c + '<span class="wo"> online</span>';
      try {
        tcR();
      } catch (e) {}
      if ($("wdlg").open) workR();
    });
}

const onlTold = {};

function presNew(n) {
  if (!AG.onlInit) {
    AG.onlInit = true;
    return;
  }
  var now = Date.now();
  Object.keys(n).forEach(function (id) {
    if (id === AG.me || AG.onl[id]) return;
    if (onlTold[id] && now - onlTold[id] < 600000) return;
    onlTold[id] = now;
    pushNtf("on:" + id, (AG.names[id] || "A team member") + " is online", "Just came online.", function () {
      workOpen();
    });
  });
}

export function presSub() {
  if (AG.prCh || !AG.sb) return;
  try {
    AG.prCh = AG.sb
      .channel("pres")
      .on("postgres_changes", { event: "*", schema: "public", table: "presence" }, function () {
        later("pr", presLoad);
      })
      .subscribe();
  } catch (e) {}
}

function presFail(e) {
  AG.presMsg = e && e.message ? e.message : "unknown error";
  if ($("wdlg") && $("wdlg").open) workR();
  if (AG.presErr) return;
  AG.presErr = true;
  toast(
    "Online tracking is not working: " +
      (e && e.message ? e.message : "unknown") +
      ". Admin: run presence-setup.sql in Supabase, then press Ctrl+F5."
  );
}

export function presPing() {
  if (!AG.sb || !AG.me) return;
  var now = Date.now(),
    active = !document.hidden && now - AG.lastAct < 300000;
  if (active) {
    var secs = AG.lastPing ? Math.round((now - AG.lastPing) / 1000) : 30;
    AG.lastPing = now;
    AG.sb.rpc("work_ping", { p_secs: Math.min(secs, 120) }).then(
      function (r) {
        if (r && r.error) presFail(r.error);
        else {
          AG.presMsg = "";
          AG.presOk = Date.now();
        }
        presLoad();
      },
      function () {}
    );
  } else {
    AG.lastPing = 0;
    presLoad();
  }
}

function fmtH(sec) {
  sec = sec || 0;
  var h = Math.floor(sec / 3600),
    m = Math.floor((sec % 3600) / 60);
  return h + "h " + (m < 10 ? "0" : "") + m + "m";
}

function romeDay(d) {
  return d.toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });
}

function workR() {
  var td = romeDay(new Date()),
    dd = new Date(td + "T12:00:00"),
    wd = (dd.getDay() + 6) % 7,
    wk = new Date(dd.getTime() - wd * 864e5),
    wkS = romeDay(wk),
    moS = td.slice(0, 8) + "01";
  var by = {};
  AG.wkRows.forEach(function (x) {
    var o = by[x.user_id] || (by[x.user_id] = { t: 0, w: 0, m: 0, f: null });
    if (x.day === td) {
      o.t += x.seconds;
      o.f = x.first_seen;
    }
    if (x.day >= wkS) o.w += x.seconds;
    if (x.day >= moS) o.m += x.seconds;
  });
  var vis = function (id) {
    return AG.isAdmin || id === AG.me;
  };
  var rows = AG.pls
    .filter(function (p) {
      return p.active !== false;
    })
    .sort(function (a, b) {
      return (isOn(b.id) ? 1 : 0) - (isOn(a.id) ? 1 : 0) || String(a.full_name || "").localeCompare(String(b.full_name || ""));
    });
  $("wsub").style.color = AG.presMsg ? "#b91c1c" : "";
  $("wsub").textContent = AG.presMsg
    ? "PROBLEM: online tracking cannot save (" +
      AG.presMsg +
      "). Ask the admin to run presence-setup.sql in Supabase SQL Editor, then everybody presses Ctrl+F5."
    : AG.isAdmin
      ? "Everyone's time is counted only while the CRM is open and being used (no mouse or keyboard for 5 minutes = not counted). Italy time."
      : "You can see who is online. Work hours are shown for you only.";
  $("wtb").innerHTML =
    "<tr><th>Name</th><th>Status</th><th>Started today</th><th>Today</th><th>This week</th><th>This month</th></tr>" +
    rows
      .map(function (p) {
        var o = by[p.id] || { t: 0, w: 0, m: 0 },
          on = isOn(p.id),
          nm = p.full_name || p.email || "Team member";
        var st = on ? '<span class="pdot on"></span>Online' : '<span class="pdot"></span>Offline';
        if (onLeave(p.id)) st += ' <span class="m">\u00b7 on leave</span>';
        return (
          "<tr><td><b>" +
          esc(nm) +
          (p.id === AG.me ? " (you)" : "") +
          "</b></td><td>" +
          st +
          "</td>" +
          (vis(p.id)
            ? '<td class="n">' +
              (o.f ? new Date(o.f).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" }) : "-") +
              '</td><td class="n"><b>' +
              fmtH(o.t) +
              '</b></td><td class="n">' +
              fmtH(o.w) +
              '</td><td class="n">' +
              fmtH(o.m) +
              "</td>"
            : "<td>-</td><td>-</td><td>-</td><td>-</td>") +
          "</tr>"
        );
      })
      .join("");
}

function workOpen() {
  $("umenu").hidden = true;
  var from = new Date(Date.now() - 35 * 864e5);
  $("wdlg").showModal();
  workR();
  AG.lastPing = 0;
  presPing();
  try {
    holLoad();
  } catch (e) {}
  AG.sb
    .from("work_time")
    .select("user_id,day,seconds,first_seen")
    .gte("day", romeDay(from))
    .then(function (r) {
      if (r.error) {
        toast("Run presence-setup.sql in Supabase first.");
        return;
      }
      AG.wkRows = r.data || [];
      presLoad();
      workR();
    });
}

function pD(str) {
  return new Date(str + "T12:00:00");
}

function iso(d) {
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

function pfRange() {
  var v = $("pfper").value,
    n = new Date(),
    s0 = new Date(n.getFullYear(), n.getMonth(), n.getDate());
  if (v === "week") s0 = new Date(s0.getTime() - ((s0.getDay() + 6) % 7) * 864e5);
  else if (v === "month") s0 = new Date(n.getFullYear(), n.getMonth(), 1);
  else if (v === "30") s0 = new Date(s0.getTime() - 29 * 864e5);
  return s0.getTime();
}

function pfR() {
  var from = pfRange(),
    fromD = iso(new Date(from)),
    people = AG.pls.filter(function (p) {
      return p.active !== false && (AG.isAdmin || p.id === AG.me);
    }),
    M = {};
  people.forEach(function (p) {
    M[p.id] = { n: (p.full_name || p.email || "Team member").split(" ")[0], cl: 0, as: 0, tk: 0, rp: 0, hr: 0 };
  });
  AG.leads.forEach(function (l) {
    var o = M[l.assigneeId];
    if (!o) return;
    if ((l.created || 0) >= from) {
      o.cl++;
      if (done(l)) o.as++;
    }
    if (done(l) && (l.upd || 0) >= from) o.tk++;
  });
  AG.notesAll.forEach(function (n) {
    var o = M[n.by];
    if (o && n.at >= from) o.rp++;
  });
  AG.pfWork.forEach(function (x) {
    var o = M[x.user_id];
    if (o && x.day >= fromD) o.hr += x.seconds;
  });
  var cards = [
    [
      "Tickets issued",
      "tk",
      function (o) {
        return o.tk;
      }
    ],
    [
      "Clients received",
      "cl",
      function (o) {
        return o.cl;
      }
    ],
    [
      "Conversion %",
      "cv",
      function (o) {
        return o.cl ? Math.round((o.as * 100) / o.cl) : 0;
      },
      "%"
    ],
    [
      "Notes & WhatsApp replies",
      "rp",
      function (o) {
        return o.rp;
      }
    ],
    [
      "Hours worked",
      "hr",
      function (o) {
        return Math.round(o.hr / 36) / 100;
      },
      "h"
    ]
  ];
  $("pfnote").textContent = AG.isAdmin ? "Everyone, by assigned client." : "Only your own numbers are shown.";
  $("pfg").innerHTML = cards
    .map(function (c) {
      var arr = Object.keys(M)
          .map(function (id) {
            return { id: id, n: M[id].n, v: c[2](M[id]) };
          })
          .sort(function (a, b) {
            return b.v - a.v;
          }),
        mx = Math.max.apply(
          null,
          arr
            .map(function (x) {
              return x.v;
            })
            .concat([1])
        );
      return (
        '<div class="pfc"><h3>' +
        c[0] +
        "</h3>" +
        (arr.length
          ? arr
              .map(function (x) {
                return (
                  '<div class="pfr"><span title="' +
                  esc(x.n) +
                  '">' +
                  esc(x.n) +
                  (x.id === AG.me ? " (you)" : "") +
                  '</span><div class="pfb"><i style="width:' +
                  Math.round((x.v * 100) / mx) +
                  '%"></i></div><b>' +
                  x.v +
                  (c[3] || "") +
                  "</b></div>"
                );
              })
              .join("")
          : '<div class="m">No data</div>') +
        "</div>"
      );
    })
    .join("");
}

function holLoad() {
  return AG.sb
    .from("holidays")
    .select("*")
    .order("day_from")
    .then(function (r) {
      if (r.error) {
        toast("Run holidays-setup.sql in Supabase first.");
        return;
      }
      AG.hols = r.data || [];
      holR();
      try {
        wkR2();
      } catch (e) {}
    });
}

function holOn(day) {
  return AG.hols.filter(function (h) {
    return h.day_from <= day && h.day_to >= day;
  });
}

function onLeave(uid) {
  var t = iso(new Date());
  return holOn(t).some(function (h) {
    return h.user_id === uid;
  });
}

function wkR2() {
  if ($("wdlg").open) workR();
}

function holName(h) {
  return h.user_id ? AG.names[h.user_id] || "Team member" : "Office closed";
}

function holR() {
  var first = new Date(AG.calY, AG.calM, 1),
    lead = (first.getDay() + 6) % 7,
    days = new Date(AG.calY, AG.calM + 1, 0).getDate(),
    today = iso(new Date());
  $("calt").textContent = first.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  var h = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    .map(function (d) {
      return '<div class="dh">' + d + "</div>";
    })
    .join("");
  for (var i = 0; i < lead; i++) h += '<div class="dc o"></div>';
  for (var d = 1; d <= days; d++) {
    var ds = AG.calY + "-" + String(AG.calM + 1).padStart(2, "0") + "-" + String(d).padStart(2, "0");
    h +=
      '<div class="dc' +
      (ds === today ? " t" : "") +
      '"><b>' +
      d +
      "</b>" +
      holOn(ds)
        .slice(0, 3)
        .map(function (x) {
          return (
            '<span class="ch ' +
            (x.kind === "holiday" ? "h" : x.kind === "sick" ? "s" : "") +
            '" title="' +
            esc(holName(x) + " · " + (x.note || x.kind)) +
            '">' +
            esc(x.user_id ? holName(x).split(" ")[0] : x.note || "Holiday") +
            "</span>"
          );
        })
        .join("") +
      "</div>";
  }
  $("cal").innerHTML = h;
  var up = AG.hols
      .filter(function (x) {
        return x.day_to >= today;
      })
      .slice(0, 40),
    kn = { holiday: "Holiday", leave: "Leave", sick: "Sick" };
  $("hollist").innerHTML =
    '<h3 style="font-size:13.5px;margin:6px 0">Upcoming</h3>' +
    (up.length
      ? up
          .map(function (x) {
            var can = AG.isAdmin || (x.created_by === AG.me && x.user_id === AG.me);
            return (
              '<div class="hli"><span class="k ' +
              (x.kind === "holiday" ? "h" : x.kind === "sick" ? "s" : "") +
              '">' +
              kn[x.kind] +
              "</span><b>" +
              esc(holName(x)) +
              "</b><span>" +
              new Date(x.day_from + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" }) +
              (x.day_to !== x.day_from
                ? " - " + new Date(x.day_to + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" })
                : "") +
              '</span><span class="m">' +
              esc(x.note || "") +
              "</span>" +
              (can ? '<button class="x" data-hd="' + esc(x.id) + '" title="Delete">×</button>' : "") +
              "</div>"
            );
          })
          .join("")
      : '<div class="m">Nothing planned.</div>');
  var t0 = iso(new Date()),
    opt =
      (AG.isAdmin ? '<option value="">Everyone (office closed)</option>' : "") +
      AG.pls
        .filter(function (p) {
          return p.active !== false && (AG.isAdmin || p.id === AG.me);
        })
        .map(function (p) {
          return (
            '<option value="' + esc(p.id) + '"' + (p.id === AG.me ? " selected" : "") + ">" + esc(p.full_name || p.email) + "</option>"
          );
        })
        .join("");
  if (!$("hfw") || $("hfw").dataset.r !== String(AG.isAdmin) + AG.pls.length) {
    $("holf").innerHTML =
      '<label>Who<select id="hfw" data-r="' +
      AG.isAdmin +
      AG.pls.length +
      '">' +
      opt +
      '</select></label><label>Type<select id="hfk"><option value="leave">Leave / holiday</option><option value="sick">Sick</option>' +
      (AG.isAdmin ? '<option value="holiday">Public holiday</option>' : "") +
      '</select></label><label>From<input type="date" id="hff" value="' +
      t0 +
      '"></label><label>To<input type="date" id="hft" value="' +
      t0 +
      '"></label><label>Note<input id="hfn" placeholder="optional" maxlength="60"></label><button class="btn" id="hfa">Add</button>' +
      (AG.isAdmin ? '<button class="btn s" id="hfit">Add Italy public holidays</button>' : "");
  }
}

function easter(y) {
  var a = y % 19,
    b = Math.floor(y / 100),
    c = y % 100,
    d = Math.floor(b / 4),
    e = b % 4,
    f = Math.floor((b + 8) / 25),
    g = Math.floor((b - f + 1) / 3),
    h = (19 * a + b - d - g + 15) % 30,
    i = Math.floor(c / 4),
    k = c % 4,
    l = (32 + 2 * e + 2 * i - h - k) % 7,
    m = Math.floor((a + 11 * h + 22 * l) / 451),
    mo = Math.floor((h + l - 7 * m + 114) / 31),
    da = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(y, mo - 1, da);
}

function itHols(y) {
  var em = new Date(easter(y).getTime() + 864e5),
    L = [
      [y + "-01-01", "New Year"],
      [y + "-01-06", "Epiphany"],
      [iso(em), "Easter Monday"],
      [y + "-04-25", "Liberation Day"],
      [y + "-05-01", "Labour Day"],
      [y + "-06-02", "Republic Day"],
      [y + "-08-15", "Ferragosto"],
      [y + "-11-01", "All Saints"],
      [y + "-12-08", "Immaculate Conception"],
      [y + "-12-25", "Christmas"],
      [y + "-12-26", "St Stephen"]
    ];
  return L;
}

function pfTabSet(t) {
  AG.pfTab = t;
  $("pfperf").hidden = t !== "perf";
  $("pfhol").hidden = t !== "hol";
  document.querySelectorAll("#pftabs button").forEach(function (b) {
    b.classList.toggle("on", b.dataset.pt === t);
  });
}

function pfOpen() {
  $("umenu").hidden = true;
  $("pfdlg").showModal();
  pfTabSet(AG.pfTab);
  pfR();
  holR();
  var from = iso(new Date(Date.now() - 35 * 864e5));
  AG.sb
    .from("work_time")
    .select("user_id,day,seconds")
    .gte("day", from)
    .then(function (r) {
      AG.pfWork = (r && r.data) || [];
      pfR();
    });
  holLoad();
}

function tcKey(m) {
  return m.to_user ? (m.sender === AG.me ? m.to_user : m.sender) : "group";
}

function tcT(m) {
  return Date.parse(m.created_at) || 0;
}

export function tcLoad() {
  if (!AG.sb || !AG.me) return;
  if (!AG.tcCh) {
    try {
      AG.tcCh = AG.sb
        .channel("tchat")
        .on("postgres_changes", { event: "*", schema: "public", table: "team_messages" }, function () {
          later("tc", tcLoad);
        })
        .subscribe();
    } catch (e) {
      AG.tcCh = 1;
    }
  }
  AG.sb
    .from("team_messages")
    .select("id,sender,to_user,text,created_at")
    .order("created_at", { ascending: false })
    .limit(400)
    .then(function (r) {
      if (r.error || !r.data) return;
      var n = r.data.reverse(),
        ch = n.length !== AG.tcMsgs.length || (n.length && AG.tcMsgs.length && n[n.length - 1].id !== AG.tcMsgs[AG.tcMsgs.length - 1].id);
      var prev = AG.tcLast;
      n.forEach(function (m) {
        if (tcT(m) > AG.tcLast) AG.tcLast = tcT(m);
      });
      if (prev)
        n.forEach(function (m) {
          if (
            tcT(m) > prev &&
            m.sender !== AG.me &&
            (m.to_user === AG.me || !m.to_user) &&
            !(AG.tcOpen && AG.tcCur === tcKey(m) && !document.hidden)
          ) {
            var k = tcKey(m);
            pushNtf(
              "tc:" + k,
              m.to_user ? AG.names[m.sender] || "Team member" : "Team group",
              (m.to_user ? "" : (AG.names[m.sender] || "Team member") + ": ") + String(m.text).slice(0, 90),
              function () {
                AG.tcCur = k;
                tcToggle(true);
              }
            );
          }
        });
      AG.tcMsgs = n;
      if (AG.tcOpen) {
        if (ch) {
          tcR();
          tcMark();
        }
      }
      tcDot();
    });
}

function tcUnN(key) {
  var sn = AG.tcSeen[key] || AG.tcInit;
  return AG.tcMsgs.filter(function (m) {
    return tcKey(m) === key && m.sender !== AG.me && tcT(m) > sn;
  }).length;
}

function tcUn(key) {
  var sn = AG.tcSeen[key] || AG.tcInit;
  return AG.tcMsgs.some(function (m) {
    return tcKey(m) === key && m.sender !== AG.me && tcT(m) > sn;
  });
}

function tcMark() {
  var l = 0;
  AG.tcMsgs.forEach(function (m) {
    if (tcKey(m) === AG.tcCur && tcT(m) > l) l = tcT(m);
  });
  if (l) {
    AG.tcSeen[AG.tcCur] = l;
    try {
      localStorage.setItem("ag_tc2", JSON.stringify(AG.tcSeen));
    } catch (e) {}
  }
  tcDot();
}

export function tcToggle(on) {
  AG.tcOpen = on === undefined ? !AG.tcOpen : on;
  $("tcw").hidden = !AG.tcOpen;
  document.querySelectorAll('[data-view="chat"]').forEach(function (b) {
    b.classList.toggle("on", AG.tcOpen);
  });
  if (AG.tcOpen) {
    tcApply();
    tcR();
    tcLoad();
    tcMark();
    setTimeout(function () {
      var i = $("tci");
      if (i) i.focus();
    }, 50);
  } else tcDot();
}

function tcApply() {
  var w = $("tcw");
  if (!AG.tcG) {
    w.classList.remove("cu");
    w.style.left = w.style.top = w.style.width = w.style.height = "";
    return;
  }
  var W = window.innerWidth,
    H = window.innerHeight,
    g = AG.tcG;
  g.w = Math.min(Math.max(g.w, 340), W - 8);
  g.h = Math.min(Math.max(g.h, 300), H - 8);
  g.x = Math.min(Math.max(g.x, 0), W - g.w);
  g.y = Math.min(Math.max(g.y, 0), H - g.h);
  w.classList.add("cu");
  w.style.left = g.x + "px";
  w.style.top = g.y + "px";
  w.style.width = g.w + "px";
  w.style.height = g.h + "px";
}

function tcDrag(e, mode) {
  if (e.pointerType === "mouse" && e.button !== 0) return;
  var r = $("tcw").getBoundingClientRect();
  if (!AG.tcG) AG.tcG = { x: r.left, y: r.top, w: r.width, h: r.height };
  tcApply();
  var sx = e.clientX,
    sy = e.clientY,
    o = { x: AG.tcG.x, y: AG.tcG.y, w: AG.tcG.w, h: AG.tcG.h };
  e.preventDefault();
  function mv(ev) {
    var dx = ev.clientX - sx,
      dy = ev.clientY - sy;
    if (mode === "move") {
      AG.tcG.x = o.x + dx;
      AG.tcG.y = o.y + dy;
    } else if (mode === "br") {
      AG.tcG.w = o.w + dx;
      AG.tcG.h = o.h + dy;
    } else {
      var nw = Math.max(340, o.w - dx),
        nh = Math.max(300, o.h - dy);
      AG.tcG.x = o.x + (o.w - nw);
      AG.tcG.y = o.y + (o.h - nh);
      AG.tcG.w = nw;
      AG.tcG.h = nh;
    }
    tcApply();
  }
  function up() {
    document.removeEventListener("pointermove", mv);
    document.removeEventListener("pointerup", up);
    try {
      localStorage.setItem("ag_tcw", JSON.stringify(AG.tcG));
    } catch (x) {}
  }
  document.addEventListener("pointermove", mv);
  document.addEventListener("pointerup", up);
}

const TCL = ["l", "r", "t", "h"];

const TCLN = { l: "List on the left", r: "List on the right", t: "List on top", h: "List hidden" };

function tcLayR() {
  var w = $("tcw");
  TCL.forEach(function (k) {
    w.classList.toggle("lay-" + k, k === AG.tcLay);
  });
  $("tclay").title = TCLN[AG.tcLay] + " · click to change";
}

function tcDot() {
  var e = $("nc");
  if (!e) return;
  var keys = {},
    tot = 0;
  AG.tcMsgs.forEach(function (m) {
    keys[tcKey(m)] = 1;
  });
  Object.keys(keys).forEach(function (k) {
    if (!(AG.tcOpen && k === AG.tcCur)) tot += tcUnN(k);
  });
  AG.tcTotal = tot;
  e.textContent = tot > 99 ? "99+" : tot;
  e.hidden = !tot;
  var e2 = $("nc2");
  if (e2) {
    e2.textContent = e.textContent;
    e2.hidden = !tot;
  }
  titleR();
}

function tcPeople() {
  return AG.pls.filter(function (p) {
    return p.id !== AG.me && p.active !== false;
  });
}

function tcR() {
  var el = $("tcm");
  if (!el) return;
  var last = {};
  AG.tcMsgs.forEach(function (m) {
    var k = tcKey(m);
    if (!last[k] || tcT(m) >= tcT(last[k])) last[k] = m;
  });
  var ppl = tcPeople().sort(function (a, b) {
    return (
      (last[b.id] ? tcT(last[b.id]) : 0) - (last[a.id] ? tcT(last[a.id]) : 0) ||
      String(a.full_name || "").localeCompare(String(b.full_name || ""))
    );
  });
  var row = function (key, nm, sub, av) {
    return (
      '<div class="tcc' +
      (key === AG.tcCur ? " on" : "") +
      '" data-tck="' +
      esc(key) +
      '">' +
      av +
      "<div><b>" +
      esc(nm) +
      "</b><small>" +
      esc(sub) +
      "</small></div>" +
      (key !== AG.tcCur && tcUn(key) ? "<i>" + tcUnN(key) + "</i>" : "") +
      "</div>"
    );
  };
  var pv = function (k) {
    var m = last[k];
    return m ? (m.sender === AG.me ? "You: " : "") + m.text : "";
  };
  $("tcl").innerHTML =
    row("group", "Team group", pv("group") || "Whole office", '<span class="av" style="background:#128c7e">TG</span>') +
    ppl
      .map(function (p) {
        var nm = p.full_name || p.email || "Team member";
        return row(
          p.id,
          nm,
          pv(p.id) || (isOn(p.id) ? "Online" : p.role === "admin" ? "Admin" : "Staff"),
          cav(nm).replace("</span>", '<span class="pdot' + (isOn(p.id) ? " on" : "") + '"></span></span>')
        );
      })
      .join("");
  $("tcsel").innerHTML =
    '<option value="group">Team group' +
    (tcUnN("group") && AG.tcCur !== "group" ? " (" + tcUnN("group") + ")" : "") +
    "</option>" +
    ppl
      .map(function (p) {
        var n = tcUnN(p.id);
        return (
          '<option value="' +
          esc(p.id) +
          '">' +
          esc(p.full_name || p.email || "Team member") +
          (n && AG.tcCur !== p.id ? " (" + n + ")" : "") +
          "</option>"
        );
      })
      .join("");
  $("tcsel").value = AG.tcCur;
  var cp =
    AG.tcCur === "group"
      ? null
      : AG.pls.filter(function (p) {
          return p.id === AG.tcCur;
        })[0];
  $("tch").textContent = AG.tcCur === "group" ? "Team group · everyone in the office" : cp ? cp.full_name || cp.email : "Chat";
  $("tci").placeholder =
    AG.tcCur === "group" ? "Message the whole team..." : "Message " + (cp ? (cp.full_name || "").split(" ")[0] : "") + "...";
  var near = el.scrollHeight - el.scrollTop - el.clientHeight < 80,
    h = "",
    lastd = "";
  AG.tcMsgs
    .filter(function (m) {
      return tcKey(m) === AG.tcCur;
    })
    .forEach(function (m) {
      var d = new Date(m.created_at),
        k = d.toDateString();
      if (k !== lastd) {
        lastd = k;
        h +=
          '<div class="tcd">' +
          esc(k === new Date().toDateString() ? "Today" : d.toLocaleDateString(undefined, { day: "numeric", month: "short" })) +
          "</div>";
      }
      var mine = m.sender === AG.me;
      h +=
        '<div class="tcb' +
        (mine ? " me" : "") +
        '"><b>' +
        esc(AG.names[m.sender] || "Team member") +
        "</b>" +
        esc(m.text) +
        "<small>" +
        esc(hm(d.getTime())) +
        (AG.isAdmin ? '<button data-tcd="' + esc(m.id) + '">Delete</button>' : "") +
        "</small></div>";
    });
  el.innerHTML = h || '<div class="m" style="text-align:center;margin:auto">No messages yet. Say hello.</div>';
  if (near || el.dataset.cur !== AG.tcCur) {
    el.scrollTop = el.scrollHeight;
    el.dataset.cur = AG.tcCur;
  }
}

function tcSend() {
  var i = $("tci"),
    v = i.value.trim();
  if (!v || !AG.sb) return;
  i.value = "";
  $("tcs").disabled = true;
  AG.sb
    .from("team_messages")
    .insert({ text: v, to_user: AG.tcCur === "group" ? null : AG.tcCur })
    .then(function (r) {
      $("tcs").disabled = false;
      if (r.error) {
        toast("Could not send. Run chat-setup.sql first.");
        i.value = v;
        return;
      }
      tcLoad();
    });
}

export function teamR() {
  var el = $("teamb");
  if (!el || !AG.isAdmin) return;
  el.innerHTML =
    '<div class="tbl2"><table class="tt"><tr><th>Name</th><th>Code</th><th>Login ID</th><th>Role</th><th>Active</th><th></th><th>New password</th></tr>' +
    AG.pls
      .map(function (p) {
        return (
          '<tr data-pid="' +
          esc(p.id) +
          '"><td><input class="tn" value="' +
          esc(p.full_name || "") +
          '"></td><td><input class="tc" value="' +
          esc(p.code || "") +
          '" style="width:72px"></td><td>' +
          esc(lid(p.email)) +
          '</td><td><select class="tr"><option value="staff"' +
          (p.role === "staff" ? " selected" : "") +
          '>Staff</option><option value="admin"' +
          (p.role === "admin" ? " selected" : "") +
          '>Admin</option></select></td><td><input type="checkbox" class="ta"' +
          (p.active ? " checked" : "") +
          '></td><td><button class="btn s" data-ts="' +
          esc(p.id) +
          '">Save</button></td><td style="white-space:nowrap"><input class="tp" placeholder="min 8" style="width:90px"> <button class="btn s" data-tp="' +
          esc(p.id) +
          '">Set</button></td></tr>'
        );
      })
      .join("") +
    "</table></div>";
}

export function init() {
  AG.onl = {};
  AG.lastPing = 0;
  AG.lastAct = Date.now();
  AG.wkRows = [];
  ["mousemove", "keydown", "click", "touchstart", "scroll"].forEach(function (ev) {
    document.addEventListener(
      ev,
      function () {
        AG.lastAct = Date.now();
      },
      { passive: true }
    );
  });
  AG.onlInit = false;
  AG.prCh = null;
  AG.presErr = false;
  AG.presMsg = "";
  AG.presOk = 0;
  setInterval(function () {
    if (AG.me) presPing();
  }, 30000);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && AG.me) presPing();
  });
  $("mwork").onclick = workOpen;
  $("wx").onclick = function () {
    $("wdlg").close();
  };
  $("wdlg").addEventListener("click", function (e) {
    if (e.target === $("wdlg")) $("wdlg").close();
  });
  (function () {
    var c = $("clk");
    if (c && !$("wcnt")) {
      var b = document.createElement("button");
      b.id = "wcnt";
      b.type = "button";
      b.innerHTML = '<span class="pdot"></span>0<span class="wo"> online</span>';
      b.onclick = workOpen;
      c.parentNode.insertBefore(b, c);
    }
  })();
}

export function init2() {
  AG.hols = [];
  AG.pfWork = [];
  AG.calY = new Date().getFullYear();
  AG.calM = new Date().getMonth();
  AG.pfTab = "perf";
  $("mperf").onclick = pfOpen;
  $("pfb2").onclick = pfOpen;
  $("pfx").onclick = function () {
    $("pfdlg").close();
  };
  $("pfper").onchange = pfR;
  $("pftabs").onclick = function (e) {
    var b = e.target.closest("button");
    if (b) pfTabSet(b.dataset.pt);
  };
  $("calp").onclick = function () {
    AG.calM--;
    if (AG.calM < 0) {
      AG.calM = 11;
      AG.calY--;
    }
    holR();
  };
  $("caln").onclick = function () {
    AG.calM++;
    if (AG.calM > 11) {
      AG.calM = 0;
      AG.calY++;
    }
    holR();
  };
  $("hollist").onclick = function (e) {
    var b = e.target.closest("[data-hd]");
    if (!b) return;
    ask("Delete this entry?", { ok: "Delete" }, function () {
      AG.sb
        .from("holidays")
        .delete()
        .eq("id", b.dataset.hd)
        .then(function (r) {
          if (r.error) toast("Could not delete.");
          holLoad();
        });
    });
  };
  $("holf").onclick = function (e) {
    var b = e.target.closest("button");
    if (!b) return;
    if (b.id === "hfa") {
      var f = $("hff").value,
        t = $("hft").value || f,
        w = $("hfw").value,
        k = $("hfk").value;
      if (!f) {
        toast("Choose the date.");
        return;
      }
      if (t < f) {
        toast("'To' date is before 'From'.");
        return;
      }
      AG.sb
        .from("holidays")
        .insert({
          user_id: w || null,
          day_from: f,
          day_to: t,
          kind: w ? (k === "holiday" ? "leave" : k) : "holiday",
          note: $("hfn").value.trim()
        })
        .then(function (r) {
          if (r.error) {
            toast("Could not save: " + r.error.message);
            return;
          }
          $("hfn").value = "";
          holLoad();
        });
    }
    if (b.id === "hfit") {
      var y = AG.calY,
        have = {};
      AG.hols.forEach(function (h) {
        if (!h.user_id) have[h.day_from] = 1;
      });
      var rows = itHols(y)
        .filter(function (x) {
          return !have[x[0]];
        })
        .map(function (x) {
          return { user_id: null, day_from: x[0], day_to: x[0], kind: "holiday", note: x[1] };
        });
      if (!rows.length) {
        toast("Italy holidays for " + y + " are already added.");
        return;
      }
      AG.sb
        .from("holidays")
        .insert(rows)
        .then(function (r) {
          if (r.error) {
            toast("Could not save: " + r.error.message);
            return;
          }
          toast(rows.length + " holidays added for " + y);
          holLoad();
        });
    }
  };
  $("pfdlg").addEventListener("click", function (e) {
    if (e.target === $("pfdlg")) $("pfdlg").close();
  });
}

export function init3() {
  AG.tcOpen = false;
  AG.tcMsgs = [];
  AG.tcCh = null;
  AG.tcCur = "group";
  AG.tcLast = 0;
  AG.tcSeen = {};
  try {
    AG.tcSeen = JSON.parse(lsg("ag_tc2") || "{}");
  } catch (e) {}
  AG.tcInit = +lsg("ag_tc_init") || 0;
  if (!AG.tcInit) {
    AG.tcInit = Date.now();
    try {
      localStorage.setItem("ag_tc_init", String(AG.tcInit));
    } catch (e) {}
  }
  AG.tcG = null;
  try {
    AG.tcG = JSON.parse(lsg("ag_tcw") || "null");
  } catch (e) {}
  $("tcwh").onpointerdown = function (e) {
    if (e.target.closest("button")) return;
    tcDrag(e, "move");
  };
  $("tcw").querySelector(".tcg1").onpointerdown = function (e) {
    tcDrag(e, "tl");
  };
  $("tcw").querySelector(".tcg2").onpointerdown = function (e) {
    tcDrag(e, "br");
  };
  $("tcwh").ondblclick = function () {
    AG.tcG = null;
    try {
      localStorage.removeItem("ag_tcw");
    } catch (e) {}
    tcApply();
  };
  window.addEventListener("resize", function () {
    if (AG.tcG) tcApply();
  });
  AG.tcLay = lsg("ag_tcl") || "l";
  $("tclay").onclick = function () {
    AG.tcLay = TCL[(TCL.indexOf(AG.tcLay) + 1) % TCL.length];
    try {
      localStorage.setItem("ag_tcl", AG.tcLay);
    } catch (e) {}
    tcLayR();
    toast(TCLN[AG.tcLay]);
  };
  $("tcsel").onchange = function () {
    AG.tcCur = this.value;
    tcR();
    tcMark();
  };
  tcLayR();
  $("tcmin").onclick = function () {
    tcToggle(false);
  };
  $("tcs").onclick = tcSend;
  $("tci").onkeydown = function (e) {
    if (e.key === "Enter") tcSend();
  };
  $("tcl").onclick = function (e) {
    var c = e.target.closest("[data-tck]");
    if (!c) return;
    AG.tcCur = c.dataset.tck;
    tcR();
    tcMark();
    $("tci").focus();
  };
  $("tcm").onclick = function (e) {
    var b = e.target.closest("[data-tcd]");
    if (!b) return;
    AG.sb
      .from("team_messages")
      .delete()
      .eq("id", b.dataset.tcd)
      .then(function () {
        tcLoad();
      });
  };
}

export function init4() {
  $("vd").oninput = function (e) {
    var t = e.target;
    if (t.dataset && t.dataset.fk) {
      var id = t.dataset.fk,
        c = +$("fc_" + id).value || 0,
        sp = +$("fs_" + id).value || 0;
      $("fp_" + id).textContent = (sp - c).toFixed(2);
    }
  };
  $("nu-b").onclick = function () {
    var n = $("nu-n").value.trim(),
      em0 = $("nu-e").value.trim(),
      em = toEm(em0),
      pw = $("nu-p").value,
      m = $("nu-m");
    if (!n || !em0 || pw.length < 8) {
      m.textContent = "Enter name, login ID and a password of at least 8 characters.";
      return;
    }
    if (em0.indexOf("@") < 0 && !/^[A-Za-z0-9._-]{2,}$/.test(em0)) {
      m.textContent = "Login ID can only have letters, numbers, dot, dash, underscore (no spaces).";
      return;
    }
    $("nu-b").disabled = true;
    m.textContent = "Creating...";
    AG.sb.rpc("create_staff", { p_email: em, p_password: pw, p_name: n, p_role: $("nu-r").value }).then(function (x) {
      $("nu-b").disabled = false;
      if (x.error) {
        m.textContent = "Could not create: " + x.error.message;
        return;
      }
      m.textContent = "Created. Login ID: " + em0 + "   Password: " + pw;
      $("nu-n").value = $("nu-e").value = $("nu-p").value = "";
      loadProfiles();
    });
  };
  $("teamb").onclick = function (e) {
    var pb = e.target.closest("[data-tp]");
    if (pb) {
      var pw = pb.closest("tr").querySelector(".tp").value;
      if (pw.length < 8) {
        toast("Password needs at least 8 characters.");
        return;
      }
      AG.sb.rpc("set_staff_password", { p_id: pb.dataset.tp, p_password: pw }).then(function (x) {
        toast(x.error ? "Could not change: " + x.error.message : "Password changed.");
        if (!x.error) pb.closest("tr").querySelector(".tp").value = "";
      });
      return;
    }
    var b = e.target.closest("[data-ts]");
    if (!b) return;
    var r = b.closest("tr"),
      id = b.dataset.ts,
      role = r.querySelector(".tr").value,
      act = r.querySelector(".ta").checked,
      nm = r.querySelector(".tn").value.trim(),
      cd = r.querySelector(".tc").value.trim().toUpperCase();
    if (id === AG.me && (role !== "admin" || !act)) {
      toast("You cannot remove your own admin access.");
      return;
    }
    AG.sb
      .from("profiles")
      .update({ full_name: nm, code: cd || null, role: role, active: act })
      .eq("id", id)
      .select()
      .then(function (x) {
        if (x.error && String(x.error.message).indexOf("duplicate") > -1) {
          toast("This code is already used by someone else.");
          return;
        }
        if (x.error || !x.data || !x.data.length) toast("Could not save. Only an admin can change this.");
        else {
          toast("Saved.");
          loadProfiles();
        }
      });
  };
}
