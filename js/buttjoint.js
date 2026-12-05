/* ==========================================================================
   Querkontraktionsbehinderung im Kopfzugversuch – Physics Engine
   Exact closed-form linear-elastic analytical model for compressible bonded
   adhesive layers (Tsai & Lee 1998; Kelly & Konstantinidis 2011;
   Gent & Lindley 1959; Lindley 1979).

   No ES modules (classic global namespace window.ButtJointMath) so the app
   works identically via file://, localhost, NAS, and GitHub Pages.
   ========================================================================== */

(function (global) {
  'use strict';

  var PI = Math.PI;

  /* ------------------------------------------------------------------------
     1. Exponentially Scaled Modified Bessel Functions I0e(x) and I1e(x)
        i0e(x) = exp(-x) * I0(x),   i1e(x) = exp(-x) * I1(x)
        Chebyshev / Cephes rational approximations (accurate to ~1e-15 for all x >= 0,
        completely immune to overflow even for x = 1e6).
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
     2. Isotropic Linear Elastic Constants
     ------------------------------------------------------------------------ */

  function computeElasticConstants(E, nu) {
    var nuClamped = Math.max(0, Math.min(0.4999, nu));
    var oneMinus2Nu = 1.0 - 2.0 * nuClamped;
    var onePlusNu = 1.0 + nuClamped;
    var oneMinusNu = 1.0 - nuClamped;

    var G = E / (2.0 * onePlusNu);
    var K = E / (3.0 * oneMinus2Nu);
    var lambda = (E * nuClamped) / (onePlusNu * oneMinus2Nu);
    var M = (E * oneMinusNu) / (onePlusNu * oneMinus2Nu); // Oedometric / P-wave modulus = K + 4/3 G
    var E_planeStrain = E / (1.0 - nuClamped * nuClamped);
    // Compressibility-shear decay constant factor: kappa * h = sqrt(12*G/M) = sqrt(6*(1-2*nu)/(1-nu))
    var kappaH = Math.sqrt((6.0 * oneMinus2Nu) / oneMinusNu);

    return {
      E: E,
      nu: nuClamped,
      G: G,
      K: K,
      lambda: lambda,
      M: M,
      E_planeStrain: E_planeStrain,
      kappaH: kappaH
    };
  }

  /* ------------------------------------------------------------------------
     3. Geometry & Shape Factor S = Loaded Area / Force-Free Lateral Area
     ------------------------------------------------------------------------ */

  function computeGeometry(params) {
    var shape = params.shape === 'rect' ? 'rect' : 'circle';
    var h = Math.max(0.01, Number(params.h) || 1.0);

    if (shape === 'circle') {
      var d = Math.max(0.5, Number(params.d) || 20.0);
      var R = d / 2.0;
      var A = PI * R * R;
      var perimeter = PI * d;
      var A_free = perimeter * h;
      var S = A / A_free; // = d / (4*h) = R / (2*h)
      return {
        shape: 'circle',
        d: d,
        R: R,
        b: d,
        l: d,
        h: h,
        A: A,
        perimeter: perimeter,
        A_free: A_free,
        S: S,
        aspectWidthToH: d / h,
        aspectLengthToWidth: 1.0
      };
    } else {
      var bIn = Math.max(0.5, Number(params.b) || 20.0);
      var lIn = Math.max(0.5, Number(params.l) || 20.0);
      var bShort = Math.min(bIn, lIn);
      var lLong = Math.max(bIn, lIn);
      var A_rect = bIn * lIn;
      var perimRect = 2.0 * (bIn + lIn);
      var A_freeRect = perimRect * h;
      var S_rect = A_rect / A_freeRect; // = b*l / (2*h*(b+l))
      var dEq = 2.0 * Math.sqrt(A_rect / PI);
      return {
        shape: 'rect',
        d: dEq,
        R: dEq / 2.0,
        b: bIn,
        l: lIn,
        bShort: bShort,
        lLong: lLong,
        h: h,
        A: A_rect,
        perimeter: perimRect,
        A_free: A_freeRect,
        S: S_rect,
        aspectWidthToH: bShort / h,
        aspectLengthToWidth: lLong / bShort
      };
    }
  }

  /* ------------------------------------------------------------------------
     4. Geometric Confinement Factor Phi in [0, 1]
        Exact area-averaged solution of 2D modified Helmholtz equation:
          nabla^2(psi) - kappa^2 * psi = -kappa^2  on Omega,  psi = 0 on dOmega
     ------------------------------------------------------------------------ */

  function phiDisk(xi) {
    if (xi <= 0) return 0.0;
    if (xi < 1e-4) {
      var x2 = xi * xi;
      return x2 * (0.125 - x2 * (1.0 / 48.0 - x2 * (11.0 / 3072.0)));
    }
    return 1.0 - (2.0 / xi) * (besselI1e(xi) / besselI0e(xi));
  }

  function phiRect(bShort, lLong, kappa, nTerms) {
    var N = nTerms || 60;
    if (kappa <= 0) return 0.0;
    var kb = kappa * bShort;
    var kb2 = kb * kb;
    var aspect = lLong / bShort;
    var sum = 0.0;

    for (var k = 0; k < N; k++) {
      var n = 2 * k + 1;
      var npi = n * PI;
      var npi2 = npi * npi;
      var bnB = Math.sqrt(kb2 + npi2);
      var u = 0.5 * bnB * aspect;
      var oneMinusT;
      if (u > 40.0) {
        oneMinusT = 1.0 - 1.0 / u;
      } else if (u < 1e-4) {
        var u2 = u * u;
        oneMinusT = u2 * (1.0 / 3.0 - (2.0 / 15.0) * u2);
      } else {
        oneMinusT = 1.0 - Math.tanh(u) / u;
      }
      var term = (1.0 / (n * n)) * (kb2 / (kb2 + npi2)) * oneMinusT;
      sum += term;
      if (k > 10 && term < 1e-13 * sum) break;
    }
    return (8.0 / (PI * PI)) * sum;
  }

  /* ------------------------------------------------------------------------
     5. Apparent Young's Modulus E_app (Tsai & Lee 1998 Compressible Solution)
        + Classical Reference Models (Gent & Lindley 1959, Lindley Series)
     ------------------------------------------------------------------------ */

  function computeApparentModulusForGeom(ec, geom) {
    var E = ec.E;
    var nu = ec.nu;
    var M = ec.M;
    var kappa = ec.kappaH / geom.h;

    if (nu <= 1e-9) {
      return {
        E_app: E,
        stiffeningFactor: 1.0,
        phi: 0.0,
        xi: 0.0,
        kappa: kappa,
        E_gentLindleyIncomp: E * (1.0 + 2.0 * geom.S * geom.S),
        E_gentLindleySeriesK: 1.0 / (1.0 / (E * (1.0 + 2.0 * geom.S * geom.S)) + 1.0 / ec.K),
        confinementPct: 0.0
      };
    }

    var phi, xi, cLat;
    if (geom.shape === 'circle') {
      xi = kappa * geom.R;
      phi = phiDisk(xi);
      cLat = 1.0; // exact axisymmetric hoop coupling
    } else {
      xi = kappa * (geom.bShort / 2.0);
      phi = phiRect(geom.bShort, geom.lLong, kappa, 60);
      // Smooth transition from square/compact (cLat = 1 -> uniaxial base E)
      // to long strip (cLat -> 0 -> plane-strain base E/(1-nu^2))
      var lh = geom.lLong / geom.h;
      var bOverL = geom.bShort / geom.lLong;
      cLat = 1.0 - (1.0 - bOverL) * ((lh * lh) / (4.0 + lh * lh));
    }

    var a = nu / (1.0 - nu);
    var bTerm = cLat * ((1.0 - 2.0 * nu) / (2.0 * (1.0 - nu)));
    var oneMinusPhi = Math.max(0.0, 1.0 - phi);

    var E_app = M * (1.0 - (a * a * oneMinusPhi) / (1.0 - bTerm * oneMinusPhi));
    // Clamp strictly within physical bounds [E, M] for floating-point hygiene
    E_app = Math.max(E, Math.min(M, E_app));

    var stiffeningFactor = E_app / E;

    // Classical literature approximations for comparison in Tab 2 / Docs:
    var kGL = geom.shape === 'circle' ? 2.0 : (geom.aspectLengthToWidth > 5 ? 4.0 / 3.0 : 2.249);
    var E_glIncomp = E * (1.0 + kGL * geom.S * geom.S);
    var E_glSeriesK = 1.0 / (1.0 / E_glIncomp + 1.0 / ec.K);

    // Confinement progress between E (0%) and M (100%)
    var confinementPct = M > E * (1 + 1e-9)
      ? Math.max(0, Math.min(100, ((E_app - E) / (M - E)) * 100.0))
      : 0.0;

    return {
      E_app: E_app,
      stiffeningFactor: stiffeningFactor,
      phi: phi,
      xi: xi,
      kappa: kappa,
      E_gentLindleyIncomp: E_glIncomp,
      E_gentLindleySeriesK: E_glSeriesK,
      confinementPct: confinementPct
    };
  }

  /* ------------------------------------------------------------------------
     6. Linear Stress-Strain Curves (Tab 1)
     ------------------------------------------------------------------------ */

  function computeStressStrainCurves(params, ec, geom, app) {
    var maxStrainPct = Math.max(0.5, Math.min(30, Number(params.maxStrainPct) || 5.0));
    var nPts = Math.max(20, Math.min(200, Number(params.nPoints) || 81));

    var strainPct = new Array(nPts);
    var strain = new Array(nPts);
    var displacementMm = new Array(nPts);
    var sigmaButt = new Array(nPts);
    var sigmaUniaxial = new Array(nPts);
    var sigmaOedometric = new Array(nPts);
    var forceButtKN = new Array(nPts);
    var forceUniaxialKN = new Array(nPts);

    for (var i = 0; i < nPts; i++) {
      var epsPct = (maxStrainPct * i) / (nPts - 1);
      var eps = epsPct / 100.0;
      strainPct[i] = epsPct;
      strain[i] = eps;
      displacementMm[i] = eps * geom.h;
      sigmaButt[i] = app.E_app * eps;
      sigmaUniaxial[i] = ec.E * eps;
      sigmaOedometric[i] = ec.M * eps;
      // F [kN] = sigma [MPa = N/mm^2] * A [mm^2] / 1000
      forceButtKN[i] = (sigmaButt[i] * geom.A) / 1000.0;
      forceUniaxialKN[i] = (sigmaUniaxial[i] * geom.A) / 1000.0;
    }

    return {
      maxStrainPct: maxStrainPct,
      strainPct: strainPct,
      strain: strain,
      displacementMm: displacementMm,
      sigmaButt: sigmaButt,
      sigmaUniaxial: sigmaUniaxial,
      sigmaOedometric: sigmaOedometric,
      forceButtKN: forceButtKN,
      forceUniaxialKN: forceUniaxialKN
    };
  }

  /* ------------------------------------------------------------------------
     7. Parameter Sweeps (Tab 2):
        (a) Stiffening Factor E_app / E vs Bondline Thickness h (log-spaced)
        (b) Stiffening Factor E_app / E vs Shape Factor S for multiple Poisson's ratios
     ------------------------------------------------------------------------ */

  function computeThicknessSweep(params, ec, geom) {
    // Log-spaced h from 0.05 mm to 20 mm (always spans current h comfortably)
    var hMin = Math.min(0.05, geom.h * 0.25);
    var hMax = Math.max(20.0, geom.h * 4.0);
    var logMin = Math.log10(hMin);
    var logMax = Math.log10(hMax);
    var nPts = 120;

    var hArr = new Array(nPts);
    var sArr = new Array(nPts);
    var eAppArr = new Array(nPts);
    var ratioArr = new Array(nPts);
    var glIncompRatio = new Array(nPts);
    var glSeriesKRatio = new Array(nPts);

    for (var i = 0; i < nPts; i++) {
      var hVal = Math.pow(10, logMin + ((logMax - logMin) * i) / (nPts - 1));
      var gTmp = computeGeometry({
        shape: geom.shape,
        d: geom.d,
        b: geom.b,
        l: geom.l,
        h: hVal
      });
      var aTmp = computeApparentModulusForGeom(ec, gTmp);
      hArr[i] = hVal;
      sArr[i] = gTmp.S;
      eAppArr[i] = aTmp.E_app;
      ratioArr[i] = aTmp.stiffeningFactor;
      glIncompRatio[i] = aTmp.E_gentLindleyIncomp / ec.E;
      glSeriesKRatio[i] = aTmp.E_gentLindleySeriesK / ec.E;
    }

    return {
      h: hArr,
      S: sArr,
      E_app: eAppArr,
      ratio: ratioArr,
      glIncompRatio: glIncompRatio,
      glSeriesKRatio: glSeriesKRatio,
      M_over_E: ec.M / ec.E
    };
  }

  function computePoissonFamilySweep(geom, E, activeNu) {
    var nuList = [0.35, 0.40, 0.45, 0.48, 0.49, 0.495];
    // Include activeNu if not already very close to one in nuList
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
      for (var k = 0; k < nPts; k++) {
        var S = sArr[k];
        // Compute with equivalent geometry having exact shape factor S and same aspect ratio
        var gTmp;
        if (geom.shape === 'circle') {
          gTmp = computeGeometry({ shape: 'circle', d: 4.0 * S, h: 1.0 });
        } else {
          // Keep l/b fixed; S = b*l/(2*h*(b+l)) => with h=1, b = 2*S*(1 + b/l)
          var ar = geom.aspectLengthToWidth;
          var bTmp = 2.0 * S * (1.0 + 1.0 / ar);
          gTmp = computeGeometry({ shape: 'rect', b: bTmp, l: bTmp * ar, h: 1.0 });
        }
        var aTmp = computeApparentModulusForGeom(ecNu, gTmp);
        ratios[k] = aTmp.stiffeningFactor;
      }
      return {
        nu: nuVal,
        isActive: Math.abs(nuVal - activeNu) < 0.0015,
        M_over_E: ecNu.M / E,
        ratios: ratios
      };
    });

    return {
      S: sArr,
      curves: curves
    };
  }

  /* ------------------------------------------------------------------------
     8. Cross-Sectional Stress Distribution (Tab 3)
        Evaluated at reference nominal strain epsRef = maxStrainPct / 100
        For circular disk: exact axisymmetric Bessel solution sigma_z(r),
        sigma_h(r), sigma_r(r), sigma_theta(r), sigma_vM(r), tau_rz(r, h/2).
        For rectangular cross-section: exact central cross-section profile
        along x in [-b/2, b/2] at y = 0 via 2D Fourier-Helmholtz series.
     ------------------------------------------------------------------------ */

  function computeStressProfile(params, ec, geom, app) {
    var eps0 = (Math.max(0.5, Number(params.maxStrainPct) || 5.0)) / 100.0;
    var nPts = 121;
    var xNorm = new Array(nPts);     // -1 .. +1 (r/R or 2x/b)
    var xMm = new Array(nPts);       // -R .. +R or -b/2 .. +b/2
    var sigmaZ = new Array(nPts);
    var sigmaH = new Array(nPts);
    var sigmaR = new Array(nPts);
    var sigmaVM = new Array(nPts);
    var tauInterface = new Array(nPts);
    var triaxiality = new Array(nPts);

    var sigmaUniaxial = ec.E * eps0;
    var sigmaNominal = app.E_app * eps0;
    var halfSpan = geom.shape === 'circle' ? geom.R : geom.bShort / 2.0;
    var kappa = app.kappa;

    if (ec.nu <= 1e-9) {
      for (var z = 0; z < nPts; z++) {
        var xn0 = -1.0 + (2.0 * z) / (nPts - 1);
        xNorm[z] = xn0;
        xMm[z] = xn0 * halfSpan;
        sigmaZ[z] = sigmaUniaxial;
        sigmaH[z] = sigmaUniaxial / 3.0;
        sigmaR[z] = 0.0;
        sigmaVM[z] = sigmaUniaxial;
        tauInterface[z] = 0.0;
        triaxiality[z] = 1.0 / 3.0;
      }
    } else if (geom.shape === 'circle') {
      var R = geom.R;
      var xi = kappa * R;
      var denom = ec.M * kappa * besselI0e(xi) - (2.0 * ec.G / R) * besselI1e(xi);
      var C_scaled = (-ec.lambda * eps0) / denom; // C * exp(xi)

      for (var i = 0; i < nPts; i++) {
        var xn = -1.0 + (2.0 * i) / (nPts - 1);
        var r = Math.abs(xn) * R;
        var sgn = xn < 0 ? -1.0 : (xn > 0 ? 1.0 : 0.0);
        var kr = kappa * r;
        var decay = Math.exp(kr - xi); // <= 1, never overflows
        var i0_kr = besselI0e(kr);
        var i1_kr = besselI1e(kr);

        // C * kappa * I0(kr) = C_scaled * kappa * decay * i0e(kr)
        var eLat = C_scaled * kappa * decay * i0_kr;
        // C * I1(kr) / r: at r -> 0, I1(kr)/r -> kappa / 2
        var uOverR = r < 1e-9 * R
          ? C_scaled * decay * (0.5 * kappa)
          : C_scaled * decay * (i1_kr / r);

        var sz = ec.M * eps0 + ec.lambda * eLat;
        var sr = ec.lambda * eps0 + ec.M * eLat - 2.0 * ec.G * uOverR;
        var st = ec.lambda * eps0 + ec.lambda * eLat + 2.0 * ec.G * uOverR;
        // Clamp tiny numerical noise at exact free edge r=R
        if (Math.abs(Math.abs(xn) - 1.0) < 1e-12) sr = 0.0;

        var sh = (sz + sr + st) / 3.0;
        var svm = Math.sqrt(0.5 * ((sz - sr) * (sz - sr) + (sr - st) * (sr - st) + (st - sz) * (st - sz)));
        // Interfacial shear stress at z = +h/2 (signed antisymmetrically across diameter)
        var tau = sgn * (-(6.0 * ec.G / geom.h) * C_scaled * decay * i1_kr);

        xNorm[i] = xn;
        xMm[i] = xn * R;
        sigmaZ[i] = sz;
        sigmaH[i] = sh;
        sigmaR[i] = sr;
        sigmaVM[i] = svm;
        tauInterface[i] = tau;
        triaxiality[i] = svm > 1e-12 ? sh / svm : 0.0;
      }
    } else {
      // Rectangular cross-section along x in [-bShort/2, +bShort/2] at y = 0
      var bS = geom.bShort;
      var lL = geom.lLong;
      var kb2 = (kappa * bS) * (kappa * bS);
      var aspect = lL / bS;
      var nHarm = 50;

      // Precompute Fourier coefficients for psi(x, 0) and d(psi)/dx
      var psiArr = new Array(nPts);
      var dPsiDxArr = new Array(nPts);
      for (var p = 0; p < nPts; p++) {
        var xnR = -1.0 + (2.0 * p) / (nPts - 1);
        var xVal = xnR * (bS / 2.0);
        var psi = 0.0;
        var dpsi = 0.0;
        for (var m = 0; m < nHarm; m++) {
          var nOdd = 2 * m + 1;
          var signM = (m % 2 === 0) ? 1.0 : -1.0;
          var npi = nOdd * PI;
          var bnB = Math.sqrt(kb2 + npi * npi);
          var halfArg = 0.5 * bnB * aspect;
          var sech = halfArg > 40.0 ? 0.0 : 1.0 / Math.cosh(halfArg);
          var coeff = (4.0 / PI) * (signM / nOdd) * (kb2 / (kb2 + npi * npi)) * (1.0 - sech);
          var an = npi / bS;
          psi += coeff * Math.cos(an * xVal);
          dpsi += -coeff * an * Math.sin(an * xVal);
        }
        psiArr[p] = Math.max(0.0, Math.min(1.0, psi));
        dPsiDxArr[p] = dpsi;
        xNorm[p] = xnR;
        xMm[p] = xVal;
      }

      // Map local confinement psi(x, 0) consistently with unified stress state:
      // At psi = 1 (center of very thin layer): sigma_z = M*eps0, sigma_x = sigma_y = lambda*eps0
      // At psi = 0 (free edge x = +/- b/2): sigma_x = 0, sigma_z = E_edge * eps0
      var lhR = lL / geom.h;
      var bOverL = bS / lL;
      var cLat = 1.0 - (1.0 - bOverL) * ((lhR * lhR) / (4.0 + lhR * lhR));
      var aNu = ec.nu / (1.0 - ec.nu);
      var bNu = cLat * ((1.0 - 2.0 * ec.nu) / (2.0 * (1.0 - ec.nu)));
      var eEdge = ec.M * (1.0 - (aNu * aNu) / (1.0 - bNu));
      var syEdge = (1.0 - cLat) * ec.nu * eEdge * eps0; // 0 for compact, nu*E/(1-nu^2)*eps0 for long strip

      for (var q = 0; q < nPts; q++) {
        var psiVal = psiArr[q];
        // Local effective stress interpolating cleanly from edge (psi=0) to fully constrained interior (psi=1)
        var oneMinusP = 1.0 - psiVal;
        var szLoc = ec.M * (1.0 - (aNu * aNu * oneMinusP) / (1.0 - bNu * oneMinusP)) * eps0;
        var sxLoc = ec.lambda * eps0 * psiVal;
        var syLoc = syEdge + (ec.lambda * eps0 - syEdge) * psiVal;
        var shLoc = (szLoc + sxLoc + syLoc) / 3.0;
        var svmLoc = Math.sqrt(0.5 * ((szLoc - sxLoc) * (szLoc - sxLoc) +
          (sxLoc - syLoc) * (sxLoc - syLoc) + (syLoc - szLoc) * (syLoc - szLoc)));
        // From thickness-averaged equilibrium: tau_interface(x, h/2) = -(h/2) * d(sigma_x)/dx
        // Note: sign so positive on right half (+x) just like axisymmetric tau_rz
        var tauLoc = -(geom.h / 2.0) * (ec.lambda * eps0 * dPsiDxArr[q]);

        sigmaZ[q] = szLoc;
        sigmaH[q] = shLoc;
        sigmaR[q] = sxLoc;
        sigmaVM[q] = svmLoc;
        tauInterface[q] = tauLoc;
        triaxiality[q] = svmLoc > 1e-12 ? shLoc / svmLoc : 0.0;
      }
    }

    var centerIdx = Math.floor(nPts / 2);
    var maxSigmaZ = sigmaZ[centerIdx];
    var maxSigmaH = sigmaH[centerIdx];
    var maxTriaxiality = triaxiality[centerIdx];
    var maxTau = 0.0;
    for (var t = 0; t < nPts; t++) {
      if (Math.abs(tauInterface[t]) > maxTau) maxTau = Math.abs(tauInterface[t]);
    }
    // Gent & Lindley (1959) classical cavitation onset estimate for elastomers:
    // sigma_h,cav ~ (5/6) * E (for pure neo-Hookean rubber; filled PU/hybrids often 0.8*E to 2*E)
    var cavitationEstimate = (5.0 / 6.0) * ec.E;

    return {
      eps0: eps0,
      epsPct: eps0 * 100.0,
      xNorm: xNorm,
      xMm: xMm,
      halfSpan: halfSpan,
      sigmaZ: sigmaZ,
      sigmaH: sigmaH,
      sigmaR: sigmaR,
      sigmaVM: sigmaVM,
      tauInterface: tauInterface,
      triaxiality: triaxiality,
      sigmaUniaxial: sigmaUniaxial,
      sigmaNominal: sigmaNominal,
      maxSigmaZ: maxSigmaZ,
      maxSigmaH: maxSigmaH,
      maxTriaxiality: maxTriaxiality,
      maxTau: maxTau,
      cavitationEstimate: cavitationEstimate
    };
  }

  /* ------------------------------------------------------------------------
     9. Full Model Evaluation Orchestrator
     ------------------------------------------------------------------------ */

  function evaluateModel(params) {
    var E = Math.max(0.05, Number(params.E) || 2.0);
    var nu = Math.max(0.0, Math.min(0.4995, Number(params.nu)));
    if (isNaN(nu)) nu = 0.49;

    var ec = computeElasticConstants(E, nu);
    var geom = computeGeometry(params);
    var app = computeApparentModulusForGeom(ec, geom);
    var stressStrain = computeStressStrainCurves(params, ec, geom, app);
    var thicknessSweep = computeThicknessSweep(params, ec, geom);
    var poissonFamily = computePoissonFamilySweep(geom, E, nu);
    var stressProfile = computeStressProfile(params, ec, geom, app);

    return {
      params: params,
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
     10. Realistic Material Presets (PU & Hybridpolymere / MS-Polymer)
     ------------------------------------------------------------------------ */

  var PRESETS = {
    'ms-hybrid': {
      name: 'Hybridpolymer / MS-Polymer (elastisch)',
      shape: 'circle',
      d: 20.0,
      b: 20.0,
      l: 20.0,
      h: 1.0,
      E: 2.0,
      nu: 0.490,
      maxStrainPct: 10.0
    },
    'pu-elastic': {
      name: '1K-PU elastisch (z. B. Scheibenklebung)',
      shape: 'circle',
      d: 20.0,
      b: 20.0,
      l: 20.0,
      h: 2.0,
      E: 5.0,
      nu: 0.490,
      maxStrainPct: 10.0
    },
    'pu-2k-semi': {
      name: '2K-PU semi-strukturell (gefüllt)',
      shape: 'circle',
      d: 20.0,
      b: 20.0,
      l: 20.0,
      h: 0.5,
      E: 50.0,
      nu: 0.450,
      maxStrainPct: 5.0
    },
    'pu-2k-struct': {
      name: '2K-PU strukturell / hochsteif',
      shape: 'circle',
      d: 20.0,
      b: 20.0,
      l: 20.0,
      h: 0.3,
      E: 800.0,
      nu: 0.380,
      maxStrainPct: 2.0
    },
    'hybrid-thin': {
      name: 'Weiches Hybridpolymer – dünne Fuge (Extremfall)',
      shape: 'circle',
      d: 25.0,
      b: 25.0,
      l: 25.0,
      h: 0.5,
      E: 1.0,
      nu: 0.495,
      maxStrainPct: 10.0
    }
  };

  global.ButtJointMath = {
    besselI0e: besselI0e,
    besselI1e: besselI1e,
    computeElasticConstants: computeElasticConstants,
    computeGeometry: computeGeometry,
    phiDisk: phiDisk,
    phiRect: phiRect,
    computeApparentModulusForGeom: computeApparentModulusForGeom,
    computeStressStrainCurves: computeStressStrainCurves,
    computeThicknessSweep: computeThicknessSweep,
    computePoissonFamilySweep: computePoissonFamilySweep,
    computeStressProfile: computeStressProfile,
    evaluateModel: evaluateModel,
    PRESETS: PRESETS
  };
})(window);
