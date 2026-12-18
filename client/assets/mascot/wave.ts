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
      fetch("/assets/mascot/timeline.json").then(response => response.json()),
      image.decode(),
    ]);
    const segment = timeline.segments[0];
    const frames = Math.round(segment.endExclusive * timeline.fps);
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
