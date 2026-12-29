import {notFound} from "next/navigation";

/** Any other address under /app: Solar's « introuvable » in its own frame, rather than the public site's. */
export default function Missing() {
    notFound();
}
