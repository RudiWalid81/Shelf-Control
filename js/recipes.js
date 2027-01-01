/* Shelf Control – KI-Rezeptgenerator */
(function () {
  const icon = {
    sparkle: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2 1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8L12 2Z"/><path d="m19 15 .9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z"/></svg>',
    clock: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    users: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="10" cy="7" r="4"/><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
    basket: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 10 2 10h14l2-10H3Z"/><path d="m8 10 4-7 4 7M8 14v3m4-3v3m4-3v3"/></svg>',
    chef: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 13a4 4 0 1 1 1-7.87 5 5 0 0 1 10 0A4 4 0 1 1 18 13v7H6v-7Z"/><path d="M9 16h6"/></svg>'
  };
  function el(id) { return document.getElementById(id); }
  const favoriteKey = "shelfRecipeFavorites";
  let favoriteRecipes = [];
  let visibleRecipes = [];
  let showingFavorites = false;
  function loadFavorites() {
    if (typeof demoMode !== "undefined" && demoMode) return [];
    try { const data = JSON.parse(localStorage.getItem(favoriteKey) || "[]"); return Array.isArray(data) ? data : []; }
    catch (_) { return []; }
  }
  function saveFavorites() {
    if (typeof demoMode !== "undefined" && demoMode) return;
    localStorage.setItem(favoriteKey, JSON.stringify(favoriteRecipes));
  }
  function recipeKey(recipe) { return String(recipe.name || "").trim().toLocaleLowerCase("de-DE"); }
  function node(tag, cls, value) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (value !== undefined) n.textContent = value;
    return n;
  }
  function build() {
    const layout = document.querySelector(".layout");
    if (!layout || el("recipeCard")) return;
    const card = document.createElement("section");
    card.className = "card recipe-card";
    card.id = "recipeCard";
    card.setAttribute("aria-labelledby", "recipeHeading");
    card.innerHTML = `
      <div class="recipe-hero">
        <div class="recipe-hero-copy">
          <span class="recipe-eyebrow">${icon.sparkle} SMART KOCHEN MIT SHELF CONTROL</span>
          <h2 id="recipeHeading">Aus deinem Vorrat wird<br><em etwas Leckeres.</em></h2>
          <p>Deine KI entdeckt passende Gerichte aus deinem Lager – und verwendet bevorzugt Lebensmittel, die bald aufgebraucht werden sollten.</p>
        </div>
        <div class="recipe-hero-art" aria-hidden="true">
          <span class="recipe-art-ring"></span>
          <span class="recipe-art-spark recipe-art-spark-one">✦</span>
          <span class="recipe-art-spark recipe-art-spark-two">✧</span>
          <span class="recipe-art-bowl">${icon.chef}</span>
        </div>
        <button type="button" class="recipe-generate" id="recipeGenerate">${icon.sparkle}<span>Rezeptideen entdecken</span></button>
      </div>
      <div class="recipe-status-wrap" id="recipeStatusWrap" aria-live="polite">
        <span class="recipe-status-mark">${icon.sparkle}</span>
        <span id="recipeStatus">Dein Lager wird beim Erstellen berücksichtigt.</span>
      </div>
      <div id="recipeResults" class="recipe-results">
        <div class="recipe-empty">
          <span class="recipe-empty-icon">${icon.basket}</span>
          <strong>Deine nächste Mahlzeit wartet schon.</strong>
          <p>Lass dir drei Rezeptideen passend zu deinen Vorräten zusammenstellen.</p>
        </div>
      </div>`;
    const toolbar = document.createElement("div");
    toolbar.className = "recipe-filter-bar";
    toolbar.innerHTML = '<button type="button" class="recipe-filter is-active" data-recipe-filter="all">Alle Rezepte</button><button type="button" class="recipe-filter" data-recipe-filter="favorites">♥ Favoriten</button>';
    card.insertBefore(toolbar, card.querySelector("#recipeResults"));
    toolbar.querySelectorAll("[data-recipe-filter]").forEach(button => button.addEventListener("click", () => {
      showingFavorites = button.dataset.recipeFilter === "favorites";
      toolbar.querySelectorAll("button").forEach(item => item.classList.toggle("is-active", item === button));
      render(showingFavorites ? favoriteRecipes : visibleRecipes);
      setStatus(showingFavorites ? favoriteRecipes.length + " gespeicherte Lieblingsrezepte." : "Deine Rezeptideen.", "success");
    }));
    favoriteRecipes = loadFavorites();
    layout.appendChild(card);
    el("recipeGenerate").addEventListener("click", generate);
  }
  function render(recipes) {
    const root = el("recipeResults");
    if (!showingFavorites) visibleRecipes = recipes.slice();
    root.innerHTML = "";
    if (!recipes.length) {
      const empty = node("div", "recipe-empty");
      empty.append(node("strong", "", "Noch keine passenden Rezepte gefunden."));
      empty.append(node("p", "", "Versuche es gleich noch einmal, wenn weitere Lebensmittel in deinem Lager sind."));
      root.append(empty);
      return;
    }
    recipes.forEach((recipe, index) => {
      const article = node("article", "recipe-result");
      const top = node("div", "recipe-result-top");
      top.append(node("span", "recipe-number", "0" + (index + 1)));
      const meta = node("div", "recipe-quick-meta");
      meta.innerHTML = icon.clock + "<span>" + (Number(recipe.minutes) || 30) + " Min.</span><i></i>" + icon.users + "<span>" + (Number(recipe.servings) || 2) + " Portionen</span>";
      top.append(meta);
      article.append(top);
      const favorite = node("button", "recipe-favorite", favoriteRecipes.some(saved => recipeKey(saved) === recipeKey(recipe)) ? "♥ Gespeichert" : "♡ Merken");
      favorite.type = "button";
      favorite.setAttribute("aria-pressed", String(favoriteRecipes.some(saved => recipeKey(saved) === recipeKey(recipe))));
      favorite.addEventListener("click", () => {
        const key = recipeKey(recipe);
        const exists = favoriteRecipes.some(saved => recipeKey(saved) === key);
        favoriteRecipes = exists ? favoriteRecipes.filter(saved => recipeKey(saved) !== key) : [...favoriteRecipes, JSON.parse(JSON.stringify(recipe))];
        saveFavorites();
        favorite.textContent = exists ? "♡ Merken" : "♥ Gespeichert";
        favorite.setAttribute("aria-pressed", String(!exists));
        if (showingFavorites && exists) render(favoriteRecipes);
        setStatus(exists ? "Rezept aus deinen Favoriten entfernt." : "Rezept in deinen Favoriten gespeichert.", "success");
      });
      article.append(favorite);
      article.append(node("h3", "recipe-title", recipe.name));
      article.append(node("p", "recipe-description", recipe.description));
      const ingredients = node("section", "recipe-section");
      ingredients.append(node("h4", "", "DAS KOMMT REIN"));
      const chips = node("div", "recipe-ingredient-chips");
      (recipe.usedIngredients || []).forEach(name => chips.append(node("span", "recipe-chip", name)));
      if (!chips.childElementCount) chips.append(node("span", "recipe-chip", "Zutaten aus deinem Lager"));
      ingredients.append(chips);
      article.append(ingredients);
      if (recipe.missingIngredients && recipe.missingIngredients.length) {
        const missing = node("section", "recipe-missing");
        const missingHead = node("div", "recipe-missing-head");
        missingHead.append(node("strong", "", "Noch besorgen"));
        missingHead.append(node("span", "", recipe.missingIngredients.length + " " + (recipe.missingIngredients.length === 1 ? "Zutat" : "Zutaten")));
        missing.append(missingHead);
        missing.append(node("p", "", recipe.missingIngredients.join(" · ")));
        const add = node("button", "recipe-add-missing", "Auf Einkaufsliste setzen");
        add.type = "button";
        add.addEventListener("click", () => addMissing(recipe, add));
        missing.append(add);
        article.append(missing);
      } else {
        const ready = node("div", "recipe-all-here");
        ready.textContent = "✓ Alles dafür ist bereits in deinem Lager";
        article.append(ready);
      }
      const details = document.createElement("details");
      details.className = "recipe-steps";
      const summary = document.createElement("summary");
      summary.append(node("span", "", "Zubereitung"));
      summary.append(node("span", "recipe-steps-toggle", "Ansehen"));
      details.append(summary);
      const list = document.createElement("ol");
      (recipe.steps || []).forEach(step => list.append(node("li", "", step)));
      details.append(list);
      article.append(details);
      root.append(article);
    });
  }
  async function addMissing(recipe, button) {
    if (typeof shelfUpsertShopping !== "function" || typeof shelfProductKey !== "function") {
      setStatus("Die Einkaufsliste ist gerade nicht verfügbar.", "error");
      return;
    }
    button.disabled = true;
    button.textContent = "Wird hinzugefügt …";
    let allSaved = true;
    const uniqueNames = [...new Set(recipe.missingIngredients.map(name => String(name).trim()).filter(Boolean))];
    for (const name of uniqueNames) {
      const saved = await shelfUpsertShopping({
        product_key: shelfProductKey(name, "Sonstiges"),
        product_name: name.slice(0, 200),
        amount: 1,
        checked: false,
        source: "manual"
      });
      if (!saved) allSaved = false;
    }
    if (typeof shelfRender === "function") shelfRender();
    if (allSaved) {
      button.textContent = "✓ Auf der Einkaufsliste";
      button.classList.add("is-added");
      setStatus("Alle fehlenden Zutaten wurden deiner Einkaufsliste hinzugefügt.", "success");
    } else {
      button.disabled = false;
      button.textContent = "Erneut versuchen";
      setStatus("Einige Zutaten konnten nicht gespeichert werden. Bitte prüfe deine Einkaufsliste.", "error");
    }
  }
  function setStatus(message, state) {
    const wrap = el("recipeStatusWrap");
    el("recipeStatus").textContent = message;
    wrap.classList.toggle("is-error", state === "error");
    wrap.classList.toggle("is-success", state === "success");
  }
  async function generate() {
    const button = el("recipeGenerate");
    if (typeof demoMode !== "undefined" && demoMode) {
      const demoRecipes = [
        {name:"Cremige Tomaten-Penne",description:"Ein schnelles Nudelgericht mit Tomaten und einer milden Sauce.",minutes:20,servings:2,usedIngredients:["Penne","Tomaten"],missingIngredients:["Sahne","Zwiebel"],steps:["Penne in Salzwasser garen.","Tomaten klein schneiden und in einer Pfanne erwärmen.","Mit Sahne und Gewürzen verrühren.","Nudeln unterheben und servieren."]},
        {name:"Warmer Spinat-Käse-Auflauf",description:"Ein unkompliziertes Ofengericht mit Vorräten aus deinem Lager.",minutes:35,servings:2,usedIngredients:["Blattspinat","Gouda"],missingIngredients:["Kartoffeln"],steps:["Spinat auftauen und abtropfen lassen.","Kartoffeln vorkochen und in Scheiben schneiden.","Alles in eine Auflaufform geben und mit Gouda bestreuen.","Bei 190 °C backen, bis der Käse geschmolzen ist."]},
        {name:"Joghurt-Tomaten-Bowl",description:"Eine frische Idee für eine schnelle Mahlzeit.",minutes:10,servings:1,usedIngredients:["Naturjoghurt","Tomaten"],missingIngredients:["Gurke","Kräuter"],steps:["Tomaten würfeln.","Joghurt mit Kräutern verrühren.","Tomaten daraufgeben und direkt servieren."]}
      ];
      showingFavorites = false;
      render(demoRecipes);
      setStatus("Beispiel-Rezepte für die Demo. Im echten Konto erstellt Gemini individuelle Vorschläge.", "success");
      return;
    }
    if (typeof cloudEnabled === "undefined" || !cloudEnabled || !db || !currentUser) {
      setStatus("Bitte melde dich mit deinem Shelf-Control-Konto an.", "error");
      return;
    }
    if (typeof items === "undefined" || !Array.isArray(items)) {
      setStatus("Dein Lager konnte nicht gelesen werden.", "error");
      return;
    }
    if (!items.length) {
      setStatus("Dein Lager ist noch leer. Füge zuerst Lebensmittel hinzu.", "error");
      return;
    }
    button.disabled = true;
    button.classList.add("is-loading");
    button.innerHTML = '<span class="recipe-spinner"></span><span>Deine Rezepte entstehen …</span>';
    setStatus("Die KI stellt passende Gerichte zusammen und prüft deine MHDs.", "");
    try {
      const { data, error } = await db.functions.invoke("recipe-suggestions", { body: {} });
      if (error) throw error;
      if (!data?.ok || !Array.isArray(data.recipes)) throw new Error(data?.error || "Keine Rezeptideen erhalten.");
      showingFavorites = false;
      const allButton = document.querySelector('[data-recipe-filter="all"]');
      if (allButton) { document.querySelectorAll(".recipe-filter").forEach(item => item.classList.toggle("is-active", item === allButton)); }
      render(data.recipes);
      setStatus(data.recipes.length + " Rezeptideen passend zu deinem Lager.", "success");
    } catch (error) {
      console.error("Rezeptgenerator:", error);
      setStatus(error?.message || "Rezeptideen konnten gerade nicht erstellt werden. Bitte später erneut versuchen.", "error");
    } finally {
      button.disabled = false;
      button.classList.remove("is-loading");
      button.innerHTML = icon.sparkle + "<span>Neue Rezeptideen erstellen</span>";
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build);
  else build();
})();
