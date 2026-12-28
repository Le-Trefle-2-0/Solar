import Link from "next/link";
import {PublicHeader} from "@/components/landing/header";
import {PublicFooter} from "@/components/landing/footer";
import {ErrorView, NeedToTalk} from "@/components/errors/error-view";
import {Button} from "@/components/ui/button";
import {constructMetadata} from "@/lib/metadata";

export const metadata = constructMetadata({title: "Page introuvable", noIndex: true});

const PLACES = [
    {href: "/benevoles", label: "Devenir bénévole"},
    {href: "/faq", label: "Questions fréquentes"},
    {href: "/don", label: "Faire un don"},
    {href: "/boutique", label: "Boutique"},
];

/** Any address of the public site that leads nowhere. Solar has its own (app/app/not-found.tsx). */
export default function NotFound() {
    return (
        <div className="flex min-h-svh flex-col">
            {/* Drawn ahead for every visitor: the header finds out by itself who is signed in */}
            <PublicHeader session={null}/>
            <main id="contenu" className="flex flex-1 items-center">
                <ErrorView
                    state="missing"
                    title="Cette page est introuvable"
                    actions={<Button asChild size="lg"><Link href="/">Retour à l&apos;accueil</Link></Button>}
                    footer={<NeedToTalk/>}
                >
                    <p>
                        Une feuille s&apos;est détachée du trèfle : l&apos;adresse est peut-être incomplète, ou la page a
                        été déplacée ou retirée.
                    </p>
                    <p>
                        Vous cherchiez peut-être :{" "}
                        {PLACES.map((place, i) => (
                            <span key={place.href}>
                                <Link href={place.href} className="font-medium text-primary underline underline-offset-4">{place.label}</Link>
                                {i < PLACES.length - 1 ? ", " : "."}
                            </span>
                        ))}
                    </p>
                </ErrorView>
            </main>
            <PublicFooter/>
        </div>
    );
}
