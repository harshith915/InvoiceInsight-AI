import fs from 'node:fs/promises';
import env, { getActiveAiProvider } from '../config/env.js';
import { invoiceExtractionSchema } from './aiSchemas.js';
import {
  INVOICE_EXTRACTION_SYSTEM_PROMPT,
  buildExtractionUserPrompt,
} from './aiPrompts.js';

const INR_PER_USD = 84.5;

export function estimateCostInr(provider, promptTokens, completionTokens) {
  if (provider === 'deterministic') return 0;
  const inputRateUsdPerM = 0.15;
  const outputRateUsdPerM = 0.6;
  const usd = (promptTokens * inputRateUsdPerM + completionTokens * outputRateUsdPerM) / 1_000_000;
  return Number((usd * INR_PER_USD).toFixed(4));
}

export async function extractTextFromUpload(filePath, mimeType) {
  if (!filePath) return { rawText: '', buffer: Buffer.alloc(0) };
  const buffer = await fs.readFile(filePath);
  if (mimeType === 'text/plain' || mimeType === 'application/json' || mimeType === 'text/csv') {
    return { rawText: buffer.toString('utf8'), buffer };
  }
  if (mimeType === 'application/pdf') {
    const latin = buffer.toString('latin1');
    const matches = latin.match(/\(([^()\\]{3,120})\)/g) || [];
    const cleaned = matches
      .map((s) => s.slice(1, -1).replace(/[^\x20-\x7E]/g, ' ').trim())
      .filter((s) => /[a-zA-Z0-9]{2,}/.test(s))
      .join(' ');
    return { rawText: cleaned.slice(0, 8000), buffer };
  }
  return { rawText: '', buffer };
}

async function callGeminiExtraction({ fileName, mimeType, buffer, rawText, workflowType }) {
  const userPrompt = buildExtractionUserPrompt({ fileName, workflowType, rawText });
  const parts = [{ text: userPrompt }];

  if (buffer.length > 0 && (mimeType.startsWith('image/') || mimeType === 'application/pdf')) {
    parts.push({
      inline_data: {
        mime_type: mimeType,
        data: buffer.toString('base64'),
      },
    });
  }

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${env.GEMINI_MODEL}:generateContent?key=${env.GEMINI_API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: INVOICE_EXTRACTION_SYSTEM_PROMPT }] },
        contents: [{ role: 'user', parts }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
        },
      }),
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API error (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  const rawJson = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
  const parsed = invoiceExtractionSchema.parse(JSON.parse(rawJson));
  const usage = data?.usageMetadata || {};

  return {
    extracted: parsed,
    provider: 'gemini',
    model: env.GEMINI_MODEL,
    promptTokens: usage.promptTokenCount || 450,
    completionTokens: usage.candidatesTokenCount || 220,
  };
}

async function callOpenAiExtraction({ fileName, mimeType, buffer, rawText, workflowType }) {
  const userPrompt = buildExtractionUserPrompt({ fileName, workflowType, rawText });
  const userContent = [{ type: 'text', text: userPrompt }];

  if (buffer.length > 0 && mimeType.startsWith('image/')) {
    userContent.push({
      type: 'image_url',
      image_url: { url: `data:${mimeType};base64,${buffer.toString('base64')}` },
    });
  }

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.OPENAI_API_KEY}`,
    },
    body: JSON.stringify({
      model: env.OPENAI_MODEL,
      temperature: 0.1,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: INVOICE_EXTRACTION_SYSTEM_PROMPT },
        { role: 'user', content: userContent },
      ],
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`OpenAI API error (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  const rawJson = data?.choices?.[0]?.message?.content || '{}';
  const parsed = invoiceExtractionSchema.parse(JSON.parse(rawJson));
  const usage = data?.usage || {};

  return {
    extracted: parsed,
    provider: 'openai',
    model: env.OPENAI_MODEL,
    promptTokens: usage.prompt_tokens || 500,
    completionTokens: usage.completion_tokens || 240,
  };
}

