import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import { storedFileBlobs } from "@/db/schema";
import { getEnv } from "@/lib/env";
import { AppError, NotFoundError } from "@/lib/errors";
import { validateUploadContent } from "./validation";

export type StorageBackend = "vercel-blob" | "s3" | "database" | "local";

export function resolveStorageBackend(): StorageBackend {
  const env = getEnv();
  if (env.UPLOAD_STORAGE === "vercel-blob") return "vercel-blob";
  if (env.UPLOAD_STORAGE === "s3") return "s3";
  if (env.UPLOAD_STORAGE === "database") return "database";
  if (env.UPLOAD_STORAGE === "local") return "local";

  if (env.BLOB_READ_WRITE_TOKEN) return "vercel-blob";
  if (env.S3_BUCKET && env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY) return "s3";

  const isServerlessOrProdPostgres =
    process.env.VERCEL === "1" ||
    (env.NODE_ENV === "production" && !env.DATABASE_URL.startsWith("pglite://"));

  return isServerlessOrProdPostgres ? "database" : "local";
}

function encodeS3Path(key: string): string {
  return key
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac("sha256", key).update(data).digest();
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function buildS3TargetUrl(objectKey: string): {
  url: URL;
  host: string;
  canonicalUri: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
} {
  const env = getEnv();
  const bucket = env.S3_BUCKET;
  const accessKeyId = env.S3_ACCESS_KEY_ID;
  const secretAccessKey = env.S3_SECRET_ACCESS_KEY;
  if (!bucket || !accessKeyId || !secretAccessKey) {
    throw new AppError(
      "S3 storage credentials are not fully configured",
      503,
      "STORAGE_NOT_CONFIGURED"
    );
  }

  const encodedKey = encodeS3Path(objectKey);
  if (env.S3_ENDPOINT) {
    const base = env.S3_ENDPOINT.replace(/\/+$/, "");
    const url = new URL(`${base}/${bucket}/${encodedKey}`);
    return {
      url,
      host: url.host,
      canonicalUri: url.pathname,
      region: env.S3_REGION || "auto",
      accessKeyId,
      secretAccessKey,
    };
  }

  const region = env.S3_REGION || "ap-south-1";
  const url = new URL(`https://${bucket}.s3.${region}.amazonaws.com/${encodedKey}`);
  return {
    url,
    host: url.host,
    canonicalUri: url.pathname,
    region,
    accessKeyId,
    secretAccessKey,
  };
}

function signS3Request(input: {
  method: "PUT" | "GET";
  objectKey: string;
  payload: Buffer;
  contentType?: string;
}): { url: string; headers: Record<string, string> } {
  const target = buildS3TargetUrl(input.objectKey);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(input.payload);

  const headerPairs: Array<[string, string]> = [
    ["host", target.host],
    ["x-amz-content-sha256", payloadHash],
    ["x-amz-date", amzDate],
  ];
  if (input.contentType) {
    headerPairs.push(["content-type", input.contentType]);
  }
  headerPairs.sort((a, b) => a[0].localeCompare(b[0]));

  const canonicalHeaders = headerPairs.map(([k, v]) => `${k}:${v}\n`).join("");
  const signedHeaders = headerPairs.map(([k]) => k).join(";");

  const canonicalRequest = [
    input.method,
    target.canonicalUri,
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const scope = `${dateStamp}/${target.region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmacSha256(`AWS4${target.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, target.region);
  const kService = hmacSha256(kRegion, "s3");
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = crypto
    .createHmac("sha256", kSigning)
    .update(stringToSign)
    .digest("hex");

  const authorization = `AWS4-HMAC-SHA256 Credential=${target.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const headers: Record<string, string> = {
    Authorization: authorization,
    "x-amz-date": amzDate,
    "x-amz-content-sha256": payloadHash,
  };
  if (input.contentType) {
    headers["Content-Type"] = input.contentType;
  }

  return { url: target.url.toString(), headers };
}

async function putToVercelBlob(
  pathname: string,
  buffer: Buffer,
  mimeType: string
): Promise<string> {
  const token = getEnv().BLOB_READ_WRITE_TOKEN;
  if (!token) {
    throw new AppError("BLOB_READ_WRITE_TOKEN is not configured", 503, "STORAGE_NOT_CONFIGURED");
  }

  const res = await fetch(`https://blob.vercel-storage.com/${encodeS3Path(pathname)}`, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${token}`,
      "x-api-version": "7",
      "x-content-type": mimeType,
      "x-add-random-suffix": "0",
    },
    body: new Uint8Array(buffer),
  });

  if (!res.ok) {
    const bodyText = await res.text().catch(() => "");
    throw new AppError(
      `Vercel Blob upload failed (${res.status}): ${bodyText.slice(0, 200)}`,
      502,
      "STORAGE_UPLOAD_FAILED"
    );
  }

  const data = (await res.json()) as { url?: string; downloadUrl?: string };
  if (!data.url) {
    throw new AppError("Vercel Blob upload did not return a URL", 502, "STORAGE_UPLOAD_FAILED");
  }
  return `blob:${data.url}`;
}

