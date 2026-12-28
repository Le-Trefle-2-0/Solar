"use client";

import {Clover} from "@/components/errors/clover";

const CSS = `
:root { color-scheme: light dark; --bg: #f6f6f6; --text: #202020; --soft: #525252; }
@media (prefers-color-scheme: dark) { :root { --bg: #202020; --text: #f6f6f6; --soft: #bdbdbd; } }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: var(--bg); color: var(--text);
    font: 16px/1.6 system-ui, -apple-system, "Segoe UI", sans-serif; }
main { max-width: 34rem; padding: 2rem 1.5rem; }
h1 { font-size: 2rem; line-height: 1.15; margin: 1.5rem 0 .75rem; }
p { color: var(--soft); margin: 0 0 1.5rem; }
a { color: var(--text); font-weight: 600; }
button { font: inherit; font-weight: 600; padding: .6rem 1.2rem; border: 0; border-radius: .5rem; background: #8cc088; color: #202020; cursor: pointer; }
button:focus-visible, a:focus-visible { outline: 3px solid currentColor; outline-offset: 3px; }
`;

/**
 * The last resort: the site's own frame broke (app/layout.tsx), so nothing of it can be used here, neither its
 * styles nor its fonts.
 */
export default function GlobalError() {
    return (
        <html lang="fr">
        <body>
        <title>Le site ne répond pas | Le Trèfle 2.0</title>
        <style dangerouslySetInnerHTML={{__html: CSS}}/>
        <main>
            <Clover state="loose" width={150}/>
            <h1>Le site n&apos;a pas pu s&apos;afficher</h1>
            <p>Le problème vient de notre côté, pas de votre appareil. Rechargez la page dans une minute.</p>
            <p><button type="button" onClick={() => window.location.reload()}>Recharger la page</button></p>
            <p>
                Besoin de parler tout de suite ? Le <a href="tel:3114">3114</a> (prévention du suicide) répond jour et
                nuit, gratuitement. En cas de danger, appelez le <a href="tel:112">112</a>.
            </p>
        </main>
        </body>
        </html>
    );
}
