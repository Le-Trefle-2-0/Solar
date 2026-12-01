'use client';

import {Plus, Trash2} from 'lucide-react';
import {Button, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, TimePicker} from '@/components/ui';
import type {SlotDraft} from '@/lib/planning';

/**
 * The slots of a permanence being created or edited: role, hours and places. Hours start as the
 * permanence's; a slot still on the permanence's start or end follows it when it moves.
 */
export function SlotsEditor({slots, onChange, roles, startTime, endTime, idPrefix}: {
    slots: SlotDraft[];
    onChange: (slots: SlotDraft[]) => void;
    roles: { id: string, name: string }[];
    startTime: string;
    endTime: string;
    idPrefix: string;
}) {
    const update = (idx: number, patch: Partial<SlotDraft>) =>
        onChange(slots.map((s, i) => i === idx ? {...s, ...patch} : s));

    return (
        <div className="space-y-3 border-t pt-3">
            <div>
                <h3 className="text-sm font-semibold">Créneaux</h3>
                <p className="text-xs text-muted-foreground">
                    Chaque créneau a ses propres horaires, compris dans ceux de la permanence ({startTime || '…'}-{endTime || '…'}).
                </p>
            </div>
            {slots.map((slot, idx) => (
                <div key={slot.id ?? `new-${idx}`}
                     className="grid grid-cols-2 items-end gap-2 sm:grid-cols-[minmax(0,1fr)_5.5rem_5.5rem_4.5rem_auto]">
                    <div className="col-span-2 space-y-1 sm:col-span-1">
                        <Label htmlFor={`${idPrefix}-role-${idx}`}>Rôle</Label>
                        <Select value={slot.role} disabled={slot.taken > 0} onValueChange={role => update(idx, {role})}>
                            <SelectTrigger id={`${idPrefix}-role-${idx}`} className="w-full"><SelectValue placeholder="Choisir un rôle"/></SelectTrigger>
                            <SelectContent>
                                {slot.role && !roles.some(r => r.name === slot.role) && (
                                    <SelectItem value={slot.role}>{slot.role}</SelectItem>
                                )}
                                {roles.map(r => <SelectItem key={r.id} value={r.name}>{r.name}</SelectItem>)}
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="space-y-1">
                        <Label htmlFor={`${idPrefix}-from-${idx}`}>De</Label>
                        <TimePicker id={`${idPrefix}-from-${idx}`} value={slot.from} onChange={from => update(idx, {from})}/>
                    </div>
                    <div className="space-y-1">
                        <Label htmlFor={`${idPrefix}-to-${idx}`}>À</Label>
                        <TimePicker id={`${idPrefix}-to-${idx}`} value={slot.to} onChange={to => update(idx, {to})}/>
                    </div>
                    <div className="space-y-1">
                        <Label htmlFor={`${idPrefix}-count-${idx}`}>Places</Label>
                        <Input id={`${idPrefix}-count-${idx}`} type="number" min={1} max={100} value={slot.goalCount || ''}
                               onChange={e => update(idx, {goalCount: parseInt(e.target.value) || 0})}
                               onBlur={e => update(idx, {goalCount: Math.max(1, parseInt(e.target.value) || 1)})}/>
                    </div>
                    <Button type="button" variant="ghost" size="icon" aria-label={`Retirer le créneau ${idx + 1}`}
                            title="Retirer ce créneau" onClick={() => onChange(slots.filter((_, i) => i !== idx))}>
                        <Trash2 className="h-4 w-4"/>
                    </Button>
                    {slot.taken > 0 && (
                        <p className="col-span-full -mt-1 text-xs text-muted-foreground">
                            {slot.taken} inscrit{slot.taken > 1 ? 's' : ''} : le rôle ne change plus. Prévenez-les si les horaires bougent.
                        </p>
                    )}
                </div>
            ))}
            <Button type="button" variant="outline" size="sm" onClick={() => onChange([...slots, {
                role: roles[0]?.name ?? '', goalCount: 1, from: startTime, to: endTime, taken: 0,
            }])}>
                <Plus className="h-4 w-4"/> Ajouter un créneau
            </Button>
        </div>
    );
}

/** Slots still on the permanence's old start or end move with it. */
export function followPermanence(slots: SlotDraft[], before: { start: string; end: string }, after: { start: string; end: string }): SlotDraft[] {
    return slots.map(s => ({
        ...s,
        from: s.from === before.start ? after.start : s.from,
        to: s.to === before.end ? after.end : s.to,
    }));
}
