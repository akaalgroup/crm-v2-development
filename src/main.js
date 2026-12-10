// AKAAL GROUP CRM – entry point.
// 1) CSS (kept in the original cascade order)  2) all feature modules (evaluated, nothing runs yet)  3) boot(): runs every start-up step in the original order.
import "./css/main.css";
import { boot } from "./boot.js";
boot();
