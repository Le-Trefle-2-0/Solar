import {apiFetch} from "@/lib/api";

/** Stores one shared setting (the API checks settings.manage). */
export function saveSetting(key: string, value: string) {
    return apiFetch("/v1/admin/settings", {method: "POST", body: JSON.stringify({key, value})});
}
