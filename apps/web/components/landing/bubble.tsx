import {cn} from "@/lib/utils";

const COLORS = {
    /** The brand green: the only colour of these patches, but by Discord */
    green: "home-bubble-green",
    /** Discord's blurple, only by the Discord section */
    discord: "home-bubble-discord",
} as const;

/**
 * A small, soft patch of colour behind a section of the home page: a few of them, discreet, only so that the
 * background is not plain white, not to fill it. Drawn as a radial gradient (see .home-bubble in globals.css) rather
 * than a blurred disc, whose edge showed as a faint grey ring. Its section paints no background of its own and only
 * clips sideways (overflow-x-clip): the patch fades out over the sections above and below it, without a line where a
 * section starts. Place it with className (position and size).
 */
export function Bubble({color, className}: { color: keyof typeof COLORS; className?: string }) {
    return <div aria-hidden className={cn("home-bubble pointer-events-none absolute -z-10", COLORS[color], className)}/>;
}
