import {CloudOff, RotateCw} from "lucide-react";
import {Button} from "@/components/ui/button";
import {cn} from "@/lib/utils";

/**
 * What could not be loaded, and how to try again: in the place of the content, never next to an empty
 * list that would say there is nothing. `inline`: a line above content still shown, which may be out of date.
 */
export function LoadError({title, detail = "Le serveur ne répond pas. Réessayez dans un instant.", onRetry, inline, className}: {
    title: string;
    detail?: string;
    onRetry?: () => void;
    inline?: boolean;
    className?: string;
}) {
    return (
        <div role="alert" className={cn("rounded-2xl border bg-card text-sm",
            inline ? "flex flex-wrap items-center gap-x-3 gap-y-2 p-3" : "mx-auto flex w-full max-w-md flex-col items-center gap-3 px-6 py-10 text-center", className)}>
            <CloudOff className={cn("shrink-0 text-muted-foreground", inline ? "size-5" : "size-9")} aria-hidden/>
            <div className={cn(inline && "min-w-0 flex-1 basis-48")}>
                <p className={cn("font-semibold", !inline && "text-base")}>{title}</p>
                <p className="text-muted-foreground">{detail}</p>
            </div>
            {onRetry && (
                <Button type="button" variant="outline" size="sm" onClick={onRetry}>
                    <RotateCw aria-hidden/> Réessayer
                </Button>
            )}
        </div>
    );
}
