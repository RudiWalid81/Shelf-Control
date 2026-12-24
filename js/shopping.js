/* Shelf Control – Einkaufsliste und Mindestbestände */
let shelfShoppingItems = [];
let shelfStockThresholds = [];
let shelfShoppingReady = false;
let shelfInstallPrompt = null;

function shelfNormalize(value) { return String(value || "").trim().toLocaleLowerCase("de-DE").replace(/\s+/g, " "); }
function shelfProductKey(name, category) { return shelfNormalize(name) + "::" + shelfNormalize(category || "Sonstiges"); }
function shelfProductGroups() {
    const groups = new Map();
    (items || []).forEach(item => {
        const name = String(item.name || "").trim();
        if (!name) return;
        const category = item.category || "Sonstiges";
        const key = shelfProductKey(name, category);
        const group = groups.get(key) || { product_key:key, product_name:name, category, amount:0 };
        group.amount += Number(item.amount) || 1;
        groups.set(key, group);
    });
    return [...groups.values()].sort((a,b) => a.product_name.localeCompare(b.product_name, "de"));
}
function shelfSaveLocal() {
    if (demoMode) return;
    localStorage.setItem("shelfShoppingItems", JSON.stringify(shelfShoppingItems));
    localStorage.setItem("shelfStockThresholds", JSON.stringify(shelfStockThresholds));
}
function shelfLoadLocal() {
    try {
        shelfShoppingItems = JSON.parse(localStorage.getItem("shelfShoppingItems") || "[]");
        shelfStockThresholds = JSON.parse(localStorage.getItem("shelfStockThresholds") || "[]");
        if (!Array.isArray(shelfShoppingItems)) shelfShoppingItems = [];
        if (!Array.isArray(shelfStockThresholds)) shelfStockThresholds = [];
    } catch (error) { console.error(error); shelfShoppingItems = []; shelfStockThresholds = []; }
    shelfShoppingReady = true;
}
function shelfBuildUI() {
    const layout = document.querySelector(".layout");
    if (!layout || $("shoppingCard")) return;
    const card = document.createElement("section");
    card.className = "card shopping-card";
    card.id = "shoppingCard";
    card.setAttribute("aria-labelledby", "shoppingHeading");
    card.innerHTML = '<div class="card-head"><div><h2 id="shoppingHeading">Einkaufsliste</h2><p class="shopping-family-note" id="shoppingFamilyNote" hidden>Alle Mitglieder können diese Liste gemeinsam bearbeiten.</p></div><span class="shopping-count" id="shoppingCount">0 offene Produkte</span></div>' +
      '<form class="shopping-add-form" id="shoppingAddForm"><input id="shoppingProductName" type="text" maxlength="200" placeholder="Produkt hinzufügen, z. B. Milch" aria-label="Produktname" required><input id="shoppingProductAmount" type="number" min="1" max="999" value="1" aria-label="Menge" required><button type="submit">Hinzufügen</button></form>' +
      '<section class="receipt-import" aria-labelledby="receiptHeading"><div class="receipt-import-head"><div><h3 id="receiptHeading">Kassenbon erkennen</h3><p>Produkte vom Bon übernehmen, statt sie einzeln einzutippen.</p></div><label class="receipt-upload-button" for="receiptImageInput"><span aria-hidden="true">▧</span> Bon fotografieren</label><input id="receiptImageInput" type="file" accept="image/*" capture="environment" hidden></div><p class="receipt-status" id="receiptStatus" aria-live="polite">Das Foto wird direkt auf deinem Gerät ausgewertet.</p><div class="receipt-review" id="receiptReview" hidden><div class="receipt-review-heading"><strong>Erkannte Produkte prüfen</strong><span>Bitte Namen, Menge und MHD kontrollieren.</span></div><div class="receipt-review-list" id="receiptReviewList"></div><div class="receipt-review-actions"><button type="button" class="receipt-cancel-button" id="receiptCancelButton">Verwerfen</button><button type="button" class="receipt-add-button" id="receiptAddButton">Ausgewählte ins Lager übernehmen</button></div></div></section>' +
      '<div class="shopping-list" id="shoppingList" aria-live="polite"></div>' +
      '<section class="threshold-panel" aria-labelledby="thresholdHeading"><h3 id="thresholdHeading">Automatische Nachbestellung</h3><p>Lege für ein Produkt einen Mindestbestand fest. Shelf Control addiert die Mengen aller passenden Lagerartikel. Wird der Mindestbestand unterschritten, erscheint das Produkt automatisch auf der Einkaufsliste.</p>' +
      '<form class="threshold-form" id="thresholdForm"><select id="thresholdProduct" aria-label="Produkt auswählen" required><option value="">Produkt auswählen</option></select><input id="thresholdAmount" type="number" min="1" max="999" value="2" aria-label="Mindestbestand" required><button type="submit">Mindestbestand speichern</button></form><div class="threshold-list" id="thresholdList"></div></section>';
    layout.appendChild(card);
    $("shoppingAddForm").addEventListener("submit", shelfAddManualItem);
    $("thresholdForm").addEventListener("submit", shelfSaveThreshold);
    $("shoppingList").addEventListener("change", shelfShoppingListChange);
    $("shoppingList").addEventListener("click", shelfShoppingListClick);
    $("thresholdList").addEventListener("click", shelfThresholdListClick);
    $("receiptImageInput").addEventListener("change", shelfHandleReceiptFile);
    $("receiptReviewList").addEventListener("input", shelfReceiptReviewChange);
    $("receiptReviewList").addEventListener("change", shelfReceiptReviewChange);
    $("receiptAddButton").addEventListener("click", shelfAddReceiptItems);
    $("receiptCancelButton").addEventListener("click", shelfClearReceiptReview);
}
function shelfRender() {
    const list = $("shoppingList");
    if (!list) return;
    const openCount = shelfShoppingItems.filter(x => !x.checked).length;
    const shared = Boolean(shelfFamily && Number(shelfFamily.memberCount) > 1);
    $("shoppingHeading").textContent = shared ? "Gemeinsame Einkaufsliste" : "Einkaufsliste";
    $("shoppingFamilyNote").hidden = !shared;
    $("shoppingCount").textContent = openCount + (openCount === 1 ? " offenes Produkt" : " offene Produkte");
    list.innerHTML = "";
    if (!shelfShoppingReady) list.innerHTML = '<div class="shopping-empty">Einkaufsliste wird geladen …</div>';
    else if (!shelfShoppingItems.length) list.innerHTML = '<div class="shopping-empty">Deine Einkaufsliste ist noch leer. Du kannst Produkte manuell hinzufügen oder Mindestbestände festlegen.</div>';
    else shelfShoppingItems.slice().sort((a,b) => Number(a.checked)-Number(b.checked) || a.product_name.localeCompare(b.product_name,"de")).forEach(entry => {
        const row = document.createElement("div");
        row.className = "shopping-row" + (entry.checked ? " is-checked" : "");
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox"; checkbox.checked = Boolean(entry.checked); checkbox.dataset.id = entry.id;
        checkbox.setAttribute("aria-label", entry.product_name + " als erledigt markieren");
        const main = document.createElement("div"); main.className = "shopping-row-main";
        const name = document.createElement("span"); name.className = "shopping-row-name"; name.textContent = entry.product_name;
        const meta = document.createElement("span"); meta.className = "shopping-row-meta";
        meta.textContent = entry.source === "automatic" ? "Automatisch wegen Mindestbestand" : "Manuell hinzugefügt";
        main.append(name, meta);
        const amount = document.createElement("span"); amount.className = "shopping-row-amount"; amount.textContent = "× " + (Number(entry.amount) || 1);
        const remove = document.createElement("button"); remove.type = "button"; remove.className = "shopping-row-delete"; remove.dataset.id = entry.id; remove.textContent = "×";
        remove.setAttribute("aria-label", entry.product_name + " entfernen");
        row.append(checkbox, main, amount, remove); list.appendChild(row);
    });
    shelfRenderThresholds();
}
function shelfRenderThresholds() {
    const select = $("thresholdProduct"), list = $("thresholdList");
    if (!select || !list) return;
    const previous = select.value;
    const groups = shelfProductGroups();
    select.innerHTML = '<option value="">Produkt auswählen</option>';
    groups.forEach(group => {
        const option = document.createElement("option"); option.value = group.product_key;
        option.textContent = group.product_name + " (" + group.amount + " vorhanden)";
        select.appendChild(option);
    });
    if (groups.some(group => group.product_key === previous)) select.value = previous;
    list.innerHTML = "";
    if (!shelfStockThresholds.length) {
        const empty = document.createElement("div"); empty.className = "shopping-row-meta";
        empty.textContent = "Noch keine Mindestbestände festgelegt."; list.appendChild(empty); return;
    }
    shelfStockThresholds.slice().sort((a,b) => a.product_name.localeCompare(b.product_name,"de")).forEach(threshold => {
        const row = document.createElement("div"); row.className = "threshold-row";
        const label = document.createElement("span");
        const group = groups.find(x => x.product_key === threshold.product_key);
        label.textContent = threshold.product_name + ": mindestens " + threshold.min_amount + " (aktuell " + (group ? group.amount : 0) + ")";
        const remove = document.createElement("button"); remove.type = "button"; remove.dataset.key = threshold.product_key; remove.textContent = "Entfernen";
        row.append(label, remove); list.appendChild(row);
    });
}
async function shelfLoadCloud() {
    if (demoMode) { shelfShoppingReady = true; shelfRender(); await shelfSyncAutomation(); return; }
    if (!cloudEnabled || !db || !currentUser) { shelfLoadLocal(); shelfRender(); await shelfSyncAutomation(); return; }
    shelfShoppingReady = false; shelfRender();
    const [shoppingResult, thresholdResult] = await Promise.all([
        db.from("shopping_list").select("*").order("created_at", { ascending:true }),
        db.from("stock_thresholds").select("*").order("product_name", { ascending:true })
    ]);
    if (shoppingResult.error || thresholdResult.error) {
        console.error("Einkaufslisten-Datenbank:", shoppingResult.error || thresholdResult.error);
        shelfShoppingReady = false; shelfRender();
        showToast("Bitte zuerst supabase/shopping_list.sql im Supabase SQL Editor ausführen."); return;
    }
    shelfShoppingItems = shoppingResult.data || [];
    shelfStockThresholds = thresholdResult.data || [];
    shelfShoppingReady = true; shelfRender(); await shelfSyncAutomation();
}
async function shelfUpsertShopping(entry) {
    if (demoMode || !cloudEnabled) {
        const index = shelfShoppingItems.findIndex(x => x.product_key === entry.product_key);
        if (index >= 0) shelfShoppingItems[index] = { ...shelfShoppingItems[index], ...entry };
        else shelfShoppingItems.push({ id:crypto.randomUUID(), checked:false, ...entry });
        shelfSaveLocal(); return true;
    }
    if (!currentUser) return false;
    const householdId = shelfFamily?.id;
    if (!householdId) {
        showToast("Haushaltsdaten konnten nicht geladen werden. Bitte lade die Seite neu.");
        return false;
    }
    const payload = { ...entry, household_id:householdId, updated_at:new Date().toISOString() };
    const conflict = "household_id,product_key";
    const { data, error } = await db.from("shopping_list").upsert(payload, { onConflict:conflict }).select("*").single();
    if (error) { console.error(error); showToast("Produkt konnte nicht auf die Einkaufsliste gesetzt werden."); return false; }
    const index = shelfShoppingItems.findIndex(x => x.product_key === data.product_key);
    if (index >= 0) shelfShoppingItems[index] = data; else shelfShoppingItems.push(data);
    return true;
}
async function shelfSyncAutomation() {
    if (!shelfShoppingReady) return;
    const groups = shelfProductGroups();
    for (const threshold of shelfStockThresholds) {
        const group = groups.find(x => x.product_key === threshold.product_key);
        const currentAmount = group ? group.amount : 0;
        const existing = shelfShoppingItems.find(x => x.product_key === threshold.product_key);
        if (currentAmount < Number(threshold.min_amount)) {
            if (existing && existing.source === "manual") continue;
            const neededAmount = Math.max(1, Number(threshold.min_amount)-currentAmount);
            if (existing && existing.source === "automatic" && Number(existing.amount) === neededAmount) continue;
            await shelfUpsertShopping({
                product_key:threshold.product_key, product_name:threshold.product_name,
                amount:neededAmount,
                checked:existing ? Boolean(existing.checked) : false, source:"automatic"
            });
        } else if (existing && existing.source === "automatic") await shelfDeleteShopping(existing.id, false);
    }
    if (!cloudEnabled && !demoMode) shelfSaveLocal();
    shelfRender();
}
async function shelfAddManualItem(event) {
    event.preventDefault();
    const name = $("shoppingProductName").value.trim().replace(/\s+/g," ");
    const amount = Number($("shoppingProductAmount").value);
    if (!name || !Number.isInteger(amount) || amount < 1 || amount > 999) return;
    const ok = await shelfUpsertShopping({ product_key:shelfProductKey(name,"Sonstiges"), product_name:name, amount, checked:false, source:"manual" });
    if (!ok) return;
    $("shoppingProductName").value = ""; $("shoppingProductAmount").value = "1";
    shelfRender(); showToast("Auf die Einkaufsliste gesetzt");
}
async function shelfSaveThreshold(event) {
    event.preventDefault();
    const key = $("thresholdProduct").value, amount = Number($("thresholdAmount").value);
    const group = shelfProductGroups().find(x => x.product_key === key);
    if (!group || !Number.isInteger(amount) || amount < 1 || amount > 999) { showToast("Bitte Produkt und einen gültigen Mindestbestand auswählen."); return; }
    const householdId = shelfFamily?.id;
    if (cloudEnabled && !demoMode && !householdId) {
        showToast("Haushaltsdaten konnten nicht geladen werden. Bitte lade die Seite neu.");
        return;
    }
    const payload = {
        product_key:key, product_name:group.product_name, category:group.category, min_amount:amount,
        ...(householdId ? { household_id:householdId } : {})
    };
    if (cloudEnabled && !demoMode) {
        const conflict = "household_id,product_key";
        const { data, error } = await db.from("stock_thresholds").upsert(payload, { onConflict:conflict }).select("*").single();
        if (error) { console.error(error); showToast("Mindestbestand konnte nicht gespeichert werden."); return; }
        const index = shelfStockThresholds.findIndex(x => x.product_key === key);
        if (index >= 0) shelfStockThresholds[index] = data; else shelfStockThresholds.push(data);
    } else {
        const index = shelfStockThresholds.findIndex(x => x.product_key === key);
        if (index >= 0) shelfStockThresholds[index] = payload; else shelfStockThresholds.push(payload);
        shelfSaveLocal();
    }
    await shelfSyncAutomation(); shelfRender(); showToast("Mindestbestand gespeichert");
}
async function shelfDeleteShopping(id, showMessage=true) {
    const entry = shelfShoppingItems.find(x => x.id === id); if (!entry) return;
    if (cloudEnabled && !demoMode) {
        const { error } = await db.from("shopping_list").delete().eq("id", id);
        if (error) { console.error(error); showToast("Eintrag konnte nicht entfernt werden."); return; }
    }
    shelfShoppingItems = shelfShoppingItems.filter(x => x.id !== id);
    if (!cloudEnabled && !demoMode) shelfSaveLocal();
    shelfRender(); if (showMessage) showToast("Eintrag entfernt");
}
async function shelfShoppingListChange(event) {
    const checkbox = event.target;
    if (!checkbox.matches('input[type="checkbox"][data-id]')) return;
    const id = checkbox.dataset.id, checked = checkbox.checked;
    const entry = shelfShoppingItems.find(x => x.id === id); if (!entry) return;
    if (cloudEnabled && !demoMode) {
        const { error } = await db.from("shopping_list").update({ checked, updated_at:new Date().toISOString() }).eq("id", id);
        if (error) { checkbox.checked = !checked; showToast("Änderung konnte nicht gespeichert werden."); return; }
    }
    entry.checked = checked; if (!cloudEnabled && !demoMode) shelfSaveLocal(); shelfRender();
}
function shelfShoppingListClick(event) {
    const button = event.target.closest("button[data-id]");
    if (button) shelfDeleteShopping(button.dataset.id);
}
async function shelfThresholdListClick(event) {
    const button = event.target.closest("button[data-key]"); if (!button) return;
    const key = button.dataset.key;
    if (cloudEnabled && !demoMode) {
        const { error } = await db.from("stock_thresholds").delete().eq("product_key", key);
        if (error) { console.error(error); showToast("Mindestbestand konnte nicht entfernt werden."); return; }
    }
    shelfStockThresholds = shelfStockThresholds.filter(x => x.product_key !== key);
    const autoEntry = shelfShoppingItems.find(x => x.product_key === key && x.source === "automatic");
    if (autoEntry) await shelfDeleteShopping(autoEntry.id, false);
    if (!cloudEnabled && !demoMode) shelfSaveLocal();
    shelfRender(); showToast("Mindestbestand entfernt");
}

