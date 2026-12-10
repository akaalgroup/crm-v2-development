// documents.js  (generated from the original single-file CRM; see REFACTOR-MAP.md)
import { AG } from "./state.js";
import { $, esc } from "./utils.js";
import { cstat, render } from "./leads.js";
import { toast } from "./components/toast.js";
import { ask } from "./components/modal.js";
import { lsg } from "./services/storage.js";
import { MN } from "./reports.js";
import { copyTx } from "./vault.js";
import { fetchAll } from "./services/api.js";

const DOCCOLS =
  "id,lead_id,passenger_full_name,surname,given_names,passport_number,date_of_birth,passport_expiry,document_type,passport_expiry_warning,extracted_by,source_path,created_at";

function mapDoc(r) {
  return {
    id: r.id,
    leadId: r.lead_id,
    name: r.passenger_full_name || "",
    sn: r.surname || "",
    gn: r.given_names || "",
    no: r.passport_number || "",
    dob: r.date_of_birth || "",
    exp: r.passport_expiry || "",
    type: r.document_type || "",
    by: r.extracted_by || "",
    path: r.source_path || ""
  };
}

export function loadDocs() {
  return fetchAll("lead_documents", DOCCOLS)
    .then(function (rows) {
      AG.docs = rows.map(mapDoc);
      render();
      if ($("pdlg").open) pdR();
    })
    .catch(function () {
      AG.docs = [];
    });
}

export function rtDoc(p) {
  var ev = p.eventType,
    r = p.new;
  if (ev === "DELETE") {
    var did = p.old && p.old.id;
    if (!did) {
      loadDocs();
      return;
    }
    AG.docs = AG.docs.filter(function (d) {
      return d.id !== did;
    });
  } else if (r && r.lead_id) {
    var d = mapDoc(r),
      k = -1;
    AG.docs.forEach(function (x, i) {
      if (x.id === d.id) k = i;
    });
    if (k > -1) AG.docs[k] = d;
    else AG.docs.push(d);
  } else {
    loadDocs();
    return;
  }
  render();
  if ($("pdlg").open) pdR();
}

export function pdWarn(d) {
  if (!d.exp) return "";
  var e = new Date(d.exp + "T00:00:00"),
    n = new Date(),
    lim = new Date();
  lim.setMonth(lim.getMonth() + 6);
  return e < n ? "expired" : e < lim ? "soon" : "";
}

function pdBadge(d) {
  var w = pdWarn(d);
  return w === "expired"
    ? '<span class="pdw">Warning: Passport has expired!</span>'
    : w === "soon"
      ? '<span class="pdw">Warning: Passport expires in less than 6 months!</span>'
      : "";
}

function gdsDate(iso) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  return m ? m[3] + MN[+m[2] - 1].toUpperCase() + m[1] : "";
}

function niceDate(iso) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  return m ? +m[3] + " " + MN[+m[2] - 1] + " " + m[1] : "-";
}

export function pdGds(d) {
  var nm = d.sn && d.gn ? (d.sn + "/" + d.gn).toUpperCase() : String(d.name || "").toUpperCase();
  return (
    "PASSENGER\nNAME: " +
    nm +
    (d.name ? "\nFULL NAME: " + String(d.name).toUpperCase() : "") +
    "\nDOB: " +
    (gdsDate(d.dob) || "-") +
    "\nPASSPORT NO: " +
    (d.no || "-") +
    "\nEXPIRY: " +
    (gdsDate(d.exp) || "-") +
    "\nDOC TYPE: " +
    (d.type || "Passport")
  );
}

function docsFor(l) {
  var ids = cstat(l).ids;
  return AG.docs
    .filter(function (d) {
      return ids.indexOf(d.leadId) > -1;
    })
    .sort(function (a, b) {
      return String(a.name).localeCompare(String(b.name));
    });
}

