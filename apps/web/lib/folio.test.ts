import assert from "node:assert/strict";
import {test} from "node:test";
import {FOLIO_POSES, folioSvg} from "@/lib/folio";

test("every pose is a self-contained drawing", () => {
    for (const pose of FOLIO_POSES) {
        const svg = folioSvg(pose);
        assert.doesNotMatch(svg, /undefined|NaN|var\(|class=|id=/, pose);
        assert.equal((svg.match(/<g[ >]/g) ?? []).length, (svg.match(/<\/g>/g) ?? []).length, pose);
    }
    assert.equal(new Set(FOLIO_POSES.map(p => folioSvg(p))).size, FOLIO_POSES.length);
});
