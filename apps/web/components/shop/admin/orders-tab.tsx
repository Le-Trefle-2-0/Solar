"use client";

import {useState} from "react";
import {toast} from "sonner";
import {ChevronDown, Mail, Phone, Trash2} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Badge} from "@/components/ui/badge";
import {Textarea} from "@/components/ui/textarea";
import {useConfirm} from "@/components/ui/confirm-dialog";
import {cn} from "@/lib/utils";
import {companyLines, donorAddressLines} from "@/lib/billing";
import {formatPrice, NEXT_STATUSES, ORDER_STATUS_LABELS} from "@/lib/shop";
import {type AdminOrder, deleteOrder, setOrderNote, setOrderStatus} from "@/app/actions/shopAdmin";

type Status = AdminOrder["status"];

const FILTERS: {key: string; label: string; statuses: Status[]}[] = [
    {key: "todo", label: "À traiter", statuses: ["PAID"]},
    {key: "shipped", label: "Expédiées / prêtes", statuses: ["SHIPPED"]},
    {key: "done", label: "Terminées", statuses: ["COMPLETED"]},
    {key: "cancelled", label: "Annulées", statuses: ["CANCELLED"]},
    {key: "pending", label: "Non payées", statuses: ["PENDING"]},
];

const ACTION_LABELS: Record<string, string> = {
    SHIPPED: "Marquer expédiée / prête",
    COMPLETED: "Marquer terminée",
    PAID: "Remettre à traiter",
    CANCELLED: "Annuler",
};

const dateTime = (d: Date | string) => new Date(d).toLocaleString("fr-FR", {dateStyle: "short", timeStyle: "short"});

type Setter = (update: (orders: AdminOrder[]) => AdminOrder[]) => void;

export function OrdersTab({orders, setOrders}: {orders: AdminOrder[]; setOrders: Setter}) {
    const [filter, setFilter] = useState("todo");
    const [open, setOpen] = useState<string | null>(null);
    const statuses = FILTERS.find(f => f.key === filter)!.statuses;
    const shown = orders.filter(o => statuses.includes(o.status));

    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-wrap gap-2" role="tablist" aria-label="Commandes">
                {FILTERS.map(f => {
                    const count = orders.filter(o => f.statuses.includes(o.status)).length;
                    return (
                        <Button key={f.key} size="sm" variant={filter === f.key ? "default" : "outline"} role="tab"
                                aria-selected={filter === f.key} onClick={() => setFilter(f.key)}>
                            {f.label} <span className="ml-1.5 opacity-70">{count}</span>
                        </Button>
                    );
                })}
            </div>
            {filter === "pending" && (
                <p className="text-sm text-muted-foreground">
                    Commandes envoyées vers HelloAsso sans paiement confirmé (abandonnées le plus souvent). Elles ne
                    réservent plus leurs articles après 20 minutes et disparaissent d&apos;ici après une semaine.
                </p>
            )}
            {shown.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">Aucune commande.</p>
            ) : (
                <ul className="divide-y rounded-xl border bg-card">
                    {shown.map(o => (
                        <OrderRow key={o.id} order={o} open={open === o.id} toggle={() => setOpen(open === o.id ? null : o.id)}
                                  update={next => setOrders(list => next ? list.map(x => x.id === next.id ? next : x) : list.filter(x => x.id !== o.id))}/>
                    ))}
                </ul>
            )}
        </div>
    );
}

