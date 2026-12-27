import type {ReactNode} from "react";
import Link from "next/link";
import {ErrorView} from "@/components/errors/error-view";
import {Button} from "@/components/ui/button";

/** « Introuvable », inside Solar: the sidebar stays around it. */
export function AppNotFound({title, children, back}: {
    title: string;
    children: ReactNode;
    /** The list it would have come from, when there is one */
    back?: {href: string; label: string};
}) {
    return (
        <div className="flex flex-1 items-center overflow-y-auto">
            <ErrorView
                state="missing"
                title={title}
                className="max-w-4xl"
                actions={<>
                    {back && <Button asChild><Link href={back.href}>{back.label}</Link></Button>}
                    <Button asChild variant={back ? "outline" : "default"}><Link href="/app">Retour à l&apos;accueil</Link></Button>
                </>}
            >
                {children}
            </ErrorView>
        </div>
    );
}
