import {constructMetadata} from "@/lib/metadata";
import {ReactNode} from "react";
import {redirect} from "next/navigation";
import {can, getAccess} from "@/lib/userPermissions";

export const metadata = constructMetadata({
    title: "Newsletters",
    noIndex: true,
});

/**
 * For those who write the newsletters, like the sidebar entry: the API already refused everyone
 * else, who still got the management page with an error. Covers the editor (/[id]) too.
 */
export default async function NewslettersLayout({children}: { children: ReactNode }) {
    const access = await getAccess();
    if (!access) redirect("/auth/sign-in");
    if (!can(access.permissions, "newsletters.manage")) redirect("/app");
    return children;
}
