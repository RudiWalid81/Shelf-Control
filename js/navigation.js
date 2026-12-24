/* Shelf Control – robuste Hauptnavigation */
(() => {
    const views = ["lager", "shopping", "storage-map", "recipes", "impact"];

    function setView(view) {
        if (!views.includes(view)) return;
        const layout = document.querySelector(".layout");
        if (!layout) return;

        layout.dataset.view = view;
        const summary = document.querySelector(".masthead .summary");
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
            section.hidden = !visibility[view].some(selector => section.matches(selector));
        });

        document.querySelectorAll("#primaryNav .primary-nav-link").forEach(button => {
            const active = button.dataset.view === view;
            button.classList.toggle("active", active);
            if (active) button.setAttribute("aria-current", "page");
            else button.removeAttribute("aria-current");
        });
        window.dispatchEvent(new CustomEvent("shelf:view-change", { detail: { view } }));
    }

    function init() {
        const nav = document.getElementById("primaryNav");
        if (!nav || nav.dataset.ready === "true") return;
        nav.dataset.ready = "true";

        nav.querySelectorAll(".primary-nav-link").forEach(button => {
            button.addEventListener("click", event => {
                event.preventDefault();
                event.stopPropagation();
                setView(button.dataset.view);
            });
        });
        window.setShelfView = setView;
        setView("lager");
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init, { once: true });
    } else {
        init();
    }
})();
