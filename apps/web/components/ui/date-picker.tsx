"use client"

import * as React from "react"
import {format, isValid, parse} from "date-fns"
import {fr} from "date-fns/locale/fr"
import {CalendarIcon} from "lucide-react"

import {cn} from "@/lib/utils"
import {Button} from "@/components/ui/button"
import {Calendar} from "@/components/ui/calendar"
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover"

const toDate = (value: string | undefined) => {
    if (!value) return undefined
    const date = parse(value, "yyyy-MM-dd", new Date())
    return isValid(date) ? date : undefined
}

/**
 * A date field: a button showing the date, opening the calendar. The value is "yyyy-MM-dd" (as a
 * native date input's), or "" when empty; `min` and `max` bound the days that can be picked.
 */
function DatePicker({
                        id,
                        value,
                        onChange,
                        min,
                        max,
                        placeholder = "Choisir une date",
                        disabled,
                        className,
                        "aria-label": ariaLabel,
                    }: {
    id?: string
    value: string
    onChange: (value: string) => void
    min?: string
    max?: string
    placeholder?: string
    disabled?: boolean
    className?: string
    "aria-label"?: string
}) {
    const [open, setOpen] = React.useState(false)
    const selected = toDate(value)
    const from = toDate(min)
    const to = toDate(max)

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button id={id} type="button" variant="outline" disabled={disabled} aria-label={ariaLabel}
                        data-slot="date-picker"
                        className={cn("w-full justify-between px-3 font-normal", !selected && "text-muted-foreground", className)}>
                    <span className="truncate">{selected ? format(selected, "EEE d MMM yyyy", {locale: fr}) : placeholder}</span>
                    <CalendarIcon className="size-4 opacity-60" aria-hidden/>
                </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="start">
                <Calendar
                    mode="single"
                    locale={fr}
                    weekStartsOn={1}
                    selected={selected}
                    defaultMonth={selected ?? from}
                    captionLayout="dropdown"
                    // Without bounds: two years back, five ahead
                    startMonth={from ?? new Date(new Date().getFullYear() - 2, 0)}
                    endMonth={to ?? new Date(new Date().getFullYear() + 5, 11)}
                    disabled={[...(from ? [{before: from}] : []), ...(to ? [{after: to}] : [])]}
                    onSelect={(date) => {
                        if (!date) return
                        onChange(format(date, "yyyy-MM-dd"))
                        setOpen(false)
                    }}
                    autoFocus
                />
            </PopoverContent>
        </Popover>
    )
}

export {DatePicker}
