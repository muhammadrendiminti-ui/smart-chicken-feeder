// =====================================
// SMART FEEDER - MQTT EMQX
// =====================================

const MQTT_CONFIG = {
  broker: 'wss://broker.emqx.io:8084/mqtt',
  commandTopic: 'smartfeeder/rendi2026/cmd',
  statusTopic: 'smartfeeder/rendi2026/state',
  clientId: 'smartfeeder-web-' + Math.random().toString(16).slice(2, 12)
};

const $ = (id) => document.getElementById(id);

let mqttClient = null;

let feedCount = Number(localStorage.getItem('sf_feed_count') || 0);

let historyItems = JSON.parse(
  localStorage.getItem('sf_history') || '[]'
);

let schedules = JSON.parse(
  localStorage.getItem('sf_schedules') ||
  '{"Pagi":"07:00","Siang":"12:00","Sore":"17:00"}'
);

let device = {
  esp: 'Menunggu',
  servo: 'Tertutup',
  mode: 'Otomatis'
};

let pendingFeedSource = 'Website';

// =====================================
// TOAST NOTIFICATION
// =====================================

function showToast(message) {
  const toast = $('toast');

  toast.textContent = message;
  toast.classList.add('show');

  clearTimeout(showToast.timer);

  showToast.timer = setTimeout(() => {
    toast.classList.remove('show');
  }, 2800);
}

// =====================================
// STATUS KONEKSI
// =====================================

function setConnection(connected) {

  $('connectionText').textContent =
    connected ? 'MQTT Terhubung' : 'MQTT Terputus';

  $('sidebarConnection').textContent =
    connected ? 'Broker terhubung' : 'Broker tidak terhubung';

  $('controlBroker').textContent =
    connected ? 'Terhubung' : 'Terputus';

  $('monitorBroker').textContent =
    connected ? 'Terhubung' : 'Terputus';

  $('headerDot').classList.toggle('connected', connected);

  document.querySelector('.sidebar-bottom .dot')
    .classList.toggle('connected', connected);
}

// =====================================
// KONEKSI MQTT
// =====================================

function connectMQTT() {

  if (!window.mqtt) {
    setConnection(false);
    showToast('Library MQTT gagal dimuat.');
    return;
  }

  mqttClient = mqtt.connect(MQTT_CONFIG.broker, {
    clientId: MQTT_CONFIG.clientId,
    clean: true,
    connectTimeout: 10000,
    reconnectPeriod: 3000,
    protocolVersion: 4
  });

  mqttClient.on('connect', () => {

    setConnection(true);

    mqttClient.subscribe(
      MQTT_CONFIG.statusTopic,
      { qos: 0 },
      (err) => {

        if (err) {
          showToast('Gagal berlangganan topic status.');
        } else {
          showToast('Terhubung ke broker MQTT EMQX.');
        }

      }
    );

  });

  mqttClient.on('reconnect', () => setConnection(false));

  mqttClient.on('offline', () => setConnection(false));

  mqttClient.on('close', () => setConnection(false));

  mqttClient.on('error', (error) => {
    console.warn('MQTT:', error.message);
    setConnection(false);
  });

  mqttClient.on('message', (topic, message) => {

    if (topic !== MQTT_CONFIG.statusTopic) return;

    const raw = message.toString().trim();

    $('lastPayload').textContent = raw;

    handleDeviceMessage(raw);

  });

}

// =====================================
// MENERIMA PESAN ESP32
// =====================================

function handleDeviceMessage(message) {

  if (message === 'ESP32_ONLINE') {

    device.esp = 'Online';

    renderDevice();

    addHistory(
      'ESP32 terhubung',
      'ESP32 Wokwi',
      'Online'
    );

  }

  else if (message === 'SEDANG_MEMBERI_PAKAN') {

    device.esp = 'Online';
    device.servo = 'Terbuka';

    renderDevice();

    addHistory(
      'Proses pemberian pakan',
      pendingFeedSource,
      'Sedang berlangsung'
    );

  }

  else if (message === 'PAKAN_SELESAI') {

    device.esp = 'Online';
    device.servo = 'Tertutup';

    renderDevice();

    feedCount++;

    localStorage.setItem(
      'sf_feed_count',
      String(feedCount)
    );

    renderFeedCount();

    addHistory(
      'Pemberian pakan selesai',
      pendingFeedSource,
      'Berhasil'
    );

    showToast('ESP32 mengonfirmasi pemberian pakan selesai.');

  }

  else if (message.startsWith('JADWAL_OK')) {

    addHistory(
      'Jadwal pakan diperbarui',
      'Website',
      'Diterima ESP32'
    );

    showToast('Jadwal berhasil diterapkan pada ESP32.');

  }

  else if (message === 'JADWAL_ERROR') {

    showToast('Format jadwal ditolak oleh ESP32.');

  }

  else {

    addHistory(
      'Status perangkat',
      'ESP32 Wokwi',
      message
    );

  }

}

// =====================================
// MEMPERBARUI TAMPILAN STATUS
// =====================================

function renderDevice() {

  $('dashEsp').textContent = device.esp;

  $('dashEspNote').textContent =
    device.esp === 'Online'
      ? 'ESP32 mengirim status melalui MQTT'
      : 'Menunggu status dari ESP32';

  $('dashServo').textContent = device.servo;

  $('dashMode').textContent = device.mode;

  $('controlEsp').textContent = device.esp;

  $('controlServo').textContent = device.servo;

  $('controlMode').textContent = device.mode;

  $('monitorEsp').textContent = device.esp;

  $('monitorEspNote').textContent =
    device.esp === 'Online'
      ? 'Status diterima dari ESP32'
      : 'Belum menerima status';

  $('monitorServo').textContent = device.servo;

  $('monitorMode').textContent = device.mode;

}

