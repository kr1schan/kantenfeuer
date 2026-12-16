# Prompt: „Kantenfeuer" nachbauen

Den folgenden Text als Auftrag an einen Coding-Agenten geben (z. B. Claude Code in einem leeren Ordner). Er beschreibt das Spiel so, wie es in diesem Projekt entstanden ist.

---

Baue mir in diesem leeren Ordner einen eigenständigen, schnellen Arena-Shooter für den Browser namens **„Kantenfeuer"**. Es ist ein Originalspiel: keine Namen, Karten, Figuren oder Grafiken bestehender Spiele übernehmen. Die gesamte Oberfläche ist auf Deutsch.

## Technik

- Vite als Build-Werkzeug, **three.js** als einzige Grafikbibliothek, keine Spiele-Engine. Physik, Treffererkennung, Bots, Netzwerk und Kartengenerator selbst schreiben.
- Alle Geräusche zur Laufzeit mit der Web-Audio-API synthetisieren. Keine Sounddateien.
- Oberflächen: fotografierte, frei verwendbare (CC0) PBR-Texturen von polyhaven.com in `public/tex/` (Beton, Ziegel, Wellblech, Holzplanken, Putz, Kopfsteinpflaster, Gras/Fels; je Farbe, Normal-Map und ein Bild mit Umgebungsverdeckung und Rauheit; 1024 px, WebP, Farbe halb entsättigt und auf gleiche Helligkeit gebracht, damit die Farben der Karte sie einfärben können). Bis sie geladen sind, gelten auf Canvas gemalte Ersatztexturen.
- Figuren: animierte Modelle mit Skelett aus dem CC0-Paket „KayKit Adventurers“ (Kay Lousberg) in `public/models/`, auf Körper, Hut, Umhang und acht Animationen gekürzt. Bis sie geladen sind, bestehen die Figuren aus Quadern.
- Schrift: Barlow Condensed im modernen Stil, VT323 im Retro-Stil (beide lokal über `@fontsource`), Menü und HUD als HTML/CSS über dem Spielbild.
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

## Regeln: Arcade und Taktik (umschaltbar im Menü und im Raum)

- **Arcade:** alle Waffen dabei, Lebenspunkte heilen von selbst, Lootboxen, Sprungfelder, Granaten laden sich nach.
- **Taktik:** Vor dem Einstieg wählt man eine Hauptwaffe (VK-7, Wespe, Longbow, Brecher oder Raketenwerfer); Pistole und Messer hat jeder. Dazu genau ein Gegenstand: Schutzweste (Rumpftreffer ein Drittel weniger), Laservisier (halbe Streuung, sichtbarer Punkt), Schalldämpfer (kein Radar-Signal, leiser), leise Sohlen (keine Schrittgeräusche) oder Munitionsgurt (mehr Magazine, eine Granate mehr).
- Taktik weiter: keine Heilung von selbst; Treffer bluten, bis man mit B 2,4 s lang verbindet (dabei wehrlos und langsam); Beintreffer machen langsam; begrenzte Magazine, Nachladen wirft den Rest weg; Fallschaden; rund 35 % mehr Schaden; Gegner erscheinen nur beim Schießen auf dem Radar; keine Lootboxen und Sprungfelder. Bots verbinden sich nach einigen Sekunden selbst.

## Waffen (Arcade: Tasten 1–5; Taktik: Hauptwaffe, Pistole, Messer; Gewicht bremst das Lauftempo)

1. **VK-7** (Automatik): 30 Schuss, 19 Schaden, Nachladen 1,5 s, Tempo 7,2 m/s.
2. **Longbow** (Präzisionsgewehr mit Zielfernrohr): 5 Schuss, 85 Schaden, Kopftreffer tödlich, stehende Leuchtspur, etwas langsamer.
3. **Brecher** (Schrotflinte): 9 Schrote, Schadensabfall über Distanz.
4. **Wurfmesser**: Linksklick sticht, Rechtsklick wirft (Volltreffer tödlich, bleibt stecken, kehrt nach gut 3 s zurück), schnellstes Lauftempo.
5. **Raketenwerfer**: ein Schuss, 3,4 s Nachladen, Rauchspur, Explosion, langsamstes Lauftempo (ca. 5,5 m/s).

