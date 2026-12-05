"use client";

import {useRef, useState} from "react";
import {toast} from "sonner";
import {AlertTriangle, FileSearch, ImagePlus, Loader2, Trash2} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {Switch} from "@/components/ui/switch";
import {Textarea} from "@/components/ui/textarea";
import {Checkbox} from "@/components/ui/checkbox";
import {Alert, AlertDescription, AlertTitle} from "@/components/ui/alert";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select";
import {
    type BillingConfig,
    documentNumber,
    missingForInvoices,
    missingForReceipts,
    RECEIPT_ARTICLES,
    RECEIPT_QUALITIES,
    type ReceiptArticle,
    type ReceiptQuality,
} from "@/lib/billing";
import {saveBillingConfig, setReceiptSignature} from "@/app/actions/finance";
import {euros, parseEuros} from "@/components/shop/admin/shop-settings";

const field = "flex flex-col gap-1.5";

/** What a document setting says, edited together and saved with one button. */
type Draft = Omit<BillingConfig, "receipts"> & {receipts: Omit<BillingConfig["receipts"], "minimumCents"> & {minimum: string}};

const toDraft = (c: BillingConfig): Draft => ({...c, receipts: {...c.receipts, minimum: c.receipts.minimumCents ? euros(c.receipts.minimumCents) : ""}});

function Missing({items, what}: {items: string[]; what: string}) {
    if (!items.length) return null;
    return (
        <Alert variant="destructive">
            <AlertTriangle className="size-4"/>
            <AlertTitle>{what} ne peuvent pas encore être émis</AlertTitle>
            <AlertDescription>Il manque {items.join(", ")}.</AlertDescription>
        </Alert>
    );
}

function SwitchRow({id, label, description, checked, onChange}: {
    id: string; label: string; description?: string; checked: boolean; onChange: (v: boolean) => void;
}) {
    return (
        <div className="flex items-start justify-between gap-4 rounded-lg border p-4">
            <div className="grid gap-1">
                <Label htmlFor={id}>{label}</Label>
                {description && <p className="text-sm text-muted-foreground">{description}</p>}
            </div>
            <Switch id={id} checked={checked} onCheckedChange={onChange}/>
        </div>
    );
}

/**
 * Opens a specimen of the document, from the settings as they are on screen (unsaved changes
 * included): a made-up buyer or donor, stamped "SPÉCIMEN", nothing numbered or stored.
 */
function SpecimenButton({kind, config}: {kind: "invoice" | "receipt"; config: BillingConfig}) {
    const [loading, setLoading] = useState(false);
    const open = async () => {
        // Opened during the click: Safari blocks a window opened after the request
        const tab = window.open("", "_blank");
        setLoading(true);
        try {
            const res = await fetch("/api/finance/specimen", {
                method: "POST",
                headers: {"content-type": "application/json"},
                body: JSON.stringify({kind, config}),
            });
            if (!res.ok) throw new Error(String(res.status));
            const url = URL.createObjectURL(await res.blob());
            if (tab) tab.location.href = url;
            else window.location.href = url;
            setTimeout(() => URL.revokeObjectURL(url), 60_000);
        } catch {
            tab?.close();
            toast.error("L'aperçu n'a pas pu être généré");
        }
        setLoading(false);
    };
    return (
        <Button type="button" variant="outline" size="sm" className="self-start" disabled={loading} onClick={open}>
            {loading ? <Loader2 className="mr-2 size-4 animate-spin"/> : <FileSearch className="mr-2 size-4"/>}
            {kind === "invoice" ? "Aperçu d'une facture" : "Aperçu d'un reçu fiscal"}
        </Button>
    );
}

