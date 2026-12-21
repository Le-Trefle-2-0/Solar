"use client";

import {useState} from "react";
import Link from "next/link";
import {Activity, Check, Map as MapIcon, Settings, Sparkles} from "lucide-react";
import {STATUS_PAGE_URL} from "@/lib/status-page";
import {toast} from "sonner";
import {Avatar, AvatarFallback, AvatarImage} from "@/components/ui/avatar";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select";
import {SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar} from "@/components/ui/sidebar";
import {ProfileCardView} from "@/components/member-profile-card";
import {useSession} from "@/lib/auth-client";
import {memberProfileAction, type MemberProfile} from "@/app/actions/direct-messages";
import {setPresenceAction} from "@/app/actions/presence";
import {
    DEFAULT_PRESENCE_MINUTES,
    PRESENCE_DURATIONS,
    PRESENCE_STATUSES,
    presenceLook,
    presenceUntilLabel,
    type PresenceStatus,
} from "@/lib/presence";
import {loadOwnQuiet, loadPresences, presenceOf, setPresence, useNow, useOwnQuiet, usePresences} from "@/lib/presence-store";
import {cn} from "@/lib/utils";

/**
 * The account area at the bottom of the sidebar, as on Discord: photo with the status dot, pseudo
 * and status. A click opens one's own profile card with the status to choose (for a while, up to
 * 24 h at most); the gear opens the settings, where one also signs out.
 */
