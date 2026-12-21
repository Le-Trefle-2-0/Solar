/** The notices about a problem a member reported (lib/bugReportSync.ts), sent by lib/push.ts */

/** What the member is told: taken up (an issue was opened or linked), or fixed */
export type BugNotice = {kind: 'taken'; milestone: string | null} | {kind: 'fixed'; version: string | null};

/** The words of the notice on the member's phone */
export function bugNoticeText(notice: BugNotice): {title: string; body: string} {
    if (notice.kind === 'taken') {
        return {
            title: 'Votre signalement est pris en compte',
            body: notice.milestone
                ? `Merci ! Le problème que vous avez signalé est prévu pour Solar ${notice.milestone}. Suivez son avancement dans vos paramètres.`
                : 'Merci ! Le problème que vous avez signalé a été validé. Suivez son avancement dans vos paramètres.',
        };
    }
    return {
        title: 'Votre signalement est corrigé',
        body: notice.version
            ? `Le problème que vous avez signalé est corrigé : la correction arrive avec Solar ${notice.version}. Merci de l'avoir signalé !`
            : `Le problème que vous avez signalé est corrigé. Merci de l'avoir signalé !`,
    };
}
