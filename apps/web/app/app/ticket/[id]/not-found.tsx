import {AppNotFound} from "@/components/errors/app-not-found";

/** The same words whether the écoute exists or not (see page.tsx) */
export default function TicketNotFound() {
    return (
        <AppNotFound title="Cette écoute n'est pas disponible">
            <p>Elle est terminée, une autre personne s&apos;en occupe, ou le lien est incorrect.</p>
        </AppNotFound>
    );
}
