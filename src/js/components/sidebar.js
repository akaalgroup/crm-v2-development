// components/sidebar.js  (generated from the original single-file CRM; see REFACTOR-MAP.md)
import { AG } from "../state.js";
import { $, esc } from "../utils.js";
import { render } from "../leads.js";
import { markSeen } from "../dashboard.js";
import { REC, spR } from "../whatsapp.js";

export function openSide(id) {
  var l = AG.leads.filter(function (x) {
    return x.id === id;
  })[0];
  if (!l) return;
  markSeen(l);
  if (AG.spId !== id) {
    AG.spId = id;
    AG.spCnt = -1;
    AG.spMode = null;
    AG.waFile = null;
    AG.ZR = null;
    try {
      if (REC.mr) {
        REC.send = false;
        REC.mr.stop();
      }
    } catch (e) {}
    $("sp").innerHTML =
      '<div class="sph" id="sph"></div><div class="spbar" id="spbar"></div><div class="spch" id="spch"></div><div id="sppv"></div><div class="qrp" id="qrp" hidden></div><div class="sptabs" id="sptabs"></div><div class="sphint" id="sphint"></div><div class="qbp" id="qbp" hidden></div><div class="qbp" id="pfp" hidden></div><div class="qbp" id="rqb" hidden></div><div class="qbp" id="recb" hidden></div><div class="qbp" id="emop" hidden></div><div class="qbp" id="tpp" hidden></div><div class="spin"><div class="spt"><button class="tp spqr" data-qrt="1" title="Quick replies - saved answers you can insert" type="button">\u26a1 Replies</button><button class="tp spqr" data-loc="1" title="Send the office location (map pin) to the client" type="button">\ud83d\udccd Location</button><label class="tp spimg" title="Attach a screenshot to the note"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M13 7.5l-4.8 4.8a3 3 0 0 1-4.2-4.2L9 3.1a2 2 0 0 1 2.8 2.8L7 10.7a1 1 0 0 1-1.4-1.4L10 5"/></svg> Screenshot<input type="file" accept="image/*" hidden data-pf="' +
      esc(id) +
      '"></label><label class="tp spwa" title="Send a photo, PDF/document, audio or video to the client"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M13 7.5l-4.8 4.8a3 3 0 0 1-4.2-4.2L9 3.1a2 2 0 0 1 2.8 2.8L7 10.7a1 1 0 0 1-1.4-1.4L10 5"/></svg> Attach<input type="file" accept="image/*,application/pdf,audio/*,video/mp4,video/3gpp,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv" hidden data-wf="1"></label><button type="button" class="tp qbb" data-qb="1" title="Flight Quote Builder - build a clean quote message">\u2708\ufe0f Quote</button><button type="button" class="tp qbb" data-pnr="1" title="PNR Format - turn raw GDS / PNR text into a clean WhatsApp message">\ud83d\udccb PNR</button><button type="button" class="tp spqr" data-wemo="1" title="Emoji">\ud83d\ude0a</button><span class="fmtg"><button type="button" class="tp" data-wfmt="*" title="Bold: *text*"><b>B</b></button><button type="button" class="tp" data-wfmt="_" title="Italic: _text_"><i>I</i></button><button type="button" class="tp" data-wfmt="~" title="Strikethrough: ~text~"><s>S</s></button><button type="button" class="tp" data-wfmt="`" title="Monospace: `text`">&lt;/&gt;</button></span><button type="button" class="tp spqr" data-wmic="1" title="Record a voice note">\ud83c\udfa4 Voice</button><button type="button" class="tp spqr" data-wtpl="1" title="Send an approved WhatsApp template (needed after 24 hours)">\ud83d\udce8 Template</button></div><div class="spr"><textarea data-ni id="ni_' +
      esc(id) +
      '" rows="2" maxlength="4000" placeholder="Write a note..." autocomplete="off" enterkeyhint="enter"></textarea><button class="btn" id="spsend" data-na="' +
      esc(id) +
      '">Send</button></div></div>';
  }
  $("sp").hidden = false;
  document.body.classList.add("sp-open");
  spR();
  render();
}

export function closeSide() {
  AG.spId = null;
  if ($("sp")) {
    $("sp").hidden = true;
    $("sp").innerHTML = "";
  }
  document.body.classList.remove("sp-open");
  document.querySelectorAll(".bc.sel").forEach(function (x) {
    x.classList.remove("sel");
  });
}