async function getFromVercelBlob(blobUrl: string): Promise<Buffer> {
  const token = getEnv().BLOB_READ_WRITE_TOKEN;
  const headers: Record<string, string> = {};
  if (blobUrl.includes(".private.") && token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let res = await fetch(blobUrl, { headers });
  if ((res.status === 401 || res.status === 403) && token && !headers.Authorization) {
    res = await fetch(blobUrl, {
      headers: { Authorization: `Bearer ${token}` },
    });
  }

  if (!res.ok) {
    throw new NotFoundError("Stored document payload is unavailable in object storage");
  }

  return Buffer.from(await res.arrayBuffer());
}

async function putToS3(
  objectKey: string,
  buffer: Buffer,
  mimeType: string
): Promise<string> {
  const signed = signS3Request({
    method: "PUT",
    objectKey,
    payload: buffer,
    contentType: mimeType,
  });

  const res = await fetch(signed.url, {
    method: "PUT",
    headers: signed.headers,
    body: new Uint8Array(buffer),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new AppError(
      `Object storage upload failed (${res.status}): ${text.slice(0, 200)}`,
      502,
      "STORAGE_UPLOAD_FAILED"
    );
  }

  return `s3:${objectKey}`;
}

async function getFromS3(objectKey: string): Promise<Buffer> {
  const signed = signS3Request({
    method: "GET",
    objectKey,
    payload: Buffer.alloc(0),
  });
  const res = await fetch(signed.url, { method: "GET", headers: signed.headers });
  if (!res.ok) {
    throw new NotFoundError("Stored document payload is unavailable in S3 storage");
  }
  return Buffer.from(await res.arrayBuffer());
}

async function putToDatabase(
  dbClient: AppDatabase,
  organizationId: string,
  objectKey: string,
  buffer: Buffer,
  mimeType: string
): Promise<string> {
  const storageKey = `db:${objectKey}`;
  await dbClient.insert(storedFileBlobs).values({
    organizationId,
    storageKey,
    mimeType,
    sizeBytes: buffer.byteLength,
    dataBase64: buffer.toString("base64"),
  });
  return storageKey;
}

async function putToLocalDisk(objectKey: string, buffer: Buffer): Promise<string> {
  const baseDir = path.resolve(getEnv().UPLOAD_DIR);
  const fullPath = path.resolve(baseDir, objectKey);
  if (!fullPath.startsWith(`${baseDir}${path.sep}`)) {
    throw new AppError("Invalid upload path", 400);
  }
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, buffer);
  return objectKey;
}

export async function savePrivateUpload(
  organizationId: string,
  subFolder: string,
  file: { name: string; type: string; buffer: Buffer },
  dbClient?: AppDatabase
): Promise<{
  storageKey: string;
  sizeBytes: number;
  verifiedMimeType: string;
  backend: StorageBackend;
}> {
  const verified = validateUploadContent({
    buffer: file.buffer,
    claimedMimeType: file.type,
    filename: file.name,
  });

  const objectKey = `${organizationId}/${subFolder}/${crypto.randomUUID()}${verified.extension}`;
  const backend = resolveStorageBackend();

  if (backend === "vercel-blob") {
    const storageKey = await putToVercelBlob(objectKey, file.buffer, verified.mimeType);
    return {
      storageKey,
      sizeBytes: file.buffer.byteLength,
      verifiedMimeType: verified.mimeType,
      backend,
    };
  }

  if (backend === "s3") {
    const storageKey = await putToS3(objectKey, file.buffer, verified.mimeType);
    return {
      storageKey,
      sizeBytes: file.buffer.byteLength,
      verifiedMimeType: verified.mimeType,
      backend,
    };
  }

  if (backend === "database") {
    if (!dbClient) {
      throw new AppError(
        "Database storage fallback requires DB client",
        500,
        "STORAGE_NOT_CONFIGURED"
      );
    }
    const storageKey = await putToDatabase(
      dbClient,
      organizationId,
      objectKey,
      file.buffer,
      verified.mimeType
    );
    return {
      storageKey,
      sizeBytes: file.buffer.byteLength,
      verifiedMimeType: verified.mimeType,
      backend,
    };
  }

  try {
    const storageKey = await putToLocalDisk(objectKey, file.buffer);
    return {
      storageKey,
      sizeBytes: file.buffer.byteLength,
      verifiedMimeType: verified.mimeType,
      backend: "local",
    };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if ((code === "EROFS" || code === "EACCES" || code === "EPERM") && dbClient) {
      const storageKey = await putToDatabase(
        dbClient,
        organizationId,
        objectKey,
        file.buffer,
        verified.mimeType
      );
      return {
        storageKey,
        sizeBytes: file.buffer.byteLength,
        verifiedMimeType: verified.mimeType,
        backend: "database",
      };
    }
    throw err;
  }
}

export async function readPrivateUpload(
  storageKey: string,
  dbClient: AppDatabase
): Promise<Buffer> {
  if (storageKey.startsWith("blob:")) {
    return getFromVercelBlob(storageKey.slice("blob:".length));
  }

  if (storageKey.startsWith("s3:")) {
    return getFromS3(storageKey.slice("s3:".length));
  }

  if (storageKey.startsWith("db:")) {
    const [blob] = await dbClient
      .select()
      .from(storedFileBlobs)
      .where(eq(storedFileBlobs.storageKey, storageKey))
      .limit(1);
    if (!blob) {
      throw new NotFoundError("Stored document payload is unavailable in database storage");
    }
    return Buffer.from(blob.dataBase64, "base64");
  }

  const baseDir = path.resolve(getEnv().UPLOAD_DIR);
  const fullPath = path.resolve(baseDir, storageKey);
  if (!fullPath.startsWith(`${baseDir}${path.sep}`)) {
    throw new NotFoundError("Invalid document storage key");
  }
  try {
    return await fs.readFile(fullPath);
  } catch {
    throw new NotFoundError("Stored document payload is unavailable on disk");
  }
}
