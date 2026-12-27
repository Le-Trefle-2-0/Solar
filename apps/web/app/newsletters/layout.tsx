import type {ReactNode} from "react";
import {constructMetadata} from "@/lib/metadata";

// Its pages run in the browser: their metadata is here
export const metadata = constructMetadata({title: "Newsletter", noIndex: true, share: "newsletter"});

export default function Layout({children}: {children: ReactNode}) {
    return children;
}
