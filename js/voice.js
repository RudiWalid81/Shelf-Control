/* Shelf Control – deutsche Sprachsteuerung */
(function () {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    let recognition = null, listening = false;
    let pendingAdd = null;
    let pendingConfirmation = null;
    const el = id => document.getElementById(id);
    const clean = value => String(value || "").toLocaleLowerCase("de-DE").trim().replace(/[.,!?]/g, "").replace(/\s+/g, " ");
    function say(message) {
        el("voiceStatus").textContent = message;
        if ("speechSynthesis" in window) {
            window.speechSynthesis.cancel();
            const utterance = new SpeechSynthesisUtterance(message);
            utterance.lang = "de-DE";
            window.speechSynthesis.speak(utterance);
        }
    }
    function openPanel(open) {
        el("voicePanel").hidden = !open;
        el("voiceLaunch").setAttribute("aria-expanded", String(open));
        if (open) say(Recognition ? "Bereit. Tippe auf das Mikrofon." : "Dieser Browser unterstützt keine Spracherkennung.");
    }
    function findUnique(name) {
        const matches = items.filter(item => clean(item.name) === clean(name));
        if (matches.length === 1) return matches[0];
        say(matches.length ? "Es gibt mehrere Artikel mit diesem Namen. Bitte präzisiere deine Suche." : "Diesen Artikel finde ich nicht im Lager.");
        return null;
    }
    function spokenDate(raw) {
        const text = String(raw || "").toLocaleLowerCase("de-DE").trim().replace(/^(haltbar bis|bis zum|bis|am)\s+/, "").replace(/,/g, " ").replace(/\s+/g, " ");
        const months = {januar:1,jänner:1,februar:2,maerz:3,märz:3,april:4,mai:5,juni:6,juli:7,august:8,september:9,oktober:10,november:11,dezember:12};
        const days = {erster:1,erste:1,eins:1,eine:1,einen:1,zweiter:2,zweite:2,zwei:2,dritter:3,dritte:3,drei:3,vierter:4,vierte:4,vier:4,fünfter:5,fuenfter:5,fünfte:5,fuenfte:5,fünf:5,sechster:6,sechste:6,sechs:6,siebter:7,siebte:7,sieben:7,achter:8,achte:8,acht:8,neunter:9,neunte:9,neun:9,zehnter:10,zehnte:10,zehn:10,elfter:11,elfte:11,elf:11,zwölfter:12,zwoelfter:12,zwölfte:12,zwoelfte:12,zwölf:12,zwoelf:12,dreizehnter:13,dreizehnte:13,dreizehn:13,vierzehnter:14,vierzehnte:14,vierzehn:14,fünfzehnter:15,fuenfzehnter:15,fünfzehnte:15,fuenfzehnte:15,fünfzehn:15,sechzehnter:16,sechzehnte:16,sechzehn:16,siebzehnter:17,siebzehnte:17,siebzehn:17,achtzehnter:18,achtzehnte:18,achtzehn:18,neunzehnter:19,neunzehnte:19,neunzehn:19,zwanzigster:20,zwanzigste:20,zwanzig:20,einundzwanzigster:21,einundzwanzigste:21,einundzwanzig:21,zweiundzwanzigster:22,zweiundzwanzigste:22,zweiundzwanzig:22,dreiundzwanzigster:23,dreiundzwanzigste:23,dreiundzwanzig:23,vierundzwanzigster:24,vierundzwanzigste:24,vierundzwanzig:24,fünfundzwanzigster:25,fuenfundzwanzigster:25,fünfundzwanzigste:25,fuenfundzwanzigste:25,fünfundzwanzig:25,sechsundzwanzigster:26,sechsundzwanzigste:26,sechsundzwanzig:26,siebenundzwanzigster:27,siebenundzwanzigste:27,siebenundzwanzig:27,achtundzwanzigster:28,achtundzwanzigste:28,achtundzwanzig:28,neunundzwanzigster:29,neunundzwanzigste:29,neunundzwanzig:29,dreißigster:30,dreissigster:30,dreißigste:30,dreissigste:30,dreißig:30,dreissig:30,einunddreißigster:31,einunddreissigster:31,einunddreißigste:31,einunddreissigste:31,einunddreißig:31,einunddreissig:31};
        let day, month, year;
        let match = text.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/);
        if (match) { day=Number(match[1]); month=Number(match[2]); year=Number(match[3]); }
        else {
            const parts = text.split(/\s+/);
            const monthIndex = parts.findIndex(part => months[part]);
            if (monthIndex < 1) return "";
            const dayWord = parts[monthIndex - 1];
            day = /^\d+$/.test(dayWord) ? Number(dayWord) : days[dayWord];
            month = months[parts[monthIndex]];
            const yearWord = parts.slice(monthIndex + 1).find(part => /^\d{4}$/.test(part) || part.startsWith("zweitausend"));
            const spokenYears = {zweitausendfünfundzwanzig:2025,zweitausendfuenfundzwanzig:2025,zweitausendsechsundzwanzig:2026,zweitausendsiebenundzwanzig:2027,zweitausendachtundzwanzig:2028,zweitausendneunundzwanzig:2029,zweitausenddreißig:2030,zweitausenddreissig:2030};
            year = yearWord ? (/^\d+$/.test(yearWord) ? Number(yearWord) : spokenYears[yearWord]) : new Date().getFullYear();
        }
        if (year < 100) year += 2000;
        if (!day || !month || !year) return "";
        const date = new Date(year, month - 1, day);
        if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return "";
        return year + "-" + String(month).padStart(2, "0") + "-" + String(day).padStart(2, "0");
    }
    async function saveVoicePatch(item, patch) {
        if (cloudEnabled && !demoMode) {
            if (!db || !currentUser) return false;
            const dbPatch = { ...patch };
            if (Object.prototype.hasOwnProperty.call(dbPatch, "date")) { dbPatch.best_before = dbPatch.date; delete dbPatch.date; }
            const { error } = await db.from("items").update(dbPatch).eq("id", item.id);
            if (error) { console.error(error); return false; }
        } else if (!demoMode) save();
        Object.assign(item, patch);
        render();
        return true;
    }
    function parseSpokenStorage(rawName) {
        let name = String(rawName || "").trim();
        let place = "";
        let section = "";
        const orderedPlaces = [...storageLocations].sort((a,b) => b.name.length-a.name.length);
        for (const candidate of orderedPlaces) {
            const pattern = new RegExp("\\b" + candidate.name.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\    function parseSpokenStorage(rawName) {
        let name = String(rawName || "").trim();
        let place = "";
        let section = "";
        const sectionPatterns = [
            ["Schublade 1", /(?:in\s+)?(?:der\s+)?schublade\s+(?:eins|1)\b/i],
            ["Schublade 2", /(?:in\s+)?(?:der\s+)?schublade\s+(?:zwei|2)\b/i],
            ["Kühlschranktür", /(?:in\s+)?(?:der\s+)?kühlschranktür\b/i],
            ["Oberes Fach", /(?:ganz\s+)?oben(?:es?\s+fach)?\b/i],
            ["Mittleres Fach", /(?:in\s+)?der\s+mitte\b|mittleres?\s+fach\b/i],
            ["Unteres Fach", /(?:ganz\s+)?unten(?:es?\s+fach)?\b/i]
        ];
        for (const [label, pattern] of sectionPatterns) {
            if (pattern.test(name)) { section = label; name = name.replace(pattern, " ").trim(); break; }
        }
        if (/^Schublade/.test(section)) name = name.replace(/\b(?:oben|unten|mittig|in)\b/gi, " ").replace(/\s+/g, " ").trim();
        const orderedPlaces = [...storageLocations].sort((a,b) => b.name.length-a.name.length);
        for (const candidate of orderedPlaces) {
            const pattern = new RegExp("\\b" + candidate.name.replace(/[.*+?^${}()|[\]\\]/g, "\\    async function execute(raw) {") + "\\b", "i");
            if (pattern.test(name)) { place = candidate.name; name = name.replace(pattern, " ").trim(); break; }
        }
        name = name.replace(/\b(?:in|im|zum|zur|nach|den|dem|der)\b/gi, " ").replace(/\s+/g, " ").trim();
        if (!place && section) {
            const fridges = storageLocations.filter(location => /kühlschrank|kuhlschrank|fridge/i.test(location.name));
            if (fridges.length === 1) place = fridges[0].name;
        }
        return { name, place, section };
    }
") + "\\b", "i");
            if (pattern.test(name)) { place = candidate.name; name = name.replace(pattern, " ").trim(); break; }
        }
        const candidates = [];
        storageLocations.forEach(location => {
            const sections = Array.isArray(location.sections) && location.sections.length
                ? location.sections.map(section => section.label) : (/kühlschrank|kuhlschrank|fridge/i.test(location.name)
                    ? ["Oberes Fach", "Mittleres Fach", "Unteres Fach", "Schublade 1", "Schublade 2", "Kühlschranktür"] : []);
            sections.forEach(label => candidates.push({ place: location.name, label }));
        });
        candidates.sort((a,b) => b.label.length-a.label.length);
        for (const candidate of candidates) {
            const pattern = new RegExp("(?:\\bin\\s+(?:der|dem|die|das)\\s+|\\bim\\s+|\\bins?\\s+)?"+candidate.label.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\    function parseSpokenStorage(rawName) {
        let name = String(rawName || "").trim();
        let place = "";
        let section = "";
        const sectionPatterns = [
            ["Schublade 1", /(?:in\s+)?(?:der\s+)?schublade\s+(?:eins|1)\b/i],
            ["Schublade 2", /(?:in\s+)?(?:der\s+)?schublade\s+(?:zwei|2)\b/i],
            ["Kühlschranktür", /(?:in\s+)?(?:der\s+)?kühlschranktür\b/i],
            ["Oberes Fach", /(?:ganz\s+)?oben(?:es?\s+fach)?\b/i],
            ["Mittleres Fach", /(?:in\s+)?der\s+mitte\b|mittleres?\s+fach\b/i],
            ["Unteres Fach", /(?:ganz\s+)?unten(?:es?\s+fach)?\b/i]
        ];
        for (const [label, pattern] of sectionPatterns) {
            if (pattern.test(name)) { section = label; name = name.replace(pattern, " ").trim(); break; }
        }
        if (/^Schublade/.test(section)) name = name.replace(/\b(?:oben|unten|mittig|in)\b/gi, " ").replace(/\s+/g, " ").trim();
        const orderedPlaces = [...storageLocations].sort((a,b) => b.name.length-a.name.length);
        for (const candidate of orderedPlaces) {
            const pattern = new RegExp("\\b" + candidate.name.replace(/[.*+?^${}()|[\]\\]/g, "\\    async function execute(raw) {") + "\\b", "i");
            if (pattern.test(name)) { place = candidate.name; name = name.replace(pattern, " ").trim(); break; }
        }
        name = name.replace(/\b(?:in|im|zum|zur|nach|den|dem|der)\b/gi, " ").replace(/\s+/g, " ").trim();
        if (!place && section) {
            const fridges = storageLocations.filter(location => /kühlschrank|kuhlschrank|fridge/i.test(location.name));
            if (fridges.length === 1) place = fridges[0].name;
        }
        return { name, place, section };
    }
")+"\\b", "i");
            if (pattern.test(name)) {
                section = candidate.label;
                if (!place) place = candidate.place;
                name = name.replace(pattern, " ").trim();
                break;
            }
        }
        if (!section) {
            const generic = [
                ["Oberes Fach", /(?:ganz\\s+)?oben(?:es?\\s+fach)?\\b/i],
                ["Mittleres Fach", /(?:in\\s+)?der\\s+mitte\\b|mittleres?\\s+fach\\b/i],
                ["Unteres Fach", /(?:ganz\\s+)?unten(?:es?\\s+fach)?\\b/i]
            ];
            for (const [label, pattern] of generic) {
                if (pattern.test(name)) { section = label; name = name.replace(pattern, " ").trim(); break; }
            }
        }
        name = name.replace(/\\b(?:in|im|zum|zur|nach|den|dem|der|die|das)\\b/gi, " ").replace(/\\s+/g, " ").trim();
        if (!place && section) {
            const fridges = storageLocations.filter(location => /kühlschrank|kuhlschrank|fridge/i.test(location.name));
            if (fridges.length === 1) place = fridges[0].name;
        }
        return { name, place, section };
    }
    async function execute(raw) {
        const command = clean(raw);
        el("voiceTranscript").textContent = "Erkannt: „" + raw + "“";
        if (/^(abbrechen|stopp|doch nicht|nein)$/.test(command) && (pendingAdd || pendingConfirmation)) {
            pendingAdd = null; pendingConfirmation = null; say("Okay, abgebrochen."); return;
        }
        if (pendingAdd) {
            const date = spokenDate(raw);
            if (!date) { say("Das Datum habe ich nicht sicher erkannt. Sage zum Beispiel dreißigster Dezember zweitausendsechsundzwanzig oder dreißigster zwölf zweitausendsechsundzwanzig."); return; }
            pendingAdd.date = date;
            pendingConfirmation = { type: "add", item: pendingAdd };
            pendingAdd = null;
            say("Ich habe den " + new Date(date + "T00:00:00").toLocaleDateString("de-DE") + " erkannt. Soll ich den Artikel hinzufügen? Sage ja oder abbrechen.");
            return;
        }
        if (pendingConfirmation && /^(ja|ja bitte|bestätigen|bestätige)$/.test(command)) {
            const action = pendingConfirmation; pendingConfirmation = null;
            if (action.type === "add") {
                const form = el("itemForm");
                el("name").value = action.item.name; el("amount").value = action.item.amount;
                el("date").value = action.item.date; el("place").value = action.item.place || "";
                if (typeof renderStorageSectionOptions === "function") renderStorageSectionOptions(action.item.storage_section || "");
                if (el("storageSection")) el("storageSection").value = action.item.storage_section || "";
                setShelfView("lager");
                if (form.reportValidity()) { form.requestSubmit(); say(action.item.name + " wird hinzugefügt."); }
                else say("Bitte ergänze noch die fehlenden Pflichtangaben im Formular.");
            }
            return;
        }
        if (/^(öffne|oeffne|zeige|wechsle zu) (das )?lager$/.test(command)) {
            setShelfView("lager"); say("Dein Lager ist geöffnet."); return;
        }
        if (/^(öffne|oeffne|zeige|wechsle zu) (die )?einkaufsliste$/.test(command)) {
            setShelfView("shopping"); say("Deine Einkaufsliste ist geöffnet."); return;
        }
        if (/^(öffne|oeffne|zeige|wechsle zu) (die )?(ki )?rezepte?$/.test(command)) {
            setShelfView("recipes"); say("Die Rezeptseite ist geöffnet."); return;
        }
        if (/^(zeige|filtere) (alle )?abgelaufene artikel$/.test(command) || command === "abgelaufene artikel") {
            setShelfView("lager"); setFilter("expired"); say("Ich zeige abgelaufene Artikel."); return;
        }
        if (/^(zeige|filtere) (die )?bald ablaufenden artikel$/.test(command) || command === "bald ablaufende artikel") {
            setShelfView("lager"); setFilter("soon"); say("Ich zeige bald ablaufende Artikel."); return;
        }
        if (/^(zeige|filtere) (alle )?haltbaren artikel$/.test(command)) {
            setShelfView("lager"); setFilter("ok"); say("Ich zeige haltbare Artikel."); return;
        }
        if (/^(zeige )?(alle artikel|alles im lager)$/.test(command)) {
            setShelfView("lager"); setFilter("all"); el("search").value = ""; render(); say("Ich zeige alle Artikel."); return;
        }
        if (/^(öffne|oeffne) (die )?lagerortverwaltung$/.test(command)) { openStorageManager(); say("Die Lagerortverwaltung ist geöffnet."); return; }
        if (/^(öffne|oeffne) (den )?familienmodus$/.test(command)) { openFamilyManager(); say("Der Familienmodus ist geöffnet."); return; }
        if (/^(öffne|oeffne) (die )?einstellungen$/.test(command)) { el("accountMenu").open = true; say("Deine Einstellungen sind geöffnet."); return; }
        if (/^(erstelle|generiere) (rezeptideen|rezepte)$/.test(command)) {
            setShelfView("recipes"); el("recipeGenerate").click(); say("Ich erstelle Rezeptideen aus deinem Lager."); return;
        }
        let tip = raw.match(/^(?:erstelle|gib mir) (?:einen )?einräumtipp für (.+)$/i);
        if (tip) {
            setShelfView("lager"); el("name").value = tip[1].trim(); getStorageTip(); say("Ich hole einen Einräumtipp für " + tip[1] + "."); return;
        }
        if (/^(wie viele|wieviele) artikel habe ich( im lager)?$/.test(command)) {
            const count = items.length; say("Du hast " + count + (count === 1 ? " Artikel" : " Artikel") + " im Lager."); return;
        }
        let shoppingDone = raw.match(/^(?:hake|markiere) (.+?) (?:auf der einkaufsliste )?(?:als erledigt|ab)$/i);
        if (shoppingDone) {
            const found = shelfShoppingItems.filter(entry => clean(entry.product_name) === clean(shoppingDone[1]) && !entry.checked);
            if (found.length !== 1) { say(found.length ? "Diesen Eintrag gibt es mehrfach." : "Der offene Eintrag wurde nicht gefunden."); return; }
            const entry = found[0];
            if (cloudEnabled && !demoMode) {
                const result = await db.from("shopping_list").update({ checked: true, updated_at: new Date().toISOString() }).eq("id", entry.id);
                if (result.error) { say("Der Eintrag konnte nicht abgehakt werden."); return; }
            }
            entry.checked = true; if (!cloudEnabled && !demoMode) shelfSaveLocal();
            shelfRender(); setShelfView("shopping"); say(entry.product_name + " ist abgehakt."); return;
        }
        let shoppingRemove = raw.match(/^(?:entferne|lösche|loesche) (.+?) von der einkaufsliste$/i);
        if (shoppingRemove) {
            const found = shelfShoppingItems.filter(entry => clean(entry.product_name) === clean(shoppingRemove[1]));
            if (found.length !== 1) { say(found.length ? "Diesen Eintrag gibt es mehrfach." : "Der Eintrag wurde nicht gefunden."); return; }
            if (!confirm("Soll " + found[0].product_name + " von der Einkaufsliste entfernt werden?")) { say("Entfernen abgebrochen."); return; }
            await shelfDeleteShopping(found[0].id); setShelfView("shopping"); say("Der Eintrag wurde entfernt."); return;
        }
        let m = raw.match(/^(?:suche nach|suche)\s+(.+)$/i);
        if (m) {
            setShelfView("lager"); setFilter("all"); el("search").value = m[1].trim(); render();
            say("Ich suche nach " + m[1] + "."); return;
        }
        m = raw.match(/^(?:füge|fuege|lege)\s+(?:(\d+)\s+)?(.+?)\s+hinzu(?:\s+(?:haltbar bis|bis zum|bis)\s+(.+))?$/i);
        if (m) {
            let name = m[2].replace(/\s+(?:haltbar bis|bis zum|bis)\s+.*$/i, "").trim();
            const date = spokenDate(raw);
            const spokenStorage = parseSpokenStorage(name);
            name = spokenStorage.name;
            setShelfView("lager"); el("name").value = name; el("amount").value = m[1] || 1;
            el("place").value = spokenStorage.place || "";
            if (typeof renderStorageSectionOptions === "function") renderStorageSectionOptions(spokenStorage.section || "");
            if (el("storageSection")) el("storageSection").value = spokenStorage.section || "";
            if (date) {
                pendingConfirmation = { type: "add", item: { name, amount: Number(m[1] || 1), date, place: spokenStorage.place || "", storage_section: spokenStorage.section || "" } };
                say("Ich habe das MHD " + new Date(date + "T00:00:00").toLocaleDateString("de-DE") + " erkannt. Soll ich " + name + " hinzufügen? Sage ja oder abbrechen.");
            } else {
                pendingAdd = { name, amount: Number(m[1] || 1), place: spokenStorage.place || "", storage_section: spokenStorage.section || "" };
                say("Welches Mindesthaltbarkeitsdatum hat " + name + "? Du kannst zum Beispiel dreißigster Dezember zweitausendsechsundzwanzig sagen.");
            }
            return;
        }
        m = raw.match(/^(?:setze|füge)\s+(.+?)\s+(?:auf die )?einkaufsliste(?:\s+mit (\d+))?$/i);
        if (m) {
            const name = m[1].trim(), amount = Number(m[2] || 1);
            const ok = await shelfUpsertShopping({ product_key: shelfProductKey(name, "Sonstiges"), product_name: name, amount, checked: false, source: "manual" });
            if (ok) { shelfRender(); setShelfView("shopping"); say(name + " steht auf deiner Einkaufsliste."); }
            return;
        }
        m = raw.match(/^(?:ändere|aendere|aktualisiere) (?:das )?mhd von (.+?) auf (.+)$/i);
        if (m) {
            const item = findUnique(m[1]); if (!item) return;
            const date = spokenDate(m[2]);
            if (!date) { say("Das Datum konnte ich nicht erkennen. Sage zum Beispiel dreißigster Dezember zweitausendsechsundzwanzig."); return; }
            const ok = await saveVoicePatch(item, { best_before: date, date });
            say(ok ? "Das MHD von " + item.name + " wurde geändert." : "Das MHD konnte nicht geändert werden.");
            return;
        }
        m = raw.match(/^(?:verschiebe|lagere) (.+?) (?:in|nach) (.+)$/i);
        if (m) {
            const target = parseSpokenStorage(m[2]);
            const item = findUnique(m[1]); if (!item) return;
            const destination = target.place || (target.section ? item.place : "");
            if (!destination) { say("Bitte nenne auch den Lagerort. Deine Lagerorte sind: " + storageLocations.map(x => x.name).join(", ")); return; }
            const patch = { place: destination };
            if (target.section) patch.storage_section = target.section;
            const ok = await saveVoicePatch(item, patch);
            say(ok ? item.name + " liegt jetzt in " + destination + (target.section ? ", " + target.section : "") + "." : "Der Lagerort konnte nicht geändert werden.");
            return;
        }
        m = raw.match(/^(?:erhöhe|erhoehe|reduziere|verringere)\s+(?:die menge von )?(.+?)(?:\s+um (\d+))?$/i);
        if (m) {
            const item = findUnique(m[1]); if (!item) return;
            const delta = /^(erhöhe|erhoehe)/i.test(raw) ? 1 : -1;
            item.amount = Math.max(1, Number(item.amount || 1) + delta * Number(m[2] || 1));
            const ok = await persistItem("update", item);
            render(); say(ok ? "Die Menge von " + item.name + " beträgt jetzt " + item.amount + "." : "Die Änderung konnte nicht gespeichert werden.");
            return;
        }
        m = raw.match(/^(?:lösche|loesche|entferne)\s+(?:den artikel )?(.+)$/i);
        if (m) {
            const item = findUnique(m[1]); if (!item) return;
            if (!confirm("Soll „" + item.name + "“ wirklich aus deinem Lager entfernt werden?")) { say("Löschen abgebrochen."); return; }
            items = items.filter(entry => entry.id !== item.id);
            const ok = await persistItem("delete", { id: item.id });
            if (!ok) items.push(item);
            render(); say(ok ? item.name + " wurde entfernt." : "Der Artikel konnte nicht gelöscht werden.");
            return;
        }
        say("Diesen Befehl kenne ich noch nicht. Probiere: Öffne mein Lager, füge Milch hinzu, ändere das MHD von Milch, verschiebe Milch in den Kühlschrank oder erhöhe Milch um zwei.");
    }
    function listen() {
        if (!Recognition) { say("Bitte nutze einen Browser mit Spracherkennung, zum Beispiel Chrome oder Edge."); return; }
        if (listening) { recognition.stop(); return; }
        recognition = new Recognition();
        recognition.lang = "de-DE";
        recognition.interimResults = false;
        recognition.continuous = false;
        recognition.maxAlternatives = 1;
        recognition.onstart = () => {
            listening = true; el("voiceListen").classList.add("is-listening");
            el("voiceListen").textContent = "Aufnahme läuft …"; say("Ich höre zu. Sprich jetzt deinen Befehl.");
        };
        recognition.onresult = event => {
            const spoken = event.results && event.results[0] && event.results[0][0] ? event.results[0][0].transcript : "";
            if (spoken) execute(spoken).catch(error => { console.error("Sprachsteuerung:", error); say("Der Befehl konnte nicht ausgeführt werden."); });
        };
        recognition.onerror = event => say(event.error === "not-allowed" ? "Mikrofonzugriff verweigert. Bitte erlaube den Zugriff im Browser." : "Spracherkennung fehlgeschlagen: " + event.error);
        recognition.onend = () => {
            listening = false; el("voiceListen").classList.remove("is-listening");
            el("voiceListen").textContent = "● Erneut sprechen";
        };
        try { recognition.start(); } catch (error) { say("Das Mikrofon konnte nicht gestartet werden."); }
    }
    function init() {
        el("voiceLaunch").addEventListener("click", () => openPanel(el("voicePanel").hidden));
        el("voiceClose").addEventListener("click", () => { if (listening) recognition.stop(); openPanel(false); });
        el("voiceListen").addEventListener("click", listen);
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
})();