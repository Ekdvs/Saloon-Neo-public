
import { NextRequest } from "next/server";

import { errorResponse, successResponse } from "@/lib/api-response";
import prisma from "@/lib/prisma";
import { isPrivileged } from "@/lib/require-auth";

import {
  createProductSchema,
} from "@/lib/validations/product.validation";

import {
  paginationSchema,
} from "@/lib/validations/pagination.validation";

import {
  deleteManyFromS3,
  headMedia,
  createPresignedDownload,
  isValidMediaKey,
} from "@/lib/s3";

import {
  MEDIA_KEY_REGEX,
  getMediaTypeFromKey,
  getSizeLimit,
} from "@/lib/product-media";
import { withMetrics } from "@/lib/with-metrics";

export const runtime = "nodejs";

// ---------------------------------------------------------------
// Extract uploaded S3 keys from request body.
// Used to clean up files if product creation fails.
// ---------------------------------------------------------------
const extractKeys = (body: unknown): string[] => {
  if (!body || typeof body !== "object") return [];

  const media = (body as { media?: unknown }).media;

  if (!Array.isArray(media)) return [];

  return media
    .map((item) => (item as { key?: unknown })?.key)
    .filter(
      (key): key is string =>
        typeof key === "string" &&
        MEDIA_KEY_REGEX.test(key),
    );
};

// ---------------------------------------------------------------
// Check whether a URL is a valid HTTP/HTTPS URL.
// ---------------------------------------------------------------
const isHttpUrl = (value: string): boolean => {
  try {
    const parsed = new URL(value);

    return (
      parsed.protocol === "http:" ||
      parsed.protocol === "https:"
    );
  } catch {
    return false;
  }
};

// ---------------------------------------------------------------
// Convert stored media into a browser-accessible URL.
//
// 1. S3 key -> Generate signed download URL.
// 2. S3/CloudFront URL -> Extract key and sign it.
// 3. External URL -> Keep original URL.
// 4. Invalid legacy value -> Keep original value without
//    attempting to sign it.
//
// This prevents invalid legacy records from crashing GET.
// ---------------------------------------------------------------
const resolveMediaUrl = async (storedUrl: string) => {
  const originalUrl = storedUrl?.trim() ?? "";

  if (!originalUrl) {
    return {
      key: null,
      url: "",
      expiresIn: null,
    };
  }

  let mediaKey = originalUrl;
  let isAbsoluteUrl = false;

  // Handle existing absolute URLs.
  if (isHttpUrl(originalUrl)) {
    isAbsoluteUrl = true;

    try {
      const parsedUrl = new URL(originalUrl);

      mediaKey = decodeURIComponent(
        parsedUrl.pathname.replace(/^\/+/, ""),
      );
    } catch (error) {
      console.error("Unable to parse media URL:", error);

      return {
        key: null,
        url: originalUrl,
        expiresIn: null,
      };
    }
  }

  // Only valid S3 media keys are signed.
  if (isValidMediaKey(mediaKey)) {
    try {
      const signedMedia = await createPresignedDownload(mediaKey);

      return {
        key: mediaKey,
        url: signedMedia.url,
        expiresIn: signedMedia.expiresIn,
      };
    } catch (error) {
      console.error("Failed to sign S3 media:", {
        mediaKey,
        error,
      });

      // Do not crash the complete product-list response.
      return {
        key: mediaKey,
        url: isAbsoluteUrl ? originalUrl : "",
        expiresIn: null,
      };
    }
  }

  // External HTTP/HTTPS media is not an S3 object.
  // Keep the original external URL.
  if (isAbsoluteUrl) {
    return {
      key: null,
      url: originalUrl,
      expiresIn: null,
    };
  }

  // Invalid legacy value.
  return {
    key: null,
    url: originalUrl,
    expiresIn: null,
  };
};

