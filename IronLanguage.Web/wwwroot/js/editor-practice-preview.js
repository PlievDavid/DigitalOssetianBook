(() => {
  const host = document.querySelector('[data-practice-preview]');
  if (!host) return;
  const kind = host.dataset.kind;
  const retry = host.querySelector('[data-preview-retry]');
  const template = host.firstElementChild.cloneNode(true);
  let root = host.firstElementChild;
  let unmount;

  function mount() {
    let sessionId;
    const sessionPath = () => '/editor/preview/play/' + kind + '/sessions/' + sessionId;
    unmount = window.AdamExercisePlayers[kind](root, {
      preview: true,
      load: async () => {
        const board = await AdamApi(host.dataset.practicePreview, { method: 'POST' });
        sessionId = board.sessionId || board.attemptId;
        return board;
      },
      answer: input => AdamApi(sessionPath() + '/check', {
        method: 'POST',
        body: JSON.stringify(kind === 'choice' ? { optionIndices: input } : kind === 'listening' ? { optionIndex: input[0] } : input)
      }),
      resync: () => AdamApi(sessionPath())
    });
  }

  retry.addEventListener('click', () => {
    unmount?.();
    const next = template.cloneNode(true);
    root.replaceWith(next);
    root = next;
    mount();
  });
  mount();
})();
