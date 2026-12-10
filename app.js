import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

// Daftar 5 bucket wajib sesuai soal UAS
const PRESET_BUCKETS = [
  { name: "bucket-akademik", desc: "Penyimpanan data mahasiswa" },
  { name: "bucket-dosen", desc: "Penyimpanan data dosen" },
  { name: "bucket-materi", desc: "Penyimpanan materi perkuliahan" },
  { name: "bucket-administrasi", desc: "Dokumen administrasi" },
  { name: "bucket-arsip", desc: "Penyimpanan arsip akademik" }
];

// Saran struktur folder untuk setiap bucket
const RECOMMENDED_FOLDERS = {
  "bucket-akademik": ["Data_Mahasiswa", "Data_Nilai", "Kartu_Rencana_Studi", "Transkrip_Nilai"],
  "bucket-dosen": ["Data_Dosen", "RPS", "Materi_Pengajaran"],
  "bucket-materi": ["Cloud_Computing", "Basis_Data", "Pemrograman_Web", "Rekayasa_Perangkat_Lunak"],
  "bucket-administrasi": ["Surat_Keputusan", "Jadwal_Kuliah", "Daftar_Hadir", "Kalender_Akademik"],
  "bucket-arsip": ["Arsip_Skripsi", "Arsip_Wisuda", "Arsip_Akreditasi", "Laporan_Semester"]
};

const ALLOWED_EXTENSIONS = ["pdf", "docx", "xlsx", "jpg", "jpeg"];

let supabase = null;
let state = {
  buckets: [],
  folders: [],
  files: [],
  activeBucket: null,
  currentFolder: "",
  searchQuery: "",
  searchScope: "all"
};

// Elemen DOM
const el = {
  sidebar: document.getElementById("sidebar"),
  sidebarBackdrop: document.getElementById("sidebarBackdrop"),
  btnToggleSidebar: document.getElementById("btnToggleSidebar"),
  btnCreateBucket: document.getElementById("btnCreateBucket"),
  bucketList: document.getElementById("bucketList"),
  storageSummary: document.getElementById("storageSummary"),
  activeBucketTitle: document.getElementById("activeBucketTitle"),
  activeBucketDesc: document.getElementById("activeBucketDesc"),
  searchInput: document.getElementById("searchInput"),
  searchScope: document.getElementById("searchScope"),
  btnClearSearch: document.getElementById("btnClearSearch"),
  btnNewFolder: document.getElementById("btnNewFolder"),
  btnUploadFile: document.getElementById("btnUploadFile"),
  btnDeleteBucket: document.getElementById("btnDeleteBucket"),
  fileInput: document.getElementById("fileInput"),
  dropZone: document.getElementById("dropZone"),
  dropZoneText: document.getElementById("dropZoneText"),
  contentArea: document.getElementById("contentArea"),
  toastContainer: document.getElementById("toastContainer"),
  modalCreateBucket: document.getElementById("modalCreateBucket"),
  formCreateBucket: document.getElementById("formCreateBucket"),
  inputBucketName: document.getElementById("inputBucketName"),
  inputBucketDesc: document.getElementById("inputBucketDesc"),
  presetBucketChips: document.getElementById("presetBucketChips"),
  modalCreateFolder: document.getElementById("modalCreateFolder"),
  formCreateFolder: document.getElementById("formCreateFolder"),
  inputFolderName: document.getElementById("inputFolderName"),
  presetFolderWrapper: document.getElementById("presetFolderWrapper"),
  presetFolderChips: document.getElementById("presetFolderChips"),
  modalConfirm: document.getElementById("modalConfirm"),
  confirmTitle: document.getElementById("confirmTitle"),
  confirmMessage: document.getElementById("confirmMessage"),
  btnConfirmYes: document.getElementById("btnConfirmYes"),
  btnConfirmCancel: document.getElementById("btnConfirmCancel"),
  btnConfirmClose: document.getElementById("btnConfirmClose"),
  modalPreview: document.getElementById("modalPreview"),
  previewTitle: document.getElementById("previewTitle"),
  previewBody: document.getElementById("previewBody"),
  btnPreviewDownload: document.getElementById("btnPreviewDownload"),
  btnClosePreview: document.getElementById("btnClosePreview"),
  btnPreviewCloseBottom: document.getElementById("btnPreviewCloseBottom")
};

