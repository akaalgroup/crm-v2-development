// settings.js  (generated from the original single-file CRM; see REFACTOR-MAP.md)
import { AG } from "./state.js";
import { $, SC, STS, esc, sc } from "./utils.js";
import { toast } from "./components/toast.js";
import { ask } from "./components/modal.js";
import { lsg } from "./services/storage.js";
import { render } from "./leads.js";
import { STN } from "./ai.js";
import { syncChips } from "./navigation.js";
import { loadLeads } from "./services/api.js";

function laySave() {
  try {
    localStorage.setItem("ag_lay", JSON.stringify(AG.LAY));
  } catch (e) {}
}

function layOrder(ids, saved) {
  var o = saved.filter(function (x) {
    return ids.indexOf(x) > -1;
  });
  ids.forEach(function (x) {
    if (o.indexOf(x) < 0) o.push(x);
  });
  return o;
}

function bname(id) {
  if (id === "__inbox") return "New query";
  var r = id;
  AG.BCOL.forEach(function (c, i) {
    if (i && c[1] === id) r = c[0];
  });
  return r;
}

function ebarR() {
  var el = $("ebar");
  if (!el) return;
  el.hidden = !AG.layEdit;
  if (!AG.layEdit) return;
  var h =
    "<span><b>Customize:</b> drag the yellow tag to move a box · pull the yellow bar on the right edge to resize · × hides it.</span>";
  AG.LAY.hide.forEach(function (id) {
    h += '<button class="chip" data-lu="c:' + esc(id) + '">+ ' + esc(bname(id)) + "</button>";
  });
  AG.LAY.khide.forEach(function (id) {
    h += '<button class="chip" data-lu="k:' + esc(id) + '">+ ' + esc(id) + "</button>";
  });
  h += '<button class="btn s rs" data-lr="1">Reset</button><button class="btn s" data-ld="1" style="margin-left:6px">Done</button>';
  el.innerHTML = h;
}

export function layApplyBoard() {
  var b = $("board");
  if (!b) return;
  var cols = [].slice.call(b.querySelectorAll(".bcol")),
    ids = cols.map(function (c) {
      return c.dataset.col;
    }),
    ord = layOrder(ids, AG.LAY.order);
  ord.forEach(function (id) {
    var c = cols.filter(function (x) {
      return x.dataset.col === id;
    })[0];
    if (!c) return;
    if (AG.LAY.hide.indexOf(id) > -1) {
      c.remove();
      return;
    }
    b.appendChild(c);
    if (window.innerWidth > 760 && AG.LAY.width[id]) {
      c.style.flex = "0 0 " + AG.LAY.width[id] + "px";
      c.style.width = AG.LAY.width[id] + "px";
    }
    var bh = c.querySelector(".bh");
    if (bh && !c.querySelector(".egrip")) {
      c.insertAdjacentHTML(
        "afterbegin",
        '<span class="egrip" data-gr="c" title="Drag to move">☰ move</span><button class="eclose" data-lh="c:' +
          esc(id) +
          '" title="Hide this box">×</button><i class="cres" data-rs="' +
          esc(id) +
          '"></i>'
      );
    }
  });
  b.classList.toggle("editing", AG.layEdit);
}

export function layApplyKpi() {
  var k = $("kpis");
  if (!k) return;
  var els = [].slice.call(k.querySelectorAll(".kp")),
    ids = els.map(function (e) {
      return e.dataset.kid;
    }),
    ord = layOrder(ids, AG.LAY.korder);
  ord.forEach(function (id) {
    var e = els.filter(function (x) {
      return x.dataset.kid === id;
    })[0];
    if (!e) return;
    if (AG.LAY.khide.indexOf(id) > -1) {
      e.remove();
      return;
    }
    k.appendChild(e);
    if (!e.querySelector(".egrip"))
      e.insertAdjacentHTML(
        "afterbegin",
        '<span class="egrip" data-gr="k" title="Drag to move">☰ move</span><button class="eclose" data-lh="k:' +
          esc(id) +
          '" title="Hide this box">×</button>'
      );
  });
  k.classList.toggle("editing", AG.layEdit);
}

