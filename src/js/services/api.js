// services/api.js  (generated from the original single-file CRM; see REFACTOR-MAP.md)
import { AG } from "../state.js";
import { $, esc, ns } from "../utils.js";
import { toast } from "../components/toast.js";
import { signImgs } from "./storage.js";
import { render } from "../leads.js";
import { binCount, binR, loadNotif, remCheck, waAlerts } from "../notifications.js";
import { tcLoad, teamR } from "../employees.js";
import { dbErr, lat } from "./logger.js";
import { cfgLoad } from "../settings.js";
import { rtDoc } from "../documents.js";
import { regLoad } from "../ticketing.js";

const tmr = {};

function mapLead(r) {
  var x = Object.assign({}, r.data || {});
  x.id = r.id;
  x.created = Date.parse(r.created_at) || 0;
  x.upd = Date.parse(r.updated_at) || 0;
  x.by = r.updated_by;
  x.cby = r.created_by;
  x.status = ns(x.status);
  x.qAt = Date.parse(r.quoted_at) || 0;
  x.fuDue = Date.parse(r.followup_due_at) || 0;
  x.fuN = r.followup_count || 0;
  x.sug = r.suggested_followup || "";
  x.fuLang = r.followup_lang || "";
  return x;
}

function mapNote(r) {
  return {
    id: r.id,
    leadId: r.lead_id,
    text: r.text || "",
    img: r.image || null,
    mt: r.media_type || null,
    mime: r.mime_type || "",
    fn: r.file_name || "",
    at: Date.parse(r.created_at) || 0,
    by: r.created_by,
    wa: r.wa_id || "",
    rc: Date.parse(r.recv_at) || 0,
    st: r.wa_status || "",
    rt: r.reply_to || "",
    qt: r.quote_text || "",
    rx: r.reactions || null,
    mty: r.msg_type || ""
  };
}

function strip(d) {
  var o = Object.assign({}, d);
  ["id", "created", "upd", "by", "cby", "qAt", "fuDue", "fuN", "sug", "fuLang"].forEach(function (k) {
    delete o[k];
  });
  return o;
}

const LEADCOLS =
  "id,data,created_at,updated_at,updated_by,created_by,quoted_at,followup_due_at,followup_count,suggested_followup,followup_lang";

const NOTECOLS =
  "id,lead_id,text,image,media_type,mime_type,file_name,created_at,created_by,wa_id,recv_at,prov_at,wa_status,reply_to,quote_text,reactions,msg_type";

export function fetchAll(tbl, cols) {
  var out = [],
    step = 1000,
    c = cols || "*";
  return (function next(from) {
    return AG.sb
      .from(tbl)
      .select(c)
      .order("created_at", { ascending: false })
      .range(from, from + step - 1)
      .then(function (r) {
        if (r.error) {
          if (c !== "*") {
            c = "*";
            out = [];
            return next(0);
          }
          throw r.error;
        }
        out = out.concat(r.data);
        return r.data.length === step ? next(from + step) : out;
      });
  })(0);
}

export const LAT = [];

export function loadLeads() {
  return fetchAll("leads", LEADCOLS)
    .then(function (rows) {
      AG.leads = rows.map(mapLead);
      render();
    })
    .catch(function (e) {
      $("note").textContent = "Could not load leads: " + dbErr(e);
    });
}

function loadNotes() {
  return fetchAll("lead_notes", NOTECOLS)
    .then(function (rows) {
      var nn = rows.map(mapNote),
        keep = AG.notesAll.filter(function (n) {
          return (
            n.tmp &&
            !(
              n.wa &&
              nn.some(function (x) {
                return x.wa === n.wa;
              })
            )
          );
        });
      AG.notesAll = nn.concat(keep);
      waAlerts(AG.notesAll);
      render();
      signImgs();
    })
    .catch(function () {});
}