export function pdBox(l) {
  var rows = docsFor(l);
  if (!rows.length && l.status !== "Document Received") return "";
  var id = esc(l.id);
  if (!rows.length)
    return (
      '<div class="pdb"><div class="pdr" style="margin:0"><b>Passport data</b> <small>not read yet</small><button class="btn s" data-pdx="' +
      id +
      '">Extract Passport Data</button></div></div>'
    );
  var bad = rows.filter(function (d) {
      return pdWarn(d);
    }),
    w = bad.length
      ? '<span class="pdw">\u26a0 ' +
        (rows.some(function (d) {
          return pdWarn(d) === "expired";
        })
          ? "Passport EXPIRED!"
          : "Passport valid less than 6 months!") +
        (rows.length > 1 ? " (" + bad.length + " of " + rows.length + ")" : "") +
        "</span>"
      : "";
  var h =
    '<div class="pdb"><div class="pdr" style="margin:0"><b>Passport data</b> <small>' +
    rows.length +
    (rows.length > 1 ? " people" : " person") +
    "</small>" +
    w +
    '<span style="flex:1"></span><button class="btn s" data-pdt="1" title="Show / hide the list">' +
    (AG.pdExp ? "\u25b4" : "\u25be") +
    '</button><button class="btn s" data-pd="' +
    id +
    '">Open</button></div>';
  if (AG.pdExp)
    h += rows
      .map(function (d) {
        return (
          '<div class="pdr"><b>' +
          esc(d.name || "(no name)") +
          "</b><span>exp. " +
          esc(niceDate(d.exp)) +
          "</span>" +
          (pdWarn(d) ? '<span class="pdw">' + (pdWarn(d) === "expired" ? "Expired!" : "< 6 months!") + "</span>" : "") +
          '<button class="btn s" data-pdc="' +
          esc(d.id) +
          '">Copy GDS</button></div>'
        );
      })
      .join("");
  return h + "</div>";
}

export function toolCall(body) {
  return AG.sb.functions.invoke("crm-tools", { body: body }).then(function (r) {
    if (r && r.error && /Failed to send|not found|404/i.test(String(r.error.message || ""))) {
      return AG.sb.functions.invoke("crm-tools-ts", { body: body });
    }
    return r;
  });
}

export function toolErr(r, fb) {
  var d = r && r.data;
  if (d && d.error) return d.error;
  if (r && r.error) {
    return r.error.message || fb;
  }
  return fb;
}

export function pdOpen(id) {
  AG.pdLead = id || AG.spId;
  AG.pdEdit = null;
  var l = AG.leads.filter(function (x) {
    return x.id === AG.pdLead;
  })[0];
  $("pdt").textContent = "Passport data" + (l ? " \u2014 " + (l.name || "") : "");
  $("pdlg").showModal();
  pdR();
}

function pdR() {
  var l = AG.leads.filter(function (x) {
    return x.id === AG.pdLead;
  })[0];
  if (!l) {
    $("pdl").innerHTML = "";
    return;
  }
  var rows = docsFor(l);
  $("pdex").disabled = AG.pdBusy;
  $("pdex").textContent = AG.pdBusy ? "Reading..." : "Extract from latest file";
  $("pdall").hidden = rows.length < 2;
  $("pde").hidden = AG.pdEdit === null;
  $("pdl").hidden = AG.pdEdit !== null;
  if (AG.pdEdit !== null) {
    var d =
      AG.pdEdit === "new"
        ? { name: "", sn: "", gn: "", no: "", dob: "", exp: "", type: "Passport" }
        : AG.docs.filter(function (x) {
            return x.id === AG.pdEdit;
          })[0] || {};
    $("pde").innerHTML =
      '<label>Surname</label><input id="pe_sn" value="' +
      esc(d.sn || "") +
      '"><label>Given names</label><input id="pe_gn" value="' +
      esc(d.gn || "") +
      '"><label>Full name (leave empty = given names + surname)</label><input id="pe_nm" value="' +
      esc(d.name || "") +
      '"><label>Passport / document number</label><input id="pe_no" value="' +
      esc(d.no || "") +
      '"><label>Date of birth</label><input id="pe_dob" type="date" value="' +
      esc(d.dob || "") +
      '"><label>Expiry date</label><input id="pe_ex" type="date" value="' +
      esc(d.exp || "") +
      '"><label>Document type</label><select id="pe_ty">' +
      ["Passport", "ID card", "Residence permit", "Visa", "Identity document"]
        .map(function (o) {
          return "<option" + (o === d.type ? " selected" : "") + ">" + o + "</option>";
        })
        .join("") +
      '</select><div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn s" data-pdn="cancel">Cancel</button><button class="btn g" data-pdn="save">Save</button></div>';
    return;
  }
  $("pdl").innerHTML = rows.length
    ? rows
        .map(function (d) {
          return (
            '<div class="pdc"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b style="font-size:15px">' +
            esc(d.name || "(no name)") +
            "</b><small>" +
            esc(d.type || "") +
            (d.by ? " \u00b7 " + (d.by === "manual" ? "typed by staff" : "read by AI") : "") +
            '</small></div><div class="pdg"><span>Passport no: <b>' +
            esc(d.no || "-") +
            "</b></span><span>Date of birth: <b>" +
            esc(niceDate(d.dob)) +
            "</b></span><span>Expiry: <b>" +
            esc(niceDate(d.exp)) +
            "</b></span></div>" +
            pdBadge(d) +
            '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px"><button class="btn g s" data-pdc="' +
            esc(d.id) +
            '">Copy GDS Format</button><button class="btn s" data-pde="' +
            esc(d.id) +
            '">Edit</button><button class="btn s" data-pdd="' +
            esc(d.id) +
            '">Delete</button></div></div>'
          );
        })
        .join("")
    : '<p class="sub">No passport data saved for this client yet. Press "Extract from latest file".</p>';
}

