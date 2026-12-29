const dayFormat = new Intl.DateTimeFormat("fr-FR", {weekday: "long", day: "numeric", month: "long"});
const timeFormat = new Intl.DateTimeFormat("fr-FR", {hour: "2-digit", minute: "2-digit"});

/**
 * "aujourd'hui à 18:00", "demain à 09:00", "lundi 14 décembre à 09:00". The day and the time are
 * formatted apart: together, some browsers already put the "à" between them, others do not.
 */
export function whenLabel(date: Date, now = new Date()): string {
    const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const diff = Math.round((day(date) - day(now)) / (24 * 3600_000));
    const name = diff === 0 ? "aujourd'hui" : diff === 1 ? "demain" : dayFormat.format(date);
    return `${name} à ${timeFormat.format(date)}`;
}
