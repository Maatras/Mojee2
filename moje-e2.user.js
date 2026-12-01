// ==UserScript==
// @name         Moje E2
// @namespace    maatras.margonem
// @author       Matras
// @version      3.5.1
// @description  Timery E2 z Minutnika i Lootloga w jednym okienku (kolor świata). Klik = przelogowanie na postać. Lista „Chcę bić”, widok kompaktowy, animowane grafiki E2.
// @match        https://*.margonem.pl/*
// @exclude      https://www.margonem.pl/*
// @exclude      https://margonem.pl/*
// @exclude      https://forum.margonem.pl/*
// @exclude      https://pomoc.margonem.pl/*
// @exclude      https://public-api.margonem.pl/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addValueChangeListener
// @grant        unsafeWindow
// @run-at       document-idle
// @homepageURL  https://github.com/Maatras/Mojee2
// @supportURL   https://github.com/Maatras/Mojee2/issues
// @updateURL    https://raw.githubusercontent.com/Maatras/Mojee2/main/moje-e2.user.js
// @downloadURL  https://raw.githubusercontent.com/Maatras/Mojee2/main/moje-e2.user.js
// ==/UserScript==

/*
 * Skąd są dane: z oficjalnego okna „Minutnik”. Każdy jego wiersz ma w danych jQuery obiekt „obj”:
 *   name, map, type (2 = E2), minResp / presp (czas wskrzeszenia, unix), heroData {id, name, lvl, prof, world}.
 * Skrypt zapamiętuje te timery (pamięć Tampermonkey – wspólna dla wszystkich światów), więc okienko działa
 * także wtedy, gdy Minutnik jest zamknięty. Gdy Minutnik jest otwarty, jego lista jest „prawdą” (usunięte tam
 * timery znikają też tutaj).
 * Przelogowanie: oficjalna funkcja gry Engine.changePlayer.changePlayer(id).
 */

