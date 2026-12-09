/* Haunted Dorm - Integrated Multiplayer, Offline Save Backup, Hotspot Host & Bluetooth Layer */
(function () {
  'use strict';
  var H = window.__HD;
  if (!H) { console.warn('HDMP: __HD missing'); return; }
  var y = H.y, c = H.c, i = H.i, t = H.t, s = H.s, v = H.v, B = H.B, re = H.re, D = H.de.prototype;
  var Lt = H.Lt, It = H.It, tt = H.tt, dtc = H.dt, Wt = H.Wt, be = H.be, I = H.I, xe = H.xe, ve = H.ve, Be = H.Be;
  var SimCore = window.HDSimCore || null;
  var TILE = 90;

  var MP = window.HDMP = {
    active: false,
    inGame: false,
    mode: 'cloud', // 'cloud' | 'custom_ws' | 'lan_host' | 'bt_host' | 'bt_client' | 'rtc_host' | 'rtc_client'
    room: null,
    id: 0,
    ws: null,
    customUrl: '',
    hostIpLabel: '',
    ui: null,
    startUI: null,
    mpBtn: null,
    init: null,
    snap: null,
    shown: {},
    launching: false,
    name: 'Player',
    pendingJoin: '',
    pendingBuilds: [],
    pendingDeaths: [],
    rooms: [],
    snaps: [],
    roomsDirty: false,
    ghostAttack: false,
    ents: null,
    ended: null,
    gameOverDone: false,
    atkUntil: 0,
    lastPosSent: 0,
    roomPoll: null,
    launchTimer: null,
    endTimer: null,
    doorHoldUntil: {},
    clockOffset: null,
    _ghostMoveHoldUntil: 0
  };

  var GHOST_NAMES = [
    'Dream Hunter',
    'Red Demon',
    'Vampire',
    'Skeleton King',
    'Grim Reaper',
    'Werewolf',
    'Ghost Bride',
    'Nightmare Demon',
    'Blood Nun',
    'Abyssal Wendigo'
  ];
  var GHOST_CYCLE = [-1, 8, 9, 7, 0, 1, 2, 3, 4, 5, 6];
  function ghostNameOf(sk) {
    return GHOST_NAMES[sk] || 'Dream Hunter';
  }

  try {
    var savedName = (localStorage.getItem('hd_name') || '').trim();
    if (savedName) MP.name = savedName.slice(0, 12);
    MP.customUrl = (localStorage.getItem('hd_custom_host') || '').trim();
  } catch (e) {}

  var qsJoin = '';
  var autoOpenMp = false;
  try {
    var usp = new URLSearchParams(location.search);
    qsJoin = (usp.get('join') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    if (qsJoin) MP.pendingJoin = qsJoin;
    autoOpenMp = usp.get('mp') === '1' || !!qsJoin;
  } catch (e) {}

  function bridge() {
    return window.HauntedBridge || null;
  }

  /* ---------------- helpers ---------------- */
  function mySkin() {
    try { return Math.max(0, Math.min(7, c.instance.player.playerSelectIndex | 0)); } catch (e) { return 7; }
  }
  function myName() {
    var raw = String(MP.name || '').replace(/[^\w .\-]/g, '').trim().slice(0, 12);
    return raw || 'Player';
  }
  function saveName(nm) {
    var clean = String(nm || '').replace(/[^\w .\-]/g, '').trim().slice(0, 12) || 'Player';
    MP.name = clean;
    try { localStorage.setItem('hd_name', clean); } catch (e) {}
    return clean;
  }
  function toast(msg) {
    if (!msg) return;
    try {
      if (Laya && Laya.Dialog && H.u && H.u.assetRoot) {
        y.instance.Fire(y.instance.UIGM_TIPS, msg);
      }
    } catch (e) {}
    var old = document.getElementById('hdmpToast');
    if (old) old.remove();
    var d = document.createElement('div');
    d.id = 'hdmpToast';
    d.textContent = msg;
    d.style.cssText = 'position:fixed;left:50%;top:64px;transform:translateX(-50%);z-index:100005;background:rgba(18,7,9,0.94);color:#f5e6d3;border:2px solid #9d1b22;box-shadow:0 6px 20px rgba(0,0,0,0.65);padding:9px 16px;border-radius:8px;font:600 13px system-ui,sans-serif;max-width:86vw;text-align:center;pointer-events:none';
    document.body.appendChild(d);
    setTimeout(function () { if (d.parentNode) d.remove(); }, 3000);
  }
  MP.toast = toast;

  function send(o) {
    if (MP.mode === 'lan_host' || MP.mode === 'bt_host' || MP.mode === 'rtc_host') {
      LocalHost.handleMsg('local', o);
      return;
    }
    if (MP.mode === 'bt_client') {
      var b = bridge();
      if (b && b.btSend) b.btSend('host', JSON.stringify(o));
      return;
    }
    if (MP.mode === 'rtc_client') {
      if (RTC.clientDc && RTC.clientDc.readyState === 'open') {
        RTC.clientDc.send(JSON.stringify(o));
      }
      return;
    }
    if (MP.ws && MP.ws.readyState === 1) {
      MP.ws.send(JSON.stringify(o));
    }
  }
  MP.send = send;

  MP.onSkinChange = function (skinIdx) {
    var payload = { t: 'prof', name: myName(), skin: Math.max(0, Math.min(7, skinIdx | 0)) };
    if (MP.active) send(payload);
  };

  /* ---------------- Offline Connectivity Indicator ---------------- */
  function updateOfflineBadge() {
    var offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    var el = document.getElementById('hdOfflinePill');
    if (!offline) {
      if (el) el.remove();
      return;
    }
    if (!el) {
      el = document.createElement('div');
      el.id = 'hdOfflinePill';
      el.style.cssText = 'position:fixed;left:10px;bottom:10px;z-index:99990;display:flex;align-items:center;gap:6px;background:rgba(28,11,14,0.9);border:1px solid #9d1b22;color:#ffd8a8;padding:5px 10px;border-radius:999px;font:700 11px system-ui,sans-serif;box-shadow:0 4px 12px rgba(0,0,0,0.6);pointer-events:none';
      el.innerHTML = '<span style="width:7px;height:7px;border-radius:50%;background:#ff5c5c;display:inline-block"></span><span>Offline Mode</span>';
      document.body.appendChild(el);
    }
  }
  window.addEventListener('online', updateOfflineBadge);
  window.addEventListener('offline', updateOfflineBadge);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', updateOfflineBadge);
  else updateOfflineBadge();

  /* ---------------- Shared Modal CSS ---------------- */
  function injectModalStyles() {
    if (document.getElementById('hdmpCss')) return;
    var st = document.createElement('style');
    st.id = 'hdmpCss';
    st.textContent = [
      '#hdmpDlg{position:fixed;inset:0;z-index:99999;background:rgba(6,3,5,0.84);display:flex;align-items:center;justify-content:center;padding:12px;font-family:"Trebuchet MS","Segoe UI",system-ui,sans-serif;touch-action:manipulation}',
      '#hdmpCard{position:relative;width:min(94vw,395px);max-height:90vh;overflow-y:auto;background:linear-gradient(180deg,#241014 0%,#12080a 100%);border:3px solid #8c191f;border-radius:16px;box-shadow:0 18px 46px rgba(0,0,0,0.85),inset 0 0 22px rgba(0,0,0,0.75);padding:18px 16px 16px;color:#f5e6d3;display:flex;flex-direction:column;gap:10px}',
      '#hdmpClose{position:absolute;top:10px;right:10px;width:32px;height:32px;border:0;background:url("UI/close.png") center/contain no-repeat;cursor:pointer;padding:0;z-index:2}',
      '.hdmp-title{margin:0;text-align:center;font-size:22px;font-weight:800;letter-spacing:1.4px;color:#ffd8a8;text-shadow:0 2px 0 #280404,0 0 12px rgba(210,35,45,0.55)}',
      '.hdmp-sub{text-align:center;font-size:11.5px;color:#b89b96;margin-top:-4px}',
      '.hdmp-tabs{display:grid;grid-template-columns:1fr 1fr;gap:6px;background:#0b0406;border:1px solid #4a171b;border-radius:10px;padding:4px}',
      '.hdmp-tab{border:0;border-radius:8px;padding:8px 6px;background:transparent;color:#b89b96;font:800 12px inherit;letter-spacing:.6px;cursor:pointer}',
      '.hdmp-tab.on{background:linear-gradient(180deg,#9b1920 0%,#5f0d12 100%);color:#fff4e6;box-shadow:0 2px 8px rgba(0,0,0,0.45)}',
      '.hdmp-avatar{display:flex;align-items:center;gap:10px;background:#0e0608;border:1px solid #4e171b;border-radius:12px;padding:7px 9px}',
      '.hdmp-avatar img{width:40px;height:40px;object-fit:contain;border-radius:8px;background:#1c0d10;border:1px solid #6b1d22;padding:2px;flex-shrink:0}',
      '.hdmp-in{width:100%;box-sizing:border-box;padding:9px 11px;border-radius:10px;border:2px solid #52181c;background:#0b0507;color:#fff;font:600 14px inherit;outline:none;user-select:text}',
      '.hdmp-in:focus{border-color:#c92a32}',
      '.hdmp-code{text-transform:uppercase;letter-spacing:6px;text-align:center;font-size:18px!important;font-weight:800!important}',
      '.hdmp-btn{width:100%;border:2px solid #c92a32;border-radius:11px;padding:11px 12px;font:800 14.5px inherit;letter-spacing:1px;color:#fff4e6;background:linear-gradient(180deg,#a81c24 0%,#650e13 100%);box-shadow:0 4px 12px rgba(0,0,0,0.5);cursor:pointer;text-shadow:0 2px 2px #1c0202}',
      '.hdmp-btn:active{transform:scale(0.98)}',
      '.hdmp-btn.sec{background:linear-gradient(180deg,#332024 0%,#1d1114 100%);border-color:#693439;font-size:13px;padding:9px 10px}',
      '.hdmp-btn.grn{background:linear-gradient(180deg,#1f6f3b 0%,#124222 100%);border-color:#34a85a;font-size:13px;padding:9px 10px}',
      '.hdmp-row{display:flex;gap:8px;align-items:center}',
      '.hdmp-box{background:#0e0608;border:1px solid #4e171b;border-radius:12px;padding:10px;display:flex;flex-direction:column;gap:8px}',
      '.hdmp-lbl{font-size:11px;color:#d6b2aa;font-weight:800;letter-spacing:.7px;text-transform:uppercase}',
      '.hdmp-err{min-height:16px;text-align:center;font-size:12.5px;font-weight:600;color:#ff878b}',
      '.hdmp-rooms{max-height:112px;overflow-y:auto;display:flex;flex-direction:column;gap:6px}',
      '.hdmp-room-item{display:flex;align-items:center;justify-content:space-between;gap:8px;background:#160a0d;border:1px solid #4a171b;border-radius:9px;padding:7px 10px;font-size:12.5px}',
      '.hdmp-room-item button{border:1px solid #b5242b;background:#781318;color:#fff;border-radius:7px;padding:5px 10px;font:700 11.5px inherit;cursor:pointer;flex-shrink:0}',
      '#hdSaveBar{position:fixed;left:50%;bottom:12px;transform:translateX(-50%);z-index:99998;width:min(94vw,410px);background:linear-gradient(180deg,#251015 0%,#12080b 100%);border:2.5px solid #8c191f;border-radius:14px;box-shadow:0 14px 36px rgba(0,0,0,0.88);padding:12px 13px;color:#f5e6d3;font-family:"Trebuchet MS","Segoe UI",system-ui,sans-serif;display:flex;flex-direction:column;gap:8px}',
      '#hdSaveBar .hdmp-grid2{display:grid;grid-template-columns:1fr 1fr;gap:7px}',
      '#hdSaveBar textarea{width:100%;box-sizing:border-box;min-height:66px;background:#090406;color:#ffd8a8;border:1.5px solid #692329;border-radius:8px;padding:7px;font:11px/1.35 monospace;resize:vertical;user-select:text}'
    ].join('');
    document.head.appendChild(st);
  }

  /* ---------------- Device Save Export / Import inside Settings ---------------- */
  function buildSavePayload() {
    try { c.instance.player.Write(); } catch (e) {}
    var keys = {};
    try {
      for (var k = 0; k < localStorage.length; k++) {
        var key = localStorage.key(k);
        if (!key) continue;
        if (key === 'PlayerData' || key === 'PlayerDataItem' || key.indexOf('hd_') === 0 || key.indexOf('Player') === 0) {
          keys[key] = localStorage.getItem(key);
        }
      }
    } catch (e) {}
    return JSON.stringify({
      app: 'HauntedDorm',
      version: 1,
      exportedAt: new Date().toISOString(),
      keys: keys
    }, null, 2);
  }

  function refreshStartGameUILive() {
    try {
      var P = c.instance.player;
      P.Read();
      try {
        var savedName = (localStorage.getItem('hd_name') || '').trim();
        if (savedName) MP.name = savedName.slice(0, 12);
      } catch (e) {}
      var ui = MP.startUI;
      if (ui && !ui._destroyed) {
        if (ui.gold3) ui.gold3.text = String(P.gold || 0);
        if (ui.updateFragmentUI) ui.updateFragmentUI();
        if (ui.updateSoundSet) ui.updateSoundSet();
        if (ui.select) {
          for (var j = 0; j < ui.select.numChildren; j++) {
            var ch = ui.select.getChildAt(j);
            if (!ch) continue;
            ch.skin = 'StartGameUI/select_1.png';
            var tx = ch.getChildByName('text');
            if (tx) tx.visible = false;
            var adv = ch.getChildByName('adv');
            if (adv) adv.visible = true;
          }
        }
        if (ui.SelectHandle) ui.SelectHandle();
      }
    } catch (err) {
      console.error('HDMP refreshStartGameUILive', err);
    }
  }

  function applyImportedSaveText(rawText) {
    if (!rawText || typeof rawText !== 'string') { toast('Empty save data'); return false; }
    var parsed;
    try { parsed = JSON.parse(rawText.trim()); } catch (e) { toast('Invalid JSON save file'); return false; }
    if (!parsed || typeof parsed !== 'object') { toast('Invalid save object'); return false; }

    var wrote = 0;
    try {
      if (parsed.keys && typeof parsed.keys === 'object') {
        Object.keys(parsed.keys).forEach(function (k) {
          var vStr = parsed.keys[k];
          if (vStr == null) return;
          localStorage.setItem(k, typeof vStr === 'string' ? vStr : JSON.stringify(vStr));
          wrote++;
        });
      } else if (parsed._playerSkin || parsed._gold != null || parsed._playerSelectIndex != null) {
        localStorage.setItem('PlayerData', JSON.stringify(parsed));
        wrote++;
      } else if (parsed.PlayerData) {
        localStorage.setItem('PlayerData', typeof parsed.PlayerData === 'string' ? parsed.PlayerData : JSON.stringify(parsed.PlayerData));
        wrote++;
      }
    } catch (e) {
      toast('Failed writing to device storage');
      return false;
    }
    if (!wrote) { toast('No Haunted Dorm data found in file'); return false; }
    refreshStartGameUILive();
    toast('Save data imported & loaded!');
    return true;
  }

  function triggerExportToDevice() {
    var jsonStr = buildSavePayload();
    var fileName = 'haunted-dorm-save.json';
    var b = bridge();
    if (b && b.exportSave) {
      b.exportSave(fileName, jsonStr);
      return;
    }
    try {
      var blob = new Blob([jsonStr], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 600);
      toast('Backup saved: ' + fileName);
    } catch (e) {
      toast('Could not download file, use Copy Code');
    }
  }

  function renderSettingsBar() {
    injectModalStyles();
    var old = document.getElementById('hdSaveBar');
    if (old) old.remove();

    var pwa = window.__HDPWA || {};
    var isNative = !!bridge();
    var canInstall = !isNative && !pwa.isStandalone && (!!pwa.deferredPrompt || pwa.isIOS);

    var bar = document.createElement('div');
    bar.id = 'hdSaveBar';
    bar.innerHTML = [
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px">',
      '  <span class="hdmp-lbl" style="color:#ffd8a8;font-size:12px">DEVICE DATA &amp; MOBILE APP</span>',
      '  <button id="hdSaveHide" type="button" style="border:1px solid #693439;background:#2b1519;color:#ffd8a8;border-radius:6px;padding:3px 8px;font:700 11px inherit;cursor:pointer">HIDE</button>',
      '</div>',
      '<div class="hdmp-grid2">',
      '  <button id="hdBtnExport" class="hdmp-btn" type="button" style="font-size:12.5px;padding:9px 8px">SAVE TO DEVICE</button>',
      '  <button id="hdBtnImport" class="hdmp-btn sec" type="button" style="font-size:12.5px;padding:9px 8px">IMPORT FILE</button>',
      '</div>',
      '<div class="hdmp-grid2">',
      '  <button id="hdBtnCopySave" class="hdmp-btn sec" type="button" style="font-size:11.5px;padding:7px 8px">COPY SAVE CODE</button>',
      '  <button id="hdBtnPasteToggle" class="hdmp-btn sec" type="button" style="font-size:11.5px;padding:7px 8px">PASTE SAVE CODE</button>',
      '</div>',
      canInstall ? '<button id="hdBtnInstallPwa" class="hdmp-btn grn" type="button" style="font-size:12.5px;padding:9px 10px">INSTALL MOBILE APP</button>' : '',
      '<div id="hdPasteArea" style="display:none;flex-direction:column;gap:6px">',
      '  <textarea id="hdSaveText" placeholder="Paste saved JSON data here..."></textarea>',
      '  <button id="hdBtnApplyPaste" class="hdmp-btn grn" type="button" style="font-size:12px;padding:8px">LOAD DATA NOW</button>',
      '</div>',
      '<input id="hdSaveFile" type="file" accept=".json,application/json,text/plain" style="display:none">'
    ].join('');
    document.body.appendChild(bar);

    document.getElementById('hdSaveHide').onclick = function () { bar.remove(); };
    document.getElementById('hdBtnExport').onclick = triggerExportToDevice;
    document.getElementById('hdBtnCopySave').onclick = function () {
      var str = buildSavePayload();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(str).then(function () { toast('Save JSON copied!'); }).catch(function () { toast('Copy failed'); });
      } else {
        document.getElementById('hdPasteArea').style.display = 'flex';
        var ta = document.getElementById('hdSaveText');
        ta.value = str; ta.select();
        try { document.execCommand('copy'); toast('Save JSON copied!'); } catch (e) {}
      }
    };
    document.getElementById('hdBtnPasteToggle').onclick = function () {
      var pa = document.getElementById('hdPasteArea');
      pa.style.display = pa.style.display === 'none' ? 'flex' : 'none';
    };
    document.getElementById('hdBtnApplyPaste').onclick = function () {
      var ta = document.getElementById('hdSaveText');
      if (applyImportedSaveText(ta.value)) {
        document.getElementById('hdPasteArea').style.display = 'none';
      }
    };

    var fileInput = document.getElementById('hdSaveFile');
    document.getElementById('hdBtnImport').onclick = function () {
      var b = bridge();
      if (b && b.importSave) {
        b.importSave();
      } else {
        fileInput.value = '';
        fileInput.click();
      }
    };
    fileInput.onchange = function (e) {
      var f = e.target.files && e.target.files[0];
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () { applyImportedSaveText(String(reader.result || '')); };
      reader.readAsText(f);
    };

    var installBtn = document.getElementById('hdBtnInstallPwa');
    if (installBtn) {
      installBtn.onclick = function () {
        var curPwa = window.__HDPWA || {};
        if (curPwa.deferredPrompt) {
          curPwa.deferredPrompt.prompt();
          curPwa.deferredPrompt.userChoice.then(function (res) {
            if (res && res.outcome === 'accepted') {
              curPwa.deferredPrompt = null;
              curPwa.isStandalone = true;
              installBtn.remove();
            }
          }).catch(function () {});
        } else if (curPwa.isIOS) {
          showIOSInstallGuide();
        }
      };
    }
  }

  function showIOSInstallGuide() {
    injectModalStyles();
    closeDialog();
    var wrap = document.createElement('div');
    wrap.id = 'hdmpDlg';
    wrap.innerHTML = [
      '<div id="hdmpCard">',
      '  <button id="hdmpClose" aria-label="Close"></button>',
      '  <h2 class="hdmp-title">INSTALL ON IPHONE</h2>',
      '  <div class="hdmp-box" style="font-size:13px;line-height:1.5">',
      '    <div>1. Tap the <b>Share</b> icon in Safari toolbar.</div>',
      '    <div>2. Scroll down and tap <b>Add to Home Screen</b>.</div>',
      '    <div>3. Launch Haunted Dorm full-screen from your Home Screen (works offline too!).</div>',
      '  </div>',
      '  <button id="hdIosOk" class="hdmp-btn" type="button">OK</button>',
      '</div>'
    ].join('');
    document.body.appendChild(wrap);
    document.getElementById('hdmpClose').onclick = closeDialog;
    document.getElementById('hdIosOk').onclick = closeDialog;
    wrap.onclick = function (e) { if (e.target === wrap) closeDialog(); };
  }

  MP.onSettingsOpen = function (startUI) {
    if (startUI) MP.startUI = startUI;
    renderSettingsBar();
  };
  MP.onSettingsClose = function () {
    var bar = document.getElementById('hdSaveBar');
    if (bar) bar.remove();
  };

  /* ---------------- Local Authoritative Host Engine (Hotspot LAN / WebRTC / Bluetooth) ---------------- */
  var LocalHost = {
    transport: null,
    engine: null,
    room: null,
    peers: {},
    nextId: 2,
    sim: null,
    tickTimer: null,
    lastStepMs: 0,
    acc: 0,

    ensureEngine: function () {
      if (LocalHost.engine) return Promise.resolve(LocalHost.engine);
      if (!SimCore || typeof SimCore.createEngine !== 'function') {
        return Promise.reject(new Error('Host simulation engine missing'));
      }
      var mapUrl = (H.u && H.u.assetRoot ? H.u.assetRoot : 'gameAssets/asset/') + 'data/mapsData.json';
      var cached = null;
      try { cached = Laya && Laya.loader && Laya.loader.getRes && Laya.loader.getRes(mapUrl); } catch (e) {}
      var p = cached
        ? Promise.resolve(cached)
        : fetch(mapUrl).then(function (r) {
            if (!r.ok) throw new Error('Map data load failed');
            return r.json();
          });
      return p.then(function (allMaps) {
        var mapObj = (allMaps && allMaps[SimCore.CFG.MAP]) || allMaps;
        LocalHost.engine = SimCore.createEngine(mapObj);
        return LocalHost.engine;
      });
    },

    start: function (transport, customCode) {
      LocalHost.stop(true);
      LocalHost.transport = transport;
      LocalHost.nextId = 2;
      LocalHost.peers = {};
      LocalHost.sim = null;
      var code = customCode || randomCode();
      var hostPlayer = { id: 1, name: SimCore.cleanName(myName()), skin: mySkin(), peerKey: 'local' };
      LocalHost.peers['local'] = hostPlayer;
      LocalHost.room = {
        code: code,
        host: 1,
        max: 6,
        players: [hostPlayer],
        ghostSkin: -1,
        status: 'lobby'
      };
      MP.mode = transport === 'bt' ? 'bt_host' : (transport === 'rtc' ? 'rtc_host' : 'lan_host');
      MP.id = 1;
      return LocalHost.ensureEngine().then(function () {
        if (!LocalHost.room) return false;
        onMsg({ t: 'hello', id: 1 });
        LocalHost.broadcastRoom();
        return true;
      }).catch(function (err) {
        toast((err && err.message) || 'Failed to start host engine');
        LocalHost.stop(false);
        return false;
      });
    },

    stop: function (silent) {
      if (LocalHost.tickTimer) { clearInterval(LocalHost.tickTimer); LocalHost.tickTimer = null; }
      var tr = LocalHost.transport;
      LocalHost.transport = null;
      LocalHost.room = null;
      LocalHost.peers = {};
      LocalHost.sim = null;
      if (!silent) {
        var b = bridge();
        if (tr === 'lan' && b && b.stopLanHost) { try { b.stopLanHost(); } catch (e) {} }
        if (tr === 'bt' && b && b.btStopHost) { try { b.btStopHost(); } catch (e) {} }
        if (tr === 'rtc') RTC.closeAll();
      }
    },

    sendToPeer: function (peerKey, obj) {
      if (peerKey === 'local') {
        setTimeout(function () { onMsg(obj); }, 0);
        return;
      }
      var str = JSON.stringify(obj);
      if (LocalHost.transport === 'lan') {
        var b = bridge();
        if (b && b.lanSendTo) b.lanSendTo(peerKey, str);
      } else if (LocalHost.transport === 'bt') {
        var bb = bridge();
        if (bb && bb.btSend) bb.btSend(peerKey, str);
      } else if (LocalHost.transport === 'rtc') {
        RTC.sendTo(peerIdOrKey(peerKey), str);
      }
    },

    broadcastAll: function (obj) {
      var str = JSON.stringify(obj);
      setTimeout(function () { onMsg(obj); }, 0);
      if (LocalHost.transport === 'lan') {
        var b = bridge();
        if (b && b.lanBroadcast) b.lanBroadcast(str);
      } else if (LocalHost.transport === 'bt') {
        var bb = bridge();
        if (bb && bb.btBroadcast) bb.btBroadcast(str);
      } else if (LocalHost.transport === 'rtc') {
        RTC.broadcast(str);
      }
    },

    broadcastRoom: function () {
      var r = LocalHost.room;
      if (!r) return;
      LocalHost.broadcastAll({
        t: 'room',
        code: r.code,
        host: r.host,
        max: r.max,
        players: r.players.map(function (p) { return { id: p.id, name: p.name, skin: p.skin }; }),
        ghostSkin: r.ghostSkin,
        playing: !!LocalHost.sim
      });
    },

    removePeer: function (peerKey) {
      var r = LocalHost.room;
      var p = LocalHost.peers[peerKey];
      delete LocalHost.peers[peerKey];
      if (!r || !p) return;
      r.players = r.players.filter(function (q) { return q.id !== p.id; });
      if (LocalHost.sim) {
        var sp = LocalHost.sim.players.filter(function (x) { return x.conn === peerKey; })[0];
        if (sp) {
          sp.human = false; sp.conn = null; sp.ix = sp.iy = 0;
          if (sp.state !== 2) LocalHost.sim.ev(sp.name + ' disconnected (Bot took over)');
        }
      } else {
        LocalHost.broadcastRoom();
      }
    },

    findSimPlayer: function (peerKey) {
      var sim = LocalHost.sim;
      if (!sim) return null;
      return sim.players.filter(function (x) { return x.conn === peerKey; })[0] || null;
    },

    handleMsg: function (peerKey, m) {
      var r = LocalHost.room;
      if (!r || !m || !m.t) return;
      var p = LocalHost.peers[peerKey];
      var eng = LocalHost.engine;

      switch (m.t) {
        case 'hello':
        case 'join': {
          if (!p) {
            if (LocalHost.sim) {
              LocalHost.sendToPeer(peerKey, { t: 'err', m: 'Match already started' });
              return;
            }
            if (r.players.length >= r.max) {
              LocalHost.sendToPeer(peerKey, { t: 'err', m: 'Room is full' });
              return;
            }
            var pid = LocalHost.nextId++;
            p = {
              id: pid,
              name: SimCore.cleanName(m.name || ('Player ' + pid)) || ('Player ' + pid),
              skin: Math.max(0, Math.min(7, (m.skin | 0))),
              peerKey: peerKey
            };
            LocalHost.peers[peerKey] = p;
            r.players.push(p);
            LocalHost.sendToPeer(peerKey, { t: 'hello', id: p.id, name: p.name, skin: p.skin });
          } else {
            if (m.name != null) {
              var nm = SimCore.cleanName(m.name);
              if (nm) p.name = nm;
            }
            if (m.skin != null) p.skin = Math.max(0, Math.min(7, (m.skin | 0)));
          }
          if (m.t === 'join' || m.autoJoin !== false) {
            LocalHost.broadcastRoom();
          }
          break;
        }
        case 'prof': {
          if (!p) return;
          if (m.name != null) {
            var nm2 = SimCore.cleanName(m.name);
            if (nm2) p.name = nm2;
          }
          if (m.skin != null) p.skin = Math.max(0, Math.min(7, (m.skin | 0)));
          if (!LocalHost.sim) LocalHost.broadcastRoom();
          break;
        }
        case 'ghost': {
          if (!p || p.id !== r.host || LocalHost.sim) return;
          var sk = (typeof m.skin === 'number' && m.skin >= 0 && m.skin <= 9) ? (m.skin | 0) : -1;
          r.ghostSkin = sk;
          LocalHost.broadcastRoom();
          break;
        }
        case 'start': {
          if (!p || p.id !== r.host || LocalHost.sim || !eng) return;
          var members = r.players.map(function (pl) {
            return { name: pl.name, skin: pl.skin, conn: pl.peerKey };
          });
          var needBots = Math.max(0, eng.CFG.SURVIVORS - members.length);
          var botList = [];
          var inBots = Array.isArray(m.bots) ? m.bots : [];
          for (var bi = 0; bi < needBots; bi++) {
            var b = inBots[bi] || {};
            botList.push({
              name: SimCore.cleanName(b.name) || ('Bot ' + (bi + 1)),
              skin: Math.max(0, Math.min(7, (b.skin != null ? b.skin : Math.floor(Math.random() * 8)) | 0))
            });
          }
          var sim = LocalHost.sim = new eng.Sim(members, botList);
          var rawG = r.ghostSkin != null ? r.ghostSkin : -1;
          sim.ghostSkin = (rawG >= 0 && rawG <= 9) ? rawG : Math.floor(Math.random() * 10);
          r.status = 'game';
          LocalHost.lastStepMs = Date.now() + 1200;
          LocalHost.acc = 0;

          Object.keys(LocalHost.peers).forEach(function (pk) {
            var sp = LocalHost.findSimPlayer(pk);
            LocalHost.sendToPeer(pk, sim.initMsg(sp ? sp.id : -1, 'survivor'));
          });
          LocalHost.broadcastAll(sim.snapshot());
          LocalHost.broadcastRoom();

          if (LocalHost.tickTimer) clearInterval(LocalHost.tickTimer);
          LocalHost.tickTimer = setInterval(function () { LocalHost.tick(); }, 1000 / eng.CFG.TICK_HZ / 2);
          break;
        }
        case 'pos': {
          var sim = LocalHost.sim;
          var sp = LocalHost.findSimPlayer(peerKey);
          if (!sp || sp.state !== 0 || !eng) return;
          var x = +m.x, yVal = +m.y;
          if (!isFinite(x) || !isFinite(yVal)) return;
          var now = Date.now();
          var first = !sp.lastPos;
          var dtp = Math.min(1.5, Math.max(0.05, (now - (sp.lastPos || now - 100)) / 1000));
          sp.lastPos = now;
          var tx = Math.floor(x), ty = Math.floor(yVal);
          var dr = sim.doorAt(tx, ty);
          var maxJump = first ? 4.0 : eng.CFG.HUMAN_SPEED * 2.5 * dtp + 0.8;
          if (eng.isFloor(tx, ty) && !(dr && dr.closed && dr.doorHp > 0) && Math.hypot(x - sp.x, yVal - sp.y) <= maxJump) {
            sp.x = x; sp.y = yVal;
          } else {
            LocalHost.sendToPeer(peerKey, { t: 'fix', x: sp.x, y: sp.y });
          }
          break;
        }
        case 'build': {
          var spB = LocalHost.findSimPlayer(peerKey);
          if (!spB || !LocalHost.sim) return;
          var errB = LocalHost.sim.buildReq(spB, m.name, m.x | 0, m.y | 0);
          if (errB) {
            LocalHost.sendToPeer(peerKey, { t: 'toast', m: errB });
            LocalHost.sendToPeer(peerKey, { t: 'denied', what: 'build', name: String(m.name) });
          }
          break;
        }
        case 'dismantle': {
          var spD = LocalHost.findSimPlayer(peerKey);
          if (!spD || !LocalHost.sim) return;
          var errD = LocalHost.sim.dismantleReq(spD, m.x | 0, m.y | 0);
          if (errD) LocalHost.sendToPeer(peerKey, { t: 'toast', m: errD });
          break;
        }
        case 'up': {
          var spU = LocalHost.findSimPlayer(peerKey);
          if (!spU || !LocalHost.sim) return;
          var errU = LocalHost.sim.upgrade(spU, String(m.w));
          if (errU) LocalHost.sendToPeer(peerKey, { t: 'toast', m: errU });
          break;
        }
        case 'sleep': {
          var spS = LocalHost.findSimPlayer(peerKey);
          if (!spS || !LocalHost.sim) return;
          var errS = null;
          if (m.on === false) LocalHost.sim.wake(spS);
          else if (spS.state !== 1) errS = LocalHost.sim.sleepReq(spS, (m.room | 0) === m.room ? m.room : -1);
          if (errS) {
            LocalHost.sendToPeer(peerKey, { t: 'toast', m: errS });
            LocalHost.sendToPeer(peerKey, { t: 'denied', what: 'sleep' });
          }
          break;
        }
        case 'door': {
          var spDr = LocalHost.findSimPlayer(peerKey);
          if (!spDr || !LocalHost.sim) return;
          LocalHost.sim.doorReq(spDr, (m.room | 0) === m.room ? m.room : -1, !!m.open);
          break;
        }
        case 'leave':
          if (peerKey === 'local') LocalHost.stop(false);
          else LocalHost.removePeer(peerKey);
          break;
      }
    },

    tick: function () {
      var r = LocalHost.room, sim = LocalHost.sim, eng = LocalHost.engine;
      if (!r || !sim || !eng) return;
      var now = Date.now();
      if (now < LocalHost.lastStepMs) return;
      LocalHost.acc += Math.min(0.25, (now - LocalHost.lastStepMs) / 1000);
      LocalHost.lastStepMs = now;
      var dt = 1 / eng.CFG.TICK_HZ;
      var stepped = false;
      while (LocalHost.acc >= dt) { sim.step(dt); LocalHost.acc -= dt; stepped = true; }
      if (!stepped) return;
      LocalHost.broadcastAll(sim.snapshot());
      if (sim.over) {
        clearInterval(LocalHost.tickTimer);
        LocalHost.tickTimer = null;
        var res = sim.result || { winner: 'ghost', alive: [] };
        LocalHost.broadcastAll({ t: 'end', winner: res.winner, msg: res.msg, time: res.time, ghostLv: res.ghostLv, alive: res.alive });
        LocalHost.sim = null;
        r.status = 'lobby';
      }
    }
  };
  function peerIdOrKey(k) { return k; }

  function randomCode() {
    var ch = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', out = '';
    for (var k = 0; k < 4; k++) out += ch[Math.floor(Math.random() * ch.length)];
    return out;
  }

  /* ---------------- Browser WebRTC P2P Direct Host / Join ---------------- */
  var RTC = {
    peers: {},
    nextPeerId: 1,
    clientPc: null,
    clientDc: null,
    cfg: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] },

    closeAll: function () {
      Object.keys(RTC.peers).forEach(function (id) {
        try { RTC.peers[id].dc && RTC.peers[id].dc.close(); } catch (e) {}
        try { RTC.peers[id].pc && RTC.peers[id].pc.close(); } catch (e) {}
      });
      RTC.peers = {};
      try { RTC.clientDc && RTC.clientDc.close(); } catch (e) {}
      try { RTC.clientPc && RTC.clientPc.close(); } catch (e) {}
      RTC.clientDc = null; RTC.clientPc = null;
    },
    sendTo: function (peerId, str) {
      var p = RTC.peers[peerId];
      if (p && p.dc && p.dc.readyState === 'open') p.dc.send(str);
    },
    broadcast: function (str) {
      Object.keys(RTC.peers).forEach(function (id) { RTC.sendTo(id, str); });
    },
    waitIce: function (pc, timeoutMs) {
      return new Promise(function (resolve) {
        if (pc.iceGatheringState === 'complete') return resolve();
        var done = false;
        function finish() {
          if (done) return;
          done = true;
          pc.removeEventListener('icegatheringstatechange', onChg);
          resolve();
        }
        function onChg() { if (pc.iceGatheringState === 'complete') finish(); }
        pc.addEventListener('icegatheringstatechange', onChg);
        setTimeout(finish, timeoutMs || 1800);
      });
    },
    createHostInvite: function () {
      if (typeof RTCPeerConnection === 'undefined') return Promise.reject(new Error('WebRTC unsupported'));
      var ready = (MP.mode === 'rtc_host' && LocalHost.room && LocalHost.engine)
        ? Promise.resolve(true)
        : LocalHost.start('rtc', 'P2PH');
      return ready.then(function (ok) {
        if (!ok) throw new Error('Could not initialize P2P host');
        var peerId = 'rtc_' + (RTC.nextPeerId++);
        var pc = new RTCPeerConnection(RTC.cfg);
        var dc = pc.createDataChannel('hdmp', { ordered: true });
        RTC.peers[peerId] = { pc: pc, dc: dc };
        dc.onopen = function () {
          toast('P2P Friend connected!');
        };
        dc.onmessage = function (ev) {
          try { LocalHost.handleMsg(peerId, JSON.parse(ev.data)); } catch (e) {}
        };
        dc.onclose = function () {
          LocalHost.removePeer(peerId);
          delete RTC.peers[peerId];
        };
        return pc.createOffer()
          .then(function (offer) { return pc.setLocalDescription(offer); })
          .then(function () { return RTC.waitIce(pc, 1800); })
          .then(function () {
            return {
              peerId: peerId,
              code: btoa(unescape(encodeURIComponent(JSON.stringify(pc.localDescription))))
            };
          });
      });
    },
    acceptAnswer: function (peerId, answerB64) {
      var entry = RTC.peers[peerId];
      if (!entry) return Promise.reject(new Error('Invite session expired'));
      var desc = JSON.parse(decodeURIComponent(escape(atob(answerB64.trim()))));
      return entry.pc.setRemoteDescription(desc);
    },
    joinByOffer: function (offerB64) {
      if (typeof RTCPeerConnection === 'undefined') return Promise.reject(new Error('WebRTC unsupported'));
      RTC.closeAll();
      var offer = JSON.parse(decodeURIComponent(escape(atob(offerB64.trim()))));
      var pc = RTC.clientPc = new RTCPeerConnection(RTC.cfg);
      pc.ondatachannel = function (ev) {
        var dc = RTC.clientDc = ev.channel;
        dc.onopen = function () {
          MP.mode = 'rtc_client';
          send({ t: 'hello', name: myName(), skin: mySkin() });
          send({ t: 'join', code: 'AUTO', name: myName(), skin: mySkin(), autoJoin: true });
        };
        dc.onmessage = function (mev) {
          try { onMsg(JSON.parse(mev.data)); } catch (e) {}
        };
        dc.onclose = function () {
          if (MP.inGame && !MP.gameOverDone) toast('P2P host disconnected');
        };
      };
      return pc.setRemoteDescription(offer)
        .then(function () { return pc.createAnswer(); })
        .then(function (ans) { return pc.setLocalDescription(ans); })
        .then(function () { return RTC.waitIce(pc, 1800); })
        .then(function () {
          return btoa(unescape(encodeURIComponent(JSON.stringify(pc.localDescription))));
        });
    }
  };

  function showRtcAddFriendModal() {
    injectModalStyles();
    closeDialog();
    var wrap = document.createElement('div');
    wrap.id = 'hdmpDlg';
    wrap.innerHTML = [
      '<div id="hdmpCard">',
      '  <button id="hdmpClose" aria-label="Close"></button>',
      '  <h2 class="hdmp-title">ADD P2P FRIEND</h2>',
      '  <div id="hdP2pBox" class="hdmp-box"><div style="font-size:12px;color:#ffd8a8">Creating Offer code...</div></div>',
      '  <div id="hdmpErr" class="hdmp-err"></div>',
      '</div>'
    ].join('');
    document.body.appendChild(wrap);
    document.getElementById('hdmpClose').onclick = closeDialog;
    wrap.onclick = function (e) { if (e.target === wrap) closeDialog(); };
    RTC.createHostInvite().then(function (inv) {
      var box = document.getElementById('hdP2pBox');
      if (!box) return;
      box.innerHTML = [
        '<div style="font-size:11px;color:#d6b2aa">1. Share this <b>Host Offer</b> with your friend:</div>',
        '<textarea id="hdRtcOfferOut" class="hdmp-in" style="font:11px monospace;min-height:52px" readonly>' + esc(inv.code) + '</textarea>',
        '<div style="font-size:11px;color:#d6b2aa">2. Paste friend\'s <b>Answer Code</b> below:</div>',
        '<textarea id="hdRtcAnsIn" class="hdmp-in" style="font:11px monospace;min-height:52px" placeholder="Paste Answer code..."></textarea>',
        '<button id="hdRtcAcceptBtn" class="hdmp-btn grn" type="button" style="font-size:12px;padding:8px">CONNECT FRIEND</button>'
      ].join('');
      document.getElementById('hdRtcAcceptBtn').onclick = function () {
        var ans = document.getElementById('hdRtcAnsIn').value;
        RTC.acceptAnswer(inv.peerId, ans).then(function () { closeDialog(); }).catch(function () { dlgErr('Invalid Answer code'); });
      };
    }).catch(function (e) { dlgErr(e.message || 'WebRTC error'); });
  }

  /* ---------------- Native Flutter Bridge Callbacks (LAN Host & Bluetooth RFCOMM & Save) ---------------- */
  window.__HD_NATIVE_EVENT = function (ev) {
    if (!ev || !ev.type) return;
    switch (ev.type) {
      case 'save_exported':
        toast(ev.ok ? ('Saved to device: ' + (ev.name || 'haunted-dorm-save.json')) : 'Save cancelled');
        break;
      case 'save_imported':
        if (ev.ok && ev.content) applyImportedSaveText(ev.content);
        else if (ev.error) toast(ev.error);
        break;
      case 'lan_host_started':
        MP.hostIpLabel = ev.ip ? (ev.ip + ':' + (ev.port || 3000)) : ('Port ' + (ev.port || 3000));
        if (MP.ui) renderMatching();
        toast('Hotspot Host active: ' + MP.hostIpLabel);
        break;
      case 'lan_peer_joined':
        toast('Player connected on Hotspot');
        break;
      case 'lan_peer_left':
        if (MP.mode === 'lan_host') LocalHost.removePeer(ev.peerId);
        break;
      case 'lan_msg':
        if (MP.mode === 'lan_host' && ev.data) {
          try { LocalHost.handleMsg(ev.peerId, JSON.parse(ev.data)); } catch (e) {}
        }
        break;
      case 'bt_devices':
        renderBtDevicesList(ev.devices || []);
        break;
      case 'bt_host_started':
        toast('Bluetooth Host ready (Internet OFF OK)');
        if (MP.ui) renderMatching();
        break;
      case 'bt_peer_joined':
        toast('Bluetooth friend joined!');
        break;
      case 'bt_peer_left':
        if (MP.mode === 'bt_host') LocalHost.removePeer(ev.peerId);
        break;
      case 'bt_client_connected':
        MP.mode = 'bt_client';
        send({ t: 'hello', name: myName(), skin: mySkin() });
        send({ t: 'join', code: 'AUTO', name: myName(), skin: mySkin(), autoJoin: true });
        break;
      case 'bt_client_disconnected':
        if (MP.inGame && !MP.gameOverDone) toast('Bluetooth host disconnected');
        else if (MP.active) toast('Bluetooth disconnected');
        break;
      case 'bt_msg':
        if (MP.mode === 'bt_host' && ev.data) {
          try { LocalHost.handleMsg(ev.peerId, JSON.parse(ev.data)); } catch (e) {}
        } else if (MP.mode === 'bt_client' && ev.data) {
          try { onMsg(JSON.parse(ev.data)); } catch (e) {}
        }
        break;
      case 'bt_error':
        dlgErr(ev.message || 'Bluetooth error');
        toast(ev.message || 'Bluetooth error');
        break;
    }
  };

  /* ---------------- StartGameUI native Laya button ---------------- */
  MP.mountStartUI = function (startUI) {
    MP.startUI = startUI;
    try {
      if (!startUI.centerBox.getChildByName('mpBtn')) {
        var mpBtn = new Laya.Image();
        mpBtn.name = 'mpBtn';
        mpBtn.skin = 'StartGameUI/redBtn.png';
        mpBtn.width = 390;
        mpBtn.height = 106;
        mpBtn.pivot(195, 53);
        mpBtn.pos(320, 845);
        mpBtn.mouseEnabled = true;

        var lbl = new Laya.Label();
        lbl.text = 'MULTIPLAYER';
        lbl.width = 390;
        lbl.height = 106;
        lbl.align = 'center';
        lbl.valign = 'middle';
        lbl.fontSize = 36;
        lbl.bold = true;
        lbl.color = '#f5e6d3';
        lbl.stroke = 5;
        lbl.strokeColor = '#280404';
        mpBtn.addChild(lbl);

        v.instance.AddBtnEvent([mpBtn]);
        mpBtn.on(Laya.Event.CLICK, null, function () { MP.open(); });
        startUI.centerBox.addChild(mpBtn);
        MP.mpBtn = mpBtn;
      }

      if (autoOpenMp && !MP._autoJoinHandled) {
        MP._autoJoinHandled = true;
        setTimeout(function () {
          if (MP.pendingJoin) {
            var code = MP.pendingJoin;
            MP.pendingJoin = '';
            MP.open();
            var inp = document.getElementById('hdmpCode');
            if (inp) inp.value = code;
            connect(null, function () {
              send({ t: 'join', code: code, name: myName(), skin: mySkin() });
            });
          } else {
            MP.open();
          }
        }, 350);
      }
    } catch (e) {
      console.error('HDMP mountStartUI', e);
    }
  };

  /* ---------------- WebSocket (Cloud OR Custom Hotspot/LAN IP) ---------------- */
  function normalizeWsUrl(raw) {
    var s = String(raw || '').trim();
    if (!s) {
      var proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
      return proto + location.host + '/ws';
    }
    if (!/^wss?:\/\//i.test(s)) {
      s = s.replace(/^https?:\/\//i, '');
      s = 'ws://' + s;
    }
    if (s.indexOf('/', s.indexOf('://') + 3) === -1) {
      s = s + '/ws';
    }
    return s;
  }

  function closeWsOnly() {
    if (MP.ws) {
      try { MP.ws._manualClose = true; MP.ws.close(); } catch (e) {}
      MP.ws = null;
    }
  }

  function connect(targetUrl, cb) {
    if (typeof targetUrl === 'function') { cb = targetUrl; targetUrl = null; }
    var url = normalizeWsUrl(targetUrl);
    MP.mode = targetUrl ? 'custom_ws' : 'cloud';

    if (MP.ws && MP.ws._url === url && MP.ws.readyState === 1) {
      send({ t: 'hello', name: myName(), skin: mySkin() });
      return cb && cb();
    }
    if (MP.ws && MP.ws._url === url && MP.ws.readyState === 0) {
      MP.ws.addEventListener('open', function onOpen() {
        MP.ws.removeEventListener('open', onOpen);
        cb && cb();
      });
      return;
    }
    closeWsOnly();
    var ws;
    try { ws = new WebSocket(url); } catch (err) { dlgErr('Invalid Host IP or URL'); return; }
    ws._url = url;
    MP.ws = ws;
    ws.onopen = function () {
      send({ t: 'hello', name: myName(), skin: mySkin() });
      cb && cb();
    };
    ws.onmessage = function (e) {
      try { onMsg(JSON.parse(e.data)); } catch (err) { console.error('HDMP msg', err); }
    };
    ws.onclose = function () {
      var manual = ws._manualClose;
      if (MP.ws === ws) MP.ws = null;
      if (manual) return;
      if (MP.inGame && !MP.gameOverDone) toast('Connection lost');
      else if (MP.active && !MP.inGame) toast('Disconnected from lobby');
    };
    ws.onerror = function () {
      dlgErr(targetUrl ? ('Unable to reach Host: ' + targetUrl) : 'Unable to reach game server');
    };
  }

  function onMsg(m) {
    handleExtra(m);
    switch (m.t) {
      case 'hello':
        MP.id = m.id;
        break;
      case 'room':
        MP.room = m;
        closeDialog();
        if (!MP.active) { MP.active = true; openMatching(); } else renderMatching();
        break;
      case 'err':
        dlgErr(m.m);
        if (MP.active) toast(m.m);
        break;
      case 'toast':
        toast(m.m);
        break;
      case 'left':
        MP.active = false;
        MP.room = null;
        break;
      case 'init':
        MP.init = m;
        onInit(m);
        break;
      case 's':
        MP.snap = m;
        if (MP.onSnap) MP.onSnap(m);
        break;
      case 'end':
        if (MP.onEnd) MP.onEnd(m);
        break;
    }
  }

  /* ---------------- Multiplayer Lobby Modal ---------------- */
  function esc(str) {
    return String(str).replace(/[&<>"]/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch];
    });
  }
  function dlgErr(msg) {
    var e = document.getElementById('hdmpErr');
    if (e) e.textContent = msg || '';
  }
  function closeDialog() {
    if (MP.roomPoll) { clearInterval(MP.roomPoll); MP.roomPoll = null; }
    var d = document.getElementById('hdmpDlg');
    if (d) d.remove();
  }

  function showModal(initialTab) {
    injectModalStyles();
    closeDialog();
    var wrap = document.createElement('div');
    wrap.id = 'hdmpDlg';
    wrap.innerHTML = '<div id="hdmpCard"><button id="hdmpClose" aria-label="Close"></button><div id="hdmpBody"></div></div>';
    document.body.appendChild(wrap);
    document.getElementById('hdmpClose').onclick = closeDialog;
    wrap.onclick = function (e) { if (e.target === wrap) closeDialog(); };
    renderModalTab(initialTab || 'online');
  }

  var activeTab = 'online';
  function renderModalTab(tab) {
    activeTab = tab || 'online';
    if (MP.roomPoll) { clearInterval(MP.roomPoll); MP.roomPoll = null; }
    var body = document.getElementById('hdmpBody');
    if (!body) return;
    var hasNative = !!bridge();

    var headerHtml = [
      '<h2 class="hdmp-title">MULTIPLAYER</h2>',
      '<div class="hdmp-sub">Online · 1-Net Hotspot Host · Offline Bluetooth</div>',
      '<div class="hdmp-tabs">',
      '  <button id="hdTabOnline" class="hdmp-tab ' + (activeTab === 'online' ? 'on' : '') + '" type="button">ONLINE / HOTSPOT</button>',
      '  <button id="hdTabBt" class="hdmp-tab ' + (activeTab === 'bt' ? 'on' : '') + '" type="button">BLUETOOTH (NET OFF)</button>',
      '</div>',
      '<div class="hdmp-avatar">',
      '  <img src="StartGameUI/player_' + mySkin() + '.png" alt="avatar">',
      '  <div style="flex:1;min-width:0">',
      '    <input id="hdmpName" class="hdmp-in" type="text" maxlength="12" placeholder="Your Name" value="' + esc(myName()) + '" style="padding:7px 10px;font-size:14px">',
      '  </div>',
      '</div>'
    ].join('');

    if (activeTab === 'online') {
      body.innerHTML = headerHtml + [
        '<div style="display:flex;flex-direction:column;gap:9px">',
        '  <button id="hdmpCreate" class="hdmp-btn" type="button">CREATE ONLINE ROOM</button>',
        '  <div class="hdmp-row">',
        '    <input id="hdmpCode" class="hdmp-in hdmp-code" type="text" maxlength="4" placeholder="CODE">',
        '    <button id="hdmpJoin" class="hdmp-btn sec" style="width:110px" type="button">JOIN</button>',
        '  </div>',
        '  <div class="hdmp-lbl">OPEN ONLINE ROOMS</div>',
        '  <div id="hdmpRooms" class="hdmp-rooms"><div style="font-size:12px;color:#8c7470;text-align:center;padding:6px">Checking open rooms...</div></div>',
        '  <div class="hdmp-box">',
        '    <div class="hdmp-lbl">1-NET MOBILE HOTSPOT / LOCAL WIFI HOST</div>',
        hasNative
          ? '    <button id="hdHostLanBtn" class="hdmp-btn grn" type="button">HOST ON THIS HOTSPOT / WIFI</button>'
          : '    <div style="font-size:11.5px;color:#c9aba5">Join a friend\'s Hotspot Phone Host or start a Direct P2P Host below:</div>',
        '    <div class="hdmp-row">',
        '      <input id="hdHostIpIn" class="hdmp-in" type="text" placeholder="Host IP (e.g. 192.168.43.1:3000)" value="' + esc(MP.customUrl || '') + '" style="font-size:12.5px;padding:8px 10px">',
        '      <button id="hdJoinIpBtn" class="hdmp-btn sec" style="width:98px;flex-shrink:0" type="button">JOIN IP</button>',
        '    </div>',
        !hasNative ? [
          '    <div class="hdmp-row">',
          '      <button id="hdP2pHostBtn" class="hdmp-btn sec" type="button">P2P HOST</button>',
          '      <button id="hdP2pJoinBtn" class="hdmp-btn sec" type="button">P2P JOIN</button>',
          '    </div>',
          '    <div id="hdP2pBox" style="display:none;flex-direction:column;gap:6px"></div>'
        ].join('') : '',
        '  </div>',
        '  <div id="hdmpErr" class="hdmp-err"></div>',
        '</div>'
      ].join('');
    } else {
      body.innerHTML = headerHtml + [
        '<div style="display:flex;flex-direction:column;gap:9px">',
        '  <div class="hdmp-box">',
        '    <div class="hdmp-lbl">OFFLINE BLUETOOTH MULTIPLAYER (NO INTERNET)</div>',
        hasNative ? [
          '    <div style="font-size:11.5px;color:#c9aba5">Turn on Bluetooth (Internet/Data can stay OFF). 1 phone hosts, paired friends tap Connect.</div>',
          '    <button id="hdBtHostBtn" class="hdmp-btn" type="button">HOST GAME VIA BLUETOOTH</button>',
          '    <button id="hdBtScanBtn" class="hdmp-btn sec" type="button">SHOW PAIRED / NEARBY DEVICES</button>',
          '    <div id="hdBtList" class="hdmp-rooms"><div style="font-size:12px;color:#8c7470;text-align:center;padding:8px">Tap above to load paired phones</div></div>'
        ].join('') : [
          '    <div style="font-size:12px;line-height:1.45;color:#ffd8a8">Web browsers block offline Bluetooth server sockets. For <b>No-Internet Offline Bluetooth Play</b>, build &amp; install the included <b>Flutter Android App</b> (<code>flutter_app/</code>).</div>',
          '    <div style="font-size:11.5px;color:#c9aba5">Playing right now in mobile Chrome without internet? Turn on <b>Mobile Hotspot</b> on 1 phone and use the <b>Hotspot / IP Host</b> tab — works offline over Wi-Fi Hotspot too!</div>',
          '    <button id="hdGoHotspot" class="hdmp-btn grn" type="button">SWITCH TO HOTSPOT / P2P MODE</button>'
        ].join(''),
        '  </div>',
        '  <div id="hdmpErr" class="hdmp-err"></div>',
        '</div>'
      ].join('');
    }

    document.getElementById('hdTabOnline').onclick = function () { renderModalTab('online'); };
    document.getElementById('hdTabBt').onclick = function () { renderModalTab('bt'); };
    var nameIn = document.getElementById('hdmpName');
    nameIn.oninput = function () { saveName(nameIn.value); };

    if (activeTab === 'online') {
      var codeIn = document.getElementById('hdmpCode');
      if (MP.pendingJoin) { codeIn.value = MP.pendingJoin; MP.pendingJoin = ''; }

      document.getElementById('hdmpCreate').onclick = function () {
        var nm = saveName(nameIn.value);
        dlgErr('');
        connect(null, function () { send({ t: 'create', name: nm, skin: mySkin() }); });
      };
      document.getElementById('hdmpJoin').onclick = function () {
        var nm = saveName(nameIn.value);
        var code = (codeIn.value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (code.length < 4) { dlgErr('Enter 4-letter room code'); return; }
        dlgErr('');
        connect(null, function () { send({ t: 'join', code: code, name: nm, skin: mySkin() }); });
      };
      codeIn.onkeydown = function (e) { if (e.key === 'Enter') document.getElementById('hdmpJoin').click(); };

      var hostLanBtn = document.getElementById('hdHostLanBtn');
      if (hostLanBtn) {
        hostLanBtn.onclick = function () {
          saveName(nameIn.value);
          dlgErr('');
          closeWsOnly();
          LocalHost.start('lan').then(function (ok) {
            if (ok) bridge().startLanHost(3000);
          });
        };
      }

      var ipIn = document.getElementById('hdHostIpIn');
      document.getElementById('hdJoinIpBtn').onclick = function () {
        var nm = saveName(nameIn.value);
        var rawIp = (ipIn.value || '').trim();
        if (!rawIp) { dlgErr('Enter Host IP (e.g. 192.168.43.1:3000)'); return; }
        try { localStorage.setItem('hd_custom_host', rawIp); MP.customUrl = rawIp; } catch (e) {}
        dlgErr('');
        connect(rawIp, function () {
          send({ t: 'join', code: 'AUTO', name: nm, skin: mySkin(), autoJoin: true });
        });
      };

      var p2pHostBtn = document.getElementById('hdP2pHostBtn');
      var p2pJoinBtn = document.getElementById('hdP2pJoinBtn');
      if (p2pHostBtn && p2pJoinBtn) {
        p2pHostBtn.onclick = function () { openP2pFlow('host'); };
        p2pJoinBtn.onclick = function () { openP2pFlow('join'); };
      }

      function loadRooms() {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          var ob = document.getElementById('hdmpRooms');
          if (ob) ob.innerHTML = '<div style="font-size:12px;color:#8c7470;text-align:center;padding:6px">Offline — use Hotspot IP or Bluetooth</div>';
          return;
        }
        fetch('/api/rooms', { cache: 'no-store' })
          .then(function (r) { return r.json(); })
          .then(function (data) {
            var box = document.getElementById('hdmpRooms');
            if (!box) return;
            var list = (data && data.rooms) || [];
            if (!list.length) {
              box.innerHTML = '<div style="font-size:12px;color:#8c7470;text-align:center;padding:6px">No open rooms yet — Create one!</div>';
              return;
            }
            box.innerHTML = list.map(function (r) {
              return '<div class="hdmp-room-item"><span><b>' + esc(r.code) + '</b> · ' + esc(r.hostName) + ' (' + r.players + '/' + r.max + ')</span><button data-code="' + esc(r.code) + '" type="button">JOIN</button></div>';
            }).join('');
            box.querySelectorAll('button[data-code]').forEach(function (b) {
              b.onclick = function () {
                var nm = saveName(nameIn.value);
                var code = b.getAttribute('data-code');
                connect(null, function () { send({ t: 'join', code: code, name: nm, skin: mySkin() }); });
              };
            });
          }).catch(function () {});
      }
      loadRooms();
      MP.roomPoll = setInterval(loadRooms, 2500);
    } else {
      var goHs = document.getElementById('hdGoHotspot');
      if (goHs) goHs.onclick = function () { renderModalTab('online'); };

      var btHostBtn = document.getElementById('hdBtHostBtn');
      var btScanBtn = document.getElementById('hdBtScanBtn');
      if (btHostBtn && btScanBtn) {
        btHostBtn.onclick = function () {
          saveName(nameIn.value);
          dlgErr('');
          closeWsOnly();
          LocalHost.start('bt', 'BT01').then(function (ok) {
            if (ok) bridge().btStartHost();
          });
        };
        btScanBtn.onclick = function () {
          saveName(nameIn.value);
          dlgErr('');
          bridge().btListDevices();
        };
      }
    }
  }

  function renderBtDevicesList(devices) {
    var list = document.getElementById('hdBtList');
    if (!list) return;
    if (!devices || !devices.length) {
      list.innerHTML = '<div style="font-size:12px;color:#8c7470;text-align:center;padding:8px">No paired Bluetooth phones found. Pair in Android Bluetooth Settings first!</div>';
      return;
    }
    list.innerHTML = devices.map(function (d) {
      return '<div class="hdmp-room-item"><span><b>' + esc(d.name || 'Phone') + '</b><br><small style="color:#a88d88">' + esc(d.address) + '</small></span><button data-addr="' + esc(d.address) + '" type="button">CONNECT</button></div>';
    }).join('');
    list.querySelectorAll('button[data-addr]').forEach(function (btn) {
      btn.onclick = function () {
        dlgErr('Connecting Bluetooth...');
        closeWsOnly();
        LocalHost.stop(false);
        bridge().btConnect(btn.getAttribute('data-addr'));
      };
    });
  }

  function openP2pFlow(kind) {
    var box = document.getElementById('hdP2pBox');
    if (!box) return;
    box.style.display = 'flex';
    if (kind === 'host') {
      box.innerHTML = '<div style="font-size:11.5px;color:#ffd8a8">Generating P2P invite code...</div>';
      RTC.createHostInvite().then(function (inv) {
        box.innerHTML = [
          '<div style="font-size:11px;color:#d6b2aa">1. Share this <b>Host Offer</b> with your friend:</div>',
          '<textarea id="hdRtcOfferOut" class="hdmp-in" style="font:11px monospace;min-height:48px" readonly>' + esc(inv.code) + '</textarea>',
          '<div style="font-size:11px;color:#d6b2aa">2. Paste friend\'s <b>Answer Code</b> below:</div>',
          '<textarea id="hdRtcAnsIn" class="hdmp-in" style="font:11px monospace;min-height:48px" placeholder="Paste Answer code..."></textarea>',
          '<button id="hdRtcAcceptBtn" class="hdmp-btn grn" type="button" style="font-size:12px;padding:8px">CONNECT FRIEND</button>'
        ].join('');
        document.getElementById('hdRtcAcceptBtn').onclick = function () {
          var ans = document.getElementById('hdRtcAnsIn').value;
          RTC.acceptAnswer(inv.peerId, ans).catch(function () { dlgErr('Invalid Answer code'); });
        };
      }).catch(function (e) { dlgErr(e.message || 'WebRTC error'); });
    } else {
      box.innerHTML = [
        '<div style="font-size:11px;color:#d6b2aa">1. Paste Host\'s <b>Offer Code</b> below:</div>',
        '<textarea id="hdRtcOfferIn" class="hdmp-in" style="font:11px monospace;min-height:48px" placeholder="Paste Offer code..."></textarea>',
        '<button id="hdRtcGenAns" class="hdmp-btn grn" type="button" style="font-size:12px;padding:8px">GENERATE ANSWER</button>',
        '<textarea id="hdRtcAnsOut" class="hdmp-in" style="font:11px monospace;min-height:48px;display:none" readonly></textarea>'
      ].join('');
      document.getElementById('hdRtcGenAns').onclick = function () {
        var offer = document.getElementById('hdRtcOfferIn').value;
        RTC.joinByOffer(offer).then(function (ans) {
          var out = document.getElementById('hdRtcAnsOut');
          out.style.display = 'block';
          out.value = ans;
          toast('Send this Answer code back to Host!');
        }).catch(function () { dlgErr('Invalid Offer code'); });
      };
    }
  }

  MP.open = function () {
    showModal('online');
  };

  /* ---------------- original MatchingUI, driven by the room ---------------- */
  function openMatching() {
    i.mode = t.Normal;
    y.instance.Fire(y.instance.GM_SELECTMAP, 0);
    var S = Be.instance.script;
    if (Be.instance.Show('macthingUI')) S.startGameUI.Hide();
  }

  var SLOTS = [2, 1, 3, 4, 5, 6];
  function setHead(ui, slot, skin, name, animate) {
    var h = ui.heads.getChildAt(slot);
    if (!h) return;
    h.skin = skin;
    var nm = h.getChildByName('name');
    if (nm) nm.text = name;
    if (animate) {
      v.instance.Shake(h, .2);
      try { B.instance.PlaySound(B.instance.Other_sound.MP); } catch (e) {}
    }
  }
  function resetHeads(ui) {
    for (var k = 0; k < ui.heads.numChildren - 1; k++) setHead(ui, k, 'pipei/z20kb3.png', '????', false);
  }
  function renderMatching() {
    var ui = MP.ui, R = MP.room;
    if (!ui || !R || !ui.heads) return;
    resetHeads(ui);
    var list = R.players.slice();
    list.sort(function (a, b) { return (a.id === MP.id ? -1 : 0) - (b.id === MP.id ? -1 : 0); });
    var shown = {};
    list.forEach(function (p, idx) {
      if (idx < SLOTS.length) {
        setHead(ui, SLOTS[idx], 'StartGameUI/player_' + (p.skin | 0) + '.png', p.name, !MP.shown[p.id]);
        shown[p.id] = 1;
      }
    });
    var gSkin = R.ghostSkin != null ? R.ghostSkin : -1;
    var isHost = R.host === MP.id;
    var gHeadSkin = (gSkin >= 0 && gSkin <= 9) ? ('StartGameUI/mg_' + gSkin + '.png') : 'pipei/z20kb3.png';
    var gName = (gSkin >= 0 && gSkin <= 9 ? ghostNameOf(gSkin) : 'Random Demon') + (isHost ? ' (Tap)' : '');
    setHead(ui, 0, gHeadSkin, gName, false);
    var ghostHead = ui.heads.getChildAt(0);
    if (ghostHead && !ghostHead._mpGhostHook) {
      ghostHead._mpGhostHook = true;
      ghostHead.mouseEnabled = true;
      ghostHead.on(Laya.Event.CLICK, null, function () {
        if (!MP.active || !MP.room || MP.room.host !== MP.id) return;
        var curG = MP.room.ghostSkin != null ? MP.room.ghostSkin : -1;
        var idx = GHOST_CYCLE.indexOf(curG);
        var next = GHOST_CYCLE[(idx + 1) % GHOST_CYCLE.length];
        send({ t: 'ghost', skin: next });
      });
    }
    MP.shown = shown;
    if (ui.ModeTitle) {
      if (MP.mode === 'lan_host') ui.ModeTitle.text = MP.hostIpLabel ? ('IP ' + MP.hostIpLabel) : 'HOTSPOT HOST';
      else if (MP.mode === 'bt_host') ui.ModeTitle.text = 'BLUETOOTH HOST';
      else if (MP.mode === 'bt_client') ui.ModeTitle.text = 'BLUETOOTH PLAY';
      else ui.ModeTitle.text = 'NORMAL MODE';
    }
    var botsCount = Math.max(0, 6 - R.players.length);
    ui.pp.text = 'CODE ' + R.code + '  ·  ' + R.players.length + '/' + R.max + (botsCount ? ' (+' + botsCount + ' BOTS)' : '');
    var iAmHost = R.host === MP.id;
    ui.startText.text = iAmHost ? 'START' : 'WAIT HOST';
    if (ui.black) ui.black.alpha = iAmHost ? 0 : 0.45;
    ui.skinBtn.visible = true;
    for (var q = 0; q < ui.skinBtn.numChildren; q++) {
      var ch = ui.skinBtn.getChildAt(q);
      if (ch.name === '') ch.visible = false;
    }
    if (MP.mode === 'lan_host' && MP.hostIpLabel) {
      ui.skinText.text = 'COPY HOST IP';
    } else if (MP.mode === 'bt_host') {
      ui.skinText.text = 'BT READY';
    } else if (MP.mode === 'rtc_host') {
      ui.skinText.text = 'ADD P2P FRIEND';
    } else {
      ui.skinText.text = 'INVITE LINK';
    }
    ui.skinText.fontSize = 32;
  }

  var oShow = D._Show, oHide = D._Hide, oMatch = D.MatchEvent, oStart = D.StartBtnClick, oBack = D.BackBtnClickEvent, oSkin = D.changeSkin;
  D._Show = function () {
    oShow.apply(this, arguments);
    if (!MP.active) {
      if (this.skinBtn) {
        for (var q = 0; q < this.skinBtn.numChildren; q++) this.skinBtn.getChildAt(q).visible = true;
      }
      if (this.skinText) this.skinText.fontSize = 40;
      return;
    }
    MP.ui = this; MP.shown = {};
    renderMatching();
  };
  D._Hide = function () {
    var r = oHide.apply(this, arguments);
    if (this.skinBtn) {
      for (var q = 0; q < this.skinBtn.numChildren; q++) this.skinBtn.getChildAt(q).visible = true;
    }
    if (this.skinText) this.skinText.fontSize = 40;
    if (MP.ui === this) MP.ui = null;
    return r;
  };
  D.MatchEvent = function () {
    if (!MP.active) return oMatch.apply(this, arguments);
  };
  D.changeSkin = function () {
    if (!MP.active) return oSkin.apply(this, arguments);
    if (!MP.room) return;
    if (MP.mode === 'lan_host' && MP.hostIpLabel) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(MP.hostIpLabel).then(function () {
          toast('Host IP copied: ' + MP.hostIpLabel);
        }).catch(function () { toast('Tell friends to join: ' + MP.hostIpLabel); });
      } else {
        toast('Tell friends to join: ' + MP.hostIpLabel);
      }
      return;
    }
    if (MP.mode === 'bt_host') {
      toast('Bluetooth Host ready! Friends connect via Bluetooth tab.');
      return;
    }
    if (MP.mode === 'rtc_host') {
      showRtcAddFriendModal();
      return;
    }
    var url = location.origin + location.pathname + '?join=' + MP.room.code;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () {
        toast('Invite link copied! Room Code: ' + MP.room.code);
      }).catch(function () { toast('Share Room Code: ' + MP.room.code); });
    } else {
      toast('Share Room Code: ' + MP.room.code);
    }
  };
  D.StartBtnClick = function () {
    if (!MP.active) return oStart.apply(this, arguments);
    v.instance.Shake(this.startGameBtn, .1);
    var R = MP.room;
    if (!R) return;
    if (R.host !== MP.id) { toast('Waiting for host to start'); return; }
    var humans = R.players.length;
    var bots = [];
    for (var k = humans; k < 6; k++) {
      var bName = '';
      try { bName = re.instance.name || ''; } catch (e) {}
      if (!bName || bName.indexOf('undefined') !== -1) bName = 'Bot ' + (k - humans + 1);
      bots.push({ name: bName, skin: Math.floor(Math.random() * 8) });
    }
    send({ t: 'start', bots: bots });
  };

  function cleanupSession() {
    send({ t: 'leave' });
    LocalHost.stop(false);
    var b = bridge();
    if (MP.mode === 'bt_client' && b && b.btDisconnect) { try { b.btDisconnect(); } catch (e) {} }
    if (MP.mode === 'rtc_client') RTC.closeAll();
    MP.active = false;
    MP.inGame = false;
    MP.room = null;
    MP.init = null;
    MP.ents = null;
    MP.snaps = [];
    MP.wt = null;
    MP.dt = null;
    MP.doorHoldUntil = {};
    MP.hostIpLabel = '';
    MP.mode = 'cloud';
  }

  D.BackBtnClickEvent = function () {
    if (MP.launchTimer) { clearTimeout(MP.launchTimer); MP.launchTimer = null; }
    MP.launching = false;
    if (MP.active) cleanupSession();
    return oBack.apply(this, arguments);
  };

  /* ---------------- game start ---------------- */
  function onInit(m) {
    if (MP.launching) return;
    MP.launching = true;
    var gSkin = (m.ghostSkin != null && m.ghostSkin >= 0 && m.ghostSkin <= 9) ? m.ghostSkin : 0;
    var gName = ghostNameOf(gSkin);
    var ui = MP.ui || Be.instance.script.macthingUI;
    if (ui && ui.heads) {
      resetHeads(ui);
      var list = m.players.slice();
      list.sort(function (a, b) { return (a.id === m.you ? -1 : 0) - (b.id === m.you ? -1 : 0); });
      list.forEach(function (p, idx) {
        if (idx < SLOTS.length) setHead(ui, SLOTS[idx], 'StartGameUI/player_' + (p.skin | 0) + '.png', p.name, true);
      });
      setHead(ui, 0, 'StartGameUI/mg_' + gSkin + '.png', gName, false);
      ui.pp.text = 'GET READY!';
    }
    if (MP.launchTimer) clearTimeout(MP.launchTimer);
    MP.launchTimer = setTimeout(function () { MP.launchTimer = null; launch(m); }, 200);
  }
  function launch(m) {
    var G = c.instance.game;
    G.playerArr = [];
    m.players.forEach(function (p) { if (p.id !== m.you) G.playerArr.push({ name: p.name, index: p.skin | 0 }); });
    G.playerArr = G.playerArr.slice(0, 5);
    var gSkin = (m.ghostSkin != null && m.ghostSkin >= 0 && m.ghostSkin <= 9) ? m.ghostSkin : 0;
    var idxInSkin = c.instance.player.skin.indexOf(gSkin);
    c.instance.player.trollIndex = idxInSkin >= 0 ? idxInSkin : 0;
    G.trollName = ghostNameOf(gSkin);
    var ui = MP.ui || Be.instance.script.macthingUI;
    MP.launching = false;
    MP.inGame = true;
    MP.gameOverDone = false;
    if (MP.endTimer) { clearTimeout(MP.endTimer); MP.endTimer = null; }
    MP.ents = null;
    MP.ended = null;
    MP.pendingBuilds = [];
    MP.pendingDeaths = [];
    MP.rooms = [];
    MP.snaps = [];
    MP.clockOffset = null;
    MP._ghostMoveHoldUntil = 0;
    MP.roomsDirty = false;
    MP.ghostAttack = false;
    MP.atkUntil = 0;
    MP.lastPosSent = 0;
    MP.lastCountdown = -1;
    MP.countdownDone = false;
    MP.ve = null;
    MP.lastBed = null;
    MP.doorHoldUntil = {};
    ui.StartGame();
    startSync(m);
  }

  /* =====================================================================
     SERVER / HOST-DRIVEN NORMAL MODE SCENE SYNC
     ===================================================================== */
  var oBeStart = be.prototype.StartGame;
  be.prototype.StartGame = function () { if (MP.inGame) return; return oBeStart.apply(this, arguments); };
  var oDtUp = dtc.prototype.UpData;
  dtc.prototype.UpData = function () { if (MP.inGame) return; return oDtUp.apply(this, arguments); };
  var oDtHit = dtc.prototype.Hit;
  dtc.prototype.Hit = function () { if (MP.inGame) return; return oDtHit.apply(this, arguments); };
  var oDtStart = dtc.prototype.StartGame;
  dtc.prototype.StartGame = function () { MP.dt = this; return oDtStart.apply(this, arguments); };
  var oWtStart = Wt.prototype.StartGame;
  Wt.prototype.StartGame = function () {
    MP.wt = this;
    try {
      var dr = this._buildInfo && this._buildInfo.door;
      if (dr && dr.BloodReturn && !dr._mpPatched) {
        var oBR = dr.BloodReturn;
        dr._mpPatched = true;
        dr.BloodReturn = function () { if (MP.inGame) return; return oBR.apply(this, arguments); };
      }
    } catch (e) {}
    return oWtStart.apply(this, arguments);
  };
  var oGO = xe.prototype.GameOver;
  xe.prototype.GameOver = function () {
    MP.gameOverDone = true;
    MP.launching = false;
    if (MP.launchTimer) { clearTimeout(MP.launchTimer); MP.launchTimer = null; }
    if (MP.endTimer) { clearTimeout(MP.endTimer); MP.endTimer = null; }
    I.instance.removeListEvent('mpSync');
    var r = oGO.apply(this, arguments);
    if (MP.inGame || MP.active) {
      cleanupSession();
    }
    return r;
  };

  /* --- building: ask the host --- */
  function tileOf(cb) { return { x: cb.y != null ? cb.y : -1, y: cb.x != null ? cb.x : -1 }; }
  var oBOU = Wt.prototype.BuildOrUp;
  Wt.prototype.BuildOrUp = function (name) {
    if (!MP.inGame) return oBOU.apply(this, arguments);
    var tl = tileOf(this.clickBlock);
    send({ t: 'build', name: name, x: tl.x, y: tl.y });
    try { this._buildMenu.MenuHide(); } catch (e) {}
  };
  var oBOUA = Wt.prototype.BuildOrUpADV;
  Wt.prototype.BuildOrUpADV = function (name) {
    if (!MP.inGame) return oBOUA.apply(this, arguments);
    var tl = tileOf(this.clickBlock);
    send({ t: 'build', name: name, x: tl.x, y: tl.y });
    try { this._buildMenu.MenuHide(); } catch (e) {}
  };
  var oDismantle = Wt.prototype.BuildDismantle;
  Wt.prototype.BuildDismantle = function () {
    if (!MP.inGame) return oDismantle.apply(this, arguments);
    var cb = this.clickBlock;
    var tl = tileOf(cb);
    if ((tl.x < 0 || tl.y < 0) && cb && cb.block && cb.block.pos) {
      tl = { x: cb.block.pos.y, y: cb.block.pos.x };
    }
    send({ t: 'dismantle', x: tl.x, y: tl.y });
    try { this._buildMenu.MenuHide(); } catch (e) {}
  };
  function applyBuild(ev) {
    var wt = MP.wt, init = MP.init; if (!wt || !init) return;
    var ri = ev[0], type = ev[1], n = ev[2], col = ev[3], row = ev[4], isNew = ev[5];
    var R = init.rooms[ri];
    if (type === 'bed') { col = R.bed.x; row = R.bed.y; } else if (type === 'door') { col = R.door.x; row = R.door.y; }
    var name = type + '_' + (n + 1), key = row + '_' + col;
    try {
      if (isNew === -1) {
        var dbi = wt._buildInfo[type];
        var dBlk = dbi ? dbi.FindBlockInfo_Pos(key) : wt.FindBlockPos(key, ri);
        if (dBlk) {
          if (!dbi && dBlk.room) {
            try { dBlk.room.RemoveBuff(dBlk.name); dBlk.room.BuildDismantle(dBlk); } catch (e) {}
          }
          var bx = dBlk.x, by = dBlk.y, bNode = dBlk.build;
          try { dBlk.GameOver(); } catch (e) {}
          y.instance.Fire(y.instance.MAP_BUILD_DISMANTLE, bNode, bx, by);
          try { B.instance.PlaySound(B.instance.TB_sound.build_up, 1, bx, by); } catch (e) {}
        }
        return;
      }
      if (isNew) { y.instance.Fire(y.instance.MAP_BUILD_NEW, row, col, name, false); return; }
      var bi = wt._buildInfo[type], info = bi && bi.FindBlockInfo_Pos(key);
      if (info) {
        y.instance.Fire(y.instance.MAP_UPBUILD, info.build, name);
        bi.BuildUp(key);
        try { B.instance.PlaySound(B.instance.TB_sound.build_up, 1, info.build.x, info.build.y); } catch (e) {}
        try { H.Y.instance.AddEffect(H.Y.instance.effectStr.buildDownEffect, info.build.x, info.build.y); } catch (e) {}
      }
    } catch (err) { console.error('HDMP applyBuild', err); }
  }

  var oFire = y.prototype.Fire;
  y.prototype.Fire = function (ev) {
    if (MP.inGame && ev === this.BUILD_SKILLEVENT && arguments[2] === 0) {
      send({ t: 'up', w: 'repair' });
    }
    return oFire.apply(this, arguments);
  };

  var oUp = ve.prototype.UpBed, oDown = ve.prototype.DownBen;
  var oOpenDoor = ve.prototype.OpenDoor, oOffDoor = ve.prototype.OffDoor;
  ve.prototype.UpBed = function (bed) {
    var r = oUp.apply(this, arguments);
    if (MP.inGame && bed && bed.room) {
      MP.ve = this; MP.lastBed = bed;
      var me = Lt.instance.player;
      send({ t: 'pos', x: me.x / TILE, y: me.y / TILE });
      send({ t: 'sleep', on: true, room: bed.room.roomIndex });
    }
    return r;
  };
  ve.prototype.DownBen = function () {
    var r = oDown.apply(this, arguments);
    if (MP.inGame) {
      var me = Lt.instance && Lt.instance.player;
      if (me) send({ t: 'pos', x: me.x / TILE, y: me.y / TILE });
      send({ t: 'sleep', on: false });
    }
    return r;
  };
  var oBlocked = ve.prototype._isDoorBlockedByPlayer;
  ve.prototype._isDoorBlockedByPlayer = function (door) {
    var blocked = oBlocked ? oBlocked.apply(this, arguments) : false;
    if (blocked && MP.inGame && door && door.room) {
      var ri = door.room.roomIndex;
      var now = performance.now();
      MP.doorHoldUntil[ri] = now + 1000;
      if (!MP.doorExtendSent || now - (MP.doorExtendSent[ri] || 0) > 400) {
        MP.doorExtendSent = MP.doorExtendSent || {};
        MP.doorExtendSent[ri] = now;
        send({ t: 'door', room: ri, open: true });
      }
    }
    return blocked;
  };
  ve.prototype.OpenDoor = function (door) {
    var r = oOpenDoor.apply(this, arguments);
    if (MP.inGame && door && door.room) {
      var me = Lt.instance && Lt.instance.player;
      if (me) send({ t: 'pos', x: me.x / TILE, y: me.y / TILE });
      MP.doorHoldUntil[door.room.roomIndex] = performance.now() + 2100;
      send({ t: 'door', room: door.room.roomIndex, open: true });
    }
    return r;
  };
  ve.prototype.OffDoor = function (door) {
    var r = oOffDoor.apply(this, arguments);
    if (MP.inGame && door && door.room) {
      var me = Lt.instance && Lt.instance.player;
      if (me) send({ t: 'pos', x: me.x / TILE, y: me.y / TILE });
      delete MP.doorHoldUntil[door.room.roomIndex];
      send({ t: 'door', room: door.room.roomIndex, open: false });
    }
    return r;
  };

  /* --- messages --- */
  MP.onSnap = function (snap) {
    snap.arr = performance.now();
    snap.srvMs = (snap.time || 0) * 1000;
    var sampleOff = snap.arr - snap.srvMs;
    if (MP.clockOffset == null) {
      MP.clockOffset = sampleOff;
    } else if (Math.abs(sampleOff - MP.clockOffset) > 300) {
      MP.clockOffset = sampleOff;
    } else {
      MP.clockOffset = MP.clockOffset * 0.92 + sampleOff * 0.08;
    }
    if (MP.snaps.length && snap.srvMs <= MP.snaps[MP.snaps.length - 1].srvMs) {
      MP.snaps[MP.snaps.length - 1] = snap;
    } else {
      MP.snaps.push(snap);
      if (MP.snaps.length > 12) MP.snaps.shift();
    }
    if (snap.b) snap.b.forEach(function (e) { MP.pendingBuilds.push(e); });
    if (snap.d) snap.d.forEach(function (id) { MP.pendingDeaths.push(id); });
    if (snap.ev) snap.ev.forEach(function (m) { try { y.instance.Fire(y.instance.UIGM_TIPS, m); } catch (e) {} });
    if (snap.ga) MP.ghostAttack = true;
    if (snap.r) { MP.rooms = snap.r; MP.roomsDirty = true; }
  };
  MP.onEnd = function (m) {
    MP.ended = m;
    if (MP.endTimer) clearTimeout(MP.endTimer);
    MP.endTimer = setTimeout(function () {
      MP.endTimer = null;
      if (MP.gameOverDone || !MP.inGame) return;
      var me = Lt.instance && Lt.instance.player;
      if (me && me.isDie) return;
      var won = m.winner === 'survivors';
      c.instance.game.isWin = won;
      if (won) {
        var mvpSkin = mySkin();
        if (MP.init && Array.isArray(MP.init.players) && Array.isArray(m.alive) && m.alive.length) {
          var surv = MP.init.players.filter(function (p) { return m.alive.indexOf(p.name) !== -1; })[0];
          if (surv) mvpSkin = Math.max(0, Math.min(7, surv.skin | 0));
        }
        c.instance.game.mvpIndex = mvpSkin;
      }
      y.instance.Fire(y.instance.GM_GAMEOVER, won ? true : undefined);
    }, 1000);
  };
  function handleExtra(m) {
    if (m.t === 'fix' && MP.inGame) {
      var me = Lt.instance.player;
      if (me && me.player) {
        var fx = m.x * TILE, fy = m.y * TILE;
        var dist = Math.hypot(fx - me.x, fy - me.y);
        if (dist > 28) { me.x = fx; me.y = fy; }
        else if (dist > 4) { me.x += (fx - me.x) * 0.3; me.y += (fy - me.y) * 0.3; }
      }
    }
    if (m.t === 'denied' && MP.inGame && m.what === 'sleep' && MP.ve && MP.lastBed) {
      try {
        oDown.call(MP.ve, MP.lastBed);
        if (Lt.instance && Lt.instance.player) Lt.instance.player.roomIndex = -1;
      } catch (e) {}
    }
  }

  /* --- per-frame sync --- */
  function bindEnts(init) {
    var E = Lt.instance, arr = E.playerArr;
    if (!arr || arr.length < 6) return null;
    var ents = {}, k = 1;
    init.players.forEach(function (p) {
      if (p.id === init.you) {
        ents[p.id] = arr[0];
        if (arr[0]) arr[0].name = p.name || myName();
      } else {
        ents[p.id] = arr[k++];
      }
    });
    return ents;
  }
  function lerp(a, b, tVal) { return a + (b - a) * tVal; }
  function startSync() {
    I.instance.removeListEvent('mpSync');
    MP.lastPosSent = 0;
    try {
      var bui = Be.instance && Be.instance.script && Be.instance.script.battleUI;
      var proto = bui && Object.getPrototypeOf(bui);
      if (proto && proto.StartTimer && !proto._mpTimerPatched) {
        var oST = proto.StartTimer;
        proto._mpTimerPatched = true;
        proto.StartTimer = function () { if (MP.inGame) return; return oST.apply(this, arguments); };
      }
    } catch (e) {}
    I.instance.AddUPEvent('mpSync', syncTick, MP);
  }
  function interpCoords(x0, y0, x1, y1, spanSec, extrapSec, alpha) {
    var vx = spanSec > 0.001 ? (x1 - x0) / spanSec : 0;
    var vy = spanSec > 0.001 ? (y1 - y0) / spanSec : 0;
    var tx = extrapSec > 0 ? (x1 + vx * extrapSec) : lerp(x0, x1, alpha);
    var ty = extrapSec > 0 ? (y1 + vy * extrapSec) : lerp(y0, y1, alpha);
    return { x: tx * TILE, y: ty * TILE, vx: vx, vy: vy };
  }

  function syncTick() {
    if (!MP.inGame || MP.gameOverDone) return;
    var snaps = MP.snaps;
    var init = MP.init, cur = snaps[snaps.length - 1];
    if (!init || !cur) return;
    if (!MP.ents) { MP.ents = bindEnts(init); if (!MP.ents) return; }
    var now = performance.now(), E = Lt.instance, me = E.player;

    var INTERP_DELAY = 55;
    var offset = MP.clockOffset != null ? MP.clockOffset : (cur.arr - cur.srvMs);
    var renderSrvMs = (now - offset) - INTERP_DELAY;
    var s0 = cur, s1 = cur, alpha = 1, spanSec = 0, extrapSec = 0;
    if (snaps.length >= 2) {
      if (renderSrvMs <= snaps[0].srvMs) {
        s0 = s1 = snaps[0];
        alpha = 0;
      } else if (renderSrvMs >= snaps[snaps.length - 1].srvMs) {
        s0 = snaps[snaps.length - 2];
        s1 = snaps[snaps.length - 1];
        spanSec = Math.max(0.001, (s1.srvMs - s0.srvMs) / 1000);
        alpha = 1;
        extrapSec = Math.min(0.08, Math.max(0, (renderSrvMs - s1.srvMs) / 1000));
      } else {
        for (var si = 0; si < snaps.length - 1; si++) {
          if (snaps[si].srvMs <= renderSrvMs && renderSrvMs <= snaps[si + 1].srvMs) {
            s0 = snaps[si];
            s1 = snaps[si + 1];
            spanSec = Math.max(0.001, (s1.srvMs - s0.srvMs) / 1000);
            alpha = (renderSrvMs - s0.srvMs) / (spanSec * 1000);
            break;
          }
        }
      }
    }

    var g = s1.g, gLatest = cur.g;
    var bui = Be.instance && Be.instance.script && Be.instance.script.battleUI;
    if (bui && gLatest) {
      if (gLatest[5] === 0) {
        var left = Math.max(0, Math.ceil((init.spawnAt || 30) - (cur.time || 0)));
        if (bui.timepanel && left > 0 && !bui.timepanel.visible) bui.timepanel.visible = true;
        if (left !== MP.lastCountdown) {
          MP.lastCountdown = left;
          bui.timernum = left;
          if (bui.timer) bui.timer.text = String(left);
          if (left > 0 && left < 10) {
            try { B.instance.PlaySound(B.instance.Other_sound.timer); } catch (e) {}
          }
        }
      } else if (!MP.countdownDone) {
        MP.countdownDone = true;
        MP.lastCountdown = 0;
        bui.timernum = 0;
        try { H.f.instance.RemoveListLoopEvent('StartTimer'); } catch (e) {}
        if (bui.timepanel) bui.timepanel.visible = false;
        try { B.instance.PlaySound(B.instance.Other_sound.ermt_0); } catch (e) {}
      }
    }

    if (MP.wt) while (MP.pendingBuilds.length) applyBuild(MP.pendingBuilds.shift());
    if (MP.roomsDirty) { MP.roomsDirty = false; applyRooms(); }

    if (me && me.player && !me.isDie && now - MP.lastPosSent > 32) {
      MP.lastPosSent = now;
      send({ t: 'pos', x: me.x / TILE, y: me.y / TILE });
    }

    cur.p.forEach(function (latestP) {
      var pid = latestP[0];
      var ent = MP.ents[pid]; if (!ent) return;
      if (pid === init.you) { applyMyResources(latestP); return; }
      var sp = s1.p.filter(function (q) { return q[0] === pid; })[0] || latestP;
      var pp = s0.p.filter(function (q) { return q[0] === pid; })[0];
      if (sp[3] === 0) {
        if (ent.bed) wakeEnt(ent);
        var nx, ny, pvx = 0, pvy = 0;
        if (pp && pp[3] === 0 && s0 !== s1) {
          var pPos = interpCoords(pp[1], pp[2], sp[1], sp[2], spanSec, extrapSec, alpha);
          nx = pPos.x; ny = pPos.y; pvx = pPos.vx; pvy = pPos.vy;
        } else {
          nx = sp[1] * TILE; ny = sp[2] * TILE;
        }
        if (ent.player && !ent.isDie) {
          var dx = nx - ent.x, dy = ny - ent.y;
          if (Math.hypot(dx, dy) > 0.12 || Math.hypot(pvx, pvy) > 0.15) {
            ent._mpMoveHoldUntil = now + 130;
          }
          var moving = now < (ent._mpMoveHoldUntil || 0);
          if (Math.abs(dx) > 0.35) ent.direction = dx > 0 ? 1 : -1;
          ent.x = nx; ent.y = ny; ent.player.zOrder = ny;
          if (ent.skeleton) {
            var wantAnim = moving ? 1 : 0;
            if (ent._mpAnim !== wantAnim) {
              ent._mpAnim = wantAnim;
              try { ent.skeleton.play(wantAnim, true); } catch (e) {}
            }
          }
        }
      } else if (sp[3] === 1 && !ent.bed && sp[6] >= 0) {
        sleepEnt(ent, sp[6]);
      }
    });

    while (MP.pendingDeaths.length) {
      var id = MP.pendingDeaths.shift(), ent = MP.ents[id];
      if (ent && !ent._mpDead && !ent.isDie && MP.dt) {
        ent._mpDead = true;
        try { MP.dt.PlayerDie(ent); } catch (e) { console.error('HDMP die', e); }
      }
    }

    var T = It.instance.trollScript;
    if (T && T.troll && gLatest) {
      if (gLatest[5] === 0) {
        T.troll.visible = false;
      } else {
        var pg = s0.g, node = T.troll;
        var gx, gy, gvx = 0, gvy = 0;
        if (pg && pg[5] !== 0 && g && g[5] !== 0 && s0 !== s1) {
          var gPos = interpCoords(pg[0], pg[1], g[0], g[1], spanSec, extrapSec, alpha);
          gx = gPos.x; gy = gPos.y; gvx = gPos.vx; gvy = gPos.vy;
        } else {
          gx = gLatest[0] * TILE; gy = gLatest[1] * TILE;
        }
        var gdx = gx - node.x, gdy = gy - node.y;
        if (Math.hypot(gdx, gdy) > 0.15 || Math.hypot(gvx, gvy) > 0.15) {
          MP._ghostMoveHoldUntil = now + 130;
        }
        var moved = now < (MP._ghostMoveHoldUntil || 0);
        if (moved && Math.abs(gdx) > 0.35) T.direction = gdx > 0 ? 1 : -1;
        node.visible = true; node.x = gx; node.y = gy; node.zOrder = gy;
        if (T.hpMax !== gLatest[3]) T.hpMax = gLatest[3];
        if (T.hpCur !== gLatest[2]) T.hpCur = gLatest[2];
        if (T.level !== gLatest[4] + 1) T.level = gLatest[4] + 1;
        if (MP.ghostAttack) {
          MP.ghostAttack = false;
          try {
            T.setplay(tt.attack, false);
            B.instance.PlaySound(B.instance.TB_sound.troll_attack, 1, gx, gy);
            H.Y.instance.AddEffect(H.Y.instance.effectStr.trollAttackEffect, gx, gy);
          } catch (e) {}
          MP.atkUntil = now + 450;
        } else if (now > (MP.atkUntil || 0)) {
          var want = moved ? tt.move : tt.ide;
          if (!T.IsPlayIndex(want)) { try { T.setplay(want, true); } catch (e) {} }
        }
      }
    }
  }

  function syncHpBar(bld, cur, max) {
    if (!bld) return;
    var prevCur = bld.hpCur;
    if (bld.hpMax !== max) bld.hpMax = max;
    bld.hpCur = cur;
    if (cur > 0 && cur < max) {
      bld.hpStrip = bld.hp;
      if (bld._HPStrip) bld._HPStrip.visible = true;
    } else if (bld._HPStrip) {
      bld._HPStrip.visible = false;
    }
    if (prevCur != null && prevCur - cur > 0.5 && bld.build && bld.build.visible) {
      try {
        v.instance.Shake(bld.build, Math.min(0.25, (1 - (cur / max)) / 5 + 0.05));
        H.Y.instance.AddEffect(H.Y.instance.effectStr.trollAttackEffect, bld.x, bld.y);
      } catch (e) {}
    }
  }

  function applyRooms() {
    MP.rooms.forEach(function (r) {
      try {
        var bd = y.instance.FireReturn(y.instance.BUILD_FINDBEDANDDOOR, r[0]);
        if (!bd) return;
        var d = bd.door, b = bd.bed;
        if (d) {
          if (r[4] <= 0) {
            d.hpCur = 0;
            d.isUse = false;
            if (d._HPStrip) d._HPStrip.visible = false;
            if (d.build) d.build.visible = false;
            if (!d.isOpen) d.isOpen = true;
            y.instance.Fire(y.instance.MGM_SET_BLOCKDYNWALKABLE, d.x, d.y, true);
          } else {
            if (d.build && !d.build.visible) { d.build.visible = true; d.isUse = true; }
            syncHpBar(d, r[4], r[5]);
            var me = Lt.instance && Lt.instance.player;
            var meBlocking = !!(d.isOpen && me && !me.isDie && !me.bed && me.player && me.player.visible && Math.hypot(me.x - d.x, me.y - d.y) < 92);
            var hold = meBlocking || (MP.doorHoldUntil && MP.doorHoldUntil[r[0]] > performance.now());
            var closed = r[10] === 1 && !hold;
            if (closed && d.isOpen) {
              d.CloseDoor();
              y.instance.Fire(y.instance.MGM_SET_BLOCKDYNWALKABLE, d.x, d.y, false);
            } else if (!closed && !d.isOpen) {
              d.OpenDoor();
              y.instance.Fire(y.instance.MGM_SET_BLOCKDYNWALKABLE, d.x, d.y, true);
            }
          }
        }
        if (b) syncHpBar(b, r[6], r[7]);
      } catch (e) { console.error('HDMP applyRooms', e); }
    });
  }

  function sleepEnt(ent, roomIdx) {
    try {
      var bd = y.instance.FireReturn(y.instance.BUILD_FINDBEDANDDOOR, roomIdx);
      if (!bd || !bd.bed) return;
      ent.roomIndex = roomIdx; ent.curRoom = roomIdx; ent.isbed = true; ent.isRoom = true;
      ent.player.visible = false; ent.skeleton.stop(); ent.player.pos(bd.bed.x, bd.bed.y); ent.bed = bd.bed;
      ent._mpAnim = -1;
      y.instance.Fire(y.instance.BUILD_GOTOBED, bd.bed, ent.skinId);
    } catch (e) { console.error('HDMP sleepEnt', e); }
  }
  function wakeEnt(ent) {
    try {
      ent.player.visible = true;
      ent.skeleton.play(0, true);
      ent._mpAnim = 0;
      if (ent.bed) ent.bed.isOpen = false;
      ent.bed = null;
      ent.isbed = false;
    } catch (e) {}
  }
  function applyMyResources(sp) {
    var ri = sp[6];
    if (ri == null || ri < 0) return;
    var pr = c.instance.game.SetRoomPR(ri);
    pr.gold1 = sp[4]; pr.gold2 = sp[5];
  }
})();
