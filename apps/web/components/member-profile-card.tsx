"use client";

import {type ReactNode, useState} from "react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import * as LucideIcons from "lucide-react";
import {Loader2, MessageSquare, UserCog} from "lucide-react";
import {toast} from "sonner";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {Avatar, AvatarFallback, AvatarImage} from "@/components/ui/avatar";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {memberProfileAction, type MemberProfile, openDirectMessageAction} from "@/app/actions/direct-messages";
import {directPath} from "@/lib/direct-channel";
import {cn} from "@/lib/utils";

/**
 * A member's card, as in Discord: their name, photo and roles, with a button to write to them.
 * Opens from their name in a channel's member list or on their messages. Loaded when opened.
 */
export function MemberProfileCard({userId, name, image, children, className, side = "left"}: {
    userId: string;
    name: string;
    image?: string | null;
    children: ReactNode;
    className?: string;
    side?: "left" | "right" | "top" | "bottom";
}) {
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const [profile, setProfile] = useState<MemberProfile | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [opening, setOpening] = useState(false);

    const onOpenChange = (next: boolean) => {
        setOpen(next);
        if (!next || profile) return;
        setError(null);
        void memberProfileAction(userId).then(
            res => (res.profile ? setProfile(res.profile) : setError(res.error ?? "Profil indisponible")),
            () => setError("Profil indisponible"),
        );
    };

    const writeTo = async () => {
        setOpening(true);
        try {
            const res = await openDirectMessageAction(userId);
            if (!res.channelId) throw new Error(res.error);
            setOpen(false);
            router.push(directPath(res.channelId));
        } catch (e) {
            toast.error((e as Error).message || "La conversation n'a pas pu être ouverte.");
        } finally {
            setOpening(false);
        }
    };

    const shown = profile ?? {name, image: image ?? null};
    return (
        <Popover open={open} onOpenChange={onOpenChange}>
            <PopoverTrigger asChild>
                <button type="button" aria-label={`Profil de ${name}`}
                        className={cn("text-left rounded-md cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", className)}>
                    {children}
                </button>
            </PopoverTrigger>
            <PopoverContent side={side} align="start" className="w-72 p-0 overflow-hidden">
                {profile?.banner
                    // eslint-disable-next-line @next/next/no-img-element -- a data URL, nothing to optimise
                    ? <img src={profile.banner} alt="" className="h-24 w-full object-cover"/>
                    : <div className="h-14 bg-primary/15"/>}
                <div className="px-4 pb-4 -mt-8 space-y-3">
                    <Avatar className="h-16 w-16 rounded-2xl border-4 border-popover">
                        <AvatarImage src={shown.image || ""} alt=""/>
                        <AvatarFallback className="rounded-2xl bg-primary text-primary-foreground text-lg font-bold">
                            {shown.name.slice(0, 2).toUpperCase()}
                        </AvatarFallback>
                    </Avatar>
                    <div>
                        <p className="text-lg font-semibold leading-tight break-words">{shown.name}</p>
                        {profile && (
                            <p className="text-xs text-muted-foreground">
                                Membre depuis {new Date(profile.memberSince).toLocaleDateString("fr-FR", {month: "long", year: "numeric"})}
                            </p>
                        )}
                    </div>
                    {error ? (
                        <p className="text-sm text-muted-foreground">{error}</p>
                    ) : !profile ? (
                        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Chargement du profil"/>
                    ) : (
                        <>
                            {profile.roles.length > 0 && (
                                <div className="flex flex-wrap gap-1.5" aria-label="Rôles">
                                    {profile.roles.map(r => {
                                        const Icon = r.icon ? (LucideIcons as any)[r.icon] as React.ComponentType<{className?: string}> | undefined : undefined;
                                        return (
                                            <Badge key={r.name} variant="secondary" className="gap-1 font-normal">
                                                {Icon && <Icon className="h-3 w-3" aria-hidden/>}
                                                {r.name}
                                            </Badge>
                                        );
                                    })}
                                </div>
                            )}
                            <div className="flex flex-col gap-2">
                                {!profile.isSelf && (
                                    <Button size="sm" onClick={writeTo} disabled={opening} className="gap-1.5">
                                        {opening ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden/> : <MessageSquare className="h-4 w-4" aria-hidden/>}
                                        Envoyer un message
                                    </Button>
                                )}
                                {profile.manageUrl && (
                                    <Button size="sm" variant="outline" asChild className="gap-1.5">
                                        <Link href={profile.manageUrl} onClick={() => setOpen(false)}>
                                            <UserCog className="h-4 w-4" aria-hidden/> Voir la fiche
                                        </Link>
                                    </Button>
                                )}
                            </div>
                        </>
                    )}
                </div>
            </PopoverContent>
        </Popover>
    );
}
