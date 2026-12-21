"use client";

import React, {useState} from "react";
import {Download, ImageOff} from "lucide-react";
import {Dialog, DialogContent, DialogDescription, DialogTitle} from "@/components/ui/dialog";
import {getApiBase} from "@/lib/api";
import type {MessageAttachment} from "@/lib/interface";
import {cn} from "@/lib/utils";

/** The address of an attachment: the API's, signed (the path comes with the message) */
export const attachmentSrc = (a: Pick<MessageAttachment, "url">) => /^https?:/.test(a.url) ? a.url : `${getApiBase()}${a.url}`;

/** Shown at most this high in the conversation; the whole image opens on a click */
const MAX_HEIGHT = 320;

function size(bytes: number) {
    return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} Ko` : `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} Mo`;
}

/** The images of a message, under its text (as on Discord), each opening in full on a click */
export function MessageAttachments({attachments}: {attachments: MessageAttachment[]}) {
    const [open, setOpen] = useState<MessageAttachment | null>(null);
    const [failed, setFailed] = useState<Set<string>>(() => new Set());
    const single = attachments.length === 1;

    return (
        <>
            <div className={cn("mt-1 grid gap-1.5 max-w-md", single ? "grid-cols-1" : "grid-cols-2")}>
                {attachments.map(a => {
                    // Its place kept while it loads, from its size: the conversation does not jump
                    const ratio = a.width && a.height ? a.width / a.height : null;
                    if (failed.has(a.id)) {
                        return (
                            <div key={a.id} className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm text-muted-foreground">
                                <ImageOff className="size-4 shrink-0"/>
                                <span className="truncate">{a.name} : image indisponible, rechargez la conversation</span>
                            </div>
                        );
                    }
                    return (
                        <button
                            key={a.id}
                            type="button"
                            onClick={() => setOpen(a)}
                            className="group relative block overflow-hidden rounded-lg border bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            style={single && ratio ? {aspectRatio: String(ratio), maxHeight: MAX_HEIGHT, maxWidth: ratio * MAX_HEIGHT} : undefined}
                            aria-label={`Ouvrir l'image ${a.name}`}
                        >
                            {/* eslint-disable-next-line @next/next/no-img-element -- signed address of the API, not optimised by Next */}
                            <img
                                src={attachmentSrc(a)}
                                alt={a.name}
                                loading="lazy"
                                decoding="async"
                                width={a.width ?? undefined}
                                height={a.height ?? undefined}
                                onError={() => setFailed(prev => new Set(prev).add(a.id))}
                                className={cn("block w-full object-cover transition group-hover:brightness-95", single ? "h-full object-contain" : "aspect-square")}
                                style={single ? {maxHeight: MAX_HEIGHT} : undefined}
                            />
                        </button>
                    );
                })}
            </div>
            <Dialog open={!!open} onOpenChange={o => !o && setOpen(null)}>
                <DialogContent className="max-w-[min(96vw,1200px)] sm:max-w-[min(96vw,1200px)] p-3">
                    <DialogTitle className="truncate pr-8 text-sm font-medium">{open?.name}</DialogTitle>
                    <DialogDescription className="sr-only">Image envoyée dans la conversation</DialogDescription>
                    {open && (
                        <>
                            {/* eslint-disable-next-line @next/next/no-img-element -- as above */}
                            <img src={attachmentSrc(open)} alt={open.name} className="mx-auto max-h-[80vh] w-auto rounded-md object-contain"/>
                            <div className="flex items-center justify-between text-xs text-muted-foreground">
                                <span>{open.width && open.height ? `${open.width} × ${open.height} · ` : ""}{size(open.size)}</span>
                                <a href={attachmentSrc(open)} download={open.name} target="_blank" rel="noopener noreferrer"
                                   className="inline-flex items-center gap-1 underline-offset-2 hover:underline">
                                    <Download className="size-3.5"/> Télécharger
                                </a>
                            </div>
                        </>
                    )}
                </DialogContent>
            </Dialog>
        </>
    );
}
