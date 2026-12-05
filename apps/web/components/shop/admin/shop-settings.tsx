"use client";

import {useState} from "react";
import {toast} from "sonner";
import {Loader2} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {Switch} from "@/components/ui/switch";
import {Textarea} from "@/components/ui/textarea";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import type {ShopConfig} from "@/lib/shop";
import {type AdminPromoCode, saveShopConfig} from "@/app/actions/shopAdmin";
import {PromoCodes} from "./promo-codes";

/** "12,5" -> 1250 cents; empty -> null */
export function parseEuros(value: string): number | null {
    const v = value.trim().replace(",", ".").replace(/\s|€/g, "");
    if (!v) return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN;
}

export const euros = (cents: number | null) => cents === null ? "" : (cents / 100).toFixed(2).replace(".", ",").replace(/,00$/, "");

const fromConfig = (config: ShopConfig) => ({
    ...config,
    shipping: euros(config.shippingCents),
    freeFrom: euros(config.freeShippingFromCents),
    donations: config.donationSuggestionsCents.map(c => euros(c)).join(" ; "),
});

/** The shop's section of the configuration: its settings (saved together) and its promotion codes. */
export function ShopSettings({initial, webhookUrl}: {
    initial: {config: ShopConfig; promoCodes: AdminPromoCode[]};
    webhookUrl: string;
}) {
    const [config, setConfig] = useState(initial.config);
    const [promoCodes, setPromoCodes] = useState(initial.promoCodes);
    const [draft, setDraft] = useState(() => fromConfig(initial.config));
    const [saving, setSaving] = useState(false);

    const save = async () => {
        const shippingCents = parseEuros(draft.shipping) ?? 0;
        const freeShippingFromCents = parseEuros(draft.freeFrom);
        const donationSuggestionsCents = draft.donations.split(";").map(v => parseEuros(v)).filter((v): v is number => v !== null);
        if (Number.isNaN(shippingCents) || Number.isNaN(freeShippingFromCents as number) || donationSuggestionsCents.some(Number.isNaN)) {
            toast.error("Montant invalide");
            return;
        }
        setSaving(true);
        try {
            const result = await saveShopConfig({
                enabled: draft.enabled,
                shippingEnabled: draft.shippingEnabled,
                shippingCents,
                freeShippingFromCents,
                pickupEnabled: draft.pickupEnabled,
                pickupInfo: draft.pickupInfo,
                notice: draft.notice,
                notifyEmail: draft.notifyEmail.trim(),
                donationEnabled: draft.donationEnabled,
                donationSuggestionsCents,
                donationMessage: draft.donationMessage,
            });
            if ("error" in result) toast.error(result.error);
            else {
                setConfig(result.config!);
                setDraft(fromConfig(result.config!));
                toast.success("Réglages enregistrés");
            }
        } catch {
            toast.error("Une erreur est survenue");
        }
        setSaving(false);
    };

    const changed = draft.enabled !== config.enabled || draft.shippingEnabled !== config.shippingEnabled
        || draft.pickupEnabled !== config.pickupEnabled || draft.pickupInfo !== config.pickupInfo
        || draft.notice !== config.notice || draft.notifyEmail !== config.notifyEmail
        || draft.shipping !== euros(config.shippingCents) || draft.freeFrom !== euros(config.freeShippingFromCents)
        || draft.donationEnabled !== config.donationEnabled || draft.donationMessage !== config.donationMessage
        || draft.donations !== fromConfig(config).donations;

    return (
        <div className="flex flex-col gap-6">
            <Card>
                <CardHeader>
                    <CardTitle>Ouverture</CardTitle>
                    <CardDescription>Fermée, la boutique reste visible mais on ne peut plus commander.</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                    <div className="flex items-center justify-between gap-4">
                        <Label htmlFor="shop-enabled">Boutique ouverte</Label>
                        <Switch id="shop-enabled" checked={draft.enabled} onCheckedChange={enabled => setDraft(d => ({...d, enabled}))}/>
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <Label htmlFor="shop-notice">Message en haut de la boutique (facultatif)</Label>
                        <Textarea id="shop-notice" rows={2} maxLength={1000} value={draft.notice}
                                  placeholder="Ex. : envois suspendus du 20 décembre au 3 janvier"
                                  onChange={e => setDraft(d => ({...d, notice: e.target.value}))}/>
                    </div>
                </CardContent>
            </Card>

            <Card>
                <CardHeader>
                    <CardTitle>Livraison</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                    <div className="flex items-center justify-between gap-4">
                        <Label htmlFor="shop-shipping">Envoi postal</Label>
                        <Switch id="shop-shipping" checked={draft.shippingEnabled}
                                onCheckedChange={shippingEnabled => setDraft(d => ({...d, shippingEnabled}))}/>
                    </div>
                    {draft.shippingEnabled && (
                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="flex flex-col gap-1.5">
                                <Label htmlFor="shop-shipping-price">Frais de port (€)</Label>
                                <Input id="shop-shipping-price" inputMode="decimal" value={draft.shipping}
                                       onChange={e => setDraft(d => ({...d, shipping: e.target.value}))}/>
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <Label htmlFor="shop-free-from">Offerts à partir de (€, facultatif)</Label>
                                <Input id="shop-free-from" inputMode="decimal" value={draft.freeFrom}
                                       onChange={e => setDraft(d => ({...d, freeFrom: e.target.value}))}/>
                            </div>
                        </div>
                    )}
                    <div className="flex items-center justify-between gap-4">
                        <Label htmlFor="shop-pickup">Retrait sur place (gratuit)</Label>
                        <Switch id="shop-pickup" checked={draft.pickupEnabled}
                                onCheckedChange={pickupEnabled => setDraft(d => ({...d, pickupEnabled}))}/>
                    </div>
                    {draft.pickupEnabled && (
                        <div className="flex flex-col gap-1.5">
                            <Label htmlFor="shop-pickup-info">Où et quand retirer sa commande</Label>
                            <Textarea id="shop-pickup-info" rows={3} maxLength={1000} value={draft.pickupInfo}
                                      onChange={e => setDraft(d => ({...d, pickupInfo: e.target.value}))}/>
                        </div>
                    )}
                </CardContent>
            </Card>

            <Card>
                <CardHeader>
                    <CardTitle>Don à la commande</CardTitle>
                    <CardDescription>
                        Le panier propose d&apos;ajouter un don à l&apos;achat, payé en même temps. Le don ne figure pas sur
                        la facture ; il reçoit un reçu fiscal si les reçus sont activés (Configuration, Factures et reçus).
                    </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                    <div className="flex items-center justify-between gap-4">
                        <Label htmlFor="shop-donation">Proposer un don dans le panier</Label>
                        <Switch id="shop-donation" checked={draft.donationEnabled}
                                onCheckedChange={donationEnabled => setDraft(d => ({...d, donationEnabled}))}/>
                    </div>
                    {draft.donationEnabled && (
                        <>
                            <div className="flex flex-col gap-1.5">
                                <Label htmlFor="shop-donation-amounts">Montants proposés (€)</Label>
                                <Input id="shop-donation-amounts" value={draft.donations} placeholder="2 ; 5 ; 10"
                                       onChange={e => setDraft(d => ({...d, donations: e.target.value}))}/>
                                <p className="text-xs text-muted-foreground">
                                    Séparés par des points-virgules, 4 au plus. L&apos;acheteur peut aussi saisir un autre montant.
                                </p>
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <Label htmlFor="shop-donation-message">Message affiché</Label>
                                <Textarea id="shop-donation-message" rows={2} maxLength={500} value={draft.donationMessage}
                                          onChange={e => setDraft(d => ({...d, donationMessage: e.target.value}))}/>
                            </div>
                        </>
                    )}
                </CardContent>
            </Card>

            <Card>
                <CardHeader>
                    <CardTitle>Notifications</CardTitle>
                    <CardDescription>
                        Cette adresse reçoit un e-mail à chaque commande payée, et les réponses des acheteurs à leur confirmation.
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    <Input type="email" aria-label="E-mail de la boutique" placeholder="boutique@letrefle.org"
                           value={draft.notifyEmail} onChange={e => setDraft(d => ({...d, notifyEmail: e.target.value}))}/>
                </CardContent>
            </Card>

            <Card>
                <CardHeader>
                    <CardTitle>HelloAsso</CardTitle>
                    <CardDescription>
                        Pour que les paiements soient confirmés aussitôt, déclarez dans HelloAsso (Mon compte &gt; Intégrations
                        et API &gt; Notifications) l&apos;adresse :
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    <code className="block break-all rounded bg-muted p-2 text-sm">
                        {webhookUrl}
                    </code>
                    <p className="mt-2 text-xs text-muted-foreground">
                        Sans elle, un paiement est confirmé au retour de l&apos;acheteur sur le site, ou à l&apos;ouverture de cette page.
                    </p>
                </CardContent>
            </Card>

            {/* Floats over the page while the settings above differ from what is saved */}
            {changed && (
                <div role="region" aria-label="Modifications non enregistrées"
                     className="fixed bottom-6 left-1/2 z-40 flex w-[min(36rem,calc(100vw-2rem))] -translate-x-1/2 flex-wrap items-center gap-3 rounded-xl border bg-background p-3 pl-4 shadow-lg md:left-[calc(50%+var(--sidebar-width,16rem)/2)]">
                    <span className="flex-1 text-sm font-medium">Modifications non enregistrées</span>
                    <Button variant="ghost" size="sm" disabled={saving} onClick={() => setDraft(fromConfig(config))}>Annuler</Button>
                    <Button size="sm" onClick={save} disabled={saving}>
                        {saving && <Loader2 className="mr-2 size-4 animate-spin"/>} Enregistrer
                    </Button>
                </div>
            )}

            <PromoCodes codes={promoCodes} setCodes={setPromoCodes}/>
        </div>
    );
}