function rtNote(p) {
  var ev = p.eventType,
    r = p.new;
  if (ev === "DELETE") {
    var did = p.old && p.old.id;
    if (!did) {
      later("n", AG.loadNotes);
      return;
    }
    AG.notesAll = AG.notesAll.filter(function (n) {
      return n.id !== did;
    });
    render();
    return;
  }
  if (!r || r.text === undefined || r.lead_id === undefined) {
    later("n", AG.loadNotes);
    return;
  }
  var n = mapNote(r),
    k = -1;
  AG.notesAll.forEach(function (x, i) {
    if (x.id === n.id) k = i;
  });
  if (ev === "INSERT" && k < 0) {
    if (n.wa)
      AG.notesAll = AG.notesAll.filter(function (x) {
        return !(x.tmp && x.wa === n.wa);
      });
    AG.notesAll.push(n);
    if (String(n.text).indexOf("WhatsApp \u2199") === 0)
      lat(
        "INBOUND message on screen",
        Date.now() - n.at,
        "saved in DB -> screen" + (n.rc ? " | webhook received -> screen " + (Date.now() - n.rc) + "ms" : "")
      );
  } else if (k > -1) AG.notesAll[k] = n;
  else AG.notesAll.push(n);
  waAlerts(AG.notesAll);
  render();
  signImgs();
}

function rtLead(p) {
  var ev = p.eventType,
    r = p.new;
  if (ev === "DELETE") {
    var did = p.old && p.old.id;
    if (!did) {
      later("l", loadLeads);
      return;
    }
    AG.leads = AG.leads.filter(function (x) {
      return x.id !== did;
    });
    render();
    return;
  }
  if (!r || r.data === undefined || r.created_at === undefined) {
    later("l", loadLeads);
    return;
  }
  var x = mapLead(r),
    k = -1;
  AG.leads.forEach(function (y, i) {
    if (y.id === x.id) k = i;
  });
  if (k > -1) AG.leads[k] = x;
  else AG.leads.push(x);
  if (x.autoStage && x.autoStage.at && Date.now() - x.autoStage.at < 20000)
    lat("AI/auto TAG on screen", Date.now() - x.autoStage.at, (x.autoStage.src || "") + " " + (x.autoStage.to || ""));
  render();
}

export function loadProfiles() {
  return AG.sb
    .from("profiles")
    .select("*")
    .order("full_name")
    .then(function (r) {
      if (r.error) return;
      AG.pls = r.data;
      AG.names = {};
      AG.pls.forEach(function (p) {
        AG.names[p.id] = p.full_name || p.email || "team member";
        if (p.id === AG.me && AG.profile) AG.profile.code = p.code;
      });
      if (AG.profile && $("who").textContent)
        $("who").textContent =
          AG.myName + (AG.profile.code ? " (" + AG.profile.code + ")" : "") + " \u00b7 " + (AG.isAdmin ? "Admin" : "Staff");
      render();
      teamR();
    });
}

export function loadFin() {
  if (!AG.isAdmin) {
    AG.fin = {};
    return Promise.resolve();
  }
  return AG.sb
    .from("lead_finance")
    .select("*")
    .then(function (r) {
      if (r.error) return;
      AG.fin = {};
      r.data.forEach(function (x) {
        AG.fin[x.lead_id] = x;
      });
      render();
    });
}

export function later(k, fn) {
  clearTimeout(tmr[k]);
  tmr[k] = setTimeout(fn, 250);
}

function ok(p) {
  return p.then(function (r) {
    if (r.error) throw r.error;
    return r.data;
  });
}

export function makeColl() {
  return {
    doc: function (id) {
      return {
        set: function (d) {
          return ok(AG.sb.from("leads").insert({ id: id, data: strip(d) })).then(function (x) {
            later("l", loadLeads);
            return x;
          });
        },
        update: function (u) {
          return ok(AG.sb.rpc("merge_lead", { p_id: id, p_patch: strip(u) })).then(function (x) {
            later("l", loadLeads);
            return x;
          });
        },
        delete: function () {
          return ok(AG.sb.from("leads").delete().eq("id", id).select()).then(function (x) {
            if (!x || !x.length) throw new Error("Only an admin can delete.");
            later("l", loadLeads);
            later("n", AG.loadNotes);
            later("f", loadFin);
            return x;
          });
        }
      };
    }
  };
}

export function makeNotes() {
  return {
    add: function (n) {
      return ok(AG.sb.from("lead_notes").insert({ lead_id: n.leadId, text: n.text || "", image: n.img || null })).then(function (x) {
        later("n", AG.loadNotes);
        return x;
      });
    },
    doc: function (id) {
      return {
        delete: function () {
          return ok(AG.sb.from("lead_notes").delete().eq("id", id).select()).then(function (x) {
            if (!x || !x.length) throw new Error("Only an admin can delete.");
            later("n", AG.loadNotes);
            return x;
          });
        }
      };
    }
  };
}