// Helper keamanan teks agar terhindar dari XSS
function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text == null ? "" : String(text);
  return div.innerHTML;
}

function formatBytes(bytes) {
  if (!bytes || bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  const value = (bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1);
  return `${value} ${units[i]}`;
}

function formatDate(isoString) {
  if (!isoString) return "-";
  return new Date(isoString).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function showToast(message, type = "info") {
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.textContent = message;
  el.toastContainer.appendChild(toast);
  setTimeout(() => toast.remove(), 3800);
}

function openModal(modalEl) {
  modalEl.classList.remove("hidden");
}

function closeModal(modalEl) {
  modalEl.classList.add("hidden");
}

function showConfirm(title, message) {
  return new Promise((resolve) => {
    el.confirmTitle.textContent = title;
    el.confirmMessage.textContent = message;
    openModal(el.modalConfirm);

    const cleanup = (result) => {
      closeModal(el.modalConfirm);
      el.btnConfirmYes.onclick = null;
      el.btnConfirmCancel.onclick = null;
      el.btnConfirmClose.onclick = null;
      resolve(result);
    };

    el.btnConfirmYes.onclick = () => cleanup(true);
    el.btnConfirmCancel.onclick = () => cleanup(false);
    el.btnConfirmClose.onclick = () => cleanup(false);
  });
}

// Ambil konfigurasi Supabase (dari Vercel /api/config atau config.js lokal)
async function loadSupabaseConfig() {
  try {
    const res = await fetch("/api/config");
    if (res.ok) {
      const data = await res.json();
      if (data.supabaseUrl && data.supabaseKey) {
        return data;
      }
    }
  } catch (_) {
    // Lanjut cek config.js lokal
  }

  if (window.APP_CONFIG && window.APP_CONFIG.supabaseUrl && window.APP_CONFIG.supabaseKey) {
    return window.APP_CONFIG;
  }

  throw new Error("Konfigurasi Supabase belum diisi pada config.js atau Environment Variables.");
}

// Sinkronkan & muat semua data dari Supabase
async function refreshAllData() {
  const [bucketsRes, foldersRes, filesRes] = await Promise.all([
    supabase.from("app_buckets").select("*").order("created_at", { ascending: true }),
    supabase.from("app_folders").select("*").order("name", { ascending: true }),
    supabase.from("app_files").select("*").order("created_at", { ascending: false })
  ]);

  if (bucketsRes.error) throw bucketsRes.error;
  if (foldersRes.error) throw foldersRes.error;
  if (filesRes.error) throw filesRes.error;

  state.buckets = bucketsRes.data || [];
  state.folders = foldersRes.data || [];
  state.files = filesRes.data || [];

  // Jika belum ada bucket terpilih, pilih bucket pertama
  if (state.buckets.length > 0) {
    const stillExists = state.buckets.some((b) => b.name === state.activeBucket);
    if (!stillExists) {
      state.activeBucket = state.buckets[0].name;
      state.currentFolder = "";
    }
  } else {
    state.activeBucket = null;
    state.currentFolder = "";
  }

  renderAll();
}

function renderAll() {
  renderSidebar();
  renderHeader();
  renderContent();
}

function renderSidebar() {
  if (state.buckets.length === 0) {
    el.bucketList.innerHTML = `
      <div class="sidebar-loading">
        Belum ada bucket.<br />Klik <strong>+ Buat bucket</strong> di atas.
      </div>
    `;
  } else {
    el.bucketList.innerHTML = state.buckets
      .map((bucket) => {
        const count = state.files.filter((f) => f.bucket_name === bucket.name).length;
        const isActive = bucket.name === state.activeBucket ? "active" : "";
        return `
          <button class="bucket-item ${isActive}" data-bucket="${escapeHtml(bucket.name)}" type="button">
            <div class="bucket-item-info">
              <div class="bucket-item-name">${escapeHtml(bucket.name)}</div>
              ${bucket.description ? `<div class="bucket-item-desc">${escapeHtml(bucket.description)}</div>` : ""}
            </div>
            <span class="bucket-count">${count}</span>
          </button>
        `;
      })
      .join("");

    el.bucketList.querySelectorAll(".bucket-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeBucket = btn.dataset.bucket;
        state.currentFolder = "";
        state.searchQuery = "";
        el.searchInput.value = "";
        el.btnClearSearch.classList.add("hidden");
        closeMobileSidebar();
        renderAll();
      });
    });
  }

  const totalBytes = state.files.reduce((sum, f) => sum + Number(f.file_size || 0), 0);
  el.storageSummary.textContent = `Total terpakai: ${formatBytes(totalBytes)} di ${state.buckets.length} bucket`;
}

