/* =========================
   MODAL CUSTOMIZADO
========================= */
function showModal(msg) {
  return new Promise(resolve => {
    document.getElementById("modal-msg").textContent = msg;
    document.getElementById("modal-overlay").classList.remove("hidden");

    const onConfirm = () => { close(); resolve(true);  };
    const onCancel  = () => { close(); resolve(false); };

    function close() {
      document.getElementById("modal-overlay").classList.add("hidden");
      document.getElementById("modal-confirm").removeEventListener("click", onConfirm);
      document.getElementById("modal-cancel").removeEventListener("click",  onCancel);
    }

    document.getElementById("modal-confirm").addEventListener("click", onConfirm);
    document.getElementById("modal-cancel").addEventListener("click",  onCancel);
  });
}

let knownCollectState = null; // evita atualização desnecessária a cada segundo

/* =========================
   TIMER DE EXECUÇÃO (uptime do ESP32)
========================= */
let uptimeBase = null; // segundos recebidos da API
let uptimeLocal = 0;   // conta localmente entre fetches

setInterval(() => {
  if (uptimeBase !== null) {
    uptimeLocal++;
    document.getElementById("clock").textContent = formatTime(uptimeBase + uptimeLocal);
  }
}, 1000);

function formatTime(s) {
  const h   = String(Math.floor(s / 3600)).padStart(2, '0');
  const m   = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const sec = String(s % 60).padStart(2, '0');
  return `${h}:${m}:${sec}`;
}

/* =========================
   FORMULÁRIO
========================= */
function handleOperator() {
  const op = document.getElementById("operator").value;
  document.getElementById("otherOperatorLabel").classList.toggle("hidden", op !== "Outros");
}

async function saveExperiment() {
  const nome     = document.getElementById("expName").value.trim() || "sem_nome";
  const opSel    = document.getElementById("operator").value;
  const operador = opSel === "Outros"
                   ? (document.getElementById("otherOperator").value.trim() || "Outros")
                   : opSel || "sem_operador";
  const tempAlvo = parseFloat(document.getElementById("targetTemp").value) || 0;
  const obs      = document.getElementById("notes").value.trim();

  const ok = await showModal(
    "Iniciar coleta de dados?\n\n" +
    "Experimento: " + nome + "\n" +
    "Operador: " + operador + "\n" +
    "Temp. alvo: " + tempAlvo + " °C\n\n" +
    "Os dados serão salvos automaticamente."
  );
  if (!ok) return;

  const res = await fetch("/api/start", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nome, operador, temp_alvo: tempAlvo, obs })
  });

  if (res.ok) {
    setCollectState(true);
  } else {
    alert("Erro ao iniciar coleta.");
  }
}

/* =========================
   COLETA DE DADOS
========================= */
async function toggleCollection() {
  const toggle = document.getElementById("collectToggle");

  // Toggle só serve para DESLIGAR — ligar é pelo botão Salvar
  if (toggle.checked) {
    toggle.checked = false;
    await showModal("Para iniciar a coleta, preencha os dados e clique em \"Salvar experimento\".\n\nO botão de toggle só pode ser usado para parar a coleta.");
    return;
  }

  const ok = await showModal(
    "Deseja parar a coleta de dados?\n\n" +
    "O arquivo pode ser baixado na parte superior da página em \"Selecionar arquivo → Baixar\".\n\n" +
    "Iniciar uma nova coleta irá apagar os dados atuais."
  );
  if (!ok) {
    toggle.checked = true;
    return;
  }

  await fetch("/api/stop", { method: "POST" });
  setCollectState(false);
  updateFileInfo();
}

function setCollectState(on) {
  const toggle = document.getElementById("collectToggle");
  const el     = document.getElementById("collectState");
  toggle.checked = on;
  el.textContent = on ? "Ligada" : "Desligada";
  el.classList.toggle("on", on);

  // Bloqueia/desbloqueia formulário durante coleta
  const fields = ["expName", "operator", "otherOperator", "targetTemp", "notes"];
  fields.forEach(id => {
    const f = document.getElementById(id);
    if (f) f.disabled = on;
  });
  const btnSalvar = document.querySelector(".btn-primary");
  if (btnSalvar) btnSalvar.disabled = on;
}

