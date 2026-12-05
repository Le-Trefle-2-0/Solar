"use client";

import {useState} from "react";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select";

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

const daysIn = (year: number | null, month: number | null) =>
    month === null ? 31 : new Date(Date.UTC(year ?? 2000, month, 0)).getUTCDate();

function parse(value: string) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    return m ? {year: Number(m[1]), month: Number(m[2]), day: Number(m[3])} : {year: null, month: null, day: null};
}

/**
 * A birth date as day, month and year menus: the year is picked at once, where a calendar has to
 * be paged month by month. The value is "YYYY-MM-DD", or "" until the three are chosen.
 */
export function BirthDateSelect({value, onChange, id}: {value: string; onChange: (value: string) => void; id?: string}) {
    const [parts, setParts] = useState<{year: number | null; month: number | null; day: number | null}>(() => parse(value));

    // A value set from outside (the session's, once loaded)
    const [seen, setSeen] = useState(value);
    if (value !== seen) {
        setSeen(value);
        if (value) setParts(parse(value));
    }

    const thisYear = new Date().getFullYear();
    const years = Array.from({length: thisYear - 1900 + 1}, (_, i) => thisYear - i);
    const dayCount = daysIn(parts.year, parts.month);

    const update = (next: Partial<typeof parts>) => {
        const merged = {...parts, ...next};
        // 31 then a 30-day month: the day is brought back into it
        if (merged.day !== null) merged.day = Math.min(merged.day, daysIn(merged.year, merged.month));
        setParts(merged);
        const {year, month, day} = merged;
        onChange(year && month && day ? `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}` : "");
    };

    return (
        <div className="grid grid-cols-[1fr_1.6fr_1.2fr] gap-2">
            <Select value={parts.day ? String(parts.day) : undefined} onValueChange={v => update({day: Number(v)})}>
                <SelectTrigger id={id} aria-label="Jour de naissance" className="w-full">
                    <SelectValue placeholder="Jour"/>
                </SelectTrigger>
                <SelectContent className="max-h-64">
                    {Array.from({length: dayCount}, (_, i) => i + 1).map(d => (
                        <SelectItem key={d} value={String(d)}>{d}</SelectItem>
                    ))}
                </SelectContent>
            </Select>
            <Select value={parts.month ? String(parts.month) : undefined} onValueChange={v => update({month: Number(v)})}>
                <SelectTrigger aria-label="Mois de naissance" className="w-full">
                    <SelectValue placeholder="Mois"/>
                </SelectTrigger>
                <SelectContent className="max-h-64">
                    {MONTHS.map((name, i) => (
                        <SelectItem key={name} value={String(i + 1)}>{name}</SelectItem>
                    ))}
                </SelectContent>
            </Select>
            <Select value={parts.year ? String(parts.year) : undefined} onValueChange={v => update({year: Number(v)})}>
                <SelectTrigger aria-label="Année de naissance" className="w-full">
                    <SelectValue placeholder="Année"/>
                </SelectTrigger>
                <SelectContent className="max-h-64">
                    {years.map(y => (
                        <SelectItem key={y} value={String(y)}>{y}</SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </div>
    );
}
