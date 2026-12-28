import test from "node:test";
import assert from "node:assert/strict";
import {
  shuffle,
  sessionOrder,
  clamp,
  scale,
  maskPath,
  stripSlots,
} from "../src/geometry.ts";
test("dua strip lengkap, tidak sejajar dan berubah", () => {
  assert.throws(() => shuffle(1));
  for (let n = 2; n <= 20; n++) {
    let last = [];
    for (let k = 0; k < 50; k++) {
      const next = shuffle(n, last);
      assert.notDeepEqual(next, last);
      assert.equal(next.length, n * 2);
      for (let i = 0; i < n; i++) {
        assert.ok(next.slice(0, n).includes(i) && next.slice(n).includes(i));
        assert.notEqual(next[i], next[i + n]);
      }
      last = next;
    }
  }
});
test("urutan per sesi tetap saat berganti frame, termasuk FSTVLST", () => {
  const left = [0, 1, 2];
  for (let i = 0; i < 50; i++) {
    const order = sessionOrder(3);
    const standard = order({}).slice();
    const fstvlst = order({ sequentialLeft: true }).slice();
    assert.deepEqual(fstvlst.slice(0, 3), left);
    assert.deepEqual(fstvlst.slice(3).sort(), left);
    assert.notDeepEqual(fstvlst.slice(3), left);
    // Sama seperti strip standar: pose tidak sejajar dengan baris kirinya.
    assert.ok(fstvlst.slice(3).every((id, j) => id !== j));
    assert.deepEqual(order({}), standard);
    assert.ok(standard.slice(0, 3).every((id, j) => id !== standard[j + 3]));
    assert.deepEqual(order({ sequentialLeft: true }), fstvlst);
  }
});
test("pusat aman di setiap rasio setelah acak", () => {
  const slots = [
    { w: 100, h: 500 },
    { w: 520, h: 400 },
    { w: 530, h: 250 },
  ];
  for (const ratio of [0.3, 1, 1.777, 4])
    for (const z of [0.5, 1, 2, 6, 10])
      for (const x of [-1, 0.47, 2]) {
        const view = clamp({ x, y: 1 - x, z }, ratio, slots);
        assert.ok(view.z >= 1 && view.z <= 6);
        for (const s of slots) {
          const h = scale(ratio, s, view.z);
          assert.ok(Math.min(view.x, 1 - view.x) * h * ratio >= s.w / 2 - 1e-8);
          assert.ok(Math.min(view.y, 1 - view.y) * h >= s.h / 2 - 1e-8);
        }
        assert.deepEqual(clamp({ ...view }, ratio, slots.toReversed()), view);
      }
});

test("mask melewati baris kosong dan menjaga celah antarbidang", () => {
  const rows = ["00000", "11001", "11001", "00000", "01110"];
  const path = maskPath(
    { x: 6, y: 2, w: 5, h: 5 },
    (x, y) => rows[y - 2][x - 6] === "1",
  );
  assert.equal(path, "M0 1H2V3H0ZM4 1H5V3H4ZM1 4H4V5H1Z");
});

test("stripSlots mendukung strip simetris dan staggered asimetris", () => {
  const left = [
    { x: 44, y: 452, w: 512, h: 400 },
    { x: 44, y: 888, w: 512, h: 400 },
  ];
  const sym = stripSlots({ width: 1200, slots: left });
  assert.deepEqual(sym, [
    left[0],
    left[1],
    { x: 644, y: 452, w: 512, h: 400 },
    { x: 644, y: 888, w: 512, h: 400 },
  ]);

  const right = [
    { x: 644, y: 76, w: 512, h: 400 },
    { x: 644, y: 512, w: 512, h: 400 },
  ];
  assert.deepEqual(
    stripSlots({ width: 1200, slots: left, rightSlots: right }),
    [...left, ...right],
  );
  assert.throws(() =>
    stripSlots({ width: 1200, slots: left, rightSlots: [right[0]] }),
  );
});
