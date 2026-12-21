import Link from "next/link";
import {redirect} from "next/navigation";
import {getAccess} from "@/lib/userPermissions";
import {constructMetadata} from "@/lib/metadata";
import {Page} from "@/components/ui";
import {type Changelog, changelogVersions, readChangelog} from "@/lib/changelog";
import {compareVersions, currentVersion} from "@/lib/versions";
import {ChangelogMarkdown} from "@/components/whats-new/changelog-markdown";

export const metadata = constructMetadata({title: "Nouveautés", noIndex: true});

/** Nouveautés: what each version of Solar brought, newest first (changelog/<version>.md) */
export default async function WhatsNewPage() {
    const access = await getAccess();
    if (!access) redirect("/auth/sign-in");
    const current = currentVersion();
    // Only versions in service: a text written ahead for the next one waits for it
    const versions = changelogVersions()
        .filter(v => !current || compareVersions(v, current) <= 0)
        .map(readChangelog)
        .filter((c): c is Changelog => !!c);

    return (
        <Page title="Nouveautés" description="Ce que chaque version de Solar a apporté.">
            <div className="max-w-3xl space-y-6 p-6 pl-14 pt-2 md:pl-6">
                <p className="text-sm text-muted-foreground">
                    {current && <>Vous utilisez Solar {current}. </>}
                    <Link href="/app/feuille-de-route" className="underline underline-offset-2">Ce qui se prépare : la feuille de route</Link>
                </p>
                {versions.length === 0 ? (
                    <p className="rounded-md border p-4 text-sm text-muted-foreground">Aucune nouveauté publiée pour l&apos;instant.</p>
                ) : versions.map(v => (
                    <section key={v.version} aria-labelledby={`solar-${v.version}`} className="space-y-2 rounded-lg border p-4">
                        <h2 id={`solar-${v.version}`} className="text-lg font-semibold">Solar {v.version}</h2>
                        <ChangelogMarkdown markdown={v.markdown}/>
                    </section>
                ))}
            </div>
        </Page>
    );
}
