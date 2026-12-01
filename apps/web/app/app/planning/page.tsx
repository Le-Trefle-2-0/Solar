'use client';

import {Page} from "@/components/ui";
import {PlanningView} from "@/components/planning/planning-view";

export default function PlanningPage() {
    return (
        <Page title="Planning"
              description="Inscriptions libres jusqu'au lundi 12h de chaque semaine, puis sur validation d'un·e responsable.">
            <PlanningView/>
        </Page>
    );
}
