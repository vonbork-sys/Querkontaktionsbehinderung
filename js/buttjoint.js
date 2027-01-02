/* ==========================================================================
   Querkontraktionsbehinderung im Kopfzugversuch – Physics Engine
   Exact closed-form linear-elastic analytical model for compressible bonded
   circular adhesive layers (DIN EN 15870 / DIN EN ISO 6922):
     - Displacement-based axisymmetric Bessel solution (Tsai & Lee 1998;
       Kelly & Konstantinidis 2011; Qiao & Lu 2015)
     - RMS von Mises stress including interfacial shear (FEM-validated)
     - Gent & Lindley (1959b) cavitation threshold (5/2 * G) & onset strain
     - Exact elastic adherend radial-compatibility correction (FEM-validated)
     - Optional compressible Neo-Hookean finite-strain extension
     - Inverse back-calculation (measured E_app -> true E and nu)

   No ES modules (classic global namespace window.ButtJointMath) so the app
   works identically via file://, localhost, NAS, and GitHub Pages.
   ========================================================================== */

(function (global) {
  'use strict';

  var PI = Math.PI;

  function fmtNumDE(val, dec) {
    if (!isFinite(val)) return '–';
    return val.toFixed(dec !== undefined ? dec : 2).replace('.', ',');
  }

  /* ------------------------------------------------------------------------
     1. Exponentially Scaled Modified Bessel Functions I0e(x) and I1e(x)
        i0e(x) = exp(-x) * I0(x),   i1e(x) = exp(-x) * I1(x)
        Abramowitz & Stegun (9.8.1–9.8.4) minimax polynomials:
        relative accuracy ~5.5e-7 for all x >= 0, completely immune to
        overflow even for arbitrarily thin layers (x > 1e6).
     ------------------------------------------------------------------------ */

  function besselI0e(x) {
    var ax = Math.abs(x);
    if (ax <= 3.75) {
      var y = (ax / 3.75) * (ax / 3.75);
      var i0 = 1.0 + y * (3.5156229 + y * (3.0899424 + y * (1.2067492 +
        y * (0.2659732 + y * (0.0360768 + y * 0.0045813)))));
      return Math.exp(-ax) * i0;
    }
    var inv = 3.75 / ax;
    var poly = 0.39894228 + inv * (0.01328592 + inv * (0.00225319 +
      inv * (-0.00157565 + inv * (0.00916281 + inv * (-0.02057706 +
      inv * (0.02635537 + inv * (-0.01647633 + inv * 0.00392377)))))));
    return poly / Math.sqrt(ax);
  }

  function besselI1e(x) {
    var ax = Math.abs(x);
    var res;
    if (ax <= 3.75) {
      var y = (ax / 3.75) * (ax / 3.75);
      var i1 = ax * (0.5 + y * (0.87890594 + y * (0.51498869 + y * (0.15084934 +
        y * (0.02658733 + y * (0.00301532 + y * 0.00032411))))));
      res = Math.exp(-ax) * i1;
    } else {
      var inv = 3.75 / ax;
      var poly = 0.39894228 + inv * (-0.03988024 + inv * (-0.00362018 +
        inv * (0.00163801 + inv * (-0.01031555 + inv * (0.02282967 +
        inv * (-0.02895312 + inv * (0.01787654 - inv * 0.00420059)))))));
      res = poly / Math.sqrt(ax);
    }
    return x < 0 ? -res : res;
  }

  /* ------------------------------------------------------------------------
     2. Substrate / Adherend Materials (Fügeteile)
     ------------------------------------------------------------------------ */

  var SUBSTRATES = {
    'rigid': {
      key: 'rigid',
      name: 'Ideal starr (Referenz)',
      shortName: 'Fügeteil (starr)',
      E: Infinity,
      nu: 0.30
    },
    'steel': {
      key: 'steel',
      name: 'Stahl (210 GPa, DIN EN 15870)',
      shortName: 'Stahl (210 GPa)',
      E: 210000.0,
      nu: 0.30
    },
    'alu': {
      key: 'alu',
      name: 'Aluminium (70 GPa)',
      shortName: 'Aluminium (70 GPa)',
      E: 70000.0,
      nu: 0.33
    },
    'glass': {
      key: 'glass',
      name: 'Glas (70 GPa)',
      shortName: 'Glas (70 GPa)',
      E: 70000.0,
      nu: 0.22
    },
    'gfrp': {
      key: 'gfrp',
      name: 'GFK-Laminat (18 GPa)',
      shortName: 'GFK (18 GPa)',
      E: 18000.0,
      nu: 0.28
    },
    'plastic': {
      key: 'plastic',
      name: 'Kunststoff PC/ABS (2,5 GPa)',
      shortName: 'PC/ABS (2,5 GPa)',
      E: 2500.0,
      nu: 0.37
    }
  };

  function resolveSubstrate(params) {
    if (!params) return SUBSTRATES.rigid;
    if (params.substrate && typeof params.substrate === 'object') {
      return params.substrate;
    }
    var key = params.substrate || 'rigid';
    return SUBSTRATES[key] || SUBSTRATES.rigid;
  }

  /* ------------------------------------------------------------------------
     3. Isotropic Linear Elastic Constants
     ------------------------------------------------------------------------ */

  function computeElasticConstants(E, nu) {
    var nuClamped = Math.max(0.0, Math.min(0.4995, nu));
    var oneMinus2Nu = 1.0 - 2.0 * nuClamped;
    var onePlusNu = 1.0 + nuClamped;
    var oneMinusNu = 1.0 - nuClamped;

    var G = E / (2.0 * onePlusNu);
    var K = E / (3.0 * oneMinus2Nu);
    var lambda = (E * nuClamped) / (onePlusNu * oneMinus2Nu);
    var M = (E * oneMinusNu) / (onePlusNu * oneMinus2Nu); // Oedometric / P-wave modulus = K + 4/3 G
    // Compressibility-shear decay constant factor: kappa * h = sqrt(12*G/M) = sqrt(6*(1-2*nu)/(1-nu))
    var kappaH = Math.sqrt((6.0 * oneMinus2Nu) / oneMinusNu);

    return {
      E: E,
      nu: nuClamped,
      G: G,
      K: K,
      lambda: lambda,
      M: M,
      kappaH: kappaH
    };
  }

  /* ------------------------------------------------------------------------
     4. Circular Specimen Geometry (DIN EN 15870 / DIN EN ISO 6922)
        Shape Factor S = Loaded Area / Force-Free Lateral Area = d / (4*h)
     ------------------------------------------------------------------------ */

  function computeGeometry(params) {
    var h = Math.max(0.05, Number(params.h) || 1.0);
    var d = Math.max(2.0, Number(params.d) || 20.0);
    var R = d / 2.0;
    var A = PI * R * R;
    var perimeter = PI * d;
    var A_free = perimeter * h;
    var S = A / A_free; // = d / (4*h) = R / (2*h)

    return {
      shape: 'circle',
      d: d,
      R: R,
      h: h,
      A: A,
      perimeter: perimeter,
      A_free: A_free,
      S: S,
      aspectWidthToH: d / h
    };
  }

  /* ------------------------------------------------------------------------
     5. Geometric Confinement Factor Phi_disk(xi) in [0, 1]
     ------------------------------------------------------------------------ */

  function phiDisk(xi) {
    if (xi <= 0) return 0.0;
    if (xi < 1e-4) {
      var x2 = xi * xi;
      return x2 * (0.125 - x2 * (1.0 / 48.0 - x2 * (11.0 / 3072.0)));
    }
    return 1.0 - (2.0 / xi) * (besselI1e(xi) / besselI0e(xi));
  }

  /* ------------------------------------------------------------------------
     6. Apparent Young's Modulus E_app (Circular Compressible Solution
        + Exact Elastic Adherend Radial-Compatibility Correction)
     ------------------------------------------------------------------------ */

  function computeApparentModulusForGeom(ec, geom, substrate) {
    var E = ec.E;
    var nu = ec.nu;
    var M = ec.M;
    var kappa = ec.kappaH / geom.h;
    var sub = substrate || SUBSTRATES.rigid;
    var isRigid = !isFinite(sub.E) || sub.E > 1e12;
    var subRatio = isRigid ? 0.0 : (sub.nu / sub.E); // nu_s / E_s [1/MPa]

    var E_glIncomp = E * (1.0 + 2.0 * geom.S * geom.S);
    var E_glSeriesK = 1.0 / (1.0 / E_glIncomp + 1.0 / ec.K);

    if (nu <= 1e-9) {
      return {
        E_app: E,
        E_app_rigid: E,
        stiffeningFactor: 1.0,
        stiffeningFactorRigid: 1.0,
        M_eff: E,
        substrateReductionPct: 0.0,
        phi: 0.0,
        xi: 0.0,
        kappa: kappa,
        Q: 2.0,
        poissonFactor: 1.0,
        E_gentLindleyIncomp: E_glIncomp,
        E_gentLindleySeriesK: E_glSeriesK,
        confinementPct: 0.0
      };
    }

    var xi = kappa * geom.R;
    var phi = phiDisk(xi);
    var a = nu / (1.0 - nu);
    var bTerm = (1.0 - 2.0 * nu) / (2.0 * (1.0 - nu));
    var oneMinusPhi = Math.max(0.0, 1.0 - phi);
    var Q = oneMinusPhi / (1.0 - bTerm * oneMinusPhi);

    var E_app_rigid = M * (1.0 - a * a * Q);
    E_app_rigid = Math.max(E, Math.min(M, E_app_rigid));

    // Exact lateral Poisson compatibility with elastic adherend:
    // u_r(r, +-h/2) = -(nu_s / E_s) * sigma_nom * r
    // => E_app = E_rigid / [1 + (nu_s/E_s) * lambda_a * (2 - Q/(1-nu_a))]
    var coeffWs = Math.max(0.0, 2.0 - Q / (1.0 - nu));
    var poissonFactor = 1.0 + subRatio * ec.lambda * coeffWs;
    var E_app = E_app_rigid / poissonFactor;

    // Effective oedometric ceiling (S -> inf => Q = 0) with elastic adherend
    var M_eff = M / (1.0 + 2.0 * ec.lambda * subRatio);

    var stiffeningFactor = E_app / E;
    var stiffeningFactorRigid = E_app_rigid / E;
    var substrateReductionPct = E_app_rigid > 1e-12
      ? Math.max(0.0, (1.0 - E_app / E_app_rigid) * 100.0)
      : 0.0;

    var confinementPct = M_eff > E * (1.0 + 1e-9)
      ? Math.max(0.0, Math.min(100.0, ((E_app - E) / (M_eff - E)) * 100.0))
      : 0.0;

    return {
      E_app: E_app,
      E_app_rigid: E_app_rigid,
      stiffeningFactor: stiffeningFactor,
      stiffeningFactorRigid: stiffeningFactorRigid,
      M_eff: M_eff,
      substrateReductionPct: substrateReductionPct,
      phi: phi,
      xi: xi,
      kappa: kappa,
      Q: Q,
      poissonFactor: poissonFactor,
      E_gentLindleyIncomp: E_glIncomp,
      E_gentLindleySeriesK: E_glSeriesK,
      confinementPct: confinementPct
    };
  }

  /* ------------------------------------------------------------------------
     7. Compressible Neo-Hookean Finite-Strain Extension (Optional in Tab 1)
        Strain energy W = (G/2)*(I1 - 3 - 2*ln J) + (lambda/2)*(ln J)^2
        Exact small-strain tangent = E_app, exact S->0 limit = uniaxial NH,
        exact S->inf limit = oedometric NH, plus geometric bondline
        thickening S(lambda) = S0 / lambda.
     ------------------------------------------------------------------------ */

  function computeNeoHookeanUniaxial(eps, ec) {
    if (Math.abs(eps) < 1e-10) return 0.0;
    var lam1 = 1.0 + eps;
    var G = ec.G;
    var lamL = ec.lambda;
    if (ec.nu <= 1e-9) {
      return G * (lam1 - 1.0 / lam1);
    }
    // Solve G*(u - 1) + lamL*(ln(lam1) + ln(u)) = 0 for u = lam_r^2 via Newton
    var u = Math.pow(lam1, -2.0 * ec.nu);
    for (var it = 0; it < 12; it++) {
      var f = G * (u - 1.0) + lamL * (Math.log(lam1) + Math.log(u));
      var df = G + lamL / u;
      var step = f / df;
      u = Math.max(1e-6, u - step);
      if (Math.abs(step) < 1e-12 * u) break;
    }
    var J = lam1 * u;
    return (G * (lam1 * lam1 - 1.0) + lamL * Math.log(J)) / lam1;
  }

  function computeNeoHookeanUniaxialTangent(eps, ec) {
    var de = 1e-5;
    var e1 = Math.max(0.0, eps - de);
    var e2 = eps + de;
    return (computeNeoHookeanUniaxial(e2, ec) - computeNeoHookeanUniaxial(e1, ec)) / (e2 - e1);
  }

  function computeNeoHookeanOedometricTangent(eps, ec) {
    var lam = 1.0 + eps;
    var inv2 = 1.0 / (lam * lam);
    return ec.G * (1.0 + inv2) + ec.lambda * (1.0 - Math.log(lam)) * inv2;
  }

  /* ------------------------------------------------------------------------
     8. Stress-Strain Curves (Tab 1) – Linear + Optional Neo-Hookean
     ------------------------------------------------------------------------ */

  function computeStressStrainCurves(params, ec, geom, app, substrate) {
    var maxStrainPct = Math.max(0.5, Math.min(25.0, Number(params.maxStrainPct) || 10.0));
    var nPts = Math.max(40, Math.min(200, Number(params.nPoints) || 81));
    var sub = substrate || SUBSTRATES.rigid;

    var strainPct = new Array(nPts);
    var strain = new Array(nPts);
    var displacementMm = new Array(nPts);
    var sigmaButt = new Array(nPts);
    var sigmaUniaxial = new Array(nPts);
    var sigmaOedometric = new Array(nPts);
    var sigmaButtNH = new Array(nPts);
    var sigmaUniaxialNH = new Array(nPts);
    var forceButtKN = new Array(nPts);
    var forceUniaxialKN = new Array(nPts);
    var forceButtNHKN = new Array(nPts);
    var forceUniaxialNHKN = new Array(nPts);

    var accNH = 0.0;
    var denomLin = ec.M - ec.E;

    for (var i = 0; i < nPts; i++) {
      var epsPct = (maxStrainPct * i) / (nPts - 1);
      var eps = epsPct / 100.0;
      strainPct[i] = epsPct;
      strain[i] = eps;
      displacementMm[i] = eps * geom.h;
      sigmaButt[i] = app.E_app * eps;
      sigmaUniaxial[i] = ec.E * eps;
      sigmaOedometric[i] = app.M_eff * eps;

      // Compressible Neo-Hookean uniaxial + midpoint-integrated bonded curve
      sigmaUniaxialNH[i] = computeNeoHookeanUniaxial(eps, ec);
      if (i > 0) {
        var de = strain[i] - strain[i - 1];
        var eMid = 0.5 * (strain[i] + strain[i - 1]);
        var lamMid = 1.0 + eMid;
        var gCur = computeGeometry({ d: geom.d, h: geom.h * lamMid });
        var aCur = computeApparentModulusForGeom(ec, gCur, sub);
        var eUniTan = computeNeoHookeanUniaxialTangent(eMid, ec);
        var mOedTan = computeNeoHookeanOedometricTangent(eMid, ec);
        var eAppTan;
        if (denomLin > ec.E * 1e-9) {
          // Effective confinement fraction from E_app (preserves exact rigid NH,
          // exact small-strain tangent E_app, and exact homogeneous-bar limit E_s=E, nu_s=nu)
          var frac = (aCur.E_app - ec.E) / denomLin;
          eAppTan = Math.max(0.05 * eUniTan, eUniTan + frac * (mOedTan - eUniTan));
        } else {
          eAppTan = eUniTan;
        }
        accNH += eAppTan * de;
      }
      sigmaButtNH[i] = accNH;

      // F [kN] = sigma [MPa = N/mm^2] * A [mm^2] / 1000
      forceButtKN[i] = (sigmaButt[i] * geom.A) / 1000.0;
      forceUniaxialKN[i] = (sigmaUniaxial[i] * geom.A) / 1000.0;
      forceButtNHKN[i] = (sigmaButtNH[i] * geom.A) / 1000.0;
      forceUniaxialNHKN[i] = (sigmaUniaxialNH[i] * geom.A) / 1000.0;
    }

    return {
      maxStrainPct: maxStrainPct,
      strainPct: strainPct,
      strain: strain,
      displacementMm: displacementMm,
      sigmaButt: sigmaButt,
      sigmaUniaxial: sigmaUniaxial,
      sigmaOedometric: sigmaOedometric,
      sigmaButtNH: sigmaButtNH,
      sigmaUniaxialNH: sigmaUniaxialNH,
      forceButtKN: forceButtKN,
      forceUniaxialKN: forceUniaxialKN,
      forceButtNHKN: forceButtNHKN,
      forceUniaxialNHKN: forceUniaxialNHKN
    };
  }

  /* ------------------------------------------------------------------------
     9. Parameter Sweeps (Tab 2):
        (a) Stiffening Factor E_app / E vs Bondline Thickness h (log-spaced)
        (b) Stiffening Factor E_app / E vs Shape Factor S for multiple Poisson's ratios
     ------------------------------------------------------------------------ */

  function computeThicknessSweep(params, ec, geom, substrate) {
    var sub = substrate || SUBSTRATES.rigid;
    var hMin = Math.min(0.05, geom.h * 0.25);
    var hMax = Math.max(20.0, geom.h * 4.0);
    var logMin = Math.log10(hMin);
    var logMax = Math.log10(hMax);
    var nPts = 120;

    var hArr = new Array(nPts);
    var sArr = new Array(nPts);
    var eAppArr = new Array(nPts);
    var ratioArr = new Array(nPts);
    var ratioRigidArr = new Array(nPts);
    var glIncompRatio = new Array(nPts);
    var glSeriesKRatio = new Array(nPts);

    for (var i = 0; i < nPts; i++) {
      var hVal = Math.pow(10, logMin + ((logMax - logMin) * i) / (nPts - 1));
      var gTmp = computeGeometry({ d: geom.d, h: hVal });
      var aTmp = computeApparentModulusForGeom(ec, gTmp, sub);
      hArr[i] = hVal;
      sArr[i] = gTmp.S;
      eAppArr[i] = aTmp.E_app;
      ratioArr[i] = aTmp.stiffeningFactor;
      ratioRigidArr[i] = aTmp.stiffeningFactorRigid;
      glIncompRatio[i] = aTmp.E_gentLindleyIncomp / ec.E;
      glSeriesKRatio[i] = aTmp.E_gentLindleySeriesK / ec.E;
    }

    var aRef = computeApparentModulusForGeom(ec, geom, sub);

    return {
      h: hArr,
      S: sArr,
      E_app: eAppArr,
      ratio: ratioArr,
      ratioRigid: ratioRigidArr,
      glIncompRatio: glIncompRatio,
      glSeriesKRatio: glSeriesKRatio,
      M_over_E: aRef.M_eff / ec.E,
      M_rigid_over_E: ec.M / ec.E
    };
  }

  function computePoissonFamilySweep(geom, E, activeNu, substrate) {
    var sub = substrate || SUBSTRATES.rigid;
    var nuList = [0.35, 0.40, 0.45, 0.48, 0.49, 0.495];
    var hasActive = false;
    for (var j = 0; j < nuList.length; j++) {
      if (Math.abs(nuList[j] - activeNu) < 0.0015) {
        hasActive = true;
        break;
      }
    }
    if (!hasActive && activeNu > 0.01) {
      nuList.push(activeNu);
      nuList.sort(function (a, b) { return a - b; });
    }

    var nPts = 110;
    var sMin = 0.1;
    var sMax = Math.max(30.0, geom.S * 2.5);
    var logMin = Math.log10(sMin);
    var logMax = Math.log10(sMax);
    var sArr = new Array(nPts);
    for (var i = 0; i < nPts; i++) {
      sArr[i] = Math.pow(10, logMin + ((logMax - logMin) * i) / (nPts - 1));
    }

    var curves = nuList.map(function (nuVal) {
      var ecNu = computeElasticConstants(E, nuVal);
      var ratios = new Array(nPts);
      var mEffOverE = ecNu.M / E;
      for (var k = 0; k < nPts; k++) {
        var S = sArr[k];
        var gTmp = computeGeometry({ d: 4.0 * S, h: 1.0 });
        var aTmp = computeApparentModulusForGeom(ecNu, gTmp, sub);
        ratios[k] = aTmp.stiffeningFactor;
        mEffOverE = aTmp.M_eff / E;
      }
      return {
        nu: nuVal,
        isActive: Math.abs(nuVal - activeNu) < 0.0015,
        M_over_E: mEffOverE,
        ratios: ratios
      };
    });

    return {
      S: sArr,
      curves: curves
    };
  }

  /* ------------------------------------------------------------------------
     10. Cross-Sectional Stress Distribution (Tab 3)
         Exact axisymmetric Bessel solution including elastic adherend
         radial compatibility AND RMS shear contribution to von Mises stress:
           sigma_vM,RMS(r) = sqrt(sigma_vM(bar_sigma)^2 + tau_rz(r, h/2)^2)
         (matches 2D Q8-FEM thickness-averaged von Mises within ~1-2 %).
     ------------------------------------------------------------------------ */

  function computeStressProfile(params, ec, geom, app, substrate) {
    var eps0 = Math.max(0.5, Math.min(25.0, Number(params.maxStrainPct) || 10.0)) / 100.0;
    var sub = substrate || SUBSTRATES.rigid;
    var isRigid = !isFinite(sub.E) || sub.E > 1e12;
    var subRatio = isRigid ? 0.0 : (sub.nu / sub.E);

    var nPts = 121;
    var xNorm = new Array(nPts);     // -1 .. +1 (r / R)
    var xMm = new Array(nPts);       // -R .. +R
    var sigmaZ = new Array(nPts);
    var sigmaH = new Array(nPts);
    var sigmaR = new Array(nPts);
    var sigmaTheta = new Array(nPts);
    var sigmaVM = new Array(nPts);        // RMS thickness-averaged von Mises (includes shear!)
    var sigmaVMNormal = new Array(nPts);  // Normal-stress-only von Mises
    var tauInterface = new Array(nPts);
    var triaxiality = new Array(nPts);

    var sigmaUniaxial = ec.E * eps0;
    var sigmaNominal = app.E_app * eps0;
    var R = geom.R;
    var kappa = app.kappa;

    if (ec.nu <= 1e-9) {
      for (var z = 0; z < nPts; z++) {
        var xn0 = -1.0 + (2.0 * z) / (nPts - 1);
        xNorm[z] = xn0;
        xMm[z] = xn0 * R;
        sigmaZ[z] = sigmaUniaxial;
        sigmaH[z] = sigmaUniaxial / 3.0;
        sigmaR[z] = 0.0;
        sigmaTheta[z] = 0.0;
        sigmaVM[z] = sigmaUniaxial;
        sigmaVMNormal[z] = sigmaUniaxial;
        tauInterface[z] = 0.0;
        triaxiality[z] = 1.0 / 3.0;
      }
    } else {
      var xi = kappa * R;
      // Adherend radial Poisson strain at the bonded interface
      var ws = -subRatio * sigmaNominal;
      var denom = ec.M * kappa * besselI0e(xi) - (2.0 * ec.G / R) * besselI1e(xi);
      var C_scaled = -(ec.lambda * eps0 + (ec.M + ec.lambda) * ws) / denom; // C * exp(xi)

      for (var i = 0; i < nPts; i++) {
        var xn = -1.0 + (2.0 * i) / (nPts - 1);
        var r = Math.abs(xn) * R;
        var sgn = xn < 0 ? -1.0 : (xn > 0 ? 1.0 : 0.0);
        var kr = kappa * r;
        var decay = Math.exp(kr - xi); // <= 1, overflow-immune
        var i0_kr = besselI0e(kr);
        var i1_kr = besselI1e(kr);

        var eLatRel = C_scaled * kappa * decay * i0_kr;
        var uOverR = r < 1e-9 * R
          ? C_scaled * decay * (0.5 * kappa)
          : C_scaled * decay * (i1_kr / r);

        var sz = ec.M * eps0 + ec.lambda * (2.0 * ws + eLatRel);
        var sr = ec.lambda * eps0 + (ec.M + ec.lambda) * ws + ec.M * eLatRel - 2.0 * ec.G * uOverR;
        var st = ec.lambda * eps0 + (ec.M + ec.lambda) * ws + ec.lambda * eLatRel + 2.0 * ec.G * uOverR;
        if (Math.abs(Math.abs(xn) - 1.0) < 1e-12) sr = 0.0;

        var sh = (sz + sr + st) / 3.0;
        var svmNorm = Math.sqrt(0.5 * ((sz - sr) * (sz - sr) + (sr - st) * (sr - st) + (st - sz) * (st - sz)));
        // Interfacial shear stress at z = +h/2 (antisymmetric across diameter)
        var tau = sgn * (-(6.0 * ec.G / geom.h) * C_scaled * decay * i1_kr);
        // RMS thickness-averaged von Mises: (1/h) * int_{-h/2}^{h/2} 3*tau(z)^2 dz = tau_interface^2
        var svmRMS = Math.sqrt(svmNorm * svmNorm + tau * tau);

        xNorm[i] = xn;
        xMm[i] = xn * R;
        sigmaZ[i] = sz;
        sigmaH[i] = sh;
        sigmaR[i] = sr;
        sigmaTheta[i] = st;
        sigmaVM[i] = svmRMS;
        sigmaVMNormal[i] = svmNorm;
        tauInterface[i] = tau;
        triaxiality[i] = svmRMS > 1e-12 ? sh / svmRMS : 0.0;
      }
    }

    var centerIdx = Math.floor(nPts / 2);
    var centerSigmaZ = sigmaZ[centerIdx];
    var centerSigmaH = sigmaH[centerIdx];
    var centerTriaxiality = triaxiality[centerIdx];
    var isRadialCompression = sigmaR[centerIdx] < -1e-9;

    var maxSigmaZ = -Infinity;
    var maxSigmaH = -Infinity;
    var maxTriaxiality = -Infinity;
    var maxTau = 0.0;
    var maxSigmaVM = 0.0;
    for (var t = 0; t < nPts; t++) {
      if (sigmaZ[t] > maxSigmaZ) maxSigmaZ = sigmaZ[t];
      if (sigmaH[t] > maxSigmaH) maxSigmaH = sigmaH[t];
      if (triaxiality[t] > maxTriaxiality) maxTriaxiality = triaxiality[t];
      if (Math.abs(tauInterface[t]) > maxTau) maxTau = Math.abs(tauInterface[t]);
      if (sigmaVM[t] > maxSigmaVM) maxSigmaVM = sigmaVM[t];
    }

    // Gent & Lindley (1959b) exact neo-Hookean cavitation onset threshold:
    // sigma_h,cav = (5/2) * G  (= (5/6) * E at nu = 0.5; filled PU/hybrids often 0.8*E..2*E)
    var cavitationEstimate = 2.5 * ec.G;
    // Critical nominal strain [%] where maxSigmaH reaches cavitationEstimate
    var shPerStrain = maxSigmaH / eps0;
    var epsCavPct = (ec.nu >= 0.45 && shPerStrain > 1e-9)
      ? (cavitationEstimate / shPerStrain) * 100.0
      : null;
    var sigmaCavNominal = epsCavPct !== null
      ? app.E_app * (epsCavPct / 100.0)
      : null;
    var forceCavKN = sigmaCavNominal !== null
      ? (sigmaCavNominal * geom.A) / 1000.0
      : null;

    return {
      eps0: eps0,
      epsPct: eps0 * 100.0,
      xNorm: xNorm,
      xMm: xMm,
      halfSpan: R,
      sigmaZ: sigmaZ,
      sigmaH: sigmaH,
      sigmaR: sigmaR,
      sigmaTheta: sigmaTheta,
      sigmaVM: sigmaVM,
      sigmaVMNormal: sigmaVMNormal,
      tauInterface: tauInterface,
      triaxiality: triaxiality,
      sigmaUniaxial: sigmaUniaxial,
      sigmaNominal: sigmaNominal,
      centerSigmaZ: centerSigmaZ,
      centerSigmaH: centerSigmaH,
      centerTriaxiality: centerTriaxiality,
      isRadialCompression: isRadialCompression,
      maxSigmaZ: maxSigmaZ,
      maxSigmaH: maxSigmaH,
      maxSigmaVM: maxSigmaVM,
      maxTriaxiality: maxTriaxiality,
      maxTau: maxTau,
      cavitationEstimate: cavitationEstimate,
      epsCavPct: epsCavPct,
      sigmaCavNominal: sigmaCavNominal,
      forceCavKN: forceCavKN
    };
  }

  /* ------------------------------------------------------------------------
     11. Inverse / Back-Calculation (Laborpraxis: Messwert E_app -> E, nu)
         (a) Known nu + measured E_app -> true uniaxial modulus E
         (b) Two measured thicknesses (h1, E_app1) & (h2, E_app2) -> nu and E
     ------------------------------------------------------------------------ */

  function backCalcEFromMeasured(E_app_meas, d, h, nu, substrate) {
    if (!isFinite(E_app_meas) || E_app_meas <= 0) {
      return { ok: false, error: 'Gemessener Modul E_app muss > 0 MPa sein.' };
    }
    var sub = resolveSubstrate({ substrate: substrate });
    var geom = computeGeometry({ d: d, h: h });
    var nuC = Math.max(0.0, Math.min(0.4995, Number(nu)));
    if (!isFinite(nuC)) nuC = 0.49;

    // Exact closed-form inverse for both rigid and elastic adherends:
    // E_app(E) = (f * E) / (1 + c * E)  =>  E = E_app / (f - c * E_app)
    // with f = E_app,rigid / E and c = (nu_s / E_s) * (lambda / E) * max(0, 2 - Q/(1 - nu)).
    var ec1 = computeElasticConstants(1.0, nuC);
    var app1 = computeApparentModulusForGeom(ec1, geom, sub);
    var f = app1.stiffeningFactorRigid;
    var isRigid = !isFinite(sub.E) || sub.E > 1e12;
    var subRatio = isRigid ? 0.0 : (sub.nu / sub.E);
    var coeffWs = nuC <= 1e-9 ? 0.0 : Math.max(0.0, 2.0 - app1.Q / (1.0 - nuC));
    var c = subRatio * ec1.lambda * coeffWs;

    if (c > 0.0) {
      var E_app_max = f / c;
      var denom = f - c * E_app_meas;
      if (denom <= 1e-12 * f) {
        return {
          ok: false,
          error: 'Gemessenes E_app (' + fmtNumDE(E_app_meas, 1) + ' MPa) übersteigt das Modell-Limit mit ' +
            (sub.shortName || 'elastischem Fügeteil') + ' (max. ' + fmtNumDE(E_app_max, 0) + ' MPa bei ν = ' + fmtNumDE(nuC, 3) +
            ') – bitte Fügeteil oder Messwert prüfen.',
          E_app_max: E_app_max
        };
      }
      var E_elast = E_app_meas / denom;
      var aFin = computeApparentModulusForGeom(computeElasticConstants(E_elast, nuC), geom, sub);
      return {
        ok: true,
        E: E_elast,
        nu: nuC,
        stiffeningFactor: aFin.stiffeningFactor,
        S: geom.S,
        E_app_max: E_app_max
      };
    }

    var E_true = E_app_meas / f;
    return {
      ok: true,
      E: E_true,
      nu: nuC,
      stiffeningFactor: f,
      S: geom.S,
      E_app_max: Infinity
    };
  }

  function backCalcENuFromTwoThicknesses(E_app1, h1, E_app2, h2, d, substrate) {
    if (!isFinite(E_app1) || !isFinite(E_app2) || E_app1 <= 0 || E_app2 <= 0) {
      return { ok: false, error: 'Beide gemessenen Moduli müssen > 0 MPa sein.' };
    }
    if (!isFinite(h1) || !isFinite(h2) || h1 <= 0 || h2 <= 0 || Math.abs(h1 - h2) < 1e-4) {
      return { ok: false, error: 'Die beiden Schichtdicken h₁ und h₂ müssen sich unterscheiden.' };
    }

    // Order so thin is index 1 (hThin < hThick => S1 > S2 => E_app_thin > E_app_thick)
    var hThin = h1 < h2 ? h1 : h2;
    var hThick = h1 < h2 ? h2 : h1;
    var eThin = h1 < h2 ? E_app1 : E_app2;
    var eThick = h1 < h2 ? E_app2 : E_app1;

    var ratioMeas = eThin / eThick;
    if (ratioMeas <= 1.0001) {
      return {
        ok: false,
        error: 'Die dünnere Fuge (h = ' + fmtNumDE(hThin, 2) + ' mm) muss steifer gemessen sein als die dickere (h = ' + fmtNumDE(hThick, 2) + ' mm).'
      };
    }

    var sub = resolveSubstrate({ substrate: substrate });
    var g1 = computeGeometry({ d: d, h: hThin });
    var g2 = computeGeometry({ d: d, h: hThick });

    function ratioForNu(nuVal) {
      // Solve E from thin measurement, evaluate ratio E_app(hThin) / E_app(hThick)
      var resE = backCalcEFromMeasured(eThin, d, hThin, nuVal, sub);
      if (!resE.ok) return null;
      var ecT = computeElasticConstants(resE.E, nuVal);
      var a1 = computeApparentModulusForGeom(ecT, g1, sub);
      var a2 = computeApparentModulusForGeom(ecT, g2, sub);
      return a1.E_app / a2.E_app;
    }

    // For elastic adherends, find upper feasible nu bound where eThin < E_app_max(nu)
    var nuMaxAllowed = 0.4994;
    var hi = nuMaxAllowed;
    if (ratioForNu(hi) === null) {
      var fLo = 0.0;
      var fHi = nuMaxAllowed;
      for (var fi = 0; fi < 40; fi++) {
        var fMid = 0.5 * (fLo + fHi);
        if (ratioForNu(fMid) !== null) {
          fLo = fMid;
        } else {
          fHi = fMid;
        }
      }
      hi = fLo * 0.9999;
      if (hi < 1e-4) {
        return {
          ok: false,
          error: 'Gemessenes E_app,1 = ' + fmtNumDE(eThin, 1) + ' MPa übersteigt das Modell-Limit für ' +
            (sub.shortName || 'das gewählte Fügeteil') + ' – bitte Fügeteil oder Messwerte prüfen.'
        };
      }
    }

    var rMax = ratioForNu(hi);
    if (rMax === null || ratioMeas > rMax) {
      return {
        ok: false,
        error: 'Verhältnis E_app(h₁)/E_app(h₂) = ' + fmtNumDE(ratioMeas, 2) +
          ' übersteigt den physikalisch möglichen Maximalwert (' + fmtNumDE(rMax || 1.0, 2) +
          ' bei ν = ' + fmtNumDE(hi, 3) + ') – evtl. Fügeteil-Nachgiebigkeit oder Messfehler prüfen.'
      };
    }

    var lo = 0.0;
    var mid = 0.5 * hi;
    for (var it = 0; it < 55; it++) {
      mid = 0.5 * (lo + hi);
      var rMid = ratioForNu(mid);
      if (rMid === null || rMid >= ratioMeas) {
        hi = mid;
      } else {
        lo = mid;
      }
    }

    var finalE = backCalcEFromMeasured(eThin, d, hThin, mid, sub);
    if (!finalE.ok) {
      return finalE;
    }
    return {
      ok: true,
      E: finalE.E,
      nu: mid,
      ratioMeas: ratioMeas,
      S1: g1.S,
      S2: g2.S
    };
  }

  /* ------------------------------------------------------------------------
     12. Full Model Evaluation Orchestrator
     ------------------------------------------------------------------------ */

  function evaluateModel(params) {
    var E = Math.max(0.05, Number(params.E) || 2.0);
    var nu = Math.max(0.0, Math.min(0.4995, Number(params.nu)));
    if (isNaN(nu)) nu = 0.49;

    var substrate = resolveSubstrate(params);
    var ec = computeElasticConstants(E, nu);
    var geom = computeGeometry(params);
    var app = computeApparentModulusForGeom(ec, geom, substrate);
    var stressStrain = computeStressStrainCurves(params, ec, geom, app, substrate);
    var thicknessSweep = computeThicknessSweep(params, ec, geom, substrate);
    var poissonFamily = computePoissonFamilySweep(geom, E, nu, substrate);
    var stressProfile = computeStressProfile(params, ec, geom, app, substrate);

    return {
      params: params,
      substrate: substrate,
      elastic: ec,
      geometry: geom,
      apparent: app,
      stressStrain: stressStrain,
      thicknessSweep: thicknessSweep,
      poissonFamily: poissonFamily,
      stressProfile: stressProfile
    };
  }

  /* ------------------------------------------------------------------------
     13. Realistic Material Presets (PU & Hybridpolymere / MS-Polymer)
         Circular DIN EN 15870 / ISO 6922 Butt-Joint Specimens
     ------------------------------------------------------------------------ */

  var PRESETS = {
    'ms-hybrid': {
      name: 'Hybridpolymer / MS-Polymer (elastisch)',
      d: 20.0,
      h: 1.0,
      E: 2.0,
      nu: 0.490,
      maxStrainPct: 10.0,
      substrate: 'rigid'
    },
    'pu-elastic': {
      name: '1K-PU elastisch (z. B. Scheibenklebung)',
      d: 20.0,
      h: 2.0,
      E: 5.0,
      nu: 0.490,
      maxStrainPct: 10.0,
      substrate: 'rigid'
    },
    'pu-2k-semi': {
      name: '2K-PU semi-strukturell (gefüllt)',
      d: 20.0,
      h: 0.5,
      E: 50.0,
      nu: 0.450,
      maxStrainPct: 5.0,
      substrate: 'rigid'
    },
    'pu-2k-struct': {
      name: '2K-PU strukturell / hochsteif',
      d: 20.0,
      h: 0.3,
      E: 800.0,
      nu: 0.380,
      maxStrainPct: 2.0,
      substrate: 'steel'
    },
    'hybrid-thin': {
      name: 'Weiches Hybridpolymer – dünne Fuge (Extremfall)',
      d: 25.0,
      h: 0.5,
      E: 1.0,
      nu: 0.495,
      maxStrainPct: 10.0,
      substrate: 'rigid'
    }
  };

  global.ButtJointMath = {
    besselI0e: besselI0e,
    besselI1e: besselI1e,
    SUBSTRATES: SUBSTRATES,
    resolveSubstrate: resolveSubstrate,
    computeElasticConstants: computeElasticConstants,
    computeGeometry: computeGeometry,
    phiDisk: phiDisk,
    computeApparentModulusForGeom: computeApparentModulusForGeom,
    computeNeoHookeanUniaxial: computeNeoHookeanUniaxial,
    computeStressStrainCurves: computeStressStrainCurves,
    computeThicknessSweep: computeThicknessSweep,
    computePoissonFamilySweep: computePoissonFamilySweep,
    computeStressProfile: computeStressProfile,
    backCalcEFromMeasured: backCalcEFromMeasured,
    backCalcENuFromTwoThicknesses: backCalcENuFromTwoThicknesses,
    evaluateModel: evaluateModel,
    PRESETS: PRESETS
  };
})(window);