export function pfmt() {
  var t = 0;
  Object.keys(AG.fin).forEach(function (k) {
    t += +AG.fin[k].profit || 0;
  });
  return t.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function finBlock(l) {
  if (!AG.isAdmin) return "";
  var f = AG.fin[l.id] || {},
    c = +f.cost_price || 0,
    sp = +f.sell_price || 0,
    i = esc(l.id);
  return (
    '<div class="fin"><h4 style="margin:0 0 8px">Cost and profit <span class="m">(admin only)</span></h4><div class="g"><div><label>Cost price</label><input type="number" step="0.01" min="0" id="fc_' +
    i +
    '" data-fk="' +
    i +
    '" data-keep value="' +
    (c || "") +
    '"></div><div><label>Selling price</label><input type="number" step="0.01" min="0" id="fs_' +
    i +
    '" data-fk="' +
    i +
    '" data-keep value="' +
    (sp || "") +
    '"></div><div><label>Profit</label><b class="pf" id="fp_' +
    i +
    '">' +
    (sp - c).toFixed(2) +
    '</b></div></div><button class="btn s" style="margin-top:8px" data-fsv="' +
    i +
    '">Save prices</button></div>'
  );
}

export function saveFin(id) {
  var c = +$("fc_" + id).value || 0,
    sp = +$("fs_" + id).value || 0;
  ok(AG.sb.from("lead_finance").upsert({ lead_id: id, cost_price: c, sell_price: sp }))
    .then(function () {
      toast("Prices saved.");
      later("f", loadFin);
    })
    .catch(function (e) {
      toast("Could not save prices: " + dbErr(e));
    });
}

export function subscribe() {
  if (AG.rt) AG.sb.removeChannel(AG.rt);
  AG.rt = AG.sb
    .channel("crm")
    .on("postgres_changes", { event: "*", schema: "public", table: "leads" }, rtLead)
    .on("postgres_changes", { event: "*", schema: "public", table: "lead_notes" }, rtNote)
    .on("postgres_changes", { event: "*", schema: "public", table: "lead_finance" }, function () {
      later("f", loadFin);
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "lead_documents" }, rtDoc)
    .on("postgres_changes", { event: "*", schema: "public", table: "ticket_register" }, function () {
      later("reg", regLoad);
    })
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications" }, function (p) {
      if (p.new && p.new.user_id === AG.me) loadNotif();
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "recycle_bin" }, function () {
      if (AG.isAdmin) {
        binCount();
        if (!$("v-bin").hidden) binR();
      }
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "profiles" }, function () {
      later("p", loadProfiles);
    })
    .subscribe(function (s) {
      var was = AG.rtOk;
      AG.rtOk = s === "SUBSCRIBED";
      lat("realtime " + s);
      if (AG.rtOk && AG.rtSeen) {
        later("l", loadLeads);
        later("n", AG.loadNotes);
      }
      if (AG.rtOk) AG.rtSeen = true;
    });
}

function pollNow(force) {
  if (!AG.sb || !AG.coll || document.hidden) return;
  cfgLoad();
  tcLoad();
  remCheck();
  loadNotif();
  /* realtime is the main way; a full reload only when realtime is down, after being away, or every 5 minutes as a safety net */
  if (force === true ? Date.now() - AG.lastFull > 20000 : !AG.rtOk || Date.now() - AG.lastFull > 300000) {
    AG.lastFull = Date.now();
    later("l", loadLeads);
    later("n", AG.loadNotes);
  }
}

// functions that other modules wrap/replace at start-up live on the shared state object
AG.loadNotes = loadNotes;

export function init() {
  AG.sb = null;
  AG.profile = null;
  AG.myName = "";
  AG.pls = [];
  AG.fin = {};
  AG.rt = null;
  window.agLat = function () {
    try {
      console.table(LAT);
    } catch (e) {}
    return LAT;
  };
}

export function init2() {
  AG.rtOk = false;
  AG.rtSeen = false;
  AG.lastFull = Date.now();
  AG.pollT = null;
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) pollNow(true);
  });
  window.addEventListener("focus", function () {
    pollNow(true);
  });
  if (!AG.pollT) AG.pollT = setInterval(pollNow, 8000);
}
