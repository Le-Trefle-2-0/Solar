"use client";

import {useEffect, useState, useSyncExternalStore} from "react";
import {useForm} from "react-hook-form";
import {zodResolver} from "@hookform/resolvers/zod";
import {z} from "zod";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import {Form, FormControl, FormField, FormItem, FormLabel, FormMessage} from "@/components/ui/form";
import {Input} from "@/components/ui/input";
import {Button} from "@/components/ui/button";
import {toast} from "sonner";
import {submitDocumentsAction} from "@/app/actions/users";
import {authClient} from "@/lib/auth-client";
import {Check, ExternalLink, FileText, LogOut, ShieldCheck, Smartphone, Upload} from "lucide-react";
import {useRouter} from "next/navigation";
import {signOutEverywhere} from "@/lib/sign-out";
import {BirthDateSelect} from "@/components/users/birth-date-select";
import {documentNeeded, MEMBERSHIP_FIELDS, type MembershipField, normalizePhoneNumber} from "@/lib/membership";
import {watermarkDocument} from "@/lib/watermark";

/**
 * France Identité has no public link to its « Créer un justificatif » screen (its app links are for
 * its partners): on a phone, its store page, which opens the app when installed (« Ouvrir »).
 */
const FRANCE_IDENTITE_APP = {
    ios: "https://apps.apple.com/fr/app/france-identite/id1590142959",
    android: "https://play.google.com/store/apps/details?id=fr.gouv.franceidentite",
} as const;
type Platform = keyof typeof FRANCE_IDENTITE_APP | "other";

function platformOf(): Platform {
    const ua = navigator.userAgent;
    if (/Android/i.test(ua)) return "android";
    // iPadOS presents itself as a Mac, with a touch screen
    if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "ios";
    return "other";
}
const noSubscription = () => () => {};

// Every field is required: a file is complete or not sent (the server checks it again)
const required = (message: string) => z.string().trim().min(1, message);
const docSchema = z.object({
    firstName: required("Prénom requis"),
    lastName: required("Nom requis"),
    birthDate: required("Date de naissance requise"),
    phoneNumber: required("Numéro de téléphone requis").refine(v => normalizePhoneNumber(v) !== null, "Numéro de téléphone invalide"),
    addressStreet: required("Rue requise"),
    addressNumber: required("Numéro requis"),
    addressPostalCode: required("Code postal requis"),
    addressCity: required("Ville requise"),
});

