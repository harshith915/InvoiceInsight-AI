# Low-Level Design (LLD) — InvoiceInsight AI

## 1. Repository & Module Structure

```text
invoiceinsight-ai/
├── prisma/
│   ├── schema.prisma          # 10 relational models, PKs, FKs, unique & index constraints
│   └── seed.js                # Idempotent multi-company & Admin seeder
├── public/
│   └── favicon.svg            # Master Logo browser icon
├── server/
│   ├── config/env.js          # Zod environment validator & AI provider selector
│   ├── db/prisma.js           # globalThis PrismaClient singleton
│   ├── middleware/
│   │   ├── auth.js            # bcrypt hash/verify, JWT sign/verify, requireAdmin
│   │   ├── errorHandler.js    # ApiError, notFound (404), global errorHandler
│   │   └── security.js        # sanitizeValue(), sanitizeInputMiddleware, rate limiter
│   ├── routes/
│   │   ├── auth.js            # POST /register, POST /login, GET /me
│   │   ├── dashboard.js       # GET /summary (Promise.all company KPIs)
│   │   ├── procurement.js     # GET/POST /suppliers & /purchase-orders
│   │   └── invoices.js        # Multer upload, paginated GET /, DELETE /:id
│   ├── uploads/               # UUID binary invoice storage (ignored by Git)
│   ├── app.js                 # Express app factory & middleware order
│   └── index.js               # Server listener entrypoint (PORT 5000)
└── src/
    ├── api/client.js          # fetch() wrapper with Bearer JWT & FormData detection
    ├── Components/common/
    │   ├── LiveLogo.jsx       # MasterLogoSymbol, LiveLogoMark, LiveLogoSplash
    │   └── AppLayout.jsx      # Authenticated Dark-Navy sidebar shell
    ├── context/AuthContext.jsx# Session restore (/api/auth/me), loginSuccess, logout
    ├── pages/
    │   ├── WelcomeAuthPage.jsx# Split welcome + Admin Sign-In / Create Company
    │   ├── DashboardPage.jsx  # Executive KPIs, recent bills & discrepancy alerts
    │   ├── ProcurementPage.jsx# Vendor master & multi-item PO builder
    │   └── InvoicesPage.jsx   # Direct/PO upload dropzone & paginated ledger
    ├── styles/design-system.css
    └── App.jsx                # BrowserRouter, ProtectedRoute, PublicOnlyRoute
```

---

## 2. Database Schema Design (`prisma/schema.prisma`)

| Model | Primary Key | Key Foreign Keys & Relations | Important Constraints / Purpose |
|---|---|---|---|
| `Company` | `id` (`cuid`) | Parent to all tenant tables | Root multi-tenant boundary (`name`, `industry`, `gstin`, `stateCode`) |
| `User` | `id` (`cuid`) | `companyId -> Company.id` | `@unique email`, `passwordHash`, `role` (default `"ADMIN"`), `@@index([companyId])` |
| `Supplier` | `id` (`cuid`) | `companyId -> Company.id` | `@@unique([companyId, name])` prevents duplicate vendor names per company |
| `PurchaseOrder` | `id` (`cuid`) | `companyId`, `supplierId` | `@@unique([companyId, poNumber])`, server-computed `subtotal`, `taxAmount`, `totalAmount` |
| `PurchaseOrderItem` | `id` (`cuid`) | `purchaseOrderId -> PurchaseOrder.id` | Ordered qty, unit price, HSN code, GST rate (`onDelete: Cascade`) |
| `Invoice` | `id` (`cuid`) | `companyId`, optional `supplierId`, `purchaseOrderId`, `createdById` | `workflowType` (`DIRECT` \| `VERIFIED_PO`), `@@unique([companyId, invoiceNumber])`, `@@index([companyId, status])`, `@@index([companyId, invoiceDate])` |
| `InvoiceItem` | `id` (`cuid`) | `invoiceId -> Invoice.id` | Extracted/invoiced line items (`invoicedQty`, `unitPrice`, `gstRate`, `taxAmount`, `lineTotal`) |
| `Discrepancy` | `id` (`cuid`) | `invoiceId -> Invoice.id` | Tracks `QTY_MISMATCH`, `RATE_MISMATCH`, `GST_MISMATCH`, `financialImpact`, `resolved` |
| `AiUsageLog` | `id` (`cuid`) | `companyId`, optional `userId`, `invoiceId` | Tracks prompt/completion tokens, estimated INR cost, latency (`ms`) |
| `KnowledgeChunk` | `id` (`cuid`) | `companyId -> Company.id` | Stores chunked text & vector embeddings (`embeddingJson`) for procurement RAG |

---

## 3. REST API Contract

| Method & Path | Auth | Request Payload / Query | Response Statuses |
|---|---|---|---|
| `GET /api/health` | Public | — | `200` (`database: "connected"`), `503` (DB offline) |
| `POST /api/auth/register` | Public | `{ companyName, adminName, email, password }` | `201` `{ token, user }`, `400` Zod error, `409` duplicate email |
| `POST /api/auth/login` | Public | `{ email, password }` | `200` `{ token, user }`, `401` invalid credentials, `403` non-admin |
| `GET /api/auth/me` | `requireAdmin` | `Authorization: Bearer <jwt>` | `200` `{ user }`, `401` missing/expired token |
| `GET /api/dashboard/summary` | `requireAdmin` | — | `200` `{ kpis, recentInvoices, openDiscrepancies }` (`companyId`-scoped) |
| `GET /api/suppliers` | `requireAdmin` | Optional `?search=` | `200` `{ suppliers }` |
| `POST /api/suppliers` | `requireAdmin` | `{ name, gstin, category, contactEmail, city, paymentTerms }` | `201` `{ supplier }`, `400`, `409` duplicate |
| `GET /api/purchase-orders` | `requireAdmin` | — | `200` `{ purchaseOrders }` (includes items & supplier) |
| `POST /api/purchase-orders` | `requireAdmin` | `{ supplierId, poNumber, orderDate, items[] }` | `201` `{ purchaseOrder }`, `404` invalid supplier, `409` duplicate PO |
| `GET /api/invoices` | `requireAdmin` | `?page=&limit=&workflowType=&search=` | `200` `{ invoices, pagination: { page, limit, total, totalPages } }` |
| `POST /api/invoices/upload` | `requireAdmin` | `multipart/form-data` (`document` + invoice fields) | `201` `{ invoice }`, `400` MIME/missing file, `409` duplicate, `413` >10 MB |
| `DELETE /api/invoices/:id` | `requireAdmin` | `:id` path param | `200` `{ message }`, `404` not found in company |

---

## 4. Key Component & Middleware Behavior
- **`createSlidingWindowLimiter` (`server/middleware/security.js`):** Uses a closure `Map` storing request timestamps per IP within `windowMs`, returning `429` if threshold is exceeded.
- **`apiRequest(path, options)` (`src/api/client.js`):** Automatically reads `invoiceinsight_token` from `localStorage`, skips setting `Content-Type: application/json` when `options.body instanceof FormData`, parses JSON responses, and throws HTTP error messages from `data.error`.
- **`ProtectedRoute` & `PublicOnlyRoute` (`src/App.jsx`):** Prevents flashes or unauthenticated access to `/dashboard`, `/procurement`, and `/invoices` while restoring user sessions cleanly on browser reload.
