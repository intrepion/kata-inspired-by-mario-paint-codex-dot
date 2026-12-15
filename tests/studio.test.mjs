import { JSDOM } from "jsdom";
import { afterEach, expect, it, vi } from "vitest";
import { createProject, encode, decode, W } from "../src/model";

const key = "pollen-paper.project.v1";
let dom;
let state;
let downloads;
let png;
let downloadSequence;
let revoked;
let audioEvents;
let audioResume;
let audioState;
const settle = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

async function studio(saved) {
  vi.resetModules();
  vi.useFakeTimers();
  dom = new JSDOM('<div id="app"></div><input id="elsewhere">', {
    url: "http://127.0.0.1:5224/",
    pretendToBeVisual: true,
  });
  const win = dom.window;
  state = win.localStorage;
  if (saved !== undefined) state.setItem(key, saved);
  const canvas = win.HTMLCanvasElement.prototype;
  canvas.getContext = () => ({
    fillRect() {},
    clearRect() {},
    strokeRect() {},
    fillText() {},
  });
  canvas.getBoundingClientRect = function () {
    return { left: 0, top: 0, width: this.width, height: this.height };
  };
  canvas.setPointerCapture = () => {};
  canvas.toBlob = (callback) => callback(png);
  win.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  win.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  win.HTMLAnchorElement.prototype.click = function () {
    downloads.push([this.download, this.href]);
  };
  win.setInterval = (...args) => globalThis.setInterval(...args);
  downloads = [];
  png = null;
  downloadSequence = [];
  revoked = [];
  audioEvents = [];
  audioResume = async () => {};
  audioState = "running";
  class AudioFixture {
    currentTime = 6;
    destination = {};
    get state() {
      return audioState;
    }
    async resume() {
      await audioResume();
    }
    async suspend() {
      audioEvents.push("suspend");
    }
    createOscillator() {
      return {
        frequency: { value: 0 },
        connect() {},
        start() {
          audioEvents.push([this.type, this.frequency.value]);
        },
        stop(at) {
          audioEvents.push(at);
        },
      };
    }
    createGain() {
      return {
        gain: {
          setValueAtTime() {},
          linearRampToValueAtTime() {},
          exponentialRampToValueAtTime() {},
        },
        connect() {},
      };
    }
  }
  vi.stubGlobal("document", win.document);
  vi.stubGlobal("window", win);
  vi.stubGlobal("localStorage", state);
  vi.stubGlobal("AudioContext", AudioFixture);
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL(blob) {
        downloadSequence.push(blob);
        return "blob:pollen-fixture";
      }
      static revokeObjectURL(url) {
        revoked.push(url);
      }
    },
  );
  await import("../src/main");
}
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  dom?.window.close();
  dom = undefined;
});

const $ = (selector) => document.querySelector(selector);
const click = (selector) => $(selector).click();
const project = () => decode(state.getItem(key));
const message = () => $("#status").textContent;
const mode = (name) => click(`[data-mode="${name}"]`);
const tool = (name) => click(`[data-tool="${name}"]`);
const pointer = (type, x = 0, y = 0, button = 0) =>
  $("#paper").dispatchEvent(
    new window.MouseEvent(type, {
      clientX: x,
      clientY: y,
      button,
      bubbles: true,
      cancelable: true,
    }),
  );
function dot(x, y) {
  pointer("pointerdown", x, y);
  pointer("pointerup");
}
function speed(value) {
  $("#speed").value = String(value);
  $("#speed").dispatchEvent(new window.Event("input", { bubbles: true }));
}
function keydown(key, options = {}) {
  return window.dispatchEvent(
    new window.KeyboardEvent("keydown", { key, cancelable: true, ...options }),
  );
}
function clear() {
  click("#clear");
  expect($("#confirm").open).toBe(true);
  click("#confirm-clear");
  expect($("#confirm").open).toBe(false);
}
function selectFile(value) {
  Object.defineProperty($("#import"), "files", {
    configurable: true,
    value: value ? [value] : [],
  });
  $("#import").dispatchEvent(new window.Event("change"));
}

