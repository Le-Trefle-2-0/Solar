-- Emptying a chat channel at once (#330): a new permission for admins and managers.
-- Admins hold it through admin.sudo. Managers are the roles that run the planning
-- (permanence.close: "Responsable pôle écoutes", "Référent Bénévole Écoutant" by default)
-- and the older "manager" role. Rows with invalid JSON are left untouched.
UPDATE `role` SET `permissions` = JSON_ARRAY_APPEND(`permissions`, '$', 'messages.purge_channel')
WHERE JSON_VALID(`permissions`)
  AND NOT JSON_CONTAINS(`permissions`, '"messages.purge_channel"')
  AND (JSON_CONTAINS(`permissions`, '"permanence.close"') OR `name` = 'manager');
