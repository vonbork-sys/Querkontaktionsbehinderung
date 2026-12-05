# Querkontraktions-Simulator (Kopfzugversuch)

**Einfluss der Querkontraktionsbehinderung auf die scheinbare Steifigkeit von PU- & Hybridpolymer-Klebungen.**

Reine clientseitige Web-Applikation zur physikalisch exakten Simulation linearer Spannungs-Dehnungs-Kurven im Kopfzugversuch (DIN EN 15870 / DIN EN ISO 6922) – optimiert für elastische und semi-strukturelle **Polyurethan- (1K-/2K-PU)** und **Hybridpolymer-/MS-Polymer-Klebstoffe**.

Läuft ohne Backend und ohne Internetverbindung direkt in **Firefox**, **Chrome** und **Edge** (lokal via `file://`, `localhost`, NAS oder GitHub Pages).

## Funktionen
- **Frei einstellbare Geometrie & Materialkennwerte:**
  - **Klebfläche $A$:** Kreisrunder Prüfstempel (DIN EN 15870, bidirektional gekoppelt $d \leftrightarrow A$) oder rechteckige/quadratische Klebfläche ($b \times l$).
  - **Klebschichtdicke $h$:** Logarithmisch fein einstellbar ($0{,}05\text{–}30\,\text{mm}$) inkl. Schnellwahl-Chips.
  - **E-Modul $E$ & Poissonzahl $\nu$:** Freie Eingabe des linearen E-Moduls ($0{,}1\text{–}5000\,\text{MPa}$) und der Poissonzahl ($0\text{–}0{,}499$, hochauflösend im Elastomer-Bereich $0{,}45\text{–}0{,}499$).
  - **5 praxisnahe Presets:** Hybridpolymer/MS-Polymer, 1K-PU elastisch (Scheibenklebung), 2K-PU semi-strukturell, 2K-PU strukturell sowie extrem dünne Hybridfuge.
- **Abbildung 1 – Spannung–Dehnung & maßstabsgetreuer 2D-Prüfkörper:**
  - Direkter Vergleich der **behinderte Kopfzug-Kurve** ($\sigma = E_{\text{app}} \cdot \varepsilon$) mit der **unbehinderten E-Modul-Referenz** ($\sigma = E \cdot \varepsilon$) sowie optional der **Oedometergrenze** ($M \cdot \varepsilon$ für $S \to \infty$).
  - „+ Kurve merken“-Funktion zum Übereinanderlegen mehrerer Schichtdicken, Flächen oder Poissonzahlen.
  - **Live-2D-Querschnitt (1:1 maßstabsgetreu)** zeigt visuell, wie dünn die Klebschicht im Vergleich zur Klebfläche ist, inklusive vergrößertem Halbschnitt-Detail zur Veranschaulichung der Querkontraktion am Rand vs. hydrostatischem Kern.
- **Abbildung 2 – Parameterstudien ($h$ & $\nu$):**
  - Verlauf von $E_{\text{app}}/E$ über der Klebschichtdicke $h$ (inkl. optionalem Vergleich mit den klassischen Gent-&-Lindley-Näherungen) sowie umschaltbare **Poissonzahl-Kurvenschar** über dem Formfaktor $S$.
- **Abbildung 3 – Spannungsverteilung in der Klebfuge:**
  - Räumliche Verteilung von axialer Normalspannung $\sigma_z(r)$, hydrostatischem Zug $\sigma_h(r)$, von-Mises-Spannung $\sigma_{\text{vM}}(r)$ und Grenzflächenschub $|\tau_{rz}|$ inklusive Kavitations-Indikator nach Gent & Lindley.
- **Physik-Modell & Validierung:**
  - Basiert auf der exakten kompressiblen analytischen Elastizitätslösung nach **Tsai & Lee (1998)** (modifizierte Besselfunktionen $I_0, I_1$ für Kreisflächen, 2D-Fourier-Helmholtz-Reihe für Rechteckflächen) – validiert gegen eine unabhängige 2D-axisymmetrische Q8-FEM-Rechnung ($< 1\text{–}2\,\%$ Abweichung für $S \ge 1$).
- **Dokumentation & Exporte:**
  - Kontextbezogene `?`-Links öffnen direkt das passende Kapitel in der deutschsprachigen Web-Dokumentation [docs.html](docs.html) (zusätzlich als Word-Dokument `Querkontraktionsbehinderung_Dokumentation.docx`).
  - CSV- und PNG-Export für alle drei Abbildungen sowie umschaltbarer Dark Mode.

## Lokal starten (Windows)
1. **Mit lokalem Server (empfohlen):** Doppelklick auf `start_local.bat` – öffnet automatisch `http://localhost:8080/index.html`.
2. **Direkt ohne Server:** `index.html` per Doppelklick im Browser öffnen.

## Online hosten (GitHub Pages)
1. Repository auf GitHub anlegen und Dateien pushen (`.nojekyll` und `.gitignore` sind bereits enthalten).
2. Unter **Settings → Pages** den Branch `main` und Ordner `/ (root)` auswählen.
