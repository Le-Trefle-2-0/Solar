import {SidebarProvider, SidebarTrigger} from "@/components/ui";
import {can, getAccess} from "@/lib/userPermissions";
import {AppSidebar} from "@/components/app-sidebar";
import {openSettingsSections} from "@/lib/settings-sections";
import {openAdminPages} from "@/lib/admin-pages";
import {redirect} from "next/navigation";
import {auth} from "@/lib/auth";
import {headers} from "next/headers";
import {SocketProvider} from "@/context/Socket";
import {VoiceProvider} from "@/context/Voice";
import {DirectCallProvider} from "@/context/DirectCall";
import {DocumentSubmissionDialog} from "@/components/users/document-submission-dialog";
import {documentGate} from "@/lib/documentGate";
import {AccountOnHold} from "@/components/users/account-on-hold";
import {AppBanners} from "@/components/app-banners";
import {DemoNotice} from "@/components/demo-notice";
import {TwoFactorRequired} from "@/components/users/two-factor-required";
import {TourProvider} from "@/components/tour/tour-provider";
import {DesktopAppOffer} from "@/components/desktop-app-offer";
import {InAppNotifications} from "@/components/in-app-notifications";
import {RestReminder} from "@/components/rest-reminder";
import {WhatsNew} from "@/components/whats-new/whats-new";
import {VoiceSupportAlerts} from "@/components/voice/voice-support-alerts";
import {ClientLogRecorder} from "@/components/client-log-recorder";
import {AudienceForget} from "@/components/audience-forget";
import {DesktopNotifications} from "@/components/desktop/desktop-notifications";
import {format} from "date-fns";
import {fr} from "date-fns/locale";
import prisma from "@/lib/prisma";
import {AgreementsGate} from "@/components/users/agreements-gate";
import {pendingAgreements} from "@/lib/agreements";
import {DIRECT_PREFIX} from "@/lib/direct-channel";
import {mentionCounts as countMentions} from "@/lib/mention-store";
import {chatPermanenceId} from "@/lib/channel-resolve";

import {constructMetadata} from "@/lib/metadata";

export const metadata = constructMetadata({
    title: "Solar - Le Trèfle 2.0",
    description: "Logiciel d'écoute",
    noIndex: true,
    brand: "solar",
});

