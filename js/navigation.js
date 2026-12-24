/* Shelf Control – Hauptnavigation */
(function () {
    const views = ["lager", "shopping", "recipes", "impact", "storage-map"];

    function setView(view) {
        if (!views.includes(view)) return;
        const layout = document.querySelector(".layout");
        const summary = document.querySelector(".masthead .summary");
        const buttons = document.querySelectorAll(".primary-nav-link");
        if (!layout) return;

        layout.dataset.view = view;
        if (summary) summary.hidden = view !== "lager";
        const wasteDashboard = document.getElementById("wasteDashboard");
        const storageMap = document.getElementById("storageMap");
        if (wasteDashboard) wasteDashboard.hidden = view !== "impact";
        if (storageMap) storageMap.hidden = view !== "storage-map";

        const visibility = {
            lager: [".form-card", ".inventory", ".notification-card"],
            shopping: [".shopping-card"],
            recipes: [".recipe-card"],
            impact: [],
            "storage-map": []
        };
        layout.querySelectorAll(":scope > section").forEach(section => {
            const show = (visibility[view] || []).some(selector => section.matches(selector));
            section.hidden = !show;
        });

        buttons.forEach(button => {
            const active = button.dataset.view === view;
            button.classList.toggle("active", active);
            if (active) button.setAttribute("aria-current", "page");
            else button.removeAttribute("aria-current");
        });
    }

    function init() {
        const nav = document.getElementById("primaryNav");
        if (!nav || nav.dataset.ready === "true") return;
        nav.dataset.ready = "true";
        nav.addEventListener("click", event => {
            const button = event.target.closest(".primary-nav-link");
            if (!button) return;
            setView(button.dataset.view);
        });
        window.setShelfView = setView;
        setView("lager");
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
})();