export function DocumentSubmissionDialog({
                                             open,
                                             onOpenChange,
                                             isRenewal = false,
                                             deadline,
                                             isDismissible = false,
                                         }: {
    open: boolean;
    onOpenChange?: (open: boolean) => void;
    isRenewal?: boolean;
    deadline?: string;
    isDismissible?: boolean;
}) {
    const router = useRouter();
    const [isOpen, setIsOpen] = useState(open);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [idCardFile, setIdCardFile] = useState<File | null>(null);
    const [casierFile, setCasierFile] = useState<File | null>(null);
    const [fileErrors, setFileErrors] = useState<{idCard?: string; casier?: string}>({});
    const [user, setUser] = useState<any>(null);
    const platform = useSyncExternalStore(noSubscription, platformOf, () => "other" as Platform);

    useEffect(() => {
        setIsOpen(open);
    }, [open]);

    const form = useForm<z.infer<typeof docSchema>>({
        resolver: zodResolver(docSchema),
        defaultValues: {
            firstName: "",
            lastName: "",
            birthDate: "",
            phoneNumber: "",
            addressStreet: "",
            addressNumber: "",
            addressPostalCode: "",
            addressCity: "",
        },
    });

    useEffect(() => {
        // Pre-fill with session data if available
        const fetchUserData = async () => {
            const {data: session} = await authClient.getSession();
            if (session?.user) {
                const userData = session.user as any;
                setUser(userData);
                form.reset({
                    firstName: userData.firstName || "",
                    lastName: userData.lastName || "",
                    birthDate: userData.birthDate ? new Date(userData.birthDate).toISOString().split('T')[0] : "",
                    phoneNumber: userData.phoneNumber || "",
                    addressStreet: userData.addressStreet || "",
                    addressNumber: userData.addressNumber || "",
                    addressPostalCode: userData.addressPostalCode || "",
                    addressCity: userData.addressCity || "",
                });
            }
        };
        fetchUserData();
    }, [form]);

    const uploadFile = async (file: File) => {
        const watermarkedFile = await watermarkDocument(file);
        const formData = new FormData();
        formData.append('file', watermarkedFile);
        // Same-origin proxy: the web app checks the session and forwards to the internal storage
        const res = await fetch(`/api/files`, {
            method: 'POST',
            body: formData,
        });
        if (!res.ok) throw new Error("Failed to upload file");
        const data = await res.json();
        return data.id;
    };

    const truncateFileName = (name: string, maxLength = 24) => {
        if (name.length <= maxLength) return name;
        const extension = name.split('.').pop();
        const nameWithoutExtension = name.substring(0, name.lastIndexOf('.'));
        const charsToShow = maxLength - (extension?.length || 0) - 5;
        if (charsToShow <= 0) return name.substring(0, maxLength - 3) + '...';
        const front = nameWithoutExtension.substring(0, Math.ceil(charsToShow / 2) + 2);
        const back = nameWithoutExtension.substring(nameWithoutExtension.length - Math.floor(charsToShow / 2));
        return `${front}...${back}.${extension}`;
    };

    // The documents still to send: never sent, refused, or reset for a renewal
    const idCardNeeded = documentNeeded(user?.idCardStatus, user?.idCardFileId);
    const casierNeeded = documentNeeded(user?.casierStatus, user?.casierFileId);
    // After a refusal, the identity fields are shown again only if one of them is missing
    const profileComplete = !!user && (Object.keys(MEMBERSHIP_FIELDS) as MembershipField[]).every(field => !!user[field]);
    const showIdentity = !profileComplete || user?.documentsStatus !== 'rejected';

    // The documents missing, shown with the fields' errors
    const checkFiles = () => {
        const errors = {
            idCard: idCardNeeded && !idCardFile ? "Pièce d'identité requise" : undefined,
            casier: casierNeeded && !casierFile ? "Extrait de casier judiciaire requis" : undefined,
        };
        setFileErrors(errors);
        return !errors.idCard && !errors.casier;
    };

    async function onSubmit(values: z.infer<typeof docSchema>) {
        if (!checkFiles()) {
            toast.error("Ajoutez les documents demandés avant d'envoyer votre dossier.");
            return;
        }
        setIsSubmitting(true);
        try {
            let idCardFileId = undefined;
            let casierFileId = undefined;

            if (idCardFile) {
                idCardFileId = await uploadFile(idCardFile);
            }
            if (casierFile) {
                casierFileId = await uploadFile(casierFile);
            }

            const result = await submitDocumentsAction({
                ...values,
                idCardFileId,
                casierFileId,
            });

            if (result.success) {
                toast.success("Documents envoyés avec succès !");
                form.reset();
                onOpenChange?.(false);
                window.location.reload();
            } else {
                toast.error(result.error || "Une erreur est survenue.");
            }
        } catch (error) {
            console.error(error);
            toast.error("Une erreur est survenue lors de l'envoi.");
        } finally {
            setIsSubmitting(false);
        }
    }

    return (
        <Dialog open={isOpen} onOpenChange={(val) => {
            // Prevent closing if it's not dismissible
            if (!isDismissible && !val) return;
            setIsOpen(val);
            onOpenChange?.(val);
        }}>
            {/* A file that must be sent has no cross, which closed nothing, but a way to sign out. Taller than
                a phone's screen: on a phone it takes the whole screen and scrolls, a small window on a computer */}
            <DialogContent className={"max-h-[calc(100dvh-2rem)] overflow-y-auto p-4 sm:max-w-[500px] sm:p-6 " +
                "max-sm:inset-0 max-sm:h-dvh max-sm:max-h-none max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 " +
                "max-sm:content-start max-sm:rounded-none max-sm:border-0 max-sm:pt-[max(1rem,env(safe-area-inset-top))] max-sm:pb-[max(1rem,env(safe-area-inset-bottom))]"} showCloseButton={isDismissible} onPointerDownOutside={(e) => {
                if (!isDismissible) e.preventDefault();
            }} onEscapeKeyDown={(e) => {
                if (!isDismissible) e.preventDefault();
            }}>
                <DialogHeader>
                    <DialogTitle>{isRenewal ? "Renouvellement administratif" : "Validation administrative"}</DialogTitle>
                    <DialogDescription>
                        {user?.documentsStatus === 'rejected'
                            ? "Certains de vos documents ont été refusés. Veuillez les soumettre à nouveau."
                            : isRenewal
                                ? `Il est temps de renouveler vos documents administratifs annuels. Vous avez jusqu'au ${deadline} pour le faire avant que votre accès ne soit restreint.`
                                : "Pour accéder à la plateforme, vous devez soumettre vos informations administratives."}
                    </DialogDescription>
                    {user?.idCardStatus === 'rejected' && (
                        <div className="p-2 bg-red-50 border border-red-200 rounded text-xs text-red-600">
                            <strong>Pièce d'identité refusée :</strong> {user.idCardRejectReason}
                        </div>
                    )}
                    {user?.casierStatus === 'rejected' && (
                        <div className="p-2 bg-red-50 border border-red-200 rounded text-xs text-red-600 mt-2">
                            <strong>Casier judiciaire refusé :</strong> {user.casierRejectReason}
                        </div>
                    )}
                </DialogHeader>
                <Form {...form}>
                    <form onSubmit={form.handleSubmit(onSubmit, () => {
                        checkFiles();
                        toast.error("Votre dossier est incomplet : complétez les champs indiqués en rouge.");
                    })} className="space-y-4">
                        {showIdentity && (
                            <>
                                <div className="grid grid-cols-2 gap-3 sm:gap-4">
                                    <FormField
                                        control={form.control}
                                        name="firstName"
                                        render={({field}) => (
                                            <FormItem>
                                                <FormLabel>Prénom</FormLabel>
                                                <FormControl>
                                                    <Input placeholder="Prénom" {...field} />
                                                </FormControl>
                                                <FormMessage/>
                                            </FormItem>
                                        )}
                                    />
                                    <FormField
                                        control={form.control}
                                        name="lastName"
                                        render={({field}) => (
                                            <FormItem>
                                                <FormLabel>Nom</FormLabel>
                                                <FormControl>
                                                    <Input placeholder="Nom" {...field} />
                                                </FormControl>
                                                <FormMessage/>
                                            </FormItem>
                                        )}
                                    />
                                </div>

                                <FormField
                                    control={form.control}
                                    name="birthDate"
                                    render={({field}) => (
                                        <FormItem>
                                            <FormLabel htmlFor="birthDate-day">Date de naissance</FormLabel>
                                            <BirthDateSelect id="birthDate-day" value={field.value ?? ""} onChange={field.onChange}/>
                                            <FormMessage/>
                                        </FormItem>
                                    )}
                                />

                                <FormField
                                    control={form.control}
                                    name="phoneNumber"
                                    render={({field}) => (
                                        <FormItem>
                                            <FormLabel>Téléphone</FormLabel>
                                            <FormControl>
                                                <Input type="tel" autoComplete="tel" inputMode="tel" placeholder="06 12 34 56 78" {...field} />
                                            </FormControl>
                                            <FormMessage/>
                                        </FormItem>
                                    )}
                                />

                                <div className="grid grid-cols-4 gap-3 sm:gap-4">
                                    <FormField
                                        control={form.control}
                                        name="addressNumber"
                                        render={({field}) => (
                                            <FormItem className="col-span-1">
                                                <FormLabel>N°</FormLabel>
                                                <FormControl>
                                                    <Input placeholder="12" {...field} />
                                                </FormControl>
                                                <FormMessage/>
                                            </FormItem>
                                        )}
                                    />
                                    <FormField
                                        control={form.control}
                                        name="addressStreet"
                                        render={({field}) => (
                                            <FormItem className="col-span-3">
                                                <FormLabel>Rue</FormLabel>
                                                <FormControl>
                                                    <Input placeholder="Rue de la Paix" {...field} />
                                                </FormControl>
                                                <FormMessage/>
                                            </FormItem>
                                        )}
                                    />
                                </div>

                                <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 sm:grid-cols-3 sm:gap-4">
                                    <FormField
                                        control={form.control}
                                        name="addressPostalCode"
                                        render={({field}) => (
                                            <FormItem>
                                                <FormLabel>Code Postal</FormLabel>
                                                <FormControl>
                                                    <Input inputMode="numeric" autoComplete="postal-code" placeholder="75001" {...field} />
                                                </FormControl>
                                                <FormMessage/>
                                            </FormItem>
                                        )}
                                    />
                                    <FormField
                                        control={form.control}
                                        name="addressCity"
                                        render={({field}) => (
                                            <FormItem className="sm:col-span-2">
                                                <FormLabel>Ville</FormLabel>
                                                <FormControl>
                                                    <Input placeholder="Paris" {...field} />
                                                </FormControl>
                                                <FormMessage/>
                                            </FormItem>
                                        )}
                                    />
                                </div>
                            </>
                        )}

                        <div className="space-y-4 pt-4 border-t">
                            {idCardNeeded ? (
                                <div className="space-y-2">
                                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                                        <FormLabel>Pièce d'identité (Recto/Verso)</FormLabel>
                                        <a
                                            href="https://france-identite.gouv.fr/"
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-xs text-blue-600 hover:underline flex items-center gap-1"
                                        >
                                            <ShieldCheck className="h-3 w-3"/>
                                            Utiliser France Identité
                                            <ExternalLink className="h-3 w-3"/>
                                        </a>
                                    </div>
                                    <div
                                        className="p-2 bg-blue-50/30 border border-blue-100/50 rounded-md text-xs text-blue-800/80 mb-2 leading-snug">
                                        <p className="font-medium flex items-center gap-1 mb-0.5">
                                            <ShieldCheck className="h-3 w-3 text-blue-600"/>
                                            Attestation France Identité
                                        </p>
                                        Évitez d'envoyer une copie de votre carte en générant une attestation à usage unique.
                                        {platform !== "other" && (
                                            <ol className="mt-1.5 list-decimal space-y-0.5 pl-4">
                                                <li>Ouvrez l'application France Identité et choisissez « Créer un justificatif d'identité ».</li>
                                                <li>Destinataire : Le Trèfle 2.0 ; motif : adhésion bénévole.</li>
                                                <li>Enregistrez le PDF, puis choisissez-le ci-dessous.</li>
                                            </ol>
                                        )}
                                    </div>
                                    {platform !== "other" && (
                                        <Button asChild variant="secondary" className="w-full">
                                            <a href={FRANCE_IDENTITE_APP[platform]} target="_blank" rel="noopener noreferrer">
                                                <Smartphone aria-hidden/> Ouvrir France Identité
                                            </a>
                                        </Button>
                                    )}
                                    <div className="flex items-center gap-4">
                                        <Button
                                            type="button"
                                            variant="outline"
                                            className="w-full"
                                            onClick={() => document.getElementById('idCardInput')?.click()}
                                        >
                                            <Upload className="mr-2 h-4 w-4 shrink-0"/>
                                            <span className="truncate">
                                                {idCardFile ? truncateFileName(idCardFile.name) : "Choisir un fichier"}
                                            </span>
                                        </Button>
                                        <input
                                            id="idCardInput"
                                            type="file"
                                            className="hidden"
                                            accept=".pdf,image/png,image/jpeg,image/jpg"
                                            onChange={(e) => {
                                                setIdCardFile(e.target.files?.[0] || null);
                                                setFileErrors(errors => ({...errors, idCard: undefined}));
                                            }}
                                        />
                                    </div>
                                    {fileErrors.idCard && <p className="text-destructive text-sm">{fileErrors.idCard}</p>}
                                </div>
                            ) : (
                                <div
                                    className="flex items-center justify-between p-2 bg-green-50 border border-green-100 rounded text-xs text-green-700">
                                    <span>{user?.idCardStatus === 'validated' ? "Pièce d'identité validée" : "Pièce d'identité envoyée, en cours de vérification"}</span>
                                    <Check className="h-4 w-4"/>
                                </div>
                            )}

                            {casierNeeded ? (
                                <div className="space-y-2">
                                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                                        <FormLabel>Casier judiciaire (Bulletin n°3)</FormLabel>
                                        <a
                                            href="https://casier-judiciaire.justice.gouv.fr/"
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-xs text-blue-600 hover:underline flex items-center gap-1"
                                        >
                                            <FileText className="h-3 w-3"/>
                                            Demander en ligne
                                            <ExternalLink className="h-3 w-3"/>
                                        </a>
                                    </div>
                                    <div
                                        className="p-2 bg-blue-50/30 border border-blue-100/50 rounded-md text-xs text-blue-800/80 mb-2 leading-snug">
                                        <p className="font-medium flex items-center gap-1 mb-0.5">
                                            <FileText className="h-3 w-3 text-blue-600"/>
                                            Demande en ligne et gratuite
                                        </p>
                                        Le bulletin n°3 se demande sur le site officiel du ministère de la Justice, casier-judiciaire.justice.gouv.fr.
                                    </div>
                                    <div className="flex items-center gap-4">
                                        <Button
                                            type="button"
                                            variant="outline"
                                            className="w-full"
                                            onClick={() => document.getElementById('casierInput')?.click()}
                                        >
                                            <Upload className="mr-2 h-4 w-4 shrink-0"/>
                                            <span className="truncate">
                                                {casierFile ? truncateFileName(casierFile.name) : "Choisir un fichier"}
                                            </span>
                                        </Button>
                                        <input
                                            id="casierInput"
                                            type="file"
                                            className="hidden"
                                            accept=".pdf,image/png,image/jpeg,image/jpg"
                                            onChange={(e) => {
                                                setCasierFile(e.target.files?.[0] || null);
                                                setFileErrors(errors => ({...errors, casier: undefined}));
                                            }}
                                        />
                                    </div>
                                    {fileErrors.casier && <p className="text-destructive text-sm">{fileErrors.casier}</p>}
                                </div>
                            ) : (
                                <div
                                    className="flex items-center justify-between p-2 bg-green-50 border border-green-100 rounded text-xs text-green-700">
                                    <span>{user?.casierStatus === 'validated' ? "Casier judiciaire validé" : "Casier judiciaire envoyé, en cours de vérification"}</span>
                                    <Check className="h-4 w-4"/>
                                </div>
                            )}
                        </div>

                        <DialogFooter className="flex flex-col sm:flex-row gap-2">
                            {!isDismissible && (
                                <Button type="button" variant="ghost" className="w-full sm:w-auto"
                                        onClick={() => signOutEverywhere(() => router.push("/auth/sign-in"))}>
                                    <LogOut aria-hidden/> Se déconnecter
                                </Button>
                            )}
                            {isDismissible && (
                                <Button type="button" variant="outline" onClick={() => {
                                    setIsOpen(false);
                                    onOpenChange?.(false);
                                }} className="w-full sm:w-auto">
                                    Plus tard
                                </Button>
                            )}
                            <Button type="submit" disabled={isSubmitting} className="flex-1">
                                {isSubmitting ? "Envoi en cours..." : "Envoyer mon dossier"}
                            </Button>
                        </DialogFooter>
                    </form>
                </Form>
            </DialogContent>
        </Dialog>
    );
}
