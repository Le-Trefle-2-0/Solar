import {NextResponse, type NextRequest} from "next/server";
import {type DesktopOs, desktopOsFor, LATEST_RELEASE_API, pickInstaller, RELEASES_URL, type ReleaseAsset} from "@/lib/desktop-download";

/**
 * GET /api/desktop/download?os=windows|mac: straight to the latest desktop installer on GitHub's
 * releases (the system read from the browser without ?os). The release is read at most every
 * 10 minutes; without it, or for another system, the releases page.
 */
export async function GET(request: NextRequest) {
    const asked = request.nextUrl.searchParams.get("os");
    const os: DesktopOs | null = asked === "windows" || asked === "mac" ? asked : desktopOsFor(request.headers.get("user-agent"));
    let target = RELEASES_URL;
    if (os) {
        try {
            const response = await fetch(LATEST_RELEASE_API, {
                headers: {Accept: "application/vnd.github+json", "User-Agent": "Solar"},
                next: {revalidate: 600},
                signal: AbortSignal.timeout(5000),
            });
            if (response.ok) {
                const release = await response.json() as { assets?: ReleaseAsset[] };
                target = pickInstaller(release.assets, os) ?? RELEASES_URL;
            } else {
                console.warn(`[desktop download] GitHub answered ${response.status}: the releases page instead`);
            }
        } catch (e) {
            console.warn("[desktop download] latest release unreadable: the releases page instead", e);
        }
    }
    return NextResponse.redirect(target, 302);
}
