import {FlaskConical} from "lucide-react";
import {cn} from "@/lib/utils";

/**
 * On a demo (SOLAR_DEMO=1: the App Store review's, scripts/deploy/demo.sh, or a local test): says that
 * nothing shown is real. In English too, for Apple's reviewers. Server component: the site is built
 * once for the production and the demo, so this is read at run time.
 */
export function DemoNotice({className}: {className?: string}) {
    if (process.env.SOLAR_DEMO !== "1") return null;
    return (
        <div role="note" aria-label="Environnement de démonstration"
             className={cn("flex items-center gap-2 border-b border-sky-300 bg-sky-50 px-4 py-2 text-sm text-sky-900 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-100", className)}>
            <FlaskConical className="h-4 w-4 shrink-0" aria-hidden/>
            <p className="sm:hidden">
                <strong className="font-semibold">Démo</strong> : données fictives.{" "}
                <span lang="en" className="opacity-80">Fictitious data.</span>
            </p>
            <p className="max-sm:hidden">
                <strong className="font-semibold">Environnement de démonstration</strong> : toutes les données sont fictives.{" "}
                <span lang="en" className="opacity-80">Demo environment: all data is fictitious.</span>
            </p>
        </div>
    );
}
