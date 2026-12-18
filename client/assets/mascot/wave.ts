// Oil Motion's segment player adapted to a single event and a CSS alpha atlas.
// The first and final frames match. Coalesce rapid joins and rest between them.
export function greeting(element: HTMLElement): () => void {
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let animation: Animation | undefined;
  let pending = false;

  async function load() {
    const image = new Image();
    image.src = "/assets/mascot/wave.png";
    const [timeline] = await Promise.all([
      fetch("/assets/mascot/timeline.json").then(response => {
        if (!response.ok) throw new Error("Mascot timeline unavailable");
        return response.json();
      }),
      image.decode(),
    ]);
    const segment = timeline.segments[0];
    const frames = segment.endExclusive * timeline.fps;
    // Keep the static background intact until the single strip and its timing
    // agree. A stale or partial download can be retried on the next greeting.
    if (timeline.schemaVersion !== 1 || timeline.initialState !== segment.from
      || timeline.states.length !== 2 || timeline.segments.length !== 1
      || timeline.states[0].id !== segment.from || timeline.states[1].id !== segment.to
      || !Number.isFinite(timeline.fps) || timeline.fps <= 0 || segment.start !== 0
      || !Number.isInteger(frames) || frames < 2
      || segment.hold * timeline.fps !== frames - 1
      || image.naturalWidth * 5 !== frames * image.naturalHeight * 6) {
      throw new Error("Invalid mascot strip or timeline");
    }
    element.style.backgroundSize = frames * 100 + "% 100%";
    element.style.backgroundImage = 'url("/assets/mascot/wave.png")';
    return {
      duration: (segment.hold - segment.start) * 1000,
      easing: `steps(${frames - 1}, end)`,
    };
  }

  let ready: ReturnType<typeof load> | undefined;
  motion.addEventListener("change", () => animation?.cancel());
  return () => {
    if (pending || motion.matches || animation?.playState === "running") return;
    pending = true;
    ready ??= load();
    void ready.then(options => {
      if (!motion.matches) animation = element.animate(
        [{ backgroundPosition: "0% 0" }, { backgroundPosition: "100% 0" }], options,
      );
    }).catch(() => { ready = undefined; }).finally(() => { pending = false; });
  };
}