Nur unter Taktik-Regeln: **P9** (Pistole, 12 Schuss, 28 Schaden, halbautomatisch) und **Wespe** (Maschinenpistole, 32 Schuss, 15 Schaden, sehr hohe Feuerrate).

Dazu: **Granate (G)**, zwei Stück, prallen ab, 2,3 s Zünder, Wände geben Deckung, Selbstschaden möglich. **Rauchgranate (Q)**: Wolke für rund 13 s, Bots sehen nicht hindurch. **Blendgranate (F)**: weißer Bildschirm und Pfeifton je nach Blickrichtung, Entfernung und Sichtlinie; blendet auch Bots.

**Donner** (Revolver, 6 Schuss, 40 Schaden, Kopf ×2): Feuertaste halten lädt in 1,1 s auf, loslassen schießt; voll aufgeladen 2,4-facher Schaden, weniger Streuung, mehr Rückstoß. Trommel dreht sich, Hahn spannt, ein Ring am Fadenkreuz zeigt die Ladung. Arcade: Taste 6; Taktik: wählbar als Zweitwaffe statt der P9.

Die Waffen in der Hand sind aus vielen Quadern und Zylindern gebaut (Lauf, Schiene, Visier, Schaft, Griff, Handschuhe), je Material zu einem Mesh verschmolzen; Magazin und Verschluss/Pumpe bewegen sich, das Mündungsfeuer besteht aus gekreuzten leuchtenden Flächen.

## Fortschritt (auf dem Server gespeichert)
- Jeder Browser hat eine zufällige Profil-Kennung. Der Server zahlt Punkte aus: 100 pro Kill, 150 pro Kopftreffer – nur wenn Schütze und Opfer verbundene Menschen im Raum sind. Bots und Solo-Spiel bringen nichts. Stufe L braucht 100·L·(L−1) Punkte.
- Jede Stufe gibt einen Talentpunkt. Talentbaum mit drei Zweigen zu je drei aufeinander aufbauenden Stufen: Präzision (Streuung −15 %, Rückstoß −25 %, schneller im Anschlag), Tempo (Nachladen −12 %, schneller Waffenwechsel, 5 % schneller), Zähigkeit (Granaten schneller zurück, schneller verbinden, 8 % weniger Schaden).
- Sieben legendäre Gegenstände, einer aktiv: fallen mit 4 % Chance pro Kill und sicher bei jeder dritten Stufe.
- Spind: Jeder wählt Figur (Schurke, Kapuzenschurke, Ritter, Barbar, Magier), Hut (Ritterhelm, Barbarenhelm, Zauberhut, Zylinder, Krone, Cowboyhut, Partyhut, Heiligenschein) und Umhang (vier Stück), frei kombinierbar, mit drehender Vorschau im Menü. Nur der Schurke gehört jedem; die übrigen 16 Teile muss man finden. Der Server würfelt und merkt sich die Funde: 7 % beim Öffnen einer Lootbox (höchstens ein Versuch je 40 s und Profil, auch im Solo-Spiel), 8 % bei einem Kill an einem Menschen, sicher bei jedem Stufenaufstieg. Ein Fund wird groß angesagt, der Reiter „Spind“ zeigt „neu“. Das Aussehen geht beim Beitreten und bei jeder Änderung an den Raumleiter und mit der Spielerliste an alle; Bots tragen feste Zusammenstellungen. In Team-Modi wird die Figur in der Teamfarbe getönt.

