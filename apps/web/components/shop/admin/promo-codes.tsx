"use client";

import {useState} from "react";
import {toast} from "sonner";
import {Edit, Loader2, Plus, Trash2} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {Switch} from "@/components/ui/switch";
import {Badge} from "@/components/ui/badge";
import {RadioGroup, RadioGroupItem} from "@/components/ui/radio-group";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {useConfirm} from "@/components/ui/confirm-dialog";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {normalizePromoCode, parisDateString, promoLabel, promoProblem} from "@/lib/shop";
import {type AdminPromoCode, deletePromoCode, savePromoCode, setPromoCodeActive} from "@/app/actions/shopAdmin";
import {euros, parseEuros} from "./shop-settings";

type Setter = (update: (codes: AdminPromoCode[]) => AdminPromoCode[]) => void;

const day = (d: Date | string) => new Date(d).toLocaleDateString("fr-FR", {timeZone: "Europe/Paris"});

function period(p: AdminPromoCode): string {
    if (p.startsAt && p.endsAt) return `du ${day(p.startsAt)} au ${day(p.endsAt)}`;
    if (p.startsAt) return `à partir du ${day(p.startsAt)}`;
    if (p.endsAt) return `jusqu'au ${day(p.endsAt)}`;
    return "sans limite de date";
}

/** Whether buyers can use it now, and why not. */
function state(p: AdminPromoCode): {label: string; ok: boolean} {
    if (!p.active) return {label: "Désactivé", ok: false};
    const problem = promoProblem(p, p.uses);
    if (!problem) return {label: "Utilisable", ok: true};
    if (problem.includes("pas encore")) return {label: "À venir", ok: false};
    if (problem.includes("expiré")) return {label: "Expiré", ok: false};
    return {label: "Épuisé", ok: false};
}

