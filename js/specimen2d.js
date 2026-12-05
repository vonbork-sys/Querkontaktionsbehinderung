/* ==========================================================================
   True-to-Scale 2D Butt-Joint Specimen Visualization (SVG)
   Renders one large, crisp 1:1 aspect-ratio cross-section of the rigid
   adherends (Prüfstempel) and the adhesive layer (Klebschicht), plus top-view
   plan badge and a clean hydrostatic stress color legend.
   ========================================================================== */

(function (global) {
  'use strict';

  function fmt(val, dec) {
    return val.toFixed(dec).replace('.', ',');
  }

  function renderSpecimenSVG(containerEl, model, opts) {
    if (!containerEl || !model) return;
    var isDark = document.documentElement.dataset.theme === 'dark';
    var showDeform = opts && opts.showDeform !== false;
    var geom = model.geometry;
    var app = model.apparent;
    var ec = model.elastic;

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
    // Slight left offset so right-side thickness callout "h = 1,00 mm" always has generous breathing room
    var cx = 160;

    var spanMm = geom.shape === 'circle' ? geom.d : geom.bShort;
    var hMm = geom.h;

    // Generous true-to-scale drawing area (1:1 aspect ratio d:h or b:h)
    var maxDrawW = 236;
    var maxBondH = 148;
    var pxPerMm = Math.min(maxDrawW / spanMm, maxBondH / hMm);
    var drawW = Math.max(30, spanMm * pxPerMm);
    var trueBondH = hMm * pxPerMm;
    var isRazorThin = trueBondH < 2.8;
    var drawBondH = Math.max(2.8, trueBondH);

    // Ergonomic adherend (Prüfstempel) thickness
    var stampH = 44;
    var midY = 172;
    var bondTop = midY - drawBondH / 2;
    var bondBot = midY + drawBondH / 2;
    var leftX = cx - drawW / 2;
    var rightX = cx + drawW / 2;

    // Physically accurate boundary-layer width fraction (1.5 / xi) for color gradient
    var confFrac = Math.min(1.0, Math.max(0.0, app.confinementPct / 100.0));
    var coreColor = confFrac > 0.50 ? c.adhCore : (confFrac > 0.18 ? c.adhMid : c.adhEdge);
    var xi = app.xi || 0.01;
    var edgePct = ec.nu <= 0.01 ? 50 : Math.round(Math.min(50, Math.max(5, (0.75 / xi) * 100)));

    // Subtle parabolic lateral necking at free left/right edges
    var neckPx = showDeform ? Math.min(drawW * 0.15, Math.max(2.0, drawBondH * 0.24 * (ec.nu / 0.49))) : 0;

    var adhPath;
    var ghostEdges = '';
    if (showDeform && drawBondH >= 5) {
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

    // Small inward contraction indicator arrows on the left free edge when deformation is visible
    var contrArrows = '';
    if (showDeform && ec.nu > 0.05 && leftX > 26) {
      var arrX1 = leftX - 18;
      var arrX2 = leftX - 4;
      contrArrows =
        '<line x1="' + arrX1.toFixed(1) + '" y1="' + midY.toFixed(1) + '" x2="' + arrX2.toFixed(1) + '" y2="' + midY.toFixed(1) + '" stroke="' + c.adhEdge + '" stroke-width="1.5" marker-end="url(#arrEdge)"/>';
    }

    // Top-Right Draufsicht (Plan View) Badge
    var planCx = W - 44;
    var planCy = 32;
    var planSvg = '';
    if (geom.shape === 'circle') {
      planSvg =
        '<circle cx="' + planCx + '" cy="' + planCy + '" r="16" fill="url(#planGrad)" stroke="' + c.subStroke + '" stroke-width="1.3"/>' +
        '<text x="' + planCx + '" y="' + (planCy + 27) + '" text-anchor="middle" font-size="9" font-weight="600" fill="' + c.muted + '">Draufsicht</text>' +
        '<text x="' + planCx + '" y="' + (planCy + 38) + '" text-anchor="middle" font-size="8.8" fill="' + c.muted + '">A = ' + fmt(geom.A, 0) + ' mm²</text>';
    } else {
      var ar = Math.min(2.4, geom.lLong / geom.bShort);
      var pw = 28;
      var ph = Math.max(12, pw / ar);
      planSvg =
        '<rect x="' + (planCx - pw / 2).toFixed(1) + '" y="' + (planCy - ph / 2).toFixed(1) + '" width="' + pw + '" height="' + ph.toFixed(1) + '" rx="1.5" fill="url(#adhGrad)" stroke="' + c.subStroke + '" stroke-width="1.3"/>' +
        '<text x="' + planCx + '" y="' + (planCy + 27) + '" text-anchor="middle" font-size="9" font-weight="600" fill="' + c.muted + '">Draufsicht</text>' +
        '<text x="' + planCx + '" y="' + (planCy + 38) + '" text-anchor="middle" font-size="8.8" fill="' + c.muted + '">A = ' + fmt(geom.A, 0) + ' mm²</text>';
    }

    var widthLabel = geom.shape === 'circle'
      ? ('d = ' + fmt(geom.d, 1) + ' mm')
      : ('b = ' + fmt(geom.bShort, 1) + ' mm  (l = ' + fmt(geom.lLong, 1) + ' mm)');

    // Thickness h callout positioned cleanly to the right of the adhesive layer
    var hCallX = rightX + 8;
    var hLineX = rightX + 16;
    var hTextX = rightX + 23;

    // Color Legend Bar cleanly at bottom of SVG (y: 332..388)
    var legX = 16;
    var legY = 330;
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

    // Positions for lower force arrow and width dimension line (always clear of each other and legend)
    var lowerArrowEnd = Math.min(legY - 34, bondBot + stampH + 22);
    var dimY = Math.min(legY - 22, lowerArrowEnd + 11);
    var dimTextY = Math.min(legY - 8, dimY + 14);
    var upperArrowEnd = Math.max(48, bondTop - stampH - 26);

    var svg = [
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Maßstabsgetreuer 2D-Querschnitt des Kopfzug-Prüfkörpers">',
      '<defs>',
      '  <linearGradient id="metalGrad" x1="0" y1="0" x2="1" y2="0">',
      '    <stop offset="0%" stop-color="' + c.subFill2 + '"/>',
      '    <stop offset="28%" stop-color="' + c.subFill1 + '"/>',
      '    <stop offset="72%" stop-color="' + c.subFill1 + '"/>',
      '    <stop offset="100%" stop-color="' + c.subFill2 + '"/>',
      '  </linearGradient>',
      '  <linearGradient id="adhGrad" x1="0" y1="0" x2="1" y2="0">',
      '    <stop offset="0%" stop-color="' + c.adhEdge + '"/>',
      '    <stop offset="' + edgePct + '%" stop-color="' + coreColor + '"/>',
      '    <stop offset="' + (100 - edgePct) + '%" stop-color="' + coreColor + '"/>',
      '    <stop offset="100%" stop-color="' + c.adhEdge + '"/>',
      '  </linearGradient>',
      '  <radialGradient id="planGrad" cx="50%" cy="50%" r="50%">',
      '    <stop offset="0%" stop-color="' + coreColor + '"/>',
      '    <stop offset="' + Math.max(15, 100 - 2 * edgePct) + '%" stop-color="' + coreColor + '"/>',
      '    <stop offset="100%" stop-color="' + c.adhEdge + '"/>',
      '  </radialGradient>',
      '  <linearGradient id="legendGrad" x1="0" y1="0" x2="1" y2="0">',
      '    <stop offset="0%" stop-color="' + c.adhEdge + '"/>',
      '    <stop offset="50%" stop-color="' + c.adhMid + '"/>',
      '    <stop offset="100%" stop-color="' + c.adhCore + '"/>',
      '  </linearGradient>',
      '  <marker id="arrForce" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">',
      '    <path d="M 1 2 L 8 5 L 1 8 z" fill="' + c.force + '"/>',
      '  </marker>',
      '  <marker id="arrEdge" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto">',
      '    <path d="M 1 2 L 8 5 L 1 8 z" fill="' + c.adhEdge + '"/>',
      '  </marker>',
      '</defs>',

      // Header inside SVG
      '<text x="16" y="20" font-size="11" font-weight="700" fill="' + c.dim + '">1:1 Maßstabs-Querschnitt (Klebfläche vs. Dicke)</text>',
      '<text x="16" y="34" font-size="9.5" fill="' + c.muted + '">Maßstab: 1 px = ' + fmt(1 / pxPerMm, 2) + ' mm' + (isRazorThin ? ' · Schicht hervorgehoben' : '') + '</text>',
      planSvg,

      // Upper tensile load arrow F
      '<line x1="' + cx + '" y1="' + (bondTop - stampH - 2).toFixed(1) + '" x2="' + cx + '" y2="' + upperArrowEnd.toFixed(1) + '" stroke="' + c.force + '" stroke-width="2.4" marker-end="url(#arrForce)"/>',
      '<text x="' + (cx + 10) + '" y="' + ((bondTop - stampH + upperArrowEnd) / 2 + 3).toFixed(1) + '" font-size="11" font-weight="700" fill="' + c.force + '">F (Zug)</text>',

      // Top Adherend (Fügeteil oben)
      '<rect x="' + leftX.toFixed(1) + '" y="' + (bondTop - stampH).toFixed(1) + '" width="' + drawW.toFixed(1) + '" height="' + stampH + '" rx="2.5" fill="url(#metalGrad)" stroke="' + c.subStroke + '" stroke-width="1.3"/>',
      '<text x="' + cx + '" y="' + (bondTop - stampH / 2 + 4).toFixed(1) + '" text-anchor="middle" font-size="10.5" font-weight="600" fill="' + (isDark ? '#f8fafc' : '#1e293b') + '">Fügeteil (starr)</text>',

      // Adhesive Layer (TRUE 1:1 ASPECT RATIO)
      ghostEdges,
      '<path d="' + adhPath + '" fill="url(#adhGrad)" stroke="' + c.adhStroke + '" stroke-width="1.0"/>',
      contrArrows,

      // Optional label inside adhesive layer if thick enough
      (drawBondH >= 22
        ? '<text x="' + cx + '" y="' + (midY + 3.5).toFixed(1) + '" text-anchor="middle" font-size="9.5" font-weight="700" fill="#ffffff">Klebschicht</text>'
        : ''),

      // Bottom Adherend (Fügeteil unten)
      '<rect x="' + leftX.toFixed(1) + '" y="' + bondBot.toFixed(1) + '" width="' + drawW.toFixed(1) + '" height="' + stampH + '" rx="2.5" fill="url(#metalGrad)" stroke="' + c.subStroke + '" stroke-width="1.3"/>',
      '<text x="' + cx + '" y="' + (bondBot + stampH / 2 + 4).toFixed(1) + '" text-anchor="middle" font-size="10.5" font-weight="600" fill="' + (isDark ? '#f8fafc' : '#1e293b') + '">Fügeteil (starr)</text>',

      // Lower tensile load arrow F
      '<line x1="' + cx + '" y1="' + (bondBot + stampH + 2).toFixed(1) + '" x2="' + cx + '" y2="' + lowerArrowEnd.toFixed(1) + '" stroke="' + c.force + '" stroke-width="2.4" marker-end="url(#arrForce)"/>',

      // Width Dimension Line cleanly below lower force arrow
      '<line x1="' + leftX.toFixed(1) + '" y1="' + dimY.toFixed(1) + '" x2="' + rightX.toFixed(1) + '" y2="' + dimY.toFixed(1) + '" stroke="' + c.dim + '" stroke-width="1.1" stroke-dasharray="3,2"/>',
      '<line x1="' + leftX.toFixed(1) + '" y1="' + (dimY - 5).toFixed(1) + '" x2="' + leftX.toFixed(1) + '" y2="' + (dimY + 5).toFixed(1) + '" stroke="' + c.dim + '" stroke-width="1.1"/>',
      '<line x1="' + rightX.toFixed(1) + '" y1="' + (dimY - 5).toFixed(1) + '" x2="' + rightX.toFixed(1) + '" y2="' + (dimY + 5).toFixed(1) + '" stroke="' + c.dim + '" stroke-width="1.1"/>',
      '<text x="' + cx + '" y="' + dimTextY.toFixed(1) + '" text-anchor="middle" font-size="10.5" font-weight="700" fill="' + c.dim + '">' + widthLabel + '</text>',

      // Thickness h callout on right side of bondline
      '<line x1="' + (rightX + 4).toFixed(1) + '" y1="' + bondTop.toFixed(1) + '" x2="' + (hCallX + 13).toFixed(1) + '" y2="' + bondTop.toFixed(1) + '" stroke="' + c.dim + '" stroke-width="1.1"/>',
      '<line x1="' + (rightX + 4).toFixed(1) + '" y1="' + bondBot.toFixed(1) + '" x2="' + (hCallX + 13).toFixed(1) + '" y2="' + bondBot.toFixed(1) + '" stroke="' + c.dim + '" stroke-width="1.1"/>',
      '<line x1="' + hLineX.toFixed(1) + '" y1="' + (bondTop - 12).toFixed(1) + '" x2="' + hLineX.toFixed(1) + '" y2="' + bondTop.toFixed(1) + '" stroke="' + c.dim + '" stroke-width="1.1"/>',
      '<line x1="' + hLineX.toFixed(1) + '" y1="' + bondBot.toFixed(1) + '" x2="' + hLineX.toFixed(1) + '" y2="' + (bondBot + 12).toFixed(1) + '" stroke="' + c.dim + '" stroke-width="1.1"/>',
      '<text x="' + hTextX.toFixed(1) + '" y="' + (midY - 2).toFixed(1) + '" font-size="10" font-weight="700" fill="' + c.dim + '">h =</text>',
      '<text x="' + hTextX.toFixed(1) + '" y="' + (midY + 10).toFixed(1) + '" font-size="10" font-weight="700" fill="' + c.dim + '">' + fmt(hMm, 2) + ' mm</text>',

      // Compact Color Legend Box at Bottom
      '<rect x="' + legX + '" y="' + legY + '" width="' + legW + '" height="' + legH + '" rx="7" fill="' + c.bg + '" stroke="' + c.panelBorder + '" stroke-width="1"/>',
      '<text x="' + barX + '" y="' + (legY + 14) + '" font-size="9.5" font-weight="700" fill="' + c.dim + '">Farblegende: ' + stateLabel + '</text>',
      '<rect x="' + barX + '" y="' + barY + '" width="' + barW + '" height="10" rx="5" fill="url(#legendGrad)" stroke="' + c.panelBorder + '" stroke-width="0.6"/>',
      '<text x="' + barX + '" y="' + (barY + 23) + '" font-size="9" font-weight="600" fill="' + c.adhEdge + '">Freier Rand (Einschnürung)</text>',
      '<text x="' + (barX + barW) + '" y="' + (barY + 23) + '" text-anchor="end" font-size="9" font-weight="600" fill="' + c.adhCore + '">Fugenmitte (hydrostat. Zug &sigma;h)</text>',
      '</svg>'
    ].join('');

    containerEl.innerHTML = svg;
  }

  global.Specimen2D = {
    renderSpecimenSVG: renderSpecimenSVG
  };
})(window);
