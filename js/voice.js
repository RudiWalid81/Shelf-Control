/* Shelf Control – deutsche Sprachsteuerung */
(function () {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    let recognition = null, listening = false;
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
        const m = raw.match(/(?:haltbar bis|bis zum|bis)\s+(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{2,4})/i);
        if (!m) return "";
        let y = Number(m[3]); if (y < 100) y += 2000;
        const d = Number(m[1]), mo = Number(m[2]);
        const date = new Date(y, mo - 1, d);
        if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return "";
        return y + "-" + String(mo).padStart(2, "0") + "-" + String(d).padStart(2, "0");
    }
    async function execute(raw) {
        const command = clean(raw);
        el("voiceTranscript").textContent = "Erkannt: „" + raw + "“";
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
            const name = m[2].replace(/\s+(?:haltbar bis|bis zum|bis)\s+.*$/i, "").trim();
            const date = spokenDate(raw);
            setShelfView("lager"); el("name").value = name; el("amount").value = m[1] || 1;
            if (date) {
                el("date").value = date;
                if (el("itemForm").reportValidity()) el("itemForm").requestSubmit();
                say(name + " wird zum Lager hinzugefügt.");
            } else {
                el("date").focus();
                say(name + " ist vorbereitet. Ergänze bitte noch das Mindesthaltbarkeitsdatum und speichere den Artikel.");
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
        say("Diesen Befehl kenne ich noch nicht. Probiere: Öffne die Einkaufsliste, suche nach Milch oder erhöhe Milch um zwei.");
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