## Schummelschutz (im Server)
- Der Server prüft beim Weiterleiten: Lauftempo über 24 m/s, Sprünge, Feuerrate, Schaden pro Sekunde, Einzelschaden, und dass zu jedem Treffer ein Schuss gehört, der beim Schützen beginnt und beim Opfer endet. Unplausible Treffer werden verworfen und geben Strafpunkte, die langsam verfallen.
- Ab drei Strafpunkten wird der Spieler zum Clown: alle seine Treffer verfallen, bei allen erscheint 🤡 vor dem Namen, jeder seiner Schüsse hupt und verstreut Konfetti. Das bleibt auch nach erneutem Beitreten. Ist es der Raumleiter, wird er getrennt und ein anderer übernimmt.
- Zeugen: Jeder Browser kennt die Karte und meldet dem Server Mitspieler, die länger in einer Wand, unter dem Boden oder außerhalb stehen, schweben ohne zu fallen oder fünf Treffer in Folge ohne Schaden wegstecken. Bei zwei Zeugen (oder dem einzigen anderen Spieler) wird der Gemeldete zum Clown.
- Lebenspunkte-Konto im Server: Für jeden Menschen führt der Server ein eigenes Konto. Geprüfte Treffer werden mit dem kleinstmöglichen Schaden (×0,59) abgebucht; Heilung laut Raumleiter wird nur im plausiblen Rahmen gutgeschrieben (Selbstheilung, begrenztes Loot-Kontingent, echtes Neu-Einsteigen). Ist das Konto leer, ordnet der Server den Tod an; ein ehrlicher Raumleiter führt ihn aus. Zeigt sein nächster Stand den Spieler 2,5 s später weiter lebendig, gilt er als Schummler. Verwirft der Raumleiter einen Treffer mangels Sichtlinie, meldet er das (höchstens dreimal in 20 s je Opfer wird gutgeschrieben).
- Aimbot-Erkennung im Server aus den Schussdaten: Trefferquote ab 85 % oder Kopftrefferquote ab 75 % über 30–50 Schüsse ab 9 m, oder fünfmal in 90 s eine Drehung über 80° mit Treffer binnen 0,2 s (jede Drehung zählt nur einmal, egal wie viele Kugeln der Salve treffen). Gezählt werden nur Schüsse auf Gegner, die sich bewegen und keinen Spawn-Schutz haben – Stehende, Geschützte, Teamkameraden und Bots sagen nichts über das Zielen aus. Ein Einschuss neben einem Gegner ist noch kein Treffer: Bei Mitspielern zählt ein Schuss erst als Treffer, wenn ihre eigene Treffermeldung folgt (nur der Raumleiter wird rein geometrisch beurteilt). Kopf oder Körper entscheidet die Höhe über den Füßen, die das Opfer in dem Moment hatte; geduckte Figuren sind entsprechend kleiner.
- „Treffer ohne Schuss“ prüft, ob die Schusslinie am Opfer vorbeiführte, nicht ihr Endpunkt – bei der Schrotflinte wird nur die erste Kugel gemeldet, und die fliegt oft am Opfer vorbei.
- Härte: Zwei Strafpunkte genügen, einer verfällt alle 90 s; Tempolimit 22 m/s. Alle Ortsvergleiche rechnen mit den Positionen der letzten 1,2 s, weil ein Schütze seine Gegner verzögert sieht; je Schuss gibt es höchstens einen Strafpunkt-Anteil (nicht je Schrotkugel). Urteile nach älteren Regeln verfallen, der Abzug wird erstattet. Der Clown-Status gilt 12 Stunden für das Profil (auch in neuen Räumen) und kostet 500 Punkte. Clowns werden nie Raumleiter, nehmen dreifachen Schaden, und ihr Abschuss zahlt doppelt.
- Clown-Kostüm für alle sichtbar: rote Nase, bunte Perücke, wackelndes Schild „SCHUMMLER", Lichtsäule durch Wände, immer auf dem Radar, regelmäßiges Hupen, peinliche Entschuldigungen im Chat bei jedem Feuerstoß, beim Clown selbst ein Banner quer über den Bildschirm.
- Der Raumleiter verwirft zusätzlich Treffer ohne Sichtlinie (großzügig geprüft, damit Verzögerung niemanden bestraft).

## Karten (aus einem Startwert erzeugt, punktsymmetrisch, bei allen Spielern identisch)

