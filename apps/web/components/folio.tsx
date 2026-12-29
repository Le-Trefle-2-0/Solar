import {FOLIO_SIZE, folioSvg, type FolioPose} from "@/lib/folio";

/** Folio, the mascot (lib/folio.ts). Decorative: the text beside it says what it means. */
export function Folio({pose, className, width}: {pose: FolioPose; className?: string; width?: number}) {
    return (
        <svg xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${FOLIO_SIZE} ${FOLIO_SIZE}`} className={className} width={width}
             aria-hidden="true" focusable="false"
             // The bubble stands apart from the light background and from the dark one
             dangerouslySetInnerHTML={{__html: folioSvg(pose, {bubble: "#DDE6DA"})}}/>
    );
}
