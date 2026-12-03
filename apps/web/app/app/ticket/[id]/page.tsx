import {redirect} from "next/navigation";
import {Chat} from "@/components/chat";
import prisma from "@/lib/prisma";
import {getAccess} from "@/lib/userPermissions";
import {mayReadTicket, ticketPeople} from "@/lib/security/ticketPeople";

import {constructMetadata} from "@/lib/metadata";
import {Page} from "@/components/ui";

export const metadata = constructMetadata({
    title: "Détails de l'écoute",
    noIndex: true,
});

/**
 * Only for those who may read the écoute (same rule as the API's channel access, #270, #333): its
 * volunteer, the active managers of the permanence, and the trainees in watch mode. Anyone else
 * learns nothing, not even that it exists.
 */
export default async function TicketChat({
                                             params
                                         }: {
    params: Promise<{ id: string }>
}) {
    const {id} = await params;
    const access = await getAccess();
    if (!access || typeof id !== "string" || id.length > 64) redirect("/app");

    const ticket = await prisma.ticket.findUnique({
        where: {channelId: id},
        select: {
            id: true,
            assignedUserId: true,
            statusName: true,
            status: {select: {id: true}},
            spectators: {where: {userId: access.userId, status: "approved"}, select: {id: true}},
        },
    });
    const allowed = !!ticket
        && mayReadTicket(access, {...ticket, approvedSpectator: ticket.spectators.length > 0}, await ticketPeople());
    if (!ticket || !allowed) redirect("/app");

    return (
        <Page title={`Écoute ${String(ticket.id).padStart(5, "0")}`} description="Suivi de l'écoute" className="p-0" hideHeader>
            <Chat channelID={id} statusID={ticket.status.id}/>
        </Page>
    );
}
