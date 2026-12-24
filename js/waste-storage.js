/* Shelf Control – Lebensmittelbilanz und grafischer Lagerplan */
(() => {
    const localKey = "shelfWasteEvents";
    let events = [];
    let loaded = false;
    const generalSections = ["Oben", "Mitte", "Unten"];
    const fridgeSections = ["Oberes Fach", "Mittleres Fach", "Unteres Fach", "Schublade 1", "Schublade 2", "Kühlschranktür"];
    const sectionsFor = place => /kühlschrank|kuhlschrank|fridge/i.test(String(place || "")) ? fridgeSections : generalSections;
    const sectionForItem = (item, place) => {
        const sections = sectionsFor(place);
        const current = item.storage_section || "";
        if (sections.includes(current)) return current;
        if (sections === fridgeSections) return ({ Oben: "Oberes Fach", Mitte: "Mittleres Fach", Unten: "Unteres Fach" })[current] || "Mittleres Fach";
        return generalSections.includes(current) ? current : "Mitte";
    };
    const iconFor = item => {
        const value = (String(item.name || "") + " " + String(item.category || "")).toLocaleLowerCase("de-DE");
        if (/milch|joghurt|quark|sahne|butter/.test(value)) return "🥛";
        if (/käse|kaese/.test(value)) return "🧀";
        if (/apfel|birne|banane|obst|beere|orange|zitrone/.test(value)) return "🍎";
        if (/gemüse|gemuese|karotte|möhre|moehre|gurke|tomate|salat|paprika/.test(value)) return "🥕";
        if (/fleisch|wurst|schinken|hähnchen|haehnchen|rind|schwein/.test(value)) return "🥩";
        if (/fisch|lachs|thunfisch/.test(value)) return "🐟";
        if (/ei|eier/.test(value)) return "🥚";
        if (/brot|toast|brötchen|broetchen/.test(value)) return "🍞";
        if (/nudel|pasta|spaghetti|reis/.test(value)) return "🍝";
        if (/getränk|getraenk|saft|wasser|limonade/.test(value)) return "🧃";
        if (/pizza|fertiggericht/.test(value)) return "🍕";
        if (/tiefkühl|tiefkuehl|gefroren/.test(value)) return "🧊";
        return "🍽️";
    }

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
        if (window.demoMode) { events.unshift(row); return true; }
        if (!window.cloudEnabled || !window.db || !window.currentUser) {
            events.unshift(row); localStorage.setItem(localKey, JSON.stringify(events)); return true;
        }
        const family_id = await householdId();
        const { error } = await db.from("waste_events").insert({
            user_id: currentUser.id, household_id, item_name: row.item_name,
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
        if (window.demoMode || !window.cloudEnabled) save();
        else {
            const { error } = await db.from("items").update({ storage_section: section }).eq("id", item.id);
            if (error) { item.storage_section = previous; showToast("Fach konnte nicht gespeichert werden."); renderMap(); return false; }
        }
        renderMap();
        return true;
    }
    function renderMap() {
        const root = document.getElementById("storageMap");
        if (!root) return;
        const places = storageLocations.map(location => location.name);
        root.innerHTML = `<div class="storage-map-heading"><div><h2 id="storageMapHeading">Dein grafischer Lagerplan</h2><p>Jedes Lebensmittel wird seinem Lagerort und Fach zugeordnet. Du kannst die Zuordnung jederzeit ändern.</p></div></div>
        <div class="storage-zones">${places.map(place => {
            const inPlace = items.filter(item => (item.place || "") === place);
            const sections = sectionsFor(place);
            return `<section class="storage-zone ${sections === fridgeSections ? "storage-zone-fridge" : ""}"><div class="storage-zone-top"><h3>${escapeText(place)}</h3><span>${inPlace.length} Artikel</span></div>
            <div class="storage-shelves">${sections.map(section => {
                const list = inPlace.filter(item => sectionForItem(item, place) === section);
                return `<div class="storage-shelf"><span class="storage-shelf-label">${escapeText(section)}</span><div class="storage-shelf-items">${list.map(item => `<span class="storage-food"><span class="storage-food-icon" aria-hidden="true">${iconFor(item)}</span><span class="storage-food-name">${escapeText(item.name)}</span><strong>×${Number(item.amount) || 1}</strong><select aria-label="Fach für ${escapeText(item.name)}" data-item="${escapeText(item.id)}">${sections.map(option => `<option value="${escapeText(option)}" ${sectionForItem(item, place) === option ? "selected" : ""}>${escapeText(option)}</option>`).join("")}</select></span>`).join("") || '<span class="storage-empty">Noch keine Artikel</span>'}</div></div>`;
            }).join("")}</div></section>`;
        }).join("") || '<p class="storage-empty">Lege zuerst unter „Lagerorte verwalten“ einen Lagerort an.</p>'}</div>
        <p class="storage-map-hint">Kühlschränke mit entsprechendem Namen erhalten eigene Fächer und Schubladen. Andere Lagerorte behalten die Bereiche Oben, Mitte und Unten. Die Symbole dienen der schnellen visuellen Orientierung.</p>`;
        root.querySelectorAll("select[data-item]").forEach(select => select.addEventListener("change", async () => {
            const item = items.find(entry => entry.id === select.dataset.item);
            if (item) await setSection(item, select.value);
        }));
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
