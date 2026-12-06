-- Support in a voice écoute: the volunteer in the call asks for it, a manager on duty or the head
-- of the listening department listens in silently. When it was asked, cleared when withdrawn or
-- when the call ends.
ALTER TABLE `ticket` ADD COLUMN `voiceSupportAt` DATETIME(3) NULL;

-- Listening in on any call that asks for support, on duty or not: the head of the listening
-- department (by default every permission but admin.sudo and system.debug). Managers on duty may
-- always do it during their permanence. Rows with invalid JSON are left untouched.
UPDATE `role` SET `permissions` = JSON_ARRAY_APPEND(`permissions`, '$', 'tickets.voice_support')
WHERE JSON_VALID(`permissions`)
  AND NOT JSON_CONTAINS(`permissions`, '"tickets.voice_support"')
  AND `name` = 'Responsable pôle écoutes';
