import { useEffect, useState } from 'react';
import { api, SLOTS, slotLabel } from './api.js';

const ICONS = { morning: '🌅', after_breakfast: '🥣', after_lunch: '🍛', after_dinner: '🌙' };
const today = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD in the browser's timezone
// Colour hints only (not medical advice): below 70 = low, 70-180 = in range, above 180 = high
const level = (v) => (v < 70 ? ['low', 'Low'] : v <= 180 ? ['ok', 'In range'] : ['high', 'High']);

function Badge({ value }) {
  const [cls, label] = level(value);
  return <span className={`badge ${cls}`}><b>{value}</b> <small>{label}</small></span>;
}

function Auth({ onAuth }) {
  const [mode, setMode] = useState('login');
  const [f, setF] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setError(''); setNotice('');
    try {
      if (mode === 'register') {
        await api('/auth/register', { method: 'POST', body: f });
        setMode('login');
        setF({ name: '', email: f.email, password: '' });
        setNotice('Account created! Please log in.');
      } else {
        onAuth(await api('/auth/login', { method: 'POST', body: f }));
      }
    } catch (err) { setError(err.message); }
  }
  function switchMode() { setMode(mode === 'login' ? 'register' : 'login'); setError(''); setNotice(''); }

  return (
    <div className="auth-wrap">
      <section className="hero">
        <div className="logo">🍬 Sweety</div>
        <h1>Track your blood glucose, effortlessly.</h1>
        <p>Log up to 4 readings a day and see daily and monthly reports at a glance.</p>
        <ul><li>📅 Daily, month-to-date &amp; monthly reports</li><li>🎯 Highest, lowest &amp; average</li><li>🔒 Your data stays private</li></ul>
      </section>
      <form className="auth-card" onSubmit={submit}>
        <h2>{mode === 'login' ? 'Welcome back' : 'Create your account'}</h2>
        <p className="muted">{mode === 'login' ? 'Log in to see your readings.' : 'It only takes a minute.'}</p>
        {mode === 'register' && <label>Name<input value={f.name} onChange={set('name')} placeholder="Your name" /></label>}
        <label>Email<input type="email" value={f.email} onChange={set('email')} placeholder="you@example.com" /></label>
        <label>Password<input type="password" value={f.password} onChange={set('password')} placeholder="At least 8 characters" /></label>
        {notice && <p className="notice" role="status">✅ {notice}</p>}
        {error && <p className="error" role="alert">⚠️ {error}</p>}
        <button className="primary">{mode === 'login' ? 'Log in' : 'Sign up'}</button>
        <button type="button" className="link" onClick={switchMode}>
          {mode === 'login' ? 'New here? Create an account' : 'Have an account? Log in'}
        </button>
      </form>
    </div>
  );
}

