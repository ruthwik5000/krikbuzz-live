import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import Icon from './icons.jsx';
import './style.css';

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const API = `${API_BASE}/api`;
const WS_BASE = API_BASE
  ? API_BASE.replace(/^http/, 'ws')
  : `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`;
const AUTH_KEY = 'krikbuzz-auth';
const LEGACY_AUTH_KEY = 'crease-auth';
const routes = [
  ['live', 'Live', 'live'], ['scorecard', 'Scorecard', 'score'],
  ['predict', 'Predict', 'predict'], ['fans', 'Fans', 'fans'], ['ask', 'Ask', 'ask']
];
const buckets = ['0-5', '6-10', '11+'];
const authSaved = () => {
  try { return JSON.parse(localStorage.getItem(AUTH_KEY) || localStorage.getItem(LEGACY_AUTH_KEY)); }
  catch { return null; }
};
const saveAuth = data => {
  localStorage.setItem(AUTH_KEY, JSON.stringify(data));
  localStorage.removeItem(LEGACY_AUTH_KEY);
};
const clearAuth = () => {
  localStorage.removeItem(AUTH_KEY);
  localStorage.removeItem(LEGACY_AUTH_KEY);
};
const ballMark = b => b.wicket ? 'W' : b.extra === 'wide' ? 'Wd' : b.extra === 'noball' ? 'Nb' : b.runs;
const ballLabel = b => {
  if (!b?.state) return `${b?.over || 1}.0`;
  const inOver = b.extra ? b.state.legal % 6 : (b.state.legal % 6 || 6);
  return `${b.over}.${inOver}`;
};
const ballTone = b => {
  if (b.wicket) return 'wicket';
  if (b.extra) return 'extra';
  if (b.runs === 6) return 'six';
  if (b.runs === 4) return 'four';
  if (b.runs === 0) return 'dot';
  return 'run';
};
const overText = legal => `${Math.floor((legal || 0) / 6)}.${(legal || 0) % 6}`;
const shortTime = value => value ? new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
const avatarColor = name => {
  const palette = ['#0d6e4e', '#c62828', '#1565c0', '#ef6c00', '#6a1b9a', '#00695c', '#ad1457'];
  const code = String(name || 'F').split('').reduce((n, ch) => n + ch.charCodeAt(0), 0);
  return palette[code % palette.length];
};
const TEAM_META = {
  mumbai: { name: 'Mumbai Monsoon', short: 'MM', code: 'MUM', cls: 'crest-mm' },
  delhi: { name: 'Delhi Heat', short: 'DH', code: 'DEL', cls: 'crest-dh' }
};

function computePulseLocal(state, recentBalls = [], scenario = null) {
  if (!state) return null;
  const extraRuns = scenario?.runs || 0;
  const extraBalls = scenario?.balls || 0;
  const extraWickets = scenario?.wickets || 0;
  const innings = state.innings || 1;
  const legal = Math.min(120, (state.legal || 0) + extraBalls);
  const runs = (state.runs || 0) + extraRuns;
  const wickets = Math.min(10, (state.wickets || 0) + extraWickets);
  const ballsLeft = Math.max(0, 120 - legal);
  const wicketsLeft = 10 - wickets;
  const crr = legal > 0 ? (runs * 6) / legal : 0;

  const last18 = recentBalls.slice(-18);
  const last12 = recentBalls.slice(-12);
  const recentWkts = last18.filter(b => b.wicket).length + extraWickets;
  const recentRuns = last12.reduce((s, b) => s + b.runs, 0) + extraRuns;
  const recentBallsCount = last12.length + extraBalls;
  const recentRR = recentBallsCount > 0 ? (recentRuns * 6) / recentBallsCount : 0;

  let dotStreak = 0;
  for (let i = recentBalls.length - 1; i >= 0; i--) {
    if (!recentBalls[i].extra && !recentBalls[i].wicket && recentBalls[i].runs === 0) dotStreak++;
    else break;
  }
  if (scenario?.dots) dotStreak += scenario.dots;

  let batWin = 50;
  let rrr = null;
  let needed = null;
  let projected = null;

  if (innings === 2 && state.target != null) {
    needed = Math.max(0, state.target - runs);
    rrr = ballsLeft > 0 ? (needed * 6) / ballsLeft : (needed > 0 ? 99 : 0);
    if (needed <= 0) batWin = 99;
    else if (wicketsLeft <= 0 || ballsLeft <= 0) batWin = 1;
    else {
      const wicketFactor = (wicketsLeft - 5) * 0.38;
      const rateDiff = (8.8 - rrr) * 0.42;
      const momentum = (recentRR - 8.2) * 0.08;
      batWin = Math.round(Math.max(4, Math.min(96, 100 / (1 + Math.exp(-(rateDiff + wicketFactor + momentum))))));
    }
  } else {
    const wicketWeight = 0.55 + (wicketsLeft / 10) * 0.55;
    const effectiveRR = legal >= 6 ? (crr * 0.72 + Math.max(6, recentRR) * 0.28) : 8.2;
    projected = Math.round(runs + (ballsLeft / 6) * effectiveRR * wicketWeight);
    const z = (projected - 165) / 22 + (wicketsLeft - 5) * 0.16;
    batWin = wicketsLeft <= 0
      ? Math.round(Math.max(8, Math.min(92, 100 / (1 + Math.exp(-(runs - 160) / 24)))))
      : Math.round(Math.max(10, Math.min(90, 100 / (1 + Math.exp(-z)))));
  }

  const rawPressure =
    22 +
    recentWkts * 16 +
    Math.min(4, dotStreak) * 7 +
    (ballsLeft <= 30 && ballsLeft > 0 ? 18 : 0) +
    (rrr != null ? Math.max(0, Math.min(28, (rrr - Math.max(6, crr)) * 5.5)) : 0) +
    (innings === 1 && wickets >= 5 ? 12 : 0);
  const pressure = Math.round(Math.max(5, Math.min(99, rawPressure)));
  const pressureLabel =
    pressure >= 80 ? 'MAX TENSION' :
    pressure >= 60 ? 'HEATING UP' :
    pressure >= 40 ? 'BUILDING' : 'CONTROLLED';

  return {
    innings, runs, wickets, legal, ballsLeft, wicketsLeft,
    crr: Number(crr.toFixed(2)),
    rrr: rrr != null ? Number(rrr.toFixed(2)) : null,
    needed, projected,
    batWin, bowlWin: 100 - batWin,
    pressure, pressureLabel,
    dotStreak, recentWkts, recentRuns
  };
}

const SCENARIOS = [
  { id: 'live', label: 'Live', runs: 0, balls: 0, wickets: 0, dots: 0 },
  { id: 'six', label: '+6 Six', runs: 6, balls: 1, wickets: 0, dots: 0 },
  { id: 'wkt', label: '+W Wicket', runs: 0, balls: 1, wickets: 1, dots: 1 },
  { id: 'dots', label: '3 Dots', runs: 0, balls: 3, wickets: 0, dots: 3 },
  { id: 'big', label: 'Big Ov (+16)', runs: 16, balls: 6, wickets: 0, dots: 0 },
  { id: 'collapse', label: 'Collapse (4/2W)', runs: 4, balls: 6, wickets: 2, dots: 1 }
];

