"use client"

import * as React from "react"

import {cn} from "@/lib/utils"
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog"

export type ConfirmOptions = {
    title: string
    description?: React.ReactNode
    /** The confirming button's label ("Supprimer"). */
    action?: string
    cancel?: string
    /** Red confirming button, for what cannot be undone. */
    destructive?: boolean
}

/**
 * The app's own replacement for the browser's confirm(): `await confirm({...})` resolves to true or
 * false. Render `dialog` once in the component.
 *
 *     const [confirm, dialog] = useConfirm()
 *     if (!await confirm({title: "Supprimer ?", destructive: true})) return
 */
function useConfirm(): [(options: ConfirmOptions) => Promise<boolean>, React.ReactNode] {
    const [request, setRequest] = React.useState<(ConfirmOptions & { resolve: (ok: boolean) => void }) | null>(null)

    const confirm = React.useCallback((options: ConfirmOptions) =>
        new Promise<boolean>(resolve => setRequest({...options, resolve})), [])

    const answer = (ok: boolean) => {
        request?.resolve(ok)
        setRequest(null)
    }

    const dialog = (
        <AlertDialog open={!!request} onOpenChange={open => { if (!open) answer(false) }}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{request?.title}</AlertDialogTitle>
                    {request?.description && <AlertDialogDescription>{request.description}</AlertDialogDescription>}
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel onClick={() => answer(false)}>{request?.cancel ?? "Annuler"}</AlertDialogCancel>
                    <AlertDialogAction className={cn(request?.destructive && "bg-red-600 text-white hover:bg-red-700")}
                                       onClick={() => answer(true)}>
                        {request?.action ?? "Confirmer"}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    )

    return [confirm, dialog]
}

export {useConfirm}
