"use strict";

// "Signed release" in the footer. Opening it makes the browser check this website:
//   1. the list of files is signed by one of my hardware keys,
//   2. every file on the list is exactly the one that was signed.
// What this proves, and what it cannot: SIGNED-RELEASES.md in the repository.

const LIST = "/release/MANIFEST.sha256";
const KEYS = document.currentScript.dataset.keys.split(" ");      // from the file "signers", put here by build.py
const AT_ONCE = 6;

const text = new TextEncoder();
const bytes = (base64) => Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0));
const hex = (data) => [...data].map((byte) => byte.toString(16).padStart(2, "0")).join("");
const sha = async (kind, data) => new Uint8Array(await crypto.subtle.digest(kind, data));

async function download(address) {
  const response = await fetch(address, { cache: "no-cache" });    // asks the server whether the saved copy is current
  if (!response.ok) throw new Error(`${address} answered ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}


// ---------- The signature ----------
// The format of "ssh-keygen -Y sign" with a security key: fields with their length in front.

function join(...parts) {
  const all = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let at = 0;
  for (const part of parts) { all.set(part, at); at += part.length; }
  return all;
}

function field(data) {
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, data.length);
  return join(length, data);
}

function fields(data) {
  const found = [];
  for (let at = 0; at < data.length;) {
    const length = new DataView(data.buffer, data.byteOffset + at).getUint32(0);
    found.push(data.subarray(at + 4, at += 4 + length));
  }
  return found;
}

/** true or false, or null when this browser does not know the kind of signature. */
async function isSigned(list, armored) {
  const signature = bytes(armored.replace(/-----.*?-----|\s/g, ""));
  const [signer, purpose, , hashName, signed] = fields(signature.subarray(10));      // after "SSHSIG" and the version
  const read = (data) => new TextDecoder().decode(data);
  const key = KEYS.map(bytes).find((known) => hex(known) === hex(signer));
  if (!key || read(purpose) !== "site-release" || read(hashName) !== "sha512") return false;

  const [, publicKey, application] = fields(key);
  const [, value] = fields(signed.subarray(0, signed.length - 5));
  const touchAndCounter = signed.subarray(signed.length - 5);
  const message = join(text.encode("SSHSIG"), field(purpose), field(new Uint8Array()), field(hashName),
    field(await sha("SHA-512", list)));
  const data = join(await sha("SHA-256", application), touchAndCounter, await sha("SHA-256", message));
  let imported;
  try {
    imported = await crypto.subtle.importKey("raw", publicKey, "Ed25519", false, ["verify"]);
  } catch {
    return null;
  }
  return (touchAndCounter[0] & 1) === 1 && crypto.subtle.verify("Ed25519", imported, value, data);
}


// ---------- The files ----------

async function check(progress) {
  const [list, signature] = await Promise.all([download(LIST), download(`${LIST}.sig`)]);
  const signed = await isSigned(list, new TextDecoder().decode(signature));
  if (signed === false) return { good: false, message: "The signature is not valid" };

  const files = new TextDecoder().decode(list).trim().split("\n")
    .map((line) => line.split("  "))
    .filter(([, name]) => name.startsWith("www/"));      // the others are settings of the web server
  const waiting = [...files];
  let done = 0, different = 0;
  progress(0, files.length);
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let next; (next = waiting.shift());) {
      const [expected, name] = next;
      const address = name.replace(/^www/, "").replace(/\/index\.html$/, "/");
      if (hex(await sha("SHA-256", await download(address))) !== expected) different += 1;
      progress(done += 1, files.length);
    }
  }));
  if (different) return { good: false, message: `${different} of ${files.length} files differ from the signed release` };
  return signed
    ? { good: true, message: `Checked and signed, all ${files.length} files match` }
    : { good: true, message: `All ${files.length} files match. This browser can't check the signature.` };
}


// ---------- In the footer ----------

const release = document.querySelector(".release");
const button = release.querySelector("button");
const panel = release.querySelector(".release-panel");
const statusLine = release.querySelector(".release-status");
let running = false, finished = false, closing;

function show(state, message) {
  statusLine.dataset.state = state;
  statusLine.querySelector("span").textContent = message;
}

async function run() {
  if (running || finished) return;
  running = true;
  show("checking", "Checking this website");
  try {
    const result = await check((done, all) => show("checking", `Checking file ${Math.min(done + 1, all)} of ${all}`));
    show(result.good ? "good" : "bad", result.message);
    finished = true;
  } catch {
    show("bad", "The check could not finish. Open this again to retry.");
  }
  running = false;
}

function openPanel() {
  clearTimeout(closing);
  panel.hidden = false;
  button.setAttribute("aria-expanded", "true");
  run();
}

function closePanel() {
  clearTimeout(closing);
  panel.hidden = true;
  button.setAttribute("aria-expanded", "false");
}

release.addEventListener("pointerenter", (event) => { if (event.pointerType === "mouse") openPanel(); });
release.addEventListener("pointerleave", (event) => { if (event.pointerType === "mouse") closing = setTimeout(closePanel, 250); });
button.addEventListener("click", (event) => {
  // A mouse has opened it by hovering already; a tap or the keyboard opens and closes it here.
  if (event.pointerType === "mouse" || panel.hidden) openPanel(); else closePanel();
});
document.addEventListener("pointerdown", (event) => { if (!release.contains(event.target)) closePanel(); });
document.addEventListener("keydown", (event) => { if (event.key === "Escape") closePanel(); });
release.addEventListener("focusout", (event) => { if (event.relatedTarget && !release.contains(event.relatedTarget)) closePanel(); });

// The short name of this release: the start of the hash of its list. Read when the footer comes near.
new IntersectionObserver(async ([entry], observer) => {
  if (!entry.isIntersecting) return;
  observer.disconnect();
  const list = await download(LIST).catch(() => null);
  if (list) release.querySelector("code").textContent = hex(await sha("SHA-256", list)).slice(0, 8);
}, { rootMargin: "600px" }).observe(release);
