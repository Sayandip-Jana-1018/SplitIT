// What an APK holds, and two checks before it is published:
//
//   node scripts/checkApk.mjs app-release.apk "$ANDROID_HOME/build-tools/<version>/aapt2" raw/keep.xml
//
// - Size: the whole APK and the app's JavaScript each stay under a limit, so that the smaller app
//   of 21 December (77 MB before it) doesn't quietly grow back.
// - Pictures and fonts: the build drops resources it thinks nothing uses. Every one the JavaScript
//   names (raw/keep.xml, which the bundler writes) and every one of the home-screen widget must
//   still be there: a missing one would only show on a phone, as a blank.
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { globSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The most megabytes (millions of bytes, as the app and the download page count them). */
export const LIMITS = { apk: 40, javascript: 7.5 };

/** The files of a zip, from the index at its end: each name with its packed and its open size. */
export function zipFiles(zip) {
    const end = zip.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
    if (end < 0) throw new Error('not a zip file');
    const files = [];
    let at = zip.readUInt32LE(end + 16);
    for (let left = zip.readUInt16LE(end + 10); left > 0; left--) {
        const [name, extra, comment] = [28, 30, 32].map((field) => zip.readUInt16LE(at + field));
        files.push({ name: zip.toString('utf8', at + 46, at + 46 + name), packed: zip.readUInt32LE(at + 20), open: zip.readUInt32LE(at + 24) });
        at += 46 + name + extra + comment;
    }
    return files;
}

/** Which part of the app a file belongs to. */
export function partOf(name) {
    if (name.startsWith('lib/')) return 'Native code';
    if (name === 'assets/index.android.bundle') return 'JavaScript';
    if (name.endsWith('.dex')) return 'Kotlin and Java';
    if (name.startsWith('res/') || name === 'resources.arsc') return 'Pictures, fonts and texts';
    if (/^assets\/mlkit/.test(name)) return 'Scanner models';
    return 'The rest';
}

/** Names like drawable/icon that keep.xml asks for. */
export const keptBy = (keepXml) => [...keepXml.matchAll(/@((?:drawable|raw)\/\w+)/g)].map((match) => match[1]);

/** The wanted resources that `aapt2 dump resources` doesn't show with a file or value of their own. */
export function missingFrom(dump, wanted) {
    const present = new Set([...dump.matchAll(/^\s*resource 0x[0-9a-f]+ (\w+\/[\w.]+).*\n\s+\(/gm)].map((match) => match[1]));
    return wanted.filter((name) => !present.has(name));
}

const megabytes = (bytes) => (bytes / 1e6).toFixed(1);

function main([apkPath, aapt2, keepPath]) {
    const apk = readFileSync(apkPath);
    const files = zipFiles(apk);
    const parts = new Map();
    for (const { name, packed, open } of files) {
        const sum = parts.get(partOf(name)) ?? { packed: 0, open: 0 };
        parts.set(partOf(name), { packed: sum.packed + packed, open: sum.open + open });
    }
    const rows = [...parts].sort((a, b) => b[1].packed - a[1].packed).map(([part, { packed, open }]) => `| ${part} | ${megabytes(packed)} | ${megabytes(open)} |`);
    console.log(`The APK is ${megabytes(apk.length)} MB (${files.length} files).\n\n| Part | In the download, MB | Unpacked, MB |\n| --- | ---: | ---: |\n${rows.join('\n')}\n`);
    console.log(`Biggest files: ${files.sort((a, b) => b.packed - a.packed).slice(0, 12).map(({ name, packed }) => `${basename(name)} ${megabytes(packed)}`).join(', ')}`);

    const widget = globSync('modules/home-widget/android/src/main/res/{drawable,drawable-nodpi,layout,xml}/*').map((path) => path.replaceAll('\\', '/').replace(/^.*\/res\/(\w+)(?:-\w+)?\/(\w+)\..*$/, '$1/$2'));
    const wanted = [...new Set([...keptBy(readFileSync(keepPath, 'utf8')), ...widget, 'drawable/notification_icon'])];
    const missing = missingFrom(execFileSync(aapt2, ['dump', 'resources', apkPath], { encoding: 'utf8', maxBuffer: 1 << 28 }), wanted);

    const problems = [];
    if (apk.length > LIMITS.apk * 1e6) problems.push(`The APK is ${megabytes(apk.length)} MB, over its limit of ${LIMITS.apk}.`);
    const javascript = parts.get('JavaScript')?.open ?? 0;
    if (javascript > LIMITS.javascript * 1e6) problems.push(`The JavaScript is ${megabytes(javascript)} MB, over its limit of ${LIMITS.javascript}.`);
    if (missing.length) problems.push(`Missing from the APK: ${missing.join(', ')}.`);
    if (wanted.length < 20) problems.push(`Only ${wanted.length} pictures and fonts to look for: the list isn't complete.`);
    for (const problem of problems) console.log(`::error::${problem}`);
    if (!problems.length) console.log(`\nAll ${wanted.length} pictures and fonts are in it.`);
    process.exitCode = problems.length ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
