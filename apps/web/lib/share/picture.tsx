/**
 * The picture of a shared link: a few words and Folio, the mascot, at work, 1200 × 630 (the size
 * every app expects). The scene is SVG text; only the words are laid out, by next/og.
 */

import {readFile} from "node:fs/promises";
import {join} from "node:path";
import {ImageResponse} from "next/og";
import {CLOVER_PATH} from "@/lib/clover-path";
import {folioSvg, type FolioPose} from "@/lib/folio";
import {SHARE_ICONS, type ShareIcon} from "@/lib/share/icons";
import type {ShareArt} from "@/lib/share/pages";

export const PICTURE_SIZE = {width: 1200, height: 630};

const GREEN = "#8CC088", INK = "#202020", PAPER = "#F6F6F6";

/** Background, large shapes behind the scene, and words */
const COLOURS: Record<ShareArt, {bg: string; shade: string; text: string}> = {
    listen: {bg: "#1F4A37", shade: "#28594380", text: PAPER},
    team: {bg: "#F4C95D", shade: "#F9D67B", text: INK},
    heart: {bg: "#F3B8A8", shade: "#F8CABE", text: INK},
    bag: {bg: "#A9D3DE", shade: "#BDDEE7", text: INK},
    question: {bg: "#4A3F7A", shade: "#574B8C", text: PAPER},
    document: {bg: "#D9DFD3", shade: "#E5EAE0", text: INK},
    lock: {bg: "#24406B", shade: "#2E4D7D", text: PAPER},
    partners: {bg: "#CFE5CC", shade: "#DDEEDB", text: INK},
    letter: {bg: "#F0A868", shade: "#F5B980", text: INK},
    phone: {bg: "#17565C", shade: "#20656C", text: PAPER},
    solar: {bg: INK, shade: "#2B2B2B", text: PAPER},
};

/** Folio, `size` wide, the middle of the body at (x, y) */
const folio = (pose: FolioPose, x: number, y: number, size: number, turn = 0) =>
    `<g transform="translate(${x} ${y}) rotate(${turn}) scale(${size / 128}) translate(-64 -62.4)">${folioSvg(pose)}</g>`;

const bubble = (x: number, y: number, w: number, h: number, fill: string, tail: "left" | "right") => {
    const inset = Math.min(w, h) / 2.6 + 12;
    const tx = tail === "left" ? x + inset : x + w - inset, d = tail === "left" ? -34 : 34;
    return `<path d="M${tx - 22} ${y + h - 4}L${tx + d} ${y + h + 42}L${tx + 22} ${y + h - 4}Z" fill="${fill}"/><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${Math.min(w, h) / 2.6}" fill="${fill}"/>`;
};
const heart = (x: number, y: number, size: number, fill: string, turn = 0) =>
    `<path transform="translate(${x} ${y}) rotate(${turn}) scale(${size / 100}) translate(-50 -50)" d="M50 92C20 68 4 50 4 30C4 14 16 6 28 6C38 6 46 12 50 20C54 12 62 6 72 6C84 6 96 14 96 30C96 50 80 68 50 92Z" fill="${fill}"/>`;
const icon = (name: ShareIcon, x: number, y: number, size: number, stroke: string) =>
    `<g transform="translate(${x - size / 2} ${y - size / 2}) scale(${size / 24})" fill="none" stroke="${stroke}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${SHARE_ICONS[name]}</g>`;
