-- ID cards and criminal records are deleted as soon as they are validated: those validated before
-- this version go now. The validation and its date stay. Documents still to check, or refused, are
-- not touched, nor is a file also used by one of them or by a document volunteers sign.
DELETE `f` FROM `file` AS `f`
WHERE EXISTS (
    SELECT 1 FROM `user` AS `u`
    WHERE (`u`.`idCardFileId` = `f`.`id` AND `u`.`idCardStatus` = 'validated')
       OR (`u`.`casierFileId` = `f`.`id` AND `u`.`casierStatus` = 'validated')
) AND NOT EXISTS (
    SELECT 1 FROM `user` AS `o`
    WHERE (`o`.`idCardFileId` = `f`.`id` AND NOT (`o`.`idCardStatus` <=> 'validated'))
       OR (`o`.`casierFileId` = `f`.`id` AND NOT (`o`.`casierStatus` <=> 'validated'))
) AND NOT EXISTS (
    SELECT 1 FROM `member_document` AS `m` WHERE `m`.`fileId` = `f`.`id`
);

UPDATE `user` SET `idCardFileId` = NULL WHERE `idCardStatus` = 'validated' AND `idCardFileId` IS NOT NULL;
UPDATE `user` SET `casierFileId` = NULL WHERE `casierStatus` = 'validated' AND `casierFileId` IS NOT NULL;
