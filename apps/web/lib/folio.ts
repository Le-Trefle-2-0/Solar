/**
 * Folio, the association's mascot: a four-leaf clover with round glasses, redrawn as vectors from its emojis
 * (128 × 128, same proportions and colours) so it stays sharp at any size. Plain SVG text, with its own
 * colours: it also serves the pictures of shared links and the page shown when the site's styles are gone.
 */

type Eyes = "open" | "happy" | "closed" | "aside" | "worried";
type Mouth = "smile" | "open" | "small" | "doubt";
/** Each side's arm; "hug": both, in front */
type Arms = {left: "down" | "up"; right: "down" | "up" | "point" | "chin"} | "hug";

type Pose = {eyes: Eyes; mouth: Mouth; arms: Arms; bubble?: "?"; holds?: "heart" | "leaf"};

const POSES = {
    hello: {eyes: "open", mouth: "smile", arms: {left: "up", right: "down"}},
    cheer: {eyes: "happy", mouth: "open", arms: {left: "up", right: "up"}},
    point: {eyes: "happy", mouth: "open", arms: {left: "down", right: "point"}},
    calm: {eyes: "closed", mouth: "smile", arms: "hug"},
    care: {eyes: "happy", mouth: "smile", arms: "hug", holds: "heart"},
    think: {eyes: "aside", mouth: "doubt", arms: {left: "down", right: "chin"}},
    /** A page that cannot be found */
    lost: {eyes: "aside", mouth: "doubt", arms: {left: "down", right: "chin"}, bubble: "?"},
    /** A breakdown: a leaf came off (in French, « feuille » is a page too) */
    broken: {eyes: "worried", mouth: "small", arms: "hug", holds: "leaf"},
} satisfies Record<string, Pose>;

export type FolioPose = keyof typeof POSES;
export const FOLIO_POSES = Object.keys(POSES) as FolioPose[];
export const FOLIO_SIZE = 128;

const LEAF = "#8CC088", LIMB = "#76A572", CHEEK = "#80B27B", GREY = "#72827E", LENS = "#D4E9DC", INK = "#202020", DEEP = "#3A7536";
const HEART = "M0 7C-4.6 3.6-7.6.9-7.6-2.6C-7.6-5.2-5.7-6.8-3.7-6.8C-2-6.8-.7-5.9 0-4.6C.7-5.9 2-6.8 3.7-6.8C5.7-6.8 7.6-5.2 7.6-2.6C7.6.9 4.6 3.6 0 7Z";

/** Mirrored on the face's axis */
const mirror = (svg: string) => `<g transform="matrix(-1 0 0 1 128 0)">${svg}</g>`;
/** The top left leaf: two lobes and the part towards the heart; the three others are its mirrors */
const QUARTER = '<ellipse cx="50.8" cy="35.6" rx="13.2" ry="15.6"/><ellipse cx="37.6" cy="49.2" rx="15.6" ry="13"/><path d="M37.6 33.8H64.2V62.8H37.6Z"/>';
const STEM = `<path d="M67.6 28C69 18 74 11.6 83.4 10.9" fill="none" stroke="${LIMB}" stroke-width="3.4" stroke-linecap="round"/><circle cx="83.4" cy="10.9" r="3.4" fill="${LIMB}"/>`;

const limb = (d: string) => `<path d="${d}" fill="none" stroke="${LIMB}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>`;
const ink = (d: string) => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`;
const dot = (x: number, y: number, r: number) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${INK}"/>`;
const both = (left: string) => left + mirror(left);

const ARM_UP = limb("M12.5 44C15 54 21.5 62 31 65.5");
const ARM_DOWN = limb("M25 68C21 74 19 81 19.5 88.5");

