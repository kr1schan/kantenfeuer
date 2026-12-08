# Prompt: „Kantenfeuer" nachbauen

Den folgenden Text als Auftrag an einen Coding-Agenten geben (z. B. Claude Code in einem leeren Ordner). Er beschreibt das Spiel so, wie es in diesem Projekt entstanden ist.

---

Baue mir in diesem leeren Ordner einen eigenständigen, schnellen Arena-Shooter für den Browser namens **„Kantenfeuer"**. Es ist ein Originalspiel: keine Namen, Karten, Figuren oder Grafiken bestehender Spiele übernehmen. Die gesamte Oberfläche ist auf Deutsch.

## Technik

- Vite als Build-Werkzeug, **three.js** als einzige Grafikbibliothek, keine Spiele-Engine. Physik, Treffererkennung, Bots, Netzwerk und Kartengenerator selbst schreiben.
- Alle Geräusche zur Laufzeit mit der Web-Audio-API synthetisieren, alle Texturen zur Laufzeit auf Canvas malen. Keine Bild- oder Sounddateien.
- Schrift: Barlow Condensed (lokal über `@fontsource`), Menü und HUD als HTML/CSS über dem Spielbild.
- Multiplayer über einen kleinen Vermittlungsserver auf **Cloudflare Workers mit einem Durable Object pro Raum** (WebSockets). Derselbe Worker liefert auch die gebauten Dateien aus. `npm run deploy` baut und lädt hoch, `npm run server` startet lokal mit `wrangler dev`.
- Ein Debug-Modus per URL-Parameter (`?debug`), der ohne Mausfang startet, die Lobby überspringt, einen festen Karten-Startwert erlaubt und Spielzustand für automatisierte Browsertests offenlegt. Teste alles Wesentliche mit ferngesteuerten Browsern (mehrere Instanzen für Multiplayer) und sieh dir Screenshots an.

## Bewegung und Grundregeln

- Ego-Perspektive mit Mausfang, rohe Mausdaten wo möglich. WASD, Springen mit Leertaste (gedrückt halten = Bunnyhop mit Luftsteuerung nach Quake-Art), Ducken mit C oder Umschalt (halbes Tempo, kleinere Trefferfläche, Aufstehen nur wo Platz ist), kurze Toleranz für Sprünge nach Kanten.
- Eigener Spieler mit fester Simulationsrate von 120 Schritten pro Sekunde und interpolierter Kamera.
- Kollision gegen achsenparallele Quader mit Stufensteigen; Figuren und Fahrzeuge sind füreinander fest.
- 100 Lebenspunkte, Regeneration nach vier Sekunden ohne Treffer, Wiedereinstieg nach drei Sekunden an einem Punkt außer Sicht der Gegner.
- Spawnschutz 2,5 Sekunden als schimmernde Hülle; er endet, sobald man sich bewegt oder angreift.
- Trefferzonen Kopf, Rumpf, Beine (Beine gut halber Schaden).
- Runde: fünf Minuten, Punkte pro Kill (Kopftreffer mehr), Endbildschirm mit Rangliste und persönlicher Statistik (K/D, Trefferquote, beste Serie).

## Waffen (Tasten 1–5, Mausrad; Gewicht bremst das Lauftempo)

1. **VK-7** (Automatik): 30 Schuss, 19 Schaden, Nachladen 1,5 s, Tempo 7,2 m/s.
2. **Longbow** (Präzisionsgewehr mit Zielfernrohr): 5 Schuss, 85 Schaden, Kopftreffer tödlich, stehende Leuchtspur, etwas langsamer.
3. **Brecher** (Schrotflinte): 9 Schrote, Schadensabfall über Distanz.
4. **Wurfmesser**: Linksklick sticht, Rechtsklick wirft (Volltreffer tödlich, bleibt stecken, kehrt nach gut 3 s zurück), schnellstes Lauftempo.
5. **Raketenwerfer**: ein Schuss, 3,4 s Nachladen, Rauchspur, Explosion, langsamstes Lauftempo (ca. 5,5 m/s).

Dazu: **Granate (G)**, zwei Stück, prallen ab, 2,3 s Zünder, Wände geben Deckung, Selbstschaden möglich. **Rauchgranate (Q)**: Wolke für rund 13 s, Bots sehen nicht hindurch. **Blendgranate (F)**: weißer Bildschirm und Pfeifton je nach Blickrichtung, Entfernung und Sichtlinie; blendet auch Bots.

## Karten (aus einem Startwert erzeugt, punktsymmetrisch, bei allen Spielern identisch)

