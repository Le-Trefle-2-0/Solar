"use client";

import {CrashView} from "@/components/errors/crash-view";

/** A page of Solar that broke: the sidebar, the voice call and the notifications around it stay. */
export default function AppError({error, retry}: {error: unknown; retry: () => void}) {
    return (
        <div className="flex flex-1 items-center overflow-y-auto">
            <CrashView error={error} retry={retry} inApp className="max-w-4xl"/>
        </div>
    );
}
