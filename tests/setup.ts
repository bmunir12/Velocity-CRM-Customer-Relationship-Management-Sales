import { testDatabaseUrl } from './env';

// Point every test at the dedicated test database BEFORE any module instantiates Prisma.
process.env.DATABASE_URL = testDatabaseUrl();
(process.env as Record<string, string>).NODE_ENV = 'test';
process.env.APP_URL = process.env.APP_URL || 'http://localhost:3000';
process.env.APP_SECRET = process.env.APP_SECRET || 'velocity-crm-test-secret-0123456789abcdef';
// One-time links may be returned when SMTP is not configured (test environment only).
process.env.ALLOW_DEV_EMAIL_LINKS = 'true';
// Never attempt real SMTP delivery from tests.
process.env.SMTP_HOST = '';
process.env.SMTP_USER = '';
process.env.SMTP_PASS = '';
