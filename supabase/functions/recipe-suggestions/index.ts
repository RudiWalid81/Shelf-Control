// Shelf Control – KI-Rezeptgenerator (Gemini)
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://shelf-control-bdak.onrender.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return response({ ok: false, error: "Method not allowed" }, 405);

  const authorization = req.headers.get("Authorization") || "";
  const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const geminiApiKey = Deno.env.get("GEMINI_API_KEY");

  if (!token) return response({ ok: false, error: "Bitte melde dich an." }, 401);
  if (!supabaseUrl || !supabaseAnonKey || !geminiApiKey) {
    return response({ ok: false, error: "KI-Dienst nicht vollständig konfiguriert." }, 503);
  }

  try {
    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: authData, error: authError } = await supabase.auth.getUser(token);
    if (authError || !authData.user) return response({ ok: false, error: "Anmeldung ungültig." }, 401);

    // Bestand direkt aus der Datenbank laden. RLS beschränkt die Abfrage auf das eigene Konto.
    const { data: rows, error: itemsError } = await supabase
      .from("items")
      .select("name, category, amount, best_before")
      .order("best_before", { ascending: true, nullsFirst: false })
      .limit(100);

    if (itemsError) {
      console.error("Recipe inventory query:", itemsError);
      return response({ ok: false, error: "Dein Lagerbestand konnte nicht geladen werden." }, 500);
    }

    const items = (rows || []).map((x: any) => ({
      name: String(x.name || "").slice(0, 100),
      category: String(x.category || "Sonstiges").slice(0, 50),
      amount: Math.max(1, Math.min(999, Number(x.amount) || 1)),
      bestBefore: x.best_before ? String(x.best_before).slice(0, 10) : "",
    })).filter((x: any) => x.name);

    if (!items.length) return response({ ok: false, error: "Dein Lager enthält noch keine Lebensmittel." }, 400);

    const prompt = [
      "Du bist der Rezeptassistent von Shelf Control. Erstelle genau 3 einfache, alltagstaugliche Rezepte auf Deutsch.",
      "Nutze bevorzugt vorhandene Lebensmittel, deren Mindesthaltbarkeitsdatum bald erreicht wird. Das MHD ist kein Sicherheitsversprechen; prüfe Lebensmittel vor Verwendung immer selbst.",
      "Erfinde keine vorhandenen Zutaten. Fehlende Zutaten müssen klar in missingIngredients stehen. Verwende Mengen realistisch und vermeide Lebensmittelverschwendung.",
      "Jedes Rezept braucht name, description, minutes (Zahl), servings (Zahl), usedIngredients (Array), missingIngredients (Array) und steps (Array mit 3 bis 6 kurzen Schritten).",
      "Antworte ausschließlich als JSON mit dem Objekt {recipes:[...]}.",
      "Heute: " + new Date().toISOString().slice(0, 10),
      "Lagerbestand: " + JSON.stringify(items),
    ].join("\n");

    const generationConfig = {
      responseMimeType: "application/json",
      responseSchema: {
        type: "OBJECT",
        properties: {
          recipes: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                name: { type: "STRING" },
                description: { type: "STRING" },
                minutes: { type: "INTEGER" },
                servings: { type: "INTEGER" },
                usedIngredients: { type: "ARRAY", items: { type: "STRING" } },
                missingIngredients: { type: "ARRAY", items: { type: "STRING" } },
                steps: { type: "ARRAY", items: { type: "STRING" } },
              },
              required: ["name", "description", "minutes", "servings", "usedIngredients", "missingIngredients", "steps"],
            },
          },
        },
        required: ["recipes"],
      },
      temperature: 0.35,
      maxOutputTokens: 1800,
    };

    const requestGemini = (model: string) => fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": geminiApiKey },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig,
        }),
      },
    );

    // Bei vorübergehender Überlastung zuerst das sparsame Modell erneut versuchen,
    // danach auf das leistungsfähigere Flash-Modell ausweichen.
    let result = await requestGemini("gemini-3.5-flash-lite");
    if ([429, 500, 502, 503, 504].includes(result.status)) {
      const firstError = (await result.text()).slice(0, 500);
      console.warn("Gemini Lite temporarily unavailable; retrying:", result.status, firstError);
      await new Promise((resolve) => setTimeout(resolve, 900));
      result = await requestGemini("gemini-3.5-flash-lite");
    }

    if ([429, 500, 502, 503, 504].includes(result.status)) {
      const secondError = (await result.text()).slice(0, 500);
      console.warn("Gemini Lite retry failed; switching to Flash:", result.status, secondError);
      result = await requestGemini("gemini-3.8-flash");
    }

    if (!result.ok) {
      console.error("Gemini recipe error", result.status, (await result.text()).slice(0, 800));
      return response({ ok: false, error: "Die KI ist gerade stark ausgelastet. Bitte versuche es in wenigen Minuten erneut." }, 502);
    }

    const data = await result.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || "").join("") || "";
    const parsed = JSON.parse(rawText);
    const recipes = Array.isArray(parsed.recipes) ? parsed.recipes.slice(0, 3) : [];
    const clean = recipes.map((r: any) => ({
      name: String(r.name || "Rezept").slice(0, 100),
      description: String(r.description || "").slice(0, 250),
      minutes: Math.max(1, Math.min(240, Number(r.minutes) || 30)),
      servings: Math.max(1, Math.min(12, Number(r.servings) || 2)),
      usedIngredients: (Array.isArray(r.usedIngredients) ? r.usedIngredients : []).slice(0, 20).map((x: any) => String(x).slice(0, 100)),
      missingIngredients: (Array.isArray(r.missingIngredients) ? r.missingIngredients : []).slice(0, 20).map((x: any) => String(x).slice(0, 100)),
      steps: (Array.isArray(r.steps) ? r.steps : []).slice(0, 6).map((x: any) => String(x).slice(0, 300)),
    }));

    return response({ ok: true, recipes: clean });
  } catch (error) {
    console.error("recipe-suggestions:", error);
    return response({ ok: false, error: "Rezeptideen konnten nicht erstellt werden." }, 500);
  }
});
