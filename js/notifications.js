/* Shelf Control – Push-Benachrichtigungen */
let shelfPushPreferences = { enabled: false, days_before: [1, 3, 7] };

function shelfBase64UrlToBytes(value) {
    const padding = "=".repeat((4 - value.length % 4) % 4);
    const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
    return Uint8Array.from(atob(base64), character => character.charCodeAt(0));
}

function shelfBuildNotificationCard() {
    const panel = document.getElementById("notificationSettingsHost");
    if (!panel || document.getElementById("notificationCard")) return;
    const card = document.createElement("section");
    card.className = "card notification-card";
    card.id = "notificationCard";
    card.innerHTML = `
      <div class="notification-head">
        <div>
          <span class="notification-eyebrow">IMMER IM BLICK</span>
          <h2>MHD-Erinnerungen</h2>
          <p>Erhalte eine Push-Nachricht, bevor Lebensmittel ablaufen – auch wenn Shelf Control gerade geschlossen ist.</p>
        </div>
        <span class="notification-symbol" aria-hidden="true">♧</span>
      </div>
      <div class="notification-settings">
        <strong>Wann möchtest du erinnert werden?</strong>
        <div class="notification-days">
          <label><input type="checkbox" value="1" class="notification-day"> 1 Tag vorher</label>
          <label><input type="checkbox" value="3" class="notification-day"> 3 Tage vorher</label>
          <label><input type="checkbox" value="7" class="notification-day"> 7 Tage vorher</label>
        </div>
        <div class="notification-actions">
          <button type="button" class="add-button" id="pushEnableButton">Push aktivieren</button>
          <button type="button" class="close-button" id="pushSaveButton">Einstellungen speichern</button>
          <button type="button" class="close-button" id="pushDisableButton">Deaktivieren</button>
        </div>
        <p class="notification-status" id="pushStatus" aria-live="polite">Push-Erinnerungen sind noch nicht aktiviert.</p>
        <p class="helper-text">Voraussetzung: HTTPS und ein Browser, der Web Push unterstützt. Auf iPhones muss Shelf Control zum Home-Bildschirm hinzugefügt sein.</p>
      </div>`;
    card.hidden = true;
    panel.appendChild(card);
    card.querySelectorAll(".notification-day").forEach(input => {
        input.addEventListener("change", () => {
            const selected = [...card.querySelectorAll(".notification-day:checked")].map(x => Number(x.value));
            if (!selected.length) input.checked = true;
        });
    });
    document.getElementById("pushEnableButton").addEventListener("click", enablePushNotifications);
    document.getElementById("pushSaveButton").addEventListener("click", savePushPreferences);
    document.getElementById("pushDisableButton").addEventListener("click", disablePushNotifications);
}

function shelfSetPushStatus(message, error = false) {
    const status = document.getElementById("pushStatus");
    if (!status) return;
    status.textContent = message;
    status.classList.toggle("is-error", error);
    status.classList.toggle("is-success", !error);
}

function shelfRenderPushPreferences() {
    document.querySelectorAll(".notification-day").forEach(input => {
        input.checked = shelfPushPreferences.days_before.includes(Number(input.value));
    });
    shelfSetPushStatus(shelfPushPreferences.enabled
        ? "Push-Erinnerungen sind aktiv."
        : "Push-Erinnerungen sind noch nicht aktiviert.");
}

async function initializeNotifications() {
    if (!cloudEnabled || !db || !currentUser) return;
    shelfBuildNotificationCard();
    const { data, error } = await db.from("push_preferences").select("*").eq("user_id", currentUser.id).maybeSingle();
    if (error) {
        console.warn("Push-Einstellungen konnten nicht geladen werden:", error.message);
        shelfSetPushStatus("Bitte zuerst supabase/family_notifications.sql in Supabase ausführen.", true);
        return;
    }
    shelfPushPreferences = data || { enabled: false, days_before: [1, 3, 7] };
    shelfRenderPushPreferences();
}

function openNotificationSettings() {
    const card = document.getElementById("notificationCard");
    if (!card) {
        showToast("Bitte melde dich zuerst an.");
        return;
    }
    const menu = document.getElementById("accountMenu");
    const settingsMenu = document.getElementById("settingsMenu");
    if (settingsMenu) settingsMenu.open = true;
    card.hidden = false;
    card.classList.add("is-highlighted");
    setTimeout(() => card.classList.remove("is-highlighted"), 900);
}

