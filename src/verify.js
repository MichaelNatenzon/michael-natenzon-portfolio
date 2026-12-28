"use strict";

// The button on "Check this site": downloads the list of hashes, then every file on it, and compares.

const LIST = "/release/MANIFEST.sha256";
const result = document.getElementById("result");

async function download(address) {
  const response = await fetch(address, { cache: "no-store" });
  if (!response.ok) throw new Error(`${address} answered ${response.status}`);
  return response.arrayBuffer();
}

async function sha256(data) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return [...hash].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function checkFiles() {
  const list = new TextDecoder().decode(await download(LIST));
  const files = list.trim().split("\n")
    .map((line) => line.split("  "))
    .filter(([, name]) => name.startsWith("www/"));      // the others are settings of the web server

  const different = [];
  for (const [expected, name] of files) {
    const address = name.replace(/^www/, "").replace(/\/index\.html$/, "/");
    if (await sha256(await download(address)) !== expected) different.push(address);
  }
  return different.length
    ? `Does not match: ${different.join(", ")}`
    : `All ${files.length} files match the published list.`;
}

document.getElementById("check").addEventListener("click", async () => {
  result.textContent = "Checking…";
  result.textContent = await checkFiles().catch((error) => `Could not finish: ${error.message}`);
});
