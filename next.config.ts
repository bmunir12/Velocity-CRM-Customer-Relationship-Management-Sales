import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Native / heavy server-only libraries must stay external to the server bundle.
  serverExternalPackages: [
    '@prisma/client',
    'prisma',
    'pdfkit',
    'exceljs',
    'nodemailer',
    '@node-rs/argon2',
    'qrcode',
    'otpauth',
  ],
  poweredByHeader: false,
  reactStrictMode: true,
};

export default nextConfig;
