"use client";

import {useRef, useState} from "react";
import Link from "next/link";
import {toast} from "sonner";
import {ArrowLeft, ArrowRight, Edit, ExternalLink, GripVertical, ImagePlus, Loader2, Plus, Trash2, X} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {Switch} from "@/components/ui/switch";
import {Textarea} from "@/components/ui/textarea";
import {Badge} from "@/components/ui/badge";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {useConfirm} from "@/components/ui/confirm-dialog";
import {formatPrice, slugify} from "@/lib/shop";
import {cn} from "@/lib/utils";
import {
    type AdminProduct,
    addProductImage,
    deleteProduct,
    removeProductImage,
    reorderProductImages,
    reorderProducts,
    saveProduct,
} from "@/app/actions/shopAdmin";
import {ProductImage} from "../product-image";
import {euros, parseEuros} from "./shop-settings";

type Setter = (update: (products: AdminProduct[]) => AdminProduct[]) => void;

export function ProductsTab({products, setProducts}: {products: AdminProduct[]; setProducts: Setter}) {
    const [editing, setEditing] = useState<AdminProduct | "new" | null>(null);
    const [dragged, setDragged] = useState<number | null>(null);
    const [confirm, confirmDialog] = useConfirm();

    const saveOrder = async (list: AdminProduct[]) => {
        try {
            await reorderProducts(list.map(p => p.id));
        } catch {
            toast.error("Ordre non enregistré");
        }
    };

    const moveTo = (from: number, to: number) => {
        if (to < 0 || to >= products.length || from === to) return null;
        const list = [...products];
        const [moved] = list.splice(from, 1);
        list.splice(to, 0, moved);
        setProducts(() => list);
        return list;
    };

    /** Keyboard alternative to dragging (Alt + ↑ / ↓ on the article): one place up or down. */
    const step = (index: number, delta: -1 | 1) => {
        const list = moveTo(index, index + delta);
        if (list) saveOrder(list);
    };

    const remove = async (p: AdminProduct) => {
        if (!await confirm({
            title: `Supprimer « ${p.name} » ?`,
            description: "Ses photos sont supprimées. Les commandes passées gardent leurs lignes. Pour le retirer seulement de la vente, désactivez-le.",
            action: "Supprimer",
            destructive: true,
        })) return;
        try {
            await deleteProduct(p.id);
            setProducts(list => list.filter(x => x.id !== p.id));
            toast.success("Article supprimé");
        } catch {
            toast.error("Erreur lors de la suppression");
        }
    };

    return (
        <div className="flex flex-col gap-4">
            {confirmDialog}
            <Button className="w-fit" onClick={() => setEditing("new")}><Plus className="mr-2 size-4"/> Nouvel article</Button>
            {products.length === 0 ? (
                <p className="text-sm text-muted-foreground">Aucun article. Créez le premier, puis ouvrez la boutique dans Réglages.</p>
            ) : (
                <>
                    <p className="text-sm text-muted-foreground">
                        Glissez les articles pour choisir leur ordre dans la boutique (au clavier : Alt + ↑ / ↓).
                        Les trois premiers en vente s&apos;affichent sur la page d&apos;accueil.
                    </p>
                    <ul className="flex max-w-4xl flex-col gap-2">
                        {products.map((p, index) => {
                            const prices = p.variants.map(v => v.priceCents);
                            const stock = p.variants.every(v => v.stock === null) ? null
                                : p.variants.reduce((s, v) => s + Math.max(0, v.stock ?? 0), 0);
                            return (
                                <li key={p.id} draggable
                                    onDragStart={e => {
                                        setDragged(index);
                                        e.dataTransfer.effectAllowed = "move";
                                    }}
                                    onDragOver={e => {
                                        e.preventDefault();
                                        if (dragged === null || dragged === index) return;
                                        moveTo(dragged, index);
                                        setDragged(index);
                                    }}
                                    onDragEnd={() => {
                                        if (dragged !== null) saveOrder(products);
                                        setDragged(null);
                                    }}
                                    className={cn("flex items-center gap-3 rounded-xl border bg-card p-2 pr-3 transition",
                                        dragged === index && "border-dashed border-primary opacity-40")}>
                                    <button type="button" className="cursor-grab rounded p-1 text-muted-foreground hover:bg-muted active:cursor-grabbing"
                                            aria-label={`Déplacer « ${p.name} » (Alt + flèche haut ou bas)`}
                                            onKeyDown={e => {
                                                if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
                                                e.preventDefault();
                                                step(index, e.key === "ArrowUp" ? -1 : 1);
                                            }}>
                                        <GripVertical className="size-4"/>
                                    </button>
                                    <span className="w-6 text-center text-sm tabular-nums text-muted-foreground">{index + 1}</span>
                                    <ProductImage fileId={p.images[0]?.fileId} alt="" className="size-14 shrink-0 rounded-lg"/>
                                    <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <h3 className="truncate font-semibold">{p.name}</h3>
                                            <Badge variant={p.active ? "default" : "secondary"}>{p.active ? "En vente" : "Masqué"}</Badge>
                                        </div>
                                        <p className="text-sm text-muted-foreground">
                                            {prices.length ? formatPrice(Math.min(...prices)) : "—"}
                                            {new Set(prices).size > 1 && ` – ${formatPrice(Math.max(...prices))}`}
                                            {" · "}{stock === null ? "stock non suivi" : `${stock} en stock`}
                                            {p.variants.length > 1 && ` · ${p.variants.length} choix`}
                                        </p>
                                    </div>
                                    <div className="flex shrink-0 gap-1">
                                        <Button size="sm" variant="outline" onClick={() => setEditing(p)}>
                                            <Edit className="size-4 sm:mr-1.5"/><span className="hidden sm:inline">Modifier</span>
                                        </Button>
                                        {p.active && (
                                            <Button size="sm" variant="ghost" asChild>
                                                <Link href={`/boutique/${p.slug}`} target="_blank" aria-label="Voir la page">
                                                    <ExternalLink className="size-4"/>
                                                </Link>
                                            </Button>
                                        )}
                                        <Button size="sm" variant="ghost" className="text-destructive" aria-label="Supprimer"
                                                onClick={() => remove(p)}>
                                            <Trash2 className="size-4"/>
                                        </Button>
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                </>
            )}
            {editing && (
                <ProductDialog
                    product={editing === "new" ? null : editing}
                    onClose={() => setEditing(null)}
                    onSaved={saved => setProducts(list => list.some(p => p.id === saved.id)
                        ? list.map(p => p.id === saved.id ? saved : p) : [...list, saved])}
                />
            )}
        </div>
    );
}

interface VariantDraft {
    id?: string;
    name: string;
    price: string;
    /** Empty: not counted */
    stock: string;
}

function ProductDialog({product, onClose, onSaved}: {
    product: AdminProduct | null;
    onClose: () => void;
    onSaved: (p: AdminProduct) => void;
}) {
    const [current, setCurrent] = useState<AdminProduct | null>(product);
    const [name, setName] = useState(product?.name ?? "");
    const [slug, setSlug] = useState(product?.slug ?? "");
    const [description, setDescription] = useState(product?.description ?? "");
    const [active, setActive] = useState(product?.active ?? false);
    const [variants, setVariants] = useState<VariantDraft[]>(product?.variants.length
        ? product.variants.map(v => ({id: v.id, name: v.name, price: euros(v.priceCents), stock: v.stock === null ? "" : String(v.stock)}))
        : [{name: "", price: "", stock: ""}]);
    const [saving, setSaving] = useState(false);
    const [uploading, setUploading] = useState(false);
    const fileInput = useRef<HTMLInputElement>(null);

    const setVariant = (i: number, patch: Partial<VariantDraft>) =>
        setVariants(list => list.map((v, j) => j === i ? {...v, ...patch} : v));

    const save = async (): Promise<AdminProduct | null> => {
        const parsed = [];
        for (const v of variants) {
            const priceCents = parseEuros(v.price);
            const stock = v.stock.trim() === "" ? null : Number(v.stock);
            if (priceCents === null || Number.isNaN(priceCents)) {
                toast.error("Indiquez un prix pour chaque choix");
                return null;
            }
            if (stock !== null && (!Number.isInteger(stock) || stock < 0)) {
                toast.error("Stock invalide");
                return null;
            }
            parsed.push({id: v.id, name: v.name, priceCents, stock});
        }
        setSaving(true);
        try {
            const result = await saveProduct({
                id: current?.id, name, slug: slug || undefined, description, active,
                variants: parsed,
            });
            if ("error" in result) {
                toast.error(result.error);
                return null;
            }
            setCurrent(result.product);
            setSlug(result.product.slug);
            setVariants(result.product.variants.map(v => ({
                id: v.id, name: v.name, price: euros(v.priceCents), stock: v.stock === null ? "" : String(v.stock),
            })));
            onSaved(result.product);
            return result.product;
        } catch {
            toast.error("Une erreur est survenue");
            return null;
        } finally {
            setSaving(false);
        }
    };

    const upload = async (files: FileList | null) => {
        if (!files?.length) return;
        // Photos belong to a saved article: save it first if it is new
        const target = current ?? await save();
        if (!target) return;
        setUploading(true);
        let images = [...target.images];
        for (const file of Array.from(files)) {
            if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
                toast.error(`${file.name} : seules les photos JPEG, PNG ou WebP sont acceptées`);
                continue;
            }
            try {
                const form = new FormData();
                form.append("file", file);
                const res = await fetch("/api/files", {method: "POST", body: form});
                if (!res.ok) throw new Error(String(res.status));
                const {id} = await res.json();
                const result = await addProductImage(target.id, id);
                if ("error" in result) toast.error(result.error);
                else if (result.image) images = [...images, result.image];
            } catch {
                toast.error(`${file.name} n'a pas pu être envoyée`);
            }
        }
        const next = {...target, images};
        setCurrent(next);
        onSaved(next);
        setUploading(false);
        if (fileInput.current) fileInput.current.value = "";
    };

    const move = async (index: number, delta: number) => {
        if (!current) return;
        const images = [...current.images];
        const [img] = images.splice(index, 1);
        images.splice(index + delta, 0, img);
        const next = {...current, images};
        setCurrent(next);
        onSaved(next);
        await reorderProductImages(current.id, images.map(i => i.id)).catch(() => toast.error("Ordre non enregistré"));
    };

    const removeImage = async (imageId: string) => {
        if (!current) return;
        try {
            await removeProductImage(imageId);
            const next = {...current, images: current.images.filter(i => i.id !== imageId)};
            setCurrent(next);
            onSaved(next);
        } catch {
            toast.error("Photo non supprimée");
        }
    };

    return (
        <Dialog open onOpenChange={open => !open && onClose()}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle>{current ? "Modifier l'article" : "Nouvel article"}</DialogTitle>
                    <DialogDescription>Ce qui s&apos;affiche dans la boutique du site.</DialogDescription>
                </DialogHeader>

                <div className="flex flex-col gap-5">
                    <div className="grid gap-4 sm:grid-cols-2">
                        <div className="flex flex-col gap-1.5">
                            <Label htmlFor="p-name">Nom</Label>
                            <Input id="p-name" maxLength={200} value={name} onChange={e => setName(e.target.value)}/>
                        </div>
                        <div className="flex flex-col gap-1.5">
                            <Label htmlFor="p-slug">Adresse de la page</Label>
                            <Input id="p-slug" maxLength={120} value={slug} placeholder={slugify(name || "article")}
                                   onChange={e => setSlug(e.target.value)}/>
                            <p className="text-xs text-muted-foreground">/boutique/{slug ? slugify(slug) : slugify(name || "article")}</p>
                        </div>
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <Label htmlFor="p-description">Description</Label>
                        <Textarea id="p-description" rows={5} maxLength={10_000} value={description}
                                  placeholder="Matière, coupe, dimensions, conseils d'entretien…"
                                  onChange={e => setDescription(e.target.value)}/>
                    </div>

                    <div className="flex flex-col gap-2">
                        <Label>Prix et stock</Label>
                        <p className="text-xs text-muted-foreground">
                            Un seul prix sans nom pour un article sans choix ; sinon un par taille, couleur… Stock vide : non suivi.
                        </p>
                        {variants.map((v, i) => (
                            <div key={v.id ?? `new-${i}`} className="grid grid-cols-[1fr_90px_90px_auto] items-center gap-2">
                                <Input aria-label="Choix" placeholder={variants.length > 1 ? "Ex. : M" : "Choix (facultatif)"}
                                       maxLength={120} value={v.name} onChange={e => setVariant(i, {name: e.target.value})}/>
                                <Input aria-label="Prix en euros" placeholder="Prix €" inputMode="decimal" value={v.price}
                                       onChange={e => setVariant(i, {price: e.target.value})}/>
                                <Input aria-label="Stock" placeholder="Stock" inputMode="numeric" value={v.stock}
                                       onChange={e => setVariant(i, {stock: e.target.value})}/>
                                <Button type="button" variant="ghost" size="icon" aria-label="Retirer ce choix"
                                        disabled={variants.length === 1}
                                        onClick={() => setVariants(list => list.filter((_, j) => j !== i))}>
                                    <X className="size-4"/>
                                </Button>
                            </div>
                        ))}
                        <Button type="button" variant="outline" size="sm" className="w-fit"
                                onClick={() => setVariants(list => [...list, {name: "", price: list.at(-1)?.price ?? "", stock: ""}])}>
                            <Plus className="mr-1.5 size-4"/> Ajouter un choix
                        </Button>
                    </div>

                    <div className="flex flex-col gap-2">
                        <Label>Photos</Label>
                        <p className="text-xs text-muted-foreground">La première est celle de la boutique. Format carré conseillé.</p>
                        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                            {current?.images.map((img, i) => (
                                <div key={img.id} className="group relative aspect-square overflow-hidden rounded-lg border">
                                    <ProductImage fileId={img.fileId} alt="" className="h-full w-full"/>
                                    <div className="absolute inset-x-0 bottom-0 flex justify-between bg-background/80 p-1">
                                        <Button type="button" size="icon" variant="ghost" className="size-7" aria-label="Avancer"
                                                disabled={i === 0} onClick={() => move(i, -1)}><ArrowLeft className="size-3.5"/></Button>
                                        <Button type="button" size="icon" variant="ghost" className="size-7 text-destructive"
                                                aria-label="Supprimer la photo" onClick={() => removeImage(img.id)}><Trash2 className="size-3.5"/></Button>
                                        <Button type="button" size="icon" variant="ghost" className="size-7" aria-label="Reculer"
                                                disabled={i === current.images.length - 1} onClick={() => move(i, 1)}><ArrowRight className="size-3.5"/></Button>
                                    </div>
                                </div>
                            ))}
                            <button type="button" onClick={() => fileInput.current?.click()} disabled={uploading || saving}
                                    className="flex aspect-square flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed text-sm text-muted-foreground hover:bg-muted">
                                {uploading ? <Loader2 className="size-5 animate-spin"/> : <ImagePlus className="size-5"/>}
                                Ajouter
                            </button>
                        </div>
                        <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden
                               onChange={e => upload(e.target.files)}/>
                    </div>

                    <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
                        <Label htmlFor="p-active">En vente</Label>
                        <Switch id="p-active" checked={active} onCheckedChange={setActive}/>
                    </div>
                </div>

                <DialogFooter>
                    <Button variant="outline" onClick={onClose}>Fermer</Button>
                    <Button disabled={saving || !name.trim()} onClick={async () => {
                        if (await save()) {
                            toast.success("Article enregistré");
                            onClose();
                        }
                    }}>
                        {saving && <Loader2 className="mr-2 size-4 animate-spin"/>} Enregistrer
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
