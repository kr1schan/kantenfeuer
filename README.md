# Kantenfeuer

Ein schneller Arena-Shooter für den Browser, allein gegen Bots oder mit bis zu acht Leuten in einem Raum. Alles läuft im Browser; für den Mehrspieler-Betrieb vermittelt ein kleiner Server auf Cloudflare Workers.

Das Spiel ist ein Originalprojekt: Karten und Geräusche werden zur Laufzeit erzeugt. Die Oberflächen-Texturen stammen von [Poly Haven](https://polyhaven.com), die Figuren aus dem Paket „KayKit Adventurers“ von [Kay Lousberg](https://www.kaylousberg.com) – beides gemeinfrei (CC0).

## Was drin ist

- **Zwei Kartentypen**, jede Runde neu aus einem Startwert erzeugt:
  - **Stadt:** Blöcke und enge Gassen mit Häusern, Höfen, Hochständen und Türmen. Die Arena wächst und schrumpft mit der Spielerzahl.
  - **Gelände:** 300 × 300 Meter mit Hügeln, Bergen, einem Dorf, zwei Basen, Panzern und Flugzeugen.
- **Vier Spielmodi:** Jeder gegen jeden, Team-Deathmatch, Eroberung (drei Punkte halten) und Einsatz (Runden ohne Wiedereinstieg).
- **Zwei Regelwerke:**
  - **Arcade:** alle Waffen, Heilung, Lootboxen, Sprungfelder.
  - **Taktik:** Ausrüstung wählen, Wunden verbinden, begrenzte Magazine.
- **Waffen:** Sturmgewehr, Präzisionsgewehr, Schrotflinte, Wurfmesser, Raketenwerfer, Pistole, Maschinenpistole, dazu Hand-, Rauch- und Blendgranaten.
- **Zerstörbare Umgebung:** Wände, Dächer und Stege gehen kaputt und stürzen ein.
- **Bots** in drei Stärken, die Loot sammeln, Punkte erobern und Panzer mit Raketen bekämpfen.
- **Mehrspieler:** Raumcode oder Einladungslink, Lobby, Teamwahl, Kartenabstimmung, Textchat. Verlässt der Host den Raum, übernimmt automatisch ein anderer Spieler.

- **Revolver „Donner“:** Feuertaste halten lädt auf, loslassen schießt – voll aufgeladen mit 2,4-fachem Schaden.
- **Profil:** Stufen, ein Talentbaum mit drei Zweigen (Präzision, Tempo, Zähigkeit) und sieben legendäre Gegenstände, die bei Kills an Mitspielern fallen.

## Lokal starten

Voraussetzung ist Node.js (getestet mit Version 26).

```
npm install
npm run build
npm run server
```

Danach läuft das Spiel samt Vermittlungsserver unter http://localhost:8787.

Zum Entwickeln mit automatischem Neuladen zusätzlich in einem zweiten Terminal:

```
npm run dev
```

Der Entwicklungsserver leitet die Raumverbindungen an den lokalen Vermittlungsserver auf Port 8787 weiter.

## Online stellen

Das Spiel und der Vermittlungsserver laufen zusammen als ein Cloudflare Worker. Ein kostenloser Cloudflare-Account reicht.

```
npx wrangler login
npm run deploy
```

Am Ende der Ausgabe steht die Adresse. Nach Änderungen genügt wieder `npm run deploy`.

## Steuerung

| Taste | Wirkung |
|---|---|
| W A S D | Laufen |
| Leertaste | Springen, gedrückt halten für Bunnyhop |
| C oder linke Umschalttaste | Ducken |
| Maus, Linksklick | Zielen, Feuern |
| Rechtsklick | Visier; mit dem Messer: Werfen |
| R | Nachladen |
| 1–5, Mausrad | Waffe wechseln |
| G / Q / F | Granate / Rauchgranate / Blendgranate |
| B | Wunde verbinden (Taktik-Regeln) |
| E | In Fahrzeug ein- und aussteigen |
| Tab | Punktestand |
| Enter | Chat |
| Esc | Menü |

Im Panzer lenken A und D, die Maus dreht den Turm. Das Flugzeug startet mit gehaltenem W und folgt danach der Blickrichtung; Rechtsklick oder Leertaste wirft eine Bombe.

## Aufbau

| Datei | Inhalt |
|---|---|
| `src/main.js` | das gesamte Spiel: Darstellung, Physik, Bots, Kartengenerator, Netzwerk |
| `src/story.js` | Story-Modus: Figuren, Missionen und Dialoge der Zwischensequenzen |
| `src/figures.js` | Figuren: Modelle laden, Hüte und Umhänge kombinieren, Animation, Vorschau im Spind |
| `public/tex/`, `public/models/` | Texturen und Figurenmodelle (CC0) |
| `index.html` | Menü, HUD und Gestaltung |
| `server/worker.js` | Vermittlungsserver: ein Durable Object pro Raum, leitet Nachrichten weiter und bestimmt den Host |
| `wrangler.jsonc` | Einstellungen für Cloudflare |
| `PROMPT.md` | Beschreibung des Spiels als Auftrag für einen Coding-Agenten |

Als einzige Laufzeit-Bibliothek dient three.js für die Darstellung; es steckt keine Spiele-Engine dahinter.

## Testen

Mit `?debug` in der Adresse startet das Spiel ohne Mausfang, überspringt die Lobby und legt seinen Zustand unter `window.game` offen. `?debug&seed=4` legt zusätzlich die Karte fest. Damit lässt sich das Spiel mit ferngesteuerten Browsern prüfen, auch mit mehreren gleichzeitig für den Mehrspieler-Betrieb.

## Gut zu wissen

- **Schummeln wird erschwert, nicht verhindert.** Der Server liest mit und prüft, was ohne Kartenkenntnis prüfbar ist: Lauftempo, Feuerrate, Schaden pro Sekunde und ob zu jedem Treffer ein Schuss gehört, der beim Schützen beginnt und beim Opfer endet. Der Server führt außerdem ein eigenes Lebenspunkte-Konto je Spieler und ordnet Tode an, die der Raumleiter nicht ausführt, und er wertet die Schüsse statistisch auf Zielhilfen aus. Wer auffällt, wird für 12 Stunden zum Clown: rote Nase, Perücke, Schild und Lichtsäule durch alle Wände, Konfetti statt Kugeln, Hupen, peinliche Chat-Sätze, dreifacher Schaden und 500 Punkte Abzug. Zusätzlich verwirft der Raumleiter Treffer durch Wände, und die Browser der Mitspieler melden dem Server, wenn jemand in Wänden steckt, schwebt oder Treffer ohne Schaden wegsteckt. Grenzen: Ein Zielhilfe-Programm, das plausible Schüsse abgibt, fällt nicht auf, und der Raumleiter selbst lässt sich nur eingeschränkt prüfen – dafür müsste der Server die ganze Runde selbst simulieren.
- **Fortschritt liegt auf dem Server.** Punkte gibt es nur für Kills an echten Mitspielern im selben Raum, nie für Bots und nie im Solo-Spiel. Das Profil hängt an einer zufälligen Kennung im Browser-Speicher; wer ihn löscht, fängt neu an.
- **Kostenloses Kontingent.** Der Vermittlungsserver ist für eine Handvoll Spieler ausgelegt. Vor größeren Runden die aktuellen Limits für Workers und Durable Objects im Cloudflare-Dashboard prüfen.
- **Noch keine Lizenz.** Der Code ist einsehbar, eine Lizenz für die Weiterverwendung ist bisher nicht festgelegt.

## Entstehung

Das Spiel ist im Dialog mit einem Coding-Agenten (Claude Code) entstanden. `PROMPT.md` fasst zusammen, was dabei gebaut wurde, und kann als Ausgangspunkt für einen Nachbau dienen.
