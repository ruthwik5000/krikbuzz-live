import { useEffect, useState } from 'react';

export default function Panels({ now, chat }) {
  const [auth, setAuth] = useState(() => { try { return JSON.parse(localStorage.getItem('auth')); } catch { return null; } });
  const [signup, setSignup] = useState(false);
  const [note, setNote] = useState('');
  const [board, setBoard] = useState([]);
  const [reply, setReply] = useState('');
  const [q, setQ] = useState('');

  async function api(path, body) {
    try {
      const r = await fetch('/api/' + path, body && { method: 'POST', body: JSON.stringify(body),
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth?.token}` } });
      const data = await r.json();
      if (r.status === 401 && auth) { setAuth(null); localStorage.removeItem('auth'); }
      setNote(r.ok ? '' : data.error);
      return r.ok ? data : null;
    } catch { setNote('No connection. Try again.'); return null; }
  }
  useEffect(() => { api('matches/demo/leaderboard').then(d => d && setBoard(d.leaderboard)); }, [now?.over]);

  const submit = fn => e => { e.preventDefault(); fn(Object.fromEntries(new FormData(e.target)), e.target); };
  const login = submit(async body => {
    const d = await api(`auth/${signup ? 'signup' : 'login'}`, body);
    if (d) { setAuth(d); localStorage.setItem('auth', JSON.stringify(d)); }
  });
  const open = !now ? { innings: 1, over: 1 } : now.state.done
    ? { innings: now.innings === 1 ? 2 : 1, over: 1 } : { innings: now.innings, over: now.over + 1 };
  const ask = async question => {
    const d = await api('matches/demo/ask', { question });
    if (d) setReply(d.answer);
  };
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  const listen = () => {
    const r = new Speech();
    r.lang = 'en-IN';
    r.onresult = e => { const t = e.results[0][0].transcript; setQ(t); ask(t); };
    r.onerror = () => setNote('Could not hear you. Type your question.');
    r.start();
  };

  return <>
    {note && <aside role="alert">{note}</aside>}
    {!auth ? <form onSubmit={login}>
      <h2>{signup ? 'Create an account' : 'Log in to play and chat'}</h2>
      {signup && <input name="name" aria-label="Name" placeholder="Name" required />}
      <input name="email" type="email" aria-label="Email" placeholder="Email" required />
      <input name="password" type="password" aria-label="Password" placeholder="Password" minLength="6" required />
      <button>{signup ? 'Sign up' : 'Log in'}</button>
      <button type="button" onClick={() => setSignup(!signup)}>{signup ? 'I have an account' : 'I am new here'}</button>
    </form> : <>
      {open.over <= 20 && <section>
        <h2>Call over {open.over}</h2>
        {['0-5', '6-10', '11+'].map(bucket => <button key={bucket} onClick={async () =>
          (await api('matches/demo/predictions', { ...open, bucket })) && setNote(`Locked in ${bucket} for over ${open.over}`)}>{bucket} runs</button>)}
      </section>}
      <section>
        <h2>Ask the match</h2>
        <form onSubmit={submit(() => ask(q))}>
          <input aria-label="Question" placeholder="Who is the top scorer?" value={q} onChange={e => setQ(e.target.value)} required />
          <button>Ask</button>
          {Speech && <button type="button" onClick={listen}>Speak</button>}
        </form>
        <p aria-live="polite">{reply}</p>
      </section>
    </>}
    <section>
      <h2>Leaderboard</h2>
      {board.length ? <ol>{board.map(r => <li key={r.userId}>{r.name}: {r.points}</li>)}</ol> : <p>No predictions yet. Make the first call.</p>}
    </section>
    <section>
      <h2>Fan chat</h2>
      <ul>{chat.length ? chat.map(m => <li key={m._id}><b>{m.name}</b> {m.text}</li>) : <li>Say hello to start the chat.</li>}</ul>
      {auth && <form onSubmit={submit(async (body, form) => (await api('matches/demo/chat', body)) && form.reset())}>
        <input name="text" aria-label="Message" maxLength="300" required />
        <button>Send</button>
      </form>}
    </section>
  </>;
}
