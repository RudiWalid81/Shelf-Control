/* Shelf Control – Familienmodus und Live-Synchronisierung */
let shelfFamily = null;
let shelfFamilyChannel = null;
let shelfFamilyRefreshTimer = null;

async function initializeFamilyMode() {
    if (!cloudEnabled || !db || !currentUser) return;
    const { data, error } = await db.rpc("get_my_household");
    if (error) {
        console.warn("Familienmodus noch nicht eingerichtet:", error.message);
        shelfFamily = null;
        return;
    }
    shelfFamily = data;
    shelfStartFamilyRealtime();
}

function shelfStartFamilyRealtime() {
    if (!db || !shelfFamily?.id) return;
    if (shelfFamilyChannel) db.removeChannel(shelfFamilyChannel);
    const refresh = () => {
        clearTimeout(shelfFamilyRefreshTimer);
        shelfFamilyRefreshTimer = setTimeout(async () => {
            if (!currentUser || !shelfFamily) return;
            try {
                await loadCloudData();
                renderPlaceOptions();
                renderLocationFilters();
                render();
                if (typeof shelfLoadCloud === "function") await shelfLoadCloud();
            } catch (error) {
                console.error("Familien-Synchronisierung:", error);
            }
        }, 350);
    };
    shelfFamilyChannel = db.channel("shelf-family-" + shelfFamily.id)
        .on("postgres_changes", { event: "*", schema: "public", table: "items" }, refresh)
        .on("postgres_changes", { event: "*", schema: "public", table: "storage_locations" }, refresh)
        .on("postgres_changes", { event: "*", schema: "public", table: "shopping_list" }, refresh)
        .on("postgres_changes", { event: "*", schema: "public", table: "stock_thresholds" }, refresh)
        .subscribe(status => {
            if (status === "CHANNEL_ERROR") console.warn("Familien-Live-Synchronisierung nicht verfügbar.");
        });
}

function stopFamilyRealtime() {
    if (shelfFamilyChannel && db) db.removeChannel(shelfFamilyChannel);
    shelfFamilyChannel = null;
    shelfFamily = null;
    clearTimeout(shelfFamilyRefreshTimer);
}

async function openFamilyManager() {
    if (typeof demoMode !== "undefined" && demoMode) { showToast("Der Familienmodus ist nur mit einem Konto verfügbar."); return; }
    if (!cloudEnabled || !db || !currentUser) {
        showToast("Der Familienmodus benötigt ein angemeldetes Konto.");
        return;
    }
    const { data, error } = await db.rpc("get_my_household");
    if (error) {
        showToast("Bitte zuerst supabase/family_notifications.sql in Supabase ausführen.");
        console.error(error);
        return;
    }
    shelfFamily = data;
    shelfRenderFamilyInfo();
    document.getElementById("familyModal").style.display = "flex";
    document.getElementById("accountMenu").open = false;
}

function closeFamilyManager() {
    document.getElementById("familyModal").style.display = "none";
}

function shelfRenderFamilyInfo() {
    const info = document.getElementById("familyInfo");
    if (!info || !shelfFamily) return;
    info.innerHTML = "";
    const name = document.createElement("strong");
    name.textContent = shelfFamily.name || "Mein Haushalt";
    const count = document.createElement("p");
    count.textContent = (Number(shelfFamily.memberCount) || 1) + ((Number(shelfFamily.memberCount) || 1) === 1 ? " Mitglied" : " Mitglieder");
    const note = document.createElement("p");
    note.className = "helper-text";
    note.textContent = "Artikel, Lagerorte und Einkaufsliste werden innerhalb dieses Haushalts gemeinsam genutzt und live synchronisiert.";
    info.append(name, count, note);
    const leaveButton = document.querySelector("#familyModal .modal-actions button[onclick=\"leaveFamily()\"]");
    if (leaveButton) leaveButton.hidden = Number(shelfFamily.memberCount) <= 1;
}

async function createFamilyInvite() {
    const button = document.getElementById("familyInviteButton");
    button.disabled = true;
    try {
        const { data, error } = await db.rpc("create_household_invite");
        if (error) throw error;
        document.getElementById("familyInviteCode").textContent = data;
        document.getElementById("familyInviteResult").hidden = false;
        shelfFamily = (await db.rpc("get_my_household")).data || shelfFamily;
        shelfRenderFamilyInfo();
        showToast("Einladungscode erstellt. Er ist 7 Tage gültig.");
    } catch (error) {
        console.error(error);
        showToast(error.message || "Einladung konnte nicht erstellt werden.");
    } finally {
        button.disabled = false;
    }
}

async function joinFamily(event) {
    event.preventDefault();
    const input = document.getElementById("familyJoinCode");
    const code = input.value.trim().toUpperCase();
    if (!/^[A-F0-9]{10}$/.test(code)) {
        showToast("Bitte einen gültigen 10-stelligen Einladungscode eingeben.");
        return;
    }
    const button = document.getElementById("familyJoinButton");
    button.disabled = true;
    try {
        const { error } = await db.rpc("join_household", { p_code: code });
        if (error) throw error;
        input.value = "";
        document.getElementById("familyInviteResult").hidden = true;
        await initializeFamilyMode();
        await loadCloudData();
        renderPlaceOptions();
        renderLocationFilters();
        render();
        if (typeof shelfLoadCloud === "function") await shelfLoadCloud();
        shelfRenderFamilyInfo();
        showToast("Du bist dem Haushalt beigetreten. Dein bisheriger Bestand wurde übernommen.");
    } catch (error) {
        console.error(error);
        showToast(error.message || "Beitritt fehlgeschlagen. Prüfe den Einladungscode.");
    } finally {
        button.disabled = false;
    }
}

async function leaveFamily() {
    if (!confirm("Möchtest du diesen Haushalt verlassen? Deine eigenen Artikel und Lagerorte werden in einen neuen privaten Haushalt verschoben. Die gemeinsame Einkaufsliste bleibt beim bisherigen Haushalt.")) return;
    try {
        const { error } = await db.rpc("leave_household");
        if (error) throw error;
        await initializeFamilyMode();
        await loadCloudData();
        renderPlaceOptions();
        renderLocationFilters();
        render();
        if (typeof shelfLoadCloud === "function") await shelfLoadCloud();
        shelfRenderFamilyInfo();
        showToast("Du hast den gemeinsamen Haushalt verlassen.");
    } catch (error) {
        console.error(error);
        showToast(error.message || "Der Haushalt konnte nicht verlassen werden.");
    }
}

document.addEventListener("DOMContentLoaded", () => {
    const form = document.getElementById("familyJoinForm");
    if (form) form.addEventListener("submit", joinFamily);
});
