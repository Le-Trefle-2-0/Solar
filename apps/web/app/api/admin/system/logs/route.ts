import {NextResponse} from "next/server";
import {can, getAccess} from "@/lib/userPermissions";
import {isSystemService, serviceLogs} from "@/lib/systemServer";
import {filterLogLines, LOG_LEVELS, type LogLevel, logLineText} from "@/lib/logLine";

/**
 * A service's latest log lines, for the system administrators (system.debug): they hold IP
 * addresses and technical identifiers. ?service=api&level=warn&q=…&limit=500, &download=1 as text.
 */
export async function GET(req: Request) {
    const access = await getAccess();
    if (!access || !can(access.permissions, "system.debug")) return NextResponse.json({error: "forbidden"}, {status: 403});
    const params = new URL(req.url).searchParams;
    const service = params.get("service");
    if (!isSystemService(service)) return NextResponse.json({error: "bad_request"}, {status: 400});
    const levelParam = params.get("level");
    const level = LOG_LEVELS.includes(levelParam as LogLevel) ? levelParam as LogLevel : undefined;
    const query = (params.get("q") ?? "").slice(0, 200);
    const limit = Math.min(Math.max(Number(params.get("limit")) || 300, 50), 2000);

    const {lines, files} = await serviceLogs(service);
    const kept = filterLogLines(lines, {level, query});
    const latest = kept.slice(-limit);
    const headers = {"cache-control": "private, no-store", "x-content-type-options": "nosniff"};

    if (params.get("download")) {
        const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
        return new Response(kept.map(logLineText).join("\n") + "\n", {
            headers: {...headers, "content-type": "text/plain; charset=utf-8", "content-disposition": `attachment; filename="solar-${service}-${stamp}.log"`},
        });
    }
    return NextResponse.json({lines: latest, total: kept.length, read: lines.length, files: files.map(f => f.split(/[\\/]/).slice(-2).join("/"))}, {headers});
}