function renderHeader() {
  const hasBucket = Boolean(state.activeBucket);
  el.btnNewFolder.disabled = !hasBucket;
  el.btnUploadFile.disabled = !hasBucket;
  el.btnDeleteBucket.disabled = !hasBucket;

  if (!hasBucket) {
    el.activeBucketTitle.textContent = "Belum ada bucket dipilih";
    el.activeBucketDesc.textContent = "Klik '+ Buat bucket' di sebelah kiri untuk membuat 5 bucket wajib.";
    el.dropZone.classList.add("disabled");
    el.dropZoneText.textContent = "Buat atau pilih bucket terlebih dahulu untuk mengunggah file";
    return;
  }

  const bucketObj = state.buckets.find((b) => b.name === state.activeBucket);
  el.activeBucketDesc.textContent = bucketObj?.description || "Penyimpanan dokumen cloud";

  // Breadcrumb navigasi bucket & folder
  if (!state.currentFolder) {
    el.activeBucketTitle.innerHTML = `<span>${escapeHtml(state.activeBucket)}</span>`;
  } else {
    const parts = state.currentFolder.split("/");
    let html = `<button class="breadcrumb-link" data-folder="" type="button">${escapeHtml(state.activeBucket)}</button>`;
    let builtPath = "";
    parts.forEach((part, idx) => {
      builtPath = builtPath ? `${builtPath}/${part}` : part;
      html += ` <span>/</span> `;
      if (idx === parts.length - 1) {
        html += `<span>${escapeHtml(part)}</span>`;
      } else {
        html += `<button class="breadcrumb-link" data-folder="${escapeHtml(builtPath)}" type="button">${escapeHtml(part)}</button>`;
      }
    });
    el.activeBucketTitle.innerHTML = html;

    el.activeBucketTitle.querySelectorAll(".breadcrumb-link").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.currentFolder = btn.dataset.folder;
        renderAll();
      });
    });
  }

  el.dropZone.classList.remove("disabled");
  const targetPath = state.currentFolder
    ? `${state.activeBucket}/${state.currentFolder}/`
    : `${state.activeBucket}/`;
  el.dropZoneText.textContent = `Seret file ke sini untuk mengunggah ke ${targetPath}`;
}

