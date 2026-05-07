// ===============================
// PhotoVault - Azure Blob + Cosmos Metadata Version
// ===============================

const LS_USERS = "pv_users";
const LS_SESSION = "pv_session";
const MAX_IMAGE_SIZE = 5 * 1024 * 1024;

// Azure Blob Storage
const AZURE_BLOB_BASE_URL = "https://photovaultbasyal123.blob.core.windows.net";
const AZURE_BLOB_CONTAINER = "images";
const AZURE_BLOB_SAS = "";

// Azure App Service API
const API_BASE_URL = "https://photovault-api-basyal-bhd2gqe3bbgseabz.francecentral-01.azurewebsites.net";
// Azure Function App API

const CREATE_PHOTO_API = "https://photovault-api-basyal-bhd2gqe3bbgseabz.francecentral-01.azurewebsites.net/api/createPhoto";

const GET_PHOTOS_API ="https://photovault-api-basyal-bhd2gqe3bbgseabz.francecentral-01.azurewebsites.net/api/getPhotos";

const UPDATE_PHOTO_API ="https://photovault-api-basyal-bhd2gqe3bbgseabz.francecentral-01.azurewebsites.net/api/updatePhoto";

const DELETE_PHOTO_API ="https://photovault-api-basyal-bhd2gqe3bbgseabz.francecentral-01.azurewebsites.net/api/deletePhoto";

function uuid() {
  return crypto.randomUUID();
}

function load(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

function save(key, val) {
  localStorage.setItem(key, JSON.stringify(val));
}

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (m) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  }[m]));
}

function normaliseEmail(e) {
  return String(e || "").trim().toLowerCase();
}