export function BillingSettings({initial}: {initial: BillingConfig}) {
    const [config, setConfig] = useState(initial);
    const [draft, setDraft] = useState(() => toDraft(initial));
    const [saving, setSaving] = useState(false);
    const [uploading, setUploading] = useState(false);
    const [signatureVersion, setSignatureVersion] = useState(0);
    const fileInput = useRef<HTMLInputElement>(null);

    const org = (key: keyof Draft["organization"]) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        setDraft(d => ({...d, organization: {...d.organization, [key]: e.target.value}}));
    const inv = <K extends keyof Draft["invoices"]>(key: K, value: Draft["invoices"][K]) =>
        setDraft(d => ({...d, invoices: {...d.invoices, [key]: value}}));
    const rec = <K extends keyof Draft["receipts"]>(key: K, value: Draft["receipts"][K]) =>
        setDraft(d => ({...d, receipts: {...d.receipts, [key]: value}}));

    const minimumCents = parseEuros(draft.receipts.minimum) ?? 0;
    const asConfig: BillingConfig = {...draft, receipts: {...draft.receipts, minimumCents: Number.isNaN(minimumCents) ? 0 : minimumCents}};
    const changed = JSON.stringify(toDraft(config)) !== JSON.stringify(draft);
    const year = new Date().getFullYear();

    const save = async () => {
        if (Number.isNaN(minimumCents)) {
            toast.error("Montant minimum invalide");
            return;
        }
        setSaving(true);
        try {
            const r = draft.receipts;
            const result = await saveBillingConfig({
                ...draft,
                receipts: {
                    enabled: r.enabled, prefix: r.prefix, quality: r.quality, qualityDetail: r.qualityDetail,
                    articles: r.articles, signatoryName: r.signatoryName, signatoryTitle: r.signatoryTitle,
                    signatoryEmail: r.signatoryEmail, letter: r.letter,
                    minimumCents, sendByEmail: r.sendByEmail,
                },
            });
            if ("error" in result) toast.error(result.error);
            else {
                setConfig(result.config!);
                setDraft(toDraft(result.config!));
                toast.success("Réglages enregistrés");
            }
        } catch {
            toast.error("Une erreur est survenue");
        }
        setSaving(false);
    };

    const uploadSignature = async (files: FileList | null) => {
        const file = files?.[0];
        if (!file) return;
        if (!["image/png", "image/jpeg"].includes(file.type)) {
            toast.error("La signature doit être une image PNG ou JPEG");
            return;
        }
        setUploading(true);
        try {
            const form = new FormData();
            form.append("file", file);
            const res = await fetch("/api/files", {method: "POST", body: form});
            if (!res.ok) throw new Error(String(res.status));
            const {id} = await res.json();
            const result = await setReceiptSignature(id);
            if ("error" in result) toast.error(result.error);
            else {
                setConfig(c => ({...c, receipts: {...c.receipts, signatureFileId: result.config!.receipts.signatureFileId}}));
                setDraft(d => ({...d, receipts: {...d.receipts, signatureFileId: result.config!.receipts.signatureFileId}}));
                setSignatureVersion(v => v + 1);
                toast.success("Signature enregistrée");
            }
        } catch {
            toast.error("La signature n'a pas pu être envoyée");
        }
        setUploading(false);
        if (fileInput.current) fileInput.current.value = "";
    };

    const removeSignature = async () => {
        const result = await setReceiptSignature(null).catch(() => ({error: "Une erreur est survenue"}));
        if ("error" in result) toast.error(result.error);
        else {
            setConfig(c => ({...c, receipts: {...c.receipts, signatureFileId: null}}));
            setDraft(d => ({...d, receipts: {...d.receipts, signatureFileId: null}}));
        }
    };

    return (
        <div className="flex flex-col gap-6">
            <Card>
                <CardHeader>
                    <CardTitle>L&apos;association</CardTitle>
                    <CardDescription>Ce que factures et reçus disent de l&apos;association. Chaque document garde ce qu&apos;il disait le jour de son émission.</CardDescription>
                </CardHeader>
                <CardContent className="grid gap-4 sm:grid-cols-2">
                    <div className={`${field} sm:col-span-2`}>
                        <Label htmlFor="org-name">Nom</Label>
                        <Input id="org-name" value={draft.organization.name} onChange={org("name")}/>
                    </div>
                    <div className={field}>
                        <Label htmlFor="org-tagline">Accroche (facultatif)</Label>
                        <Input id="org-tagline" value={draft.organization.tagline} onChange={org("tagline")}/>
                        <p className="text-xs text-muted-foreground">Sous le nom, dans l&apos;en-tête des documents.</p>
                    </div>
                    <div className={field}>
                        <Label htmlFor="org-legal">Forme juridique (facultatif)</Label>
                        <Input id="org-legal" placeholder="Association loi 1901" value={draft.organization.legalForm} onChange={org("legalForm")}/>
                        <p className="text-xs text-muted-foreground">Dans l&apos;en-tête et le pied de page.</p>
                    </div>
                    <div className={`${field} sm:col-span-2`}>
                        <Label htmlFor="org-address">Adresse</Label>
                        <Textarea id="org-address" rows={2} value={draft.organization.address} onChange={org("address")}
                                  placeholder="N° et rue, complément"/>
                    </div>
                    <div className={field}>
                        <Label htmlFor="org-postal">Code postal</Label>
                        <Input id="org-postal" value={draft.organization.postalCode} onChange={org("postalCode")}/>
                    </div>
                    <div className={field}>
                        <Label htmlFor="org-city">Ville</Label>
                        <Input id="org-city" value={draft.organization.city} onChange={org("city")}/>
                    </div>
                    <div className={field}>
                        <Label htmlFor="org-siret">SIREN ou SIRET (facultatif)</Label>
                        <Input id="org-siret" value={draft.organization.siret} onChange={org("siret")}/>
                    </div>
                    <div className={field}>
                        <Label htmlFor="org-rna">N° RNA (facultatif)</Label>
                        <Input id="org-rna" placeholder="W…" value={draft.organization.rna} onChange={org("rna")}/>
                    </div>
                    <div className={`${field} sm:col-span-2`}>
                        <Label htmlFor="org-purpose">Objet de l&apos;association (reçus fiscaux)</Label>
                        <Textarea id="org-purpose" rows={2} value={draft.organization.purpose} onChange={org("purpose")}
                                  placeholder="Tel qu'il figure dans les statuts"/>
                    </div>
                    <div className={field}>
                        <Label htmlFor="org-email">E-mail de contact (facultatif)</Label>
                        <Input id="org-email" type="email" value={draft.organization.email} onChange={org("email")}/>
                        <p className="text-xs text-muted-foreground">Les réponses aux e-mails des reçus y arrivent.</p>
                    </div>
                    <div className={field}>
                        <Label htmlFor="org-website">Site (facultatif)</Label>
                        <Input id="org-website" value={draft.organization.website} onChange={org("website")}/>
                    </div>
                </CardContent>
            </Card>

            <Card>
                <CardHeader>
                    <CardTitle>Factures de la boutique</CardTitle>
                    <CardDescription>
                        Une facture acquittée par commande payée, numérotée sans trou par année. Une commande payée puis
                        annulée reçoit un avoir. Le don éventuel joint à la commande n&apos;y figure pas : il a son reçu fiscal.
                    </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                    <SwitchRow id="inv-enabled" label="Émettre les factures automatiquement" checked={draft.invoices.enabled}
                               onChange={v => inv("enabled", v)}/>
                    {draft.invoices.enabled && <Missing items={missingForInvoices(asConfig)} what="Les factures"/>}
                    <SpecimenButton kind="invoice" config={asConfig}/>
                    <div className="grid gap-4 sm:grid-cols-2">
                        <div className={field}>
                            <Label htmlFor="inv-prefix">Préfixe des factures</Label>
                            <Input id="inv-prefix" maxLength={6} className="uppercase" value={draft.invoices.prefix}
                                   onChange={e => inv("prefix", e.target.value.toUpperCase())}/>
                            <p className="text-xs text-muted-foreground">Ex. : {documentNumber(draft.invoices.prefix || "F", year, 1)}</p>
                        </div>
                        <div className={field}>
                            <Label htmlFor="inv-credit">Préfixe des avoirs</Label>
                            <Input id="inv-credit" maxLength={6} className="uppercase" value={draft.invoices.creditNotePrefix}
                                   onChange={e => inv("creditNotePrefix", e.target.value.toUpperCase())}/>
                            <p className="text-xs text-muted-foreground">Ex. : {documentNumber(draft.invoices.creditNotePrefix || "AV", year, 1)}</p>
                        </div>
                    </div>
                    <div className={field}>
                        <Label htmlFor="inv-vat">Mention de TVA</Label>
                        <Input id="inv-vat" value={draft.invoices.vatMention} onChange={e => inv("vatMention", e.target.value)}/>
                        <p className="text-xs text-muted-foreground">
                            À valider avec votre trésorerie : « TVA non applicable, article 293 B du CGI » (franchise en
                            base) ou « TVA non applicable, article 261-7-1° b du CGI » (activités exonérées).
                        </p>
                    </div>
                    <div className={field}>
                        <Label htmlFor="inv-footer">Pied de facture (facultatif)</Label>
                        <Textarea id="inv-footer" rows={2} value={draft.invoices.footer} onChange={e => inv("footer", e.target.value)}
                                  placeholder="Ex. : Association loi 1901 déclarée en préfecture de…"/>
                    </div>
                    <SwitchRow id="inv-mail" label="Joindre la facture à l'e-mail de confirmation"
                               description="Sinon, l'acheteur la télécharge depuis la page de sa commande."
                               checked={draft.invoices.sendByEmail} onChange={v => inv("sendByEmail", v)}/>
                </CardContent>
            </Card>

            <Card>
                <CardHeader>
                    <CardTitle>Reçus fiscaux des dons</CardTitle>
                    <CardDescription>
                        Un reçu par don payé (page Don ou don ajouté à une commande), conforme au modèle Cerfa 11580,
                        numéroté sans trou par année. Le reçu exige le nom et l&apos;adresse complète du donateur : sans
                        eux, il attend dans Dons et factures.
                    </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                    <Alert>
                        <AlertTriangle className="size-4"/>
                        <AlertTitle>Avant d&apos;activer</AlertTitle>
                        <AlertDescription>
                            Seul un organisme éligible (intérêt général, utilité publique…) peut délivrer des reçus fiscaux ;
                            en délivrer à tort est sanctionné. Si HelloAsso émet déjà des reçus pour vos dons, désactivez
                            ses reçus dans votre espace HelloAsso pour qu&apos;un don n&apos;en reçoive pas deux.
                        </AlertDescription>
                    </Alert>
                    <SwitchRow id="rec-enabled" label="Émettre les reçus automatiquement" checked={draft.receipts.enabled}
                               onChange={v => rec("enabled", v)}/>
                    {draft.receipts.enabled && <Missing items={missingForReceipts(asConfig)} what="Les reçus"/>}
                    <SpecimenButton kind="receipt" config={asConfig}/>
                    <div className="grid gap-4 sm:grid-cols-2">
                        <div className={field}>
                            <Label htmlFor="rec-prefix">Préfixe des reçus</Label>
                            <Input id="rec-prefix" maxLength={6} className="uppercase" value={draft.receipts.prefix}
                                   onChange={e => rec("prefix", e.target.value.toUpperCase())}/>
                            <p className="text-xs text-muted-foreground">Ex. : {documentNumber(draft.receipts.prefix || "RF", year, 1)}</p>
                        </div>
                        <div className={field}>
                            <Label htmlFor="rec-min">Montant minimum (facultatif)</Label>
                            <Input id="rec-min" inputMode="decimal" placeholder="0" value={draft.receipts.minimum}
                                   onChange={e => rec("minimum", e.target.value)}/>
                            <p className="text-xs text-muted-foreground">En euros ; en dessous, le reçu s&apos;émet à la main.</p>
                        </div>
                    </div>
                    <div className={field}>
                        <Label htmlFor="rec-quality">Qualité de l&apos;association</Label>
                        <Select value={draft.receipts.quality} onValueChange={v => rec("quality", v as ReceiptQuality)}>
                            <SelectTrigger id="rec-quality"><SelectValue/></SelectTrigger>
                            <SelectContent>
                                {Object.entries(RECEIPT_QUALITIES).map(([k, label]) => <SelectItem key={k} value={k}>{label}</SelectItem>)}
                            </SelectContent>
                        </Select>
                    </div>
                    {(draft.receipts.quality === "public_utility" || draft.receipts.quality === "other") && (
                        <div className={field}>
                            <Label htmlFor="rec-detail">
                                {draft.receipts.quality === "public_utility" ? "Décret de reconnaissance (date, publication au JO)" : "Nature de l'organisme"}
                            </Label>
                            <Input id="rec-detail" value={draft.receipts.qualityDetail} onChange={e => rec("qualityDetail", e.target.value)}/>
                        </div>
                    )}
                    <fieldset className="flex flex-col gap-2">
                        <legend className="mb-1 text-sm font-medium">Réduction d&apos;impôt prévue à l&apos;article</legend>
                        {(Object.entries(RECEIPT_ARTICLES) as [ReceiptArticle, string][]).map(([k, label]) => (
                            <Label key={k} htmlFor={`art-${k}`} className="flex items-center gap-2 font-normal">
                                <Checkbox id={`art-${k}`} checked={draft.receipts.articles.includes(k)}
                                          onCheckedChange={v => rec("articles", v === true
                                              ? Object.keys(RECEIPT_ARTICLES).filter(a => a === k || draft.receipts.articles.includes(a as ReceiptArticle)) as ReceiptArticle[]
                                              : draft.receipts.articles.filter(a => a !== k))}/>
                                {label}
                            </Label>
                        ))}
                    </fieldset>
                    <div className="grid gap-4 sm:grid-cols-2">
                        <div className={field}>
                            <Label htmlFor="rec-signer">Signataire</Label>
                            <Input id="rec-signer" placeholder="Prénom Nom" value={draft.receipts.signatoryName}
                                   onChange={e => rec("signatoryName", e.target.value)}/>
                        </div>
                        <div className={field}>
                            <Label htmlFor="rec-title">Sa qualité</Label>
                            <Input id="rec-title" placeholder="Président·e, trésorier·e…" value={draft.receipts.signatoryTitle}
                                   onChange={e => rec("signatoryTitle", e.target.value)}/>
                        </div>
                    </div>
                    <div className={field}>
                        <Label htmlFor="rec-email">E-mail sous la signature (facultatif)</Label>
                        <Input id="rec-email" type="email" value={draft.receipts.signatoryEmail}
                               onChange={e => rec("signatoryEmail", e.target.value)}/>
                    </div>
                    <div className={field}>
                        <Label htmlFor="rec-letter">Lettre au donateur</Label>
                        <Textarea id="rec-letter" rows={5} value={draft.receipts.letter} onChange={e => rec("letter", e.target.value)}/>
                        <p className="text-xs text-muted-foreground">
                            Imprimée après « Madame, Monsieur, », avant le reçu lui-même. Une ligne vide sépare deux paragraphes.
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 rounded-lg border p-4">
                        <div className="flex h-16 w-40 items-center justify-center rounded border bg-white">
                            {config.receipts.signatureFileId
                                // eslint-disable-next-line @next/next/no-img-element
                                ? <img src={`/api/finance/signature?v=${signatureVersion}`} alt="Signature" className="max-h-14 max-w-36 object-contain"/>
                                : <span className="text-xs text-muted-foreground">Pas de signature</span>}
                        </div>
                        <div className="flex flex-col gap-2">
                            <p className="text-sm text-muted-foreground">Signature scannée, de préférence en PNG sur fond transparent : elle est apposée automatiquement sur chaque reçu.</p>
                            <div className="flex gap-2">
                                <Button type="button" size="sm" variant="outline" disabled={uploading} onClick={() => fileInput.current?.click()}>
                                    {uploading ? <Loader2 className="mr-2 size-4 animate-spin"/> : <ImagePlus className="mr-2 size-4"/>}
                                    {config.receipts.signatureFileId ? "Remplacer" : "Ajouter"}
                                </Button>
                                {config.receipts.signatureFileId && (
                                    <Button type="button" size="sm" variant="ghost" className="text-destructive" onClick={removeSignature}>
                                        <Trash2 className="mr-2 size-4"/> Retirer
                                    </Button>
                                )}
                            </div>
                            <input ref={fileInput} type="file" accept="image/png,image/jpeg" className="hidden"
                                   onChange={e => uploadSignature(e.target.files)}/>
                        </div>
                    </div>
                    <SwitchRow id="rec-mail" label="Envoyer le reçu par e-mail au donateur"
                               description="Avec la confirmation de commande pour un don joint à un achat, dans un e-mail de remerciement sinon."
                               checked={draft.receipts.sendByEmail} onChange={v => rec("sendByEmail", v)}/>
                </CardContent>
            </Card>

            {changed && (
                <div role="region" aria-label="Modifications non enregistrées"
                     className="fixed bottom-6 left-1/2 z-40 flex w-[min(36rem,calc(100vw-2rem))] -translate-x-1/2 flex-wrap items-center gap-3 rounded-xl border bg-background p-3 pl-4 shadow-lg md:left-[calc(50%+var(--sidebar-width,16rem)/2)]">
                    <span className="flex-1 text-sm font-medium">Modifications non enregistrées</span>
                    <Button variant="ghost" size="sm" disabled={saving} onClick={() => setDraft(toDraft(config))}>Annuler</Button>
                    <Button size="sm" onClick={save} disabled={saving}>
                        {saving && <Loader2 className="mr-2 size-4 animate-spin"/>} Enregistrer
                    </Button>
                </div>
            )}
        </div>
    );
}