function renderContent() {
  // Mode Pencarian
  if (state.searchQuery.trim() !== "") {
    renderSearchResults();
    return;
  }

  if (!state.activeBucket) {
    el.contentArea.innerHTML = `
      <div class="empty-state">
        Belum ada bucket yang dibuat. Klik tombol <strong>+ Buat bucket</strong> di sidebar kiri untuk memulai.
      </div>
    `;
    return;
  }

  const currentFolders = state.folders.filter(
    (f) => f.bucket_name === state.activeBucket && f.parent_path === state.currentFolder
  );

  const currentFiles = state.files.filter(
    (f) => f.bucket_name === state.activeBucket && f.folder_path === state.currentFolder
  );

  if (currentFolders.length === 0 && currentFiles.length === 0) {
    el.contentArea.innerHTML = `
      <div class="empty-state">
        Folder ini kosong. Unggah file atau buat folder baru.
      </div>
    `;
    return;
  }

  let html = "";

  if (currentFolders.length > 0) {
    html += `<div class="section-heading">Folder (${currentFolders.length})</div>`;
    html += `<div class="folder-grid">`;
    html += currentFolders
      .map((folder) => {
        const fileInFolderCount = state.files.filter(
          (f) =>
            f.bucket_name === state.activeBucket &&
            (f.folder_path === folder.full_path || f.folder_path.startsWith(`${folder.full_path}/`))
        ).length;

        return `
          <div class="folder-card" data-open-folder="${escapeHtml(folder.full_path)}">
            <div class="folder-card-main">
              <span class="folder-icon">📁</span>
              <div style="min-width:0">
                <div class="folder-name">${escapeHtml(folder.name)}</div>
                <div class="folder-meta">${fileInFolderCount} file</div>
              </div>
            </div>
            <button class="folder-del-btn" data-del-folder="${escapeHtml(folder.id)}" data-folder-name="${escapeHtml(folder.name)}" title="Hapus folder" type="button">
              🗑
            </button>
          </div>
        `;
      })
      .join("");
    html += `</div>`;
  }

  if (currentFiles.length > 0) {
    html += `<div class="section-heading">File (${currentFiles.length})</div>`;
    html += renderFileTable(currentFiles, false);
  }

  el.contentArea.innerHTML = html;
  bindFolderAndFileEvents();
}

async function renderSearchResults() {
  const keyword = state.searchQuery.trim();
  el.contentArea.innerHTML = `<div class="empty-state">Mencari "${escapeHtml(keyword)}"...</div>`;

  let query = supabase
    .from("app_files")
    .select("*")
    .ilike("file_name", `%${keyword}%`)
    .order("created_at", { ascending: false });

  if (state.searchScope === "current" && state.activeBucket) {
    query = query.eq("bucket_name", state.activeBucket);
  }

  const { data, error } = await query;
  if (error) {
    el.contentArea.innerHTML = `<div class="empty-state">Gagal mencari: ${escapeHtml(error.message)}</div>`;
    return;
  }

  const scopeText =
    state.searchScope === "current" && state.activeBucket
      ? `bucket <strong>${escapeHtml(state.activeBucket)}</strong>`
      : "<strong>semua bucket</strong>";

  let html = `
    <div class="search-banner">
      <span>Hasil pencarian "<strong>${escapeHtml(keyword)}</strong>" di ${scopeText}: ditemukan <strong>${data.length}</strong> file.</span>
      <button id="btnResetSearchBanner" class="btn btn-outline btn-sm" type="button">Tutup Pencarian</button>
    </div>
  `;

  if (data.length === 0) {
    html += `<div class="empty-state">Tidak ada dokumen yang cocok dengan kata kunci "${escapeHtml(keyword)}".</div>`;
  } else {
    html += renderFileTable(data, true);
  }

  el.contentArea.innerHTML = html;

  const resetBtn = document.getElementById("btnResetSearchBanner");
  if (resetBtn) {
    resetBtn.addEventListener("click", () => {
      state.searchQuery = "";
      el.searchInput.value = "";
      el.btnClearSearch.classList.add("hidden");
      renderContent();
    });
  }

  bindFolderAndFileEvents(data);
}

