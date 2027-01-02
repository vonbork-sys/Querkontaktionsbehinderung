/* ==========================================================================
   Querkontraktions-Simulator (Kopfzugversuch) – UI Controller & Plotly Plots
   Circular DIN EN 15870 / ISO 6922 butt-joint specimens
   ========================================================================== */

(function () {
  'use strict';

  var M = window.ButtJointMath;
  var S2D = window.Specimen2D;

  /* ------------------------------------------------------------------------
     1. Application State
     ------------------------------------------------------------------------ */

  var state = {
    d: 20.0,
    h: 1.0,
    E: 2.0,
    nu: 0.490,
    maxStrainPct: 10.0,
    substrate: 'rigid',
    yMode: 'stress', // 'stress' | 'force'
    showCavitation: true,
    showNeoHooke: false,
    showOedometric: false,
    showGL: false,
    showDeform: true,
    activeTab: 'fig1',
    fig2View: 'thickness', // 'thickness' | 'poisson'
    stressCurves: { sz: true, sh: true, svm: true, tau: true },
    pinnedFig1: [],
    bcMode: 'single', // 'single' | 'dual'
    bcLastResult: null,
    measuredData: null // { name, rawX[], sigma[], strainPct[], unitMode: 'pct'|'frac', fittedEapp }
  };

  var latestModel = null;

  /* ------------------------------------------------------------------------
     2. Formatting Helpers (German decimal comma for display & Excel CSV)
     ------------------------------------------------------------------------ */

  function fmtDE(val, dec) {
    if (!isFinite(val)) return '–';
    var d = dec !== undefined ? dec : 2;
    return val.toFixed(d).replace('.', ',');
  }

  function fmtStrainPct(val) {
    if (!isFinite(val)) return '–';
    return Math.abs(val - Math.round(val)) < 1e-6 ? fmtDE(val, 0) : fmtDE(val, 1);
  }

  function fmtModulus(val) {
    if (!isFinite(val)) return '–';
    if (val >= 1000) return fmtDE(val, 0) + ' MPa';
    if (val >= 100) return fmtDE(val, 1) + ' MPa';
    return fmtDE(val, 2) + ' MPa';
  }

  function fmtStress(val) {
    if (!isFinite(val)) return '–';
    if (Math.abs(val) >= 100) return fmtDE(val, 1) + ' MPa';
    if (Math.abs(val) >= 10) return fmtDE(val, 2) + ' MPa';
    return fmtDE(val, 3) + ' MPa';
  }

  function fmtNuInput(nu) {
    if (!isFinite(nu)) return '0.490';
    var has4th = Math.abs(nu * 1000 - Math.round(nu * 1000)) > 1e-5;
    return has4th ? nu.toFixed(4) : nu.toFixed(3);
  }

  function fmtEInput(E) {
    if (!isFinite(E)) return '2.00';
    if (E >= 100) return E.toFixed(0);
    if (E >= 10) return E.toFixed(1);
    return E.toFixed(2);
  }

  function escapeLabel(s) {
    return String(s || '').replace(/[&<>"]/g, function (ch) {
      return ch === '&' ? '&amp;' : (ch === '<' ? '&lt;' : (ch === '>' ? '&gt;' : '&quot;'));
    });
  }

  function syncPresetDropdown() {
    var sel = document.getElementById('preset-select');
    if (!sel) return;
    var keys = Object.keys(M.PRESETS);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var p = M.PRESETS[k];
      if (Math.abs(state.d - p.d) < 0.05 &&
          Math.abs(state.h - p.h) < 0.005 &&
          Math.abs(state.E - p.E) < Math.max(0.01, p.E * 1e-3) &&
          Math.abs(state.nu - p.nu) < 0.0005 &&
          Math.abs(state.maxStrainPct - p.maxStrainPct) < 0.05 &&
          state.substrate === (p.substrate || 'rigid')) {
        sel.value = k;
        return;
      }
    }
    sel.value = 'custom';
  }

  function showToast(msg) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(function () {
      el.classList.remove('show');
    }, 2600);
  }

  /* ------------------------------------------------------------------------
     3. Nonlinear Poisson Slider Mapping
        Maps slider s in [0, 100] smoothly to nu in [0.25, 0.499] with high
        resolution in the elastomer-critical region 0.45..0.499.
     ------------------------------------------------------------------------ */

  function sliderToNu(s) {
    var u = Math.max(0, Math.min(1, 1.0 - s / 100.0));
    var gap = 0.001 * Math.pow(250.0, Math.pow(u, 1.55));
    var nu = 0.5 - gap;
    return Math.round(Math.max(0.25, Math.min(0.499, nu)) * 1000) / 1000;
  }

  function nuToSlider(nu) {
    var clamped = Math.max(0.25, Math.min(0.499, nu));
    var gap = Math.max(0.001, 0.5 - clamped);
    var ratio = Math.log(gap / 0.001) / Math.log(250.0);
    var u = Math.pow(Math.max(0, Math.min(1, ratio)), 1.0 / 1.55);
    return (1.0 - u) * 100.0;
  }

  /* ------------------------------------------------------------------------
     4. Theme Handling (Light / Dark synced with localStorage 'qkb-theme')
     ------------------------------------------------------------------------ */

  function isDarkTheme() {
    return document.documentElement.dataset.theme === 'dark';
  }

  function applyThemeUI() {
    var dark = isDarkTheme();
    var btn = document.getElementById('btn-theme-toggle');
    var icon = document.getElementById('theme-icon');
    var label = document.getElementById('theme-label');
    if (btn) btn.setAttribute('aria-pressed', dark ? 'true' : 'false');
    if (icon) icon.innerHTML = dark ? '&#9728;' : '&#9790;';
    if (label) label.textContent = dark ? 'Hell' : 'Dunkel';
  }

  function toggleTheme() {
    var nextDark = !isDarkTheme();
    if (nextDark) {
      document.documentElement.dataset.theme = 'dark';
    } else {
      delete document.documentElement.dataset.theme;
    }
    try {
      localStorage.setItem('qkb-theme', nextDark ? 'dark' : 'light');
    } catch (_) {}
    applyThemeUI();
    recomputeAndRender();
  }

  function getPlotTheme() {
    var dark = isDarkTheme();
    return dark ? {
      paper: '#1e293b',
      plot: '#162032',
      text: '#e2e8f0',
      muted: '#94a3b8',
      grid: '#283548',
      zero: '#475569',
      blue: '#60a5fa',
      blueFill: 'rgba(96, 165, 250, 0.14)',
      teal: '#2dd4bf',
      amber: '#fbbf24',
      red: '#f87171',
      purple: '#c084fc',
      orange: '#fb923c',
      slate: '#94a3b8',
      pins: ['#f472b6', '#a78bfa', '#fb923c', '#34d399', '#facc15']
    } : {
      paper: '#ffffff',
      plot: '#fbfcfe',
      text: '#182230',
      muted: '#556275',
      grid: '#e6ecf5',
      zero: '#cbd5e1',
      blue: '#1d4ed8',
      blueFill: 'rgba(29, 78, 216, 0.09)',
      teal: '#0f766e',
      amber: '#d97706',
      red: '#dc2626',
      purple: '#7c3aed',
      orange: '#ea580c',
      slate: '#64748b',
      pins: ['#db2777', '#7c3aed', '#ea580c', '#059669', '#ca8a04']
    };
  }

  /* ------------------------------------------------------------------------
     5. URL State Sharing (?d=...&h=...&E=...&nu=...&eps=...&sub=...)
     ------------------------------------------------------------------------ */

  function loadStateFromURL() {
    var qs = window.location.search;
    if (!qs || qs.length < 2) return false;
    var params;
    try {
      params = new URLSearchParams(qs);
    } catch (_) {
      return false;
    }
    var loaded = false;
    function readNum(key, min, max, setter) {
      if (!params.has(key)) return;
      var v = parseFloat(params.get(key));
      if (isFinite(v)) {
        setter(Math.max(min, Math.min(max, v)));
        loaded = true;
      }
    }
    readNum('d', 2, 120, function (v) { state.d = v; });
    readNum('h', 0.05, 30, function (v) { state.h = v; });
    readNum('E', 0.1, 5000, function (v) { state.E = v; });
    readNum('nu', 0.0, 0.499, function (v) { state.nu = v; });
    readNum('eps', 0.5, 25, function (v) { state.maxStrainPct = v; });

    if (params.has('sub') && M.SUBSTRATES[params.get('sub')]) {
      state.substrate = params.get('sub');
      loaded = true;
    }
    if (params.get('y') === 'force') state.yMode = 'force';
    if (params.get('nh') === '1') state.showNeoHooke = true;
    if (params.get('oed') === '1') state.showOedometric = true;
    if (params.get('gl') === '1') state.showGL = true;
    if (params.get('cav') === '0') state.showCavitation = false;
    return loaded;
  }

  function buildShareURL() {
    var base = window.location.href.split('?')[0].split('#')[0];
    var parts = [
      'd=' + state.d.toFixed(1),
      'h=' + state.h.toFixed(2),
      'E=' + (state.E >= 100 ? state.E.toFixed(0) : state.E.toFixed(2)),
      'nu=' + state.nu.toFixed(3),
      'eps=' + state.maxStrainPct
    ];
    if (state.substrate !== 'rigid') parts.push('sub=' + state.substrate);
    if (state.yMode === 'force') parts.push('y=force');
    if (state.showNeoHooke) parts.push('nh=1');
    if (state.showOedometric) parts.push('oed=1');
    if (state.showGL) parts.push('gl=1');
    if (!state.showCavitation) parts.push('cav=0');
    return base + '?' + parts.join('&');
  }

  function copyShareLink() {
    var url = buildShareURL();
    try {
      if (window.history && window.history.replaceState && window.location.protocol !== 'file:') {
        window.history.replaceState(null, '', '?' + url.split('?')[1]);
      }
    } catch (_) {}

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () {
        showToast('Parameter-Link in die Zwischenablage kopiert');
      }).catch(function () {
        fallbackCopy(url);
      });
    } else {
      fallbackCopy(url);
    }
  }

  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      showToast('Parameter-Link in die Zwischenablage kopiert');
    } catch (_) {
      window.prompt('Link manuell kopieren:', text);
    }
    document.body.removeChild(ta);
  }

  /* ------------------------------------------------------------------------
     6. Input Synchronization & Validation
     ------------------------------------------------------------------------ */

  function setValIfNotFocused(id, val) {
    var el = document.getElementById(id);
    if (!el) return;
    if (document.activeElement !== el) {
      el.value = val;
    }
  }

  function syncControlsFromState(forceAll) {
    function setNum(id, val) {
      var el = document.getElementById(id);
      if (!el) return;
      if (forceAll) {
        el.value = val;
      } else {
        setValIfNotFocused(id, val);
      }
    }

    // Circular Area <-> Diameter fields
    var areaC = Math.PI * (state.d / 2) * (state.d / 2);
    setNum('inp-d', state.d.toFixed(1));
    document.getElementById('rng-d').value = Math.max(5, Math.min(50, state.d));
    setNum('inp-area-circle', areaC.toFixed(1));
    document.getElementById('rng-area-circle').value = Math.max(20, Math.min(2000, areaC));

    // Thickness h
    setNum('inp-h', state.h.toFixed(2));
    document.getElementById('rng-log-h').value = Math.max(-1.0, Math.min(1.0, Math.log10(state.h)));
    document.querySelectorAll('.h-chip').forEach(function (btn) {
      var v = parseFloat(btn.dataset.h);
      btn.classList.toggle('active', Math.abs(v - state.h) < 0.01);
    });

    // Modulus E (preserve 2 decimals below 10 MPa so 0.25 MPa etc. are never rounded away)
    setNum('inp-e', fmtEInput(state.E));
    document.getElementById('rng-log-e').value = Math.max(-0.5, Math.min(3.2, Math.log10(state.E)));

    // Poisson's ratio nu
    setNum('inp-nu', fmtNuInput(state.nu));
    document.getElementById('rng-nu-warp').value = nuToSlider(state.nu);
    document.querySelectorAll('.nu-chip').forEach(function (btn) {
      var v = parseFloat(btn.dataset.nu);
      btn.classList.toggle('active', Math.abs(v - state.nu) < 0.0006);
    });

    // Advanced controls
    setNum('inp-max-strain', state.maxStrainPct);
    document.getElementById('rng-max-strain').value = Math.max(1, Math.min(25, state.maxStrainPct));
    document.getElementById('sel-substrate').value = state.substrate;
    document.getElementById('sel-y-mode').value = state.yMode;
    document.getElementById('chk-show-cavitation').checked = state.showCavitation;
    document.getElementById('chk-show-neohooke').checked = state.showNeoHooke;
    document.getElementById('chk-show-oedometric').checked = state.showOedometric;
    document.getElementById('chk-show-gl').checked = state.showGL;
    document.getElementById('chk-show-deform').checked = state.showDeform;

    syncPresetDropdown();
  }

  function updateValidationBanner(model) {
    var banner = document.getElementById('validation-banner');
    if (!banner) return;
    var warnings = [];
    var sub = model.substrate;
    var isRigid = !isFinite(sub.E) || sub.E > 1e12;

    if (!isRigid && model.stressProfile.isRadialCompression) {
      warnings.push('Fügeteil (' + sub.shortName + ') schnürt stärker ein als der Klebstoff (ν_s/E_s > ν/E): Radiale Druckspannung im Kern, E_app < E und Spannungsmaximum am Rand.');
    } else if (!isRigid && model.elastic.M > 0.25 * sub.E) {
      warnings.push('Hohes Verhältnis M/E_s auf ' + sub.shortName + ': Zusätzliche axiale Fügeteil-Eindrückung kann E_app gegenüber Gl. (4.1) um weitere ~5–10 % reduzieren.');
    }
    if (state.nu >= 0.498) {
      warnings.push('Sehr hohe Poissonzahl (ν ≥ 0,498): Extrem hoher hydrostatischer Zug – reale Elastomere neigen bereits bei sehr kleinen Dehnungen zu Kavitation.');
    }
    if (model.apparent.substrateReductionPct >= 5.0) {
      warnings.push('Elastisches Fügeteil (' + sub.shortName + '): Querkontraktion des Substrats reduziert E_app um ' + fmtDE(model.apparent.substrateReductionPct, 1) + ' % gegenüber ideal starren Stempeln.');
    }
    if (model.geometry.S < 0.5) {
      warnings.push('Niedriger Formfaktor (S < 0,5): Sehr dicke Klebschicht – kaum Querkontraktionsbehinderung (E_app ≈ E).');
    }
    if (state.maxStrainPct > 10 && !state.showNeoHooke) {
      warnings.push('Dehnung > 10 %: Hinweis – reale PU-/Hybridpolymere verhalten sich oberhalb ~5–10 % nichtlinear (Tipp: unter „Erweitert“ Neo-Hooke-Kurve zuschalten).');
    }

    if (warnings.length > 0) {
      banner.className = 'banner banner-warn';
      banner.textContent = warnings[0];
    } else {
      banner.className = 'banner banner-hidden';
      banner.textContent = '';
    }
  }

  /* ------------------------------------------------------------------------
     7. Update Readouts, Back-Calculation & KPI Strip
     ------------------------------------------------------------------------ */

  function updateReadouts(model) {
    var geom = model.geometry;
    var ec = model.elastic;
    var app = model.apparent;
    var sp = model.stressProfile;
    var sub = model.substrate;
    var isRigid = !isFinite(sub.E) || sub.E > 1e12;

    // Sidebar readouts (preserving IDs cleanly)
    document.getElementById('ro-s').textContent = fmtDE(geom.S, 2);
    document.getElementById('ro-aspect').textContent = fmtDE(geom.aspectWidthToH, 1);

    document.getElementById('ro-g').textContent = fmtModulus(ec.G);
    document.getElementById('ro-k').textContent = fmtModulus(ec.K);
    document.getElementById('ro-m').textContent = fmtModulus(isRigid ? ec.M : app.M_eff);

    // Substrate hint in Advanced
    var subHint = document.getElementById('substrate-hint');
    if (subHint) {
      if (isRigid) {
        subHint.textContent = 'Ideal starr (u_r = 0 an Grenzfläche) – Referenz für Stahl/Alu bei weichen Klebstoffen.';
      } else {
        subHint.textContent = sub.shortName + ' (ν_s = ' + fmtDE(sub.nu, 2) + '): E_app-Reduktion durch Fügeteil-Querkontraktion = −' + fmtDE(app.substrateReductionPct, 1) + ' %.';
      }
    }

    // Tab 1 callout & 2D specimen pill
    document.getElementById('badge-stiffening').textContent = fmtDE(app.stiffeningFactor, 2) + ' ×';
    document.getElementById('specimen-ratio-pill').textContent = 'd : h = ' + fmtDE(geom.aspectWidthToH, 1) + ' : 1';

    var capText = ec.nu <= 1e-6
      ? 'Keine Querkontraktion (ν = 0): Die Klebschicht dehnt sich axial ohne Einschnürung und ohne Behinderung (E_app = E).'
      : (sp.isRadialCompression
        ? 'Fügeteil schnürt stärker ein als der Klebstoff (ν_s/E_s > ν/E): Im Kern entsteht radiale Druckspannung (E_app < E).'
        : (geom.S >= 3
          ? 'Stark behinderte dünne Klebschicht (S = ' + fmtDE(geom.S, 2) + '): Im Kern baut sich ein 3-achsiger hydrostatischer Zugspannungszustand auf.'
          : (geom.S >= 1
            ? 'Mäßige Querkontraktionsbehinderung (S = ' + fmtDE(geom.S, 2) + '): Übergangsbereich zwischen freier Einschnürung und Kern-Behinderung.'
            : 'Dicke Fuge (S = ' + fmtDE(geom.S, 2) + '): Die Querkontraktion kann fast ungehindert stattfinden (E_app ≈ E).')));
    document.getElementById('specimen-caption').textContent = capText;

    // Tab 3 info strip (show true peak location if adherend contracts more than adhesive)
    var szLbl = document.getElementById('info-sz-label');
    var shLbl = document.getElementById('info-sh-label');
    if (szLbl) szLbl.textContent = sp.isRadialCompression ? 'Max. Zug (Rand):' : 'Max. Zug im Kern:';
    if (shLbl) shLbl.innerHTML = sp.isRadialCompression ? 'Max. Hydrostat. &sigma;<sub>h,max</sub> (Rand):' : 'Hydrostat. Zug &sigma;<sub>h,max</sub>:';
    document.getElementById('info-sz-max').textContent = fmtStress(sp.maxSigmaZ);
    document.getElementById('info-sh-max').textContent = fmtStress(sp.maxSigmaH);
    document.getElementById('info-eta-max').textContent = fmtDE(sp.maxTriaxiality, 2);

    var cavTag = document.getElementById('info-cav-tag');
    if (ec.nu < 0.45) {
      cavTag.className = 'cav-tag cav-neutral';
      cavTag.textContent = 'Bei ν < 0,45 i. d. R. kein elastomeres Kavitationsversagen (Schub/Sprödbruch dominiert)';
    } else if (sp.maxSigmaH > sp.cavitationEstimate) {
      cavTag.className = 'cav-tag cav-high';
      cavTag.textContent = 'Kavitationsrisiko erhöht (σ_h > 5/2·G = ' + fmtStress(sp.cavitationEstimate) + ' ab ε_kav ≈ ' + fmtDE(sp.epsCavPct, 1) + ' %)';
    } else {
      cavTag.className = 'cav-tag cav-low';
      cavTag.textContent = 'Unterhalb Kavitationsschwelle (5/2·G = ' + fmtStress(sp.cavitationEstimate) + (sp.epsCavPct !== null ? ', ε_kav ≈ ' + fmtDE(sp.epsCavPct, 1) + ' %' : '') + ')';
    }

    // Bottom KPI Strip
    document.getElementById('kpi-eapp').textContent = fmtModulus(app.E_app);
    document.getElementById('kpi-eapp-sub').textContent = (!isRigid && app.substrateReductionPct >= 0.5)
      ? ('Starr: ' + fmtModulus(app.E_app_rigid) + ' (−' + fmtDE(app.substrateReductionPct, 1) + ' %)')
      : ('Unbehindert: E = ' + fmtModulus(ec.E));

    document.getElementById('kpi-ratio').textContent = fmtDE(app.stiffeningFactor, 2) + ' ×';
    document.getElementById('kpi-ratio-sub').textContent = 'Max. Oedometer: ' + fmtDE(app.M_eff / ec.E, 2) + ' ×';

    document.getElementById('kpi-shape').textContent = 'S = ' + fmtDE(geom.S, 2);
    document.getElementById('kpi-shape-sub').textContent = 'A = ' + fmtDE(geom.A, 1) + ' mm² | h = ' + fmtDE(geom.h, 2) + ' mm';

    document.getElementById('kpi-m').textContent = fmtModulus(app.M_eff);
    document.getElementById('kpi-m-sub').textContent = 'Auslastung: ' + fmtDE(app.confinementPct, 1) + ' %';

    document.getElementById('kpi-hydro').textContent = fmtStress(sp.maxSigmaH);
    var cavSuffix = (sp.epsCavPct !== null && sp.epsCavPct <= 50)
      ? (' | ε_kav ≈ ' + fmtDE(sp.epsCavPct, 1) + ' %')
      : '';
    var locTag = sp.isRadialCompression ? ' (Rand)' : '';
    document.getElementById('kpi-hydro-sub').textContent = 'bei ' + fmtStrainPct(sp.epsPct) + ' %' + locTag + ' | η = ' + fmtDE(sp.maxTriaxiality, 2) + cavSuffix;

    // Keep Back-Calculation live result updated when geometry/nu/substrate changes
    updateBackCalc();
  }

  function updateBackCalc() {
    var resEl = document.getElementById('bc-result');
    var applyBtn = document.getElementById('btn-bc-apply');
    if (!resEl || !applyBtn) return;

    var res;
    if (state.bcMode === 'single') {
      var eMeas = parseFloat(document.getElementById('inp-bc-eapp').value);
      res = M.backCalcEFromMeasured(eMeas, state.d, state.h, state.nu, state.substrate);
      state.bcLastResult = res;
      if (res.ok) {
        resEl.className = 'backcalc-result';
        resEl.innerHTML = 'Wahrer E-Modul: <strong>' + fmtModulus(res.E) + '</strong><br/>' +
          '<span>Korrekturfaktor E<sub>app</sub>/E = ' + fmtDE(res.stiffeningFactor, 2) + '× (S = ' + fmtDE(res.S, 2) + ', ν = ' + fmtDE(res.nu, 3) + ')</span>';
        applyBtn.disabled = false;
      } else {
        resEl.className = 'backcalc-result backcalc-err';
        resEl.textContent = res.error;
        applyBtn.disabled = true;
      }
    } else {
      var h1 = parseFloat(document.getElementById('inp-bc-h1').value);
      var e1 = parseFloat(document.getElementById('inp-bc-e1').value);
      var h2 = parseFloat(document.getElementById('inp-bc-h2').value);
      var e2 = parseFloat(document.getElementById('inp-bc-e2').value);
      res = M.backCalcENuFromTwoThicknesses(e1, h1, e2, h2, state.d, state.substrate);
      state.bcLastResult = res;
      if (res.ok) {
        resEl.className = 'backcalc-result';
        resEl.innerHTML = 'Wahrer E-Modul: <strong>' + fmtModulus(res.E) + '</strong> · Poissonzahl: <strong>ν = ' + fmtDE(res.nu, 4) + '</strong><br/>' +
          '<span>Verhältnis E<sub>app,1</sub>/E<sub>app,2</sub> = ' + fmtDE(res.ratioMeas, 2) + '× (S₁=' + fmtDE(res.S1, 1) + ', S₂=' + fmtDE(res.S2, 1) + ')</span>';
        applyBtn.disabled = false;
      } else {
        resEl.className = 'backcalc-result backcalc-err';
        resEl.textContent = res.error;
        applyBtn.disabled = true;
      }
    }
  }

  /* ------------------------------------------------------------------------
     8. CSV Measurement Import (2 columns: strain [% or -], stress [MPa])
     ------------------------------------------------------------------------ */

  function parseGermanOrEnglishNumber(token) {
    var s = token.trim().replace(/^["']|["']$/g, '');
    if (!s) return NaN;
    // Handle German thousands + decimal comma (e.g. "1.234,56") vs English ("1,234.56")
    if (s.indexOf(',') !== -1 && s.indexOf('.') !== -1) {
      if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
        s = s.replace(/\./g, '').replace(',', '.');
      } else {
        s = s.replace(/,/g, '');
      }
    } else if (s.indexOf(',') !== -1) {
      s = s.replace(',', '.');
    }
    return Number(s);
  }

  function splitCSVLine(line) {
    if (line.indexOf(';') !== -1) return line.split(';');
    if (line.indexOf('\t') !== -1) return line.split('\t');
    // Check whitespace-separated columns (handles German decimal commas like "0,5 0,112")
    var wsParts = line.split(/\s+/);
    if (wsParts.length >= 2 &&
        isFinite(parseGermanOrEnglishNumber(wsParts[0])) &&
        isFinite(parseGermanOrEnglishNumber(wsParts[1]))) {
      return wsParts;
    }
    if (line.indexOf(',') !== -1) return line.split(',');
    return wsParts;
  }

  function fitInitialSlope(strainPct, sigma) {
    // Choose an initial linear window that avoids post-cavitation/nonlinear tail when possible
    var maxS = 0;
    for (var i = 0; i < strainPct.length; i++) {
      if (strainPct[i] > maxS) maxS = strainPct[i];
    }
    var windows = [Math.min(2.5, Math.max(0.5, maxS * 0.45)), 5.0, Infinity];
    var pts = [];
    for (var w = 0; w < windows.length; w++) {
      pts = [];
      for (var k = 0; k < strainPct.length; k++) {
        if (strainPct[k] >= 0 && strainPct[k] <= windows[w] && isFinite(sigma[k])) {
          pts.push([strainPct[k] / 100.0, sigma[k]]);
        }
      }
      if (pts.length >= 3) break;
    }
    if (pts.length < 2) return null;

    // Ordinary least squares with intercept if >= 3 points (robust to small preload offset)
    if (pts.length >= 3) {
      var mx = 0, my = 0;
      for (var a = 0; a < pts.length; a++) { mx += pts[a][0]; my += pts[a][1]; }
      mx /= pts.length; my /= pts.length;
      var sxx = 0, sxy = 0;
      for (var b = 0; b < pts.length; b++) {
        var dx = pts[b][0] - mx;
        sxx += dx * dx;
        sxy += dx * (pts[b][1] - my);
      }
      if (sxx > 1e-14 && sxy > 0) return sxy / sxx;
    }

    // Fallback: slope through origin for 2 points
    var num = 0, den = 0;
    for (var m = 0; m < pts.length; m++) {
      if (pts[m][0] > 0 && pts[m][1] > 0) {
        num += pts[m][0] * pts[m][1];
        den += pts[m][0] * pts[m][0];
      }
    }
    return den > 1e-14 ? (num / den) : null;
  }

  function applyMeasuredUnitMode(md, unitMode) {
    var scale = unitMode === 'frac' ? 100.0 : 1.0;
    md.unitMode = unitMode;
    md.strainPct = md.rawX.map(function (v) { return v * scale; });
    md.fittedEapp = fitInitialSlope(md.strainPct, md.sigma);
  }

  function parseMeasuredCSV(text, filename) {
    var lines = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    var rawX = [];
    var rawY = [];
    var headerHint = null; // 'pct' | 'frac' | null

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line || line.charAt(0) === '#') continue;
      var parts = splitCSVLine(line);
      if (parts.length < 2) continue;
      var x = parseGermanOrEnglishNumber(parts[0]);
      var y = parseGermanOrEnglishNumber(parts[1]);
      if (isFinite(x) && isFinite(y)) {
        rawX.push(x);
        rawY.push(y);
      } else if (rawX.length === 0 && headerHint === null) {
        var h0 = parts[0].toLowerCase();
        if (h0.indexOf('%') !== -1 || h0.indexOf('pct') !== -1 || h0.indexOf('prozent') !== -1) {
          headerHint = 'pct';
        } else if (h0.indexOf('mm/mm') !== -1 || h0.indexOf('[-]') !== -1 || h0.indexOf('[1]') !== -1 || h0.indexOf('abs') !== -1) {
          headerHint = 'frac';
        }
      }
    }
    if (rawX.length < 2) {
      return { ok: false, error: 'Mindestens 2 gültige Wertepaare (Dehnung; Spannung) erforderlich.' };
    }

    // Determine strain unit: honor explicit header first, else conservative threshold <= 0.25
    var maxX = 0;
    for (var j = 0; j < rawX.length; j++) {
      if (Math.abs(rawX[j]) > maxX) maxX = Math.abs(rawX[j]);
    }
    var unitMode = headerHint || (maxX <= 0.25 ? 'frac' : 'pct');

    var md = {
      ok: true,
      name: escapeLabel(filename || 'Messdaten'),
      rawX: rawX,
      sigma: rawY,
      strainPct: [],
      unitMode: unitMode,
      headerHint: headerHint,
      fittedEapp: null
    };
    applyMeasuredUnitMode(md, unitMode);
    return md;
  }

  function updateMeasuredUI() {
    var clearBtn = document.getElementById('btn-clear-csv');
    var unitBtn = document.getElementById('btn-csv-unit');
    var fitPill = document.getElementById('meas-fit-pill');
    if (state.measuredData) {
      clearBtn.classList.remove('btn-hidden');
      if (unitBtn) {
        unitBtn.classList.remove('btn-hidden');
        unitBtn.textContent = state.measuredData.unitMode === 'frac' ? 'ε: − (×100)' : 'ε: %';
      }
      if (state.measuredData.fittedEapp) {
        fitPill.textContent = 'Mess-E_app ≈ ' + fmtModulus(state.measuredData.fittedEapp) + ' → Rückrechnung';
        fitPill.classList.remove('btn-hidden');
      } else {
        fitPill.classList.add('btn-hidden');
      }
    } else {
      clearBtn.classList.add('btn-hidden');
      if (unitBtn) unitBtn.classList.add('btn-hidden');
      fitPill.classList.add('btn-hidden');
    }
  }

  /* ------------------------------------------------------------------------
     9. Plot Renderers (Plotly)
     ------------------------------------------------------------------------ */

  var plotlyConfig = {
    responsive: true,
    displayModeBar: false
  };

  function renderFig1(model) {
    var pt = getPlotTheme();
    var ss = model.stressStrain;
    var app = model.apparent;
    var ec = model.elastic;
    var geom = model.geometry;
    var sp = model.stressProfile;
    var sub = model.substrate;

    var isForce = state.yMode === 'force';
    var yButt = isForce ? ss.forceButtKN : ss.sigmaButt;
    var yUni = isForce ? ss.forceUniaxialKN : ss.sigmaUniaxial;
    var yOed = isForce
      ? ss.sigmaOedometric.map(function (s) { return (s * geom.A) / 1000.0; })
      : ss.sigmaOedometric;
    var yButtNH = isForce ? ss.forceButtNHKN : ss.sigmaButtNH;
    var yUniNH = isForce ? ss.forceUniaxialNHKN : ss.sigmaUniaxialNH;
    var yUnit = isForce ? 'kN' : 'MPa';
    var yTitle = isForce ? 'Zugkraft F [kN]' : 'Nominale Zugspannung σ = F/A [MPa]';

    var traces = [];

    // 1. Unconstrained reference curve (ALWAYS shown)
    traces.push({
      x: ss.strainPct,
      y: yUni,
      type: 'scatter',
      mode: 'lines',
      name: 'Unbehindert (E = ' + fmtDE(ec.E, ec.E >= 100 ? 0 : 1) + ' MPa)',
      line: { color: pt.teal, width: 2.5, dash: 'dash' },
      hovertemplate: 'ε = %{x:.2f} %<br>Unbehindert: %{y:.3f} ' + yUnit + '<extra></extra>'
    });

    // 2. Constrained Butt-Joint Curve (filled down to uniaxial curve)
    traces.push({
      x: ss.strainPct,
      y: yButt,
      type: 'scatter',
      mode: 'lines',
      fill: 'tonexty',
      fillcolor: pt.blueFill,
      name: 'Kopfzug linear (E_app = ' + fmtDE(app.E_app, app.E_app >= 100 ? 0 : 2) + ' MPa · ' + fmtDE(app.stiffeningFactor, 2) + '×)',
      line: { color: pt.blue, width: 3.2 },
      hovertemplate: 'ε = %{x:.2f} %<br>Kopfzug (lin.): %{y:.3f} ' + yUnit + '<extra></extra>'
    });

    // 3. Optional Compressible Neo-Hookean finite-strain comparison
    if (state.showNeoHooke) {
      traces.push({
        x: ss.strainPct,
        y: yButtNH,
        type: 'scatter',
        mode: 'lines',
        name: 'Kopfzug hyperelastisch (Neo-Hooke)',
        line: { color: pt.purple, width: 2.4, dash: 'longdash' },
        hovertemplate: 'ε = %{x:.2f} %<br>Neo-Hooke (Kopfzug): %{y:.3f} ' + yUnit + '<extra></extra>'
      });
      traces.push({
        x: ss.strainPct,
        y: yUniNH,
        type: 'scatter',
        mode: 'lines',
        name: 'Unbehindert (Neo-Hooke)',
        line: { color: pt.teal, width: 1.5, dash: 'dot' },
        hovertemplate: 'ε = %{x:.2f} %<br>Neo-Hooke (unbeh.): %{y:.3f} ' + yUnit + '<extra></extra>'
      });
    }

    // 4. Optional Oedometric upper bound (S -> inf)
    if (state.showOedometric) {
      traces.push({
        x: ss.strainPct,
        y: yOed,
        type: 'scatter',
        mode: 'lines',
        name: 'Oedometergrenze S → ∞ (M = ' + fmtDE(app.M_eff, app.M_eff >= 100 ? 0 : 1) + ' MPa)',
        line: { color: pt.amber, width: 1.8, dash: 'dot' },
        hovertemplate: 'ε = %{x:.2f} %<br>Grenze (M): %{y:.3f} ' + yUnit + '<extra></extra>'
      });
    }

    // 5. Pinned comparison curves
    for (var i = 0; i < state.pinnedFig1.length; i++) {
      var pin = state.pinnedFig1[i];
      var pinY = isForce
        ? ss.strain.map(function (e) { return (pin.E_app * e * pin.A) / 1000.0; })
        : ss.strain.map(function (e) { return pin.E_app * e; });
      traces.push({
        x: ss.strainPct,
        y: pinY,
        type: 'scatter',
        mode: 'lines',
        name: pin.label,
        line: { color: pt.pins[i % pt.pins.length], width: 2.0, dash: 'dashdot' },
        hovertemplate: 'ε = %{x:.2f} %<br>' + pin.label + ': %{y:.3f} ' + yUnit + '<extra></extra>'
      });
    }

    // 6. Optional imported CSV lab measurement scatter
    if (state.measuredData) {
      var mY = isForce
        ? state.measuredData.sigma.map(function (s) { return (s * geom.A) / 1000.0; })
        : state.measuredData.sigma;
      traces.push({
        x: state.measuredData.strainPct,
        y: mY,
        type: 'scatter',
        mode: 'markers',
        name: 'Messdaten (' + state.measuredData.name + ')',
        marker: { color: pt.orange, size: 6.5, symbol: 'circle-open', line: { width: 1.8, color: pt.orange } },
        hovertemplate: 'ε = %{x:.2f} %<br>Messwert: %{y:.3f} ' + yUnit + '<extra></extra>'
      });
    }

    var shapes = [];
    var annotations = [];

    // 7. Cavitation onset marker on Abb. 1 (Gent & Lindley 5/2 * G)
    if (state.showCavitation && sp.epsCavPct !== null && sp.epsCavPct > 0.1 && sp.epsCavPct <= ss.maxStrainPct) {
      var yCav = isForce ? sp.forceCavKN : sp.sigmaCavNominal;
      var yMaxCur = yButt[yButt.length - 1];
      shapes.push({
        type: 'line',
        x0: sp.epsCavPct,
        x1: sp.epsCavPct,
        y0: 0,
        y1: yMaxCur,
        line: { color: pt.red, width: 1.5, dash: 'dot' }
      });
      traces.push({
        x: [sp.epsCavPct],
        y: [yCav],
        type: 'scatter',
        mode: 'markers',
        name: 'Kavitationsgrenze (ε_kav ≈ ' + fmtDE(sp.epsCavPct, 1) + ' %)',
        marker: { color: pt.red, size: 9, symbol: 'diamond', line: { color: '#ffffff', width: 1.5 } },
        hovertemplate: 'Gent-Lindley Kavitation<br>ε_kav ≈ %{x:.2f} %<br>σ_nom ≈ %{y:.3f} ' + yUnit + '<extra></extra>'
      });
      annotations.push({
        x: sp.epsCavPct,
        y: yMaxCur * 0.96,
        xanchor: sp.epsCavPct > ss.maxStrainPct * 0.65 ? 'right' : 'left',
        xshift: sp.epsCavPct > ss.maxStrainPct * 0.65 ? -6 : 6,
        text: '<b>Kavitation ab ~' + fmtDE(sp.epsCavPct, 1) + ' %</b><br>(σ<sub>h</sub> = 5/2·G)',
        showarrow: false,
        font: { size: 10.5, color: pt.red },
        bgcolor: pt.paper,
        bordercolor: pt.red,
        borderwidth: 1,
        borderpad: 3,
        opacity: 0.92
      });
    }

    // Visual callout annotation showing stiffening gain (placed clear of cavitation line)
    var annFrac = (state.showCavitation && sp.epsCavPct !== null && Math.abs(sp.epsCavPct / ss.maxStrainPct - 0.72) < 0.16)
      ? 0.42
      : 0.72;
    var idxAnn = Math.floor(ss.strainPct.length * annFrac);
    if (app.stiffeningFactor > 1.15) {
      annotations.push({
        x: ss.strainPct[idxAnn],
        y: 0.5 * (yButt[idxAnn] + yUni[idxAnn]),
        text: '<b>+' + fmtDE((app.stiffeningFactor - 1) * 100, 0) + ' % steifer</b><br>(E<sub>app</sub>/E = ' + fmtDE(app.stiffeningFactor, 2) + '×)',
        showarrow: false,
        font: { size: 11.2, color: pt.blue },
        bgcolor: pt.paper,
        bordercolor: pt.blue,
        borderwidth: 1,
        borderpad: 4,
        opacity: 0.92
      });
    }

    var layout = {
      paper_bgcolor: pt.paper,
      plot_bgcolor: pt.plot,
      font: { family: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif', color: pt.text, size: 12 },
      margin: { l: 64, r: 18, t: 14, b: 50 },
      xaxis: {
        title: { text: 'Nominale Dehnung ε = Δh / h [%]', standoff: 8 },
        gridcolor: pt.grid,
        zerolinecolor: pt.zero,
        rangemode: 'tozero'
      },
      yaxis: {
        title: { text: yTitle, standoff: 8 },
        gridcolor: pt.grid,
        zerolinecolor: pt.zero,
        rangemode: 'tozero'
      },
      legend: {
        orientation: 'h',
        yanchor: 'bottom',
        y: 1.02,
        xanchor: 'left',
        x: 0,
        font: { size: 11 }
      },
      shapes: shapes,
      annotations: annotations,
      hovermode: 'x unified'
    };

    Plotly.react('plot-stress-strain', traces, layout, plotlyConfig);

    var subTxt = (!isFinite(sub.E) || sub.E > 1e12) ? '' : (' · ' + sub.shortName);
    document.getElementById('sub-fig1').textContent =
      'Kreisrund d = ' + fmtDE(geom.d, 1) + ' mm (A = ' + fmtDE(geom.A, 1) + ' mm²) · h = ' + fmtDE(geom.h, 2) +
      ' mm · E = ' + fmtDE(ec.E, ec.E >= 100 ? 0 : 1) + ' MPa · ν = ' + fmtDE(ec.nu, 3) + subTxt;
  }

  function renderFig2(model) {
    var pt = getPlotTheme();
    var geom = model.geometry;
    var ec = model.elastic;
    var app = model.apparent;
    var sub = model.substrate;
    var isRigid = !isFinite(sub.E) || sub.E > 1e12;

    var traces = [];
    var layout;

    if (state.fig2View === 'thickness') {
      var sw = model.thicknessSweep;

      document.getElementById('title-fig2').textContent = 'Abbildung 2: Scheinbare Steifigkeit über Klebschichtdicke h';
      document.getElementById('sub-fig2').textContent =
        'Steifigkeitsfaktor E_app / E bei d = ' + fmtDE(geom.d, 1) + ' mm (A = ' + fmtDE(geom.A, 1) + ' mm²), ν = ' + fmtDE(ec.nu, 3) +
        (isRigid ? '' : (' · ' + sub.shortName));

      // Oedometric horizontal ceiling M/E
      traces.push({
        x: [sw.h[0], sw.h[sw.h.length - 1]],
        y: [sw.M_over_E, sw.M_over_E],
        type: 'scatter',
        mode: 'lines',
        name: 'Oedometergrenze M' + (isRigid ? '' : '_eff') + '/E = ' + fmtDE(sw.M_over_E, 2) + '× (h → 0)',
        line: { color: pt.amber, width: 1.8, dash: 'dot' },
        hoverinfo: 'skip'
      });

      // Unconstrained baseline = 1
      traces.push({
        x: [sw.h[0], sw.h[sw.h.length - 1]],
        y: [1, 1],
        type: 'scatter',
        mode: 'lines',
        name: 'Unbehindert (E_app/E = 1)',
        line: { color: pt.teal, width: 1.5, dash: 'dash' },
        hoverinfo: 'skip'
      });

      // If non-rigid substrate selected, show rigid reference curve for direct comparison!
      if (!isRigid && app.substrateReductionPct >= 0.3) {
        traces.push({
          x: sw.h,
          y: sw.ratioRigid,
          type: 'scatter',
          mode: 'lines',
          name: 'Referenz: Ideal starres Fügeteil',
          line: { color: pt.slate, width: 1.8, dash: 'dash' },
          hovertemplate: 'h = %{x:.2f} mm<br>Starr: %{y:.2f}×<extra></extra>'
        });
      }

      // Optional classical Gent-Lindley comparison curves
      if (state.showGL) {
        var capY = Math.max(sw.M_rigid_over_E * 1.45, app.stiffeningFactorRigid * 1.5);
        traces.push({
          x: sw.h,
          y: sw.glIncompRatio.map(function (v) { return v > capY ? null : v; }),
          type: 'scatter',
          mode: 'lines',
          name: 'Gent-Lindley inkompressibel (1 + 2·S²)',
          line: { color: pt.slate, width: 1.6, dash: 'dashdot' },
          hovertemplate: 'h = %{x:.2f} mm<br>Gent-Lindley (inkomp.): %{y:.2f}×<extra></extra>'
        });
        traces.push({
          x: sw.h,
          y: sw.glSeriesKRatio,
          type: 'scatter',
          mode: 'lines',
          name: 'Gent-Lindley + K-Reihenschaltung (1/E_c = 1/E_GL + 1/K)',
          line: { color: pt.purple, width: 1.8, dash: 'longdash' },
          hovertemplate: 'h = %{x:.2f} mm<br>GL + K-Näherung: %{y:.2f}×<extra></extra>'
        });
      }

      // Main Tsai-Lee exact analytical curve
      traces.push({
        x: sw.h,
        y: sw.ratio,
        type: 'scatter',
        mode: 'lines',
        name: 'Analytisches Modell (kompressibel' + (isRigid ? '' : ', ' + sub.shortName) + ')',
        line: { color: pt.blue, width: 3.2 },
        hovertemplate: 'h = %{x:.2f} mm<br>E_app / E = %{y:.2f}×<extra></extra>'
      });

      // Active operating point marker
      traces.push({
        x: [geom.h],
        y: [app.stiffeningFactor],
        type: 'scatter',
        mode: 'markers+text',
        name: 'Aktueller Prüfkörper',
        text: ['  h = ' + fmtDE(geom.h, 2) + ' mm (' + fmtDE(app.stiffeningFactor, 2) + '×)'],
        textposition: 'top right',
        textfont: { size: 11.5, color: pt.red },
        marker: { color: pt.red, size: 11, symbol: 'circle', line: { color: '#ffffff', width: 2 } },
        hovertemplate: 'Aktuell: h = %{x:.2f} mm<br>E_app / E = %{y:.2f}×<extra></extra>'
      });

      layout = {
        paper_bgcolor: pt.paper,
        plot_bgcolor: pt.plot,
        font: { family: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif', color: pt.text, size: 12 },
        margin: { l: 64, r: 22, t: 16, b: 52 },
        xaxis: {
          title: { text: 'Klebschichtdicke h [mm] (logarithmisch)', standoff: 8 },
          type: 'log',
          gridcolor: pt.grid,
          zerolinecolor: pt.zero
        },
        yaxis: {
          title: { text: 'Steifigkeitsfaktor E_app / E [-]', standoff: 8 },
          gridcolor: pt.grid,
          zerolinecolor: pt.zero,
          rangemode: 'tozero'
        },
        legend: { orientation: 'h', yanchor: 'bottom', y: 1.02, xanchor: 'left', x: 0, font: { size: 11 } },
        hovermode: 'closest'
      };
    } else {
      // Sub-view B: E_app / E vs Shape Factor S for Poisson family
      var fam = model.poissonFamily;
      document.getElementById('title-fig2').textContent = 'Abbildung 2: Steifigkeitsfaktor über Formfaktor S (Poissonzahl-Schar)';
      document.getElementById('sub-fig2').textContent =
        'Starke Sensitivität nahe der Inkompressibilität (ν → 0,5) für kreisrunde Stumpfklebungen (DIN EN 15870)' +
        (isRigid ? '' : (' · ' + sub.shortName));

      var palette = ['#64748b', '#0284c7', '#0f766e', '#d97706', '#ea580c', '#dc2626', '#7c3aed'];
      fam.curves.forEach(function (c, idx) {
        traces.push({
          x: fam.S,
          y: c.ratios,
          type: 'scatter',
          mode: 'lines',
          name: 'ν = ' + fmtDE(c.nu, 3) + (c.isActive ? ' (aktiv)' : '') + ' [M/E=' + fmtDE(c.M_over_E, 1) + '×]',
          line: {
            color: c.isActive ? pt.blue : palette[idx % palette.length],
            width: c.isActive ? 3.5 : 1.8
          },
          hovertemplate: 'S = %{x:.2f}<br>ν = ' + fmtDE(c.nu, 3) + ': E_app/E = %{y:.2f}×<extra></extra>'
        });
      });

      traces.push({
        x: [geom.S],
        y: [app.stiffeningFactor],
        type: 'scatter',
        mode: 'markers+text',
        name: 'Aktueller Prüfkörper',
        text: ['  S = ' + fmtDE(geom.S, 2) + ' (' + fmtDE(app.stiffeningFactor, 2) + '×)'],
        textposition: 'top left',
        textfont: { size: 11.5, color: pt.red },
        marker: { color: pt.red, size: 11, line: { color: '#ffffff', width: 2 } },
        hovertemplate: 'Aktuell: S = %{x:.2f}<br>E_app / E = %{y:.2f}×<extra></extra>'
      });

      layout = {
        paper_bgcolor: pt.paper,
        plot_bgcolor: pt.plot,
        font: { family: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif', color: pt.text, size: 12 },
        margin: { l: 64, r: 22, t: 16, b: 52 },
        xaxis: {
          title: { text: 'Formfaktor S = d / (4·h) [-] (logarithmisch)', standoff: 8 },
          type: 'log',
          gridcolor: pt.grid,
          zerolinecolor: pt.zero
        },
        yaxis: {
          title: { text: 'Steifigkeitsfaktor E_app / E [-] (logarithmisch)', standoff: 8 },
          type: 'log',
          gridcolor: pt.grid,
          zerolinecolor: pt.zero
        },
        legend: { orientation: 'h', yanchor: 'bottom', y: 1.02, xanchor: 'left', x: 0, font: { size: 11 } },
        hovermode: 'closest'
      };
    }

    Plotly.react('plot-sweep', traces, layout, plotlyConfig);
  }

  function renderFig3(model) {
    var pt = getPlotTheme();
    var sp = model.stressProfile;
    var geom = model.geometry;
    var traces = [];

    // Reference lines: Uniaxial sigma = E*eps and Nominal average sigma = E_app*eps
    traces.push({
      x: [sp.xMm[0], sp.xMm[sp.xMm.length - 1]],
      y: [sp.sigmaUniaxial, sp.sigmaUniaxial],
      type: 'scatter',
      mode: 'lines',
      name: 'Uniaxial E·ε = ' + fmtDE(sp.sigmaUniaxial, 2) + ' MPa',
      line: { color: pt.teal, width: 1.6, dash: 'dash' },
      hoverinfo: 'skip'
    });

    traces.push({
      x: [sp.xMm[0], sp.xMm[sp.xMm.length - 1]],
      y: [sp.sigmaNominal, sp.sigmaNominal],
      type: 'scatter',
      mode: 'lines',
      name: 'Mittelwert σ_nom = E_app·ε = ' + fmtDE(sp.sigmaNominal, 2) + ' MPa',
      line: { color: pt.slate, width: 1.5, dash: 'dot' },
      hoverinfo: 'skip'
    });

    if (state.stressCurves.sz) {
      traces.push({
        x: sp.xMm,
        y: sp.sigmaZ,
        type: 'scatter',
        mode: 'lines',
        name: 'Axiale Normalspannung σ_z(r)',
        line: { color: pt.blue, width: 3.0 },
        hovertemplate: 'r = %{x:.2f} mm<br>σ_z = %{y:.3f} MPa<extra></extra>'
      });
    }

    if (state.stressCurves.sh) {
      traces.push({
        x: sp.xMm,
        y: sp.sigmaH,
        type: 'scatter',
        mode: 'lines',
        name: 'Hydrostatischer Zug σ_h(r)',
        line: { color: pt.red, width: 2.5 },
        hovertemplate: 'r = %{x:.2f} mm<br>σ_h = %{y:.3f} MPa<extra></extra>'
      });
    }

    if (state.stressCurves.svm) {
      traces.push({
        x: sp.xMm,
        y: sp.sigmaVM,
        type: 'scatter',
        mode: 'lines',
        name: 'Von-Mises σ_vM,RMS(r) (inkl. Schub)',
        line: { color: pt.purple, width: 2.2, dash: 'longdash' },
        hovertemplate: 'r = %{x:.2f} mm<br>σ_vM = %{y:.3f} MPa<extra></extra>'
      });
    }

    if (state.stressCurves.tau) {
      traces.push({
        x: sp.xMm,
        y: sp.tauInterface.map(function (v) { return Math.abs(v); }),
        type: 'scatter',
        mode: 'lines',
        name: 'Grenzflächenschub |τ_rz(r, h/2)|',
        line: { color: pt.amber, width: 2.2 },
        hovertemplate: 'r = %{x:.2f} mm<br>|τ_rz| = %{y:.3f} MPa<extra></extra>'
      });
    }

    var epsLbl = fmtStrainPct(sp.epsPct);
    var layout = {
      paper_bgcolor: pt.paper,
      plot_bgcolor: pt.plot,
      font: { family: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif', color: pt.text, size: 12 },
      margin: { l: 64, r: 22, t: 14, b: 52 },
      xaxis: {
        title: { text: 'Radiale Position r im Prüfkörper [mm] (0 = Mitte, ±R = freier Rand)', standoff: 8 },
        gridcolor: pt.grid,
        zerolinecolor: pt.zero
      },
      yaxis: {
        title: { text: 'Spannung [MPa] bei ε = ' + epsLbl + ' %', standoff: 8 },
        gridcolor: pt.grid,
        zerolinecolor: pt.zero,
        rangemode: 'tozero'
      },
      legend: { orientation: 'h', yanchor: 'bottom', y: 1.02, xanchor: 'left', x: 0, font: { size: 11 } },
      hovermode: 'x unified'
    };

    Plotly.react('plot-stress-profile', traces, layout, plotlyConfig);
    document.getElementById('sub-fig3').textContent =
      'Spannungsverteilung im Querschnitt bei ε = ' + epsLbl + ' % (unter „Erweitert“ anpassbar · S = ' +
      fmtDE(geom.S, 2) + ', ν = ' + fmtDE(model.elastic.nu, 3) + ')';
  }

  /* ------------------------------------------------------------------------
     10. Master Recompute & Render Pipeline
     ------------------------------------------------------------------------ */

  function recomputeAndRender() {
    latestModel = M.evaluateModel({
      d: state.d,
      h: state.h,
      E: state.E,
      nu: state.nu,
      maxStrainPct: state.maxStrainPct,
      substrate: state.substrate
    });

    updateValidationBanner(latestModel);
    updateReadouts(latestModel);

    // Always keep 2D specimen synchronized
    S2D.renderSpecimenSVG(document.getElementById('specimen-svg-container'), latestModel, {
      showDeform: state.showDeform
    });

    if (state.activeTab === 'fig1') {
      renderFig1(latestModel);
    } else if (state.activeTab === 'fig2') {
      renderFig2(latestModel);
    } else if (state.activeTab === 'fig3') {
      renderFig3(latestModel);
    }
  }

  function switchTab(tabId) {
    state.activeTab = tabId;
    document.querySelectorAll('.tab-btn').forEach(function (btn) {
      var isAct = btn.dataset.tab === tabId;
      btn.classList.toggle('active', isAct);
      btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
    });
    document.querySelectorAll('.tab-panel').forEach(function (panel) {
      var isAct = panel.id === 'panel-' + tabId;
      panel.classList.toggle('active', isAct);
      panel.hidden = !isAct;
    });

    if (latestModel) {
      if (tabId === 'fig1') {
        renderFig1(latestModel);
        Plotly.Plots.resize('plot-stress-strain');
      } else if (tabId === 'fig2') {
        renderFig2(latestModel);
        Plotly.Plots.resize('plot-sweep');
      } else if (tabId === 'fig3') {
        renderFig3(latestModel);
        Plotly.Plots.resize('plot-stress-profile');
      }
    }
  }

  /* ------------------------------------------------------------------------
     11. CSV (German Excel Compatible: ';' + decimal comma ',') & PNG Exports
     ------------------------------------------------------------------------ */

  function downloadCSV(filename, headers, rows) {
    var lines = [headers.join(';')];
    for (var i = 0; i < rows.length; i++) {
      lines.push(rows[i].map(function (v) {
        return typeof v === 'number' ? v.toFixed(6).replace('.', ',') : String(v);
      }).join(';'));
    }
    var blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('CSV exportiert (DE-Excel): ' + filename);
  }

  function exportPlotPNG(plotId, filename) {
    Plotly.downloadImage(plotId, {
      format: 'png',
      width: 1200,
      height: 700,
      scale: 2,
      filename: filename
    }).then(function () {
      showToast('PNG exportiert: ' + filename + '.png');
    });
  }

  /* ------------------------------------------------------------------------
     12. Presets & Event Wiring
     ------------------------------------------------------------------------ */

  function applyPreset(key) {
    var p = M.PRESETS[key];
    if (!p) return;
    state.d = p.d;
    state.h = p.h;
    state.E = p.E;
    state.nu = p.nu;
    state.maxStrainPct = p.maxStrainPct;
    state.substrate = p.substrate || 'rigid';
    syncControlsFromState(true);
    recomputeAndRender();
  }

  function init() {
    applyThemeUI();
    var hadUrl = loadStateFromURL();

    // Header actions
    document.getElementById('preset-select').addEventListener('change', function (e) {
      if (e.target.value === 'custom') return;
      applyPreset(e.target.value);
      showToast('Preset geladen: ' + M.PRESETS[e.target.value].name);
    });
    document.getElementById('btn-share-link').addEventListener('click', copyShareLink);
    document.getElementById('btn-theme-toggle').addEventListener('click', toggleTheme);
    document.getElementById('btn-reset').addEventListener('click', function () {
      state.pinnedFig1 = [];
      state.measuredData = null;
      document.getElementById('btn-clear-pins-fig1').classList.add('btn-hidden');
      updateMeasuredUI();
      document.getElementById('preset-select').value = 'ms-hybrid';
      state.yMode = 'stress';
      state.showCavitation = true;
      state.showNeoHooke = false;
      state.showOedometric = false;
      state.showGL = false;
      state.showDeform = true;
      state.fig2View = 'thickness';
      document.querySelectorAll('.subview-btn').forEach(function (b) {
        b.classList.toggle('active', b.dataset.fig2View === 'thickness');
      });
      state.stressCurves = { sz: true, sh: true, svm: true, tau: true };
      document.querySelectorAll('.stress-toggle').forEach(function (b) {
        b.classList.add('active');
      });
      try {
        if (window.history && window.history.replaceState && window.location.protocol !== 'file:' && window.location.search) {
          window.history.replaceState(null, '', window.location.pathname);
        }
      } catch (_) {}
      applyPreset('ms-hybrid');
      showToast('Auf Standardwerte zurückgesetzt');
    });

    // Circular Area <-> Diameter bidirectional sync
    function setDiameter(dVal) {
      state.d = Math.max(2, Math.min(120, dVal));
      syncControlsFromState();
      recomputeAndRender();
    }
    document.getElementById('inp-d').addEventListener('input', function (e) {
      var v = parseFloat(e.target.value);
      if (isFinite(v) && v >= 2) setDiameter(v);
    });
    document.getElementById('rng-d').addEventListener('input', function (e) {
      setDiameter(parseFloat(e.target.value));
    });
    document.getElementById('inp-area-circle').addEventListener('input', function (e) {
      var A = parseFloat(e.target.value);
      if (isFinite(A) && A >= 3.14) setDiameter(2.0 * Math.sqrt(A / Math.PI));
    });
    document.getElementById('rng-area-circle').addEventListener('input', function (e) {
      var A = parseFloat(e.target.value);
      if (isFinite(A) && A > 0) setDiameter(2.0 * Math.sqrt(A / Math.PI));
    });

    // Bondline thickness h
    function setH(hVal) {
      state.h = Math.max(0.05, Math.min(30, hVal));
      syncControlsFromState();
      recomputeAndRender();
    }
    document.getElementById('inp-h').addEventListener('input', function (e) {
      var v = parseFloat(e.target.value);
      if (isFinite(v) && v >= 0.05) setH(v);
    });
    document.getElementById('rng-log-h').addEventListener('input', function (e) {
      var v = Math.pow(10, parseFloat(e.target.value));
      setH(Math.round(v * 100) / 100);
    });
    document.querySelectorAll('.h-chip').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setH(parseFloat(btn.dataset.h));
      });
    });

    // E-modulus
    function setE(eVal) {
      state.E = Math.max(0.1, Math.min(5000, eVal));
      syncControlsFromState();
      recomputeAndRender();
    }
    document.getElementById('inp-e').addEventListener('input', function (e) {
      var v = parseFloat(e.target.value);
      if (isFinite(v) && v >= 0.1) setE(v);
    });
    document.getElementById('rng-log-e').addEventListener('input', function (e) {
      var v = Math.pow(10, parseFloat(e.target.value));
      var rounded = v >= 100 ? Math.round(v) : (v >= 10 ? Math.round(v * 2) / 2 : Math.round(v * 10) / 10);
      setE(rounded);
    });

    // Poisson's ratio nu
    function setNu(nuVal) {
      state.nu = Math.max(0.0, Math.min(0.499, nuVal));
      syncControlsFromState();
      recomputeAndRender();
    }
    document.getElementById('inp-nu').addEventListener('input', function (e) {
      var v = parseFloat(e.target.value);
      if (isFinite(v) && v >= 0 && v < 0.5) setNu(v);
    });
    document.getElementById('rng-nu-warp').addEventListener('input', function (e) {
      setNu(sliderToNu(parseFloat(e.target.value)));
    });
    document.querySelectorAll('.nu-chip').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setNu(parseFloat(btn.dataset.nu));
      });
    });

    // Back-Calculation Panel
    var bcDetails = document.getElementById('backcalc-details');
    bcDetails.addEventListener('toggle', function () {
      document.getElementById('bc-toggle-label').textContent = bcDetails.open ? 'Einklappen' : 'Aufklappen';
    });
    function setBcMode(mode) {
      state.bcMode = mode;
      document.getElementById('btn-bc-single').classList.toggle('active', mode === 'single');
      document.getElementById('btn-bc-dual').classList.toggle('active', mode === 'dual');
      document.getElementById('bc-single-fields').hidden = (mode !== 'single');
      document.getElementById('bc-dual-fields').hidden = (mode !== 'dual');
      updateBackCalc();
    }
    document.getElementById('btn-bc-single').addEventListener('click', function () { setBcMode('single'); });
    document.getElementById('btn-bc-dual').addEventListener('click', function () { setBcMode('dual'); });
    ['inp-bc-eapp', 'inp-bc-h1', 'inp-bc-e1', 'inp-bc-h2', 'inp-bc-e2'].forEach(function (id) {
      document.getElementById(id).addEventListener('input', updateBackCalc);
    });
    document.getElementById('btn-bc-apply').addEventListener('click', function () {
      if (!state.bcLastResult || !state.bcLastResult.ok) return;
      state.E = Math.max(0.1, Math.min(5000, state.bcLastResult.E));
      var clampedNu = false;
      if (state.bcMode === 'dual') {
        if (state.bcLastResult.nu > 0.499) clampedNu = true;
        state.nu = Math.round(Math.max(0.0, Math.min(0.499, state.bcLastResult.nu)) * 10000) / 10000;
      }
      syncControlsFromState(true);
      recomputeAndRender();
      showToast('Rückrechnung übernommen: E = ' + fmtModulus(state.E) + ', ν = ' + fmtDE(state.nu, 4) + (clampedNu ? ' (auf max. 0,499 begrenzt)' : ''));
    });

    // Advanced controls
    var advDetails = document.getElementById('advanced-details');
    advDetails.addEventListener('toggle', function () {
      document.getElementById('adv-toggle-label').textContent = advDetails.open ? 'Einklappen' : 'Aufklappen';
    });
    document.getElementById('inp-max-strain').addEventListener('input', function (e) {
      var v = parseFloat(e.target.value);
      if (isFinite(v) && v >= 0.5 && v <= 25) {
        state.maxStrainPct = v;
        document.getElementById('rng-max-strain').value = Math.max(1, Math.min(25, v));
        syncPresetDropdown();
        recomputeAndRender();
      }
    });
    document.getElementById('rng-max-strain').addEventListener('input', function (e) {
      state.maxStrainPct = parseFloat(e.target.value);
      document.getElementById('inp-max-strain').value = state.maxStrainPct;
      syncPresetDropdown();
      recomputeAndRender();
    });
    document.getElementById('sel-substrate').addEventListener('change', function (e) {
      state.substrate = e.target.value;
      syncPresetDropdown();
      recomputeAndRender();
    });
    document.getElementById('sel-y-mode').addEventListener('change', function (e) {
      state.yMode = e.target.value;
      recomputeAndRender();
    });
    document.getElementById('chk-show-cavitation').addEventListener('change', function (e) {
      state.showCavitation = e.target.checked;
      recomputeAndRender();
    });
    document.getElementById('chk-show-neohooke').addEventListener('change', function (e) {
      state.showNeoHooke = e.target.checked;
      recomputeAndRender();
    });
    document.getElementById('chk-show-oedometric').addEventListener('change', function (e) {
      state.showOedometric = e.target.checked;
      recomputeAndRender();
    });
    document.getElementById('chk-show-gl').addEventListener('change', function (e) {
      state.showGL = e.target.checked;
      recomputeAndRender();
    });
    document.getElementById('chk-show-deform').addEventListener('change', function (e) {
      state.showDeform = e.target.checked;
      recomputeAndRender();
    });

    // Tabs + Arrow-key keyboard accessibility
    var tabButtons = Array.prototype.slice.call(document.querySelectorAll('.tab-btn'));
    tabButtons.forEach(function (btn, idx) {
      btn.addEventListener('click', function () {
        switchTab(btn.dataset.tab);
      });
      btn.addEventListener('keydown', function (e) {
        var nextIdx = null;
        if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabButtons.length;
        else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabButtons.length) % tabButtons.length;
        else if (e.key === 'Home') nextIdx = 0;
        else if (e.key === 'End') nextIdx = tabButtons.length - 1;
        if (nextIdx !== null) {
          e.preventDefault();
          tabButtons[nextIdx].focus();
          switchTab(tabButtons[nextIdx].dataset.tab);
        }
      });
    });

    // Tab 1 Curve Pinning (includes d, h, E, nu, and substrate if non-rigid!)
    document.getElementById('btn-pin-fig1').addEventListener('click', function () {
      if (!latestModel) return;
      if (state.pinnedFig1.length >= 5) {
        state.pinnedFig1.shift();
      }
      var g = latestModel.geometry;
      var ec = latestModel.elastic;
      var subTag = state.substrate !== 'rigid' ? (', ' + latestModel.substrate.shortName.split(' ')[0]) : '';
      var label = 'Gemerkt: d=' + fmtDE(g.d, 0) + ', h=' + fmtDE(g.h, 2) + ', E=' + fmtDE(ec.E, ec.E >= 100 ? 0 : 1) +
        ', ν=' + fmtDE(ec.nu, 3) + subTag + ' (' + fmtDE(latestModel.apparent.stiffeningFactor, 2) + '×)';
      state.pinnedFig1.push({
        label: label,
        E_app: latestModel.apparent.E_app,
        A: g.A
      });
      document.getElementById('btn-clear-pins-fig1').classList.remove('btn-hidden');
      renderFig1(latestModel);
      showToast('Kurve gemerkt – Parameter zum Vergleich ändern');
    });
    document.getElementById('btn-clear-pins-fig1').addEventListener('click', function () {
      state.pinnedFig1 = [];
      document.getElementById('btn-clear-pins-fig1').classList.add('btn-hidden');
      renderFig1(latestModel);
    });

    // Tab 1 CSV Measurement Data Overlay
    var csvFileInput = document.getElementById('inp-csv-file');
    document.getElementById('btn-import-csv').addEventListener('click', function () {
      csvFileInput.value = '';
      csvFileInput.click();
    });
    csvFileInput.addEventListener('change', function (e) {
      var file = e.target.files && e.target.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function (ev) {
        var parsed = parseMeasuredCSV(String(ev.target.result || ''), file.name);
        if (!parsed.ok) {
          showToast('CSV-Import fehlgeschlagen: ' + parsed.error);
          return;
        }
        state.measuredData = parsed;
        updateMeasuredUI();
        renderFig1(latestModel);
        var unitNote = parsed.unitMode === 'frac' ? ' · Dehnung als Absolutwert ×100 → %' : ' · Dehnung in %';
        showToast('Messdaten geladen (' + parsed.strainPct.length + ' Punkte' + unitNote +
          (parsed.fittedEapp ? ', E_app ≈ ' + fmtModulus(parsed.fittedEapp) : '') + ')');
      };
      reader.readAsText(file, 'UTF-8');
    });
    document.getElementById('btn-csv-unit').addEventListener('click', function () {
      if (!state.measuredData) return;
      var nextMode = state.measuredData.unitMode === 'frac' ? 'pct' : 'frac';
      applyMeasuredUnitMode(state.measuredData, nextMode);
      updateMeasuredUI();
      renderFig1(latestModel);
      showToast('CSV-Dehnungseinheit umgestellt: ' + (nextMode === 'frac' ? 'Absolutwert (−) × 100 → %' : 'Prozent (%)'));
    });
    document.getElementById('btn-clear-csv').addEventListener('click', function () {
      state.measuredData = null;
      updateMeasuredUI();
      renderFig1(latestModel);
      showToast('Messdaten entfernt');
    });
    document.getElementById('meas-fit-pill').addEventListener('click', function () {
      if (!state.measuredData || !state.measuredData.fittedEapp) return;
      bcDetails.open = true;
      document.getElementById('bc-toggle-label').textContent = 'Einklappen';
      setBcMode('single');
      document.getElementById('inp-bc-eapp').value = state.measuredData.fittedEapp.toFixed(2);
      updateBackCalc();
      bcDetails.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      showToast('Mess-E_app in Rückrechnung übernommen');
    });

    // Tab 2 Sub-view toggle
    document.querySelectorAll('.subview-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.fig2View = btn.dataset.fig2View;
        document.querySelectorAll('.subview-btn').forEach(function (b) {
          b.classList.toggle('active', b === btn);
        });
        renderFig2(latestModel);
        Plotly.Plots.resize('plot-sweep');
      });
    });

    // Tab 3 Stress curve toggles
    document.querySelectorAll('.stress-toggle').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var k = btn.dataset.stress;
        state.stressCurves[k] = !state.stressCurves[k];
        btn.classList.toggle('active', state.stressCurves[k]);
        renderFig3(latestModel);
      });
    });

    // CSV & PNG Exports
    document.getElementById('btn-csv-fig1').addEventListener('click', function () {
      if (!latestModel) return;
      var ss = latestModel.stressStrain;
      var headers = [
        'Dehnung_%', 'Weg_mm', 'Sigma_Kopfzug_Lin_MPa', 'Sigma_Uniaxial_Lin_MPa',
        'Sigma_Kopfzug_NeoHooke_MPa', 'Sigma_Oedometer_MPa', 'Kraft_Kopfzug_kN', 'Kraft_Uniaxial_kN'
      ];
      state.pinnedFig1.forEach(function (pin, idx) {
        headers.push('Gemerkt_' + (idx + 1) + '_Sigma_MPa');
      });
      var rows = ss.strainPct.map(function (eps, i) {
        var row = [
          eps, ss.displacementMm[i], ss.sigmaButt[i], ss.sigmaUniaxial[i],
          ss.sigmaButtNH[i], ss.sigmaOedometric[i], ss.forceButtKN[i], ss.forceUniaxialKN[i]
        ];
        state.pinnedFig1.forEach(function (pin) {
          row.push(pin.E_app * ss.strain[i]);
        });
        return row;
      });
      downloadCSV('kopfzug_spannung_dehnung.csv', headers, rows);
    });
    document.getElementById('btn-png-fig1').addEventListener('click', function () {
      exportPlotPNG('plot-stress-strain', 'kopfzug_spannung_dehnung');
    });

    document.getElementById('btn-csv-fig2').addEventListener('click', function () {
      if (!latestModel) return;
      if (state.fig2View === 'thickness') {
        var sw = latestModel.thicknessSweep;
        var rows = sw.h.map(function (h, i) {
          return [h, sw.S[i], sw.E_app[i], sw.ratio[i], sw.ratioRigid[i], sw.glIncompRatio[i], sw.glSeriesKRatio[i]];
        });
        downloadCSV('kopfzug_steifigkeit_ueber_dicke.csv',
          ['Dicke_h_mm', 'Formfaktor_S', 'E_app_MPa', 'Faktor_Eapp_zu_E', 'Faktor_Starr_Referenz', 'GentLindley_Inkomp_Faktor', 'GentLindley_K_Faktor'],
          rows);
      } else {
        var fam = latestModel.poissonFamily;
        var headers = ['Formfaktor_S'].concat(fam.curves.map(function (c) { return 'nu_' + c.nu.toFixed(3).replace('.', ','); }));
        var rowsF = fam.S.map(function (s, i) {
          return [s].concat(fam.curves.map(function (c) { return c.ratios[i]; }));
        });
        downloadCSV('kopfzug_formfaktor_poissonzahl.csv', headers, rowsF);
      }
    });
    document.getElementById('btn-png-fig2').addEventListener('click', function () {
      exportPlotPNG('plot-sweep', state.fig2View === 'thickness' ? 'kopfzug_dicke_sweep' : 'kopfzug_poissonzahl_schar');
    });

    document.getElementById('btn-csv-fig3').addEventListener('click', function () {
      if (!latestModel) return;
      var sp = latestModel.stressProfile;
      var rows = sp.xMm.map(function (x, i) {
        return [x, sp.xNorm[i], sp.sigmaZ[i], sp.sigmaH[i], sp.sigmaR[i], sp.sigmaTheta[i], sp.sigmaVM[i], sp.tauInterface[i], sp.triaxiality[i]];
      });
      downloadCSV('kopfzug_spannungsverteilung.csv',
        ['Radius_r_mm', 'r_zu_R', 'Sigma_z_MPa', 'Sigma_hydrostatisch_MPa', 'Sigma_radial_MPa', 'Sigma_umfang_MPa', 'Sigma_vonMises_RMS_MPa', 'Tau_Grenzflaeche_MPa', 'Mehrachsigkeit_eta'],
        rows);
    });
    document.getElementById('btn-png-fig3').addEventListener('click', function () {
      exportPlotPNG('plot-stress-profile', 'kopfzug_spannungsverteilung');
    });

    // Clamp only out-of-range typed values on blur (avoid round-trip drift on unmodified fields)
    var blurOutOfRangeClampers = {
      'inp-d': function (v) { if (v < 2 || v > 120) setDiameter(v); },
      'inp-area-circle': function (v) {
        if (v < 3.14 || v > Math.PI * 3600) {
          var A = Math.max(Math.PI, Math.min(Math.PI * 3600, v));
          setDiameter(2.0 * Math.sqrt(A / Math.PI));
        }
      },
      'inp-h': function (v) { if (v < 0.05 || v > 30) setH(v); },
      'inp-e': function (v) { if (v < 0.1 || v > 5000) setE(v); },
      'inp-nu': function (v) { if (v < 0 || v >= 0.5) setNu(v); },
      'inp-max-strain': function (v) {
        if (v < 0.5 || v > 25) {
          state.maxStrainPct = Math.max(0.5, Math.min(25, v));
          syncControlsFromState(true);
          recomputeAndRender();
        }
      }
    };
    document.querySelectorAll('.sidebar input[type="number"]').forEach(function (inp) {
      if (inp.id.indexOf('inp-bc-') === 0) return;
      inp.addEventListener('blur', function () {
        var v = parseFloat(inp.value);
        if (isFinite(v) && blurOutOfRangeClampers[inp.id]) {
          blurOutOfRangeClampers[inp.id](v);
        }
        syncControlsFromState(true);
      });
    });

    // Resize Plotly cleanly on viewport resize
    window.addEventListener('resize', function () {
      if (state.activeTab === 'fig1') Plotly.Plots.resize('plot-stress-strain');
      if (state.activeTab === 'fig2') Plotly.Plots.resize('plot-sweep');
      if (state.activeTab === 'fig3') Plotly.Plots.resize('plot-stress-profile');
    });

    // Initial render
    syncControlsFromState(true);
    recomputeAndRender();
    if (hadUrl) {
      showToast('Parameter aus Link geladen');
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
