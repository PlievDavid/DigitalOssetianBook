(() => {
    const ui = window.AdamText ?? String;
    const root = document.getElementById("progress-app");
    if (!root) return;

    const status = document.getElementById("progress-status");
    const retry = document.getElementById("progress-retry");
    const stats = root.querySelector(".profile-stats");

    async function load() {
        if (retry?.getAttribute("aria-disabled") === "true") return;
        retry?.setAttribute("aria-disabled", "true");
        stats?.setAttribute("aria-busy", "true");
        status.textContent = "";
        try {
            const data = await AdamApi("/progress");
            document.getElementById("progress-points").textContent = data.points;
            document.getElementById("progress-streak").textContent = data.streak;
            status.textContent = "";
            if (retry) {
                if (document.activeElement === retry) root.querySelector("h1").focus();
                retry.hidden = true;
            }
        } catch {
            status.textContent = ui('Не удалось загрузить результаты.');
            if (retry) retry.hidden = false;
        } finally {
            stats?.removeAttribute("aria-busy");
            retry?.removeAttribute("aria-disabled");
        }
    }

    retry?.addEventListener("click", load);
    load();
})();
