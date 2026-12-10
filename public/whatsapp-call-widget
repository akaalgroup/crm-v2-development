/* WhatsApp Cloud API voice calls (WebRTC) for the CRM.  Put this file next to index.html.
   index.html calls:  WACall.init({ sb: <supabase client> })   after login
                      WACall.requestPermission(leadId)  /  WACall.call(leadId, clientName)
   Needs HTTPS (microphone) and the Vercel endpoint /api/whatsapp-actions. */
(function () {
  'use strict';
  var API = String(window.WA_API_BASE || '').replace(/\/$/, '') + '/api/whatsapp-actions';   // window.WA_API_BASE = your Vercel address (set in index.html)
  var ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }, { urls: 'stun:stun.cloudflare.com:3478' }];
  var sb = null, me = null, chan = null;
  var incoming = {};            // call_id -> row (ringing popups on this screen)
  var cur = null;               // active call on THIS screen: {callId,pc,stream,mute,t0,timer,dir,name,phone,answerSet}
  var answers = {};             // call_id -> sdp_answer that arrived before we knew the call id
  var ringCtx = null, ringTimer = null, root = null;

  function $(s) { return root.querySelector(s); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function toast(t) { var d = document.createElement('div'); d.className = 'wac-toast'; d.textContent = t; root.appendChild(d); setTimeout(function () { d.remove(); }, 4500); }

  /* ---------- UI ---------- */
  function build() {
    if (root) return;
    var st = document.createElement('style');
    st.textContent = '.wac{position:fixed;z-index:99999;right:16px;bottom:16px;display:flex;flex-direction:column;gap:10px;font:14px system-ui,sans-serif;max-width:calc(100vw - 32px)}' +
      '.wac-card{background:#fff;color:#1d1d1f;border:1px solid #d9d9d9;border-radius:14px;box-shadow:0 10px 30px rgba(0,0,0,.25);padding:14px 16px;min-width:270px}' +
      '.wac-card h4{margin:0 0 2px;font-size:16px}.wac-card small{color:#666}.wac-row{display:flex;gap:8px;margin-top:12px}' +
      '.wac-b{flex:1;border:0;border-radius:10px;padding:10px 12px;font-weight:700;color:#fff;cursor:pointer;font-size:14px}' +
      '.wac-g{background:#1f9d55}.wac-r{background:#d93025}.wac-n{background:#e8e8e8;color:#333}.wac-ring{animation:wacp 1s infinite}' +
      '@keyframes wacp{50%{box-shadow:0 0 0 6px rgba(31,157,85,.35)}}.wac-bar{background:#12372a;color:#fff;border-color:#12372a}.wac-bar small{color:#bfe3d0}' +
      '.wac-t{font-variant-numeric:tabular-nums;font-size:20px;font-weight:700;margin:4px 0}.wac-toast{background:#222;color:#fff;border-radius:10px;padding:10px 14px;box-shadow:0 6px 18px rgba(0,0,0,.3)}' +
      '@media(prefers-color-scheme:dark){.wac-card:not(.wac-bar){background:#1e1f22;color:#eee;border-color:#3a3b3f}.wac-card small{color:#aaa}.wac-n{background:#33353a;color:#eee}}';
    document.head.appendChild(st);
    root = document.createElement('div'); root.className = 'wac'; root.setAttribute('aria-live', 'polite');
    document.body.appendChild(root);
    var audio = document.createElement('audio'); audio.id = 'wac-audio'; audio.autoplay = true; root.appendChild(audio);
    root.addEventListener('click', onClick);
    document.addEventListener('click', function () { try { if (ringCtx && ringCtx.state === 'suspended') ringCtx.resume(); } catch (e) { } }, true);
  }
  function drawIncoming() {
    Array.prototype.forEach.call(root.querySelectorAll('.wac-in'), function (n) { n.remove(); });
    var ids = Object.keys(incoming);
    ids.forEach(function (id) {
      var r = incoming[id], d = document.createElement('div'); d.className = 'wac-card wac-in'; d.dataset.cid = id;
      d.innerHTML = '<small>\u{1F4DE} Incoming WhatsApp call</small><h4>' + esc(r.client_name || 'Unknown client') + '</h4><small>+' + esc(r.client_phone) + '</small>' +
        '<div class="wac-row"><button class="wac-b wac-g wac-ring" data-wa="accept">Accept</button><button class="wac-b wac-r" data-wa="reject">Reject</button></div>' +
        '<div class="wac-row" style="margin-top:6px"><button class="wac-b wac-n" data-wa="hide" style="font-weight:500">Hide on my screen only</button></div>';
      root.insertBefore(d, root.firstChild);
    });
    if (ids.length && !cur) startRing(); else stopRing();
  }
  function drawBar() {
    var b = $('.wac-bar'); if (b) b.remove();
    if (!cur) return;
    b = document.createElement('div'); b.className = 'wac-card wac-bar';
    b.innerHTML = '<small>' + (cur.dir === 'outbound' ? 'Calling' : 'On call with') + '</small><h4>' + esc(cur.name || 'Client') + '</h4><div class="wac-t" id="wac-time">' + (cur.t0 ? '00:00' : 'Connecting…') + '</div>' +
      '<div class="wac-row"><button class="wac-b wac-n" data-wa="mute">' + (cur.mute ? '\u{1F507} Unmute' : '\u{1F3A4} Mute') + '</button><button class="wac-b wac-r" data-wa="end">End call</button></div>';
    root.appendChild(b);
  }
  function tick() { var e = root && $('#wac-time'); if (!e || !cur || !cur.t0) return; var s = Math.floor((Date.now() - cur.t0) / 1000); e.textContent = ('0' + Math.floor(s / 60)).slice(-2) + ':' + ('0' + (s % 60)).slice(-2); }

  /* ---------- ringtone (no audio file needed) ---------- */
  function beep() {
    try {
      ringCtx = ringCtx || new (window.AudioContext || window.webkitAudioContext)();
      [0, 0.25].forEach(function (off) {
        var o = ringCtx.createOscillator(), g = ringCtx.createGain(); o.frequency.value = off ? 520 : 440; o.connect(g); g.connect(ringCtx.destination);
        var t = ringCtx.currentTime + off; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22); o.start(t); o.stop(t + 0.24);
      });
    } catch (e) { }
  }
  function startRing() { if (ringTimer) return; beep(); ringTimer = setInterval(beep, 1800); }
  function stopRing() { if (ringTimer) { clearInterval(ringTimer); ringTimer = null; } }

  /* ---------- API ---------- */
  function api(body) {
    return sb.auth.getSession().then(function (r) {
      var tok = r && r.data && r.data.session && r.data.session.access_token; if (!tok) return { ok: false, error: 'Please log in again.' };
      return fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify(body) })
        .then(function (x) { return x.json().catch(function () { return { ok: false, error: 'Server answered ' + x.status }; }); });
    }).catch(function (e) { return { ok: false, error: String(e && e.message || e) }; });
  }

  /* ---------- WebRTC ---------- */
  function newPc() {
    var pc = new RTCPeerConnection({ iceServers: ICE });
    pc.ontrack = function (e) { var a = document.getElementById('wac-audio'); if (a && e.streams[0]) { a.srcObject = e.streams[0]; a.play && a.play().catch(function () { }); } };
    pc.onconnectionstatechange = function () {
      if (!cur || cur.pc !== pc) return;
      if (pc.connectionState === 'connected' && !cur.t0) { cur.t0 = Date.now(); cur.timer = setInterval(tick, 500); drawBar(); tick(); }
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') { toast('Call connection lost.'); cleanup(); }
    };
    return pc;
  }
  function iceDone(pc) {   // Meta needs the candidates inside the SDP, so wait until gathering finishes (max 3 s)
    return new Promise(function (res) {
      if (pc.iceGatheringState === 'complete') return res();
      var t = setTimeout(res, 3000);
      pc.addEventListener('icegatheringstatechange', function () { if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(); } });
    });
  }
  function mic() { return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  function cleanup() {
    if (cur) { try { clearInterval(cur.timer); } catch (e) { } try { cur.pc && cur.pc.close(); } catch (e) { } try { cur.stream && cur.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { } }
    var a = document.getElementById('wac-audio'); if (a) a.srcObject = null;
    cur = null; drawBar(); drawIncoming();
  }

  function accept(id) {
    var row = incoming[id]; if (!row || cur) { if (cur) toast('Finish your current call first.'); return; }
    stopRing(); var stream;
    mic().then(function (s) {
      stream = s; var pc = newPc(); cur = { callId: id, pc: pc, stream: s, dir: 'inbound', name: row.client_name || ('+' + row.client_phone), phone: row.client_phone, mute: false };
      s.getTracks().forEach(function (t) { pc.addTrack(t, s); }); drawBar();
      return pc.setRemoteDescription({ type: 'offer', sdp: row.sdp_offer }).then(function () { return pc.createAnswer(); })
        .then(function (a) { return pc.setLocalDescription(a); }).then(function () { return iceDone(pc); })
        .then(function () { return api({ action: 'call_accept', call_id: id, sdp_answer: pc.localDescription.sdp }); });
    }).then(function (r) {
      if (!r) return;
      if (!r.ok) { cleanup(); delete incoming[id]; drawIncoming(); toast(r.taken ? 'A colleague already answered this call.' : (r.error || 'Could not accept.')); return; }
      delete incoming[id]; drawIncoming();   // connection state 'connected' starts the timer
    }).catch(function (e) {
      try { stream && stream.getTracks().forEach(function (t) { t.stop(); }); } catch (x) { }
      cleanup(); toast(/Permission|NotAllowed/i.test(String(e)) ? 'Allow the microphone in the browser address bar, then press Accept again.' : 'Could not start the call: ' + String(e && e.message || e).slice(0, 100)); drawIncoming();
    });
  }
  function reject(id) { api({ action: 'call_reject', call_id: id }).then(function (r) { if (!r.ok && !r.taken) toast(r.error || 'Could not reject.'); }); delete incoming[id]; drawIncoming(); }
  function end() { if (!cur) return; var id = cur.callId; cleanup(); if (id) api({ action: 'call_terminate', call_id: id }).then(function (r) { if (!r.ok) toast(r.error || 'Could not end the call on WhatsApp.'); }); }
  function toggleMute() { if (!cur || !cur.stream) return; cur.mute = !cur.mute; cur.stream.getAudioTracks().forEach(function (t) { t.enabled = !cur.mute; }); drawBar(); tick(); }

  function call(leadId, name) {
    if (cur) { toast('You are already on a call.'); return; } if (!leadId) return; var stream;
    mic().then(function (s) {
      stream = s; var pc = newPc(); cur = { callId: null, pc: pc, stream: s, dir: 'outbound', name: name || 'Client', mute: false };
      s.getTracks().forEach(function (t) { pc.addTrack(t, s); }); drawBar();
      return pc.createOffer().then(function (o) { return pc.setLocalDescription(o); }).then(function () { return iceDone(pc); })
        .then(function () { return api({ action: 'call_start', lead_id: leadId, sdp_offer: pc.localDescription.sdp }); }).then(function (r) { return { r: r, pc: pc }; });
    }).then(function (x) {
      if (!x) return; var r = x.r;
      if (!r.ok) { cleanup(); toast(r.error || 'Could not start the call.'); return; }
      if (!cur || cur.pc !== x.pc) return; cur.callId = r.call_id; if (answers[r.call_id]) applyAnswer(answers[r.call_id]);
      var n = 0, iv = setInterval(function () {   // fallback if the Realtime message was missed
        if (!cur || cur.callId !== r.call_id || cur.answerSet || ++n > 30) return clearInterval(iv);
        sb.from('whatsapp_calls').select('sdp_answer,status').eq('call_id', r.call_id).maybeSingle().then(function (q) { if (q.data) handleRow(q.data && Object.assign({ call_id: r.call_id }, q.data)); });
      }, 2000);
    }).catch(function (e) {
      try { stream && stream.getTracks().forEach(function (t) { t.stop(); }); } catch (x) { }
      cleanup(); toast(/Permission|NotAllowed/i.test(String(e)) ? 'Allow the microphone in the browser address bar first.' : 'Could not start the call: ' + String(e && e.message || e).slice(0, 100));
    });
  }
  function applyAnswer(sdp) {
    if (!cur || cur.answerSet || !sdp) return; cur.answerSet = true;
    cur.pc.setRemoteDescription({ type: 'answer', sdp: sdp }).catch(function (e) { toast('Call answer failed: ' + String(e.message || e).slice(0, 80)); cleanup(); });
  }
  function permission(leadId) {
    api({ action: 'call_permission_request', lead_id: leadId }).then(function (r) { toast(r.ok ? 'Call permission request sent. Wait for the client to tap Allow.' : (r.error || 'Could not send the request.')); });
  }

  /* ---------- realtime ---------- */
  function handleRow(r) {
    if (!r || !r.call_id) return; var id = r.call_id;
    if (r.direction === 'outbound' || (cur && cur.callId === id && cur.dir === 'outbound')) {
      if (r.sdp_answer) { if (cur && cur.callId === id) applyAnswer(r.sdp_answer); else answers[id] = r.sdp_answer; }
      if (cur && cur.callId === id && /^(completed|missed|rejected|failed)$/.test(r.status || '')) { toast(r.status === 'rejected' || r.status === 'missed' ? 'Client did not answer.' : 'Call ended.'); cleanup(); }
      return;
    }
    if (r.direction === 'inbound') {
      if (r.status === 'ringing' && !r.answered_by) { if (r.sdp_offer && !incoming[id] && !(cur && cur.callId === id)) { incoming[id] = r; drawIncoming(); setTimeout(function () { if (incoming[id]) { delete incoming[id]; drawIncoming(); } }, 70000); } return; }
      // somebody answered / call ended -> close the popup on every other screen
      if (incoming[id]) { delete incoming[id]; drawIncoming(); if (r.answered_by && r.answered_by !== me) toast('Answered by a colleague.'); }
      if (cur && cur.callId === id && /^(completed|missed|rejected|failed)$/.test(r.status || '')) { toast('Call ended.'); cleanup(); }
    }
  }
  function init(opts) {
    sb = opts.sb; if (!sb) return; build();
    sb.auth.getSession().then(function (r) { me = r && r.data && r.data.session && r.data.session.user && r.data.session.user.id; });
    if (chan) { try { sb.removeChannel(chan); } catch (e) { } }
    chan = sb.channel('wa-calls').on('postgres_changes', { event: '*', schema: 'public', table: 'whatsapp_calls' }, function (p) { handleRow(p.new); }).subscribe();
    var since = new Date(Date.now() - 60000).toISOString();   // a call that is ringing right now when the page opens
    sb.from('whatsapp_calls').select('*').eq('direction', 'inbound').eq('status', 'ringing').is('answered_by', null).gte('created_at', since).then(function (q) { (q.data || []).forEach(handleRow); });
  }
  function onClick(e) {
    var b = e.target.closest('[data-wa]'); if (!b) return; var k = b.dataset.wa, c = b.closest('.wac-in'), id = c && c.dataset.cid;
    if (k === 'accept') accept(id); else if (k === 'reject') reject(id); else if (k === 'hide') { delete incoming[id]; drawIncoming(); } else if (k === 'mute') toggleMute(); else if (k === 'end') end();
  }
  window.WACall = { init: init, call: call, requestPermission: permission, busy: function () { return !!cur; } };
})();
