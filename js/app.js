let items = [];
let demoMode = false;
let productDatabase = {};
let storageLocations = [];
let storageTableReady = true;
let currentFilter = "all";
let currentPlaceFilter = "all";
let codeReader = null;
let scannerControls = null;
let mhdStream = null;
let ocrBusy = false;

const ICON_QR = '<svg class="icon" aria-hidden="true"><use href="#i-qr"/></svg>';
const ICON_TRASH = '<svg class="icon" aria-hidden="true"><use href="#i-trash"/></svg>';

function showToast(message) {
    const toast = document.getElementById("toast");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => toast.classList.remove("show"), 2800);
}

function save() {
    if (demoMode) return;
    localStorage.setItem("freezerItems", JSON.stringify(items));
    localStorage.setItem("lagerProducts", JSON.stringify(productDatabase));
    localStorage.setItem("storageLocations", JSON.stringify(storageLocations));
}

function daysUntil(dateString) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const date = new Date(dateString + "T00:00:00");
    return Math.ceil((date - today) / 86400000);
}

function getStatus(date) {
    const days = daysUntil(date);
    if (days < 0) return { text: "Abgelaufen", className: "red-bg", state: "expired" };
    if (days === 0) return { text: "Heute verbrauchen", className: "yellow-bg", state: "soon" };
    const label = "Noch " + days + (days === 1 ? " Tag" : " Tage");
    if (days <= 30) return { text: label, className: "yellow-bg", state: "soon" };
    return { text: label, className: "green-bg", state: "ok" };
}

function formatDate(date) {
    return new Date(date + "T00:00:00").toLocaleDateString("de-DE");
}

function setFilter(filter) {
    currentFilter = filter;
    document.querySelectorAll("#filterPills .pill").forEach(btn => {
        const active = btn.dataset.filter === filter;
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-pressed", active ? "true" : "false");
    });
    render();
}

function setPlaceFilter(place) {
    currentPlaceFilter = place;
    renderLocationFilters();
    render();
}

function renderLocationFilters() {
    const nav = document.getElementById("locationFilters");
    if (!nav) return;
    nav.innerHTML = "";
    const choices = [{ name: "Alle Orte", value: "all" }, ...storageLocations.map(location => ({
        name: location.name, value: location.name
    }))];
    choices.forEach(choice => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "location-filter" + (currentPlaceFilter === choice.value ? " active" : "");
        button.textContent = choice.name;
        button.setAttribute("aria-pressed", currentPlaceFilter === choice.value ? "true" : "false");
        button.addEventListener("click", () => setPlaceFilter(choice.value));
        nav.appendChild(button);
    });
}

let suggestedStorageLocation = "";

function clearStorageTip() {
    suggestedStorageLocation = "";
    const panel = document.getElementById("aiStorageTip");
    if (panel) panel.hidden = true;
}

async function getStorageTip() {
    const name = document.getElementById("name").value.trim();
    const category = document.getElementById("category").value;
    const button = document.getElementById("aiStorageTipButton");
    const panel = document.getElementById("aiStorageTip");
    const title = document.getElementById("aiTipTitle");
    const reason = document.getElementById("aiTipReason");
    const extra = document.getElementById("aiTipExtra");
    const apply = document.getElementById("aiTipApply");

    if (!name) {
        showToast("Bitte zuerst einen Produktnamen eingeben.");
        document.getElementById("name").focus();
        return;
    }
    if (demoMode) {
        const lowerCategory = category.toLocaleLowerCase("de");
        const preferred = /fleisch|milch|käse|joghurt|pizza|fertig/i.test(name + " " + category)
            ? "Kühlschrank" : (/gemüse|obst/i.test(lowerCategory) ? "Gemüseschublade" : "Vorratsschrank");
        const match = storageLocations.find(location => location.name === preferred) || storageLocations[0];
        panel.hidden = false;
        title.textContent = match ? "Demo-Vorschlag: " + match.name : "Kein Lagerort vorhanden";
        reason.textContent = match
            ? "Beispiel-Einräumtipp für die Vorführung. Im echten Konto erstellt Gemini eine individuelle Empfehlung."
            : "Lege zuerst einen Lagerort an.";
        extra.textContent = "Beachte bei echten Lebensmitteln immer die Lagerhinweise auf der Verpackung.";
        suggestedStorageLocation = match?.name || "";
        panel.classList.remove("is-loading");
        apply.hidden = !suggestedStorageLocation;
        return;
    }
    if (!cloudEnabled || !db || !currentUser) {
        showToast("Die KI-Einräumhilfe benötigt ein angemeldetes Konto.");
        return;
    }
    if (!storageTableReady || storageLocations.length === 0) {
        panel.hidden = false;
        title.textContent = "Noch keine Lagerorte vorhanden";
        reason.textContent = "Lege zuerst über das Konto-Menü deine Lagerorte an. Die KI empfiehlt nur Orte, die du selbst eingerichtet hast.";
        extra.textContent = "";
        panel.classList.remove("is-loading");
        apply.hidden = true;
        return;
    }

    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    button.innerHTML = '<span class="ai-button-icon" aria-hidden="true">✦</span> Einräumtipp wird erstellt …';
    panel.hidden = false;
    panel.classList.add("is-loading");
    title.textContent = "Wir suchen den passenden Lagerort";
    reason.textContent = "Dein Lebensmittel wird mit deinen persönlichen Lagerorten verglichen.";
    extra.textContent = "Das dauert normalerweise nur wenige Sekunden.";
    extra.textContent = "";
    apply.hidden = true;
    suggestedStorageLocation = "";

    try {
        const { data, error } = await db.functions.invoke("storage-tip", {
            body: { productName: name, category }
        });
        if (error) throw error;
        if (!data || !data.ok) throw new Error(data?.error || "Keine Empfehlung erhalten.");

        suggestedStorageLocation = data.locationName || "";
        title.textContent = suggestedStorageLocation
            ? "Vorschlag: " + suggestedStorageLocation
            : "Kein eindeutiger Lagerort gefunden";
        reason.textContent = data.reason || "Prüfe die Lagerhinweise auf der Verpackung.";
        extra.textContent = data.tip || "";
        panel.classList.remove("is-loading");
        apply.hidden = !suggestedStorageLocation;
    } catch (error) {
        console.error("KI-Einräumhilfe:", error);
        title.textContent = "KI-Tipp gerade nicht verfügbar";
        reason.textContent = "Bitte versuche es später erneut. Deine bisherigen Artikeldaten bleiben unverändert.";
        extra.textContent = "";
        panel.classList.remove("is-loading");
        apply.hidden = true;
        showToast("Einräumtipps konnten nicht geladen werden.");
    } finally {
        button.disabled = false;
        button.removeAttribute("aria-busy");
        button.innerHTML = '<span class="ai-button-icon" aria-hidden="true">✦</span> Einräumtipp erneut erstellen';
    }
}

function applyStorageTip() {
    if (!suggestedStorageLocation || !storageLocations.some(location => location.name === suggestedStorageLocation)) {
        showToast("Der vorgeschlagene Lagerort ist nicht mehr vorhanden.");
        clearStorageTip();
        return;
    }
    document.getElementById("place").value = suggestedStorageLocation;
    showToast("Lagerort übernommen");
}

function renderPlaceOptions(selected = "") {
    const select = document.getElementById("place");
    if (!select) return;
    select.innerHTML = '<option value="">Kein Lagerort</option>';
    storageLocations.forEach(location => {
        const option = document.createElement("option");
        option.value = location.name;
        option.textContent = location.name;
        select.appendChild(option);
    });
    select.value = storageLocations.some(location => location.name === selected) ? selected : "";
    renderStorageSectionOptions();
}

