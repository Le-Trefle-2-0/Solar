import {useId} from "react";

/**
 * Solar's symbol (public/solar/solar-symbole-couleur.svg and -negatif.svg), drawn in the page
 * itself: it shows without the server, such as on the reconnection screen once the server is down.
 * Its ring follows the theme: grey on light, near white on dark.
 */
export function SolarSymbol({className, title = "Solar"}: {className?: string; title?: string}) {
    const mask = useId();
    return (
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" className={className} role="img" aria-label={title}>
            <mask id={mask} maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
                <rect width="100" height="100" fill="#fff"/>
                <circle cx="74.04" cy="25.96" r="11.5" fill="#000"/>
            </mask>
            <circle cx="50" cy="50" r="34" fill="none" strokeWidth="6" mask={`url(#${mask})`}
                    className="stroke-[#72827E] dark:stroke-[#F6F6F6]"/>
            <path transform="translate(33 33) scale(0.34)" fill="#8CC088"
                  d="M70.6 95.7 L67.2 95.8 L65.4 95.5 L60.9 93.6 L55.5 89.7 L49.7 84.2 L48.8 84.6 L44.0 89.5 L38.0 94.0 L35.3 95.2 L32.8 95.8 L29.4 95.8 L27.9 95.5 L25.6 94.2 L23.6 91.9 L20.3 85.4 L18.7 83.1 L16.7 80.9 L12.4 77.7 L7.6 75.6 L5.8 74.4 L4.2 72.8 L2.9 70.8 L2.2 68.8 L2.2 66.3 L2.7 63.6 L4.0 60.7 L8.2 54.8 L13.6 49.7 L14.2 48.8 L13.6 47.9 L8.3 43.0 L4.2 37.5 L2.9 34.8 L2.2 32.1 L2.2 29.2 L2.7 27.2 L3.5 25.8 L5.8 23.6 L7.6 22.5 L12.8 20.2 L16.5 17.5 L19.8 13.9 L24.4 5.6 L25.6 4.5 L27.9 3.1 L30.1 2.4 L32.1 2.4 L35.1 2.9 L37.8 4.0 L40.8 5.8 L44.3 8.5 L49.7 13.8 L50.3 14.2 L51.2 13.6 L55.7 8.9 L61.8 4.4 L64.9 3.0 L67.9 2.4 L70.1 2.4 L72.1 2.8 L74.2 4.0 L76.3 6.3 L79.7 13.0 L83.0 17.3 L87.0 20.3 L93.9 23.8 L95.8 25.6 L97.0 27.4 L97.8 31.0 L97.3 34.2 L96.2 37.1 L92.9 42.0 L90.6 44.7 L86.2 48.8 L85.8 49.7 L91.9 55.6 L95.7 60.8 L96.9 63.1 L97.6 65.6 L97.9 68.1 L97.3 70.8 L96.4 72.5 L94.2 74.6 L86.5 78.5 L83.6 80.6 L80.2 84.3 L78.8 86.5 L76.8 90.8 L75.5 92.7 L73.5 94.4 L70.6 95.7Z"/>
            <circle cx="74.04" cy="25.96" r="9" fill="#9BD2D2"/>
        </svg>
    );
}
