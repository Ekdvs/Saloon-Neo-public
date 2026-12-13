import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { randomUUID } from "crypto";

import { MIME_EXTENSIONS, MEDIA_KEY_REGEX, type MediaFolder, type MediaKind } from "@/lib/product-media";
import { env } from "@/lib/env";

const REGION = env.AWS_REGION;
const BUCKET = env.AWS_S3_BUCKET;

const s3 = new S3Client({
  region: REGION,
  credentials: {
    accessKeyId: env.AWS_ACCESS_KEY_ID,
    secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
  },
});

const UPLOAD_EXPIRES_SECONDS = 600;
const DOWNLOAD_EXPIRES_SECONDS = 3600;

export interface PresignedUpload {
  uploadUrl: string;
  key: string;
  type: MediaKind;
  contentType: string;
}

export interface PresignedDownload {
  url: string;
  expiresIn: number;
}

/** Only keys inside products/ or services/ (or one of them if `folder` is given). */
export function isValidMediaKey(key: string, folder?: MediaFolder): boolean {
  if (!MEDIA_KEY_REGEX.test(key)) return false;
  return folder ? key.startsWith(`${folder}/`) : true;
}

export async function createPresignedUpload(
  contentType: string,
  folder: MediaFolder = "products",
): Promise<PresignedUpload> {
  const info = MIME_EXTENSIONS[contentType];
  if (!info) throw new Error(`Unsupported content type: ${contentType}`);

  const key = `${folder}/${randomUUID()}.${info.ext}`;
  const command = new PutObjectCommand({ Bucket: BUCKET, Key: key, ContentType: contentType });
  const uploadUrl = await getSignedUrl(s3, command, { expiresIn: UPLOAD_EXPIRES_SECONDS });

  return { uploadUrl, key, type: info.type, contentType };
}

export async function createPresignedDownload(key: string): Promise<PresignedDownload> {
  if (!isValidMediaKey(key)) throw new Error("Invalid media key");

  const command = new GetObjectCommand({ Bucket: BUCKET, Key: key });
  const url = await getSignedUrl(s3, command, { expiresIn: DOWNLOAD_EXPIRES_SECONDS });

  return { url, expiresIn: DOWNLOAD_EXPIRES_SECONDS };
}

export async function headMedia(key: string) {
  if (!isValidMediaKey(key)) return null;

  try {
    const response = await s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: key }));
    return {
      size: response.ContentLength ?? 0,
      contentType: response.ContentType ?? "",
    };
  } catch (error) {
    console.error("S3 HeadObject failed:", error);
    return null;
  }
}

export async function deleteFromS3(key: string) {
  if (!isValidMediaKey(key)) throw new Error("Invalid media key");
  await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: key }));
}

export async function deleteManyFromS3(keys: string[]) {
  if (keys.length === 0) return;
  await Promise.allSettled(keys.map((key) => deleteFromS3(key)));
}