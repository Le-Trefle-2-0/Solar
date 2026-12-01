"use client";

import {useState, useSyncExternalStore} from "react";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {Label, RadioGroup, RadioGroupItem, Switch} from "@/components/ui";
import {Button} from "@/components/ui/button";
import {
    type AccessibilityPrefs,
    DEFAULT_ACCESSIBILITY,
    readAccessibility,
    type ReadingFont,
    type TextSize,
    updateAccessibility,
} from "@/lib/accessibility";

const SIZES: { value: TextSize; label: string; sample: string }[] = [
    {value: "normal", label: "Normale", sample: "text-sm"},
    {value: "large", label: "Grande", sample: "text-base"},
    {value: "larger", label: "Très grande", sample: "text-lg"},
];

const FONTS: { value: ReadingFont; label: string; help: string; family: string }[] = [
    {value: "default", label: "Police habituelle", help: "Celle de Solar.", family: "var(--font-geist-sans), sans-serif"},
    {
        value: "legible",
        label: "Atkinson Hyperlegible",
        help: "Des lettres faciles à distinguer (I, l et 1 ; O et 0), conçue pour les personnes malvoyantes.",
        family: "'Atkinson Hyperlegible Next', sans-serif",
    },
    {
        value: "dyslexic",
        label: "OpenDyslexic",
        help: "Le bas des lettres est alourdi, pour qu'elles ne se retournent pas à la lecture.",
        family: "'OpenDyslexic', sans-serif",
    },
];

const TOGGLES: { key: "reduceMotion" | "highContrast" | "underlineLinks" | "strongFocus"; label: string; help: string }[] = [
    {
        key: "reduceMotion",
        label: "Réduire les animations",
        help: "Coupe les animations et les transitions. Elles le sont déjà si votre système le demande.",
    },
    {key: "highContrast", label: "Contraste renforcé", help: "Textes secondaires et bordures plus foncés (plus clairs en thème sombre)."},
    {key: "underlineLinks", label: "Souligner les liens", help: "Les liens se repèrent sans dépendre de leur couleur."},
    {key: "strongFocus", label: "Repère de focus renforcé", help: "Un contour plus épais autour de l'élément sélectionné au clavier."},
];

/** Text size, motion, contrast, links and focus, for this device. */
/** Device lists and saved choices only exist in the browser: nothing is drawn by the server. */
const useMounted = () => useSyncExternalStore(() => () => undefined, () => true, () => false);

export function AccessibilitySettings() {
    return useMounted() ? <InnerAccessibilitySettings/> : null;
}

function InnerAccessibilitySettings() {
    const [prefs, setPrefs] = useState<AccessibilityPrefs>(readAccessibility);

    // From the saved choices, which the Apparence section shares (density): nothing of it is lost
    const update = (patch: Partial<AccessibilityPrefs>) => setPrefs(updateAccessibility(patch));

    return (
        <Card>
            <CardHeader>
                <CardTitle>Lisibilité</CardTitle>
                <CardDescription>Ces réglages s&apos;appliquent tout de suite, sur cet appareil.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
                <fieldset className="space-y-3">
                    <legend className="text-sm font-medium">Taille du texte</legend>
                    <RadioGroup value={prefs.textSize} onValueChange={v => update({textSize: v as TextSize})}
                                className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        {SIZES.map(s => (
                            <label key={s.value}
                                   className="flex cursor-pointer items-center gap-3 rounded-md border p-3 has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary/5">
                                <RadioGroupItem value={s.value}/>
                                <span className={s.sample}>{s.label}</span>
                            </label>
                        ))}
                    </RadioGroup>
                </fieldset>

                <fieldset className="space-y-3">
                    <legend className="text-sm font-medium">Police</legend>
                    <RadioGroup value={prefs.font} onValueChange={v => update({font: v as ReadingFont})} className="gap-2">
                        {FONTS.map(f => (
                            <label key={f.value}
                                   className="flex cursor-pointer items-start gap-3 rounded-md border p-3 has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary/5">
                                <RadioGroupItem value={f.value} className="mt-1"/>
                                <span className="space-y-0.5">
                                    {/* Each choice written in its own font */}
                                    <span data-font-preview className="block text-base" style={{fontFamily: f.family}}>{f.label}</span>
                                    <span className="block text-xs text-muted-foreground">{f.help}</span>
                                </span>
                            </label>
                        ))}
                    </RadioGroup>
                </fieldset>

                <div className="divide-y rounded-md border">
                    {TOGGLES.map(t => (
                        <div key={t.key} className="flex items-center justify-between gap-4 p-3">
                            <div className="space-y-0.5">
                                <Label htmlFor={`a11y-${t.key}`}>{t.label}</Label>
                                <p id={`a11y-${t.key}-help`} className="text-xs text-muted-foreground">{t.help}</p>
                            </div>
                            <Switch id={`a11y-${t.key}`} aria-describedby={`a11y-${t.key}-help`}
                                    checked={prefs[t.key]} onCheckedChange={on => update({[t.key]: on})}/>
                        </div>
                    ))}
                </div>

                <Button variant="outline" size="sm" onClick={() => update({...DEFAULT_ACCESSIBILITY, density: prefs.density})}>
                    Rétablir les réglages par défaut
                </Button>
            </CardContent>
        </Card>
    );
}
