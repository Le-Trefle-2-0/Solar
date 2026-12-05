import type {ReactNode} from "react";
import {headers} from "next/headers";
import {auth} from "@/lib/auth";
import {PublicHeader} from "@/components/landing/header";
import {PublicFooter} from "@/components/landing/footer";

/** The public site's frame around the shop's pages. */
export async function ShopShell({children}: {children: ReactNode}) {
    const session = await auth.api.getSession({headers: await headers()});
    return (
        <div className="flex min-h-screen flex-col">
            <PublicHeader session={session}/>
            <main id="main" className="flex-1 bg-muted/30">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 md:px-8 md:py-16">{children}</div>
            </main>
            <PublicFooter/>
        </div>
    );
}