function OrderRow({order, open, toggle, update}: {
    order: AdminOrder;
    open: boolean;
    toggle: () => void;
    /** Null: deleted */
    update: (o: AdminOrder | null) => void;
}) {
    const [confirm, confirmDialog] = useConfirm();
    const [note, setNote] = useState(order.internalNote ?? "");
    const [busy, setBusy] = useState(false);
    const count = order.items.reduce((n, i) => n + i.quantity, 0);

    const changeStatus = async (status: Status) => {
        if (status === "CANCELLED" && !await confirm({
            title: `Annuler la commande ${order.reference} ?`,
            description: order.status === "PENDING" ? undefined
                : "Ses articles reviennent en stock et sa facture, s'il y en a une, est annulée par un avoir. Le remboursement se fait dans HelloAsso, depuis la commande correspondante."
                + (order.donationCents ? " Le don joint à la commande reste enregistré : s'il est remboursé aussi, annulez son reçu fiscal dans Dons et factures." : ""),
            action: "Annuler la commande",
            destructive: true,
        })) return;
        setBusy(true);
        try {
            const result = await setOrderStatus(order.id, status);
            if ("error" in result) toast.error(result.error);
            else update({...order, status, shippedAt: status === "SHIPPED" && !order.shippedAt ? new Date() : order.shippedAt});
        } catch {
            toast.error("Une erreur est survenue");
        }
        setBusy(false);
    };

    const saveNote = async () => {
        if (note === (order.internalNote ?? "")) return;
        try {
            await setOrderNote(order.id, note);
            update({...order, internalNote: note || null});
            toast.success("Note enregistrée");
        } catch {
            toast.error("Note non enregistrée");
        }
    };

    const remove = async () => {
        if (!await confirm({
            title: `Supprimer la commande ${order.reference} ?`,
            description: "La commande et les coordonnées de l'acheteur sont effacées de Solar. Elle reste dans HelloAsso.",
            action: "Supprimer",
            destructive: true,
        })) return;
        const result = await deleteOrder(order.id).catch(() => ({error: "Une erreur est survenue"}));
        if ("error" in result) toast.error(result.error);
        else update(null);
    };

    return (
        <li>
            {confirmDialog}
            <button type="button" onClick={toggle} aria-expanded={open}
                    className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 p-4 text-left hover:bg-muted/50">
                <span className="font-mono text-sm font-semibold">{order.reference}</span>
                <span className="min-w-0 flex-1 truncate">{order.firstName} {order.lastName}{order.companyName && ` (${order.companyName})`}</span>
                <span className="text-sm text-muted-foreground">{count} article{count > 1 ? "s" : ""}</span>
                <Badge variant="outline">{order.delivery === "PICKUP" ? "Retrait" : "Envoi"}</Badge>
                <span className="font-medium tabular-nums">{formatPrice(order.totalCents)}</span>
                <span className="text-sm text-muted-foreground">{dateTime(order.paidAt ?? order.createdAt)}</span>
                <ChevronDown className={cn("size-4 transition", open && "rotate-180")} aria-hidden/>
            </button>
            {open && (
                <div className="grid gap-6 border-t bg-muted/20 p-4 md:grid-cols-2">
                    <div className="flex flex-col gap-4 text-sm">
                        <div>
                            <h4 className="mb-1 font-semibold">Articles</h4>
                            <ul className="flex flex-col gap-1">
                                {order.items.map(i => (
                                    <li key={i.id} className="flex justify-between gap-4">
                                        <span>{i.quantity} × {i.productName}{i.variantName && ` — ${i.variantName}`}</span>
                                        <span className="tabular-nums">{formatPrice(i.unitPriceCents * i.quantity)}</span>
                                    </li>
                                ))}
                                <li className="flex justify-between gap-4 text-muted-foreground">
                                    <span>{order.delivery === "PICKUP" ? "Retrait sur place" : "Frais de port"}</span>
                                    <span className="tabular-nums">{formatPrice(order.shippingCents)}</span>
                                </li>
                                {order.donationCents > 0 && (
                                    <li className="flex justify-between gap-4">
                                        <span>Don au Trèfle 2.0</span>
                                        <span className="tabular-nums">{formatPrice(order.donationCents)}</span>
                                    </li>
                                )}
                                {order.discountCents > 0 && (
                                    <li className="flex justify-between gap-4 text-primary">
                                        <span>Code promo {order.promoCode}</span>
                                        <span className="tabular-nums">−{formatPrice(order.discountCents)}</span>
                                    </li>
                                )}
                            </ul>
                        </div>
                        <div>
                            <h4 className="mb-1 font-semibold">Acheteur</h4>
                            <p>{order.firstName} {order.lastName}</p>
                            <p className="flex items-center gap-1.5"><Mail className="size-3.5" aria-hidden/>
                                <a className="underline" href={`mailto:${order.email}?subject=${encodeURIComponent(`Commande ${order.reference}`)}`}>{order.email}</a>
                            </p>
                            {order.phone && <p className="flex items-center gap-1.5"><Phone className="size-3.5" aria-hidden/>{order.phone}</p>}
                        </div>
                        {order.companyName && (
                            <div>
                                <h4 className="mb-1 font-semibold">Au nom de l&apos;entreprise</h4>
                                <p className="select-all whitespace-pre-line">
                                    {[order.companyName,
                                        ...companyLines({legalForm: order.companyLegalForm ?? "", number: order.companyNumber ?? ""}),
                                        ...donorAddressLines({
                                            address: order.billingAddress, postalCode: order.billingPostalCode,
                                            city: order.billingCity, country: order.billingCountry,
                                        }) ?? []].join("\n")}
                                </p>
                            </div>
                        )}
                        {order.delivery === "SHIPPING" && (
                            <div>
                                <h4 className="mb-1 font-semibold">Adresse de livraison</h4>
                                <p className="select-all whitespace-pre-line">
                                    {[`${order.firstName} ${order.lastName}`, order.addressLine1, order.addressLine2,
                                        `${order.postalCode ?? ""} ${order.city ?? ""}`, order.country].filter(Boolean).join("\n")}
                                </p>
                            </div>
                        )}
                        {order.comment && (
                            <div>
                                <h4 className="mb-1 font-semibold">Message de l&apos;acheteur</h4>
                                <p className="whitespace-pre-line">{order.comment}</p>
                            </div>
                        )}
                        <p className="text-xs text-muted-foreground">
                            {ORDER_STATUS_LABELS[order.status]} · commandée le {dateTime(order.createdAt)}
                            {order.paidAt && ` · payée le ${dateTime(order.paidAt)}`}
                            {order.shippedAt && ` · expédiée le ${dateTime(order.shippedAt)}`}
                            {order.helloassoOrderId && ` · commande HelloAsso n° ${order.helloassoOrderId}`}
                        </p>
                    </div>
                    <div className="flex flex-col gap-3">
                        <label className="text-sm font-semibold" htmlFor={`note-${order.id}`}>Note interne</label>
                        <Textarea id={`note-${order.id}`} rows={3} value={note} placeholder="N° de suivi, qui s'en occupe…"
                                  onChange={e => setNote(e.target.value)} onBlur={saveNote}/>
                        <div className="flex flex-wrap gap-2">
                            {(NEXT_STATUSES[order.status] ?? []).map(s => (
                                <Button key={s} size="sm" disabled={busy} variant={s === "CANCELLED" ? "outline" : s === "PAID" ? "outline" : "default"}
                                        className={s === "CANCELLED" ? "text-destructive" : undefined}
                                        onClick={() => changeStatus(s as Status)}>
                                    {ACTION_LABELS[s]}
                                </Button>
                            ))}
                            {(order.status === "COMPLETED" || order.status === "CANCELLED") && (
                                <Button size="sm" variant="ghost" className="text-destructive" onClick={remove}>
                                    <Trash2 className="mr-1.5 size-4"/> Supprimer
                                </Button>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </li>
    );
}
