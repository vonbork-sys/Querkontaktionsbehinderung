# Querkontraktions-Simulator (Kopfzugversuch)

**Einfluss der Querkontraktionsbehinderung auf die scheinbare Steifigkeit runder PU- & Hybridpolymer-Klebungen.**

Reine clientseitige Web-Applikation zur physikalisch exakten Simulation von Spannungs-Dehnungs-Kurven im kreisrunden Kopfzugversuch (DIN EN 15870 / DIN EN ISO 6922) – optimiert für elastische und semi-strukturelle **Polyurethan- (1K-/2K-PU)** und **Hybridpolymer-/MS-Polymer-Klebstoffe**.

Läuft ohne Backend und ohne Internetverbindung direkt in **Firefox**, **Chrome** und **Edge** (lokal via `file://`, `localhost`, NAS/Docker oder GitHub Pages).

## Funktionen
- **Frei einstellbare Geometrie, Werkstoff- & Fügeteil-Kennwerte (DIN EN 15870):**
  - **Kreisrunder Prüfstempel:** Bidirektional gekoppelte Eingabe von **Klebfläche $A$** und **Durchmesser $d$** ($2\text{–}120\,\text{mm}$).
  - **Klebschichtdicke $h$:** Logarithmisch fein einstellbar ($0{,}05\text{–}30\,\text{mm}$) inkl. Schnellwahl-Chips.
  - **E-Modul $E$ & Poissonzahl $\nu$:** Freie Eingabe des linearen E-Moduls ($0{,}1\text{–}5000\,\text{MPa}$) und der Poissonzahl ($0\text{–}0{,}499$, hochauflösend im Elastomer-Bereich $0{,}45\text{–}0{,}499$).
  - **Elastische Fügeteile (optional unter *Erweitert*):** Ideal starr, Stahl (210 GPa), Aluminium (70 GPa), Glas (70 GPa), GFK (18 GPa) oder Kunststoff PC/ABS (2,5 GPa) mit FEM-validierter radialer Kompatibilitätskorrektur.
  - **5 praxisnahe Presets:** Hybridpolymer/MS-Polymer, 1K-PU elastisch (Scheibenklebung), 2K-PU semi-strukturell, 2K-PU strukturell sowie extrem dünne Hybridfuge.
- **Abbildung 1 – Spannung–Dehnung, Kavitation, Neo-Hooke & 2D-Prüfkörper:**
  - Direkter Vergleich der **behinderten Kopfzug-Kurve** ($\sigma = E_{\text{app}} \cdot \varepsilon$) mit der **unbehinderten E-Modul-Referenz** ($\sigma = E \cdot \varepsilon$), optionaler **Oedometergrenze** ($M \cdot \varepsilon$), **Gent-Lindley-Kavitationsgrenze** ($\varepsilon_{\text{kav}}$ bei $\sigma_h = \frac{5}{2}G$) und optionaler **kompressibler Neo-Hooke-Kurve** für große Dehnungen.
  - **„+ Kurve merken“** zum direkten Übereinanderlegen mehrerer Konfigurationen sowie **„+ Messdaten“** (CSV/TXT-Import eigener Labor-Zugkurven inkl. automatischem linearen Steigungs-Fit).
  - **Live-2D-Querschnitt (1:1 maßstabsgetreu)** mit grafischer Maßstabsleiste, Draufsicht-Badge (`A = ... mm²`) und physikalisch aus $\sigma_h(r)$ synchronisierter Farblegende.
- **Abbildung 2 – Parameterstudien ($h$ & $\nu$):**
  - Verlauf von $E_{\text{app}}/E$ über der Klebschichtdicke $h$ (inkl. optionalem Gent-Lindley-Vergleich & Starr-Referenz bei elastischen Fügeteilen) sowie umschaltbare **Poissonzahl-Kurvenschar** über dem Formfaktor $S$.
- **Abbildung 3 – Spannungsverteilung in der Klebfuge:**
  - Radiale Verteilung von axialer Normalspannung $\sigma_z(r)$, hydrostatischem Zug $\sigma_h(r)$, **RMS-von-Mises-Spannung $\sigma_{\text{vM,RMS}}(r)$ inkl. Schubanteil**, Grenzflächenschub $|\tau_{rz}(r, h/2)|$, Triaxialität $\eta_{\max}$ und Kavitations-Indikator.
- **Labor-Rückrechnung (`Messwert → E, ν`):**
  - Berechnet aus einem gemessenen Kopfzug-Modul $E_{\text{app}}$ (bei bekanntem $\nu$) den wahren Werkstoff-E-Modul $E$ – oder bestimmt aus **zwei gemessenen Schichtdicken ($h_1, h_2$)** eindeutig $E$ und $\nu$ gleichzeitig.
- **Dokumentation, Exporte & Teilen:**
  - Kontextbezogene `?`-Links öffnen direkt das passende Kapitel in der deutschsprachigen Web-Dokumentation [docs.html](docs.html) (zusätzlich als Word-Dokument `Querkontraktionsbehinderung_Dokumentation.docx`).
  - **DE-Excel-kompatibler CSV-Export** (`;` + Dezimalkomma `,`), hochauflösender PNG-Export, teilbare URL-Parameter (`Link teilen`) sowie Dark Mode.

## Lokal starten (Windows)
1. **Mit lokalem Server (empfohlen):** Doppelklick auf `start_local.bat` – startet Python-Server und öffnet automatisch `http://localhost:8080/index.html`.
2. **Direkt ohne Server:** `index.html` per Doppelklick im Browser öffnen.

## Online hosten (GitHub Pages)
1. Repository auf GitHub pflegen (`.nojekyll` und `.gitignore` sind enthalten).
2. Unter **Settings → Pages** den Branch `main` und Ordner `/ (root)` auswählen.
