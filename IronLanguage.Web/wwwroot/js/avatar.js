// Shared exercise presentation: changing expression never changes saved appearance.
window.AdamAvatar = {
  setEmotion(container, emotion) {
    if (!container || !["Neutral", "Happy", "Thinking", "Surprised", "Sad", "Supportive"].includes(emotion)) return;
    container.querySelectorAll("img[data-avatar-url]").forEach(img => {
      const url = new URL(img.dataset.avatarUrl, window.location.origin);
      url.searchParams.set("emotion", emotion);
      if (url.searchParams.get("portrait") !== "true" && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
        url.searchParams.set("animate", "true");
        // Request a new animation timeline only when replaying the same gesture.
        if (img.dataset.avatarEmotion === emotion && img.src.includes("animate=true")) {
          const replay = Number(img.dataset.avatarReplay || 0) + 1;
          img.dataset.avatarReplay = String(replay);
          url.searchParams.set("replay", String(replay));
        }
      }
      img.src = url.pathname + url.search;
      img.dataset.avatarEmotion = emotion;
    });
  }
};
