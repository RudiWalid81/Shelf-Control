/* Shelf Control – Push-Benachrichtigungen im Account-Menü */
let shelfPushPreferences = { enabled: false, days_before: [1, 3, 7], reminder_time: "08:00", timezone: "Europe/Berlin" };

function shelfBase64UrlToBytes(value) {
    const padding = "=".repeat((4 - value.length % 4) % 4);
    const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
    return Uint8Array.from(atob(base64), character => character.charCodeAt(0));
}

function shelfUpdatePushToggle() {
    const toggle = document.getElementById("pushNotificationsToggle");
    if (!toggle) return;
    toggle.classList.toggle("is-on", !!shelfPushPreferences.enabled);
    toggle.setAttribute("aria-checked", String(!!shelfPushPreferences.enabled));
    toggle.title = shelfPushPreferences.enabled ? "Push-Benachrichtigungen ausschalten" : "Push-Benachrichtigungen einschalten";
    const timeInput = document.getElementById("pushReminderTime");
    if (timeInput) { timeInput.value = shelfPushPreferences.reminder_time || "08:00"; timeInput.disabled = !shelfPushPreferences.enabled; }
    document.querySelectorAll("[data-push-day]").forEach(button => {
        const day = Number(button.dataset.pushDay);
        const selected = (shelfPushPreferences.days_before || []).includes(day);
        button.classList.toggle("is-selected", selected);
        button.setAttribute("aria-pressed", String(selected));
        button.disabled = !shelfPushPreferences.enabled;
    });
}

async function initializeNotifications() {
    if (typeof demoMode !== "undefined" && demoMode) return;
    const toggle = document.getElementById("pushNotificationsToggle");
    if (toggle && !toggle.dataset.bound) {
        toggle.dataset.bound = "true";
        toggle.addEventListener("click", togglePushNotifications);
    }
    const timeInput = document.getElementById("pushReminderTime");
    if (timeInput && !timeInput.dataset.bound) {
        timeInput.dataset.bound = "true";
        timeInput.addEventListener("change", shelfSaveReminderTime);
    }
    document.querySelectorAll("[data-push-day]").forEach(button => {
        if (button.dataset.bound) return;
        button.dataset.bound = "true";
        button.addEventListener("click", () => shelfSetPushDay(Number(button.dataset.pushDay)));
    });
    if (!cloudEnabled || !db || !currentUser) {
        shelfPushPreferences = { enabled: false, days_before: [1, 3, 7] };
        shelfUpdatePushToggle();
        return;
    }
    const { data, error } = await db.from("push_preferences")
        .select("enabled,days_before,reminder_time,timezone").eq("user_id", currentUser.id).maybeSingle();
    if (error) {
        console.warn("Push-Einstellungen konnten nicht geladen werden:", error.message);
        showToast("Push-Einstellungen konnten nicht geladen werden.");
        return;
    }
    shelfPushPreferences = { enabled: false, days_before: [1, 3, 7], reminder_time: "08:00", timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Berlin", ...(data || {}) };
    shelfUpdatePushToggle();
}

async function shelfStorePushPreferences(enabled) {
    const days = shelfPushPreferences.days_before?.length ? shelfPushPreferences.days_before : [1, 3, 7];
    const { error } = await db.from("push_preferences").upsert({
        user_id: currentUser.id,
        enabled,
        days_before: days,
        reminder_time: shelfPushPreferences.reminder_time || "08:00",
        timezone: shelfPushPreferences.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Berlin",
        updated_at: new Date().toISOString()
    }, { onConflict: "user_id" });
    if (error) throw error;
    shelfPushPreferences = { ...shelfPushPreferences, enabled, days_before: days };
    shelfUpdatePushToggle();
}

async function togglePushNotifications() {
    if (!currentUser || !db) {
        showToast("Bitte melde dich zuerst an.");
        return;
    }
    const toggle = document.getElementById("pushNotificationsToggle");
    if (toggle) toggle.disabled = true;
    try {
        if (shelfPushPreferences.enabled) await disablePushNotifications();
        else await enablePushNotifications();
    } finally {
        if (toggle) toggle.disabled = false;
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

async function shelfShowReminderConfirmation(days, activated) {
    const sortedDays = [...days].sort((a, b) => a - b);
    const dayLabel = sortedDays.length === 1
        ? `${sortedDays[0]} Tag`
        : `${sortedDays.slice(0, -1).join(", ")} und ${sortedDays[sortedDays.length - 1]} Tage`;
    const title = activated ? "Erinnerung aktiviert" : "Erinnerungen aktualisiert";
    const body = sortedDays.length === 1
        ? `Du erhältst eine Benachrichtigung ${dayLabel} vor Ablauf des Mindesthaltbarkeitsdatums.`
        : `Du erhältst Benachrichtigungen ${dayLabel} vor Ablauf des Mindesthaltbarkeitsdatums.`;

    try {
        if ("serviceWorker" in navigator && "Notification" in window && Notification.permission === "granted") {
            const registration = await navigator.serviceWorker.ready;
            await registration.showNotification(title, {
                body,
                tag: "shelf-control-reminder-settings",
                renotify: false
            });
        } else {
            showToast(`${title}: ${body}`);
        }
    } catch (error) {
        console.warn("Bestätigung der Erinnerung konnte nicht angezeigt werden:", error);
        showToast(`${title}: ${body}`);
    }
}

async function shelfSetPushDay(day) {
    if (![1, 3, 7].includes(day) || !currentUser || !db) return;
    const current = shelfPushPreferences.days_before || [1, 3, 7];
    const next = current.includes(day) ? current.filter(value => value !== day) : [...current, day].sort((a, b) => a - b);
    if (!next.length) { showToast("Wähle mindestens einen Erinnerungszeitpunkt."); return; }
    try {
        const { error } = await db.from("push_preferences").upsert({
            user_id: currentUser.id, enabled: shelfPushPreferences.enabled,
            days_before: next, reminder_time: shelfPushPreferences.reminder_time || "08:00",
            timezone: shelfPushPreferences.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Berlin", updated_at: new Date().toISOString()
        }, { onConflict: "user_id" });
        if (error) throw error;
        shelfPushPreferences = { ...shelfPushPreferences, days_before: next };
        shelfUpdatePushToggle();
        await shelfShowReminderConfirmation(next, next.includes(day));
    } catch (error) {
        console.error("Erinnerungszeitraum speichern:", error);
        showToast("Erinnerungszeitraum konnte nicht gespeichert werden.");
    }
}

async function shelfSaveReminderTime() {
    const input = document.getElementById("pushReminderTime");
    if (!input || !currentUser || !db || !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.value)) return;
    const previous = shelfPushPreferences.reminder_time || "08:00";
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Berlin";
    input.disabled = true;
    try {
        const { error } = await db.from("push_preferences").upsert({
            user_id: currentUser.id, enabled: shelfPushPreferences.enabled,
            days_before: shelfPushPreferences.days_before || [1, 3, 7],
            reminder_time: input.value, timezone, updated_at: new Date().toISOString()
        }, { onConflict: "user_id" });
        if (error) throw error;
        shelfPushPreferences = { ...shelfPushPreferences, reminder_time: input.value, timezone };
        showToast("Erinnerungszeit gespeichert.");
    } catch (error) {
        console.error("Erinnerungszeit speichern:", error);
        input.value = previous;
        showToast("Erinnerungszeit konnte nicht gespeichert werden.");
    } finally { input.disabled = !shelfPushPreferences.enabled; }
}
