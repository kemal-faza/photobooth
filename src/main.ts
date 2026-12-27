import "./style.css";
import { shuffle, type Album } from "./geometry";
import { frame } from "./frame";
import {
  photo,
  release,
  attach,
  wait,
  formats,
  blob,
  record,
  canvas,
  originals,
  extension,
  rewind,
  archive,
  download,
  type Pose,
} from "./media";

const albums = Object.values(
  import.meta.glob<Album>("./albums/*/index.ts", {
    eager: true,
    import: "default",
  }),
);
const root = document.querySelector("main")!;
const notice = document.querySelector<HTMLElement>("#notice")!;
const paths = {
  camera: "M3 7h4l2-3h6l2 3h4v13H3Z M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0",
  flip: "M3 11a9 9 0 0 1 16-5l2 3m0-6v6h-6M21 13A9 9 0 0 1 5 18l-2-3m0 6v-6h6",
  plus: "M4 12h16M12 4v16",
  arrow: "M3 12h18m-7-7 7 7-7 7",
  shuffle:
    "M3 6h3c6 0 6 12 12 12h3m-3-3 3 3-3 3M3 18h3q2 0 4-3m4-6q2-3 4-3h3m-3-3 3 3-3 3",
  save: "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
  gallery: "M3 4h18v16H3ZM3 16l5-5 5 5 3-3 5 5M15 8h1",
};
function icon(key: keyof typeof paths) {
  return (
    '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' +
    paths[key] +
    '"/></svg>'
  );
}
function button(label: string, action: () => void, style = "", title?: string) {
  const b = document.createElement("button");
  b.innerHTML = label;
  b.className = style;
  b.onclick = action;
  if (title) {
    b.title = title;
    b.setAttribute("aria-label", title);
  }
  return b;
}
function el(tag: string, cls = "", text = "") {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = text;
  return node;
}
let timeout = 0;
function tell(text: string) {
  notice.textContent = text;
  clearTimeout(timeout);
  timeout = window.setTimeout(() => (notice.textContent = ""), 3400);
}
let album = albums[0],
  layout: Awaited<ReturnType<typeof frame>>;
let poses: (Pose | undefined)[] = [],
  order: number[] = [];
