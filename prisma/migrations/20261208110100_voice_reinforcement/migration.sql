-- Volunteers say whether they are available for a voice reinforcement (« Renfort vocal »): off
-- until they turn it on; a voice reinforcement only reaches those who may take voice écoutes
ALTER TABLE `notification_preference`
    ADD COLUMN `reinforcementVoice` BOOLEAN NOT NULL DEFAULT false;
