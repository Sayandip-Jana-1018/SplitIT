import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/**
 * Sends the server's source maps along with its functions, so that an error report can name the
 * real file and line (src/lib/errorReports/server.ts). Next.js writes a map beside every built
 * file but doesn't count it among the files a route needs, and its own setting for adding files
 * (outputFileTracingIncludes) is read before the maps exist. So, right after compiling, each
 * route's list (`route.js.nft.json`) is given the maps of the built files already on it.
 *
 * The maps also carry a copy of every source file, nine tenths of their size and of no use for
 * finding a line; it is taken out.
 */
export async function shipServerMaps(distDir) {
    const files = (await readdir(join(distDir, 'server'), { recursive: true })).map((file) => join(distDir, 'server', file));

    const maps = files.filter((file) => file.endsWith('.js.map'));
    await inTurn(maps, async (file) => {
        await writeFile(file, JSON.stringify(withoutSources(JSON.parse(await readFile(file, 'utf8')))));
    });

    const shipped = new Set();
    await inTurn(files.filter((file) => file.endsWith('.nft.json')), async (list) => {
        const trace = JSON.parse(await readFile(list, 'utf8'));
        const theirs = trace.files.filter((file) => file.endsWith('.js') && file.includes('chunks/')).map((file) => `${file}.map`);
        const there = [];
        for (const map of theirs) {
            const path = join(dirname(list), map);
            if (!(await stat(path).catch(() => null))) continue;
            there.push(map);
            shipped.add(path);
        }
        await writeFile(list, JSON.stringify({ ...trace, files: [...new Set([...trace.files, ...there])] }));
    });
    return { maps: maps.length, shipped: shipped.size };
}

/** A map without its copies of the source. A map can hold others, one for each part of the file. */
export function withoutSources(map) {
    const rest = { ...map };
    delete rest.sourcesContent;
    return rest.sections
        ? { ...rest, sections: rest.sections.map((section) => (section.map ? { ...section, map: withoutSources(section.map) } : section)) }
        : rest;
}

/** Sixteen at a time: hundreds of files at once is more than some systems allow open. */
async function inTurn(items, work) {
    for (let from = 0; from < items.length; from += 16) await Promise.all(items.slice(from, from + 16).map(work));
}
