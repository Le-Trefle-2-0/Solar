"use client";

import QRCode from "react-qr-code";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    Tabs,
    TabsContent,
    TabsList,
    TabsTrigger
} from "@/components/ui";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {authClient, useSession} from "@/lib/auth-client";
import {Label} from "@/components/ui/label";
import {Input} from "@/components/ui/input";
import {InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot,} from "@/components/ui/input-otp";
import {Button} from "@/components/ui/button";
import {useCallback, useEffect, useState} from "react";
import {usePathname, useRouter, useSearchParams} from "next/navigation";
import {toast} from "sonner";
import {
    ArrowLeft,
    ArrowRight,
    Bell,
    Bug,
    Contrast,
    Copy,
    Info,
    KeyRound,
    Palette,
    ShieldCheck,
    UserRound,
    Volume2,
    Download,
    Fingerprint,
    Key,
    Loader2,
    LogOut,
    Music,
    X,
    Monitor,
    Moon,
    Smartphone,
    Trash2,
    Upload
} from "lucide-react";
import {Avatar, AvatarFallback, AvatarImage} from "@/components/ui/avatar";
import {NotificationSettings} from "@/components/settings/notification-settings";
import {WellbeingSettings} from "@/components/settings/wellbeing-settings";
import {AppearanceSettings} from "@/components/settings/appearance-settings";
import {AccessibilitySettings} from "@/components/settings/accessibility-settings";
import {AudioSettings} from "@/components/settings/audio-settings";
import {VoiceModeSettings} from "@/components/settings/voice-mode-settings";
import {SoundSettings} from "@/components/settings/sound-settings";
import {AboutSettings} from "@/components/settings/about-settings";
import {BugReportSettings} from "@/components/settings/bug-report-settings";
import {AiAppsSettings} from "@/components/settings/ai-apps-settings";
import {DeleteAccountSettings} from "@/components/settings/delete-account-settings";
import {DiscordProfileSync, type SyncState} from "@/components/settings/discord-profile-sync";
import {useConfirm} from "@/components/ui/confirm-dialog";
import {LAST_APP_PAGE_KEY} from "@/lib/last-app-page";
import {describeDevice} from "@/lib/devices";
import {cleanPseudo, isValidPseudo, PSEUDO_ERROR, PSEUDO_MAX} from "@/lib/pseudo";
import {signOutEverywhere} from "@/lib/sign-out";
import {cn} from "@/lib/utils";
import {setFirstPasswordAction} from "@/app/actions/account-security";
import {authErrorMessage} from "@/lib/authErrors";
import {useTour} from "@/components/tour/tour-provider";
import {errorText} from "@/lib/error-text";
import {LoadError} from "@/components/ui/load-error";

/** How long the settings take to go back behind the app when closed (settings-out in globals.css) */
const SETTINGS_OUT_MS = 150;

/** The sections of the settings, in the order of the menu; `?section=` opens one directly. */
const SECTIONS = [
    {group: "Mon compte", items: [
        {value: "profile", label: "Profil", icon: UserRound},
        {value: "account", label: "Connexion", icon: KeyRound},
        {value: "security", label: "Sécurité", icon: ShieldCheck},
    ]},
    {group: "Application", items: [
        {value: "notifications", label: "Notifications", icon: Bell},
        {value: "rest", label: "Repos", icon: Moon},
        {value: "appearance", label: "Apparence", icon: Palette},
        {value: "accessibility", label: "Accessibilité", icon: Contrast},
        {value: "audio", label: "Audio", icon: Volume2},
        {value: "sounds", label: "Sons", icon: Music},
    ]},
    {group: "Solar", items: [
        {value: "about", label: "À propos", icon: Info},
        {value: "bug", label: "Signaler un problème", icon: Bug},
    ]},
] as const;

const SECTION_VALUES: string[] = SECTIONS.flatMap(g => g.items.map(i => i.value));
const SECTION_LABELS: Record<string, string> = Object.fromEntries(
    SECTIONS.flatMap(g => g.items.map(i => [i.value, i.label] as const)));

