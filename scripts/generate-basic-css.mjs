#!/usr/bin/env node
/**
 * Generate resources/assets/css/basic.css: the subset of the main stylesheet
 * bundle that the unauthenticated (basic layout) pages actually use.
 *
 * The login / password-reset / error pages paint a tiny fraction of the full
 * all.css bundle, but the whole bundle is render-blocking on the entry page.
 * This script drives the real pages in headless Chromium (Playwright is
 * already a dev dependency for the screenshotter) with CSS coverage enabled —
 * light and dark themes, error states, and the interactive toggles — then
 * rebuilds the used rules through PostCSS so nested contexts like @media
 * blocks survive, and appends the hover/focus/placeholder variants of used
 * selectors that coverage cannot observe.
 *
 * webpack.mix.js compiles the output to public/css/dist/basic.css, which
 * layouts/basic.blade.php loads instead of all.css.
 *
 * Regenerate against a running instance whenever the basic-layout views or
 * the source stylesheets change:
 *
 *   BASE_URL=http://127.0.0.1:8080 node scripts/generate-basic-css.mjs
 */
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
import postcss from 'postcss';

const BASE_URL = (process.env.BASE_URL || 'http://127.0.0.1:8080').replace(/\/$/, '');
const OUT = new URL('../resources/assets/css/basic.css', import.meta.url).pathname;

/** Pages whose styling basic.css must cover. */
const PAGES = ['/login', '/password/reset', '/page-that-does-not-exist'];

const STATE_PSEUDOS = /::?(hover|focus|active|focus-visible|focus-within|placeholder|-moz-focusring|-webkit-input-placeholder|-moz-placeholder|-ms-input-placeholder)/;

async function collect(colorScheme, covered) {
    const browser = await chromium.launch();
    const context = await browser.newContext({ colorScheme });

    for (const path of PAGES) {
        const page = await context.newPage();
        // resetOnNavigation:false — the login flow below navigates (failed
        // submit) and the first document's coverage must survive it.
        await page.coverage.startCSSCoverage({ resetOnNavigation: false });
        await page.goto(BASE_URL + path, { waitUntil: 'networkidle' });

        // Exercise the states reachable on each page so their rules count
        // as used: a failed login submit for the alert/notification styles,
        // then the password-reveal toggle (eye -> eye-slash) on the reloaded
        // page. Chrome discards a document's usage ranges when it navigates
        // away, so all interactions must happen on the final document.
        if (path === '/login') {
            await page.fill('#username', 'coverage-probe').catch(() => {});
            await page.fill('#password-field', 'wrong-password').catch(() => {});
            await Promise.all([
                page.waitForURL('**/login', { waitUntil: 'networkidle' }),
                page.click('#submit', { timeout: 5000 }),
            ]).catch(() => {});
            await page.click('.toggle-password', { timeout: 5000, force: true }).catch(() => {});
            await page.click('.toggle-password', { timeout: 5000, force: true }).catch(() => {});
            await page.waitForTimeout(250);
        }
        if (path === '/password/reset') {
            await page.click('#show').catch(() => {});
        }

        for (const entry of await page.coverage.stopCSSCoverage()) {
            if (!entry.url.includes('/css/dist/')) {
                continue;
            }
            const record = covered.get(entry.url) || { text: entry.text, ranges: [] };
            record.ranges.push(...entry.ranges);
            covered.set(entry.url, record);
        }
        await page.close();
    }

    await browser.close();
}

function mergeRanges(ranges) {
    const sorted = [...ranges].sort((a, b) => a.start - b.start);
    const merged = [];
    for (const range of sorted) {
        const last = merged[merged.length - 1];
        if (last && range.start <= last.end) {
            last.end = Math.max(last.end, range.end);
        } else {
            merged.push({ ...range });
        }
    }
    return merged;
}

/** Absolute [start, end) character offsets of a postcss node. */
function nodeRange(node) {
    return [node.source.start.offset, node.source.end.offset + 1];
}

function overlaps(ranges, start, end) {
    return ranges.some((r) => r.start < end && start < r.end);
}

/**
 * Keep a rule when coverage saw it used, or when it is the
 * hover/focus/placeholder variant of a selector coverage saw used (those
 * states never fire in a scripted run). Walks the tree so rules keep their
 * @media / @supports wrappers; at-rules that end up empty are dropped.
 */
function filterStylesheet(text, ranges) {
    const root = postcss.parse(text);
    const usedSelectors = new Set();

    root.walkRules((rule) => {
        const [start, end] = nodeRange(rule);
        if (overlaps(ranges, start, end)) {
            for (const sel of rule.selectors) {
                usedSelectors.add(sel.trim());
            }
        }
    });

    root.walkRules((rule) => {
        const [start, end] = nodeRange(rule);
        if (overlaps(ranges, start, end)) {
            return;
        }
        if (STATE_PSEUDOS.test(rule.selector)) {
            const kept = rule.selectors.filter((sel) => {
                const base = sel.replace(new RegExp(STATE_PSEUDOS.source, 'g'), '').trim();
                return base !== '' && usedSelectors.has(base);
            });
            if (kept.length > 0) {
                rule.selector = kept.join(',');
                return;
            }
        }
        rule.remove();
    });

    // @font-face and @keyframes have no matching semantics for coverage;
    // keep them only when something retained references them.
    const output = () => root.toResult().css;
    let css = output();
    root.walkAtRules((at) => {
        if (at.name === 'font-face') {
            const family = /font-family:\s*(["']?)([^;"']+)\1/.exec(at.toString());
            if (!family || !css.includes(family[2])) {
                at.remove();
            }
        } else if (at.name === 'keyframes' || at.name.endsWith('-keyframes')) {
            if (!css.includes(at.params)) {
                at.remove();
            }
        } else if ((at.name === 'media' || at.name === 'supports') && at.nodes && at.nodes.length === 0) {
            at.remove();
        }
    });
    css = output();
    return css;
}

const covered = new Map();
await collect('light', covered);
await collect('dark', covered);

let used = '';
for (const [, record] of covered) {
    used += filterStylesheet(record.text, mergeRanges(record.ranges)) + '\n';
}

const output =
    '/* Generated by scripts/generate-basic-css.mjs — do not edit by hand.\n' +
    ' * Subset of the main stylesheet bundle used by the unauthenticated\n' +
    ' * (basic layout) pages. See the script header for how to regenerate. */\n' +
    used;

writeFileSync(OUT, output);
console.log(`basic.css: ${(output.length / 1024).toFixed(1)}KB from ${covered.size} stylesheet(s)`);