it("paints, stamps and edits a flipbook with room-specific undo", async () => {
  await studio();
  expect(message()).toMatch(/little world/);
  pointer("pointerdown", 4, 3, 2);
  pointer("pointermove", 5, 8);
  expect(state.getItem(key)).toBeNull();
  click("[data-size='1']");
  click("[data-color='4']");
  pointer("pointerdown", 2, 3);
  pointer("pointermove", 7, 3);
  pointer("pointercancel");
  expect(project().painting.slice(3 * W + 2, 3 * W + 8)).toEqual(
    Array(6).fill(4),
  );
  pointer("pointermove", 12, 3);
  const painted = project();
  tool("erase");
  dot(3, 3);
  expect(project().painting[3 * W + 3]).toBe(0);
  expect(keydown("Z", { ctrlKey: true })).toBe(false);
  expect(project()).toEqual(painted);
  click("[data-color='6']");
  tool("fill");
  dot(20, 10);
  expect(project().painting[10 * W + 20]).toBe(6);
  expect(project().painting[3 * W + 3]).toBe(4);
  tool("stamp");
  click("[data-stamp='1']");
  mode("stamps");
  expect($("#paper").getAttribute("aria-label")).toBe("Stamp pixel editor");
  expect($("[data-tool='stamp']")).toBeNull();
  click("[data-stamp='2']");
  dot(7, 7);
  expect(project().stamps[2][63]).toBe(6);
  tool("erase");
  dot(7, 7);
  expect(project().stamps[2][63]).toBe(-1);
  click("#clear");
  expect($("#confirm-title").textContent).toContain("stamp");
  click("#cancel-clear");
  expect($("#confirm").open).toBe(false);
  clear();
  expect(project().stamps[2].every((i) => i === -1)).toBe(true);
  click("#undo");
  mode("paint");
  click("[data-stamp='0']");
  const before = project();
  dot(50, 30);
  expect(project().painting).not.toEqual(before.painting);
  mode("animate");
  expect($("#paper").getAttribute("aria-label")).toBe("Animation frame canvas");
  click("[data-frame='1']");
  tool("pen");
  pointer("pointerdown", 18, 20);
  pointer("lostpointercapture");
  const edited = project().frames[1];
  expect(edited[20 * W + 18]).toBe(6);
  click("#copy-frame");
  expect($("[data-frame='2']").classList.contains("selected")).toBe(true);
  expect(project().frames[2]).toEqual(edited);
  clear();
  expect(project().frames[1]).toEqual(edited);
  expect(project().frames[2][20 * W + 18]).toBe(-1);
  speed(8);
  expect(project().fps).toBe(8);
  expect($("#speed-value").textContent).toBe("8");
});

it("plays saved notes and a silent flipbook; caps a chord and clears the score safely", async () => {
  await studio(encode(createProject()));
  expect(message()).toMatch(/project is restored/);
  mode("music");
  expect($("#paper").getAttribute("aria-label")).toBe("Music grid");
  click("[data-voice='1']");
  dot(20, 300);
  dot(20, 260);
  dot(20, 220);
  dot(20, 180);
  expect(project().notes).toHaveLength(3);
  expect(message()).toMatch(/Three notes/);
  dot(20, 260);
  expect(project().notes.map((n) => n.pitch)).toEqual([0, 2]);
  dot(65, 260);
  expect(project().notes.at(-1)).toEqual({ beat: 1, pitch: 1, voice: 1 });
  speed(120);
  expect(project().tempo).toBe(120);
  click("#play");
  await settle();
  expect(message()).toMatch(/Playing your loop/);
  expect(audioEvents).toContainEqual(["triangle", 261.63]);
  const score = project();
  dot(100, 10);
  click("[data-voice='2']");
  expect(project()).toEqual(score);
  vi.advanceTimersByTime(520);
  expect(audioEvents).toContainEqual(["triangle", 293.66]);
  keydown("Escape");
  expect($("#play").textContent).toMatch(/Play/);
  expect(audioEvents).toContain("suspend");
  clear();
  expect(project().notes).toEqual([]);
  click("#undo");
  expect(project().notes).toEqual(score.notes);
  mode("animate");
  $("#soundtrack").checked = false;
  click("#play");
  await settle();
  expect(message()).toMatch(/silent flipbook/);
  vi.advanceTimersByTime(270);
  expect($("[data-frame='1']").classList.contains("selected")).toBe(true);
  click("#play");
  expect($("#play").textContent).toMatch(/Play/);
});

