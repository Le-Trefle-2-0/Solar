import {redirect} from "next/navigation";

/** Roles moved into the configuration, beside the other shared settings. */
export default function RolesRedirect() {
    redirect("/app/admin/settings/roles");
}
