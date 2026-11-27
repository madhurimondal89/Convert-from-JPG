document.addEventListener('DOMContentLoaded', () => {
    const MAX_FILES = 20;
    const MAX_FILE_SIZE = 25 * 1024 * 1024; // 25MB per file

    // DOM Element References
    const dropZone = document.getElementById('drop-zone');
    const fileInput = document.getElementById('file-input');
    const uploadFeedback = document.getElementById('upload-feedback');
    const controlsArea = document.getElementById('controls-area');
    const formatSelect = document.getElementById('format-select');
    const qualityControl = document.getElementById('quality-control');
    const qualitySlider = document.getElementById('quality-slider');
    const qualityValue = document.getElementById('quality-value');
    const convertAllBtn = document.getElementById('convert-all-btn');
    const fileListSection = document.getElementById('file-list-section');
    const previewContainer = document.getElementById('preview-container');
    const footerActions = document.getElementById('footer-actions');
    const downloadAllBtn = document.getElementById('download-all-btn');
    const clearAllBtn = document.getElementById('clear-all-btn');
    const template = document.getElementById('file-preview-template');

    const filesMap = new Map();

    // --- Event Listeners Setup ---
    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName =>
        dropZone.addEventListener(eventName, preventDefaults, false)
    );
    ['dragenter', 'dragover'].forEach(eventName =>
        dropZone.addEventListener(eventName, () => dropZone.classList.add('drag-over'), false)
    );
    ['dragleave', 'drop'].forEach(eventName =>
        dropZone.addEventListener(eventName, () => dropZone.classList.remove('drag-over'), false)
    );
    dropZone.addEventListener('drop', handleDrop, false);
    dropZone.addEventListener('click', () => fileInput.click());
    dropZone.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            fileInput.click();
        }
    });
    fileInput.addEventListener('change', (e) => {
        handleFiles(e.target.files);
        fileInput.value = '';
    });
    formatSelect.addEventListener('change', handleFormatChange);
    qualitySlider.addEventListener('input', handleQualityInput);
    convertAllBtn.addEventListener('click', convertAllFiles);
    clearAllBtn.addEventListener('click', clearAllFiles);
    downloadAllBtn.addEventListener('click', downloadAllAsZip);

    // --- Helpers ---
    function preventDefaults(e) {
        e.preventDefault();
        e.stopPropagation();
    }

    function handleDrop(e) {
        handleFiles(e.dataTransfer.files);
    }

    function isJpgFile(file) {
        if (file.type === 'image/jpeg' || file.type === 'image/jpg') return true;
        return /\.(jpe?g)$/i.test(file.name);
    }

    function formatFileSize(bytes) {
        if (bytes < 1024 * 1024) {
            return `${Math.max(1, Math.round(bytes / 1024))} KB`;
        }
        return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
    }

    function showFeedback(message, isInfo = false) {
        if (!message) {
            uploadFeedback.textContent = '';
            uploadFeedback.classList.add('hidden');
            uploadFeedback.classList.remove('is-info');
            return;
        }
        uploadFeedback.textContent = message;
        uploadFeedback.classList.remove('hidden');
        uploadFeedback.classList.toggle('is-info', isInfo);
    }

    function revokeItemUrl(fileData) {
        if (fileData && fileData.objectUrl) {
            URL.revokeObjectURL(fileData.objectUrl);
            fileData.objectUrl = null;
        }
    }

    // --- Client-Side Image Encoders (100% Browser) ---
    function loadImage(file) {
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(file);
            const img = new Image();
            img.onload = () => {
                URL.revokeObjectURL(url);
                resolve(img);
            };
            img.onerror = (err) => {
                URL.revokeObjectURL(url);
                reject(err);
            };
            img.src = url;
        });
    }

    function canvasToBlob(canvas, mimeType, quality) {
        return new Promise((resolve, reject) => {
            canvas.toBlob(
                (blob) => {
                    if (blob) resolve(blob);
                    else reject(new Error(`Browser could not encode ${mimeType}`));
                },
                mimeType,
                quality
            );
        });
    }

    // Pure-JS Baseline Uncompressed RGBA TIFF Encoder
    function encodeTiffFromImageData(imageData) {
        const width = imageData.width;
        const height = imageData.height;
        const rgba = imageData.data;
        const pixelByteCount = rgba.length;

        const headerSize = 8;
        const ifdEntryCount = 12;
        const ifdSize = 2 + ifdEntryCount * 12 + 4;
        const extraDataSize = 8 + 8 + 8; // BitsPerSample (8 bytes) + XRes (8) + YRes (8)
        const pixelOffset = headerSize + ifdSize + extraDataSize;

        const buffer = new ArrayBuffer(pixelOffset + pixelByteCount);
        const view = new DataView(buffer);
        const bytes = new Uint8Array(buffer);

        // TIFF Header (Little-Endian)
        view.setUint16(0, 0x4949, false); // "II"
        view.setUint16(2, 42, true);
        view.setUint32(4, headerSize, true);

        const bpsOffset = headerSize + ifdSize;
        const xResOffset = bpsOffset + 8;
        const yResOffset = xResOffset + 8;

        let offset = headerSize;
        view.setUint16(offset, ifdEntryCount, true);
        offset += 2;

        function writeTag(tag, type, count, value) {
            view.setUint16(offset, tag, true);
            view.setUint16(offset + 2, type, true);
            view.setUint32(offset + 4, count, true);
            view.setUint32(offset + 8, value, true);
            offset += 12;
        }

        writeTag(256, 4, 1, width);            // ImageWidth
        writeTag(257, 4, 1, height);           // ImageLength
        writeTag(258, 3, 4, bpsOffset);        // BitsPerSample (8,8,8,8)
        writeTag(259, 3, 1, 1);                // Compression = None
        writeTag(262, 3, 1, 2);                // PhotometricInterpretation = RGB
        writeTag(273, 4, 1, pixelOffset);      // StripOffsets
        writeTag(277, 3, 1, 4);                // SamplesPerPixel = 4
        writeTag(278, 4, 1, height);           // RowsPerStrip
        writeTag(279, 4, 1, pixelByteCount);   // StripByteCounts
        writeTag(282, 5, 1, xResOffset);       // XResolution
        writeTag(283, 5, 1, yResOffset);       // YResolution
        writeTag(296, 3, 1, 2);                // ResolutionUnit = inch

        view.setUint32(offset, 0, true); // Next IFD = 0

        // BitsPerSample: 8, 8, 8, 8
        view.setUint16(bpsOffset, 8, true);
        view.setUint16(bpsOffset + 2, 8, true);
        view.setUint16(bpsOffset + 4, 8, true);
        view.setUint16(bpsOffset + 6, 8, true);

        // XResolution & YResolution: 72/1
        view.setUint32(xResOffset, 72, true);
        view.setUint32(xResOffset + 4, 1, true);
        view.setUint32(yResOffset, 72, true);
        view.setUint32(yResOffset + 4, 1, true);

        bytes.set(rgba, pixelOffset);
        return new Blob([buffer], { type: 'image/tiff' });
    }

    // Pure-JS GIF89a Encoder (3-3-2 RGB 256-color palette + LZW)
    function encodeGifFromImageData(imageData) {
        const width = imageData.width;
        const height = imageData.height;
        const rgba = imageData.data;
        const pixelCount = width * height;

        // Quantize RGBA -> 3-3-2 RGB index (0..255)
        const indices = new Uint8Array(pixelCount);
        for (let i = 0, p = 0; i < pixelCount; i++, p += 4) {
            const r = rgba[p] >> 5;
            const g = rgba[p + 1] >> 5;
            const b = rgba[p + 2] >> 6;
            indices[i] = (r << 5) | (g << 2) | b;
        }

        const out = [];
        const pushStr = (s) => { for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i)); };
        const pushU16 = (v) => { out.push(v & 0xff, (v >> 8) & 0xff); };

        // Header & Logical Screen Descriptor
        pushStr('GIF89a');
        pushU16(width);
        pushU16(height);
        out.push(0xf7, 0, 0); // Global Color Table (256 colors), 8-bit color res

        // Global Color Table (256 x 3 bytes)
        for (let idx = 0; idx < 256; idx++) {
            const r = ((idx >> 5) & 7) * 36;
            const g = ((idx >> 2) & 7) * 36;
            const b = (idx & 3) * 85;
            out.push(r, g, b);
        }

        // Image Descriptor
        out.push(0x2c);
        pushU16(0);
        pushU16(0);
        pushU16(width);
        pushU16(height);
        out.push(0); // No local color table

        // LZW Image Data
        const minCodeSize = 8;
        out.push(minCodeSize);

        const clearCode = 1 << minCodeSize;
        const eoiCode = clearCode + 1;
        const subBlock = [];
        let bitBuf = 0;
        let bitCount = 0;

        const flushSubBlock = () => {
            if (subBlock.length > 0) {
                out.push(subBlock.length);
                for (let i = 0; i < subBlock.length; i++) out.push(subBlock[i]);
                subBlock.length = 0;
            }
        };

        const writeCode = (code, bits) => {
            bitBuf |= code << bitCount;
            bitCount += bits;
            while (bitCount >= 8) {
                subBlock.push(bitBuf & 0xff);
                if (subBlock.length === 255) flushSubBlock();
                bitBuf >>= 8;
                bitCount -= 8;
            }
        };

        let codeSize = minCodeSize + 1;
        let nextCode = eoiCode + 1;
        let dict = new Int32Array(4096 * 256).fill(-1);

        const resetDict = () => {
            dict.fill(-1);
            nextCode = eoiCode + 1;
            codeSize = minCodeSize + 1;
        };

        writeCode(clearCode, codeSize);
        let prefix = indices[0];

        for (let i = 1; i < pixelCount; i++) {
            const k = indices[i];
            const key = (prefix << 8) | k;
            if (dict[key] !== -1) {
                prefix = dict[key];
            } else {
                writeCode(prefix, codeSize);
                if (nextCode < 4096) {
                    dict[key] = nextCode++;
                    if (nextCode > (1 << codeSize) && codeSize < 12) {
                        codeSize++;
                    }
                } else {
                    writeCode(clearCode, codeSize);
                    resetDict();
                }
                prefix = k;
            }
        }

        writeCode(prefix, codeSize);
        writeCode(eoiCode, codeSize);
        if (bitCount > 0) {
            subBlock.push(bitBuf & 0xff);
        }
        flushSubBlock();
        out.push(0); // Block terminator
        out.push(0x3b); // GIF Trailer

        return new Blob([new Uint8Array(out)], { type: 'image/gif' });
    }

    async function convertImageInBrowser(file, targetFormat, qualityPercent = 85) {
        const img = await loadImage(file);
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;

        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);

        if (targetFormat === 'png') {
            return canvasToBlob(canvas, 'image/png');
        }
        if (targetFormat === 'webp') {
            return canvasToBlob(canvas, 'image/webp', qualityPercent / 100);
        }
        if (targetFormat === 'tiff') {
            const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            return encodeTiffFromImageData(imageData);
        }
        if (targetFormat === 'gif') {
            const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            return encodeGifFromImageData(imageData);
        }
        throw new Error('Unsupported format');
    }

    // Pure-JS Uncompressed ZIP Builder (100% Browser)
    const crcTable = (() => {
        const table = new Uint32Array(256);
        for (let n = 0; n < 256; n++) {
            let c = n;
            for (let k = 0; k < 8; k++) {
                c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
            }
            table[n] = c >>> 0;
        }
        return table;
    })();

    function crc32(bytes) {
        let c = 0xffffffff;
        for (let i = 0; i < bytes.length; i++) {
            c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
        }
        return (c ^ 0xffffffff) >>> 0;
    }

    async function createZipBlob(entries) {
        const encoder = new TextEncoder();
        const parts = [];
        const centralDir = [];
        let offset = 0;

        for (const entry of entries) {
            const nameBytes = encoder.encode(entry.name);
            const dataBytes = new Uint8Array(await entry.blob.arrayBuffer());
            const crc = crc32(dataBytes);
            const size = dataBytes.length;

            const localHeader = new ArrayBuffer(30 + nameBytes.length);
            const lv = new DataView(localHeader);
            lv.setUint32(0, 0x04034b50, true);
            lv.setUint16(4, 20, true);
            lv.setUint16(6, 0x0800, true); // UTF-8
            lv.setUint16(8, 0, true);      // Store (no compression)
            lv.setUint16(10, 0, true);
            lv.setUint16(12, 0, true);
            lv.setUint32(14, crc, true);
            lv.setUint32(18, size, true);
            lv.setUint32(22, size, true);
            lv.setUint16(26, nameBytes.length, true);
            lv.setUint16(28, 0, true);
            new Uint8Array(localHeader, 30).set(nameBytes);

            parts.push(localHeader, dataBytes);

            const cdHeader = new ArrayBuffer(46 + nameBytes.length);
            const cv = new DataView(cdHeader);
            cv.setUint32(0, 0x02014b50, true);
            cv.setUint16(4, 20, true);
            cv.setUint16(6, 20, true);
            cv.setUint16(8, 0x0800, true);
            cv.setUint16(10, 0, true);
            cv.setUint16(12, 0, true);
            cv.setUint16(14, 0, true);
            cv.setUint32(16, crc, true);
            cv.setUint32(20, size, true);
            cv.setUint32(24, size, true);
            cv.setUint16(28, nameBytes.length, true);
            cv.setUint16(30, 0, true);
            cv.setUint16(32, 0, true);
            cv.setUint16(34, 0, true);
            cv.setUint16(36, 0, true);
            cv.setUint32(38, 0, true);
            cv.setUint32(42, offset, true);
            new Uint8Array(cdHeader, 46).set(nameBytes);

            centralDir.push(cdHeader);
            offset += localHeader.byteLength + dataBytes.byteLength;
        }

        let cdSize = 0;
        for (const cd of centralDir) {
            parts.push(cd);
            cdSize += cd.byteLength;
        }

        const eocd = new ArrayBuffer(22);
        const ev = new DataView(eocd);
        ev.setUint32(0, 0x06054b50, true);
        ev.setUint16(4, 0, true);
        ev.setUint16(6, 0, true);
        ev.setUint16(8, entries.length, true);
        ev.setUint16(10, entries.length, true);
        ev.setUint32(12, cdSize, true);
        ev.setUint32(16, offset, true);
        ev.setUint16(20, 0, true);
        parts.push(eocd);

        return new Blob(parts, { type: 'application/zip' });
    }

    // --- Core UI Functions ---
    function handleFiles(files) {
        showFeedback('');
        const skippedReasons = [];

        for (const file of files) {
            if (filesMap.size >= MAX_FILES) {
                skippedReasons.push(`Maximum ${MAX_FILES} files allowed per batch.`);
                break;
            }
            if (!isJpgFile(file)) {
                skippedReasons.push(`${file.name} is not a JPG/JPEG file.`);
                continue;
            }
            if (file.size > MAX_FILE_SIZE) {
                skippedReasons.push(`${file.name} exceeds the 25MB limit.`);
                continue;
            }

            const fileId = `${file.name}-${file.lastModified}-${file.size}`;
            if (!filesMap.has(fileId)) {
                const chosenFormat = formatSelect.value;
                filesMap.set(fileId, {
                    file,
                    status: 'pending',
                    objectUrl: null,
                    blob: null,
                    targetFormat: chosenFormat,
                });
                createFilePreview(file, fileId, chosenFormat);
            }
        }

        if (skippedReasons.length > 0) {
            showFeedback(skippedReasons[0]);
        }
        updateUIState();
    }

    function createFilePreview(file, fileId, initialFormat) {
        const clone = template.content.cloneNode(true);
        const fileItem = clone.querySelector('.file-item');
        fileItem.dataset.id = fileId;

        const thumb = fileItem.querySelector('.thumbnail');
        const reader = new FileReader();
        reader.onload = () => {
            thumb.src = reader.result;
        };
        reader.readAsDataURL(file);

        fileItem.querySelector('.file-name').textContent = file.name;
        fileItem.querySelector('.file-size').textContent = formatFileSize(file.size);

        const itemFormatSelect = fileItem.querySelector('.item-format-select');
        itemFormatSelect.value = initialFormat;
        itemFormatSelect.addEventListener('change', (e) => {
            handleSingleFormatChange(fileId, e.target.value);
        });

        const removeBtn = fileItem.querySelector('.remove-file-btn');
        removeBtn.addEventListener('click', () => removeSingleFile(fileId));

        previewContainer.appendChild(clone);
    }

    function removeSingleFile(fileId) {
        const fileData = filesMap.get(fileId);
        if (fileData) {
            revokeItemUrl(fileData);
            filesMap.delete(fileId);
        }
        const fileItem = previewContainer.querySelector(`[data-id="${CSS.escape(fileId)}"]`);
        if (fileItem) fileItem.remove();
        if (filesMap.size === 0) {
            showFeedback('');
        }
        updateUIState();
    }

    function handleSingleFormatChange(fileId, newFormat) {
        const fileData = filesMap.get(fileId);
        if (!fileData) return;

        const wasConverted = fileData.status === 'success';
        revokeItemUrl(fileData);
        fileData.status = 'pending';
        fileData.blob = null;
        fileData.targetFormat = newFormat;

        const fileItem = previewContainer.querySelector(`[data-id="${CSS.escape(fileId)}"]`);
        if (fileItem) {
            const statusText = fileItem.querySelector('.file-status-text');
            const progressBarContainer = fileItem.querySelector('.progress-bar-container');
            const progressBarFill = fileItem.querySelector('.progress-bar-fill');
            const downloadBtn = fileItem.querySelector('.download-single-btn');
            const errorIcon = fileItem.querySelector('.error-icon');

            statusText.textContent = 'Waiting to convert';
            statusText.classList.remove('is-success', 'is-error');
            progressBarContainer.style.display = 'none';
            progressBarFill.style.transform = 'scaleX(0)';
            if (downloadBtn) downloadBtn.remove();
            if (errorIcon) errorIcon.remove();
        }

        if (wasConverted) {
            showFeedback(`Updated ${fileData.file.name} to ${newFormat.toUpperCase()}. Click Convert to re-process.`, true);
        }
        updateUIState();
    }

    function handleFormatChange() {
        const newFormat = formatSelect.value;

        filesMap.forEach((fileData, fileId) => {
            // Only update pending/error files; keep already-converted files intact
            if (fileData.status !== 'success') {
                fileData.targetFormat = newFormat;
                const fileItem = previewContainer.querySelector(`[data-id="${CSS.escape(fileId)}"]`);
                const itemSelect = fileItem && fileItem.querySelector('.item-format-select');
                if (itemSelect) itemSelect.value = newFormat;
            }
        });

        updateUIState();
    }

    function handleQualityInput() {
        const q = parseInt(qualitySlider.value, 10);
        qualityValue.textContent = `${q}%`;
    }

    async function convertAllFiles() {
        showFeedback('');
        convertAllBtn.disabled = true;
        const qualityPercent = parseInt(qualitySlider.value, 10);
        const convertBtnSpan = convertAllBtn.querySelector('span');
        convertBtnSpan.textContent = 'Converting...';

        const entriesToConvert = Array.from(filesMap.entries())
            .filter(([, data]) => data.status === 'pending' || data.status === 'error');

        for (const [fileId, data] of entriesToConvert) {
            const itemFormat = data.targetFormat || formatSelect.value;
            await convertSingleFile(fileId, data, itemFormat, qualityPercent);
        }

        convertAllBtn.disabled = false;
        convertBtnSpan.textContent = 'Convert';
        updateUIState();
    }

    async function convertSingleFile(fileId, fileData, targetFormat, qualityPercent) {
        const fileItem = previewContainer.querySelector(`[data-id="${CSS.escape(fileId)}"]`);
        if (!fileItem) return;

        const statusText = fileItem.querySelector('.file-status-text');
        const progressBarContainer = fileItem.querySelector('.progress-bar-container');
        const progressBarFill = fileItem.querySelector('.progress-bar-fill');
        const fileAction = fileItem.querySelector('.file-action');

        try {
            statusText.textContent = `Converting to ${targetFormat.toUpperCase()}...`;
            statusText.classList.remove('is-success', 'is-error');
            progressBarContainer.style.display = 'block';
            await new Promise(resolve => setTimeout(resolve, 20));
            progressBarFill.style.transform = 'scaleX(0.5)';

            const blob = await convertImageInBrowser(fileData.file, targetFormat, qualityPercent);
            revokeItemUrl(fileData);
            const url = URL.createObjectURL(blob);

            fileData.status = 'success';
            fileData.targetFormat = targetFormat;
            fileData.blob = blob;
            fileData.objectUrl = url;

            progressBarFill.style.transform = 'scaleX(1)';
            statusText.textContent = `${targetFormat.toUpperCase()} ready (${formatFileSize(blob.size)})`;
            statusText.classList.add('is-success');

            const oldDownload = fileAction.querySelector('.download-single-btn');
            if (oldDownload) oldDownload.remove();
            const oldError = fileAction.querySelector('.error-icon');
            if (oldError) oldError.remove();

            const baseName = fileData.file.name.replace(/\.[^/.]+$/, '');
            const downloadBtn = document.createElement('a');
            downloadBtn.href = url;
            downloadBtn.download = `${baseName}.${targetFormat}`;
            downloadBtn.className = 'download-single-btn';
            downloadBtn.textContent = 'Download';

            const removeBtn = fileAction.querySelector('.remove-file-btn');
            fileAction.insertBefore(downloadBtn, removeBtn);
        } catch (error) {
            fileData.status = 'error';
            progressBarContainer.style.display = 'none';
            progressBarFill.style.transform = 'scaleX(0)';
            statusText.textContent = 'Conversion failed';
            statusText.classList.add('is-error');

            const oldDownload = fileAction.querySelector('.download-single-btn');
            if (oldDownload) oldDownload.remove();
            const oldError = fileAction.querySelector('.error-icon');
            if (oldError) oldError.remove();

            const errorSpan = document.createElement('span');
            errorSpan.innerHTML = `<svg class="status-icon error-icon" aria-label="Conversion failed" xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>`;
            const removeBtn = fileAction.querySelector('.remove-file-btn');
            fileAction.insertBefore(errorSpan.firstElementChild, removeBtn);
        }
    }

    function clearAllFiles() {
        filesMap.forEach(revokeItemUrl);
        filesMap.clear();
        previewContainer.innerHTML = '';
        fileInput.value = '';
        showFeedback('');
        updateUIState();
    }

    async function downloadAllAsZip() {
        const entries = [];
        const usedNames = new Set();

        filesMap.forEach(data => {
            if (data.status === 'success' && data.blob) {
                const baseName = data.file.name.replace(/\.[^/.]+$/, '');
                let fileName = `${baseName}.${data.targetFormat}`;
                let counter = 1;
                while (usedNames.has(fileName)) {
                    fileName = `${baseName}-${counter++}.${data.targetFormat}`;
                }
                usedNames.add(fileName);
                entries.push({ name: fileName, blob: data.blob });
            }
        });

        if (entries.length === 0) return;

        downloadAllBtn.disabled = true;
        const originalLabel = downloadAllBtn.textContent;
        downloadAllBtn.textContent = 'Preparing ZIP...';

        try {
            const zipBlob = await createZipBlob(entries);
            const url = URL.createObjectURL(zipBlob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'converted-images.zip';
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
        } catch (error) {
            showFeedback('Could not create the ZIP archive. Please try downloading files individually.');
        } finally {
            downloadAllBtn.disabled = false;
            downloadAllBtn.textContent = originalLabel;
        }
    }

    function updateUIState() {
        const hasFiles = filesMap.size > 0;
        const hasWebpPending = Array.from(filesMap.values()).some(
            d => d.status !== 'success' && (d.targetFormat || formatSelect.value) === 'webp'
        );
        const isWebp = formatSelect.value === 'webp' || hasWebpPending;
        controlsArea.classList.toggle('hidden', !hasFiles);
        qualityControl.classList.toggle('hidden', !hasFiles || !isWebp);
        fileListSection.classList.toggle('hidden', !hasFiles);

        const hasPendingOrError = Array.from(filesMap.values()).some(
            d => d.status === 'pending' || d.status === 'error'
        );
        convertAllBtn.disabled = !hasFiles || !hasPendingOrError;

        const successfulConversions = Array.from(filesMap.values()).filter(
            d => d.status === 'success'
        ).length;
        footerActions.classList.toggle('hidden', !hasFiles);
        downloadAllBtn.classList.toggle('hidden', successfulConversions < 2);
    }
});
