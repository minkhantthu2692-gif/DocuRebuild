/**
 * Build the bundled OCR runtime without administrator rights.
 *
 * The official Tesseract for Windows build is an NSIS installer. Winget can
 * download it, but installing it system-wide needs elevation, so this script
 * extracts the already-downloaded installer with standalone 7-Zip tools into
 * the application resources. Only the engine, the shared libraries used by the
 * OCR path and the English/Burmese language data are kept. Tesseract's
 * Pango/Cairo/GLib PDF stack is dropped because the app never renders PDFs
 * through Tesseract.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const destination = path.join(root, "dist", "desktop", "tesseract");
const cache = path.join(root, "dist", ".cache", "tesseract");
const tools = path.join(root, "dist", ".cache", "7zip");

const TESSERACT_VERSION = "5.4.0.20240606";
const TESSERACT_URL = `https://github.com/UB-Mannheim/tesseract/releases/download/v${TESSERACT_VERSION}/tesseract-ocr-w64-setup-${TESSERACT_VERSION}.exe`;
const SEVEN_ZIPR_URL = "https://www.7-zip.org/a/7zr.exe";
const SEVEN_ZIP_FULL_URL = "https://www.7-zip.org/a/7z2501-x64.exe";
const MYA_URL =
  "https://github.com/tesseract-ocr/tessdata_fast/raw/main/mya.traineddata";
const APACHE_LICENSE_URL = "https://www.apache.org/licenses/LICENSE-2.0.txt";

// The Windows Tesseract build ships the Pango/Cairo/GLib stack for its PDF
// renderer and training tools. DocuRebuild only consumes TSV OCR output, so
// those libraries are dead weight in the sidecar. Removing them produced
// byte-identical eng and mya TSV output; libexpat and libiconv stay because
// libarchive (used to read traineddata) imports them.
const UNUSED_RUNTIME_DLLS = new Set([
  "libcairo-2.dll",
  "libpango-1.0-0.dll",
  "libpangocairo-1.0-0.dll",
  "libpangoft2-1.0-0.dll",
  "libpangowin32-1.0-0.dll",
  "libglib-2.0-0.dll",
  "libgio-2.0-0.dll",
  "libgobject-2.0-0.dll",
  "libgmodule-2.0-0.dll",
  "libharfbuzz-0.dll",
  "libfontconfig-1.dll",
  "libfreetype-6.dll",
  "libpixman-1-0.dll",
  "libfribidi-0.dll",
  "libthai-0.dll",
  "libdatrie-1.dll",
  "libgraphite2-0.dll",
  "libpcre2-8-0.dll",
  "libffi-8.dll",
  "libintl-8.dll",
]);

function log(message) {
  process.stdout.write(`[tesseract] ${message}\n`);
}

async function download(url, target) {
  if (fs.existsSync(target) && fs.statSync(target).size > 0) {
    log(`cached ${path.basename(target)}`);
    return;
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  log(`downloading ${url}`);
  const response = await fetch(url, { redirect: "follow" });
  if (!response.ok || !response.body) {
    throw new Error(`Download failed (${response.status}): ${url}`);
  }
  const temporary = `${target}.part`;
  await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(temporary));
  fs.renameSync(temporary, target);
  log(`saved ${path.basename(target)} (${fs.statSync(target).size} bytes)`);
}

function run(command, args) {
  const result = spawnSync(command, args, { stdio: "inherit" });
  if (result.status !== 0) {
    throw new Error(`${command} failed with exit code ${result.status}`);
  }
}

function copy(source, target) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(source, target);
}

function removeUnusedRuntimeDlls() {
  for (const name of UNUSED_RUNTIME_DLLS) {
    fs.rmSync(path.join(destination, name), { force: true });
  }
}

export async function prepareTesseract() {
  removeUnusedRuntimeDlls();
  const engine = path.join(destination, "tesseract.exe");
  const languages = path.join(destination, "tessdata");
  const license = path.join(destination, "LICENSE-tesseract.txt");
  if (
    fs.existsSync(engine) &&
    fs.existsSync(path.join(languages, "eng.traineddata")) &&
    fs.existsSync(path.join(languages, "mya.traineddata")) &&
    fs.existsSync(license) &&
    [...UNUSED_RUNTIME_DLLS].every(
      (name) => !fs.existsSync(path.join(destination, name)),
    )
  ) {
    log("bundled runtime already present");
    return engine;
  }

  const setup = path.join(cache, "tesseract-setup.exe");
  const zipr = path.join(tools, "7zr.exe");
  const zipFull = path.join(tools, "7z-full.exe");
  const sevenZip = path.join(tools, "full", "7z.exe");
  const extracted = path.join(cache, "extracted");

  await download(TESSERACT_URL, setup);
  await download(SEVEN_ZIPR_URL, zipr);
  await download(SEVEN_ZIP_FULL_URL, zipFull);

  if (!fs.existsSync(sevenZip)) {
    log("unpacking 7-Zip tools");
    run(zipr, ["x", zipFull, `-o${path.join(tools, "full")}`, "-y"]);
  }

  if (!fs.existsSync(extracted)) {
    log("extracting Tesseract");
    run(sevenZip, ["x", setup, `-o${extracted}`, "-y"]);
  }

  fs.mkdirSync(destination, { recursive: true });
  copy(path.join(extracted, "tesseract.exe"), engine);
  for (const entry of fs.readdirSync(extracted)) {
    const name = entry.toLowerCase();
    if (name.endsWith(".dll") && !UNUSED_RUNTIME_DLLS.has(name)) {
      copy(path.join(extracted, entry), path.join(destination, entry));
    }
  }
  copy(
    path.join(extracted, "tessdata", "eng.traineddata"),
    path.join(languages, "eng.traineddata"),
  );
  copy(
    path.join(extracted, "tessdata", "osd.traineddata"),
    path.join(languages, "osd.traineddata"),
  );
  const pdfFont = path.join(extracted, "tessdata", "pdf.ttf");
  if (fs.existsSync(pdfFont)) {
    copy(pdfFont, path.join(languages, "pdf.ttf"));
  }

  const mya = path.join(languages, "mya.traineddata");
  await download(MYA_URL, mya);

  // The installer already ships the Apache-2.0 text, so the build does not need
  // a second network request for it.
  const bundledLicense = path.join(extracted, "doc", "LICENSE");
  if (fs.existsSync(bundledLicense)) {
    copy(bundledLicense, license);
  } else {
    await download(APACHE_LICENSE_URL, license);
  }

  const version = spawnSync(engine, ["--version"], { encoding: "utf8" });
  if (version.status !== 0) {
    throw new Error("The extracted Tesseract executable could not run.");
  }
  log(version.stdout.split("\n")[0].trim());

  const listed = spawnSync(
    engine,
    ["--tessdata-dir", languages, "--list-langs"],
    { encoding: "utf8" },
  );
  if (listed.status !== 0) {
    throw new Error(`Tesseract could not read its language data: ${listed.stderr}`);
  }
  const available = listed.stdout.split(/\r?\n/).filter(Boolean);
  for (const language of ["eng", "mya", "osd"]) {
    if (!available.includes(language)) {
      throw new Error(`The bundled Tesseract is missing ${language}.`);
    }
  }
  log(`languages: ${available.join(", ")}`);
  return engine;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await prepareTesseract();
}
