# Product Requirements Document (PRD) — InvoiceInsight AI

**Product Name:** InvoiceInsight AI  
**Tagline:** Beyond Invoices. Into Insights.  
**Product Positioning:** AI-Powered Invoice Verification & Purchase Intelligence  
**Target Users:** Factories, Manufacturers, Supermarkets, Retail Stores, Wholesalers, and Growing Enterprises

---

## 1. Problem Statement
Small and mid-sized businesses receive dozens of supplier invoices daily in mixed formats (GST-compliant PDFs, scanned photos, handwritten raw-material bills, CSV/TXT exports). Checking item quantities, unit prices, HSN codes, and GST rates manually against Purchase Orders (POs) leads to billing overcharges, tax errors, and disorganized purchase records. At the same time, many businesses only want to record direct supplier bills quickly for monthly purchase tracking and GST reporting without mandatory PO matching.

**InvoiceInsight AI** solves both needs in one enterprise platform.

---

## 2. Goals & Success Criteria
1. Provide a clean, trustworthy financial SaaS experience with one unified brand identity (`LiveLogo`).
2. Support **two independent business workflows** cleanly without forcing one to depend on the other:
   - **Workflow 1 — Direct Invoice Processing:** Upload supplier bills directly -> Purchase Records -> Analytics & Tax Reports.
   - **Workflow 2 — PO Verification:** Upload supplier bills linked to a Purchase Order -> Verify quantities, rates, and GST -> Flag Discrepancies -> Reports.
3. Enforce strict **Company Administrator (`ADMIN`)** access and complete multi-tenant data isolation (`companyId` scoping).

---

## 3. User Persona & Access Model
- **Primary Persona — Company Administrator (`ADMIN`):** The business owner or authorized finance head managing the workspace.
- **Access Control Policy:** Only an authenticated Company Administrator can register a company workspace, sign in, create suppliers/POs, upload bills, view company dashboards, or delete records. Unauthenticated requests receive `401 Unauthorized`; non-admin access attempts receive `403 Forbidden`.

---

## 4. Core Functional Requirements

### FR-1: Brand Opening Experience & Company Admin Authentication
- Split-screen welcome experience introducing both workflows clearly alongside Admin Sign-In and Create Company registration.
- Atomic workspace creation (`prisma.$transaction`) creating a `Company` and its `ADMIN` `User` together.
- Password security via `bcryptjs` (10 salt rounds) and 7-day JWT Bearer tokens persisted securely via `AuthContext` (`/api/auth/me`).

### FR-2: Executive Multi-Tenant Dashboard
- Protected `/dashboard` workspace displaying company-scoped KPIs: Total Invoices, Direct Upload Records, PO-Verified Bills, Total Purchase Spend, GST Totals, Recent Invoices, and Open Discrepancy Alerts.

### FR-3: Vendor & Purchase Order Management (`/procurement`)
- Create and search approved `Supplier` records per company (name uniqueness enforced per company).
- Create multi-item `PurchaseOrder` records with automatic server-side calculation of subtotal, item-level GST (0%–28%), and grand total.

### FR-4: Secure File Upload & Dual-Workflow Ledger (`/invoices`)
- Multipart file uploads via `Multer` supporting PDF, JPG, PNG, WEBP, TXT, CSV, and JSON (up to 10 MB).
- Security controls: `randomUUID()` disk filenames, MIME allowlist validation, duplicate invoice number prevention per company, and orphan file cleanup on error.
- Searchable, filterable (`ALL` / `DIRECT` / `VERIFIED_PO`), and paginated invoice ledger.

### FR-5: Planned Upcoming Capabilities (Roadmap)
- Multimodal OCR / AI structured invoice extraction (with deterministic offline fallback).
- Automated PO-to-Invoice line-item discrepancy verification engine (`RATE_MISMATCH`, `QTY_MISMATCH`, `GST_MISMATCH`).
- Downloadable Monthly, Supplier-wise, and GST reports in Excel (`.xlsx`), PDF (`.pdf`), and CSV formats.

---

## 5. Non-Functional Requirements
- **Security:** `helmet` HTTP headers, strict `cors` allowlist, recursive XSS/prototype-pollution sanitization, sliding-window IP rate limiting (`429`), and Zod-validated environment configuration.
- **Data Privacy:** Zero leakage between companies (`companyId` filter on every query); database binaries (`*.db`) and uploaded bills (`server/uploads/*`) excluded from version control.
- **Accessibility & UX:** Inter typography, dark-navy/platinum contrast hierarchy, responsive desktop/tablet/mobile grids, and `prefers-reduced-motion` intro animation support.
