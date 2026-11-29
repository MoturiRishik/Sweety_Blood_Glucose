const SLOTS = ['morning', 'after_breakfast', 'after_lunch', 'after_dinner'];
const SLOT_LABELS = {
  morning: 'Morning (fasting)', after_breakfast: 'After breakfast',
  after_lunch: 'After lunch', after_dinner: 'After dinner',
};
const MAX_PER_DAY = 4;

class HttpError extends Error {
  constructor(status, message, field) { super(message); this.status = status; this.field = field; }
}

const todayIn = (tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());

function isValidDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

// Validates the parts of a reading that need no database. ISO dates compare correctly as strings.
function validateReading({ value, date, slot }, today) {
  if (value === undefined || value === null || String(value).trim() === '')
    throw new HttpError(400, 'Please enter a glucose value.', 'value');
  const n = Number(value);
  if (!Number.isInteger(n) || n < 40 || n > 600)
    throw new HttpError(400, 'Value must be between 40 and 600 mg/dl.', 'value');
  if (!isValidDate(date)) throw new HttpError(400, 'Please enter a valid date.', 'date');
  if (date > today) throw new HttpError(400, 'Date cannot be in the future.', 'date');
  if (!SLOTS.includes(slot)) throw new HttpError(400, 'Please choose a time slot.', 'slot');
  return { value: n, date, slot };
}

module.exports = { SLOTS, SLOT_LABELS, MAX_PER_DAY, HttpError, todayIn, isValidDate, validateReading };
