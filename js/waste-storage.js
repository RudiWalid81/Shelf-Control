/* Shelf Control – Lebensmittelbilanz und grafischer Lagerplan */
(() => {
    const localKey = "shelfWasteEvents";
    let events = [];
    let loaded = false;
    const generalSections = ["Oben", "Mitte", "Unten"];
    // Produktbilder werden anhand der EAN bei Open Food Facts aufgelöst und lokal zwischengespeichert.
    const imageCacheKey = "shelfProductImageCache";
    let productImageCache = {};
    try { productImageCache = JSON.parse(localStorage.getItem(imageCacheKey) || "{}") || {}; } catch (_) { productImageCache = {}; }
    const allowedProductImage = value => {
        try {
            const url = new URL(value);
            return url.protocol === "https:" && /(^|\.)openfoodfacts\.org$/i.test(url.hostname) ? url.href : "";
        } catch (_) { return ""; }
    };
    const normalizeProductText = value => String(value || "").toLocaleLowerCase("de-DE")
        .normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
    const imageFromProduct = product => allowedProductImage(product?.image_front_small_url || product?.image_front_url || product?.image_url || "");
    function saveProductImage(key, url) {
        productImageCache[key] = url;
        try { localStorage.setItem(imageCacheKey, JSON.stringify(productImageCache)); } catch (_) {}
        return url;
    }
    async function resolveProductImage(barcode, productName, brand) {
        const code = String(barcode || "").trim();
        const name = String(productName || "").trim();
        const maker = String(brand || "").trim();
        const validCode = /^\\d{8,14}$/.test(code);
        const eanKey = validCode ? "ean:" + code : "";
        if (eanKey && productImageCache[eanKey]) return productImageCache[eanKey];
        if (validCode) {
            try {
                const response = await fetch("https://world.openfoodfacts.org/api/v2/product/" + encodeURIComponent(code) + ".json?fields=image_front_small_url,image_front_url,image_url");
                if (response.ok) {
                    const data = await response.json();
                    const url = imageFromProduct(data?.product);
                    if (url) return saveProductImage(eanKey, url);
                }
            } catch (error) { console.warn("EAN-Produktbild konnte nicht geladen werden:", error); }
        }
        if (!name) return "";
        const searchKey = "name:" + normalizeProductText(name + " " + maker);
        if (productImageCache[searchKey]) return productImageCache[searchKey];
        try {
            const terms = [name, maker].filter(Boolean).join(" ");
            const endpoint = "https://world.openfoodfacts.org/cgi/search.pl?search_terms=" + encodeURIComponent(terms) +
                "&search_simple=1&action=process&json=1&page_size=8&fields=product_name,brands,image_front_small_url,image_front_url,image_url";
            const response = await fetch(endpoint);
            if (!response.ok) throw new Error("Open Food Facts Suche nicht erreichbar");
            const data = await response.json();
            const wantedTokens = normalizeProductText(name).split(" ").filter(token => token.length > 2);
            const candidates = (data?.products || []).map(product => {
                const candidateName = normalizeProductText(product?.product_name);
                const candidateBrand = normalizeProductText(product?.brands);
                const matches = wantedTokens.filter(token => candidateName.includes(token)).length;
                return { product, candidateName, coverage: wantedTokens.length ? matches / wantedTokens.length : 0,
                    brandMatch: !!maker && candidateBrand.includes(normalizeProductText(maker)) };
            }).filter(candidate => candidate.candidateName && candidate.coverage >= 0.8);
            candidates.sort((a, b) => Number(b.brandMatch) - Number(a.brandMatch) || b.coverage - a.coverage);
            const url = candidates.map(candidate => imageFromProduct(candidate.product)).find(Boolean) || "";
            if (url) return saveProductImage(searchKey, url);
        } catch (error) { console.warn("Produktbildsuche nach Namen fehlgeschlagen:", error); }
        return "";
    }
    async function hydrateProductImages(root) {
        const nodes = [...root.querySelectorAll("[data-product-barcode]")];
        const requests = [...new Map(nodes.map(node => {
            const barcode = node.dataset.productBarcode || "";
            const name = node.dataset.productName || "";
            const brand = node.dataset.productBrand || "";
            return [barcode + "|" + name + "|" + brand, { barcode, name, brand }];
        })).values()];
        const urls = await Promise.all(requests.map(request => resolveProductImage(request.barcode, request.name, request.brand)));
        const resolved = new Map(requests.map((request, index) => [
            request.barcode + "|" + request.name + "|" + request.brand, urls[index]
        ]));
        nodes.forEach(node => {
            const key = (node.dataset.productBarcode || "") + "|" + (node.dataset.productName || "") + "|" + (node.dataset.productBrand || "");
            const url = resolved.get(key);
            if (!url) return;
            const img = node.querySelector(".storage-product-photo");
            const fallback = node.querySelector(".food-illustration");
            if (!img) return;
            img.onload = () => { img.hidden = false; if (fallback) fallback.hidden = true; };
            img.onerror = () => { img.hidden = true; if (fallback) fallback.hidden = false; };
            img.src = url;
        });
    }
    const sectionsFor = place => {
        const location = storageLocations.find(entry => entry.name === place);
        const configured = Array.isArray(location?.sections) ? location.sections : [];
        return configured.length ? configured.map(section => section.label) : generalSections;
    };
    const sectionForItem = (item, place) => {
        const sections = sectionsFor(place);
        const current = item.storage_section || "";
        if (sections.includes(current)) return current;
        const location = storageLocations.find(entry => entry.name === place);
        const configured = Array.isArray(location?.sections) ? location.sections : [];
        if (configured.length) {
            const shelves = configured.filter(entry => entry.type === "shelf" || entry.type === "rack").map(entry => entry.label);
            const legacy = { Oben: shelves[0], Mitte: shelves[1] || shelves[0], Unten: shelves[2] || shelves[shelves.length - 1] };
            return legacy[current] || sections[0];
        }
        return generalSections.includes(current) ? current : "Mitte";
    };
        const iconFor = item => {
        const value = (String(item.name || "") + " " + String(item.category || "")).toLocaleLowerCase("de-DE");
        const common = 'viewBox="0 0 48 48" role="img" aria-hidden="true" focusable="false"';
        const wrap = body => '<svg class="food-illustration" ' + common + ' xmlns="http://www.w3.org/2000/svg">' + body + '</svg>';
        const icons = {
            dairy: '<path d="M17 7h14l4 7v27H13V14z" fill="#EEE5D6" stroke="#88745D" stroke-width="1.8" stroke-linejoin="round"/><path d="M17 7h14l4 7H13z" fill="#D9C8AE" stroke="#88745D" stroke-width="1.8" stroke-linejoin="round"/><path d="M13 25h22v8H13z" fill="#D5DFD0"/><path d="M19 29h10" stroke="#7C9274" stroke-width="1.7" stroke-linecap="round"/>',
            cheese: '<path d="M8 29l27-16 7 8v16H8z" fill="#DDBB72" stroke="#92764B" stroke-width="1.8" stroke-linejoin="round"/><path d="M8 29l27-16" stroke="#92764B" stroke-width="1.8"/><circle cx="21" cy="28" r="2.5" fill="#B98D4D"/><circle cx="33" cy="32" r="2" fill="#B98D4D"/><circle cx="17" cy="36" r="1.6" fill="#B98D4D"/>',
            fruit: '<path d="M24 17c-9-8-19 0-15 12 3 10 11 14 15 8 4 6 12 2 15-8 4-12-6-20-15-12z" fill="#C98268" stroke="#895C4B" stroke-width="1.8"/><path d="M24 17c-1-6 2-9 7-11" fill="none" stroke="#657B58" stroke-width="2.4" stroke-linecap="round"/><path d="M27 10c5-5 10-3 11 1-4 3-8 3-11-1z" fill="#84936A"/>',
            vegetable: '<path d="M15 12c-1-5 2-8 6-8 1 4 0 7-2 9M24 12c1-6 5-8 9-6-1 5-4 7-8 8" fill="#84936A" stroke="#63734F" stroke-width="1.5" stroke-linejoin="round"/><path d="M15 13l19 2-5 25H19z" fill="#D18D55" stroke="#916642" stroke-width="1.8" stroke-linejoin="round"/><path d="M18 20l12 1M19 27l9 1M20 34l7 1" stroke="#E8B783" stroke-width="1.6" stroke-linecap="round"/>',
            meat: '<path d="M12 31c-5-7 1-17 11-19 8-2 17 2 16 10-1 9-9 17-18 17-4 0-7-3-9-8z" fill="#B9786D" stroke="#80564E" stroke-width="1.8"/><path d="M20 25c2-4 8-5 11-1 3 4 0 9-5 10-5 1-9-4-6-9z" fill="#E8D4C1" stroke="#9D6B5E" stroke-width="1.5"/>',
            fish: '<path d="M8 24c8-11 21-14 30 0-9 14-22 11-30 0z" fill="#8EAAA5" stroke="#58746F" stroke-width="1.8"/><path d="M8 24L3 15v18z" fill="#8EAAA5" stroke="#58746F" stroke-width="1.8" stroke-linejoin="round"/><circle cx="31" cy="21" r="1.8" fill="#435C58"/><path d="M18 18l7 6-7 6" fill="none" stroke="#DCE6DF" stroke-width="1.6"/>',
            egg: '<path d="M24 7c-8 0-14 13-14 23 0 8 6 12 14 12s14-4 14-12C38 20 32 7 24 7z" fill="#F0E7D8" stroke="#96846C" stroke-width="1.8"/><path d="M17 27c1-6 4-10 8-12" fill="none" stroke="#FFFCF5" stroke-width="2.2" stroke-linecap="round"/>',
            bread: '<path d="M9 22c0-7 6-12 15-12s15 5 15 12v16H9z" fill="#C99A68" stroke="#896744" stroke-width="1.8"/><path d="M17 18c-2 4-2 7-1 10M25 16c-2 4-2 8-1 11M33 18c-2 4-2 7-1 10" fill="none" stroke="#EAD0A7" stroke-width="2.2" stroke-linecap="round"/>',
            pasta: '<path d="M12 13c4-5 8 5 12 0s8 5 12 0M12 21c4-5 8 5 12 0s8 5 12 0M12 29c4-5 8 5 12 0s8 5 12 0M12 37c4-5 8 5 12 0s8 5 12 0" fill="none" stroke="#B99053" stroke-width="3" stroke-linecap="round"/>',
            drink: '<path d="M16 8h16l-2 32H18z" fill="#DCE5D6" stroke="#71836B" stroke-width="1.8" stroke-linejoin="round"/><path d="M18 25h12l-1 12H19z" fill="#B4C49E"/><path d="M22 8l5-5h7" fill="none" stroke="#71836B" stroke-width="2" stroke-linecap="round"/><path d="M22 15h8" stroke="#FFFCF5" stroke-width="2" stroke-linecap="round"/>',
            frozen: '<path d="M24 5v38M8 14l32 20M8 34l32-20M18 9l6 6 6-6M18 39l6-6 6 6M5 22l8-1-2-8M43 26l-8 1 2 8M5 26l8 1-2 8M43 22l-8-1 2-8" fill="none" stroke="#789BA2" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
            chips: '<path d="M10 15 34 9l5 25-24 6z" fill="#E7C77F" stroke="#98794A" stroke-width="1.8" stroke-linejoin="round"/><path d="m15 19 18-4M17 25l18-4M18 31l18-4" stroke="#B68A45" stroke-width="2.2" stroke-linecap="round"/><path d="m21 13 3-5 5 3" fill="none" stroke="#98794A" stroke-width="1.8"/>',
            oil: '<path d="M19 5h10v7l5 5v23H14V17l5-5z" fill="#D9D5A1" stroke="#8B875B" stroke-width="1.8" stroke-linejoin="round"/><path d="M15 25h18v12H15z" fill="#B6B66C"/><path d="M19 5h10v5H19z" fill="#E9E1C5" stroke="#8B875B" stroke-width="1.4"/>',
            sauce: '<path d="M18 7h12v6l4 5v22H14V18l4-5z" fill="#C77C55" stroke="#86553E" stroke-width="1.8" stroke-linejoin="round"/><path d="M18 7h12v5H18z" fill="#E9DDC9" stroke="#86553E" stroke-width="1.5"/><path d="M18 26h12" stroke="#F0D8B7" stroke-width="2"/>',
            can: '<path d="M12 12c0-3 5-5 12-5s12 2 12 5v24c0 3-5 5-12 5s-12-2-12-5z" fill="#D7D9D2" stroke="#7D837C" stroke-width="1.8"/><ellipse cx="24" cy="12" rx="12" ry="5" fill="#ECEDE8" stroke="#7D837C" stroke-width="1.5"/><path d="M14 24h20v8H14z" fill="#9FAE9D"/>',
            pizza: '<path d="M8 11c10-5 22-5 32 0L25 41z" fill="#D9B77D" stroke="#8C704E" stroke-width="1.9" stroke-linejoin="round"/><path d="M11 13c9-4 18-4 27 0L25 35z" fill="#B97858" stroke="#A16D4C" stroke-width="1.2" stroke-linejoin="round"/><circle cx="22" cy="17" r="2.5" fill="#E4C58C"/><circle cx="30" cy="19" r="2.2" fill="#E4C58C"/><circle cx="25" cy="26" r="2.4" fill="#E4C58C"/><path d="M15 13l2 2M29 12l2 2" stroke="#78845D" stroke-width="1.8" stroke-linecap="round"/>',
            meal: '<path d="M7 25c0-10 7-17 17-17s17 7 17 17" fill="#C58D68" stroke="#89664F" stroke-width="1.8"/><path d="M7 25h34c0 10-7 16-17 16S7 35 7 25z" fill="#E9DDC9" stroke="#89664F" stroke-width="1.8"/><path d="M16 25c2-5 5-5 8 0 3-5 6-5 8 0" fill="none" stroke="#84906B" stroke-width="2" stroke-linecap="round"/>',
            generic: '<path d="M8 19h32l-3 21H11z" fill="#E5DDCF" stroke="#8B7B66" stroke-width="1.8" stroke-linejoin="round"/><path d="M12 19c0-7 5-12 12-12s12 5 12 12" fill="#F3EDE2" stroke="#8B7B66" stroke-width="1.8"/><path d="M18 27h12M20 32h8" stroke="#AD987B" stroke-width="2" stroke-linecap="round"/>'
        };
        let key = "generic";
        if (/chip|snack|knabber|cracker|popcorn/.test(value)) key = "chips";
        else if (/öl|oel|olive oil|rapsöl|rapsoel/.test(value)) key = "oil";
        else if (/soße|sosse|sauce|dressing|ketchup|mayonnaise|senf/.test(value)) key = "sauce";
        else if (/konserve|dose|bohnen|mais|erbsen/.test(value)) key = "can";
        else if (/pizza/.test(value)) key = "pizza";
        else if (/milch|joghurt|quark|sahne|butter/.test(value)) key = "dairy";
        else if (/käse|kaese/.test(value)) key = "cheese";
        else if (/apfel|birne|banane|obst|beere|orange|zitrone|traube/.test(value)) key = "fruit";
        else if (/gemüse|gemuese|karotte|möhre|moehre|gurke|tomate|salat|paprika/.test(value)) key = "vegetable";
        else if (/fleisch|wurst|schinken|hähnchen|haehnchen|rind|schwein/.test(value)) key = "meat";
        else if (/fisch|lachs|thunfisch/.test(value)) key = "fish";
        else if (/eier?\b/.test(value)) key = "egg";
        else if (/brot|toast|brötchen|broetchen/.test(value)) key = "bread";
        else if (/nudel|pasta|spaghetti|reis/.test(value)) key = "pasta";
        else if (/getränk|getraenk|saft|wasser|limonade/.test(value)) key = "drink";
        else if (/fertiggericht|gericht|mahlzeit/.test(value)) key = "meal";
        else if (/tiefkühl|tiefkuehl|gefroren/.test(value)) key = "frozen";
        return wrap(icons[key]);
    };

    function escapeText(value) {
        return String(value ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
    }
    function readLocal() {
        try { const data = JSON.parse(localStorage.getItem(localKey) || "[]"); return Array.isArray(data) ? data : []; }
        catch (_) { return []; }
    }
    async function householdId() {
        if (!db || !currentUser) return null;
        const { data } = await db.from("household_members").select("household_id").eq("user_id", currentUser.id).maybeSingle();
        return data?.household_id || null;
    }
    async function loadEvents() {
        if (demoMode || !cloudEnabled || !window.db || !window.currentUser) {
            events = readLocal(); loaded = true; return;
        }
        const { data, error } = await db.from("waste_events").select("*").order("created_at", { ascending: false }).limit(500);
        if (error) { console.warn("Nachhaltigkeitsdaten konnten nicht geladen werden:", error); events = []; }
        else events = data || [];
        loaded = true;
    }
    async function recordOutcome(item, outcome, reason) {
        const row = {
            id: crypto.randomUUID(), item_name: item.name, category: item.category || "Sonstiges",
            amount: Number(item.amount) || 1, outcome, reason: reason || "",
            created_at: new Date().toISOString()
        };
        if (demoMode) { events.unshift(row); return true; }
        if (!cloudEnabled || !db || !currentUser) {
            events.unshift(row); localStorage.setItem(localKey, JSON.stringify(events)); return true;
        }
        const family_id = await householdId();
        const { error } = await db.from("waste_events").insert({
            user_id: currentUser.id, item_name: row.item_name,
            category: row.category, amount: row.amount, outcome, reason: row.reason, family_id
        });
        if (error) { console.error(error); showToast("Die Entnahme wurde nicht gespeichert. Bitte SQL-Migration ausführen."); return false; }
        events.unshift(row); return true;
    }

    const originalRemoveItem = window.removeItem;
    window.removeItem = async function(id) {
        const item = items.find(entry => entry.id === id);
        if (!item) return;
        const choice = prompt("Was ist mit „" + item.name + "“ passiert?\n1 = Verbraucht\n2 = Weggeworfen\nAbbrechen = Zurück", "1");
        if (choice === null) return;
        const outcome = choice.trim() === "1" ? "consumed" : choice.trim() === "2" ? "discarded" : null;
        if (!outcome) { showToast("Bitte 1 oder 2 eingeben."); return; }
        const reason = outcome === "discarded" ? (prompt("Grund (optional), z. B. verdorben oder zu lange gelagert:", "") || "").trim() : "";
        if (!await recordOutcome(item, outcome, reason)) return;
        const index = items.findIndex(entry => entry.id === id);
        if (index >= 0) items.splice(index, 1);
        const ok = await persistItem("delete", { id });
        if (!ok) { items.push(item); render(); return; }
        render(); showToast(outcome === "consumed" ? "Als verbraucht erfasst" : "Als weggeworfen erfasst");
    };

    function renderWaste() {
        const root = document.getElementById("wasteDashboard");
        if (!root) return;
        const period = root.querySelector("#wastePeriod")?.value || "30";
        const cutoff = Date.now() - Number(period) * 86400000;
        const recent = events.filter(event => new Date(event.created_at).getTime() >= cutoff);
        const consumed = recent.filter(event => event.outcome === "consumed").reduce((sum,event)=>sum+Number(event.amount||0),0);
        const discarded = recent.filter(event => event.outcome === "discarded").reduce((sum,event)=>sum+Number(event.amount||0),0);
        const categories = [...new Set(recent.map(event=>event.category || "Sonstiges"))].sort((a,b)=>a.localeCompare(b,"de"));
        root.innerHTML = `
          <div class="waste-heading"><div><h2 id="wasteHeading">Lebensmittel-Bilanz</h2><p>Behalte im Blick, was verbraucht und was weggeworfen wurde.</p></div>
          <select class="waste-period" id="wastePeriod" aria-label="Zeitraum"><option value="7" ${period==="7"?"selected":""}>Letzte 7 Tage</option><option value="30" ${period==="30"?"selected":""}>Letzte 30 Tage</option><option value="90" ${period==="90"?"selected":""}>Letzte 90 Tage</option><option value="365" ${period==="365"?"selected":""}>Letztes Jahr</option></select></div>
          <div class="waste-metrics"><div class="waste-metric"><span>Verbraucht</span><strong>${consumed}</strong></div><div class="waste-metric discard"><span>Weggeworfen</span><strong>${discarded}</strong></div><div class="waste-metric"><span>Erfasste Vorgänge</span><strong>${recent.length}</strong></div></div>
          <div class="waste-chart">${categories.length ? categories.map(category=>{const c=recent.filter(e=>e.category===category&&e.outcome==="consumed").reduce((s,e)=>s+Number(e.amount||0),0);const d=recent.filter(e=>e.category===category&&e.outcome==="discarded").reduce((s,e)=>s+Number(e.amount||0),0);const max=Math.max(1,c,d);return `<div class="waste-bar-row"><span>${escapeText(category)}</span><div class="waste-bar-track"><div class="waste-bar-fill" style="width:${c/max*50}%;display:inline-block"></div><div class="waste-bar-fill discard" style="width:${d/max*50}%;display:inline-block"></div></div><strong>${c+d}</strong></div>`}).join("") : '<p class="storage-empty">Noch keine Entnahmen erfasst. Entferne einen Artikel und wähle „Verbraucht“ oder „Weggeworfen“.</p>'}</div>
          <div class="waste-history"><h3>Letzte Entnahmen</h3><div class="waste-history-list">${recent.slice(0,8).map(e=>`<div class="waste-history-row"><span><strong>${escapeText(e.item_name)}</strong><br><small>${escapeText(e.category)} · ${e.outcome==="consumed"?"Verbraucht":"Weggeworfen"}${e.reason?" · "+escapeText(e.reason):""}</small></span><strong>×${Number(e.amount||1)}</strong></div>`).join("") || '<span class="storage-empty">Noch keine Einträge.</span>'}</div></div>`;
        root.querySelector("#wastePeriod").addEventListener("change", renderWaste);
    }

    async function setSection(item, section) {
        const previous = item.storage_section || "";
        item.storage_section = section;
        if (demoMode || !cloudEnabled) save();
        else {
            const { error } = await db.from("items").update({ storage_section: section }).eq("id", item.id);
            if (error) { item.storage_section = previous; showToast("Fach konnte nicht gespeichert werden."); renderMap(); return false; }
        }
        renderMap();
        return true;
    }
    window.shelfStorage3DData = function(place) {
        const location = storageLocations.find(entry => entry.name === place);
        const configured = Array.isArray(location?.sections) && location.sections.length ? location.sections : generalSections.map(label => ({ label, type: "shelf" }));
        return {
            place,
            sections: configured.map((section, index) => ({ label: section.label || ("Bereich " + (index + 1)), type: section.type || "shelf" })),
            items: items.filter(item => (item.place || "") === place).map(item => ({
                id: item.id, name: item.name, category: item.category || "Sonstiges", amount: Number(item.amount) || 1, section: sectionForItem(item, place)
            }))
        };
    };
    window.shelfStorage3DMoveItem = async function(id, section) {
        const item = items.find(entry => entry.id === id);
        if (!item) return false;
        return await setSection(item, section);
    };
    window.shelfStorage3DRemoveItem = function(id) {
        if (typeof window.removeItem === "function") window.removeItem(id);
    };
    function renderMap() {
        const root = document.getElementById("storageMap");
        if (!root) return;
        const places = storageLocations.map(location => location.name);
        const selectedPlace = window.shelfStorage3DPlace && places.includes(window.shelfStorage3DPlace) ? window.shelfStorage3DPlace : (places[0] || "");
        window.shelfStorage3DPlace = selectedPlace;
        root.innerHTML = '<div class="storage-map-heading"><div><h2 id="storageMapHeading">Dein grafischer Lagerplan</h2><p>Sieh dir deine Lagerorte räumlich an und bewege Lebensmittel direkt zwischen den Fächern.</p></div><div class="storage-map-controls"><label class="storage-place-select-label" for="storage3DPlace">Lagerort</label><select id="storage3DPlace" aria-label="Lagerort auswählen">' + places.map(place => '<option value="' + escapeText(place) + '" ' + (place === selectedPlace ? "selected" : "") + '>' + escapeText(place) + '</option>').join("") + '</select><div class="storage-view-switch" role="group" aria-label="Ansicht"><button type="button" data-storage-mode="2d">2D</button><button type="button" data-storage-mode="3d">3D</button></div></div></div>' +
        '<div class="storage-3d-stage" id="storage3DStage" hidden><div class="storage-3d-canvas-wrap" id="storage3DCanvasWrap"><div class="storage-3d-loading">3D-Ansicht wird vorbereitet …</div></div><div class="storage-3d-help">Ziehe Lebensmittel auf ein anderes Fach. Klicke eine Schublade an, um sie herauszuziehen.</div><div class="storage-3d-selection" id="storage3DSelection" hidden></div></div>' +
        '<div class="storage-zones" id="storage2DZones">' + places.map(place => {
            const inPlace = items.filter(item => (item.place || "") === place);
            const sections = sectionsFor(place);
            return '<section class="storage-zone ' + (/kühlschrank|kuhlschrank|fridge/i.test(String(place)) ? "storage-zone-fridge" : "") + '"><div class="storage-zone-top"><h3>' + escapeText(place) + '</h3><span>' + inPlace.length + ' Artikel</span></div><div class="storage-shelves">' + sections.map(section => {
                const list = inPlace.filter(item => sectionForItem(item, place) === section);
                return '<div class="storage-shelf"><span class="storage-shelf-label">' + escapeText(section) + '</span><div class="storage-shelf-items">' + (list.map(item => '<span class="storage-food"><span class="storage-food-icon" data-product-barcode="' + escapeText(item.barcode || "") + '" data-product-name="' + escapeText(item.name || "") + '" data-product-brand="' + escapeText(item.brand || "") + '" aria-hidden="true"><img class="storage-product-photo" alt="" loading="lazy" hidden>' + iconFor(item) + '</span><span class="storage-food-name">' + escapeText(item.name) + '</span><strong>×' + (Number(item.amount) || 1) + '</strong><select aria-label="Fach für ' + escapeText(item.name) + '" data-item="' + escapeText(item.id) + '">' + sections.map(option => '<option value="' + escapeText(option) + '" ' + (sectionForItem(item, place) === option ? "selected" : "") + '>' + escapeText(option) + '</option>').join("") + '</select></span>').join("") || '<span class="storage-empty">Noch keine Artikel</span>') + '</div></div>';
            }).join("") + '</div></section>';
        }).join("") + (places.length ? "" : '<p class="storage-empty">Lege zuerst unter „Lagerorte verwalten“ einen Lagerort an.</p>') + '</div>' +
        '<p class="storage-map-hint">Die Bereiche jedes Lagerorts kannst du unter „Lagerorte verwalten“ individuell einrichten. Die 3D-Ansicht nutzt diese Bereiche direkt.</p>';
        root.querySelectorAll("select[data-item]").forEach(select => select.addEventListener("change", async () => {
            const item = items.find(entry => entry.id === select.dataset.item);
            if (item) await setSection(item, select.value);
        }));
        hydrateProductImages(root);
        root.dispatchEvent(new CustomEvent("shelf:storage-map-rendered"));
    }
    const originalRender = window.render;
    window.render = function() { originalRender(); renderMap(); };
    document.addEventListener("DOMContentLoaded", async () => {
        await loadEvents();
        renderWaste(); renderMap();
        const nav = document.getElementById("primaryNav");
        nav?.addEventListener("click", async event => {
            const view = event.target.closest("[data-view]")?.dataset.view;
            if (view === "impact") { await loadEvents(); renderWaste(); }
            if (view === "storage-map") renderMap();
        });
    });
    window.addEventListener("shelf:data-ready", async()=>{await loadEvents();renderWaste();renderMap();});
})();
