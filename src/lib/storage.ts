import 'server-only';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';

/**
 * Attachment storage abstraction.
 *
 *  - "local" (default): files are stored under STORAGE_LOCAL_DIR (default ./storage/uploads).
 *  - "s3": any S3-compatible object store (AWS S3, Cloudflare R2, MinIO, Wasabi…) using
 *    SigV4-signed requests built with node:crypto. Configure S3_ENDPOINT, S3_REGION,
 *    S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY. Path-style addressing is used,
 *    which works with MinIO, R2 and AWS.
 */

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export const ALLOWED_UPLOAD_TYPES: Record<string, string[]> = {
  'application/pdf': ['.pdf'],
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/gif': ['.gif'],
  'image/webp': ['.webp'],
  'text/plain': ['.txt'],
  'text/csv': ['.csv'],
  'application/csv': ['.csv'],
  'application/vnd.ms-excel': ['.xls'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
  'application/msword': ['.doc'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['.pptx'],
  'application/zip': ['.zip'],
};

export function isStorageS3(): boolean {
  return (process.env.STORAGE_DRIVER || 'local').toLowerCase() === 's3';
}

export function isStorageConfigured(): boolean {
  if (!isStorageS3()) return true;
  return Boolean(process.env.S3_ENDPOINT && process.env.S3_BUCKET && process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY);
}

function localRoot(): string {
  return resolve(process.cwd(), process.env.STORAGE_LOCAL_DIR || './storage/uploads');
}

function safeKey(key: string): string {
  const cleaned = key.replace(/\\/g, '/').replace(/\.\./g, '').replace(/^\/+/, '');
  if (!cleaned || !/^[a-zA-Z0-9/_.-]+$/.test(cleaned)) throw new Error('Invalid storage key');
  return cleaned;
}

export function validateUpload(fileName: string, mimeType: string, size: number): string | null {
  if (!fileName || fileName.length > 255) return 'File name is invalid or too long.';
  if (size <= 0) return 'The file is empty.';
  if (size > MAX_UPLOAD_BYTES) return 'Files must be 10 MB or smaller.';
  const lower = fileName.toLowerCase();
  if (lower.includes('\0') || /[<>:"|?*]/.test(lower)) return 'File name contains unsupported characters.';
  const allowedExts = ALLOWED_UPLOAD_TYPES[mimeType];
  if (!allowedExts) return `File type "${mimeType || 'unknown'}" is not allowed.`;
  const ext = extname(lower);
  if (!allowedExts.includes(ext)) return 'The file extension does not match its content type.';
  return null;
}

export async function putObject(params: {
  organizationId: string;
  fileName: string;
  mimeType: string;
  body: Buffer;
}): Promise<{ storageKey: string; size: number }> {
  const ext = extname(params.fileName.toLowerCase()).replace(/[^a-z0-9.]/g, '') || '.bin';
  const storageKey = `${params.organizationId}/${randomUUID()}${ext}`;
  if (isStorageS3()) {
    if (!isStorageConfigured()) throw new Error('S3 storage is selected but not configured. Set S3_* environment variables.');
    await s3Fetch('PUT', storageKey, params.body, params.mimeType);
  } else {
    const target = join(localRoot(), safeKey(storageKey));
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, params.body);
  }
  return { storageKey, size: params.body.length };
}

export async function getObject(storageKey: string): Promise<Buffer> {
  if (isStorageS3()) {
    const res = await s3Fetch('GET', storageKey);
    const ab = await res.arrayBuffer();
    return Buffer.from(ab);
  }
  return readFile(join(localRoot(), safeKey(storageKey)));
}

export async function removeObject(storageKey: string): Promise<void> {
  try {
    if (isStorageS3()) {
      await s3Fetch('DELETE', storageKey);
    } else {
      await rm(join(localRoot(), safeKey(storageKey)), { force: true });
    }
  } catch (err) {
    console.error(JSON.stringify({ level: 'warn', scope: 'storage', message: 'Failed to delete object', key: storageKey, error: String(err) }));
  }
}

// ---------------------------------------------------------------------------
// Minimal S3-compatible client (path-style, SigV4)
// ---------------------------------------------------------------------------

function hmac(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data).digest();
}

function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function s3Url(key: string): { url: URL; canonicalUri: string; host: string } {
  const endpoint = new URL(process.env.S3_ENDPOINT!);
  const bucket = process.env.S3_BUCKET!;
  const basePath = endpoint.pathname.replace(/\/+$/, '');
  const canonicalUri = `${basePath}/${bucket}/${key.split('/').map(encodeURIComponent).join('/')}`;
  const url = new URL(endpoint.origin);
  url.pathname = canonicalUri;
  return { url, canonicalUri, host: endpoint.host };
}

async function s3Fetch(method: 'PUT' | 'GET' | 'DELETE', key: string, body?: Buffer, contentType?: string): Promise<Response> {
  const region = process.env.S3_REGION || 'us-east-1';
  const accessKey = process.env.S3_ACCESS_KEY_ID!;
  const secretKey = process.env.S3_SECRET_ACCESS_KEY!;
  const { url, canonicalUri, host } = s3Url(key);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(body ?? Buffer.alloc(0));

  const headers: Record<string, string> = {
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (contentType) headers['content-type'] = contentType;

  const sortedHeaderKeys = Object.keys(headers).sort();
  const canonicalHeaders = sortedHeaderKeys.map((k) => `${k}:${headers[k].trim()}\n`).join('');
  const signedHeaders = sortedHeaderKeys.join(';');
  const canonicalRequest = [method, canonicalUri, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const scope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n');
  const kDate = hmac(`AWS4${secretKey}`, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, 's3');
  const kSigning = hmac(kService, 'aws4_request');
  const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  const fetchHeaders: Record<string, string> = {
    ...headers,
    authorization: `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
  delete fetchHeaders.host;

  const res = await fetch(url, { method, headers: fetchHeaders, body: body ? new Uint8Array(body) : undefined });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`S3 ${method} failed with status ${res.status}: ${text.slice(0, 300)}`);
  }
  return res;
}
