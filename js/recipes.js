/* Shelf Control – KI-Rezeptgenerator */
(function(){
  function el(id){ return document.getElementById(id); }
  function build(){
    const layout=document.querySelector(".layout");
    if(!layout || el("recipeCard")) return;
    const card=document.createElement("section");
    card.className="card recipe-card";
    card.id="recipeCard";
    card.innerHTML='<div class="card-head"><h2>KI-Rezeptideen</h2><span class="recipe-kicker">Aus deinem Lager</span></div><p class="recipe-intro">Lass dir passende Gerichte aus deinen vorhandenen Lebensmitteln vorschlagen. Lebensmittel mit einem baldigen MHD werden bevorzugt.</p><button type="button" class="recipe-generate" id="recipeGenerate">Rezeptideen erstellen</button><div id="recipeStatus" class="recipe-status" aria-live="polite">Dein Lager wird beim Erstellen berücksichtigt.</div><div id="recipeResults" class="recipe-results"></div>';
    layout.appendChild(card);
    el("recipeGenerate").addEventListener("click",generate);
  }
  function text(tag, cls, value){
    const node=document.createElement(tag); if(cls) node.className=cls; node.textContent=value||""; return node;
  }
  function render(recipes){
    const root=el("recipeResults"); root.innerHTML="";
    (recipes||[]).forEach(recipe=>{
      const article=document.createElement("article"); article.className="recipe-result";
      article.append(text("h3","",recipe.name));
      article.append(text("p","recipe-description",recipe.description));
      article.append(text("p","recipe-meta","Dauer: "+(recipe.minutes||"—")+" Min. · "+(recipe.servings||2)+" Portionen"));
      const used=text("p","recipe-meta","Verwendet: "+(recipe.usedIngredients||[]).join(", ")); article.append(used);
      if(recipe.missingIngredients?.length){
        article.append(text("strong","recipe-subtitle","Fehlt noch:"));
        article.append(text("p","recipe-meta",recipe.missingIngredients.join(", ")));
        const add=document.createElement("button"); add.type="button"; add.className="recipe-add-missing"; add.textContent="Fehlende Zutaten auf Einkaufsliste";
        add.addEventListener("click",async()=>{
          if(typeof shelfUpsertShopping!=="function"){el("recipeStatus").textContent="Die Einkaufsliste ist gerade nicht verfügbar.";return;}
          for(const name of recipe.missingIngredients){
            await shelfUpsertShopping({product_key:shelfProductKey(name,"Sonstiges"),product_name:name,amount:1,checked:false,source:"manual"});
          }
          shelfRender(); el("recipeStatus").textContent="Fehlende Zutaten wurden zur Einkaufsliste hinzugefügt.";
        });
        article.append(add);
      }
      article.append(text("strong","recipe-subtitle","Zubereitung"));
      const steps=document.createElement("ol");
      (recipe.steps||[]).forEach(step=>steps.append(text("li","",step)));
      article.append(steps); root.append(article);
    });
  }
  async function generate(){
    const button=el("recipeGenerate"), status=el("recipeStatus");
    if(typeof cloudEnabled==="undefined" || !cloudEnabled || !db || !currentUser){status.textContent="Bitte melde dich mit deinem Shelf-Control-Konto an.";return;}
    if(typeof db==="undefined" || !db){status.textContent="Supabase ist gerade nicht verfügbar.";return;}
    if(!Array.isArray(window.items) && typeof items==="undefined"){status.textContent="Dein Lager konnte nicht gelesen werden.";return;}
    const inventory=(typeof items!=="undefined"?items:[]).map(x=>({name:x.name,category:x.category,amount:x.amount,bestBefore:x.date}));
    if(!inventory.length){status.textContent="Dein Lager ist noch leer. Füge zuerst Lebensmittel hinzu.";return;}
    button.disabled=true; button.textContent="Rezepte werden erstellt …"; status.textContent="Die KI prüft deinen Bestand und die MHDs.";
    try{
      const {data,error}=await db.functions.invoke("recipe-suggestions",{body:{items:inventory}});
      if(error) throw error;
      if(!data?.ok || !Array.isArray(data.recipes)) throw new Error(data?.error||"Keine Rezeptideen erhalten.");
      render(data.recipes); status.textContent=data.recipes.length+" Rezeptideen aus deinem Lager.";
    }catch(error){console.error("Rezeptgenerator:",error);status.textContent="Rezeptideen konnten gerade nicht erstellt werden. Bitte später erneut versuchen.";}
    finally{button.disabled=false;button.textContent="Neue Rezeptideen erstellen";}
  }
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",build); else build();
})();