function renderFileTable(files, showLocation) {
  return `
    <div class="file-table-wrap">
      <table class="file-table">
        <thead>
          <tr>
            <th>Nama File</th>
            ${showLocation ? "<th>Lokasi (Bucket / Folder)</th>" : ""}
            <th>Ukuran</th>
            <th>Tanggal Unggah</th>
            <th style="text-align:right">Aksi</th>
          </tr>
        </thead>
        <tbody>
          ${files
            .map((file) => {
              const ext = (file.extension || "").toLowerCase();
              const badgeClass = ext === "jpeg" ? "ext-jpg" : `ext-${ext}`;
              const loc = file.folder_path
                ? `${file.bucket_name} / ${file.folder_path}`
                : `${file.bucket_name} / (root)`;

              return `
                <tr>
                  <td>
                    <div class="file-name-cell">
                      <span class="ext-badge ${escapeHtml(badgeClass)}">${escapeHtml(ext || "FILE")}</span>
                      <span>${escapeHtml(file.file_name)}</span>
                    </div>
                  </td>
                  ${showLocation ? `<td><span class="location-tag">${escapeHtml(loc)}</span></td>` : ""}
                  <td>${formatBytes(file.file_size)}</td>
                  <td>${formatDate(file.created_at)}</td>
                  <td>
                    <div class="file-actions">
                      <button class="btn btn-outline btn-sm" data-preview-id="${escapeHtml(file.id)}" type="button">Lihat</button>
                      <button class="btn btn-primary btn-sm" data-download-id="${escapeHtml(file.id)}" type="button">Unduh</button>
                      <button class="btn btn-danger-soft btn-sm" data-delete-file-id="${escapeHtml(file.id)}" type="button">Hapus</button>
                    </div>
                  </td>
                </tr>
              `;
            })
            .join("")}
        </tbody>
      </table>
    </div>
  `;
}

function bindFolderAndFileEvents(customFileList = null) {
  const sourceFiles = customFileList || state.files;

  el.contentArea.querySelectorAll(".folder-card").forEach((card) => {
    card.addEventListener("click", (e) => {
      if (e.target.closest(".folder-del-btn")) return;
      state.currentFolder = card.dataset.openFolder;
      renderAll();
    });
  });

  el.contentArea.querySelectorAll(".folder-del-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const folderId = btn.dataset.delFolder;
      const folderName = btn.dataset.folderName;
      const folderObj = state.folders.find((f) => f.id === folderId);
      if (!folderObj) return;

      const ok = await showConfirm(
        "Hapus Folder",
        `Yakin ingin menghapus folder "${folderName}" beserta seluruh file di dalamnya?`
      );
      if (!ok) return;

      await deleteFolder(folderObj);
    });
  });

  el.contentArea.querySelectorAll("[data-preview-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const file = sourceFiles.find((f) => f.id === btn.dataset.previewId);
      if (file) openPreview(file);
    });
  });

  el.contentArea.querySelectorAll("[data-download-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const file = sourceFiles.find((f) => f.id === btn.dataset.downloadId);
      if (file) downloadFile(file);
    });
  });

  el.contentArea.querySelectorAll("[data-delete-file-id]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const file = sourceFiles.find((f) => f.id === btn.dataset.deleteFileId);
      if (!file) return;
      const ok = await showConfirm("Hapus File", `Hapus file "${file.file_name}" dari Supabase Storage?`);
      if (ok) await deleteFile(file);
    });
  });
}

// AKSI: BUAT BUCKET
function openCreateBucketModal() {
  el.inputBucketName.value = "";
  el.inputBucketDesc.value = "";

  el.presetBucketChips.innerHTML = PRESET_BUCKETS.map((b) => {
    const exists = state.buckets.some((existing) => existing.name === b.name);
    return `
      <button type="button" class="chip-btn" data-preset-name="${escapeHtml(b.name)}" data-preset-desc="${escapeHtml(b.desc)}" ${exists ? "disabled style='opacity:0.45'" : ""}>
        ${escapeHtml(b.name)} ${exists ? "✓" : ""}
      </button>
    `;
  }).join("");

  el.presetBucketChips.querySelectorAll(".chip-btn").forEach((chip) => {
    chip.addEventListener("click", () => {
      el.inputBucketName.value = chip.dataset.presetName;
      el.inputBucketDesc.value = chip.dataset.presetDesc;
    });
  });

  openModal(el.modalCreateBucket);
}

