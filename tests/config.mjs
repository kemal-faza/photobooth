import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("vercel.json memasang header keamanan dasar dan cache aset ber-hash", async () => {
  const config = JSON.parse(
    await readFile(new URL("../vercel.json", import.meta.url), "utf8"),
  );
  const all = config.headers.flatMap((entry) => entry.headers);
  const find = (key) => all.find((header) => header.key === key)?.value;
  assert.equal(find("X-Content-Type-Options"), "nosniff");
  assert.ok(find("Referrer-Policy"));
  assert.match(find("Strict-Transport-Security") ?? "", /max-age=\d+/);
  const assets = config.headers.find(
    (entry) => entry.source === "/assets/(.*)",
  );
  assert.match(
    assets?.headers.find((header) => header.key === "Cache-Control")?.value ??
      "",
    /immutable/,
  );
});
