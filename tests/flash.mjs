import test from "node:test";
import assert from "node:assert/strict";
import { flashControl } from "../src/flash.ts";

test("depan langsung flash layar, belakang memakai LED torch atau tidak tersedia, dan cleanup lengkap", async (t) => {
  globalThis.document = new EventTarget();
  t.after(() => delete globalThis.document);
  const calls = [];
  const notices = [];
  const button = {
    disabled: false,
    setAttribute(key, value) {
      this[key] = value;
    },
  };
  const classes = new Set();
  const stage = {
    classList: { add: (x) => classes.add(x), remove: (x) => classes.delete(x) },
  };
  const flash = flashControl(button, stage, (m) => notices.push(m));
  const track = {
    getCapabilities: () => ({ torch: true }),
    getSettings: () => ({}),
    applyConstraints: async ({ advanced }) => calls.push(advanced[0].torch),
  };

  // Front camera always uses screen flash directly, even if track reports torch.
  flash.connect(track, true);
  assert.equal(button["aria-label"], "Flash layar");
  assert.equal(button["aria-pressed"], "false");
  assert.equal(button["aria-disabled"], "false");
  await flash.on();
  assert(!classes.has("lit"));
  button.onclick();
  assert.equal(button["aria-pressed"], "true");
  flash.setBusy(true);
  assert.equal(button.disabled, true);
  assert.equal(button["aria-disabled"], "false");
  await flash.on();
  assert(classes.has("lit"));
  assert.deepEqual(calls, []);
  document.hidden = true;
  document.dispatchEvent(new Event("visibilitychange"));
  assert(!classes.has("lit"));
  document.hidden = false;
  await flash.on();
  assert(classes.has("lit"));
  flash.off();
  assert(!classes.has("lit"));
  flash.setBusy(false);

  // Back camera with torch uses LED and cleans up on hidden/off.
  flash.connect(track, false);
  assert.equal(button["aria-label"], "Flash LED");
  assert.equal(button["aria-pressed"], "false");
  assert.equal(button["aria-disabled"], "false");
  await flash.on();
  assert.deepEqual(calls, []);
  button.onclick();
  await flash.on();
  document.hidden = true;
  document.dispatchEvent(new Event("visibilitychange"));
  document.hidden = false;
  await flash.on();
  flash.off();
  assert.deepEqual(calls, [true, false, true, false]);

  // Back camera whose torch rejects at runtime becomes unavailable (no screen flash).
  flash.connect(
    {
      ...track,
      async applyConstraints() {
        throw Error();
      },
    },
    false,
  );
  button.onclick();
  await flash.on();
  assert(!classes.has("lit"));
  assert.equal(button["aria-label"], "Flash tidak tersedia");
  assert.equal(button["aria-disabled"], "true");
  assert.equal(button["aria-pressed"], "false");

  // Back camera without torch capability is unavailable and informs user on click.
  flash.connect({}, false);
  assert.equal(button["aria-label"], "Flash tidak tersedia");
  assert.equal(button["aria-disabled"], "true");
  button.onclick();
  assert.equal(button["aria-pressed"], "false");
  assert.equal(notices.at(-1), "Flash tidak bisa dipakai di kamera ini.");

  // Dispose clears active screen flash.
  flash.connect({}, true);
  button.onclick();
  await flash.on();
  assert(classes.has("lit"));
  flash.dispose();
  assert(!classes.has("lit"));
});
