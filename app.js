// ==================================================
// CAU HINH FIREBASE REALTIME DATABASE
// ==================================================
const DEFAULT_FIREBASE_URL = "https://nhaxe-iot-default-rtdb.asia-southeast1.firebasedatabase.app";
const STORAGE_KEY = "nhaxe_firebase_url";

let db = null;
let lastUpdatedAt = 0;
let serverTimeOffset = 0;
let allEvents = [];
let currentFilter = "ALL";

// DOM elements
const connectionBadge = document.getElementById("connectionBadge");
const connectionText = document.getElementById("connectionText");
const rtcClock = document.getElementById("rtcClock");
const configBanner = document.getElementById("configBanner");

const statEmpty = document.getElementById("statEmpty");
const statCars = document.getElementById("statCars");
const statCards = document.getElementById("statCards");
const statParkingText = document.getElementById("statParkingText");
const capacityBar = document.getElementById("capacityBar");

const slot1Card = document.getElementById("slot1Card");
const slot1Status = document.getElementById("slot1Status");
const slot2Card = document.getElementById("slot2Card");
const slot2Status = document.getElementById("slot2Status");

const barrierInCard = document.getElementById("barrierInCard");
const barrierOutCard = document.getElementById("barrierOutCard");
const barrierInStatus = document.getElementById("barrierInStatus");
const barrierOutStatus = document.getElementById("barrierOutStatus");
const commandFeedback = document.getElementById("commandFeedback");

const lcdLine1 = document.getElementById("lcdLine1");
const lcdLine2 = document.getElementById("lcdLine2");
const eventsBody = document.getElementById("eventsBody");
const eventCountText = document.getElementById("eventCountText");

const settingsModal = document.getElementById("settingsModal");
const firebaseUrlInput = document.getElementById("firebaseUrlInput");

// ==================================================
// KHOI TAO & KET NOI FIREBASE
// ==================================================

function getFirebaseUrl() {
  const saved = localStorage.getItem(STORAGE_KEY);
  return (saved || DEFAULT_FIREBASE_URL || "").trim().replace(/\/+$/, "");
}

function initFirebase() {
  const url = getFirebaseUrl();
  if (!url || url.includes("YOUR-PROJECT-ID")) {
    configBanner.classList.remove("hidden");
    setConnectionState(false, "Chưa cấu hình");
    return;
  }

  configBanner.classList.add("hidden");

  try {
    if (firebase.apps.length) {
      firebase.app().delete().then(() => connectDatabase(url));
    } else {
      connectDatabase(url);
    }
  } catch (err) {
    console.error("Lỗi khởi tạo Firebase:", err);
    setConnectionState(false, "Lỗi URL Firebase");
  }
}

function connectDatabase(databaseURL) {
  firebase.initializeApp({ databaseURL });
  db = firebase.database();

  // Đồng bộ độ lệch đồng hồ giữa máy người dùng và server Firebase
  db.ref(".info/serverTimeOffset").on("value", (snap) => {
    serverTimeOffset = snap.val() || 0;
    checkOnlineStatus();
  });

  // 1. Lắng nghe trạng thái nhà xe realtime
  db.ref("nhaxe/status").on("value", (snapshot) => {
    const data = snapshot.val();
    if (!data) {
      setConnectionState(false, "Chờ ESP8266...");
      return;
    }
    renderStatus(data);
  });

  // 2. Lắng nghe 30 sự kiện RFID gần nhất (bỏ các sự kiện chui rào cũ nếu còn)
  db.ref("nhaxe/events")
    .limitToLast(30)
    .on("value", (snapshot) => {
      const list = [];
      snapshot.forEach((child) => {
        const val = child.val();
        if (val && !(val.action || "").startsWith("CHUI_RAO")) {
          list.push(val);
        }
      });
      allEvents = list.reverse();
      renderEvents();
    });

  // 3. Lắng nghe trạng thái lệnh mở cổng
  db.ref("nhaxe/command/action").on("value", (snapshot) => {
    const action = snapshot.val();
    if (!action && commandFeedback.dataset.pending === "1") {
      commandFeedback.textContent = "✓ ESP8266 đã nhận và thực thi lệnh mở cổng.";
      commandFeedback.dataset.pending = "0";
    }
  });
}

// ==================================================
// HIEN THI DU LIEU LEN GIAO DIEN
// ==================================================

function renderStatus(data) {
  lastUpdatedAt = data.updated_at || Date.now();
  checkOnlineStatus();

  // Đồng hồ RTC
  rtcClock.textContent = (data.time && data.time !== "RTC_ERROR") ? data.time : "RTC lỗi";

  // Thống kê nhanh
  const choTrong = Number(data.cho_trong ?? 0);
  const soXe = Number(data.so_xe ?? 0);
  const percent = Math.min(100, Math.max(0, (soXe / 2) * 100));

  statEmpty.textContent = `${choTrong} / 2`;
  statCars.textContent = soXe;
  statCards.textContent = data.so_the_hop_le ?? 0;

  capacityBar.style.width = `${percent}%`;
  if (choTrong === 0) {
    capacityBar.style.background = "linear-gradient(90deg, #ef4444, #f97316)";
    statParkingText.textContent = "Bãi xe đã đầy";
  } else {
    capacityBar.style.background = "linear-gradient(90deg, #10b981, #3b82f6)";
    statParkingText.textContent = `Còn ${choTrong} vị trí sẵn sàng`;
  }

  // Slot P1 & P2
  updateSlotUI(slot1Card, slot1Status, data.slot1 === "CO_XE");
  updateSlotUI(slot2Card, slot2Status, data.slot2 === "CO_XE");

  // Trạng thái Barie + hoạt ảnh thanh chắn
  updateBarrierUI(barrierInCard, barrierInStatus, data.barie_vao === "MO");
  updateBarrierUI(barrierOutCard, barrierOutStatus, data.barie_ra === "MO");

  // Màn hình LCD mô phỏng
  lcdLine1.textContent = (data.lcd1 || "").padEnd(16, " ");
  lcdLine2.textContent = (data.lcd2 || "").padEnd(16, " ");
}

