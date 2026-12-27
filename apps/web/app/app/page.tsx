import Link from "next/link";
import {redirect} from "next/navigation";
import type {ComponentType, ReactNode} from "react";
import {
    AtSign,
    CalendarDays,
    CalendarPlus,
    CalendarRange,
    ChevronRight,
    CircleCheck,
    FileText,
    Gauge,
    Headphones,
    HeartHandshake,
    Hourglass,
    Mail,
    MessageSquareMore,
    MessagesSquare,
    Phone,
    Sparkles,
    Users,
    UsersRound,
} from "lucide-react";
import {constructMetadata} from "@/lib/metadata";
import {getAccess} from "@/lib/userPermissions";
import {type HomeData, type HomeNeed, type HomeShift, type HomeTodo, type HomeWeekEvent, loadHome} from "@/lib/home-data";
import {Button} from "@/components/ui/button";
import {Badge} from "@/components/ui/badge";
import {Avatar, AvatarFallback, AvatarImage} from "@/components/ui/avatar";
import {PermanencePresence} from "@/components/permanence-presence";
import {HomeLiveRefresh, PermanenceProgress} from "@/components/home/home-live";
import {RegisterButton, ShiftActions} from "@/components/home/home-actions";
import {changelogHighlights, latestChangelog} from "@/lib/changelog";
import {currentVersion} from "@/lib/versions";
import {cn} from "@/lib/utils";

export const metadata = constructMetadata({
    title: "Accueil",
    noIndex: true,
});

/**
 * The volunteer's home: first what is going on (the permanence, with whether they are in it and
 * who is there), then what waits for them (their écoutes, transmissions, mentions, messages), their
 * next permanences (to leave one), where help is needed (to join), the coming week, the latest
 * exchanges, their own figures, what is new in Solar and shortcuts. The planning has one way in, the header's button. One column on a phone, up to four on a wide screen (the sections flow like a
 * masonry). Read on the server, refreshed live (HomeLiveRefresh).
 */

// ---- Dates, in the association's time zone whatever the server's
const TZ = "Europe/Paris";
const dayKey = (d: Date) => d.toLocaleDateString("en-CA", {timeZone: TZ});
const time = (d: Date) => d.toLocaleTimeString("fr-FR", {timeZone: TZ, hour: "2-digit", minute: "2-digit"});
const hourOf = (d: Date) => Number(d.toLocaleTimeString("en-GB", {timeZone: TZ, hour: "2-digit", hour12: false}));

/** "Mercredi 3 décembre" */
function fullDate(d: Date): string {
    const label = d.toLocaleDateString("fr-FR", {timeZone: TZ, weekday: "long", day: "numeric", month: "long"});
    return label.charAt(0).toUpperCase() + label.slice(1);
}

function dayLabel(d: Date, now: Date): string {
    if (dayKey(d) === dayKey(now)) return "Aujourd'hui";
    if (dayKey(d) === dayKey(new Date(now.getTime() + 86_400_000))) return "Demain";
    return fullDate(d);
}

const span = (start: Date, end: Date) => `${time(start)} – ${time(end)}`;

function relative(d: Date, now: Date): string {
    const minutes = Math.round((d.getTime() - now.getTime()) / 60_000);
    if (minutes < 60) return `dans ${Math.max(1, minutes)} min`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `dans ${hours} h`;
    const days = Math.round(hours / 24);
    return `dans ${days} jour${days > 1 ? "s" : ""}`;
}

const initials = (name: string) => name.slice(0, 2).toUpperCase();