let shelfReceiptCandidates = [];

function shelfParseReceiptText(rawText) {
    const ignored = /^(summe|gesamt|zwischensumme|mwst|ust|netto|brutto|rabatt|kartenzahlung|kreditkarte|ec-karte|visa|mastercard|barzahlung|bar|gegeben|rückgeld|wechselgeld|datum|uhrzeit|kasse|kassierer|bon|beleg|filiale|kundennr|kundennummer|steuer|tse|total|subtotal|tax|change|cash|card|thank you|edeka|rewe|aldi|lidl|kaufland|netto|penny|tegut|rossmann|marktkauf|famila|norma|nahkauf)/i;
    const found = new Map();
    const lines = String(rawText || "").split(/\r?\n/);
    for (let index = 0; index < lines.length; index++) {
        let line = lines[index].replace(/\s+/g, " ").trim();
        if (line.length < 3 || ignored.test(line)) continue;
        let amount = 1;
        const quantity = line.match(/^(\d{1,2})\s*[x×]\s*(.+)$/i);
        if (quantity) { amount = Math.max(1, Number(quantity[1]) || 1); line = quantity[2].trim(); }
        let hasPrice = /\s+\d{1,4}[,.]\d{2}(?:\s*[A-Z])?\s*(?:€|EUR)?$/i.test(line);
        if (!hasPrice && !quantity) {
            const nextLine = (lines[index + 1] || "").trim();
            if (/^\d{1,4}[,.]\d{2}\s*(?:€|EUR)?$/i.test(nextLine)) {
                hasPrice = true;
                index++;
            } else continue;
        }
        line = line.replace(/^\d{6,}\s+/, "");
        line = line.replace(/\s+\d{1,4}[,.]\d{2}(?:\s*[A-Z])?\s*(?:€|EUR)?$/i, "").trim();
        line = line.replace(/\s+(?:€|EUR)\s*$/i, "").trim();
        line = line.replace(/^[*#\-\s]+|[*#\-\s]+$/g, "").trim();
        if (line.length < 3 || line.length > 70 || !/[A-Za-zÄÖÜäöüß]/.test(line)) continue;
        if (/^[\d\s.,:/-]+$/.test(line)) continue;
        if (ignored.test(line)) continue;
        const key = shelfNormalize(line);
        if (!found.has(key)) found.set(key, { name:line, amount, selected:true });
        else found.get(key).amount += amount;
    }
    return [...found.values()];
}

function shelfReceiptCategory(name) {
    if (typeof guessCategory === "function") return guessCategory({ product_name:name });
    const text = name.toLocaleLowerCase("de");
    if (/milch|käse|joghurt|quark|sahne|butter/.test(text)) return "Sonstiges";
    if (/fleisch|wurst|schinken|hähnchen|rind|schwein/.test(text)) return "Fleisch";
    if (/gemüse|salat|tomate|kartoffel/.test(text)) return "Gemüse";
    if (/obst|apfel|banane|beere/.test(text)) return "Obst";
    if (/pizza/.test(text)) return "Pizza";
    if (/suppe|nudel|fertiggericht/.test(text)) return "Fertiggericht";
    return "Sonstiges";
}

function shelfReceiptField(labelText, control) {
    const label = document.createElement("label");
    label.className = "receipt-field";
    const caption = document.createElement("span");
    caption.textContent = labelText;
    label.append(caption, control);
    return label;
}

function shelfRenderReceiptReview() {
    const review = $("receiptReview"), list = $("receiptReviewList");
    if (!review || !list) return;
    list.innerHTML = "";
    const categories = ["Pizza","Fleisch","Gemüse","Obst","Fertiggericht","Sonstiges"];
    shelfReceiptCandidates.forEach((entry, index) => {
        const row = document.createElement("article");
        row.className = "receipt-review-row";
        const top = document.createElement("div");
        top.className = "receipt-review-top";
        const selected = document.createElement("input");
        selected.type = "checkbox"; selected.checked = entry.selected; selected.dataset.index = index; selected.dataset.field = "selected";
        selected.setAttribute("aria-label", entry.name + " übernehmen");
        const name = document.createElement("input");
        name.type = "text"; name.maxLength = 200; name.value = entry.name; name.dataset.index = index; name.dataset.field = "name";
        name.setAttribute("aria-label", "Produktname");
        top.append(selected, name);
        const details = document.createElement("div");
        details.className = "receipt-review-fields";
        const amount = document.createElement("input");
        amount.type = "number"; amount.min = "1"; amount.max = "999"; amount.value = entry.amount; amount.dataset.index = index; amount.dataset.field = "amount";
        amount.setAttribute("aria-label", "Menge");
        const category = document.createElement("select");
        category.dataset.index = index; category.dataset.field = "category"; category.setAttribute("aria-label", "Kategorie");
        categories.forEach(value => { const option = document.createElement("option"); option.value = value; option.textContent = value; category.appendChild(option); });
        category.value = entry.category;
        const place = document.createElement("select");
        place.dataset.index = index; place.dataset.field = "place"; place.setAttribute("aria-label", "Lagerort");
        const noPlace = document.createElement("option"); noPlace.value = ""; noPlace.textContent = "Kein Lagerort"; place.appendChild(noPlace);
        (storageLocations || []).forEach(location => { const option = document.createElement("option"); option.value = location.name; option.textContent = location.name; place.appendChild(option); });
        place.value = entry.place || "";
        const date = document.createElement("input");
        date.type = "date"; date.value = entry.date || ""; date.dataset.index = index; date.dataset.field = "date"; date.setAttribute("aria-label", "Mindesthaltbarkeitsdatum");
        details.append(
            shelfReceiptField("Anzahl", amount),
            shelfReceiptField("Kategorie", category),
            shelfReceiptField("Lagerort", place),
            shelfReceiptField("MHD auf Verpackung", date)
        );
        row.append(top, details);
        list.appendChild(row);
    });
    review.hidden = shelfReceiptCandidates.length === 0;
    $("receiptAddButton").disabled = shelfReceiptCandidates.length === 0;
}

async function shelfHandleReceiptFile(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    const status = $("receiptStatus");
    if (!file.type.startsWith("image/")) { status.textContent = "Bitte ein Bild des Kassenbons auswählen."; event.target.value = ""; return; }
    if (file.size > 12 * 1024 * 1024) { status.textContent = "Das Bild ist zu groß. Bitte ein Foto unter 12 MB verwenden."; event.target.value = ""; return; }
    if (!window.Tesseract) { status.textContent = "Die Texterkennung konnte nicht geladen werden."; event.target.value = ""; return; }
    shelfClearReceiptReview(false);
    status.textContent = "Kassenbon wird gelesen …";
    try {
        const worker = await Tesseract.createWorker("deu+eng", 1, {
            logger: message => {
                if (message.status === "recognizing text") status.textContent = "Texterkennung läuft: " + Math.round((message.progress || 0) * 100) + "%";
                else if (message.status === "loading language traineddata") status.textContent = "Deutsche Texterkennung wird vorbereitet …";
            }
        });
        let result;
        try {
            await worker.setParameters({ preserve_interword_spaces:"1" });
            result = await worker.recognize(file);
        } finally {
            await worker.terminate();
        }
        shelfReceiptCandidates = shelfParseReceiptText(result.data.text).map(entry => ({
            ...entry,
            category:shelfReceiptCategory(entry.name),
            place:"",
            date:""
        }));
        if (!shelfReceiptCandidates.length) {
            status.textContent = "Es wurden keine sicheren Produktnamen erkannt. Bitte ein schärferes Foto versuchen oder die Produkte manuell hinzufügen.";
            return;
        }
        status.textContent = shelfReceiptCandidates.length + " mögliche Produkte erkannt. Bitte jede Zeile prüfen. Das MHD steht normalerweise nicht auf dem Kassenbon und muss von der Verpackung ergänzt werden.";
        shelfRenderReceiptReview();
    } catch (error) {
        console.error("Kassenbon-OCR:", error);
        status.textContent = "Der Kassenbon konnte nicht gelesen werden. Bitte ein helles, scharfes Foto verwenden.";
    } finally {
        event.target.value = "";
    }
}

function shelfReceiptReviewChange(event) {
    const control = event.target.closest("[data-index][data-field]");
    if (!control) return;
    const index = Number(control.dataset.index), field = control.dataset.field;
    if (!Number.isInteger(index) || !shelfReceiptCandidates[index]) return;
    let value = control.type === "checkbox" ? control.checked : control.value;
    if (field === "amount") value = Math.max(1, Math.min(999, Number(value) || 1));
    shelfReceiptCandidates[index][field] = value;
}

function shelfClearReceiptReview(resetStatus=true) {
    shelfReceiptCandidates = [];
    const review = $("receiptReview"), list = $("receiptReviewList");
    if (review) review.hidden = true;
    if (list) list.innerHTML = "";
    if (resetStatus && $("receiptStatus")) $("receiptStatus").textContent = "Das Foto wird direkt auf deinem Gerät ausgewertet.";
    if ($("receiptImageInput")) $("receiptImageInput").value = "";
}

async function shelfAddReceiptItems() {
    const selected = shelfReceiptCandidates.filter(entry => entry.selected);
    if (!selected.length) { showToast("Bitte mindestens ein Produkt auswählen."); return; }
    const invalidName = selected.find(entry => !String(entry.name || "").trim());
    if (invalidName) { showToast("Bitte einen Produktnamen ergänzen."); return; }
    const invalidDate = selected.find(entry => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.date || "")) return true;
        const parts = entry.date.split("-").map(Number);
        const parsed = new Date(parts[0], parts[1] - 1, parts[2]);
        return parsed.getFullYear() !== parts[0] || parsed.getMonth() !== parts[1] - 1 || parsed.getDate() !== parts[2];
    });
    if (invalidDate) {
        showToast("Bitte ein gültiges MHD für „" + invalidDate.name + "“ eintragen.");
        const index = shelfReceiptCandidates.indexOf(invalidDate);
        $("receiptReviewList").querySelector('[data-index="' + index + '"][data-field="date"]')?.focus();
        return;
    }
    const button = $("receiptAddButton");
    button.disabled = true;
    let added = 0;
    const failed = [];
    for (const entry of selected) {
        const item = {
            id:crypto.randomUUID(),
            name:String(entry.name || "").trim(),
            category:entry.category || "Sonstiges",
            amount:Math.max(1, Math.min(999, Number(entry.amount) || 1)),
            place:entry.place || "",
            date:entry.date,
            barcode:""
        };
        if (!item.name || !/^\d{4}-\d{2}-\d{2}$/.test(item.date)) continue;
        items.push(item);
        const saved = await persistItem("insert", item);
        if (saved) added++;
        else { items = items.filter(existing => existing.id !== item.id); failed.push(entry); }
    }
    render();
    if (added) {
        shelfReceiptCandidates = shelfReceiptCandidates.filter(entry => failed.includes(entry));
        if (shelfReceiptCandidates.length) {
            shelfRenderReceiptReview();
            $("receiptStatus").textContent = added + " Artikel übernommen. " + failed.length + " Artikel sind noch offen und können erneut geprüft werden.";
            showToast(added + " Artikel übernommen; " + failed.length + " fehlgeschlagen.");
        } else {
            showToast(added + " Artikel aus dem Kassenbon ins Lager übernommen.");
            shelfClearReceiptReview();
        }
    } else {
        button.disabled = false;
        showToast("Die erkannten Artikel konnten nicht gespeichert werden.");
    }
}

const shelfOriginalPersistItem = persistItem;
persistItem = async function(op, item) {
    const saved = await shelfOriginalPersistItem(op, item);
    if (saved && shelfShoppingReady) await shelfSyncAutomation();
    return saved;
};
const shelfOriginalOnSignedIn = onSignedIn;
onSignedIn = async function(user) {
    await shelfOriginalOnSignedIn(user);
    await shelfLoadCloud();
};
const shelfOriginalRender = render;
render = function() { shelfOriginalRender(); shelfRender(); };
const shelfOriginalSave = save;
save = function() { shelfOriginalSave(); if (typeof shelfShoppingItems !== "undefined" && !cloudEnabled && !demoMode) shelfSaveLocal(); };

// No in-app install button: installation remains available through the browser menu.
shelfBuildUI();
shelfSetupInstall();
if (demoMode || !cloudEnabled) {
    shelfLoadLocal();
    shelfSyncAutomation();
}
shelfRender();
if ("serviceWorker" in navigator && location.protocol === "https:") {
    window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(error => console.error("Service Worker:", error)));
}
