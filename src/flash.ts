// Torch is a continuous track constraint, not a one-shot camera flash.
type Mode = "LED" | "layar" | "tidak tersedia";
function torch(track: MediaStreamTrack, on: boolean) {
  return track.applyConstraints({
    advanced: [{ torch: on } as MediaTrackConstraintSet],
  });
}
export function flashControl(
  button: HTMLButtonElement,
  stage: HTMLElement,
  notify: (message: string) => void,
) {
  let track: MediaStreamTrack | undefined;
  let mode: Mode = "tidak tersedia",
    enabled = false,
    active = false,
    busy = false;
  let generation = 0;
  function render() {
    const label = "Flash " + mode;
    button.setAttribute("aria-label", label);
    button.title = label;
    button.setAttribute("aria-pressed", String(enabled));
    button.setAttribute("aria-disabled", String(mode === "tidak tersedia"));
    button.disabled = busy;
  }
  button.onclick = () => {
    if (mode === "tidak tersedia") {
      notify("Flash tidak bisa dipakai di kamera ini.");
      return;
    }
    enabled = !enabled;
    render();
    notify("Flash " + mode + (enabled ? " nyala" : " mati"));
  };
  async function turnOff(source: MediaStreamTrack) {
    if (source.readyState === "ended") return;
    try {
      await torch(source, false);
      if (
        (source.getSettings() as MediaTrackSettings & { torch?: boolean }).torch
      )
        throw Error();
    } catch {
      // A failed off constraint must not leave the lamp running.
      if (source.readyState === "live") {
        source.stop();
        source.dispatchEvent(new Event("ended"));
      }
    }
  }
  function off() {
    generation++;
    stage.classList.remove("lit");
    if (active && track && mode === "LED") void turnOff(track);
    active = false;
  }
  function connect(next?: MediaStreamTrack, isFront = false) {
    off();
    track = next;
    enabled = false;
    if (!track) {
      mode = "tidak tersedia";
      render();
      return;
    }
    if (isFront) {
      mode = "layar";
      render();
      return;
    }
    let led = false;
    try {
      led = !!(
        track.getCapabilities?.() as MediaTrackCapabilities & {
          torch?: boolean;
        }
      )?.torch;
    } catch {
      /* Capability probing is optional. */
    }
    mode = led ? "LED" : "tidak tersedia";
    render();
  }
  async function on() {
    if (!enabled || !track || track.readyState === "ended" || document.hidden)
      return;
    const source = track,
      id = ++generation;
    active = true;
    if (mode === "LED") {
      try {
        await torch(source, true);
        if (id !== generation) {
          await turnOff(source);
          return;
        }
        if (
          (source.getSettings() as MediaTrackSettings & { torch?: boolean })
            .torch !== false
        )
          return;
      } catch {
        if (id !== generation) return;
      }
      active = false;
      mode = "tidak tersedia";
      enabled = false;
      render();
      notify("Flash tidak bisa dipakai di kamera ini.");
      return;
    }
    if (mode === "layar") stage.classList.add("lit");
  }
  function visibility() {
    if (document.hidden) off();
  }
  document.addEventListener("visibilitychange", visibility);
  connect();
  return {
    connect,
    on,
    off,
    setBusy(value: boolean) {
      busy = value;
      render();
    },
    dispose() {
      off();
      document.removeEventListener("visibilitychange", visibility);
    },
  };
}
