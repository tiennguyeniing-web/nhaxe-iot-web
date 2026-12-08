// ==================================================
// CAU HINH FIREBASE REALTIME DATABASE
// ==================================================
// Dan link Firebase Realtime Database cua ban vao day truoc khi deploy len Vercel/GitHub Pages:
// Vi du: "https://nhaxe-iot-default-rtdb.asia-southeast1.firebasedatabase.app"
const DEFAULT_FIREBASE_URL = "https://nhaxe-iot-default-rtdb.asia-southeast1.firebasedatabase.app";
const STORAGE_KEY = "nhaxe_firebase_url";
let db = null;
let lastUpdatedAt = 0;

// DOM elements
const connectionBadge = document.getElementById("connectionBadge");
const rtcClock = document.getElementById("rtcClock");
const configBanner = document.getElementById("configBanner");
const alertBanner = document.getElementById("alertBanner");
const alertText = document.getElementById("alertText");

const statEmpty = document.getElementById("statEmpty");
const statCars = document.getElementById("statCars");
const statCards = document.getElementById("statCards");
const statSecurity = document.getElementById("statSecurity");

const slot1Card = document.getElementById("slot1Card");
const slot1Icon = document.getElementById("slot1Icon");
const slot1Status = document.getElementById("slot1Status");
const slot2Card = document.getElementById("slot2Card");
const slot2Icon = document.getElementById("slot2Icon");
const slot2Status = document.getElementById("slot2Status");