export function PromoCodes({codes, setCodes}: {codes: AdminPromoCode[]; setCodes: Setter}) {
    const [editing, setEditing] = useState<AdminPromoCode | "new" | null>(null);
    const [confirm, confirmDialog] = useConfirm();

    const toggle = async (p: AdminPromoCode, active: boolean) => {
        setCodes(list => list.map(c => c.id === p.id ? {...c, active} : c));
        try {
            await setPromoCodeActive(p.id, active);
        } catch {
            setCodes(list => list.map(c => c.id === p.id ? {...c, active: !active} : c));
            toast.error("Changement non enregistré");
        }
    };

    const remove = async (p: AdminPromoCode) => {
        if (!await confirm({
            title: `Supprimer le code ${p.code} ?`,
            description: "Les commandes qui l'ont utilisé le gardent. Pour l'arrêter seulement, désactivez-le.",
            action: "Supprimer",
            destructive: true,
        })) return;
        try {
            await deletePromoCode(p.id);
            setCodes(list => list.filter(c => c.id !== p.id));
        } catch {
            toast.error("Erreur lors de la suppression");
        }
    };

    return (
        <Card>
            {confirmDialog}
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-4 sm:flex-nowrap">
                <div className="grid min-w-0 flex-1 gap-1.5">
                    <CardTitle>Codes promo</CardTitle>
                    <CardDescription>
                        Les acheteurs saisissent un code dans leur panier ; la réduction est vérifiée à nouveau au
                        moment de payer. Chaque changement ici est enregistré aussitôt.
                    </CardDescription>
                </div>
                <Button size="sm" className="shrink-0" onClick={() => setEditing("new")}><Plus className="mr-2 size-4"/> Nouveau code</Button>
            </CardHeader>
            <CardContent>
                {codes.length === 0 ? (
                    <p className="rounded-lg border border-dashed py-6 text-center text-sm text-muted-foreground">Aucun code promo.</p>
                ) : (
                    <ul className="flex flex-col gap-2">
                        {codes.map(p => {
                            const s = state(p);
                            return (
                                <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border p-3">
                                    <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="font-mono font-semibold">{p.code}</span>
                                            <Badge variant={s.ok ? "default" : "secondary"}>{s.label}</Badge>
                                        </div>
                                        <p className="text-sm text-muted-foreground">
                                            {promoLabel(p)} · {period(p)} · {p.uses}{p.maxUses !== null ? ` / ${p.maxUses}` : ""} utilisation{p.uses > 1 ? "s" : ""}
                                        </p>
                                    </div>
                                    <Switch checked={p.active} onCheckedChange={v => toggle(p, v)} aria-label={`Code ${p.code} actif`}/>
                                    <Button size="sm" variant="outline" onClick={() => setEditing(p)}>
                                        <Edit className="size-4 sm:mr-1.5"/><span className="hidden sm:inline">Modifier</span>
                                    </Button>
                                    <Button size="sm" variant="ghost" className="text-destructive" aria-label={`Supprimer le code ${p.code}`} onClick={() => remove(p)}>
                                        <Trash2 className="size-4"/>
                                    </Button>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </CardContent>
            {editing && (
                <PromoDialog promo={editing === "new" ? null : editing} onClose={() => setEditing(null)}
                             onSaved={saved => setCodes(list => list.some(c => c.id === saved.id)
                                 ? list.map(c => c.id === saved.id ? saved : c) : [saved, ...list])}/>
            )}
        </Card>
    );
}

function PromoDialog({promo, onClose, onSaved}: {
    promo: AdminPromoCode | null;
    onClose: () => void;
    onSaved: (p: AdminPromoCode) => void;
}) {
    const [code, setCode] = useState(promo?.code ?? "");
    const [kind, setKind] = useState<"AMOUNT" | "PERCENT">(promo?.kind ?? "PERCENT");
    const [value, setValue] = useState(promo ? (promo.kind === "AMOUNT" ? euros(promo.value) : String(promo.value)) : "");
    const [includesShipping, setIncludesShipping] = useState(promo?.includesShipping ?? false);
    const [limitDates, setLimitDates] = useState(!!(promo?.startsAt || promo?.endsAt));
    const [startsOn, setStartsOn] = useState(promo?.startsAt ? parisDateString(new Date(promo.startsAt)) : "");
    const [endsOn, setEndsOn] = useState(promo?.endsAt ? parisDateString(new Date(promo.endsAt)) : "");
    const [limitUses, setLimitUses] = useState(promo?.maxUses != null);
    const [maxUses, setMaxUses] = useState(promo?.maxUses != null ? String(promo.maxUses) : "");
    const [active, setActive] = useState(promo?.active ?? true);
    const [saving, setSaving] = useState(false);

    const save = async () => {
        const amount = kind === "AMOUNT" ? parseEuros(value) : Number(value.replace(",", "."));
        if (amount === null || !Number.isFinite(amount) || amount <= 0 || (kind === "PERCENT" && !Number.isInteger(amount))) {
            toast.error(kind === "AMOUNT" ? "Indiquez un montant en euros" : "Indiquez un pourcentage entier de 1 à 100");
            return;
        }
        const uses = limitUses ? Number(maxUses) : null;
        if (limitUses && (!Number.isInteger(uses) || (uses ?? 0) < 1)) {
            toast.error("Indiquez un nombre d'utilisations");
            return;
        }
        if (limitDates && !startsOn && !endsOn) {
            toast.error("Indiquez une date de début ou de fin");
            return;
        }
        setSaving(true);
        try {
            const result = await savePromoCode({
                id: promo?.id, code, kind, value: amount, includesShipping,
                startsOn: limitDates && startsOn ? startsOn : null,
                endsOn: limitDates && endsOn ? endsOn : null,
                maxUses: uses, active,
            });
            if ("error" in result) toast.error(result.error);
            else {
                onSaved(result.promo);
                toast.success("Code enregistré");
                onClose();
            }
        } catch {
            toast.error("Une erreur est survenue");
        }
        setSaving(false);
    };

    return (
        <Dialog open onOpenChange={open => !open && onClose()}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>{promo ? `Code ${promo.code}` : "Nouveau code promo"}</DialogTitle>
                    <DialogDescription>Les acheteurs le saisissent dans leur panier, en majuscules ou non.</DialogDescription>
                </DialogHeader>
                <div className="flex flex-col gap-5">
                    <div className="flex flex-col gap-1.5">
                        <Label htmlFor="promo-code">Code</Label>
                        <Input id="promo-code" maxLength={40} value={code} placeholder="NOEL2026" className="font-mono uppercase"
                               onChange={e => setCode(normalizePromoCode(e.target.value))}/>
                    </div>

                    <div className="flex flex-col gap-2">
                        <Label>Réduction</Label>
                        <RadioGroup value={kind} onValueChange={v => setKind(v as "AMOUNT" | "PERCENT")} className="flex gap-6">
                            <Label htmlFor="kind-percent" className="flex items-center gap-2 font-normal">
                                <RadioGroupItem value="PERCENT" id="kind-percent"/> En pourcentage
                            </Label>
                            <Label htmlFor="kind-amount" className="flex items-center gap-2 font-normal">
                                <RadioGroupItem value="AMOUNT" id="kind-amount"/> En euros
                            </Label>
                        </RadioGroup>
                        <div className="flex items-center gap-2">
                            <Input aria-label={kind === "PERCENT" ? "Pourcentage" : "Montant en euros"} inputMode="decimal"
                                   className="w-32" value={value} onChange={e => setValue(e.target.value)}/>
                            <span className="text-muted-foreground">{kind === "PERCENT" ? "%" : "€"}</span>
                        </div>
                    </div>

                    <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
                        <Label htmlFor="promo-shipping" className="font-normal">S&apos;applique aussi aux frais de port</Label>
                        <Switch id="promo-shipping" checked={includesShipping} onCheckedChange={setIncludesShipping}/>
                    </div>

                    <div className="flex flex-col gap-3 rounded-lg border p-3">
                        <div className="flex items-center justify-between gap-4">
                            <Label htmlFor="promo-dates" className="font-normal">Limiter dans le temps</Label>
                            <Switch id="promo-dates" checked={limitDates} onCheckedChange={setLimitDates}/>
                        </div>
                        {limitDates && (
                            <div className="grid gap-3 sm:grid-cols-2">
                                <div className="flex flex-col gap-1.5">
                                    <Label htmlFor="promo-start" className="text-xs">Du (facultatif)</Label>
                                    <Input id="promo-start" type="date" value={startsOn} onChange={e => setStartsOn(e.target.value)}/>
                                </div>
                                <div className="flex flex-col gap-1.5">
                                    <Label htmlFor="promo-end" className="text-xs">Au, inclus (facultatif)</Label>
                                    <Input id="promo-end" type="date" value={endsOn} min={startsOn || undefined}
                                           onChange={e => setEndsOn(e.target.value)}/>
                                </div>
                            </div>
                        )}
                    </div>

                    <div className="flex flex-col gap-3 rounded-lg border p-3">
                        <div className="flex items-center justify-between gap-4">
                            <Label htmlFor="promo-uses" className="font-normal">Limiter le nombre d&apos;utilisations</Label>
                            <Switch id="promo-uses" checked={limitUses} onCheckedChange={setLimitUses}/>
                        </div>
                        {limitUses && (
                            <div className="flex items-center gap-2">
                                <Input aria-label="Nombre maximum d'utilisations" inputMode="numeric" className="w-32"
                                       value={maxUses} onChange={e => setMaxUses(e.target.value)}/>
                                <span className="text-sm text-muted-foreground">commandes au plus</span>
                            </div>
                        )}
                    </div>

                    <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
                        <Label htmlFor="promo-active" className="font-normal">Actif</Label>
                        <Switch id="promo-active" checked={active} onCheckedChange={setActive}/>
                    </div>
                </div>
                <DialogFooter>
                    <Button variant="outline" onClick={onClose}>Annuler</Button>
                    <Button disabled={saving || code.length < 3 || !value} onClick={save}>
                        {saving && <Loader2 className="mr-2 size-4 animate-spin"/>} Enregistrer
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
