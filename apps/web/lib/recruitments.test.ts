import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
    applicantOf, awaitsAnswer, compareRecruitments, DEFAULT_STAGES, fillTemplate, handlesApplications, newStageId, openingWarning,
    publicStatus, removedStagesInUse, templatesOf,
    stageOf, stagesOf, stagesSchema, waitingLabel,
} from './recruitments';

test('waiting people: none, one, several', () => {
    assert.equal(waitingLabel(0), "Personne n'attend l'ouverture");
    assert.equal(waitingLabel(1), "1 personne attend l'ouverture");
    assert.equal(waitingLabel(12), "12 personnes attendent l'ouverture");
});

test('opening warning: says how many reminder e-mails will go out', () => {
    assert.match(openingWarning(0), /aucun e-mail/);
    assert.match(openingWarning(1), /^1 personne .* recevra aussitôt un e-mail/);
    assert.match(openingWarning(3), /^3 personnes .* recevront aussitôt un e-mail/);
});

test('recruitments: open ones first, closed ones after, each in the chosen order', () => {
    const list = [
        {id: 'a', enabled: false, order: 0},
        {id: 'b', enabled: true, order: 2},
        {id: 'c', enabled: true, order: 1},
        {id: 'd', enabled: false, order: -1},
    ];
    assert.deepEqual([...list].sort(compareRecruitments).map(r => r.id), ['c', 'b', 'd', 'a']);
});

test('stages: received first and only once, a way to retain and one to decline, distinct ids', () => {
    assert.ok(stagesSchema.safeParse(DEFAULT_STAGES).success);
    const [received, review, , accepted, rejected] = DEFAULT_STAGES;
    assert.ok(!stagesSchema.safeParse([review, received, accepted, rejected]).success, 'received not first');
    assert.ok(!stagesSchema.safeParse([received, {...received, id: 'again'}, accepted, rejected]).success, 'received twice');
    assert.ok(!stagesSchema.safeParse([received, review, rejected]).success, 'no way to retain');
    assert.ok(!stagesSchema.safeParse([received, review, accepted]).success, 'no way to decline');
    assert.ok(!stagesSchema.safeParse([received, review, {...review, label: 'Autre'}, accepted, rejected]).success, 'same id');
});

test('stages: those stored, or the default ones when none or unreadable', () => {
    assert.deepEqual(stagesOf(null), DEFAULT_STAGES);
    assert.deepEqual(stagesOf([{id: 'x'}]), DEFAULT_STAGES);
    const custom = [DEFAULT_STAGES[0], {id: 'call', label: 'Appel', kind: 'review' as const}, DEFAULT_STAGES[3], DEFAULT_STAGES[4]];
    assert.deepEqual(stagesOf(custom), custom);
});

test('a new stage id: from its name, without accents, never taken', () => {
    assert.equal(newStageId('Mise en situation', []), 'mise-en-situation');
    assert.equal(newStageId('Étude', ['etude']), 'etude-2');
    assert.equal(newStageId('!!!', []), 'etape');
});

test('an application whose stage was removed keeps it, shown as removed', () => {
    assert.equal(stageOf(DEFAULT_STAGES, 'review').label, 'En étude');
    assert.equal(stageOf(DEFAULT_STAGES, 'gone').label, 'Étape supprimée');
});

test('a stage holding applications cannot be removed', () => {
    const after = DEFAULT_STAGES.filter(s => s.id !== 'review' && s.id !== 'interview');
    assert.deepEqual(removedStagesInUse(DEFAULT_STAGES, after, {review: 2}).map(s => s.id), ['review']);
    assert.deepEqual(removedStagesInUse(DEFAULT_STAGES, after, {}), []);
});

test('the applicant: name and e-mail from the usual fields, an invalid e-mail left out', () => {
    assert.deepEqual(applicantOf({firstName: ' Léa ', lastName: 'Martin', email: 'lea@example.org'}),
        {firstName: 'Léa', lastName: 'Martin', email: 'lea@example.org'});
    assert.equal(applicantOf({email: 'pas une adresse'}).email, null);
    assert.deepEqual(applicantOf(null), {firstName: '', lastName: '', email: null});
});

test('who handles applications: managers all of them, recruiters only their recruitments', () => {
    assert.ok(handlesApplications(['recruitments.manage'], 'u1', []));
    assert.ok(handlesApplications(['admin.sudo'], 'u1', []));
    assert.ok(handlesApplications(['recruitments.review'], 'u1', ['u1']));
    assert.ok(!handlesApplications(['recruitments.review'], 'u1', ['u2']));
    assert.ok(!handlesApplications([], 'u1', ['u1']), 'a recruiter who lost the permission');
});

test('templates: the person’s name and the recruitment filled in, empty ones dropped', () => {
    assert.equal(fillTemplate('Bonjour {prenom} {nom}, « {recrutement} » {autre}', {firstName: 'Léa', lastName: 'Martin', recruitment: 'Écoutant·e'}),
        'Bonjour Léa Martin, « Écoutant·e » {autre}');
    assert.deepEqual(templatesOf({review: 'Bonjour', accepted: '  '}), {review: 'Bonjour'});
    assert.deepEqual(templatesOf('pas un objet'), {});
});

test('what the person sees: a decision only once someone has written to them since', () => {
    const t = (min: number) => new Date(Date.UTC(2026, 0, 1, 10, min));
    const moved = [{kind: 'stage', toStage: 'rejected', createdAt: t(5)}];
    assert.equal(publicStatus(DEFAULT_STAGES, 'new', [], false).label, 'Reçue');
    assert.equal(publicStatus(DEFAULT_STAGES, 'interview', [], false).label, 'Entretien');
    assert.equal(publicStatus(DEFAULT_STAGES, 'rejected', moved, false).label, "En cours d'étude");
    assert.equal(publicStatus(DEFAULT_STAGES, 'rejected', [{kind: 'message_out', createdAt: t(1)}, ...moved], false).label, "En cours d'étude", 'a message before the decision');
    assert.equal(publicStatus(DEFAULT_STAGES, 'rejected', [...moved, {kind: 'message_out', createdAt: t(6)}], false).label, 'Non retenue');
    assert.equal(publicStatus(DEFAULT_STAGES, 'accepted', [{kind: 'stage', toStage: 'accepted', createdAt: t(5)}, {kind: 'message_out', createdAt: t(6)}], false).label, 'Retenue');
    assert.equal(publicStatus(DEFAULT_STAGES, 'accepted', [], true).label, 'Candidature retirée');
});

test('a message waits for an answer when the person wrote last', () => {
    const t = (min: number) => new Date(Date.UTC(2026, 0, 1, 10, min));
    assert.ok(!awaitsAnswer([]));
    assert.ok(awaitsAnswer([{kind: 'message_out', createdAt: t(1)}, {kind: 'message_in', createdAt: t(2)}]));
    assert.ok(!awaitsAnswer([{kind: 'message_in', createdAt: t(1)}, {kind: 'note', createdAt: t(3)}, {kind: 'message_out', createdAt: t(2)}]));
});
