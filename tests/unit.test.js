import { describe, expect, it } from 'vitest';
import { verifyTaxCalculations } from '../server/services/aiTools.js';
import { invoiceExtractionSchema } from '../server/services/aiSchemas.js';
import { sanitizeValue } from '../server/middleware/security.js';

describe('Unit Tests — GST Math, Zod Schemas & Security Sanitization', () => {
  it('verifyTaxCalculations validates matching taxable amount, GST, and grand total', () => {
    const result = verifyTaxCalculations({
      lineItems: [
        { invoicedQty: 100, unitPrice: 180, gstRate: 5 },
        { invoicedQty: 10, unitPrice: 500, gstRate: 18 },
      ],
      taxableAmount: 23000,
      cgst: 900,
      sgst: 900,
      igst: 0,
      totalAmount: 24800,
    });

    expect(result.computedTaxable).toBe(23000);
    expect(result.computedTax).toBe(1800);
    expect(result.computedGrandTotal).toBe(24800);
    expect(result.taxMathValid).toBe(true);
  });

  it('verifyTaxCalculations flags tampered or mismatched GST invoice totals', () => {
    const result = verifyTaxCalculations({
      lineItems: [{ invoicedQty: 10, unitPrice: 100, gstRate: 18 }],
      taxableAmount: 1000,
      cgst: 90,
      sgst: 90,
      igst: 0,
      totalAmount: 2500, // tampered grand total (expected 1180)
    });

    expect(result.computedGrandTotal).toBe(1180);
    expect(result.taxMathValid).toBe(false);
  });

  it('invoiceExtractionSchema accepts valid INR invoice payloads and rejects empty lineItems', () => {
    const valid = invoiceExtractionSchema.safeParse({
      supplierName: 'Apex Flour Mills',
      invoiceNumber: 'INV-UNIT-001',
      invoiceDate: '2026-12-29',
      currency: 'INR',
      lineItems: [
        { itemName: 'Maida 50kg', invoicedQty: 10, unitPrice: 1800, gstRate: 5 },
      ],
      taxableAmount: 18000,
      totalAmount: 18900,
    });
    expect(valid.success).toBe(true);

    const invalid = invoiceExtractionSchema.safeParse({
      invoiceNumber: 'INV-BAD-001',
      invoiceDate: '2026-12-29',
      currency: 'USD', // schema restricts currency to INR
      lineItems: [],    // requires at least 1 line item
      taxableAmount: 100,
      totalAmount: 100,
    });
    expect(invalid.success).toBe(false);
  });

  it('sanitizeValue strips script tags, javascript URIs, and prototype pollution keys', () => {
    const dirty = JSON.parse(
      '{"name":"  <script>alert(1)</script>Rajesh  ","url":"javascript:evil()","__proto__":{"admin":true},"constructor":"bad"}'
    );

    const clean = sanitizeValue(dirty);

    expect(clean.name).toBe('Rajesh');
    expect(clean.url).toBe('evil()');
    expect(Object.keys(clean)).toEqual(['name', 'url']);
    expect(Object.hasOwn(clean, 'constructor')).toBe(false);
  });
});