export default async function RootLayout({
                                             children,
                                         }: Readonly<{
    children: React.ReactNode;
}>) {
    const session = await auth.api.getSession({
        headers: await headers()
    });
    if (!session) redirect('/auth/sign-in');

    const user = session.user as any;
    // Account managers (and the owner) may dismiss their own document reminder
    const access = await getAccess();
    const isAdmin = !!access && can(access.permissions, "management.manage_accounts");
    // The document dialog must not keep an account manager away from the settings where 2FA is enabled
    const maySkipDocDialog = !!access?.managesAccounts;

    // Administrative validation: the file to send, a renewal and until when (lib/documentGate.ts)
    const gate = documentGate(user, maySkipDocDialog);
    let showDocDialog = gate.show;
    const isRenewal = gate.isRenewal;
    const isDismissible = gate.dismissible;
    const deadlineStr = gate.deadline ? format(gate.deadline, "PP", {locale: fr}) : "";

    // Refused by the API (documents missing or refused, suspended): the app would only collect
    // "unauthorized" answers, so only the document dialog is shown, without sidebar nor realtime
    if (!access) {
        return (
            <>
                <DemoNotice/>
                <AccountOnHold reason={showDocDialog ? "documents" : "suspended"}/>
                {showDocDialog && (
                    <DocumentSubmissionDialog open={true} isRenewal={isRenewal} deadline={deadlineStr} isDismissible={false}/>
                )}
            </>
        );
    }

    // Statutes, internal rules and the volunteers' privacy notice: signed before anything else,
    // at registration and whenever one changes
    const agreements = await pendingAgreements(access.userId);
    const mustSign = agreements.documents.length > 0 || !!agreements.privacyVersion;
    if (mustSign) showDocDialog = false;

    let pendingDocsCount = 0;
    if (isAdmin) {
        pendingDocsCount = await prisma.user.count({
            where: {
                documentsStatus: 'submitted'
            }
        });
    }

    // Unread messages logic
    const unreadChannels = await prisma.userChannelRead.findMany({
        where: { userId: user.id }
    });

    const channelLastReadMap = new Map(unreadChannels.map(ur => [ur.channelId, ur.lastRead]));

    // Direct conversations: only the reader's own
    const myDirect = new Set((await prisma.directConversation.findMany({
        where: {OR: [{userAId: user.id}, {userBId: user.id}]},
        select: {channelId: true},
    })).map(c => c.channelId));
    const channels = await prisma.channel.findMany({
        where: {OR: [{id: {not: {startsWith: DIRECT_PREFIX}}}, {id: {in: [...myDirect]}}]},
        select: {
            id: true,
            messages: {
                orderBy: { createdAt: 'desc' },
                take: 1,
                select: { createdAt: true, userId: true }
            }
        }
    });


    const unreadChannelIds = channels
        .filter(c => {
            const lastRead = channelLastReadMap.get(c.id);
            const latestMessage = c.messages[0];
            // If no message ever, it's not unread
            if (!latestMessage) return false;
            // If we are the author of the latest message, it's not unread for us
            if (latestMessage.userId === user.id) return false;
            // If we never read it, and there is a message, it is unread
            if (!lastRead) return true;
            // If latest message is AFTER our last read, it is unread
            return latestMessage.createdAt > lastRead;
        })
        .map(c => c.id);

    // Mentions of me not read yet, per channel (the sidebar shows their number)
    const mentionCounts = await countMentions(user.id, channelLastReadMap);
    // The only permanence channel read from the sidebar: the one "Chat permanence" shows
    const permanenceChannelId = await chatPermanenceId(new Date());

    // Accounts waiting for document review: only for those who review them
    const pendingDocsIds = isAdmin
        ? (await prisma.user.findMany({where: {documentsStatus: 'submitted'}, select: {id: true}})).map(u => u.id)
        : [];

    // Welcome tour until seen once, after any document dialog (#82)
    const showTour = !showDocDialog && !mustSign
        && !(await prisma.user.findUnique({where: {id: access.userId}, select: {onboardedAt: true}}))?.onboardedAt;

    return (
        <SocketProvider>
            {/* Sounds of the app (Paramètres > Sons), and native notifications in the desktop app */}
            <DesktopNotifications userId={access.userId}
                                  mayAttribute={can(access.permissions, "tickets.attribute")}/>
            <VoiceProvider>
                {/* Calls in private conversations: ringing, and the incoming call's card */}
                <DirectCallProvider userId={access.userId}>
                {/* Always open on a computer, where the page leaves it room; on phones it slides in and out */}
                <SidebarProvider open>
                    {/* The guided tour: at first sign-in, and again from the settings */}
                    <TourProvider needsTwoFactor={access.needsTwoFactor} permissions={access.permissions} autoStart={showTour}>
                    {/* The app's last log lines, for a bug report (Paramètres › Signaler un problème) */}
                    <ClientLogRecorder/>
                    {/* The public site's visit that led here (sign-in) is a member's: not counted */}
                    <AudienceForget/>
                    {/* On a computer in a browser: the desktop app, now and then */}
                    <DesktopAppOffer/>
                    {/* Mentions and direct messages, while elsewhere in Solar */}
                    <InAppNotifications userId={access.userId}/>
                    {/* Two weeks on Solar every day: a kind word, for the member only */}
                    <RestReminder/>
                    {/* After an update, once: what is new (changelog/<version>.md), after the dialogs above */}
                    <WhatsNew held={showTour || showDocDialog || mustSign}/>
                    {/* A volunteer in a voice écoute asks for support: those who may listen in */}
                    <VoiceSupportAlerts/>
                    <AppSidebar
                        className="border-r-main border-r"
                        pendingDocsCount={pendingDocsCount}
                        unreadChannelIds={unreadChannelIds}
                        mentionCounts={mentionCounts}
                        permanenceChannelId={permanenceChannelId}
                        pendingDocsIds={pendingDocsIds}
                        settingsSections={openSettingsSections(access.permissions).map(s => ({id: s.id, label: s.label}))}
                        adminPages={openAdminPages(access.permissions).map(p => p.id)}
                    />
                    <div className="flex flex-col h-full w-full overflow-hidden relative">
                        <SidebarTrigger
                            className="absolute top-2 left-2 z-50 md:hidden bg-background/50 backdrop-blur shadow-sm border rounded-md"/>
                        <AppBanners>
                            {/* Room on the left for the phones' menu button */}
                            <DemoNotice className="min-h-11 pl-14 md:min-h-0 md:pl-4"/>
                            {access.needsTwoFactor && <TwoFactorRequired/>}
                        </AppBanners>
                        {/* The page's main region: target of the "Aller au contenu" link */}
                        <main id="contenu" className="flex flex-col flex-1 min-h-0 w-full focus:outline-none">
                            {children}
                        </main>
                    </div>
                    {mustSign && <AgreementsGate pending={agreements} defaultName={user.name ?? ""}/>}
                    {showDocDialog && (
                        <DocumentSubmissionDialog
                            open={true}
                            isRenewal={isRenewal}
                            deadline={deadlineStr}
                            isDismissible={isDismissible}
                        />
                    )}
                    </TourProvider>
                </SidebarProvider>
                </DirectCallProvider>
            </VoiceProvider>
        </SocketProvider>
    );
}
