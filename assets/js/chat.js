(() => {
  const widget = document.getElementById("site-chat");
  const panel = document.getElementById("chat-panel");
  const launcher = document.getElementById("chat-launcher");
  const closeButton = document.getElementById("chat-close");
  const status = document.getElementById("chat-status");
  const form = document.getElementById("chat-form");
  const input = document.getElementById("chat-input");
  const send = document.getElementById("chat-send");
  const log = document.getElementById("chat-messages");

  const isPreview = location.protocol === "file:" ||
    ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);

  function apiOrigin() {
    const configured = widget.dataset.apiOrigin.trim();
    const previewOrigin = new URLSearchParams(location.search).get("chat_api");
    const setting = isPreview ? previewOrigin || "http://127.0.0.1:8787" : configured;
    if (!setting) return "";
    try {
      const url = new URL(setting);
      const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
      if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) return "";
      if (url.protocol === "https:" || (isPreview && loopback && url.protocol === "http:")) {
        return url.origin;
      }
    } catch {
      return "";
    }
    return "";
  }

  const api = apiOrigin();
  const history = [];
  let connected = false;
  let sending = false;
  let timer = null;
  let openVersion = 0;

  function setStatus(label, state) {
    status.textContent = label;
    status.dataset.state = state;
    connected = state === "connected";
    send.disabled = !connected || sending || !input.value.trim();
  }

  async function checkConnection() {
    if (!api) {
      setStatus("Backend not configured", "offline");
      return;
    }
    const version = openVersion;
    try {
      const response = await fetch(api + "/health", {
        cache: "no-store", signal: AbortSignal.timeout(4500), credentials: "omit",
      });
      const health = await response.json();
      if (version !== openVersion) return;
      if (!response.ok || health.status !== "ok") throw new Error("Unavailable");
      setStatus("Connected", "connected");
    } catch {
      if (version === openVersion) setStatus("Disconnected", "offline");
    }
  }

  function toggle(open) {
    panel.hidden = !open;
    launcher.setAttribute("aria-expanded", String(open));
    openVersion += 1;
    window.clearInterval(timer);
    if (open) {
      setStatus("Checking connection…", "checking");
      checkConnection();
      timer = window.setInterval(checkConnection, 20000);
      input.focus({ preventScroll: true });
      log.scrollTop = log.scrollHeight;
    } else {
      launcher.focus({ preventScroll: true });
    }
  }

  function message(text, kind, sources = []) {
    const item = document.createElement("li");
    item.className = "chat-message";
    item.dataset.kind = kind;
    item.textContent = text;
    if (kind === "reply" && Array.isArray(sources)) {
      const links = document.createElement("span");
      links.className = "chat-sources";
      for (const source of sources) {
        try {
          const url = new URL(source.url);
          if (url.protocol !== "https:" || !source.title) continue;
          const link = document.createElement("a");
          link.href = url.href;
          link.textContent = source.title;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          links.append(link);
        } catch {
          continue;
        }
      }
      if (links.childElementCount) item.append(links);
    }
    log.append(item);
    log.scrollTop = log.scrollHeight;
    return item;
  }

  launcher.addEventListener("click", () => toggle(panel.hidden));
  closeButton.addEventListener("click", () => toggle(false));
  widget.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !panel.hidden) {
      event.preventDefault();
      toggle(false);
    }
  });
  input.addEventListener("input", () => {
    send.disabled = !connected || sending || !input.value.trim();
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing && !send.disabled) {
      event.preventDefault();
      form.requestSubmit();
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const question = input.value.trim();
    if (!question || sending || !connected) return;
    sending = true;
    send.disabled = true;
    input.value = "";
    message(question, "question");
    const pending = message("Waiting for a reply…", "pending");
    try {
      const response = await fetch(api + "/chat", {
        method: "POST",
        credentials: "omit",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: question, history: history.slice(-3) }),
        signal: AbortSignal.timeout(105000),
      });
      const data = await response.json();
      if (!response.ok) {
        message(data.error || "The chatbot is unavailable. Try again shortly.", "error");
      } else if (typeof data.answer === "string" && data.answer.trim()) {
        history.push(question);
        if (history.length > 3) history.shift();
        message(data.answer, "reply", data.sources);
      } else {
        throw new Error("Invalid response");
      }
    } catch {
      message("Couldn’t get a reply. Please try again.", "error");
      if (!panel.hidden) checkConnection();
    } finally {
      pending.remove();
      sending = false;
      send.disabled = !connected || !input.value.trim();
    }
  });

  launcher.hidden = false;
})();