async function handleCreateBucket(e) {
  e.preventDefault();
  const name = el.inputBucketName.value.trim().toLowerCase();
  const description = el.inputBucketDesc.value.trim();

  if (!/^[a-z0-9][a-z0-9\-_]{1,61}[a-z0-9]$/.test(name)) {
    showToast("Nama bucket hanya boleh huruf kecil, angka, (-) atau (_), minimal 3 karakter.", "error");
    return;
  }

  try {
    const { error: storageErr } = await supabase.storage.createBucket(name, { public: true });
    if (storageErr && !storageErr.message.toLowerCase().includes("already exists")) {
      throw storageErr;
    }

    const { error: dbErr } = await supabase
      .from("app_buckets")
      .upsert({ name, description }, { onConflict: "name" });
    if (dbErr) throw dbErr;

    closeModal(el.modalCreateBucket);
    state.activeBucket = name;
    state.currentFolder = "";
    showToast(`Bucket "${name}" berhasil dibuat di Supabase!`, "success");
    await refreshAllData();
  } catch (err) {
    showToast(`Gagal membuat bucket: ${err.message}`, "error");
  }
}

// AKSI: HAPUS BUCKET
async function handleDeleteActiveBucket() {
  if (!state.activeBucket) return;
  const bucketName = state.activeBucket;

  const ok = await showConfirm(
    "Hapus Bucket",
    `Yakin ingin menghapus "${bucketName}"? Semua folder dan file di dalam bucket ini juga akan terhapus permanen.`
  );
  if (!ok) return;

  try {
    const bucketFiles = state.files.filter((f) => f.bucket_name === bucketName);
    if (bucketFiles.length > 0) {
      const paths = bucketFiles.map((f) => f.storage_path);
      const { error: removeErr } = await supabase.storage.from(bucketName).remove(paths);
      if (removeErr) throw removeErr;
    }

    const { error: delBucketErr } = await supabase.storage.deleteBucket(bucketName);
    if (delBucketErr && !delBucketErr.message.toLowerCase().includes("not found")) {
      throw delBucketErr;
    }

    const { error: dbErr } = await supabase.from("app_buckets").delete().eq("name", bucketName);
    if (dbErr) throw dbErr;

    showToast(`Bucket "${bucketName}" berhasil dihapus.`, "success");
    await refreshAllData();
  } catch (err) {
    showToast(`Gagal menghapus bucket: ${err.message}`, "error");
  }
}

// AKSI: BUAT FOLDER
function openCreateFolderModal() {
  if (!state.activeBucket) return;
  el.inputFolderName.value = "";

  const suggestions = RECOMMENDED_FOLDERS[state.activeBucket] || [];
  if (suggestions.length > 0 && !state.currentFolder) {
    el.presetFolderWrapper.classList.remove("hidden");
    el.presetFolderChips.innerHTML = suggestions
      .map((name) => `<button type="button" class="chip-btn" data-folder-chip="${escapeHtml(name)}">${escapeHtml(name)}</button>`)
      .join("");

    el.presetFolderChips.querySelectorAll(".chip-btn").forEach((chip) => {
      chip.addEventListener("click", () => {
        el.inputFolderName.value = chip.dataset.folderChip;
      });
    });
  } else {
    el.presetFolderWrapper.classList.add("hidden");
  }

  openModal(el.modalCreateFolder);
}

async function handleCreateFolder(e) {
  e.preventDefault();
  if (!state.activeBucket) return;

  const folderName = el.inputFolderName.value.trim().replace(/[/\\]/g, "");
  if (!folderName) {
    showToast("Nama folder tidak valid.", "error");
    return;
  }

  const fullPath = state.currentFolder ? `${state.currentFolder}/${folderName}` : folderName;

  try {
    const { error } = await supabase.from("app_folders").insert({
      bucket_name: state.activeBucket,
      name: folderName,
      parent_path: state.currentFolder,
      full_path: fullPath
    });
    if (error) throw error;

    closeModal(el.modalCreateFolder);
    showToast(`Folder "${folderName}" berhasil dibuat.`, "success");
    await refreshAllData();
  } catch (err) {
    showToast(`Gagal membuat folder: ${err.message}`, "error");
  }
}

