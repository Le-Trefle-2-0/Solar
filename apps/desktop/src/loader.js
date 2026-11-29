// Waits for the Solar server, then opens it. Shown at start, and by the tray's "Recharger".
(function () {
    // Only inside the app: opened in a browser, the page has no way to reach the server's address
    var tauri = window.__TAURI__;
    var invoke = tauri && tauri.core && tauri.core.invoke;
    var status = document.getElementById('status');
    var tip = document.getElementById('tip');
    var trouble = document.getElementById('trouble');
    var retry = document.getElementById('retry');

    var RETRY_SECONDS = 5;
    var ATTEMPT_TIMEOUT_MS = 8000;
    var TIP_MS = 6000;
    var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    var TIPS = [
        "Fermer la fenêtre ne quitte pas Solar : il reste en arrière-plan pour vous prévenir.",
        "Choisissez les notifications que vous recevez dans Paramètres, onglet Notifications.",
        "Les notifications n'affichent jamais le contenu d'une écoute.",
        "Solar peut se lancer au démarrage de l'ordinateur : activez-le dans Paramètres, onglet Notifications.",
        "Une page ne répond plus ? « Recharger », dans le menu de l'icône Solar, la rouvre.",
        "Un lien solar:// ouvre directement la bonne page dans l'application."
    ];

    // ---- Tips, one after the other, from a random first one ----
    var tipIndex = Math.floor(Math.random() * TIPS.length);
    tip.textContent = TIPS[tipIndex];
    setInterval(function () {
        tipIndex = (tipIndex + 1) % TIPS.length;
        if (reducedMotion) {
            tip.textContent = TIPS[tipIndex];
            return;
        }
        tip.classList.add('fading');
        setTimeout(function () {
            tip.textContent = TIPS[tipIndex];
            tip.classList.remove('fading');
        }, 400);
    }, TIP_MS);

    // ---- Connection ----
    var countdown = null;
    var connecting = false;

    function reachable(url) {
        // Any answer will do: the request only checks that the server is there
        var controller = new AbortController();
        var timeout = setTimeout(function () {
            controller.abort();
        }, ATTEMPT_TIMEOUT_MS);
        return fetch(url + '/', {mode: 'no-cors', cache: 'no-store', signal: controller.signal})
            .then(function () {
                return true;
            }, function () {
                return false;
            })
            .finally(function () {
                clearTimeout(timeout);
            });
    }

    function waitAndRetry() {
        var left = RETRY_SECONDS;
        trouble.hidden = false;
        var tick = function () {
            status.textContent = 'Serveur injoignable. Nouvelle tentative dans ' + left + ' s…';
            if (left-- <= 0) connect();
        };
        tick();
        countdown = setInterval(tick, 1000);
    }

    function connect() {
        clearInterval(countdown);
        if (connecting) return;
        connecting = true;
        status.textContent = 'Connexion au serveur…';
        invoke('server_url').then(function (server) {
            return reachable(server).then(function (ok) {
                if (!ok) throw new Error('unreachable');
                status.textContent = 'Connecté, ouverture de Solar…';
                return invoke('start_path').then(function (path) {
                    location.replace(server + path);
                });
            });
        }).catch(function () {
            connecting = false;
            waitAndRetry();
        });
    }

    if (!invoke) {
        status.textContent = "Cette page s'affiche dans l'application Solar.";
        return;
    }
    retry.addEventListener('click', connect);
    window.addEventListener('online', connect);
    connect();
})();