/* =========================
   ARQUIVO / DOWNLOAD
========================= */
async function updateFileInfo() {
  try {
    const res  = await fetch("/api/fileinfo");
    const info = await res.json();
    const sel  = document.getElementById("fileSelect");

    if (info.exists) {
      const kb = (info.size / 1024).toFixed(1);
      sel.innerHTML = `<option value="experimento.csv">experimento.csv (${kb} KB)</option>`;
    } else {
      sel.innerHTML = `<option value="">Nenhum arquivo salvo</option>`;
    }
  } catch (e) {}
}

async function downloadFile() {
  const sel = document.getElementById("fileSelect");
  if (!sel.value) {
    await showModal("Nenhum arquivo disponível para download.\n\nInicie e pare uma coleta primeiro.");
    return;
  }
  window.location.href = "/download";
}

/* =========================
   DADOS EM TEMPO REAL
========================= */
function fmt(val, dec = 1) {
  return (val === null || val === undefined) ? "--" : Number(val).toFixed(dec);
}

async function fetchData() {
  let data;
  try {
    const res = await fetch("/api/status");
    data = await res.json();
  } catch (e) {
    return;
  }

  /* ---- Sincroniza estado de coleta entre dispositivos ---- */
  if (data.coleta !== knownCollectState) {
    knownCollectState = data.coleta;
    setCollectState(data.coleta);
    if (data.coleta) updateFileInfo();
  }

  /* ---- Uptime do ESP32 ---- */
  if (data.uptime !== undefined) {
    uptimeBase  = data.uptime;
    uptimeLocal = 0;
    document.getElementById("clock").textContent = formatTime(uptimeBase);
  }

  /* ---- SVG inline ---- */
  setText("T1", `T1: ${fmt(data.T1)} °C`);
  setText("T2", `T2: ${fmt(data.T2)} °C`);
  setText("T3", `T3: ${fmt(data.T3)} °C`);
  setText("T4", `T4: ${fmt(data.T4)} °C`);
  setText("T5", `T5: -- °C`);
  setText("CT1", `I: ${fmt(data.CR1_I, 2)} A | RPM: ${fmt(data.CR1_RPM, 0)}`);
  setText("CT2", `I: ${fmt(data.CR2_I, 2)} A | RPM: ${fmt(data.CR2_RPM, 0)}`);

  /* ---- Histórico para gráfico ---- */
  pushHistory(data);

  /* ---- Badges ---- */
  const isVal = v => v !== null && v !== undefined;
  const badges = [
    { label: "T1", value: fmt(data.T1), unit: "°C",  type: isVal(data.T1) ? "temp"  : "error" },
    { label: "T2", value: fmt(data.T2), unit: "°C",  type: isVal(data.T2) ? "temp"  : "error" },
    { label: "T3", value: fmt(data.T3), unit: "°C",  type: isVal(data.T3) ? "temp"  : "error" },
    { label: "T4", value: fmt(data.T4), unit: "°C",  type: isVal(data.T4) ? "temp"  : "error" },
    { label: "CR1 Corrente", value: fmt(data.CR1_I, 2),   unit: "A",   type: "motor" },
    { label: "CR1 RPM",      value: fmt(data.CR1_RPM, 0), unit: "rpm", type: "motor" },
    { label: "CR2 Corrente", value: fmt(data.CR2_I, 2),   unit: "A",   type: "motor" },
    { label: "CR2 RPM",      value: fmt(data.CR2_RPM, 0), unit: "rpm", type: "motor" },
  ];

  document.getElementById("dataTable").innerHTML = badges.map(b => `
    <div class="reading-badge ${b.type}">
      <span class="badge-label">${b.label}</span>
      <span class="badge-value">${b.value}</span>
      <span class="badge-unit">${b.unit}</span>
    </div>`).join("");
}

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value;
}

/* =========================
   GRÁFICO DE TEMPERATURA
========================= */
const MAX_PTS = 600; // 10 min × 60 s
const COLORS  = { T1: '#f78166', T2: '#2f81f7', T3: '#3fb950', T4: '#e3b341' };
const history = { T1: [], T2: [], T3: [], T4: [] };

