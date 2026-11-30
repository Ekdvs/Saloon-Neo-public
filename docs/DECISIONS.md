# Architectural Decisions

- Layered architecture: route.ts → services/*.service.ts → Prisma.
- Money: Use `Prisma.Decimal` for all financial calculations.
- Validation: Zod for all inputs.
- Auth: JWT (15m access / 30d refresh).
