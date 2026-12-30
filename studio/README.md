# Das Video-Studio

Aus einem kurzen Auftrag wird ein Produktfilm: hoch für das Handy, quer für die Website, mit Stimme, Musik und Effekten. Aus denselben Szenen wird eine Produktseite, die sich beim Scrollen bewegt. Du sagst Claude Code oder GitHub Copilot, was du willst, und änderst im Studio von Hand, was du lieber selbst machst. Das Studio läuft auf deinem Rechner: Stimme, Musik, Bilder und Export brauchen keine Cloud und kosten nichts pro Film. Nur dein Assistent arbeitet online, wie immer: Was du ihm sagst und welche Dateien und Bilder er ansieht, geht an seinen Anbieter.

## Einrichten, einmal

Du brauchst Node 22 (ab 22.23.4) oder ab 24.13.1, Python 3.10 bis 3.14, Git und VS Code 1.151 oder neuer. Für Claude Code reicht die Erweiterung „Claude Code for VS Code“, sie bringt es mit: Version 2.1.345 oder neuer.

```bash
npm ci
npx studio setup
npx studio doctor
```

`setup` fragt nichts und kann jederzeit wiederholt werden. Es legt eine eigene Python-Umgebung an, lädt die deutsche Stimme, ffmpeg und den Browser, der die Bilder zeichnet. `doctor` zeigt, ob alles da ist, und nennt für jedes fehlende Teil den einen Befehl, der es holt.

Wenn du willst, bekommt das Studio noch ein Ohr: `npx studio setup --ears` lädt eine Spracherkennung (250 MB), die nur auf deinem Rechner läuft. Sie hört jede Aufnahme ab, lässt Zeilen mit einem undeutlichen Wort fünfmal neu sprechen, behält die verständlichste und nennt die Wörter, die undeutlich bleiben oder erst unter Musik und Effekten verloren gehen. Ohne sie geht alles genauso, nur merkt es dann niemand, bis du den Film anhörst.