export default function SettingsPage() {
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const requested = searchParams.get("section") ?? "";
    const section = SECTION_VALUES.includes(requested) ? requested : "profile";
    // In the address, so a section can be linked to and survives a reload
    const openSection = (value: string) => router.replace(`${pathname}?section=${value}`, {scroll: false});
    const sectionLabel = SECTION_LABELS[section] ?? "";

    /**
     * Back to the Solar page the settings were opened from. Not the browser's "back": after linking
     * Discord, the previous page in the tab's history is Discord's own.
     */
    // Leaving: the settings go back behind the app (as Discord's), then the page changes
    const [leaving, setLeaving] = useState(false);
    const close = useCallback(() => {
        if (leaving) return;
        let back = "/app";
        try {
            const last = sessionStorage.getItem(LAST_APP_PAGE_KEY);
            if (last && last.startsWith("/app") && !last.startsWith("/app/settings")) back = last;
        } catch {
            // Storage refused (private window): the home page
        }
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            router.push(back);
            return;
        }
        setLeaving(true);
        window.setTimeout(() => router.push(back), SETTINGS_OUT_MS);
    }, [router, leaving]);

    // Escape closes the settings, as in Discord, unless a dialog or a menu is open: Escape is theirs then
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== "Escape" || e.defaultPrevented) return;
            if (document.querySelector('[role="dialog"], [role="alertdialog"], [data-radix-popper-content-wrapper]')) return;
            close();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [close]);
    const {data: session, isPending, refetch: refetchSession} = useSession();
    const [loading, setLoading] = useState(false);

    // 2FA States
    const [isTwoFactorDialogOpen, setIsTwoFactorDialogOpen] = useState(false);
    const [twoFactorStep, setTwoFactorStep] = useState<"password" | "qr" | "verify" | "recovery">("password");
    const [qrCode, setQrCode] = useState("");
    const [twoFactorOTP, setTwoFactorOTP] = useState("");
    const [backupCodes, setBackupCodes] = useState<string[]>([]);
    const [isTwoFactorEnabled, setIsTwoFactorEnabled] = useState(false);

    // Passkey States
    const [passkeys, setPasskeys] = useState<any[]>([]);
    const [passkeyName, setPasskeyName] = useState("");

    // Password Confirmation States
    const [isConfirmPasswordOpen, setIsConfirmPasswordOpen] = useState(false);
    const [confirmPassword, setConfirmPassword] = useState("");
    /** What the confirmation (password, or the authenticator's code without one) is for: it gets what was typed */
    const [pendingAction, setPendingAction] = useState<((secret: string) => Promise<void> | void) | null>(null);
    const [isDestructiveAction, setIsDestructiveAction] = useState(false);

    // Sessions & OAuth States
    const [sessions, setSessions] = useState<any[]>([]);
    /** Why the list could not be read: better-auth only lists sessions within 24 h of signing in. */
    const [sessionsError, setSessionsError] = useState<'stale' | 'failed' | null>(null);
    const [accounts, setAccounts] = useState<any[]>([]);
    const [accountsLoaded, setAccountsLoaded] = useState(false);
    /** Which of the pseudo and photo follow Discord: setting one here stops its sync (after a warning) */
    const [discordFields, setDiscordFields] = useState({name: false, image: false});
    /** Read again by the sync card after a synced field was set here */
    const [syncRefresh, setSyncRefresh] = useState(0);
    const onSyncState = useCallback((state: SyncState) => setDiscordFields({
        name: state.enabled && state.fields.name,
        image: state.enabled && state.fields.image,
    }), []);
    const [confirm, confirmDialog] = useConfirm();
    const tour = useTour();

    const fetchSessions = async () => {
        const {data, error} = await authClient.listSessions();
        if (data && !error) {
            setSessions(data);
            setSessionsError(null);
        } else {
            setSessionsError(error?.code === "SESSION_NOT_FRESH" ? 'stale' : 'failed');
        }
    };

    const fetchAccounts = async () => {
        const {data, error} = await authClient.listAccounts();
        if (data && !error) {
            setAccounts(data);
            setAccountsLoaded(true);
        }
    };

    const fetchPasskeys = async () => {
        const {data, error} = await authClient.passkey.listUserPasskeys();
        if (data && !error) {
            setPasskeys(data);
        }
    };

    useEffect(() => {
        if (session?.user) {
            setIsTwoFactorEnabled(!!session.user.twoFactorEnabled);
            fetchPasskeys();
            fetchSessions();
            fetchAccounts();
        }
    }, [session]);

    // Never a blank window: Escape and the cross still close it
    if (!session) {
        return (
            <div role="region" aria-label="Paramètres" className="fixed inset-0 z-40 flex items-center justify-center bg-background p-4">
                <button type="button" onClick={close} aria-label="Fermer les paramètres"
                        className="absolute right-4 top-4 flex size-9 items-center justify-center rounded-full border border-foreground/30 hover:bg-foreground/10">
                    <X className="size-4" aria-hidden/>
                </button>
                {isPending
                    ? <p role="status" className="text-sm text-muted-foreground">Chargement…</p>
                    : <LoadError title="Vos paramètres n'ont pas pu être chargés" onRetry={() => void refetchSession()}/>}
            </div>
        );
    }

    const user = session.user;

    const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        // Emptied, so choosing the same photo again (after an error) still triggers a change
        e.target.value = "";
        if (!file) return;
        if (!file.type.startsWith("image/")) {
            toast.error("Choisissez une image (JPEG, PNG, WebP…)");
            return;
        }

        if (file.size > 2 * 1024 * 1024) {
            toast.error("L'image est trop volumineuse (max 2Mo)");
            return;
        }

        if (discordFields.image && !await confirm({
            title: "Arrêter la synchronisation de votre photo ?",
            description: "Modifier votre photo arrête sa synchronisation avec Discord. Vous pourrez la resynchroniser plus bas.",
            action: "Changer la photo",
        })) return;

        const reader = new FileReader();
        reader.onloadend = async () => {
            const base64String = reader.result as string;
            setLoading(true);
            const {error} = await authClient.updateUser({
                image: base64String,
            });
            setLoading(false);

            if (error) {
                toast.error(errorText(error, "Erreur lors de la mise à jour de l'image"));
            } else {
                toast.success("Photo de profil mise à jour");
                if (discordFields.image) setSyncRefresh(n => n + 1);
                router.refresh();
            }
        };
        reader.readAsDataURL(file);
    };

    const handleUpdateProfile = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        const name = formData.get("name") as string;
        // The pseudo Solar shows, never the username used to sign in (strict, and not shown)
        const pseudo = cleanPseudo(formData.get("pseudo"));
        const current = cleanPseudo((user as {displayUsername?: string | null}).displayUsername);
        const pseudoChanged = pseudo !== current;
        if (pseudoChanged && !isValidPseudo(pseudo)) return toast.error(PSEUDO_ERROR);
        // Following Discord: a pseudo of their own stops its sync, once confirmed
        if (pseudoChanged && discordFields.name && !await confirm({
            title: "Arrêter la synchronisation de votre pseudo ?",
            description: "Modifier votre pseudo arrête sa synchronisation avec Discord. Vous pourrez le resynchroniser plus bas.",
            action: "Enregistrer",
        })) return;

        setLoading(true);
        // The pseudo only when it changed (empty: Solar shows the full name)
        const {error} = await authClient.updateUser(pseudoChanged ? {name, displayUsername: pseudo} : {name});
        setLoading(false);

        if (error) {
            toast.error(error.code === "INVALID_DISPLAY_USERNAME" ? PSEUDO_ERROR : errorText(error, "Erreur lors de la mise à jour"));
        } else {
            toast.success("Profil mis à jour avec succès");
            if (pseudoChanged && discordFields.name) setSyncRefresh(n => n + 1);
            router.refresh();
        }
    };

    const handleUpdateEmail = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        const email = formData.get("email") as string;

        setLoading(true);
        const {error} = await authClient.changeEmail({
            newEmail: email,
            callbackURL: "/app/settings",
        });
        setLoading(false);

        if (error) {
            // A new address only from a recent sign-in (lib/security/accountGuards.ts)
            if (error.code === "SESSION_NOT_FRESH") {
                return void askToSignInAgain("Par sécurité, reconnectez-vous avant de changer d'adresse e-mail.", "account");
            }
            toast.error(errorText(error, "Erreur lors du changement d'e-mail"));
        } else {
            toast.success("Un e-mail de confirmation a été envoyé à votre nouvelle adresse");
        }
    };

    // An account welcomed with Discord has no password, and needs none: it signs in with Discord,
    // and two-factor authentication works without one (lib/security/passwordlessTwoFactor.ts)
    const hasPassword = accounts.some(a => a.providerId === "credential");
    const needsFirstPassword = accountsLoaded && !hasPassword;

    /**
     * A password nobody remembers (or never knew: an account invited before #251's fix, a welcome
     * with Discord stopped half-way) must never be a dead end: a link to choose a new one, sent to
     * the account's address. Choosing it signs out every device, as « Mot de passe oublié ».
     */
    const sendPasswordLink = async () => {
        setLoading(true);
        const {error} = await authClient.requestPasswordReset({
            email: user.email,
            redirectTo: `${window.location.origin}/auth/reset-password`,
        });
        setLoading(false);
        if (error) return toast.error(authErrorMessage(error, "Le lien n'a pas pu être envoyé. Réessayez dans un instant."));
        toast.success(`Un lien pour choisir un nouveau mot de passe a été envoyé à ${user.email}.`);
    };

    /** A session too old for this action (Better Auth wants one opened in the last day): sign in again, then back here */
    const signInAgain = (section: string) => {
        void signOutEverywhere(() => {
            window.location.href = `/auth/sign-in?callbackURL=${encodeURIComponent(`/app/settings?section=${section}`)}`;
        });
    };
    const askToSignInAgain = (message: string, section: string) => toast.error(message, {
        duration: 15000,
        action: {label: "Se reconnecter", onClick: () => signInAgain(section)},
    });

    /** Better Auth's « wrong password » on a password confirmed here */
    const passwordError = (error: { code?: string; message?: string; status?: number }, fallback: string) =>
        error.code === "INVALID_PASSWORD" || error.code === "INVALID_EMAIL_OR_PASSWORD"
            ? "Mot de passe incorrect. Vous ne le connaissez pas ? « Recevoir un lien pour en choisir un nouveau »."
            : authErrorMessage(error, fallback);

    const handleSetFirstPassword = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        const form = e.currentTarget;
        const formData = new FormData(form);
        const newPassword = formData.get("firstPassword") as string;
        if (newPassword !== formData.get("firstPasswordConfirm")) {
            return toast.error("Les mots de passe ne correspondent pas");
        }
        const code = (formData.get("firstPasswordCode") as string | null)?.trim() || undefined;
        setLoading(true);
        const result = await setFirstPasswordAction(newPassword, code);
        setLoading(false);
        if ("error" in result) {
            if (result.signInAgain) askToSignInAgain(result.error, "account");
            else toast.error(result.error);
            return;
        }
        toast.success("Mot de passe enregistré.");
        form.reset();
        await fetchAccounts();
    };

    const handleUpdatePassword = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        const currentPassword = formData.get("currentPassword") as string;
        const newPassword = formData.get("newPassword") as string;
        const confirmPassword = formData.get("confirmPassword") as string;

        if (newPassword !== confirmPassword) {
            return toast.error("Les mots de passe ne correspondent pas");
        }

        setLoading(true);
        const {error} = await authClient.changePassword({
            currentPassword,
            newPassword,
            revokeOtherSessions: true,
        });
        setLoading(false);

        if (error) {
            toast.error(passwordError(error, "Le mot de passe n'a pas pu être changé."));
        } else {
            toast.success("Mot de passe mis à jour avec succès");
            (e.target as HTMLFormElement).reset();
        }
    };

    const resetTwoFactorStates = () => {
        setTwoFactorStep("password");
        setQrCode("");
        setTwoFactorOTP("");
        setBackupCodes([]);
        setConfirmPassword("");
        setPendingAction(null);
    };

    /**
     * With a password, it is confirmed first. Without one (Discord only), a sign-in of the last
     * quarter of an hour stands for it (lib/security/passwordlessTwoFactor.ts).
     */
    const handleEnableTwoFactor = async () => {
        if (hasPassword && !confirmPassword) {
            setTwoFactorStep("password");
            return;
        }

        setLoading(true);
        const {data, error} = await authClient.twoFactor.enable(hasPassword
            ? {issuer: "Solar", password: confirmPassword}
            : {issuer: "Solar"});

        if (error) {
            setLoading(false);
            setConfirmPassword("");
            if ("code" in error && error.code === "SESSION_NOT_FRESH") {
                setIsTwoFactorDialogOpen(false);
                resetTwoFactorStates();
                return void askToSignInAgain(errorText(error, "Par sécurité, reconnectez-vous avec Discord, puis activez la double authentification."), "security");
            }
            toast.error(passwordError(error, "La double authentification n'a pas pu être activée."));
            setTwoFactorStep("password");
        } else if (data && "totpURI" in data && data.totpURI) {
            setQrCode(data.totpURI);
            // The backup codes come with the secret: shown once the code is checked. Asking for new
            // ones afterwards counted against the limit of three /two-factor/ calls in ten
            // seconds, and after one wrong code none were shown, two-factor authentication on
            setBackupCodes(data.backupCodes ?? []);
            setTwoFactorStep("qr");
            setLoading(false);
        }
    };

    const handleVerifyTwoFactor = async () => {
        setLoading(true);
        const {data, error} = await authClient.twoFactor.verifyTotp({
            code: twoFactorOTP,
        });
        setLoading(false);

        if (error) {
            setTwoFactorOTP("");
            toast.error(authErrorMessage(error, "Code incorrect."));
        } else if (data) {
            toast.success("Double authentification activée");
            setIsTwoFactorEnabled(true);
            setTwoFactorStep("recovery");
            // The session's user (twoFactorEnabled) and the 2FA banner of the layout
            router.refresh();
        }
    };

    /** With the password, or without one (Discord only) with a current code of the authenticator */
    const handleDisableTwoFactor = async (secret?: string) => {
        if (!secret) return withPassword(handleDisableTwoFactor, true);

        setLoading(true);
        const {error} = hasPassword
            ? await authClient.twoFactor.disable({password: secret})
            : await authClient.$fetch("/two-factor/disable", {method: "POST", body: {code: secret}});
        setLoading(false);

        if (error) {
            toast.error(passwordError(error as { code?: string; message?: string; status?: number },
                "La double authentification n'a pas pu être désactivée."));
            throw error;
        }
        toast.success("A2F désactivée");
        setIsTwoFactorEnabled(false);
        router.refresh();
    };

    const withPassword = (action: (secret: string) => Promise<void> | void, isDestructive = false) => {
        setConfirmPassword("");
        setPendingAction(() => action);
        setIsDestructiveAction(isDestructive);
        setIsConfirmPasswordOpen(true);
    };

    const handleConfirmPassword = async (e?: React.FormEvent) => {
        e?.preventDefault();
        if (!confirmPassword || !pendingAction) return;
        try {
            // What was typed goes with the call: the action kept here dates from an earlier
            // render, its own view of the field was empty (the confirmation came back, again
            // and again)
            await pendingAction(confirmPassword);
            setIsConfirmPasswordOpen(false);
            setPendingAction(null);
        } catch {
            // Wrong password or code: the dialog stays, to type it again
        } finally {
            setConfirmPassword("");
        }
    };

    const handleAddPasskey = async (): Promise<void> => {
        setLoading(true);
        const {error} = await authClient.passkey.addPasskey({
            name: passkeyName || "Ma clé de sécurité",
        });
        setLoading(false);

        if (error) {
            const code = "code" in error ? error.code : undefined;
            // No password asked here: a session opened in the last quarter of an hour (it was
            // asking for a password that changed nothing, again and again; lib/security/accountGuards.ts)
            if (code === "SESSION_NOT_FRESH") {
                return void askToSignInAgain("Par sécurité, reconnectez-vous avant d'ajouter une clé de sécurité.", "security");
            }
            if (["AUTH_CANCELLED", "ERROR_CEREMONY_ABORTED", "ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY"].includes(code ?? "")) return;
            if (code === "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED" || code === "PREVIOUSLY_REGISTERED") {
                return void toast.error("Cette clé est déjà enregistrée sur votre compte.");
            }
            toast.error(code?.startsWith("ERROR_")
                ? "Les clés de sécurité ne sont pas disponibles dans ce navigateur ou cette application."
                : authErrorMessage(error, "La clé de sécurité n'a pas pu être ajoutée."));
        } else {
            toast.success("Clé de sécurité ajoutée");
            setPasskeyName("");
            fetchPasskeys();
            setConfirmPassword("");
        }
    };

    const handleDeletePasskey = async (id: string): Promise<void> => {
        setLoading(true);
        const {error} = await authClient.passkey.deletePasskey({
            id,
        });
        setLoading(false);

        if (error) {
            if (error.code === "SESSION_NOT_FRESH") {
                return void askToSignInAgain("Par sécurité, reconnectez-vous avant de supprimer une clé de sécurité.", "security");
            }
            toast.error(authErrorMessage(error, "La clé de sécurité n'a pas pu être supprimée."));
        } else {
            toast.success("Clé de sécurité supprimée");
            fetchPasskeys();
            setConfirmPassword("");
        }
    };

    const handleRevokeSession = async (token: string) => {
        setLoading(true);
        const {error} = await authClient.revokeSession({
            token,
        });
        setLoading(false);

        if (error) {
            toast.error(errorText(error, "Erreur lors de la déconnexion"));
        } else {
            toast.success("Session révoquée");
            fetchSessions();
        }
    };

    const handleLinkDiscord = async () => {
        setLoading(true);
        const {error} = await authClient.linkSocial({
            provider: "discord",
            callbackURL: window.location.href,
        });
        setLoading(false);

        if (error) {
            // A way of signing in is added only from a recent sign-in (lib/security/accountGuards.ts)
            if (error.code === "SESSION_NOT_FRESH") {
                return void askToSignInAgain("Par sécurité, reconnectez-vous avant d'associer Discord.", "account");
            }
            toast.error(errorText(error, "Erreur lors de l'association Discord"));
        }
    };

    const handleUnlinkDiscord = async () => {
        setLoading(true);
        // better-auth 1.7 unlinks by account id
        const discord = accounts.find((a) => a.providerId === "discord");
        if (!discord) {
            setLoading(false);
            toast.error("Aucun compte Discord associé");
            return;
        }
        const {error} = await authClient.unlinkAccount({
            accountId: discord.accountId,
        });
        setLoading(false);

        if (error) {
            toast.error(error.code === "FAILED_TO_UNLINK_LAST_ACCOUNT"
                ? "Discord est votre seul moyen de connexion : définissez d'abord un mot de passe."
                : authErrorMessage(error, "Discord n'a pas pu être dissocié."));
        } else {
            toast.success("Compte Discord dissocié");
            fetchAccounts();
        }
    };

    return (
        // The whole window, over the app and its sidebar, as Discord's settings
        // Comes forward from behind the app when opened, goes back behind it when closed (as Discord's)
        <div role="region" aria-label="Paramètres"
             className={cn("fixed inset-0 z-40 flex bg-background",
                 leaving
                     ? "pointer-events-none motion-safe:animate-[settings-out_160ms_ease-in_forwards]"
                     : "motion-safe:animate-[settings-in_220ms_cubic-bezier(0.2,0.8,0.2,1)]")}>
                <Tabs value={section} onValueChange={openSection} orientation="vertical"
                      className="flex h-full w-full flex-col gap-0 md:flex-row">
                    {/* The menu: a column on the left (its grey reaching the window's edge); a row on phones */}
                    <aside className="relative flex shrink-0 items-center border-b bg-muted/70 md:items-stretch md:flex-[1_0_232px] md:justify-end md:overflow-y-auto md:border-b-0">
                        <div className="min-w-0 flex-1 overflow-x-auto md:w-[232px] md:flex-none md:overflow-visible md:py-14 md:pl-5 md:pr-2">
                            <p className="hidden px-2.5 pb-4 text-lg font-semibold md:block">Paramètres</p>
                            <TabsList aria-label="Sections des paramètres"
                                      className="flex h-auto w-max items-stretch justify-start gap-1 rounded-none border-0 bg-transparent p-2 shadow-none md:w-full md:flex-col md:gap-0.5 md:p-0">
                                {SECTIONS.map(group => (
                                    <div key={group.group} className="contents md:block">
                                        <p className="hidden px-2.5 pb-1.5 pt-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground md:block">
                                            {group.group}
                                        </p>
                                        {group.items.map(({value, label, icon: Icon}) => (
                                            <TabsTrigger key={value} value={value}
                                                         className={cn(
                                                             "h-9 shrink-0 justify-start gap-2.5 rounded-md px-2.5 py-1.5 text-[15px] font-medium text-foreground/70",
                                                             "hover:bg-foreground/[0.07] hover:text-foreground",
                                                             // The current section: a solid background, as Discord's
                                                             "data-[state=active]:bg-foreground/[0.14] data-[state=active]:font-semibold data-[state=active]:text-foreground data-[state=active]:shadow-none",
                                                             "dark:data-[state=active]:bg-foreground/[0.16] md:w-full",
                                                         )}>
                                                <Icon className="size-4" aria-hidden/> {label}
                                            </TabsTrigger>
                                        ))}
                                        <div className="mx-2.5 my-2 hidden h-px bg-foreground/10 md:block" role="separator"/>
                                    </div>
                                ))}
                            </TabsList>
                            <button type="button"
                                    onClick={() => signOutEverywhere(() => {
                                        toast.success("Déconnecté avec succès");
                                        router.push("/auth/sign-in");
                                    })}
                                    className="mt-0.5 hidden h-9 w-full items-center justify-between rounded-md px-2.5 text-[15px] font-medium text-destructive hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:flex">
                                Se déconnecter <LogOut className="size-4" aria-hidden/>
                            </button>
                        </div>
                        {/* Phones: closing sits at the end of the menu's row */}
                        <button type="button" onClick={close} aria-label="Fermer les paramètres"
                                className="mx-2 flex size-9 shrink-0 items-center justify-center rounded-full border border-foreground/30 text-foreground/70 hover:bg-foreground/10 md:hidden">
                            <X className="size-4" aria-hidden/>
                        </button>
                    </aside>

                    <main className="min-h-0 flex-1 overflow-y-auto md:flex-[1_1_800px]">
                        <div className="flex max-w-[860px] items-start gap-6 px-4 py-6 md:px-10 md:py-14">
                            <div className="min-w-0 max-w-[740px] flex-1">
                                <h1 className="mb-6 text-xl font-semibold">{sectionLabel}</h1>

                    {/* Profil Tab */}
                    <TabsContent value="profile" className="min-w-0 space-y-6">
                        <Card>
                            <CardHeader>
                                <CardTitle>Informations publiques</CardTitle>
                                <CardDescription>Ces informations seront visibles par les autres
                                    membres.</CardDescription>
                            </CardHeader>
                            <CardContent className="space-y-6">
                                <form onSubmit={handleUpdateProfile} className="space-y-4">
                                    <div className="flex flex-wrap items-center gap-x-6 gap-y-4 pb-4">
                                        <Avatar className="h-24 w-24 border-2 border-main">
                                            <AvatarImage src={user.image || ""} alt={user.name}/>
                                            <AvatarFallback className="text-2xl bg-primary text-primary-foreground">
                                                {user.name?.slice(0, 2).toUpperCase()}
                                            </AvatarFallback>
                                        </Avatar>
                                        <div className="space-y-4 flex-1 max-w-sm">
                                            <div className="space-y-2">
                                                <Label htmlFor="imageFile">Photo de profil</Label>
                                                <Button type="button" variant="outline" className="gap-2" disabled={loading}
                                                        onClick={() => document.getElementById("imageFile")?.click()}>
                                                    <Upload className="h-4 w-4" aria-hidden/>
                                                    Choisir une photo
                                                </Button>
                                                <input
                                                    id="imageFile"
                                                    name="imageFile"
                                                    type="file"
                                                    accept="image/png,image/jpeg,image/jpg"
                                                    className="sr-only"
                                                    tabIndex={-1}
                                                    onChange={handleImageUpload}
                                                />
                                                <p className="text-xs text-muted-foreground">
                                                    {discordFields.image ? "Suit votre photo Discord. Modifier votre photo arrête sa synchronisation avec Discord." : "JPEG ou PNG."}
                                                </p>
                                            </div>
                                        </div>
                                    </div>

                                    <div className="grid gap-4 md:grid-cols-2">
                                        <div className="space-y-2">
                                            <Label htmlFor="name">Nom complet</Label>
                                            <Input
                                                id="name"
                                                name="name"
                                                defaultValue={user.name || ""}
                                                required
                                            />
                                        </div>
                                        <div className="space-y-2">
                                            <Label htmlFor="pseudo" className="flex items-center gap-1.5">
                                                Pseudo
                                            </Label>
                                            <Input
                                                key={discordFields.name ? "synced" : "own"}
                                                id="pseudo"
                                                name="pseudo"
                                                defaultValue={(user as {displayUsername?: string | null}).displayUsername || ""}
                                                placeholder={user.name || "Votre pseudo"}
                                                maxLength={PSEUDO_MAX}
                                                autoComplete="nickname"
                                                aria-describedby="pseudo-help"
                                            />
                                            <p id="pseudo-help" className="text-xs text-muted-foreground">
                                                {discordFields.name
                                                    ? "Suit votre pseudo Discord. Modifier votre pseudo arrête sa synchronisation avec Discord."
                                                    : "Le nom affiché dans Solar. Laissé vide, c'est votre nom complet, et votre prénom seul sur Discord (Chat bénévoles)."}
                                            </p>
                                        </div>
                                    </div>
                                    <Button type="submit" disabled={loading}>
                                        {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin"/>}
                                        Enregistrer le profil
                                    </Button>
                                </form>
                            </CardContent>
                        </Card>
                        <DiscordProfileSync linked={accounts.some(a => a.providerId === "discord")} onStateChange={onSyncState} refreshKey={syncRefresh}/>
                        {confirmDialog}
                        <Card>
                            <CardHeader>
                                <CardTitle>Visite guidée</CardTitle>
                                <CardDescription>
                                    La visite de vos débuts : l'essentiel de Solar en quelques minutes, avec une écoute
                                    de démonstration pour vous entraîner (rien n'est envoyé).
                                </CardDescription>
                            </CardHeader>
                            <CardContent>
                                <Button type="button" variant="outline" onClick={tour.start} disabled={tour.active}>
                                    Refaire la visite guidée
                                </Button>
                            </CardContent>
                        </Card>
                    </TabsContent>

                    <TabsContent value="account" className="min-w-0 space-y-6">
                        <Card>
                            <CardHeader>
                                <CardTitle>Adresse e-mail</CardTitle>
                                <CardDescription>Changez votre adresse e-mail de connexion.</CardDescription>
                            </CardHeader>
                            <CardContent>
                                <form onSubmit={handleUpdateEmail} className="space-y-4 max-w-md">
                                    <div className="space-y-2">
                                        <Label htmlFor="email">Email actuel : {user.email}</Label>
                                        <div className="flex gap-2">
                                            <Input
                                                id="email"
                                                name="email"
                                                type="email"
                                                placeholder="Nouvel e-mail"
                                                required
                                            />
                                            <Button type="submit" variant="outline" disabled={loading}>
                                                Modifier
                                            </Button>
                                        </div>
                                    </div>
                                </form>
                            </CardContent>
                        </Card>

                        <Card id="mot-de-passe">
                            <CardHeader>
                                <CardTitle>Mot de passe</CardTitle>
                                <CardDescription>
                                    {needsFirstPassword
                                        ? "Votre compte se connecte avec Discord, sans mot de passe : c'est ce que nous recommandons. Un mot de passe reste possible, en secours si Discord n'est pas disponible."
                                        : "Sécurisez votre compte avec un mot de passe robuste."}
                                </CardDescription>
                            </CardHeader>
                            <CardContent>
                                {needsFirstPassword ? (
                                <form onSubmit={handleSetFirstPassword} className="space-y-4 max-w-md">
                                    <div className="space-y-2">
                                        <Label htmlFor="firstPassword">Mot de passe</Label>
                                        <Input id="firstPassword" name="firstPassword" type="password" autoComplete="new-password"
                                               minLength={8} maxLength={128} required/>
                                    </div>
                                    <div className="space-y-2">
                                        <Label htmlFor="firstPasswordConfirm">Confirmer le mot de passe</Label>
                                        <Input id="firstPasswordConfirm" name="firstPasswordConfirm" type="password" autoComplete="new-password"
                                               minLength={8} maxLength={128} required/>
                                    </div>
                                    {isTwoFactorEnabled && (
                                        // The password would then stand in for the code: a current
                                        // code is asked first (app/actions/account-security.ts)
                                        <div className="space-y-2">
                                            <Label htmlFor="firstPasswordCode">Code de votre application d&apos;authentification</Label>
                                            <Input id="firstPasswordCode" name="firstPasswordCode" inputMode="numeric"
                                                   autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required/>
                                        </div>
                                    )}
                                    <Button type="submit" disabled={loading}>
                                        {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin"/>}
                                        Définir mon mot de passe
                                    </Button>
                                </form>
                                ) : (
                                <form onSubmit={handleUpdatePassword} className="space-y-4 max-w-md">
                                    <div className="space-y-2">
                                        <Label htmlFor="currentPassword">Mot de passe actuel</Label>
                                        <Input id="currentPassword" name="currentPassword" type="password" required/>
                                    </div>
                                    <div className="space-y-2">
                                        <Label htmlFor="newPassword">Nouveau mot de passe</Label>
                                        <Input id="newPassword" name="newPassword" type="password" required/>
                                    </div>
                                    <div className="space-y-2">
                                        <Label htmlFor="confirmPassword">Confirmer le nouveau mot de passe</Label>
                                        <Input id="confirmPassword" name="confirmPassword" type="password" required/>
                                    </div>
                                    <Button type="submit" disabled={loading}>
                                        {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin"/>}
                                        Changer le mot de passe
                                    </Button>
                                    <UnknownPassword onSend={() => void sendPasswordLink()} disabled={loading}/>
                                </form>
                                )}
                            </CardContent>
                        </Card>

                        <Card>
                            <CardHeader>
                                <CardTitle>Comptes connectés</CardTitle>
                                <CardDescription>
                                    {accounts.some(a => a.providerId === "discord")
                                        ? "Gérez les services tiers connectés à votre compte."
                                        : "Recommandé : associez Discord pour vous connecter avec le compte de l'association, sans mot de passe à retenir."}
                                </CardDescription>
                            </CardHeader>
                            <CardContent className="space-y-4">
                                <div className="flex items-center justify-between p-4 border rounded-lg">
                                    <div className="flex items-center gap-3">
                                        <div
                                            className="h-10 w-10 flex items-center justify-center rounded-full bg-[#5865F2]/10 text-[#5865F2]">
                                            <svg className="h-6 w-6" aria-hidden="true" focusable="false"
                                                 data-prefix="fab"
                                                 data-icon="discord" role="img" xmlns="http://www.w3.org/2000/svg"
                                                 viewBox="0 0 127.14 96.36">
                                                <path fill="currentColor"
                                                      d="M107.7,8.07A105.15,105.15,0,0,0,81.47,0a72.06,72.06,0,0,0-3.36,6.83A97.68,97.68,0,0,0,49,6.83,72.37,72.37,0,0,0,45.64,0,105.89,105.89,0,0,0,19.39,8.09C2.71,32.65-1.82,56.6.48,80.21h0A105.73,105.73,0,0,0,32.71,96.36,77.7,77.7,0,0,0,39.6,85.25a68.42,68.42,0,0,1-10.85-5.18c.91-.66,1.8-1.34,2.66-2a75.57,75.57,0,0,0,64.32,0c.87.71,1.76,1.39,2.66,2a68.68,68.68,0,0,1-10.87,5.19,77,77,0,0,0,6.89,11.1,105.25,105.25,0,0,0,32.24-16.14h0C130.46,50.45,121.43,26.71,107.7,8.07ZM42.45,65.69C36.18,65.69,31,60,31,53s5.08-12.74,11.41-12.74S54,46,53.89,53,48.84,65.69,42.45,65.69Zm42.24,0C78.41,65.69,73.25,60,73.25,53s5.08-12.74,11.44-12.74S96.23,46,96.12,53,91.07,65.69,84.69,65.69Z"></path>
                                            </svg>
                                        </div>
                                        <div>
                                            <p className="font-medium">Discord</p>
                                            <p className="text-sm text-muted-foreground">
                                                {accounts.some(a => a.providerId === "discord") ? "Connecté" : "Non connecté"}
                                            </p>
                                        </div>
                                    </div>
                                    {accounts.some(a => a.providerId === "discord") ? (
                                        <Button variant="outline" size="sm" onClick={handleUnlinkDiscord}
                                                disabled={loading || !hasPassword}
                                                title={!hasPassword ? "Discord est votre seul moyen de connexion : définissez d'abord un mot de passe" : undefined}>
                                            Dissocier
                                        </Button>
                                    ) : (
                                        <Button variant="outline" size="sm" onClick={handleLinkDiscord}
                                                disabled={loading}>
                                            Associer
                                        </Button>
                                    )}
                                </div>
                            </CardContent>
                        </Card>

                    </TabsContent>

                    {/* Security Tab */}
                    <TabsContent value="security" className="min-w-0 space-y-6">
                        <Card>
                            <CardHeader>
                                <CardTitle>Double authentification (A2F)</CardTitle>
                                <CardDescription>Ajoutez une couche de sécurité supplémentaire via une application
                                    d'authentification.</CardDescription>
                            </CardHeader>
                            <CardContent className="space-y-4">
                                <div className="flex items-center justify-between p-4 border rounded-lg">
                                    <div className="flex items-center gap-3">
                                        <Smartphone className="h-5 w-5 text-muted-foreground"/>
                                        <div>
                                            <p className="font-medium">Application d'authentification</p>
                                            <p className="text-sm text-muted-foreground">
                                                {isTwoFactorEnabled ? "Activée" : "Non configurée"}
                                            </p>
                                        </div>
                                    </div>
                                    {isTwoFactorEnabled ? (
                                        <Button variant="destructive" size="sm" onClick={() => void handleDisableTwoFactor()}
                                                disabled={loading}>
                                            Désactiver
                                        </Button>
                                    ) : (
                                        <Button variant="outline" size="sm" disabled={!accountsLoaded}
                                                onClick={() => {
                                                    setTwoFactorStep("password");
                                                    setIsTwoFactorDialogOpen(true);
                                                    // Discord only: no password to confirm, straight to the QR code
                                                    if (!hasPassword) void handleEnableTwoFactor();
                                                }}>
                                            Activer
                                        </Button>
                                    )}
                                </div>
                            </CardContent>
                        </Card>

                        <Card>
                            <CardHeader>
                                <CardTitle>Clés de sécurité</CardTitle>
                                <CardDescription>Connectez-vous avec vos clés physiques, FaceID ou
                                    TouchID.</CardDescription>
                            </CardHeader>
                            <CardContent className="space-y-4">
                                {passkeys.length > 0 && (
                                    <div className="space-y-2 mb-4">
                                        {passkeys.map((pk) => (
                                            <div key={pk.id}
                                                 className="flex items-center justify-between p-3 border rounded-lg bg-muted/30">
                                                <div className="flex items-center gap-3">
                                                    <Fingerprint className="h-4 w-4 text-primary"/>
                                                    <span className="text-sm font-medium">{pk.name}</span>
                                                </div>
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    className="h-8 w-8 text-destructive"
                                                    aria-label={`Supprimer la clé d'accès ${pk.name ?? ""}`.trim()}
                                                    onClick={() => handleDeletePasskey(pk.id)}
                                                >
                                                    <Trash2 className="h-4 w-4"/>
                                                </Button>
                                            </div>
                                        ))}
                                    </div>
                                )}
                                <div className="flex gap-2">
                                    <Input
                                        placeholder="Nom de la clé"
                                        aria-label="Nom de la nouvelle clé d'accès"
                                        value={passkeyName}
                                        onChange={(e) => setPasskeyName(e.target.value)}
                                        className="max-w-xs"
                                    />
                                    <Button onClick={handleAddPasskey} disabled={loading} variant="outline"
                                            className="gap-2">
                                        <Key className="h-4 w-4"/>
                                        Ajouter une clé
                                    </Button>
                                </div>
                            </CardContent>
                        </Card>

                        <Card>
                            <CardHeader>
                                <CardTitle>Sessions actives</CardTitle>
                                <CardDescription>Gérez les appareils connectés à votre compte.</CardDescription>
                            </CardHeader>
                            <CardContent className="space-y-4">
                                {sessionsError === 'stale' ? (
                                    <div className="flex flex-col items-center gap-3 py-4 text-center">
                                        <p className="text-sm text-muted-foreground">
                                            Par sécurité, vos appareils ne s&apos;affichent que dans les 24 heures qui suivent
                                            une connexion. Reconnectez-vous pour les voir.
                                        </p>
                                        <Button variant="outline" size="sm" onClick={async () => {
                                            await authClient.signOut();
                                            router.push("/auth/sign-in");
                                        }}>
                                            Me reconnecter
                                        </Button>
                                    </div>
                                ) : sessionsError === 'failed' ? (
                                    <p className="text-sm text-muted-foreground text-center py-4">
                                        La liste des appareils n&apos;a pas pu être chargée.
                                    </p>
                                ) : sessions.length > 0 ? (
                                    <div className="space-y-3">
                                        {[...sessions]
                                            // This device first, then the most recently used
                                            .sort((a, b) => Number(b.id === session.session.id) - Number(a.id === session.session.id)
                                                || new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
                                            .map((s) => {
                                            const device = describeDevice(s.userAgent);
                                            return (
                                            <div key={s.id}
                                                 className="flex items-center justify-between p-4 border rounded-lg bg-muted/30">
                                                <div className="flex items-center gap-3">
                                                    {device.kind === "phone" ? (
                                                        <Smartphone className="h-5 w-5 text-muted-foreground" aria-hidden/>
                                                    ) : (
                                                        <Monitor className="h-5 w-5 text-muted-foreground" aria-hidden/>
                                                    )}
                                                    <div>
                                                        <p className="text-sm font-medium" title={s.userAgent || undefined}>
                                                            {device.label}
                                                            {s.id === session.session.id && (
                                                                <span
                                                                    className="ml-2 text-[10px] bg-primary/20 text-primary px-1.5 py-0.5 rounded uppercase font-bold">Cet appareil</span>
                                                            )}
                                                        </p>
                                                        <p className="text-xs text-muted-foreground">
                                                            Connecté le {new Date(s.createdAt).toLocaleDateString("fr-FR", {day: "numeric", month: "long"})}
                                                            {" "}• IP : {s.ipAddress || "inconnue"}
                                                        </p>
                                                    </div>
                                                </div>
                                                {s.id !== session.session.id && (
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        className="h-8 w-8 text-destructive"
                                                        aria-label={`Déconnecter ${device.label}`}
                                                        title="Déconnecter cet appareil"
                                                        onClick={() => handleRevokeSession(s.token)}
                                                        disabled={loading}
                                                    >
                                                        <LogOut className="h-4 w-4"/>
                                                    </Button>
                                                )}
                                            </div>
                                            );
                                        })}
                                    </div>
                                ) : (
                                    <p className="text-sm text-muted-foreground text-center py-4">Aucune autre session
                                        active.</p>
                                )}
                            </CardContent>
                        </Card>

                        <AiAppsSettings/>

                        <DeleteAccountSettings/>
                    </TabsContent>

                    {/* Notifications Tab */}
                    <TabsContent value="notifications" className="min-w-0 space-y-6">
                        <NotificationSettings/>
                    </TabsContent>
                    <TabsContent value="rest" className="min-w-0 space-y-6">
                        <WellbeingSettings/>
                    </TabsContent>

                    <TabsContent value="appearance" className="min-w-0 space-y-6">
                        <AppearanceSettings/>
                    </TabsContent>

                    <TabsContent value="accessibility" className="min-w-0 space-y-6">
                        <AccessibilitySettings/>
                    </TabsContent>

                    <TabsContent value="audio" className="min-w-0 space-y-6">
                        <AudioSettings/>
                        <VoiceModeSettings/>
                    </TabsContent>

                    <TabsContent value="sounds" className="min-w-0 space-y-6">
                        <SoundSettings/>
                    </TabsContent>

                    <TabsContent value="about" className="min-w-0 space-y-6">
                        <AboutSettings userId={user.id}/>
                    </TabsContent>

                    <TabsContent value="bug" className="min-w-0 space-y-6">
                        <BugReportSettings/>
                    </TabsContent>
                            </div>

                            {/* Discord's close button: a ring with "Échap" under it, following the scroll */}
                            <div className="sticky top-0 hidden shrink-0 flex-col items-center gap-1.5 md:flex">
                                <button type="button" onClick={close} aria-label="Fermer les paramètres" aria-keyshortcuts="Escape"
                                        className="flex size-9 items-center justify-center rounded-full border-2 border-foreground/35 text-foreground/70 transition-colors hover:border-foreground/70 hover:bg-foreground/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                                    <X className="size-[18px]" aria-hidden/>
                                </button>
                                <span aria-hidden className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Échap</span>
                            </div>
                        </div>
                    </main>
                </Tabs>

            {/* A2F Dialog */}
            <Dialog open={isTwoFactorDialogOpen} onOpenChange={(open) => {
                setIsTwoFactorDialogOpen(open);
                if (!open) resetTwoFactorStates();
            }}>
                <DialogContent className="max-w-[400px] overflow-hidden">
                    <DialogHeader>
                        <DialogTitle>Double authentification (A2F)</DialogTitle>
                        <DialogDescription>
                            {twoFactorStep === "password" && (hasPassword ? "Veuillez confirmer votre mot de passe pour continuer." : "Préparation de votre code QR…")}
                            {twoFactorStep === "qr" && "Scannez ce QR Code avec votre application d'authentification."}
                            {twoFactorStep === "verify" && "Entrez le code à 6 chiffres généré par votre application."}
                            {twoFactorStep === "recovery" && "Conservez ces codes de secours en lieu sûr. Ils vous permettront d'accéder à votre compte si vous perdez votre appareil."}
                        </DialogDescription>
                    </DialogHeader>

                    <div className="py-4">
                        {twoFactorStep === "password" && !hasPassword && (
                            <div className="flex justify-center py-6"><Loader2 className="h-6 w-6 animate-spin" aria-label="Préparation"/></div>
                        )}
                        {twoFactorStep === "password" && hasPassword && (
                            <form onSubmit={(e) => {
                                e.preventDefault();
                                handleEnableTwoFactor();
                            }} className="space-y-4">
                                <div className="space-y-2">
                                    <Label htmlFor="two-factor-password">Votre mot de passe actuel</Label>
                                    <Input
                                        id="two-factor-password"
                                        type="password"
                                        value={confirmPassword}
                                        onChange={(e) => setConfirmPassword(e.target.value)}
                                        placeholder="••••••••"
                                        required
                                        autoFocus
                                    />
                                    <UnknownPassword onSend={() => void sendPasswordLink()} disabled={loading}/>
                                </div>
                                <div className="flex gap-2 pt-2">
                                    <Button type="button" variant="ghost"
                                            onClick={() => setIsTwoFactorDialogOpen(false)}>
                                        Annuler
                                    </Button>
                                    <Button type="submit" className="flex-1" disabled={loading || !confirmPassword}>
                                        {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin"/>}
                                        Suivant
                                        <ArrowRight className="ml-2 h-4 w-4"/>
                                    </Button>
                                </div>
                            </form>
                        )}

                        {twoFactorStep === "qr" && (
                            <div className="space-y-6 flex flex-col items-center">
                                <div className="bg-white p-4 rounded-xl border-2 border-primary/20 shadow-inner">
                                    {/* Drawn in the browser: the secret is never sent to a QR code service (#251) */}
                                    <div role="img" aria-label="QR Code A2F"><QRCode value={qrCode} size={160}/></div>
                                </div>
                                <div className="text-center space-y-2 w-full">
                                    <p className="text-xs font-mono break-all text-muted-foreground select-all bg-muted p-2 rounded">
                                        {qrCode}
                                    </p>
                                    <p className="text-xs text-muted-foreground">
                                        Si vous ne pouvez pas scanner le code, copiez cette clé dans votre application.
                                    </p>
                                </div>
                                <Button className="w-full" onClick={() => setTwoFactorStep("verify")}>
                                    J'ai scanné le code
                                    <ArrowRight className="ml-2 h-4 w-4"/>
                                </Button>
                            </div>
                        )}

                        {twoFactorStep === "verify" && (
                            <div className="space-y-6 flex flex-col items-center">
                                <InputOTP
                                    id="otp"
                                    maxLength={6}
                                    value={twoFactorOTP}
                                    onChange={(value) => setTwoFactorOTP(value)}
                                    autoFocus
                                >
                                    <InputOTPGroup>
                                        <InputOTPSlot index={0}/>
                                        <InputOTPSlot index={1}/>
                                        <InputOTPSlot index={2}/>
                                    </InputOTPGroup>
                                    <InputOTPSeparator/>
                                    <InputOTPGroup>
                                        <InputOTPSlot index={3}/>
                                        <InputOTPSlot index={4}/>
                                        <InputOTPSlot index={5}/>
                                    </InputOTPGroup>
                                </InputOTP>
                                <div className="flex gap-2 w-full pt-2">
                                    <Button type="button" variant="ghost" onClick={() => setTwoFactorStep("qr")}>
                                        <ArrowLeft className="mr-2 h-4 w-4"/>
                                        Retour
                                    </Button>
                                    <Button className="flex-1" onClick={handleVerifyTwoFactor}
                                            disabled={loading || twoFactorOTP.length < 6}>
                                        {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin"/>}
                                        Vérifier et activer
                                    </Button>
                                </div>
                            </div>
                        )}

                        {twoFactorStep === "recovery" && (
                            <div className="space-y-4">
                                <div className="grid grid-cols-2 gap-2">
                                    {backupCodes.length > 0 ? (
                                        backupCodes.map((code, index) => (
                                            <div key={index}
                                                 className="bg-muted p-2 rounded text-center font-mono text-sm border border-border/50">
                                                {code}
                                            </div>
                                        ))
                                    ) : (
                                        <div
                                            className="col-span-2 py-8 text-center text-muted-foreground animate-pulse">
                                            Chargement des codes...
                                        </div>
                                    )}
                                </div>
                                <div className="space-y-2 pt-2">
                                    <div className="grid grid-cols-2 gap-2">
                                        <Button
                                            variant="outline"
                                            className="w-full gap-2"
                                            disabled={backupCodes.length === 0}
                                            onClick={() => {
                                                navigator.clipboard.writeText(backupCodes.join("\n"));
                                                toast.success("Codes copiés dans le presse-papier");
                                            }}
                                        >
                                            <Copy className="h-4 w-4"/>
                                            Copier
                                        </Button>
                                        <Button
                                            variant="outline"
                                            className="w-full gap-2"
                                            disabled={backupCodes.length === 0}
                                            onClick={() => {
                                                const element = document.createElement("a");
                                                const file = new Blob([backupCodes.join("\n")], {type: 'text/plain'});
                                                element.href = URL.createObjectURL(file);
                                                element.download = "solar-recovery-codes.txt";
                                                document.body.appendChild(element);
                                                element.click();
                                                document.body.removeChild(element);
                                                toast.success("Codes téléchargés");
                                            }}
                                        >
                                            <Download className="h-4 w-4"/>
                                            Télécharger
                                        </Button>
                                    </div>
                                    <Button className="w-full" onClick={() => {
                                        setIsTwoFactorDialogOpen(false);
                                        resetTwoFactorStates();
                                    }}>
                                        Terminer
                                    </Button>
                                </div>
                            </div>
                        )}
                    </div>
                </DialogContent>
            </Dialog>

            {/* Password Confirmation Dialog */}
            <Dialog open={isConfirmPasswordOpen} onOpenChange={setIsConfirmPasswordOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{hasPassword ? "Confirmez votre mot de passe" : "Confirmez avec votre code"}</DialogTitle>
                        <DialogDescription>
                            {hasPassword
                                ? "Pour des raisons de sécurité, veuillez confirmer votre mot de passe avant de procéder à cette action sensible."
                                : "Votre compte se connecte avec Discord : saisissez le code à 6 chiffres de votre application d'authentification."}
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={handleConfirmPassword} className="space-y-4 py-4">
                        <div className="space-y-2">
                            <Label htmlFor="confirm-password">{hasPassword ? "Mot de passe" : "Code de vérification"}</Label>
                            <Input
                                id="confirm-password"
                                type={hasPassword ? "password" : "text"}
                                inputMode={hasPassword ? undefined : "numeric"}
                                autoComplete={hasPassword ? "current-password" : "one-time-code"}
                                maxLength={hasPassword ? undefined : 6}
                                value={confirmPassword}
                                onChange={(e) => setConfirmPassword(hasPassword ? e.target.value : e.target.value.replace(/\D/g, ""))}
                                placeholder={hasPassword ? "••••••••" : "123456"}
                                required
                                autoFocus
                            />
                            {hasPassword && <UnknownPassword onSend={() => void sendPasswordLink()} disabled={loading}/>}
                        </div>
                        <DialogFooter>
                            <Button type="button" variant="ghost" onClick={() => setIsConfirmPasswordOpen(false)}>
                                Annuler
                            </Button>
                            <Button
                                type="submit"
                                disabled={!confirmPassword || loading}
                                variant={isDestructiveAction ? "destructive" : "default"}
                            >
                                {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin"/>}
                                Confirmer
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </div>
    );
}

/** « Je ne connais pas mon mot de passe » : a link to choose a new one, by e-mail */
function UnknownPassword({onSend, disabled}: { onSend: () => void; disabled?: boolean }) {
    return (
        <button type="button" onClick={onSend} disabled={disabled}
                className="block text-left text-xs text-primary hover:underline disabled:opacity-50">
            Vous ne connaissez pas votre mot de passe ? Recevoir un lien pour en choisir un nouveau
        </button>
    );
}