const EYES: Record<Eyes, string> = {
    open: both(dot(49.8, 61.7, 2.2)),
    happy: both(ink("M45.7 62.4Q49.8 57.2 53.9 62.4")),
    closed: both(ink("M45.3 60.7Q49.8 65 54.3 60.7")),
    aside: dot(53, 58.8, 2.2) + dot(81.4, 58.8, 2.2) + ink("M73.9 54.9Q78 52.7 82.4 54.3"),
    worried: both(dot(49.8, 61.7, 2.2) + ink("M44.6 57.9L54.2 54.2")),
};

const MOUTHS: Record<Mouth, string> = {
    smile: ink("M58.6 79Q64 83.9 69.4 79"),
    open: `<path d="M59.2 78H68.8C68.5 80.8 66.5 82.4 64 82.4S59.5 80.8 59.2 78Z" fill="${INK}"/>`,
    small: ink("M60.8 79Q64 81.6 67.2 79"),
    doubt: ink("M61 81L67.2 79.6"),
};

export function folioSvg(name: FolioPose, {bubble: bubbleFill = "#F6F6F6"} = {}): string {
    const pose: Pose = POSES[name];
    const {arms} = pose;
    const behind = arms === "hug" ? "" : (arms.left === "up" ? ARM_UP : ARM_DOWN)
        + (arms.right === "up" ? mirror(ARM_UP) : arms.right === "point" ? limb("M98 65.5C107 65 114 63 121.5 59.5")
            : arms.right === "down" ? mirror(ARM_DOWN) : "");
    const front = arms === "hug" ? both(limb("M34 76C38.5 85.5 45.5 91 55.5 90.8"))
        : arms.right === "chin" ? limb("M94 75.5C93.5 85 86 88.8 75 86.3") + `<circle cx="74.6" cy="86.2" r="3" fill="${LIMB}"/>` : "";
    const lens = `<circle cx="49.8" cy="60.7" r="12.4" fill="${LENS}" stroke="${GREY}" stroke-width="2.6"/>`;

    return behind
        + both(`<path d="M54.9 99L54.2 112" stroke="${LIMB}" stroke-width="3.4"/><ellipse cx="51" cy="114" rx="7.5" ry="3.6" fill="${GREY}"/>`)
        + STEM
        + `<g fill="${LEAF}">${both(QUARTER)}<g transform="matrix(1 0 0 -1 0 124.8)">${both(QUARTER)}</g></g>`
        + both(`<circle cx="40.6" cy="75" r="4.7" fill="${CHEEK}"/>`)
        + both(lens) + `<path d="M61.9 60.7H66.1" stroke="${GREY}" stroke-width="2.6"/>`
        + ['M56.6 53.5L53.8 57.3', 'M85 53.5L82.2 57.3'].map(d => `<path d="${d}" stroke="#F0F5F1" stroke-width="1" stroke-linecap="round"/>`).join("")
        + EYES[pose.eyes] + MOUTHS[pose.mouth] + front
        + (pose.holds === "heart" ? `<path transform="translate(64 95)" d="${HEART}" fill="#F6F6F6"/>` : "")
        // A clover's leaf is heart-shaped: the same, in a deeper green to stand out from the body
        + (pose.holds === "leaf" ? `<g transform="translate(64 93) rotate(-14)"><path d="M0 7Q.4 11.5 3.4 13.6" fill="none" stroke="${DEEP}" stroke-width="2.2" stroke-linecap="round"/><path d="${HEART}" transform="scale(1.35)" fill="${DEEP}"/><path d="M0 7V-1" stroke="${LEAF}" stroke-width="1.1" stroke-linecap="round"/></g>` : "")
        + (pose.bubble ? `<path d="M29 31L36 43L22 35Z" fill="${bubbleFill}"/><circle cx="18.6" cy="21.3" r="14.7" fill="${bubbleFill}"/>`
            + `<path d="M14.4 17.6C14.4 11.5 23.2 11.7 23.2 17.3C23.2 20.9 18.8 20.8 18.8 24.5" fill="none" stroke="${GREY}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="18.8" cy="29" r="1.5" fill="${GREY}"/>` : "");
}