async function shelfGetSelectedPushDays() {
    return [...document.querySelectorAll(".notification-day:checked")].map(input => Number(input.value)).sort((a,b) => a-b);
}

async function shelfStorePushPreferences(enabled) {
    const days = await shelfGetSelectedPushDays();
    if (!days.length) throw new Error("Wähle mindestens einen Erinnerungstag aus.");
    const payload = { user_id: currentUser.id, enabled, days_before: days, updated_at: new Date().toISOString() };
    const { error } = await db.from("push_preferences").upsert(payload, { onConflict: "user_id" });
    if (error) throw error;
    shelfPushPreferences = { enabled, days_before: days };
}

async function enablePushNotifications() {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        shelfSetPushStatus("Dieser Browser unterstützt keine Web-Push-Benachrichtigungen.", true);
        return;
    }
    const publicKey = window.APP_CONFIG?.VAPID_PUBLIC_KEY;
    if (!publicKey || publicKey === "VAPID_PUBLIC_KEY_HERE") {
        shelfSetPushStatus("Der öffentliche Push-Schlüssel ist noch nicht konfiguriert.", true);
        return;
    }
    const button = document.getElementById("pushEnableButton");
    button.disabled = true;
    try {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") throw new Error("Bitte erlaube Benachrichtigungen in deinen Browser-Einstellungen.");
        const registration = await navigator.serviceWorker.ready;
        let subscription = await registration.pushManager.getSubscription();
        if (!subscription) {
            subscription = await registration.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: shelfBase64UrlToBytes(publicKey)
            });
        }
        const json = subscription.toJSON();
        const { error } = await db.from("push_subscriptions").upsert({
            user_id: currentUser.id,
            endpoint: json.endpoint,
            p256dh: json.keys.p256dh,
            auth_key: json.keys.auth
        }, { onConflict: "user_id,endpoint" });
        if (error) throw error;
        await shelfStorePushPreferences(true);
        shelfSetPushStatus("Push ist aktiviert. Du erhältst Erinnerungen zu deinen ausgewählten Zeitpunkten.", false);
    } catch (error) {
        console.error("Push aktivieren:", error);
        shelfSetPushStatus(error.message || "Push konnte nicht aktiviert werden.", true);
    } finally {
        button.disabled = false;
    }
}

async function savePushPreferences() {
    try {
        await shelfStorePushPreferences(shelfPushPreferences.enabled);
        shelfSetPushStatus(shelfPushPreferences.enabled
            ? "Deine Erinnerungstage wurden gespeichert."
            : "Die Erinnerungstage sind gespeichert. Aktiviere Push, um Nachrichten zu erhalten.");
    } catch (error) {
        shelfSetPushStatus(error.message || "Einstellungen konnten nicht gespeichert werden.", true);
    }
}

async function disablePushNotifications() {
    try {
        const registration = await navigator.serviceWorker.ready;
        const subscription = await registration.pushManager.getSubscription();
        if (subscription) {
            const endpoint = subscription.endpoint;
            await subscription.unsubscribe();
            const { error } = await db.from("push_subscriptions").delete().eq("user_id", currentUser.id).eq("endpoint", endpoint);
            if (error) throw error;
        }
        await shelfStorePushPreferences(false);
        shelfSetPushStatus("Push-Erinnerungen wurden deaktiviert.");
    } catch (error) {
        console.error(error);
        shelfSetPushStatus(error.message || "Push konnte nicht deaktiviert werden.", true);
    }
}


async function removeCurrentPushSubscriptionOnSignOut() {
    if (!currentUser || !db || !("serviceWorker" in navigator)) return;
    try {
        const registration = await navigator.serviceWorker.getRegistration();
        const subscription = registration ? await registration.pushManager.getSubscription() : null;
        if (!subscription) return;
        const { error } = await db.from("push_subscriptions").delete()
            .eq("user_id", currentUser.id).eq("endpoint", subscription.endpoint);
        if (error) console.warn("Push-Abo konnte nicht vom Konto getrennt werden:", error.message);
        await subscription.unsubscribe();
    } catch (error) {
        console.warn("Push-Abmeldung:", error);
    }
}
