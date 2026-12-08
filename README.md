# Folio Scan

Folio Scan is a mobile-first document scanner that runs entirely in the browser. Open the rear camera or import a photo, adjust its four corners, enhance it, arrange pages and save one PDF. The distribution contains the app, the two browser libraries, installation icons and an optional end-to-end test. There is no build step, CDN, API key, account or backend.

## Run locally

1. Extract the ZIP. Open a terminal in the extracted folder containing `index.html`.
2. Start a static HTTP server with Python 3.

   ```sh
   python3 -m http.server 8000 --bind 127.0.0.1
   ```

   On Windows, use `py -m http.server 8000 --bind 127.0.0.1`.
3. Open [http://localhost:8000/](http://localhost:8000/) in a current browser. Allow camera access when you tap **Open camera**, or choose **Upload photo**.
4. Wait for **Offline ready** on the first visit. The service worker has then cached the app, OpenCV, its embedded WebAssembly and pdf-lib. Switch off the network and reload to try offline capture and export.
5. For a physical phone, open an HTTPS deployment on the phone. On a phone, `localhost` refers to the phone itself. An ordinary HTTP address pointing at a laptop on the LAN cannot provide the secure context needed for camera access and service workers.

Use a web server even for a local test. Opening the HTML directly from a file manager cannot run the PWA's module and service-worker workflow. [Camera requirements](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia) · [Service workers](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API)

## Deploy for free with GitHub Pages

1. Create a public GitHub repository.
2. Put the **contents** of the extracted `folio-scan` folder in the repository root and commit them to `main`. The root should directly contain `index.html`, `sw.js`, `js/`, `vendor/` and `icons/`.
3. In the repository, open **Settings → Pages → Build and deployment**. Under **Source**, choose **Deploy from a branch**.
4. Select **main** and **/(root)**, then **Save**. Wait for the Pages deployment to finish and open the HTTPS URL shown in Settings. Relative module, worker, icon and manifest URLs also work under a project subdirectory.
5. Open the URL once on each device and wait for **Offline ready**. On Android Chrome, select the browser's install or Add to Home screen command. On iPhone, open the URL in Safari, choose **Share → Add to Home Screen** and enable **Open as Web App** if offered.

When releasing a changed version, increment `VERSION` in `sw.js`, update its asset list for new runtime files, and deploy the files together. Close other tabs running the old version so the waiting service worker can activate. Never put private scan images in the deployment repository. [GitHub Pages publishing](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) · [Install on iPhone](https://support.apple.com/guide/iphone/iphea86e5236/ios)

## Architecture and source map

| File | Responsibility |
| --- | --- |
| `index.html`, `styles.css` | Responsive scanner shell, camera stage, touch controls, page tray, dialogs and bottom toolbar |
| `app.js` | Camera → Crop → Enhance → Pages → Save navigation, working document, preview scheduling, saved library and export actions |
| `js/camera.js` | Rear-camera preference, video capture, switching, capability-based torch, gallery fallback and track cleanup |
| `js/crop.js` | Normalized corner handles, SVG outline, magnifier, keyboard adjustments and convexity enforcement |
| `js/imaging.js` | Image decoding, size limits, worker lifecycle, image-buffer transfer and normalized geometry validation |
| `vision-worker.js` | OpenCV grayscale, blur, Canny, contour approximation, homography, perspective warp and pixel filters |
| `js/export.js` | JPEG compression, PDF assembly, native file picker, Web Share and direct downloads |
| `js/store.js` | IndexedDB transactions, draft revision checks, immutable source photos, saved snapshots and unused-photo cleanup |
| `js/icons.js`, `icons/` | Interface icons and PNG install icons for regular, maskable and Apple home screens |
| `manifest.json`, `sw.js` | Installation, directory-scoped offline cache and offline navigation |
| `vendor/` | Pinned browser distributions and accompanying licenses |
| `tests/browser_smoke.py` | Optional reproducible browser tests with generated photos, a virtual camera and PDF inspection |

**Capture and editing.** A captured or decoded image is normalized to an upright JPEG with a maximum long edge of 3,200 pixels. The app commits the original and a pending-detection marker before it searches for edges. OpenCV runs in a dedicated worker. It finds the largest qualifying convex four-point contour, then stores its corners as fractions of the source width and height. Manual edits retain those normalized coordinates. The largest pair of opposing edge lengths determines each rectified dimension. Lower-resolution previews keep dragging and filter adjustments responsive, while exports use the stored source photo.

**Storage.** IndexedDB has three stores. The current draft holds page order, asset references, crop geometry, filters, adjustments, selection, current step and PDF settings. The assets store holds immutable image blobs. Each saved document holds an editable snapshot, a cover thumbnail and the actual exported PDF bytes. Serialized transactions and a draft revision check protect against stale writes from another tab. Photos referenced by a saved version survive edits to its working draft. The app reports a failed autosave and allows export from memory when possible.

**Saving.** In **Save**, enter a name or keep the local-time default `Scan_YYYY-MM-DD_HHmm`. The app prepares one PDF from the current ordered pages before enabling **Save PDF**. Its estimate is the prepared file's byte count, rounded for display. The same blob goes to the chosen destination and to My Scans. Changing compression or paper size regenerates it. Changing the name reuses it.

| Preset | Maximum output long edge | JPEG quality |
| --- | ---: | ---: |
| High quality | 3,200 px | 0.92 |
| Medium | 2,000 px | 0.78 |
| Small | 1,250 px | 0.52 |

Auto paper uses each corrected scan's aspect ratio and a nominal 200 DPI. A4 and US Letter center each image on the selected paper, preserving its aspect ratio and choosing portrait or landscape per page. Compression changes embedded image resolution while keeping the physical page dimensions stable.

## Using the scanner

1. **Camera.** Use **Open camera → Capture page** or **Upload photo**. **Switch** cycles available cameras. A supported continuous torch appears as **Flash**. The app releases the camera when leaving this screen or going into the background.
2. **Crop.** Drag any handle. The loupe displays the source pixels around the selected corner. **Reset** restores the detected outline, or the inset rectangle when detection found no boundary. With a keyboard, focus a handle and use arrows. Hold Shift for a larger movement.
3. **Enhance.** Choose Original, Grayscale, Black & White or Magic Color. Adjust brightness, contrast and shadow reduction. **Show before** displays the same rectified page without adjustments. **Done** opens Pages.
4. **Pages.** Select a thumbnail to edit it. Drag a thumbnail onto another to reorder, or use **Earlier** and **Later**. **Retake** replaces that page in its existing position after a successful capture or import. Choose **JPG** or **PNG** for a full-resolution page image. **Add page** keeps building the same document.
5. **Save.** Set the name, compression and paper. **Save PDF** opens the native share sheet on touch devices that support sharing PDF files, uses a native save picker where supported, and falls back to a download. **Download** always requests a browser download. **Share** is available when the browser can share PDF files.
6. **My Scans.** Each entry shows the cover, filename, date, file size and page count. **Open** restores its editable snapshot. **Rename** changes future export filenames. **Re-export**, **Download** and **Share** use the stored PDF. To change export settings, open the document and visit Save. Exporting the opened document updates its existing entry. **New scan** starts a separate document.

A picker cancellation leaves the working draft in place. A completed browser download request or share handoff also keeps the PDF in My Scans when local storage succeeds. The browser cannot confirm which destination the user ultimately selected in another app. If a download opens a PDF preview on iOS, use the preview's share menu and choose **Save to Files**. Drive or WhatsApp availability depends on the installed share destinations. [File picker](https://developer.mozilla.org/en-US/docs/Web/API/Window/showSaveFilePicker) · [File sharing](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/share)

## Acceptance checklist

Use a high-contrast, skewed page, a blank image, and two different documents. Run the device checks in Android Chrome and iPhone Safari, including standalone mode.

| Feature | Exercise | Expected result |
| --- | --- | --- |
| 1. Capture | Allow rear-camera access, capture a page, switch cameras, toggle torch if offered, then deny camera permission and try uploading a JPEG. | A real frame opens in Crop. Supported hardware toggles work. Permission denial and missing cameras offer a working upload path. |
| 2. Detection | Import the skewed page, then the blank image. | The first has four detected corners around the page. The blank frame displays the manual-adjustment message and a default rectangle. |
| 3. Manual crop | Drag each handle with touch and mouse, pull one past the image edge and toward its opposite corner, then reset. | The loupe tracks the drag, coordinates stay inside the photo, the polygon stays convex and Reset restores the initial corners. |
| 4. Perspective | Crop a photographed rectangle with unequal opposing edges. Export its JPG and compare the dimensions and straightness. | Horizontal and vertical page edges are rectified. Width and height follow the measured opposing edges, subject to the resolution cap. |
| 5. Enhancement | Cycle all four filters, move both sliders, enable shadow reduction and toggle Before/After. Return after a reload. | The preview updates, Before shows an unadjusted rectified scan, and the crop and adjustment settings survive the reload. |
| 6. Multiple pages | Add three distinct pages, reorder via drag and the buttons, retake the middle page, re-edit another, delete one and export. | The tray, page numbers and single resulting PDF contain the two remaining pages in exactly the displayed order. |
| 7. PDF settings | Export a detailed scan with all compression presets and Auto, A4 and Letter. Include portrait and landscape pages. | Compression changes embedded JPEG size. The PDF opens with the chosen paper dimensions and without clipped content. The estimate matches the delivered byte count at the displayed precision. |
| 8. Save and library | Choose a custom name, use Save PDF, Download and Share, cancel a picker once, and inspect the files. Reload, open My Scans, rename, re-export, share and delete. Also export a JPG and PNG. | Real files open under the expected names. Successful exports enter My Scans with accurate metadata. Canceling leaves the draft accessible. The renamed PDF re-exports with the original bytes. Exported images contain the edited page. |
| Offline and recovery | Start online and wait for Offline ready. Turn on airplane mode, close and reopen the app at the same URL, add another scan and save. | The app, worker, gallery/camera pipeline, draft, library and PDF generation work locally. Network-dependent share destinations may wait for connectivity. |

### Run the included automated checks

The app itself requires no test dependencies. For the optional test suite, use Python 3.10+ in the extracted project folder.

```sh
python3 -m pip install playwright pillow pypdf
python3 -m playwright install chromium
python3 tests/browser_smoke.py
```

On Linux, Playwright may also require `python3 -m playwright install --with-deps chromium`. To use an existing Chromium binary, set `CHROMIUM_BIN` to its absolute executable path. The script starts a temporary local server and creates an isolated browser profile and synthetic documents.

The suite checks capture through Chromium's virtual camera, automatic and fallback corners, touch and mouse dragging, loupe/reset, rectified image dimensions, all filters, adjustment comparison, multi-page editing, offline reload, JPEG/PNG downloads and actual PDF downloads. It parses the exported PDFs and checks page counts, orientation, page dimensions, image presence and compressed size. It also checks saved-document actions, picker cancellation, a real write to an origin-private file handle and a mobile file-share handoff. The OS picker, share sheet, switching and torch capability are simulated for those tests. Physical lenses, flashlight hardware, iPhone Safari, home-screen installation and receipt by a third-party share target require the device checklist above.

## Browser support and limitations

- The first visit downloads about 11 MB of uncompressed runtime assets. Keep the app open until **Offline ready**. Offline access and IndexedDB records belong to that browser, profile, site origin and app path. Clearing website data, storage pressure, private browsing or uninstalling may remove them. Keep exported copies of important scans.
- Recognition assumes one flat sheet with a visible perimeter. A low-contrast background, curved page, heavy glare or another large rectangle can produce a wrong or missing outline. The four handles and Reset support manual correction.
- Browsers expose different camera controls. Flash uses a continuous torch when advertised by the selected track. Device or browser restrictions can limit available cameras, effective resolution and format decoding. Use JPEG or PNG when a gallery format such as HEIC fails.
- Images are capped at 3,200 pixels on the long edge. Device memory, browser-imposed limits and free local storage determine practical batch size. PDF encoding processes one page at a time and holds the compressed PDF in memory. Preview downsampling can change fine details in adaptive thresholding.
- A4 and Letter use actual paper sizes. Auto uses nominal DPI because a photo alone cannot reliably determine a sheet's real-world dimensions. The PDF contains raster page images and has no searchable text layer.
- iOS uses the share sheet or browser download where file-system pickers are unavailable. PDF creation finishes before the export button is enabled so the picker/share call runs inside a fresh user gesture. Safari may give a home-screen installation a separate storage context; export important drafts before changing how you launch the app. Reopen the camera after returning from the background.

## Three suggested improvements

1. **Searchable PDF output.** Add an optional on-device OCR worker and write a positioned, selectable text layer over each page.
2. **Opt-in encrypted backup and sync.** Sync versioned document snapshots and immutable photo assets, with explicit conflict handling across devices.
3. **Capture assistance.** Add low-resolution live corner tracking, blur/glare checks and an automatic shutter after the outline stays stable.

## Third-party components

The app ships with its pinned runtime dependencies. No package installation is needed to scan or export.

| Bundled file | Version / distribution | SHA-256 |
| --- | --- | --- |
| `vendor/opencv.js` | OpenCV 4.10.0, distributed by `@techstark/opencv-js@4.10.0-release.1`, with embedded WASM | `19b46167b59efbef9cc3836264b0b657110833e4b1df84282004b8b3141c048d` |
| `vendor/pdf-lib.min.js` | pdf-lib 1.17.1 browser UMD distribution | `0f9a5cad07941f0826586c94e089d89b918c46e5c17cf2d5a3c6f666e3bc694f` |

The accompanying license files are in `vendor/`. Upstream source and distribution information are available from [OpenCV](https://github.com/opencv/opencv/tree/4.10.0), [the OpenCV.js package](https://www.npmjs.com/package/@techstark/opencv-js/v/4.10.0-release.1) and [pdf-lib](https://github.com/Hopding/pdf-lib/tree/v1.17.1).
