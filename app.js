import { firebaseConfig } from './firebase-config.js';
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, signInWithEmailAndPassword, onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, collection, addDoc, doc, updateDoc, deleteDoc,
  onSnapshot, query, where, serverTimestamp, getDoc, setDoc
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const CATEGORIE = ["Carne", "Pesce", "Verdura", "Frutta", "Pane e impasti", "Piatti pronti", "Latticini", "Altro"];

// --- DOM refs ---
const loginScreen = document.getElementById('login-screen');
const appScreen = document.getElementById('app-screen');
const loginForm = document.getElementById('login-form');
const loginEmail = document.getElementById('login-email');
const loginPassword = document.getElementById('login-password');
const loginError = document.getElementById('login-error');
const logoutBtn = document.getElementById('logout-btn');
const userEmailLabel = document.getElementById('user-email');
const chiLabel = document.getElementById('chi-label');

const tabAttivi = document.getElementById('tab-attivi');
const tabStorico = document.getElementById('tab-storico');
const viewAttivi = document.getElementById('view-attivi');
const viewStorico = document.getElementById('view-storico');

const addForm = document.getElementById('add-form');
const nomeInput = document.getElementById('input-nome');
const categoriaSelect = document.getElementById('input-categoria');
const posizioneSelect = document.getElementById('input-posizione');
const quantitaInput = document.getElementById('input-quantita');
const noteInput = document.getElementById('input-note');

const searchInput = document.getElementById('search-input');
const filtroCategoria = document.getElementById('filtro-categoria');
const filtroPosizione = document.getElementById('filtro-posizione');
const listaAttivi = document.getElementById('lista-attivi');

const searchInputStorico = document.getElementById('search-input-storico');
const listaStorico = document.getElementById('lista-storico');

const errorBanner = document.getElementById('error-banner');

function showError(msg) {
  console.error(msg);
  errorBanner.textContent = 'Errore: ' + msg;
  errorBanner.classList.remove('hidden');
}

function clearError() {
  errorBanner.classList.add('hidden');
  errorBanner.textContent = '';
}

// --- Popola le select delle categorie ---
CATEGORIE.forEach(c => {
  const opt = document.createElement('option');
  opt.value = c; opt.textContent = c;
  categoriaSelect.appendChild(opt);

  const fopt = document.createElement('option');
  fopt.value = c; fopt.textContent = c;
  filtroCategoria.appendChild(fopt);
});

// --- Login / Logout ---
loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  loginError.textContent = '';
  try {
    await signInWithEmailAndPassword(auth, loginEmail.value.trim(), loginPassword.value);
  } catch (err) {
    loginError.textContent = 'Accesso non riuscito: controlla email e password.';
  }
});

logoutBtn.addEventListener('click', () => signOut(auth));

let currentUserName = '';
let unsubActive = null;
let unsubHistory = null;

onAuthStateChanged(auth, async (user) => {
  if (user) {
    loginScreen.classList.add('hidden');
    appScreen.classList.remove('hidden');
    userEmailLabel.textContent = user.email;
    try {
      await ensureUserName(user);
      listenItems();
    } catch (err) {
      showError(err.message || String(err));
    }
  } else {
    appScreen.classList.add('hidden');
    loginScreen.classList.remove('hidden');
    loginForm.reset();
    if (unsubActive) unsubActive();
    if (unsubHistory) unsubHistory();
  }
});

// Al primo accesso chiede il nome (usato per etichettare "chi" ha aggiunto l'item)
async function ensureUserName(user) {
  const ref = doc(db, 'users', user.uid);
  const snap = await getDoc(ref);
  if (snap.exists() && snap.data().nome) {
    currentUserName = snap.data().nome;
  } else {
    let nome = '';
    while (!nome) {
      nome = (prompt('Come ti chiami? Verrà mostrato accanto agli alimenti che aggiungi.') || '').trim();
    }
    await setDoc(ref, { nome, email: user.email });
    currentUserName = nome;
  }
  chiLabel.textContent = currentUserName;
}

