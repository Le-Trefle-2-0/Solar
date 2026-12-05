import {redirect} from "next/navigation";
import {getAccess} from "@/lib/userPermissions";
import {firstAdminPage} from "@/lib/admin-pages";

/** The sidebar's "Administration": the first page of the area this member may open. */
export default async function AdminIndexRedirect() {
    const access = await getAccess();
    if (!access) redirect("/auth/sign-in");
    redirect(firstAdminPage(access.permissions) ?? "/app");
}