it("contains failed and canceled imports and exports the untouched project", async () => {
  await studio("{broken");
  expect(message()).toMatch(/could not be read/);
  click("#app");
  selectFile(null);
  await settle();
  click("[data-size='1']");
  dot(2, 2);
  const drawn = project();
  selectFile({
    size: 2_000_001,
    text: async () => {
      throw Error("must not read");
    },
  });
  await settle();
  expect(message()).toMatch(/Could not import/);
  expect(project()).toEqual(drawn);
  selectFile({ size: 2, text: async () => "{}" });
  await settle();
  expect(message()).toMatch(/Could not import/);
  const fresh = createProject();
  fresh.painting[0] = 8;
  selectFile({ size: 200, text: async () => encode(fresh) });
  await settle();
  expect(project()).toEqual(fresh);
  keydown("z", { metaKey: true });
  expect(project()).toEqual(drawn);
  click("#export");
  expect(downloads).toEqual([
    ["pollen-paper-project.json", "blob:pollen-fixture"],
  ]);
  expect(decode(await downloadSequence[0].text())).toEqual(drawn);
  click("#png");
  expect(downloads).toHaveLength(1);
  png = new Blob(["picture"], { type: "image/png" });
  click("#png");
  expect(downloads.at(-1)[0]).toBe("pollen-paper-picture.png");
  vi.advanceTimersByTime(1100);
  expect(revoked).toHaveLength(2);
  vi.spyOn(Object.getPrototypeOf(state), "setItem").mockImplementationOnce(
    () => {
      throw Error("quota");
    },
  );
  dot(10, 10);
  expect($("#save-state").textContent).toBe("Export to save");
  expect(project()).toEqual(drawn);
});

it("stops playback on visibility loss and does not restart a canceled audio request", async () => {
  await studio();
  click("#play");
  expect($("#play").textContent).toMatch(/Play/);
  mode("animate");
  audioResume = async () => {
    throw Error("audio disabled");
  };
  click("#play");
  await settle();
  expect(message()).toMatch(/Visual playback only/);
  Object.defineProperty(document, "hidden", {
    value: true,
    configurable: true,
  });
  document.dispatchEvent(new window.Event("visibilitychange"));
  expect($("#play").textContent).toMatch(/Play/);
  Object.defineProperty(document, "hidden", { value: false });
  let unblock;
  audioResume = () =>
    new Promise((resolve) => {
      unblock = resolve;
    });
  click("#play");
  click("#play");
  unblock();
  await settle();
  expect($("#play").textContent).toMatch(/Play/);
  expect(vi.getTimerCount()).toBe(0);
  audioState = "suspended";
  audioResume = async () => {};
  mode("music");
  click("#play");
  await settle();
  expect(message()).toMatch(/Visual playback only/);
});

it("keeps no-op strokes out of undo and treats a dragged eraser as one edit", async () => {
  await studio(encode(createProject()));
  expect($("#undo").disabled).toBe(true);
  $("#undo").onclick();
  tool("erase");
  dot(10, 10);
  expect($("#undo").disabled).toBe(true);
  tool("pen");
  click("[data-color='3']");
  pointer("pointerdown", 10, 10);
  pointer("pointermove", 14, 10);
  pointer("pointerup");
  const painted = project();
  expect(painted.painting.slice(10 * W + 10, 10 * W + 15)).toEqual([
    3, 3, 3, 3, 3,
  ]);
  tool("erase");
  pointer("pointerdown", 10, 10);
  pointer("pointermove", 14, 10);
  pointer("pointercancel");
  expect(project().painting.slice(10 * W + 10, 10 * W + 15)).toEqual([
    0, 0, 0, 0, 0,
  ]);
  click("#undo");
  expect(project()).toEqual(painted);
  click("#clear");
  expect($("#confirm-title").textContent).toBe("Clear this picture?");
  click("#cancel-clear");
  expect(project()).toEqual(painted);
});

it("does not edit during playback and stops scheduling notes if audio suspends", async () => {
  const initial = createProject();
  initial.notes = [0, 1, 2].map((beat) => ({ beat, pitch: beat, voice: 0 }));
  await studio(encode(initial));
  mode("music");
  dot(65, 220);
  const score = project();
  click("#play");
  await settle();
  expect(audioEvents).toContainEqual(["sine", 261.63]);
  $("#undo").onclick();
  $("#clear").onclick();
  expect($("#confirm").open).toBe(false);
  expect(project()).toEqual(score);
  document.dispatchEvent(new window.Event("visibilitychange"));
  expect($("#play").textContent).toMatch(/Stop/);
  audioState = "suspended";
  vi.advanceTimersByTime(520);
  expect(audioEvents).not.toContainEqual(["sine", 293.66]);
  keydown("Escape");
  expect($("#play").textContent).toMatch(/Play/);
  click("#undo");
  expect(project()).toEqual(initial);
  audioResume = async () => {};
  click("#play");
  await settle();
  vi.advanceTimersByTime(520);
  expect(message()).toMatch(/Visual playback only/);
  expect(audioEvents).not.toContainEqual(["sine", 293.66]);
});
