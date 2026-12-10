// components/tables.js  (generated from the original single-file CRM; see REFACTOR-MAP.md)
import { AG } from "../state.js";
import { notesOf } from "../leads.js";
import { hmS, regMoney, regNet, regProfit, regSum } from "../ticketing.js";

export function csv() {
  var h = ["name", "phone", "pnr", "status", "tlimit", "assignee", "fdate", "notes"];
  var s =
    h.join(",") +
    "\n" +
    AG.leads
      .map(function (l) {
        return h
          .map(function (k) {
            return (
              '"' +
              String(
                k === "notes"
                  ? notesOf(l)
                      .map(function (n) {
                        return n.text || "[screenshot]";
                      })
                      .join(" | ")
                  : l[k] == null
                    ? ""
                    : l[k]
              ).replace(/"/g, '""') +
              '"'
            );
          })
          .join(",");
      })
      .join("\n");
  var u = URL.createObjectURL(new Blob(["\ufeff" + s], { type: "text/csv" })),
    a = document.createElement("a");
  a.href = u;
  a.download = "leads.csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(function () {
    URL.revokeObjectURL(u);
  }, 1000);
}

export function regCsv(day) {
  var q = function (v) {
      v = String(v == null ? "" : v);
      return /[",\n;]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    },
    rows = AG.REG.filter(function (r) {
      return r.day === day;
    }).sort(function (a, b) {
      return Date.parse(a.issued_at) - Date.parse(b.issued_at);
    });
  var out = [
    "Date,Time,Client,PNR,Route,Airline,Pur EUR,Price EUR,Profit EUR,Consolidator,Issued by,Payment,Void status,Void reason,Voided at"
  ]
    .concat(
      rows.map(function (r) {
        return [
          r.day,
          hmS(r.issued_at),
          r.client_name,
          r.pnr,
          r.route,
          r.airline,
          r.pur_price == null ? "" : r.pur_price,
          r.price == null ? "" : r.price,
          regProfit(r) == null ? "" : regProfit(r),
          r.consolidator || "",
          AG.names[r.issued_by] || "",
          r.pay_status || "Payment Pending",
          r.status,
          r.void_reason,
          r.voided_at ? hmS(r.voided_at) : ""
        ]
          .map(q)
          .join(",");
      })
    )
    .concat([
      "",
      "Total price EUR (not voided)," +
        regMoney(
          regSum(
            rows.filter(function (r) {
              return r.status !== "Voided";
            })
          )
        ),
      "Net profit EUR (not voided)," +
        regMoney(
          regNet(
            rows.filter(function (r) {
              return r.status !== "Voided";
            })
          )
        )
    ])
    .join("\r\n");
  var a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + out], { type: "text/csv;charset=utf-8" }));
  a.download = "ticket-register-" + day + ".csv";
  document.body.appendChild(a);
  a.click();
  setTimeout(function () {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 500);
}