const line = (x: number, y: number, w: number, fill: string, h = 16) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="${fill}"/>`;

const SCENES: Record<ShareArt, (page: {icon?: ShareIcon; logo?: string}) => string> = {
    listen: () => bubble(925, 60, 210, 128, PAPER, "left")
        + [0, 1, 2].map(i => `<circle cx="${980 + i * 50}" cy="124" r="13" fill="#1F4A37"/>`).join("")
        + folio("care", 880, 372, 440, -4) + heart(1118, 330, 74, "#F3B8A8", 14),
    team: () => folio("hello", 722, 250, 250, -6) + folio("cheer", 1080, 240, 250, 6) + folio("point", 900, 400, 380),
    heart: () => heart(905, 345, 440, "#C8452F", -6) + folio("cheer", 905, 330, 330, -4)
        + heart(1130, 130, 70, "#C8452F", 16) + heart(690, 525, 50, "#C8452F", -18),
    bag: () => folio("cheer", 905, 214, 350)
        // Folio looks out of the bag, whose front hides the feet
        + `<path d="M735 296h340l30 250a26 26 0 0 1-26 28H731a26 26 0 0 1-26-28Z" fill="${PAPER}"/>
        <path d="M842 352a63 63 0 0 0 126 0" fill="none" stroke="${INK}" stroke-width="14" stroke-linecap="round"/>
        <circle cx="842" cy="348" r="11" fill="${INK}"/><circle cx="968" cy="348" r="11" fill="${INK}"/>`,
    question: () => bubble(905, 60, 230, 220, PAPER, "left")
        + `<g transform="translate(1020 172) scale(.62) translate(-906 -268)"><path d="M868 212a53 53 0 1 1 76 48c-18 9-24 19-24 38" fill="none" stroke="#4A3F7A" stroke-width="32" stroke-linecap="round"/><circle cx="920" cy="354" r="20" fill="#4A3F7A"/></g>`
        + folio("think", 840, 384, 430, -4),
    document: () => `<g transform="rotate(5 905 320)"><path d="M757 92h222l74 74v368a22 22 0 0 1-22 22H757a22 22 0 0 1-22-22V114a22 22 0 0 1 22-22Z" fill="${PAPER}"/><path d="M979 92l74 74h-52a22 22 0 0 1-22-22Z" fill="#AEB9A5"/>`
        + line(778, 166, 150, INK, 20) + [226, 266, 306, 346].map((y, i) => line(778, y, [232, 214, 232, 130][i], "#C3CCBC")).join("") + "</g>"
        + folio("hello", 1060, 440, 300, 4),
    lock: () => `<path d="M812 300V222a93 93 0 0 1 186 0v78" fill="none" stroke="#AFC1DC" stroke-width="34"/><rect x="725" y="282" width="360" height="286" rx="44" fill="#F4C95D"/>` + folio("calm", 905, 432, 290),
    partners: ({logo}) => logo
        ? `<rect x="720" y="112" width="360" height="300" rx="44" fill="#FFFFFF"/><image href="${logo}" x="765" y="152" width="270" height="220" preserveAspectRatio="xMidYMid meet"/>` + folio("cheer", 1070, 440, 280, 6)
        : folio("hello", 780, 370, 330, -4) + folio("cheer", 1036, 340, 330, 4) + heart(905, 130, 80, "#C8452F"),
    letter: () => `<rect x="706" y="222" width="400" height="300" rx="28" fill="${PAPER}"/>` + folio("cheer", 905, 292, 350, -4)
        + `<path d="M706 262L906 412L1106 262V494a28 28 0 0 1-28 28H734a28 28 0 0 1-28-28Z" fill="#FFFFFF"/><path d="M716 512L872 386M1096 512L940 386" stroke="#E4DCD2" stroke-width="8" stroke-linecap="round"/>`,
    phone: () => `<rect x="775" y="62" width="262" height="506" rx="46" fill="${INK}"/><rect x="791" y="78" width="230" height="474" rx="32" fill="#CFE5CC"/>` + folio("hello", 906, 250, 220)
        + `<circle cx="906" cy="446" r="44" fill="#3A7536"/><path d="M888 430c0 22 14 36 36 36l6-14-13-8-6 5c-5-2-8-5-10-10l5-6-8-13Z" fill="${PAPER}"/>
        <path d="M738 190q-34 62 0 124M694 158q-52 94 0 188M1074 190q34 62 0 124M1118 158q52 94 0 188" fill="none" stroke="${GREEN}" stroke-width="14" stroke-linecap="round"/>`,
    solar: ({icon: name = "home"}) => `<circle cx="900" cy="322" r="196" fill="none" stroke="${PAPER}" stroke-width="26"/><circle cx="1038" cy="184" r="66" fill="${INK}"/><circle cx="1038" cy="184" r="42" fill="#F4C95D"/>`
        + `<circle cx="900" cy="322" r="132" fill="${GREEN}"/>` + icon(name, 900, 322, 136, INK),
};

function scene(art: ShareArt, page: {icon?: ShareIcon; logo?: string}) {
    const {bg, shade} = COLOURS[art];
    return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630"><rect width="1200" height="630" fill="${bg}"/>`
        // The association's clover, far larger than the picture: its leaves give the background its curves
        + `<path transform="translate(905 345) rotate(14) scale(9) translate(-50 -49)" d="${CLOVER_PATH}" fill="${shade}"/>` + SCENES[art](page) + "</svg>";
}

const dataUri = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;

const font = (weight: 600 | 700) => readFile(join(process.cwd(), "lib/share/fonts", `barlow-condensed-latin-${weight}-normal.woff`));

/** Smaller as the words get longer, to stay within the left half; one with its own line break keeps each line whole */
const headlineSize = (text: string) => text.includes("\n") ? 92 : text.length <= 22 ? 124 : text.length <= 38 ? 108 : text.length <= 60 ? 84 : 66;

export async function sharePicture({headline, art, icon: name, logo}: {headline: string; art: ShareArt; icon?: ShareIcon; logo?: string}) {
    const {text} = COLOURS[art];
    const [semibold, bold] = await Promise.all([font(600), font(700)]);
    const mark = `<svg xmlns="http://www.w3.org/2000/svg" width="112" height="112" viewBox="0 0 100 100"><path d="${CLOVER_PATH}" fill="${text === INK ? "#3A7536" : GREEN}"/></svg>`;
    return new ImageResponse(
        (
            <div style={{width: "100%", height: "100%", display: "flex", position: "relative", fontFamily: "Barlow Condensed", color: text}}>
                {/* eslint-disable-next-line @next/next/no-img-element -- drawn by next/og, never sent as a page */}
                <img src={dataUri(scene(art, {icon: name, logo}))} width={1200} height={630} alt="" style={{position: "absolute", top: 0, left: 0}}/>
                <div style={{display: "flex", flexDirection: "column", justifyContent: "space-between", width: 660, height: "100%", padding: "64px 0 56px 72px"}}>
                    <div style={{display: "flex", fontWeight: 700, fontSize: headlineSize(headline), lineHeight: 0.98, whiteSpace: "pre-wrap", letterSpacing: "-0.015em", maxWidth: 570}}>
                        {/* French puts a space before these marks: never alone on the next line */}
                        {headline.replace(/ ([?!:;»])/g, "\u00a0$1")}
                    </div>
                    <div style={{display: "flex", alignItems: "center", gap: 16, fontWeight: 600, fontSize: 40}}>
                        {/* eslint-disable-next-line @next/next/no-img-element -- same */}
                        <img src={dataUri(mark)} width={52} height={52} alt=""/>
                        {art === "solar" ? "Solar, par Le Trèfle 2.0" : "Le Trèfle 2.0"}
                    </div>
                </div>
            </div>
        ),
        {
            ...PICTURE_SIZE,
            fonts: [
                {name: "Barlow Condensed", data: semibold, weight: 600, style: "normal"},
                {name: "Barlow Condensed", data: bold, weight: 700, style: "normal"},
            ],
        },
    );
}
