/* ==========================================================================
   Querkontraktions-Simulator (Kopfzugversuch) – UI Controller & Plotly Plots
   ========================================================================== */

(function () {
  'use strict';

  var M = window.ButtJointMath;
  var S2D = window.Specimen2D;

  /* ------------------------------------------------------------------------
     1. Application State
     ------------------------------------------------------------------------ */

  var state = {
    shape: 'circle',
    d: 20.0,
    b: 20.0,
    l: 20.0,
    h: 1.0,
    E: 2.0,
    nu: 0.490,
    maxStrainPct: 10.0,
    yMode: 'stress', // 'stress' | 'force'
    showOedometric: false,
    showGL: false,
    showDeform: true,
    activeTab: 'fig1',
    fig2View: 'thickness', // 'thickness' | 'poisson'
    stressCurves: { sz: true, sh: true, svm: true, tau: true },
    pinnedFig1: []
  };

  var latestModel = null;

  /* ------------------------------------------------------------------------
     2. Formatting Helpers (German decimal comma for display, dot for CSV/inputs)
     ------------------------------------------------------------------------ */

  function fmtDE(val, dec) {
    if (!isFinite(val)) return '–';
    var d = dec !== undefined ? dec : 2;
    return val.toFixed(d).replace('.', ',');
  }

  function fmtModulus(val) {
    if (!isFinite(val)) return '–';
    if (val >= 1000) return fmtDE(val, 0) + ' MPa';
    if (val >= 100) return fmtDE(val, 1) + ' MPa';
    if (val >= 10) return fmtDE(val, 2) + ' MPa';
    return fmtDE(val, 2) + ' MPa';
  }

  function fmtStress(val) {
    if (!isFinite(val)) return '–';
    if (Math.abs(val) >= 100) return fmtDE(val, 1) + ' MPa';
    if (Math.abs(val) >= 10) return fmtDE(val, 2) + ' MPa';
    return fmtDE(val, 3) + ' MPa';
  }

  function showToast(msg) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(function () {
      el.classList.remove('show');
    }, 2400);
  }

  /* ------------------------------------------------------------------------
     3. Nonlinear Poisson Slider Mapping
        Maps slider s in [0, 100] smoothly to nu in [0.25, 0.499] with high
        resolution in the elastomer-critical region 0.45..0.499:
        u = 1 - s/100 in [0, 1],  0.5 - nu = 0.001 * 250^(u^1.6)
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
      slate: '#64748b',
      pins: ['#db2777', '#7c3aed', '#ea580c', '#059669', '#ca8a04']
    };
  }

  /* ------------------------------------------------------------------------
     5. Input Synchronization & Validation
     ------------------------------------------------------------------------ */

  function setValIfNotFocused(id, val) {
    var el = document.getElementById(id);
    if (!el) return;
    if (document.activeElement !== el) {
      el.value = val;
    }
  }

  function syncControlsFromState(forceAll) {
    // Geometry switcher
    document.getElementById('btn-shape-circle').classList.toggle('active', state.shape === 'circle');
    document.getElementById('btn-shape-rect').classList.toggle('active', state.shape === 'rect');
    document.getElementById('geom-circle-fields').hidden = (state.shape !== 'circle');
    document.getElementById('geom-rect-fields').hidden = (state.shape !== 'rect');

    function setNum(id, val) {
      if (forceAll) {
        document.getElementById(id).value = val;
      } else {
        setValIfNotFocused(id, val);
      }
    }

    // Circular fields
    var areaC = Math.PI * (state.d / 2) * (state.d / 2);
    setNum('inp-d', state.d.toFixed(1));
    document.getElementById('rng-d').value = Math.max(5, Math.min(50, state.d));
    setNum('inp-area-circle', areaC.toFixed(1));
    document.getElementById('rng-area-circle').value = Math.max(20, Math.min(2000, areaC));

    // Rectangular fields
    setNum('inp-b', state.b.toFixed(1));
    document.getElementById('rng-b').value = Math.max(5, Math.min(60, state.b));
    setNum('inp-l', state.l.toFixed(1));
    document.getElementById('rng-l').value = Math.max(5, Math.min(100, state.l));
    document.getElementById('lbl-rect-area').textContent = fmtDE(state.b * state.l, 1) + ' mm²';

    // Thickness h
    setNum('inp-h', state.h.toFixed(2));
    document.getElementById('rng-log-h').value = Math.max(-1.0, Math.min(1.0, Math.log10(state.h)));
    document.querySelectorAll('.h-chip').forEach(function (btn) {
      var v = parseFloat(btn.dataset.h);
      btn.classList.toggle('active', Math.abs(v - state.h) < 0.01);
    });

    // Modulus E
    setNum('inp-e', state.E >= 100 ? state.E.toFixed(0) : state.E.toFixed(1));
    document.getElementById('rng-log-e').value = Math.max(-0.5, Math.min(3.2, Math.log10(state.E)));

    // Poisson's ratio nu
    setNum('inp-nu', state.nu.toFixed(3));
    document.getElementById('rng-nu-warp').value = nuToSlider(state.nu);
    document.querySelectorAll('.nu-chip').forEach(function (btn) {
      var v = parseFloat(btn.dataset.nu);
      btn.classList.toggle('active', Math.abs(v - state.nu) < 0.0006);
    });

    // Advanced
    setNum('inp-max-strain', state.maxStrainPct);
    document.getElementById('rng-max-strain').value = Math.max(1, Math.min(20, state.maxStrainPct));
    document.getElementById('sel-y-mode').value = state.yMode;
    document.getElementById('chk-show-oedometric').checked = state.showOedometric;
    document.getElementById('chk-show-gl').checked = state.showGL;
    document.getElementById('chk-show-deform').checked = state.showDeform;
  }

  function updateValidationBanner(model) {
    var banner = document.getElementById('validation-banner');
    if (!banner) return;
    var warnings = [];

    if (state.nu >= 0.498) {
      warnings.push('Sehr hohe Poissonzahl (ν ≥ 0,498): Extrem hohe Hydrostatik-Spannungen – reale Elastomere neigen bereits bei kleinen Dehnungen zu Kavitation.');
    }
    if (model.geometry.S < 0.5) {
      warnings.push('Niedriger Formfaktor (S < 0,5): Sehr dicke Klebschicht – kaum Querkontraktionsbehinderung (E_app ≈ E).');
    }
    if (state.maxStrainPct > 10) {
      warnings.push('Dehnung > 10 %: Hinweis – reale PU- und Hybridpolymere werden oberhalb ~5–10 % zunehmend nichtlinear (Hyperelastizität / Viskoelastizität).');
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
     6. Update Readouts & KPI Strip
     ------------------------------------------------------------------------ */

  function updateReadouts(model) {
    var geom = model.geometry;
    var ec = model.elastic;
    var app = model.apparent;
    var sp = model.stressProfile;

    // Sidebar readouts
    var aspectLabel = geom.shape === 'circle' ? 'd/h' : 'b/h';
    document.getElementById('geom-readout').innerHTML =
      '<span>Formfaktor S = <strong id="ro-s">' + fmtDE(geom.S, 2) + '</strong></span>' +
      '<span>' + aspectLabel + ' = <strong id="ro-aspect">' + fmtDE(geom.aspectWidthToH, 1) + '</strong></span>';

    document.getElementById('ro-g').textContent = fmtModulus(ec.G);
    document.getElementById('ro-k').textContent = fmtModulus(ec.K);
    document.getElementById('ro-m').textContent = fmtModulus(ec.M);

    // Tab 1 callout & 2D specimen pill
    document.getElementById('badge-stiffening').textContent = fmtDE(app.stiffeningFactor, 2) + ' ×';
    document.getElementById('specimen-ratio-pill').textContent =
      (geom.shape === 'circle' ? 'd : h = ' : 'b : h = ') + fmtDE(geom.aspectWidthToH, 1) + ' : 1';

    var capText = geom.S >= 3
      ? 'Stark behinderte dünne Klebschicht (S = ' + fmtDE(geom.S, 2) + '): Im Kern baut sich ein 3-achsiger hydrostatischer Zugspannungszustand auf.'
      : (geom.S >= 1
        ? 'Mäßige Querkontraktionsbehinderung (S = ' + fmtDE(geom.S, 2) + '): Übergangsbereich zwischen freier Einschnürung und Kern-Behinderung.'
        : 'Dicke Fuge (S = ' + fmtDE(geom.S, 2) + '): Die Querkontraktion kann fast ungehindert stattfinden (E_app ≈ E).');
    document.getElementById('specimen-caption').textContent = capText;

    // Tab 3 info strip
    document.getElementById('info-sz-max').textContent = fmtStress(sp.maxSigmaZ);
    document.getElementById('info-sh-max').textContent = fmtStress(sp.maxSigmaH);
    document.getElementById('info-eta-max').textContent = fmtDE(sp.maxTriaxiality, 2);

    var cavTag = document.getElementById('info-cav-tag');
    if (sp.maxSigmaH > sp.cavitationEstimate && state.nu >= 0.45) {
      cavTag.className = 'cav-tag cav-high';
      cavTag.textContent = 'Kavitationsrisiko erhöht (σ_h > 5/6·E = ' + fmtStress(sp.cavitationEstimate) + ')';
    } else {
      cavTag.className = 'cav-tag cav-low';
      cavTag.textContent = 'Unterhalb Gent-Lindley-Kavitationsschwelle (5/6·E = ' + fmtStress(sp.cavitationEstimate) + ')';
    }

    // Bottom KPI Strip
    document.getElementById('kpi-eapp').textContent = fmtModulus(app.E_app);
    document.getElementById('kpi-eapp-sub').textContent = 'Unbehindert: E = ' + fmtModulus(ec.E);

    document.getElementById('kpi-ratio').textContent = fmtDE(app.stiffeningFactor, 2) + ' ×';
    document.getElementById('kpi-ratio-sub').textContent = 'Max. Oedometer: ' + fmtDE(ec.M / ec.E, 2) + ' ×';

    document.getElementById('kpi-shape').textContent = 'S = ' + fmtDE(geom.S, 2);
    document.getElementById('kpi-shape-sub').textContent = 'A = ' + fmtDE(geom.A, 0) + ' mm² | h = ' + fmtDE(geom.h, 2) + ' mm';

    document.getElementById('kpi-m').textContent = fmtModulus(ec.M);
    document.getElementById('kpi-m-sub').textContent = 'Auslastung: ' + fmtDE(app.confinementPct, 1) + ' %';

    document.getElementById('kpi-hydro').textContent = fmtStress(sp.maxSigmaH);
    document.getElementById('kpi-hydro-sub').textContent = 'bei ' + fmtDE(sp.epsPct, 0) + ' % | η = ' + fmtDE(sp.maxTriaxiality, 2);
  }

  /* ------------------------------------------------------------------------
     7. Plot Renderers (Plotly)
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

    var isForce = state.yMode === 'force';
    var yButt = isForce ? ss.forceButtKN : ss.sigmaButt;
    var yUni = isForce ? ss.forceUniaxialKN : ss.sigmaUniaxial;
    var yOed = isForce
      ? ss.sigmaOedometric.map(function (s) { return (s * geom.A) / 1000.0; })
      : ss.sigmaOedometric;
    var yUnit = isForce ? 'kN' : 'MPa';
    var yTitle = isForce ? 'Zugkraft F [kN]' : 'Nominale Zugspannung σ = F/A [MPa]';

    var traces = [];

    // 1. Unconstrained reference curve (ALWAYS shown!)
    traces.push({
      x: ss.strainPct,
      y: yUni,
      type: 'scatter',
      mode: 'lines',
      name: 'Unbehindert (E = ' + fmtDE(ec.E, ec.E >= 100 ? 0 : 1) + ' MPa)',
      line: { color: pt.teal, width: 2.5, dash: 'dash' },
      hovertemplate: 'ε = %{x:.2f} %<br>Unbehindert: %{y:.3f} ' + yUnit + '<extra></extra>'
    });

    // 2. Constrained Butt-Joint Curve (filled down to uniaxial curve to highlight stiffening gain!)
    traces.push({
      x: ss.strainPct,
      y: yButt,
      type: 'scatter',
      mode: 'lines',
      fill: 'tonexty',
      fillcolor: pt.blueFill,
      name: 'Kopfzug behindert (E_app = ' + fmtDE(app.E_app, app.E_app >= 100 ? 0 : 2) + ' MPa · ' + fmtDE(app.stiffeningFactor, 2) + '×)',
      line: { color: pt.blue, width: 3.2 },
      hovertemplate: 'ε = %{x:.2f} %<br>Kopfzug: %{y:.3f} ' + yUnit + '<extra></extra>'
    });

    // 3. Optional Oedometric upper bound (S -> inf)
    if (state.showOedometric) {
      traces.push({
        x: ss.strainPct,
        y: yOed,
        type: 'scatter',
        mode: 'lines',
        name: 'Oedometergrenze S → ∞ (M = ' + fmtDE(ec.M, ec.M >= 100 ? 0 : 1) + ' MPa)',
        line: { color: pt.amber, width: 1.8, dash: 'dot' },
        hovertemplate: 'ε = %{x:.2f} %<br>Grenze (M): %{y:.3f} ' + yUnit + '<extra></extra>'
      });
    }

    // 4. Pinned comparison curves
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

    // Visual callout annotation showing stiffening gain at 70% of max strain
    var idxAnn = Math.floor(ss.strainPct.length * 0.72);
    var annotations = [];
    if (app.stiffeningFactor > 1.15) {
      annotations.push({
        x: ss.strainPct[idxAnn],
        y: 0.5 * (yButt[idxAnn] + yUni[idxAnn]),
        text: '<b>+' + fmtDE((app.stiffeningFactor - 1) * 100, 0) + ' % steifer</b><br>(E<sub>app</sub>/E = ' + fmtDE(app.stiffeningFactor, 2) + '×)',
        showarrow: false,
        font: { size: 11.5, color: pt.blue },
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
      annotations: annotations,
      hovermode: 'x unified'
    };

    Plotly.react('plot-stress-strain', traces, layout, plotlyConfig);

    // Update subtitle
    var geomDesc = geom.shape === 'circle'
      ? ('Kreisrund d = ' + fmtDE(geom.d, 1) + ' mm (A = ' + fmtDE(geom.A, 0) + ' mm²)')
      : ('Rechteckig ' + fmtDE(geom.b, 1) + ' × ' + fmtDE(geom.l, 1) + ' mm (A = ' + fmtDE(geom.A, 0) + ' mm²)');
    document.getElementById('sub-fig1').textContent =
      geomDesc + ' · h = ' + fmtDE(geom.h, 2) + ' mm · E = ' + fmtDE(ec.E, ec.E >= 100 ? 0 : 1) + ' MPa · ν = ' + fmtDE(ec.nu, 3);
  }

  function renderFig2(model) {
    var pt = getPlotTheme();
    var geom = model.geometry;
    var ec = model.elastic;
    var app = model.apparent;

    var traces = [];
    var layout;

    if (state.fig2View === 'thickness') {
      var sw = model.thicknessSweep;

      document.getElementById('title-fig2').textContent = 'Abbildung 2: Scheinbare Steifigkeit über Klebschichtdicke h';
      document.getElementById('sub-fig2').textContent =
        'Steifigkeitsfaktor E_app / E bei fester Klebfläche A = ' + fmtDE(geom.A, 0) + ' mm² und ν = ' + fmtDE(ec.nu, 3);

      // Oedometric horizontal ceiling M/E
      traces.push({
        x: [sw.h[0], sw.h[sw.h.length - 1]],
        y: [sw.M_over_E, sw.M_over_E],
        type: 'scatter',
        mode: 'lines',
        name: 'Oedometergrenze M/E = ' + fmtDE(sw.M_over_E, 2) + '× (h → 0)',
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

      // Optional classical Gent-Lindley comparison curves
      if (state.showGL) {
        // Clip incompressible curve to 1.6 * M/E so chart stays readable
        var capY = Math.max(sw.M_over_E * 1.45, app.stiffeningFactor * 1.5);
        traces.push({
          x: sw.h,
          y: sw.glIncompRatio.map(function (v) { return v > capY ? null : v; }),
          type: 'scatter',
          mode: 'lines',
          name: 'Gent-Lindley inkompressibel (1 + k·S²)',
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
        name: 'Analytisches Modell (Tsai & Lee, kompressibel)',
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
        'Starke Sensitivität nahe der Inkompressibilität (ν → 0,5) für ' + (geom.shape === 'circle' ? 'kreisrunde' : 'rechteckige') + ' Klebflächen';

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
            width: c.isActive ? 3.5 : 1.8,
            dash: c.isActive ? 'solid' : 'solid'
          },
          hovertemplate: 'S = %{x:.2f}<br>ν = ' + fmtDE(c.nu, 3) + ': E_app/E = %{y:.2f}×<extra></extra>'
        });
      });

      // Active operating point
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
          title: { text: 'Formfaktor S = A_belastet / A_frei [-] (logarithmisch)', standoff: 8 },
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
        hovertemplate: 'Pos = %{x:.2f} mm<br>σ_z = %{y:.3f} MPa<extra></extra>'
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
        hovertemplate: 'Pos = %{x:.2f} mm<br>σ_h = %{y:.3f} MPa<extra></extra>'
      });
    }

    if (state.stressCurves.svm) {
      traces.push({
        x: sp.xMm,
        y: sp.sigmaVM,
        type: 'scatter',
        mode: 'lines',
        name: 'Von-Mises σ_vM(r)',
        line: { color: pt.purple, width: 2.0, dash: 'longdash' },
        hovertemplate: 'Pos = %{x:.2f} mm<br>σ_vM = %{y:.3f} MPa<extra></extra>'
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
        hovertemplate: 'Pos = %{x:.2f} mm<br>|τ| = %{y:.3f} MPa<extra></extra>'
      });
    }

    var xTitle = geom.shape === 'circle'
      ? 'Radiale Position r im Prüfkörper [mm] (0 = Mitte, ±R = freier Rand)'
      : 'Querschnitts-Position x über Breite b [mm] (0 = Mitte, ±b/2 = freier Rand)';

    var layout = {
      paper_bgcolor: pt.paper,
      plot_bgcolor: pt.plot,
      font: { family: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif', color: pt.text, size: 12 },
      margin: { l: 64, r: 22, t: 14, b: 52 },
      xaxis: {
        title: { text: xTitle, standoff: 8 },
        gridcolor: pt.grid,
        zerolinecolor: pt.zero
      },
      yaxis: {
        title: { text: 'Spannung [MPa] bei ε = ' + fmtDE(sp.epsPct, 0) + ' %', standoff: 8 },
        gridcolor: pt.grid,
        zerolinecolor: pt.zero,
        rangemode: 'tozero'
      },
      legend: { orientation: 'h', yanchor: 'bottom', y: 1.02, xanchor: 'left', x: 0, font: { size: 11 } },
      hovermode: 'x unified'
    };

    Plotly.react('plot-stress-profile', traces, layout, plotlyConfig);
    document.getElementById('sub-fig3').textContent =
      'Dicken-gemittelte Spannungen im Querschnitt bei ε = ' + fmtDE(sp.epsPct, 0) + ' % (S = ' + fmtDE(geom.S, 2) + ', ν = ' + fmtDE(model.elastic.nu, 3) + ')';
  }

  /* ------------------------------------------------------------------------
     8. Master Recompute & Render Pipeline
     ------------------------------------------------------------------------ */

  function recomputeAndRender() {
    latestModel = M.evaluateModel({
      shape: state.shape,
      d: state.d,
      b: state.b,
      l: state.l,
      h: state.h,
      E: state.E,
      nu: state.nu,
      maxStrainPct: state.maxStrainPct
    });

    updateValidationBanner(latestModel);
    updateReadouts(latestModel);

    // Always keep 2D specimen synchronized
    S2D.renderSpecimenSVG(document.getElementById('specimen-svg-container'), latestModel, {
      showDeform: state.showDeform
    });

    // Render active tab (and defer hidden tabs until switched for crisp Plotly sizing)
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
     9. CSV & PNG Exports
     ------------------------------------------------------------------------ */

  function downloadCSV(filename, headers, rows) {
    var lines = [headers.join(';')];
    for (var i = 0; i < rows.length; i++) {
      lines.push(rows[i].map(function (v) {
        return typeof v === 'number' ? v.toFixed(6) : String(v);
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
    showToast('CSV exportiert: ' + filename);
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
     10. Presets & Event Wiring
     ------------------------------------------------------------------------ */

  function applyPreset(key) {
    var p = M.PRESETS[key];
    if (!p) return;
    state.shape = p.shape;
    state.d = p.d;
    state.b = p.b;
    state.l = p.l;
    state.h = p.h;
    state.E = p.E;
    state.nu = p.nu;
    state.maxStrainPct = p.maxStrainPct;
    syncControlsFromState();
    recomputeAndRender();
  }

  function init() {
    applyThemeUI();

    // Header actions
    document.getElementById('preset-select').addEventListener('change', function (e) {
      applyPreset(e.target.value);
      showToast('Preset geladen: ' + M.PRESETS[e.target.value].name);
    });
    document.getElementById('btn-theme-toggle').addEventListener('click', toggleTheme);
    document.getElementById('btn-reset').addEventListener('click', function () {
      state.pinnedFig1 = [];
      document.getElementById('btn-clear-pins-fig1').classList.add('btn-hidden');
      document.getElementById('preset-select').value = 'ms-hybrid';
      state.yMode = 'stress';
      state.showOedometric = false;
      state.showGL = false;
      state.showDeform = true;
      applyPreset('ms-hybrid');
      showToast('Auf Standardwerte zurückgesetzt');
    });

    // Geometry switcher
    document.getElementById('btn-shape-circle').addEventListener('click', function () {
      state.shape = 'circle';
      syncControlsFromState();
      recomputeAndRender();
    });
    document.getElementById('btn-shape-rect').addEventListener('click', function () {
      state.shape = 'rect';
      syncControlsFromState();
      recomputeAndRender();
    });

    // Circular Area <-> Diameter bidirectional sync
    function setDiameter(dVal) {
      state.d = Math.max(1, Math.min(200, dVal));
      syncControlsFromState();
      recomputeAndRender();
    }
    document.getElementById('inp-d').addEventListener('input', function (e) {
      var v = parseFloat(e.target.value);
      if (isFinite(v) && v > 0) setDiameter(v);
    });
    document.getElementById('rng-d').addEventListener('input', function (e) {
      setDiameter(parseFloat(e.target.value));
    });
    document.getElementById('inp-area-circle').addEventListener('input', function (e) {
      var A = parseFloat(e.target.value);
      if (isFinite(A) && A > 0) setDiameter(2.0 * Math.sqrt(A / Math.PI));
    });
    document.getElementById('rng-area-circle').addEventListener('input', function (e) {
      var A = parseFloat(e.target.value);
      if (isFinite(A) && A > 0) setDiameter(2.0 * Math.sqrt(A / Math.PI));
    });

    // Rectangular width b & length l
    function setRect(bVal, lVal) {
      state.b = Math.max(1, Math.min(250, bVal));
      state.l = Math.max(1, Math.min(350, lVal));
      syncControlsFromState();
      recomputeAndRender();
    }
    document.getElementById('inp-b').addEventListener('input', function (e) {
      var v = parseFloat(e.target.value);
      if (isFinite(v) && v > 0) setRect(v, state.l);
    });
    document.getElementById('rng-b').addEventListener('input', function (e) {
      setRect(parseFloat(e.target.value), state.l);
    });
    document.getElementById('inp-l').addEventListener('input', function (e) {
      var v = parseFloat(e.target.value);
      if (isFinite(v) && v > 0) setRect(state.b, v);
    });
    document.getElementById('rng-l').addEventListener('input', function (e) {
      setRect(state.b, parseFloat(e.target.value));
    });
    document.getElementById('btn-make-square').addEventListener('click', function () {
      setRect(state.b, state.b);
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

    // Advanced controls
    var advDetails = document.getElementById('advanced-details');
    advDetails.addEventListener('toggle', function () {
      document.getElementById('adv-toggle-label').textContent = advDetails.open ? 'Einklappen' : 'Aufklappen';
    });
    document.getElementById('inp-max-strain').addEventListener('input', function (e) {
      var v = parseFloat(e.target.value);
      if (isFinite(v) && v >= 0.5 && v <= 30) {
        state.maxStrainPct = v;
        document.getElementById('rng-max-strain').value = Math.max(1, Math.min(20, v));
        recomputeAndRender();
      }
    });
    document.getElementById('rng-max-strain').addEventListener('input', function (e) {
      state.maxStrainPct = parseFloat(e.target.value);
      document.getElementById('inp-max-strain').value = state.maxStrainPct;
      recomputeAndRender();
    });
    document.getElementById('sel-y-mode').addEventListener('change', function (e) {
      state.yMode = e.target.value;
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

    // Tabs
    document.querySelectorAll('.tab-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchTab(btn.dataset.tab);
      });
    });

    // Tab 1 Curve Pinning
    document.getElementById('btn-pin-fig1').addEventListener('click', function () {
      if (!latestModel) return;
      if (state.pinnedFig1.length >= 5) {
        state.pinnedFig1.shift();
      }
      var g = latestModel.geometry;
      var label = 'Gemerkt: h=' + fmtDE(g.h, 2) + ' mm, S=' + fmtDE(g.S, 2) + ', ν=' + fmtDE(state.nu, 3) +
        ' (' + fmtDE(latestModel.apparent.stiffeningFactor, 2) + '×)';
      state.pinnedFig1.push({
        label: label,
        E_app: latestModel.apparent.E_app,
        A: g.A
      });
      document.getElementById('btn-clear-pins-fig1').classList.remove('btn-hidden');
      renderFig1(latestModel);
      showToast('Kurve gemerkt – ändere nun Dicke, Fläche oder ν zum Vergleich');
    });
    document.getElementById('btn-clear-pins-fig1').addEventListener('click', function () {
      state.pinnedFig1 = [];
      document.getElementById('btn-clear-pins-fig1').classList.add('btn-hidden');
      renderFig1(latestModel);
    });

    // Tab 2 Sub-view toggle
    document.querySelectorAll('.subview-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.fig2View = btn.dataset.fig2View;
        document.querySelectorAll('.subview-btn').forEach(function (b) {
          b.classList.toggle('active', b === btn);
        });
        renderFig2(latestModel);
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
      var rows = ss.strainPct.map(function (eps, i) {
        return [eps, ss.displacementMm[i], ss.sigmaButt[i], ss.sigmaUniaxial[i], ss.sigmaOedometric[i], ss.forceButtKN[i], ss.forceUniaxialKN[i]];
      });
      downloadCSV('kopfzug_spannung_dehnung.csv',
        ['Dehnung_%', 'Weg_mm', 'Sigma_Kopfzug_MPa', 'Sigma_Uniaxial_MPa', 'Sigma_Oedometer_MPa', 'Kraft_Kopfzug_kN', 'Kraft_Uniaxial_kN'],
        rows);
    });
    document.getElementById('btn-png-fig1').addEventListener('click', function () {
      exportPlotPNG('plot-stress-strain', 'kopfzug_spannung_dehnung');
    });

    document.getElementById('btn-csv-fig2').addEventListener('click', function () {
      if (!latestModel) return;
      if (state.fig2View === 'thickness') {
        var sw = latestModel.thicknessSweep;
        var rows = sw.h.map(function (h, i) {
          return [h, sw.S[i], sw.E_app[i], sw.ratio[i], sw.glIncompRatio[i], sw.glSeriesKRatio[i]];
        });
        downloadCSV('kopfzug_steifigkeit_ueber_dicke.csv',
          ['Dicke_h_mm', 'Formfaktor_S', 'E_app_MPa', 'Faktor_Eapp_zu_E', 'GentLindley_Inkomp_Faktor', 'GentLindley_K_Faktor'],
          rows);
      } else {
        var fam = latestModel.poissonFamily;
        var headers = ['Formfaktor_S'].concat(fam.curves.map(function (c) { return 'nu_' + c.nu.toFixed(3); }));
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
        return [x, sp.xNorm[i], sp.sigmaZ[i], sp.sigmaH[i], sp.sigmaR[i], sp.sigmaVM[i], sp.tauInterface[i], sp.triaxiality[i]];
      });
      downloadCSV('kopfzug_spannungsverteilung.csv',
        ['Position_mm', 'Position_norm', 'Sigma_z_MPa', 'Sigma_hydrostatisch_MPa', 'Sigma_radial_MPa', 'Sigma_vonMises_MPa', 'Tau_Grenzflaeche_MPa', 'Mehrachsigkeit_eta'],
        rows);
    });
    document.getElementById('btn-png-fig3').addEventListener('click', function () {
      exportPlotPNG('plot-stress-profile', 'kopfzug_spannungsverteilung');
    });

    // Reformat number inputs cleanly on blur after user finishes typing
    document.querySelectorAll('.sidebar input[type="number"]').forEach(function (inp) {
      inp.addEventListener('blur', function () {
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
  }

  document.addEventListener('DOMContentLoaded', init);
})();
