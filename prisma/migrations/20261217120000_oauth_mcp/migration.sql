-- CreateTable
CREATE TABLE `oauth_client` (
    `id` VARCHAR(191) NOT NULL,
    `clientId` VARCHAR(255) NOT NULL,
    `clientSecret` TEXT NULL,
    `clientDiscoveryId` TEXT NULL,
    `disabled` BOOLEAN NULL DEFAULT false,
    `skipConsent` BOOLEAN NULL,
    `enableEndSession` BOOLEAN NULL,
    `subjectType` TEXT NULL,
    `scopes` TEXT NULL,
    `clientCredentialsScopes` TEXT NULL,
    `userId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NULL,
    `updatedAt` DATETIME(3) NULL,
    `name` TEXT NULL,
    `uri` TEXT NULL,
    `icon` TEXT NULL,
    `contacts` TEXT NULL,
    `tos` TEXT NULL,
    `policy` TEXT NULL,
    `softwareId` TEXT NULL,
    `softwareVersion` TEXT NULL,
    `softwareStatement` TEXT NULL,
    `redirectUris` TEXT NOT NULL,
    `postLogoutRedirectUris` TEXT NULL,
    `backchannelLogoutUri` TEXT NULL,
    `backchannelLogoutSessionRequired` BOOLEAN NULL,
    `tokenEndpointAuthMethod` TEXT NULL,
    `applicationType` TEXT NULL,
    `jwks` TEXT NULL,
    `jwksUri` TEXT NULL,
    `grantTypes` TEXT NULL,
    `responseTypes` TEXT NULL,
    `requirePKCE` BOOLEAN NULL,
    `dpopBoundAccessTokens` BOOLEAN NULL DEFAULT false,
    `referenceId` TEXT NULL,
    `metadata` TEXT NULL,

    UNIQUE INDEX `oauth_client_clientId_key`(`clientId`),
    INDEX `oauth_client_userId_idx`(`userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `oauth_resource` (
    `id` VARCHAR(191) NOT NULL,
    `identifier` VARCHAR(191) NOT NULL,
    `name` TEXT NOT NULL,
    `accessTokenTtl` INTEGER NULL,
    `refreshTokenTtl` INTEGER NULL,
    `signingAlgorithm` TEXT NULL,
    `signingKeyId` TEXT NULL,
    `allowedScopes` TEXT NULL,
    `customClaims` TEXT NULL,
    `dpopBoundAccessTokensRequired` BOOLEAN NULL DEFAULT false,
    `disabled` BOOLEAN NULL DEFAULT false,
    `createdAt` DATETIME(3) NULL,
    `updatedAt` DATETIME(3) NULL,
    `policyVersion` INTEGER NULL DEFAULT 1,
    `metadata` TEXT NULL,

    UNIQUE INDEX `oauth_resource_identifier_key`(`identifier`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `oauth_client_resource` (
    `id` VARCHAR(191) NOT NULL,
    `clientId` VARCHAR(255) NOT NULL,
    `resourceId` VARCHAR(191) NOT NULL,
    `metadata` TEXT NULL,
    `createdAt` DATETIME(3) NULL,

    INDEX `oauth_client_resource_resourceId_idx`(`resourceId`),
    UNIQUE INDEX `oauth_client_resource_clientId_resourceId_key`(`clientId`, `resourceId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `oauth_refresh_token` (
    `id` VARCHAR(191) NOT NULL,
    `token` VARCHAR(191) NOT NULL,
    `clientId` VARCHAR(255) NOT NULL,
    `sessionId` VARCHAR(191) NULL,
    `userId` VARCHAR(191) NOT NULL,
    `referenceId` TEXT NULL,
    `authorizationCodeId` VARCHAR(191) NULL,
    `resources` TEXT NULL,
    `requestedUserInfoClaims` TEXT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL,
    `revoked` DATETIME(3) NULL,
    `rotatedAt` DATETIME(3) NULL,
    `rotationReplayResponse` TEXT NULL,
    `rotationReplayExpiresAt` DATETIME(3) NULL,
    `authTime` DATETIME(3) NULL,
    `confirmation` TEXT NULL,
    `scopes` TEXT NOT NULL,

    UNIQUE INDEX `oauth_refresh_token_token_key`(`token`),
    INDEX `oauth_refresh_token_clientId_idx`(`clientId`),
    INDEX `oauth_refresh_token_sessionId_idx`(`sessionId`),
    INDEX `oauth_refresh_token_userId_idx`(`userId`),
    INDEX `oauth_refresh_token_authorizationCodeId_idx`(`authorizationCodeId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `oauth_access_token` (
    `id` VARCHAR(191) NOT NULL,
    `token` VARCHAR(191) NULL,
    `clientId` VARCHAR(255) NOT NULL,
    `sessionId` VARCHAR(191) NULL,
    `userId` VARCHAR(191) NULL,
    `referenceId` TEXT NULL,
    `authorizationCodeId` VARCHAR(191) NULL,
    `resources` TEXT NULL,
    `requestedUserInfoClaims` TEXT NULL,
    `refreshId` VARCHAR(191) NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL,
    `revoked` DATETIME(3) NULL,
    `confirmation` TEXT NULL,
    `scopes` TEXT NOT NULL,

    UNIQUE INDEX `oauth_access_token_token_key`(`token`),
    INDEX `oauth_access_token_clientId_idx`(`clientId`),
    INDEX `oauth_access_token_sessionId_idx`(`sessionId`),
    INDEX `oauth_access_token_userId_idx`(`userId`),
    INDEX `oauth_access_token_authorizationCodeId_idx`(`authorizationCodeId`),
    INDEX `oauth_access_token_refreshId_idx`(`refreshId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `oauth_consent` (
    `id` VARCHAR(191) NOT NULL,
    `clientId` VARCHAR(255) NOT NULL,
    `userId` VARCHAR(191) NULL,
    `referenceId` TEXT NULL,
    `resources` TEXT NULL,
    `requestedUserInfoClaims` TEXT NULL,
    `scopes` TEXT NOT NULL,
    `createdAt` DATETIME(3) NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `oauth_consent_clientId_idx`(`clientId`),
    INDEX `oauth_consent_userId_idx`(`userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `oauth_client_assertion` (
    `id` VARCHAR(191) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `oauth_client` ADD CONSTRAINT `oauth_client_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `oauth_client_resource` ADD CONSTRAINT `oauth_client_resource_clientId_fkey` FOREIGN KEY (`clientId`) REFERENCES `oauth_client`(`clientId`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `oauth_client_resource` ADD CONSTRAINT `oauth_client_resource_resourceId_fkey` FOREIGN KEY (`resourceId`) REFERENCES `oauth_resource`(`identifier`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `oauth_refresh_token` ADD CONSTRAINT `oauth_refresh_token_clientId_fkey` FOREIGN KEY (`clientId`) REFERENCES `oauth_client`(`clientId`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `oauth_refresh_token` ADD CONSTRAINT `oauth_refresh_token_sessionId_fkey` FOREIGN KEY (`sessionId`) REFERENCES `session`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `oauth_refresh_token` ADD CONSTRAINT `oauth_refresh_token_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `oauth_access_token` ADD CONSTRAINT `oauth_access_token_clientId_fkey` FOREIGN KEY (`clientId`) REFERENCES `oauth_client`(`clientId`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `oauth_access_token` ADD CONSTRAINT `oauth_access_token_sessionId_fkey` FOREIGN KEY (`sessionId`) REFERENCES `session`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `oauth_access_token` ADD CONSTRAINT `oauth_access_token_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `oauth_access_token` ADD CONSTRAINT `oauth_access_token_refreshId_fkey` FOREIGN KEY (`refreshId`) REFERENCES `oauth_refresh_token`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `oauth_consent` ADD CONSTRAINT `oauth_consent_clientId_fkey` FOREIGN KEY (`clientId`) REFERENCES `oauth_client`(`clientId`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `oauth_consent` ADD CONSTRAINT `oauth_consent_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