function pushHistory(data) {
  ['T1','T2','T3','T4'].forEach(k => {
    const v = (data[k] !== null && data[k] !== undefined) ? Number(data[k]) : NaN;
    history[k].push(v);
    if (history[k].length > MAX_PTS) history[k].shift();
  });
  drawChart();
}

function drawChart() {
  const canvas = document.getElementById('tempChart');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');

  const dpr  = window.devicePixelRatio || 1;
  const W    = canvas.offsetWidth;
  const H    = canvas.offsetHeight;
  canvas.width  = W * dpr;
  canvas.height = H * dpr;
  ctx.scale(dpr, dpr);

  const PAD  = { top: 16, right: 16, bottom: 32, left: 48 };
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top  - PAD.bottom;

  ctx.clearRect(0, 0, W, H);

  // --- Y range ---
  let minT = Infinity, maxT = -Infinity;
  ['T1','T2','T3','T4'].forEach(k =>
    history[k].forEach(v => { if (!isNaN(v)) { minT = Math.min(minT,v); maxT = Math.max(maxT,v); } })
  );
  if (!isFinite(minT)) { minT = 0; maxT = 500; }
  const rng  = Math.max(maxT - minT, 20);
  minT = Math.floor((minT - rng * 0.1) / 10) * 10;
  maxT = Math.ceil ((maxT + rng * 0.1) / 10) * 10;

  // --- grade horizontal ---
  const ySteps = 5;
  ctx.font      = '10px Segoe UI, sans-serif';
  ctx.textAlign = 'right';
  for (let i = 0; i <= ySteps; i++) {
    const y   = PAD.top + (plotH / ySteps) * i;
    const val = maxT - ((maxT - minT) / ySteps) * i;
    ctx.strokeStyle = '#30363d';
    ctx.lineWidth   = 1;
    ctx.beginPath(); ctx.moveTo(PAD.left, y); ctx.lineTo(PAD.left + plotW, y); ctx.stroke();
    ctx.fillStyle = '#8b949e';
    ctx.fillText(Math.round(val) + '°', PAD.left - 6, y + 4);
  }

  // --- labels X ---
  const xLabels = ['-10min','-8min','-6min','-4min','-2min','agora'];
  ctx.textAlign = 'center';
  ctx.fillStyle = '#8b949e';
  for (let i = 0; i <= 5; i++) {
    const x = PAD.left + (plotW / 5) * i;
    ctx.fillText(xLabels[i], x, H - PAD.bottom + 14);
  }

  // --- linhas de temperatura ---
  const n = history.T1.length;
  ['T1','T2','T3','T4'].forEach(k => {
    const arr = history[k];
    if (arr.length < 2) return;
    ctx.strokeStyle = COLORS[k];
    ctx.lineWidth   = 2;
    ctx.lineJoin    = 'round';
    ctx.beginPath();
    let started = false;
    arr.forEach((v, i) => {
      if (isNaN(v)) { started = false; return; }
      const x = PAD.left + ((MAX_PTS - n + i) / MAX_PTS) * plotW;
      const y = PAD.top  + ((maxT - v) / (maxT - minT)) * plotH;
      if (!started) { ctx.moveTo(x, y); started = true; }
      else            ctx.lineTo(x, y);
    });
    ctx.stroke();
  });
}

window.addEventListener('resize', drawChart);

/* =========================
   INICIALIZAÇÃO
========================= */
async function loadHistory() {
  try {
    const res  = await fetch("/api/history");
    const text = await res.text();
    if (!text.trim()) return;

    const lines = text.trim().split('\n');
    // Garante no máximo 600 pontos
    const recent = lines.slice(-MAX_PTS);

    recent.forEach(line => {
      const p = line.split(';');
      if (p.length < 5) return;
      ['T1','T2','T3','T4'].forEach((k, i) => {
        const v = parseFloat(p[i + 1]);
        history[k].push(isNaN(v) ? NaN : v);
      });
    });

    drawChart();
  } catch(e) {}
}

updateFileInfo();
loadHistory();
setInterval(fetchData, 1000);
fetchData();