function isFridgeLocation(place) {
    return /kühlschrank|kuhlschrank|fridge/i.test(String(place || ""));
}
function isFreezerLocation(place) {
    return /gefrier|freezer|tiefkühl|tiefkuehl/i.test(String(place || ""));
}
function defaultSectionsForLocation(name) {
    if (isFridgeLocation(name)) return [
        { id: "shelf-top", label: "Oberes Fach", type: "shelf" },
        { id: "shelf-middle", label: "Mittleres Fach", type: "shelf" },
        { id: "shelf-bottom", label: "Unteres Fach", type: "shelf" },
        { id: "drawer-1", label: "Schublade 1", type: "drawer" },
        { id: "drawer-2", label: "Schublade 2", type: "drawer" },
        { id: "door", label: "Kühlschranktür", type: "door" }
    ];
    if (isFreezerLocation(name)) return [
        { id: "shelf-top", label: "Oberes Fach", type: "shelf" },
        { id: "shelf-middle", label: "Mittleres Fach", type: "shelf" },
        { id: "shelf-bottom", label: "Unteres Fach", type: "shelf" },
        { id: "drawer-1", label: "Gefrierschublade 1", type: "drawer" },
        { id: "drawer-2", label: "Gefrierschublade 2", type: "drawer" }
    ];
    if (/vorrat|küchen|kuechen|schrank|cupboard|regal|shelf/i.test(String(name || ""))) return [
        { id: "shelf-top", label: "Oberes Regalbrett", type: "shelf" },
        { id: "shelf-middle", label: "Mittleres Regalbrett", type: "shelf" },
        { id: "shelf-bottom", label: "Unteres Regalbrett", type: "shelf" },
        { id: "drawer-1", label: "Schublade 1", type: "drawer" },
        { id: "door", label: "Türfach", type: "door" }
    ];
    return [];
}
function getLocationSections(place) {
    const location = storageLocations.find(entry => entry.name === place);
    const configured = Array.isArray(location?.sections) ? location.sections : [];
    return configured.length ? configured.map(section => section.label) : ["Oben", "Mitte", "Unten"];
}
function shelfSectionsForPlace(place) {
    return getLocationSections(place);
}

function renderStorageSectionOptions(selected = "") {
    const select = document.getElementById("storageSection");
    const place = document.getElementById("place")?.value || "";
    if (!select) return;
    const sections = shelfSectionsForPlace(place);
    select.innerHTML = '<option value="">Fach auswählen (optional)</option>' +
        sections.map(section => '<option value="' + escapeHTML(section) + '">' + escapeHTML(section) + '</option>').join("");
    select.value = sections.includes(selected) ? selected : "";
    select.disabled = !place;
}

function openStorageManager() {
    renderStorageLocations();
    document.getElementById("storageModal").style.display = "flex";
    document.getElementById("accountMenu").open = false;
    if (cloudEnabled && !storageTableReady) {
        showToast("Bitte zuerst die SQL-Datei storage_locations.sql in Supabase ausführen.");
    }
}

function closeStorageManager() {
    document.getElementById("storageModal").style.display = "none";
}

function createFridgeSectionRow(section = { label: "", type: "shelf" }) {
    const row = document.createElement("div");
    row.className = "fridge-section-editor-row";
    const label = document.createElement("input");
    label.type = "text";
    label.maxLength = 48;
    label.value = section.label || "";
    label.placeholder = "z. B. Oberes Fach";
    label.setAttribute("aria-label", "Name des Bereichs");
    label.dataset.sectionLabel = "";

    const typeDetails = document.createElement("details");
    typeDetails.className = "section-type-details";
    const typeSummary = document.createElement("summary");
    const type = document.createElement("select");
    type.setAttribute("aria-label", "Art des Bereichs");
    [["shelf", "Ablagefläche"], ["drawer", "Schublade"], ["door", "Türfach"], ["basket", "Korb"], ["rack", "Einschub / Gitter"], ["compartment", "Sonstiger Bereich"]].forEach(([value, text]) => {
        const option = document.createElement("option"); option.value = value; option.textContent = text; type.appendChild(option);
    });
    type.value = section.type || "shelf";
    type.dataset.sectionType = "";
    const updateTypeLabel = () => { typeSummary.textContent = "Art: " + type.options[type.selectedIndex].text; };
    updateTypeLabel();
    type.addEventListener("change", updateTypeLabel);
    typeDetails.append(typeSummary, type);

    const remove = document.createElement("button");
    remove.type = "button"; remove.className = "fridge-section-remove";
    remove.textContent = "×"; remove.setAttribute("aria-label", "Bereich entfernen");
    remove.title = "Bereich entfernen";
    remove.addEventListener("click", () => row.remove());
    row.append(label, typeDetails, remove);
    return row;
}

function createStoragePhotoControls(rows, location) {
    const photoPanel = document.createElement("div");
    photoPanel.className = "storage-photo-panel";
    const copy = document.createElement("div");
    const title = document.createElement("strong"); title.textContent = "Automatisch erkennen";
    const help = document.createElement("p"); help.textContent = "Fotografiere den geöffneten Lagerort. Die KI schlägt passende Bereiche vor, die du anschließend prüfen kannst.";
    copy.append(title, help);

    const input = document.createElement("input");
    input.type = "file"; input.accept = "image/*"; input.capture = "environment";
    input.className = "storage-photo-input"; input.setAttribute("aria-label", "Foto vom Lagerort auswählen oder aufnehmen");
    const label = document.createElement("label");
    label.className = "storage-photo-button";
    label.textContent = "Foto aufnehmen oder auswählen";
    label.appendChild(input);
    const status = document.createElement("p"); status.className = "storage-photo-status"; status.setAttribute("aria-live", "polite");
    const privacy = document.createElement("small"); privacy.className = "storage-photo-privacy";
    privacy.textContent = "Das Foto wird an Google Gemini zur Analyse gesendet, aber nicht in Shelf Control gespeichert.";

    input.addEventListener("change", async () => {
        const file = input.files && input.files[0];
        if (!file) return;
        if (!db || !currentUser || demoMode) { showToast("Die Fotoerkennung benötigt ein angemeldetes Konto."); input.value = ""; return; }
        if (!file.type.startsWith("image/")) { showToast("Bitte wähle ein Bild aus."); input.value = ""; return; }
        if (file.size > 12 * 1024 * 1024) { showToast("Das Foto darf höchstens 12 MB groß sein."); input.value = ""; return; }
        input.disabled = true; label.classList.add("is-loading"); status.textContent = "Foto wird vorbereitet …";
        try {
            const bitmap = await createImageBitmap(file);
            const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
            const canvas = document.createElement("canvas");
            canvas.width = Math.max(1, Math.round(bitmap.width * scale));
            canvas.height = Math.max(1, Math.round(bitmap.height * scale));
            const context = canvas.getContext("2d");
            context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            bitmap.close();
            const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.82));
            if (!blob) throw new Error("Bild konnte nicht vorbereitet werden.");
            const base64 = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
                reader.onerror = reject; reader.readAsDataURL(blob);
            });
            status.textContent = "Die KI sucht nach sichtbaren Bereichen …";
            const { data, error } = await db.functions.invoke("analyze-storage-photo", {
                body: { imageBase64: base64, mimeType: "image/jpeg", locationName: location.name }
            });
            if (error) throw error;
            if (!data?.ok || !Array.isArray(data.sections)) throw new Error(data?.error || "Keine Bereiche erkannt.");
            const existing = new Set([...rows.querySelectorAll("[data-section-label]")].map(el => el.value.trim().toLocaleLowerCase()));
            let added = 0;
            data.sections.forEach(section => {
                const label = String(section.label || "").trim().slice(0, 48);
                if (!label || existing.has(label.toLocaleLowerCase())) return;
                rows.appendChild(createFridgeSectionRow({ label, type: ["shelf","drawer","door","basket","rack","compartment"].includes(section.type) ? section.type : "compartment" }));
                existing.add(label.toLocaleLowerCase()); added++;
            });
            status.textContent = added
                ? added + " Bereiche gefunden. Prüfe die Vorschläge und speichere sie."
                : "Keine neuen Bereiche gefunden. Du kannst sie manuell hinzufügen.";
        } catch (error) {
            console.error("Storage photo analysis:", error);
            status.textContent = "Fotoanalyse nicht möglich. Du kannst die Bereiche manuell einrichten.";
            showToast("Fotoanalyse gerade nicht möglich.");
        } finally {
            input.disabled = false; label.classList.remove("is-loading"); input.value = "";
        }
    });
    photoPanel.append(copy, label, status, privacy);
    return photoPanel;
}