// --- Tabs ---
tabAttivi.addEventListener('click', () => switchTab('attivi'));
tabStorico.addEventListener('click', () => switchTab('storico'));

function switchTab(tab) {
  const isAttivi = tab === 'attivi';
  tabAttivi.classList.toggle('active', isAttivi);
  tabStorico.classList.toggle('active', !isAttivi);
  viewAttivi.classList.toggle('hidden', !isAttivi);
  viewStorico.classList.toggle('hidden', isAttivi);
}

// --- Aggiunta item ---
addForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearError();
  const nome = nomeInput.value.trim();
  if (!nome) return;
  try {
    await addDoc(collection(db, 'items'), {
      nome,
      categoria: categoriaSelect.value,
      posizione: posizioneSelect.value,
      quantita: quantitaInput.value.trim(),
      note: noteInput.value.trim(),
      chi: currentUserName,
      dataInserimento: serverTimestamp(),
      dataRimozione: null,
      attivo: true
    });
    addForm.reset();
    nomeInput.focus();
  } catch (err) {
    showError(err.message || String(err));
  }
});

// --- Ascolto in tempo reale su Firestore ---
let activeItems = [];
let historyItems = [];

// Nota: le query filtrano solo su "attivo" (indice singolo, automatico in
// Firestore). L'ordinamento per data viene fatto qui in JS invece che con
// orderBy() nella query, perché un orderBy su un campo diverso da quello del
// filtro richiederebbe di creare manualmente un indice composito nella
// console Firebase: con pochi elementi come questi, ordinare lato client è
// molto più semplice e non richiede alcuna configurazione aggiuntiva.
function msOf(ts) {
  return ts && ts.toMillis ? ts.toMillis() : (ts ? new Date(ts).getTime() : 0);
}

function listenItems() {
  const qActive = query(collection(db, 'items'), where('attivo', '==', true));
  unsubActive = onSnapshot(qActive, snap => {
    clearError();
    activeItems = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    activeItems.sort((a, b) => msOf(a.dataInserimento) - msOf(b.dataInserimento));
    renderActive();
  }, err => showError(err.message || String(err)));

  const qHistory = query(collection(db, 'items'), where('attivo', '==', false));
  unsubHistory = onSnapshot(qHistory, snap => {
    clearError();
    historyItems = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    historyItems.sort((a, b) => msOf(b.dataRimozione) - msOf(a.dataRimozione));
    renderHistory();
  }, err => showError(err.message || String(err)));
}