- **Stadt:** Raster aus 6,5 m großen Blöcken mit 3,5 m breiten Gassen: Durchgangshäuser mit mindestens zwei Türen und Fenstern, lange Hallen über zwei Blöcke, Höfe mit Deckung, Hochstände mit Treppe, Containerhöfe, hohe Türme als Landmarken, Torbögen und Hindernisse in den Gassen, Kriechlöcher und Kriechmauern. Drei Größen (30, 50, 70 m Kantenlänge) für bis zu 2, bis zu 5 oder mehr Kämpfer; die Arena wächst und schrumpft im laufenden Spiel ringweise, ohne dass sich der innere Teil ändert.
- **Gelände:** 300 × 300 m Höhenfeld mit Hügeln, Bäumen und Felsen, ringsum Berge; steile Hänge unbegehbar. Dorf in der Mitte, zwei Basen, flache Korridore als Startbahn, zwei Höhlen mit guter Lootbox, in die man nur geduckt kommt.
- Drei Farbstimmungen (Abend, Nacht, Morgen) mit eigenem Wetter (Glutflocken, Regen, Schnee).
- **Zerstörbare Umgebung:** fast alles hat Lebenspunkte; Dächer stürzen ein, wenn genug Wände fehlen, Stege, wenn zwei von drei Stützen fehlen. Fest bleiben Außenwände, Treppen und das Podest in der Mitte.
- Sprungfelder, Lootboxen (Aufsammeln durch Hineinlaufen, drei Seltenheitsstufen: Verbandskasten, Munitionskiste, Panzerweste, Tempo-Schub, Doppelschaden).

## Fahrzeuge (nur Gelände, je Basis zwei Panzer und ein Flugzeug, E zum Ein- und Aussteigen)

- **Panzer:** W/S fahren, A/D lenken, Maus dreht den Turm, Kanone mit 2,8 s Nachladezeit, fährt durch zerstörbare Wände, überrollt Gegner. Immun gegen Kugeln; nur Sprengwirkung (Granaten, Raketen, Panzergranaten, Bomben) schadet.
- **Flugzeug:** W zum Starten, danach folgt es der Blickrichtung, W/S regeln das Tempo, Maschinengewehr und Bomben (fallen fast senkrecht, nehmen nur gut ein Fünftel des Flugtempos mit), Bodenwarnung, flache langsame Landung möglich.
- Fahrzeuge sind feste Hindernisse; man kann darauf stehen, und sie blockieren sich gegenseitig.
- Wer im Fahrzeug sitzt, wird nicht direkt getroffen und stirbt mit, wenn es zerstört wird. Zerstörte Fahrzeuge kehren nach 22 s zur Basis zurück, verlassene nach 40 s.

## Ansager und Raketensprung
- Ansager mit eigenen Rufen (keine Sprüche aus anderen Spielen): Kills binnen 4 s nacheinander – 2 „DOPPEL-KILL“, 3 „DREIFACH-KILL“, 4 „V-V-VIERKANT!“, ab 5 „K-K-K-KANTENGEWITTER!“. Serien ohne eigenen Tod – 5 „HEISSGELAUFEN“, 8 „FLÄCHENBRAND“, 12 „UNAUFHALTSAM“, 16 „KANTENLEGENDE“. Beim eigenen Erfolg: riesige Schrift mit hartem Schatten, die hereinzoomt und wackelt, eine synthetische Fanfare (je Stufe ein Ton mehr) und eine sehr tiefe Stimme über die Sprachausgabe des Browsers. Jeder Browser zählt für alle mit: Dreifach-Kills und Serien der anderen erscheinen als Durchsage, ebenso „X beendet die Serie von Y“.
- Jede Explosion schiebt den eigenen Spieler weg (15 m/s mal Nähe, nur bei freier Sicht auf die Explosion). Eigene Explosionen verletzen nur mit 30 %: Rakete vor die Füße plus Sprung trägt gut 6 m hoch und kostet etwa 30 Gesundheit.

## Spielmodi

- **Jeder gegen jeden**, **Team-Deathmatch** (Koralle gegen Mint, kein Eigenbeschuss, Teamfarben, Mitspieler durch Wände sichtbar und immer auf dem Radar) **Eroberung** (drei Punkte A/B/C halten, ein Zähler pro Sekunde und Punkt, Ziel 400) und **Einsatz** (zwei Teams, Runden von 2:30 ohne Wiedereinstieg, immer Taktik-Regeln, wer zuerst fünf Runden gewinnt; Gefallene schauen einem Mitspieler zu, die Karte wird zwischen den Runden repariert).
- **Bots** (bis zu sieben, Stufen Aus/Leicht/Normal/Schwer): Wegfindung auf einem Raster, Sichtkegel, Feuerstöße mit Zielfehler, sammeln Loot, laufen in Eroberung die Punkte an, schießen Raketen auf Panzer.

