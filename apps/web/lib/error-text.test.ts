import assert from "node:assert/strict";
import {test} from "node:test";
import {errorText} from "@/lib/error-text";

const api = (status: number, message: string) => Object.assign(new Error(message), {status});

test("codes and English never reach the screen", () => {
    for (const e of [api(400, "invalid_body"), api(404, "User not found"), api(400, "failed to update setting"), new Error("boom"), null, undefined, "x"]) {
        assert.equal(errorText(e, "Le rôle n'a pas pu être enregistré"), "Le rôle n'a pas pu être enregistré.");
    }
    assert.match(errorText(api(500, "Erreur dans la base de données"), "Échec"), /^Échec\. Le serveur/);
    assert.match(errorText(new TypeError("Failed to fetch"), "Échec."), /^Échec\. Vérifiez votre connexion/);
    assert.match(errorText(api(429, "Too Many Requests"), "Échec"), /patientez/);
    assert.match(errorText(api(401, "unauthorized"), "Échec"), /reconnectez-vous/);
    assert.match(errorText(api(403, "forbidden: roles.manage required"), "Échec"), /pas accès/);
});

test("a refusal explained in French is shown as it is", () => {
    assert.equal(errorText(api(400, "Au moins un créneau est requis."), "Échec"), "Au moins un créneau est requis.");
    assert.equal(errorText(api(403, "Votre demande de désinscription attend déjà un·e référent·e."), "Échec"), "Votre demande de désinscription attend déjà un·e référent·e.");
});
