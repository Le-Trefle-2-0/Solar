/**
 * The public status page (#346): whether Solar works, maintenances and past outages. Its address
 * comes from NEXT_PUBLIC_STATUS_URL (read when the site is built); without it, no link shows.
 */
export const STATUS_PAGE_URL: string | null = process.env.NEXT_PUBLIC_STATUS_URL?.trim() || null;
