// ============================================================================
//  Batch Image Resizer - Adobe Photoshop ExtendScript (JSX)
// ----------------------------------------------------------------------------
//  Resizes every image in a selected folder to multiple web-ready widths and
//  exports optimized sRGB JPEGs into categorized output subfolders.
//
//  Install:  copy this file into Photoshop's Presets/Scripts folder
//            (e.g. .../Adobe Photoshop <ver>/Presets/Scripts/), restart
//            Photoshop, then run via  File > Scripts > Batch Image Resizer
//  Or run:   File > Scripts > Browse... and pick this file
//
//  Works with: JPEG, PNG, TIFF, PSD, BMP sources.
//  Output:     <sourceFolder>/resized_<timestamp>/{hero,card,thumbnail}/
//  Images smaller than a target width are exported at original size
//  (never upscaled).
// ============================================================================

#target photoshop

// ---------------------------------------------------------------------------
// Configuration - edit targets / quality here
// ---------------------------------------------------------------------------
var CONFIG = {
    targets: [
        { name: "hero",      width: 1920 },   // hero banners
        { name: "card",      width: 800  },   // product cards
        { name: "thumbnail", width: 200  }    // thumbnails
    ],
    jpegQuality: 72,        // Save-for-Web quality 0-100
    resolution: 72,         // output ppi
    filePattern: /\.(jpe?g|png|tiff?|psd|bmp)$/i,
    sharpen: true,          // apply Unsharp Mask after each downscale
    sharpenAmount: 60,      // percent
    sharpenRadius: 0.8,     // pixels
    sharpenThreshold: 2     // levels
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function isImageFile(f) {
    return f instanceof File && CONFIG.filePattern.test(f.name);
}

function timestamp() {
    var d = new Date();
    function p(n) { return (n < 10 ? "0" : "") + n; }
    return "" + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) +
           "_" + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
}

function pad2(n) { return (n < 10 ? "0" : "") + n; }

// ---------------------------------------------------------------------------
// Unsharp Mask via Action Manager (logic captured with Script Listener).
// Wrapped in try/catch: if the filter is unavailable the batch continues.
// ---------------------------------------------------------------------------
function applyUnsharpMask(amount, radius, threshold) {
    try {
        var desc = new ActionDescriptor();
        desc.putUnitDouble(charIDToTypeID("Amnt"), charIDToTypeID("#Prc"), amount);
        desc.putUnitDouble(charIDToTypeID("Rds "), charIDToTypeID("#Pxl"), radius);
        desc.putInteger(charIDToTypeID("Thsh"), threshold);
        executeAction(charIDToTypeID("UsrM"), desc, DialogModes.NO);
    } catch (e) {
        $.writeln("  WARN: sharpening unavailable (" + e.message + ") - continuing");
    }
}

// ---------------------------------------------------------------------------
// Convert any incoming color mode/profile to sRGB for consistent web output
// ---------------------------------------------------------------------------
function normalizeProfile(doc) {
    try {
        if (doc.mode !== DocumentMode.RGB) {
            doc.changeMode(ChangeMode.RGB);
        }
        doc.convertProfile("sRGB IEC61966-2.1", Intent.RELATIVECOLORIMETRIC, true, true);
    } catch (e) {
        $.writeln("  WARN: profile conversion skipped (" + e.message + ")");
    }
}

// ---------------------------------------------------------------------------
// Proportional resize: height follows the aspect ratio automatically.
// Never upscales: if the doc is already narrower than the target, keep size.
// ---------------------------------------------------------------------------
function resizeForTarget(doc, target) {
    var w = doc.width.as("px");
    var h = doc.height.as("px");

    if (w <= target.width) {
        return { width: w, height: h, resized: false };
    }

    var newH = Math.round(h * (target.width / w));
    doc.resizeImage(
        UnitValue(target.width, "px"),
        UnitValue(newH, "px"),
        CONFIG.resolution,
        ResampleMethod.BICUBICSHARPER
    );
    return { width: target.width, height: newH, resized: true };
}

// ---------------------------------------------------------------------------
// Save-for-Web JPEG export at configured quality with embedded sRGB profile
// ---------------------------------------------------------------------------
function exportAsJpeg(doc, outFolder, baseName) {
    if (!outFolder.exists) {
        outFolder.create();
    }
    var opts = new ExportOptionsSaveForWeb();
    opts.format = SaveDocumentType.JPEG;
    opts.quality = CONFIG.jpegQuality;
    opts.includeProfile = true;

    var outFile = new File(outFolder.fsName + "/" + baseName + ".jpg");
    doc.exportDocument(outFile, ExportType.SAVEFORWEB, opts);
    return outFile;
}

// ---------------------------------------------------------------------------
// Process one file: open -> normalize -> [resize -> sharpen -> export] x N
// ---------------------------------------------------------------------------
function processFile(file, outputRoot) {
    var doc = app.open(file);            // non-interactive: displayDialogs = NO
    var baseName = file.name.replace(CONFIG.filePattern, "");
    var summary = [];

    try {
        normalizeProfile(doc);

        for (var t = 0; t < CONFIG.targets.length; t++) {
            var target = CONFIG.targets[t];
            var size = resizeForTarget(doc, target);

            if (CONFIG.sharpen) {
                applyUnsharpMask(CONFIG.sharpenAmount, CONFIG.sharpenRadius, CONFIG.sharpenThreshold);
            }

            var outFolder = new Folder(outputRoot.fsName + "/" + target.name);
            exportAsJpeg(doc, outFolder, baseName);
            summary.push(target.name + " " + size.width + "x" + size.height);
        }
    } finally {
        doc.close(SaveOptions.DONOTSAVECHANGES);
    }

    $.writeln("  exported: " + summary.join(", "));
}

// ---------------------------------------------------------------------------
// Batch driver with progress logging + per-file error isolation
// ---------------------------------------------------------------------------
function runBatch(sourceFolder) {
    var files = sourceFolder.getFiles(isImageFile);
    if (files.length === 0) {
        alert("No supported images found in:\n" + sourceFolder.fsName);
        return;
    }

    var outputRoot = new Folder(sourceFolder.fsName + "/resized_" + timestamp());
    var processed = 0;
    var skipped = 0;
    var start = new Date().getTime();

    $.writeln("Batch resize started - " + files.length + " file(s)");

    for (var i = 0; i < files.length; i++) {
        $.writeln("[" + pad2(i + 1) + "/" + pad2(files.length) + "] " + files[i].name);
        try {
            processFile(files[i], outputRoot);
            processed++;
        } catch (e) {
            skipped++;
            $.writeln("  SKIPPED (error): " + e.message);
        }
    }

    var seconds = Math.max(1, Math.round((new Date().getTime() - start) / 1000));
    var report = "Batch resize complete\n\n" +
        "Source folder: " + sourceFolder.fsName + "\n" +
        "Output folder: " + outputRoot.fsName + "\n\n" +
        "Processed: " + processed + "\n" +
        "Skipped:   " + skipped + "\n" +
        "Time taken: " + seconds + " sec";
    $.writeln(report);
    alert(report);
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------
function main() {
    app.displayDialogs = DialogModes.NO;   // suppress warnings (profile mismatches, etc.)
    var folder = Folder.selectDialog("Select the folder with images to resize");
    if (folder) {
        runBatch(folder);
    } else {
        alert("No folder selected - batch resize cancelled.");
    }
}

main();
