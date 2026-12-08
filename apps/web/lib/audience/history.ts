/**
 * Audience du site: our own visits joined to those counter.dev counted before (imported, visits per
 * day only). A day before our first visit counts counter.dev's figure, a day after it ours, so that
 * no day counts twice. Pure, tested (audience.test.ts).
 */

export type DailyVisits = Map<string, number>;

/** The visits of a day, ours or imported, and where the figure comes from */
export function visitsOfDay(day: string, own: DailyVisits, imported: DailyVisits, firstOwnDay: string | null): {visits: number; imported: boolean} | null {
    if (firstOwnDay === null || day < firstOwnDay) {
        const n = imported.get(day);
        return n === undefined ? null : {visits: n, imported: true};
    }
    return {visits: own.get(day) ?? 0, imported: false};
}

export type YearComparison = {
    years: number[];
    /** Month 1 to 12, the visits of each year (null: no figure, before any count or still to come) */
    months: {month: number; visits: (number | null)[]}[];
    /** Whether some of the figures come from counter.dev */
    imported: boolean;
};

/** The visits of each month of this year and the two before, side by side. `today` is YYYY-MM-DD (Paris). */
export function compareYears(own: DailyVisits, imported: DailyVisits, firstOwnDay: string | null, today: string): YearComparison {
    const year = Number(today.slice(0, 4));
    const years = [year - 2, year - 1, year];
    const sums = new Map<string, number>();
    let usedImported = false;
    const add = (day: string) => {
        if (day > today) return;
        const v = visitsOfDay(day, own, imported, firstOwnDay);
        if (!v) return;
        if (v.imported) usedImported = true;
        const month = day.slice(0, 7);
        sums.set(month, (sums.get(month) ?? 0) + v.visits);
    };
    for (const day of new Set([...own.keys(), ...imported.keys()])) {
        if (Number(day.slice(0, 4)) >= years[0]) add(day);
    }
    // Our own days without a visit count as 0 (we were counting), up to today
    if (firstOwnDay) {
        const firstMonth = firstOwnDay.slice(0, 7);
        for (const y of years) {
            for (let m = 1; m <= 12; m++) {
                const key = `${y}-${String(m).padStart(2, "0")}`;
                if (key >= firstMonth && key <= today.slice(0, 7) && !sums.has(key)) sums.set(key, 0);
            }
        }
    }
    return {
        years,
        months: Array.from({length: 12}, (_, i) => ({
            month: i + 1,
            visits: years.map(y => sums.get(`${y}-${String(i + 1).padStart(2, "0")}`) ?? null),
        })),
        imported: usedImported,
    };
}
