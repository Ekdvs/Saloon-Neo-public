# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

- **Run Development Server**: `npm run dev` (or `yarn dev`, `pnpm dev`, `bun dev`)
- **Build Project**: `npm run build`
- **Start Production Server**: `npm run start`
- **Run Linter**: `npm run lint`

## High-Level Architecture

This project is a Next.js application with a comprehensive backend built using Prisma for PostgreSQL.

### 1. Next.js Application Structure

- **`src/app/`**: This directory follows the Next.js App Router convention.
    - **`src/app/layout.tsx`**: Defines the root layout for the application, including global styles and fonts.
    - **`src/app/page.tsx`**: The main entry point for the application's home page.
    - **`src/app/api/`**: Contains API routes for various modules. These routes are thin handlers that use the `route()` wrapper.

### 2. Architecture and Data Flow

- **Layered Architecture**: The backend strictly follows a layered architecture: `route.ts` (HTTP layer) → `services/*.service.ts` (business logic and Prisma calls) → Prisma (data access layer).
- **`src/proxy.ts`**: Handles security headers and CSRF origin checks for API routes.
- **`src/lib/http/handler.ts`**: Implements the `route()` wrapper, which enforces rate limiting, authentication, role-based authorization, Zod validation for body/query, UUID validation for dynamic segments, and centralized error handling.
- **Zod Validation**: Every input (body, query string, route params) is validated with Zod. Validation schemas are located in `src/lib/validations/`.

### 3. Database and ORM

- **Prisma (`prisma/schema.prisma`)**: Prisma is used as the ORM for a PostgreSQL database. The schema defines a comprehensive set of models covering various modules of the salon management system.
- **`src/generated/prisma`**: This directory contains the generated Prisma client.

### 4. Core Libraries and Utilities (`src/lib`)

- **`src/lib/env.ts`**: Provides Zod-validated environment variables.
- **`src/lib/prisma.ts`**: Prisma client instance.
- **`src/lib/errors.ts`**: Custom error classes.
- **`src/lib/api-response.ts`**: Standardized API response format (`{ success, message, data }` / `{ success: false, message, errors }`).
- **`src/lib/permissions.ts`**: Manages role-based and ownership-based authorization.
- **`src/lib/jwt.ts`**: Handles JWT (access and refresh tokens) operations.
- **`src/lib/require-auth.ts`**: Middleware for requiring authentication.
- **`src/lib/email.ts`**: Email sending utility using Resend.
- **`src/lib/payhere.ts`**: PayHere payment gateway integration.
- **`src/lib/s3.ts`**: AWS S3 presigned POST URL generation for uploads.
- **`src/lib/product-media.ts`**: Utilities for product media handling.
- **`src/lib/accounting-config.ts`**: Configuration for accounting module (to be created).
- **`src/lib/payroll-config.ts`**: Configuration for payroll module (to be created).
- **`src/lib/security/{crypto,rate-limit,audit}.ts`**: Security-related utilities for encryption, rate limiting, and audit logging (to be created).
- **`src/lib/validations/*.validation.ts`**: Zod validation schemas for different modules.
- **`src/lib/type/requestUser.ts`**: Defines the `RequestUser` interface.

### 5. Services (`src/services`)

- **`src/services/*.service.ts`**: Contains the core business logic for each module, interacting directly with the Prisma client. Existing services like `catalog.service.ts`, `cart.service.ts`, `order.service.ts`, `review.service.ts`, `leave.service.ts`, `attendance.service.ts`, `staff.service.ts`, and `appointment.service.ts` will be integrated and extended.

### 6. Authentication

- The application uses `bcrypt` for password hashing and `jsonwebtoken` for token-based authentication (15-min access token + 30-day refresh token).
- Refresh tokens are hashed, rotated, and reuse of a rotated token revokes all user sessions.
- Email verification and password reset tokens are single-use, 15-minute expiry, stored as sha-256.
- Password changes/resets revoke all refresh tokens.
- Auth endpoints (`register`, `login`, `logout`, `refresh`, `verify-email`, `resend-verification`, `forgot-password`, `reset-password`, `change-password`) are located in `src/app/api/auth/`.