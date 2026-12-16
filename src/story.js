// Story mode "Operation Kantenbruch": characters, missions and the lines of the cutscenes. Pure data; main.js plays it.
// A cutscene is a list of [who, text]: a character key speaks on stage, "funk:key" speaks over the radio (the camera
// circles above the map), "#" is a title card, "" is the narrator.
// look = [skin, hat, cape] as in figures.js

export const CHARS = {
  hero: { name: 'Du', color: '#ffd27a' }, // name and look come from the player
  mira: { name: 'Mira', color: '#5ee0d0', look: [1, -1, 3] }, // radio operator of the Free Edges
  opa: { name: 'Opa Zinnober', color: '#ff9f43', look: [3, 5, -1] }, // old demolition man
  karl: { name: 'Kantenkarl', color: '#e0705a', look: [2, 0, 0] },
  wanda: { name: 'Würfelwanda', color: '#ff6fa8', look: [4, 2, 2] },
  phil: { name: 'Polyphil', color: '#7fd35c', look: [3, 1, 1] },
  quader: { name: 'Direktor Quader', color: '#f2c14e', look: [2, 4, 0] },
};
export const GRUNT_LOOKS = [[6, -1, -1], [5, -1, -1], [7, -1, -1], [8, -1, -1]]; // "Blockwarte", the rank and file of Quadra

export const CHAPTERS = ['Unterstadt', 'Hafen', 'Hochland', 'Quadra-Turm'];

