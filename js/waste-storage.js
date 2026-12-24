/* Shelf Control – Lebensmittelbilanz und grafischer Lagerplan */
(() => {
    const localKey = "shelfWasteEvents";
    let events = [];
    let loaded = false;
    const sections = ["Oben", "Mitte", "Unten"];

    function escapeText(value) {
        return String(value ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
    }
    function readLocal() {
        try { const data = JSON.parse(localStorage.getItem(localKey) || "[]"); return Array.isArray(data) ? data : []; }
        catch (_) { return []; }
    }
    async function householdId() {
        if (!window.db || !window.currentUser) return null;
        const { data } = await db.from("household_members").select("household_id").eq("user_id", currentUser.id).maybeSingle();
        return data?.household_id || null;
    }
    async function loadEvents() {
        if (window.demoMode || !window.cloudEnabled || !window.db || !window.currentUser) {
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
        const household_id = await householdId();
        const { error } = await db.from("waste_events").insert({
            user_id: currentUser.id, household_id, item_name: row.item_name,
            category: row.category, amount: row.amount, outcome, reason: row.reason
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
        item.storage_section = section;
        if (window.demoMode || !window.cloudEnabled) save();
        else {
            const { error } = await db.from("items").update({ storage_section: section }).eq("id", item.id);
            if (error) { showToast("Fach konnte nicht gespeichert werden."); return; }
        }
        renderMap();
    }
    function renderMap() {
        const root = document.getElementById("storageMap");
        if (!root) return;
        const places = storageLocations.map(location=>location.name);
        root.innerHTML = `<div class="storage-map-heading"><div><h2 id="storageMapHeading">Dein grafischer Lagerplan</h2><p>Ordne deine Lebensmittel den Fächern oben, Mitte oder unten zu.</p></div></div>
        <div class="storage-zones">${places.map(place=>{const inPlace=items.filter(item=>(item.place||"")===place);return `<section class="storage-zone"><div class="storage-zone-top"><h3>${escapeText(place)}</h3><span>${inPlace.length} Artikel</span></div><div class="storage-shelves">${sections.map(section=>{const list=inPlace.filter(item=>(item.storage_section||"Mitte")===section);return `<div class="storage-shelf"><span class="storage-shelf-label">${section}</span><div class="storage-shelf-items">${list.map(item=>`<span class="storage-food">${escapeText(item.name)} · ${Number(item.amount)||1}<select aria-label="Fach für ${escapeText(item.name)}" data-item="${escapeText(item.id)}"><option value="Oben" ${item.storage_section==="Oben"?"selected":""}>Oben</option><option value="Mitte" ${(!item.storage_section||item.storage_section==="Mitte")?"selected":""}>Mitte</option><option value="Unten" ${item.storage_section==="Unten"?"selected":""}>Unten</option></select></span>`).join("")||'<span class="storage-empty">Noch keine Artikel</span>'}</div></div>`}).join("")}</div></section>`}).join("") || '<p class="storage-empty">Lege zuerst unter „Lagerorte verwalten“ einen Lagerort an.</p>'}</div>
        <p class="storage-map-hint">Die Fächer sind eine flexible Orientierung für jeden Lagerort. Die Einteilung lässt sich später um eigene Fachnamen und eine individuelle Kühlschrank- oder Schrankgrafik erweitern.</p>`;
        root.querySelectorAll("select[data-item]").forEach(select=>select.addEventListener("change",()=>{const item=items.find(entry=>entry.id===select.dataset.item);if(item)setSection(item,select.value)}));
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