export function UserButton({className}: { className?: string }) {
    const {data: session} = useSession();
    const {isMobile, state: sidebarState} = useSidebar();
    const presences = usePresences();
    const now = useNow();
    const [open, setOpen] = useState(false);
    const [profile, setProfile] = useState<MemberProfile | null>(null);
    const [profileError, setProfileError] = useState<string | null>(null);
    const [duration, setDuration] = useState<string>(String(DEFAULT_PRESENCE_MINUTES));
    const [saving, setSaving] = useState<PresenceStatus | null>(null);
    const quiet = useOwnQuiet(session?.user.id ?? "");

    if (!session) return null;

    const user = session.user;
    // What other members see: the pseudo, never the full name nor the e-mail (kept in Paramètres)
    const shownName = (user as {displayUsername?: string | null}).displayUsername || user.name;
    const presence = presenceOf(presences, user.id, now);
    const look = presenceLook(presence.status);
    const until = presenceUntilLabel(presence.until, now);

    const onOpenChange = (next: boolean) => {
        setOpen(next);
        if (!next) return;
        // Loaded at each opening: the photo, banner or roles may have changed
        setProfileError(null);
        void memberProfileAction(user.id).then(
            res => (res.profile ? setProfile(res.profile) : setProfileError(res.error ?? "Profil indisponible")),
            () => setProfileError("Profil indisponible"),
        );
    };

    const choose = async (status: PresenceStatus, chosenDuration = duration) => {
        setSaving(status);
        try {
            const minutes = Number(chosenDuration);
            const res = await setPresenceAction({status, minutes});
            if (!res.presence) throw new Error(res.error);
            setPresence(user.id, res.presence);
            // Back from Ne pas déranger during quiet hours: the schedule's status comes back
            if (status === "online") void loadPresences(true);
            void loadOwnQuiet();
        } catch {
            toast.error("Le statut n'a pas pu être changé.");
        } finally {
            setSaving(null);
        }
    };

    return (
        <SidebarMenu className={className}>
            <SidebarMenuItem className="flex items-center gap-1 rounded-lg bg-sidebar-accent p-1">
                <Popover open={open} onOpenChange={onOpenChange}>
                    <PopoverTrigger asChild>
                        <SidebarMenuButton
                            size="lg"
                            aria-label={`${shownName}, ${look.label}${until ? ` ${until}` : ""} : votre profil et votre statut`}
                            className="min-w-0 flex-1 data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground hover:bg-sidebar-foreground/5 transition-colors"
                        >
                            <span className="relative shrink-0">
                                <Avatar className="h-8 w-8 rounded-full">
                                    <AvatarImage src={user.image || ""} alt=""/>
                                    <AvatarFallback className="rounded-full bg-primary text-primary-foreground font-bold">
                                        {shownName?.slice(0, 2).toUpperCase() || "US"}
                                    </AvatarFallback>
                                </Avatar>
                                <span aria-hidden className={cn("absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full ring-2 ring-sidebar", look.dot)}/>
                            </span>
                            <div className="grid flex-1 text-left text-sm leading-tight">
                                <span className="truncate font-semibold">{shownName}</span>
                                <span className="truncate text-xs text-muted-foreground">{look.label}</span>
                            </div>
                        </SidebarMenuButton>
                    </PopoverTrigger>
                    <PopoverContent side={isMobile ? "top" : "right"} align="end" sideOffset={8}
                                    className="w-72 overflow-hidden p-0">
                        <ProfileCardView name={shownName} image={user.image} profile={profile} error={profileError}
                                         presence={presence}>
                            <div className="space-y-2 rounded-lg border bg-muted/40 p-2">
                                <div className="flex items-baseline justify-between gap-2 px-1">
                                    <p id="presence-label" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Statut</p>
                                    {until && <p className="text-xs text-muted-foreground">{until}</p>}
                                </div>
                                <div role="radiogroup" aria-labelledby="presence-label" className="flex flex-col">
                                    {PRESENCE_STATUSES.map(s => {
                                        const current = presence.status === s.value;
                                        return (
                                            <button key={s.value} type="button" role="radio" aria-checked={current}
                                                    disabled={saving !== null}
                                                    onClick={() => void choose(s.value)}
                                                    className="flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60">
                                                <span aria-hidden className={cn("h-2.5 w-2.5 shrink-0 rounded-full", s.dot)}/>
                                                <span className="flex-1">{s.label}</span>
                                                {current && <Check className="h-4 w-4 text-muted-foreground" aria-hidden/>}
                                            </button>
                                        );
                                    })}
                                </div>
                                {(quiet.reason === "quietHours" || quiet.reason === "dayOff") && (
                                    <p className="px-1 text-xs text-muted-foreground">
                                        {quiet.reason === "quietHours" ? "Heures calmes" : "Jour de repos"}
                                        {quiet.until ? ` ${presenceUntilLabel(quiet.until, now)}` : ""} :{" "}
                                        <Link href="/app/settings?section=rest" onClick={() => setOpen(false)} className="underline underline-offset-2">
                                            Paramètres › Repos
                                        </Link>
                                    </p>
                                )}
                                {/* Absent and Ne pas déranger: for a while, then online again */}
                                <div className="space-y-1 px-1 pt-1">
                                    <label htmlFor="presence-duration" className="text-xs text-muted-foreground">
                                        Durée pour « Absent » et « Ne pas déranger »
                                    </label>
                                    <Select value={duration} disabled={saving !== null}
                                            onValueChange={(value) => {
                                                setDuration(value);
                                                // Already away: the new duration applies from now
                                                if (presence.status !== "online") void choose(presence.status, value);
                                            }}>
                                        <SelectTrigger id="presence-duration" className="h-8 w-full text-sm">
                                            <SelectValue/>
                                        </SelectTrigger>
                                        <SelectContent>
                                            {PRESENCE_DURATIONS.map(d => (
                                                <SelectItem key={d.minutes} value={String(d.minutes)}>
                                                    {d.label}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                            </div>
                            {/* The sidebar folded to icons hides the gear: the settings from here then */}
                            {sidebarState === "collapsed" && !isMobile && (
                                <Link href="/app/settings" onClick={() => setOpen(false)}
                                      className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                                    <Settings className="h-4 w-4 text-muted-foreground" aria-hidden/> Paramètres
                                </Link>
                            )}
                            {/* What changed, and what is coming (changelog/, GitHub's milestones) */}
                            <Link href="/app/nouveautes" onClick={() => setOpen(false)}
                                  className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                                <Sparkles className="h-4 w-4 text-muted-foreground" aria-hidden/> Nouveautés
                            </Link>
                            <Link href="/app/feuille-de-route" onClick={() => setOpen(false)}
                                  className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                                <MapIcon className="h-4 w-4 text-muted-foreground" aria-hidden/> Feuille de route
                            </Link>
                            {/* « Est-ce que c'est moi ou c'est Solar ? » */}
                            {STATUS_PAGE_URL && (
                                <a href={STATUS_PAGE_URL} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)}
                                   className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                                    <Activity className="h-4 w-4 text-muted-foreground" aria-hidden/> État de Solar
                                </a>
                            )}
                        </ProfileCardView>
                    </PopoverContent>
                </Popover>
                <Link href="/app/settings" title="Paramètres" aria-label="Paramètres"
                      className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-sidebar-foreground/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring group-data-[collapsible=icon]:hidden">
                    <Settings className="size-4" aria-hidden/>
                </Link>
            </SidebarMenuItem>
        </SidebarMenu>
    );
}
