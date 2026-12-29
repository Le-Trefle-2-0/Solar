import {AuthView} from "./view"
import {redirect} from "next/navigation";
import {constructMetadata} from "@/lib/metadata";
import prisma from "@/lib/prisma";
import {Alert, AlertDescription, AlertTitle} from "@/components/ui/alert";
import {InfoIcon} from "lucide-react";
import {DemoNotice} from "@/components/demo-notice";

// The screens AuthView draws
const AUTH_PATHS = ["sign-in", "sign-up", "forgot-password", "reset-password"];

export function generateStaticParams() {
    return AUTH_PATHS.map((pathname) => ({pathname}))
}

export async function generateMetadata({params}: { params: Promise<{ pathname: string }> }) {
    const {pathname} = await params

    let title = "Connexion";
    if (pathname === "sign-up") title = "Inscription";
    if (pathname === "forgot-password") title = "Mot de passe oublié";
    if (pathname === "reset-password") title = "Réinitialisation du mot de passe";

    return constructMetadata({
        title,
        share: "connexion",
        noIndex: true,
        brand: "solar",
    });
}

export const dynamic = "force-dynamic";

export default async function AuthPage({params}: { params: Promise<{ pathname: string }> }) {
    const {pathname} = await params

    const isFirstAccount = await prisma.user.count() === 0;
    // The owner's account is made on the server (`npm run setup:admin`). The web form only when
    // AUTH_FIRST_SIGN_UP=true, and only for that first account (lib/auth.ts)
    const webSetup = isFirstAccount && process.env.AUTH_FIRST_SIGN_UP === "true";

    if (webSetup && pathname === "sign-in") {
        redirect("/auth/sign-up");
    }
    // Accounts are created by invitation (Bénévoles tab)
    if (!webSetup && pathname === "sign-up") {
        redirect("/auth/sign-in");
    }

    return (
        <div className="flex flex-col gap-4 w-full items-center">
            <DemoNotice className="fixed inset-x-0 top-0 justify-center"/>
            {isFirstAccount && (
                <Alert className="max-w-[400px] border-primary/50 bg-primary/5">
                    <InfoIcon className="h-4 w-4 text-primary"/>
                    <AlertTitle>Installation du système</AlertTitle>
                    <AlertDescription>
                        {webSetup
                            ? "Créez maintenant votre premier compte administrateur pour configurer votre instance Solar."
                            : "Aucun compte n'existe encore : le premier, celui du propriétaire, se crée sur le serveur avec « npm run setup:admin »."}
                    </AlertDescription>
                </Alert>
            )}
            <AuthView pathname={pathname}/>
        </div>
    )
}
