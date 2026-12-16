import Link from "next/link";
import {cn} from "@/lib/utils";

/**
 * Recrutement's pages: the recruitments themselves (for those who manage them), the applications,
 * and the interview slots.
 */
export function RecruitmentTabs({active, manages}: {active: "campaigns" | "applications" | "interviews"; manages: boolean}) {
    const tab = (id: typeof active, href: string, label: string) => (
        <Link href={href} aria-current={active === id ? "page" : undefined}
              className={cn("rounded-lg px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active === id ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
            {label}
        </Link>
    );
    return (
        <nav aria-label="Recrutement" className="mb-5 inline-flex rounded-xl bg-muted p-1">
            {manages && tab("campaigns", "/app/recruitments", "Recrutements")}
            {tab("applications", "/app/recruitments/candidatures", "Candidatures")}
            {tab("interviews", "/app/recruitments/entretiens", "Entretiens")}
        </nav>
    );
}
