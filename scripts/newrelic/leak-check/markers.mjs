// Fake personal and medical data, none of which may ever appear in what leaves for New Relic
export const MARKERS = [
    'Quentinelle Brassempouy',
    'schizophrenie-paranoide',
    'quentinelle.brassempouy@example.fr',
    '0611223344',
    '203.0.113.77',
    'tok3nSecr3tAbcdefGhijkl0987654321',
];

/** Each way a marker could be written in a request: as it is, URL-encoded, in JSON, in parts. */
export function forms(marker) {
    const parts = marker.split(/[\s@.-]+/).filter((part) => part.length >= 6);
    return [...new Set([marker, encodeURIComponent(marker), JSON.stringify(marker).slice(1, -1), ...parts])];
}