async function request(path, { token, body, method } = {}) {
  const response = await fetch(`${API}${path}`, {
    method: method || (body ? 'POST' : 'GET'),
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  let data = {}; try { data = await response.json(); } catch { /* empty responses */ }
  if (!response.ok) throw Object.assign(new Error(data.error || 'Request failed'), { status: response.status });
  return data;
}

function useMatch({ wicketAlerts } = {}) {
  const [balls, setBalls] = useState([]);
  const [chat, setChat] = useState([]);
  const [status, setStatus] = useState('connecting');
  const [recap, setRecap] = useState(null);
  const [celebration, setCelebration] = useState(null);
  const [summary, setSummary] = useState(null);
  const [problem, setProblem] = useState('');
  const seq = useRef(0);
  const stopped = useRef(false);
  const missed = useRef([]);
  const wsRef = useRef(null);
  const burstTimer = useRef(null);
  const alertsRef = useRef(wicketAlerts);
  useEffect(() => { alertsRef.current = wicketAlerts; }, [wicketAlerts]);

  const notifyWicket = useCallback(ball => {
    if (!alertsRef.current || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const title = `WICKET! ${ball.batter} OUT`;
    const body = `${ball.bowler} strikes! Score: ${ball.state?.runs}/${ball.state?.wickets} (${overText(ball.state?.legal)} ov)`;
    if (navigator.serviceWorker?.controller) {
      navigator.serviceWorker.ready
        .then(reg => reg.showNotification(title, { body, icon: '/icon.svg', badge: '/icon.svg', tag: `wicket-${ball.seq}` }))
        .catch(() => {});
    } else {
      try { new Notification(title, { body, icon: '/icon.svg', tag: `wicket-${ball.seq}` }); } catch {}
    }
  }, []);

  const addBall = useCallback((ball, isLiveEvent) => {
    if (ball.seq <= seq.current) return;
    seq.current = ball.seq;
    setBalls(previous => [...previous, ball].slice(-120));
    if (isLiveEvent && (ball.wicket || ball.runs === 6 || ball.runs === 4)) {
      const kind = ball.wicket ? 'wicket' : ball.runs === 6 ? 'six' : 'four';
      const title = ball.wicket ? 'WICKET!' : ball.runs === 6 ? 'MASSIVE SIX!' : 'FOUR!';
      const sub = ball.wicket ? `${ball.bowler} removes ${ball.batter}` : `${ball.batter} off ${ball.bowler}`;
      setCelebration({ id: ball.seq, kind, title, sub });
      if (ball.wicket) notifyWicket(ball);
      clearTimeout(burstTimer.current);
      burstTimer.current = setTimeout(() => setCelebration(null), 2600);
    }
  }, [notifyWicket]);

  useEffect(() => {
    stopped.current = false;
    let retryTimer;
    let catchingUp = false;
    let hasConnected = false;
    let syncedOnce = false;

    initialize();
    request('/matches/demo/chat').then(d => setChat(d.messages || [])).catch(() => {});
    request('/matches/demo/summary').then(d => d.summary && setSummary(d.summary)).catch(() => {});

    async function initialize() {
      try {
        const data = await request('/matches');
        const last = data.matches?.[0]?.lastSeq || 0;
        const from = Math.max(0, last - 60);
        const replay = await request(`/matches/demo/balls?since=${from}`);
        (replay.balls || []).forEach(b => { seq.current = Math.max(seq.current, b.seq); });
        setBalls(replay.balls || []);
        setProblem('');
        connect(hasConnected);
      } catch {
        setProblem('Match service is temporarily unavailable. Reconnecting…');
        setStatus('reconnecting');
        retryTimer = setTimeout(initialize, 2200);
      }
    }

    function connect(isRetry) {
      if (stopped.current) return;
      const ws = new WebSocket(`${WS_BASE}/ws?matchId=demo&since=${seq.current}`);
      wsRef.current = ws;
      catchingUp = isRetry;
      if (isRetry) { missed.current = []; setStatus('reconnecting'); }
      ws.onmessage = event => {
        let message; try { message = JSON.parse(event.data); } catch { return; }
        if (message.type === 'synced') {
          setStatus('live');
          setProblem('');
          if (catchingUp && missed.current.length) {
            const list = missed.current;
            setRecap({
              balls: list.length,
              runs: list.reduce((sum, b) => sum + b.runs, 0),
              wickets: list.filter(b => b.wicket).length,
              from: list[0]?.seq, to: list.at(-1)?.seq
            });
          }
          hasConnected = true;
          syncedOnce = true;
          catchingUp = false;
          missed.current = [];
        } else if (message.type === 'ball') {
          if (catchingUp && message.seq > seq.current) missed.current.push(message);
          addBall(message, syncedOnce && !catchingUp);
        } else if (message.type === 'commentary') {
          setBalls(old => old.map(b => b.seq === message.seq ? { ...b, commentary: message.commentary } : b));
        } else if (message.type === 'chat') {
          setChat(old => [...old, message].slice(-50));
        } else if (message.type === 'innings_summary') {
          setSummary(message);
        }
      };
      ws.onclose = () => {
        if (!stopped.current) {
          setStatus('reconnecting');
          retryTimer = setTimeout(() => connect(true), 1400);
        }
      };
      ws.onerror = () => ws.close();
    }

    return () => {
      stopped.current = true;
      clearTimeout(retryTimer);
      clearTimeout(burstTimer.current);
      wsRef.current?.close();
    };
  }, [addBall]);

  return { balls, chat, status, recap, setRecap, problem, celebration, summary, setSummary };
}

function KrikbuzzLogo({ onClick }) {
  return <button type="button" className="brand" onClick={onClick} aria-label="Krikbuzz Live — go to home">
    <span className="brand-mark">
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <defs>
          <linearGradient id="kb-ball" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#ff8a3d"/>
            <stop offset="100%" stopColor="#d32f2f"/>
          </linearGradient>
        </defs>
        <g stroke="#f5c542" strokeWidth="2.6" strokeLinecap="round">
          <line x1="12" y1="9" x2="12" y2="33"/>
          <line x1="19" y1="7" x2="19" y2="33"/>
          <line x1="26" y1="9" x2="26" y2="33"/>
          <line x1="10" y1="9" x2="18.5" y2="6.8"/>
          <line x1="19.5" y1="6.8" x2="28" y2="9"/>
        </g>
        <circle cx="29" cy="27" r="7.5" fill="url(#kb-ball)" stroke="#fff" strokeWidth="1.4"/>
        <path d="M24.2 22.2c2.6 2.6 6.8 6.8 9.6 9.6" stroke="#fff" strokeWidth="1.1" strokeDasharray="1.8 1.8" fill="none"/>
      </svg>
    </span>
    <span className="brand-word">
      <span className="brand-name">KRIKBUZZ <span className="brand-live-pill">LIVE</span></span>
      <small>INDIA&apos;S REAL-TIME MATCH CENTRE</small>
    </span>
  </button>;
}

function App() {
  const [wicketAlerts, setWicketAlerts] = useState(() => {
    try { return localStorage.getItem('krikbuzz-alerts') === 'on' && typeof Notification !== 'undefined' && Notification.permission === 'granted'; }
    catch { return false; }
  });
  const { balls, chat, status, recap, setRecap, problem, celebration, summary, setSummary } = useMatch({ wicketAlerts });
  const [view, setView] = useState('live');
  const [summaryOpen, setSummaryOpen] = useState(true);
  useEffect(() => { if (summary) setSummaryOpen(true); }, [summary?.cycle, summary?.innings]);
  const [user, setUser] = useState(authSaved);
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState('login');
  const [notice, setNotice] = useState('');
  const [selected, setSelected] = useState(null);
  const [lensOpen, setLensOpen] = useState(false);
  const [leaderboard, setLeaderboard] = useState([]);
  const [scorecard, setScorecard] = useState(null);
  const [scorecardErr, setScorecardErr] = useState('');
  const [prediction, setPrediction] = useState('6-10');
  const [predicted, setPredicted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [qaHistory, setQaHistory] = useState([]);
  const [chatText, setChatText] = useState('');
  const noticeTimer = useRef(null);

  const now = balls.at(-1) || null;
  const state = now?.state || null;
  const battingTeam = state?.innings === 2 ? TEAM_META.delhi : TEAM_META.mumbai;
  const bowlingTeam = state?.innings === 2 ? TEAM_META.mumbai : TEAM_META.delhi;
  const overBalls = useMemo(() => now ? balls.filter(b => b.cycle === now.cycle && b.innings === now.innings && b.over === now.over) : [], [balls, now]);
  const inningsBalls = useMemo(() => now ? balls.filter(b => b.cycle === now.cycle && b.innings === now.innings) : [], [balls, now]);
  const next = useMemo(() => {
    if (!now) return { cycle: 1, innings: 1, over: 1 };
    if (state?.done) return now.innings === 1 ? { cycle: now.cycle, innings: 2, over: 1 } : { cycle: now.cycle + 1, innings: 1, over: 1 };
    return { cycle: now.cycle, innings: now.innings, over: now.over + 1 };
  }, [now, state]);

  const crr = state?.legal ? (state.runs * 6 / state.legal) : 0;
  const ballsLeft = state ? Math.max(0, 120 - (state.legal || 0)) : 120;
  const runsNeeded = state?.target != null ? Math.max(0, state.target - state.runs) : null;
  const rrr = runsNeeded != null && ballsLeft > 0 ? (runsNeeded * 6 / ballsLeft) : 0;
  const projected = state?.legal >= 6 && state?.innings === 1 ? Math.round(crr * 20) : null;
  const recent12Runs = inningsBalls.slice(-12).reduce((sum, b) => sum + b.runs, 0);

  const flash = message => { setNotice(message); clearTimeout(noticeTimer.current); noticeTimer.current = setTimeout(() => setNotice(''), 3800); };
  const toggleAlerts = async () => {
    if (typeof Notification === 'undefined') { flash('Browser notifications are not supported on this device'); return; }
    if (wicketAlerts) {
      setWicketAlerts(false);
      localStorage.setItem('krikbuzz-alerts', 'off');
      flash('Wicket alerts turned off');
      return;
    }
    const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    if (perm === 'granted') {
      setWicketAlerts(true);
      localStorage.setItem('krikbuzz-alerts', 'on');
      flash('Wicket alerts enabled — you will be notified on every wicket!');
    } else {
      flash('Notifications blocked. Allow them in browser settings to get wicket alerts.');
    }
  };
  const goHome = () => { setView('live'); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const openView = id => { setView(id); window.scrollTo({ top: 0, behavior: 'smooth' }); };

  useEffect(() => { if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('/sw.js').catch(() => {}); }, []);
  const refreshBoard = useCallback(() => request('/matches/demo/leaderboard').then(d => setLeaderboard(d.leaderboard || [])).catch(() => {}), []);
  useEffect(() => { refreshBoard(); }, [refreshBoard, now?.over, now?.innings, now?.cycle]);
  useEffect(() => { setPredicted(false); }, [next.cycle, next.innings, next.over]);
  useEffect(() => () => clearTimeout(noticeTimer.current), []);

  // Fetch scorecard once per ball only when needed (Live mini-card & Scorecard page share it)
  useEffect(() => {
    if (view !== 'live' && view !== 'scorecard') return;
    let active = true;
    request('/matches/demo/scorecard')
      .then(value => { if (active) { setScorecard(value); setScorecardErr(''); } })
      .catch(() => { if (active) setScorecardErr('The scorecard is unavailable right now. Try again shortly.'); });
    return () => { active = false; };
  }, [view, now?.seq]);

  const signOut = () => { clearAuth(); setUser(null); flash('Signed out'); };
  const submitAuth = async event => {
    event.preventDefault();
    setBusy(true);
    const form = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const data = await request(`/auth/${authMode === 'signup' ? 'signup' : 'login'}`, { body: form });
      saveAuth(data);
      setUser(data);
      setAuthOpen(false);
      flash(`Welcome to Krikbuzz Live, ${data.user.name}!`);
    } catch (error) { flash(error.message); }
    finally { setBusy(false); }
  };
  const requireUser = () => { if (user) return true; setAuthOpen(true); flash('Sign in to join the match'); return false; };
  const makePrediction = async () => {
    if (!requireUser()) return;
    setBusy(true);
    try {
      await request('/matches/demo/predictions', { token: user.token, body: { innings: next.innings, over: next.over, bucket: prediction } });
      setPredicted(true);
      flash(`Locked ${prediction} runs for Over ${next.over}!`);
      refreshBoard();
    } catch (error) { flash(error.message); if (error.status === 401) signOut(); }
    finally { setBusy(false); }
  };
  const sendChat = async (event, presetText) => {
    if (event) event.preventDefault();
    if (!requireUser()) return;
    const text = String(presetText ?? chatText).trim();
    if (!text) return;
    try {
      await request('/matches/demo/chat', { token: user.token, body: { text } });
      if (!presetText) setChatText('');
    } catch (error) { flash(error.message); if (error.status === 401) signOut(); }
  };
  const ask = async query => {
    if (!requireUser()) return;
    const clean = String(query ?? question).trim();
    if (!clean) return;
    setQuestion(clean);
    setBusy(true);
    setAnswer('');
    try {
      const data = await request('/matches/demo/ask', { token: user.token, body: { question: clean } });
      setAnswer(data.answer);
      setQaHistory(old => [{ q: clean, a: data.answer, at: Date.now() }, ...old].slice(0, 5));
    } catch (error) { setAnswer(error.message); if (error.status === 401) signOut(); }
    finally { setBusy(false); }
  };
  const listen = () => {
    const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Speech) { flash('Voice input is not available in this browser'); return; }
    const recognition = new Speech();
    recognition.lang = 'en-IN';
    recognition.interimResults = false;
    recognition.onresult = event => ask(event.results[0][0].transcript);
    recognition.onerror = () => flash('Could not hear that. Try typing your question.');
    recognition.start();
  };
  const simulate = async () => {
    if (user?.user?.role !== 'admin') return;
    try { await request('/matches/demo/simulate', { method: 'POST', token: user.token }); flash('Delivery bowled!'); }
    catch (error) { flash(error.message); if (error.status === 401) signOut(); }
  };
  const chooseBall = ball => {
    if (selected?.seq === ball.seq && lensOpen) { setLensOpen(false); return; }
    setSelected(ball);
    setLensOpen(true);
  };
  const jumpToAsk = ball => {
    const q = `What changed on delivery ${ballLabel(ball)}?`;
    setQuestion(q);
    openView('ask');
  };
  const quickAskFromRail = q => {
    openView('ask');
    ask(q);
  };

  return <div className="app-shell">
    <header className="topbar">
      <KrikbuzzLogo onClick={goHome}/>
      <nav className="desktop-nav" aria-label="Main navigation">
        {routes.map(([id, label, icon]) => (
          <button key={id} className={view === id ? 'nav-link active' : 'nav-link'} onClick={() => openView(id)}>
            <Icon name={icon} size={16}/>
            <span>{label}</span>
          </button>
        ))}
      </nav>
      <div className="top-actions">
        <span className={`connection ${status}`}>
          <i/><span>{status === 'live' ? 'LIVE FEED' : status === 'reconnecting' ? 'SYNCING' : 'CONNECTING'}</span>
        </span>
        <button className={`alert-toggle ${wicketAlerts ? 'active' : ''}`} onClick={toggleAlerts} title={wicketAlerts ? 'Wicket alerts ON' : 'Enable wicket alerts'} aria-pressed={wicketAlerts} aria-label="Toggle wicket notifications">
          <Icon name="bell" size={15}/><span>{wicketAlerts ? 'Alerts ON' : 'Alerts'}</span>
        </button>
        {user?.user?.role === 'admin' && (
          <button className="admin-sim-btn" onClick={simulate} title="Simulate next ball">
            <Icon name="bolt" size={14}/><span>Bowl Ball</span>
          </button>
        )}
        {user ? (
          <button className="profile-button" onClick={signOut} title="Click to sign out">
            <span className="profile-avatar" style={{ background: avatarColor(user.user.name) }}>
              {user.user.name?.slice(0, 1).toUpperCase()}
            </span>
            <span className="profile-name">{user.user.name}</span>
            <Icon name="logout" size={14}/>
          </button>
        ) : (
          <button className="sign-in" onClick={() => { setAuthMode('login'); setAuthOpen(true); }}>
            <span>Sign in</span><Icon name="arrow" size={15}/>
          </button>
        )}
      </div>
    </header>

    <div className="match-ticker">
      <div className="ticker-left">
        <span className="ticker-badge"><i/> T20 LIVE</span>
        <span className="ticker-venue"><Icon name="pin" size={13}/> Wankhede Stadium, Mumbai</span>
      </div>
      <div className="ticker-stats">
        <span><b>CRR</b> {crr.toFixed(2)}</span>
        {projected != null && <span><b>PROJ</b> {projected}</span>}
        {state?.target != null && <span><b>TARGET</b> {state.target}</span>}
        {runsNeeded != null && state?.innings === 2 && !state?.done && (
          <span className="ticker-need"><b>NEED</b> {runsNeeded} off {ballsLeft} · RRR {rrr.toFixed(2)}</span>
        )}
        <span><b>LAST 12</b> {recent12Runs} runs</span>
      </div>
    </div>

    <main className="main-content">
      <section className={`match-hero ${celebration ? `burst-${celebration.kind}` : ''}`}>
        <img className="hero-photo" src="/images/stadium-hero.jpg" alt="" aria-hidden="true"/>
        <div className="hero-scrim" aria-hidden="true"/>
        {celebration && (
          <div className={`celebration-overlay is-${celebration.kind}`} key={celebration.id} aria-live="assertive">
            <span className="burst-ring"/>
            <strong>{celebration.title}</strong>
            <small>{celebration.sub}</small>
          </div>
        )}
        <div className="hero-grid">
          <div className="hero-main">
            <div className="hero-meta">
              <span className="live-label"><i/> LIVE · DEMO T20</span>
              <span className="meta-sep">•</span>
              <span>INNINGS {state?.innings || 1} OF 2</span>
              <span className="meta-sep">•</span>
              <span>{state?.done ? 'INNINGS COMPLETE' : state?.innings === 2 ? 'CHASE ON' : '20 OVERS'}</span>
            </div>

            <div className="scoreboard-row">
              <div className="hero-team">
                <span className={`team-crest ${battingTeam.cls}`}>{battingTeam.short}</span>
                <div>
                  <span className="team-role">BATTING</span>
                  <strong>{battingTeam.name}</strong>
                </div>
              </div>

              <div className="score-display" aria-live="polite">
                <strong key={`${state?.runs}-${state?.wickets}`}>
                  {state ? `${state.runs}/${state.wickets}` : '—/—'}
                </strong>
                <span className="score-overs">{state ? `${overText(state.legal)} / 20 ov` : 'Waiting for first ball'}</span>
              </div>

              <div className="hero-vs">vs</div>

              <div className="hero-team hero-team-bowl">
                <div>
                  <span className="team-role">BOWLING</span>
                  <strong>{bowlingTeam.name}</strong>
                </div>
                <span className={`team-crest ${bowlingTeam.cls}`}>{bowlingTeam.short}</span>
              </div>
            </div>

            <div className="hero-summary">
              {runsNeeded != null && state?.innings === 2 && !state?.done ? (
                <span className="summary-pill is-chase">
                  <Icon name="flame" size={14}/> {battingTeam.name} need <b>{runsNeeded}</b> runs in <b>{ballsLeft}</b> balls
                </span>
              ) : state?.done ? (
                <span className="summary-pill is-gold">
                  <Icon name="trophy" size={14}/> {state.innings === 1 ? `Innings break — Target ${state.runs + 1}` : 'Match wrapped! Next match starts shortly'}
                </span>
              ) : (
                <span className="summary-pill">
                  <Icon name="bolt" size={14}/> Projected 20-over total: <b>{projected ?? '—'}</b> · CRR <b>{crr.toFixed(2)}</b>
                </span>
              )}
              {now && (
                <span className="summary-last">
                  Last ball: <b className={`mini-ball is-${ballTone(now)}`}>{ballMark(now)}</b> {now.batter} vs {now.bowler}
                </span>
              )}
            </div>
          </div>

          <div className="hero-actions-card">
            <span className="hero-card-kicker">MATCH CENTRE</span>
            <div className="hero-over-big">{state ? overText(state.legal) : '0.0'}<small> OVERS</small></div>
            <div className="hero-progress">
              <div style={{ width: `${Math.min(100, ((state?.legal || 0) / 120) * 100)}%` }}/>
            </div>
            <div className="hero-card-btns">
              <button className="hero-btn-primary" onClick={() => openView('predict')}>
                <Icon name="predict" size={15}/> Predict Over {next.over}
              </button>
              <button className="hero-btn-ghost" onClick={() => openView('scorecard')}>
                Scorecard <Icon name="arrow" size={14}/>
              </button>
            </div>
          </div>
        </div>
      </section>

      {problem && <div className="service-note" role="status"><Icon name="wifi" size={18}/><span>{problem}</span></div>}
      {recap && (
        <section className="catchup" aria-live="polite">
          <span className="catchup-icon"><Icon name="wifi" size={18}/></span>
          <div className="catchup-copy">
            <strong>You&apos;re caught back up!</strong>
            <span>{recap.balls} balls replayed · {recap.runs} runs · {recap.wickets} {recap.wickets === 1 ? 'wicket' : 'wickets'} while disconnected</span>
          </div>
          <div className="catchup-events">
            {balls.filter(b => b.seq >= recap.from && b.seq <= recap.to).slice(-5).map(b => (
              <b key={b.seq} className={`mini-ball is-${ballTone(b)}`}>{ballMark(b)}</b>
            ))}
          </div>
          <button className="catchup-dismiss" onClick={() => setRecap(null)} aria-label="Dismiss catch-up"><Icon name="close" size={17}/></button>
        </section>
      )}

      {summary && summaryOpen && Array.isArray(summary.highlights) && summary.highlights.length > 0 && view === 'live' && (
        <section className="summary-banner" aria-live="polite">
          <div className="summary-banner-head">
            <span className="summary-badge"><Icon name="spark" size={13}/> {summary.aiGenerated ? 'AI INNINGS SUMMARY' : 'INNINGS SUMMARY'}</span>
            <strong>{summary.title}</strong>
            <button className="icon-button" onClick={() => setSummaryOpen(false)} aria-label="Dismiss summary"><Icon name="close" size={16}/></button>
          </div>
          <ul>
            {summary.highlights.map((line, i) => <li key={i}>{line}</li>)}
          </ul>
        </section>
      )}

      {view === 'live' && (
        <>
          <MatchPulseCard inningsBalls={inningsBalls} state={state} battingTeam={battingTeam} bowlingTeam={bowlingTeam}/>
          <LiveView
            balls={balls} inningsBalls={inningsBalls} now={now} overBalls={overBalls}
            scorecard={scorecard} selected={selected} lensOpen={lensOpen}
            closeLens={() => setLensOpen(false)} onSelect={chooseBall}
            next={next} prediction={prediction} setPrediction={setPrediction}
            predicted={predicted} makePrediction={makePrediction} busy={busy}
            openView={openView} askBall={jumpToAsk} leaderboard={leaderboard}
            chat={chat} quickAsk={quickAskFromRail}
          />
        </>
      )}
      {view === 'scorecard' && <ScorecardView data={scorecard} error={scorecardErr} onBack={goHome}/>}
      {view === 'predict' && (
        <PredictionView next={next} prediction={prediction} setPrediction={setPrediction}
          predicted={predicted} makePrediction={makePrediction} busy={busy}
          leaderboard={leaderboard} state={state} battingTeam={battingTeam}/>
      )}
      {view === 'fans' && (
        <FansView chat={chat} chatText={chatText} setChatText={setChatText}
          sendChat={sendChat} leaderboard={leaderboard} user={user} requireUser={requireUser}/>
      )}
      {view === 'ask' && (
        <AskView question={question} setQuestion={setQuestion} answer={answer}
          qaHistory={qaHistory} ask={ask} busy={busy} listen={listen}/>
      )}

      <footer className="site-foot">
        <div className="foot-brand">
          <strong>KRIKBUZZ <span>LIVE</span></strong>
          <span>Real-time cricket scores, predictions &amp; fan commentary</span>
        </div>
        <div className="foot-right">
          <span>Every delivery synced live via WebSocket</span>
          {user?.user?.role === 'admin' && (
            <button onClick={simulate}><Icon name="bolt" size={13}/> Simulate delivery</button>
          )}
        </div>
      </footer>
    </main>

    <nav className="mobile-dock" aria-label="Match navigation">
      {routes.map(([id, label, icon]) => (
        <button key={id} className={view === id ? 'dock-item active' : 'dock-item'} onClick={() => openView(id)} aria-current={view === id ? 'page' : undefined}>
          <Icon name={icon} size={19}/><span>{label}</span>
          {id === 'fans' && chat.length > 0 && <i className="dock-dot"/>}
        </button>
      ))}
    </nav>

    {authOpen && <AuthDialog mode={authMode} setMode={setAuthMode} onClose={() => setAuthOpen(false)} onSubmit={submitAuth} busy={busy}/>}
    {notice && <div className="toast" role="status"><span>{notice}</span><button onClick={() => setNotice('')} aria-label="Dismiss"><Icon name="close" size={15}/></button></div>}
  </div>;
}

function MatchPulseCard({ inningsBalls, state, battingTeam, bowlingTeam }) {
  const [scenarioId, setScenarioId] = useState('live');
  const scenario = SCENARIOS.find(s => s.id === scenarioId) || SCENARIOS[0];
  const base = useMemo(() => computePulseLocal(state, inningsBalls, null), [state, inningsBalls]);
  const current = useMemo(
    () => scenario.id === 'live' ? base : computePulseLocal(state, inningsBalls, scenario),
    [base, state, inningsBalls, scenario]
  );

  // Build rolling win-probability sparkline across last 20 deliveries
  const sparkPoints = useMemo(() => {
    const slice = inningsBalls.slice(-20);
    if (slice.length < 2) return null;
    const pts = slice.map((b, i) => {
      const p = computePulseLocal(b.state, inningsBalls.slice(0, inningsBalls.indexOf(b) + 1));
      const x = (i / (slice.length - 1)) * 180;
      const y = 44 - ((p?.batWin ?? 50) / 100) * 38;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const lastPt = pts.at(-1).split(',');
    return { line: pts.join(' '), lx: lastPt[0], ly: lastPt[1] };
  }, [inningsBalls]);

  if (!base || !current) return null;
  const swing = current.batWin - base.batWin;
  const pressureTone =
    current.pressure >= 80 ? 'max' :
    current.pressure >= 60 ? 'high' :
    current.pressure >= 40 ? 'mid' : 'low';

  return (
    <section className={`panel pulse-card ${scenario.id !== 'live' ? 'is-simulating' : ''}`} aria-label="Match Pulse win probability and what-if simulator">
      <div className="pulse-col pulse-win">
        <div className="pulse-top">
          <span className="pulse-kicker"><Icon name="bolt" size={13}/> MATCH PULSE · WIN PROBABILITY</span>
          {swing !== 0 && (
            <span className={`swing-badge ${swing > 0 ? 'up' : 'down'}`}>
              {swing > 0 ? `+${swing}%` : `${swing}%`} swing
            </span>
          )}
        </div>
        <div className="win-labels">
          <span className="win-bat"><b>{battingTeam.short}</b> {current.batWin}%</span>
          <span className="win-bowl">{current.bowlWin}% <b>{bowlingTeam.short}</b></span>
        </div>
        <div className="win-bar" role="progressbar" aria-valuenow={current.batWin} aria-valuemin={0} aria-valuemax={100} aria-label={`${battingTeam.name} win probability`}>
          <div className={`win-bar-fill ${battingTeam.cls}`} style={{ width: `${current.batWin}%` }}/>
        </div>
        {sparkPoints && (
          <div className="pulse-spark-row">
            <svg viewBox="0 0 180 48" className="pulse-spark" aria-hidden="true">
              <line x1="0" y1="25" x2="180" y2="25" stroke="rgba(15,32,26,0.18)" strokeDasharray="3 3"/>
              <polyline fill="none" stroke="#00a86b" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" points={sparkPoints.line}/>
              <circle cx={sparkPoints.lx} cy={sparkPoints.ly} r="3.8" fill="#ff8f00" stroke="#fff" strokeWidth="1.5"/>
            </svg>
            <small>20-ball win swing</small>
          </div>
        )}
      </div>

      <div className="pulse-col pulse-pressure">
        <div className="pulse-top">
          <span className="pulse-kicker"><Icon name="flame" size={13}/> PRESSURE INDEX</span>
          <span className={`pressure-pill is-${pressureTone}`}>{current.pressureLabel}</span>
        </div>
        <div className="pressure-row">
          <strong>{current.pressure}</strong><small>/100</small>
          <div className="pressure-meter">
            <div className={`pressure-fill is-${pressureTone}`} style={{ width: `${current.pressure}%` }}/>
          </div>
        </div>
        <div className="pressure-meta">
          <span>Dot streak: <b>{current.dotStreak}</b></span>
          <span>Last 18b wkts: <b>{current.recentWkts}</b></span>
          {current.rrr != null
            ? <span>Sim RRR: <b>{current.rrr}</b></span>
            : <span>Proj: <b>{current.projected ?? '—'}</b></span>}
        </div>
      </div>

      <div className="pulse-col pulse-whatif">
        <div className="pulse-top">
          <span className="pulse-kicker">WHAT-IF SIMULATOR</span>
          {scenario.id !== 'live' && <span className="sim-tag">SIMULATING</span>}
        </div>
        <div className="whatif-btns" role="group" aria-label="Simulate what-if match scenario">
          {SCENARIOS.map(s => (
            <button
              type="button"
              key={s.id}
              className={`whatif-btn ${scenarioId === s.id ? 'active' : ''} ${s.id === 'wkt' || s.id === 'collapse' ? 'is-danger' : s.id === 'six' || s.id === 'big' ? 'is-hot' : ''}`}
              onClick={() => setScenarioId(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

function OnTheCrease({ scorecard, now }) {
  const batting = scorecard?.batting || [];
  const bowling = scorecard?.bowling || [];
  const activeBatters = batting.filter(p => !p.out).slice(-2);
  const currentBowler = now ? bowling.find(b => b.name === now.bowler) || bowling.at(-1) : bowling.at(-1);
  return (
    <section className="panel crease-panel">
      <div className="panel-head">
        <span className="panel-title"><Icon name="ball" size={16}/> On the crease</span>
        <span className="panel-chip">LIVE</span>
      </div>
      {activeBatters.length ? (
        <div className="mini-table">
          <div className="mini-head"><span>BATTER</span><span>R</span><span>B</span><span>SR</span></div>
          {activeBatters.map(b => (
            <div className={`mini-row ${now?.batter === b.name ? 'on-strike' : ''}`} key={b.name}>
              <strong>{b.name}{now?.batter === b.name && <em>*</em>}</strong>
              <b>{b.runs}</b>
              <span>{b.balls}</span>
              <span>{b.balls ? (b.runs * 100 / b.balls).toFixed(0) : '0'}</span>
            </div>
          ))}
        </div>
      ) : <p className="panel-muted">Batters will appear once play starts.</p>}
      {currentBowler && (
        <div className="mini-bowler">
          <div>
            <span className="mini-label">BOWLER</span>
            <strong>{currentBowler.name}</strong>
          </div>
          <div className="mini-bowler-figs">
            <span>{overText(currentBowler.legal)} ov</span>
            <b>{currentBowler.wickets}-{currentBowler.runs}</b>
            <small>ECON {currentBowler.legal ? (currentBowler.runs * 6 / currentBowler.legal).toFixed(1) : '0.0'}</small>
          </div>
        </div>
      )}
    </section>
  );
}

function MomentumChart({ inningsBalls }) {
  const [hovered, setHovered] = useState(null);
  const overs = useMemo(() => {
    const map = new Map();
    for (const b of inningsBalls) {
      const entry = map.get(b.over) || { over: b.over, runs: 0, wickets: 0, balls: 0 };
      entry.runs += b.runs;
      if (b.wicket) entry.wickets++;
      entry.balls++;
      map.set(b.over, entry);
    }
    return [...map.values()].sort((a, b) => a.over - b.over).slice(-10);
  }, [inningsBalls]);
  const maxRuns = Math.max(12, ...overs.map(o => o.runs));
  const active = hovered ?? overs.at(-1) ?? null;

  return (
    <section className="panel chart-panel">
      <div className="panel-head">
        <span className="panel-title"><Icon name="chart" size={16}/> Over momentum</span>
        {active && <span className="chart-readout">Ov {active.over}: <b>{active.runs}</b> runs{active.wickets > 0 ? ` · ${active.wickets}W` : ''}</span>}
      </div>
      {overs.length ? (
        <div className="over-bars" role="img" aria-label="Runs per over bar chart">
          {overs.map(o => {
            const h = Math.max(14, Math.round((o.runs / maxRuns) * 100));
            const tier = o.runs >= 11 ? 'big' : o.runs >= 6 ? 'mid' : 'low';
            return (
              <button
                type="button"
                key={o.over}
                className={`bar-col ${active?.over === o.over ? 'is-active' : ''}`}
                onMouseEnter={() => setHovered(o)}
                onFocus={() => setHovered(o)}
                onClick={() => setHovered(o)}
              >
                <span className="bar-val">{o.runs}</span>
                <span className="bar-track">
                  <span className={`bar-fill is-${tier}`} style={{ height: `${h}%` }}/>
                  {o.wickets > 0 && <i className="bar-wkt" title={`${o.wickets} wicket(s)`}/>}
                </span>
                <span className="bar-lbl">{o.over}</span>
              </button>
            );
          })}
        </div>
      ) : <p className="panel-muted">Waiting for over data…</p>}
      <div className="chart-legend">
        <span><i className="lg-low"/> 0–5</span>
        <span><i className="lg-mid"/> 6–10</span>
        <span><i className="lg-big"/> 11+</span>
        <span><i className="lg-wkt"/> Wicket</span>
      </div>
    </section>
  );
}

function QuickStatsPanel({ inningsBalls, scorecard }) {
  const fours = inningsBalls.filter(b => !b.extra && b.runs === 4).length;
  const sixes = inningsBalls.filter(b => !b.extra && b.runs === 6).length;
  const dots = inningsBalls.filter(b => !b.extra && !b.wicket && b.runs === 0).length;
  const extras = scorecard?.extras ?? inningsBalls.filter(b => b.extra).reduce((s, b) => s + b.runs, 0);
  return (
    <section className="panel stats-panel">
      <div className="panel-head">
        <span className="panel-title"><Icon name="flame" size={16}/> Recent highlights</span>
      </div>
      <div className="stat-grid">
        <div className="stat-tile is-four"><strong>{fours}</strong><span>FOURS</span></div>
        <div className="stat-tile is-six"><strong>{sixes}</strong><span>SIXES</span></div>
        <div className="stat-tile"><strong>{dots}</strong><span>DOTS</span></div>
        <div className="stat-tile"><strong>{extras}</strong><span>EXTRAS</span></div>
      </div>
    </section>
  );
}

function OverSpine({ balls, selected, onSelect }) {
  const over = balls[0]?.over || 1;
  const items = balls.map(ball => ({ ball, label: ballLabel(ball) }));
  const legalCount = balls.filter(b => !b.extra).length;
  for (let i = legalCount; i < 6; i++) items.push({ ball: null, label: `${over}.${i + 1}` });
  return <div className="over-spine" aria-label={`Over ${over} ball by ball`}>
    {items.map(({ ball, label }, index) => {
      const current = ball && index === balls.length - 1 && legalCount < 6;
      const tone = ball ? ballTone(ball) : 'empty';
      return <button
        key={ball ? ball.seq : `next-${label}`}
        className={`spine-ball is-${tone} ${current ? 'current' : ''} ${selected?.seq === ball?.seq ? 'chosen' : ''}`}
        onClick={() => ball && onSelect(ball)}
        disabled={!ball}
        aria-label={ball ? `Ball ${label}, ${ball.wicket ? 'wicket' : ball.extra ? ball.extra : `${ball.runs} runs`}` : `Ball ${label}, upcoming`}
      >
        <span className="spine-over">{label}</span>
        <strong>{ball ? ballMark(ball) : '·'}</strong>
        {current && <small>NOW</small>}
      </button>;
    })}
  </div>;
}

function BallLens({ ball, balls, onAsk, onClose }) {
  if (!ball) return null;
  const prior = [...balls].reverse().find(b => b.seq < ball.seq && b.cycle === ball.cycle && b.innings === ball.innings);
  const beforeRuns = prior?.state?.runs ?? Math.max(0, ball.state.runs - ball.runs);
  const beforeWickets = prior?.state?.wickets ?? Math.max(0, ball.state.wickets - Number(ball.wicket));
  const overTotal = balls.filter(b => b.cycle === ball.cycle && b.innings === ball.innings && b.over === ball.over).reduce((n, b) => n + b.runs, 0);
  const move = `Score moved from ${beforeRuns}/${beforeWickets} to ${ball.state.runs}/${ball.state.wickets}.`;
  const result = ball.wicket
    ? `${ball.batter} dismissed by ${ball.bowler}. ${move}`
    : ball.extra === 'wide'
      ? `Wide delivery: ${ball.runs} extra run added. ${move}`
      : ball.extra === 'noball'
        ? `No-ball: ${ball.runs} extra run added. ${move}`
        : `${ball.runs} ${ball.runs === 1 ? 'run' : 'runs'} off ${ball.bowler}. ${move}`;
  return (
    <section className={`lens-panel is-${ballTone(ball)}`} aria-live="polite">
      <div className="lens-heading">
        <span className="lens-icon"><Icon name="spark" size={17}/></span>
        <div>
          <strong>Ball Lens · Delivery {ballLabel(ball)}</strong>
          <small>{ball.bowler} to {ball.batter} · seq #{ball.seq}</small>
        </div>
        <button className="icon-button" onClick={onClose} aria-label="Close Ball Lens"><Icon name="close"/></button>
      </div>
      <div className="lens-score">
        <div><span>BEFORE</span><strong>{beforeRuns}/{beforeWickets}</strong></div>
        <Icon name="arrow" size={18}/>
        <div><span>AFTER</span><strong>{ball.state.runs}/{ball.state.wickets}</strong></div>
        <div className="lens-over"><span>OVER {ball.over} TOTAL</span><strong>{overTotal} runs</strong></div>
      </div>
      <p className="lens-explanation">{result}</p>
      <div className="lens-foot">
        <span className="lens-source"><Icon name="check" size={14}/> Verified from stored deliveries</span>
        <button className="text-action" onClick={() => onAsk(ball)}>Ask about this ball <Icon name="arrow" size={14}/></button>
      </div>
    </section>
  );
}

function LiveView({ balls, inningsBalls, now, overBalls, scorecard, selected, lensOpen, closeLens, onSelect, next, prediction, setPrediction, predicted, makePrediction, busy, openView, askBall, leaderboard, chat, quickAsk }) {
  const [filter, setFilter] = useState('all');
  const filtered = useMemo(() => {
    const rev = [...balls].reverse();
    if (filter === 'boundaries') return rev.filter(b => !b.extra && (b.runs === 4 || b.runs === 6));
    if (filter === 'wickets') return rev.filter(b => b.wicket);
    if (filter === 'extras') return rev.filter(b => b.extra);
    return rev;
  }, [balls, filter]);
  const visible = filtered.slice(0, 12);
  const current = selected || now;

  return (
    <div className="dashboard-grid">
      <aside className="left-rail">
        <OnTheCrease scorecard={scorecard} now={now}/>
        <MomentumChart inningsBalls={inningsBalls}/>
        <QuickStatsPanel inningsBalls={inningsBalls} scorecard={scorecard}/>
      </aside>

      <section className="center-feed">
        {!now ? (
          <div className="panel loading-state">
            <span className="loading-ball"><Icon name="ball" size={26}/></span>
            <strong>Waiting for the opening delivery…</strong>
            <p>Connects automatically and streams every ball live.</p>
          </div>
        ) : <>
          <div className="panel over-card">
            <div className="over-heading">
              <div>
                <span className="over-kicker">CURRENT OVER</span>
                <strong>Over {now.over}</strong>
                <span className="over-bowler">· {now.bowler}</span>
              </div>
              <span className="over-total">{overBalls.reduce((sum, b) => sum + b.runs, 0)} <small>RUNS</small></span>
            </div>
            <OverSpine balls={overBalls} selected={current} onSelect={onSelect}/>
            <div className={`commentary-line is-${ballTone(now)}`}>
              <span className={`commentary-badge is-${ballTone(now)}`}>{ballMark(now)}</span>
              <div>
                <small>LIVE COMMENTARY · {now.bowler} → {now.batter}</small>
                <p>{now.commentary || `${now.bowler} to ${now.batter}`}</p>
              </div>
              <span className="commentary-time">{shortTime(now.at)}</span>
            </div>
          </div>

          {lensOpen && current && <BallLens ball={current} balls={balls} onAsk={askBall} onClose={closeLens}/>}

          <div className="panel feed-card">
            <div className="feed-toolbar">
              <div>
                <h2>Ball-by-ball commentary</h2>
                <span>Showing {visible.length} of {filtered.length} deliveries — tap any ball for Ball Lens</span>
              </div>
              <div className="filter-pills" role="tablist" aria-label="Filter deliveries">
                {[['all', 'All'], ['boundaries', '4s & 6s'], ['wickets', 'Wickets'], ['extras', 'Extras']].map(([key, label]) => (
                  <button key={key} role="tab" aria-selected={filter === key} className={filter === key ? 'filter-pill active' : 'filter-pill'} onClick={() => setFilter(key)}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="ball-feed" aria-live="polite">
              {visible.length ? visible.map((b, i) => (
                <button key={b.seq} className={`delivery-row is-${ballTone(b)} ${b.seq === now.seq ? 'latest' : ''} ${b.seq === selected?.seq && lensOpen ? 'selected' : ''} ${i === 0 && filter === 'all' ? 'arrived' : ''}`} onClick={() => onSelect(b)}>
                  <span className="delivery-over">{ballLabel(b)}</span>
                  <span className={`delivery-result is-${ballTone(b)}`}>{ballMark(b)}</span>
                  <span className="delivery-copy">
                    <strong>{b.wicket ? `${b.batter} OUT` : b.extra ? `${b.batter} (${b.extra === 'wide' ? 'Wide' : 'No-ball'})` : b.runs === 6 ? `${b.batter} · SIX!` : b.runs === 4 ? `${b.batter} · FOUR!` : b.batter}</strong>
                    <small>{b.commentary || `${b.bowler} to ${b.batter}`}</small>
                  </span>
                  <span className="delivery-score">{b.state.runs}/{b.state.wickets}</span>
                  <Icon name="chevron" size={16} className="delivery-chevron"/>
                </button>
              )) : <p className="panel-muted center-note">No {filter} deliveries in the recent window yet.</p>}
            </div>
          </div>
        </>}
      </section>

      <aside className="right-rail">
        <PredictionCard next={next} prediction={prediction} setPrediction={setPrediction} predicted={predicted} makePrediction={makePrediction} busy={busy} compact/>

        <section className="panel image-rail-card">
          <div className="rail-photo-wrap">
            <img src="/images/fans-crowd.jpg" alt="Indian cricket fans cheering in the stands"/>
            <div className="rail-photo-scrim">
              <span className="photo-pill"><i/> LIVE STANDS</span>
              <strong>Fan Zone</strong>
              <small>{chat.length} messages in chat</small>
            </div>
          </div>
          <div className="rail-chat-preview">
            {chat.slice(-2).length ? chat.slice(-2).map((m, i) => (
              <div className="mini-chat" key={m._id || `${m.name}-${i}`}>
                <span className="mini-avatar" style={{ background: avatarColor(m.name) }}>{m.name?.slice(0, 1).toUpperCase()}</span>
                <p><b>{m.name}</b> {m.text}</p>
              </div>
            )) : <p className="panel-muted">Be the first fan to cheer in live chat!</p>}
            <button className="rail-cta" onClick={() => openView('fans')}>
              Open Fan Chat &amp; Leaderboard <Icon name="arrow" size={15}/>
            </button>
          </div>
        </section>

        <section className="panel quick-ask-card">
          <div className="panel-head">
            <span className="panel-title"><Icon name="spark" size={16}/> Ask Krikbuzz</span>
            <span className="panel-chip is-gold">LIVE DATA</span>
          </div>
          <p className="panel-muted">Instant answers straight from recorded balls.</p>
          <div className="quick-chips">
            {['Who is winning?', 'Who hit the most sixes?', 'What happened last over?'].map(q => (
              <button key={q} onClick={() => quickAsk(q)}>{q} <Icon name="arrow" size={13}/></button>
            ))}
          </div>
        </section>

        {leaderboard.length > 0 && (
          <section className="panel mini-board">
            <div className="panel-head">
              <span className="panel-title"><Icon name="trophy" size={16}/> Top Predictors</span>
              <button className="text-action" onClick={() => openView('predict')}>All <Icon name="arrow" size={13}/></button>
            </div>
            <ol>
              {leaderboard.slice(0, 3).map((p, idx) => (
                <li key={p.userId}>
                  <span className={`medal m-${idx + 1}`}>{idx + 1}</span>
                  <strong>{p.name}</strong>
                  <b>{p.points} pts</b>
                </li>
              ))}
            </ol>
          </section>
        )}
      </aside>
    </div>
  );
}

function PredictionCard({ next, prediction, setPrediction, predicted, makePrediction, busy, compact }) {
  return (
    <section className={`panel prediction-card ${compact ? '' : 'prediction-large'}`}>
      <div className="pred-banner">
        <img src="/images/wicket-action.jpg" alt="Cricket ball hitting stumps under stadium lights"/>
        <div className="pred-banner-scrim">
          <span className="photo-pill is-gold"><Icon name="predict" size={12}/> CALL OVER {next.over}</span>
          <h2>How many runs in the next over?</h2>
        </div>
      </div>
      <div className="pred-body">
        {predicted ? (
          <div className="prediction-locked">
            <span><Icon name="check" size={19}/></span>
            <div>
              <strong>Locked in! {prediction} runs</strong>
              <small>Over {next.over} · points update automatically when the over ends.</small>
            </div>
          </div>
        ) : <>
          <div className="bucket-options" role="group" aria-label={`Runs in over ${next.over}`}>
            {buckets.map((bucket, i) => (
              <button key={bucket} className={prediction === bucket ? 'bucket selected' : 'bucket'} aria-pressed={prediction === bucket} onClick={() => setPrediction(bucket)}>
                <strong>{bucket}</strong>
                <span>{['Tight over', 'Steady', 'Big over'][i]}</span>
              </button>
            ))}
          </div>
          <button className="predict-submit" onClick={makePrediction} disabled={busy}>
            {busy ? 'Locking…' : `Lock ${prediction} runs for Over ${next.over}`} <Icon name="arrow" size={16}/>
          </button>
          <p className="prediction-points"><b>10 pts</b> exact bucket · <b>3 pts</b> adjacent bucket</p>
        </>}
      </div>
    </section>
  );
}

function ScorecardView({ data, error, onBack }) {
  const batting = data?.batting || [];
  const bowling = data?.bowling || [];
  const state = data?.state;
  const battingTeam = state?.innings === 2 ? TEAM_META.delhi : TEAM_META.mumbai;
  const bowlingTeam = state?.innings === 2 ? TEAM_META.mumbai : TEAM_META.delhi;
  const maxBatRuns = Math.max(20, ...batting.map(r => r.runs));

  return (
    <div className="secondary-page">
      <div className="section-heading">
        <div>
          <h1>Full Scorecard</h1>
          <p>Live innings totals &amp; player stats — cached for offline viewing.</p>
        </div>
        <div className="heading-actions">
          <span className="data-live offline-ready"><Icon name="check" size={14}/> {data ? 'OFFLINE READY' : 'UPDATING'}</span>
          <button className="subtle-button" onClick={onBack}>Back to Live <Icon name="arrow" size={14}/></button>
        </div>
      </div>
      {error && <div className="service-note" role="alert">{error}</div>}
      <div className="scorecard-grid">
        <section className="panel scorecard-table">
          <div className="table-title">
            <div className="table-team">
              <span className={`team-crest ${battingTeam.cls}`}>{battingTeam.short}</span>
              <div><h2>{battingTeam.name}</h2><span>Batting · Innings {state?.innings || 1}</span></div>
            </div>
            <strong>{state ? `${state.runs}/${state.wickets}` : '—'}<small> ({state ? overText(state.legal) : '0.0'} ov)</small></strong>
          </div>
          <div className="table-head"><span>BATTER</span><span>R</span><span>B</span><span>4s</span><span>6s</span><span>SR</span></div>
          {batting.map(row => (
            <div className="table-row" key={row.name}>
              <div className="batter-cell">
                <strong>{row.name}</strong>
                <small className={row.out ? 'is-out' : 'is-notout'}>{row.out ? `b. ${row.dismissedBy || 'bowler'}` : 'not out'}</small>
                <div className="row-bar"><span style={{ width: `${Math.min(100, (row.runs / maxBatRuns) * 100)}%` }}/></div>
              </div>
              <b>{row.runs}</b>
              <span>{row.balls}</span>
              <span>{row.fours}</span>
              <span>{row.sixes}</span>
              <span>{row.balls ? (row.runs * 100 / row.balls).toFixed(1) : '—'}</span>
            </div>
          ))}
          {!batting.length && <p className="panel-muted center-note">The scorecard fills in after the first delivery.</p>}
          <div className="table-total">
            <span>Extras: <b>{data?.extras || 0}</b></span>
            <span>Total: <strong>{state ? `${state.runs}/${state.wickets}` : '0/0'}</strong></span>
          </div>
        </section>

        <section className="panel scorecard-table">
          <div className="table-title">
            <div className="table-team">
              <span className={`team-crest ${bowlingTeam.cls}`}>{bowlingTeam.short}</span>
              <div><h2>{bowlingTeam.name}</h2><span>Bowling figures</span></div>
            </div>
          </div>
          <div className="table-head bowl-head"><span>BOWLER</span><span>O</span><span>R</span><span>W</span><span>ECON</span></div>
          {bowling.map(row => (
            <div className="table-row bowl-row" key={row.name}>
              <strong>{row.name}</strong>
              <span>{Math.floor(row.legal / 6)}.{row.legal % 6}</span>
              <span>{row.runs}</span>
              <b className={row.wickets > 0 ? 'wkt-num' : ''}>{row.wickets}</b>
              <span>{row.legal ? (row.runs * 6 / row.legal).toFixed(2) : '—'}</span>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}

function PredictionView({ next, prediction, setPrediction, predicted, makePrediction, busy, leaderboard, state, battingTeam }) {
  return (
    <div className="secondary-page">
      <div className="section-heading">
        <div>
          <h1>Over Predictor</h1>
          <p>{battingTeam.name} are {state?.runs ?? 0}/{state?.wickets ?? 0} ({overText(state?.legal || 0)} ov) — lock your call before Over {next.over} starts.</p>
        </div>
        <span className="data-live"><i/> LIVE</span>
      </div>
      <div className="predict-layout">
        <PredictionCard next={next} prediction={prediction} setPrediction={setPrediction} predicted={predicted} makePrediction={makePrediction} busy={busy}/>
        <Leaderboard leaderboard={leaderboard} title="Match Leaderboard"/>
      </div>
    </div>
  );
}

function Leaderboard({ leaderboard, title = 'Leaderboard' }) {
  return (
    <section className="panel leaderboard">
      <div className="panel-head">
        <div>
          <h2 className="panel-h2">{title}</h2>
          <p className="panel-muted">Updated automatically after every over.</p>
        </div>
        <span className="crown-badge"><Icon name="crown" size={18}/></span>
      </div>
      {leaderboard.length ? (
        <ol>
          {leaderboard.slice(0, 10).map((player, index) => (
            <li key={player.userId}>
              <span className={`medal m-${index + 1}`}>{index + 1}</span>
              <span className="rank-avatar" style={{ background: avatarColor(player.name) }}>{player.name?.slice(0, 1).toUpperCase()}</span>
              <strong>{player.name}</strong>
              <b>{player.points}<small> pts</small></b>
            </li>
          ))}
        </ol>
      ) : (
        <div className="leader-empty">
          <span className="empty-crown"><Icon name="trophy" size={24}/></span>
          <strong>Top spot is wide open</strong>
          <p>Lock a prediction for the next over to get on the board!</p>
        </div>
      )}
    </section>
  );
}

function FansView({ chat, chatText, setChatText, sendChat, leaderboard, user, requireUser }) {
  const endRef = useRef(null);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [chat.length]);
  const quickCheers = ['MASSIVE SIX!', 'What a delivery!', 'WICKET!!', 'Come on boys!', 'Super match!'];
  return (
    <div className="secondary-page">
      <section className="fans-hero">
        <img src="/images/fans-crowd.jpg" alt="Cricket fans celebrating in a packed stadium"/>
        <div className="fans-hero-scrim">
          <span className="photo-pill"><i/> LIVE FAN STAND</span>
          <h1>Fans Together</h1>
          <p>Cheer every boundary, react in real time, and climb the Krikbuzz Live leaderboard.</p>
        </div>
      </section>
      <div className="fans-layout">
        <section className="panel chat-panel">
          <div className="chat-header">
            <div><h2>Live Match Chat</h2><p>Keep it respectful · max 5 messages per 10s</p></div>
            <span className="chat-live"><i/> {chat.length} MESSAGES</span>
          </div>
          <div className="chat-messages" aria-live="polite">
            {chat.length ? chat.slice(-45).map((message, i) => (
              <div className="chat-message" key={message._id || `${message.name}-${i}`}>
                <span className="chat-avatar" style={{ background: avatarColor(message.name) }}>{message.name?.slice(0, 1).toUpperCase()}</span>
                <div className="chat-content">
                  <div><strong>{message.name}</strong><time>{shortTime(message.createdAt)}</time></div>
                  <p>{message.text}</p>
                </div>
              </div>
            )) : (
              <div className="chat-empty"><Icon name="fans" size={28}/><strong>Start the stadium roar!</strong><span>Send a message to kick off live fan chat.</span></div>
            )}
            <div ref={endRef}/>
          </div>
          <div className="cheer-chips">
            {quickCheers.map(c => (
              <button type="button" key={c} onClick={() => sendChat(null, c)}>{c}</button>
            ))}
          </div>
          <form className="chat-compose" onSubmit={sendChat}>
            <input aria-label="Chat message" value={chatText} onChange={event => setChatText(event.target.value)} maxLength={300} placeholder={user ? 'React to the match…' : 'Sign in to join fan chat'} onFocus={() => !user && requireUser()}/>
            <button aria-label="Send message" disabled={!chatText.trim()}><Icon name="send" size={17}/></button>
          </form>
        </section>
        <Leaderboard leaderboard={leaderboard}/>
      </div>
    </div>
  );
}

function AskView({ question, setQuestion, answer, qaHistory, ask, busy, listen }) {
  const suggestions = [
    'Who is winning?',
    'Who has scored the most runs?',
    'Who has taken the most wickets?',
    'Who hit the most sixes?',
    'What happened last over?',
    'What is the current run rate?',
    'How many overs are left?'
  ];
  return (
    <div className="secondary-page">
      <div className="section-heading">
        <div><h1>Ask Krikbuzz</h1><p>Instant answers backed strictly by recorded match deliveries.</p></div>
        <span className="grounded-tag"><Icon name="check" size={14}/> MATCH-DATA GROUNDED</span>
      </div>
      <section className="panel ask-surface">
        <div className="ask-intro">
          <span className="ask-emblem"><Icon name="spark" size={24}/></span>
          <h2>Ask anything about this innings.</h2>
          <p>Type or tap the mic to ask about scores, run rates, targets, top scorers, or leading bowlers. If the data isn&apos;t in the match record, Krikbuzz tells you plainly.</p>
        </div>
        <form className="ask-form" onSubmit={event => { event.preventDefault(); ask(question); }}>
          <input value={question} onChange={event => setQuestion(event.target.value)} aria-label="Your match question" placeholder="e.g. Who has scored the most runs?" maxLength={200}/>
          <button className="ask-send" type="submit" disabled={busy || !question.trim()}>{busy ? 'Checking…' : 'Ask'} <Icon name="arrow" size={16}/></button>
          <button className="voice-button" type="button" onClick={listen} aria-label="Ask by voice" title="Ask by voice"><Icon name="mic" size={18}/></button>
        </form>
        <div className="suggested-questions">
          {suggestions.map(q => <button key={q} onClick={() => ask(q)}>{q} <Icon name="arrow" size={13}/></button>)}
        </div>
        {answer && (
          <div className="answer-box" aria-live="polite">
            <span className="answer-mark"><Icon name="spark" size={18}/></span>
            <div><small>KRIKBUZZ LIVE ANSWER</small><p>{answer}</p></div>
          </div>
        )}
        {qaHistory.length > 1 && (
          <div className="qa-history">
            <h3>Recent questions</h3>
            {qaHistory.slice(1).map((item, i) => (
              <div className="qa-item" key={`${item.at}-${i}`}>
                <strong>{item.q}</strong>
                <span>{item.a}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function AuthDialog({ mode, setMode, onClose, onSubmit, busy }) {
  useEffect(() => {
    const key = event => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  return (
    <div className="dialog-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
      <section className="auth-dialog" role="dialog" aria-modal="true" aria-labelledby="auth-title">
        <button className="dialog-close" onClick={onClose} aria-label="Close"><Icon name="close"/></button>
        <div className="auth-brand">KRIKBUZZ <span>LIVE</span></div>
        <h2 id="auth-title">{mode === 'signup' ? 'Join the Pavilion' : 'Welcome back'}</h2>
        <p>{mode === 'signup' ? 'Create a free fan account to predict overs, chat live, and ask Krikbuzz.' : 'Sign in to predict overs, join fan chat, and ask Krikbuzz.'}</p>
        <form onSubmit={onSubmit}>
          {mode === 'signup' && <label>Your name<input name="name" required maxLength={40} autoComplete="name" placeholder="e.g. Aarav"/></label>}
          <label>Email<input name="email" type="email" required maxLength={254} autoComplete="email" placeholder="you@example.com"/></label>
          <label>Password<input name="password" type="password" required minLength={6} maxLength={72} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} placeholder="6–72 characters"/></label>
          <button className="auth-submit" disabled={busy}>{busy ? 'Please wait…' : mode === 'signup' ? 'Create account' : 'Sign in'} <Icon name="arrow" size={16}/></button>
        </form>
        <button className="mode-switch" onClick={() => setMode(mode === 'signup' ? 'login' : 'signup')}>
          {mode === 'signup' ? 'Already have an account? Sign in' : 'New to Krikbuzz Live? Create an account'}
        </button>
      </section>
    </div>
  );
}

createRoot(document.getElementById('root')).render(<App/>);
