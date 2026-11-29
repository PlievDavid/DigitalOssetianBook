(() => {
  const confirmation = document.getElementById("editor-review-confirmation");
  if (!confirmation) return;
  const value = confirmation.form.elements.confirmReviewed;
  const reset = () => {
    confirmation.checked = false;
    value.value = "false";
  };
  reset();
  window.addEventListener("pageshow", reset);
  confirmation.addEventListener("change", () => { value.value = String(confirmation.checked); });
  confirmation.form.addEventListener("submit", event => {
    if (confirmation.checked && value.value === "true") return;
    event.preventDefault();
    reset();
    confirmation.reportValidity();
  });
})();
