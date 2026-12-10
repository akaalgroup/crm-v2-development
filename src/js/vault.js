// vault.js  (generated from the original single-file CRM; see REFACTOR-MAP.md)
import { AG } from "./state.js";
import { $, esc } from "./utils.js";
import { toast } from "./components/toast.js";
import { ask } from "./components/modal.js";

const VK = [
  ["bank", "Banks", "Bank"],
  ["amadeus", "Amadeus IDs", "Amadeus ID"],
  ["email", "Emails", "Email"]
];

const VF = {
  bank: [
    ["Bank name"],
    ["Account holder"],
    ["IBAN"],
    ["BIC / SWIFT"],
    ["Account no."],
    ["Online banking user"],
    ["Password", 1],
    ["Notes"]
  ],
  amadeus: [["Username"], ["Office ID"], ["Duty code"], ["Password", 1], ["Notes"]],
  email: [["Email address"], ["Password", 1], ["Recovery email / phone"], ["Notes"]]
};

const vShown = {};

export function vaultLoad() {
  if (!AG.sb) {
    vaultR();
    return;
  }
  AG.sb
    .from("vault_items")
    .select("*")
    .order("created_at", { ascending: true })
    .then(function (r) {
      if (r.error) {
        toast("Could not load the vault. Run vault-setup.sql first.");
        return;
      }
      AG.vItems = r.data || [];
      vaultR();
    });
}

export function copyTx(t) {
  var ok = function () {
    toast("Copied");
  };
  try {
    navigator.clipboard.writeText(t).then(ok, function () {
      fbCopy(t);
      ok();
    });
  } catch (e) {
    fbCopy(t);
    ok();
  }
}

function fbCopy(t) {
  var a = document.createElement("textarea");
  a.value = t;
  document.body.appendChild(a);
  a.select();
  try {
    document.execCommand("copy");
  } catch (e) {}
  a.remove();
}

function vaultR() {
  var el = $("vault");
  if (!el) return;
  $("vsub").textContent =
    "Bank details, Amadeus IDs and emails shared with the whole team. Everyone can add. You can edit or delete what you added; the admin can change everything.";
  el.innerHTML = VK.map(function (k) {
    var it = AG.vItems.filter(function (x) {
      return x.kind === k[0];
    });
    return (
      '<div class="vbox"><div class="vbh"><div><b>' +
      k[1] +
      "</b><span>" +
      it.length +
      "</span></div>" +
      '<button class="btn s" data-va="' +
      k[0] +
      '">+ Add</button>' +
      "</div>" +
      (it.length ? it.map(vcard).join("") : '<div class="m" style="text-align:center;padding:16px 0">' + "Nothing here yet" + "</div>") +
      "</div>"
    );
  }).join("");
}

function vcard(x) {
  var f = x.fields || {},
    h = '<div class="vi"><div class="vit">' + esc(x.title) + "</div>";
  (VF[x.kind] || []).forEach(function (d) {
    var v = f[d[0]];
    if (!v) return;
    var k = x.id + "|" + d[0],
      sec = !!d[1],
      shown = vShown[k];
    h +=
      '<div class="vr"><small>' +
      esc(d[0]) +
      "</small><span>" +
      (sec && !shown ? "••••••••" : esc(v)) +
      "</span>" +
      (sec ? '<button data-vs="' + esc(k) + '" title="Show / hide">' + (shown ? "Hide" : "Show") + "</button>" : "") +
      '<button data-vc="' +
      esc(k) +
      '" title="Copy">Copy</button></div>';
  });
  h +=
    '<div class="vact"><button class="btn s pri" data-vca="' +
    esc(x.id) +
    '" title="Copy every line of this card">Copy all</button>' +
    (AG.isAdmin || (x.created_by && x.created_by === AG.me)
      ? '<button class="btn s" data-ve2="' +
        esc(x.id) +
        '">Edit</button><button class="btn s" data-vd2="' +
        esc(x.id) +
        '" style="color:#c0392b">Delete</button>'
      : "") +
    "</div>";
  return h + "</div>";
}