function updateSlotUI(card, label, occupied) {
  card.classList.toggle("is-busy", occupied);
  card.classList.toggle("is-free", !occupied);
  label.textContent = occupied ? "CÓ XE" : "CÒN TRỐNG";
}

function updateBarrierUI(card, chip, isOpen) {
  card.classList.toggle("is-open", isOpen);
  chip.textContent = isOpen ? "ĐANG MỞ" : "ĐÓNG";
  chip.className = `state-chip ${isOpen ? "chip-open" : "chip-closed"}`;
}

function renderEvents() {
  const filtered = allEvents.filter((ev) => {
    const act = ev.action || "";
    if (currentFilter === "ALL") return true;
    if (currentFilter === "TU_CHOI") return act.startsWith("TU_CHOI");
    return act === currentFilter;
  });

  eventCountText.textContent = `${filtered.length} sự kiện`;

  if (!filtered.length) {
    eventsBody.innerHTML = '<tr><td colspan="3" class="empty-row">Chưa có lượt quẹt thẻ nào</td></tr>';
    return;
  }

  eventsBody.innerHTML = filtered
    .map((ev) => {
      const time = formatEventTime(ev);
      const uid = escapeHtml(ev.uid || "---");
      const badge = formatActionBadge(ev.action || "");
      return `
        <tr>
          <td>${escapeHtml(time)}</td>
          <td><span class="uid-code">${uid}</span></td>
          <td>${badge}</td>
        </tr>
      `;
    })
    .join("");
}

function formatEventTime(ev) {
  if (ev.time && ev.time !== "RTC_ERROR") return ev.time;
  if (ev.created_at) return new Date(ev.created_at).toLocaleString("vi-VN");
  return "---";
}

function formatActionBadge(action) {
  const map = {
    VAO: ["Xe vào bãi", "tag-in"],
    RA: ["Xe ra khỏi bãi", "tag-out"],
    TU_CHOI_DAY: ["Từ chối: Bãi đã đầy", "tag-warn"],
    TU_CHOI_DA_VAO: ["Từ chối: Thẻ đã ở trong", "tag-warn"],
    TU_CHOI_CHUA_VAO: ["Từ chối: Thẻ chưa vào", "tag-warn"],
  };
  const [label, cls] = map[action] || [escapeHtml(action), "tag-warn"];
  return `<span class="event-tag ${cls}">${label}</span>`;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ==================================================
// DIEU KHIEN CONG TU XA
// ==================================================

async function sendCommand(action) {
  if (!db) {
    alert("Vui lòng cấu hình Firebase Realtime Database URL trước.");
    return;
  }

  const label = action === "OPEN_IN" ? "Mở cổng vào" : "Mở cổng ra";
  commandFeedback.textContent = `⏳ Đang gửi lệnh "${label}" tới ESP8266...`;
  commandFeedback.dataset.pending = "1";

  try {
    await db.ref("nhaxe/command").set({
      action,
      updated_at: firebase.database.ServerValue.TIMESTAMP,
    });
  } catch (err) {
    console.error("Gửi lệnh thất bại:", err);
    commandFeedback.textContent = "❌ Gửi lệnh thất bại. Kiểm tra lại Rules trên Firebase.";
    commandFeedback.dataset.pending = "0";
  }
}

// Bộ lọc bảng lịch sử
document.querySelectorAll(".filter-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".filter-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    currentFilter = btn.dataset.filter;
    renderEvents();
  });
});

// Xóa lịch sử
document.getElementById("btnClearEvents").addEventListener("click", async () => {
  if (!db) return;
  if (!confirm("Bạn có chắc muốn xóa toàn bộ lịch sử quẹt thẻ?")) return;
  try {
    await db.ref("nhaxe/events").remove();
  } catch (err) {
    alert("Không thể xóa lịch sử: " + err.message);
  }
});

// ==================================================
// TRANG THAI ONLINE / OFFLINE
// ==================================================

function setConnectionState(online, text) {
  connectionText.textContent = text;
  connectionBadge.className = `status-pill ${online ? "pill-online" : "pill-offline"}`;
}

function checkOnlineStatus() {
  if (!lastUpdatedAt) {
    setConnectionState(false, "Chờ ESP8266...");
    return;
  }
  const estimatedServerNow = Date.now() + serverTimeOffset;
  const diffSec = (estimatedServerNow - lastUpdatedAt) / 1000;
  if (diffSec <= 15) {
    setConnectionState(true, "Thiết bị Online");
  } else {
    setConnectionState(false, "Thiết bị Offline");
  }
}

setInterval(checkOnlineStatus, 3000);

// ==================================================
// MODAL CAI DAT FIREBASE URL
// ==================================================

document.getElementById("btnSettings").addEventListener("click", () => {
  firebaseUrlInput.value = getFirebaseUrl();
  settingsModal.classList.remove("hidden");
});

document.getElementById("btnCancelSettings").addEventListener("click", () => {
  settingsModal.classList.add("hidden");
});

document.getElementById("btnSaveSettings").addEventListener("click", () => {
  const url = firebaseUrlInput.value.trim().replace(/\/+$/, "");
  if (!url.startsWith("https://")) {
    alert("URL phải bắt đầu bằng https://");
    return;
  }
  localStorage.setItem(STORAGE_KEY, url);
  settingsModal.classList.add("hidden");
  initFirebase();
});

// Khởi chạy
initFirebase();