## Story-Modus „Operation Kantenbruch“ (Einzelspieler)
- Eigene Geschichte: Die Quadra AG schleift der Stadt Kantenburg per „Abrundungsgesetz“ alle Ecken ab; der stumme Held schließt sich den „Freien Kanten“ an (Funkerin Mira, Sprengmeister Opa Zinnober), besiegt nacheinander Kantenkarl (läuft über), Würfelwanda, Polyphil und Direktor Quader. Ton: augenzwinkernder Actionfilm.
- 12 Missionen in 4 Kapiteln (Unterstadt, Hafen, Hochland, Quadra-Turm), jede auf einer festen Karte (fester Startwert), mit eigenem Ziel, Zeitlimit, begrenzten Leben, steigender Bot-Stärke; ausgelegt auf zusammen etwa drei Stunden. Zieltypen: Ausschalten (Anzahl), Erobern (die drei Punkte halten, bis der Zähler voll ist), Bosskampf (Boss mit 600–1600 Lebenspunkten, größerer Figur und mehr Schaden; seine Wache rückt nach, bis die Reserve leer ist; der Endboss wird bei halber Gesundheit wütend), Sammeln (Datenkerne, immer einer auf der Karte, Lichtsäule und Richtungspfeil mit Entfernung), Durchhalten (bis die Uhr abläuft), Zerstören (feindliche Fahrzeuge im Gelände).
- Technik: eine Solo-Runde im Team-Modus – Spieler und Verbündete Team 0, Quadra Team 1. Die Bots spielen die Rollen (Namen, Figuren, Boss-Werte je Mission) und bekommen danach ihre eigenen zurück. Nur die einfachen Gegner tragen die Teamfarbe. Zielzeile mit Fortschritt, Herzen für die Leben und Boss-Balken unter der Uhr.
- Zwischensequenzen vor und nach jeder Mission in der Spielgrafik: schwarze Balken, die Sprecher stehen als Figuren dort, wo der Spieler steht, die Kamera schneidet von Gesicht zu Gesicht (von der Seite mit mehr Platz, langsam heranfahrend); Funksprüche und Erzähler zeigen einen Kreisflug über die Karte; Titelkarten für Kapitel, Auftrag und Abspann. Text wird mit Piepsen getippt. Leertaste/Klick: Zeile fertig bzw. weiter, Esc: überspringen.
- Menü-Reiter „Story“: Fortschritt, großer Knopf zum Weiterspielen, Schwierigkeit (Leicht/Normal/Schwer), Missionsliste je Kapitel mit Bestzeit; gesperrt ist, was noch nicht erreicht wurde. Ergebnisseite nach jeder Mission (Zeit, Kills, Tode, Leben, Trefferquote) mit „Nächste Mission“ oder „Nochmal versuchen“. Fortschritt liegt im Browser (`localStorage`). Texte und Missionsdaten stehen in `src/story.js`.

## Teams erkennen und ausgleichen
- In Team-Modi ist die ganze Figur samt Hut und Umhang kräftig in der Teamfarbe eingefärbt und leuchtet leicht in ihr. Über Teamkameraden schwebt ein Pfeil in der Teamfarbe, der wie ihr Namensschild durch Wände sichtbar ist; Gegner haben keinen.
- Die Teams sind zahlenmäßig ausgeglichen: Neue kommen ins kleinere Team, Bots füllen auf. Reicht das nicht (jemand geht, Bots sind aus) und der Unterschied ist größer als eins, wechselt der punktschwächste Spieler des größeren Teams mit Durchsage die Seite. Ein freiwilliger Wechsel ist nur möglich, wenn die Teams danach ausgeglichen bleiben.

## Multiplayer

