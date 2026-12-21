import type {CSSProperties} from "react";
import Image from "next/image";
import Link from "next/link";
import {DiscordInviteLink} from "./discord-invite-link";
import {Bubble} from "./bubble";
import {cn} from "@/lib/utils";

type PressArticle = {
    outlet: string;
    /** Favicon in public/press */
    icon: string;
    /** Headline word for word, as the outlet published it */
    title: string;
    date: string;
    url: string;
    /** Larger, beside the title on a wide screen, and first on a phone */
    featured?: boolean;
    /** Blurred behind the others on a wide screen, for depth */
    depth?: boolean;
    /** Where the card sits on a wide screen, around the message */
    place: { left?: string; right?: string; top: string; rotate: number; delay: number };
};

// Real articles only, each checked (headline, date, address). Chosen so as to show how serious the situation is
// without sensationalism, nor any detail of a means or of a case (Papageno effect): some visitors are in distress.
// The order is the order on a phone.
const ARTICLES: PressArticle[] = [
    {
        outlet: "Santé publique France",
        icon: "/press/santepubliquefrance.png",
        title: "Conduites suicidaires et gestes auto-infligés : une situation toujours préoccupante chez les jeunes",
        date: "26 novembre 2026",
        url: "https://www.santepubliquefrance.fr/presse/conduites-suicidaires-et-gestes-auto-infliges-une-situation-toujours-preoccupante-chez-les",
        featured: true,
        place: {left: "16%", top: "4%", rotate: -3, delay: -2},
    },
    {
        outlet: "Studyrama",
        icon: "/press/studyrama.png",
        title: "Santé mentale des étudiants : 1 sur 3 envisage d'arrêter ses études",
        date: "1er octobre 2025",
        url: "https://www.studyrama.com/vie-etudiante/sante-proteger/sante-mentale/etude-ipsos-ieseg-teale-sante-mentale-etudiants",
        featured: true,
        place: {right: "16%", top: "4%", rotate: 3, delay: -6},
    },
    {
        outlet: "franceinfo",
        icon: "/press/franceinfo.png",
        title: "Les pensées suicidaires et tentatives de suicide des jeunes adultes en augmentation",
        date: "5 février 2024",
        url: "https://www.franceinfo.fr/sante/enfant-ado/les-pensees-suicidaires-et-tentatives-de-suicide-des-jeunes-adultes-en-augmentation-selon-un-barometre-de-sante-publique-france_6344992.html",
        place: {left: "1.5%", top: "10%", rotate: 4, delay: 0},
    },
    {
        outlet: "ICI",
        icon: "/press/ici.png",
        title: "Santé mentale des jeunes : une dégradation qui s'accélère depuis la période Covid, alerte Santé publique France",
        date: "9 novembre 2026",
        url: "https://www.ici.fr/infos/sante-sciences/sante-mentale-des-jeunes-une-degradation-qui-s-accelere-depuis-la-periode-covid-alerte-sante-publique-france-2890010",
        place: {right: "1%", top: "45%", rotate: 3, delay: -4.5},
    },
    {
        outlet: "Caducée",
        icon: "/press/caducee.png",
        title: "Hospitalisations pour gestes auto-infligés : chez les adolescentes, une hausse moins vive mais persistante en 2025",
        date: "17 juin 2026",
        url: "https://www.caducee.net/actualite-medicale/16925/hospitalisations-pour-gestes-auto-infliges-chez-les-adolescentes-une-hausse-moins-vive-mais-persistante-en-2025.html",
        place: {left: "1%", top: "42%", rotate: -2, delay: -1},
    },
    {
        outlet: "France 24",
        icon: "/press/france24.png",
        title: "Santé mentale : des difficultés d'accès aux soins « massives » pour les jeunes, déplore la FHF",
        date: "15 avril 2026",
        url: "https://www.france24.com/fr/info-en-continu/20260415-sant%C3%A9-mentale-des-difficult%C3%A9s-d-acc%C3%A8s-aux-soins-massives-pour-les-jeunes-d%C3%A9plore-la-fhf",
        place: {left: "4%", top: "74%", rotate: 3, delay: -5},
    },
    {
        outlet: "ICI",
        icon: "/press/ici.png",
        title: "Un tiers des jeunes de 25 à 39 ans se sentent seuls, selon une étude de la Fondation de France",
        date: "23 janvier 2025",
        url: "https://www.ici.fr/infos/societe/un-tiers-des-jeunes-de-25-a-39-ans-se-sentent-seuls-selon-une-etude-de-la-fondation-de-france-2959187",
        place: {right: "13%", top: "76%", rotate: -4, delay: -3},
    },
    {
        outlet: "L'Etudiant",
        icon: "/press/letudiant.png",
        title: "La santé mentale des étudiants est préoccupante, selon la dernière étude de l'OVE",
        date: "19 août 2025",
        url: "https://www.letudiant.fr/lifestyle/Sante-mutuelle-et-assurance/la-sante-mentale-des-etudiants-est-preoccupante-selon-la-derniere-etude-de-love.html",
        place: {right: "1.5%", top: "11%", rotate: -4, delay: -2.5},
    },
    {
        outlet: "Le Monde des Grandes Écoles",
        icon: "/press/mondedesgrandesecoles.png",
        title: "Moins d'un étudiant sur deux se considère en bonne santé mentale",
        date: "2 octobre 2025",
        url: "https://www.mondedesgrandesecoles.fr/moins-dun-etudiant-sur-deux-se-considere-en-bonne-sante-mentale/",
        depth: true,
        place: {right: "14%", top: "37%", rotate: 2, delay: -1.5},
    },
];

