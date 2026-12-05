"use client"

import * as React from "react"
import * as CheckboxPrimitive from "@radix-ui/react-checkbox"
import {CheckIcon} from "lucide-react"

import {cn} from "@/lib/utils"

type CheckboxProps = React.ComponentProps<typeof CheckboxPrimitive.Root>

/**
 * Built from Radix's parts without its hidden input: inside a <form>, that input is clicked from
 * an effect each time the box changes, which makes React flush while it renders ("flushSync was
 * called from inside a lifecycle method"). Every checkbox here is driven by state, none is read
 * from a native form submission, so the input is not needed.
 */
function Checkbox({
                      className,
                      checked,
                      defaultChecked,
                      onCheckedChange,
                      disabled,
                      required,
                      name,
                      value,
                      form,
                      ...props
                  }: CheckboxProps) {
    return (
        <CheckboxPrimitive.unstable_Provider
            checked={checked}
            defaultChecked={defaultChecked}
            onCheckedChange={onCheckedChange}
            disabled={disabled}
            required={required}
            name={name}
            value={value}
            form={form}
        >
            <CheckboxPrimitive.unstable_Trigger
                data-slot="checkbox"
                className={cn(
                    "peer border-input dark:bg-input/30 data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground dark:data-[state=checked]:bg-primary data-[state=checked]:border-primary focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive size-4 shrink-0 rounded-[4px] border shadow-xs transition-shadow outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50",
                    className
                )}
                {...props}
            >
                <CheckboxPrimitive.Indicator
                    data-slot="checkbox-indicator"
                    className="flex items-center justify-center text-current transition-none"
                >
                    <CheckIcon className="size-3.5"/>
                </CheckboxPrimitive.Indicator>
            </CheckboxPrimitive.unstable_Trigger>
        </CheckboxPrimitive.unstable_Provider>
    )
}

export {Checkbox}