// ---------------------------------------------------------------
// POST /api/product
//
// Create a product using uploaded S3 media keys.
// ---------------------------------------------------------------
export const POST = withMetrics("/api/product", async (request: NextRequest) => {
          let keysToCleanup: string[] = [];
          let committed = false;

          try {
            const { authorized, response } = await isPrivileged(
              request,
              ["product:create"],
            );

            if (!authorized) {
              return response ?? errorResponse("Forbidden", null, 403);
            }

            let body: unknown;

            try {
              body = await request.json();
            } catch {
              return errorResponse("Invalid JSON body", null, 400);
            }

            // Collect uploaded keys for cleanup if creation fails.
            keysToCleanup = extractKeys(body);

            const validation = createProductSchema.safeParse(body);

            if (!validation.success) {
              console.error(
                "Validation failed for product creation:",
                validation.error,
              );

              return errorResponse(
                "Validation failed",
                validation.error.flatten().fieldErrors,
                422,
              );
            }

            const { media, ...productData } = validation.data;

            // Check duplicate media keys.
            const keys = media.map((item) => item.key);

            if (new Set(keys).size !== keys.length) {
              return errorResponse(
                "Duplicate media files are not allowed",
                null,
                400,
              );
            }

            // Verify uploaded files exist in S3.
            const verifiedMedia: {
              key: string;
              type: "IMAGE" | "VIDEO";
            }[] = [];

            for (const key of keys) {
              const type = getMediaTypeFromKey(key);

              const head = await headMedia(key);

              if (!type || !head) {
                return errorResponse(
                  "One or more media files were not uploaded correctly",
                  null,
                  400,
                );
              }

              if (head.size > getSizeLimit(type)) {
                return errorResponse(
                  "A media file exceeds the size limit",
                  null,
                  400,
                );
              }

              verifiedMedia.push({
                key,
                type,
              });
            }

            // Check duplicate SKU.
            const existing = await prisma.product.findUnique({
              where: {
                sku: productData.sku,
              },
              select: {
                id: true,
              },
            });

            if (existing) {
              return errorResponse(
                "Product with the same SKU already exists",
                {
                  sku: ["SKU already exists"],
                },
                409,
              );
            }

            // Create product and save S3 object keys in database.
            const newProduct = await prisma.product.create({
              data: {
                ...productData,
                media: {
                  create: verifiedMedia.map((item, index) => ({
                    url: item.key,
                    type: item.type,
                    sortOrder: index,
                  })),
                },
              },
              include: {
                media: {
                  orderBy: {
                    sortOrder: "asc",
                  },
                },
              },
            });

            committed = true;

            return successResponse(
              "Product created successfully",
              newProduct,
              201,
            );
          } catch (error) {
            console.error("Error in POST /api/product:", error);

            // Handle Prisma unique constraint errors.
            if ((error as { code?: string })?.code === "P2002") {
              return errorResponse(
                "Product with the same SKU already exists",
                {
                  sku: ["SKU already exists"],
                },
                409,
              );
            }

            return errorResponse(
              "An unexpected error occurred",
              null,
              500,
            );
          } finally {
            // Clean up uploaded files if creation did not succeed.
            if (!committed) {
              await deleteManyFromS3(keysToCleanup);
            }
          }
        });

// ---------------------------------------------------------------
// GET /api/product
//
// Get all products with pagination and media URLs.
//
// S3 media:
//   Returns signed download URLs.
//
// External media:
//   Returns original HTTP/HTTPS URLs.
// ---------------------------------------------------------------
export const GET = withMetrics("/api/product", async (request: NextRequest) => {
          try {
            // Authorization.
            const { authorized, response } = await isPrivileged(
              request,
              ["product:read"],
            );

            if (!authorized) {
              return response ?? errorResponse("Forbidden", null, 403);
            }

            // Validate pagination.
            const searchParams = Object.fromEntries(
              request.nextUrl.searchParams.entries(),
            );

            const result = paginationSchema.safeParse(searchParams);

            if (!result.success) {
              return errorResponse(
                "Pagination validation failed",
                result.error.flatten().fieldErrors,
                422,
              );
            }

            const { page, limit } = result.data;

            const skip = (page - 1) * limit;

            // Exclude deleted products.
            const where = {
              status: {
                not: "DELETED" as const,
              },
            };

            // Fetch products and total count.
            const [products, totalProducts] = await Promise.all([
              prisma.product.findMany({
                skip,
                take: limit,
                where,
                include: {
                  media: {
                    orderBy: {
                      sortOrder: "asc",
                    },
                  },
                },
                orderBy: {
                  createdAt: "desc",
                },
              }),

              prisma.product.count({
                where,
              }),
            ]);

            const totalPages = Math.ceil(totalProducts / limit);

            // Validate requested page.
            if (page > totalPages && totalProducts > 0) {
              return errorResponse(
                "Page number exceeds total pages",
                null,
                400,
              );
            }

            // Generate browser-accessible URLs for all product media.
            const productsWithMedia = await Promise.all(
              products.map(async (product) => {
                const mediaWithUrls = await Promise.all(
                  product.media.map(async (item) => {
                    const resolvedMedia = await resolveMediaUrl(item.url);

                    return {
                      ...item,
                      ...resolvedMedia,
                    };
                  }),
                );

                return {
                  ...product,
                  media: mediaWithUrls,
                };
              }),
            );

            // Return products and pagination.
            return successResponse(
              "Products fetched successfully",
              {
                products: productsWithMedia,
                pagination: {
                  currentPage: page,
                  pageSize: limit,
                  totalPages,
                  totalProducts,
                  hasNextPage: page < totalPages,
                  hasPreviousPage: page > 1,
                },
              },
            );
          } catch (error) {
            console.error("Error in GET /api/product:", error);

            return errorResponse(
              "An unexpected error occurred",
              null,
              500,
            );
          }
        });