export default async function Home() {
    const access = await getAccess();
    if (!access) redirect("/auth/sign-in");
    const data = await loadHome(access);
    const {now} = data;
    const evening = hourOf(now) >= 18 || hourOf(now) < 5;
    const intro = summary(data);
    const news = latestChangelog(currentVersion());
    const highlights = news ? changelogHighlights(news.markdown, 4) : [];
    // The sentence before the first section, if there is one
    const newsIntro = news?.markdown.split("\n").find(l => l.trim())?.match(/^[^#\-*].*/)?.[0];

    return (
        <div className="mx-auto w-full max-w-6xl px-4 pb-12 pt-4 sm:px-6 sm:pt-6 lg:px-8 2xl:max-w-[1760px] 3xl:max-w-[2800px] 3xl:px-12">
            <HomeLiveRefresh/>

            {/* Who and where; the sidebar's button takes the start of the first line */}
            <header className="mb-5 flex flex-wrap items-end gap-x-6 gap-y-3 pl-10 sm:mb-6 md:pl-8">
                <div className="min-w-0 flex-1">
                    <p className="text-sm text-muted-foreground">{fullDate(now)}</p>
                    <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
                        {evening ? "Bonsoir" : "Bonjour"}{data.name ? ` ${data.name}` : ""}
                    </h1>
                    {intro && <p className="mt-1 text-muted-foreground">{intro}</p>}
                </div>
                {/* The one way into the planning: everything else is done from here */}
                <Button variant="outline" asChild className="max-sm:w-full">
                    <Link href="/app/planning"><CalendarDays aria-hidden/> Voir tout le planning</Link>
                </Button>
            </header>

            <NowPanel data={data}/>

            {/* Masonry: as many columns as the width allows, each section kept whole */}
            <div className="mt-6 columns-1 gap-6 lg:columns-2 2xl:columns-3 3xl:columns-4 [&>*]:mb-6 [&>*]:break-inside-avoid">
                <Section title="À faire" icon={CircleCheck} count={data.todos.length}>
                    {data.todos.length === 0 ? (
                        <Empty icon={CircleCheck}>Rien ne vous attend pour l&apos;instant.</Empty>
                    ) : (
                        <ul className="divide-y">
                            {data.todos.map(todo => <TodoRow key={todoKey(todo)} todo={todo} now={now}/>)}
                        </ul>
                    )}
                </Section>

                <Section title="Mes prochaines permanences" icon={CalendarDays}>
                    {data.shifts.length === 0 ? (
                        <Empty icon={CalendarPlus}>
                            Aucune permanence prévue dans les 3 prochaines semaines.
                            {data.needs.length > 0 && " Inscrivez-vous sur un créneau où l'on a besoin de vous."}
                        </Empty>
                    ) : (
                        <ol className="divide-y">
                            {data.shifts.map(s => <ShiftRow key={s.eventId} shift={s} now={now} canLeave={data.canUnregister}/>)}
                        </ol>
                    )}
                </Section>

                <Section title="On a besoin de vous" icon={UsersRound}>
                    {data.needs.length === 0 ? (
                        <Empty icon={CircleCheck}>Les permanences des 3 prochaines semaines ont atteint leur objectif dans vos rôles.</Empty>
                    ) : (
                        <ul className="divide-y">
                            {data.needs.map(n => <NeedRow key={n.eventId} need={n} now={now} canJoin={data.canRegister}/>)}
                        </ul>
                    )}
                </Section>

                <Section title="Les 7 prochains jours" icon={CalendarRange}>
                    <WeekList week={data.week} now={now}/>
                </Section>

                <Section title="Derniers échanges" icon={MessageSquareMore}
                         action={<Link href="/app/be" className="text-sm font-medium text-primary hover:underline">Discussion BE libre</Link>}>
                    {data.latest.length === 0 ? (
                        <Empty icon={MessageSquareMore}>Pas encore de message dans la Discussion BE libre.</Empty>
                    ) : (
                        <ul className="divide-y">
                            {data.latest.map(m => (
                                <li key={m.id} className="flex gap-3 px-4 py-3">
                                    <Avatar className="size-8 shrink-0 rounded-lg">
                                        <AvatarImage src={m.image || ""} alt=""/>
                                        <AvatarFallback className="rounded-lg bg-primary text-xs font-bold text-primary-foreground">{initials(m.author)}</AvatarFallback>
                                    </Avatar>
                                    <div className="min-w-0 flex-1">
                                        <p className="flex items-baseline gap-2 text-sm">
                                            <span className="truncate font-medium">{m.author}</span>
                                            <span className="shrink-0 text-xs text-muted-foreground">{dayKey(m.at) === dayKey(now) ? time(m.at) : `${dayLabel(m.at, now)}, ${time(m.at)}`}</span>
                                        </p>
                                        <p className="line-clamp-2 break-words text-sm text-muted-foreground">{m.text}</p>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    )}
                </Section>

                <Section title="Votre engagement" icon={HeartHandshake}>
                    <dl className="grid grid-cols-2 gap-3 p-4">
                        <Stat value={data.engagement.ecoutes30} label={data.engagement.ecoutes30 > 1 ? "écoutes ces 30 derniers jours" : "écoute ces 30 derniers jours"}/>
                        <Stat value={data.engagement.permanences90} label={data.engagement.permanences90 > 1 ? "permanences ces 3 derniers mois" : "permanence ces 3 derniers mois"}/>
                    </dl>
                    {data.engagement.ecoutes30 + data.engagement.permanences90 > 0 && (
                        <p className="px-4 pb-4 text-sm text-muted-foreground">Merci pour votre présence auprès des personnes qui nous contactent.</p>
                    )}
                </Section>

                {news && (
                    <Section title={`Nouveautés de Solar ${news.version}`} icon={Sparkles}
                             action={<Link href="/app/nouveautes" className="text-sm font-medium text-primary hover:underline">Tout voir</Link>}>
                        <div className="space-y-2 p-4 text-sm">
                            {newsIntro && <p className="text-muted-foreground">{newsIntro}</p>}
                            {highlights.length > 0 && (
                                <ul className="list-disc space-y-1 pl-5 marker:text-muted-foreground">
                                    {highlights.map(h => <li key={h}>{h}</li>)}
                                </ul>
                            )}
                        </div>
                    </Section>
                )}

                <Section title="Accès rapide" icon={ChevronRight}>
                    <div className="grid grid-cols-2 gap-2 p-3">
                        <Shortcut href="/app/chat" icon={MessagesSquare} label="Chat permanence"/>
                        <Shortcut href="/app/be" icon={MessageSquareMore} label="Discussion BE libre"/>
                        <Shortcut href="/app/benevoles" icon={Users} label="Chat bénévoles"/>
                        {data.manages && <Shortcut href="/app/live" icon={Gauge} label="Suivi de permanence"/>}
                        {data.managesAccounts && <Shortcut href="/app/admin/users" icon={UsersRound} label="Bénévoles"/>}
                    </div>
                </Section>
            </div>
        </div>
    );
}

/** During a permanence, one sentence on where they stand in it (otherwise the panel below says it). */
function summary(data: HomeData): string | null {
    const {permanence: p, now} = data;
    if (!p) return null;
    if (p.present) return `Vous êtes de permanence jusqu'à ${time(p.end)}.`;
    if (p.registered) return p.start > now ? `Votre permanence commence à ${time(p.start)}.` : `Votre permanence a commencé à ${time(p.start)} : rejoignez-la.`;
    if (data.handlesEcoutes && data.waiting > 0) return `${data.waiting} écoute${data.waiting > 1 ? "s attendent" : " attend"} un·e bénévole : l'équipe peut avoir besoin de renfort.`;
    return null;
}

/** What is going on now: the permanence (joined or not, and who is there), else their next one. */
function NowPanel({data}: {data: HomeData}) {
    const p = data.permanence;
    const next = data.shifts[0];
    if (p) {
        const started = p.start <= data.now;
        return (
            <section aria-labelledby="now-title"
                     className="rounded-2xl border border-main/40 bg-gradient-to-br from-main/20 via-main/5 to-transparent p-4 sm:p-6">
                <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_auto] xl:grid-cols-[minmax(0,1.2fr)_auto_minmax(0,1fr)] xl:items-center">
                    <div className="min-w-0 space-y-3">
                        <p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#3b7037] dark:text-main">
                            <span className="relative flex size-2">
                                {started && <span className="absolute inline-flex size-full rounded-full bg-main opacity-75 motion-safe:animate-ping"/>}
                                <span className="relative inline-flex size-2 rounded-full bg-main"/>
                            </span>
                            {started ? "Permanence en cours" : `Permanence à ${time(p.start)}`}
                        </p>
                        <div>
                            <h2 id="now-title" className="text-xl font-semibold">{p.title}</h2>
                            <p className="text-sm text-muted-foreground">{span(p.start, p.end)}</p>
                        </div>
                        <div className="max-w-md"><PermanenceProgress start={p.start.getTime()} end={p.end.getTime()} at={data.now.getTime()}/></div>
                    </div>

                    <dl className="grid grid-cols-2 gap-3 md:w-64">
                        <Stat label={p.presentCount > 1 ? "bénévoles présents" : "bénévole présent"} value={p.presentCount}/>
                        {data.handlesEcoutes && (
                            <Stat label={data.waiting > 1 ? "écoutes en attente" : "écoute en attente"} value={data.waiting} alert={data.waiting > 0}/>
                        )}
                    </dl>

                    {/* Who is there: beside the figures on a wide screen, below them otherwise */}
                    <div className="min-w-0 md:col-span-2 xl:col-span-1">
                        <p className="mb-2 text-xs font-medium text-muted-foreground">
                            {data.team.length ? "Présents en ce moment" : "Personne n'a encore rejoint la permanence"}
                        </p>
                        {data.team.length > 0 && (
                            <ul className="flex flex-wrap gap-2" aria-label="Bénévoles présents">
                                {data.team.slice(0, 12).map(m => (
                                    <li key={m.id} className="flex items-center gap-2 rounded-full border bg-background/80 py-1 pl-1 pr-3 text-sm">
                                        <Avatar className="size-6">
                                            <AvatarImage src={m.image || ""} alt=""/>
                                            <AvatarFallback className="bg-primary text-[0.6rem] font-bold text-primary-foreground">{initials(m.name)}</AvatarFallback>
                                        </Avatar>
                                        <span className="max-w-[10rem] truncate">{m.name}</span>
                                    </li>
                                ))}
                                {data.team.length > 12 && (
                                    <li className="rounded-full border bg-background/80 px-3 py-1 text-sm text-muted-foreground">+{data.team.length - 12}</li>
                                )}
                            </ul>
                        )}
                    </div>
                </div>

                {/* Only the links stretch on a phone: stretched too, the presence block shrank below
                    its chip and button, which then ran under the next link */}
                <div className="mt-5 flex flex-wrap items-center gap-2 [&>a]:max-sm:flex-1">
                    {data.handlesEcoutes && <PermanencePresence/>}
                    <Button variant="outline" asChild>
                        <Link href="/app/chat"><MessagesSquare aria-hidden/> Chat de la permanence</Link>
                    </Button>
                    {data.manages && (
                        <Button variant="ghost" asChild>
                            <Link href="/app/live"><Gauge aria-hidden/> Suivi de permanence</Link>
                        </Button>
                    )}
                </div>
            </section>
        );
    }

    return (
        <section aria-labelledby="now-title" className="rounded-2xl border bg-card p-4 sm:p-6">
            {next ? (
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                    <div className="flex items-center gap-4 sm:contents">
                        <DateBlock date={next.start} large/>
                        <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Votre prochaine permanence</p>
                            <h2 id="now-title" className="text-lg font-semibold sm:text-xl">{dayLabel(next.start, data.now)} · {span(next.start, next.end)}</h2>
                            <p className="text-sm text-muted-foreground">{next.title} · {relative(next.start, data.now)}</p>
                        </div>
                    </div>
                </div>
            ) : (
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                    <div className="flex items-center gap-4 sm:contents">
                        <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-main/15 text-[#3b7037] dark:text-main">
                            <CalendarPlus className="size-6" aria-hidden/>
                        </span>
                        <div className="min-w-0 flex-1">
                            <h2 id="now-title" className="text-lg font-semibold sm:text-xl">Pas de permanence en ce moment</h2>
                            <p className="text-sm text-muted-foreground">
                                {data.needs.length > 0
                                    ? "Et aucune de prévue pour vous : inscrivez-vous ci-dessous, là où l'on a besoin de vous."
                                    : "Et aucune de prévue pour vous : choisissez un créneau dans le planning."}
                            </p>
                        </div>
                    </div>
                </div>
            )}
        </section>
    );
}

/** The next 7 days, one line per day: its permanences, how full, the member's own in green. */
function WeekList({week, now}: {week: HomeWeekEvent[]; now: Date}) {
    const days = Array.from({length: 7}, (_, i) => new Date(now.getTime() + i * 86_400_000));
    return (
        <ol className="divide-y">
            {days.map(day => {
                const events = week.filter(e => dayKey(e.start) === dayKey(day));
                const weekday = day.toLocaleDateString("fr-FR", {timeZone: TZ, weekday: "short"}).replace(".", "");
                return (
                    <li key={dayKey(day)} className="flex gap-3 px-4 py-2.5">
                        <span className="w-14 shrink-0 pt-0.5 text-sm">
                            <span className="font-medium capitalize">{weekday}</span>{" "}
                            <span className="text-muted-foreground tabular-nums">{day.toLocaleDateString("fr-FR", {timeZone: TZ, day: "numeric"})}</span>
                        </span>
                        {events.length === 0 ? (
                            <span className="pt-0.5 text-sm text-muted-foreground">—</span>
                        ) : (
                            <ul className="flex min-w-0 flex-1 flex-wrap gap-1.5">
                                {events.map(e => {
                                    const full = e.goal > 0 && e.filled >= e.goal;
                                    return (
                                        <li key={e.id}>
                                            <span title={`${e.title} · ${e.filled} inscrits pour un objectif de ${e.goal}${e.mine ? " · vous y êtes inscrit·e" : ""}`}
                                                  className={cn("flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs tabular-nums",
                                                      e.mine && "border-main/60 bg-main/15 font-medium")}>
                                                {span(e.start, e.end)}
                                                {e.goal > 0 && (
                                                    <span className={cn(full ? "text-muted-foreground" : "text-amber-700 dark:text-amber-400")}>
                                                        {e.filled}/{e.goal}
                                                    </span>
                                                )}
                                                <span className="sr-only">{e.title}{e.mine ? ", vous y êtes inscrit·e" : ""}</span>
                                            </span>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </li>
                );
            })}
        </ol>
    );
}

function Stat({label, value, alert}: {label: string; value: number; alert?: boolean}) {
    return (
        <div className={cn("rounded-xl border bg-background/70 px-3 py-2.5", alert && "border-amber-300 bg-amber-50 dark:border-amber-700 dark:bg-amber-950/40")}>
            <dd className={cn("text-2xl font-bold tabular-nums", alert && "text-amber-700 dark:text-amber-300")}>{value}</dd>
            <dt className="text-xs text-muted-foreground">{label}</dt>
        </div>
    );
}

function Section({title, icon: Icon, count, action, children}: {
    title: string;
    icon: ComponentType<{className?: string}>;
    count?: number;
    action?: ReactNode;
    children: ReactNode;
}) {
    const id = `home-${title.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
    return (
        <section aria-labelledby={id} className="overflow-hidden rounded-2xl border bg-card">
            <div className="flex items-center gap-2 border-b px-4 py-3">
                <Icon className="size-4 text-muted-foreground" aria-hidden/>
                <h2 id={id} className="flex-1 text-sm font-semibold">{title}</h2>
                {!!count && <Badge variant="secondary" className="tabular-nums">{count}</Badge>}
                {action}
            </div>
            {children}
        </section>
    );
}

function Empty({icon: Icon, children}: {icon: ComponentType<{className?: string}>; children: ReactNode}) {
    return (
        <p className="flex items-center gap-3 px-4 py-5 text-sm text-muted-foreground">
            <Icon className="size-5 shrink-0 text-main" aria-hidden/>
            <span>{children}</span>
        </p>
    );
}

/** A row opening what it shows; without `href`, the same row, only to read. */
function RowLink({href, children}: {href?: string; children: ReactNode}) {
    if (!href) return <div className="flex items-center gap-3 px-4 py-3">{children}</div>;
    return (
        <Link href={href}
              className="group flex items-center gap-3 px-4 py-3 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
            {children}
        </Link>
    );
}

function todoKey(t: HomeTodo): string {
    return t.kind === "pending" ? `pending-${t.eventId}` : `${t.kind}-${t.channelId}`;
}

/** One thing waiting for them, the whole row opening it. */
function TodoRow({todo, now}: {todo: HomeTodo; now: Date}) {
    const row = (() => {
        switch (todo.kind) {
            case "ecoute":
                return {
                    href: `/app/ticket/${todo.channelId}`, icon: todo.voice ? Phone : Headphones, tone: "green" as const,
                    title: `Écoute n°${todo.reference} en cours`,
                    detail: `Depuis ${time(todo.since)}${todo.voice ? " · appel vocal" : ""}`,
                };
            case "transmission":
                return {
                    href: `/app/ticket/${todo.channelId}`, icon: FileText, tone: "amber" as const,
                    title: "Transmission à rédiger", detail: `Écoute n°${todo.reference}, terminée`,
                };
            case "mentions":
                return {
                    href: todo.href, icon: AtSign, tone: "blue" as const,
                    title: `${todo.count} mention${todo.count > 1 ? "s" : ""}`, detail: `Dans ${todo.label}`,
                };
            case "direct":
                return {href: todo.href, icon: Mail, tone: "blue" as const, title: "Message privé", detail: `De ${todo.label}`};
            case "pending":
                return {
                    href: undefined, icon: Hourglass, tone: "muted" as const,
                    title: todo.withdrawal ? "Désinscription en attente" : "Inscription en attente",
                    detail: `${todo.title} · ${dayLabel(todo.start, now).toLowerCase()} · validation par un·e référent·e`,
                };
        }
    })();
    const tones = {
        green: "bg-main/15 text-[#3b7037] dark:text-main",
        amber: "bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300",
        blue: "bg-sky-100 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300",
        muted: "bg-muted text-muted-foreground",
    };
    const Icon = row.icon;
    return (
        <li>
            <RowLink href={row.href}>
                <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl", tones[row.tone])}>
                    <Icon className="size-4" aria-hidden/>
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{row.title}</span>
                    <span className="block truncate text-sm text-muted-foreground">{row.detail}</span>
                </span>
                {row.href && <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden/>}
            </RowLink>
        </li>
    );
}

function DateBlock({date, large}: {date: Date; large?: boolean}) {
    const weekday = date.toLocaleDateString("fr-FR", {timeZone: TZ, weekday: "short"}).replace(".", "");
    const day = date.toLocaleDateString("fr-FR", {timeZone: TZ, day: "numeric"});
    const month = date.toLocaleDateString("fr-FR", {timeZone: TZ, month: "short"}).replace(".", "");
    return (
        <span aria-hidden className={cn("flex shrink-0 flex-col items-center justify-center rounded-xl border bg-background text-center leading-none",
            large ? "size-16" : "size-12")}>
            <span className="text-[0.65rem] font-semibold uppercase text-muted-foreground">{weekday}</span>
            <span className={cn("font-bold tabular-nums", large ? "text-2xl" : "text-lg")}>{day}</span>
            {large && <span className="text-[0.65rem] uppercase text-muted-foreground">{month}</span>}
        </span>
    );
}

/** One of their permanences, with what they can do about it (leave, cancel a request, stay). */
function ShiftRow({shift, now, canLeave}: {shift: HomeShift; now: Date; canLeave: boolean}) {
    return (
        <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
            <DateBlock date={shift.start}/>
            <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{dayLabel(shift.start, now)} · {span(shift.start, shift.end)}</span>
                <span className="block truncate text-sm text-muted-foreground">{shift.title} · {shift.role}</span>
                <span className="mt-1 block">
                    {shift.withdrawal
                        ? <Badge variant="outline">Départ demandé</Badge>
                        : shift.status === "pending"
                            ? <Badge variant="outline" className="border-amber-300 text-amber-700 dark:border-amber-700 dark:text-amber-300">En attente</Badge>
                            : <span className="text-xs text-muted-foreground">{relative(shift.start, now)}</span>}
                </span>
            </span>
            {(canLeave || shift.withdrawal) && (
                <span className="shrink-0 max-sm:ml-auto">
                    <ShiftActions eventId={shift.eventId} slotId={shift.slotId} registrationId={shift.registrationId}
                                  status={shift.status} withdrawal={shift.withdrawal} afterDeadline={shift.afterDeadline}
                                  label={`${fullDate(shift.start).toLowerCase()}, ${span(shift.start, shift.end)}`}/>
                </span>
            )}
        </li>
    );
}

/**
 * A permanence short of volunteers in their roles, with a button per slot to join it. The buttons
 * have a line of their own and wrap inside the card: several roles never push it wider.
 */
function NeedRow({need, now, canJoin}: {need: HomeNeed; now: Date; canJoin: boolean}) {
    // "Bénévole Écoutant · 20:00 – 21:30" for a slot over part of the permanence
    const slotName = (s: HomeNeed["slots"][number]) => s.hours ? `${s.role} · ${span(s.hours.from, s.hours.to)}` : s.role;
    return (
        <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
            <DateBlock date={need.start}/>
            <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{dayLabel(need.start, now)} · {span(need.start, need.end)}</span>
                <span className="block truncate text-sm text-muted-foreground">{need.title}</span>
                <span className="mt-0.5 block text-xs text-amber-700 dark:text-amber-400">
                    {need.slots.map(s => `il manque ${s.left} · ${slotName(s)}`).join(" — ")}
                </span>
            </span>
            {canJoin && (
                <span className={need.slots.length > 1
                    ? "flex w-full min-w-0 flex-wrap gap-1.5"
                    : "flex min-w-0 max-w-full shrink-0 max-sm:w-full max-sm:justify-end"}>
                    {need.slots.map(s => (
                        <RegisterButton key={s.slotId} eventId={need.eventId} slotId={s.slotId} afterDeadline={need.afterDeadline}
                                        role={need.slots.length > 1 ? slotName(s) : undefined}/>
                    ))}
                </span>
            )}
        </li>
    );
}

function Shortcut({href, icon: Icon, label}: {href: string; icon: ComponentType<{className?: string}>; label: string}) {
    return (
        <Link href={href}
              className="flex min-h-11 items-center gap-2 rounded-xl border bg-background px-3 py-2.5 text-sm font-medium hover:border-main/60 hover:bg-main/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden/>
            <span className="leading-tight">{label}</span>
        </Link>
    );
}
