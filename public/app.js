const $ = (selector) => document.querySelector(selector);
const form = $("#provider-form");
const toast = $("#toast");

function showToast(message, error = false) {
  toast.textContent = message;
  toast.style.borderColor = error ? "#ff8f84" : "#9ce8c2";
  toast.classList.add("show");
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => toast.classList.remove("show"), 3200);
}

async function api(path, options = {}) {
  const response = await fetch(path, { headers: { "content-type": "application/json", ...(options.headers || {}) }, ...options });
  const payload = response.status === 204 ? null : await response.json();
  if (!response.ok) throw new Error(payload?.error?.message || `HTTP ${response.status}`);
  return payload;
}

function modelLines(value) {
  return value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
    const [source, exposed] = line.split("=").map((part) => part.trim());
    return { source, exposed };
  });
}

function renderProviders(providers) {
  const container = $("#providers");
  if (!providers.length) { container.innerHTML = '<div class="empty">还没有资源。先添加一个供应商和模型映射。</div>'; return; }
  container.innerHTML = providers.map((provider) => `
    <div class="provider">
      <div class="provider-head"><strong>${escapeHtml(provider.displayName)}</strong><button class="danger" data-delete="${escapeHtml(provider.id)}">删除</button></div>
      <div class="provider-meta"><span>${escapeHtml(provider.id)} · ${escapeHtml(provider.protocol)}</span><span>${provider.apiKeyConfigured ? "API key 已就绪" : `等待 ${escapeHtml(provider.apiKeyEnv)}`}</span></div>
      <div class="models">${provider.models.map((model) => `<span class="model">${escapeHtml(model.exposed)}</span>`).join("")}</div>
    </div>`).join("");
  container.querySelectorAll("[data-delete]").forEach((button) => button.addEventListener("click", async () => {
    if (!window.confirm(`删除资源 ${button.dataset.delete}？`)) return;
    try { await api(`/api/providers/${encodeURIComponent(button.dataset.delete)}`, { method: "DELETE" }); showToast("资源已删除"); await refresh(); } catch (error) { showToast(error.message, true); }
  }));
}

function renderLogs(logs) {
  const container = $("#logs");
  if (!logs.length) { container.innerHTML = '<div class="empty">暂无请求记录。</div>'; return; }
  container.innerHTML = logs.map((log) => `<div class="log-row"><span>${new Date(log.at).toLocaleString()}</span><code>${escapeHtml(log.method)} ${escapeHtml(log.path)}</code><span>${escapeHtml(log.model || "-")}</span><span>${log.status}</span><span>${log.durationMs}ms</span><span class="${log.error ? "log-error" : ""}">${escapeHtml(log.error || log.provider || "OK")}</span></div>`).join("");
}

function escapeHtml(value) { return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[char])); }

async function refresh() {
  const [health, config, logs] = await Promise.all([api("/health"), api("/api/providers"), api("/api/logs?limit=100")]);
  $("#health").textContent = health.ok ? "● 本地服务正常" : "服务异常";
  renderProviders(config.providers);
  renderLogs(logs.logs);
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const data = new FormData(form);
  try {
    await api("/api/providers", { method: "POST", body: JSON.stringify({ id: data.get("id"), displayName: data.get("displayName"), protocol: data.get("protocol"), baseUrl: data.get("baseUrl"), apiKeyEnv: data.get("apiKeyEnv"), models: modelLines(String(data.get("models"))) }) });
    showToast("资源已保存"); form.reset(); await refresh();
  } catch (error) { showToast(error.message, true); }
});
$("#refresh").addEventListener("click", () => refresh().catch((error) => showToast(error.message, true)));
$("#reset-form").addEventListener("click", () => form.reset());
refresh().catch((error) => { $("#health").textContent = "连接失败"; showToast(error.message, true); });