// =====================================
// MENGIRIM PERINTAH MQTT
// =====================================

function publishCommand(payload, activity) {

  if (!mqttClient || !mqttClient.connected) {

    showToast('MQTT belum terhubung. Perintah tidak dikirim.');

    $('commandMessage').textContent =
      'Gagal: broker MQTT belum terhubung.';

    addHistory(
      activity,
      'Website',
      'Gagal - MQTT terputus'
    );

    return false;

  }

  mqttClient.publish(
    MQTT_CONFIG.commandTopic,
    payload,
    {
      qos: 0,
      retain: false
    },
    (error) => {

      if (error) {
        showToast('Gagal mengirim perintah.');
        return;
      }

      showToast('Perintah dikirim. Menunggu konfirmasi ESP32.');

    }
  );

  return true;

}

// =====================================
// PEMBERIAN PAKAN MANUAL
// =====================================

function feedNow() {

  pendingFeedSource = 'Website (manual)';

  const sent = publishCommand(
    'BERI_PAKAN',
    'Perintah pakan manual'
  );

  $('commandMessage').textContent =
    sent
      ? 'Perintah dikirim. Menunggu status dari ESP32...'
      : 'Perintah belum terkirim.';

}

// =====================================
// JUMLAH PAKAN
// =====================================

function renderFeedCount() {

  $('feedCount').textContent = `${feedCount} kali`;

}

// =====================================
// RIWAYAT AKTIVITAS
// =====================================

function addHistory(activity, source, status) {

  historyItems.unshift({
    time: new Date().toLocaleString('id-ID'),
    activity,
    source,
    status
  });

  historyItems = historyItems.slice(0, 100);

  localStorage.setItem(
    'sf_history',
    JSON.stringify(historyItems)
  );

  renderHistory();
  renderRecent();

}

function renderHistory() {

  const body = $('historyBody');

  if (!historyItems.length) {

    body.innerHTML =
      '<tr><td colspan="4" class="empty-cell">Belum ada riwayat.</td></tr>';

    return;

  }

  body.innerHTML = historyItems.map(item => `
    <tr>
      <td>${escapeHTML(item.time)}</td>
      <td>${escapeHTML(item.activity)}</td>
      <td>${escapeHTML(item.source)}</td>
      <td>${escapeHTML(item.status)}</td>
    </tr>
  `).join('');

}

function renderRecent() {

  $('recentActivity').textContent =
    historyItems.length
      ? `${historyItems[0].time} — ${historyItems[0].activity} (${historyItems[0].status})`
      : 'Belum ada aktivitas.';

}

function escapeHTML(value) {

  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[char]));

}

// =====================================
// JADWAL PAKAN
// =====================================

function renderSchedules() {

  const html = Object.entries(schedules)
    .map(([label, time]) => `
      <div class="schedule-item">
        <span>${label}</span>
        <strong>${escapeHTML(time)}</strong>
      </div>
    `).join('');

  $('dashboardSchedule').innerHTML = html;

  $('savedSchedule').innerHTML = html;

  $('morningTime').value = schedules.Pagi;
  $('noonTime').value = schedules.Siang;
  $('eveningTime').value = schedules.Sore;

}

function saveSchedule() {

  schedules = {
    Pagi: $('morningTime').value,
    Siang: $('noonTime').value,
    Sore: $('eveningTime').value
  };

  localStorage.setItem(
    'sf_schedules',
    JSON.stringify(schedules)
  );

  renderSchedules();

  // Format pesan jadwal:
  // JADWAL|HH:MM|HH:MM|HH:MM

  const command =
    `JADWAL|${schedules.Pagi}|${schedules.Siang}|${schedules.Sore}`;

  const sent = publishCommand(
    command,
    'Mengubah jadwal pakan'
  );

  $('scheduleMessage').textContent =
    sent
      ? 'Jadwal dikirim ke ESP32. Menunggu konfirmasi perangkat.'
      : 'Jadwal tersimpan di browser, tetapi belum terkirim ke ESP32.';

}

// =====================================
// NAVIGASI HALAMAN
// =====================================

document.querySelectorAll('.nav-link').forEach(button => {

  button.addEventListener('click', () => {

    document.querySelectorAll('.nav-link')
      .forEach(item => item.classList.remove('active'));

    document.querySelectorAll('.page')
      .forEach(page => page.classList.remove('active'));

    button.classList.add('active');

    $('page-' + button.dataset.page)
      .classList.add('active');

    $('pageTitle').textContent =
      button.textContent.trim().replace(/^[▦◉◷⌁▤]\s*/, '');

  });

});

// =====================================
// EVENT BUTTON
// =====================================

$('quickFeed').addEventListener('click', feedNow);

$('manualFeed').addEventListener('click', feedNow);

$('saveSchedule').addEventListener('click', saveSchedule);

$('clearHistory').addEventListener('click', () => {

  if (!confirm('Yakin ingin menghapus semua riwayat aktivitas?')) {
    return;
  }

  historyItems = [];

  localStorage.removeItem('sf_history');

  renderHistory();
  renderRecent();

  showToast('Riwayat berhasil dihapus.');

});

// =====================================
// INISIALISASI WEBSITE
// =====================================

renderDevice();

renderFeedCount();

renderSchedules();

renderHistory();

renderRecent();

connectMQTT();