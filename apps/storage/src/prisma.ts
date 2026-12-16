import {PrismaClient} from '../../../generated/prisma/index.js'
import {PrismaMariaDb} from '@prisma/adapter-mariadb'

// Prisma 7 connects through a driver adapter. Without DATABASE_URL (tests, a build without a
// database) the client still loads, as before, and only a query fails
const databaseUrl = process.env.DATABASE_URL
const adapter = databaseUrl ? new PrismaMariaDb(databaseUrl) : ({
    provider: 'mysql',
    adapterName: '@prisma/adapter-mariadb',
    connect: () => Promise.reject(new Error('DATABASE_URL is not set')),
} as unknown as PrismaMariaDb)

const prisma = new PrismaClient({adapter})

export {prisma}
