import {auth} from "@/lib/auth";
import {headers} from "next/headers";
import {PublicHeader} from "@/components/landing/header";
import {PublicFooter} from "@/components/landing/footer";
import {Button} from "@/components/ui/button";
import {ArrowRight, CheckCircle, CircleAlert} from "lucide-react";
import Link from "next/link";
import {DonationConversion} from "@/components/donations/donation-conversion";
import {confirmedDonation, getHelloAssoCheckoutIntent, parseCheckoutIntentId} from "@/lib/helloasso";
import prisma from "@/lib/prisma";

import {constructMetadata} from "@/lib/metadata";
import {confirmDonationPayment, getBillingConfig} from "@/lib/billingServer";

export const dynamic = "force-dynamic";

export const metadata = constructMetadata({
    share: "merci-don",
    title: "Votre don",
    noIndex: true,
});

type Checked = {paid: true; orderId: string; value: number} | {paid: false};

/**
 * The donation the site recorded before sending the donor to HelloAsso (?d=, app/actions/donations.ts):
 * HelloAsso is asked whether it was paid, and once it is, it is recorded and its tax receipt leaves
 * as configured. The value reported is the gift alone, in euros.
 */
async function checkRecordedDonation(donationId: string): Promise<Checked> {
    const state = await confirmDonationPayment(donationId).catch(error => {
        // Technical details stay in the server logs (#275)
        console.error(`[Donation] Could not check donation ${donationId}:`, error);
        return "pending" as const;
    });
    if (state !== "paid") return {paid: false};
    const donation = await prisma.donation.findUnique({
        where: {id: donationId},
        select: {id: true, amountCents: true, helloassoOrderId: true},
    });
    if (!donation) return {paid: false};
    return {paid: true, orderId: String(donation.helloassoOrderId ?? donation.id), value: donation.amountCents / 100};
}

/**
 * A return without the site's donation (a checkout started before it recorded them): only the
 * checkout HelloAsso names is read back, nothing is recorded.
 */
async function checkCheckoutIntent(rawId: unknown): Promise<Checked> {
    const checkoutIntentId = parseCheckoutIntentId(rawId);
    if (checkoutIntentId === null) {
        console.warn("[Donation] Return without a valid checkoutIntentId");
        return {paid: false};
    }
    try {
        const result = confirmedDonation(await getHelloAssoCheckoutIntent(checkoutIntentId), checkoutIntentId);
        if (!result.ok) {
            console.warn(`[Donation] Checkout intent ${checkoutIntentId} not confirmed: ${result.reason}`);
            return {paid: false};
        }
        return {paid: true, orderId: result.orderId, value: result.value};
    } catch (error) {
        console.error(`[Donation] Could not check checkout intent ${checkoutIntentId}:`, error);
        return {paid: false};
    }
}

/**
 * HelloAsso's return address. Its parameters prove nothing: the payment is read back from
 * HelloAsso before thanking anyone or reporting a conversion.
 */
export default async function DonationSuccessPage({
                                                      searchParams,
                                                  }: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    const {d, checkoutIntentId} = await searchParams;
    const [session, donation, billing] = await Promise.all([
        auth.api.getSession({headers: await headers()}),
        typeof d === "string" && /^[a-z0-9]{10,40}$/.test(d)
            ? checkRecordedDonation(d)
            : checkCheckoutIntent(checkoutIntentId),
        getBillingConfig(),
    ]);
    const receipt = billing.receipts.enabled
        ? "Votre reçu fiscal vous est envoyé par e-mail."
        : "Vous recevrez prochainement un reçu fiscal par email de la part de HelloAsso.";
    const later = billing.receipts.enabled
        ? "vous recevrez alors un email de HelloAsso, puis votre reçu fiscal."
        : "vous recevrez alors un email de HelloAsso.";

    return (
        <div className="flex min-h-screen flex-col">
            <PublicHeader session={session}/>
            <main className="flex-1 flex items-center justify-center bg-muted/30 py-20">
                <div className="px-4 w-full max-w-lg text-center">
                    {donation.paid ? (
                        <>
                            <DonationConversion transactionId={donation.orderId} value={donation.value}/>
                            <div className="inline-flex p-4 rounded-full bg-primary/20 text-primary mb-6">
                                <CheckCircle className="h-16 w-16" aria-hidden/>
                            </div>
                            <h1 className="text-3xl font-bold mb-4">Merci pour votre don !</h1>
                            <p className="text-muted-foreground text-lg mb-8">
                                Votre générosité nous aide à poursuivre notre mission. {receipt}
                            </p>
                            <div className="flex flex-col gap-4">
                                <Button asChild size="lg" className="w-full">
                                    <Link href="/">Retour à l&apos;accueil</Link>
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
                                confirmation peut prendre quelques minutes : {later} Sinon, vous pouvez réessayer.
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
