import type {ReactNode} from "react";
import {constructMetadata} from "@/lib/metadata";

// Its pages run in the browser: their metadata is here
export const metadata = constructMetadata({title: "Appel avec un écoutant", noIndex: true, share: "vocal"});

export default function Layout({children}: {children: ReactNode}) {
    return children;
}
