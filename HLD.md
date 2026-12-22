# High-Level Design (HLD) — InvoiceInsight AI

## 1. Architecture Overview
**InvoiceInsight AI** follows a decoupled **3-Tier Client–API–Database Architecture**:

1. **Presentation Tier (React 19 + Vite SPA on Port `5173`):**
   - Renders the branded Welcome/Auth split screen, Dashboard, Procurement, and Invoices Upload workspace.
   - Manages global session state (`AuthContext`) and route protection (`ProtectedRoute`, `PublicOnlyRoute`).
   - Sends JSON and `multipart/form-data` API requests through a central `apiRequest()` client proxied via Vite (`/api` -> `http://localhost:5000`).

2. **Application & Security Tier (Node.js + Express 5 API on Port `5000`):**
   - Enforces security middleware pipeline: `helmet` -> `cors` -> JSON body limit (`1mb`) -> recursive input sanitization (`__proto__`/XSS stripping) -> sliding-window IP rate limiter.
   - Enforces Admin-only JWT authentication (`requireAdmin`) on all protected business routes.
   - Runs business validation (Zod), server-side GST/PO calculations, and secure UUID file uploads (`Multer`).

3. **Persistence & File Storage Tier (Prisma ORM + SQLite + Local Disk):**
   - Uses a singleton `PrismaClient` (`server/db/prisma.js`) connected to a 10-table normalized SQLite database (`prisma/dev.db`).
   - Stores uploaded invoice documents under `server/uploads/` with UUID filenames.

---

## 2. System Data-Flow Diagram

```mermaid
flowchart LR
    Admin["Company Admin (Browser)"] -->|React SPA :5173| ViteProxy["Vite Dev Proxy (/api)"]
    ViteProxy -->|HTTP + Bearer JWT| Express["Express 5 Server (:5000)"]
    Express --> Sec["Security Pipeline (Helmet, CORS, XSS Sanitizer, Rate Limiter)"]
    Sec --> Auth["JWT + requireAdmin Guard"]
    Auth --> Routes["API Routers (/auth, /dashboard, /suppliers, /purchase-orders, /invoices)"]
    Routes -->|Prisma ORM Singleton| SQLite[("SQLite Database (dev.db)")]
    Routes -->|Multer UUID Storage| Disk["Local Uploads (server/uploads/)"]
```

---

## 3. Core Subsystems

### 3.1 Authentication & Multi-Tenant Isolation
- **Login & Registration:** `POST /api/auth/register` wraps Company creation and Admin creation inside `prisma.$transaction`. Passwords are hashed with `bcryptjs` (10 rounds).
- **Stateless Authorization:** `issueAccessToken()` signs `{ sub, companyId, role, email, name }` using `JWT_SECRET` (`7d` expiration). Every query scopes strictly to `req.user.companyId`.

### 3.2 Security Pipeline & Fail-Fast Config
- **Startup Guard (`server/config/env.js`):** Validates `PORT`, `NODE_ENV`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `DATABASE_URL`, and AI keys via Zod before the server accepts connections.
- **Closure Rate Limiter (`server/middleware/security.js`):** Retains a private `Map` inside `createSlidingWindowLimiter` to throttle burst IP requests (`429`).
- **Central Error Handling (`server/middleware/errorHandler.js`):** Normalizes `ZodError` (`400`), `Multer` size limit (`413`), and operational `ApiError` responses while masking `500` stack traces.

### 3.3 Dual-Workflow Invoice Processing Architecture
- **Direct Workflow (`DIRECT`):** Uploads binary file -> validates invoice fields & supplier -> computes CGST/SGST -> saves directly as `RECORDED`.
- **PO Verification Workflow (`VERIFIED_PO`):** Links uploaded file to an existing `PurchaseOrder` owned by the same `companyId` -> saves as `NEEDS_REVIEW` for automated line-item and GST verification.

---

## 4. Technology Stack
- **Frontend:** React 19, React Router DOM v7, Vite v8, Lucide Icons, custom CSS Design System (`Inter`).
- **Backend:** Node.js (ESM), Express 5, Zod v4, `bcryptjs`, `jsonwebtoken`, `multer`, `helmet`, `cors`, `dotenv`.
- **Database:** Prisma ORM v6 + SQLite.
