"use client";

import {useEffect, useRef, useState} from "react";
import {format, parseISO} from "date-fns";
import {fr} from "date-fns/locale";
import {FileUp, Trash2} from "lucide-react";
import {toast} from "sonner";
import {Button} from "@/components/ui/button";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {useConfirm} from "@/components/ui/confirm-dialog";
import {Skeleton} from "@/components/ui/skeleton";
import {deleteCounterHistory, getCounterHistory, importCounterHistory, type CounterHistory} from "@/app/actions/audience";
import {COUNTER_MAX_BYTES} from "@/lib/audience/counter-import";
import {regionLabel} from "@/lib/audience/classify";

const number = (n: number) => n.toLocaleString("fr-FR");
const COUNTER_DEVICES: Record<string, string> = {Computer: "Ordinateur", Phone: "Téléphone", Tablet: "Tablette", TV: "Télévision", Unknown: "Inconnu"};
/** counter.dev's values as shown: countries named, devices in French */
const label = (dimension: string, key: string) =>
    dimension === "country" ? regionLabel(key.toUpperCase()) : dimension === "device" ? COUNTER_DEVICES[key] ?? key : key;
const date = (day: string) => format(parseISO(day), "d MMMM yyyy", {locale: fr});

/**
 * Audience du site › Historique: imports counter.dev's export (the CSV of its download button), so
 * that the curves and the comparison of years go back before our own count.
 */
export function HistoryPanel({onChange}: {onChange: () => void}) {
    const [history, setHistory] = useState<CounterHistory | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [version, setVersion] = useState(0);
    const input = useRef<HTMLInputElement>(null);
    const [confirm, confirmDialog] = useConfirm();

    useEffect(() => {
        let active = true;
        void getCounterHistory().then(res => {
            if (!active) return;
            if ("error" in res) setError(res.error);
            else setHistory(res.history);
        });
        return () => {
            active = false;
        };
    }, [version]);

    async function importFile(file: File) {
        if (file.size > COUNTER_MAX_BYTES) {
            toast.error("Fichier trop volumineux pour un export de counter.dev.");
            return;
        }
        setBusy(true);
        try {
            const res = await importCounterHistory(await file.text());
            if ("error" in res) {
                toast.error(res.error);
                return;
            }
            const r = res.result;
            toast.success(`${number(r.visits)} visites importées, du ${date(r.from)} au ${date(r.to)}.`, {
                description: r.totalsReplaced ? undefined : "Période plus courte que l'historique : seules les visites par jour ont été mises à jour.",
            });
            setVersion(v => v + 1);
            onChange();
        } finally {
            setBusy(false);
            if (input.current) input.current.value = "";
        }
    }

    async function erase() {
        if (!await confirm({
            title: "Effacer l'historique counter.dev ?",
            description: "Les visites importées et leurs totaux sont effacés ; nos propres visites restent. Vous pourrez réimporter le fichier.",
            action: "Effacer",
            destructive: true,
        })) return;
        const res = await deleteCounterHistory();
        if ("error" in res) {
            toast.error(res.error);
            return;
        }
        toast.success("Historique counter.dev effacé.");
        setVersion(v => v + 1);
        onChange();
    }

    return (
        <div className="space-y-4">
            {confirmDialog}
            <Card>
                <CardHeader>
                    <CardTitle className="text-base">Importer depuis counter.dev</CardTitle>
                    <CardDescription>
                        Sur le tableau de bord de counter.dev, choisissez la période « All », puis le bouton de
                        téléchargement à côté : il donne un fichier CSV. Déposez-le ici. Les visites jour par jour
                        complètent les courbes et la comparaison des années avant notre propre mesure ; un nouvel
                        import remplace les jours qu&apos;il contient.
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                        <input ref={input} type="file" accept=".csv,text/csv" className="sr-only" id="counter-file"
                               onChange={e => {
                                   const file = e.target.files?.[0];
                                   if (file) void importFile(file);
                               }}/>
                        <Button onClick={() => input.current?.click()} disabled={busy}>
                            <FileUp aria-hidden/> {busy ? "Import…" : "Choisir le fichier CSV"}
                        </Button>
                        {history && history.days > 0 && (
                            <Button variant="outline" disabled={busy} onClick={() => void erase()}>
                                <Trash2 aria-hidden/> Effacer l&apos;historique
                            </Button>
                        )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                        counter.dev ne garde que des compteurs : pas de parcours, pas de durée. Ses chiffres comptent
                        aussi des robots, que nos statistiques écartent : la comparaison avec avant est à lire avec
                        prudence.
                    </p>
                </CardContent>
            </Card>

            {error ? <p className="text-sm text-destructive">{error}</p>
                : !history ? <Skeleton className="h-40 w-full"/>
                    : history.days === 0 ? <p className="text-sm text-muted-foreground">Aucun historique importé.</p>
                        : <Imported history={history}/>}
        </div>
    );
}

function Imported({history}: {history: CounterHistory}) {
    return (
        <Card>
            <CardHeader>
                <CardTitle className="text-base">Historique importé</CardTitle>
                <CardDescription>
                    {number(history.visits)} visites sur {number(history.days)} jours, du {date(history.from!)} au {date(history.to!)}.
                    {history.firstOwnDay && <> À partir du {date(history.firstOwnDay)}, ce sont nos propres chiffres qui comptent.</>}
                </CardDescription>
            </CardHeader>
            <CardContent>
                <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
                    {history.dimensions.filter(d => ["ref", "page", "country", "device", "browser", "platform"].includes(d.dimension)).map(d => (
                        <section key={d.dimension}>
                            <h3 className="mb-2 text-sm font-medium">{d.label}</h3>
                            <ul className="space-y-1 text-sm">
                                {d.rows.slice(0, 8).map(r => (
                                    <li key={r.key} className="flex justify-between gap-3">
                                        <span className="min-w-0 truncate" title={r.key}>{label(d.dimension, r.key)}</span>
                                        <span className="shrink-0 tabular-nums text-muted-foreground">
                                            {number(r.count)} · {Math.round(r.count / Math.max(1, d.total) * 100)} %
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    ))}
                </div>
            </CardContent>
        </Card>
    );
}
