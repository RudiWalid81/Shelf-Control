// Shelf Control – KI-Einräumhilfe mit Gemini
// Der Aufruf ist durch Supabase Auth geschützt. Lagerorte werden mit dem
// Benutzer-JWT und aktivierter RLS gelesen; kein Service-Role-Key nötig.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://shelf-control-bdak.onrender.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ ok: false, error: "Method not allowed" }, 405);

  const authorization = req.headers.get("Authorization") || "";
  const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
  if (!tokenMatch) return jsonResponse({ ok: false, error: "Bitte melde dich erneut an." }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const geminiApiKey = Deno.env.get("GEMINI_API_KEY");
  if (!supabaseUrl || !supabaseAnonKey) return jsonResponse({ ok: false, error: "Supabase ist nicht vollständig konfiguriert." }, 500);
  if (!geminiApiKey) return jsonResponse({ ok: false, error: "Der Gemini-Schlüssel wurde noch nicht hinterlegt." }, 503);

  try {
    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: userError } = await supabase.auth.getUser(tokenMatch[1]);
    if (userError || !userData.user) return jsonResponse({ ok: false, error: "Anmeldung ungültig. Bitte erneut anmelden." }, 401);

    const body = await req.json();
    const productName = typeof body.productName === "string" ? body.productName.trim().slice(0, 160) : "";
    const category = typeof body.category === "string" ? body.category.trim().slice(0, 80) : "Sonstiges";
    if (!productName) return jsonResponse({ ok: false, error: "Bitte gib einen Produktnamen ein." }, 400);

    // RLS stellt sicher, dass ausschließlich die Lagerorte dieses Kontos gelesen werden.
    const { data: locations, error: locationsError } = await supabase
      .from("storage_locations")
      .select("name")
      .order("name", { ascending: true });
    if (locationsError) return jsonResponse({ ok: false, error: "Deine Lagerorte konnten nicht geladen werden." }, 500);
    const names = (locations || []).map((entry) => entry.name).filter((name) => typeof name === "string" && name.length > 0);
    if (!names.length) return jsonResponse({ ok: true, locationName: "", reason: "Lege zuerst im Konto-Menü mindestens einen Lagerort an.", tip: "" });

    const prompt = [
      "Du bist die Einräumhilfe der Lebensmittel-Lager-App Shelf Control.",
      "Deine einzige Aufgabe ist, einen Einräumtipp für das angegebene Lebensmittel zu geben.",
      "Wähle genau einen passenden Lagerort aus der bereitgestellten Liste. Erfinde niemals einen Lagerort und ändere keinen Namen.",
      "Berücksichtige die übliche Lagerung des Lebensmittels. Wenn keiner der vorhandenen Orte sinnvoll passt, gib location_name als leeren String zurück.",
      "Gib eine kurze Begründung auf Deutsch und einen knappen, allgemeinen Einräumhinweis. Behaupte keine exakte Haltbarkeit. Bei Unsicherheit soll die Verpackungsangabe Vorrang haben.",
      "Beantworte keine anderen Aufgaben und gib keine Rezepte, Einkaufslisten oder sonstigen Empfehlungen.",
      "Antworte ausschließlich im geforderten JSON-Format.",
      "Lebensmittel: " + productName,
      "Kategorie in Shelf Control: " + category,
      "Erlaubte Lagerorte: " + JSON.stringify(names),
    ].join("\n");

    const geminiResponse = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": geminiApiKey },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: {
            type: "OBJECT",
            properties: {
              // Kein enum: Gemini akzeptiert darin keine leeren Strings.
              // Die erlaubten Lagerorte werden unten nach der Antwort geprüft.
              location_name: { type: "STRING" },
              reason: { type: "STRING" },
              tip: { type: "STRING" },
            },
            required: ["location_name", "reason", "tip"],
          },
          temperature: 0.2,
          maxOutputTokens: 300,
        },
      }),
    });

    if (!geminiResponse.ok) {
      const details = await geminiResponse.text();
      console.error("Gemini API error:", geminiResponse.status, details.slice(0, 1000));
      return jsonResponse({ ok: false, error: "Gemini konnte gerade keine Empfehlung erstellen." }, 502);
    }
    const result = await geminiResponse.json();
    const responseText = result?.candidates?.[0]?.content?.parts?.map((part: { text?: string }) => part.text || "").join("") || "";
    let suggestion;
    try { suggestion = JSON.parse(responseText); } catch { throw new Error("Gemini-Antwort war kein gültiges JSON."); }

    // Niemals einen von Gemini erfundenen Lagerort an die App zurückgeben.
    const locationName = names.includes(suggestion.location_name) ? suggestion.location_name : "";
    return jsonResponse({
      ok: true,
      locationName,
      reason: String(suggestion.reason || "Prüfe die Lagerhinweise auf der Verpackung.").slice(0, 300),
      tip: String(suggestion.tip || "").slice(0, 300),
    });
  } catch (error) {
    console.error("storage-tip error:", error);
    return jsonResponse({ ok: false, error: "Die Einräumhilfe ist gerade nicht erreichbar." }, 500);
  }
});
