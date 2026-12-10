// zadarma.js  (generated from the original single-file CRM; see REFACTOR-MAP.md)
import { AG } from "./state.js";
import { esc } from "./utils.js";
import { toast } from "./components/toast.js";
import { render } from "./leads.js";
import { hm } from "./whatsapp.js";

const ZDS = { ch: null };

function zdApi(name, body) {
  return AG.sb.auth.getSession().then(function (r) {
    var t = r && r.data && r.data.session && r.data.session.access_token;
    return fetch(String(window.WA_API_BASE || "").replace(/\/$/, "") + "/api/" + name, {
      method: body ? "POST" : "GET",
      headers: { Authorization: "Bearer " + t, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined
    }).then(function (x) {
      return x.json();
    });
  });
}

export function zdInit() {
  if (!AG.sb || ZDS.ch) return;
  zdLoad();
  try {
    ZDS.ch = AG.sb
      .channel("zd-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "call_logs" }, function (p) {
        var r = p.new;
        if (!r || !r.pbx_call_id) return;
        var o = AG.ZDC[r.pbx_call_id];
        AG.ZDC[r.pbx_call_id] = r;
        if (!o || o.status !== r.status || o.recording_url !== r.recording_url || o.lead_id !== r.lead_id || o.summary !== r.summary)
          render();
      })
      .subscribe();
  } catch (e) {}
}

export function zdReset() {
  try {
    if (ZDS.ch && AG.sb) AG.sb.removeChannel(ZDS.ch);
  } catch (e) {}
  ZDS.ch = null;
  AG.ZDC = {};
}

function zdLoad() {
  AG.sb
    .from("call_logs")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(500)
    .then(function (r) {
      if (r.error) return;
      AG.ZDC = {};
      (r.data || []).forEach(function (x) {
        AG.ZDC[x.pbx_call_id] = x;
      });
      render();
    });
}

function zdDur(s) {
  s = Math.max(0, Math.round(s || 0));
  return Math.floor(s / 60) + ":" + ("0" + (s % 60)).slice(-2);
}

export function zdCard(n, t) {
  var c = AG.ZDC[String(n.wa).slice(3)];
  if (!c) return '<div class="zcard"><span>' + esc(n.text) + '</span><span class="zt">' + esc(hm(t)) + "</span></div>";
  var inb = c.direction === "inbound",
    ans = c.status === "answered",
    lab = inb ? "Incoming call" : ans ? "Outgoing call" : "No answer",
    au = "";
  if (c.recording_url && (!c.recording_until || Date.parse(c.recording_until) > Date.now()))
    au = '<audio controls preload="none" src="' + esc(c.recording_url) + '"></audio>';
  else if (c.call_id_with_rec)
    au = '<button type="button" class="btn s" data-zrec="' + esc(c.pbx_call_id) + '">&#9654; Load recording</button>';
  return (
    '<div class="zcard' +
    (!ans && inb ? " miss" : !ans ? " na" : "") +
    '"><span>' +
    (inb ? "&#8601;" : "&#8599;") +
    "</span><b>" +
    lab +
    "</b>" +
    (!ans && inb ? '<span class="zm">Missed</span>' : "") +
    (ans && c.duration_sec ? "<span>" + zdDur(c.duration_sec) + "</span>" : "") +
    (c.extension ? '<span class="zx2" title="Handled by extension">Ext ' + esc(c.extension) + "</span>" : "") +
    '<span class="zt">' +
    esc(hm(t)) +
    "</span>" +
    au +
    (c.summary ? '<div class="zsum">\ud83d\udcdd ' + esc(c.summary).replace(/\n/g, "<br>") + "</div>" : "") +
    "</div>"
  );
}

export function init() {
  AG.ZDC = {};
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-zrec]");
    if (!b) return;
    zdApi("zadarma-actions", { action: "record", pbx_call_id: b.dataset.zrec })
      .then(function (d) {
        if (!d || !d.ok) {
          toast("Recording: " + ((d && d.error) || "not ready yet, try again in a minute"));
          return;
        }
        var c = AG.ZDC[b.dataset.zrec];
        if (c) {
          c.recording_url = d.url;
          c.recording_until = new Date(Date.now() + 36e5).toISOString();
        }
        render();
      })
      .catch(function () {
        toast("Could not load the recording");
      });
  });
}
