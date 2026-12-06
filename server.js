const express = require('express');
const path = require('path');

const app = express();
const port = process.env.PORT || 3000;
const publicDir = path.join(__dirname, 'public');

const IMMUTABLE_ASSETS = /\.(css|js|png|jpe?g|webp|gif|svg|ico|woff2?)$/i;
const NO_CACHE_FILES = /\.(html|xml|txt)$/i;

const CSP_POLICY = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://pagead2.googlesyndication.com https://googleads.g.doubleclick.net https://ep2.adtrafficquality.google https://www.google.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https:",
    "connect-src 'self' https://www.google-analytics.com https://region1.google-analytics.com https://pagead2.googlesyndication.com https://googleads.g.doubleclick.net https://ep1.adtrafficquality.google https://ep2.adtrafficquality.google",
    "frame-src https://googleads.g.doubleclick.net https://tpc.googlesyndication.com https://www.google.com https://ep2.adtrafficquality.google",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'self'",
].join('; ');

// Security headers for all responses
app.use((req, res, next) => {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Content-Security-Policy', CSP_POLICY);
    next();
});

app.get('/guide', (req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    res.sendFile(path.join(publicDir, 'guide.html'));
});

// Static assets with proper cache headers
app.use(express.static(publicDir, {
    setHeaders: (res, filePath) => {
        if (IMMUTABLE_ASSETS.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (NO_CACHE_FILES.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
        }
    },
}));

// Custom 404 handler with proper title and status
app.use((req, res) => {
    res.status(404).type('html').send(`<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>404 - Page Not Found | JPG Converter</title>
    <meta name="robots" content="noindex">
    <link rel="stylesheet" href="/style.css">
</head>
<body>
    <main class="page-content">
        <div class="main-column">
            <div class="container">
                <div class="intro-text">
                    <h1>404 - Page Not Found</h1>
                    <p>The page you requested does not exist on JPG Converter.</p>
                </div>
                <p><a class="action-button convert-btn" href="/">Back to JPG Converter</a></p>
            </div>
        </div>
    </main>
</body>
</html>`);
});

app.listen(port, () => {
    console.log(`Server is running at http://localhost:${port}`);
});