async function deleteFolder(folderObj) {
  try {
    const affectedFiles = state.files.filter(
      (f) =>
        f.bucket_name === folderObj.bucket_name &&
        (f.folder_path === folderObj.full_path || f.folder_path.startsWith(`${folderObj.full_path}/`))
    );

    if (affectedFiles.length > 0) {
      const paths = affectedFiles.map((f) => f.storage_path);
      const { error: storErr } = await supabase.storage.from(folderObj.bucket_name).remove(paths);
      if (storErr) throw storErr;

      const fileIds = affectedFiles.map((f) => f.id);
      await supabase.from("app_files").delete().in("id", fileIds);
    }

    // Hapus folder dan subfolder
    const subFolderIds = state.folders
      .filter(
        (f) =>
          f.bucket_name === folderObj.bucket_name &&
          (f.full_path === folderObj.full_path || f.full_path.startsWith(`${folderObj.full_path}/`))
      )
      .map((f) => f.id);

    if (subFolderIds.length > 0) {
      const { error: delFolderErr } = await supabase.from("app_folders").delete().in("id", subFolderIds);
      if (delFolderErr) throw delFolderErr;
    }

    showToast(`Folder "${folderObj.name}" dihapus.`, "success");
    await refreshAllData();
  } catch (err) {
    showToast(`Gagal menghapus folder: ${err.message}`, "error");
  }
}

// AKSI: UPLOAD FILE (TOMBOL & DRAG AND DROP)
async function handleUploadFiles(fileList) {
  if (!state.activeBucket) {
    showToast("Pilih bucket terlebih dahulu sebelum mengunggah file.", "error");
    return;
  }

  const files = Array.from(fileList || []);
  if (files.length === 0) return;

  let successCount = 0;

  for (const file of files) {
    const ext = file.name.split(".").pop().toLowerCase();
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      showToast(`Format "${file.name}" tidak didukung. Gunakan PDF, DOCX, XLSX, atau JPG.`, "error");
      continue;
    }

    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const uniqueName = `${Date.now()}_${safeName}`;
    const storagePath = state.currentFolder ? `${state.currentFolder}/${uniqueName}` : uniqueName;

    try {
      showToast(`Mengunggah "${file.name}"...`, "info");

      const { error: upErr } = await supabase.storage
        .from(state.activeBucket)
        .upload(storagePath, file, {
          cacheControl: "3600",
          upsert: false,
          contentType: file.type || undefined
        });

      if (upErr) throw upErr;

      const { data: urlData } = supabase.storage
        .from(state.activeBucket)
        .getPublicUrl(storagePath);

      const { error: dbErr } = await supabase.from("app_files").insert({
        bucket_name: state.activeBucket,
        folder_path: state.currentFolder,
        file_name: file.name,
        storage_path: storagePath,
        file_size: file.size,
        mime_type: file.type || "application/octet-stream",
        extension: ext,
        public_url: urlData.publicUrl
      });

      if (dbErr) throw dbErr;
      successCount += 1;
    } catch (err) {
      showToast(`Gagal unggah "${file.name}": ${err.message}`, "error");
    }
  }

  if (successCount > 0) {
    showToast(`${successCount} file berhasil diunggah ke ${state.activeBucket}!`, "success");
    await refreshAllData();
  }
}

// AKSI: PREVIEW, DOWNLOAD, HAPUS FILE
function openPreview(file) {
  el.previewTitle.textContent = file.file_name;
  const ext = (file.extension || "").toLowerCase();

  if (ext === "jpg" || ext === "jpeg") {
    el.previewBody.innerHTML = `<img src="${escapeHtml(file.public_url)}" alt="${escapeHtml(file.file_name)}" />`;
  } else if (ext === "pdf") {
    el.previewBody.innerHTML = `<iframe src="${escapeHtml(file.public_url)}" title="${escapeHtml(file.file_name)}"></iframe>`;
  } else {
    el.previewBody.innerHTML = `
      <div class="preview-doc-info">
        <div style="font-size:44px">📄</div>
        <h3>${escapeHtml(file.file_name)}</h3>
        <p>Format <strong>.${escapeHtml(ext.toUpperCase())}</strong> (${formatBytes(file.file_size)}) tersimpan di <strong>${escapeHtml(file.bucket_name)}</strong>.</p>
        <p>Klik tombol <strong>Unduh File</strong> di bawah untuk membuka dokumen di Microsoft Office.</p>
      </div>
    `;
  }

  el.btnPreviewDownload.onclick = () => downloadFile(file);
  openModal(el.modalPreview);
}