function parseTags(s) {
  return String(s || "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 12);
}

function formatBytes(bytes) {
  if (!bytes) return "";
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function getImageSrc(photo) {
  return photo?.imageUrl || photo?.dataUrl || "";
}

/* ---------- Azure Blob Upload ---------- */

async function uploadImageToAzure(file) {
  if (!AZURE_BLOB_SAS || AZURE_BLOB_SAS === "PASTE_YOUR_SAS_TOKEN_HERE") {
    throw new Error("Azure SAS token is missing in app.js");
  }

  const safeName = `${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
  const blobUrl = `${AZURE_BLOB_BASE_URL}/${AZURE_BLOB_CONTAINER}/${safeName}${AZURE_BLOB_SAS}`;

  const res = await fetch(blobUrl, {
    method: "PUT",
    headers: {
      "x-ms-blob-type": "BlockBlob",
      "Content-Type": file.type
    },
    body: file
  });

  if (!res.ok) {
    const msg = await res.text().catch(() => "");
    throw new Error(`Azure Blob upload failed: ${res.status} ${msg}`);
  }

  return `${AZURE_BLOB_BASE_URL}/${AZURE_BLOB_CONTAINER}/${safeName}`;
}

/* ---------- Session ---------- */

function getSession() {
  return load(LS_SESSION, null);
}

function setSession(s) {
  save(LS_SESSION, s);
}

function clearSession() {
  localStorage.removeItem(LS_SESSION);
}

function requireAuth() {
  const s = getSession();
  if (!s) {
    location.href = "login.html";
    return null;
  }
  return s;
}

/* ---------- Seed Demo User ---------- */

function seed() {
  const users = load(LS_USERS, []);
  if (users.length === 0) {
    users.push({
      id: "u_demo",
      name: "Demo User",
      email: "demo@site.com",
      password: "demo123"
    });
    save(LS_USERS, users);
  }
}

/* ---------- Navigation ---------- */

function renderNav() {
  const nav = document.getElementById("navUser");
  if (!nav) return;

  const s = getSession();

  if (s) {
    nav.innerHTML = `
      <span class="muted">Hi, ${escapeHtml(s.name)}</span>
      <button id="logoutBtn" class="btn danger">Logout</button>
    `;

    document.getElementById("logoutBtn")?.addEventListener("click", () => {
      clearSession();
      location.href = "login.html";
    });
  } else {
    nav.innerHTML = `
      <a class="btn" href="login.html">Login</a>
      <a class="btn primary" href="register.html">Register</a>
    `;
  }
}

/* ---------- Local DB backup ---------- */

async function listLocalPhotos() {
  return (await idbGetAll()).sort((a, b) =>
    String(b.createdAt).localeCompare(String(a.createdAt))
  );
}

async function getPhoto(id) {
  return await idbGet(id);
}

async function savePhotoLocal(p) {
  return await idbPut(p);
}

async function deletePhoto(id) {
  return await idbDelete(id);
}

/* ---------- Cosmos DB API ---------- */

async function savePhotoToCosmos(photo) {
  const response = await fetch(CREATE_PHOTO_API, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(photo)
  });

  const result = await response.json().catch(() => null);

  if (!response.ok) {
    console.error("Cosmos save failed:", result);
    throw new Error(result?.error || "Metadata was not saved to Cosmos DB");
  }

  console.log("Metadata saved to Cosmos DB:", result);
  return result;
}

async function listPhotos() {
  try {
    const response = await fetch(GET_PHOTOS_API);

    if (!response.ok) {
      throw new Error("Could not load photos from Cosmos DB");
    }

    const result = await response.json();

    const photos = Array.isArray(result)
      ? result
      : result.data || result.photos || [];

    return photos.sort((a, b) =>
      String(b.createdAt || b.uploadedAt).localeCompare(String(a.createdAt || a.uploadedAt))
    );
  } catch (err) {
    console.warn("Using local photos because API failed:", err.message);
    return await listLocalPhotos();
  }
}

/* ---------- Upload Page ---------- */

function pageUpload() {
  seed();
  renderNav();

  const s = requireAuth();
  if (!s) return;

  const form = document.getElementById("uploadForm");
  const fileEl = document.getElementById("file");
  const drop = document.getElementById("drop");
  const dropEmpty = document.getElementById("dropEmpty");
  const dropPreview = document.getElementById("dropPreview");
  const previewImg = document.getElementById("previewImg");
  const fileInfo = document.getElementById("fileInfo");
  const removeBtn = document.getElementById("removeBtn");
  const uploadBtn = document.getElementById("uploadBtn");

  if (!form || !fileEl) return;

  function updateSelectedFileUI(file) {
    if (file) {
      fileInfo.textContent = `${file.name} • ${formatBytes(file.size)}`;
      removeBtn.disabled = false;
      uploadBtn.disabled = false;

      const reader = new FileReader();
      reader.onload = () => {
        previewImg.src = reader.result;
        dropEmpty.style.display = "none";
        dropPreview.style.display = "flex";
      };
      reader.readAsDataURL(file);
    } else {
      fileEl.value = "";
      fileInfo.textContent = "No photo selected";
      removeBtn.disabled = true;
      uploadBtn.disabled = true;
      previewImg.src = "";
      dropEmpty.style.display = "block";
      dropPreview.style.display = "none";
    }
  }

  drop?.addEventListener("click", () => fileEl.click());

  fileEl.addEventListener("change", () => {
    const file = fileEl.files[0];

    if (!file) {
      updateSelectedFileUI(null);
      return;
    }

    if (!file.type.startsWith("image/")) {
      alert("Only images are allowed");
      updateSelectedFileUI(null);
      return;
    }

    if (file.size > MAX_IMAGE_SIZE) {
      alert("Maximum image size is 5MB");
      updateSelectedFileUI(null);
      return;
    }

    updateSelectedFileUI(file);
  });

  drop?.addEventListener("dragover", (e) => {
    e.preventDefault();
    drop.classList.add("drag");
  });

  drop?.addEventListener("dragleave", () => {
    drop.classList.remove("drag");
  });

  drop?.addEventListener("drop", (e) => {
    e.preventDefault();
    drop.classList.remove("drag");

    const file = e.dataTransfer.files[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      alert("Only images are allowed");
      return;
    }

    if (file.size > MAX_IMAGE_SIZE) {
      alert("Maximum image size is 5MB");
      return;
    }

    const dt = new DataTransfer();
    dt.items.add(file);
    fileEl.files = dt.files;

    updateSelectedFileUI(file);
  });

  removeBtn?.addEventListener("click", () => {
    updateSelectedFileUI(null);
  });

  form.onsubmit = async (e) => {
    e.preventDefault();

    const file = fileEl.files[0];
    if (!file) return alert("Select an image first");

    try {
      uploadBtn.disabled = true;
      uploadBtn.textContent = "Uploading...";

      const imageUrl = await uploadImageToAzure(file);
      const now = new Date().toISOString();

      const photo = {
        id: uuid(),
        userId: s.userId,
        uploadedBy: s.name,
        ownerName: s.name,
        title: document.getElementById("title")?.value.trim() || "Untitled",
        description: document.getElementById("description")?.value.trim() || "",
        tags: parseTags(document.getElementById("tags")?.value || ""),
        fileName: file.name,
        contentType: file.type,
        sizeBytes: file.size,
        imageUrl: imageUrl,
        createdAt: now,
        updatedAt: now,
        uploadedAt: now
      };

      await savePhotoLocal(photo);
      await savePhotoToCosmos(photo);

      alert("Photo uploaded and metadata saved to Cosmos DB");
      location.href = "index.html";
    } catch (err) {
      console.error("Upload error:", err);
      alert(err.message || "Upload failed");

      uploadBtn.disabled = false;
      uploadBtn.textContent = "Upload Photo";
    }
  };
}

/* ---------- Index Page ---------- */

async function pageIndex() {
  seed();
  renderNav();

  const grid = document.getElementById("grid");
  if (!grid) return;

  const photos = await listPhotos();

  function renderPhotoGrid(list) {
    if (!list || list.length === 0) {
      grid.innerHTML = `<div class="notice">No photos found.</div>`;
      return;
    }

    grid.innerHTML = list.map((p) => `
      <a class="photo-tile" href="detail.html?id=${encodeURIComponent(p.id)}">
        <img src="${getImageSrc(p)}" alt="${escapeHtml(p.title)}">
        <div class="photo-overlay">
          <div class="photo-title">${escapeHtml(p.title || "Untitled")}</div>
          <div class="photo-meta">${escapeHtml(p.ownerName || p.uploadedBy || "")}</div>
        </div>
      </a>
    `).join("");
  }

  renderPhotoGrid(photos);

  document.getElementById("goUpload")?.addEventListener("click", () => {
    location.href = getSession() ? "upload.html" : "login.html";
  });

  document.getElementById("goUpload2")?.addEventListener("click", () => {
    location.href = getSession() ? "upload.html" : "login.html";
  });

  const search = document.getElementById("search");

  search?.addEventListener("input", () => {
    const q = search.value.trim().toLowerCase();

    if (!q) {
      renderPhotoGrid(photos);
      return;
    }

    const filtered = photos.filter((p) => {
      const haystack = [
        p.title,
        p.description,
        p.fileName,
        ...(p.tags || [])
      ].join(" ").toLowerCase();

      return haystack.includes(q);
    });

    renderPhotoGrid(filtered);
  });
}

/* ---------- Detail Page ---------- */

async function pageDetail() {
  seed();
  renderNav();

  const id = new URLSearchParams(location.search).get("id");
  const p = await getPhoto(id);
  const wrap = document.getElementById("wrap");

  if (!wrap) return;

  if (!p) {
    wrap.innerHTML = `<div class="panel">Not found locally.</div>`;
    return;
  }

  const s = getSession();
  const can = s && s.userId === p.userId;

  wrap.innerHTML = `
    <div class="panel">
      <h2>${escapeHtml(p.title || "Untitled")}</h2>
      <img src="${getImageSrc(p)}" alt="${escapeHtml(p.title)}" style="width:100%; border-radius:14px;">
      <p>${escapeHtml(p.description || "")}</p>

      <div class="tags">
        ${(p.tags || []).map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join("")}
      </div>

      <p class="muted">File: ${escapeHtml(p.fileName || "")}</p>
      <p class="muted">Size: ${formatBytes(p.sizeBytes)}</p>
      <p class="muted">Owner: ${escapeHtml(p.ownerName || p.uploadedBy || "")}</p>
      <p class="muted">Created: ${escapeHtml(p.createdAt || p.uploadedAt || "")}</p>
      <p class="muted">Updated: ${escapeHtml(p.updatedAt || "")}</p>

      ${
        can
          ? `
            <a class="btn" href="edit.html?id=${encodeURIComponent(p.id)}">Edit</a>
            <button class="btn danger" id="del">Delete</button>
          `
          : ""
      }
    </div>
  `;

  if (can) {
    document.getElementById("del")?.addEventListener("click", async () => {
      if (confirm("Delete this photo?")) {
        const response = await fetch(DELETE_PHOTO_API, {
  method: "DELETE",
  headers: {
    "Content-Type": "application/json"
  },
  body: JSON.stringify({
    id: p.id,
    userId: p.userId
  })
});

if (!response.ok) {
  alert("Delete failed");
  return;
}

alert("Photo deleted successfully");
location.href = "index.html";
      }
    });
  }
}

/* ---------- Edit Page ---------- */

async function pageEdit() {
  seed();
  renderNav();

  const s = requireAuth();
  if (!s) return;

  const id = new URLSearchParams(location.search).get("id");
  const p = await getPhoto(id);

  if (!p || p.userId !== s.userId) {
    alert("Not allowed");
    location.href = "index.html";
    return;
  }

  const previewImg = document.getElementById("previewImg");
  const titleEl = document.getElementById("title");
  const descriptionEl = document.getElementById("description");
  const tagsEl = document.getElementById("tags");
  const form = document.getElementById("editForm");

  if (previewImg) previewImg.src = getImageSrc(p);
  if (titleEl) titleEl.value = p.title || "";
  if (descriptionEl) descriptionEl.value = p.description || "";
  if (tagsEl) tagsEl.value = (p.tags || []).join(",");

  if (!form) return;

  form.onsubmit = async (e) => {
    e.preventDefault();

    p.title = titleEl.value.trim() || "Untitled";
    p.description = descriptionEl.value.trim();
    p.tags = parseTags(tagsEl.value);
    p.updatedAt = new Date().toISOString();

    const response = await fetch(UPDATE_PHOTO_API, {
  method: "PUT",
  headers: {
    "Content-Type": "application/json"
  },
  body: JSON.stringify(p)
});

if (!response.ok) {
  throw new Error("Failed to update photo");
}

alert("Photo updated successfully");
location.href = "detail.html?id=" + encodeURIComponent(p.id);
  };
}

/* ---------- Profile Page ---------- */

async function pageProfile() {
  seed();
  renderNav();

  const s = requireAuth();
  if (!s) return;

  const all = await listPhotos();
  const mine = all.filter((x) => x.userId === s.userId);

  const wrap = document.getElementById("profileWrap");
  if (!wrap) return;

  if (mine.length === 0) {
    wrap.innerHTML = `<div class="panel"><div class="notice">You have not uploaded any photos yet.</div></div>`;
    return;
  }

  wrap.innerHTML = `
    <div class="panel">
      <h2 style="margin-top:0;">My Photos</h2>
      <div class="photo-grid">
        ${mine.map((p) => `
          <a class="photo-tile" href="detail.html?id=${encodeURIComponent(p.id)}">
            <img src="${getImageSrc(p)}" alt="${escapeHtml(p.title)}">
            <div class="photo-overlay">${escapeHtml(p.title || "Untitled")}</div>
          </a>
        `).join("")}
      </div>
    </div>
  `;
}

/* ---------- Login Page ---------- */

function pageLogin() {
  seed();
  renderNav();

  const form = document.getElementById("loginForm");
  const emailEl = document.getElementById("email");
  const passwordEl = document.getElementById("password");
  const demoBtn = document.getElementById("demoBtn");

  if (!form || !emailEl || !passwordEl) return;

  form.onsubmit = (e) => {
    e.preventDefault();

    const email = normaliseEmail(emailEl.value);
    const pass = passwordEl.value;

    const users = load(LS_USERS, []);
    const u = users.find((x) => x.email === email && x.password === pass);

    if (!u) {
      alert("Invalid email or password");
      return;
    }

    setSession({
      userId: u.id,
      name: u.name
    });

    location.href = "index.html";
  };

  demoBtn?.addEventListener("click", () => {
    emailEl.value = "demo@site.com";
    passwordEl.value = "demo123";
  });
}

/* ---------- Register Page ---------- */

function pageRegister() {
  seed();
  renderNav();

  const form = document.getElementById("regForm");
  const nameEl = document.getElementById("name");
  const emailEl = document.getElementById("email");
  const passwordEl = document.getElementById("password");

  if (!form || !nameEl || !emailEl || !passwordEl) return;

  form.onsubmit = (e) => {
    e.preventDefault();

    const users = load(LS_USERS, []);
    const nameVal = nameEl.value.trim();
    const email = normaliseEmail(emailEl.value);
    const pass = passwordEl.value;

    if (!nameVal) return alert("Enter your name");
    if (!email) return alert("Enter your email");
    if (pass.length < 6) return alert("Password must be at least 6 characters");

    if (users.some((u) => u.email === email)) {
      alert("Email already exists");
      return;
    }

    const u = {
      id: uuid(),
      name: nameVal,
      email,
      password: pass
    };

    users.push(u);
    save(LS_USERS, users);

    setSession({
      userId: u.id,
      name: u.name
    });

    location.href = "index.html";
  };
}

/* ---------- Router ---------- */

(async function () {
  const page = location.pathname.split("/").pop() || "index.html";

  if (page === "index.html" || page === "") await pageIndex();
  else if (page === "upload.html") pageUpload();
  else if (page === "detail.html") await pageDetail();
  else if (page === "edit.html") await pageEdit();
  else if (page === "profile.html") await pageProfile();
  else if (page === "login.html") pageLogin();
  else if (page === "register.html") pageRegister();
})();