// --- Utility ---
function fmtDate(ts) {
  if (!ts) return '—';
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  return d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function giorniTrascorsi(ts) {
  if (!ts) return null;
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  return Math.max(0, Math.floor((Date.now() - d.getTime()) / 86400000));
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str ?? '';
  return div.innerHTML;
}

// --- Render: In freezer ---
function renderActive() {
  const filtro = filtroCategoria.value;
  const filtroPos = filtroPosizione.value;
  const cerca = searchInput.value.trim().toLowerCase();
  const list = activeItems.filter(it =>
    (!filtro || it.categoria === filtro) &&
    (!filtroPos || it.posizione === filtroPos) &&
    (!cerca || it.nome.toLowerCase().includes(cerca))
  );

  listaAttivi.innerHTML = '';
  if (list.length === 0) {
    listaAttivi.innerHTML = '<p class="empty">Nessun alimento trovato.</p>';
    return;
  }

  list.forEach(it => {
    const giorni = giorniTrascorsi(it.dataInserimento);
    const card = document.createElement('div');
    card.className = 'item-card';
    card.innerHTML = `
      <div class="item-main">
        <div class="item-title">${escapeHtml(it.nome)}<span class="badge">${escapeHtml(it.categoria || 'Altro')}</span>${it.posizione ? `<span class="badge badge-pos">${escapeHtml(it.posizione)}</span>` : ''}</div>
        <div class="item-meta">
          Inserito il ${fmtDate(it.dataInserimento)}${giorni !== null ? ` (${giorni} ${giorni === 1 ? 'giorno fa' : 'giorni fa'})` : ''}
          ${it.quantita ? ` · ${escapeHtml(it.quantita)}` : ''}
          ${it.chi ? ` · da ${escapeHtml(it.chi)}` : ''}
        </div>
        ${it.note ? `<div class="item-note">${escapeHtml(it.note)}</div>` : ''}
      </div>
      <div class="item-actions">
        <button class="btn-remove" data-id="${it.id}">Tolto dal freezer</button>
        <button class="btn-delete" data-id="${it.id}" title="Elimina voce">✕</button>
      </div>
    `;
    listaAttivi.appendChild(card);
  });

  listaAttivi.querySelectorAll('.btn-remove').forEach(btn => {
    btn.addEventListener('click', () => markRemoved(btn.dataset.id));
  });
  listaAttivi.querySelectorAll('.btn-delete').forEach(btn => {
    btn.addEventListener('click', () => deleteItemConfirm(btn.dataset.id));
  });
}

// --- Render: Storico ---
function renderHistory() {
  const cerca = searchInputStorico.value.trim().toLowerCase();
  const list = historyItems.filter(it => !cerca || it.nome.toLowerCase().includes(cerca));

  listaStorico.innerHTML = '';
  if (list.length === 0) {
    listaStorico.innerHTML = '<p class="empty">Nessun alimento nello storico.</p>';
    return;
  }

  list.forEach(it => {
    const card = document.createElement('div');
    card.className = 'item-card';
    card.innerHTML = `
      <div class="item-main">
        <div class="item-title">${escapeHtml(it.nome)}<span class="badge">${escapeHtml(it.categoria || 'Altro')}</span>${it.posizione ? `<span class="badge badge-pos">${escapeHtml(it.posizione)}</span>` : ''}</div>
        <div class="item-meta">
          Inserito il ${fmtDate(it.dataInserimento)} · tolto il ${fmtDate(it.dataRimozione)}
          ${it.quantita ? ` · ${escapeHtml(it.quantita)}` : ''}
          ${it.chi ? ` · da ${escapeHtml(it.chi)}` : ''}
        </div>
        ${it.note ? `<div class="item-note">${escapeHtml(it.note)}</div>` : ''}
      </div>
      <div class="item-actions">
        <button class="btn-restore" data-id="${it.id}">Rimetti nel freezer</button>
        <button class="btn-delete" data-id="${it.id}" title="Elimina voce">✕</button>
      </div>
    `;
    listaStorico.appendChild(card);
  });

  listaStorico.querySelectorAll('.btn-restore').forEach(btn => {
    btn.addEventListener('click', () => restoreItem(btn.dataset.id));
  });
  listaStorico.querySelectorAll('.btn-delete').forEach(btn => {
    btn.addEventListener('click', () => deleteItemConfirm(btn.dataset.id));
  });
}

// --- Azioni sugli item ---
async function markRemoved(id) {
  if (!confirm('Segnare questo alimento come tolto dal freezer?')) return;
  clearError();
  try {
    await updateDoc(doc(db, 'items', id), {
      attivo: false,
      dataRimozione: serverTimestamp()
    });
  } catch (err) {
    showError(err.message || String(err));
  }
}

async function restoreItem(id) {
  if (!confirm('Rimettere questo alimento nell\'elenco "In freezer"?')) return;
  clearError();
  try {
    await updateDoc(doc(db, 'items', id), {
      attivo: true,
      dataRimozione: null
    });
  } catch (err) {
    showError(err.message || String(err));
  }
}

async function deleteItemConfirm(id) {
  if (!confirm('Eliminare definitivamente questa voce? Non sarà più recuperabile.')) return;
  clearError();
  try {
    await deleteDoc(doc(db, 'items', id));
  } catch (err) {
    showError(err.message || String(err));
  }
}

// --- Filtri ---
filtroCategoria.addEventListener('change', renderActive);
filtroPosizione.addEventListener('change', renderActive);
searchInput.addEventListener('input', renderActive);
searchInputStorico.addEventListener('input', renderHistory);