function layReorder(e, kind) {
  var item = e.target.closest(kind === "c" ? ".bcol" : ".kp");
  if (!item) return;
  e.preventDefault();
  var cont = item.parentNode,
    sel = kind === "c" ? ".bcol" : ".kp";
  item.classList.add("dmv");
  var tgt = null;
  function mv(ev) {
    var el = document.elementFromPoint(ev.clientX, ev.clientY),
      t = el && el.closest(sel);
    cont.querySelectorAll(".dtg").forEach(function (x) {
      x.classList.remove("dtg");
    });
    tgt = t && t !== item && t.parentNode === cont ? t : null;
    if (tgt) tgt.classList.add("dtg");
  }
  function up() {
    document.removeEventListener("pointermove", mv);
    document.removeEventListener("pointerup", up);
    item.classList.remove("dmv");
    cont.querySelectorAll(".dtg").forEach(function (x) {
      x.classList.remove("dtg");
    });
    if (tgt) {
      var r = tgt.getBoundingClientRect();
      var before = kind === "c" ? event && 0 : 0;
      var nodes = [].slice.call(cont.querySelectorAll(sel)),
        ti = nodes.indexOf(tgt),
        ii = nodes.indexOf(item);
      if (ii < ti) tgt.parentNode.insertBefore(item, tgt.nextSibling);
      else tgt.parentNode.insertBefore(item, tgt);
      var ids = [].slice.call(cont.querySelectorAll(sel)).map(function (x) {
        return kind === "c" ? x.dataset.col : x.dataset.kid;
      });
      if (kind === "c") AG.LAY.order = ids;
      else AG.LAY.korder = ids;
      laySave();
    }
  }
  document.addEventListener("pointermove", mv);
  document.addEventListener("pointerup", up);
}

function layResize(e, id) {
  var col = e.target.closest(".bcol");
  if (!col) return;
  e.preventDefault();
  var sx = e.clientX,
    w0 = col.getBoundingClientRect().width;
  function mv(ev) {
    var w = Math.round(Math.min(720, Math.max(200, w0 + ev.clientX - sx)));
    col.style.flex = "0 0 " + w + "px";
    col.style.width = w + "px";
    AG.LAY.width[id] = w;
  }
  function up() {
    document.removeEventListener("pointermove", mv);
    document.removeEventListener("pointerup", up);
    laySave();
  }
  document.addEventListener("pointermove", mv);
  document.addEventListener("pointerup", up);
}

function layToggle(on) {
  AG.layEdit = on === undefined ? !AG.layEdit : on;
  $("v-board").classList.toggle("editing", AG.layEdit);
  $("cust").textContent = AG.layEdit ? "✓ Done" : "⚙ Customize";
  ebarR();
  render();
}

function layAct(e) {
  var t = e.target;
  var rs = t.closest && t.closest("[data-rs]");
  if (rs && AG.layEdit) {
    layResize(e, rs.dataset.rs);
    return true;
  }
  var gr = t.closest && t.closest("[data-gr]");
  if (gr && AG.layEdit) {
    layReorder(e, gr.dataset.gr);
    return true;
  }
  return false;
}

function themeR() {
  var m = lsg("ag_theme") || "light",
    a = lsg("ag_accent") || "",
    r = document.documentElement;
  r.setAttribute("data-tone", lsg("ag_tone") || "warm");
  r.removeAttribute("data-theme");
  r.removeAttribute("data-shade");
  if (m === "light" || m === "dark") r.setAttribute("data-theme", m);
  if (m === "black") {
    r.setAttribute("data-theme", "dark");
    r.setAttribute("data-shade", "black");
  }
  if (a) r.setAttribute("data-accent", a);
  else r.removeAttribute("data-accent");
  document.querySelectorAll("#thm button").forEach(function (b) {
    b.classList.toggle("on", b.dataset.th === m);
  });
  var tn = m === "dark" || m === "black" ? "dark" : lsg("ag_tone") || "warm";
  document.querySelectorAll("#tone button").forEach(function (b) {
    b.classList.toggle("on", b.dataset.tn === tn);
  });
  document.querySelectorAll("#thc button").forEach(function (b) {
    b.classList.toggle("on", b.dataset.ac === a);
  });
  try {
    var c = getComputedStyle(r).getPropertyValue("--nav").trim();
    var mt = document.querySelector('meta[name="theme-color"]');
    if (mt && c) mt.setAttribute("content", c);
  } catch (e) {}
}