export function pdExtract(path) {
  if (AG.pdBusy || !AG.sb) return;
  AG.pdBusy = true;
  pdR();
  toast("Reading the document\u2026");
  var body = { action: "passport", lead_id: AG.pdLead };
  if (path) body.path = path;
  toolCall(body).then(
    function (r) {
      AG.pdBusy = false;
      var d = r && r.data;
      if (r.error || !d || !d.ok) {
        toast("Could not read: " + toolErr(r, "check that crm-tools is deployed"));
        pdR();
        return;
      }
      toast("Passport data saved. Please check it.");
      loadDocs();
    },
    function (e) {
      AG.pdBusy = false;
      toast("Could not read: " + ((e && e.message) || "network error"));
      pdR();
    }
  );
}

function pdSave() {
  var v = function (i) {
      return ($(i).value || "").trim();
    },
    sn = v("pe_sn"),
    gn = v("pe_gn"),
    nm = v("pe_nm") || (gn + " " + sn).trim();
  var row = {
    passenger_full_name: nm || null,
    surname: sn || null,
    given_names: gn || null,
    passport_number:
      v("pe_no")
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "") || null,
    date_of_birth: v("pe_dob") || null,
    passport_expiry: v("pe_ex") || null,
    document_type: v("pe_ty")
  };
  if (!row.passenger_full_name && !row.passport_number) {
    toast("Write at least a name or a number.");
    return;
  }
  var q =
    AG.pdEdit === "new"
      ? AG.sb.from("lead_documents").insert(Object.assign({ lead_id: AG.pdLead, extracted_by: "manual" }, row))
      : AG.sb
          .from("lead_documents")
          .update(Object.assign({ extracted_by: "manual" }, row))
          .eq("id", AG.pdEdit);
  q.then(function (r) {
    if (r.error) {
      toast("Could not save: " + (r.error.message || "run docs-setup.sql first"));
      return;
    }
    AG.pdEdit = null;
    toast("Saved.");
    loadDocs();
  });
}

export function init() {
  AG.docs = [];
  AG.pdLead = null;
  AG.pdEdit = null;
  AG.pdBusy = false;
  AG.pdExp = false;
  try {
    AG.pdExp = lsg("ag_pdx") === "1";
  } catch (e) {}
  $("pdx").onclick = function () {
    $("pdlg").close();
  };
  $("pdlg").addEventListener("click", function (e) {
    if (e.target === $("pdlg")) {
      $("pdlg").close();
      return;
    }
    var b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.pdc) {
      var d = AG.docs.filter(function (x) {
        return x.id === b.dataset.pdc;
      })[0];
      if (d) copyTx(pdGds(d));
      return;
    }
    if (b.dataset.pde) {
      AG.pdEdit = b.dataset.pde;
      pdR();
      return;
    }
    if (b.dataset.pdd) {
      var did = b.dataset.pdd;
      ask("Delete this passport data? It cannot be restored.", { ok: "Delete" }, function () {
        AG.sb
          .from("lead_documents")
          .delete()
          .eq("id", did)
          .then(function (r) {
            if (r.error) toast("Could not delete.");
            else {
              AG.docs = AG.docs.filter(function (x) {
                return x.id !== did;
              });
              render();
              pdR();
            }
          });
      });
      return;
    }
    if (b.dataset.pdn === "cancel") {
      AG.pdEdit = null;
      pdR();
      return;
    }
    if (b.dataset.pdn === "save") {
      pdSave();
      return;
    }
  });
  $("pdex").onclick = function () {
    pdExtract("");
  };
  $("pdnew").onclick = function () {
    AG.pdEdit = "new";
    pdR();
  };
  $("pdall").onclick = function () {
    var l = AG.leads.filter(function (x) {
      return x.id === AG.pdLead;
    })[0];
    if (l) copyTx(docsFor(l).map(pdGds).join("\n\n"));
  };
}
