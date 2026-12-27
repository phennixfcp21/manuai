(() => {
  const $ = (s) => document.querySelector(s);
  const STORE = "manuai.v1";
  const WEBHOOK_URL = "https://manuai.app.n8n.cloud/webhook/5e0a1ccc-aebe-4bce-8c83-c414c3281d1a/chat";
  const defaultState = { chats: [], activeId: null, theme: "light", saveHistory: true, enterToSend: true, webhookUrl: "" };
  let state = loadState();
  state.webhookUrl = WEBHOOK_URL;
  let sending = false;

  function loadState() {
    try { return { ...defaultState, ...JSON.parse(localStorage.getItem(STORE) || "{}") }; }
    catch { return { ...defaultState }; }
  }
  function persist() {
    state.webhookUrl = WEBHOOK_URL;
    if (state.saveHistory) localStorage.setItem(STORE, JSON.stringify(state));
    else localStorage.removeItem(STORE);
  }
  function id() { return crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2); }
  function activeChat() { return state.chats.find(c => c.id === state.activeId); }
  function toast(message) {
    const el = $("#toast"); el.textContent = message; el.classList.add("show");
    clearTimeout(toast.timer); toast.timer = setTimeout(() => el.classList.remove("show"), 2300);
  }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
  }
  function formatText(text) {
    // Minimal safe formatting: escaped text, paragraphs and fenced code blocks.
    const safe = escapeHtml(text);
    return safe.split(/```/).map((part, i) => i % 2 ? `<pre><code>${part.replace(/^\w*\n/, "")}</code></pre>` :
      part.split(/\n{2,}/).map(p => `<p>${p.replace(/\n/g, "<br>")}</p>`).join("")).join("");
  }
  function applyTheme() {
    const theme = state.theme === "system"
      ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
      : state.theme;
    document.documentElement.dataset.theme = theme;
    document.querySelectorAll(".theme-option").forEach(b => b.classList.toggle("selected", b.dataset.theme === state.theme));
  }
  function newChat() {
    const chat = { id: id(), title: "Nouvelle conversation", messages: [], updatedAt: Date.now() };
    state.chats.unshift(chat); state.activeId = chat.id; persist(); render();
    $("#messageInput").focus(); closeSidebarOnMobile();
  }
  function selectChat(chatId) { state.activeId = chatId; persist(); render(); closeSidebarOnMobile(); }
  function deleteChat(chatId) {
    state.chats = state.chats.filter(c => c.id !== chatId);
    if (state.activeId === chatId) state.activeId = state.chats[0]?.id || null;
    persist(); render();
  }
  function renderHistory() {
    const query = $("#searchChats").value.trim().toLowerCase();
    $("#chatHistory").innerHTML = "";
    state.chats.filter(c => c.title.toLowerCase().includes(query) || c.messages.some(m => m.text.toLowerCase().includes(query)))
      .forEach(chat => {
        const row = document.createElement("div"); row.className = "history-item" + (chat.id === state.activeId ? " active" : "");
        const name = document.createElement("button"); name.className = "history-item"; name.style.cssText = "padding:0;min-width:0;flex:1;background:transparent";
        name.innerHTML = `<span>◷</span><span class="history-name">${escapeHtml(chat.title)}</span>`;
        name.addEventListener("click", () => selectChat(chat.id));
        const del = document.createElement("button"); del.className = "delete-chat"; del.title = "Supprimer"; del.textContent = "×";
        del.addEventListener("click", e => { e.stopPropagation(); deleteChat(chat.id); });
        row.append(name, del); $("#chatHistory").append(row);
      });
  }
  function renderMessages() {
    const chat = activeChat(); const box = $("#messages"); box.innerHTML = "";
    $("#welcome").hidden = !!(chat && chat.messages.length);
    $("#currentTitle").textContent = chat?.title || "Nouvelle conversation";
    if (!chat) return;
    chat.messages.forEach(msg => {
      const row = document.createElement("div"); row.className = `message ${msg.role}`;
      if (msg.role === "assistant") {
        const avatar = document.createElement("div"); avatar.className = "message-avatar"; avatar.textContent = "✦"; row.append(avatar);
      }
      const content = document.createElement("div"); content.className = "message-content"; content.innerHTML = formatText(msg.text); row.append(content); box.append(row);
    });
    $("#conversation").scrollTop = $("#conversation").scrollHeight;
  }
  function render() { applyTheme(); renderHistory(); renderMessages(); }
  function addMessage(role, text) {
    const chat = activeChat(); if (!chat) return;
    chat.messages.push({ role, text, time: Date.now() });
    if (chat.title === "Nouvelle conversation" && role === "user") chat.title = text.slice(0, 38) + (text.length > 38 ? "…" : "");
    chat.updatedAt = Date.now(); persist(); render();
  }
  function showTyping() {
    const row = document.createElement("div"); row.className = "message assistant"; row.id = "typingIndicator";
    row.innerHTML = `<div class="message-avatar">✦</div><div class="message-content"><div class="typing"><i></i><i></i><i></i></div></div>`;
    $("#messages").append(row); $("#conversation").scrollTop = $("#conversation").scrollHeight;
  }
  function setBusy(busy) {
    sending = busy; $("#sendButton").disabled = busy; $("#messageInput").disabled = busy;
    $("#connectionLabel").textContent = busy ? "Réflexion…" : "Prêt";
  }
  async function sendMessage(text) {
    if (sending || !text.trim()) return;
    if (!WEBHOOK_URL) { toast("La connexion à Manu AI n’est pas configurée."); return; }
    if (!activeChat()) newChat();
    const chat = activeChat(); const sessionId = chat.id;
    addMessage("user", text.trim()); $("#messageInput").value = ""; resizeInput();
    setBusy(true); showTyping();
    try {
      const url = new URL(WEBHOOK_URL);
      url.searchParams.set("action", "sendMessage");
      const response = await fetch(url.toString(), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, chatInput: text.trim() })
      });
      if (!response.ok) throw new Error(`n8n a répondu avec le statut ${response.status}`);
      const data = await response.json();
      const answer = Array.isArray(data) ? (data[0]?.output ?? data[0]?.text) : (data.output ?? data.text ?? data.response);
      if (answer === undefined) throw new Error("Réponse reçue, mais le champ output/text est introuvable. Vérifie le format de sortie de ton workflow.");
      $("#typingIndicator")?.remove(); addMessage("assistant", String(answer));
    } catch (err) {
      $("#typingIndicator")?.remove();
      addMessage("assistant", `Je n'arrive pas à joindre le workflow n8n. ${err.message}\n\nVérifie l'URL de production, que le workflow est actif et que le domaine du site est autorisé dans CORS.`);
      $("#connectionLabel").textContent = "Connexion à vérifier";
      $(".connection").classList.add("offline");
    } finally { setBusy(false); $("#messageInput").focus(); }
  }
  function resizeInput() { const el = $("#messageInput"); el.style.height = "auto"; el.style.height = Math.min(el.scrollHeight, 180) + "px"; }
  function openSettings() {
    $("#webhookUrl").value = state.webhookUrl;
    $("#saveHistory").checked = state.saveHistory;
    $("#enterToSend").checked = state.enterToSend;
    $("#settingsBackdrop").hidden = false;
  }
  function closeSettings() { $("#settingsBackdrop").hidden = true; }
  function closeSidebarOnMobile() { if (innerWidth <= 760) $("#sidebar").classList.remove("open"); }

  $("#newChat").addEventListener("click", newChat);
  $("#messageForm").addEventListener("submit", e => { e.preventDefault(); const text = $("#messageInput").value; sendMessage(text); });
  $("#messageInput").addEventListener("input", resizeInput);
  $("#messageInput").addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.shiftKey && state.enterToSend) { e.preventDefault(); $("#messageForm").requestSubmit(); }
  });
  $("#searchChats").addEventListener("input", renderHistory);
  $("#openSettings").addEventListener("click", openSettings);
  $("#openSettingsFromSide").addEventListener("click", openSettings);
  $("#closeSettings").addEventListener("click", closeSettings);
  $("#doneSettings").addEventListener("click", closeSettings);
  $("#settingsBackdrop").addEventListener("click", e => { if (e.target === $("#settingsBackdrop")) closeSettings(); });
  $("#menuToggle").addEventListener("click", () => $("#sidebar").classList.toggle("open"));
  $("#sidebarClose").addEventListener("click", closeSidebarOnMobile);
  $("#saveWebhook").addEventListener("click", () => {
    const value = $("#webhookUrl").value.trim();
    try { if (value) new URL(value); } catch { $("#settingsStatus").textContent = "Cette URL ne semble pas valide."; return; }
    state.webhookUrl = value; persist(); $("#settingsStatus").textContent = "URL enregistrée sur cet appareil."; toast("Configuration enregistrée.");
  });
  document.querySelectorAll(".theme-option").forEach(b => b.addEventListener("click", () => { state.theme = b.dataset.theme; persist(); applyTheme(); }));
  $("#saveHistory").addEventListener("change", e => { state.saveHistory = e.target.checked; persist(); });
  $("#enterToSend").addEventListener("change", e => { state.enterToSend = e.target.checked; persist(); });
  $("#clearHistory").addEventListener("click", () => {
    if (!confirm("Supprimer toutes les conversations enregistrées sur cet appareil ?")) return;
    state.chats = []; state.activeId = null; persist(); render(); toast("Historique supprimé.");
  });
  $("#shareButton").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(location.href); toast("Lien de la page copié."); }
    catch { toast("Copie indisponible dans ce navigateur."); }
  });
  document.querySelectorAll(".suggestion").forEach(b => b.addEventListener("click", () => sendMessage(b.dataset.prompt)));
  if (state.chats.length && !state.activeId) state.activeId = state.chats[0].id;
  render();
  if (state.theme === "system") matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);
})();