async function downloadFile(file) {
  try {
    const { data, error } = await supabase.storage
      .from(file.bucket_name)
      .download(file.storage_path);
    if (error) throw error;

    const blobUrl = URL.createObjectURL(data);
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = file.file_name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(blobUrl);
    showToast(`Mengunduh "${file.file_name}"...`, "success");
  } catch (err) {
    showToast(`Gagal mengunduh file: ${err.message}`, "error");
  }
}

async function deleteFile(file) {
  try {
    const { error: storErr } = await supabase.storage
      .from(file.bucket_name)
      .remove([file.storage_path]);
    if (storErr) throw storErr;

    const { error: dbErr } = await supabase.from("app_files").delete().eq("id", file.id);
    if (dbErr) throw dbErr;

    showToast(`File "${file.file_name}" dihapus.`, "success");
    await refreshAllData();
  } catch (err) {
    showToast(`Gagal menghapus file: ${err.message}`, "error");
  }
}

function closeMobileSidebar() {
  el.sidebar.classList.remove("open");
  el.sidebarBackdrop.classList.add("hidden");
}

function registerEvents() {
  el.btnToggleSidebar.addEventListener("click", () => {
    el.sidebar.classList.add("open");
    el.sidebarBackdrop.classList.remove("hidden");
  });
  el.sidebarBackdrop.addEventListener("click", closeMobileSidebar);

  el.btnCreateBucket.addEventListener("click", openCreateBucketModal);
  el.formCreateBucket.addEventListener("submit", handleCreateBucket);

  el.btnNewFolder.addEventListener("click", openCreateFolderModal);
  el.formCreateFolder.addEventListener("submit", handleCreateFolder);

  el.btnDeleteBucket.addEventListener("click", handleDeleteActiveBucket);

  el.btnUploadFile.addEventListener("click", () => el.fileInput.click());
  el.dropZone.addEventListener("click", () => {
    if (state.activeBucket) el.fileInput.click();
  });

  el.fileInput.addEventListener("change", (e) => {
    handleUploadFiles(e.target.files);
    e.target.value = "";
  });

  // Drag & Drop Events
  el.dropZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    if (state.activeBucket) el.dropZone.classList.add("dragover");
  });
  el.dropZone.addEventListener("dragleave", () => {
    el.dropZone.classList.remove("dragover");
  });
  el.dropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    el.dropZone.classList.remove("dragover");
    if (state.activeBucket) handleUploadFiles(e.dataTransfer.files);
  });

  // Pencarian
  let searchTimer = null;
  el.searchInput.addEventListener("input", () => {
    state.searchQuery = el.searchInput.value;
    el.btnClearSearch.classList.toggle("hidden", state.searchQuery.trim() === "");
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => renderContent(), 250);
  });

  el.searchScope.addEventListener("change", () => {
    state.searchScope = el.searchScope.value;
    if (state.searchQuery.trim() !== "") renderContent();
  });

  el.btnClearSearch.addEventListener("click", () => {
    state.searchQuery = "";
    el.searchInput.value = "";
    el.btnClearSearch.classList.add("hidden");
    renderContent();
  });

  // Tutup modal
  document.querySelectorAll("[data-close]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = document.getElementById(btn.dataset.close);
      if (target) closeModal(target);
    });
  });
  el.btnClosePreview.addEventListener("click", () => closeModal(el.modalPreview));
  el.btnPreviewCloseBottom.addEventListener("click", () => closeModal(el.modalPreview));
}

// INISIALISASI APLIKASI
async function init() {
  registerEvents();
  try {
    const config = await loadSupabaseConfig();
    supabase = createClient(config.supabaseUrl, config.supabaseKey);
    await refreshAllData();
  } catch (err) {
    el.contentArea.innerHTML = `
      <div class="empty-state" style="color:#dc2626">
        <strong>Gagal terhubung ke Supabase:</strong><br />
        ${escapeHtml(err.message)}
      </div>
    `;
    showToast(err.message, "error");
  }
}

init();