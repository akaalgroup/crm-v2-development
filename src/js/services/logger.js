// services/logger.js  (generated from the original single-file CRM; see REFACTOR-MAP.md)
import { LAT } from "./api.js";

export function dbErr(e) {
  return (e && e.message) || "Error";
}

export function lat(k, ms, x) {
  LAT.push({ time: new Date().toLocaleTimeString(), step: k, ms: ms, info: x || "" });
  if (LAT.length > 80) LAT.shift();
  try {
    console.log("[lat] " + k + (ms != null ? " " + ms + "ms" : "") + (x ? " | " + x : ""));
  } catch (e) {}
}