/**
 * « Le constat »: what the press says of young people's mental health, as cards around a message that ends on
 * listening. On a wide screen the cards are scattered around the message; below 1280 px, they follow it in a strip
 * scrolled sideways.
 */
export function PressSection() {
    return (
        <section id="constat" aria-labelledby="constat-title" className="relative overflow-x-clip">
            <Bubble color="green" className="top-[38%] left-[6%] size-[460px]"/>
            <Bubble color="green" className="top-[4%] right-[8%] size-[380px]"/>
            <div className="relative mx-auto max-w-[100rem] pt-18 pb-16 xl:h-[56rem] xl:p-0">
                <div className="flex flex-col items-center justify-center px-4 text-center xl:pointer-events-none xl:absolute xl:inset-0 xl:z-[5] [&>*]:pointer-events-auto">
                    <p className="mb-5 font-mono text-xs uppercase tracking-[0.3em] text-primary">Le constat</p>
                    <h2 id="constat-title"
                        className="max-w-[14ch] font-barlow text-5xl font-semibold italic leading-[0.98] tracking-tighter sm:text-6xl lg:text-7xl">
                        La santé mentale des jeunes, <em className="text-primary">une urgence</em> silencieuse.
                    </h2>
                    <p className="mt-7 max-w-xl leading-relaxed text-muted-foreground md:text-lg">
                        En France, le suicide est la première cause de décès chez les 25-34 ans, et les hospitalisations
                        pour gestes auto-infligés continuent d&apos;augmenter chez les jeunes filles.
                    </p>
                    <p className="mt-4 max-w-xl font-medium leading-relaxed md:text-lg">
                        Ce n&apos;est pas une fatalité : en parler aide. Nos bénévoles sont là chaque soir pour écouter,
                        anonymement et sans jugement.
                    </p>
                    <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
                        <DiscordInviteLink
                            className="inline-flex h-12 items-center justify-center rounded-md bg-primary px-6 font-medium text-primary-foreground transition-colors hover:bg-primary/90">
                            Parler à un écoutant
                        </DiscordInviteLink>
                        <Link href="/benevoles"
                           className="inline-flex h-12 items-center justify-center rounded-md border bg-background px-6 font-medium transition-colors hover:bg-muted">
                            Devenir bénévole
                        </Link>
                    </div>
                    <p className="mt-5 text-xs text-muted-foreground">
                        En danger immédiat : <a href="tel:112" className="font-semibold underline underline-offset-2">112</a>
                        {" "}· Pensées suicidaires : <a href="tel:3114" className="font-semibold underline underline-offset-2">3114</a>,
                        gratuit, jour et nuit
                    </p>
                </div>

                <ul aria-label="Ce qu'en dit la presse"
                    className="flex snap-x snap-mandatory gap-4 overflow-x-auto px-5 pt-10 pb-12 [scrollbar-width:none] xl:contents">
                    {ARTICLES.map(article => <PressCard key={article.url} article={article}/>)}
                </ul>
                <p className="text-center text-xs text-muted-foreground xl:hidden" aria-hidden>
                    ← Faites défiler les articles →
                </p>
            </div>
        </section>
    );
}

function PressCard({article}: { article: PressArticle }) {
    const {place} = article;
    const style = {
        left: place.left,
        right: place.right,
        top: place.top,
        "--press-rotate": `${place.rotate}deg`,
        "--press-delay": `${place.delay}s`,
    } as CSSProperties;

    return (
        <li style={style}
            className={cn(
                "press-card w-64 shrink-0 snap-center xl:absolute",
                article.featured ? "z-[4] xl:w-76" : "z-[3]",
                article.depth && "xl:z-[1] xl:w-60 xl:opacity-45 xl:blur-[1.4px]",
            )}>
            <a href={article.url} target="_blank" rel="noopener noreferrer"
               className={cn(
                   "block rounded-lg border border-foreground/5 bg-white p-4 text-center text-[#202020] shadow-[0_12px_30px_rgb(32_32_32/0.10),0_2px_6px_rgb(32_32_32/0.06)] dark:bg-card dark:text-card-foreground",
                   "outline-none focus-visible:ring-[3px] focus-visible:ring-primary",
                   article.featured && "xl:p-5 xl:shadow-[0_18px_40px_rgb(32_32_32/0.14),0_3px_8px_rgb(32_32_32/0.08)]",
               )}>
                <span className="mb-2.5 flex items-center gap-2 text-left text-xs font-semibold">
                    <Image src={article.icon} alt="" width={18} height={18} className="size-[18px] shrink-0 rounded"/>
                    {article.outlet}
                </span>
                <span className={cn("block font-serif leading-snug", article.featured ? "xl:text-lg" : "text-[0.98rem]")}>
                    {article.title}
                </span>
                <span className="mt-2.5 block font-mono text-[0.7rem] text-muted-foreground">{article.date}</span>
                <span className="sr-only"> (nouvel onglet)</span>
            </a>
        </li>
    );
}
