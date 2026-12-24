// Shelf Control – erkennt sichtbare Fächer eines Lagerortes aus einem Foto.
// Authentifizierung erfolgt mit dem angemeldeten Benutzer-JWT; keine Bilddatei wird gespeichert.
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
  if (!geminiApiKey) return jsonResponse({ ok: false, error: "Die Fotoerkennung ist noch nicht konfiguriert." }, 503);

  try {
    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: userError } = await supabase.auth.getUser(tokenMatch[1]);
    if (userError || !userData.user) return jsonResponse({ ok: false, error: "Anmeldung ungültig. Bitte erneut anmelden." }, 401);

    const body = await req.json();
    const imageBase64 = typeof body.imageBase64 === "string" ? body.imageBase64 : "";
    const mimeType = typeof body.mimeType === "string" ? body.mimeType : "";
    const locationName = typeof body.locationName === "string" ? body.locationName.trim().slice(0, 80) : "Lagerort";
    if (!["image/jpeg", "image/png", "image/webp"].includes(mimeType)) return jsonResponse({ ok: false, error: "Dieses Bildformat wird nicht unterstützt." }, 400);
    if (!imageBase64 || imageBase64.length > 10_000_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(imageBase64)) {
      return jsonResponse({ ok: false, error: "Das Bild fehlt oder ist zu groß. Bitte verwende ein kleineres Foto." }, 400);
    }

    const prompt = [
      "Du analysierst ein Foto eines Aufbewahrungsmöbels für die Lebensmittel-App Shelf Control.",
      "Erkenne ausschließlich physisch sichtbare, eigenständige Aufbewahrungsbereiche im Bild.",
      "Dazu gehören Ablageflächen/Regalböden, Schubladen, Türfächer, Körbe, Gittereinschübe und andere klar erkennbare Fächer.",
      "Erfinde keine verdeckten oder nicht sichtbaren Bereiche. Zähle nur Bereiche, die auf dem Foto tatsächlich erkennbar sind.",
      "Gib jedem Bereich einen kurzen, eindeutigen deutschen Namen passend zum Lagerort und nummeriere gleichartige Bereiche sinnvoll.",
      "Wenn ein Bereich nicht eindeutig als Ablage, Schublade, Türfach, Korb oder Gittereinschub einzuordnen ist, verwende compartment.",
      "Die Erkennung ist nur ein Vorschlag. Gib höchstens 20 Bereiche zurück und lieber weniger als erfundene.",
      "Lagerort: " + locationName,
      "Antworte ausschließlich als JSON.",
    ].join("\n");

    const geminiResponse = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": geminiApiKey },
      body: JSON.stringify({
        contents: [{ parts: [
          { text: prompt },
          { inline_data: { mime_type: mimeType, data: imageBase64 } },
        ] }],
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: {
            type: "OBJECT",
            properties: {
              sections: {
                type: "ARRAY",
                items: {
                  type: "OBJECT",
                  properties: {
                    label: { type: "STRING" },
                    type: { type: "STRING", enum: ["shelf", "drawer", "door", "basket", "rack", "compartment"] },
                  },
                  required: ["label", "type"],
                },
              },
            },
            required: ["sections"],
          },
          temperature: 0.1,
          maxOutputTokens: 700,
        },
      }),
    });

    if (!geminiResponse.ok) {
      const details = await geminiResponse.text();
      console.error("Gemini vision error:", geminiResponse.status, details.slice(0, 800));
      return jsonResponse({ ok: false, error: "Die Fotoerkennung konnte gerade keine Vorschläge erstellen." }, 502);
    }
    const result = await geminiResponse.json();
    const responseText = result?.candidates?.[0]?.content?.parts?.map((part: { text?: string }) => part.text || "").join("") || "";
    const parsed = JSON.parse(responseText);
    const allowedTypes = new Set(["shelf", "drawer", "door", "basket", "rack", "compartment"]);
    const seen = new Set<string>();
    const sections = (Array.isArray(parsed.sections) ? parsed.sections : [])
      .slice(0, 20)
      .map((section: { label?: unknown; type?: unknown }, index: number) => ({
        id: "photo-" + (index + 1),
        label: typeof section.label === "string" ? section.label.trim().slice(0, 48) : "",
        type: typeof section.type === "string" && allowedTypes.has(section.type) ? section.type : "compartment",
      }))
      .filter((section: { label: string }) => {
        const key = section.label.toLocaleLowerCase("de-DE");
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      });

    return jsonResponse({ ok: true, sections });
  } catch (error) {
    console.error("analyze-storage-photo error:", error);
    return jsonResponse({ ok: false, error: "Das Foto konnte nicht analysiert werden." }, 500);
  }
});
