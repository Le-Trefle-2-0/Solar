import {auth} from "@/lib/auth";
import {headers} from "next/headers";
import {PublicHeader} from "@/components/landing/header";
import {PublicFooter} from "@/components/landing/footer";
import {Button} from "@/components/ui/button";
import {ArrowRight, CheckCircle} from "lucide-react";
import Link from "next/link";

import {constructMetadata} from "@/lib/metadata";
import {confirmDonationPayment, getBillingConfig} from "@/lib/billingServer";

export const dynamic = "force-dynamic";

export const metadata = constructMetadata({
    title: "Merci pour votre don",
    noIndex: true,
});

/**
 * Where HelloAsso brings donors back. Whether the gift was paid is asked to HelloAsso (the address
 * proves nothing); once it is, its tax receipt leaves as configured.
 */
export default async function DonationSuccessPage({searchParams}: {searchParams: Promise<{d?: string}>}) {
    const {d} = await searchParams;
    const [session, state, billing] = await Promise.all([
        auth.api.getSession({headers: await headers()}),
        typeof d === "string" && /^[a-z0-9]{10,40}$/.test(d)
            ? confirmDonationPayment(d).catch(() => "pending" as const) : Promise.resolve("unknown" as const),
        getBillingConfig(),
    ]);
    const receipt = billing.receipts.enabled
        ? state === "pending"
            ? "Dès que HelloAsso nous aura confirmé le paiement, votre reçu fiscal vous sera envoyé par e-mail."
            : "Votre reçu fiscal vous est envoyé par e-mail."
        : "Vous recevrez prochainement un reçu fiscal par email de la part de HelloAsso.";

    return (
        <div className="flex min-h-screen flex-col">
            <PublicHeader session={session}/>
            <main className="flex-1 flex items-center justify-center bg-muted/30 py-20">
                <div className="px-4 w-full max-w-lg text-center">
                    <div className="inline-flex p-4 rounded-full bg-primary/20 text-primary mb-6">
                        <CheckCircle className="h-16 w-16"/>
                    </div>
                    <h1 className="text-3xl font-bold mb-4">Merci pour votre don !</h1>
                    <p className="text-muted-foreground text-lg mb-8">
                        Votre générosité nous aide à poursuivre notre mission. {receipt}
                    </p>
                    <div className="flex flex-col gap-4">
                        <Button asChild size="lg" className="w-full">
                            <Link href="/">Retour à l'accueil</Link>
                        </Button>
                        <Button asChild variant="outline" size="lg" className="w-full">
                            <Link href="/benevoles">
                                Découvrir nos opportunités de bénévolat <ArrowRight className="ml-2 h-4 w-4"/>
                            </Link>
                        </Button>
                    </div>
                </div>
            </main>
            <PublicFooter/>
        </div>
    );
}