function buildDeterministicFallback({ fileName, rawText, hints = {} }) {
  const trimmed = (rawText || '').trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = invoiceExtractionSchema.safeParse(JSON.parse(trimmed));
      if (parsed.success) {
        return {
          extracted: parsed.data,
          provider: 'deterministic',
          model: 'local-json-parser',
          promptTokens: 0,
          completionTokens: 0,
        };
      }
    } catch {
      // fall through to text regex parser
    }
  }

  const invMatch = rawText.match(/invoice\s*(?:no|number|#)?\s*[:\-]\s*([A-Z0-9\-]+)/i);
  const poMatch = rawText.match(/(?:po|purchase\s*order)\s*(?:no|number|#)?\s*[:\-]\s*([A-Z0-9\-]+)/i);
  const supplierMatch = rawText.match(/supplier\s*[:\-]\s*([^\n\r]+)/i);
  const totalMatch = rawText.match(/(?:grand\s*total|total\s*amount|total)\s*[:\-]?\s*(?:Rs\.?|INR)?\s*([0-9,]+(?:\.[0-9]{1,2})?)/i);

  const taxable = Number(hints.taxableAmount) || (totalMatch ? Number(totalMatch[1].replace(/,/g, '')) : 0);
  const gstRate = Number.isFinite(Number(hints.gstRate)) ? Number(hints.gstRate) : 18;
  const tax = Number(((taxable * gstRate) / 100).toFixed(2));
  const cgst = Number((tax / 2).toFixed(2));
  const sgst = Number((tax - cgst).toFixed(2));
  const totalAmount = totalMatch && !hints.taxableAmount
    ? Number(totalMatch[1].replace(/,/g, ''))
    : Number((taxable + tax).toFixed(2));

  const extracted = invoiceExtractionSchema.parse({
    supplierName: hints.supplierName || (supplierMatch ? supplierMatch[1].trim() : 'Direct Vendor'),
    supplierGstin: hints.supplierGstin || '',
    poNumber: hints.poNumber || (poMatch ? poMatch[1].trim() : ''),
    invoiceNumber: hints.invoiceNumber || (invMatch ? invMatch[1].trim() : `INV-${Date.now().toString().slice(-5)}`),
    invoiceDate: hints.invoiceDate || new Date().toISOString().slice(0, 10),
    category: hints.category || 'General Purchases',
    currency: 'INR',
    lineItems: [
      {
        itemName: hints.category ? `${hints.category} Supply` : `Billed Items (${fileName})`,
        hsnCode: '2106',
        unit: 'lot',
        invoicedQty: 1,
        unitPrice: taxable,
        gstRate,
        taxAmount: tax,
        lineTotal: totalAmount,
      },
    ],
    taxableAmount: taxable,
    cgst,
    sgst,
    igst: 0,
    totalAmount,
    summary: `Extracted structured fields from ${fileName} using local deterministic parser.`,
  });

  return {
    extracted,
    provider: 'deterministic',
    model: 'local-heuristic-v1',
    promptTokens: 0,
    completionTokens: 0,
  };
}

export async function extractStructuredInvoice({ filePath, fileName, mimeType, workflowType, hints }) {
  const startedAt = Date.now();
  const { rawText, buffer } = await extractTextFromUpload(filePath, mimeType);
  const provider = getActiveAiProvider();

  let result;
  if (provider === 'gemini') {
    try {
      result = await callGeminiExtraction({ fileName, mimeType, buffer, rawText, workflowType });
    } catch (err) {
      console.warn('Gemini extraction failed, falling back locally:', err.message);
    }
  } else if (provider === 'openai') {
    try {
      result = await callOpenAiExtraction({ fileName, mimeType, buffer, rawText, workflowType });
    } catch (err) {
      console.warn('OpenAI extraction failed, falling back locally:', err.message);
    }
  }

  if (!result) {
    result = buildDeterministicFallback({ fileName, rawText, hints });
  }

  const latencyMs = Date.now() - startedAt;
  const estimatedCostInr = estimateCostInr(result.provider, result.promptTokens, result.completionTokens);

  return {
    ...result,
    latencyMs,
    estimatedCostInr,
  };
}