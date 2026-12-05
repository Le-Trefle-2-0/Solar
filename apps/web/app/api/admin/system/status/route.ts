import {NextResponse} from "next/server";
import {can, getAccess} from "@/lib/userPermissions";
import {systemStatus} from "@/lib/systemServer";

/** The services' state, for the system administrators (system.debug). */
export async function GET() {
    const access = await getAccess();
    if (!access || !can(access.permissions, "system.debug")) return NextResponse.json({error: "forbidden"}, {status: 403});
    return NextResponse.json(await systemStatus(), {headers: {"cache-control": "private, no-store"}});
}