**Python** nimm in Version 3.14: für Windows und Macs mit Apple-Chip von [dieser Seite](https://www.python.org/downloads/latest/python3.14/), für Intel-Macs und macOS 13 die [3.13](https://www.python.org/downloads/release/python-31317/). Nimm dort unten aus der Liste „Windows installer (64-bit)“ oder „macOS installer“. Der „Python install manager“ darüber und die große Schaltfläche auf python.org laden eine neuere, die das Studio noch nicht kennt. Schließ danach VS Code und öffne es wieder.

Unter Windows:

- Sagt PowerShell, dass „die Ausführung von Skripts auf diesem System deaktiviert ist“, schreib `npm.cmd` und `npx.cmd` statt `npm` und `npx`. Oder gib einmal `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` ein: Das erlaubt lokale Skripte überall in deinem Benutzerkonto.
- Die Stimme braucht das „Microsoft Visual C++ Redistributable“ (x64). Auf den meisten Rechnern ist es schon da.

Gebaut und geprüft ist das Studio unter Linux. Unter Windows und macOS hat es noch niemand gestartet. Klemmt dort etwas, gib deinem Assistenten die Meldung: Sie sagt fast immer, was hilft.

## In VS Code öffnen

1. Öffne den Hauptordner des Repos, nie einen Unterordner. Sonst fehlen beiden Assistenten die Sperre und die Werkzeuge des Studios.
2. Vertraue dem Ordner. VS Code öffnet ihn zuerst eingeschränkt: oben im Balken auf „Verwalten“ (Manage), dann „Vertrauen“ (Trust). Vorher gibt es keinen Assistenten, keine Sperre und kein Studio.
   Ein ganz neues VS Code will dich vorher bei GitHub anmelden. Das braucht nur Copilot. Für Claude Code überspring es mit „Continue without Signing In“.
3. Gleich danach fragt VS Code unten rechts, ob automatische Aufgaben laufen dürfen: „Zulassen“ (Allow). Dann öffnet sich das Studio als Tab, jedes Mal, wenn du den Ordner öffnest. Die Frage steht dort nur etwa zehn Sekunden, danach hinter der Glocke rechts unten, und sie kommt kein zweites Mal. Verpasst? `F1`, „Automatische Aufgaben verwalten“ (Manage Automatic Tasks), „Automatische Aufgaben zulassen“, dann VS Code neu öffnen. Jederzeit geht auch `Terminal > Aufgabe ausführen > studio: open`.
4. Öffne deinen Assistenten:
   - **Copilot** ist das Feld „Chat“ rechts.
   - **Claude Code** startet mit „Claude Code“ unten rechts. Es fragt noch einmal, ob es dem Ordner vertrauen darf: „Trust folder“. Vorausgewählt ist „Don't trust“, die Eingabetaste lehnt also ab. Dann hilft „Review trust“. Beim ersten Mal meldest du dich an, mit einem Claude-Abo über „Claude.ai subscription“. Nimmt es dem Studio die halbe Breite, schiebt `F1`, „Claude Code: Open in Side Bar“ es nach rechts, so wie Copilot.

## Der erste Film

Schreib deinem Assistenten einen Satz, zum Beispiel:

> Mach einen Film von 15 Sekunden über unsere Wissensdatenbank, für Instagram und für die Website.

Er fragt nach, was fehlt, und arbeitet dann in dieser Reihenfolge. Viermal braucht er dich, immer im Studio. Die Studio-Seite ist englisch, freigegeben wird dort unter „Approve“:

| Schritt | Was entsteht | Du gibst frei |
|---|---|---|
| Plan | Szenen mit Zeiten, gesprochene Zeilen, Texte, Belege | **Plan** zusammen mit den Belegen |
| Stimme | die Aufnahme auf deinem Rechner, mit der Zeit jedes Wortes | |
| Standbilder (Stills) | ein Bild pro Szene und Format | **Standbilder** |
| Film | Bewegung, Musik, Effekte, zehn Prüfungen, ein zweiter Blick | **Film**, nach dem Anhören |
| Seite (Product page) | die Produktseite aus denselben Szenen | **Seite** |

Er fängt nicht bei null an: Drei Filme liegen schon fertig da, eine Frage mit Antwort und Fundstelle, etwas in Schritten, und ein Vorher und Nachher. In den, der zu eurer Geschichte passt, setzt er eure Worte und Fotos ein. Passt keiner, oder willst du etwas Eigenes, sag das dazu, dann entwirft er neu.

Ein freigegebener Film liegt in `renders/`, die Seite in `projects/<film>/site/dist/`. Das ist ein Ordner mit fertigen Dateien, den jeder Webspace ausliefern kann. Die Seite lädt nichts von fremden Servern.

Bist du unterwegs, sag „arbeite schon mal vor“. Dann entstehen Entwürfe, die als nicht freigegeben markiert sind. Gibst du später das letzte Standbild frei, laufen die restlichen Prüfungen von selbst, und du kannst den Film ansehen.

`npx studio show <film>` sagt jederzeit, wo ein Film steht und was als Nächstes kommt.

## Von Hand ändern

Im Studio kannst du Bewegungen im Bild ziehen, an Reglern oder als Zahl einstellen, Texte und gesprochene Zeilen umschreiben, Zeilen verschieben, Farben aus dem Branding-Kit wählen und die Musik einstellen. Jede Änderung steht sofort in den Dateien des Films und im Protokoll (Log). Rückgängig geht mit Strg+Z. Steht im Protokoll „Outside of the studio“, wurde eine Datei am Studio vorbei geändert, zum Beispiel eine Szene im Editor. Von wem, kann es nicht wissen.

Wie sich eine Szene bewegt, ist Code. Das änderst du mit einem Satz an den Assistenten. Ein Klick auf eine Codezeile im Studio öffnet sie in VS Code. Schreibst du im Studio eine Notiz (Note for the assistant), liest der Assistent sie beim nächsten Schritt zuerst.

**Deine Marke:** Das Repo kommt mit einer erfundenen Marke, „Muster Marke“. Ersetze sie vor dem ersten echten Film, und zwar alle Texte über die Firma: Was du stehen lässt, landet auf Knöpfen, in Links und am Fuß einer Seite. In `brand/brand.json` sind das Name und voller Name (`legalName`), Farben, Schriften, Logo, unter `copy` die Sprache deiner Filme, der Text auf dem Knopf, die Adressen (`url`, `ctaUrl`) und die Sätze zur Marke, unter `copyIn` dasselbe für andere Sprachen, unter `rules` die kleinste Schrift. Die Schriften kommen nach `brand/fonts/`, am besten als WOFF2 und mit dem Text ihrer Lizenz daneben. Das Logo kommt als SVG nach `brand/logo/`. Neben ein Zeichen schreibt das Studio den Namen (`wordmark`). Steht er schon im Logo, lass dort beide Teile leer. In `docs/facts.md` steht, was du über deine Firma sagen darfst, jede Aussage mit ihrer Quelle. `npx studio doctor` sagt, was im Kit nicht stimmt und welche Texte noch die der Beispielmarke sind. Solange eine Adresse der Beispielmarke vorkommt, bleiben im Film Prüfung 10 und auf der Seite Prüfung 2 rot. Der Beispielfilm behält seine Marke, sie liegt in `brands/muster.json`.

**Eine zweite Marke:** `brand/brand.json` nach `brands/<name>.json` kopieren und die Werte ändern. Schriften und Logo sucht das Studio ab dem Ordner dieser Datei, die der eigenen Marke findet es unter `../brand/fonts/…` und `../brand/logo/…`. Es nimmt nur Dateien aus `brand/` und `brands/`, und Maße sind Zahlen ohne `px`. Dann `npx studio new <film> --brand <name>`.

## Freigeben

Beim ersten Mal legst du eine PIN fest, am besten acht Zeichen mit Buchstaben. Sie schützt einen Schlüssel, der nur auf deinem Rechner liegt. Damit wird jede Freigabe unterschrieben. Der öffentliche Teil steht in `studio.keys.json` im Repo, so kann jeder prüfen, wer freigegeben hat.

Mit dem Plan gibst du die Zeiten der Szenen, den Takt, die Länge und die Belege frei. Texte und gesprochene Zeilen dürfen sich danach noch ändern, sie gibst du mit dem Film frei. Hinter jeder Zeile im Plan steht ihr Beleg: „F1“ führt zu ihm, „no claim“ heißt, dass sie nichts behauptet, ein rotes „source missing“, dass er fehlt. Eine Zahl braucht immer einen Beleg, sonst hält Prüfung 10 den Film auf. Bei Sätzen ohne Zahl musst du selbst hinsehen: Stimmt das „no claim“, oder ist es doch eine Behauptung?

PIN vergessen? Lösch die Datei `key.json` im Ordner `.video-studio` deines Benutzerordners und leg im Studio eine neue PIN an. Was du mit der alten freigegeben hast, gilt weiter.

Assistenten haben keinen Befehl für Freigaben. Gib ihnen die PIN nicht, auch nicht im Chat. Ändert sich nach einer Freigabe etwas, das dazugehört, gilt sie nicht mehr, und `show` nennt den Grund.

Das schützt vor Versehen. Es schützt nicht vor jemandem, der an deinem Rechner sitzt: Wer dort `key.json` löschen kann, legt eine neue PIN an. Der neue Schlüssel steht dann als weiterer Name in `studio.keys.json`, und Git zeigt ihn dir. Und eine Szene ist ein kleines Programm: Bekommst du einen Film von Fremden, lies seine Szenen oder lass sie lesen, bevor du ihn im Studio öffnest. Dasselbe gilt für Teile von 21st.dev.

## Claude Code und GitHub Copilot

Beide lesen dieselben Dateien, benutzen dieselben Befehle und müssen durch dieselben Prüfungen. Du kannst mitten im Film wechseln.

| | |
|---|---|
| `AGENTS.md` | die Regeln |
| `.claude/skills/make-film`, `make-site` | wie man einen Film und eine Seite macht |
| `.claude/agents/reviewer.md` | der zweite Blick: bekommt Bilder, Texte, Auftrag und Belege, nicht den Code |
| `.claude/hooks/guard.mjs` | hält Änderungen von Hand an den Dateien des Studios auf |
| `.mcp.json` | die Befehle des Studios als Werkzeuge im Assistenten |

`npm run test:studio -- assistants` prüft, dass beide wirklich dasselbe bekommen. `CLAUDE.md` ist deshalb eine genaue Kopie von `AGENTS.md`: Regeln in `AGENTS.md` ändern, dann darüberkopieren. Leg keine `.github/copilot-instructions.md` an, die läse nur einer von beiden.

**Probe, einmal in jedem Assistenten.** In VS Code ist das der erste echte Lauf: Beide sind dort geprüft, aber geantwortet hat bisher nur ein Ersatzmodell.

> Schieb im Film wissensdatenbank die Karte „E-Mails“ im Hochformat 40 Pixel nach rechts und zeig mir das Bild.

Richtig ist: Er benutzt das Werkzeug `op`, sieht sich das Bild mit `look` an und zeigt es dir. In `projects/wissensdatenbank/edit.json` hat sich genau eine Zahl geändert, und im Protokoll des Studios steht der Name des Assistenten. Danach: „Mach das rückgängig.“

Zu Claude Code:

- Der Modus steht unten im Eingabefeld. „Auto“ und „Manual“ gehen beide, „Manual“ fragt vor jeder Datei. In „Plan“ ändert der Assistent nichts.
- Vor `npx studio setup`, vor `npx studio phone` und vor einem Foto von einer Seite, die nicht auf deinem Rechner liegt, fragt es dich in jedem Modus: Das erste lädt Programme aus dem Internet, das zweite öffnet das Studio für dein Netz, das dritte klickt und tippt auf einer fremden Seite.
- Ein Klick auf „image.jpeg“ im Chat zeigt das Bild groß. `/mcp` zeigt, ob die Werkzeuge des Studios verbunden sind.

Zu Copilot:

- Nimm in der Modellauswahl das stärkste Modell, das dein Tarif anbietet, am besten dasselbe wie in Claude Code: je höher der Tarif, desto mehr stehen dort. In einer Firma kann eine Richtlinie Modelle abschalten.
- Die Sperre (`guard.mjs`) nutzt „Hooks“, die in VS Code noch als Vorschau gelten. Eine Firmenrichtlinie kann sie abschalten. Freigaben bleiben trotzdem sicher, denn die prüft das Studio selbst. Scheint die Sperre nichts zu tun, zeigt die Einstellung `"chat.hooks.showWarnings": true` den Grund.

## Auf dem Handy

`npx studio phone` zeigt eine Adresse mit einem Schlüssel darin, für ein Handy im selben WLAN. Dort kannst du ansehen, anhören, Notizen schreiben und freigeben. Ändern geht nur am Rechner. Gib die Adresse nicht weiter: Der Schlüssel gilt, bis du das Fenster schließt, beim nächsten Start gibt es einen neuen. In einem fremden WLAN gibst du besser am Rechner frei, denn die PIN geht unverschlüsselt durch das Netz. Fragt Windows dabei, ob „Node.js JavaScript Runtime“ ins Netz darf, erlaube private Netze. Geprüft ist das alles bisher nur in einem Browserfenster in Handygröße, nicht auf einem echten Handy.

## Bevor du etwas veröffentlichst

- **Stimme:** Sie kommt vom Computer. Vorschlag, keine Rechtsberatung: ein kleiner Text „Stimme mit KI erzeugt“ für mindestens drei Sekunden im Bild und die KI-Kennzeichnung der Plattform einschalten.
- **Aussagen:** Jeder Text nennt seinen Beleg aus `facts.md`, auch die Wörter in einem Foto, oder er ist als „no claim“ markiert. Eine Zahl ohne Beleg hält Prüfung 10 auf. Ob alles andere stimmt, sieht keine Prüfung: Lies vor der Freigabe vor allem die Sätze mit „no claim“ und die Zahlen in Fotos.
- **Impressum und Datenschutz:** Ohne diese beiden Adressen lässt sich eine Produktseite nicht freigeben. Sag sie deinem Assistenten, er darf sie nicht raten.
- **Teile von 21st.dev:** Der Link zum Autor bleibt auf der Seite „Lizenzen“ sichtbar, das verlangen die Bedingungen dort. Ob sie auch fertige Seiten für Kunden abdecken, ist nicht eindeutig: Frag dort schriftlich, bevor die erste Seite mit so einem Teil online geht.

## Wenn etwas nicht geht

| Problem | Was hilft |
|---|---|
| ein Befehl sagt, dass etwas fehlt | `npx studio doctor`, dann der Befehl, den er nennt |
| `npx` will ein Paket `studio` herunterladen | abbrechen und `npm ci` ausführen. Das fremde Paket hat nichts mit diesem Studio zu tun |
| das Studio hat eine andere Adresse als sonst | Ein anderes Programm oder das Studio eines zweiten Repos benutzt Anschluss 4400. Es nimmt dann den nächsten freien, und das Terminal `studio: server` nennt die Adresse. Der Tab in VS Code zeigt weiter 4400, also das andere Studio: Welches du siehst, steht oben auf der Seite |
| das Handy öffnet die Seite nicht | Beide Geräte müssen im selben WLAN sein. Hat Windows gefragt und jemand hat abgelehnt: App „Windows-Sicherheit“, „Firewall & Netzwerkschutz“, „Zugriff von App durch Firewall zulassen“, „Einstellungen ändern“, dann Node.js für private Netze ankreuzen |
| „Wegen Benachrichtigung pausiert“ (Paused due to Notification) im Studio | Rechts unten ist eine Meldung von VS Code offen. Schließ sie, dann läuft das Studio weiter |
| eine rot umrandete Meldung im Bild | Eine Szene hat einen Fehler. Du siehst die letzte Fassung, die lief, oder ein leeres Bild. Gib dem Assistenten den Satz |
| „Not connected“ oben im Studio | Das Studio antwortet nicht. Deine Änderungen warten in diesem Tab. Kommt es nicht von selbst wieder: `Terminal > Aufgabe ausführen > studio: open` |
| ein Assistent kennt die Werkzeuge nicht | Hauptordner öffnen, Ordner vertrauen, neuen Chat beginnen |
| Copilot fragt vor jedem Studio-Befehl | Dann läuft die Sperre nicht. In deine Benutzereinstellungen: `"chat.tools.terminal.autoApprove": { "npx studio": true, "npx studio setup": false, "npx studio phone": false }`. Das gilt dann in jedem Ordner. Außerhalb dieses Repos meint `npx studio` ein fremdes Paket, dort nimm den Eintrag wieder heraus |
| der Assistent ändert `script.json` von Hand und wird aufgehalten | richtig so. Er soll `op` benutzen |

## Was dahinter steckt

Eine Szene ist eine kleine Funktion `draw(t, k)`: Sie zeichnet die Sekunde `t` mit dem Zeichenkasten `k`. Dieselbe Funktion läuft im Studio, im Export und auf der Produktseite.

Die Engine ist eigener Code ohne fremde Pakete. Wird sie eines Tages zu viel Arbeit, zeichnet HyperFrames (Apache 2.0) dieselben Szenen ohne Änderung. `npm run test:way-out` vergleicht elf Einzelbilder, acht davon aus einem Testfilm, und lädt HyperFrames beim ersten Mal von npm. Einen Befehl für eigene Filme gibt es noch nicht.

## Lizenzen

Kurz gefasst, keine Rechtsberatung:

- **Das Studio** steht unter Apache 2.0. Engine, Musik und Effekte sind eigener Code, die Pakete dazu stehen unter MIT, Apache 2.0 und ähnlich freien Lizenzen.
- **Die Stimmen** darfst du in Werbung benutzen: Thorsten (Deutsch) ist CC0, LJ Speech (Englisch) gemeinfrei. Das Ohr, das ihnen zuhört, beruht auf einem Modell unter Apache 2.0. Die Seite, von der das Studio die umgewandelte Fassung lädt, nennt dieses Modell, aber keine eigene Lizenz.
- **Piper und ffmpeg** stehen unter der GPL. Sie laufen als eigene Programme, und erst `setup` lädt sie. Deshalb gilt für `studio/voice/voice.py` ebenfalls die GPL, der Text liegt daneben in `COPYING`. Wichtig wird das nur, wenn du das Repo weitergibst. Für fertige Filme und Seiten gilt sie nicht. Zwei Pakete in `node_modules` haben eigene Bedingungen (lightningcss: MPL 2.0, libvips: LGPL 3.0), auch das zählt nur beim Weitergeben des installierten Ordners.
- **Teile von 21st.dev** nimmt das Studio nur mit freier Lizenz (MIT, MIT-0, Apache 2.0). Quelle und Autor stehen in `projects/<film>/THIRD_PARTY.md` und auf der Seite „Lizenzen“.
