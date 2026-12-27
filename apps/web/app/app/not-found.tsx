import Link from "next/link";
import {AppNotFound} from "@/components/errors/app-not-found";
import {getAccess} from "@/lib/userPermissions";

/**
 * An address of Solar that leads nowhere, or a page the member may not open: the same words for both, so that
 * nobody learns what exists.
 */
export default async function NotFound() {
    const access = await getAccess();
    if (access?.needsTwoFactor) {
        return (
            <AppNotFound title="Cette page demande la double authentification">
                <p>
                    Certains de vos droits attendent que vous l&apos;ayez activée. Cela prend une minute, dans{" "}
                    <Link href="/app/settings?section=security" className="font-medium text-primary underline underline-offset-4">Paramètres, Sécurité</Link>.
                </p>
            </AppNotFound>
        );
    }
    return (
        <AppNotFound title="Cette page est introuvable">
            <p>Elle n&apos;existe pas ou plus, ou votre rôle n&apos;y donne pas accès.</p>
            <p>Si vous pensez devoir y accéder, demandez à un·e responsable de l&apos;association.</p>
        </AppNotFound>
    );
}
