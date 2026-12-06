import type {Metadata} from "next";
import {DemoEcoute} from "@/components/tour/demo-ecoute";

export const metadata: Metadata = {title: "Écoute de démonstration"};

/** The guided tour's practice écoute (lib/onboarding.ts): made-up, nothing is sent */
export default function DemoPage() {
    return <DemoEcoute/>;
}