- Raum erstellen ergibt einen vierstelligen Code und Einladungslink; bis zu acht Spieler, Bots füllen auf.
- Ein Browser ist der „Host" und simuliert Bots, Lebenspunkte, Punkte und Uhr; jeder Browser simuliert seine eigene Figur und meldet seine Treffer. Geht der Host, übernimmt automatisch der dienstälteste Spieler, die Runde läuft weiter.
- Andere Spieler werden zwischen zwei empfangenen Zuständen leicht zeitversetzt überblendet.
- **Lobby** vor der ersten Runde mit Spielerliste; jeder kann starten. Teamwechsel per Knopf, Kartenabstimmung für die nächste Runde, Bots und Modus für alle im Raum umschaltbar, Textchat mit Enter.

## Oberfläche

- Hauptmenü über den ganzen Bildschirm, linksbündig wie bei alten Spielen: oben das Logo (eine orange Ecke als Bildmarke, daneben der Schriftzug), darunter links eine senkrechte Navigation aus großen Einträgen mit Unterzeile (Spielen, Story, Spind, Profil, Optionen, Steuerung); der gewählte Eintrag ist orange, rückt nach rechts und hat einen blinkenden Pfeil; Pfeiltasten hoch/runter wechseln mit Piepton. Rechts daneben die jeweilige Seite, die Karte fliegt im Hintergrund weiter (links stark, rechts kaum abgedunkelt). Am Fuß ein Laufband mit wechselnden Tipps. Unter 900 px Breite liegt die Navigation als Zeile oben.
- Seite **Spielen**: links die Karte „Dein Kämpfer“ mit der sich drehenden eigenen Figur, Namensfeld und „Outfit ändern“; rechts „Solo spielen“, „Raum erstellen / Code + Beitreten“ und ein Verweis auf die Story mit dem nächsten Schritt. Die Spieleinstellungen (Modus, Karte, Regeln, Bots) sind zu einer Zeile eingeklappt, die die aktuelle Wahl nennt, und klappen auf Klick auf. **Spind** (Figur, Hut, Umhang mit Vorschau – dieselbe Zeichenfläche wandert zwischen den Seiten), **Profil** (Stufe, Talente, legendäre Gegenstände; die Navigation zeigt die Stufe und „neu“ bei freien Talentpunkten), **Optionen** (Maus, Sichtfeld, Lautstärke; Grafik: Bildstil, Auflösung, Bildrate, Schatten, Effekte), **Steuerung** (Tasten nach Bewegen, Kämpfen, Sonstiges). Wechselt die Lage (Pause, Lobby, Rundenende), springt das Menü auf „Spielen“.
- Im Spiel (Esc) zeigt „Spielen“ stattdessen: oben Raumcode mit Einladungslink neben „Weiter“, Team wechseln und Runde verlassen; darunter bei Taktik die Karte „Ausrüstung“ (Hauptwaffe, Zweitwaffe, Gegenstand, gilt ab dem nächsten Einstieg) und die Karte „Runde“ (Modus, Kartenabstimmung, Regeln, Bots – für alle im Raum).
- HUD: Radar (Gegner erscheinen, wenn sie nah sind oder schießen), Uhr mit Punktevergleich, Killfeed, Lebens- und Munitionsanzeige, Nachlade-Ring, Schadenszahlen, mitdrehende Trefferrichtungs-Pfeile, Kill-Banner mit Serien, Ansagen, Fahrzeuganzeige, Todesbildschirm mit Wiedereinstiegs-Balken.
- Klang: räumlich (HRTF) für Schritte, Schüsse und Explosionen anderer, Begrenzer auf dem Ausgang.

## Grafik

Stil: bewusst kantig, alles aus Quadern, aber mit ordentlichem Licht. Filmische Tonwertkurve; der Himmel wird als Umgebungslicht und Spiegelung für alle Oberflächen verwendet. Oberflächen bekommen ihr Relief aus der Normal-Map, Rauheit und dunkle Fugen aus der dritten Textur und einen Schatten am Fuß jeder Wand; die Texturen werden im Weltraum aufgelegt, damit sie sich nie verzerren; bei Regen ist der Boden nass und glänzt. Himmel mit ziehenden Wolken, Sonne und Sternen. Figuren: die animierten Modelle (Beine laufen, stehen oder springen je nach Bewegung, die Arme halten die Waffe im Anschlag; die Waffe folgt der rechten Hand und zeigt immer in Blickrichtung). Der Blick nach oben und unten wird mit übertragen: Oberkörper, Kopf und Waffe neigen sich mit, Bots schauen auf ihr Ziel. Schussspuren und Mündungsfeuer anderer Kämpfer beginnen an der Laufmündung ihrer Figur, nicht am Kopf. Die eigene Waffe mit Händen und Ärmeln, Metall reflektiert den Himmel.

