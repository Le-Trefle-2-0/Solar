"use client";

import {useEffect, useId, useLayoutEffect, useMemo, useRef, useState} from "react";
import {ChevronDown, Link2} from "lucide-react";
import {type LinkPreview, loadLinkPreview, previewableLinks} from "@/lib/link-preview";
import {cn} from "@/lib/utils";

/**
 * Under a message of a team chat: what its links lead to, on one line each so that the conversation
 * stays easy to read; a click unfolds the summary and the picture. Asked once the message is near
 * the screen. `onShown`: the message just grew (the chat stays at its end if it was there).
 */
export function LinkPreviews({content, onShown}: { content: string; onShown?: () => void }) {
    const links = useMemo(() => previewableLinks(content, typeof window === "undefined" ? "" : window.location.host), [content]);
    return links.map(url => <Preview key={url} url={url} onShown={onShown}/>);
}

function Preview({url, onShown}: { url: string; onShown?: () => void }) {
    const place = useRef<HTMLDivElement>(null);
    const [preview, setPreview] = useState<LinkPreview | null>(null);
    const [open, setOpen] = useState(false);
    const card = useRef<HTMLDivElement>(null);
    const detailsId = useId();

    useEffect(() => {
        const element = place.current;
        if (!element) return;
        let active = true;
        const observer = new IntersectionObserver(entries => {
            if (!entries.some(e => e.isIntersecting)) return;
            observer.disconnect();
            void loadLinkPreview(url).then(p => active && setPreview(p));
        }, {rootMargin: "300px"});
        observer.observe(element);
        return () => {
            active = false;
            observer.disconnect();
        };
    }, [url]);

    const shown = useRef(onShown);
    useEffect(() => {
        shown.current = onShown;
    });
    useLayoutEffect(() => {
        if (preview) shown.current?.();
    }, [preview]);
    // Unfolded at the bottom of the conversation: brought into view
    useLayoutEffect(() => {
        if (open) card.current?.scrollIntoView({block: "nearest"});
    }, [open]);

    if (!preview) return <div ref={place} className="h-px"/>;
    const {image, imageWidth, imageHeight, description, site, title} = preview;
    const picture = image && imageWidth && imageHeight ? {src: image, width: imageWidth, height: imageHeight} : null;
    const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
    const line = "flex min-h-10 w-full items-center gap-2 rounded-md px-2 py-1 text-left transition-colors hover:bg-accent";
    const summary = (
        <>
            {picture ? (
                // eslint-disable-next-line @next/next/no-img-element -- a small image given inline by the API
                <img src={picture.src} alt="" width={32} height={32} decoding="async" className="size-8 shrink-0 rounded object-cover"/>
            ) : <Link2 aria-hidden className="size-4 shrink-0 text-muted-foreground"/>}
            <span className="min-w-0 flex-1">
                <span className={cn("font-medium text-foreground", open || (!description && !picture) ? "line-clamp-2" : "block truncate")}>{title}</span>
                <span className="block truncate text-xs text-muted-foreground">{site}</span>
            </span>
        </>
    );
    return (
        <div ref={card} data-slot="link-preview"
             className="mt-1 w-full max-w-md whitespace-normal rounded-md border-l-2 border-l-main text-sm">
            {description || picture ? (
                <button type="button" aria-expanded={open} aria-controls={open ? detailsId : undefined}
                        onClick={() => setOpen(o => !o)} className={cn(line, focusRing)}>
                    {summary}
                    <ChevronDown aria-hidden className={cn("size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", open && "rotate-180")}/>
                </button>
            ) : (
                // Nothing more to unfold: straight to the page
                <a href={url} target="_blank" rel="noopener noreferrer" className={cn(line, focusRing)}>{summary}</a>
            )}
            {open && (
                <a id={detailsId} href={url} target="_blank" rel="noopener noreferrer" aria-label={`Ouvrir ${title}`}
                   className={cn("block rounded-md px-2 pb-2 pt-1", focusRing)}>
                    {description && <span className="line-clamp-4 text-muted-foreground">{description}</span>}
                    {picture && (
                        // eslint-disable-next-line @next/next/no-img-element -- a small image given inline by the API
                        <img src={picture.src} alt="" width={picture.width} height={picture.height} decoding="async"
                             // Its room is kept before it is decoded: the message does not grow a second time
                             style={{width: Math.min(picture.width, Math.round(256 * picture.width / picture.height)), aspectRatio: `${picture.width} / ${picture.height}`}}
                             className="mt-2 h-auto max-w-full rounded-md"/>
                    )}
                </a>
            )}
        </div>
    );
}
