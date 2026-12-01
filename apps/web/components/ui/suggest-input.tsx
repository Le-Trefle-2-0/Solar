"use client"

import * as React from "react"

import {cn} from "@/lib/utils"
import {Input} from "@/components/ui/input"
import {Popover, PopoverAnchor, PopoverContent} from "@/components/ui/popover"

/**
 * A free text field with suggestions under it (instead of the browser's <datalist>): typing filters
 * them, a click or Enter on the highlighted one fills the field, anything else can still be typed.
 */
function SuggestInput({
                          suggestions,
                          value,
                          onChange,
                          className,
                          ...props
                      }: Omit<React.ComponentProps<typeof Input>, "value" | "onChange" | "list"> & {
    suggestions: string[]
    value: string
    onChange: (value: string) => void
}) {
    const [open, setOpen] = React.useState(false)
    const [active, setActive] = React.useState(0)
    const listId = React.useId()
    const query = value.trim().toLowerCase()
    const shown = suggestions.filter(s => s.toLowerCase().includes(query) && s !== value).slice(0, 8)

    const pick = (s: string) => {
        onChange(s)
        setOpen(false)
    }

    return (
        <Popover open={open && shown.length > 0} onOpenChange={setOpen}>
            <PopoverAnchor asChild>
                <Input
                    {...props}
                    role="combobox"
                    aria-expanded={open && shown.length > 0}
                    aria-controls={listId}
                    aria-autocomplete="list"
                    autoComplete="off"
                    className={className}
                    value={value}
                    onFocus={() => setOpen(true)}
                    onBlur={() => setOpen(false)}
                    onChange={e => {
                        onChange(e.target.value)
                        setActive(0)
                        setOpen(true)
                    }}
                    onKeyDown={e => {
                        if (!open || !shown.length) return
                        if (e.key === "ArrowDown") {
                            e.preventDefault()
                            setActive(i => (i + 1) % shown.length)
                        } else if (e.key === "ArrowUp") {
                            e.preventDefault()
                            setActive(i => (i - 1 + shown.length) % shown.length)
                        } else if (e.key === "Enter") {
                            e.preventDefault()
                            pick(shown[Math.min(active, shown.length - 1)])
                        } else if (e.key === "Escape") {
                            setOpen(false)
                        }
                    }}
                />
            </PopoverAnchor>
            <PopoverContent align="start" className="w-[--radix-popover-trigger-width] min-w-48 p-1"
                            onOpenAutoFocus={e => e.preventDefault()}>
                <ul id={listId} role="listbox">
                    {shown.map((s, i) => (
                        <li key={s} role="option" aria-selected={i === active}
                            // Before the field's blur closes the list
                            onMouseDown={e => {
                                e.preventDefault()
                                pick(s)
                            }}
                            onMouseEnter={() => setActive(i)}
                            className={cn("cursor-pointer rounded-sm px-2 py-1.5 text-sm",
                                i === active && "bg-accent text-accent-foreground")}>
                            {s}
                        </li>
                    ))}
                </ul>
            </PopoverContent>
        </Popover>
    )
}

export {SuggestInput}
