import {auth} from "@/lib/auth";
import {headers} from "next/headers";
import {PublicHeader} from "@/components/landing/header";
import {PublicFooter} from "@/components/landing/footer";
import {Button} from "@/components/ui/button";
import {ArrowRight, CheckCircle, CircleAlert} from "lucide-react";
import Link from "next/link";
import {DonationConversion} from "@/components/donations/donation-conversion";
import {confirmedDonation, getHelloAssoCheckoutIntent, parseCheckoutIntentId} from "@/lib/helloasso";

import {constructMetadata} from "@/lib/metadata";

export const metadata = constructMetadata({
    title: "Votre don",
    noIndex: true,
});

/**
 * HelloAsso's return address (app/actions/donations.ts). Its parameters prove nothing: the payment
 * is read back from HelloAsso before thanking anyone or reporting a conversion.
 */
async function checkDonation(rawId: unknown) {
    const checkoutIntentId = parseCheckoutIntentId(rawId);
    if (checkoutIntentId === null) {
        console.warn("[Donation] Return without a valid checkoutIntentId");
        return null;
    }
    try {
        const result = confirmedDonation(await getHelloAssoCheckoutIntent(checkoutIntentId), checkoutIntentId);
        if (!result.ok) {
            console.warn(`[Donation] Checkout intent ${checkoutIntentId} not confirmed: ${result.reason}`);
            return null;
        }
        return result;
    } catch (error) {
        // Technical details stay in the server logs (#275)
        console.error(`[Donation] Could not check checkout intent ${checkoutIntentId}:`, error);
        return null;
    }
}

export default async function DonationSuccessPage({
                                                      searchParams,
                                                  }: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    const {checkoutIntentId} = await searchParams;
    const [session, donation] = await Promise.all([
        auth.api.getSession({headers: await headers()}),
        checkDonation(checkoutIntentId),
    ]);

    return (
        <div className="flex min-h-screen flex-col">
            <PublicHeader session={session}/>
            <main className="flex-1 flex items-center justify-center bg-muted/30 py-20">
                <div className="px-4 w-full max-w-lg text-center">
                    {donation ? (
                        <>
                            <DonationConversion transactionId={donation.orderId} value={donation.value}/>
                            <div className="inline-flex p-4 rounded-full bg-primary/20 text-primary mb-6">
                                <CheckCircle className="h-16 w-16" aria-hidden/>
                            </div>
                            <h1 className="text-3xl font-bold mb-4">Merci pour votre don !</h1>
                            <p className="text-muted-foreground text-lg mb-8">
                                Votre générosité nous aide à poursuivre notre mission.
                                Vous recevrez prochainement un reçu fiscal par email de la part de HelloAsso.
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
                        </>
                    ) : (
                        <>
                            <div className="inline-flex p-4 rounded-full bg-destructive/15 text-destructive mb-6">
                                <CircleAlert className="h-16 w-16" aria-hidden/>
                            </div>
                            <h1 className="text-3xl font-bold mb-4">Votre paiement n&apos;a pas abouti</h1>
                            <p className="text-muted-foreground text-lg mb-8">
                                Aucun montant n&apos;a été confirmé par HelloAsso. Si vous venez de payer, la
                                confirmation peut prendre quelques minutes : vous recevrez alors un email de HelloAsso.
                                Sinon, vous pouvez réessayer.
                            </p>
                            <div className="flex flex-col gap-4">
                                <Button asChild size="lg" className="w-full">
                                    <Link href="/don">Refaire un don</Link>
                                </Button>
                                <Button asChild variant="outline" size="lg" className="w-full">
                                    <Link href="/">Retour à l&apos;accueil</Link>
                                </Button>
                            </div>
                        </>
                    )}
                </div>
            </main>
            <PublicFooter/>
        </div>
    );
}
