import {constructMetadata} from "@/lib/metadata";
import {DiscordWelcomeDone} from "./view";

export const metadata = constructMetadata({
    share: "connexion",
    title: "Bienvenue",
    noIndex: true,
    brand: "solar",
});

/** Back from Discord after an invitation: the account now signs in with Discord. */
export default function DiscordWelcomePage() {
    return <DiscordWelcomeDone/>;
}
