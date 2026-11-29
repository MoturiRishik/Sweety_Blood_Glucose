const pad = (n) => String(n).padStart(2, '0');
const fmt = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;

// date: 'YYYY-MM-DD'. "monthly" is the whole month before the selected date's month.
function rangesFor(date) {
  const [y, m, d] = date.split('-').map(Number);
  const pm = m === 1 ? 12 : m - 1;
  const py = m === 1 ? y - 1 : y;
  const lastDay = new Date(Date.UTC(py, pm, 0)).getUTCDate();
  return {
    daily: { from: date, to: date },
    'month-to-date': { from: fmt(y, m, 1), to: date },
    monthly: { from: fmt(py, pm, 1), to: fmt(py, pm, lastDay) },
  };
}

function stats(values) {
  if (!values.length) return { count: 0, highest: null, lowest: null, average: null };
  const sum = values.reduce((a, b) => a + b, 0);
  return {
    count: values.length, highest: Math.max(...values), lowest: Math.min(...values),
    average: Math.round((sum / values.length) * 10) / 10,
  };
}
module.exports = { rangesFor, stats };
