// services/permissions.js  (generated from the original single-file CRM; see REFACTOR-MAP.md)
import { AG } from "../state.js";

export function adm() {
  return !AG.coll || AG.isAdmin;
}
