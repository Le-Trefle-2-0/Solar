"use client"

import * as React from "react"
import {Clock} from "lucide-react"

import {cn} from "@/lib/utils"
import {Button} from "@/components/ui/button"
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover"

const pad = (n: number) => String(n).padStart(2, "0")

/** One column of the picker: the hours or the minutes, the chosen one scrolled into view. */
function Column({label, values, selected, onPick}: {
    label: string
    values: number[]
    selected: number | null
    onPick: (value: number) => void
}) {
    const list = React.useRef<HTMLDivElement>(null)
    React.useEffect(() => {
        list.current?.querySelector<HTMLElement>("[data-selected=true]")?.scrollIntoView({block: "center"})
    }, [])
    return (
        <div ref={list} role="listbox" aria-label={label} className="flex h-56 w-14 flex-col gap-0.5 overflow-y-auto p-1">
            {values.map(v => (
                <Button key={v} type="button" size="sm" role="option" aria-selected={v === selected}
                        data-selected={v === selected} variant={v === selected ? "default" : "ghost"}
                        className="h-8 shrink-0 tabular-nums" onClick={() => onPick(v)}>
                    {pad(v)}
                </Button>
            ))}
        </div>
    )
}

/**
 * A time field: a button showing "HH:mm", opening an hours column and a minutes column. The value
 * is "HH:mm" (as a native time input's), or "" when empty. Minutes go by `minuteStep`; a value off
 * the step (21:37) stays in the list.
 */
function TimePicker({
                        id,
                        value,
                        onChange,
                        minuteStep = 5,
                        placeholder = "--:--",
                        disabled,
                        className,
                        "aria-label": ariaLabel,
                    }: {
    id?: string
    value: string
    onChange: (value: string) => void
    minuteStep?: number
    placeholder?: string
    disabled?: boolean
    className?: string
    "aria-label"?: string
}) {
    const [open, setOpen] = React.useState(false)
    const match = /^(\d{2}):(\d{2})$/.exec(value)
    const hour = match ? Number(match[1]) : null
    const minute = match ? Number(match[2]) : null
    const minutes = Array.from({length: Math.ceil(60 / minuteStep)}, (_, i) => i * minuteStep)
    if (minute !== null && !minutes.includes(minute)) minutes.push(minute)
    minutes.sort((a, b) => a - b)

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button id={id} type="button" variant="outline" disabled={disabled} aria-label={ariaLabel}
                        data-slot="time-picker"
                        className={cn("w-full justify-between px-3 font-normal tabular-nums", !match && "text-muted-foreground", className)}>
                    {match ? value : placeholder}
                    <Clock className="size-4 opacity-60" aria-hidden/>
                </Button>
            </PopoverTrigger>
            <PopoverContent className="flex w-auto divide-x p-0" align="start">
                <Column label="Heures" values={Array.from({length: 24}, (_, i) => i)} selected={hour}
                        onPick={h => onChange(`${pad(h)}:${pad(minute ?? 0)}`)}/>
                <Column label="Minutes" values={minutes} selected={minute}
                        onPick={m => {
                            onChange(`${pad(hour ?? 0)}:${pad(m)}`)
                            setOpen(false)
                        }}/>
            </PopoverContent>
        </Popover>
    )
}

export {TimePicker}
