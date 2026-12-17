"use client";

import React, {useCallback, useEffect, useRef, useState} from "react";
import {ImagePlus, Loader2, X} from "lucide-react";
import {toast} from "sonner";
import {Button} from "@/components/ui/button";
import {apiFetch} from "@/lib/api";
import type {MessageAttachment} from "@/lib/interface";
import {cn} from "@/lib/utils";

/** As the API (apps/api/src/lib/attachments.ts) */
export const ATTACHMENT_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENTS = 4;

export interface AttachmentDraft {
    key: string;
    name: string;
    /** The image as picked, shown until sent (the API shows an upload only once its message is sent) */
    preview: string;
    uploaded?: MessageAttachment;
    failed?: boolean;
}

const REFUSALS: Record<string, string> = {
    unsupported_type: "n'est pas une image JPEG, PNG, WebP ou GIF",
    not_an_image: "n'a pas pu être lue comme une image",
    too_large: "dépasse 10 Mo",
    too_many_uploads: "n'a pas été envoyée : trop d'images envoyées ces dernières heures",
};

/**
 * The images added to the message being written: each is uploaded as soon as it is picked (so
 * sending is quick), then sent with the message by its id.
 */
export function useAttachmentDrafts(enabled: boolean) {
    const [drafts, setDrafts] = useState<AttachmentDraft[]>([]);
    const draftsRef = useRef(drafts);
    useEffect(() => {
        draftsRef.current = drafts;
    }, [drafts]);

    // The previews' memory is given back when the component goes
    useEffect(() => () => draftsRef.current.forEach(d => URL.revokeObjectURL(d.preview)), []);

    const add = useCallback((files: Iterable<File>) => {
        if (!enabled) return;
        const list = [...files];
        if (!list.length) return;
        const room = MAX_ATTACHMENTS - draftsRef.current.length;
        if (room <= 0) {
            toast.error(`${MAX_ATTACHMENTS} images au plus par message.`);
            return;
        }
        if (list.length > room) toast.warning(`${MAX_ATTACHMENTS} images au plus par message : ${list.length - room} non ajoutée${list.length - room > 1 ? "s" : ""}.`);
        for (const file of list.slice(0, room)) {
            const name = file.name || "image";
            if (!ATTACHMENT_TYPES.includes(file.type)) {
                toast.error(`« ${name} » ${REFUSALS.unsupported_type}.`, {description: "Seules les images peuvent être jointes à un message."});
                continue;
            }
            if (file.size > MAX_ATTACHMENT_BYTES) {
                toast.error(`« ${name} » ${REFUSALS.too_large}.`);
                continue;
            }
            const key = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
            const draft: AttachmentDraft = {key, name, preview: URL.createObjectURL(file)};
            setDrafts(prev => [...prev, draft]);
            const body = new FormData();
            body.append("file", file, name);
            apiFetch("/v1/attachments", {method: "POST", body})
                .then((res: {attachment: MessageAttachment}) => {
                    setDrafts(prev => prev.map(d => d.key === key ? {...d, uploaded: res.attachment} : d));
                })
                .catch((e: Error & {body?: {error?: string}}) => {
                    const why = REFUSALS[e.body?.error ?? ""] ?? "n'a pas pu être envoyée";
                    toast.error(`« ${name} » ${why}.`);
                    setDrafts(prev => {
                        const gone = prev.find(d => d.key === key);
                        if (gone) URL.revokeObjectURL(gone.preview);
                        return prev.filter(d => d.key !== key);
                    });
                });
        }
    }, [enabled]);

    const remove = useCallback((key: string) => {
        setDrafts(prev => {
            const gone = prev.find(d => d.key === key);
            if (gone) URL.revokeObjectURL(gone.preview);
            return prev.filter(d => d.key !== key);
        });
    }, []);

    /** Sent: the previews go (the message shows the stored images) */
    const clear = useCallback(() => {
        draftsRef.current.forEach(d => URL.revokeObjectURL(d.preview));
        setDrafts([]);
    }, []);

    return {
        drafts,
        add,
        remove,
        clear,
        uploading: drafts.some(d => !d.uploaded),
        ids: drafts.flatMap(d => d.uploaded ? [d.uploaded.id] : []),
    };
}

/** The images about to be sent, above the message box */
export function AttachmentDraftStrip({drafts, onRemove}: {drafts: AttachmentDraft[]; onRemove: (key: string) => void}) {
    if (!drafts.length) return null;
    return (
        <ul className="flex w-full flex-wrap gap-2" aria-label="Images jointes au message">
            {drafts.map(d => (
                <li key={d.key} className="relative">
                    {/* eslint-disable-next-line @next/next/no-img-element -- local preview (blob:) */}
                    <img src={d.preview} alt={d.name} className={cn("size-20 rounded-lg border object-cover", !d.uploaded && "opacity-60")}/>
                    {!d.uploaded && (
                        <Loader2 className="absolute left-1/2 top-1/2 size-5 -translate-x-1/2 -translate-y-1/2 animate-spin text-foreground" aria-label="Envoi de l'image…"/>
                    )}
                    <button type="button" onClick={() => onRemove(d.key)}
                            className="absolute -right-1.5 -top-1.5 rounded-full border bg-background p-0.5 shadow-sm hover:bg-muted"
                            aria-label={`Retirer ${d.name}`}>
                        <X className="size-3.5"/>
                    </button>
                </li>
            ))}
        </ul>
    );
}

/** The button that picks images from the device */
export function AttachButton({onFiles, disabled}: {onFiles: (files: File[]) => void; disabled?: boolean}) {
    const input = useRef<HTMLInputElement>(null);
    return (
        <>
            <input ref={input} type="file" accept={ATTACHMENT_TYPES.join(",")} multiple hidden
                   onChange={e => {
                       onFiles([...(e.target.files ?? [])]);
                       e.target.value = "";
                   }}/>
            <Button type="button" variant="ghost" size="icon" aria-label="Joindre une image" title="Joindre une image (ou la coller, la glisser ici)"
                    disabled={disabled} onClick={() => input.current?.click()}>
                <ImagePlus aria-hidden/>
            </Button>
        </>
    );
}