(function () {
  'use strict';

  /* ================= USTAWIENIA ================= */
  const CONFIG = {
    onlyE2: true,          // tylko timery [E2]; false = wszystkie z Minutnika
    after: 30,             // ile sekund po końcu respa timer jeszcze wisi (na czerwono)
    // Działa na KAŻDYM świecie – światy wykrywa sam (z postaci, która ustawiła timer).
    // Kolejne nowe światy dostają kolory z palety poniżej (zapamiętane na stałe).
    // Opcjonalnie możesz wymusić kolor/literkę konkretnego świata, np.:
    //   worlds: { nubes: { label: 'N', color: '#ff7eb6' } },
    worlds: {
      ertill: { label: 'E', color: '#79c3ff' },
      nubes:  { label: 'N', color: '#ff7eb6' },
    },
    palette: ['#79c3ff', '#ff7eb6', '#8be38b', '#ffd166', '#c49bff', '#ff9f68', '#5fe0d4', '#f78fb3'],
    showImg: true,         // grafika moba przy timerze (zapamiętywana, gdy mob pojawi się w grze)
    showName: true,        // nazwa moba obok grafiki (false = sama grafika, nazwa w dymku)
    imgSize: 34,           // rozmiar grafiki (px)
    debug: false,          // podgląd w konsoli wiadomości serwera związanych z timerami (filtr: zbijacz)
    width: 250,
    // timer z Lootloga – klik pokazuje Twoje postacie na tym świecie w zakresie poziomów E2:
    lvlBelow: 10,          // ile lvl NIŻEJ niż E2 (np. Stopa 82 -> od 72)
    lvlAbove: 30,          // ile lvl WYŻEJ niż E2 (np. Stopa 82 -> do 112)
    charH: 20,             // wysokość ludzika w timerze z Lootloga (px)
    charsMax: 3,           // ile ludzików mieści się w timerze; reszta jako „+N” (klik = wszystkie)
    charsMaxCompact: 2,    // to samo w widoku kompaktowym
  };
  /* ============================================== */

  const W = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  const KEY = 'timers';
  const POS_KEY = 'pos';
  const host = location.hostname.toLowerCase();

  let timers = GM_getValue(KEY, {}) || {};   // klucz: świat:id
  let target = GM_getValue('target', '');      // który czas pokazuje Minutnik: 'minResp' albo 'presp' (wykrywane)

  /* ---------- odczyt z Minutnika ---------- */
  const parseTime = (s) => {
    const m = String(s).trim().match(/^(-)?(?:(\d+):)?(\d+):(\d+)$/);
    if (!m) return null;
    const v = (+(m[2] || 0)) * 3600 + (+m[3]) * 60 + (+m[4]);
    return m[1] ? -v : v;
  };

  function readMinutnik() {
    const $ = W.jQuery || W.$;
    const rows = document.querySelectorAll('.elite-timer .list .row');
    const win = document.querySelector('.elite-timer');
    if (!$ || !win) return;
    // lista bywa na moment pusta podczas przebudowy – czyścimy tylko, gdy Minutnik naprawdę pokazuje „pusto”
    if (!rows.length) {
      const empty = win.querySelector('.empty');
      if (!(empty && empty.offsetParent !== null)) return;
    }
    const fresh = {};
    const now = Date.now() / 1000;
    rows.forEach((row) => {
      let o;
      try { o = $(row).data('obj'); } catch (e) { return; }
      if (!o) return;
      let h = o.heroData;
      if (typeof h === 'string') { try { h = JSON.parse(h); } catch (e) { h = null; } }
      const nameTxt = (row.querySelector('.name-val') || row).textContent.replace(/^\s*[A-Z]\s*(?=\[)/, '').trim();
      const isE2 = o.type === 2 || /^\[E2\]/.test(nameTxt);
      if (CONFIG.onlyE2 && !isE2) return;
      const world = h && h.world ? String(h.world).toLowerCase() : '';

      // wykrycie, do którego pola odlicza Minutnik (raz)
      if (!target) {
        const shown = parseTime((row.querySelector('.time-val') || {}).textContent || '');
        if (shown && shown > 5) {
          const dMin = Math.abs((o.minResp - now) - shown);
          const dMax = Math.abs((o.presp - now) - shown);
          if (Math.min(dMin, dMax) < 4) {
            target = dMin <= dMax ? 'minResp' : 'presp';
            GM_setValue('target', target);
            console.log('[zbijacz] Minutnik odlicza do:', target);
          }
        }
      }

      const k = world + ':' + o.id;
      fresh[k] = {
        k, id: o.id, name: o.name || nameTxt.replace(/^\[[^\]]+\]\s*/, ''), map: o.map || '',
        minResp: +o.minResp || 0, presp: +o.presp || 0, world,
        hero: h ? { id: String(h.id ?? o.char), name: h.name, lvl: h.lvl, prof: h.prof } : { id: String(o.char || '') },
      };
    });
    // Minutnik otwarty = jego lista jest aktualna
    const changed = JSON.stringify(Object.keys(fresh).sort()) !== JSON.stringify(Object.keys(timers).sort()) ||
      Object.values(fresh).some((t) => !timers[t.k] || timers[t.k].minResp !== t.minResp || timers[t.k].presp !== t.presp);
    // znacznik „zbita” zostaje, dopóki Minutnik nie poda nowego czasu dla tej elity
    for (const t of Object.values(fresh)) {
      const old = timers[t.k];
      if (!old) continue;
      if (old.killed && old.minResp === t.minResp && old.presp === t.presp) { t.killed = old.killed; continue; }
      if (old.est && old.oldMin === t.minResp && old.oldMax === t.presp) { Object.assign(t, pick(old)); continue; }
      if (old.killed || old.est) learn(t, old.killed || old.estFrom, old);
    }
    const lostKill = Object.values(fresh).some((t) => timers[t.k] && timers[t.k].killed && !t.killed);
    if (changed || lostKill) {
      timers = fresh;
      GM_setValue(KEY, timers);
    }
  }

  /* ---------- czas respa: nauka + dane z serwera ---------- */
  let durs = GM_getValue('durs', {}) || {}; // nazwa(lower) -> { min, max } sekund od zbicia
  const pick = (o) => ({ minResp: o.minResp, presp: o.presp, est: o.est, estFrom: o.estFrom, oldMin: o.oldMin, oldMax: o.oldMax, base: o.base, hero: o.hero });
  // współczynniki: rzeczywisty czas respa / respBaseSeconds (zależą od postaci – jej redukcji czasu respa)
  let factors = GM_getValue('factors', {}) || {};
  function learn(t, killedAt, old) {
    if (!killedAt || !(t.minResp > killedAt)) return;
    if (old && old.base > 0) {
      const f = { min: (t.minResp - killedAt) / old.base, max: ((t.presp || t.minResp) - killedAt) / old.base };
      if (f.min > 0.05 && f.min < 5) {
        const hid = (old.hero && old.hero.id) || '_';
        factors[hid] = f; factors._last = f;
        GM_setValue('factors', factors);
        console.log('[zbijacz] zapamiętany współczynnik respa dla postaci', hid, f);
      }
    }
    const d = { min: t.minResp - killedAt, max: (t.presp || t.minResp) - killedAt };
    if (d.min > 60 && d.min < 24 * 3600) {
      durs[String(t.name).toLowerCase()] = d;
      GM_setValue('durs', durs);
      console.log('[zbijacz] zapamiętany czas respa:', t.name, d);
    }
  }
  // po zbiciu: jeśli znamy czas respa tej elity – od razu liczymy nowy timer
  function applyEstimate(t) {
    const d = durs[String(t.name).toLowerCase()];
    if (!d || !t.killed) return false;
    t.oldMin = t.minResp; t.oldMax = t.presp;
    t.estFrom = t.killed;
    t.minResp = t.killed + d.min;
    t.presp = t.killed + d.max;
    t.est = true;
    delete t.killed;
    return true;
  }

  // Nowe timery prosto z serwera: przeglądamy wiadomości gry w poszukiwaniu obiektów z polami minResp/presp.
  function scanServer(data) {
    const found = [];
    const walk = (o, d) => {
      if (!o || typeof o !== 'object' || d > 4) return;
      if (('minResp' in o || 'presp' in o) && ('name' in o || 'heroData' in o || 'id' in o)) { found.push(o); return; }
      for (const k in o) { const v = o[k]; if (v && typeof v === 'object') walk(v, d + 1); }
    };
    walk(data, 0);
    if (!found.length) return;
    let changed = false;
    for (const o of found) {
      let h = o.heroData;
      if (typeof h === 'string') { try { h = JSON.parse(h); } catch (e) { h = null; } }
      const world = (h && h.world ? String(h.world) : host.split('.')[0]).toLowerCase();
      if (CONFIG.onlyE2 && o.type !== undefined && o.type !== 2) continue;
      const k = world + ':' + o.id;
      const old = timers[k];
      const t = {
        k, id: o.id, name: o.name || (old && old.name) || '?', map: o.map || (old && old.map) || '',
        minResp: +o.minResp || +o.presp || 0, presp: +o.presp || +o.minResp || 0, world,
        hero: h ? { id: String(h.id ?? o.char), name: h.name, lvl: h.lvl, prof: h.prof } : (old ? old.hero : { id: String(o.char || '') }),
      };
      if (old && (old.killed || old.est)) learn(t, old.killed || old.estFrom, old);
      timers[k] = t;
      changed = true;
      console.log('[zbijacz] timer z serwera:', t.name, world);
    }
    if (changed) GM_setValue(KEY, timers);
  }
  /* ---------- zbicie z wiadomości serwera ----------
   * before_on_npcs_del: [{ id, respBaseSeconds }] – NPC zginął, serwer podaje podstawowy czas respa.
   * Wołane PRZED usunięciem NPC, więc jego dane (nick, szablon) są jeszcze w Engine.npcs. */
  function heroNow() {
    try {
      const d = W.Engine.hero.d;
      return { id: String(d.id), name: d.nick, lvl: d.lvl, prof: d.prof, red: +((d.passive_stats || {}).resp_reduction || 0) };
    } catch (e) { return null; }
  }
  function onNpcsDel(arr) {
    if (!Array.isArray(arr)) return;
    const world = host.split('.')[0];
    const now = Math.floor(Date.now() / 1000);
    let changed = false;
    for (const it of arr) {
      if (!it || !(it.respBaseSeconds > 0)) continue;
      let npc = null, tpl = null;
      try { npc = W.Engine.npcs.getById(it.id); } catch (e) {}
      const d = npc && npc.d;
      try { if (d && d.tpl) tpl = W.Engine.npcTplManager.getNpcTpl(d.tpl); } catch (e) {}
      const nick = (d && d.nick) || (tpl && tpl.nick) || '';
      const k = world + ':' + it.id;
      const old = timers[k] || Object.values(timers).find((t) => t.world === world && nick && String(t.name).toLowerCase() === nick.toLowerCase());
      const isE2 = (tpl && tpl.type === 2) || (d && d.type === 2) || !!old;
      if (CONFIG.onlyE2 && !isE2) continue;
      const hero = heroNow() || {};
      const f = factors[hero.id] || factors._last || { min: Math.max(0.1, 1 - (hero.red || 0) / 100), max: 1 };
      const base = +it.respBaseSeconds;
      let mapName = '';
      try { mapName = W.Engine.map.d.name || ''; } catch (e) {}
      const t = {
        k: old ? old.k : k, id: old ? old.id : it.id, name: nick || (old && old.name) || '?', map: mapName || (old && old.map) || '',
        world, hero: { id: hero.id, name: hero.name, lvl: hero.lvl, prof: hero.prof },
        base, est: true, estFrom: now, oldMin: old ? old.minResp : 0, oldMax: old ? old.presp : 0,
        minResp: now + Math.round(base * f.min), presp: now + Math.round(base * f.max),
      };
      timers[t.k] = t;
      changed = true;
      console.log('[zbijacz] zbita:', t.name, world, 'resp bazowy', base, 's → nowy timer', fmt(t.minResp - now), '–', fmt(t.presp - now));
    }
    if (changed) GM_setValue(KEY, timers);
  }

  // podgląd: wiadomości zawierające „resp” albo nazwę elity z listy
  function debugMsg(where, data) {
    let txt;
    try { txt = JSON.stringify(data); } catch (e) { return; }
    if (!txt || txt.length < 3) return;
    const low = txt.toLowerCase();
    const names = Object.values(timers).map((t) => String(t.name).toLowerCase());
    const hit = /resp|elite|timer/.test(low) || names.some((n) => n && low.includes(n));
    if (!hit) return;
    console.log('[zbijacz-debug]', where, txt.slice(0, 1500));
  }
  function hookServer() {
    let disp;
    try { disp = W.Engine.communication.dispatcher; } catch (e) { return false; }
    if (!disp || disp.__zbe2) return !!disp;
    for (const key of Object.keys(disp)) {
      const fn = disp[key];
      if (typeof fn !== 'function') continue;
      disp[key] = function (...args) {
        if (/npcs_del/.test(key)) { try { onNpcsDel(args[0]); } catch (e) { console.warn('[zbijacz]', e); } }
        try { scanServer(args[0]); } catch (e) {}
        if (CONFIG.debug) debugMsg('dispatcher.' + key, args[0]);
        return fn.apply(this, args);
      };
    }
    disp.__zbe2 = true;
    // zapytania gry do serwera (_g) – odpowiedź też przeglądamy
    try {
      const g = W._g;
      if (typeof g === 'function' && !g.__zbe2) {
        const wrapped = function (task, cb, ...rest) {
          const cb2 = typeof cb === 'function' ? function (res, ...r) {
            try { scanServer(res); } catch (e) {}
            if (CONFIG.debug) debugMsg('_g(' + String(task).slice(0, 40) + ')', res);
            return cb.call(this, res, ...r);
          } : cb;
          return g.call(this, task, cb2, ...rest);
        };
        wrapped.__zbe2 = true;
        W._g = wrapped;
      }
    } catch (e) {}
    console.log('[zbijacz] nasłuch wiadomości serwera włączony');
    return true;
  }

  /* ---------- wykrywanie zbicia ----------
   * Gdy stoisz na mapie z elitą z listy i ona znika (zginęła), a mapa się nie zmieniła – oznaczamy timer jako zbity:
   * spada na dół listy i czeka, aż Minutnik poda nowy czas respa. */
  let lastMap = null, lastSeen = new Map(); // nick(lower) -> id
  function detectKills() {
    let list, mapId;
    try { list = W.Engine.npcs.check() || {}; mapId = W.Engine.map.d.id; } catch (e) { return; }
    const names = new Set(Object.values(timers).map((t) => String(t.name).toLowerCase()));
    const seen = new Map();
    for (const [id, n] of Object.entries(list)) {
      const nick = n && n.d && n.d.nick ? String(n.d.nick).toLowerCase() : '';
      if (names.has(nick)) seen.set(nick, String(id));
    }
    if (lastMap !== null && mapId === lastMap) {
      const now = Math.floor(Date.now() / 1000);
      let changed = false;
      for (const [nick] of lastSeen) {
        if (seen.has(nick)) continue;
        // elita zniknęła z mapy -> zbita
        for (const t of Object.values(timers)) {
          if (t.world === host.split('.')[0] && String(t.name).toLowerCase() === nick && !t.killed && (stateOf(t, now).st !== 'wait' || (t.minResp - now) < 120)) {
            t.killed = now; changed = true;
            const est = applyEstimate(t);
            console.log('[zbijacz] zbita:', t.name, t.world, est ? '(nowy czas z pamięci)' : '(czekam na nowy czas)');
          }
        }
      }
      if (changed) GM_setValue(KEY, timers);
    }
    lastMap = mapId;
    lastSeen = seen;
  }

  // Okno respa E2: od minResp (najwcześniej) do presp (najpóźniej).
  //  przed minResp      -> biały, odlicza do minResp
  //  minResp .. presp   -> pomarańczowy („respi”), odlicza do presp
  //  po presp           -> czerwony, -0:01 … -0:30
  function stateOf(t, now) {
    const a = (t.minResp || t.presp) - now;
    const b = (t.presp || t.minResp) - now;
    if (a > 0) return { st: 'wait', left: a, end: b };
    if (b > 0) return { st: 'resp', left: b, end: b };
    return { st: 'over', left: b, end: b };
  }

  /* ---------- grafiki mobów ----------
   * Gra trzyma wygląd NPC w Engine.npcs (d.icon, np. "woj/tor-straznik.gif"); adres = CFG.a_npath + icon.
   * Zapamiętujemy nazwa -> icon dla każdego moba z poziomem, którego zobaczymy (wspólne dla wszystkich światów). */
  let icons = GM_getValue('icons', {}) || {};
  const npcBase = () => { try { return W.CFG.a_npath || ''; } catch (e) { return ''; } };
  function collectIcons() {
    let list;
    try { list = W.Engine.npcs.check(); } catch (e) { return; }
    if (!list) return;
    let changed = false;
    for (const n of Object.values(list)) {
      const d = n && n.d;
      if (!d || !d.icon || !d.nick || !(d.lvl > 0)) continue;
      const k = String(d.nick).toLowerCase();
      if (icons[k] !== d.icon) { icons[k] = d.icon; changed = true; }
    }
    if (changed) { GM_setValue('icons', icons); console.log('[zbijacz] zapamiętane grafiki mobów:', Object.keys(icons).length); }
  }
  // Wbudowany spis grafik wszystkich E2 (źródło: margoworld.pl/npc/elite2) – grafika jest od razu,
  // nawet jeśli moba nigdy nie widziałeś. Grafiki zapamiętane z gry mają pierwszeństwo.
  const E2_ICONS = {"mushita": "e2/st-puma.gif", "kotołak tropiciel": "e1/kotolak_lowca.gif", "shae phu": "e2/demonszef.gif", "zorg jednooki baron": "e2/zbir-e2-zorg.gif", "władca rzek": "e2/gobmag2.gif", "gobbos": "e2/gobsamurai.gif", "tyrtajos": "e2/dzik.gif", "tollok shimger": "e2/tollok_shimger.gif", "szczęt alias gładki": "e2/zbir-szczet.gif", "agar": "e2/glut_agar.gif", "razuglag oklash": "e2/razuglag.gif", "foverk turrim": "e2/kobold07.gif", "owadzia matka": "e2/zadlak-e2-owadzia-matka.gif", "furruk kozug": "e2/gnoll12.gif", "vari kruger": "e2/gnoll11.gif", "jotun": "e2/kam_olbrzym-b.gif", "tollok utumutu": "e2/tollok_jask_utumatu.gif", "tollok atamatu": "e2/tollok_jask_atamatu.gif", "lisz": "e2/lisz_demilisze.gif", "grabarz świątynny": "e2/nieu_mnich_grabarz.gif", "wielka stopa": "e2/wlochacze_wielka_stopa.gif", "podły zbrojmistrz": "e2/magaz_zbrojmistrz.gif", "choukker": "e2/dlawiciel5.gif", "nadzorczyni krasnoludów": "e2/nadzorczyni_krasnoludow.gif", "morthen": "e2/krasnolud_boss.gif", "leśne widmo": "e2/lesne_widmo.gif", "żelazoręki ohydziarz": "e2/ugrape2.gif", "goplana": "e2/goplana.gif", "gnom figlid": "e2/gnom_figlid.gif", "centaur zyfryd": "e2/cent-zyfryd.gif", "kambion": "e2/kambion.gif", "jertek moxos": "e2/moloch-jertek.gif", "miłośnik rycerzy": "e2/blotniaki_milosnik_rycerzy.gif", "miłośnik magii": "e2/blotniaki_milosnik_magii.gif", "miłośnik łowców": "e2/blotniaki_milosnik_lowcow.gif", "łowca czaszek": "e2/alghul-czaszka-1a.gif", "ozirus władca hieroglifów": "e2/mumia-ozirus.gif", "morski potwór": "e2/osmiornica-1b.gif", "krab pustelnik": "e2/krab_big3.gif", "borgoros garamir iii": "e2/ingotia_minotaur-7a.gif", "stworzyciel": "e2/stworzyciel.gif", "ifryt": "e2/magradit_ifryt.gif", "młody jack truciciel": "e2/pirat01.gif", "helga opiekunka rumu": "e2/pirat-2b.gif", "henry kaprawe oko": "e1/pirat5b.gif", "eol": "e2/piaskowy_potwor-6a.gif", "grubber ochlaj": "e2/grubber-ochlaj.gif", "mistrz worundriel": "e2/worundriel02.gif", "wójt fistuła": "e2/goral-e2-wojt-fistula.gif", "teściowa rumcajsa": "e2/goral-e2-tesciowa-rumcajsa.gif", "berserker amuno": "e2/amuno.gif", "fodug zolash": "e2/fodug_zolash.gif", "goons asterus": "e2/goons_asterus-1a.gif", "adariel": "e2/tri_adariel.gif", "burkog lorulk": "e2/orkczd.gif", "sheba orcza szamanka": "e2/r_orc_sheba.gif", "shakkru": "e2/r_orc_shakkru.gif", "duch władcy klanów": "e2/duch_wladcy_kl.gif", "bragarth myśliwy dusz": "e2/praork_low_elita.gif", "fursharag pożeracz umysłów": "e2/praork_mag_elita.gif", "ziuggrael strażnik królowej": "e2/praork_woj_elita.gif", "lusgrathera królowa pramatka": "e2/prakrolowa.gif", "królowa śniegu": "e2/krolowa-sniegu.gif", "wrzosera": "e2/wrzosera-1b.gif", "chryzoprenia": "e2/chryzoprenia-1a.gif", "cantedewia": "e2/cantedewia-1a.gif", "ogr stalowy pazur": "e2/ogr_stalowy_pazur-1a.gif", "torunia ankelwald": "e2/thuz-patr1.gif", "pięknotka mięsożerna": "e2/zmutowana-roslinka.gif", "breheret żelazny łeb": "e2/draki-breheret-1b.gif", "cerasus": "e2/cerasus-1a.gif", "mysiur myświórowy król": "e2/mysiur_myswiorowy_krol-1a.gif", "sadolia nadzorczyni hurys": "e2/sekta-sadolia.gif", "sataniel skrytobójca": "e2/sekta-sataniel.gif", "bergermona krwawa hrabina": "e2/sekta-bergermona.gif", "annaniel wysysacz marzeń": "e2/sekta-annaniel.gif", "gothardus kolekcjoner głów": "e2/sekta-gothardus.gif", "zufulus smakosz serc": "e2/sekta-zufulus.gif", "czempion furboli": "e2/forbol03.gif", "arachniregina colosseus": "e2/regina-e2.gif", "rycerz z za małym mieczem": "e2/pajeczy16.gif", "al'diphrin ilythirahel": "e2/drow-aldiphrin-wladca.gif", "marlloth malignitas": "e2/drider-marlloth.gif", "arytodam olbrzymi": "e2/arytodam_olbrzymi-1b.gif", "mocny maddoks": "e2/mocny_maddoks-1b.gif", "fangaj": "e2/grzyb-humanoid-1b.gif", "luna": "e2/elgary_luna-1b.gif", "noumenia": "e2/elgary_noumenia-1a.gif", "dendroculus": "e2/dendroculus.gif", "silvanasus": "e2/silvanasus.gif", "tolypeutes": "e2/bolita.gif", "cuaitl citlalin": "e2/maho-cuaitl.gif", "yaotl": "e2/mahoplowca.gif", "quetzalcoatl": "e2/quetzalcoatl-1a.gif", "wabicielka": "e2/trist2_wabicielka-1a.gif", "pogardliwa sybilla": "e2/tri2_witch_e2.gif", "wysłannik tellarów": "e2/wyslannik_tellarow-1a.gif", "fovos": "e2/fovos-1.gif", "chopesz": "e2/chopesh2.gif", "neferkar set": "e2/neferkar_set-1a.gif", "chaegd agnrakh": "e2/bar_smokoszef.gif", "vaenra charkhaam": "e2/bar_smoczyca.gif", "terrozaur": "e2/terrorzaur_pus2.gif", "mazurnik przybrzeżny": "e2/mazurnik_przybrzezny-1a.gif", "nymphemonia": "e2/nymphemonia.gif", "artenius": "e2/wl-mrozu03.gif", "furion": "e2/wl-mrozu02.gif", "zorin": "e2/wl-mrozu01.gif"};
  const E2_KEYS = Object.keys(E2_ICONS);
  // pełna lista E2 z poziomami (do zakładki „Chcę bić”)
  const E2_LIST = [["Mushita", 23], ["Kotołak Tropiciel", 27], ["Shae Phu", 30], ["Zorg Jednooki Baron", 33], ["Władca rzek", 37], ["Gobbos", 40], ["Tyrtajos", 42], ["Tollok Shimger", 47], ["Szczęt alias Gładki", 47], ["Agar", 51], ["Razuglag Oklash", 51], ["Foverk Turrim", 57], ["Owadzia Matka", 58], ["Furruk Kozug", 66], ["Vari Kruger", 66], ["Jotun", 70], ["Tollok Utumutu", 73], ["Tollok Atamatu", 73], ["Lisz", 75], ["Grabarz świątynny", 80], ["Wielka Stopa", 82], ["Podły zbrojmistrz", 82], ["Choukker", 84], ["Nadzorczyni krasnoludów", 88], ["Morthen", 89], ["Leśne Widmo", 92], ["Żelazoręki Ohydziarz", 92], ["Goplana", 93], ["Gnom Figlid", 96], ["Centaur Zyfryd", 99], ["Kambion", 101], ["Jertek Moxos", 105], ["Miłośnik rycerzy", 108], ["Miłośnik magii", 108], ["Miłośnik łowców", 108], ["Łowca czaszek", 112], ["Ozirus Władca Hieroglifów", 115], ["Morski potwór", 118], ["Krab pustelnik", 124], ["Borgoros Garamir III", 124], ["Stworzyciel", 125], ["Ifryt", 128], ["Młody Jack Truciciel", 131], ["Helga Opiekunka Rumu", 131], ["Henry Kaprawe Oko", 131], ["Eol", 135], ["Grubber Ochlaj", 136], ["Mistrz Worundriel", 139], ["Wójt Fistuła", 144], ["Teściowa Rumcajsa", 145], ["Berserker Amuno", 148], ["Fodug Zolash", 150], ["Goons Asterus", 154], ["Adariel", 155], ["Burkog Lorulk", 160], ["Sheba Orcza Szamanka", 160], ["Shakkru", 160], ["Duch Władcy Klanów", 165], ["Bragarth Myśliwy Dusz", 170], ["Fursharag Pożeracz Umysłów", 170], ["Ziuggrael Strażnik Królowej", 170], ["Lusgrathera Królowa Pramatka", 175], ["Królowa Śniegu", 175], ["Wrzosera", 177], ["Chryzoprenia", 177], ["Cantedewia", 177], ["Ogr Stalowy Pazur", 183], ["Torunia Ankelwald", 186], ["Pięknotka Mięsożerna", 189], ["Breheret Żelazny Łeb", 192], ["Cerasus", 193], ["Mysiur Myświórowy Król", 197], ["Sadolia Nadzorczyni Hurys", 200], ["Sataniel Skrytobójca", 204], ["Bergermona Krwawa Hrabina", 204], ["Annaniel Wysysacz Marzeń", 204], ["Gothardus Kolekcjoner Głów", 204], ["Zufulus Smakosz Serc", 205], ["Czempion Furboli", 210], ["Arachniregina Colosseus", 214], ["Rycerz z za małym mieczem", 214], ["Al'diphrin Ilythirahel", 218], ["Marlloth Malignitas", 220], ["Arytodam olbrzymi", 226], ["Mocny Maddoks", 231], ["Fangaj", 235], ["Luna", 237], ["Noumenia", 237], ["Dendroculus", 240], ["Silvanasus", 241], ["Tolypeutes", 245], ["Cuaitl Citlalin", 250], ["Yaotl", 258], ["Quetzalcoatl", 258], ["Wabicielka", 260], ["Pogardliwa Sybilla", 263], ["Wysłannik Tellarów", 267], ["Fovos", 270], ["Chopesz", 272], ["Neferkar Set", 274], ["Chaegd Agnrakh", 280], ["Vaenra Charkhaam", 280], ["Terrozaur", 280], ["Mazurnik Przybrzeżny", 284], ["Nymphemonia", 287], ["Artenius", 300], ["Furion", 300], ["Zorin", 300]];
  // nazwa -> klucz ze spisu (Minutnik/Lootlog czasem skracają nazwę)
  const canon = (name) => {
    const n = String(name || '').toLowerCase().replace(/^\[e2\]\s*/, '').trim();
    if (E2_ICONS[n]) return n;
    return E2_KEYS.find((x) => x.startsWith(n + ' ') || n.startsWith(x + ' ')) || n;
  };

  /* ---------- Lootlog ---------- */
  // Timery bierzemy z Lootloga zainstalowanego w grze (window.lootlogGameClientApi) – bez klucza,
  // każdy widzi to, co ma w swoim Lootlogu (wszystkie jego organizacje).
  let llTimers = GM_getValue('llTimers', []) || [];
  let want = new Set(GM_getValue('want', []) || []);
  const PROF = { WARRIOR: 'w', PALADIN: 'p', HUNTER: 'h', MAGE: 'm', BLADE_DANCER: 'b', TRACKER: 't' };
  let llStatusEl = null;
  function setLL(msg, ok) {
    GM_setValue('llStatus', { msg, ok, at: Date.now() });
    if (llStatusEl) { llStatusEl.textContent = msg; llStatusEl.style.color = ok ? '#8fd19e' : '#ef8f8f'; }
  }
  const isE2 = (t) => t && t.npc && (t.npc.type === 'ELITE2' || (!t.npc.type && E2_ICONS[canon(t.npc.name)]));
  const convLL = (t, org) => {
    const a = t.actorCharacter || {};
    return {
      world: String(t.world || '').toLowerCase(), name: t.npc.name, lvl: t.npc.lvl,
      min: Date.parse(t.minSpawnTime) / 1000, max: Date.parse(t.maxSpawnTime) / 1000,
      who: a.name || (t.member && t.member.name) || '', whoLvl: a.lvl || '', whoProf: PROF[a.prof] || '',
      org: org || '', upd: Date.parse(t.updatedAt) || 0,
    };
  };
  // Lootlog w grze trzyma timery tego świata, który jest wybrany w JEGO oknie (np. Nubes, gdy grasz na Ertill).
  // Nie da się zapytać „jakie światy masz”, więc sprawdzamy: bieżący świat, światy z timerów, światy
  // z powiadomień Lootloga i listę światów Margonem. To tylko odczyt pamięci Lootloga – nic nie wysyła.
  const LL_WORLDS = ['ertill', 'nubes', 'nerthus', 'narwhals', 'tarhuna', 'fobos', 'katahha', 'gefion', 'telawel', 'tempest',
    'asylum', 'zemyna', 'hutena', 'jaruna', 'lelwani', 'orvidia', 'pandora', 'syberia', 'unia', 'zorza', 'majorka', 'legion',
    'perkun', 'hypnos', 'aether', 'aldous', 'badzior', 'dream', 'lutecja', 'thantos', 'virtus', 'febris', 'helios', 'dionizos',
    'latimar', 'stoners', 'berufs', 'brutal', 'classic', 'darkness', 'devos', 'ataentsic', 'nomada', 'riventia', 'experimental'];
  const gcWorlds = new Set([hereWorldOf()]);
  function hereWorldOf() { return location.hostname.split('.')[0].toLowerCase(); }
  let gcSub = null, gcSig = '';
  function readGameClient() {
    const api = W.lootlogGameClientApi;
    if (!api || api.apiVersion !== 2) { setLL('Lootlog w grze nie jest włączony', false); return; }
    if (!gcSub && typeof api.subscribe === 'function') {
      try { gcSub = api.subscribe('timers:changed', (ev) => { if (ev && ev.world) gcWorlds.add(String(ev.world).toLowerCase()); }); } catch (e) {}
    }
    const cand = new Set([...gcWorlds, ...Object.values(timers).map((t) => t.world), ...LL_WORLDS]);
    const got = {};
    for (const w of cand) {
      if (!w) continue;
      let ts;
      try { ts = api.getTimers({ world: w }); } catch (e) { continue; }
      if (!Array.isArray(ts)) continue;
      gcWorlds.add(w);
      got[w] = ts.filter(isE2).map((t) => convLL(t, ''));
    }
    const worlds = Object.keys(got);
    if (!worlds.length) { setLL('Lootlog w grze jeszcze nie wczytał timerów – otwórz raz jego okno Timery', false); return; }
    const fresh = worlds.flatMap((w) => got[w]);
    const sig = JSON.stringify(fresh);
    if (sig !== gcSig) {
      gcSig = sig;
      const cur = GM_getValue('llTimers', []) || [];
      // światy, których Lootlog teraz nie ma wczytanych, zostają z ostatniego odczytu
      llTimers = cur.filter((t) => !got[t.world]).concat(fresh);
      GM_setValue('llTimers', llTimers);
    }
    setLL(`Lootlog z gry · ${worlds.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(', ')} · timery E2: ${fresh.length}`, true);
  }
  function tickLootlog(force) {
    try { readGameClient(); } catch (e) { console.warn('[zbijacz] lootlog', e); }
  }
  const builtinIcon = (n) => {
    if (E2_ICONS[n]) return E2_ICONS[n];
    // Minutnik czasem skraca nazwę („Szczęt”, „Mysiur”) – szukamy pełnej, która tak się zaczyna (i odwrotnie)
    const k = E2_KEYS.find((x) => x.startsWith(n + ' ') || n.startsWith(x + ' '));
    return k ? E2_ICONS[k] : '';
  };
  const iconUrl = (name) => {
    const n = String(name || '').toLowerCase().replace(/^\[e2\]\s*/, '').trim();
    const ic = icons[n] || builtinIcon(n);
    if (!ic) return '';
    if (/^https?:/.test(ic)) return ic;
    return (npcBase() || 'https://micc.garmory-cdn.cloud/obrazki/npc/') + ic.replace(/^\//, '');
  };

  // Grafika moba jako zwykły obrazek – GIF-y są animowane jak w grze.
  // Arkusze 4x4 (np. 128x192, jak u postaci) są przycinane do pierwszej klatki.
  function drawIcon(img, url) {
    if (img.dataset.src === url) return;
    img.dataset.src = url;
    img.style.visibility = 'hidden';
    img.onload = () => {
      const w = img.naturalWidth, h = img.naturalHeight;
      const sheet = w >= 128 && h >= 128 && w % 4 === 0 && h % 4 === 0 && Math.abs((w / h) - (32 / 48)) < 0.01;
      img.style.objectViewBox = sheet ? 'inset(0 75% 75% 0)' : '';
      const fw = sheet ? w / 4 : w, fh = sheet ? h / 4 : h;
      const S = img.clientWidth || CONFIG.imgSize;
      // powiększanie – ostre piksele; pomniejszanie – gładko
      img.style.imageRendering = Math.min(S / fw, S / fh) >= 1 ? 'pixelated' : 'auto';
      img.style.visibility = 'visible';
    };
    img.onerror = () => { img.style.visibility = 'hidden'; };
    img.src = url;
  }


  /* ---------- przelogowanie ---------- */
  function currentId() {
    try { return String(W.Engine.hero.d.id); } catch (e) { return ''; }
  }
  function relog(t) {
    const id = t.hero && t.hero.id;
    if (!id) return;
    if (id === currentId()) { flash(`Już grasz postacią ${t.hero.name || ''}`); return; }
    try {
      const E = W.Engine;
      if (E && !E.changePlayer && E.interface && E.interface.initChangePlayer) E.interface.initChangePlayer();
      if (E && E.changePlayer && typeof E.changePlayer.changePlayer === 'function') {
        E.changePlayer.changePlayer(Number(id) || id);
        return;
      }
    } catch (e) { console.warn('[zbijacz] oficjalne przelogowanie nie zadziałało', e); }
    // zapas: jak strona główna
    const exp = new Date(Date.now() + 365 * 864e5).toUTCString();
    document.cookie = `mchar_id=${encodeURIComponent(id)}; domain=.margonem.pl; path=/; expires=${exp}; secure`;
    location.href = `https://${t.world}.margonem.pl/`;
  }

  /* ---------- Twoje postacie (do timerów z Lootloga) ---------- */
  // Lista postaci konta – tak jak pobiera ją gra do okna „Przeloguj”. Wspólna dla wszystkich kart.
  const getCookie = (name) => { const m = document.cookie.match(new RegExp('(?:^|;\\s*)' + name + '=([^;]*)')); return m ? decodeURIComponent(m[1]) : ''; };
  const outfitBase = () => {
    try { const C = W.CFG || {}; const b = C.r_opath || C.opath || C.a_opath; if (b) return String(b).replace(/\/$/, ''); } catch (e) {}
    return 'https://micc.garmory-cdn.cloud/obrazki/postacie';
  };
  const profShort = (prof) => {
    const p = String(prof || '').trim().toLowerCase();
    if (/^[wmphtb]$/.test(p)) return p;
    const hit = [['wojownik', 'w'], ['mag', 'm'], ['paladyn', 'p'], ['łowca', 'h'], ['tropiciel', 't'], ['tancerz', 'b']].find(([n]) => p.startsWith(n));
    return hit ? hit[1] : '';
  };
  let chars = (GM_getValue('chars2', null) || {}).list || [];
  let charsLoading = null;
  function loadChars(force) {
    const c = GM_getValue('chars2', null);
    if (c && c.list) chars = c.list;
    if (!force && c && Date.now() - c.at < 5 * 60e3) return Promise.resolve(chars);
    if (charsLoading) return charsLoading;
    charsLoading = (async () => {
      let api = '';
      try { api = W.Engine.worldConfig.getApiDomain(); } catch (e) {}
      if (!api) api = 'https://public-api.margonem.pl';
      if (!/^https?:/.test(api)) api = 'https://' + api.replace(/^\/+/, '');
      const res = await W.fetch(api + '/account/charlist?hs3=' + encodeURIComponent(getCookie('hs3')), { credentials: 'include' });
      const raw = await res.json();
      const arr = Array.isArray(raw) ? raw : Object.values(raw || {});
      if (arr[0]) console.log('[zbijacz] przykładowa postać z listy konta:', arr[0]);
      const list = arr.map((x) => {
        const icon = x.icon || x.img || x.outfit || x.look || x.avatar || '';
        return {
          id: String(x.id ?? x.char_id ?? ''), nick: String(x.nick ?? x.name ?? ''), lvl: +(x.lvl ?? x.level ?? 0),
          world: String(x.world ?? x.server ?? '').toLowerCase().replace(/[^a-z0-9]/g, ''), prof: profShort(x.prof ?? x.profession),
          icon: String(icon || ''),
        };
      }).filter((x) => x.id && x.nick && x.world);
      if (list.length) { chars = list; GM_setValue('chars2', { at: Date.now(), list }); }
      return chars;
    })().catch((e) => { console.warn('[zbijacz] lista postaci', e); return chars; }).finally(() => { charsLoading = null; });
    return charsLoading;
  }

  // postacie z danego świata w zakresie poziomów E2 (-lvlBelow / +lvlAbove)
  const e2LvlOf = (t) => +t.npcLvl || (E2_LIST.find(([n]) => canon(n) === canon(t.name)) || [])[1] || 0;
  const eligible = (t) => {
    const l = e2LvlOf(t);
    return chars.filter((c) => c.world === t.world && (!l || (c.lvl >= l - CONFIG.lvlBelow && c.lvl <= l + CONFIG.lvlAbove)))
      .sort((a, b) => a.lvl - b.lvl);
  };
  // adresy, pod którymi może być strój (gra podaje sam koniec ścieżki, np. /noob/bm.gif)
  function outfitUrls(icon) {
    if (!icon) return [];
    if (/^https?:/.test(icon)) return [icon];
    const rel = icon.replace(/^\/+/, '');
    const out = ['https://micc.garmory-cdn.cloud/obrazki/postacie/' + rel];
    try { out.push(new URL(outfitBase() + '/' + rel, location.href).href); } catch (e) {}
    return [...new Set(out)];
  }
  // pierwsza klatka arkusza 4x4 (przodem), zmniejszona do zadanej wysokości
  const sheetOk = new Map();   // icon -> { url, w, h } | false
  function paintFig(fig, icon, H) {
    const apply = (x) => {
      if (!x) { fig.classList.add('zb-noav'); return; }
      const sc = H ? H / x.h : 1;
      Object.assign(fig.style, {
        width: Math.round(x.w * sc) + 'px', height: Math.round(x.h * sc) + 'px', backgroundImage: `url("${x.url}")`,
        backgroundSize: Math.round(x.w * 4 * sc) + 'px ' + Math.round(x.h * 4 * sc) + 'px',
        imageRendering: sc >= 1 ? 'pixelated' : 'auto',
      });
    };
    if (sheetOk.has(icon)) { apply(sheetOk.get(icon)); return; }
    const urls = outfitUrls(icon);
    const tryNext = (i) => {
      if (i >= urls.length) { sheetOk.set(icon, false); apply(false); return; }
      const im = new Image();
      im.onload = () => { const x = { url: urls[i], w: im.naturalWidth / 4, h: im.naturalHeight / 4 }; sheetOk.set(icon, x); apply(x); };
      im.onerror = () => tryNext(i + 1);
      im.src = urls[i];
    };
    tryNext(0);
  }
  function inlineChars(cbox, t, me) {
    const list = eligible(t);
    const compact = box.classList.contains('zb-compact');
    const sig = list.map((c) => c.id + ':' + c.lvl).join(',') + '|' + me + '|' + compact;
    if (cbox.dataset.sig === sig) return;
    cbox.dataset.sig = sig;
    cbox.textContent = '';
    if (!list.length) {
      const e = document.createElement('span');
      e.className = 'zb-chnone';
      const l = e2LvlOf(t);
      e.textContent = chars.length ? 'brak postaci' : 'LL';
      e.dataset.tip = chars.length ? `Nie masz postaci ${Math.max(1, l - CONFIG.lvlBelow)}–${l + CONFIG.lvlAbove} lvl na ${cap(t.world)}` : 'Timer z Lootloga';
      cbox.appendChild(e);
      return;
    }
    const maxN = compact ? CONFIG.charsMaxCompact : CONFIG.charsMax;
    list.slice(0, maxN).forEach((c) => {
      const ch = document.createElement('div');
      ch.className = 'zb-ch' + (c.id === me ? ' zb-chme' : '');
      ch.dataset.tip = `${c.nick} (${c.lvl}${c.prof})` + (c.id === me ? '\nTą postacią właśnie grasz' : '\nKlik: przeloguj');
      ch.innerHTML = '<div class="zb-chf"></div><span class="zb-chl"></span>';
      ch.querySelector('.zb-chl').textContent = `${c.lvl}${c.prof}`;
      paintFig(ch.querySelector('.zb-chf'), c.icon, CONFIG.charH);
      ch.addEventListener('click', (e) => {
        e.stopPropagation();
        if (c.id === me) { flash(`Już grasz postacią ${c.nick}`); return; }
        relog({ hero: { id: c.id, name: c.nick }, world: c.world });
      });
      cbox.appendChild(ch);
    });
    if (list.length > maxN) {
      const more = document.createElement('span');
      more.className = 'zb-chmore';
      more.textContent = '+' + (list.length - maxN);
      more.dataset.tip = list.slice(maxN).map((c) => `${c.nick} (${c.lvl}${c.prof})`).join('\n') + '\nKlik: pokaż wszystkie';
      cbox.appendChild(more);   // klik przechodzi do wiersza -> okienko ze wszystkimi postaciami
    }
  }

  // okienko wyboru postaci po kliknięciu timera z Lootloga
  let pop = null;
  const closePop = () => { if (pop) { pop.remove(); pop = null; } };
  addEventListener('keydown', (e) => { if (e.key === 'Escape') closePop(); }, true);
  addEventListener('mousedown', (e) => { if (pop && !pop.contains(e.target) && !box.contains(e.target)) closePop(); }, true);
  function charPicker(t, rowEl) {
    closePop();
    const e2lvl = +t.npcLvl || (E2_LIST.find(([n]) => canon(n) === canon(t.name)) || [])[1] || 0;
    const lo = e2lvl - CONFIG.lvlBelow, hi = e2lvl + CONFIG.lvlAbove;
    pop = document.createElement('div');
    pop.id = 'zbe2-pop';
    pop.style.setProperty('--c', colorOf(t.world));
    pop.style.zIndex = String((parseInt(box.style.zIndex, 10) || 111));
    pop.innerHTML = `<div class="zp-head"><span class="zp-t"></span><span class="zp-x" data-tip="Zamknij">×</span></div><div class="zp-sub"></div><div class="zp-grid"><div class="zp-empty">wczytywanie postaci…</div></div>`;
    pop.querySelector('.zp-t').textContent = `${t.name}${e2lvl ? ' (' + e2lvl + ')' : ''}`;
    pop.querySelector('.zp-sub').textContent = `${cap(t.world)} · postacie ${Math.max(1, lo)}–${hi} lvl${t.who ? ' · timer: ' + t.who : ''}`;
    pop.querySelector('.zp-x').addEventListener('click', closePop);
    ['mousedown', 'click', 'contextmenu', 'wheel'].forEach((ev) => pop.addEventListener(ev, (e) => { e.stopPropagation(); if (ev === 'contextmenu') e.preventDefault(); }));
    document.body.appendChild(pop);
    // obok okienka Zbijacza, na wysokości klikniętego timera
    const br = box.getBoundingClientRect(), rr = rowEl.getBoundingClientRect();
    const place = () => {
      const pw = pop.offsetWidth, ph = pop.offsetHeight;
      let x = br.right + 6;
      if (x + pw > innerWidth - 4) x = br.left - pw - 6;
      pop.style.left = Math.max(4, x) + 'px';
      pop.style.top = Math.max(4, Math.min(innerHeight - ph - 4, rr.top - 6)) + 'px';
    };
    place();
    const fill = (list) => {
      if (!pop) return;
      const grid = pop.querySelector('.zp-grid');
      grid.textContent = '';
      const me = currentId();
      const ok = list.filter((c) => c.world === t.world && (!e2lvl || (c.lvl >= lo && c.lvl <= hi))).sort((a, b) => a.lvl - b.lvl);
      if (!ok.length) {
        const e = document.createElement('div');
        e.className = 'zp-empty';
        e.textContent = list.length ? `Brak postaci ${Math.max(1, lo)}–${hi} lvl na ${cap(t.world)}` : 'Nie udało się wczytać listy postaci';
        grid.appendChild(e);
      }
      ok.forEach((c) => {
        const tile = document.createElement('div');
        tile.className = 'zp-tile' + (c.id === me ? ' zp-me' : '');
        tile.dataset.tip = `${c.nick} (${c.lvl}${c.prof})` + (c.id === me ? '\nTą postacią właśnie grasz' : '\nKlik: przeloguj');
        tile.innerHTML = '<div class="zp-lv"></div><div class="zp-fig"></div><div class="zp-nk"></div>';
        tile.querySelector('.zp-lv').textContent = `${c.lvl}${c.prof}`;
        tile.querySelector('.zp-nk').textContent = c.nick;
        paintFig(tile.querySelector('.zp-fig'), c.icon, 0);
        tile.addEventListener('click', () => {
          if (c.id === me) { flash(`Już grasz postacią ${c.nick}`); return; }
          closePop();
          relog({ hero: { id: c.id, name: c.nick }, world: c.world });
        });
        grid.appendChild(tile);
      });
      place();
    };
    fill(chars);
    loadChars(!chars.length || false).then(fill);
  }

  /* ---------- okienko ---------- */
  const style = document.createElement('style');
  style.textContent = `
    #zbe2 {
      position: fixed; z-index: 111; width: ${CONFIG.width}px; font-family: Arial, sans-serif; color: #eee;
      background: rgba(28,26,30,.94); border: 1px solid #6b5a3a; border-radius: 6px;
      box-shadow: 0 6px 18px rgba(0,0,0,.55); user-select: none;
      display: flex; flex-direction: column; resize: both; overflow: hidden;
      min-width: 170px; min-height: 60px; max-height: 95vh; max-width: 90vw;
    }
    #zbe2.zb-collapsed { resize: none; height: auto !important; min-height: 0; }
    #zbe2 .zb-head {
      display: flex; align-items: center; justify-content: space-between; gap: 6px; cursor: move;
      padding: 5px 8px; font: 700 12px/16px Arial, sans-serif; color: #f3e2b8;
      background: linear-gradient(#4a3b25, #33291a); border-bottom: 1px solid #6b5a3a; border-radius: 6px 6px 0 0;
    }
    #zbe2 .zb-head small { font-weight: 400; opacity: .75; }
    #zbe2 .zb-min { cursor: pointer; padding: 0 4px; opacity: .8; }
    #zbe2 .zb-min:hover { opacity: 1; }
    #zbe2.zb-collapsed .zb-list { display: none; }
    #zbe2 .zb-head { flex: none; }
    #zbe2 .zb-filter { flex: none; display: flex; flex-wrap: wrap; gap: 4px; padding: 5px 5px 1px; }
    #zbe2.zb-collapsed .zb-filter { display: none; }
    #zbe2 .zb-filter button {
      flex: 1 1 auto; cursor: pointer; padding: 2px 4px; border-radius: 4px; font: 700 10px/14px Arial, sans-serif;
      color: #ddd; background: rgba(0,0,0,.35); border: 1px solid rgba(255,255,255,.18);
    }
    #zbe2 .zb-filter button:hover { border-color: rgba(255,255,255,.45); }
    #zbe2 .zb-filter button.on { color: #10141a; background: var(--c); border-color: transparent; }
    #zbe2 .zb-list { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 4px 4px 14px; }
    #zbe2 .zb-list::-webkit-scrollbar { width: 8px; }
    #zbe2 .zb-list::-webkit-scrollbar-thumb { background: #6b5a3a; border-radius: 4px; }
    #zbe2 .zb-list::-webkit-scrollbar-track { background: rgba(0,0,0,.25); }
    #zbe2 .zb-row.zb-killed { filter: grayscale(.85) brightness(.75); }
    #zbe2 .zb-row.zb-killed .zb-time { color: #9a9a9a; font-size: 10px; }
    #zbe2 .zb-empty { padding: 8px; text-align: center; font-size: 11px; opacity: .6; }
    #zbe2 .zb-row {
      position: relative; display: flex; align-items: center; gap: 6px; padding: 4px 6px; margin: 2px 0;
      border-radius: 4px; cursor: pointer; font-size: 11px;
      background: linear-gradient(90deg, color-mix(in srgb, var(--c) 24%, #222), #222 75%);
      box-shadow: inset 3px 0 0 var(--c); border: 1px solid rgba(255,255,255,.08);
      transition: filter .12s, border-color .12s;
    }
    #zbe2 .zb-row:hover { filter: brightness(1.2); border-color: var(--c); }
    #zbe2 .zb-row.zb-me { cursor: default; }
    #zbe2 .zb-tag {
      flex: none; min-width: 12px; padding: 0 3px; border-radius: 3px; text-align: center;
      font: 700 9px/12px Arial, sans-serif; color: #10141a; background: var(--c);
    }
    #zbe2 .zb-main { flex: 1; min-width: 0; }
    #zbe2 .zb-img { flex: none; width: ${CONFIG.imgSize}px; height: ${CONFIG.imgSize}px; visibility: hidden;
      object-fit: contain; object-position: center bottom; pointer-events: none;
      image-rendering: pixelated; filter: drop-shadow(0 1px 1px rgba(0,0,0,.8)); }
    #zbe2 .zb-img.zb-none { display: none; }
    #zbe2 .zb-name { font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #zbe2 .zb-who { font-size: 9.5px; opacity: .7; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #zbe2 .zb-time { flex: none; font: 700 12px/14px Consolas, monospace; color: #fff; }
    #zbe2 .zb-row.zb-resp { background: linear-gradient(90deg, rgba(230,120,20,.45), #2a1d10 80%); }
    #zbe2 .zb-row.zb-resp .zb-time { color: #ff9a2e; }
    #zbe2 .zb-row.zb-over { background: linear-gradient(90deg, rgba(200,30,30,.45), #2a1414 80%); }
    #zbe2 .zb-row.zb-over .zb-time { color: #ff4d4d; animation: zbblink 1s steps(2) infinite; }
    @keyframes zbblink { 50% { opacity: .45; } }
    /* serduszko – przełącznik widoku kompaktowego */
    #zbe2 .zb-btns { display: flex; align-items: center; gap: 2px; }
    #zbe2 .zb-heart {
      cursor: pointer; padding: 0 3px; font-size: 14px; line-height: 16px; color: #ff9ccc; opacity: .75;
      text-shadow: 0 0 3px rgba(0,0,0,.6); transition: transform .12s, opacity .12s, text-shadow .12s;
    }
    #zbe2 .zb-heart:hover { opacity: 1; transform: scale(1.18); text-shadow: 0 0 6px #ff7eb6; }
    #zbe2.zb-compact .zb-heart { opacity: 1; color: #ff7eb6; text-shadow: 0 0 6px #ff7eb6; }
    /* widok kompaktowy: 2 kolumny, tylko świat + grafika + czas */
    #zbe2.zb-compact { min-width: 140px; }
    #zbe2.zb-compact .zb-head .zb-title-full { display: none; }
    #zbe2:not(.zb-compact) .zb-head .zb-title-short { display: none; }
    #zbe2.zb-compact .zb-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 3px; align-content: start; padding: 3px 3px 14px; }
    #zbe2.zb-compact.zb-collapsed .zb-list { display: none; }
    #zbe2.zb-compact .zb-empty { grid-column: 1 / -1; }
    #zbe2.zb-compact .zb-row { margin: 0; padding: 2px 4px 2px 5px; gap: 3px; min-width: 0; }
    #zbe2.zb-compact .zb-main { display: none; }
    /* poziom + profesja postaci, która bije (np. 217t) – w widoku kompaktowym obok grafiki */
    #zbe2 .zb-lvl { display: none; }
    #zbe2.zb-compact .zb-lvl {
      display: block; flex: none; font: 700 10px/12px Arial, sans-serif; color: var(--c);
      text-shadow: 0 1px 1px rgba(0,0,0,.9); white-space: nowrap;
    }
    #zbe2.zb-compact .zb-img { width: 26px; height: 26px; }
    #zbe2.zb-compact .zb-time { flex: 1; text-align: right; font-size: 11px; }
    #zbe2.zb-compact .zb-filter button { font-size: 9px; }
    /* zakładki: Timery / Chcę bić */
    #zbe2 .zb-tabs { flex: none; display: flex; gap: 4px; padding: 5px 5px 0; }
    #zbe2.zb-collapsed .zb-tabs, #zbe2.zb-collapsed .zb-pick { display: none !important; }
    #zbe2 .zb-tabs button, #zbe2 .zb-picktools button, #zbe2 .zb-llsave {
      cursor: pointer; padding: 2px 6px; border-radius: 4px; font: 700 10px/14px Arial, sans-serif;
      color: #ddd; background: rgba(0,0,0,.35); border: 1px solid rgba(255,255,255,.18);
    }
    #zbe2 .zb-tabs button { flex: 1; }
    #zbe2 .zb-tabs button:hover, #zbe2 .zb-picktools button:hover, #zbe2 .zb-llsave:hover { border-color: rgba(255,255,255,.45); }
    #zbe2 .zb-tabs button.on { color: #10141a; background: #f3e2b8; border-color: transparent; }
    #zbe2 .zb-wantn { opacity: .7; font-weight: 400; }
    #zbe2 .zb-pick { display: none; flex: 1; min-height: 0; flex-direction: column; padding: 4px 5px 14px; gap: 5px; }
    #zbe2.zb-view-pick .zb-pick { display: flex; }
    #zbe2.zb-view-pick .zb-filter, #zbe2.zb-view-pick .zb-list { display: none !important; }
    #zbe2 .zb-llbox { flex: none; padding: 5px; border-radius: 5px; background: rgba(0,0,0,.3); border: 1px solid rgba(255,255,255,.1); font-size: 10px; }
    #zbe2 .zb-llhead { color: #f3e2b8; }
    #zbe2 .zb-picktools button { flex: 1; }
    #zbe2 .zb-llst { font-weight: 400; }
    #zbe2 .zb-llrow, #zbe2 .zb-picktools { display: flex; gap: 4px; }
    #zbe2 .zb-picktools { flex: none; }
    #zbe2 .zb-pick input[type=text], #zbe2 .zb-pick input[type=password] {
      flex: 1; min-width: 0; padding: 2px 5px; border-radius: 4px; font: 11px/16px Arial, sans-serif;
      color: #eee; background: rgba(0,0,0,.45); border: 1px solid rgba(255,255,255,.2); outline: none; user-select: text;
    }
    #zbe2 .zb-pick input[type=text]:focus, #zbe2 .zb-pick input[type=password]:focus { border-color: #f3e2b8; }
    #zbe2 .zb-picklist { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
    #zbe2 .zb-picklist::-webkit-scrollbar { width: 8px; }
    #zbe2 .zb-picklist::-webkit-scrollbar-thumb { background: #6b5a3a; border-radius: 4px; }
    #zbe2 .zb-pi {
      display: flex; align-items: center; gap: 6px; padding: 2px 5px; margin: 1px 0; border-radius: 4px; cursor: pointer;
      font-size: 11px; border: 1px solid transparent;
    }
    #zbe2 .zb-pi:hover { background: rgba(255,255,255,.06); border-color: rgba(255,255,255,.12); }
    #zbe2 .zb-pi.on { background: rgba(243,226,184,.12); border-color: rgba(243,226,184,.35); }
    #zbe2 .zb-pi input { flex: none; margin: 0; accent-color: #ff7eb6; cursor: pointer; }
    #zbe2 .zb-pi img { flex: none; width: 26px; height: 26px; object-fit: contain; object-position: center bottom; }
    #zbe2 .zb-pi .zb-pn { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #zbe2 .zb-pi .zb-pl { flex: none; opacity: .65; font-size: 10px; }
    #zbe2 .zb-row.zb-llrowt .zb-tag { outline: 1px dashed rgba(255,255,255,.55); outline-offset: 1px; }
    /* postacie do przelogowania w timerze z Lootloga – małe ludziki w tym samym wierszu */
    #zbe2 .zb-chars { display: none; }
    #zbe2 .zb-row.zb-llrowt .zb-chars { display: flex; align-items: flex-end; flex: 0 1 auto; gap: 1px; min-width: 0; overflow: hidden; }
    #zbe2 .zb-row.zb-llrowt .zb-time { flex: none; }
    #zbe2.zb-compact .zb-row.zb-llrowt .zb-lvl { display: none; }
    #zbe2 .zb-ch { position: relative; flex: none; display: flex; flex-direction: column; align-items: center; cursor: pointer; width: 18px; }
    #zbe2 .zb-chf { width: 13px; height: ${CONFIG.charH}px; background-repeat: no-repeat; background-position: 0 0; transition: filter .12s; }
    #zbe2 .zb-chf.zb-noav { width: 13px; border-radius: 3px 3px 0 0; background: color-mix(in srgb, var(--c) 35%, transparent); }
    #zbe2 .zb-ch:hover .zb-chf { filter: drop-shadow(0 0 1px var(--c)) drop-shadow(0 0 3px var(--c)); }
    #zbe2 .zb-chl {
      order: -1; margin-bottom: -1px; white-space: nowrap; pointer-events: none;
      font: 700 8px/9px Arial, sans-serif; color: var(--c); text-shadow: 0 1px 1px #000, 0 0 2px #000;
    }
    #zbe2 .zb-ch:hover .zb-chl { color: #fff; }
    #zbe2 .zb-ch.zb-chme { opacity: .4; cursor: default; }
    #zbe2 .zb-chnone { font-size: 9px; opacity: .6; white-space: nowrap; }
    #zbe2 .zb-chmore { align-self: center; padding: 0 2px; font: 700 9px/12px Arial, sans-serif; color: var(--c); opacity: .9; }
    #zbe2.zb-compact .zb-row.zb-llrowt .zb-main { display: none; }
    #zbe2.zb-compact .zb-chmore { display: none; }
    #zbe2:not(.zb-compact) .zb-row.zb-llrowt .zb-main { flex: 1 1 0; }
    #zbe2-pop {
      position: fixed; min-width: 150px; max-width: 340px; padding: 0 0 6px; font-family: Arial, sans-serif; color: #eee;
      background: rgba(28,26,30,.96); border: 1px solid var(--c); border-radius: 6px; user-select: none;
      box-shadow: 0 6px 18px rgba(0,0,0,.6), 0 0 8px color-mix(in srgb, var(--c) 45%, transparent);
    }
    #zbe2-pop .zp-head { display: flex; justify-content: space-between; gap: 8px; padding: 5px 8px 2px; font: 700 12px/16px Arial, sans-serif; color: #f3e2b8; }
    #zbe2-pop .zp-x { cursor: pointer; opacity: .75; padding: 0 2px; }
    #zbe2-pop .zp-x:hover { opacity: 1; }
    #zbe2-pop .zp-sub { padding: 0 8px 4px; font-size: 10px; opacity: .75; border-bottom: 1px solid rgba(255,255,255,.1); }
    #zbe2-pop .zp-grid { display: flex; flex-wrap: wrap; justify-content: center; gap: 2px; padding: 6px 6px 0; }
    #zbe2-pop .zp-empty { padding: 6px; font-size: 11px; opacity: .7; text-align: center; }
    #zbe2-pop .zp-tile {
      width: 52px; display: flex; flex-direction: column; align-items: center; cursor: pointer; padding: 2px 0 3px;
      border-radius: 5px; border: 1px solid transparent; transition: background .12s, border-color .12s;
    }
    #zbe2-pop .zp-tile:hover { background: color-mix(in srgb, var(--c) 18%, transparent); border-color: var(--c); }
    #zbe2-pop .zp-tile:hover .zp-fig { filter: drop-shadow(0 0 3px var(--c)) drop-shadow(0 0 6px var(--c)); }
    #zbe2-pop .zp-tile.zp-me { opacity: .45; cursor: default; }
    #zbe2-pop .zp-lv { font: 700 11px/12px Arial, sans-serif; color: var(--c); text-shadow: 0 1px 1px #000; }
    #zbe2-pop .zp-fig { width: 32px; height: 48px; background-repeat: no-repeat; background-position: 0 0; image-rendering: pixelated; }
    #zbe2-pop .zp-nk { max-width: 50px; font-size: 9px; line-height: 11px; text-align: center; opacity: .85; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    /* ===== motyw: stonowany niebieski (łupkowy) ===== */
    #zbe2 {
      color: #dbe6f0; border: 1px solid #4d6378;
      background: linear-gradient(180deg, rgba(44,56,70,.96), rgba(36,46,58,.96));
      box-shadow: 0 6px 18px rgba(0,0,0,.45);
    }
    #zbe2 .zb-head {
      color: #e3edf6; text-shadow: 0 1px 1px rgba(0,0,0,.45);
      background: linear-gradient(#52687e, #435768); border-bottom: 1px solid #5a7188;
    }
    #zbe2 .zb-min { color: #c9d7e4; }
    #zbe2 .zb-filter button, #zbe2 .zb-tabs button, #zbe2 .zb-picktools button {
      color: #c3d2e0; background: rgba(255,255,255,.05); border: 1px solid #4f657a;
    }
    #zbe2 .zb-filter button:hover, #zbe2 .zb-tabs button:hover, #zbe2 .zb-picktools button:hover { border-color: #7f9bb5; background: rgba(255,255,255,.09); }
    #zbe2 .zb-tabs button.on { color: #1c2836; background: #9db6cc; border-color: transparent; }
    #zbe2 .zb-filter button.on { color: #1c2836; background: var(--c); border-color: transparent; }
    #zbe2 .zb-list::-webkit-scrollbar-thumb, #zbe2 .zb-picklist::-webkit-scrollbar-thumb { background: #5d7690; }
    #zbe2 .zb-list::-webkit-scrollbar-track, #zbe2 .zb-picklist::-webkit-scrollbar-track { background: rgba(0,0,0,.2); }
    #zbe2 .zb-empty { color: #aebdcb; }
    #zbe2 .zb-row {
      color: #e3edf6; border: 1px solid rgba(160,190,215,.14);
      background: linear-gradient(90deg, color-mix(in srgb, var(--c) 20%, #2f3d4c), #2c3947 78%);
    }
    #zbe2 .zb-row:hover { filter: brightness(1.12); border-color: var(--c); }
    #zbe2 .zb-time { color: #f2f6fa; }
    #zbe2 .zb-row.zb-resp { background: linear-gradient(90deg, rgba(214,128,52,.42), #33302e 80%); }
    #zbe2 .zb-row.zb-resp .zb-time { color: #f0a050; }
    #zbe2 .zb-row.zb-over { background: linear-gradient(90deg, rgba(196,70,70,.42), #352c30 80%); }
    #zbe2 .zb-row.zb-over .zb-time { color: #f07070; }
    #zbe2 .zb-row.zb-killed .zb-time { color: #8d9aa6; }
    #zbe2 .zb-row.zb-llrowt .zb-tag { outline-color: rgba(220,232,242,.5); }
    #zbe2 .zb-lvl, #zbe2 .zb-chl, #zbe2 .zb-chmore { color: var(--c); text-shadow: 0 1px 1px rgba(0,0,0,.9); }
    #zbe2 .zb-ch:hover .zb-chl { color: #fff; }
    #zbe2 .zb-llbox { background: rgba(0,0,0,.18); border-color: #4a5f73; }
    #zbe2 .zb-llhead { color: #c9d9e8; }
    #zbe2 .zb-pi:hover { background: rgba(255,255,255,.05); border-color: #4f657a; }
    #zbe2 .zb-pi.on { background: rgba(157,182,204,.14); border-color: #6f8aa3; }
    #zbe2 .zb-pi input { accent-color: #8fb0cc; }
    #zbe2-pop {
      color: #dbe6f0; background: linear-gradient(180deg, #34444f, #2a3744);
      box-shadow: 0 6px 18px rgba(0,0,0,.5), 0 0 6px color-mix(in srgb, var(--c) 35%, transparent);
    }
    #zbe2-pop .zp-head { color: #e3edf6; }
    #zbe2-pop .zp-sub { border-bottom-color: rgba(255,255,255,.1); }
    #zbe2-pop .zp-lv { color: var(--c); text-shadow: 0 1px 1px #000; }
    #zbe2-pop .zp-tile:hover { background: rgba(255,255,255,.06); }
    #zbe2-tip {
      position: fixed; z-index: 2147482002; display: none; max-width: 260px; padding: 5px 8px; pointer-events: none;
      white-space: pre-line; font: 11px/15px Arial, sans-serif; color: #dbe6f0;
      background: rgba(40,52,65,.97); border: 1px solid #5a7188; border-radius: 6px;
      box-shadow: 0 4px 12px rgba(0,0,0,.45);
    }
    #zbe2-flash {
      position: fixed; z-index: 2147482001; left: 50%; top: 120px; transform: translateX(-50%);
      padding: 6px 12px; border-radius: 6px; background: rgba(0,0,0,.85); color: #fff; font: 12px Arial, sans-serif;
      pointer-events: none; transition: opacity .3s;
    }
  `;
  document.head.appendChild(style);

  const box = document.createElement('div');
  box.id = 'zbe2';
  box.innerHTML = `<div class="zb-head"><span><span class="zb-title-full">Moje E2</span><span class="zb-title-short">E2</span> <small class="zb-count"></small></span><span class="zb-btns"><span class="zb-heart" data-tip="Widok kompaktowy (2 kolumny)">♥</span><span class="zb-min" data-tip="Zwiń / rozwiń">–</span></span></div><div class="zb-tabs"><button type="button" data-v="timers">Timery</button><button type="button" data-v="pick">Chcę bić <span class="zb-wantn"></span></button></div><div class="zb-filter"></div><div class="zb-list"></div>
    <div class="zb-pick">
      <div class="zb-llbox">
        <div class="zb-llhead"><b>Lootlog</b> <span class="zb-llst"></span></div>
      </div>
      <div class="zb-picktools"><button type="button" data-a="all">Zaznacz wszystkie</button><button type="button" data-a="none">Odznacz wszystkie</button></div>
      <div class="zb-picklist"></div>
    </div>`;
  const list = box.querySelector('.zb-list');
  const count = box.querySelector('.zb-count');
  document.body.appendChild(box);

  // wybór świata – przyciski tworzone z tych światów, które faktycznie są w timerach
  let wfilter = GM_getValue('filter', 'all');
  const fbar = box.querySelector('.zb-filter');
  let fbarSig = '';
  function buildFilter(worldList) {
    const sig = worldList.join(',');
    if (sig === fbarSig) return;
    fbarSig = sig;
    fbar.textContent = '';
    // przy jednym świecie filtr nie ma sensu – chowamy pasek
    fbar.style.display = worldList.length > 1 ? '' : 'none';
    [['all', 'Wszystkie', '#9db6cc'], ...worldList.map((w) => [w, cap(w), colorOf(w)])]
      .forEach(([key, text, color]) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = text;
        b.style.setProperty('--c', color);
        b.classList.toggle('on', key === wfilter);
        b.addEventListener('click', () => {
          wfilter = key;
          GM_setValue('filter', key);
          fbar.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
          render();
        });
        fbar.appendChild(b);
      });
  }

  // zakładki
  let view = GM_getValue('view', 'timers');
  const tabs = box.querySelector('.zb-tabs');
  const wantN = box.querySelector('.zb-wantn');
  const setView = (v) => {
    view = v;
    GM_setValue('view', v);
    box.classList.toggle('zb-view-pick', v === 'pick');
    tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
    if (v === 'pick') buildPick();
  };
  tabs.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setView(b.dataset.v); });

  // Lootlog: klucz
  llStatusEl = box.querySelector('.zb-llst');
  { const st = GM_getValue('llStatus', null); if (st) { llStatusEl.textContent = st.msg; llStatusEl.style.color = st.ok ? '#8fd19e' : '#ef8f8f'; } }

  // „Chcę bić” – lista wszystkich E2
  const pickList = box.querySelector('.zb-picklist');
  const updWantN = () => { wantN.textContent = want.size ? `(${want.size})` : ''; };
  const saveWant = () => { GM_setValue('want', [...want]); updWantN(); render(); };
  let pickBuilt = false;
  function buildPick() {
    if (!pickBuilt) {
      pickBuilt = true;
      E2_LIST.forEach(([name, lvl]) => {
        const key = canon(name);
        const it = document.createElement('label');
        it.className = 'zb-pi';
        it.dataset.k = key;
        it.innerHTML = '<input type="checkbox"><img alt="" draggable="false" loading="lazy"><span class="zb-pn"></span><span class="zb-pl"></span>';
        it.querySelector('.zb-pn').textContent = name;
        it.querySelector('.zb-pl').textContent = lvl + ' lvl';
        const u = iconUrl(name);
        const im = it.querySelector('img');
        im.onerror = () => { im.style.visibility = 'hidden'; };
        if (u) im.src = u; else im.style.visibility = 'hidden';
        it.querySelector('input').addEventListener('change', (e) => {
          if (e.target.checked) want.add(key); else want.delete(key);
          it.classList.toggle('on', e.target.checked);
          saveWant();
        });
        pickList.appendChild(it);
      });
    }
    pickList.querySelectorAll('.zb-pi').forEach((it) => {
      const on = want.has(it.dataset.k);
      it.querySelector('input').checked = on;
      it.classList.toggle('on', on);
    });
  }
  box.querySelector('.zb-picktools').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-a]');
    if (!b) return;
    pickList.querySelectorAll('.zb-pi').forEach((it) => { if (b.dataset.a === 'all') want.add(it.dataset.k); else want.delete(it.dataset.k); });
    saveWant();
    buildPick();
  });
  if (typeof GM_addValueChangeListener === 'function') {
    GM_addValueChangeListener('want', (k, o, n, remote) => { if (remote) { want = new Set(n || []); updWantN(); if (pickBuilt) buildPick(); } });
  }
  updWantN();

  // pozycja + rozmiar – zapisywane wspólnie dla wszystkich serwerów i postaci (pamięć Tampermonkey).
  // Zapis TYLKO po Twojej akcji (przeciągnięcie, zmiana rozmiaru, zwinięcie). Przy przelogowaniu gra
  // na chwilę zmienia układ strony – wtedy okienko tylko się dopasowuje, ale niczego nie nadpisuje.
  const DEF_POS = { x: 20, y: 200, collapsed: false };
  const readPos = () => Object.assign({}, DEF_POS, GM_getValue(POS_KEY, {}) || {});
  let pos = readPos();
  const savePos = (fields) => {
    const cur = readPos();                 // najświeższy zapis (np. z drugiej karty)
    Object.assign(cur, fields);
    pos = cur;
    GM_setValue(POS_KEY, cur);
  };
  const applyPos = () => {
    // przycinanie tylko do wyświetlania – zapisane współrzędne zostają nietknięte
    const x = Math.max(0, Math.min(Math.max(0, innerWidth - 60), pos.x));
    const y = Math.max(0, Math.min(Math.max(0, innerHeight - 30), pos.y));
    box.style.left = x + 'px';
    box.style.top = y + 'px';
    box.classList.toggle('zb-collapsed', !!pos.collapsed);
    box.classList.toggle('zb-compact', !!pos.compact);
    // osobny zapamiętany rozmiar dla widoku zwykłego i kompaktowego
    const w = pos.compact ? pos.cw : pos.w, h = pos.compact ? pos.ch : pos.h;
    box.style.width = (w || (pos.compact ? 270 : CONFIG.width)) + 'px';
    box.style.height = h ? h + 'px' : (pos.compact ? 'min(260px, 50vh)' : 'min(420px, 60vh)');
  };
  applyPos();
  addEventListener('resize', applyPos);
  // zmiana w innej karcie (np. drugi świat) – przesuwamy też tutaj
  if (typeof GM_addValueChangeListener === 'function') {
    GM_addValueChangeListener(POS_KEY, (k, o, n, remote) => { if (remote) { pos = readPos(); applyPos(); } });
  }
  // rozmiar: zapisujemy tylko gdy to Ty ciągniesz za róg okienka
  let userResize = false, sizeT;
  // tylko gdy łapiesz za prawy dolny róg (uchwyt zmiany rozmiaru) – zwykłe klikanie niczego nie zapisuje
  box.addEventListener('mousedown', (e) => {
    const r = box.getBoundingClientRect();
    userResize = !pos.collapsed && e.clientX >= r.right - 18 && e.clientY >= r.bottom - 18;
  });
  addEventListener('mouseup', () => {
    if (!userResize) return;
    setTimeout(() => {
      userResize = false;
      if (pos.collapsed) return;
      const w = Math.round(box.offsetWidth), h = Math.round(box.offsetHeight);
      if (!w || !h) return;
      if (pos.compact) { if (w !== pos.cw || h !== pos.ch) savePos({ cw: w, ch: h }); }
      else if (w !== pos.w || h !== pos.h) savePos({ w, h });
    }, 50);
  }, true);
  const head = box.querySelector('.zb-head');
  head.addEventListener('mousedown', (e) => {
    if (e.target.closest('.zb-btns')) return;
    const r = box.getBoundingClientRect();
    const sx = e.clientX - r.left, sy = e.clientY - r.top;
    let moved = null;
    const mv = (ev) => { moved = { x: ev.clientX - sx, y: ev.clientY - sy }; pos.x = moved.x; pos.y = moved.y; applyPos(); };
    const up = () => {
      removeEventListener('mousemove', mv); removeEventListener('mouseup', up);
      if (moved) savePos({ x: Math.max(0, moved.x), y: Math.max(0, moved.y) });
    };
    addEventListener('mousemove', mv);
    addEventListener('mouseup', up);
    e.preventDefault();
  });
  box.querySelector('.zb-min').addEventListener('click', () => { savePos({ collapsed: !pos.collapsed }); applyPos(); });
  box.querySelector('.zb-heart').addEventListener('click', () => { savePos({ compact: !pos.compact }); applyPos(); });
  // okienko nie przepuszcza kliknięć do gry
  ['mousedown', 'click', 'contextmenu', 'wheel'].forEach((ev) => box.addEventListener(ev, (e) => e.stopPropagation()));
  // bez menu pod prawym przyciskiem (Zbadaj element itp.) na okienku
  box.addEventListener('contextmenu', (e) => e.preventDefault());
  box.addEventListener('dragstart', (e) => e.preventDefault());

  // Warstwy gry: mapa (.game-layer, z 0) < interfejs (.interface-layer, z 10) < dymki (.tip-layer, z 112).
  // Okienko staje tuż pod warstwą dymków: nad mapą i interfejsem, ale opisy przedmiotów/mobów są nad nim.
  function adjustZ() {
    const tl = document.querySelector('.tip-layer');
    const z = tl ? parseInt(getComputedStyle(tl).zIndex, 10) : NaN;
    const want = String(z > 11 ? z - 1 : 111);
    if (box.style.zIndex !== want) box.style.zIndex = want;
  }
  adjustZ();
  setInterval(adjustZ, 3000);

  const fmt = (s) => {
    const neg = s < 0;
    s = Math.abs(Math.round(s));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    const mm = String(m).padStart(h ? 2 : 1, '0'), ss = String(sec).padStart(2, '0');
    return (neg ? '-' : '') + (h ? h + ':' : '') + mm + ':' + ss;
  };
  // kolory światów: z ustawień, a pozostałe po kolei z palety (zapamiętane, żeby się nie zmieniały)
  let worldColors = GM_getValue('worldColors', {}) || {};
  const colorOf = (w) => {
    w = String(w || '').toLowerCase();
    if (CONFIG.worlds[w] && CONFIG.worlds[w].color) return CONFIG.worlds[w].color;
    if (!w) return '#b9b9b9';
    if (!worldColors[w]) {
      const used = new Set([...Object.values(worldColors), ...Object.values(CONFIG.worlds).map((c) => c.color)]);
      worldColors[w] = CONFIG.palette.find((c) => !used.has(c)) || CONFIG.palette[Object.keys(worldColors).length % CONFIG.palette.length];
      GM_setValue('worldColors', worldColors);
    }
    return worldColors[w];
  };
  // literka świata; gdy dwa światy zaczynają się tak samo – dwie literki (np. Ne / Nu)
  let tagMap = {};
  const updateTags = (worldList) => {
    tagMap = {};
    for (const w of worldList) {
      if (CONFIG.worlds[w] && CONFIG.worlds[w].label) { tagMap[w] = CONFIG.worlds[w].label; continue; }
      const clash = worldList.some((o) => o !== w && o.charAt(0) === w.charAt(0));
      tagMap[w] = clash ? w.charAt(0).toUpperCase() + w.charAt(1) : w.charAt(0).toUpperCase();
    }
  };
  const tagOf = (w) => tagMap[w] || (w || '?').charAt(0).toUpperCase();
  const hereWorld = location.hostname.split('.')[0].toLowerCase();
  const cap = (w) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : '?');

  // własny dymek (zamiast białego dymka przeglądarki)
  const tipEl = document.createElement('div');
  tipEl.id = 'zbe2-tip';
  document.body.appendChild(tipEl);
  addEventListener('mousemove', (e) => {
    const host = e.target && e.target.closest ? e.target.closest('#zbe2 [data-tip], #zbe2-pop [data-tip]') : null;
    if (!host || !host.dataset.tip) { if (tipEl.style.display !== 'none') tipEl.style.display = 'none'; return; }
    if (tipEl.textContent !== host.dataset.tip) tipEl.textContent = host.dataset.tip;
    tipEl.style.display = 'block';
    const w = tipEl.offsetWidth, h = tipEl.offsetHeight;
    let x = e.clientX + 14, y = e.clientY + 16;
    if (x + w > innerWidth - 4) x = e.clientX - w - 10;
    if (y + h > innerHeight - 4) y = e.clientY - h - 10;
    tipEl.style.left = Math.max(4, x) + 'px';
    tipEl.style.top = Math.max(4, y) + 'px';
  }, true);
  addEventListener('mousedown', () => { tipEl.style.display = 'none'; }, true);

  let flashEl = null;
  function flash(msg) {
    if (!flashEl) { flashEl = document.createElement('div'); flashEl.id = 'zbe2-flash'; document.body.appendChild(flashEl); }
    flashEl.textContent = msg;
    flashEl.style.opacity = '1';
    clearTimeout(flash.t);
    flash.t = setTimeout(() => { flashEl.style.opacity = '0'; }, 1800);
  }

  const rowsByKey = new Map();
  function render() {
    const now = Date.now() / 1000;
    const me = currentId();
    // timery z Lootloga – tylko E2 zaznaczone w „Chcę bić” i tylko gdy Minutnik nie ma już tej E2 na tym świecie
    const have = new Set(Object.values(timers).map((t) => t.world + '|' + canon(t.name)));
    const llMap = {};
    for (const x of llTimers) {
      const c = canon(x.name);
      if (!want.has(c) || have.has(x.world + '|' + c)) continue;
      const k = 'll:' + x.world + ':' + c;
      if (!llMap[k] || x.upd > llMap[k].upd) llMap[k] = x;   // ta sama E2 w kilku organizacjach – najświeższa
    }
    const llT = Object.entries(llMap).map(([k, x]) => ({
      k, ll: true, name: x.name, world: x.world, map: 'Lootlog' + (x.org ? ' · ' + x.org : ''),
      minResp: x.min, presp: x.max, who: x.who, whoLvl: x.whoLvl, whoProf: x.whoProf, npcLvl: x.lvl,
    }));
    const allT = Object.values(timers).concat(llT);
    const worldList = [...new Set(allT.map((t) => t.world).concat(hereWorld).filter((w) => w && !/^(www|localhost)$/.test(w)))].sort();
    if (wfilter !== 'all' && !worldList.includes(wfilter)) wfilter = 'all';
    updateTags(worldList);
    buildFilter(worldList);
    const items = allT
      .filter((t) => wfilter === 'all' || t.world === wfilter)
      .map((t) => (t.killed ? { t, st: 'killed', left: now - t.killed, end: Infinity } : { t, ...stateOf(t, now) }))
      .filter((x) => x.st === 'killed' ? x.left < 3 * 3600 : x.end > -CONFIG.after)
      .sort((a, b) => (a.end - b.end) || (b.t.killed - a.t.killed));

    count.textContent = items.length ? `(${items.length})` : '';
    if (!items.length) {
      rowsByKey.clear();
      list.innerHTML = '<div class="zb-empty">Brak timerów E2.<br>Otwórz raz Minutnik albo zaznacz E2 w „Chcę bić” (timery z Lootloga).</div>';
      return;
    }
    if (list.querySelector('.zb-empty')) list.textContent = '';

    const keep = new Set();
    items.forEach(({ t, left, st }, i) => {
      keep.add(t.k);
      let r = rowsByKey.get(t.k);
      if (!r) {
        r = document.createElement('div');
        r.className = 'zb-row';
        r.innerHTML = `<span class="zb-tag"></span><img class="zb-img zb-none" alt="" draggable="false"><span class="zb-lvl"></span><div class="zb-main"><div class="zb-name"></div><div class="zb-who"></div></div><div class="zb-chars"></div><span class="zb-time"></span>`;
        r.addEventListener('click', () => {
          const x = r._t || t;
          if (x.ll) { if (pop && pop.dataset.k === x.k) closePop(); else { charPicker(x, r); if (pop) pop.dataset.k = x.k; } return; }
          relog(timers[x.k] || x);
        });
        rowsByKey.set(t.k, r);
      }
      r._t = t;
      r.classList.toggle('zb-llrowt', !!t.ll);
      r.style.setProperty('--c', colorOf(t.world));
      r.querySelector('.zb-tag').textContent = tagOf(t.world);
      const url = CONFIG.showImg ? iconUrl(t.name) : '';
      const cv = r.querySelector('.zb-img');
      cv.classList.toggle('zb-none', !url);
      if (url) drawIcon(cv, url);
      const nameEl = r.querySelector('.zb-name');
      nameEl.textContent = t.name;
      nameEl.style.display = (!url || CONFIG.showName) ? '' : 'none';
      const h = t.hero || {};
      if (t.ll) {
        r.querySelector('.zb-who').textContent = 'Lootlog' + (t.who ? ` · ${t.who}${t.whoLvl ? ` (${t.whoLvl}${t.whoProf})` : ''}` : '');
        r.querySelector('.zb-lvl').textContent = '';
        inlineChars(r.querySelector('.zb-chars'), t, me);
        r.dataset.tip = `${t.name}\n${cap(t.world)} · ${t.map}${t.who ? `\nUstawił: ${t.who}` : ''}\nKlik w postać: przeloguj`;
      } else {
        r.querySelector('.zb-who').textContent = h.name ? `${h.name} (${h.lvl || '?'}${h.prof || ''})` : '';
        r.querySelector('.zb-lvl').textContent = h.lvl ? `${h.lvl}${h.prof || ''}` : '';
        const cb = r.querySelector('.zb-chars');
        if (cb.dataset.sig) { cb.textContent = ''; cb.dataset.sig = ''; }
        r.dataset.tip = `${t.name}\n${cap(t.world)} · ${t.map}${h.name ? `\nKlik: przeloguj na ${h.name}` : ''}`;
      }
      r.querySelector('.zb-time').textContent = st === 'killed' ? 'zbita' : (t.est ? '~' : '') + fmt(left);
      if (t.est) r.dataset.tip += '\n~ = czas policzony po zbiciu (Minutnik go potwierdzi)';
      r.classList.toggle('zb-over', st === 'over');
      r.classList.toggle('zb-resp', st === 'resp');
      r.classList.toggle('zb-killed', st === 'killed');
      r.classList.toggle('zb-me', h.id === me);
      if (list.children[i] !== r) list.insertBefore(r, list.children[i] || null);
    });
    for (const [k, r] of rowsByKey) if (!keep.has(k)) { r.remove(); rowsByKey.delete(k); }
  }

  // wspólna pamięć: zmiany z drugiej karty (inny świat) też się pokażą
  setInterval(() => {
    try { readMinutnik(); } catch (e) { console.warn('[zbijacz]', e); }
    try { collectIcons(); } catch (e) {}
    // (wykrywanie po zniknięciu z mapy wyłączone – serwer sam mówi, kto zginął)
    try { hookServer(); } catch (e) {}
    // zbite, dla których czas respa poznaliśmy w międzyczasie
    let ch = false;
    for (const t of Object.values(timers)) if (t.killed && applyEstimate(t)) ch = true;
    if (ch) GM_setValue(KEY, timers);
    if (!document.querySelector('.elite-timer')) timers = GM_getValue(KEY, timers) || timers;
  }, 1000);
  setView(view);
  setInterval(() => tickLootlog(false), 5000);
  setTimeout(() => loadChars(false), 3000);
  setInterval(() => loadChars(false), 60e3);
  setTimeout(() => tickLootlog(false), 1500);
  setInterval(render, 250);
  render();
})();
