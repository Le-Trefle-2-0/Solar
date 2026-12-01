'use client';

import {useState} from 'react';
import {UserPlus} from 'lucide-react';
import {Button, Popover, PopoverContent, PopoverTrigger} from '@/components/ui';
import {Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList} from '@/components/ui/command';
import {apiFetch} from '@/lib/api';

/**
 * Puts a member on a slot straight away, without the approval step (a manager adding someone at
 * the last minute). Lists the members holding the slot's role who are not on it yet (#285).
 */
export function AddMember({eventId, slotId, slotName, disabled, onAdd}: {
    eventId: string;
    slotId: string;
    slotName: string;
    disabled?: boolean;
    onAdd: (userId: string, name: string) => void;
}) {
    const [open, setOpen] = useState(false);
    const [candidates, setCandidates] = useState<{ id: string, name: string }[] | null>(null);

    const load = () => {
        setCandidates(null);
        apiFetch(`/v1/events/${eventId}/slots/${slotId}/candidates`)
            .then(res => setCandidates(res.users ?? []))
            .catch(() => setCandidates([]));
    };

    return (
        <Popover open={open} onOpenChange={next => {
            setOpen(next);
            if (next) load();
        }}>
            <PopoverTrigger asChild>
                <Button type="button" variant="ghost" size="sm" disabled={disabled}
                        className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                        aria-label={`Ajouter un·e bénévole sur ${slotName}`}>
                    <UserPlus aria-hidden/> Ajouter
                </Button>
            </PopoverTrigger>
            <PopoverContent className="w-72 p-0" align="end">
                <Command>
                    <CommandInput placeholder="Rechercher un·e bénévole…" className="h-9"/>
                    <CommandList>
                        {candidates === null ? (
                            <div className="px-3 py-2 text-sm text-muted-foreground">Chargement…</div>
                        ) : (
                            <>
                                <CommandEmpty>Personne d&apos;autre ne peut prendre ce créneau.</CommandEmpty>
                                <CommandGroup heading="Inscrit·e directement, sans validation">
                                    {candidates.map(u => (
                                        <CommandItem key={u.id} value={`${u.name} ${u.id}`} onSelect={() => {
                                            setOpen(false);
                                            onAdd(u.id, u.name);
                                        }}>
                                            {u.name}
                                        </CommandItem>
                                    ))}
                                </CommandGroup>
                            </>
                        )}
                    </CommandList>
                </Command>
            </PopoverContent>
        </Popover>
    );
}
