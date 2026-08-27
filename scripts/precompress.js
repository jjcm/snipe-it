#!/usr/bin/env node
/**
 * Generate .br and .gz siblings for the built static assets so the web server
 * can serve max-compression encodings without compressing on every request.
 * Runs automatically after `npm run production` (see package.json), and can be
 * run on its own with `node scripts/precompress.js`.
 *
 * Uses only the Node standard library (zlib) — no extra dependencies.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..', 'public');
const DIRS = ['css/dist', 'js/dist', 'css/webfonts'];
const EXTENSIONS = new Set(['.css', '.js', '.svg', '.json', '.ttf', '.eot', '.ico']);

/** @returns {string[]} every compressible file under the given directory */
function walk(dir) {
    if (!fs.existsSync(dir)) {
        return [];
    }
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            out.push(...walk(full));
        } else if (EXTENSIONS.has(path.extname(entry.name))) {
            out.push(full);
        }
    }
    return out;
}

let written = 0;
for (const dir of DIRS) {
    for (const file of walk(path.join(ROOT, dir))) {
        const source = fs.readFileSync(file);
        const brotli = zlib.brotliCompressSync(source, {
            params: {
                [zlib.constants.BROTLI_PARAM_QUALITY]: zlib.constants.BROTLI_MAX_QUALITY,
                [zlib.constants.BROTLI_PARAM_SIZE_HINT]: source.length,
            },
        });
        const gzip = zlib.gzipSync(source, { level: zlib.constants.Z_BEST_COMPRESSION });
        if (brotli.length < source.length) {
            fs.writeFileSync(file + '.br', brotli);
        }
        if (gzip.length < source.length) {
            fs.writeFileSync(file + '.gz', gzip);
        }
        written += 1;
    }
}
console.log(`precompress: processed ${written} assets`);
