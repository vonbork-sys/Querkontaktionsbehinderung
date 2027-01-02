/* ==========================================================================
   True-to-Scale 2D Circular Butt-Joint Specimen Visualization (SVG)
   DIN EN 15870 / DIN EN ISO 6922 circular stamps:
   - Single large, crisp 1:1 aspect-ratio cross-section (d : h)
   - Physically synchronized color gradient directly from stressProfile.sigmaH
   - Responsive graphic scale bar (mm) instead of misleading px readout
   - Adaptive adherend/bondline heights so force arrows never collapse
   - Top-right circular Draufsicht badge & clean bottom Farblegende
   ========================================================================== */

(function (global) {
  'use strict';

  function fmt(val, dec) {
    return val.toFixed(dec).replace('.', ',');
  }

  function hexToRgb(hex) {
    var h = hex.replace('#', '');
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16)
    ];
  }

  function lerpColor(hexA, hexB, t) {
    var tc = Math.max(0, Math.min(1, t));
    var a = hexToRgb(hexA);
    var b = hexToRgb(hexB);
    var r = Math.round(a[0] + (b[0] - a[0]) * tc);
    var g = Math.round(a[1] + (b[1] - a[1]) * tc);
    var bl = Math.round(a[2] + (b[2] - a[2]) * tc);
    return 'rgb(' + r + ',' + g + ',' + bl + ')';
  }

  function colorForHydroIntensity(t, c) {
    if (t <= 0.45) {
      return lerpColor(c.adhEdge, c.adhMid, t / 0.45);
    }
    return lerpColor(c.adhMid, c.adhCore, (t - 0.45) / 0.55);
  }

  function pickNiceScaleMm(pxPerMm) {
    var candidates = [0.5, 1, 2, 5, 10, 20, 50];
    var targetPx = 46;
    var best = candidates[0];
    var bestDiff = Infinity;
    for (var i = 0; i < candidates.length; i++) {
      var w = candidates[i] * pxPerMm;
      if (w >= 24 && w <= 78) {
        var diff = Math.abs(w - targetPx);
        if (diff < bestDiff) {
          bestDiff = diff;
          best = candidates[i];
        }
      }
    }
    return best;
  }

  function renderSpecimenSVG(containerEl, model, opts) {
    if (!containerEl || !model) return;
    var isDark = document.documentElement.dataset.theme === 'dark';
    var showDeform = opts && opts.showDeform !== false;
    var geom = model.geometry;
    var app = model.apparent;
    var ec = model.elastic;
    var sp = model.stressProfile;
    var sub = model.substrate || { shortName: 'Fügeteil (starr)' };

    var c = isDark ? {
      bg: '#162032',
      subFill1: '#475569',
      subFill2: '#334155',
      subStroke: '#94a3b8',
      adhEdge: '#38bdf8',
      adhMid: '#f59e0b',
      adhCore: '#ef4444',
      adhStroke: '#bae6fd',
      dim: '#e2e8f0',
      muted: '#94a3b8',
      force: '#60a5fa',
      panelBorder: '#334155',
      ghost: '#64748b'
    } : {
      bg: '#f8fafc',
      subFill1: '#cbd5e1',
      subFill2: '#94a3b8',
      subStroke: '#475569',
      adhEdge: '#0284c7',
      adhMid: '#f59e0b',
      adhCore: '#dc2626',
      adhStroke: '#0c4a6e',
      dim: '#1e293b',
      muted: '#556275',
      force: '#1d4ed8',
      panelBorder: '#cbd5e1',
      ghost: '#94a3b8'
    };

    var W = 360;
    var H = 395;
    // Slight left offset so right-side thickness callout "h = ..." always has clean room
    var cx = 158;

    var spanMm = geom.d;
    var hMm = geom.h;

    // Generous true-to-scale 1:1 drawing area; cap bond height at 120 so arrows never collapse
    var maxDrawW = 228;
    var maxBondH = 120;
    var pxPerMm = Math.min(maxDrawW / spanMm, maxBondH / hMm);
    var drawW = Math.max(30, spanMm * pxPerMm);
    var trueBondH = hMm * pxPerMm;
    var isRazorThin = trueBondH < 2.8;
    var drawBondH = Math.max(2.8, trueBondH);

    // Adaptive adherend height so thick layers (h = 15-30 mm) still keep crisp force arrows
    var stampH = drawBondH > 90 ? 34 : 42;
    var midY = 178;
    var bondTop = midY - drawBondH / 2;
    var bondBot = midY + drawBondH / 2;
    var leftX = cx - drawW / 2;
    var rightX = cx + drawW / 2;

    // Build physically synchronized color gradient directly from stressProfile.sigmaH
    var nPts = sp.sigmaH.length;
    var uniRef = Math.max(1e-9, ec.E * sp.eps0);
    var refScale = Math.max(1.5, (app.M_eff / ec.E) * 0.72);

    function hydroIntensityAt(idx) {
      var ratio = sp.sigmaH[idx] / uniRef; // 1/3 for uniaxial, up to ~M_eff/E in constrained core
      var excess = Math.max(0.0, ratio - 1.0 / 3.0);
      return Math.max(0.0, Math.min(1.0, excess / refScale));
    }

    // 9 stops across diameter [-R .. +R] for linearGradient
    var gradStops = '';
    var sampleFracs = [0, 0.08, 0.18, 0.32, 0.5, 0.68, 0.82, 0.92, 1.0];
    for (var s = 0; s < sampleFracs.length; s++) {
      var f = sampleFracs[s];
      var idxS = Math.round(f * (nPts - 1));
      var colS = colorForHydroIntensity(hydroIntensityAt(idxS), c);
      gradStops += '    <stop offset="' + Math.round(f * 100) + '%" stop-color="' + colS + '"/>\n';
    }

    // 5 stops from center (r=0) to rim (r=R) for circular Draufsicht radialGradient
    var radStops = '';
    var centerIdx = Math.floor(nPts / 2);
    var radFracs = [0, 0.35, 0.65, 0.85, 1.0];
    for (var rf = 0; rf < radFracs.length; rf++) {
      var fR = radFracs[rf];
      var idxR = Math.round(centerIdx + fR * (nPts - 1 - centerIdx));
      var colR = colorForHydroIntensity(hydroIntensityAt(idxR), c);
      radStops += '    <stop offset="' + Math.round(fR * 100) + '%" stop-color="' + colR + '"/>\n';
    }

    var confFrac = Math.min(1.0, Math.max(0.0, app.confinementPct / 100.0));

    // Subtle parabolic lateral necking at free left/right edges (none if nu == 0 or radial compression)
    var neckPx = (showDeform && ec.nu > 1e-6 && !sp.isRadialCompression)
      ? Math.min(drawW * 0.15, Math.max(1.5, drawBondH * 0.24 * (ec.nu / 0.49)))
      : 0;

    var adhPath;
    var ghostEdges = '';
    if (neckPx > 0 && drawBondH >= 5) {
      adhPath = [
        'M', leftX.toFixed(1), bondTop.toFixed(1),
        'L', rightX.toFixed(1), bondTop.toFixed(1),
        'Q', (rightX - neckPx).toFixed(1), midY.toFixed(1), rightX.toFixed(1), bondBot.toFixed(1),
        'L', leftX.toFixed(1), bondBot.toFixed(1),
        'Q', (leftX + neckPx).toFixed(1), midY.toFixed(1), leftX.toFixed(1), bondTop.toFixed(1),
        'Z'
      ].join(' ');
      ghostEdges =
        '<line x1="' + leftX.toFixed(1) + '" y1="' + bondTop.toFixed(1) + '" x2="' + leftX.toFixed(1) + '" y2="' + bondBot.toFixed(1) + '" stroke="' + c.ghost + '" stroke-width="0.9" stroke-dasharray="2.5,2"/>' +
        '<line x1="' + rightX.toFixed(1) + '" y1="' + bondTop.toFixed(1) + '" x2="' + rightX.toFixed(1) + '" y2="' + bondBot.toFixed(1) + '" stroke="' + c.ghost + '" stroke-width="0.9" stroke-dasharray="2.5,2"/>';
    } else {
      adhPath = 'M ' + leftX.toFixed(1) + ' ' + bondTop.toFixed(1) +
        ' H ' + rightX.toFixed(1) + ' V ' + bondBot.toFixed(1) + ' H ' + leftX.toFixed(1) + ' Z';
    }

    // Small inward contraction arrow on the left free edge
    var contrArrows = '';
    if (showDeform && ec.nu > 0.05 && !sp.isRadialCompression && leftX > 26) {
      var arrX1 = leftX - 18;
      var arrX2 = leftX - 4;
      contrArrows =
        '<line x1="' + arrX1.toFixed(1) + '" y1="' + midY.toFixed(1) + '" x2="' + arrX2.toFixed(1) + '" y2="' + midY.toFixed(1) + '" stroke="' + c.adhEdge + '" stroke-width="1.5" marker-end="url(#arrEdge)"/>';
    }

    // Graphic Scale Bar (top-left under title, accurate at any SVG zoom!)
    var scaleMm = pickNiceScaleMm(pxPerMm);
    var scaleBarPx = scaleMm * pxPerMm;
    var sbX = 16;
    var sbY = 39;
    var scaleLabel = (scaleMm < 1 ? fmt(scaleMm, 1) : String(scaleMm)) + ' mm' + (isRazorThin ? ' · Schicht hervorgehoben' : '');
    var scaleBarSvg =
      '<line x1="' + sbX + '" y1="' + sbY + '" x2="' + (sbX + scaleBarPx).toFixed(1) + '" y2="' + sbY + '" stroke="' + c.muted + '" stroke-width="1.4"/>' +
      '<line x1="' + sbX + '" y1="' + (sbY - 3) + '" x2="' + sbX + '" y2="' + (sbY + 3) + '" stroke="' + c.muted + '" stroke-width="1.3"/>' +
      '<line x1="' + (sbX + scaleBarPx).toFixed(1) + '" y1="' + (sbY - 3) + '" x2="' + (sbX + scaleBarPx).toFixed(1) + '" y2="' + (sbY + 3) + '" stroke="' + c.muted + '" stroke-width="1.3"/>' +
      '<text x="' + (sbX + scaleBarPx + 6).toFixed(1) + '" y="' + (sbY + 3) + '" font-size="9.2" fill="' + c.muted + '">' + scaleLabel + '</text>';

    // Top-Right Circular Draufsicht Badge
    var planCx = W - 44;
    var planCy = 31;
    var planSvg =
      '<circle cx="' + planCx + '" cy="' + planCy + '" r="16" fill="url(#planGrad)" stroke="' + c.subStroke + '" stroke-width="1.3"/>' +
      '<text x="' + planCx + '" y="' + (planCy + 27) + '" text-anchor="middle" font-size="9" font-weight="600" fill="' + c.muted + '">Draufsicht</text>' +
      '<text x="' + planCx + '" y="' + (planCy + 38) + '" text-anchor="middle" font-size="8.8" fill="' + c.muted + '">A = ' + fmt(geom.A, 0) + ' mm²</text>';

    var widthLabel = 'd = ' + fmt(geom.d, 1) + ' mm';

    // Thickness h callout positioned cleanly to the right of the adhesive layer
    var hCallX = rightX + 8;
    var hLineX = rightX + 15;
    var hTextX = rightX + 21;

    // Color Legend Bar at bottom of SVG (y: 332..388)
    var legX = 16;
    var legY = 332;
    var legW = W - 32;
    var legH = 56;
    var barX = legX + 12;
    var barW = legW - 24;
    var barY = legY + 22;

    var stateLabel = confFrac > 0.50
      ? 'Kern stark blockiert (3-achs. hydrostat. Zug)'
      : (confFrac > 0.18
        ? 'Mäßige Querkontraktionsbehinderung im Kern'
        : 'Nahezu freie Querkontraktion (E_app ≈ E)');

    // Force arrows & width dimension line (guaranteed >= 18 px arrows even for h = 30 mm)
    var upperArrowStart = bondTop - stampH - 2;
    var upperArrowEnd = Math.max(54, upperArrowStart - 24);
    var lowerArrowStart = bondBot + stampH + 2;
    var lowerArrowEnd = Math.min(legY - 34, lowerArrowStart + 20);
    var dimY = Math.min(legY - 21, lowerArrowEnd + 11);
    var dimTextY = Math.min(legY - 7, dimY + 13);

    var stampLabelFull = sub.shortName || 'Fügeteil (starr)';
    var shortStampMap = {
      'rigid': 'Starr',
      'steel': 'Stahl',
      'alu': 'Alu',
      'glass': 'Glas',
      'gfrp': 'GFK',
      'plastic': 'PC/ABS'
    };
    var stampLabel = stampLabelFull;
    var stampFontSize = 10.2;
    if (drawW < 110) {
      stampFontSize = 9.0;
    }
    if (stampLabel.length * stampFontSize * 0.56 > drawW - 8) {
      stampLabel = shortStampMap[sub.key] || 'Stempel';
      stampFontSize = drawW < 54 ? 8.2 : 9.0;
    }
    if (stampLabel.length * stampFontSize * 0.58 > drawW - 6) {
      stampLabel = '';
    }
    var topStampText = stampLabel
      ? '<text x="' + cx + '" y="' + (bondTop - stampH / 2 + 3.5).toFixed(1) + '" text-anchor="middle" font-size="' + stampFontSize.toFixed(1) + '" font-weight="600" fill="' + (isDark ? '#f8fafc' : '#1e293b') + '">' + stampLabel + '</text>'
      : '';
    var botStampText = stampLabel
      ? '<text x="' + cx + '" y="' + (bondBot + stampH / 2 + 3.5).toFixed(1) + '" text-anchor="middle" font-size="' + stampFontSize.toFixed(1) + '" font-weight="600" fill="' + (isDark ? '#f8fafc' : '#1e293b') + '">' + stampLabel + '</text>'
      : '';

    var svg = [
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Maßstabsgetreuer 2D-Querschnitt des kreisrunden Kopfzug-Prüfkörpers">',
      '<defs>',
      '  <linearGradient id="metalGrad" x1="0" y1="0" x2="1" y2="0">',
      '    <stop offset="0%" stop-color="' + c.subFill2 + '"/>',
      '    <stop offset="28%" stop-color="' + c.subFill1 + '"/>',
      '    <stop offset="72%" stop-color="' + c.subFill1 + '"/>',
      '    <stop offset="100%" stop-color="' + c.subFill2 + '"/>',
      '  </linearGradient>',
      '  <linearGradient id="adhGrad" x1="0" y1="0" x2="1" y2="0">',
      gradStops,
      '  </linearGradient>',
      '  <radialGradient id="planGrad" cx="50%" cy="50%" r="50%">',
      radStops,
      '  </radialGradient>',
      '  <linearGradient id="legendGrad" x1="0" y1="0" x2="1" y2="0">',
      '    <stop offset="0%" stop-color="' + c.adhEdge + '"/>',
      '    <stop offset="45%" stop-color="' + c.adhMid + '"/>',
      '    <stop offset="100%" stop-color="' + c.adhCore + '"/>',
      '  </linearGradient>',
      '  <marker id="arrForce" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">',
      '    <path d="M 1 2 L 8 5 L 1 8 z" fill="' + c.force + '"/>',
      '  </marker>',
      '  <marker id="arrEdge" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto">',
      '    <path d="M 1 2 L 8 5 L 1 8 z" fill="' + c.adhEdge + '"/>',
      '  </marker>',
      '</defs>',

      // Header + Graphic Scale Bar inside SVG
      '<text x="16" y="20" font-size="11" font-weight="700" fill="' + c.dim + '">1:1 Maßstabs-Querschnitt (Stempel vs. Dicke)</text>',
      scaleBarSvg,
      planSvg,

      // Upper tensile load arrow F
      '<line x1="' + cx + '" y1="' + upperArrowStart.toFixed(1) + '" x2="' + cx + '" y2="' + upperArrowEnd.toFixed(1) + '" stroke="' + c.force + '" stroke-width="2.4" marker-end="url(#arrForce)"/>',
      '<text x="' + (cx + 10) + '" y="' + ((upperArrowStart + upperArrowEnd) / 2 + 3).toFixed(1) + '" font-size="11" font-weight="700" fill="' + c.force + '">F (Zug)</text>',

      // Top Adherend (Fügeteil oben)
      '<rect x="' + leftX.toFixed(1) + '" y="' + (bondTop - stampH).toFixed(1) + '" width="' + drawW.toFixed(1) + '" height="' + stampH + '" rx="2.5" fill="url(#metalGrad)" stroke="' + c.subStroke + '" stroke-width="1.3"/>',
      topStampText,

      // Adhesive Layer (TRUE 1:1 ASPECT RATIO)
      ghostEdges,
      '<path d="' + adhPath + '" fill="url(#adhGrad)" stroke="' + c.adhStroke + '" stroke-width="1.0"/>',
      contrArrows,

      // Optional label inside adhesive layer if thick enough
      (drawBondH >= 22 && drawW >= 68
        ? '<text x="' + cx + '" y="' + (midY + 3.5).toFixed(1) + '" text-anchor="middle" font-size="9.5" font-weight="700" fill="#ffffff">Klebschicht</text>'
        : ''),

      // Bottom Adherend (Fügeteil unten)
      '<rect x="' + leftX.toFixed(1) + '" y="' + bondBot.toFixed(1) + '" width="' + drawW.toFixed(1) + '" height="' + stampH + '" rx="2.5" fill="url(#metalGrad)" stroke="' + c.subStroke + '" stroke-width="1.3"/>',
      botStampText,

      // Lower tensile load arrow F
      '<line x1="' + cx + '" y1="' + lowerArrowStart.toFixed(1) + '" x2="' + cx + '" y2="' + lowerArrowEnd.toFixed(1) + '" stroke="' + c.force + '" stroke-width="2.4" marker-end="url(#arrForce)"/>',

      // Width Dimension Line cleanly below lower force arrow
      '<line x1="' + leftX.toFixed(1) + '" y1="' + dimY.toFixed(1) + '" x2="' + rightX.toFixed(1) + '" y2="' + dimY.toFixed(1) + '" stroke="' + c.dim + '" stroke-width="1.1" stroke-dasharray="3,2"/>',
      '<line x1="' + leftX.toFixed(1) + '" y1="' + (dimY - 4.5).toFixed(1) + '" x2="' + leftX.toFixed(1) + '" y2="' + (dimY + 4.5).toFixed(1) + '" stroke="' + c.dim + '" stroke-width="1.1"/>',
      '<line x1="' + rightX.toFixed(1) + '" y1="' + (dimY - 4.5).toFixed(1) + '" x2="' + rightX.toFixed(1) + '" y2="' + (dimY + 4.5).toFixed(1) + '" stroke="' + c.dim + '" stroke-width="1.1"/>',
      '<text x="' + cx + '" y="' + dimTextY.toFixed(1) + '" text-anchor="middle" font-size="10.5" font-weight="700" fill="' + c.dim + '">' + widthLabel + '</text>',

      // Thickness h callout on right side of bondline
      '<line x1="' + (rightX + 4).toFixed(1) + '" y1="' + bondTop.toFixed(1) + '" x2="' + (hCallX + 11).toFixed(1) + '" y2="' + bondTop.toFixed(1) + '" stroke="' + c.dim + '" stroke-width="1.1"/>',
      '<line x1="' + (rightX + 4).toFixed(1) + '" y1="' + bondBot.toFixed(1) + '" x2="' + (hCallX + 11).toFixed(1) + '" y2="' + bondBot.toFixed(1) + '" stroke="' + c.dim + '" stroke-width="1.1"/>',
      '<line x1="' + hLineX.toFixed(1) + '" y1="' + (bondTop - 11).toFixed(1) + '" x2="' + hLineX.toFixed(1) + '" y2="' + bondTop.toFixed(1) + '" stroke="' + c.dim + '" stroke-width="1.1"/>',
      '<line x1="' + hLineX.toFixed(1) + '" y1="' + bondBot.toFixed(1) + '" x2="' + hLineX.toFixed(1) + '" y2="' + (bondBot + 11).toFixed(1) + '" stroke="' + c.dim + '" stroke-width="1.1"/>',
      '<text x="' + hTextX.toFixed(1) + '" y="' + (midY - 2).toFixed(1) + '" font-size="9.8" font-weight="700" fill="' + c.dim + '">h =</text>',
      '<text x="' + hTextX.toFixed(1) + '" y="' + (midY + 10).toFixed(1) + '" font-size="9.8" font-weight="700" fill="' + c.dim + '">' + fmt(hMm, 2) + ' mm</text>',

      // Compact Color Legend Box at Bottom (with proper subscript σ_h)
      '<rect x="' + legX + '" y="' + legY + '" width="' + legW + '" height="' + legH + '" rx="7" fill="' + c.bg + '" stroke="' + c.panelBorder + '" stroke-width="1"/>',
      '<text x="' + barX + '" y="' + (legY + 14) + '" font-size="9.3" font-weight="700" fill="' + c.dim + '">Farblegende: ' + stateLabel + '</text>',
      '<rect x="' + barX + '" y="' + barY + '" width="' + barW + '" height="10" rx="5" fill="url(#legendGrad)" stroke="' + c.panelBorder + '" stroke-width="0.6"/>',
      '<text x="' + barX + '" y="' + (barY + 23) + '" font-size="8.9" font-weight="600" fill="' + c.adhEdge + '">Freier Rand (Einschnürung)</text>',
      '<text x="' + (barX + barW) + '" y="' + (barY + 23) + '" text-anchor="end" font-size="8.9" font-weight="600" fill="' + c.adhCore + '">Fugenmitte (hydrostat. Zug &sigma;<tspan dy="2" font-size="6.8">h</tspan><tspan dy="-2">)</tspan></text>',
      '</svg>'
    ].join('');

    containerEl.innerHTML = svg;
  }

  global.Specimen2D = {
    renderSpecimenSVG: renderSpecimenSVG
  };
})(window);
