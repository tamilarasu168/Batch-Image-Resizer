[README (3).md](https://github.com/user-attachments/files/36480215/README.3.md)
# Batch Image Resizer (Adobe Photoshop)

A Photoshop **ExtendScript (JSX)** automation that resizes every image in a folder to multiple web-ready widths and exports optimized sRGB JPEGs — replacing a manual export workflow that took hours with under three minutes of unattended execution.

## What it does

For every supported image in a chosen source folder:

1. Opens the document non-interactively (dialogs suppressed)
2. Converts color mode/profile to **sRGB**
3. Resizes proportionally to each target width (bicubic sharper — best for downscaling)
4. Applies an **Unsharp Mask** via the Action Manager for consistent sharpness
5. Exports as **Save-for-Web JPEG (quality 72)** with embedded profile
6. Writes into categorized subfolders

| Target | Width | Typical use |
|---|---|---|
| `hero` | 1920px | Hero banners |
| `card` | 800px | Product cards |
| `thumbnail` | 200px | Thumbnails |

Output structure:

```
<selected-folder>/resized_<timestamp>/
├── hero/
│   ├── photo1.jpg
│   └── ...
├── card/
└── thumbnail/
```

**Never upscales** — images already narrower than a target width are exported at their original size.

## Requirements

- Adobe Photoshop (CC recommended; BICUBICSHARPER resampling requires CS2+)
- No plugins or extensions needed

## Install & Run

### Option A — install permanently
1. Copy `batch_resize.jsx` into Photoshop's `Presets/Scripts/` folder
   (e.g. `.../Adobe Photoshop 2024/Presets/Scripts/`)
2. Restart Photoshop
3. Run via **File > Scripts > Batch Image Resizer** (name shows as the filename)

### Option B — run once
1. Open Photoshop
2. **File > Scripts > Browse...**
3. Select `batch_resize.jsx`
4. Pick your source folder in the dialog

A summary dialog reports files processed, skipped, and time taken. Detailed per-file progress is written to the ExtendScript console (`$.writeln`).

## Configuration

Edit the `CONFIG` block at the top of `batch_resize.jsx`:

```javascript
var CONFIG = {
    targets: [
        { name: "hero",      width: 1920 },
        { name: "card",      width: 800  },
        { name: "thumbnail", width: 200  }
    ],
    jpegQuality: 72,      // Save-for-Web quality 0-100
    resolution: 72,       // output ppi
    sharpen: true,        // Unsharp Mask after each downscale
    sharpenAmount: 60,    // percent
    sharpenRadius: 0.8,   // pixels
    sharpenThreshold: 2   // levels
};
```

Add or remove targets freely — each gets its own subfolder.

## Robustness

- **Per-file error isolation** — a corrupt image logs a `SKIPPED` line and never halts the batch
- **Sharpening guarded** — if the Unsharp Mask Action Manager call is unavailable on your Photoshop version, resizing/exporting continues
- **Docs always closed** — `try/finally` guarantees no memory leak even on errors
- **Dialogs suppressed** — `app.displayDialogs = DialogModes.NO` prevents profile-mismatch popups mid-batch

## Testing without Photoshop

`tests/mock_run.js` stubs the entire Photoshop DOM (app, Folder, File, ActionDescriptor, executeAction, ...) in Node.js and executes the real script end-to-end:

```bash
node tests/mock_run.js
```

12 checks verify: progressive proportional resizing (4000x2000 → 1920x960 → 800x400 → 200x100), portrait images never upscaled, 9 exports at quality 72, categorized subfolder creation, Unsharp Mask invocation before every export, corrupt-file isolation (processed 3 / skipped 1), progress logging, and document cleanup.

## Extending

1. PNG output per target (`ExportOptionsSaveForWeb` + `SaveDocumentType.PNG`)
2. Watermark stamping before export (Action Manager text layer)
3. Recursive subfolder scanning
4. CSV manifest of outputs (name, sizes, dimensions)
