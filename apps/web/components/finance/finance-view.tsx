"use client";

import {useState} from "react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {toast} from "sonner";
import {Ban, Download, FileText, Loader2, Mail, Pencil, Settings} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Badge} from "@/components/ui/badge";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {Checkbox} from "@/components/ui/checkbox";
import {Tabs, TabsContent, TabsList, TabsTrigger} from "@/components/ui/tabs";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {formatPrice} from "@/lib/shop";
import {receiptDonor} from "@/lib/billing";
import {EMPTY_COMPANY} from "@/lib/company";
import {CompanyFields} from "@/components/company-fields";
import {RadioGroup, RadioGroupItem} from "@/components/ui/radio-group";
import {
    type AdminDonation,
    cancelReceipt,
    type DonorInput,
    getFinanceData,
    issueInvoice,
    issueReceipt,
    reissueReceipt,
    resendReceipt,
    updateDonor,
} from "@/app/actions/finance";

type Data = Awaited<ReturnType<typeof getFinanceData>>;

const day = (d: Date | string) => new Date(d).toLocaleDateString("fr-FR", {timeZone: "Europe/Paris"});

export function FinanceView({data}: {data: Data}) {
    const router = useRouter();
    const refresh = () => router.refresh();
    const totalDonations = data.donations.reduce((s, d) => s + d.amountCents, 0);
    const validReceipts = data.donations.flatMap(d => d.receipts.filter(r => !r.cancelledAt));
    const invoiced = data.invoices.reduce((s, i) => s + (i.kind === "INVOICE" ? i.totalCents : -i.totalCents), 0);

    return (
        <div className="flex flex-col gap-6">
            <div className="flex flex-wrap items-center gap-3">
                <Select value={String(data.year)} onValueChange={y => router.push(`/app/dons?annee=${y}`)}>
                    <SelectTrigger className="w-32" aria-label="Année"><SelectValue/></SelectTrigger>
                    <SelectContent>{data.years.map(y => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}</SelectContent>
                </Select>
                <Button asChild variant="outline" size="sm">
                    <a href={`/api/finance/export?annee=${data.year}`}><Download className="mr-2 size-4"/> Reçus {data.year} (tableur)</a>
                </Button>
                <Button asChild variant="outline" size="sm" className="ml-auto">
                    <Link href="/app/admin/settings/documents"><Settings className="mr-2 size-4"/> Réglages</Link>
                </Button>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
                <Stat label={`Dons reçus en ${data.year}`} value={formatPrice(totalDonations)} detail={`${data.donations.length} don${data.donations.length > 1 ? "s" : ""}`}/>
                <Stat label="Reçus fiscaux en vigueur" value={String(validReceipts.length)}
                      detail={data.receiptsEnabled ? "Émission automatique activée" : "Émission automatique désactivée"}/>
                <Stat label={`Facturé en ${data.year}`} value={formatPrice(invoiced)}
                      detail={data.invoicesEnabled ? "Émission automatique activée" : "Émission automatique désactivée"}/>
            </div>

            <Tabs defaultValue="donations">
                <TabsList>
                    <TabsTrigger value="donations">Dons</TabsTrigger>
                    <TabsTrigger value="invoices">
                        Factures{data.toInvoice.length > 0 && <Badge variant="secondary" className="ml-2 h-5 px-1.5">{data.toInvoice.length}</Badge>}
                    </TabsTrigger>
                </TabsList>
                <TabsContent value="donations" className="mt-4">
                    {data.donations.length === 0 ? (
                        <p className="py-8 text-center text-sm text-muted-foreground">Aucun don payé en {data.year}.</p>
                    ) : (
                        <ul className="divide-y rounded-xl border bg-card">
                            {data.donations.map(d => <DonationRow key={d.id} donation={d} onChange={refresh}/>)}
                        </ul>
                    )}
                </TabsContent>
                <TabsContent value="invoices" className="mt-4 flex flex-col gap-6">
                    {data.toInvoice.length > 0 && (
                        <section className="flex flex-col gap-2 rounded-xl border border-dashed p-4">
                            <h3 className="font-semibold">Commandes payées sans facture</h3>
                            <p className="text-sm text-muted-foreground">
                                Payées avant l&apos;activation des factures, ou quand il manquait des informations.
                            </p>
                            <ul className="flex flex-col gap-2">
                                {data.toInvoice.map(o => <ToInvoiceRow key={o.id} order={o} onDone={refresh}/>)}
                            </ul>
                        </section>
                    )}
                    {data.invoices.length === 0 ? (
                        <p className="py-8 text-center text-sm text-muted-foreground">Aucune facture émise en {data.year}.</p>
                    ) : (
                        <ul className="divide-y rounded-xl border bg-card">
                            {data.invoices.map(i => (
                                <li key={i.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 p-4">
                                    <span className="font-mono text-sm font-semibold">{i.number}</span>
                                    {i.kind === "CREDIT_NOTE"
                                        ? <Badge variant="outline">Avoir de {i.credits?.number}</Badge>
                                        : i.creditNote && <Badge variant="secondary">Annulée par {i.creditNote.number}</Badge>}
                                    <span className="min-w-0 flex-1 truncate">{i.buyerName}</span>
                                    {i.shopOrder && <span className="text-sm text-muted-foreground">Commande {i.shopOrder.reference}</span>}
                                    <span className="font-medium tabular-nums">{i.kind === "CREDIT_NOTE" ? "−" : ""}{formatPrice(i.totalCents)}</span>
                                    <span className="text-sm text-muted-foreground">{day(i.issuedAt)}</span>
                                    <Button asChild size="sm" variant="outline">
                                        <a href={`/api/finance/invoices/${i.id}`} target="_blank" rel="noopener"><FileText className="mr-1.5 size-4"/> PDF</a>
                                    </Button>
                                </li>
                            ))}
                        </ul>
                    )}
                </TabsContent>
            </Tabs>
        </div>
    );
}

function Stat({label, value, detail}: {label: string; value: string; detail: string}) {
    return (
        <div className="rounded-xl border bg-card p-4">
            <p className="text-sm text-muted-foreground">{label}</p>
            <p className="text-2xl font-semibold tabular-nums">{value}</p>
            <p className="text-xs text-muted-foreground">{detail}</p>
        </div>
    );
}

function ToInvoiceRow({order, onDone}: {order: Data["toInvoice"][number]; onDone: () => void}) {
    const [busy, setBusy] = useState(false);
    const issue = async () => {
        setBusy(true);
        const result = await issueInvoice(order.id).catch(() => ({error: "Une erreur est survenue"}));
        if ("error" in result) toast.error(result.error);
        else {
            toast.success("Facture émise");
            onDone();
        }
        setBusy(false);
    };
    return (
        <li className="flex flex-wrap items-center gap-3 text-sm">
            <span className="font-mono font-semibold">{order.reference}</span>
            <span className="flex-1">{order.firstName} {order.lastName}</span>
            <span className="tabular-nums">{formatPrice(order.totalCents - order.donationCents)}</span>
            {order.paidAt && <span className="text-muted-foreground">{day(order.paidAt)}</span>}
            <Button size="sm" variant="outline" disabled={busy} onClick={issue}>
                {busy && <Loader2 className="mr-2 size-4 animate-spin"/>} Émettre la facture
            </Button>
        </li>
    );
}

function DonationRow({donation: d, onChange}: {donation: AdminDonation; onChange: () => void}) {
    const [dialog, setDialog] = useState<"donor" | "issue" | "reissue" | {cancel: string} | null>(null);
    const [busy, setBusy] = useState(false);
    const current = d.receipts.find(r => !r.cancelledAt);
    const cancelled = d.receipts.filter(r => r.cancelledAt);
    const person = `${d.firstName ?? ""} ${d.lastName ?? ""}`.trim();
    const complete = !!receiptDonor(d) && (!!d.companyName || (!!d.firstName && !!d.lastName));

    const resend = async (id: string) => {
        setBusy(true);
        const result = await resendReceipt(id).catch(() => ({error: "Une erreur est survenue"}));
        if ("error" in result) toast.error(result.error);
        else {
            toast.success("Reçu envoyé");
            onChange();
        }
        setBusy(false);
    };

    return (
        <li className="flex flex-col gap-2 p-4">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="font-medium">{d.companyName || person || "Donateur inconnu"}</span>
                {d.companyName && <Badge variant="secondary">Entreprise</Badge>}
                {d.companyName && person && <span className="text-sm text-muted-foreground">{person}</span>}
                {d.email && <span className="text-sm text-muted-foreground">{d.email}</span>}
                <Badge variant="outline">{d.orderReference ? `Commande ${d.orderReference}` : d.recurring ? "Don mensuel" : "Page Don"}</Badge>
                <span className="ml-auto font-semibold tabular-nums">{formatPrice(d.amountCents)}</span>
                <span className="text-sm text-muted-foreground">{day(d.paidAt)}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
                {current ? (
                    <>
                        <Badge>Reçu {current.number}</Badge>
                        <span className="text-muted-foreground">
                            émis le {day(current.issuedAt)}{current.emailedAt ? `, envoyé le ${day(current.emailedAt)}` : ", pas envoyé"}
                        </span>
                        <span className="flex-1"/>
                        <Button asChild size="sm" variant="outline">
                            <a href={`/api/finance/receipts/${current.id}`} target="_blank" rel="noopener"><FileText className="mr-1.5 size-4"/> PDF</a>
                        </Button>
                        {d.email && (
                            <Button size="sm" variant="outline" disabled={busy} onClick={() => resend(current.id)}>
                                <Mail className="mr-1.5 size-4"/> {current.emailedAt ? "Renvoyer" : "Envoyer"}
                            </Button>
                        )}
                        <Button size="sm" variant="outline" onClick={() => setDialog("reissue")}>
                            <Pencil className="mr-1.5 size-4"/> Modifier
                        </Button>
                        <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setDialog({cancel: current.id})}>
                            <Ban className="mr-1.5 size-4"/> Annuler
                        </Button>
                    </>
                ) : (
                    <>
                        <Badge variant="secondary">Pas de reçu</Badge>
                        {!complete && <span className="text-muted-foreground">Coordonnées incomplètes</span>}
                        <span className="flex-1"/>
                        <Button size="sm" variant="outline" onClick={() => setDialog("donor")}>
                            <Pencil className="mr-1.5 size-4"/> Coordonnées
                        </Button>
                        <Button size="sm" disabled={!complete} onClick={() => setDialog("issue")}>Émettre le reçu</Button>
                    </>
                )}
            </div>
            {cancelled.map(r => (
                <p key={r.id} className="text-xs text-muted-foreground">
                    Reçu {r.number} annulé le {day(r.cancelledAt!)} : {r.cancelReason}
                    {" · "}<a className="underline" href={`/api/finance/receipts/${r.id}`} target="_blank" rel="noopener">PDF</a>
                </p>
            ))}
            {dialog === "donor" && <DonorDialog donation={d} onClose={() => setDialog(null)} onSaved={onChange}/>}
            {dialog === "reissue" && current && (
                <DonorDialog donation={d} receipt={current} onClose={() => setDialog(null)} onSaved={onChange}/>
            )}
            {dialog === "issue" && <IssueDialog donation={d} onClose={() => setDialog(null)} onDone={onChange}/>}
            {dialog && typeof dialog === "object" && <CancelDialog receiptId={dialog.cancel} onClose={() => setDialog(null)} onDone={onChange}/>}
        </li>
    );
}

/** The donor's details; with a receipt in force, saving them replaces it with a corrected one. */
function DonorDialog({donation: d, receipt, onClose, onSaved}: {
    donation: AdminDonation;
    receipt?: AdminDonation["receipts"][number];
    onClose: () => void;
    onSaved: () => void;
}) {
    const address = {address: d.address ?? "", postalCode: d.postalCode ?? "", city: d.city ?? "", country: d.country ?? "France"};
    const [kind, setKind] = useState<DonorInput["kind"]>(d.companyName ? "company" : "person");
    const [person, setPerson] = useState({
        firstName: d.firstName ?? "", lastName: d.lastName ?? "", email: d.email ?? "",
        ...(d.companyName ? {address: "", postalCode: "", city: "", country: "France"} : address),
    });
    const [company, setCompany] = useState(d.companyName
        ? {name: d.companyName, legalForm: d.companyLegalForm ?? "", number: d.companyNumber ?? "", ...address}
        : EMPTY_COMPANY);
    const [reason, setReason] = useState("");
    const [send, setSend] = useState(!!d.email);
    const [saving, setSaving] = useState(false);

    const save = async () => {
        const {firstName, lastName, email} = person;
        const donor: DonorInput = kind === "company" ? {kind, firstName, lastName, email, company} : {kind, ...person};
        setSaving(true);
        try {
            const result = receipt
                ? await reissueReceipt(receipt.id, donor, reason, send && !!email.trim())
                : await updateDonor(d.id, donor);
            if ("error" in result) toast.error(result.error);
            else {
                if (!("number" in result)) toast.success("Coordonnées enregistrées");
                else if (send && email.trim() && !result.sent) toast.warning(`Reçu ${result.number} émis, mais l'e-mail n'est pas parti`);
                else toast.success(`Reçu ${result.number} émis${result.sent ? " et envoyé" : ""}`);
                onSaved();
                onClose();
            }
        } catch {
            toast.error("Une erreur est survenue");
        }
        setSaving(false);
    };
    const input = (k: keyof typeof person, label: string, className = "") => (
        <div className={`flex flex-col gap-1.5 ${className}`}>
            <Label htmlFor={`donor-${k}`}>{label}</Label>
            <Input id={`donor-${k}`} value={person[k]} onChange={e => setPerson(p => ({...p, [k]: e.target.value}))}/>
        </div>
    );
    return (
        <Dialog open onOpenChange={o => !o && onClose()}>
            <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>{receipt ? `Modifier le reçu ${receipt.number}` : "Coordonnées du donateur"}</DialogTitle>
                    <DialogDescription>
                        {receipt
                            ? "Un reçu émis ne se réécrit pas : celui-ci sera annulé, et un nouveau reçu corrigé, avec le numéro suivant, l'annulera et le remplacera. Le montant et la date du don ne changent pas."
                            : "Le reçu fiscal les reprend : nom et adresse complète sont obligatoires."}
                    </DialogDescription>
                </DialogHeader>
                <RadioGroup value={kind} onValueChange={v => setKind(v as DonorInput["kind"])} className="flex gap-6" aria-label="Type de donateur">
                    <Label htmlFor="donor-kind-person" className="flex items-center gap-2 font-normal">
                        <RadioGroupItem value="person" id="donor-kind-person"/> Particulier
                    </Label>
                    <Label htmlFor="donor-kind-company" className="flex items-center gap-2 font-normal">
                        <RadioGroupItem value="company" id="donor-kind-company"/> Entreprise
                    </Label>
                </RadioGroup>
                {kind === "company" && <CompanyFields value={company} onChange={setCompany} idPrefix="donor-company"/>}
                <div className="grid gap-3 sm:grid-cols-2">
                    {input("firstName", kind === "company" ? "Prénom du contact" : "Prénom")}
                    {input("lastName", kind === "company" ? "Nom du contact" : "Nom")}
                    {input("email", "E-mail", "sm:col-span-2")}
                    {kind === "person" && (
                        <>
                            {input("address", "Adresse", "sm:col-span-2")}
                            {input("postalCode", "Code postal")}
                            {input("city", "Ville")}
                            {input("country", "Pays", "sm:col-span-2")}
                        </>
                    )}
                </div>
                {receipt && (
                    <>
                        <div className="flex flex-col gap-1.5">
                            <Label htmlFor="reissue-reason">Motif de la modification</Label>
                            <Input id="reissue-reason" maxLength={200} value={reason} placeholder="Ex. : don fait au nom de l'entreprise"
                                   onChange={e => setReason(e.target.value)}/>
                        </div>
                        {person.email.trim() && (
                            <Label htmlFor="reissue-send" className="flex items-center gap-2 font-normal">
                                <Checkbox id="reissue-send" checked={send} onCheckedChange={v => setSend(v === true)}/> Envoyer le nouveau
                                reçu à {person.email}
                            </Label>
                        )}
                    </>
                )}
                <DialogFooter>
                    <Button variant="outline" onClick={onClose}>Fermer</Button>
                    <Button disabled={saving || (!!receipt && !reason.trim())} onClick={save}>
                        {saving && <Loader2 className="mr-2 size-4 animate-spin"/>} {receipt ? "Émettre le reçu corrigé" : "Enregistrer"}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

function IssueDialog({donation: d, onClose, onDone}: {donation: AdminDonation; onClose: () => void; onDone: () => void}) {
    const [send, setSend] = useState(!!d.email);
    const [busy, setBusy] = useState(false);
    const issue = async () => {
        setBusy(true);
        const result = await issueReceipt(d.id, send).catch(() => ({error: "Une erreur est survenue"}));
        setBusy(false);
        if ("error" in result) toast.error(result.error);
        else {
            toast.success(result.sent ? "Reçu émis et envoyé" : "Reçu émis");
            onDone();
            onClose();
        }
    };
    return (
        <Dialog open onOpenChange={o => !o && onClose()}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Émettre le reçu fiscal ?</DialogTitle>
                    <DialogDescription>
                        Reçu de {formatPrice(d.amountCents)} pour {d.companyName || `${d.firstName} ${d.lastName}`}. Il prend le prochain numéro de
                        l&apos;année ; ensuite, le modifier l&apos;annule et en émet un autre.
                    </DialogDescription>
                </DialogHeader>
                {d.email && (
                    <Label htmlFor="issue-send" className="flex items-center gap-2 font-normal">
                        <Checkbox id="issue-send" checked={send} onCheckedChange={v => setSend(v === true)}/> L&apos;envoyer à {d.email}
                    </Label>
                )}
                <DialogFooter>
                    <Button variant="outline" onClick={onClose}>Annuler</Button>
                    <Button disabled={busy} onClick={issue}>{busy && <Loader2 className="mr-2 size-4 animate-spin"/>} Émettre</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

function CancelDialog({receiptId, onClose, onDone}: {receiptId: string; onClose: () => void; onDone: () => void}) {
    const [reason, setReason] = useState("");
    const [busy, setBusy] = useState(false);
    const cancel = async () => {
        setBusy(true);
        const result = await cancelReceipt(receiptId, reason).catch(() => ({error: "Une erreur est survenue"}));
        setBusy(false);
        if ("error" in result) toast.error(result.error);
        else {
            toast.success("Reçu annulé");
            onDone();
            onClose();
        }
    };
    return (
        <Dialog open onOpenChange={o => !o && onClose()}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Annuler ce reçu fiscal ?</DialogTitle>
                    <DialogDescription>
                        Il reste dans la liste avec son numéro, marqué annulé. Prévenez le donateur ; un reçu corrigé peut
                        ensuite être émis (don remboursé : n&apos;en émettez pas).
                    </DialogDescription>
                </DialogHeader>
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="cancel-reason">Motif</Label>
                    <Input id="cancel-reason" maxLength={255} value={reason} placeholder="Ex. : erreur d'adresse, don remboursé"
                           onChange={e => setReason(e.target.value)}/>
                </div>
                <DialogFooter>
                    <Button variant="outline" onClick={onClose}>Garder le reçu</Button>
                    <Button variant="destructive" disabled={busy || !reason.trim()} onClick={cancel}>
                        {busy && <Loader2 className="mr-2 size-4 animate-spin"/>} Annuler le reçu
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
