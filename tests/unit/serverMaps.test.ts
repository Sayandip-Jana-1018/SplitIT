import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { shipServerMaps, withoutSources } from '../../scripts/lib/serverMaps.mjs';

let dist = '';
afterEach(() => { if (dist) rmSync(dist, { recursive: true }); dist = ''; });

describe('sending the server’s source maps along', () => {
    it('gives each route the maps of its own files, and only those that exist', async () => {
        dist = mkdtempSync(join(tmpdir(), 'maps-'));
        mkdirSync(join(dist, 'server', 'chunks'), { recursive: true });
        mkdirSync(join(dist, 'server', 'app', 'api', 'me'), { recursive: true });
        const map = { version: 3, sources: ['a.ts'], sourcesContent: ['const secret = 1;'], mappings: 'AAAA' };
        writeFileSync(join(dist, 'server', 'chunks', 'a.js.map'), JSON.stringify(map));
        writeFileSync(join(dist, 'server', 'chunks', 'other.js.map'), JSON.stringify(map));
        const list = join(dist, 'server', 'app', 'api', 'me', 'route.js.nft.json');
        writeFileSync(list, JSON.stringify({ version: 1, files: ['../../../chunks/a.js', '../../../chunks/no-map.js', '../../../../node_modules/x/index.js'] }));

        expect(await shipServerMaps(dist)).toEqual({ maps: 2, shipped: 1 });
        await shipServerMaps(dist);
        expect(JSON.parse(readFileSync(list, 'utf8'))).toEqual({
            version: 1,
            files: ['../../../chunks/a.js', '../../../chunks/no-map.js', '../../../../node_modules/x/index.js', '../../../chunks/a.js.map'],
        });
        expect(readFileSync(join(dist, 'server', 'chunks', 'a.js.map'), 'utf8')).not.toContain('secret');
    });

    it('takes the source out of every part of a map', () => {
        expect(withoutSources({ version: 3, sections: [{ offset: { line: 0, column: 0 }, map: { version: 3, sources: ['a.ts'], sourcesContent: ['x'], mappings: 'A' } }] }))
            .toEqual({ version: 3, sections: [{ offset: { line: 0, column: 0 }, map: { version: 3, sources: ['a.ts'], mappings: 'A' } }] });
    });
});
