'use strict';
/*
 * Validation of structured extraction results, for live AI output.
 *
 * The central safety mechanism: every item must carry an `evidence` quote that
 * appears verbatim (after normalising case, punctuation and spacing) in the
 * transcript the user actually spoke or typed. An item whose evidence cannot
 * be found is DROPPED, so the model cannot add a medicine, dose, food or
 * timing the user never said. Dropped items are counted and reported to the UI.
 *
 * Limit: this proves a quote exists, not that the item's wording is a faithful
 * summary of it. That is why the UI shows every item as patient-reported and
 * editable.
 */

const CATEGORIES = ['medicines', 'food', 'rest', 'warning', 'followup'];
const STATUSES = ['remembered', 'unclear'];
const MAX_ITEMS = 30;

class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ValidationError';
  }
}

function normalizeForMatch(s) {
  return String(s == null ? '' : s)
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function str(v, max) {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (!t || t.length > max) return null;
  return t;
}

function validateExtraction(raw, transcript) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !Array.isArray(raw.items)) {
    throw new ValidationError('Response is not an object with an items array.');
  }
  if (raw.items.length > MAX_ITEMS) {
    throw new ValidationError('Too many items returned.');
  }

  const haystack = normalizeForMatch(transcript);
  const items = [];
  let dropped = 0;

  for (const it of raw.items) {
    if (!it || typeof it !== 'object') { dropped++; continue; }

    const category = it.category;
    const status = it.status;
    const text = str(it.text, 300);
    const evidence = str(it.evidence, 400);

    if (!CATEGORIES.includes(category) || !STATUSES.includes(status) || !text || !evidence) {
      dropped++;
      continue;
    }

    const needle = normalizeForMatch(evidence);
    if (!needle || !haystack.includes(needle)) {
      dropped++; // evidence not found in what the user said: possible invention
      continue;
    }

    const clean = { category, status, text, evidence };
    const missing = str(it.missing_detail, 300);
    const question = str(it.clinic_question, 300);
    if (status === 'unclear') {
      if (missing) clean.missing_detail = missing;
      if (question) clean.clinic_question = question;
    }
    items.push(clean);
  }

  return { items, dropped };
}

module.exports = { CATEGORIES, STATUSES, ValidationError, validateExtraction, normalizeForMatch };
