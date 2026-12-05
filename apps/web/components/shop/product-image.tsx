import {cn} from "@/lib/utils";
import {ShoppingBag} from "lucide-react";

export const shopImageUrl = (fileId: string) => `/api/boutique/images/${fileId}`;

/** A product photo, or a neutral placeholder when it has none. */
export function ProductImage({fileId, alt, className, eager}: {
    fileId: string | null | undefined;
    alt: string;
    className?: string;
    eager?: boolean;
}) {
    if (!fileId) {
        return (
            <div className={cn("flex items-center justify-center bg-muted text-muted-foreground", className)}>
                <ShoppingBag className="size-10 opacity-40" aria-hidden/>
            </div>
        );
    }
    return (
        // Served by our own route with its cache headers: no image optimisation needed
        // eslint-disable-next-line @next/next/no-img-element
        <img src={shopImageUrl(fileId)} alt={alt} loading={eager ? "eager" : "lazy"} decoding="async"
             className={cn("object-cover bg-muted", className)}/>
    );
}