function renderFridgeEditor(location) {
    const panel = document.createElement("div");
    panel.className = "fridge-config-panel";
    panel.dataset.fridgeConfig = location.id;
    const heading = document.createElement("strong"); heading.textContent = "Bereiche für " + location.name;
    const note = document.createElement("p"); note.textContent = "Lass sie per Foto erkennen oder passe die Liste direkt an.";
    const rows = document.createElement("div"); rows.className = "fridge-section-editor-list";
    const sections = Array.isArray(location.sections) && location.sections.length ? location.sections : defaultSectionsForLocation(location.name);
    sections.forEach(section => rows.appendChild(createFridgeSectionRow(section)));

    const photoPanel = createStoragePhotoControls(rows, location);
    const manual = document.createElement("details"); manual.className = "storage-manual-add";
    const manualSummary = document.createElement("summary"); manualSummary.textContent = "Bereich manuell hinzufügen";
    const addControls = document.createElement("div"); addControls.className = "fridge-section-add";
    const newLabel = document.createElement("input"); newLabel.type = "text"; newLabel.maxLength = 48; newLabel.placeholder = "Name des Bereichs";
    const newType = document.createElement("select");
    [["shelf", "Ablagefläche"], ["drawer", "Schublade"], ["door", "Türfach"], ["basket", "Korb"], ["rack", "Einschub / Gitter"], ["compartment", "Sonstiger Bereich"]].forEach(([value, label]) => {
        const option = document.createElement("option"); option.value = value; option.textContent = label; newType.appendChild(option);
    });
    const add = document.createElement("button"); add.type = "button"; add.className = "location-edit"; add.textContent = "Hinzufügen";
    add.addEventListener("click", () => {
        const label = newLabel.value.trim();
        if (!label) { showToast("Bitte gib einen Namen ein."); newLabel.focus(); return; }
        if ([...rows.querySelectorAll("[data-section-label]")].some(input => input.value.trim().toLocaleLowerCase() === label.toLocaleLowerCase())) {
            showToast("Diesen Bereich gibt es bereits."); return;
        }
        rows.appendChild(createFridgeSectionRow({ label, type: newType.value }));
        newLabel.value = "";
    });
    addControls.append(newLabel, newType, add);
    manual.append(manualSummary, addControls);

    const saveButton = document.createElement("button"); saveButton.type = "button"; saveButton.className = "fridge-config-save"; saveButton.textContent = "Änderungen speichern";
    saveButton.addEventListener("click", async () => {
        const next = [...rows.querySelectorAll(".fridge-section-editor-row")].map((row, index) => ({
            id: "section-" + (index + 1), label: row.querySelector("[data-section-label]").value.trim(),
            type: row.querySelector("[data-section-type]").value
        })).filter(section => section.label);
        if (!next.length) { showToast("Bitte lege mindestens einen Bereich an."); return; }
        if (new Set(next.map(section => section.label.toLocaleLowerCase())).size !== next.length) { showToast("Jeder Bereich braucht einen eindeutigen Namen."); return; }
        const previous = location.sections;
        location.sections = next;
        if (!await persistStorageLocation("update", location)) { location.sections = previous; return; }
        if (!cloudEnabled) save();
        renderStorageLocations();
        renderStorageSectionOptions(document.getElementById("storageSection")?.value || "");
        render();
        showToast("Aufteilung gespeichert");
    });
    panel.append(heading, note, photoPanel, rows, manual, saveButton);
    return panel;
}

function renderStorageLocations() {
    const list = document.getElementById("storageLocationList");
    list.innerHTML = "";
    if (!storageLocations.length) {
        const empty = document.createElement("p");
        empty.className = "helper-text";
        empty.textContent = "Du hast noch keine Lagerorte angelegt.";
        list.appendChild(empty);
        return;
    }
    storageLocations.forEach(location => {
        const wrapper = document.createElement("div");
        wrapper.className = "storage-location-entry";
        const row = document.createElement("div");
        row.className = "storage-location-row";
        const name = document.createElement("span"); name.textContent = location.name;
        const actions = document.createElement("div"); actions.className = "storage-location-actions";
        {
            const configure = document.createElement("button");
            configure.type = "button"; configure.className = "location-edit";
            configure.textContent = "Bereiche einrichten";
            configure.addEventListener("click", () => {
                const existing = wrapper.querySelector(".fridge-config-panel");
                if (existing) { existing.remove(); configure.textContent = "Fächer einrichten"; }
                else { wrapper.appendChild(renderFridgeEditor(location)); configure.textContent = "Schließen"; }
            });
            actions.appendChild(configure);
        }
        const edit = document.createElement("button");
        edit.type = "button"; edit.className = "location-edit"; edit.textContent = "Umbenennen";
        edit.addEventListener("click", () => renameStorageLocation(location.name));
        const remove = document.createElement("button");
        remove.type = "button"; remove.className = "location-delete"; remove.textContent = "Löschen";
        remove.addEventListener("click", () => deleteStorageLocation(location.name));
        actions.append(edit, remove);
        row.append(name, actions); wrapper.appendChild(row); list.appendChild(wrapper);
    });
}

