import webpush from "npm:web-push@3.6.7";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authorization = req.headers.get("authorization") || "";
  const providedSecret = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) return json({ error: "Push service is not configured" }, 503);

  try {
    const supabase = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: secrets, error: secretError } = await supabase.rpc("get_push_secrets");
    if (secretError || !secrets?.vapid_private_key || !secrets?.cron_secret_hash) {
      console.error("Push secrets unavailable:", secretError);
      return json({ error: "Push service is not configured" }, 503);
    }
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(providedSecret));
    const suppliedHash = Array.from(new Uint8Array(digest)).map(x => x.toString(16).padStart(2, "0")).join("");
    if (!providedSecret || suppliedHash !== secrets.cron_secret_hash) {
      return json({ error: "Unauthorized" }, 401);
    }

    const publicKey = "BDFW4xpYPCFPD6o1FIByL4XXspkb7Wlz1FWhW6Wn_wjWoYmUBQEFeTTtAvq_adQ8U8w3p9B7-iVkSjT8u62inUQ";
    const privateKey = secrets.vapid_private_key;
    webpush.setVapidDetails("https://shelf-control-bdak.onrender.com/", publicKey, privateKey);

    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const start = new Date(today.getTime() + 86400000).toISOString().slice(0, 10);
    const end = new Date(today.getTime() + 30 * 86400000).toISOString().slice(0, 10);

    const [itemsResult, prefsResult, subsResult, membersResult] = await Promise.all([
      supabase.from("items").select("id,user_id,family_id,name,best_before").gte("best_before", start).lte("best_before", end),
      supabase.from("push_preferences").select("user_id,days_before,reminder_time,timezone").eq("enabled", true),
      supabase.from("push_subscriptions").select("id,user_id,endpoint,p256dh,auth_key"),
      supabase.from("household_members").select("household_id,user_id"),
    ]);
    for (const result of [itemsResult, prefsResult, subsResult, membersResult]) {
      if (result.error) throw result.error;
    }

    const now = new Date();
    const currentMinute = now.toISOString().slice(0, 16);
    const preferences = new Map((prefsResult.data || []).map((p: any) => [p.user_id, p]));
    const subscriptions = subsResult.data || [];
    const membersByHousehold = new Map<string, string[]>();
    for (const member of membersResult.data || []) {
      const list = membersByHousehold.get(member.household_id) || [];
      list.push(member.user_id);
      membersByHousehold.set(member.household_id, list);
    }

    let sent = 0, skipped = 0, failed = 0;
    for (const item of itemsResult.data || []) {
      const expiry = new Date(item.best_before + "T00:00:00.000Z");
      const days = Math.round((expiry.getTime() - today.getTime()) / 86400000);
      const recipients = item.family_id
        ? (membersByHousehold.get(item.family_id) || [])
        : [item.user_id];

      for (const userId of recipients) {
        const preference = preferences.get(userId) as any;
        if (!preference || !(preference.days_before || [1, 3, 7]).includes(days)) continue;
        const localParts = new Intl.DateTimeFormat("en-GB", {
          timeZone: preference.timezone || "Europe/Berlin", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
        }).formatToParts(now);
        const localTime = localParts.find(part => part.type === "hour")?.value + ":" + localParts.find(part => part.type === "minute")?.value;
        const configuredTime = String(preference.reminder_time || "08:00").slice(0, 5);
        if (localTime !== configuredTime) continue;
        const userSubscriptions = subscriptions.filter((s: any) => s.user_id === userId);
        for (const subscription of userSubscriptions) {
          const { data: existing } = await supabase.from("push_deliveries")
            .select("id").eq("subscription_id", subscription.id)
            .eq("item_id", item.id).eq("best_before", item.best_before)
            .eq("days_before", days).maybeSingle();
          if (existing) { skipped++; continue; }

          const { error: logError } = await supabase.from("push_deliveries").insert({
            user_id: userId, subscription_id: subscription.id, item_id: item.id,
            best_before: item.best_before, days_before: days,
          });
          if (logError) {
            if (logError.code === "23505") { skipped++; continue; }
            console.error("Delivery log insert:", logError);
            failed++;
            continue;
          }

          const payload = JSON.stringify({
            title: days === 1 ? "MHD morgen" : "MHD in " + days + " Tagen",
            body: item.name + " ist bis " + new Date(item.best_before + "T00:00:00").toLocaleDateString("de-DE") + " haltbar.",
            url: "/",
            tag: "shelf-expiry-" + item.id + "-" + days,
          });

          try {
            await webpush.sendNotification({
              endpoint: subscription.endpoint,
              keys: { p256dh: subscription.p256dh, auth: subscription.auth_key },
            }, payload, { TTL: 60 * 60 * 24 });
            sent++;
          } catch (error: any) {
            console.error("Push send failed:", error?.statusCode, error?.message);
            await supabase.from("push_deliveries").delete()
              .eq("subscription_id", subscription.id).eq("item_id", item.id)
              .eq("best_before", item.best_before).eq("days_before", days);
            if (error?.statusCode === 404 || error?.statusCode === 410) {
              await supabase.from("push_subscriptions").delete().eq("id", subscription.id);
            }
            failed++;
          }
        }
      }
    }

    return json({ ok: true, sent, skipped, failed });
  } catch (error) {
    console.error("send-expiry-notifications:", error);
    return json({ ok: false, error: "Push notifications could not be sent" }, 500);
  }
});