const CFGK = "ag_cfg";

function cfgClean(c) {
  c = c || {};
  var st = [],
    seen = {};
  (c.stages || []).forEach(function (s) {
    var n = String((s && s.n) || "")
      .replace(/[<>"'&]/g, "")
      .trim()
      .slice(0, 28);
    if (!n || seen[n.toLowerCase()]) return;
    seen[n.toLowerCase()] = 1;
    st.push({ n: n, c: /^#[0-9a-fA-F]{6}$/.test(s.c) ? s.c : "#8b5cf6" });
  });
  var cols = null;
  if (c.cols && c.cols.length) {
    cols = [];
    c.cols.forEach(function (x) {
      if (!x || !x.k) return;
      cols.push({
        k: String(x.k).slice(0, 40),
        t: String(x.t || x.k)
          .replace(/[<>"'&]/g, "")
          .slice(0, 28),
        c: /^#[0-9a-fA-F]{6}$/.test(x.c) ? x.c : null,
        h: !!x.h,
        cu: !!x.cu
      });
    });
  }
  return { stages: st, cols: cols };
}

function defCols() {
  return AG.BCOL_DEF.slice(1).map(function (c) {
    return { k: c[1], t: c[0], c: BCLR[c[1]] || "#64748b", h: false, cu: false };
  });
}

function curCols() {
  var d = defCols(),
    cs = AG.CFG.cols;
  if (!cs) return d;
  var out = [],
    have = {};
  cs.forEach(function (x) {
    var base = d.filter(function (y) {
      return y.k === x.k;
    })[0];
    if (
      base ||
      (x.cu &&
        AG.CFG.stages.some(function (s) {
          return s.n === x.k;
        }))
    ) {
      have[x.k] = 1;
      out.push({ k: x.k, t: x.t || (base && base.t) || x.k, c: x.c || (base && base.c) || "#8b5cf6", h: !!x.h, cu: !base });
    }
  });
  d.forEach(function (y) {
    if (!have[y.k]) out.push(y);
  });
  return out;
}

function applyCfg() {
  AG.CFG.stages.forEach(function (s) {
    if (STS.indexOf(s.n) < 0) STS.push(s.n);
    SC[s.n] = s.c;
    BCLR[s.n] = s.c;
    STN[s.n] = s.n;
    [
      ["fst", 1],
      ["f", 1]
    ].forEach(function (p) {
      var el = $(p[0]);
      if (
        el &&
        ![].some.call(el.options, function (o) {
          return o.value === s.n || o.text === s.n;
        })
      ) {
        var o = document.createElement("option");
        o.textContent = s.n;
        el.appendChild(o);
      }
    });
  });
  var cs = curCols();
  cs.forEach(function (c) {
    BCLR[c.k] = c.c;
  });
  AG.BCOL = [AG.BCOL_DEF[0]].concat(
    cs
      .filter(function (c) {
        return !c.h;
      })
      .map(function (c) {
        var base = AG.BCOL_DEF.filter(function (b) {
          return b[1] === c.k;
        })[0];
        return [c.t, c.k, base ? base[2] : [c.k]];
      })
  );
  var chips = $("chips");
  if (chips) {
    var cur = $("f") ? $("f").value : "";
    chips.innerHTML =
      '<button data-c="">All</button>' +
      AG.BCOL.slice(1)
        .map(function (c) {
          return '<button data-c="' + esc(c[1]) + '">' + esc(c[0]) + "</button>";
        })
        .join("");
    syncChips();
  }
  if (!AG.cfgStyle) {
    AG.cfgStyle = document.createElement("style");
    document.head.appendChild(AG.cfgStyle);
  }
  AG.cfgStyle.textContent = AG.CFG.stages
    .map(function (s) {
      return ".tag." + sc(s.n) + "{background:" + s.c + "1f;border-color:" + s.c + "66;color:" + s.c + "}";
    })
    .join("\n");
}

export function cfgLoad(force) {
  if (!AG.sb || !AG.profile) return Promise.resolve();
  if (!force && Date.now() - AG.cfgAt < 60000) return Promise.resolve();
  AG.cfgAt = Date.now();
  return AG.sb
    .rpc("crm_cfg_get")
    .then(function (r) {
      if (r.error || !r.data) return;
      var c;
      try {
        c = cfgClean(JSON.parse(r.data));
      } catch (e) {
        return;
      }
      var same = JSON.stringify(c) === JSON.stringify(AG.CFG);
      if (same) return;
      var newSt = c.stages.some(function (s) {
        return STS.indexOf(s.n) < 0;
      });
      AG.CFG = c;
      try {
        localStorage.setItem(CFGK, JSON.stringify(c));
      } catch (e) {}
      applyCfg();
      if (newSt) loadLeads();
      else render();
    })
    .catch(function () {});
}

const BCSUG = ["OTP received", "Documents received", "Passport details", "Waiting payment", "Refund", "Visa file"];

function bcOpen() {
  $("umenu").hidden = true;
  AG.bcDraft = {
    stages: JSON.parse(JSON.stringify(AG.CFG.stages)),
    cols: curCols().map(function (c) {
      return Object.assign({}, c);
    })
  };
  bcR();
  $("bcdlg").showModal();
}

function bcR() {
  var d = AG.bcDraft,
    n = d.cols.length;
  $("bclist").innerHTML =
    '<div class="m" style="padding:6px 0;color:var(--mut)">First tab "New query" always stays (after "All messages"). Your columns:</div>' +
    d.cols
      .map(function (c, i) {
        var base = AG.BCOL_DEF.filter(function (b) {
          return b[1] === c.k;
        })[0];
        return (
          '<div class="bcr" style="display:flex;align-items:center;gap:6px;padding:6px 0;border-bottom:1px solid var(--bd);flex-wrap:wrap' +
          (c.h ? ";opacity:.55" : "") +
          '"><input type="color" data-bcc="' +
          i +
          '" value="' +
          esc(c.c) +
          '" style="width:34px;height:30px;padding:1px"><input data-bct="' +
          i +
          '" value="' +
          esc(c.t) +
          '" maxlength="28" style="flex:1 1 140px;padding:6px 8px">' +
          '<button class="btn s" data-bcu="' +
          i +
          '"' +
          (i ? "" : " disabled") +
          ' title="Move left">&#9664;</button><button class="btn s" data-bcd="' +
          i +
          '"' +
          (i < n - 1 ? "" : " disabled") +
          ' title="Move right">&#9654;</button>' +
          '<button class="btn s" data-bch="' +
          i +
          '">' +
          (c.h ? "Show" : "Hide") +
          "</button>" +
          (c.cu ? '<button class="btn s" data-bcr="' + i + '" title="Delete this stage">Delete</button>' : "") +
          '<div class="m" style="flex-basis:100%;font-size:11.5px;color:var(--mut)">' +
          (base ? "Includes: " + esc(base[2].join(", ")) : "Your own stage") +
          "</div></div>"
        );
      })
      .join("");
  $("bcsug").innerHTML = BCSUG.filter(function (s) {
    return !d.stages.some(function (x) {
      return x.n.toLowerCase() === s.toLowerCase();
    });
  })
    .map(function (s) {
      return '<button class="btn s" data-bcs="' + esc(s) + '">+ ' + esc(s) + "</button>";
    })
    .join("");
}

function bcAdd(name, color) {
  name = String(name || "")
    .replace(/[<>"'&]/g, "")
    .trim()
    .slice(0, 28);
  if (name.length < 2) {
    toast("Write a stage name first.");
    return false;
  }
  if (
    STS.concat(
      AG.bcDraft.stages.map(function (s) {
        return s.n;
      })
    ).some(function (x) {
      return x.toLowerCase() === name.toLowerCase();
    })
  ) {
    toast("This stage already exists.");
    return false;
  }
  AG.bcDraft.stages.push({ n: name, c: color });
  AG.bcDraft.cols.push({ k: name, t: name, c: color, h: false, cu: true });
  bcR();
  return true;
}

export function initials(n) {
  return String(n || "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(function (w) {
      return w.charAt(0).toUpperCase();
    })
    .join("");
}

export function colOf(st) {
  for (var i = 0; i < AG.BCOL.length; i++) if (AG.BCOL[i][2].indexOf(st) > -1) return AG.BCOL[i][1];
  return "";
}

export const BCLR = {
  "Document Received": "#6366f1",
  "Follow-up": "#d946ef",
  "New query": "#3b82f6",
  "Quote Sent": "#0ea5e9",
  "Ready to Issue": "#f97316",
  "PNR created": "#f59e0b",
  "Payment to confirm": "#0891b2",
  Issued: "#10b981",
  "Payment received": "#059669",
  "Date Change": "#a855f7",
  Cancellation: "#ef4444",
  Refund: "#0e9aa7"
};

export function init() {
  AG.LAY = { order: [], width: {}, hide: [], korder: [], khide: [] };
  AG.layEdit = false;
  try {
    AG._l = JSON.parse(lsg("ag_lay") || "null");
    if (AG._l) AG.LAY = Object.assign(AG.LAY, AG._l);
  } catch (e) {}
  $("board").addEventListener("pointerdown", function (e) {
    layAct(e);
  });
  $("kpis").addEventListener("pointerdown", function (e) {
    layAct(e);
  });
  $("cust").onclick = function () {
    layToggle();
  };
  $("ebar").onclick = function (e) {
    var b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.ld) {
      layToggle(false);
      return;
    }
    if (b.dataset.lr) {
      AG.LAY = { order: [], width: {}, hide: [], korder: [], khide: [] };
      laySave();
      render();
      ebarR();
      return;
    }
    if (b.dataset.lu) {
      var p = b.dataset.lu.split(":"),
        id = p.slice(1).join(":"),
        a = p[0] === "c" ? AG.LAY.hide : AG.LAY.khide;
      var i = a.indexOf(id);
      if (i > -1) a.splice(i, 1);
      laySave();
      render();
      ebarR();
    }
  };
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-lh]");
    if (!b || !AG.layEdit) return;
    var p = b.dataset.lh.split(":"),
      id = p.slice(1).join(":"),
      a = p[0] === "c" ? AG.LAY.hide : AG.LAY.khide;
    if (a.indexOf(id) < 0) a.push(id);
    laySave();
    render();
    ebarR();
  });
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("#tone [data-tn]");
    if (!b) return;
    var t = b.dataset.tn;
    try {
      if (t === "dark") {
        localStorage.setItem("ag_theme", "dark");
      } else {
        localStorage.setItem("ag_theme", "light");
        localStorage.setItem("ag_tone", t);
      }
    } catch (x) {}
    themeR();
  });
  $("thmw").onclick = function (e) {
    e.stopPropagation();
    var b = e.target.closest("button");
    if (!b) return;
    try {
      if (b.dataset.th !== undefined) localStorage.setItem("ag_theme", b.dataset.th);
      if (b.dataset.ac !== undefined) localStorage.setItem("ag_accent", b.dataset.ac);
    } catch (x) {}
    themeR();
  };
  themeR();
}

export function init2() {
  AG.BCOL_DEF = null;
  AG.CFG = { stages: [], cols: null };
  AG.cfgStyle = null;
  AG.cfgAt = 0;
  try {
    AG._c = JSON.parse(lsg(CFGK) || "null");
    if (AG._c && typeof AG._c === "object") AG.CFG = { stages: AG._c.stages || [], cols: AG._c.cols || null };
  } catch (e) {}
  AG.bcDraft = null;
  $("mbc").onclick = bcOpen;
  $("bcb").onclick = bcOpen;
  $("bcx").onclick = $("bccx").onclick = function () {
    $("bcdlg").close();
  };
  $("bcadd").onclick = function () {
    if (bcAdd($("bcn").value, $("bcc").value)) $("bcn").value = "";
  };
  $("bcdlg").addEventListener("input", function (e) {
    var t = e.target;
    if (t.dataset.bct !== undefined) AG.bcDraft.cols[+t.dataset.bct].t = t.value;
    if (t.dataset.bcc !== undefined) {
      var c = AG.bcDraft.cols[+t.dataset.bcc];
      c.c = t.value;
      var s = AG.bcDraft.stages.filter(function (x) {
        return x.n === c.k;
      })[0];
      if (s) s.c = t.value;
    }
  });
  $("bcdlg").addEventListener("click", function (e) {
    if (e.target === $("bcdlg")) {
      $("bcdlg").close();
      return;
    }
    var b = e.target.closest("button");
    if (!b || !AG.bcDraft) return;
    var d = AG.bcDraft,
      i;
    if (b.dataset.bcs) {
      bcAdd(b.dataset.bcs, "#8b5cf6");
      return;
    }
    if (b.dataset.bcu !== undefined) {
      i = +b.dataset.bcu;
      if (i > 0) {
        var x = d.cols.splice(i, 1)[0];
        d.cols.splice(i - 1, 0, x);
      }
      bcR();
      return;
    }
    if (b.dataset.bcd !== undefined) {
      i = +b.dataset.bcd;
      if (i < d.cols.length - 1) {
        var y = d.cols.splice(i, 1)[0];
        d.cols.splice(i + 1, 0, y);
      }
      bcR();
      return;
    }
    if (b.dataset.bch !== undefined) {
      i = +b.dataset.bch;
      d.cols[i].h = !d.cols[i].h;
      bcR();
      return;
    }
    if (b.dataset.bcr !== undefined) {
      i = +b.dataset.bcr;
      var cn = d.cols[i].k;
      ask(
        'Delete the stage "' + cn + '"? Clients that are in it will show as "New query" until you move them.',
        { ok: "Delete" },
        function () {
          d.stages = d.stages.filter(function (s) {
            return s.n !== cn;
          });
          d.cols = d.cols.filter(function (c) {
            return c.k !== cn;
          });
          bcR();
        }
      );
    }
  });
  $("bcrs").onclick = function () {
    ask("Go back to the standard board? Your own stages are removed from the board.", { ok: "Back to standard" }, function () {
      AG.bcDraft = { stages: [], cols: defCols() };
      bcR();
    });
  };
  $("bcsv").onclick = function () {
    var d = AG.bcDraft;
    if (!d || !AG.sb) return;
    var out = cfgClean({
      stages: d.stages,
      cols: d.cols.map(function (c) {
        return { k: c.k, t: c.t, c: c.c, h: c.h, cu: c.cu };
      })
    });
    $("bcsv").disabled = true;
    AG.sb.rpc("crm_cfg_set", { p_val: JSON.stringify(out) }).then(function (r) {
      $("bcsv").disabled = false;
      if (r.error) {
        toast("Could not save: " + (r.error.message || "run board-setup.sql in Supabase first"));
        return;
      }
      var removed = STS.filter(function (s) {
        return (
          AG.CFG.stages.some(function (x) {
            return x.n === s;
          }) &&
          !out.stages.some(function (x) {
            return x.n === s;
          })
        );
      });
      removed.forEach(function (s) {
        STS.splice(STS.indexOf(s), 1);
      });
      AG.CFG = out;
      try {
        localStorage.setItem(CFGK, JSON.stringify(out));
      } catch (e) {}
      applyCfg();
      $("bcdlg").close();
      toast("Board saved for everybody.");
      loadLeads();
    });
  };
  AG.BCOL = [
    ["New query", "New query", ["New query", "Missed Call"]],
    ["Quote sent", "Quote Sent", ["Quote Sent", "Waiting client"]],
    ["PNR created", "PNR created", ["PNR created", "PNR Hold", "VOID / issue"]],
    ["Ready to issue", "Ready to Issue", ["Ready to Issue"]],
    ["Payment to confirm", "Payment to confirm", ["Payment to confirm"]],
    ["Ticket issued", "Issued", ["Issued", "Ticket Issued"]],
    ["Payment received", "Payment received", ["Payment received"]],
    ["Follow-up", "Follow-up", ["Follow-up"]],
    ["Document received", "Document Received", ["Document Received"]],
    ["Date change", "Date Change", ["Date Change"]],
    ["Cancellation", "Cancellation", ["Cancellation"]],
    ["Refund", "Refund", ["Refund"]]
  ];
  AG.BCOL_DEF = AG.BCOL.slice();
  try {
    applyCfg();
  } catch (e) {
    console.error("cfg", e);
  }
}
