"use client";

import {useEffect, useState} from "react";
import {toast} from "sonner";
import {Loader2, Plus, Trash2} from "lucide-react";
import {Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input} from "@/components/ui";
import {apiFetch} from "@/lib/api";

interface Subscriber {
    id: string;
    email: string;
    createdAt: string;
}

/** The newsletter's subscribers, added or removed by hand (the API checks newsletters.manage). */
export function NewsletterSubscribers() {
    const [subscribers, setSubscribers] = useState<Subscriber[] | null>(null);
    const [email, setEmail] = useState("");
    const [busy, setBusy] = useState(false);

    const load = () => apiFetch("/v1/admin/newsletter/subscribers")
        .then(data => setSubscribers(data.subscribers))
        .catch(() => {
            setSubscribers([]);
            toast.error("Erreur lors de la récupération des abonnés");
        });

    useEffect(() => {
        void load();
    }, []);

    const add = async () => {
        if (!email.trim()) return;
        setBusy(true);
        try {
            await apiFetch("/v1/admin/newsletter/subscribers", {method: "POST", body: JSON.stringify({email: email.trim()})});
            setEmail("");
            toast.success("Abonné ajouté");
            await load();
        } catch {
            toast.error("Erreur lors de l'ajout de l'abonné");
        } finally {
            setBusy(false);
        }
    };

    const remove = async (id: string) => {
        setBusy(true);
        try {
            await apiFetch(`/v1/admin/newsletter/subscribers/${id}`, {method: "DELETE"});
            toast.success("Abonné supprimé");
            await load();
        } catch {
            toast.error("Erreur lors de la suppression de l'abonné");
        } finally {
            setBusy(false);
        }
    };

    return (
        <Card>
            <CardHeader>
                <CardTitle>Abonnés{subscribers && subscribers.length > 0 && ` (${subscribers.length})`}</CardTitle>
                <CardDescription>Les personnes inscrites depuis le site ; ajoutez-en ou retirez-en à la main.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
                <div className="flex gap-2">
                    <Input placeholder="Adresse e-mail" aria-label="Adresse e-mail de l'abonné" type="email" value={email}
                           onChange={e => setEmail(e.target.value)} onKeyDown={e => e.key === "Enter" && add()} disabled={busy}/>
                    <Button onClick={add} disabled={busy || !email.trim()}>
                        <Plus className="mr-2 size-4"/> Ajouter
                    </Button>
                </div>
                <div className="max-h-[400px] overflow-y-auto rounded-md border">
                    {subscribers === null ? (
                        <div className="flex justify-center py-8"><Loader2 className="size-6 animate-spin text-muted-foreground"/></div>
                    ) : subscribers.length === 0 ? (
                        <p className="py-8 text-center text-sm text-muted-foreground">Aucun abonné.</p>
                    ) : (
                        <ul className="divide-y">
                            {subscribers.map(s => (
                                <li key={s.id} className="flex items-center justify-between p-3 transition-colors hover:bg-muted/30">
                                    <div className="flex flex-col">
                                        <span className="text-sm font-medium">{s.email}</span>
                                        <span className="text-xs text-muted-foreground">
                                            Inscrit le {new Date(s.createdAt).toLocaleDateString("fr-FR")}
                                        </span>
                                    </div>
                                    <Button variant="ghost" size="icon" disabled={busy}
                                            className="size-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                                            aria-label={`Désinscrire ${s.email}`} onClick={() => remove(s.id)}>
                                        <Trash2 className="size-4"/>
                                    </Button>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            </CardContent>
        </Card>
    );
}