const barrierInStatus = document.getElementById("barrierInStatus");
const barrierOutStatus = document.getElementById("barrierOutStatus");
const commandFeedback = document.getElementById("commandFeedback");
const lcdLine1 = document.getElementById("lcdLine1");
const lcdLine2 = document.getElementById("lcdLine2");
const eventsBody = document.getElementById("eventsBody");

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

  // 1. Lắng nghe trạng thái nhà xe realtime
  db.ref("nhaxe/status").on("value", (snapshot) => {
    const data = snapshot.val();
    if (!data) return;
    renderStatus(data);
  });

  // 2. Lắng nghe 30 sự kiện RFID & cảnh báo gần nhất
  db.ref("nhaxe/events")
    .limitToLast(30)
    .on("value", (snapshot) => {
      const list = [];
      snapshot.forEach((child) => {
        list.push(child.val());
      });
      renderEvents(list.reverse());
    });

  // 3. Lắng nghe trạng thái lệnh mở cổng
  db.ref("nhaxe/command/action").on("value", (snapshot) => {
    const action = snapshot.val();
    if (!action) {
      if (commandFeedback.dataset.pending === "1") {
        commandFeedback.textContent = "✓ ESP8266 đã nhận và thực thi lệnh mở cổng.";
        commandFeedback.dataset.pending = "0";
      }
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
  if (data.time && data.time !== "RTC_ERROR") {
    rtcClock.textContent = data.time;
  } else {
    rtcClock.textContent = "RTC lỗi";
  }

  // Thống kê nhanh
  const choTrong = data.cho_trong ?? 0;
  statEmpty.textContent = `${choTrong} / 2`;
  statCars.textContent = data.so_xe ?? 0;
  statCards.textContent = data.so_the_hop_le ?? 0;

  // Cảnh báo chui rào
  const canhBao = data.canh_bao || "BINH_THUONG";
  if (canhBao !== "BINH_THUONG") {
    alertBanner.classList.remove("hidden");
    alertText.textContent = formatCanhBao(canhBao);
    statSecurity.textContent = "CẢNH BÁO!";
    statSecurity.style.color = "#f87171";
  } else {
    alertBanner.classList.add("hidden");
    statSecurity.textContent = "Bình thường";
    statSecurity.style.color = "#34d399";
  }

  // Slot 1 & Slot 2
  updateSlotUI(slot1Card, slot1Icon, slot1Status, data.slot1 === "CO_XE");
  updateSlotUI(slot2Card, slot2Icon, slot2Status, data.slot2 === "CO_XE");

  // Trạng thái Barie
  updateBarrierUI(barrierInStatus, data.barie_vao === "MO");
  updateBarrierUI(barrierOutStatus, data.barie_ra === "MO");

  // Màn hình LCD mô phỏng
  lcdLine1.textContent = (data.lcd1 || "").padEnd(16, " ");
  lcdLine2.textContent = (data.lcd2 || "").padEnd(16, " ");
}

function updateSlotUI(card, icon, label, occupied) {
  if (occupied) {
    card.classList.remove("slot-empty");
    card.classList.add("slot-occupied");
    icon.textContent = "🚗";
    label.textContent = "CÓ XE";
  } else {
    card.classList.remove("slot-occupied");
    card.classList.add("slot-empty");
    icon.textContent = "🅿️";
    label.textContent = "CÒN TRỐNG";
  }
}

function updateBarrierUI(el, isOpen) {
  if (isOpen) {
    el.textContent = "ĐANG MỞ";
    el.className = "pill pill-open";
  } else {
    el.textContent = "ĐÓNG";
    el.className = "pill pill-closed";
  }
}

function renderEvents(events) {
  if (!events.length) {
    eventsBody.innerHTML = '<tr><td colspan="3" class="empty-row">Chưa có sự kiện nào</td></tr>';
    return;
  }

  eventsBody.innerHTML = events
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

function formatCanhBao(code) {
  switch (code) {
    case "CHUI_RAO_P1": return "CẢNH BÁO: Phát hiện xe ở vị trí P1 chưa quẹt thẻ!";
    case "CHUI_RAO_P2": return "CẢNH BÁO: Phát hiện xe ở vị trí P2 chưa quẹt thẻ!";
    case "CHUI_RAO_P1_P2": return "CẢNH BÁO: Phát hiện xe ở cả P1 & P2 chưa quẹt thẻ!";
    default: return `CẢNH BÁO: ${code}`;
  }
}

function formatActionBadge(action) {
  const map = {
    VAO: ["Xe vào bãi", "tag-in"],
    RA: ["Xe ra khỏi bãi", "tag-out"],
    TU_CHOI_DAY: ["Từ chối: Bãi đã đầy", "tag-warn"],
    TU_CHOI_DA_VAO: ["Từ chối: Thẻ đã ở trong", "tag-warn"],
    TU_CHOI_CHUA_VAO: ["Từ chối: Thẻ chưa vào", "tag-warn"],
    CHUI_RAO_P1: ["Chui rào vị trí P1", "tag-danger"],
    CHUI_RAO_P2: ["Chui rào vị trí P2", "tag-danger"],
    CHUI_RAO_P1_P2: ["Chui rào P1 & P2", "tag-danger"],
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
    alert("Vui lòng cấu hình Firebase Realtime Database URL trước (bấm nút ⚙️).");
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

// Xóa lịch sử sự kiện
document.getElementById("btnClearEvents").addEventListener("click", async () => {
  if (!db) return;
  if (!confirm("Bạn có chắc muốn xóa toàn bộ lịch sử sự kiện?")) return;
  try {
    await db.ref("nhaxe/events").remove();
  } catch (err) {
    alert("Không thể xóa lịch sử: " + err.message);
  }
});

// ==================================================
// KIEM TRA TRANG THAI ONLINE / OFFLINE (MOI 3 GIAY)
// ==================================================

function setConnectionState(online, text) {
  connectionBadge.textContent = `● ${text}`;
  connectionBadge.className = `badge ${online ? "badge-online" : "badge-offline"}`;
}

function checkOnlineStatus() {
  if (!lastUpdatedAt) {
    setConnectionState(false, "Chờ ESP8266...");
    return;
  }
  const diffSec = (Date.now() - lastUpdatedAt) / 1000;
  if (diffSec <= 12) {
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

// Khoi chay
initFirebase();
