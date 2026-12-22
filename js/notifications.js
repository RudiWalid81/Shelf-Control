/* Shelf Control – direkter Push-Schalter am Zahnrad */
let shelfPushPreferences = { enabled: false, days_before: [1, 3, 7] };

function shelfBase64UrlToBytes(value) {
    const padding = "=".repeat((4 - value.length % 4) % 4);
    const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
    return Uint8Array.from(atob(base64), character => character.charCodeAt(0));
}

function shelfUpdatePushToggle() {
    const trigger = document.querySelector("#settingsMenu > summary");
    if (!trigger) return;
    trigger.classList.toggle("push-enabled", !!shelfPushPreferences.enabled);
    trigger.setAttribute("aria-pressed", String(!!shelfPushPreferences.enabled));
    trigger.setAttribute("aria-label", shelfPushPreferences.enabled
        ? "Push-Benachrichtigungen ausschalten"
        : "Push-Benachrichtigungen einschalten");
    trigger.title = shelfPushPreferences.enabled
        ? "Push-Benachrichtigungen: An – zum Ausschalten klicken"
        : "Push-Benachrichtigungen: Aus – zum Einschalten klicken";
}

async function initializeNotifications() {
    const trigger = document.querySelector("#settingsMenu > summary");
    if (trigger && !trigger.dataset.pushToggleReady) {
        trigger.dataset.pushToggleReady = "true";
        trigger.addEventListener("click", event => {
            event.preventDefault();
            togglePushNotifications();
        });
        trigger.setAttribute("role", "switch");
        trigger.setAttribute("aria-pressed", "false");
    }
    if (!cloudEnabled || !db || !currentUser) {
        shelfUpdatePushToggle();
        return;
    }
    const { data, error } = await db.from("push_preferences")
        .select("enabled,days_before").eq("user_id", currentUser.id).maybeSingle();
    if (error) {
        console.warn("Push-Einstellungen konnten nicht geladen werden:", error.message);
        showToast("Push-Einstellungen konnten nicht geladen werden.");
        return;
    }
    shelfPushPreferences = data || { enabled: false, days_before: [1, 3, 7] };
    shelfUpdatePushToggle();
}

async function shelfStorePushPreferences(enabled) {
    const days = shelfPushPreferences.days_before?.length ? shelfPushPreferences.days_before : [1, 3, 7];
    const { error } = await db.from("push_preferences").upsert({
        user_id: currentUser.id,
        enabled,
        days_before: days,
        updated_at: new Date().toISOString()
    }, { onConflict: "user_id" });
    if (error) throw error;
    shelfPushPreferences = { enabled, days_before: days };
    shelfUpdatePushToggle();
}

async function togglePushNotifications() {
    if (!currentUser || !db) {
        showToast("Bitte melde dich zuerst an.");
        return;
    }
    const trigger = document.querySelector("#settingsMenu > summary");
    if (trigger) trigger.style.pointerEvents = "none";
    try {
        if (shelfPushPreferences.enabled) {
            await disablePushNotifications();
        } else {
            await enablePushNotifications();
        }
    } finally {
        if (trigger) trigger.style.pointerEvents = "";
    }
}

async function enablePushNotifications() {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        showToast("Dieser Browser unterstützt keine Push-Benachrichtigungen.");
        return;
    }
    const publicKey = window.APP_CONFIG?.VAPID_PUBLIC_KEY;
    if (!publicKey || publicKey === "VAPID_PUBLIC_KEY_HERE") {
        showToast("Der öffentliche Push-Schlüssel ist noch nicht konfiguriert.");
        return;
    }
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
        showToast("Push-Benachrichtigungen sind jetzt eingeschaltet.");
    } catch (error) {
        console.error("Push aktivieren:", error);
        showToast(error.message || "Push konnte nicht aktiviert werden.");
    }
}

async function disablePushNotifications() {
    try {
        if ("serviceWorker" in navigator) {
            const registration = await navigator.serviceWorker.getRegistration();
            const subscription = registration ? await registration.pushManager.getSubscription() : null;
            if (subscription) {
                const endpoint = subscription.endpoint;
                await subscription.unsubscribe();
                const { error } = await db.from("push_subscriptions").delete()
                    .eq("user_id", currentUser.id).eq("endpoint", endpoint);
                if (error) throw error;
            }
        }
        await shelfStorePushPreferences(false);
        showToast("Push-Benachrichtigungen sind jetzt ausgeschaltet.");
    } catch (error) {
        console.error("Push deaktivieren:", error);
        showToast(error.message || "Push konnte nicht deaktiviert werden.");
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