// type: kills (goal = eliminations), conq (hold the three points), boss, collect (goal = data cores),
// survive (hold out until the clock runs down), wreck (goal = enemy vehicles destroyed)
// foes = opponents on the map at the same time, lives = how often you may fall, time = seconds on the clock
export const MISSIONS = [
  { ch: 0, title: 'Kaltstart', type: 'kills', goal: 12, kind: 'city', size: 15, seed: 1998, foes: 3, allies: [], skill: 0.5, lives: 5, time: 600,
    brief: 'Schalte 12 Blockwarte aus.',
    intro: [
      ['', 'Kantenburg, irgendwann nach der Jahrtausendwende. Die Quadra AG hat das Abrundungsgesetz erlassen: Jede Ecke der Stadt wird glattgeschliffen.'],
      ['', 'Wer Kanten zeigt, verschwindet. Fast alle haben sich gefügt. Fast.'],
      ['funk:mira', 'Hörst du mich? Hier ist Mira von den Freien Kanten. Du bist der Neue, richtig? Gut. Wir haben nämlich sonst niemanden mehr.'],
      ['hero', '…'],
      ['funk:mira', 'Schweigsam. Mag ich. In deinem Viertel patrouillieren Blockwarte. Zeig ihnen, dass die Unterstadt noch Ecken hat.'],
      ['funk:mira', 'Lootboxen heilen dich und füllen Munition auf. Und nicht stehen bleiben – wer steht, wird abgerundet.'],
    ],
    outro: [
      ['funk:mira', 'Sauber. Die Patrouille meldet sich nicht mehr, und ganz Quadra weiß jetzt, dass hier unten jemand zurückschießt.'],
      ['hero', '…'],
      ['funk:mira', 'Genau. Komm zum Treffpunkt. Opa Zinnober will dich kennenlernen. Er riecht nach Schwarzpulver, aber er meint es gut.'],
    ] },
  { ch: 0, title: 'Drei Funkmasten', type: 'conq', goal: 300, kind: 'city', size: 25, seed: 4711, foes: 4, allies: ['opa', 'mira'], skill: 0.6, lives: 5, time: 780,
    brief: 'Erobert die Punkte A, B und C und haltet sie, bis euer Zähler voll ist.',
    intro: [
      ['opa', 'Das ist also der Neue. Dünn. Aber das waren wir alle mal.'],
      ['mira', 'Opa, sei nett. Der Plan: Quadra stört unseren Funk über drei Masten im Viertel. A, B und C.'],
      ['opa', 'Wir stellen uns drauf, bis der Mast uns gehört. Wer mehr Leute im Kreis hat, gewinnt ihn. Ganz altes Spiel.'],
      ['mira', 'Je mehr Masten wir halten, desto schneller läuft unser Zähler. Ist er voll, sendet die ganze Unterstadt wieder frei.'],
      ['hero', '…'],
      ['opa', 'Redet nicht viel. Endlich mal einer, der zuhört. Abmarsch!'],
    ],
    outro: [
      ['mira', 'Wir senden! Hört ihr das? Das ist Radio Freie Kante, und es läuft auf allen drei Masten.'],
      ['opa', 'Fünfzehn Jahre hab ich nur Fahrstuhlmusik von Quadra gehört. Fünfzehn Jahre.'],
      ['funk:karl', 'Hübsche Sendung. Hier spricht Kantenkarl, Bezirksleiter Unterstadt. Ich komme jetzt runter und schalte euch persönlich ab.'],
    ] },
  { ch: 0, title: 'Kantenkarl', type: 'boss', boss: { who: 'karl', hp: 600, dmg: 1.2 }, reserve: 14, kind: 'city', size: 15, seed: 90210, foes: 4, allies: ['opa'], skill: 0.7, lives: 4, time: 600,
    brief: 'Besiege Kantenkarl. Seine Leibwache rückt nach, bis ihr die Reserve ausgeht.',
    intro: [
      ['karl', 'Da seid ihr ja. Ein Opa und ein Stummer. Das ist der große Aufstand?'],
      ['opa', 'Karlchen. Ich kannte dich, da hast du noch Bauklötze gestapelt. Eckige.'],
      ['karl', 'Das war vor dem Gesetz. Heute stapele ich Akten. Und Leute wie euch.'],
      ['hero', '…'],
      ['karl', 'Was guckt der so? Egal. Wache! Rundmachen!'],
    ],
    outro: [
      ['karl', 'Aufhören. Aufhören! Ich … hab seit Jahren nicht mehr so gut gekämpft.'],
      ['opa', 'Fühlt sich gut an, was? Das sind die Kanten, Junge. Die kriegt man nicht weggeschliffen.'],
      ['karl', 'Quader hat uns erzählt, rund sei sicher. Rund rollt bloß weg, wenn es ernst wird. Ich … komme mit euch.'],
      ['hero', '…'],
      ['karl', 'Er nickt. Glaub ich. Ich kenne den Weg zum Hafen. Dort liegen Quaders Datenkerne.'],
    ] },

  { ch: 1, title: 'Datenkerne', type: 'collect', goal: 8, kind: 'city', size: 25, seed: 31337, foes: 4, allies: ['karl'], skill: 0.75, lives: 4, time: 780,
    brief: 'Sammle 8 Datenkerne ein. Die Lichtsäule zeigt dir den nächsten.',
    intro: [
      ['', 'Der Hafen von Kantenburg. Früher wurden hier Kisten verladen. Heute lagert Quadra hier alles, was die Stadt nicht wissen soll.'],
      ['karl', 'In den Datenkernen steht, wo Quader seine Schleifmaschinen baut. Acht Stück, über den ganzen Hafen verteilt.'],
      ['funk:mira', 'Ich sehe sie auf dem Schirm. Sie leuchten, damit Quadras Kuriere sie finden. Dumm für Quadra, praktisch für uns.'],
      ['karl', 'Lauf einfach hinein, dann hast du ihn. Ich halte dir den Rücken frei. Das bin ich dir schuldig.'],
      ['hero', '…'],
    ],
    outro: [
      ['funk:mira', 'Acht von acht! Ich lese gerade mit … oh. Oh nein.'],
      ['karl', 'Was steht drin?'],
      ['funk:mira', 'Die Schleifmaschinen sind fertig. Morgen früh fängt Quader mit dem Hafen an. Und heute Nacht schickt er alles, was er hat, um die Kerne zurückzuholen.'],
    ] },
  { ch: 1, title: 'Die lange Nacht', type: 'survive', kind: 'city', size: 15, seed: 2400, foes: 5, allies: ['karl'], skill: 0.85, lives: 4, time: 420,
    brief: 'Haltet die Stellung, bis die Uhr abgelaufen ist.',
    intro: [
      ['karl', 'Sieben Minuten, bis Mira die Kerne überspielt hat. Sieben Minuten kommen sie aus jeder Gasse.'],
      ['funk:mira', 'Ich mache, so schnell die Leitung hergibt. Die Leitung ist von 1998.'],
      ['karl', 'Du musst niemanden zählen. Du musst nur am Ende noch stehen.'],
      ['hero', '…'],
      ['karl', 'Weißt du, langsam mag ich das an dir.'],
    ],
    outro: [
      ['funk:mira', 'Übertragung komplett! Ihr könnt aufhören, die Armen zu verhauen.'],
      ['karl', 'Sie ziehen ab. Nein – sie machen Platz. Hört ihr das? Dieses Klacken?'],
      ['funk:wanda', 'Guten Abend, meine Eckigen. Würfelwanda mein Name. Ich würfle gern. Und ich treffe immer die Sechs.'],
    ] },
  { ch: 1, title: 'Würfelwanda', type: 'boss', boss: { who: 'wanda', hp: 800, dmg: 1.6 }, reserve: 16, kind: 'city', size: 35, seed: 666, foes: 5, allies: ['karl'], skill: 0.9, lives: 4, time: 720,
    brief: 'Besiege Würfelwanda. Sie trifft hart – bleib in Deckung und in Bewegung.',
    intro: [
      ['wanda', 'Karl. Mein lieber, abtrünniger Karl. Der Direktor ist sehr enttäuscht.'],
      ['karl', 'Wanda ist Quaders Jägerin. Ein Schuss, ein Formular. Bleib nie auf freier Fläche stehen.'],
      ['wanda', 'Und das ist der berühmte Stumme. Sag mal was. Irgendwas. Letzte Worte zum Beispiel.'],
      ['hero', '…'],
      ['wanda', 'Spielverderber. Na schön. Dann würfeln wir.'],
    ],
    outro: [
      ['wanda', 'Eine Eins. Ich habe eine Eins gewürfelt. Das ist mir noch nie passiert.'],
      ['karl', 'Der Hafen bleibt eckig, Wanda. Richte das dem Direktor aus.'],
      ['wanda', 'Richte es ihm selbst aus. Seine Maschinen stehen im Hochland. Aber an Polyphils Panzern kommt ihr nie vorbei.'],
      ['funk:mira', 'Hochland. Panzer. Natürlich. Ich packe die warmen Sachen ein.'],
    ] },

  { ch: 2, title: 'Stahl auf der Wiese', type: 'wreck', goal: 4, kind: 'land', size: 150, seed: 7, foes: 4, allies: ['karl', 'opa'], skill: 0.85, lives: 4, time: 840,
    brief: 'Zerstöre 4 feindliche Fahrzeuge. Mit E steigst du in Panzer und Flugzeug.',
    intro: [
      ['', 'Das Hochland über Kantenburg. Hügel, Wind – und am anderen Ende des Tals das Lager von Polyphils Panzertruppe.'],
      ['opa', 'Endlich frische Luft. Und guck mal, was die Freunde vom Widerstand uns hingestellt haben: Panzer. Eigene!'],
      ['karl', 'E zum Einsteigen. Panzer ignorieren Kugeln – nur Sprengstoff, Raketen und andere Panzer tun ihnen weh.'],
      ['opa', 'Das Flugzeug wirft Bomben. Fliegen ist wie Laufen, nur dass der Boden mehr weh tut.'],
      ['funk:mira', 'Vier Fahrzeuge müssen weg, dann ist der Weg zu den Maschinen frei. Sie stellen ständig neue hin, also beeilt euch.'],
      ['hero', '…'],
    ],
    outro: [
      ['opa', 'Vier Stück Altmetall! Ich hab seit dem Abrundungsgesetz nicht mehr so gelacht.'],
      ['funk:mira', 'Nicht zu früh. Die Maschinen stehen auf Höhe 46, mitten im Tal. Wer die Höhe hält, hält das Hochland.'],
    ] },
  { ch: 2, title: 'Höhe 46', type: 'conq', goal: 350, kind: 'land', size: 150, seed: 46, foes: 4, allies: ['karl', 'opa'], skill: 0.95, lives: 4, time: 900,
    brief: 'Erobert und haltet die drei Punkte im Tal, bis euer Zähler voll ist.',
    intro: [
      ['karl', 'Drei Stellungen: das Dorf in der Mitte und die beiden Hügel davor. Dasselbe Spiel wie bei den Funkmasten, nur mit mehr Landschaft.'],
      ['opa', 'Und mit Panzern. Vergiss die Panzer nicht. Wer im Panzer im Kreis steht, zählt auch.'],
      ['funk:mira', 'Polyphil hat seine besten Leute hier. Sie sind besser als alles, was ihr bisher hattet.'],
      ['hero', '…'],
      ['opa', 'Er sagt, das schaffen wir. Ich kenn den Blick.'],
    ],
    outro: [
      ['funk:mira', 'Die Höhe gehört uns! Die Schleifmaschinen stehen still.'],
      ['funk:phil', 'Stillstehen ist nicht vorgesehen. Hier spricht Polyphil. Ich habe zwölfhundert Arbeitsstunden in diese Maschinen gesteckt.'],
      ['funk:phil', 'Ich komme sie holen. Persönlich. Mit Anlauf.'],
    ] },
  { ch: 2, title: 'Polyphil', type: 'boss', boss: { who: 'phil', hp: 1200, dmg: 1.4 }, reserve: 18, kind: 'land', size: 150, seed: 1200, foes: 5, allies: ['karl', 'opa'], skill: 1, lives: 4, time: 840,
    brief: 'Besiege Polyphil. Raketen und Panzerkanone wirken am besten.',
    intro: [
      ['phil', 'Ihr habt meine Panzer kaputtgemacht. Wisst ihr, wie lange man auf Ersatzteile wartet?'],
      ['opa', 'Sechs bis acht Wochen. War bei mir früher auch so.'],
      ['phil', 'Sechs bis ACHT Wochen! Und jetzt steht ihr auf meinem Hügel.'],
      ['karl', 'Phil, hör zu. Quader lügt euch an. Rund ist nicht sicher. Rund ist nur leise.'],
      ['phil', 'Leise ist gut. Ich mag leise. Ihr seid laut. Also weg mit euch.'],
      ['hero', '…'],
    ],
    outro: [
      ['phil', 'Uff. Na gut. Ihr seid laut UND gut. Das hatte mir keiner gesagt.'],
      ['opa', 'Bleib liegen, Großer. Wo ist Quader?'],
      ['phil', 'Im Turm. Ganz oben. Der Turm ist das Einzige in der Stadt, das noch Ecken hat. Er sagt, einer müsse ja den Überblick behalten.'],
      ['funk:mira', 'Der Quadra-Turm. Dann ist es so weit. Alle zurück in die Stadt.'],
    ] },

  { ch: 3, title: 'Ohne Netz', type: 'kills', goal: 25, kind: 'city', size: 25, seed: 2600, foes: 5, allies: ['karl'], skill: 1.1, lives: 2, time: 780,
    brief: 'Schalte 25 Turmwachen aus. Du hast nur zwei Leben in Reserve.',
    intro: [
      ['', 'Der Platz vor dem Quadra-Turm. Hier endet jede Demonstration, bevor sie anfängt.'],
      ['karl', 'Die Turmwache. Handverlesen. Ich habe die Hälfte davon selbst ausgebildet.'],
      ['funk:mira', 'Unsere Sanitäter kommen hier nicht durch. Wenn du fällst, kann ich dich höchstens zweimal wieder hinstellen.'],
      ['hero', '…'],
      ['karl', 'Fünfundzwanzig Mann. Ich nehme die, die ich schlecht ausgebildet habe.'],
    ],
    outro: [
      ['karl', 'Der Platz ist leer. Ich hätte nie gedacht, dass ich das mal gut finde.'],
      ['funk:mira', 'Schlechte Nachricht: Quader hat den Turm verriegelt. Gute Nachricht: Die Schlüssel liegen als Datenkerne im Viertel. Er hat den Strom abgestellt, damit wir sie nicht finden.'],
      ['funk:mira', 'Noch bessere Nachricht: Sie leuchten im Dunkeln.'],
    ] },
  { ch: 3, title: 'Stromausfall', type: 'collect', goal: 10, kind: 'city', size: 35, seed: 404, foes: 5, allies: ['karl', 'opa'], skill: 1.2, lives: 3, time: 900,
    brief: 'Sammle 10 Schlüsselkerne im verdunkelten Viertel.',
    intro: [
      ['opa', 'Dunkel wie im Kohlenkeller. Hab ich schon erwähnt, dass ich Kohlenkeller mag?'],
      ['karl', 'Zehn Kerne, das ganze Viertel. Die Wache weiß, dass wir sie holen. Sie warten an jedem.'],
      ['funk:mira', 'Folgt den Lichtsäulen. Und passt auf euch auf. Danach gibt es nur noch den Turm.'],
      ['hero', '…'],
    ],
    outro: [
      ['funk:mira', 'Zehn Schlüssel. Die Tür geht auf. Ich … wollte nur sagen: Als du kamst, dachte ich, du hältst keine Woche durch.'],
      ['hero', '…'],
      ['funk:mira', 'Ja. Ich dich auch. Und jetzt geh da rauf und mach die Stadt wieder eckig.'],
    ] },
  { ch: 3, title: 'Direktor Quader', type: 'boss', boss: { who: 'quader', hp: 1600, dmg: 1.5, phase: true }, reserve: 20, kind: 'city', size: 25, seed: 1, foes: 5, allies: ['karl', 'opa'], skill: 1.25, lives: 3, time: 900,
    brief: 'Besiege Direktor Quader.',
    intro: [
      ['quader', 'Willkommen im einzigen Raum der Stadt mit rechten Winkeln. Schön, nicht? Ich habe ihn mir aufgehoben.'],
      ['karl', 'Du predigst Rundungen und sitzt selbst im Würfel.'],
      ['quader', 'Kanten sind Macht, Karl. Deshalb darf sie nur einer haben. Du hast das früher verstanden.'],
      ['opa', 'Ich hab dich früher für einen Vollpfosten gehalten. Ich halte dich immer noch für einen. Vierkant.'],
      ['quader', 'Und der hier? Der Stumme, vor dem meine halbe Belegschaft davongelaufen ist. Hast du gar nichts zu sagen?'],
      ['hero', '…'],
      ['quader', 'Dachte ich mir. Dann runden wir das jetzt ab.'],
    ],
    outro: [
      ['quader', 'Unmöglich. Ich hatte alles berechnet. Jeden Winkel.'],
      ['karl', 'Nur die Leute nicht. Die haben nämlich Ecken.'],
      ['funk:mira', 'Der Turm sendet! Alle Viertel hören mit! Sag was. Irgendwas. Die ganze Stadt wartet.'],
      ['hero', 'Kante zeigen.'],
      ['opa', 'ER KANN SPRECHEN!'],
      ['', 'Am nächsten Morgen hatte Kantenburg wieder Ecken. An manchen stieß man sich. Niemand beschwerte sich.'],
      ['#', 'ENDE\nOperation Kantenbruch'],
      ['#', 'Figuren: KayKit Adventurers · Texturen: Poly Haven\nDanke fürs Spielen!'],
    ] },
];
export const TYPE_NAME = { kills: 'Ausschalten', conq: 'Erobern', boss: 'Bosskampf', collect: 'Sammeln', survive: 'Durchhalten', wreck: 'Zerstören' };
