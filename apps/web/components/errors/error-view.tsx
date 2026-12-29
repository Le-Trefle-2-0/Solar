import type {ReactNode} from "react";
import {Folio} from "@/components/folio";
import type {FolioPose} from "@/lib/folio";
import {cn} from "@/lib/utils";

/** What every error page shows: Folio, what happened, and where to go from there. */
export function ErrorView({pose, title, children, actions, footer, className}: {
    pose: FolioPose;
    title: string;
    children: ReactNode;
    actions?: ReactNode;
    footer?: ReactNode;
    className?: string;
}) {
    return (
        <div className={cn("mx-auto grid w-full max-w-5xl items-center gap-8 px-6 py-12 md:grid-cols-[1.1fr_1fr] md:gap-16", className)}>
            <div className="order-2 md:order-1">
                <h1 className="text-balance text-4xl leading-[1.05] md:text-5xl">{title}</h1>
                <div className="mt-4 max-w-prose space-y-3 text-pretty leading-relaxed text-muted-foreground">{children}</div>
                {actions && <div className="mt-8 flex flex-wrap gap-3">{actions}</div>}
                {footer && <div className="mt-8 border-t pt-5 text-sm leading-relaxed text-muted-foreground">{footer}</div>}
            </div>
            <Folio pose={pose} className="order-1 h-auto w-52 md:order-2 md:w-full"/>
        </div>
    );
}

/**
 * On the public site only: someone who looks for help may land here, so the numbers that always answer are
 * given, as on the home page.
 */
export function NeedToTalk() {
    return (
        <p>
            Besoin de parler tout de suite ? Le{" "}
            <a href="tel:3114" className="font-medium text-foreground underline underline-offset-2">3114</a>{" "}
            (prévention du suicide) répond jour et nuit, gratuitement. En cas de danger, appelez le{" "}
            <a href="tel:112" className="font-medium text-foreground underline underline-offset-2">112</a>.
        </p>
    );
}
