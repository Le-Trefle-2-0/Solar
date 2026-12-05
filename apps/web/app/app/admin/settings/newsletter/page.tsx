import Link from "next/link";
import {constructMetadata} from "@/lib/metadata";
import {requireSettingsSection} from "@/lib/settingsAccess";
import {SettingsSection} from "@/components/admin/settings/settings-section";
import {NewsletterSubscribers} from "@/components/admin/settings/newsletter-subscribers";

export const metadata = constructMetadata({title: "Configuration • Newsletter", noIndex: true});

export default async function NewsletterSettingsPage() {
    await requireSettingsSection("newsletter");
    return (
        <SettingsSection id="newsletter">
            <p className="-mt-3 text-sm text-muted-foreground">
                Les newsletters elles-mêmes s&apos;écrivent et s&apos;envoient depuis la{" "}
                <Link href="/app/newsletters" className="underline underline-offset-2 hover:text-foreground">page Newsletter</Link>.
            </p>
            <NewsletterSubscribers/>
        </SettingsSection>
    );
}