- **Stadt:** Raster aus 6,5 m großen Blöcken mit 3,5 m breiten Gassen: Durchgangshäuser mit mindestens zwei Türen und Fenstern, lange Hallen über zwei Blöcke, Höfe mit Deckung, Hochstände mit Treppe, Containerhöfe, hohe Türme als Landmarken, Torbögen und Hindernisse in den Gassen, Kriechlöcher und Kriechmauern. Drei Größen (30, 50, 70 m Kantenlänge) für bis zu 2, bis zu 5 oder mehr Kämpfer; die Arena wächst und schrumpft im laufenden Spiel ringweise, ohne dass sich der innere Teil ändert.
- **Gelände:** 300 × 300 m Höhenfeld mit Hügeln, Bäumen und Felsen, ringsum Berge; steile Hänge unbegehbar. Dorf in der Mitte, zwei Basen, flache Korridore als Startbahn, zwei Höhlen mit guter Lootbox, in die man nur geduckt kommt.
- Drei Farbstimmungen (Abend, Nacht, Morgen) mit eigenem Wetter (Glutflocken, Regen, Schnee).
- **Zerstörbare Umgebung:** fast alles hat Lebenspunkte; Dächer stürzen ein, wenn genug Wände fehlen, Stege, wenn zwei von drei Stützen fehlen. Fest bleiben Außenwände, Treppen und das Podest in der Mitte.
- Sprungfelder, Lootboxen (Aufsammeln durch Hineinlaufen, drei Seltenheitsstufen: Verbandskasten, Munitionskiste, Panzerweste, Tempo-Schub, Doppelschaden).

## Fahrzeuge (nur Gelände, je Basis zwei Panzer und ein Flugzeug, E zum Ein- und Aussteigen)

- **Panzer:** W/S fahren, A/D lenken, Maus dreht den Turm, Kanone mit 2,8 s Nachladezeit, fährt durch zerstörbare Wände, überrollt Gegner. Immun gegen Kugeln; nur Sprengwirkung (Granaten, Raketen, Panzergranaten, Bomben) schadet.
- **Flugzeug:** W zum Starten, danach folgt es der Blickrichtung, W/S regeln das Tempo, Maschinengewehr und Bomben, Bodenwarnung, flache langsame Landung möglich.
- Wer im Fahrzeug sitzt, wird nicht direkt getroffen und stirbt mit, wenn es zerstört wird. Zerstörte Fahrzeuge kehren nach 22 s zur Basis zurück, verlassene nach 40 s.

## Spielmodi

- **Jeder gegen jeden**, **Team-Deathmatch** (Koralle gegen Mint, kein Eigenbeschuss, Teamfarben, Mitspieler durch Wände sichtbar und immer auf dem Radar) und **Eroberung** (drei Punkte A/B/C halten, ein Zähler pro Sekunde und Punkt, Ziel 400).
- **Bots** (bis zu sieben, Stufen Aus/Leicht/Normal/Schwer): Wegfindung auf einem Raster, Sichtkegel, Feuerstöße mit Zielfehler, sammeln Loot, laufen in Eroberung die Punkte an, schießen Raketen auf Panzer.

## Multiplayer

- Raum erstellen ergibt einen vierstelligen Code und Einladungslink; bis zu acht Spieler, Bots füllen auf.
- Ein Browser ist der „Host" und simuliert Bots, Lebenspunkte, Punkte und Uhr; jeder Browser simuliert seine eigene Figur und meldet seine Treffer. Geht der Host, übernimmt automatisch der dienstälteste Spieler, die Runde läuft weiter.
- Andere Spieler werden zwischen zwei empfangenen Zuständen leicht zeitversetzt überblendet.
- **Lobby** vor der ersten Runde mit Spielerliste; jeder kann starten. Teamwechsel per Knopf, Kartenabstimmung für die nächste Runde, Bots und Modus für alle im Raum umschaltbar, Textchat mit Enter.

## Oberfläche

- Hauptmenü: Spielername (wird gemerkt), Bots, Spielmodus, Karte (die Karte im Hintergrund wechselt mit), Solo spielen, Raum erstellen, Raum beitreten. Regler für Mausempfindlichkeit, Sichtfeld, Lautstärke; Auflösung 100/75/50 %, Schatten an/aus, Grafik-Effekte Aus/Standard/Mit Ambient Occlusion.
- HUD: Radar (Gegner erscheinen, wenn sie nah sind oder schießen), Uhr mit Punktevergleich, Killfeed, Lebens- und Munitionsanzeige, Nachlade-Ring, Schadenszahlen, mitdrehende Trefferrichtungs-Pfeile, Kill-Banner mit Serien, Ansagen, Fahrzeuganzeige, Todesbildschirm mit Wiedereinstiegs-Balken.
- Klang: räumlich (HRTF) für Schritte, Schüsse und Explosionen anderer, Begrenzer auf dem Ausgang.

## Grafik-Effekte

Bloom, Farbsäume und Rotstich bei Treffern, Entsättigung im Tod, Druckwelle bei Explosionen, Lichtstrahlen von der Sonne, Sternenhimmel, Kantenlicht auf Figuren, Einschusslöcher und Brandflecken, Patronenhülsen, Mündungsfeuer mit Lichtschein, Trümmer und Staub bei Zerstörung, Wetter (nicht unter Dächern), Bodennebel, Laternen und beleuchtete Fenster, Auflösen der Figuren in Würfel beim Tod, Treffer-Aufblitzen, Pfützen auf Regenkarten. Keine Bewegungs- und keine Tiefenunschärfe.

Gleichartige Blöcke als Instanzen zeichnen, damit die Zahl der Zeichenaufrufe trotz mehrerer hundert Bauteile niedrig bleibt.

## Vorgehen

Baue schrittweise und halte nach jedem Schritt einen lauffähigen Stand: erst Solo-Spiel gegen Bots, dann Multiplayer mit Host-Übergabe, dann Karten, Effekte, Fahrzeuge und Modi. Miss, bevor du optimierst. Sag ehrlich, was du nur automatisiert und nicht „mit der Hand" testen konntest.