Effekte: Bloom (dezent, nur um wirklich helle Dinge), Farbsäume und Rotstich bei Treffern, Entsättigung im Tod, Druckwelle bei Explosionen, Lichtstrahlen von der Sonne, Sternenhimmel, Kantenlicht auf Figuren, Einschusslöcher und Brandflecken, Patronenhülsen, Mündungsfeuer mit Lichtschein, Trümmer und Staub bei Zerstörung, Wetter (nicht unter Dächern), Bodennebel, Laternen und beleuchtete Fenster, Auflösen der Figuren in Würfel beim Tod, Treffer-Aufblitzen, Pfützen auf Regenkarten. Keine Bewegungs- und keine Tiefenunschärfe.

Gleichartige Blöcke als Instanzen zeichnen, damit die Zahl der Zeichenaufrufe trotz mehrerer hundert Bauteile niedrig bleibt.

Bildstil „Retro 90er“ (Standard; in den Einstellungen auf „Modern“ umschaltbar, wird gemerkt): Das Spiel wird nur 480 Zeilen hoch gerechnet und mit harten Pixeln auf den Bildschirm vergrößert, ohne Kantenglättung; Texturen aus der Nähe zeigen harte Texel. Ein letztes Filter reduziert das Bild auf 32 Stufen je Farbkanal („High Color“) mit geordnetem Dither-Muster. Keine Röhrenmonitor-Zeilen. Dasselbe Filter liefert die Pixel-Effekte: Beim Einstieg setzt sich das Bild in 0,45 s aus groben Blöcken zusammen, im Tod zerfällt es in Blöcke, jede Explosion in der Nähe lässt es kurz grob werden; bei Treffern und wenig Gesundheit (dann pulsierend) fressen sich rote Pixel im Rastermuster vom Bildrand herein. HUD-Balken bestehen aus einzelnen Blöcken. Menü und HUD wechseln auf die Terminal-Pixelschrift VT323 (lokal über `@fontsource`), ohne Kursive, mit harten 3D-Kanten an Karten und Knöpfen statt abgeschnittener Ecken und Weichzeichner, Titel mit gestaffeltem hartem Schatten, Untertitel „wie auf der LAN-Party 1998“ mit blinkendem Cursor. Die Einstellung „Auflösung“ verkleinert auch hier weiter (50 % = 240 Zeilen).

Sparsamkeit: möglichst wenige Zeichenaufrufe. Jede Figur besteht aus einem Skelett-Netz plus je einem Netz für Waffe, Hut und Umhang; Lootboxen und die festen Teile der Fahrzeuge sind je ein Netz mit Farben pro Eckpunkt. Figuren außerhalb des Blickfelds werden weder animiert noch gezeichnet, weiter als 30 m entfernte nur jedes zweite Bild bewegt; die Knochen gehen nur nach einer neuen Pose an die Grafikkarte. Die Schattenkarte wird jedes zweite Bild erneuert. Die Bildrate ist auf 60 Bilder pro Sekunde begrenzt (in den Einstellungen auf „Unbegrenzt“ umschaltbar), hinter dem Menü auf 30. Das Schlussfilter liest ohne Tempo-Unschärfe nur drei statt 18 Bildpunkte; auf dichten Bildschirmen (ab 1,5-facher Pixeldichte) genügt zweifache statt vierfacher Kantenglättung.

## Vorgehen

Baue schrittweise und halte nach jedem Schritt einen lauffähigen Stand: erst Solo-Spiel gegen Bots, dann Multiplayer mit Host-Übergabe, dann Karten, Effekte, Fahrzeuge und Modi. Miss, bevor du optimierst. Sag ehrlich, was du nur automatisiert und nicht „mit der Hand" testen konntest.