let cleanup = () => {};
function page(name: string) {
  cleanup();
  cleanup = () => {};
  root.className = name;
  root.replaceChildren();
  window.scrollTo(0, 0);
}
function home() {
  page("home");
  const title = el("h1", "", "Photobooth");
  title.prepend(
    Object.assign(el("span", "mark"), { innerHTML: icon("camera") }),
  );
  const art = new Image();
  art.alt = "Pratinjau dua strip";
  const label = el("h2"),
    copy = el("p");
  function choose(a: Album) {
    album = a;
    document.documentElement.style.setProperty("--accent", a.accent);
    art.src = a.preview;
    label.textContent = a.name;
    copy.textContent =
      "Isi " + a.slots.length + " pose dari kamera atau galeri";
  }
  choose(album);
  root.append(title);
  if (albums.length > 1) {
    const select = document.createElement("select");
    select.setAttribute("aria-label", "Album");
    albums.forEach((a) =>
      select.add(new Option(a.name, a.name, a === album, a === album)),
    );
    select.onchange = () => choose(albums[select.selectedIndex]);
    root.append(select);
  }
  const start = button(
    "Mulai " + icon("arrow"),
    async () => {
      start.disabled = true;
      try {
        layout = await frame(album);
        reset();
      } catch {
        tell("Bingkai gagal dimuat. Coba lagi.");
        start.disabled = false;
      }
    },
    "primary",
  );
  root.append(art, label, copy, start);
}
function clear() {
  poses.forEach(release);
  poses = Array(album.slots.length).fill(undefined);
  order = shuffle(poses.length);
}
function reset() {
  clear();
  prepare();
}
function prepare(replace?: number) {
  page("prepare");
  let closed = false,
    busy = false,
    front = true,
    request = 0,
    stream: MediaStream | undefined;
  let retry = replace,
    nextTimer = 0;
  const rejected = new Set<string>();
  const candidates = () => formats().filter((type) => !rejected.has(type));
  const cam = document.createElement("video");
  cam.muted = true;
  cam.playsInline = true;
  cam.autoplay = true;
  const stage = el("div", "stage"),
    message = el("div", "message", "Membuka kamera…"),
    counter = el("div", "counter"),
    badge = el("span", "badge");
  counter.setAttribute("aria-live", "polite");
  const controls = el("section"),
    thumbs = el("div", "thumbs"),
    heading = el("h1"),
    help = el("p"),
    actions = el("div", "actions");
  const flip = button(
    icon("flip"),
    () => {
      cancelNext();
      front = !front;
      openCamera();
    },
    "flip",
    "Ganti kamera depan atau belakang",
  );
  const shutter = button("", () => run(), "primary");
  const back = button(
    replace === undefined ? "Kembali" : "Batal",
    () => {
      cancelNext();
      if (retry !== undefined && replace === undefined) {
        retry = undefined;
        refresh();
        return;
      }
      refresh();
      if (replace !== undefined) result();
      else if (
        !poses.some(Boolean) ||
        confirm("Hapus semua pose dan kembali?")
      ) {
        clear();
        home();
      }
    },
    "link",
  );
  stage.append(cam, message, counter, badge, flip);
  controls.append(heading, thumbs, help, actions, back);
  root.append(stage, controls);
  function cancelNext() {
    window.clearTimeout(nextTimer);
    nextTimer = 0;
  }
  function stop() {
    stream?.getTracks().forEach((t) => t.stop());
    stream = undefined;
    cam.srcObject = null;
  }
  cleanup = () => {
    closed = true;
    cancelNext();
    stop();
  };
  function refresh() {
    back.textContent = retry === undefined ? "Kembali" : "Batal";
    heading.textContent =
      retry === undefined ? "Siapkan pose" : "Ulang pose " + (retry + 1);
    thumbs.replaceChildren(
      ...poses.map((p, i) => {
        const b = button(
          p ? "" : icon("plus"),
          () => pick(i),
          i === retry ? "selected" : "",
          "Pilih foto galeri untuk pose " + (i + 1),
        );
        if (p) {
          const img = new Image();
          img.src = p.image.src;
          img.alt = "";
          b.append(img);
        }
        b.append(el("span", "", String(i + 1)));
        b.disabled = busy || (replace !== undefined && i !== replace);
        return b;
      }),
    );
    help.textContent = busy
      ? "Tetap di area terang"
      : "Ketuk kotak untuk memilih dari galeri";
    shutter.innerHTML = stream
      ? icon("camera") + " Siap"
      : icon("flip") + " Coba kamera";
    shutter.onclick = () => (stream ? run() : openCamera());
    actions.replaceChildren(shutter);
    shutter.disabled = busy;
    flip.disabled = busy || !stream;
    back.disabled = busy;
  }
  async function openCamera() {
    const id = ++request;
    stop();
    stage.querySelector("canvas")?.remove();
    refresh();
    message.textContent = "Membuka kamera…";
    badge.textContent = "";
    try {
      const next = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: front ? "user" : "environment" },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      if (closed || id !== request) {
        next.getTracks().forEach((t) => t.stop());
        return;
      }
      stream = next;
      cam.srcObject = next;
      await cam.play();
      if (closed || id !== request) return;
      function guide() {
        if (!cam.videoWidth) return;
        stage.querySelector("canvas")?.remove();
        const ratio = cam.videoWidth / cam.videoHeight;
        stage.style.setProperty("--ratio", String(ratio));
        stage.append(layout.guide(ratio));
      }
      cam.onresize = guide;
      guide();
      message.textContent = "";
      badge.textContent = candidates().length ? "● Live" : "Foto saja";
      next.getVideoTracks()[0].onended = () => {
        if (stream === next) {
          cancelNext();
          stop();
          stage.querySelector("canvas")?.remove();
          message.textContent = "Kamera terputus";
          badge.textContent = "";
          if (!busy) refresh();
        }
      };
      refresh();
    } catch {
      if (closed || id !== request) return;
      stop();
      message.textContent = "Kamera tidak tersedia. Pilih dari galeri.";
      refresh();
    }
  }
  function set(i: number, p: Pose) {
    release(poses[i]);
    poses[i] = p;
  }
  function pick(i: number) {
    cancelNext();
    refresh();
    controls.querySelector("input")?.remove();
    const input = document.createElement("input");
    input.hidden = true;
    controls.append(input);
    input.oncancel = () => input.remove();
    input.type = "file";
    input.accept = "image/*";
    input.multiple = replace === undefined;
    input.onchange = async () => {
      input.remove();
      if (closed || busy) return;
      busy = true;
      refresh();
      const indices = [
        i,
        ...poses.flatMap((p, j) => (!p && j !== i ? [j] : [])),
      ];
      for (const [k, file] of Array.from(input.files ?? [])
        .slice(0, indices.length)
        .entries()) {
        try {
          const p = await photo(file);
          if (closed) {
            release(p);
            return;
          }
          set(indices[k], p);
          if (indices[k] === retry) retry = undefined;
        } catch {
          tell("Foto gagal dibuka. Coba gambar lain.");
          break;
        }
      }
      busy = false;
      if (poses.every(Boolean) && !closed) result();
      else refresh();
    };
    input.click();
  }
  async function capture() {
    let recorder: ReturnType<typeof record>;
    try {
      for (let n = 5; n >= 1; n--) {
        counter.textContent = String(n);
        if (n === 2) {
          await wait(500);
          if (stream) recorder = record(stream, candidates());
          await wait(500);
        } else await wait(1000);
        if (!stream || closed || cam.readyState < 2) throw Error();
      }
      const c = canvas(cam.videoWidth, cam.videoHeight);
      c.getContext("2d")!.drawImage(cam, 0, 0);
      counter.textContent = "";
      stage.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 250 });
      const image = blob(c, "image/jpeg")
        .then(photo)
        .catch(() => undefined);
      badge.textContent = recorder ? "● Tahan pose" : "Foto saja";
      if (recorder) await wait(1500);
      const attempt = recorder;
      const clip = attempt?.finish();
      recorder = undefined;
      const p = await image;
      if (!p) throw Error();
      const data = await clip;
      if (data) await attach(p, data);
      if (!p.video && attempt) rejected.add(attempt.mimeType);
      if (!p.video) tell("Pose tersimpan sebagai foto saja");
      badge.textContent = candidates().length ? "● Live" : "Foto saja";
      return p;
    } finally {
      void recorder?.finish();
      counter.textContent = "";
    }
  }
  async function run() {
    if (busy || !stream) return;
    busy = true;
    refresh();
    try {
      const i = retry ?? poses.indexOf(undefined);
      heading.textContent = "Pose " + (i + 1) + " / " + poses.length;
      const p = await capture();
      if (closed) {
        release(p);
        return;
      }
      set(i, p);
      retry = undefined;
      if (poses.every(Boolean)) {
        result();
        return;
      }
      busy = false;
      refresh();
      if (!stream) return;
      heading.textContent = "Pose " + (i + 1) + " tersimpan";
      help.textContent = "Pose berikutnya dalam 3 detik";
      actions.replaceChildren(
        button("Ulang pose " + (i + 1), () => {
          cancelNext();
          retry = i;
          refresh();
          help.textContent = "Foto lama tetap tersimpan";
        }),
      );
      nextTimer = window.setTimeout(() => {
        if (!closed) void run();
      }, 3000);
    } catch {
      if (!closed) {
        busy = false;
        refresh();
        tell("Jepretan gagal. Coba lagi atau pilih dari galeri.");
      }
    }
  }
  openCamera();
}
function result() {
  page("result");
  const all = poses as Pose[];
  const videos = all.flatMap((p) => (p.video ? [p.video] : []));
  let live = !!videos.length,
    animation = 0,
    epoch = 0;
  const host = el("div", "sheet"),
    screen = canvas(album.width, album.height);
  host.append(screen);
  const panel = el("section"),
    tools = el("div", "actions");
  const toggle = button("", () => {
    live = !live;
    play();
  });
  const random = button(icon("shuffle") + " Acak", () => {
    order = shuffle(all.length, order);
    edit();
  });
  if (videos.length) tools.append(toggle);
  tools.append(random);
  const save = button(
    "",
    () =>
      job(save, async () => {
        const file = live ? await movie() : await still();
        return { file, name: "strip." + extension(file) };
      }),
    "primary",
  );
  const retry = el("div", "thumbs");
  all.forEach((p, i) => {
    const b = button("", () => prepare(i), "", "Ulang pose " + (i + 1));
    const img = new Image();
    img.src = p.image.src;
    img.alt = "";
    b.append(img, el("span", "", "Ulang " + (i + 1)));
    retry.append(b);
  });
  const details = document.createElement("details");
  details.append(el("summary", "", "Unduh file asli"));
  const files = originals(all);
  for (const [name, file] of Object.entries(files))
    details.append(
      button(icon("save") + name, () => download(file, name), "link"),
    );
  const zip = button("Unduh semua (.zip)", () =>
    job(zip, async () => {
      const contents = { ...files, "strip.png": await still() };
      if (videos.length) {
        try {
          const video = await movie();
          Object.assign(contents, {
            ["strip." + extension(video)]: video,
          });
        } catch {
          tell("Video strip gagal. ZIP berisi foto dan file asli.");
        }
      }
      return { file: await archive(contents), name: "photobooth.zip" };
    }),
  );
  const again = button(
    "Sesi baru",
    () => {
      if (confirm("Hapus semua foto dan klip sesi ini?")) reset();
    },
    "link",
  );
  panel.append(
    el("h1", "", "Hasilmu"),
    tools,
    el("p", "", "Geser foto, cubit atau gulir untuk zoom"),
    save,
    retry,
    ...(all.some((p) => p.photo instanceof File)
      ? [
          el(
            "p",
            "metadata",
            "Foto asli dari galeri, termasuk di ZIP, bisa memuat lokasi.",
          ),
        ]
      : []),
    zip,
    details,
    again,
  );
  root.append(host, panel);
  function redraw() {
    layout.draw(screen, all, order, live);
  }
  function edit() {
    layout.controls(host, all, order, redraw);
    redraw();
  }
  function pause() {
    epoch++;
    cancelAnimationFrame(animation);
    videos.forEach((v) => v.pause());
  }
  cleanup = pause;
  function ended() {
    return videos.some((v) => v.ended);
  }
  function synchronize() {
    const earliest = Math.min(...videos.map((v) => v.currentTime));
    for (const v of videos)
      if (!v.seeking && v.currentTime - earliest > 0.1)
        v.currentTime = earliest;
  }
  function play() {
    pause();
    toggle.textContent = live ? "Lihat foto" : "Lihat live";
    save.innerHTML = icon("save") + (live ? " Simpan live" : " Simpan foto");
    redraw();
    if (!live) return;
    const id = epoch;
    let due = 0;
    async function cycle() {
      try {
        await rewind(videos);
        if (id !== epoch) return;
        await Promise.all(videos.map((v) => v.play()));
        if (id === epoch) tick(performance.now());
      } catch {
        if (id !== epoch) return;
        live = false;
        play();
        tell("Ketuk Lihat live untuk memutar");
      }
    }
    function tick(now: number) {
      if (id !== epoch) return;
      if (ended()) {
        void cycle();
        return;
      }
      if (now >= due) {
        synchronize();
        redraw();
        due += ((Math.floor(((now - due) * 30) / 1000) + 1) * 1000) / 30;
      }
      animation = requestAnimationFrame(tick);
    }
    void cycle();
  }
  function still() {
    const c = canvas(album.width, album.height);
    layout.draw(c, all, order, false);
    return blob(c);
  }
  async function movie() {
    for (const [factor, fps] of [
      [1, 30],
      [0.75, 24],
      [0.5, 20],
    ]) {
      const c = canvas(album.width * factor, album.height * factor);
      if (!c.captureStream) throw Error();
      const stream = c.captureStream(fps);
      try {
        for (const type of formats()) {
          await rewind(videos);
          layout.draw(c, all, order, true);
          const recorder = record(stream, [type], factor);
          if (!recorder) continue;
          let count = 0;
          const begin = performance.now();
          let file: Blob | undefined;
          try {
            layout.draw(c, all, order, true);
            await Promise.all(videos.map((v) => v.play()));
            let next = 1000 / fps;
            while (!ended()) {
              await new Promise(requestAnimationFrame);
              const elapsed = performance.now() - begin;
              if (elapsed >= 3500) break;
              if (elapsed < next) continue;
              synchronize();
              layout.draw(c, all, order, true);
              count++;
              next = ((Math.floor((elapsed * fps) / 1000) + 1) * 1000) / fps;
            }
          } finally {
            pause();
            file = await recorder.finish();
          }
          if (!file || file.size <= 1024) continue;
          if (count >= fps * 2.4 || factor === 0.5) return file;
          break;
        }
      } finally {
        stream.getTracks().forEach((t) => t.stop());
      }
    }
    throw Error();
  }
  async function job(
    trigger: HTMLButtonElement,
    fn: () => Promise<{ file: Blob; name: string }>,
  ) {
    root.inert = true;
    pause();
    const label = trigger.innerHTML;
    trigger.textContent = "Menyiapkan file…";
    let output;
    try {
      output = await fn();
    } catch {
      tell("Ekspor gagal. Coba simpan foto atau file asli.");
    } finally {
      root.inert = false;
      trigger.innerHTML = label;
    }
    if (!trigger.isConnected || poses !== all) return;
    play();
    trigger.focus({ preventScroll: true });
    if (!output) return;
    const { file, name } = output;
    if (navigator.userActivation?.isActive) {
      download(file, name);
      return;
    }
    // A fresh user gesture is needed after a slow export on some browsers.
    const dialog = document.createElement("dialog");
    const close = () => dialog.close();
    dialog.append(
      el("p", "", "File siap disimpan"),
      button(
        "Unduh " + name,
        () => {
          download(file, name);
          close();
        },
        "primary",
      ),
      button("Batal", close, "link"),
    );
    dialog.onclose = () => dialog.remove();
    root.append(dialog);
    dialog.showModal();
  }
  edit();
  play();
}
window.addEventListener("pagehide", () => {
  cleanup();
  clear();
});
window.addEventListener("pageshow", (e) => {
  if (e.persisted) home();
});
home();
