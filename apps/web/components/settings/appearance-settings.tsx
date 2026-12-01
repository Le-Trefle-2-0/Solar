"use client";

import {useState, useSyncExternalStore} from "react";
import {useTheme} from "next-themes";
import {Laptop, Moon, Sun} from "lucide-react";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {cn} from "@/lib/utils";
import {type Density, readAccessibility, updateAccessibility} from "@/lib/accessibility";

const CHOICES = [
    {value: "light", label: "Clair", icon: Sun, preview: "bg-[#f6f6f6] text-[#202020]"},
    {value: "dark", label: "Sombre", icon: Moon, preview: "bg-[#202020] text-[#f6f6f6]"},
    {value: "system", label: "Automatique", icon: Laptop, preview: "bg-[linear-gradient(135deg,#f6f6f6_50%,#202020_50%)] text-[#202020]"},
] as const;

/** The stored theme is only known in the browser: nothing is ticked during the server render. */
const useMounted = () => useSyncExternalStore(() => () => undefined, () => true, () => false);

/** Light, dark, or following the computer's setting (light by default). */
export function AppearanceSettings() {
    const {theme, setTheme} = useTheme();
    const mounted = useMounted();

    return (
        <>
        <Card>
            <CardHeader>
                <CardTitle>Thème</CardTitle>
                <CardDescription>
                    Clair par défaut. « Automatique » suit le réglage de votre ordinateur ou de votre téléphone.
                    Ce choix vaut pour cet appareil.
                </CardDescription>
            </CardHeader>
            <CardContent>
                <div role="radiogroup" aria-label="Thème" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    {CHOICES.map(({value, label, icon: Icon, preview}) => {
                        const selected = mounted && theme === value;
                        return (
                            <button key={value} type="button" role="radio" aria-checked={selected}
                                    onClick={() => setTheme(value)}
                                    className={cn(
                                        "flex flex-col gap-2 rounded-lg border p-2 text-left transition-colors hover:bg-muted/50",
                                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                        selected && "border-primary bg-primary/5 ring-1 ring-primary",
                                    )}>
                                <span aria-hidden className={cn("flex h-16 flex-col justify-end gap-1 rounded-md border p-2", preview)}>
                                    <span className="h-1.5 w-2/3 rounded-full bg-current opacity-60"/>
                                    <span className="h-1.5 w-1/3 rounded-full bg-[#8cc088]"/>
                                </span>
                                <span className="flex items-center gap-2 px-1 text-sm font-medium">
                                    <Icon className="size-4" aria-hidden/> {label}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </CardContent>
        </Card>
        {mounted && <DensitySettings/>}
        </>
    );
}

const DENSITIES: { value: Density; label: string; help: string; lines: number }[] = [
    {value: "comfortable", label: "Confortable", help: "Des avatars plus grands et de l'espace entre les messages.", lines: 2},
    {value: "compact", label: "Compact", help: "Plus de messages à l'écran : avatars réduits, messages resserrés.", lines: 4},
];

/** How tight the conversations are, as Discord's "message display". */
function DensitySettings() {
    const [density, setDensity] = useState<Density>(() => readAccessibility().density);
    return (
        <Card>
            <CardHeader>
                <CardTitle>Affichage des messages</CardTitle>
                <CardDescription>Dans les écoutes et les salons. Ce choix vaut pour cet appareil.</CardDescription>
            </CardHeader>
            <CardContent>
                <div role="radiogroup" aria-label="Affichage des messages" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {DENSITIES.map(d => {
                        const selected = density === d.value;
                        return (
                            <button key={d.value} type="button" role="radio" aria-checked={selected}
                                    onClick={() => setDensity(updateAccessibility({density: d.value}).density)}
                                    className={cn(
                                        "flex flex-col gap-2 rounded-lg border p-3 text-left transition-colors hover:bg-muted/50",
                                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                        selected && "border-primary bg-primary/5 ring-1 ring-primary",
                                    )}>
                                {/* A small conversation drawn in this density */}
                                <span aria-hidden className={cn("flex flex-col rounded-md border bg-background p-2", d.value === "compact" ? "gap-1" : "gap-2.5")}>
                                    {Array.from({length: d.lines}, (_, i) => (
                                        <span key={i} className="flex items-center gap-2">
                                            <span className={cn("shrink-0 rounded-md bg-primary/60", d.value === "compact" ? "size-3" : "size-5")}/>
                                            <span className="h-1.5 rounded-full bg-foreground/25" style={{width: `${[70, 45, 60, 35][i]}%`}}/>
                                        </span>
                                    ))}
                                </span>
                                <span className="space-y-0.5 px-1">
                                    <span className="block text-sm font-medium">{d.label}</span>
                                    <span className="block text-xs text-muted-foreground">{d.help}</span>
                                </span>
                            </button>
                        );
                    })}
                </div>
            </CardContent>
        </Card>
    );
}
