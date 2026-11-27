const express = require('express');
const multer = require('multer');
const sharp = require('sharp');
const archiver = require('archiver');
const path = require('path');

const app = express();
const port = process.env.PORT || 3000;

const MAX_FILE_SIZE = 25 * 1024 * 1024; // 25MB
const MAX_FILES = 20;

const storage = multer.memoryStorage();
const upload = multer({
    storage,
    limits: {
        fileSize: MAX_FILE_SIZE,
        files: MAX_FILES,
    },
});

app.use(express.static('public'));

// Helper function to perform conversion based on format
async function convertImage(buffer, format) {
    const sharpInstance = sharp(buffer);
    switch (format) {
        case 'png':
            return sharpInstance.png().toBuffer();
        case 'webp':
            return sharpInstance.webp({ quality: 80 }).toBuffer();
        case 'gif':
            return sharpInstance.gif().toBuffer();
        case 'tiff':
            return sharpInstance.tiff({ quality: 80 }).toBuffer();
        default:
            throw new Error('Unsupported format');
    }
}

// Map formats to their content types
const contentTypes = {
    png: 'image/png',
    webp: 'image/webp',
    gif: 'image/gif',
    tiff: 'image/tiff',
};

app.post('/convert-single', upload.single('image'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded.' });

    const targetFormat = req.body.format;
    if (!targetFormat || !contentTypes[targetFormat]) {
        return res.status(400).json({ error: 'Invalid target format specified.' });
    }

    try {
        const outputBuffer = await convertImage(req.file.buffer, targetFormat);
        res.set('Content-Type', contentTypes[targetFormat]);
        res.send(outputBuffer);
    } catch (err) {
        console.error('Failed to convert file:', err);
        res.status(500).json({ error: 'Failed to convert the image.' });
    }
});

app.post('/convert-and-zip', upload.array('images', MAX_FILES), async (req, res) => {
    if (!req.files || req.files.length === 0) {
        return res.status(400).json({ error: 'No files were uploaded.' });
    }

    const targetFormat = req.body.format;
    if (!targetFormat || !contentTypes[targetFormat]) {
        return res.status(400).json({ error: 'Invalid target format specified.' });
    }

    const convertedEntries = [];
    for (const file of req.files) {
        try {
            const originalName = path.parse(file.originalname).name;
            const outputFileName = `${originalName}.${targetFormat}`;
            const outputBuffer = await convertImage(file.buffer, targetFormat);
            convertedEntries.push({ name: outputFileName, buffer: outputBuffer });
        } catch (err) {
            console.error(`Failed to convert ${file.originalname}:`, err);
        }
    }

    if (convertedEntries.length === 0) {
        return res.status(500).json({ error: 'Failed to convert any of the uploaded images.' });
    }

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename=converted-images.zip');

    const archive = archiver('zip', { zlib: { level: 9 } });
    archive.on('error', (err) => {
        console.error('Archive error:', err);
        if (!res.headersSent) {
            res.status(500).json({ error: err.message });
        } else {
            res.end();
        }
    });
    archive.pipe(res);

    for (const entry of convertedEntries) {
        archive.append(entry.buffer, { name: entry.name });
    }

    await archive.finalize();
});

app.use((err, req, res, next) => {
    if (err instanceof multer.MulterError) {
        return res.status(400).json({ error: err.message });
    }
    return next(err);
});

app.listen(port, () => {
    console.log(`Server is running at http://localhost:${port}`);
});
