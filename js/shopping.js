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
    card.innerHTML = '<div class="card-head"><h2 id="shoppingHeading">Meine Einkaufsliste</h2><span class="shopping-count" id="shoppingCount">0 offene Produkte</span></div>' +
      '<form class="shopping-add-form" id="shoppingAddForm"><input id="shoppingProductName" type="text" maxlength="200" placeholder="Produkt hinzufügen, z. B. Milch" aria-label="Produktname" required><input id="shoppingProductAmount" type="number" min="1" max="999" value="1" aria-label="Menge" required><button type="submit">Hinzufügen</button></form>' +
      '<div class="shopping-list" id="shoppingList" aria-live="polite"></div>' +
      '<section class="threshold-panel" aria-labelledby="thresholdHeading"><h3 id="thresholdHeading">Automatische Nachbestellung</h3><p>Lege für ein Produkt einen Mindestbestand fest. Shelf Control addiert die Mengen aller passenden Lagerartikel. Wird der Mindestbestand unterschritten, erscheint das Produkt automatisch auf deiner Einkaufsliste.</p>' +
      '<form class="threshold-form" id="thresholdForm"><select id="thresholdProduct" aria-label="Produkt auswählen" required><option value="">Produkt auswählen</option></select><input id="thresholdAmount" type="number" min="1" max="999" value="2" aria-label="Mindestbestand" required><button type="submit">Mindestbestand speichern</button></form><div class="threshold-list" id="thresholdList"></div></section>';
    layout.appendChild(card);
    $("shoppingAddForm").addEventListener("submit", shelfAddManualItem);
    $("thresholdForm").addEventListener("submit", shelfSaveThreshold);
    $("shoppingList").addEventListener("change", shelfShoppingListChange);
    $("shoppingList").addEventListener("click", shelfShoppingListClick);
    $("thresholdList").addEventListener("click", shelfThresholdListClick);
}
function shelfRender() {
    const list = $("shoppingList");
    if (!list) return;
    const openCount = shelfShoppingItems.filter(x => !x.checked).length;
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
    if (!cloudEnabled) {
        const index = shelfShoppingItems.findIndex(x => x.product_key === entry.product_key);
        if (index >= 0) shelfShoppingItems[index] = { ...shelfShoppingItems[index], ...entry };
        else shelfShoppingItems.push({ id:crypto.randomUUID(), checked:false, ...entry });
        shelfSaveLocal(); return true;
    }
    if (!currentUser) return false;
    const { data, error } = await db.from("shopping_list").upsert({ ...entry, user_id:currentUser.id, updated_at:new Date().toISOString() }, { onConflict:"user_id,product_key" }).select("*").single();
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
            await shelfUpsertShopping({
                product_key:threshold.product_key, product_name:threshold.product_name,
                amount:Math.max(1, Number(threshold.min_amount)-currentAmount),
                checked:existing ? Boolean(existing.checked) : false, source:"automatic"
            });
        } else if (existing && existing.source === "automatic") await shelfDeleteShopping(existing.id, false);
    }
    if (!cloudEnabled) shelfSaveLocal();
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
    const payload = { product_key:key, product_name:group.product_name, category:group.category, min_amount:amount };
    if (cloudEnabled) {
        const { data, error } = await db.from("stock_thresholds").upsert({ ...payload, user_id:currentUser.id }, { onConflict:"user_id,product_key" }).select("*").single();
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
    if (cloudEnabled) {
        const { error } = await db.from("shopping_list").delete().eq("id", id);
        if (error) { console.error(error); showToast("Eintrag konnte nicht entfernt werden."); return; }
    }
    shelfShoppingItems = shelfShoppingItems.filter(x => x.id !== id);
    if (!cloudEnabled) shelfSaveLocal();
    shelfRender(); if (showMessage) showToast("Eintrag entfernt");
}
async function shelfShoppingListChange(event) {
    const checkbox = event.target;
    if (!checkbox.matches('input[type="checkbox"][data-id]')) return;
    const id = checkbox.dataset.id, checked = checkbox.checked;
    const entry = shelfShoppingItems.find(x => x.id === id); if (!entry) return;
    if (cloudEnabled) {
        const { error } = await db.from("shopping_list").update({ checked, updated_at:new Date().toISOString() }).eq("id", id);
        if (error) { checkbox.checked = !checked; showToast("Änderung konnte nicht gespeichert werden."); return; }
    }
    entry.checked = checked; if (!cloudEnabled) shelfSaveLocal(); shelfRender();
}
function shelfShoppingListClick(event) {
    const button = event.target.closest("button[data-id]");
    if (button) shelfDeleteShopping(button.dataset.id);
}
async function shelfThresholdListClick(event) {
    const button = event.target.closest("button[data-key]"); if (!button) return;
    const key = button.dataset.key;
    if (cloudEnabled) {
        const { error } = await db.from("stock_thresholds").delete().eq("product_key", key);
        if (error) { console.error(error); showToast("Mindestbestand konnte nicht entfernt werden."); return; }
    }
    shelfStockThresholds = shelfStockThresholds.filter(x => x.product_key !== key);
    const autoEntry = shelfShoppingItems.find(x => x.product_key === key && x.source === "automatic");
    if (autoEntry) await shelfDeleteShopping(autoEntry.id, false);
    if (!cloudEnabled) shelfSaveLocal();
    shelfRender(); showToast("Mindestbestand entfernt");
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
save = function() { shelfOriginalSave(); if (typeof shelfShoppingItems !== "undefined" && !cloudEnabled) shelfSaveLocal(); };

function shelfIsAppInstalled() {
    return window.matchMedia("(display-mode: standalone)").matches ||
        window.matchMedia("(display-mode: fullscreen)").matches ||
        window.navigator.standalone === true;
}

function shelfUpdateInstallButton() {
    const button = $("installAppButton");
    if (button && shelfIsAppInstalled()) button.hidden = true;
}

function shelfSetupInstall() {
    const right = document.querySelector(".masthead-right");
    if (!right || $("installAppButton")) return;
    const button = document.createElement("button");
    button.type = "button"; button.id = "installAppButton"; button.className = "install-app-button";
    button.textContent = "App installieren";
    button.hidden = shelfIsAppInstalled();
    button.addEventListener("click", async () => {
        if (shelfInstallPrompt) {
            shelfInstallPrompt.prompt();
            const choice = await shelfInstallPrompt.userChoice;
            shelfInstallPrompt = null; button.hidden = true;
            if (choice && choice.outcome === "accepted") showToast("Installation gestartet");
        } else alert("Android/Chrome: Browser-Menü ⋮ → „App installieren“ oder „Zum Startbildschirm hinzufügen“. iPhone: Teilen → „Zum Home-Bildschirm“.");
    });
    right.insertBefore(button, right.firstChild);
}
window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault(); shelfInstallPrompt = event;
    const button = $("installAppButton"); if (button) button.hidden = shelfIsAppInstalled();
});
window.addEventListener("appinstalled", () => {
    shelfInstallPrompt = null; const button = $("installAppButton");
    if (button) button.hidden = true;
    showToast("Shelf Control wurde installiert");
});
document.addEventListener("visibilitychange", shelfUpdateInstallButton);
window.addEventListener("pageshow", shelfUpdateInstallButton);
shelfBuildUI();
shelfSetupInstall();
if (!cloudEnabled) {
    shelfLoadLocal();
    shelfSyncAutomation();
}
shelfRender();
if ("serviceWorker" in navigator && location.protocol === "https:") {
    window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(error => console.error("Service Worker:", error)));
}
