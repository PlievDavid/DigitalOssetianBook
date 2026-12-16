(() => {
    const root = document.querySelector(".achievements");
    const tools = root?.querySelector(".achievement-tools");
    if (!tools) return;

    const cards = [...root.querySelectorAll(".achievement-card")];
    const statuses = [...tools.querySelectorAll('input[name="award-status"]')];
    const category = tools.querySelector("select");
    const results = tools.querySelector("#achievement-results");
    const pages = root.querySelector(".achievement-pages");
    const previous = pages.querySelector('[data-step="-1"]');
    const next = pages.querySelector('[data-step="1"]');
    const empty = root.querySelector(".achievement-empty");
    const pageSize = 12;
    let page = 1;

    const dates = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", year: "numeric" });
    for (const time of root.querySelectorAll("time")) {
        const date = new Date(time.dateTime);
        if (!Number.isNaN(date.valueOf())) {
            time.textContent = dates.format(date);
            time.title = date.toLocaleString("ru-RU");
        }
    }

    function show(requestedPage, save = true) {
        const status = statuses.find(input => input.checked).value;
        const matches = cards.filter(card =>
            (!category.value || card.dataset.category === category.value) &&
            (status === "all" || card.dataset.state === status));
        const count = matches.length;
        const total = Math.ceil(count / pageSize);
        page = Math.max(1, Math.min(requestedPage, total));
        const start = (page - 1) * pageSize;
        const visible = new Set(matches.slice(start, start + pageSize));
        for (const card of cards) card.hidden = !visible.has(card);

        results.textContent = count ? (start + 1) + "–" + (start + visible.size) + " из " + count : "Найдено: 0";
        pages.hidden = total < 2;
        pages.querySelector("span").textContent = page + " из " + total;
        previous.disabled = page === 1;
        next.disabled = page >= total;
        for (const note of root.querySelectorAll(".achievement-note")) {
            note.hidden = !count || note.dataset.for !== category.value || status === "open";
        }
        empty.hidden = count !== 0;
        empty.querySelector("h2").textContent = status === "locked"
            ? "Здесь уже всё открыто" : "Пока нет открытых достижений";

        if (save) {
            const url = new URL(location.href);
            url.hash = "";
            for (const [key, value] of [["status", status === "all" ? "" : status],
                ["category", category.value], ["page", page > 1 ? page : ""]]) {
                if (value) url.searchParams.set(key, value);
                else url.searchParams.delete(key);
            }
            history.replaceState(history.state, "", url);
        }
    }

    // Ссылка из уведомления открывает нужную страницу независимо от фильтров.
    function restore() {
        const query = new URLSearchParams(location.search);
        const target = cards.find(card => "#" + card.id === location.hash);
        const state = target ? "all" : query.get("status");
        (statuses.find(input => input.value === state) ?? statuses[0]).checked = true;
        category.value = target ? "" : query.get("category") ?? "";
        if (category.selectedIndex < 0) category.selectedIndex = 0;
        show(target ? Math.floor(cards.indexOf(target) / pageSize) + 1 : parseInt(query.get("page"), 10) || 1, false);
        if (target) {
            target.focus({ preventScroll: true });
            target.scrollIntoView({ block: "center" });
        }
    }

    tools.addEventListener("change", () => show(1));
    empty.querySelector("button").addEventListener("click", () => {
        statuses[0].checked = true;
        category.selectedIndex = 0;
        show(1);
        statuses[0].focus();
    });
    for (const button of [previous, next]) {
        button.addEventListener("click", () => {
            show(page + Number(button.dataset.step));
            results.focus({ preventScroll: true });
            tools.scrollIntoView({ block: "start" });
        });
    }
    window.addEventListener("hashchange", restore);
    tools.hidden = false;
    restore();
})();
