"use client"

import {useEffect, useState} from "react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle} from "@/components/ui/card";
import {authClient, signIn} from "@/lib/auth-client";
import {toast} from "sonner";
import {useRouter} from "next/navigation";
import {Fingerprint, Key, Loader2, ShieldCheck} from "lucide-react";
import Link from "next/link";
import Image from "next/image";
import {InputOTP, InputOTPGroup, InputOTPSlot} from "@/components/ui/input-otp";
import {DiscordWelcome} from "@/components/auth/discord-welcome";
import {Checkbox} from "@/components/ui/checkbox";
import {Alert, AlertDescription} from "@/components/ui/alert";
import {authErrorMessage, discordErrorMessage, isExpiredChallenge} from "@/lib/authErrors";
import {safeDestination, TWO_FACTOR_PARAM} from "@/lib/authRedirect";
import {errorText} from "@/lib/error-text";

export function AuthView({pathname}: { pathname: string }) {
    const isSignUp = pathname === "sign-up";
    const router = useRouter();
    const [loading, setLoading] = useState(false);
    const [twoFactor, setTwoFactor] = useState(false);
    const [isBackupCode, setIsBackupCode] = useState(false);
    const [otp, setOtp] = useState("");
    const [newPassword, setNewPassword] = useState("");
    const [token, setToken] = useState("");
    /** A reset or invitation link that expired or was already used: Better Auth sends no token */
    const [deadLink, setDeadLink] = useState(false);
    /** « Se souvenir de cet appareil » : no code asked here for 30 days */
    const [trustDevice, setTrustDevice] = useState(false);
    /** Where to go once signed in: the page the sign-in was for, on this site */
    const [destination, setDestination] = useState("/app");
    const [discordError, setDiscordError] = useState<string | null>(null);
    const [form, setForm] = useState({
        name: "",
        email: "",
        password: "",
        confirmPassword: ""
    });

    useEffect(() => {
        // Discord sends the browser back to the configured address (NEXT_PUBLIC_APP_URL), and the
        // sign-in's state cookie only exists on the address it began on: opened elsewhere (a LAN IP,
        // 127.0.0.1, an older invitation link), the page first moves there, link and token kept
        const configured = process.env.NEXT_PUBLIC_APP_URL;
        if (configured) {
            try {
                const target = new URL(configured);
                if (target.origin !== window.location.origin) {
                    window.location.replace(target.origin + window.location.pathname + window.location.search + window.location.hash);
                    return;
                }
            } catch {
                // An unreadable address: stay here
            }
        }

        const params = new URLSearchParams(window.location.search);
        // Capture token from URL if on reset-password
        if (pathname === "reset-password") {
            const t = params.get("token");
            if (t) setToken(t);
            else setDeadLink(true);
        }
        const next = safeDestination(params.get("callbackURL"));
        setDestination(next);
        // Back from Discord: the account has two-factor authentication, its code comes next
        // (lib/security/oauthTwoFactor.ts); or Discord's sign-in did not go through
        const fromDiscord = params.get(TWO_FACTOR_PARAM) === "1";
        if (pathname === "sign-in" && fromDiscord) setTwoFactor(true);
        const failure = pathname === "sign-in" ? discordErrorMessage(params.get("error")) : null;
        if (failure) setDiscordError(failure);
        if (fromDiscord || params.has("error")) {
            // Not again on a reload or after « Retour »
            window.history.replaceState(null, "", window.location.pathname + (next !== "/app" ? `?callbackURL=${encodeURIComponent(next)}` : ""));
        }

        // Already signed in (a session is only opened once the code, if any, is checked): straight
        // to the app. Only from the sign-in page: an invitation or a reset link opened while signed
        // in to another account must stay usable.
        if (pathname !== "sign-in") return;
        let alive = true;
        authClient.getSession().then(({data}) => {
            if (alive && data?.session) router.replace(next);
        }).catch(() => undefined);
        return () => {
            alive = false;
        };
    }, [router, pathname]);

    // Back from Discord with the browser's « Précédent »: the page comes back as it was left,
    // buttons still waiting
    useEffect(() => {
        const restored = (e: PageTransitionEvent) => {
            if (e.persisted) setLoading(false);
        };
        window.addEventListener("pageshow", restored);
        return () => window.removeEventListener("pageshow", restored);
    }, []);

    const handleSignUp = async (e: React.FormEvent) => {
        e.preventDefault();
        if (form.password !== form.confirmPassword) {
            toast.error("Les mots de passe ne correspondent pas");
            return;
        }

        setLoading(true);
        const {error} = await authClient.signUp.email({
            email: form.email,
            password: form.password,
            name: form.name,
            callbackURL: "/app"
        }, {
            onRequest: () => setLoading(true),
            onResponse: () => setLoading(false),
            onError: (ctx) => {
                toast.error(errorText(ctx.error, "Une erreur est survenue"));
            },
            onSuccess: () => {
                toast.success("Compte créé avec succès !");
                router.push("/app");
            }
        });
        setLoading(false);
    };

    const handleSignIn = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setDiscordError(null);
        try {
            const {error, data} = await signIn.email({
                email: form.email.trim(),
                password: form.password,
                callbackURL: destination,
            });
            if (error) {
                toast.error(authErrorMessage(error, "Adresse e-mail ou mot de passe incorrect."));
                return;
            }
            // Two-factor authentication: no session yet, the code comes next
            if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) {
                setOtp("");
                setIsBackupCode(false);
                setTwoFactor(true);
                return;
            }
            router.push(destination);
        } catch {
            toast.error("Connexion impossible. Vérifiez votre connexion internet et réessayez.");
        } finally {
            setLoading(false);
        }
    };

    /** Back to the first step (« Retour », or a challenge that expired) */
    const leaveTwoFactor = () => {
        setTwoFactor(false);
        setIsBackupCode(false);
        setOtp("");
    };

    const handleTwoFactorVerify = async (e?: React.FormEvent | string) => {
        if (typeof e !== "string" && e?.preventDefault) e.preventDefault();
        const codeToVerify = typeof e === "string" ? e : otp;

        if (!codeToVerify || (isBackupCode ? codeToVerify.length < 8 : codeToVerify.length < 6)) {
            return;
        }

        if (loading) return;
        setLoading(true);
        try {
            const code = codeToVerify.trim();
            const {error} = isBackupCode
                ? await authClient.twoFactor.verifyBackupCode({code, trustDevice})
                : await authClient.twoFactor.verifyTotp({code, trustDevice});
            if (error) {
                toast.error(authErrorMessage(error, isBackupCode ? "Code de secours incorrect." : "Code incorrect."));
                setOtp("");
                // Ten minutes are up, or too many wrong codes: the sign-in starts again
                if (isExpiredChallenge(error)) leaveTwoFactor();
                return;
            }
            router.push(destination);
        } catch (err) {
            console.error("[A2F] Error during verification:", err);
            toast.error("La vérification n'a pas pu être faite. Vérifiez votre connexion internet et réessayez.");
        } finally {
            setLoading(false);
        }
    };

    const handlePasskeySignIn = async () => {
        setLoading(true);
        setDiscordError(null);
        try {
            const {error} = await authClient.signIn.passkey();
            if (!error) return router.push(destination);
            const code = "code" in error ? error.code : undefined;
            // Closing the system's window (or letting it time out) is not an error worth a message
            if (["AUTH_CANCELLED", "ERROR_CEREMONY_ABORTED", "ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY"].includes(code ?? "")) return;
            // WebAuthn refused by this browser or this application window
            if (code?.startsWith("ERROR_")) {
                return void toast.error("Les clés de sécurité ne sont pas disponibles ici. Connectez-vous avec votre mot de passe ou Discord.");
            }
            toast.error(authErrorMessage(error, "Cette clé de sécurité n'a pas été reconnue. Elle doit d'abord être ajoutée dans Paramètres › Sécurité."));
        } catch {
            toast.error("La clé de sécurité n'est pas disponible sur cet appareil.");
        } finally {
            setLoading(false);
        }
    };

    const handleDiscordSignIn = async () => {
        setLoading(true);
        setDiscordError(null);
        const {error} = await signIn.social({
            provider: "discord",
            callbackURL: destination,
            // A failure comes back here (?error=…), in French, instead of Better Auth's own page
            errorCallbackURL: "/auth/sign-in",
        });
        if (error) {
            setLoading(false);
            toast.error(authErrorMessage(error, "La connexion avec Discord n'a pas pu commencer. Réessayez."));
        }
    };

    const handleForgotPassword = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        try {
            // Better Auth's route (there is no /forgot-password); it answers the same whether or
            // not the address has an account
            const res = await fetch("/api/auth/request-password-reset", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({
                    email: form.email,
                    redirectTo: `${window.location.origin}/auth/reset-password`,
                })
            });
            if (!res.ok) {
                const data = await res.json().catch(() => ({}));
                throw new Error(errorText(data, "Une erreur est survenue"));
            }
            toast.success("E-mail de réinitialisation envoyé !");
        } catch (err: any) {
            toast.error(errorText(err, "Une erreur est survenue"));
        } finally {
            setLoading(false);
        }
    };

    const handleResetPassword = async (e: React.FormEvent) => {
        e.preventDefault();
        if (form.password !== form.confirmPassword) {
            toast.error("Les mots de passe ne correspondent pas");
            return;
        }

        if (!token) {
            toast.error("Jeton de réinitialisation manquant ou invalide");
            return;
        }

        setLoading(true);
        try {
            const res = await fetch("/api/auth/reset-password", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({
                    newPassword: form.password,
                    token,
                })
            });
            if (!res.ok) {
                const data = await res.json().catch(() => ({}));
                throw new Error(errorText(data, "Échec de la réinitialisation"));
            }
            toast.success("Mot de passe mis à jour avec succès !");
            router.push("/auth/sign-in");
        } catch (err: any) {
            toast.error(errorText(err, "Échec de la réinitialisation"));
        } finally {
            setLoading(false);
        }
    };

    const cardTitle = twoFactor ? (isBackupCode ? "Code de secours" : "Vérification A2F") : (isSignUp ? "Créer un compte" : (pathname === "forgot-password" ? "Mot de passe oublié" : (pathname === "reset-password" ? "Réinitialiser le mot de passe" : "Se connecter")));
    const cardDescription = twoFactor
        ? (isBackupCode ? "Entrez l'un de vos codes de secours à 10 caractères" : "Entrez le code de votre application d'authentification")
        : (isSignUp
            ? "Entrez vos informations pour créer votre compte Solar"
            : (pathname === "forgot-password"
                ? "Entrez votre e-mail pour recevoir un lien de réinitialisation"
                : (pathname === "reset-password"
                    ? (deadLink ? "Ce lien n'est plus valable" : "Entrez votre nouveau mot de passe ci-dessous")
                    : "Entrez votre e-mail pour vous connecter à votre compte")));

    return (
        <main className="flex grow flex-col items-center justify-center p-4 w-full">
            <div className="w-full max-w-[400px]">
                <Image src="/solar/solar-logo-signature-couleur.svg" alt="Solar, un outil du Trèfle 2.0"
                       width={915} height={462} priority className="mx-auto mb-6 h-auto w-48"/>
                <Card>
                    <CardHeader>
                        <CardTitle>{cardTitle}</CardTitle>
                        <CardDescription>{cardDescription}</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        {twoFactor ? (
                            <form onSubmit={handleTwoFactorVerify} className="space-y-4">
                                <div className="space-y-2 flex flex-col items-center">
                                    <Label htmlFor="otp" className="self-start">
                                        {isBackupCode ? "Code de secours" : "Code de vérification"}
                                    </Label>
                                    {isBackupCode ? (
                                        <Input
                                            id="otp"
                                            placeholder="Code de secours"
                                            required
                                            value={otp}
                                            onChange={(e) => setOtp(e.target.value)}
                                            autoFocus
                                            className="text-center font-mono tracking-widest"
                                        />
                                    ) : (
                                        <InputOTP
                                            maxLength={6}
                                            value={otp}
                                            onChange={(value) => {
                                                setOtp(value);
                                                if (value.length === 6) {
                                                    // Auto-submit when 6 digits are entered
                                                    handleTwoFactorVerify(value);
                                                }
                                            }}
                                            autoFocus
                                        >
                                            <InputOTPGroup>
                                                <InputOTPSlot index={0}/>
                                                <InputOTPSlot index={1}/>
                                                <InputOTPSlot index={2}/>
                                                <InputOTPSlot index={3}/>
                                                <InputOTPSlot index={4}/>
                                                <InputOTPSlot index={5}/>
                                            </InputOTPGroup>
                                        </InputOTP>
                                    )}
                                </div>
                                <div className="flex items-center gap-2">
                                    <Checkbox id="trust-device" checked={trustDevice}
                                              onCheckedChange={v => setTrustDevice(v === true)}/>
                                    <Label htmlFor="trust-device" className="text-sm font-normal">
                                        Se souvenir de cet appareil pendant 30 jours
                                    </Label>
                                </div>
                                <Button type="submit" className="w-full"
                                        disabled={loading || (isBackupCode ? otp.length < 8 : otp.length < 6)}>
                                    {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin"/>}
                                    Vérifier
                                </Button>
                                <div className="flex flex-col gap-2 pt-2">
                                    <Button
                                        type="button"
                                        variant="outline"
                                        className="w-full"
                                        onClick={() => {
                                            setIsBackupCode(!isBackupCode);
                                            setOtp("");
                                        }}
                                    >
                                        {isBackupCode ? (
                                            <><ShieldCheck className="mr-2 h-4 w-4"/> Utiliser l'app authenticator</>
                                        ) : (
                                            <><Key className="mr-2 h-4 w-4"/> Utiliser un code de secours</>
                                        )}
                                    </Button>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        className="w-full"
                                        onClick={leaveTwoFactor}
                                    >
                                        Retour
                                    </Button>
                                </div>
                            </form>
                        ) : (
                            <>
                                {discordError && (
                                    <Alert variant="destructive" role="alert">
                                        <AlertDescription>{discordError}</AlertDescription>
                                    </Alert>
                                )}
                                {/* A first invitation: Discord offered instead of a password */}
                                {pathname === "reset-password" && token && <DiscordWelcome token={token}/>}
                                {deadLink ? (
                                    <div className="space-y-4">
                                        <Alert role="alert">
                                            <AlertDescription>
                                                Ce lien a expiré ou a déjà servi. Demandez-en un nouveau avec l&apos;adresse
                                                e-mail de votre compte : il arrive en quelques minutes et reste valable une heure.
                                            </AlertDescription>
                                        </Alert>
                                        <Button asChild className="w-full">
                                            <Link href="/auth/forgot-password">Recevoir un nouveau lien</Link>
                                        </Button>
                                    </div>
                                ) : <form
                                    onSubmit={isSignUp ? handleSignUp : (pathname === "forgot-password" ? handleForgotPassword : (pathname === "reset-password" ? handleResetPassword : handleSignIn))}
                                    className="space-y-4">
                                    {isSignUp && (
                                        <div className="space-y-2">
                                            <Label htmlFor="name">Nom complet</Label>
                                            <Input
                                                id="name"
                                                placeholder="Jean Dupont"
                                                required
                                                value={form.name}
                                                onChange={(e) => setForm({...form, name: e.target.value})}
                                            />
                                        </div>
                                    )}
                                    {pathname !== "reset-password" && (
                                        <div className="space-y-2">
                                            <Label htmlFor="email">Email</Label>
                                            <Input
                                                id="email"
                                                type="email"
                                                placeholder="jean@exemple.fr"
                                                required
                                                value={form.email}
                                                onChange={(e) => setForm({...form, email: e.target.value})}
                                            />
                                        </div>
                                    )}
                                    {pathname !== "forgot-password" && (
                                        <div className="space-y-2">
                                            <div className="flex items-center justify-between">
                                                <Label htmlFor="password">
                                                    {pathname === "reset-password" ? "Nouveau mot de passe" : "Mot de passe"}
                                                </Label>
                                                {!isSignUp && pathname === "sign-in" && (
                                                    <Link
                                                        href="/auth/forgot-password"
                                                        className="text-xs text-primary hover:underline"
                                                    >
                                                        Mot de passe oublié ?
                                                    </Link>
                                                )}
                                            </div>
                                            <Input
                                                id="password"
                                                type="password"
                                                placeholder="••••••••"
                                                required
                                                value={form.password}
                                                onChange={(e) => setForm({...form, password: e.target.value})}
                                            />
                                        </div>
                                    )}
                                    {(isSignUp || pathname === "reset-password") && (
                                        <div className="space-y-2">
                                            <Label htmlFor="confirmPassword">
                                                {pathname === "reset-password" ? "Confirmer le nouveau mot de passe" : "Confirmer le mot de passe"}
                                            </Label>
                                            <Input
                                                id="confirmPassword"
                                                type="password"
                                                placeholder="••••••••"
                                                required
                                                value={form.confirmPassword}
                                                onChange={(e) => setForm({...form, confirmPassword: e.target.value})}
                                            />
                                        </div>
                                    )}
                                    <Button type="submit" className="w-full" disabled={loading}>
                                        {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin"/>}
                                        {isSignUp ? "S'inscrire" : (pathname === "forgot-password" ? "Envoyer le lien" : (pathname === "reset-password" ? "Réinitialiser" : "Se connecter"))}
                                    </Button>
                                </form>}

                                {pathname === "sign-in" && (
                                    <div className="space-y-2">
                                        <Button
                                            type="button"
                                            variant="outline"
                                            className="w-full gap-2"
                                            onClick={handlePasskeySignIn}
                                            disabled={loading}
                                        >
                                            <Fingerprint className="h-4 w-4"/>
                                            Clé de sécurité
                                        </Button>
                                    </div>
                                )}

                                {pathname === "sign-in" && (
                                    <>
                                        <div className="relative">
                                            <div className="absolute inset-0 flex items-center">
                                                <span className="w-full border-t"/>
                                            </div>
                                            <div className="relative flex justify-center text-xs uppercase">
                                                <span className="bg-background px-2 text-muted-foreground">
                                                    Ou continuer avec
                                                </span>
                                            </div>
                                        </div>

                                        <Button
                                            variant="outline"
                                            type="button"
                                            className="w-full"
                                            onClick={handleDiscordSignIn}
                                            disabled={loading}
                                        >
                                            <svg className="mr-2 h-4 w-4" aria-hidden="true" focusable="false"
                                                 data-prefix="fab"
                                                 data-icon="discord" role="img" xmlns="http://www.w3.org/2000/svg"
                                                 viewBox="0 0 127.14 96.36">
                                                <path fill="currentColor"
                                                      d="M107.7,8.07A105.15,105.15,0,0,0,81.47,0a72.06,72.06,0,0,0-3.36,6.83A97.68,97.68,0,0,0,49,6.83,72.37,72.37,0,0,0,45.64,0,105.89,105.89,0,0,0,19.39,8.09C2.71,32.65-1.82,56.6.48,80.21h0A105.73,105.73,0,0,0,32.71,96.36,77.7,77.7,0,0,0,39.6,85.25a68.42,68.42,0,0,1-10.85-5.18c.91-.66,1.8-1.34,2.66-2a75.57,75.57,0,0,0,64.32,0c.87.71,1.76,1.39,2.66,2a68.68,68.68,0,0,1-10.87,5.19,77,77,0,0,0,6.89,11.1,105.25,105.25,0,0,0,32.24-16.14h0C130.46,50.45,121.43,26.71,107.7,8.07ZM42.45,65.69C36.18,65.69,31,60,31,53s5.08-12.74,11.41-12.74S54,46,53.89,53,48.84,65.69,42.45,65.69Zm42.24,0C78.41,65.69,73.25,60,73.25,53s5.08-12.74,11.44-12.74S96.23,46,96.12,53,91.07,65.69,84.69,65.69Z"></path>
                                            </svg>
                                            Discord
                                        </Button>
                                    </>
                                )}
                            </>
                        )}
                    </CardContent>
                    {!twoFactor && (
                        <CardFooter className="flex justify-center">
                            <div className="text-center text-sm text-muted-foreground">
                                {isSignUp ? (
                                    <>
                                        Déjà un compte ?{" "}
                                        <Link href="/auth/sign-in" className="text-primary hover:underline font-medium">
                                            Se connecter
                                        </Link>
                                    </>
                                ) : (pathname === "forgot-password" || pathname === "reset-password") ? (
                                    <Link href="/auth/sign-in" className="text-primary hover:underline font-medium">
                                        Retour à la connexion
                                    </Link>
                                ) : null}
                            </div>
                        </CardFooter>
                    )}
                </Card>
            </div>
        </main>
    );
}