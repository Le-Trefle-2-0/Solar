// Prisma CLI settings (Prisma 7): the database for migrate and studio, where the schema,
// migrations and seed are. The services connect through their own adapter (lib/prisma.ts).
import "dotenv/config";
import {defineConfig} from "prisma/config";

export default defineConfig({
    schema: "prisma/schema.prisma",
    migrations: {
        path: "prisma/migrations",
        seed: "tsx prisma/seed.ts",
    },
    // Not required: prisma generate runs without a database (GitHub's build, npm ci)
    datasource: {url: process.env.DATABASE_URL ?? ""},
});