function ReadingForm({ token, editing, onSaved, onCancel }) {
  const blank = { value: '', date: today(), slot: 'morning' };
  const [f, setF] = useState(editing || blank);
  const [error, setError] = useState('');
  useEffect(() => { setF(editing || blank); setError(''); }, [editing]); // eslint-disable-line

  async function submit(e) {
    e.preventDefault();
    setError('');
    try {
      const body = { value: f.value, date: f.date, slot: f.slot };
      await api(editing ? `/readings/${editing.id}` : '/readings', { method: editing ? 'PUT' : 'POST', body, token });
      setF({ ...blank, date: f.date });
      onSaved();
    } catch (err) { setError(err.message); }
  }
  return (
    <form className="card" onSubmit={submit}>
      <h3>{editing ? '✏️ Edit reading' : '➕ Add a reading'}</h3>
      <div className="chips" role="group" aria-label="Time slot">
        {SLOTS.map(([k, l]) => (
          <button type="button" key={k} className={`chip ${f.slot === k ? 'on' : ''}`} aria-pressed={f.slot === k}
            onClick={() => setF({ ...f, slot: k })}><span>{ICONS[k]}</span>{l}</button>
        ))}
      </div>
      <div className="row">
        <label>Date<input type="date" value={f.date} max={today()} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
        <label>Glucose value
          <div className="suffix"><input inputMode="numeric" placeholder="e.g. 110" value={f.value}
            onChange={(e) => setF({ ...f, value: e.target.value })} /><em>mg/dl</em></div>
        </label>
      </div>
      {error && <p className="error" role="alert">⚠️ {error}</p>}
      <div className="row buttons">
        <button className="primary">{editing ? 'Save changes' : 'Add reading'}</button>
        {editing && <button type="button" className="ghost" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}

function ReportCard({ title, icon, tone, report }) {
  return (
    <div className={`card report ${tone}`}>
      <div className="report-head"><h4>{icon} {title}</h4>
        {report && <span className="range">{report.from === report.to ? report.from : `${report.from} → ${report.to}`}</span>}</div>
      {!report ? <p className="muted">Loading…</p> : report.count === 0 ? (
        <div className="empty"><div>🌱</div><p>No readings for this period yet.</p></div>
      ) : (
        <div className="stats">
          <div><span>Highest</span><b>{report.highest}</b></div>
          <div><span>Lowest</span><b>{report.lowest}</b></div>
          <div><span>Average</span><b>{report.average}</b></div>
          <div><span>Readings</span><b>{report.count}</b></div>
        </div>
      )}
      {report?.readings?.length > 0 && (
        <ul className="day-list">{report.readings.map((r) => (
          <li key={r.id}><span>{ICONS[r.slot]} {slotLabel(r.slot)}</span><Badge value={r.value} /></li>
        ))}</ul>
      )}
    </div>
  );
}

function Reports({ token, version }) {
  const [date, setDate] = useState(today());
  const [data, setData] = useState({});
  const [error, setError] = useState('');
  useEffect(() => {
    setError(''); setData({});
    Promise.all(['daily', 'month-to-date', 'monthly'].map((t) => api(`/reports/${t}?date=${date}`, { token })))
      .then(([daily, mtd, monthly]) => setData({ daily, mtd, monthly }))
      .catch((e) => setError(e.message));
  }, [date, token, version]);
  return (
    <section>
      <div className="section-head"><h3>📊 Reports</h3>
        <label className="inline">Selected date
          <input type="date" value={date} max={today()} onChange={(e) => e.target.value && setDate(e.target.value)} /></label></div>
      {error && <p className="error" role="alert">⚠️ {error}</p>}
      <div className="grid">
        <ReportCard title="Daily" icon="☀️" tone="t1" report={data.daily} />
        <ReportCard title="Month-to-date" icon="📅" tone="t2" report={data.mtd} />
        <ReportCard title="Previous month" icon="🗓️" tone="t3" report={data.monthly} />
      </div>
    </section>
  );
}

function Readings({ token, version, onEdit, onChanged }) {
  const [page, setPage] = useState(1);
  const [res, setRes] = useState({ data: [], total: 0, limit: 10 });
  useEffect(() => { api(`/readings?page=${page}&limit=10`, { token }).then(setRes).catch(() => {}); }, [token, page, version]);
  async function remove(id) {
    if (!window.confirm('Delete this reading?')) return;
    await api(`/readings/${id}`, { method: 'DELETE', token });
    onChanged();
  }
  const pages = Math.max(Math.ceil(res.total / res.limit), 1);
  return (
    <div className="card">
      <h3>🩸 Your readings</h3>
      {res.data.length === 0 ? <div className="empty"><div>📝</div><p>No readings yet. Add your first one above.</p></div> : (
        <div className="table-wrap"><table>
          <thead><tr><th>Date</th><th>Slot</th><th>Value (mg/dl)</th><th /></tr></thead>
          <tbody>{res.data.map((r) => (
            <tr key={r.id}><td>{r.date}</td><td>{ICONS[r.slot]} {slotLabel(r.slot)}</td><td><Badge value={r.value} /></td>
              <td className="actions"><button className="link" onClick={() => { onEdit(r); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Edit</button>
                <button className="link danger" onClick={() => remove(r.id)}>Delete</button></td></tr>
          ))}</tbody></table></div>
      )}
      <div className="pager"><button className="ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>← Prev</button>
        <span>Page {page} of {pages}</span><button className="ghost" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next →</button></div>
      <p className="legend"><span className="badge low">&lt; 70</span> <span className="badge ok">70–180</span> <span className="badge high">&gt; 180</span> Colours are a visual hint only, not medical advice.</p>
    </div>
  );
}

export default function App() {
  const [session, setSession] = useState(() => JSON.parse(localStorage.getItem('sweety') || 'null'));
  const [editing, setEditing] = useState(null);
  const [version, setVersion] = useState(0);
  const save = (s) => { localStorage.setItem('sweety', JSON.stringify(s)); setSession(s); };
  const logout = () => { localStorage.removeItem('sweety'); setSession(null); };
  const refresh = () => { setEditing(null); setVersion((v) => v + 1); };

  if (!session) return <Auth onAuth={save} />;
  return (
    <>
      <header className="topbar"><div className="logo">🍬 Sweety</div>
        <div className="user"><span className="avatar">{session.user.name[0]?.toUpperCase()}</span>
          <span className="uname">{session.user.name}</span><button className="ghost" onClick={logout}>Log out</button></div></header>
      <main>
        <h2 className="hello">Hello, {session.user.name} 👋</h2>
        <ReadingForm token={session.token} editing={editing} onSaved={refresh} onCancel={() => setEditing(null)} />
        <Reports token={session.token} version={version} />
        <Readings token={session.token} version={version} onEdit={setEditing} onChanged={refresh} />
      </main>
    </>
  );
}