function vaultOpen(kind, id) {
  AG.vEdit = { kind: kind, id: id || null };
  var it = id
      ? AG.vItems.filter(function (x) {
          return x.id === id;
        })[0]
      : null,
    f = (it && it.fields) || {},
    k = VK.filter(function (z) {
      return z[0] === kind;
    })[0];
  $("vdt").textContent = (id ? "Edit " : "Add ") + k[2];
  $("vdf").innerHTML =
    '<label>Name (how you will find it) *</label><input id="vf_title" value="' +
    esc(it ? it.title : "") +
    '" placeholder="' +
    (kind === "bank" ? "e.g. Intesa business account" : kind === "amadeus" ? "e.g. Amadeus Rome office" : "e.g. Booking email") +
    '">' +
    VF[kind]
      .map(function (d, i) {
        return (
          "<label>" +
          esc(d[0]) +
          "</label>" +
          (d[0] === "Notes"
            ? '<textarea id="vf_' + i + '" rows="2">' + esc(f[d[0]] || "") + "</textarea>"
            : '<input id="vf_' + i + '" value="' + esc(f[d[0]] || "") + '" autocomplete="off">')
        );
      })
      .join("");
  $("vdlg").showModal();
}

function vaultSave() {
  var t = $("vf_title").value.trim();
  if (!t) {
    toast("Write a name first");
    return;
  }
  var fields = {};
  VF[AG.vEdit.kind].forEach(function (d, i) {
    var v = $("vf_" + i).value.trim();
    if (v) fields[d[0]] = v;
  });
  var row = { kind: AG.vEdit.kind, title: t, fields: fields, shared: true, updated_at: new Date().toISOString() };
  var q = AG.vEdit.id ? AG.sb.from("vault_items").update(row).eq("id", AG.vEdit.id) : AG.sb.from("vault_items").insert(row);
  q.then(function (r) {
    if (r.error) {
      toast("Could not save: " + r.error.message);
      return;
    }
    $("vdlg").close();
    vaultLoad();
    toast("Saved");
  });
}

export function init() {
  AG.vItems = [];
  AG.vEdit = null;
  $("vault").onclick = function (e) {
    var t = e.target.closest("button");
    if (!t) return;
    var d = t.dataset;
    if (d.va) {
      vaultOpen(d.va, null);
      return;
    }
    if (d.ve2) {
      vaultOpen(
        AG.vItems.filter(function (x) {
          return x.id === d.ve2;
        })[0].kind,
        d.ve2
      );
      return;
    }
    if (d.vd2) {
      ask("Delete this item? This cannot be undone.", { ok: "Delete" }, function () {
        AG.sb
          .from("vault_items")
          .delete()
          .eq("id", d.vd2)
          .then(function (r) {
            if (r.error) toast("Could not delete");
            else vaultLoad();
          });
      });
      return;
    }
    if (d.vca) {
      var cx = AG.vItems.filter(function (z) {
        return z.id === d.vca;
      })[0];
      if (!cx) return;
      var cf = cx.fields || {};
      copyTx(
        cx.title +
          "\n" +
          (VF[cx.kind] || [])
            .filter(function (z) {
              return cf[z[0]];
            })
            .map(function (z) {
              return z[0] + ": " + cf[z[0]];
            })
            .join("\n")
      );
      return;
    }
    if (d.vs) {
      vShown[d.vs] = !vShown[d.vs];
      vaultR();
      return;
    }
    if (d.vc) {
      var p = d.vc.split("|"),
        x = AG.vItems.filter(function (z) {
          return z.id === p[0];
        })[0];
      if (!x) return;
      copyTx((x.fields || {})[p[1]] || "");
    }
  };
  $("vdx").onclick = function () {
    $("vdlg").close();
  };
  $("vdok").onclick = vaultSave;
}
