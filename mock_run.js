/**
 * Mock harness: runs batch_resize.jsx WITHOUT Photoshop by stubbing the
 * Photoshop DOM (app, Folder, File, ActionDescriptor, ...).
 *
 * Verifies: progressive proportional resizing, output folder categorization,
 * Save-for-Web settings, error isolation (corrupt file skipped), progress
 * logging, and the final summary dialog.
 *
 * Run:  node tests/mock_run.js
 */

"use strict";

const fs = require("fs");
const path = require("path");
const os = require("os");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const JSX_PATH = path.join(ROOT, "batch_resize.jsx");

// ---------------------------------------------------------------------------
// Load script, strip the Photoshop-only #target directive
// ---------------------------------------------------------------------------
let jsx = fs.readFileSync(JSX_PATH, "utf8").replace(/^#target.*$/m, "");

// ---------------------------------------------------------------------------
// Recording stubs of the Photoshop DOM
// ---------------------------------------------------------------------------
const calls = {
    resize: [],      // [docName, outW, outH]
    exports: [],     // {docName, file, quality, type}
    sharpen: [],     // {amount, radius, threshold}
    profile: [],     // docName
    opened: [],      // fileName
    closed: 0,
    log: [],         // $.writeln lines
    alerts: []       // alert texts
};

function makeDoc(name, w, h) {
    return {
        name,
        mode: sandbox.DocumentMode.RGB,
        width: { as: () => w },
        height: { as: () => h },
        resizeImage(wv, hv, res, method) {
            calls.resize.push([name, wv.value, hv.value]);
            // Photoshop updates the document size after resize
            w = wv.value; h = hv.value;
        },
        convertProfile(profile, intent) { calls.profile.push(name); },
        changeMode() {},
        exportDocument(file, type, opts) {
            calls.exports.push({ docName: name, file: String(file), quality: opts.quality, type });
            fs.writeFileSync(String(file), "jpeg-data");  // simulate Photoshop writing the JPEG
        },
        close() { calls.closed++; }
    };
}

const docsByFile = {
    "photo1.jpg": () => makeDoc("photo1.jpg", 4000, 2000),   // landscape
    "banner.png": () => makeDoc("banner.png", 3000, 1000),   // wide
    "portrait.tiff": () => makeDoc("portrait.tiff", 1500, 2250),
    "broken.psd": () => { throw new Error("corrupt file"); } // simulates open failure
};

const sandbox = {};

sandbox.app = {
    displayDialogs: null,
    open(file) {
        if (!docsByFile[file.name]) throw new Error("unsupported");
        calls.opened.push(file.name);
        return docsByFile[file.name]();
    }
};

sandbox.DialogModes = { NO: "no" };
sandbox.ExportType = { SAVEFORWEB: "saveForWeb" };
sandbox.SaveDocumentType = { JPEG: "jpeg" };
sandbox.SaveOptions = { DONOTSAVECHANGES: "dontSave" };
sandbox.ResampleMethod = { BICUBICSHARPER: "bicubicSharper" };
sandbox.Intent = { RELATIVECOLORIMETRIC: "relcol" };
sandbox.ChangeMode = { RGB: "rgb" };
sandbox.DocumentMode = { RGB: "RGB" };

sandbox.UnitValue = function (v, u) { return { value: v, units: u }; };

sandbox.ActionDescriptor = class {
    constructor() { this.entries = []; }
    putUnitDouble(key, unit, val) { this.entries.push([key, unit, val]); }
    putInteger(key, val) { this.entries.push([key, null, val]); }
};

sandbox.charIDToTypeID = (id) => id;

sandbox.executeAction = (id, desc, mode) => {
    calls.sharpen.push({ id, entries: desc.entries.slice() });
};

sandbox.ExportOptionsSaveForWeb = class {
    constructor() { this.format = null; this.quality = null; this.includeProfile = null; }
};

sandbox.File = class {
    constructor(p) { this.fsName = p; this.name = path.basename(String(p)); }
    toString() { return this.fsName; }
};

sandbox.Folder = class {
    constructor(p) {
        this.fsName = p;
        this.name = path.basename(String(p));
        this.exists = createdDirs.has(p) || fs.existsSync(p);
        this.files = sourceFilesByDir.get(p) || [];
    }
    create() {
        fs.mkdirSync(this.fsName, { recursive: true });
        createdDirs.add(this.fsName);
        this.exists = true;
    }
    getFiles(filter) { return this.files.filter(filter); }
    static selectDialog() { return sandbox.Folder.sourceFolder || null; }
};

sandbox.$ = { writeln: (s) => calls.log.push(String(s)) };
sandbox.alert = (msg) => calls.alerts.push(String(msg));

// ---------------------------------------------------------------------------
// Fake source folder: a real temp dir with virtual image "files"
// ---------------------------------------------------------------------------
const createdDirs = new Set();
const sourceFilesByDir = new Map();

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsx-test-"));
const srcDir = path.join(tmpRoot, "images");
fs.mkdirSync(srcDir, { recursive: true });
createdDirs.add(srcDir);

const { File: FakeFile } = sandbox;
const fakeFiles = ["photo1.jpg", "banner.png", "portrait.tiff", "broken.psd", "notes.txt"]
    .map((n) => new FakeFile(path.join(srcDir, n)));
sourceFilesByDir.set(srcDir, fakeFiles);
sandbox.Folder.sourceFolder = new sandbox.Folder(srcDir);

// ---------------------------------------------------------------------------
// Execute the script
// ---------------------------------------------------------------------------
vm.createContext(sandbox);
vm.runInContext(jsx, sandbox, { filename: "batch_resize.jsx" });

// ---------------------------------------------------------------------------
// Assertions
// ---------------------------------------------------------------------------
let passed = 0, failed = 0;
function check(desc, cond, detail) {
    if (cond) { passed++; console.log("PASS: " + desc); }
    else { failed++; console.log("FAIL: " + desc + (detail ? " -> " + detail : "")); }
}

// 1. All 4 supported formats attempted (broken.psd throws inside open -> skipped);
//    notes.txt never attempted.
check("attempts 4 supported files, never attempts notes.txt",
    calls.opened.length === 4 && !calls.opened.includes("notes.txt"),
    JSON.stringify(calls.opened));

// 2. Progressive proportional resize for photo1.jpg (4000x2000)
//    hero: 1920x960, card: 800x400 (from 1920x960), thumbnail: 200x100 (from 800x400)
const p1 = calls.resize.filter((r) => r[0] === "photo1.jpg").map((r) => [r[1], r[2]]);
check("photo1 progressive resize 1920x960 -> 800x400 -> 200x100",
    JSON.stringify(p1) === JSON.stringify([[1920, 960], [800, 400], [200, 100]]),
    JSON.stringify(p1));

// 3. Portrait (1500x2250): hero 1920 wider than source -> no upscale, so only
//    card (800x1200) and thumbnail (200x300) resize; hero exports at original.
const pt = calls.resize.filter((r) => r[0] === "portrait.tiff").map((r) => [r[1], r[2]]);
check("portrait never upscaled (only 2 resizes)",
    JSON.stringify(pt) === JSON.stringify([[800, 1200], [200, 300]]),
    JSON.stringify(pt));

// 4. Exports: 3 targets x 3 good files = 9, all Save-for-Web JPEG q72
check("9 exports at Save-for-Web quality 72",
    calls.exports.length === 9 && calls.exports.every((e) => e.quality === 72 && e.type === "saveForWeb"),
    "count=" + calls.exports.length);

// 5. Categorized output folders: images/resized_<ts>/{hero,card,thumbnail}
const outRoot = fs.readdirSync(srcDir).find((d) => d.startsWith("resized_"));
check("output root folder created", !!outRoot);
const outPath = path.join(srcDir, outRoot);
const sub = fs.readdirSync(outPath).sort();
check("hero/card/thumbnail subfolders created",
    JSON.stringify(sub) === JSON.stringify(["card", "hero", "thumbnail"]),
    JSON.stringify(sub));

// 6. Each good file exported once per target with its own basename
const heroFiles = fs.readdirSync(path.join(outPath, "hero")).sort();
check("hero folder has one JPEG per good file",
    JSON.stringify(heroFiles) === JSON.stringify(["banner.jpg", "photo1.jpg", "portrait.jpg"]),
    JSON.stringify(heroFiles));

// 7. Unsharp Mask applied before every export (3 targets x 3 files)
check("sharpen applied 9 times with correct AM keys",
    calls.sharpen.length === 9 &&
    calls.sharpen.every((s) => s.id === "UsrM" && s.entries.length === 3),
    "count=" + calls.sharpen.length);

// 8. Error isolation: broken.psd skipped, others processed
const summary = calls.alerts.find((a) => a.includes("Processed"));
check("summary dialog: Processed 3, Skipped 1",
    summary && summary.includes("Processed: 3") && summary.includes("Skipped:   1"),
    JSON.stringify(calls.alerts));

// 9. Progress logging for every file including the failure (zero-padded)
check("progress logged per file",
    calls.log.some((l) => l.includes("[01/04]")) && calls.log.some((l) => l.includes("[04/04]")) &&
    calls.log.some((l) => l.includes("SKIPPED")),
    "");

// 10. Every opened document was closed (no memory leak)
check("all docs closed (3 closes for 3 processed files)", calls.closed === 3, "closed=" + calls.closed);

// 11. displayDialogs suppressed
check("displayDialogs set to NO", sandbox.app.displayDialogs === "no");

// ---------------------------------------------------------------------------
console.log("\n=== Results: " + passed + " passed, " + failed + " failed ===");

// Cleanup temp dir
fs.rmSync(tmpRoot, { recursive: true, force: true });

process.exit(failed === 0 ? 0 : 1);