async function addStorageLocation(event) {
    event.preventDefault();
    const input = document.getElementById("newStorageLocation");
    const name = input.value.trim().replace(/\s+/g, " ");
    if (!name || name.length > 80) {
        showToast("Bitte einen Namen mit höchstens 80 Zeichen eingeben.");
        return;
    }
    if (storageLocations.some(location => location.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
        showToast("Diesen Lagerort gibt es bereits.");
        return;
    }
    const location = { id: crypto.randomUUID(), name, sections: defaultSectionsForLocation(name) };
    if (!await persistStorageLocation("insert", location)) return;
    storageLocations.push(location);
    if (!cloudEnabled) save();
    storageLocations.sort((a, b) => a.name.localeCompare(b.name, "de"));
    input.value = "";
    renderStorageLocations();
    renderPlaceOptions();
    renderLocationFilters();
    render();
    showToast("Lagerort hinzugefügt");
}

async function renameStorageLocation(oldName) {
    const nextName = prompt("Neuer Name für „" + oldName + "“:", oldName);
    if (nextName === null) return;
    const name = nextName.trim().replace(/\s+/g, " ");
    if (!name || name.length > 80) {
        showToast("Bitte einen Namen mit höchstens 80 Zeichen eingeben.");
        return;
    }
    if (storageLocations.some(location => location.name.toLocaleLowerCase() === name.toLocaleLowerCase() && location.name !== oldName)) {
        showToast("Diesen Lagerort gibt es bereits.");
        return;
    }
    const location = storageLocations.find(entry => entry.name === oldName);
    if (!location) return;
    const affected = items.filter(item => item.place === oldName);
    if (cloudEnabled && currentUser) {
        const itemResult = await db.from("items").update({ place: name }).eq("place", oldName);
        if (itemResult.error) { await handleSyncError(itemResult.error); return; }
    }
    if (!await persistStorageLocation("update", { ...location, name })) return;
    location.name = name;
    affected.forEach(item => { item.place = name; });
    if (currentPlaceFilter === oldName) currentPlaceFilter = name;
    if (!cloudEnabled) save();
    storageLocations.sort((a, b) => a.name.localeCompare(b.name, "de"));
    renderStorageLocations();
    renderPlaceOptions(document.getElementById("place").value);
    renderLocationFilters();
    render();
    showToast("Lagerort umbenannt");
}

async function deleteStorageLocation(name) {
    const affected = items.filter(item => item.place === name);
    const question = affected.length
        ? "Der Lagerort wird von " + affected.length + " Artikel(n) verwendet. Beim Löschen wird deren Lagerort entfernt. Fortfahren?"
        : "Diesen Lagerort wirklich löschen?";
    if (!confirm(question)) return;
    if (cloudEnabled && currentUser && affected.length) {
        const itemResult = await db.from("items").update({ place: "" }).eq("place", name);
        if (itemResult.error) { await handleSyncError(itemResult.error); return; }
    }
    const location = storageLocations.find(entry => entry.name === name);
    if (!location || !await persistStorageLocation("delete", location)) return;
    storageLocations = storageLocations.filter(entry => entry.name !== name);
    affected.forEach(item => { item.place = ""; });
    if (currentPlaceFilter === name) currentPlaceFilter = "all";
    if (!cloudEnabled) save();
    renderStorageLocations();
    renderPlaceOptions();
    renderLocationFilters();
    render();
    showToast("Lagerort gelöscht");
}

function changeAmount(id, delta) {
    const item = items.find(x => x.id === id);
    if (!item) return;
    const next = (Number(item.amount) || 1) + delta;
    if (next <= 0) {
        removeItem(id);
        return;
    }
    item.amount = next;
    persistItem("update", item);
    render();
}

function render() {
    const container = document.getElementById("items");
    const search = document.getElementById("search").value.toLowerCase();

    let filtered = items.filter(item => {
        const matchesSearch =
            (item.name || "").toLowerCase().includes(search) ||
            (item.category || "").toLowerCase().includes(search) ||
            (item.place || "").toLowerCase().includes(search) ||
            (item.barcode || "").includes(search);

        if (!matchesSearch) return false;
        if (currentFilter !== "all" && getStatus(item.date).state !== currentFilter) return false;
        if (currentPlaceFilter !== "all" && (item.place || "") !== currentPlaceFilter) return false;
        return true;
    });

    filtered.sort((a, b) => new Date(a.date) - new Date(b.date));
    container.innerHTML = "";

    if (filtered.length === 0) {
        container.innerHTML = items.length === 0
            ? `<div class="empty"><strong>Das Lager ist noch leer</strong><span>Lege den ersten Artikel über das Formular an. Name, EAN, Ort und Haltbarkeit reichen aus.</span></div>`
            : `<div class="empty"><strong>Keine passenden Artikel</strong><span>Passe die Suche oder den Filter oben an.</span></div>`;
    }

    filtered.forEach(item => {
        const status = getStatus(item.date);
        const div = document.createElement("div");
        div.className = "item";
        div.setAttribute("role", "listitem");
        div.dataset.state = status.state;
        const place = (item.place || "").trim();
        div.innerHTML = `
            <div class="item-main">
                <div class="item-line">
                    <span class="item-name">${escapeHTML(item.name)}</span>
                    <span class="leader" aria-hidden="true"></span>
                    <span class="cell-date"><span class="visually-hidden">Haltbar bis </span>${formatDate(item.date)}</span>
                </div>
                <div class="item-sub">
                    <span class="details">${escapeHTML(item.category || "Sonstiges")} · ${place ? escapeHTML(place) : "Kein Ort"}${item.barcode ? ` · <span class="ean">EAN ${escapeHTML(item.barcode)}</span>` : ""}</span>
                    <span class="badge ${status.className}">${status.text}</span>
                </div>
            </div>
            <div class="qty-control">
                <button type="button" class="qty-btn" onclick="changeAmount('${item.id}', -1)" title="Menge verringern" aria-label="Menge verringern">−</button>
                <span class="qty-val" aria-label="Menge">${Number(item.amount) || 1}</span>
                <button type="button" class="qty-btn" onclick="changeAmount('${item.id}', 1)" title="Menge erhöhen" aria-label="Menge erhöhen">+</button>
            </div>
            <div class="actions">
                <button type="button" class="qr-button" onclick="showQR('${item.id}')" title="QR-Code anzeigen" aria-label="QR-Code anzeigen">${ICON_QR}</button>
                <button type="button" class="delete-button" onclick="removeItem('${item.id}')" title="Artikel entfernen" aria-label="Artikel entfernen">${ICON_TRASH}</button>
            </div>`;
        container.appendChild(div);
    });
    updateStats();
}

function updateStats() {
    let ok = 0, soon = 0, expired = 0;
    items.forEach(item => {
        const days = daysUntil(item.date);
        if (days < 0) expired++;
        else if (days <= 30) soon++;
        else ok++;
    });
    const total = items.length;
    document.getElementById("total").textContent = total;
    document.getElementById("headerCount").textContent = total;
    document.getElementById("ok").textContent = ok;
    document.getElementById("soon").textContent = soon;
    document.getElementById("expired").textContent = expired;

    const share = count => (total ? (count / total) * 100 : 0) + "%";
    document.getElementById("barOk").style.width = share(ok);
    document.getElementById("barSoon").style.width = share(soon);
    document.getElementById("barExpired").style.width = share(expired);
}

function setStatus(message) {
    document.getElementById("productStatus").textContent = message;
}

function guessCategory(product) {
    const text = ((product.categories || "") + " " + (product.product_name || "")).toLocaleLowerCase("de-DE");
    if (/chips|snack|knabber|crisp|cracker|popcorn|nüsse|nuesse/.test(text)) return "Chips & Snacks";
    if (/öl|oel|olive oil|sunflower oil|rapsöl|rapsoel/.test(text)) return "Öl";
    if (/fisch|lachs|thunfisch|sardine|meeresfrucht/.test(text)) return "Fisch";
    if (/soße|sosse|sauce|dressing|ketchup|mayonnaise|senf/.test(text)) return "Soßen & Dressings";
    if (/backware|brot|toast|brötchen|broetchen|croissant|kuchen|gebäck|gebaeck/.test(text)) return "Backwaren";
    if (/getränk|getraenk|saft|wasser|limonade|cola|tee|kaffee/.test(text)) return "Getränke";
    if (/konserve|dose|bohnen|mais|erbsen|passierte tomaten/.test(text)) return "Konserven";
    if (/pizza/.test(text)) return "Pizza";
    if (/fleisch|wurst|schinken|hähnchen|haehnchen|rind|schwein/.test(text)) return "Fleisch";
    if (/gemüse|gemuese|salat|tomate|kartoffel/.test(text)) return "Gemüse";
    if (/obst|apfel|banane|beere/.test(text)) return "Obst";
    if (/fertiggericht|gericht|suppe|nudel/.test(text)) return "Fertiggericht";
    return "Sonstiges";
}

function fillProduct(product, barcode) {
    document.getElementById("name").value = product.product_name || product.product_name_de || "";
    const category = guessCategory(product);
    document.getElementById("category").value = category;
    document.getElementById("barcode").value = barcode;
    const brand = product.brands ? ` (${product.brands})` : "";
    setStatus(`Erkannt: ${product.product_name || "Produkt"}${brand}`);
    showToast("Produktdaten geladen");
}

async function lookupBarcode() {
    const barcode = document.getElementById("barcode").value.trim().replace(/\s/g, "");
    if (!/^\d{8,14}$/.test(barcode)) {
        setStatus("Bitte eine gültige EAN/GTIN mit 8 bis 14 Ziffern eingeben.");
        return;
    }

    if (productDatabase[barcode]) {
        fillProduct(productDatabase[barcode], barcode);
        return;
    }

    setStatus("Suche Produkt in Open Food Facts ...");
    try {
        const url = "https://world.openfoodfacts.org/api/v2/product/" + encodeURIComponent(barcode) + ".json?fields=product_name,product_name_de,brands,categories,quantity";
        const response = await fetch(url);
        if (!response.ok) throw new Error("API nicht erreichbar");
        const data = await response.json();
        if (data.status === 1 && data.product) {
            const product = data.product;
            productDatabase[barcode] = {
                product_name: product.product_name_de || product.product_name || "",
                brands: product.brands || "",
                categories: product.categories || "",
                quantity: product.quantity || ""
            };
            persistProduct(barcode);
            fillProduct(productDatabase[barcode], barcode);
        } else {
            setStatus("Nicht in der Datenbank. Name einmal eintippen – beim Speichern merkt sich die App das Produkt.");
        }
    } catch (error) {
        console.error(error);
        setStatus("Datenbank nicht erreichbar. Bitte Produktname manuell eingeben.");
    }
}

async function openScanner() {
    document.getElementById("scannerModal").style.display = "flex";
    const status = document.getElementById("scanStatus");
    if (!window.isSecureContext && location.hostname !== "localhost") {
        status.textContent = "Kamera benötigt HTTPS oder localhost.";
        return;
    }

    try {
        status.textContent = "Kamera wird gestartet ...";

        if ("BarcodeDetector" in window) {
            const supported = await BarcodeDetector.getSupportedFormats();
            const wanted = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128"].filter(f => supported.includes(f));
            if (wanted.length > 0) {
                const detector = new BarcodeDetector({ formats: wanted });
                const video = document.getElementById("scannerVideo");
                mhdStream = await navigator.mediaDevices.getUserMedia({
                    video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
                    audio: false
                });
                video.srcObject = mhdStream;
                await video.play();
                status.textContent = "Kamera aktiv. Halte den Barcode ruhig ins Bild.";

                let running = true;
                scannerControls = {
                    stop: () => {
                        running = false;
                        if (mhdStream) {
                            mhdStream.getTracks().forEach(t => t.stop());
                            mhdStream = null;
                        }
                    }
                };

                const detectLoop = async () => {
                    if (!running) return;
                    try {
                        if (video.readyState >= 2) {
                            const barcodes = await detector.detect(video);
                            if (barcodes.length > 0 && barcodes[0].rawValue) {
                                const code = barcodes[0].rawValue;
                                document.getElementById("barcode").value = code;
                                closeScanner();
                                lookupBarcode();
                                return;
                            }
                        }
                    } catch (e) {}
                    if (running) requestAnimationFrame(detectLoop);
                };
                detectLoop();
                return;
            }
        }

        if (!window.ZXing || !ZXing.BrowserMultiFormatReader) {
            status.textContent = "Scanner-Bibliothek konnte nicht geladen werden.";
            return;
        }

        const hints = new Map();
        hints.set(ZXing.DecodeHintType.POSSIBLE_FORMATS, [
            ZXing.BarcodeFormat.EAN_13,
            ZXing.BarcodeFormat.EAN_8,
            ZXing.BarcodeFormat.UPC_A,
            ZXing.BarcodeFormat.UPC_E,
            ZXing.BarcodeFormat.CODE_128
        ]);
        hints.set(ZXing.DecodeHintType.TRY_HARDER, true);

        codeReader = new ZXing.BrowserMultiFormatReader(hints);
        scannerControls = await codeReader.decodeFromVideoDevice(undefined, "scannerVideo", (result, err) => {
            if (result) {
                const code = result.getText();
                document.getElementById("barcode").value = code;
                closeScanner();
                lookupBarcode();
            }
        });
        status.textContent = "Kamera aktiv. Halte den Barcode ruhig vor die Kamera.";
    } catch (error) {
        console.error(error);
        status.textContent = "Kamerazugriff fehlgeschlagen. Bitte Berechtigung erlauben.";
    }
}

function closeScanner() {
    if (scannerControls) {
        scannerControls.stop();
        scannerControls = null;
    }
    if (codeReader) {
        if (typeof codeReader.reset === "function") {
            codeReader.reset();
        }
        codeReader = null;
    }
    if (mhdStream) {
        mhdStream.getTracks().forEach(track => track.stop());
        mhdStream = null;
    }
    const video = document.getElementById("scannerVideo");
    if (video && video.srcObject) {
        video.srcObject.getTracks().forEach(track => track.stop());
        video.srcObject = null;
    }
    document.getElementById("scannerModal").style.display = "none";
}

function preprocessMHDCanvas(sourceCanvas) {
    const scale = 2;
    const variants = [];
    const base = document.createElement("canvas");
    base.width = Math.round(sourceCanvas.width * scale);
    base.height = Math.round(sourceCanvas.height * scale);
    const baseCtx = base.getContext("2d", { willReadFrequently: true });
    baseCtx.imageSmoothingEnabled = true;
    baseCtx.drawImage(sourceCanvas, 0, 0, base.width, base.height);

    // Variante 1: Graustufen mit erhöhtem Kontrast.
    const contrastCanvas = document.createElement("canvas");
    contrastCanvas.width = base.width;
    contrastCanvas.height = base.height;
    const contrastCtx = contrastCanvas.getContext("2d", { willReadFrequently: true });
    contrastCtx.drawImage(base, 0, 0);
    const contrastData = contrastCtx.getImageData(0, 0, base.width, base.height);
    for (let i = 0; i < contrastData.data.length; i += 4) {
        const gray = 0.299 * contrastData.data[i] + 0.587 * contrastData.data[i + 1] + 0.114 * contrastData.data[i + 2];
        const value = Math.min(255, Math.max(0, (gray - 128) * 1.65 + 128));
        contrastData.data[i] = value;
        contrastData.data[i + 1] = value;
        contrastData.data[i + 2] = value;
    }
    contrastCtx.putImageData(contrastData, 0, 0);
    variants.push(contrastCanvas);

    // Variante 2: adaptive einfache Schwelle für schwach gedruckte Datumszeichen.
    const thresholdCanvas = document.createElement("canvas");
    thresholdCanvas.width = base.width;
    thresholdCanvas.height = base.height;
    const thresholdCtx = thresholdCanvas.getContext("2d", { willReadFrequently: true });
    thresholdCtx.drawImage(base, 0, 0);
    const thresholdData = thresholdCtx.getImageData(0, 0, base.width, base.height);
    for (let i = 0; i < thresholdData.data.length; i += 4) {
        const gray = 0.299 * thresholdData.data[i] + 0.587 * thresholdData.data[i + 1] + 0.114 * thresholdData.data[i + 2];
        const value = gray < 172 ? 0 : 255;
        thresholdData.data[i] = value;
        thresholdData.data[i + 1] = value;
        thresholdData.data[i + 2] = value;
    }
    thresholdCtx.putImageData(thresholdData, 0, 0);
    variants.push(thresholdCanvas);
    return variants;
}

function isValidCalendarDate(year, month, day) {
    if (year < 2020 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
    const d = new Date(year, month - 1, day);
    return d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day;
}

function extractDateFromText(text) {
    const normalized = text
        .replace(/[OoQD]/g, "0")
        .replace(/[Il|!]/g, "1")
        .replace(/[Zz]/g, "2")
        .replace(/[Ss]/g, "5")
        .replace(/[Bb]/g, "8");

    const fullPatterns = [
        new RegExp("\\b(\\d{1,2})\\s*[.\\-/\\s]\\s*(\\d{1,2})\\s*[.\\-/\\s]\\s*(\\d{4}|\\d{2})\\b"),
        new RegExp("\\b(\\d{4})\\s*[.\\-/]\\s*(\\d{1,2})\\s*[.\\-/]\\s*(\\d{1,2})\\b")
    ];

    for (const pattern of fullPatterns) {
        const match = normalized.match(pattern);
        if (!match) continue;

        let year, month, day;
        if (match[1].length === 4) {
            year = Number(match[1]);
            month = Number(match[2]);
            day = Number(match[3]);
        } else {
            day = Number(match[1]);
            month = Number(match[2]);
            year = Number(match[3]);
            if (year < 100) year += year < 50 ? 2000 : 1900;
        }

        if (isValidCalendarDate(year, month, day)) {
            return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        }
    }

    const compactMatch = normalized.match(/\b(\d{2})(\d{2})(\d{2,4})\b/);
    if (compactMatch) {
        const day = Number(compactMatch[1]);
        const month = Number(compactMatch[2]);
        let year = Number(compactMatch[3]);
        if (year < 100) year += year < 50 ? 2000 : 1900;
        if (isValidCalendarDate(year, month, day)) {
            return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        }
    }

    const monthYearMatch = normalized.match(new RegExp("\\b(\\d{1,2})\\s*[.\\-/]\\s*(\\d{4}|\\d{2})\\b"));
    if (monthYearMatch) {
        const month = Number(monthYearMatch[1]);
        let year = Number(monthYearMatch[2]);
        if (year < 100) year += year < 50 ? 2000 : 1900;
        if (month >= 1 && month <= 12 && year >= 2020 && year <= 2100) {
            const lastDay = new Date(year, month, 0).getDate();
            return `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
        }
    }

    return null;
}

async function recognizeMHD(source) {
    if (ocrBusy) return;
    ocrBusy = true;
    const status = document.getElementById("mhdStatus");
    const scanStatus = document.getElementById("mhdScanStatus");
    if (status) status.textContent = "Texterkennung läuft ...";
    if (scanStatus) scanStatus.textContent = "Bild wird optimiert und gelesen ...";

    try {
        if (!window.Tesseract) throw new Error("OCR-Bibliothek fehlt.");

        const sources = source instanceof HTMLCanvasElement ? preprocessMHDCanvas(source) : [source];
        const worker = await Tesseract.createWorker("eng", 1, {
            logger: message => {
                if (message.status === "recognizing text") {
                    const percent = Math.round((message.progress || 0) * 100);
                    if (scanStatus) scanStatus.textContent = `Texterkennung: ${percent}%`;
                }
            }
        });
        let date = null;
        try {
            await worker.setParameters({
                tessedit_char_whitelist: "0123456789./-: ",
                preserve_interword_spaces: "1",
                tessedit_pageseg_mode: Tesseract.PSM.SINGLE_LINE
            });
            for (let index = 0; index < sources.length && !date; index++) {
                const result = await worker.recognize(sources[index]);
                date = extractDateFromText(result.data.text || "");
                if (!date && scanStatus) scanStatus.textContent = "Bildvariante " + (index + 1) + " geprüft …";
            }
        } finally {
            await worker.terminate();
        }
        if (date) {
            document.getElementById("date").value = date;
            const formatted = new Date(date + "T00:00:00").toLocaleDateString("de-DE");
            if (status) status.textContent = `Erkanntes MHD: ${formatted} (bitte kurz prüfen)`;
            showToast(`MHD erkannt: ${formatted}`);
        } else {
            if (status) status.textContent = "Kein Datum erkannt. Bitte näher fotografieren oder manuell wählen.";
            showToast("Kein eindeutiges Datum gefunden");
        }
    } catch (error) {
        console.error(error);
        if (status) status.textContent = "Texterkennung fehlgeschlagen. Bitte Datum manuell wählen.";
    } finally {
        ocrBusy = false;
    }
}

async function openMHDScanner() {
    document.getElementById("mhdModal").style.display = "flex";
    const video = document.getElementById("mhdVideo");
    const status = document.getElementById("mhdScanStatus");
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        status.textContent = "Kamera nicht verfügbar (HTTPS erforderlich).";
        return;
    }
    try {
        mhdStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false
        });
        video.srcObject = mhdStream;
        await video.play();
        status.textContent = "Kamera aktiv. Halte das MHD scharf ins Bild.";
    } catch (error) {
        console.error(error);
        status.textContent = "Kamerazugriff nicht möglich.";
    }
}

async function captureMHDPhoto() {
    const video = document.getElementById("mhdVideo");
    if (!video.videoWidth) return;
    const canvas = document.getElementById("mhdCanvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
    closeMHDScanner();
    await recognizeMHD(canvas);
}

function closeMHDScanner() {
    if (mhdStream) {
        mhdStream.getTracks().forEach(track => track.stop());
        mhdStream = null;
    }
    const video = document.getElementById("mhdVideo");
    if (video) video.srcObject = null;
    document.getElementById("mhdModal").style.display = "none";
}

document.getElementById("place").addEventListener("change", () => renderStorageSectionOptions());
document.getElementById("name").addEventListener("input", clearStorageTip);
document.getElementById("category").addEventListener("change", clearStorageTip);

document.getElementById("itemForm").addEventListener("submit", async function(event) {
    event.preventDefault();
    const barcode = document.getElementById("barcode").value.trim();
    const name = document.getElementById("name").value.trim();
    const category = document.getElementById("category").value;
    const item = {
        id: crypto.randomUUID(),
        name,
        category,
        amount: Number(document.getElementById("amount").value),
        place: document.getElementById("place").value,
        storage_section: document.getElementById("storageSection")?.value || "",
        date: document.getElementById("date").value,
        barcode
    };
    items.push(item);

    if (barcode) {
        productDatabase[barcode] = {
            product_name: name,
            brands: productDatabase[barcode]?.brands || "",
            categories: productDatabase[barcode]?.categories || ""
        };
    }
    const saved = await persistItem("insert", item);
    if (!saved) {
        items = items.filter(existing => existing.id !== item.id);
        render();
        return;
    }
    if (barcode) persistProduct(barcode);
    render();
    this.reset();
    document.getElementById("amount").value = 1;
    renderPlaceOptions();
    clearStorageTip();
    setStatus("Scanne ein Produkt – Name & Kategorie werden automatisch ausgefüllt.");
    showToast("Artikel gespeichert");
});

function removeItem(id) {
    if (!confirm("Diesen Vorrat wirklich aus dem Lager entfernen?")) return;
    items = items.filter(item => item.id !== id);
    persistItem("delete", { id });
    render();
    showToast("Artikel entfernt");
}

function showQR(id) {
    const item = items.find(x => x.id === id);
    if (!item) return;
    document.getElementById("qrModal").style.display = "flex";
    document.getElementById("qrTitle").textContent = item.name;
    const qr = document.getElementById("qrcode");
    qr.innerHTML = "";
    new QRCode(qr, { text: JSON.stringify({ id: item.id, barcode: item.barcode || "", name: item.name }), width: 200, height: 200 });
}

function closeQR() {
    document.getElementById("qrModal").style.display = "none";
}

function escapeHTML(text) {
    return String(text ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
}

document.getElementById("search").addEventListener("input", render);
document.getElementById("barcode").addEventListener("keydown", event => {
    if (event.key === "Enter") { event.preventDefault(); lookupBarcode(); }
});

/* ==========================================================================
   Speicherung: lokal (ohne Login) oder Cloud (Supabase, mit Login)
   ========================================================================== */

const appConfig = window.APP_CONFIG || {};
const cloudEnabled = Boolean(
    window.supabase &&
    appConfig.SUPABASE_URL &&
    appConfig.SUPABASE_ANON_KEY &&
    !/DEIN-/.test(appConfig.SUPABASE_URL + appConfig.SUPABASE_ANON_KEY)
);

let db = null;
let currentUser = null;
let recoveryMode = false;
let authMode = "login";
let authNotice = null;

function loadLocal() {
    try {
        items = JSON.parse(localStorage.getItem("freezerItems") || "[]");
        productDatabase = JSON.parse(localStorage.getItem("lagerProducts") || "{}");
        storageLocations = JSON.parse(localStorage.getItem("storageLocations") || "[]");
        if (!Array.isArray(storageLocations)) storageLocations = [];
        const known = new Set(storageLocations.map(location => location.name));
        items.forEach(item => {
            const place = (item.place || "").trim();
            if (place && !known.has(place)) {
                storageLocations.push({ id: crypto.randomUUID(), name: place });
                known.add(place);
            }
        });
        storageLocations.sort((a, b) => a.name.localeCompare(b.name, "de"));
        save();
    } catch (error) {
        console.error(error);
        items = [];
        productDatabase = {};
        storageLocations = [];
    }
}

function toRow(item) {
    return {
        id: item.id,
        user_id: currentUser ? currentUser.id : undefined,
        name: item.name,
        category: item.category || "Sonstiges",
        amount: Number(item.amount) || 1,
        place: item.place || "",
        best_before: item.date,
        barcode: item.barcode || "",
        storage_section: item.storage_section || ""
    };
}

function fromRow(row) {
    return {
        id: row.id,
        name: row.name,
        category: row.category,
        amount: row.amount,
        place: row.place,
        date: row.best_before,
        barcode: row.barcode,
        storage_section: row.storage_section || ""
    };
}

async function loadCloudData() {
    if (!db || !currentUser) throw new Error("Keine aktive Anmeldung.");
    const userId = currentUser.id;
    const [itemsResult, productsResult, locationsResult] = await Promise.all([
        db.from("items").select("*").order("best_before", { ascending: true }),
        db.from("products").select("*"),
        db.from("storage_locations").select("*").order("name", { ascending: true })
    ]);
    if (itemsResult.error) throw itemsResult.error;
    if (productsResult.error) throw productsResult.error;

    storageTableReady = !locationsResult.error;
    if (locationsResult.error && !/storage_locations|does not exist|schema cache|42P01|PGRST205/i.test(
        String(locationsResult.error.message || "") + " " + String(locationsResult.error.code || "")
    )) throw locationsResult.error;

    if (!currentUser || currentUser.id !== userId) return;
    items = itemsResult.data.map(fromRow);
    storageLocations = storageTableReady
        ? [...new Map(locationsResult.data.map(row => [String(row.name).toLocaleLowerCase(), {
            id: row.id, name: row.name,
            sections: Array.isArray(row.sections) ? row.sections : null
        }])).values()]
        : [];

    // Bisherige Freitext-Orte automatisch in die neue Ortsliste übernehmen.
    const knownPlaces = new Set(storageLocations.map(location => location.name));
    const missingPlaces = [...new Set(items.map(item => (item.place || "").trim()).filter(Boolean))]
        .filter(name => !knownPlaces.has(name));
    if (storageTableReady && missingPlaces.length) {
        const rows = missingPlaces.map(name => ({ user_id: userId, name }));
        const { error: insertError } = await db.from("storage_locations").upsert(rows, { onConflict: "user_id,name", ignoreDuplicates: true });
        if (insertError) throw insertError;
        const { data: refreshed, error: refreshError } = await db.from("storage_locations").select("*").order("name", { ascending: true });
        if (refreshError) throw refreshError;
        storageLocations = refreshed.map(row => ({ id: row.id, name: row.name, sections: Array.isArray(row.sections) ? row.sections : null }));
    }
    productDatabase = {};
    productsResult.data.forEach(row => {
        productDatabase[row.barcode] = {
            product_name: row.product_name,
            brands: row.brands,
            categories: row.categories,
            quantity: row.quantity
        };
    });
}

async function persistItem(op, item) {
    if (demoMode) return true;
    if (!cloudEnabled) { save(); return true; }
    if (!db || !currentUser) {
        showToast("Nicht angemeldet – bitte erneut anmelden.");
        return false;
    }
    try {
        let result;
        if (op === "insert") result = await db.from("items").insert(toRow(item));
        else if (op === "update") result = await db.from("items").update({ amount: item.amount, storage_section: item.storage_section || "" }).eq("id", item.id);
        else result = await db.from("items").delete().eq("id", item.id);
        if (result.error) throw result.error;
        return true;
    } catch (error) {
        await handleSyncError(error);
        return false;
    }
}

async function persistStorageLocation(op, location) {
    if (demoMode) return true;
    if (!cloudEnabled) { save(); return true; }
    if (!storageTableReady) {
        showToast("Bitte zuerst die SQL-Datei storage_locations.sql in Supabase ausführen.");
        return false;
    }
    if (!db || !currentUser) {
        showToast("Nicht angemeldet – bitte erneut anmelden.");
        return false;
    }
    try {
        let result;
        if (op === "insert") {
            result = await db.from("storage_locations").insert({ id: location.id, user_id: currentUser.id, name: location.name, sections: location.sections || null });
        } else if (op === "update") {
            result = await db.from("storage_locations").update({ name: location.name, sections: location.sections || null }).eq("id", location.id);
        } else {
            result = await db.from("storage_locations").delete().eq("id", location.id);
        }
        if (result.error) throw result.error;
        return true;
    } catch (error) {
        console.error(error);
        showToast("Lagerort konnte nicht gespeichert werden.");
        return false;
    }
}

async function persistProduct(barcode) {
    if (demoMode) return;
    if (!cloudEnabled) { save(); return; }
    const product = productDatabase[barcode];
    if (!product || !currentUser) return;
    try {
        const { error } = await db.from("products").upsert({
            user_id: currentUser.id,
            barcode,
            product_name: product.product_name || "",
            brands: product.brands || "",
            categories: product.categories || "",
            quantity: product.quantity || ""
        }, { onConflict: "user_id,barcode" });
        if (error) throw error;
    } catch (error) {
        // Das gemerkte Produkt ist nur eine Komfortfunktion – ein Fehler ist nicht kritisch.
        console.error(error);
    }
}

async function handleSyncError(error) {
    console.error(error);
    showToast("Speichern fehlgeschlagen. Die Daten werden neu geladen.");
    try {
        await loadCloudData();
        render();
    } catch (loadError) {
        console.error(loadError);
    }
}

async function offerLocalImport() {
    const flagKey = "lagerImported:" + currentUser.id;
    if (localStorage.getItem(flagKey)) return;

    let localItems = [];
    let localProducts = {};
    try {
        localItems = JSON.parse(localStorage.getItem("freezerItems") || "[]");
        localProducts = JSON.parse(localStorage.getItem("lagerProducts") || "{}");
    } catch (error) {
        return;
    }
    if (!Array.isArray(localItems)) return;

    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const rows = localItems
        .filter(x => x && x.name && /^\d{4}-\d{2}-\d{2}$/.test(x.date || ""))
        .map(x => toRow({ ...x, id: uuid.test(x.id) ? x.id : crypto.randomUUID(), name: String(x.name).slice(0, 200) }));
    if (rows.length === 0) return;

    const accept = confirm(
        "In diesem Browser liegen noch " + rows.length + " Artikel aus der Version ohne Login.\n\n" +
        "Sollen sie in dein Konto übernommen werden? Danach werden sie aus dem lokalen Speicher entfernt."
    );
    localStorage.setItem(flagKey, accept ? "imported" : "declined");
    if (!accept) return;

    const itemsResult = await db.from("items").upsert(rows, { onConflict: "id" });
    if (itemsResult.error) throw itemsResult.error;

    const productRows = Object.entries(localProducts || {}).map(([barcode, p]) => ({
        user_id: currentUser.id,
        barcode,
        product_name: (p && p.product_name) || "",
        brands: (p && p.brands) || "",
        categories: (p && p.categories) || "",
        quantity: (p && p.quantity) || ""
    }));
    if (productRows.length) {
        const productsResult = await db.from("products").upsert(productRows, { onConflict: "user_id,barcode" });
        if (productsResult.error) console.error(productsResult.error);
    }

    localStorage.removeItem("freezerItems");
    localStorage.removeItem("lagerProducts");
    await loadCloudData();
    showToast(rows.length + " Artikel in dein Konto übernommen");
}

/* ==========================================================================
   Anmeldung
   ========================================================================== */

const AUTH_COPY = {
    login:    { title: "Willkommen zurück",        lead: "Melde dich an, um dein Lager zu öffnen.",                         submit: "Anmelden",           password: "Passwort" },
    signup:   { title: "Konto erstellen",          lead: "Mit einem Konto ist dein Lager auf jedem Gerät verfügbar.",      submit: "Konto erstellen",    password: "Passwort" },
    forgot:   { title: "Passwort zurücksetzen",    lead: "Wir senden dir einen Link, mit dem du ein neues Passwort festlegst.", submit: "Link senden",   password: "Passwort" },
    recovery: { title: "Neues Passwort festlegen", lead: "Wähle ein neues Passwort für dein Konto.",                       submit: "Passwort speichern", password: "Neues Passwort" }
};

function $(id) { return document.getElementById(id); }

function appUrl() {
    return location.href.split(/[?#]/)[0];
}

function setAuthMode(mode) {
    authMode = mode;
    const copy = AUTH_COPY[mode];
    $("authTitle").textContent = copy.title;
    $("authLead").textContent = copy.lead;
    $("authSubmit").textContent = copy.submit;
    $("authPasswordLabel").textContent = copy.password;

    const tabbed = mode === "login" || mode === "signup";
    $("authTabs").hidden = !tabbed;
    $("tabLogin").classList.toggle("active", mode === "login");
    $("tabSignup").classList.toggle("active", mode === "signup");
    $("tabLogin").setAttribute("aria-selected", mode === "login");
    $("tabSignup").setAttribute("aria-selected", mode === "signup");

    $("emailField").hidden = mode === "recovery";
    $("passwordField").hidden = mode === "forgot";
    $("authPasswordHint").hidden = !(mode === "signup" || mode === "recovery");
    $("authForgot").hidden = mode !== "login";
    $("authBack").hidden = !(mode === "forgot");

    const password = $("authPassword");
    password.autocomplete = mode === "login" ? "current-password" : "new-password";
    password.value = "";
    clearAuthMessage();
}

function showAuthMessage(text, type) {
    const box = $("authMessage");
    box.textContent = text;
    box.className = "auth-message " + (type === "info" ? "is-info" : "is-error");
    box.hidden = false;
}

function clearAuthMessage() {
    const box = $("authMessage");
    box.hidden = true;
    box.textContent = "";
}

function setAuthBusy(busy) {
    $("authSubmit").disabled = busy;
}

function translateAuthError(error) {
    const message = String((error && error.message) || "");
    if (error && error.status === 429 || /rate limit|too many/i.test(message)) return "Zu viele Versuche. Bitte warte kurz und versuche es erneut.";
    if (/invalid login credentials/i.test(message)) return "E-Mail oder Passwort stimmt nicht.";
    if (/email not confirmed/i.test(message)) return "Bitte bestätige zuerst deine E-Mail-Adresse über den Link in der Bestätigungsmail.";
    if (/already registered|already been registered/i.test(message)) return "Für diese E-Mail-Adresse gibt es schon ein Konto. Melde dich stattdessen an.";
    if (/password should be at least|weak password|password is too/i.test(message)) return "Das Passwort ist zu schwach. Nutze mindestens 8 Zeichen.";
    if (/same password|different from the old/i.test(message)) return "Das neue Passwort muss sich vom alten unterscheiden.";
    if (/failed to fetch|network/i.test(message)) return "Keine Verbindung zum Server. Prüfe deine Internetverbindung.";
    return "Das hat nicht geklappt. Bitte versuche es noch einmal.";
}

function showAuthScreen(mode) {
    $("appShell").hidden = true;
    $("authScreen").hidden = false;
    setAuthMode(mode);
    if (authNotice) {
        showAuthMessage(authNotice, "info");
        authNotice = null;
    }
    const target = mode === "recovery" ? $("authPassword") : $("authEmail");
    setTimeout(() => target.focus(), 0);
}

function showApp() {
    $("authScreen").hidden = true;
    $("appShell").hidden = false;
    $("accountMenu").hidden = demoMode || !cloudEnabled;
    $("storageNote").textContent = demoMode
        ? "Demo: Änderungen werden nur vorübergehend angezeigt und nicht gespeichert."
        : (cloudEnabled
            ? "Dein Lager ist in deinem Haushalt gespeichert und auf allen Geräten verfügbar."
            : "Alle Daten werden lokal in diesem Browser gespeichert.");
}

function updateAccountMenu() {
    const email = (currentUser && currentUser.email) || "";
    $("accountEmail").textContent = email;
    $("accountEmailFull").textContent = email;
    $("accountInitial").textContent = email ? email[0] : "?";
}

async function onSignedIn(user) {
    currentUser = user;
    try {
        if (typeof initializeFamilyMode === "function") await initializeFamilyMode();
        await loadCloudData();
        await offerLocalImport();
    } catch (error) {
        console.error(error);
        showToast("Daten konnten nicht geladen werden. Bitte lade die Seite neu.");
    }
    updateAccountMenu();
    if (typeof initializeNotifications === "function") await initializeNotifications();
    showApp();
    renderPlaceOptions();
    renderLocationFilters();
    render();
}

async function handleAuth(event, session) {
    if (event === "PASSWORD_RECOVERY") {
        recoveryMode = true;
        showAuthScreen("recovery");
        return;
    }
    if (recoveryMode) return;

    const user = session && session.user;
    if (!user) {
        if (typeof stopFamilyRealtime === "function") stopFamilyRealtime();
        currentUser = null;
        items = [];
        productDatabase = {};
        render();
        showAuthScreen("login");
        return;
    }
    if (currentUser && currentUser.id === user.id) return;
    await onSignedIn(user);
}


async function signOut() {
    $("accountMenu").open = false;
    if (typeof removeCurrentPushSubscriptionOnSignOut === "function") await removeCurrentPushSubscriptionOnSignOut();
    if (typeof stopFamilyRealtime === "function") stopFamilyRealtime();

    try {
        // Prüfen, ob überhaupt eine Supabase-Session existiert
        const { data: { session }, error: sessionError } =
            await db.auth.getSession();

        if (sessionError) throw sessionError;

        // Nur abmelden, wenn eine Session vorhanden ist
        if (session) {
            const { error } = await db.auth.signOut({ scope: "local" });

            // Eine bereits fehlende Session ist kein Abmeldefehler
            if (error && error.name !== "AuthSessionMissingError") {
                throw error;
            }
        }

        // Lokalen Zustand immer zurücksetzen
        if (typeof stopFamilyRealtime === "function") stopFamilyRealtime();
        currentUser = null;
        items = [];
        productDatabase = {};

        render();
        showAuthScreen("login");
        showToast("Erfolgreich abgemeldet");

    } catch (error) {
        console.error("Abmelden fehlgeschlagen:", error);

        // Auch bei einem Auth-Fehler lokal ausloggen
        currentUser = null;
        items = [];
        productDatabase = {};

        render();
        showAuthScreen("login");
        showToast("Lokal abgemeldet. Bitte Anmeldung überprüfen.");
    }
}


async function deleteAccount() {
    $("accountMenu").open = false;
    if (!confirm("Konto wirklich löschen?\n\nAlle deine Artikel werden unwiderruflich gelöscht.")) return;
    if (!confirm("Letzte Bestätigung: Konto und alle Daten jetzt endgültig löschen?")) return;
    try {
        const { error } = await db.rpc("delete_my_account");
        if (error) throw error;
        authNotice = "Dein Konto und alle Daten wurden gelöscht.";
        await db.auth.signOut({ scope: "local" });
    } catch (error) {
        console.error(error);
        authNotice = null;
        showToast("Das Konto konnte nicht gelöscht werden.");
    }
}

function initAuthForm() {
    $("authForm").addEventListener("submit", async event => {
        event.preventDefault();
        if (!cloudEnabled) return;

        const email = $("authEmail").value.trim();
        const password = $("authPassword").value;
        clearAuthMessage();

        if (authMode !== "recovery" && !/^\S+@\S+\.\S+$/.test(email)) {
            showAuthMessage("Bitte gib eine gültige E-Mail-Adresse ein.", "error");
            return;
        }
        if (authMode === "login" && !password) {
            showAuthMessage("Bitte gib dein Passwort ein.", "error");
            return;
        }
        if ((authMode === "signup" || authMode === "recovery") && password.length < 8) {
            showAuthMessage("Das Passwort muss mindestens 8 Zeichen haben.", "error");
            return;
        }

        setAuthBusy(true);
        try {
            if (authMode === "login") {
                const { error } = await db.auth.signInWithPassword({ email, password });
                if (error) throw error;
            } else if (authMode === "signup") {
                const { data, error } = await db.auth.signUp({ email, password, options: { emailRedirectTo: appUrl() } });
                if (error) throw error;
                if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
                    throw { message: "User already registered" };
                }
                if (!data.session) {
                    setAuthMode("login");
                    $("authEmail").value = email;
                    showAuthMessage("Fast geschafft: Wir haben dir eine E-Mail geschickt. Bestätige den Link darin und melde dich dann an.", "info");
                }
            } else if (authMode === "forgot") {
                const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo: appUrl() });
                if (error) throw error;
                setAuthMode("login");
                $("authEmail").value = email;
                showAuthMessage("Falls es zu dieser Adresse ein Konto gibt, haben wir dir einen Link zum Zurücksetzen geschickt.", "info");
            } else if (authMode === "recovery") {
                const { data, error } = await db.auth.updateUser({ password });
                if (error) throw error;
                recoveryMode = false;
                history.replaceState(null, "", appUrl());
                await onSignedIn(data.user);
                showToast("Passwort geändert");
            }
        } catch (error) {
            console.error(error);
            showAuthMessage(translateAuthError(error), "error");
        } finally {
            setAuthBusy(false);
        }
    });

    document.addEventListener("click", event => {
        const menu = $("accountMenu");
        if (menu.open && !menu.contains(event.target)) menu.open = false;
    });
}

function startDemoMode() {
    demoMode = true;
    currentUser = null;
    currentFilter = "all";
    currentPlaceFilter = "all";
    items = [
        { id:"demo-item-1", name:"Vollmilch", category:"Sonstiges", amount:2, place:"Kühlschrank", date:"2026-12-23", barcode:"4000400123456" },
        { id:"demo-item-2", name:"Gouda", category:"Sonstiges", amount:1, place:"Kühlschrank", date:"2026-12-22", barcode:"4000400654321" },
        { id:"demo-item-3", name:"Tomaten", category:"Gemüse", amount:4, place:"Gemüseschublade", date:"2026-12-28", barcode:"" },
        { id:"demo-item-4", name:"Penne", category:"Sonstiges", amount:3, place:"Vorratsschrank", date:"2027-06-30", barcode:"" },
        { id:"demo-item-5", name:"Naturjoghurt", category:"Sonstiges", amount:2, place:"Kühlschrank", date:"2026-12-25", barcode:"" },
        { id:"demo-item-6", name:"Blattspinat", category:"Gemüse", amount:1, place:"Gefrierfach", date:"2026-12-19", barcode:"" }
    ];
    productDatabase = {};
    storageLocations = ["Gefrierfach","Gemüseschublade","Kühlschrank","Vorratsschrank"].map((name,index)=>({id:"demo-place-"+index,name}));
    shelfShoppingItems = [
        {id:"demo-shop-1",product_key:"brot::sonstiges",product_name:"Brot",amount:1,checked:false,source:"manual"},
        {id:"demo-shop-2",product_key:"eier::sonstiges",product_name:"Eier",amount:1,checked:false,source:"manual"},
        {id:"demo-shop-3",product_key:"kaffee::sonstiges",product_name:"Kaffee",amount:1,checked:true,source:"manual"}
    ];
    shelfStockThresholds = [{product_key:"vollmilch::sonstiges",product_name:"Vollmilch",category:"Sonstiges",min_amount:3}];
    shelfShoppingReady = true;
    document.getElementById("demoBanner").hidden = false;
    showApp();
    renderPlaceOptions();
    renderLocationFilters();
    render();
    if (typeof shelfRender === "function") shelfRender();
    if (typeof setShelfView === "function") setShelfView("lager");
    showToast("Willkommen in der Shelf-Control-Demo!");
}
function exitDemoMode() {
    // Ein Neuladen verwirft den gesamten flüchtigen Demo-Zustand.
    window.location.reload();
}

async function initApp() {
    initAuthForm();
    document.getElementById("startDemoButton")?.addEventListener("click", startDemoMode);
    document.getElementById("exitDemoButton")?.addEventListener("click", exitDemoMode);

    if (!cloudEnabled) {
        loadLocal();
        renderPlaceOptions();
        renderLocationFilters();
        showApp();
        render();
        return;
    }

    db = window.supabase.createClient(appConfig.SUPABASE_URL, appConfig.SUPABASE_ANON_KEY);
    recoveryMode = /type=recovery/.test(location.hash);
    db.auth.onAuthStateChange((event, session) => {
        // Nicht direkt im Callback auf Supabase warten (Deadlock-Gefahr), daher verzögert.
        setTimeout(() => handleAuth(event, session), 0);
    });

    // Sitzung zusätzlich explizit abfragen: Das macht den Start robuster,
    // falls das INITIAL_SESSION-Ereignis verspätet eintrifft oder übersehen wird.
    try {
        const { data, error } = await db.auth.getSession();
        if (error) throw error;
        await handleAuth("INITIAL_SESSION", data.session);
    } catch (error) {
        console.error("Sitzung konnte nicht geladen werden:", error);
        showAuthScreen("login");
        showAuthMessage("Anmeldung konnte nicht geprüft werden. Bitte lade die Seite neu.", "error");
    }
}

document.getElementById("storageLocationForm").addEventListener("submit", addStorageLocation);

initApp();

document.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    const open = id => document.getElementById(id).style.display === "flex";
    if (open("qrModal")) closeQR();
    if (open("scannerModal")) closeScanner();
    if (open("mhdModal")) closeMHDScanner();
});
