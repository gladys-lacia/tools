/* Bookmark Manager tool (tools repository): login, the tool picker, and four tools.
   The square dropdown on the left of the sidebar title switches between Bookmark Manager,
   Prompts, Translate and Image to Text, and the address follows it:
     bookmark-manager.html            Bookmark Manager (three sections, tabs and bookmarks)
     bookmark-manager.html#prompts    Prompts (from prompts.js)
     bookmark-manager.html#translate  Translate (from translate.js)
     bookmark-manager.html#image2text Image to Text (from image2text.js; photos are kept in Google Drive)
   API_BASE_URL is the base URL of the bookmark-manager Cloudflare Worker that serves all four tools.
   Like the Remote Job Hunting tool, the login token, username, open section and open tabs
   are kept in localStorage so a refresh does not log you out or lose your place. */
(() => {
  "use strict";

  const API_BASE_URL = "https://bookmark-manager-html.2022gladyslacia.workers.dev";
  const DELETE_PHRASE = "DELETE";

  // Keys are prefixed so they never clash with the other tools on the same site.
  const KEY_TOKEN = "bookmarkManagerToken";
  const KEY_USER = "bookmarkManagerUser";
  const KEY_SECTION = "bookmarkManagerActiveSection";
  const KEY_TABS = "bookmarkManagerActiveTabs";
  const KEY_P_TAB = "bookmarkPromptsActiveTab";
  const KEY_T_TAB = "bookmarkTranslateActiveTab";
  const KEY_I_TAB = "bookmarkImage2textActiveTab";

  const SECTIONS = ["personal", "resources", "work"];
  const SECTION_NAMES = { personal: "Personal", resources: "Resources", work: "Work" };
  const EMPTY_TEXT = "No bookmarks yet. Use the Add bookmark button at the top right to save your first one.";

  // The tool picker. "action" is the small button at the top right of the sidebar.
  const TOOLS = ["bookmark", "prompts", "translate", "image2text"];
  const TOOL_INFO = {
    bookmark: { title: "Bookmark manager", label: "Bookmark Manager", icon: "i-t-bookmark", action: "" },
    prompts: { title: "Prompts", label: "Prompts", icon: "i-t-prompts", action: "" },
    translate: { title: "Translate", label: "Translate", icon: "i-t-translate", action: "New translation" },
    image2text: { title: "Image to Text", label: "Image to Text", icon: "i-t-image", action: "Add tab" }
  };

  const $ = (id) => document.getElementById(id);
  const loginView = $("loginView");
  const loginForm = $("loginForm");
  const loginUsername = $("loginUsername");
  const loginPassword = $("loginPassword");
  const loginSubmit = $("loginSubmit");
  const loginError = $("loginError");
  const appView = $("appView");
  const userLabel = $("userLabel");
  const logoutButton = $("logoutButton");
  const pageError = $("pageError");

  const bookmarkModal = $("bookmarkModal");
  const bookmarkForm = $("bookmarkForm");
  const bookmarkTitle = $("bookmarkTitle");
  const bookmarkName = $("bookmark-name");
  const bookmarkDesc = $("bookmark-desc");
  const bookmarkUrl = $("bookmark-url");
  const bookmarkError = $("bookmarkError");
  const bookmarkSave = $("bookmarkSave");
  const tabModal = $("tabModal");
  const tabForm = $("tabForm");
  const tabTitle = $("tabTitle");
  const tabName = $("tab-name");
  const tabDesc = $("tab-desc");
  const tabError = $("tabError");
  const tabSave = $("tabSave");
  const deleteModal = $("deleteModal");
  const deleteForm = $("deleteForm");
  const deleteTitle = $("deleteTitle");
  const deleteText = $("deleteText");
  const deletePhrase = $("deletePhrase");
  const deleteError = $("deleteError");
  const deleteConfirm = $("deleteConfirm");
  
  /* Register the popup’s elements. */
  const viewModal = $("viewModal");
  const viewTitle = $("viewTitle");
  const viewDesc = $("viewDesc");
  const viewUrl = $("viewUrl");

  /* The tool picker and the small button at the top right of the sidebar. */
  const toolButton = $("toolButton");
  const toolIcon = $("toolIcon");
  const toolMenu = $("toolMenu");
  const toolTitle = $("toolTitle");
  const sideAction = $("sideAction");

  /* localStorage can be unavailable (private mode, blocked storage), so every call is guarded. */
  const store = {
    get(key) { try { return localStorage.getItem(key); } catch { return null; } },
    set(key, value) { try { localStorage.setItem(key, value); } catch { /* storage unavailable */ } },
    remove(key) { try { localStorage.removeItem(key); } catch { /* storage unavailable */ } }
  };

  function savedTabs() {
    try {
      const data = JSON.parse(store.get(KEY_TABS) || "{}");
      return data && typeof data === "object" && !Array.isArray(data) ? data : {};
    } catch {
      return {};
    }
  }

  const savedSection = store.get(KEY_SECTION);
  const state = {
    token: store.get(KEY_TOKEN),
    user: store.get(KEY_USER) || "",
    tool: "bookmark",         // the tool on screen
    tabs: [],
    bookmarks: [],
    loaded: false,
    section: SECTIONS.includes(savedSection) ? savedSection : "personal",
    activeTab: savedTabs(),   // section -> id of the open tab
    editing: null,            // { kind: "bookmark" | "tab", item, section?, tabId? } while a form is open
    deleting: null            // { kind: "bookmark" | "tab", item } while the delete popup is open
  };

  const isNarrow = () => window.matchMedia("(max-width: 700px)").matches;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function showError(message) {
    pageError.textContent = message || "";
    pageError.hidden = !message;
  }

  function showFormError(node, message) {
    node.textContent = message || "";
    node.hidden = !message;
  }

  function iconLink(symbol, label, extraClass, onClick) {
    const button = el("button", `ic tool ${extraClass || ""}`.trim());
    button.type = "button";
    button.title = label;
    button.setAttribute("aria-label", label);
    button.innerHTML = `<svg aria-hidden="true"><use href="#${symbol}"/></svg>`; // static markup only
    button.addEventListener("click", onClick);
    return button;
  }

  // Only web addresses are ever turned into links.
  function safeUrl(value) {
    try {
      const parsed = new URL(value);
      return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : null;
    } catch {
      return null;
    }
  }

  /* ---------- API ---------- */

  async function api(path, { method = "GET", body } = {}) {
    const headers = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (state.token) headers.Authorization = `Bearer ${state.token}`;

    let response;
    try {
      response = await fetch(`${API_BASE_URL.replace(/\/+$/, "")}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: "no-store",
        credentials: "omit"
      });
    } catch {
      throw new Error("Could not reach the server. Check your connection and try again.");
    }

    const refreshed = response.headers.get("X-Refreshed-Token");
    if (refreshed && state.token) {
      state.token = refreshed;
      store.set(KEY_TOKEN, refreshed);
    }
    const data = await response.json().catch(() => ({}));
    if (response.status === 401 && path !== "/api/auth/login") {
      signOut("Your session expired. Log in again.");
      throw new Error("Your session expired. Log in again.");
    }
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
    return data;
  }

  async function loadAll() {
    try {
      const data = await api("/api/data");
      state.tabs = data.tabs;
      state.bookmarks = data.bookmarks;
      state.loaded = true;
      showError("");
      renderAll();
    } catch (error) {
      if (state.token) showError(error.message);
    }
  }

  /* ---------- Views ---------- */

  function showLogin(message) {
    appView.hidden = true;
    loginView.hidden = false;
    loginError.textContent = message || "";
    loginError.hidden = !message;
    loginPassword.value = "";
    loginUsername.focus();
  }

  function showApp() {
    loginView.hidden = true;
    appView.hidden = false;
    userLabel.textContent = state.user;
    setSection(state.section);
    renderAll();
    pSetTab(pState.tab);
    setTool(currentHashTool(), false);   // opens the tool named in the address and loads its data
  }

  function signOut(message) {
    state.token = null;
    state.user = "";
    state.tabs = [];
    state.bookmarks = [];
    state.loaded = false;
    state.editing = null;
    state.deleting = null;
    store.remove(KEY_TOKEN);
    store.remove(KEY_USER);
    store.remove(KEY_SECTION);
    store.remove(KEY_TABS);
    store.remove(KEY_P_TAB);
    store.remove(KEY_T_TAB);
    store.remove(KEY_I_TAB);
    state.activeTab = {};
    closeAllModals();
    popCloseAll();
    closeToolMenu();
    SECTIONS.forEach((section) => $(`section-${section}`).replaceChildren());
    pReset();
    tReset();
    iReset();
    Object.keys(started).forEach((tool) => { delete started[tool]; });
    showError("");
    setSidebar(true);
    showLogin(message);
  }

  function setSidebar(open) {
    appView.classList.toggle("sidebar-collapsed", !open);
    document.querySelectorAll(".js-sidebar-toggle").forEach((button) => {
      button.setAttribute("aria-expanded", String(open));
    });
  }

  function closeSidebarOnNarrow() {
    if (isNarrow()) setSidebar(false);
  }

  function setSection(section) {
    if (!SECTIONS.includes(section)) section = "personal";
    state.section = section;
    store.set(KEY_SECTION, section);
    document.querySelectorAll(".sbtn").forEach((button) => {
      if (button.dataset.section === section) button.setAttribute("aria-current", "true");
      else button.removeAttribute("aria-current");
    });
    SECTIONS.forEach((name) => { $(`section-${name}`).hidden = name !== section; });
    // A popup that belongs to another section should not stay on top of the new one.
    closeAllModals();
  }

  /* ---------- Tool picker ---------- */

  const started = {};   // tool -> true once its data has started loading

  function currentHashTool() {
    const hash = location.hash.replace(/^#/, "");
    return TOOLS.includes(hash) ? hash : "bookmark";
  }

  function ensureLoaded(tool) {
    if (!state.token || started[tool]) return;
    started[tool] = true;
    if (tool === "bookmark") loadAll();
    else if (tool === "prompts") pLoadAll();
    else if (tool === "translate") tLoadAll();
    else if (tool === "image2text") iLoadAll();
  }

  function setTool(tool, updateUrl) {
    if (!TOOLS.includes(tool)) tool = "bookmark";
    const info = TOOL_INFO[tool];
    state.tool = tool;

    // Bookmark Manager has no hash: bookmark-manager.html. The others: #prompts, #translate, #image2text.
    if (updateUrl) {
      const target = tool === "bookmark" ? `${location.pathname}${location.search}` : `#${tool}`;
      const now = location.hash.replace(/^#/, "");
      if ((tool === "bookmark" && now) || (tool !== "bookmark" && now !== tool)) history.pushState(null, "", target);
    }

    toolTitle.textContent = info.title;
    toolIcon.setAttribute("href", `#${info.icon}`);
    toolButton.setAttribute("aria-label", `Choose a tool. Current tool: ${info.label}`);
    document.title = `${info.label} | Gladys Lacia`;
    toolMenu.querySelectorAll("[data-tool]").forEach((item) => {
      item.setAttribute("aria-checked", String(item.dataset.tool === tool));
    });
    TOOLS.forEach((name) => {
      $(`nav-${name}`).hidden = name !== tool;
      $(`tool-${name}`).hidden = name !== tool;
    });

    sideAction.hidden = !info.action;
    if (info.action) {
      sideAction.title = info.action;
      sideAction.setAttribute("aria-label", info.action);
      sideAction.setAttribute("aria-expanded", "false");
    }

    closeToolMenu();
    closeAllModals();
    popCloseAll();
    tCloseSettings();
    closeAddTab();
    showError("");
    ensureLoaded(tool);
  }

  function openToolMenu() {
    toolMenu.hidden = false;
    toolButton.setAttribute("aria-expanded", "true");
    const current = toolMenu.querySelector('[aria-checked="true"]') || toolMenu.querySelector("button");
    if (current) current.focus();
  }

  function closeToolMenu() {
    toolMenu.hidden = true;
    toolButton.setAttribute("aria-expanded", "false");
  }

  /* ---------- Rendering ---------- */

  const tabsOf = (section) => state.tabs.filter((tab) => tab.section === section);

  // The open tab of a section: the remembered one if it still exists, otherwise the permanent Main tab.
  function currentTab(section) {
    const tabs = tabsOf(section);
    return tabs.find((tab) => tab.id === state.activeTab[section]) || tabs.find((tab) => tab.is_permanent) || tabs[0] || null;
  }

  function selectTab(section, id) {
    state.activeTab[section] = id;
    store.set(KEY_TABS, JSON.stringify(state.activeTab));
    renderSection(section);
  }

  function renderAll() {
    SECTIONS.forEach(renderSection);
  }

  function renderSection(section) {
    const host = $(`section-${section}`);
    host.replaceChildren();
    if (!state.loaded) return;
    const tabs = tabsOf(section);
    const open = currentTab(section);
    if (!open) return;

    const tabset = el("div", "tabset");
    tabset.setAttribute("role", "group");
    tabset.setAttribute("aria-label", `${SECTION_NAMES[section]} tabs`);

    const rail = el("div", "rail");
    tabs.forEach((tab) => {
      const button = el("button", "vtab", tab.name);
      button.type = "button";
      button.title = tab.name;
      button.setAttribute("aria-selected", String(tab.id === open.id));
      button.addEventListener("click", () => selectTab(section, tab.id));
      rail.append(button);
    });
    tabset.append(rail, renderPane(section, open));
    host.append(tabset);
  }

  function renderPane(section, tab) {
    const pane = el("div", "pane");
    pane.setAttribute("aria-label", tab.name);

    const head = el("header", "phead");
    const toggle = el("button", "ic ptoggle js-sidebar-toggle");
    toggle.type = "button";
    toggle.title = "Open sidebar";
    toggle.setAttribute("aria-label", "Open sidebar");
    toggle.setAttribute("aria-expanded", String(!appView.classList.contains("sidebar-collapsed")));
    toggle.innerHTML = '<svg aria-hidden="true"><use href="#i-side"/></svg>'; // static markup only
    toggle.addEventListener("click", () => setSidebar(appView.classList.contains("sidebar-collapsed")));

    const title = el("div", "ptitle");
    title.append(el("h1", "", tab.name));
    if (tab.description) title.append(el("p", "desc", tab.description));

    const tools = el("div", "tools");
    tools.append(
      iconLink("i-tabadd", "Add tab", "", () => openTabForm(null)),
      iconLink("i-bmadd", "Add bookmark", "primary", () => openBookmarkForm(null, tab.id))
    );
    head.append(toggle, title, tools);

    const grid = el("div", "grid");
    const items = state.bookmarks.filter((bookmark) => bookmark.tab_id === tab.id);
    if (!items.length) grid.append(el("p", "empty", EMPTY_TEXT));
    items.forEach((bookmark) => grid.append(renderBookmark(bookmark)));

    const foot = el("footer", "pfoot");
    foot.append(iconLink("i-edit", "Edit tab", "", () => openTabForm(tab)));
    // The permanent Main tab cannot be deleted, so it gets no Delete tab button.
    if (!tab.is_permanent) foot.append(iconLink("i-del", "Delete tab", "danger", () => openDelete("tab", tab)));

    pane.append(head, grid, foot);
    return pane;
  }

  function renderBookmark(bookmark) {
    const card = el("div", "bm");

    const href = safeUrl(bookmark.url);
    if (href) {
      const open = el("a", "bm-open");
      open.href = href;
      open.target = "_blank";
      open.rel = "noopener noreferrer";
      open.setAttribute("aria-label", `Open ${bookmark.name} in a new tab`);
      card.append(open);
    }

    const copy = el("button", "mini copy", "Copy");
    copy.type = "button";
    copy.addEventListener("click", () => copyUrl(bookmark.url, copy));

    /* Add the button to each card. */
    const view = el("button", "ic view");
    view.type = "button";
    view.title = "View details";
    view.setAttribute("aria-label", "View details");
    view.innerHTML = '<svg aria-hidden="true"><use href="#i-view"/></svg>'; // static markup only
    view.addEventListener("click", () => openView(bookmark));

    const body = el("div", "bm-body");
    body.append(el("h3", "", bookmark.name), el("p", "bm-url", bookmark.url));

    const del = el("button", "mini del", "Delete");
    del.type = "button";
    del.addEventListener("click", () => openDelete("bookmark", bookmark));
    const edit = el("button", "mini edit", "Edit");
    edit.type = "button";
    edit.addEventListener("click", () => openBookmarkForm(bookmark, bookmark.tab_id));

    /* card.append(copy, body, del, edit); */
    card.append(copy, view, body, del, edit);
    return card;
  }

  async function copyUrl(url, button) {
    let ok = false;
    try {
      await navigator.clipboard.writeText(url);
      ok = true;
    } catch {
      const area = el("textarea");
      area.value = url;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.append(area);
      area.select();
      try { ok = document.execCommand("copy"); } catch { ok = false; }
      area.remove();
    }
    button.textContent = ok ? "Copied" : "Copy failed";
    setTimeout(() => { button.textContent = "Copy"; }, 1500);
  }

  /* ---------- Popups ---------- */

  /* const MODALS = [bookmarkModal, tabModal, deleteModal]; */
  const MODALS = [bookmarkModal, tabModal, deleteModal, viewModal];

  function openModal(modal, focusNode) {
    modal.hidden = false;
    if (focusNode) focusNode.focus();
  }

  function closeModal(modal) {
    modal.hidden = true;
  }

  function closeAllModals() {
    MODALS.forEach(closeModal);
    state.editing = null;
    state.deleting = null;
  }

  function closeTop() {
    const open = MODALS.filter((modal) => !modal.hidden);
    if (!open.length) return;
    const top = open.includes(deleteModal) ? deleteModal : open[open.length - 1];
    closeModal(top);
    if (top === deleteModal) state.deleting = null;
    else state.editing = null;
  }

  /* View popup (read-only details of one bookmark) */

  function openView(bookmark) {
    viewTitle.textContent = bookmark.name;
    viewDesc.textContent = bookmark.description || "No description.";
    const href = safeUrl(bookmark.url);
    viewUrl.textContent = bookmark.url;
    if (href) viewUrl.href = href;
    else viewUrl.removeAttribute("href");
    openModal(viewModal);
  }

  /* Bookmark form (add and edit use the same popup) */

  function openBookmarkForm(bookmark, tabId) {
    state.editing = { kind: "bookmark", item: bookmark, tabId };
    bookmarkTitle.textContent = bookmark ? "Edit bookmark" : "Add a bookmark";
    bookmarkName.value = bookmark ? bookmark.name : "";
    bookmarkDesc.value = bookmark ? bookmark.description : "";
    bookmarkUrl.value = bookmark ? bookmark.url : "";
    showFormError(bookmarkError, "");
    openModal(bookmarkModal, bookmarkName);
  }

  bookmarkForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const editing = state.editing;
    if (!editing || editing.kind !== "bookmark") return;

    const name = bookmarkName.value.trim();
    const url = bookmarkUrl.value.trim();
    if (!name) return showFormError(bookmarkError, "Enter a bookmark name.");
    if (!url) return showFormError(bookmarkError, "Enter the URL.");
    if (!safeUrl(url)) return showFormError(bookmarkError, "Enter a full web address, for example https://example.com/");

    bookmarkSave.disabled = true;
    showFormError(bookmarkError, "");
    try {
      const body = { name, description: bookmarkDesc.value.trim(), url };
      if (editing.item) {
        const result = await api(`/api/bookmarks/${editing.item.id}`, { method: "PUT", body });
        state.bookmarks = state.bookmarks.map((item) => (item.id === result.bookmark.id ? result.bookmark : item));
      } else {
        const result = await api("/api/bookmarks", { method: "POST", body: { ...body, tab_id: editing.tabId } });
        state.bookmarks.push(result.bookmark);
      }
      closeModal(bookmarkModal);
      state.editing = null;
      renderAll();
    } catch (error) {
      showFormError(bookmarkError, error.message);
    } finally {
      bookmarkSave.disabled = false;
    }
  });

  /* Tab form (add and edit use the same popup) */

  function openTabForm(tab) {
    state.editing = { kind: "tab", item: tab, section: state.section };
    tabTitle.textContent = tab ? "Edit tab" : "Add a tab";
    tabName.value = tab ? tab.name : "";
    tabDesc.value = tab ? tab.description : "";
    showFormError(tabError, "");
    openModal(tabModal, tabName);
  }

  tabForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const editing = state.editing;
    if (!editing || editing.kind !== "tab") return;

    const name = tabName.value.trim();
    if (!name) return showFormError(tabError, "Enter a tab name.");

    tabSave.disabled = true;
    showFormError(tabError, "");
    try {
      const body = { name, description: tabDesc.value.trim() };
      if (editing.item) {
        const result = await api(`/api/tabs/${editing.item.id}`, { method: "PUT", body });
        state.tabs = state.tabs.map((item) => (item.id === result.tab.id ? result.tab : item));
      } else {
        const result = await api("/api/tabs", { method: "POST", body: { ...body, section: editing.section } });
        state.tabs.push(result.tab);
        state.activeTab[editing.section] = result.tab.id;   // open the tab that was just made
        store.set(KEY_TABS, JSON.stringify(state.activeTab));
      }
      closeModal(tabModal);
      state.editing = null;
      renderAll();
    } catch (error) {
      showFormError(tabError, error.message);
    } finally {
      tabSave.disabled = false;
    }
  });

  /* Delete popup (shared by bookmarks and tabs) */

  function openDelete(kind, item) {
    state.deleting = { kind, item };
    if (kind === "tab") {
      deleteTitle.textContent = "Delete this tab?";
      deleteText.textContent = "This permanently removes this tab and every bookmark inside it.";
    } else {
      deleteTitle.textContent = "Delete this bookmark?";
      deleteText.textContent = "This permanently removes this bookmark.";
    }
    deletePhrase.value = "";
    deleteConfirm.disabled = true;
    showFormError(deleteError, "");
    openModal(deleteModal, deletePhrase);
  }

  // The Delete button stays dim until DELETE is typed exactly.
  deletePhrase.addEventListener("input", () => {
    deleteConfirm.disabled = deletePhrase.value.trim() !== DELETE_PHRASE;
  });

  deleteForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const target = state.deleting;
    if (!target || deletePhrase.value.trim() !== DELETE_PHRASE) return;

    deleteConfirm.disabled = true;
    showFormError(deleteError, "");
    try {
      const path = `/api/${target.kind === "tab" ? "tabs" : "bookmarks"}/${target.item.id}`;
      await api(path, { method: "DELETE", body: { confirm: DELETE_PHRASE } });
      if (target.kind === "tab") {
        state.tabs = state.tabs.filter((tab) => tab.id !== target.item.id);
        state.bookmarks = state.bookmarks.filter((bookmark) => bookmark.tab_id !== target.item.id);
        delete state.activeTab[target.item.section];
        store.set(KEY_TABS, JSON.stringify(state.activeTab));
      } else {
        state.bookmarks = state.bookmarks.filter((bookmark) => bookmark.id !== target.item.id);
      }
      state.deleting = null;
      closeModal(deleteModal);
      renderAll();
    } catch (error) {
      showFormError(deleteError, error.message);
      deleteConfirm.disabled = deletePhrase.value.trim() !== DELETE_PHRASE;
    }
  });

  /* =====================================================================
     Stacked popups for Prompts, Translate and Image to Text (from prompts.js)
     ===================================================================== */

  const openModals = [];

  function syncModalStack() {
    openModals.forEach((modal, index) => { modal.inert = index !== openModals.length - 1; });
    appView.inert = openModals.length > 0;
  }

  function popOpen(modal, focusNode) {
    if (!modal.hidden) return;
    modal.hidden = false;
    modal.returnFocus = document.activeElement;
    openModals.push(modal);
    syncModalStack();
    const target = focusNode || modal.querySelector("input, textarea, select, button");
    if (target) target.focus();
  }

  function popClose(modal) {
    if (modal.hidden) return;
    modal.hidden = true;
    modal.inert = false;
    const index = openModals.indexOf(modal);
    if (index !== -1) openModals.splice(index, 1);
    syncModalStack();
    const back = modal.returnFocus;
    modal.returnFocus = null;
    if (back && document.contains(back) && typeof back.focus === "function") back.focus();
  }

  function popCloseAll() {
    [...openModals].reverse().forEach(popClose);
  }

  document.addEventListener("click", (event) => {
    const closer = event.target.closest("[data-close]");
    if (!closer) return;
    const modal = closer.closest(".modal");
    if (modal && openModals.includes(modal)) popClose(modal);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && openModals.length) popClose(openModals[openModals.length - 1]);
  });

  /* =====================================================================
     Prompts (from prompts.js)
     ===================================================================== */

  const P_TABS = ["ismco", "other", "inputs"];
  const KIND_FOR_TAB = { ismco: "ismco", other: "other", inputs: "note" };
  const TAB_FOR_KIND = { ismco: "ismco", other: "other", note: "inputs" };
  const P_EMPTY_TEXT = {
    ismco: "No ISMCO templates yet. Choose + Add template to save your first one.",
    other: "No templates yet. Choose + Add template to save your first one.",
    inputs: "No notes yet. Choose + Add note to save your first one."
  };
  const ISMCO_FIELDS = [
    ["INTENT", "intent"],
    ["SCOPE", "scope"],
    ["METHOD", "method"],
    ["CONSTRAINTS", "constraints"],
    ["OUTPUT", "output"]
  ];
  const OPEN_ICON = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M11.5 3.5h5v5M16.5 3.5l-6 6M8.5 4.5h-4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-4"/></svg>';

  const ismcoModal = $("p-ismcoModal");
  const ismcoForm = $("p-ismcoForm");
  const ismcoError = $("p-ismcoError");
  const ismcoSave = $("p-ismcoSave");
  const otherModal = $("p-otherModal");
  const otherForm = $("p-otherForm");
  const otherError = $("p-otherError");
  const otherSave = $("p-otherSave");
  const noteModal = $("p-noteModal");
  const noteForm = $("p-noteForm");
  const noteError = $("p-noteError");
  const noteSave = $("p-noteSave");
  const noteWithIsmco = $("p-note-with-ismco");
  const notePlain = $("p-note-plain");
  const noteTemplate = $("p-note-template");
  const pViewModal = $("p-viewModal");
  const pViewDialog = $("p-viewDialog");
  const pDeleteModal = $("p-deleteModal");
  const pDeleteForm = $("p-deleteForm");
  const pDeletePhrase = $("p-deletePhrase");
  const pDeleteError = $("p-deleteError");
  const pDeleteConfirm = $("p-deleteConfirm");

  const savedPTab = store.get(KEY_P_TAB);
  const pState = {
    items: [],
    loaded: false,
    tab: P_TABS.includes(savedPTab) ? savedPTab : "ismco",
    editing: null,
    deleting: null
  };

  function pSetTab(tab) {
    if (!P_TABS.includes(tab)) tab = "ismco";
    pState.tab = tab;
    store.set(KEY_P_TAB, tab);
    document.querySelectorAll(".pbtn").forEach((button) => {
      if (button.dataset.tab === tab) button.setAttribute("aria-current", "true");
      else button.removeAttribute("aria-current");
    });
    document.querySelectorAll("#tool-prompts .panel").forEach((panel) => {
      panel.hidden = panel.dataset.tab !== tab;
    });
  }

  function pReset() {
    pState.items = [];
    pState.loaded = false;
    pState.editing = null;
    pState.deleting = null;
    P_TABS.forEach((tab) => $(`p-grid-${tab}`).replaceChildren());
  }

  /* ---------- Data helpers ---------- */

  const itemsOf = (kind) => pState.items.filter((item) => item.kind === kind);
  const templateById = (id) => pState.items.find((item) => item.kind === "ismco" && item.id === id);

  function upsertItem(item) {
    const index = pState.items.findIndex((existing) => existing.id === item.id);
    if (index === -1) pState.items.unshift(item);
    else pState.items[index] = item;
  }

  function noteLabel(item) {
    const parts = [];
    if (item.template_id) {
      const template = templateById(item.template_id);
      parts.push(`With ISMCO template: ${template ? template.title : "(template not found)"}`);
    }
    if (item.plain_notes) parts.push(item.template_id ? "Plain notes" : "Plain note");
    return parts.join(" + ") || "Plain note";
  }

  function copyTextFor(item) {
    if (item.kind === "other") return item.body;
    const chunks = [];
    const template = item.template_id ? templateById(item.template_id) : null;
    if (template) {
      ISMCO_FIELDS.forEach(([label, key]) => {
        if (template[key]) chunks.push(`${label}:\n${template[key]}`);
      });
      chunks.push(`INPUT:\n${item.input_text}`);
    }
    if (item.plain_notes) chunks.push(template ? `NOTES:\n${item.plain_notes}` : item.plain_notes);
    return chunks.join("\n\n");
  }

  /* ---------- Rendering ---------- */

  function cardNode(item) {
    const tab = TAB_FOR_KIND[item.kind];
    const card = el("article", `card card-${tab}`);

    const open = el("button", "card-open");
    open.type = "button";
    open.title = item.kind === "note" ? "Open note" : "Open template";
    open.setAttribute("aria-label", open.title);
    open.innerHTML = OPEN_ICON; // static markup only; no user text is inserted here
    card.appendChild(open);

    if (item.kind === "other") {
      card.appendChild(el("p", "card-snippet card-snippet-long", item.body));
    } else if (item.kind === "ismco") {
      card.append(el("h3", "", item.title), el("p", "card-snippet", item.intent));
    } else {
      card.append(el("h3", "", item.title), el("p", "card-snippet", noteLabel(item)));
    }

    card.addEventListener("click", () => pOpenView(item));
    return card;
  }

  function pRenderGrid(tab) {
    const grid = $(`p-grid-${tab}`);
    grid.replaceChildren();
    if (!pState.loaded) {
      grid.appendChild(el("p", "empty", "Loading..."));
      return;
    }
    const list = itemsOf(KIND_FOR_TAB[tab]);
    if (!list.length) {
      grid.appendChild(el("p", "empty", P_EMPTY_TEXT[tab]));
      return;
    }
    list.forEach((item) => grid.appendChild(cardNode(item)));
  }

  function pRenderAll() {
    P_TABS.forEach(pRenderGrid);
  }

  async function pLoadAll() {
    pState.loaded = false;
    pRenderAll();
    try {
      const data = await api("/api/prompts/items");
      pState.items = Array.isArray(data.items) ? data.items : [];
    } catch (error) {
      if (!state.token) return;
      pState.items = [];
      showError(error.message);
    }
    pState.loaded = true;
    pRenderAll();
  }

  /* ---------- Popups ---------- */

  async function copyText(button, text) {
    try {
      await navigator.clipboard.writeText(text);
      button.textContent = "Copied";
    } catch {
      button.textContent = "Copy failed";
    }
    setTimeout(() => { button.textContent = "Copy"; }, 1500);
  }

  function promptList(pairs) {
    const list = el("dl", "prompt");
    pairs.forEach(([label, value]) => {
      list.append(el("dt", "", label), el("dd", "", value));
    });
    return list;
  }

  function pOpenView(item) {
    pViewDialog.replaceChildren();

    // Templates in "Other Templates" and notes can be copied; ISMCO templates have no Copy button.
    if (item.kind !== "ismco") {
      const copy = el("button", "copy", "Copy");
      copy.type = "button";
      copy.addEventListener("click", () => copyText(copy, copyTextFor(item)));
      pViewDialog.appendChild(copy);
    }

    const title = el("h2", "", item.kind === "other" ? "Template" : item.title);
    title.id = "p-viewTitle";
    pViewDialog.appendChild(title);

    if (item.kind === "ismco") {
      pViewDialog.appendChild(promptList(ISMCO_FIELDS.map(([label, key]) => [label, item[key]])));
    } else if (item.kind === "other") {
      pViewDialog.appendChild(el("p", "prompt-text", item.body));
    } else {
      pViewDialog.appendChild(el("p", "dialog-sub", noteLabel(item)));
      const template = item.template_id ? templateById(item.template_id) : null;
      if (template) {
        const pairs = ISMCO_FIELDS.map(([label, key]) => [label, template[key]]);
        pairs.push(["INPUT", item.input_text]);
        if (item.plain_notes) pairs.push(["NOTES", item.plain_notes]);
        pViewDialog.appendChild(promptList(pairs));
      } else if (item.plain_notes) {
        pViewDialog.appendChild(el("p", "prompt-text", item.plain_notes));
      }
    }

    const foot = el("div", "dialog-foot");
    const remove = el("button", "delete", "Delete");
    remove.type = "button";
    remove.addEventListener("click", () => pOpenDelete(item));
    const edit = el("button", "edit", "Edit");
    edit.type = "button";
    edit.addEventListener("click", () => {
      popClose(pViewModal);
      pOpenEdit(item);
    });
    foot.append(remove, edit);
    pViewDialog.appendChild(foot);

    popOpen(pViewModal, edit);
  }

  function pOpenEdit(item) {
    if (item.kind === "ismco") openIsmcoForm(item);
    else if (item.kind === "other") openOtherForm(item);
    else openNoteForm(item);
  }

  /* ---------- Add and edit forms ---------- */

  async function pSaveItem(kind, payload, errorNode, submitButton, modal) {
    showFormError(errorNode, "");
    submitButton.disabled = true;
    try {
      const editing = pState.editing;
      const data = editing
        ? await api(`/api/prompts/items/${editing.id}`, { method: "PUT", body: payload })
        : await api("/api/prompts/items", { method: "POST", body: { kind, ...payload } });
      upsertItem(data.item);
      pState.editing = null;
      popClose(modal);
      pRenderAll();
    } catch (error) {
      showFormError(errorNode, error.message);
    } finally {
      submitButton.disabled = false;
    }
  }

  function openIsmcoForm(item) {
    pState.editing = item || null;
    $("p-ismcoTitle").textContent = item ? "Edit ISMCO template" : "Add an ISMCO template";
    $("p-ismco-name").value = item ? item.title : "";
    ISMCO_FIELDS.forEach(([, key]) => { $(`p-ismco-${key}`).value = item ? item[key] : ""; });
    showFormError(ismcoError, "");
    popOpen(ismcoModal, $("p-ismco-name"));
  }

  function openOtherForm(item) {
    pState.editing = item || null;
    $("p-otherTitle").textContent = item ? "Edit template" : "Add a template";
    $("p-other-body").value = item ? item.body : "";
    showFormError(otherError, "");
    popOpen(otherModal, $("p-other-body"));
  }

  function syncNoteBlocks() {
    $("p-blockIsmco").hidden = !noteWithIsmco.checked;
    $("p-blockPlain").hidden = !notePlain.checked;
  }

  function openNoteForm(item) {
    pState.editing = item || null;
    $("p-noteTitle").textContent = item ? "Edit note" : "Add a note";
    $("p-note-title").value = item ? item.title : "";

    const templates = itemsOf("ismco");
    noteTemplate.replaceChildren();
    if (!templates.length) {
      const none = el("option", "", "No ISMCO templates yet");
      none.value = "";
      noteTemplate.appendChild(none);
    } else {
      templates.forEach((template) => {
        const option = el("option", "", template.title);
        option.value = String(template.id);
        noteTemplate.appendChild(option);
      });
    }

    noteWithIsmco.checked = Boolean(item && item.template_id);
    notePlain.checked = Boolean(item && item.plain_notes);
    if (item && item.template_id) noteTemplate.value = String(item.template_id);
    $("p-note-input").value = item ? item.input_text : "";
    $("p-note-plain-text").value = item ? item.plain_notes : "";
    syncNoteBlocks();
    showFormError(noteError, "");
    popOpen(noteModal, $("p-note-title"));
  }

  ismcoForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const title = $("p-ismco-name").value.trim();
    if (!title) {
      showFormError(ismcoError, "Enter a template name.");
      return;
    }
    const payload = { title };
    ISMCO_FIELDS.forEach(([, key]) => { payload[key] = $(`p-ismco-${key}`).value.trim(); });
    pSaveItem("ismco", payload, ismcoError, ismcoSave, ismcoModal);
  });

  otherForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const body = $("p-other-body").value.trim();
    if (!body) {
      showFormError(otherError, "Enter the template text.");
      return;
    }
    pSaveItem("other", { body }, otherError, otherSave, otherModal);
  });

  noteWithIsmco.addEventListener("change", syncNoteBlocks);
  notePlain.addEventListener("change", syncNoteBlocks);

  noteForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const title = $("p-note-title").value.trim();
    if (!title) {
      showFormError(noteError, "Enter what this note is about.");
      return;
    }
    if (!noteWithIsmco.checked && !notePlain.checked) {
      showFormError(noteError, "Choose With ISMCO Template, Plain Notes, or both.");
      return;
    }

    let templateId = null;
    let inputText = "";
    let plainNotes = "";
    if (noteWithIsmco.checked) {
      templateId = Number(noteTemplate.value) || null;
      if (!templateId) {
        showFormError(noteError, "Choose an ISMCO template. Add one in ISMCO Templates first.");
        return;
      }
      inputText = $("p-note-input").value.trim();
      if (!inputText) {
        showFormError(noteError, "Enter the INPUT for the ISMCO template.");
        return;
      }
    }
    if (notePlain.checked) {
      plainNotes = $("p-note-plain-text").value.trim();
      if (!plainNotes) {
        showFormError(noteError, "Write your notes.");
        return;
      }
    }

    pSaveItem(
      "note",
      { title, template_id: templateId, input_text: inputText, plain_notes: plainNotes },
      noteError,
      noteSave,
      noteModal
    );
  });

  /* ---------- Delete ---------- */

  function pOpenDelete(item) {
    pState.deleting = item;
    pDeletePhrase.value = "";
    pDeleteConfirm.disabled = true;
    showFormError(pDeleteError, "");
    popOpen(pDeleteModal, pDeletePhrase);
  }

  pDeletePhrase.addEventListener("input", () => {
    pDeleteConfirm.disabled = pDeletePhrase.value.trim() !== DELETE_PHRASE;
  });

  pDeleteForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (pDeletePhrase.value.trim() !== DELETE_PHRASE) return;
    const item = pState.deleting;
    if (!item) return;
    pDeleteConfirm.disabled = true;
    try {
      await api(`/api/prompts/items/${item.id}`, { method: "DELETE", body: { confirm: DELETE_PHRASE } });
      pState.items = pState.items.filter((existing) => existing.id !== item.id);
      pState.deleting = null;
      popClose(pDeleteModal);
      popClose(pViewModal);
      pRenderAll();
    } catch (error) {
      showFormError(pDeleteError, error.message);
      pDeleteConfirm.disabled = pDeletePhrase.value.trim() !== DELETE_PHRASE;
    }
  });

  document.querySelectorAll(".pbtn").forEach((button) => {
    button.addEventListener("click", () => pSetTab(button.dataset.tab));
  });

  document.querySelectorAll("[data-add]").forEach((button) => {
    button.addEventListener("click", () => {
      const kind = button.dataset.add;
      if (kind === "ismco") openIsmcoForm(null);
      else if (kind === "other") openOtherForm(null);
      else openNoteForm(null);
    });
  });

  /* =====================================================================
     Translate (from translate.js)
     ===================================================================== */

  const T_DEFAULT_TITLE = "New translation";
  const CLEAR_PHRASE = "CLEAR";

  const tTabList = $("nav-translate");
  const tModeSelect = $("t-modeSelect");
  const tSettingsButton = $("t-settingsButton");
  const tSettingsMenu = $("t-settingsMenu");
  const tClearButton = $("t-clearButton");
  const tDeleteTabButton = $("t-deleteTabButton");
  const tConvTitle = $("t-convTitle");
  const tTitleInput = $("t-titleInput");
  const tEditTitleButton = $("t-editTitleButton");
  const tSaveTitleButton = $("t-saveTitleButton");
  const tMessagesEl = $("t-messages");
  const tComposer = $("t-composer");
  const tInputText = $("t-inputText");
  const tTranslateButton = $("t-translateButton");
  const tClearModal = $("t-clearModal");
  const tClearForm = $("t-clearForm");
  const tClearPhrase = $("t-clearPhrase");
  const tClearError = $("t-clearError");
  const tClearConfirm = $("t-clearConfirm");
  const tDeleteModal = $("t-deleteModal");
  const tDeleteForm = $("t-deleteForm");
  const tDeletePhrase = $("t-deletePhrase");
  const tDeleteError = $("t-deleteError");
  const tDeleteConfirm = $("t-deleteConfirm");

  const tState = {
    modes: [],
    tabs: [],
    messages: {},
    activeId: null,
    pending: null,
    busy: false,
    editingTitle: false
  };

  function tReset() {
    tState.modes = [];
    tState.tabs = [];
    tState.messages = {};
    tState.activeId = null;
    tState.pending = null;
    tState.busy = false;
    tMessagesEl.replaceChildren();
    tTabList.replaceChildren();
    tModeSelect.replaceChildren();
    tConvTitle.textContent = "";
    tSetTitleEditing(false);
  }

  /* ---------- Rendering ---------- */

  const tActiveTab = () => tState.tabs.find((tab) => tab.id === tState.activeId);

  function modeLabel(id) {
    const mode = tState.modes.find((item) => item.id === id);
    return mode ? mode.label : id || "";
  }

  // The title in the header always shows the same text as the tab in the sidebar.
  function tRenderTitle() {
    const tab = tActiveTab();
    tConvTitle.textContent = tab ? tab.title : "";
    tEditTitleButton.disabled = !tab;
  }

  function tRenderTabs() {
    tRenderTitle();
    tTabList.replaceChildren();
    tState.tabs.forEach((tab) => {
      const button = el("button", "tab-item");
      button.type = "button";
      if (tab.id === tState.activeId) button.setAttribute("aria-current", "true");
      button.append(el("span", "tab-title", tab.title), el("span", "tab-mode", modeLabel(tab.mode_id)));
      button.addEventListener("click", () => {
        tSetActive(tab.id);
        closeSidebarOnNarrow();
      });
      tTabList.appendChild(button);
    });
  }

  function tRenderHeader() {
    const tab = tActiveTab();
    tModeSelect.replaceChildren();
    tState.modes.forEach((mode) => {
      const option = el("option", "", mode.label);
      option.value = mode.id;
      tModeSelect.appendChild(option);
    });
    if (tab) tModeSelect.value = tab.mode_id;
  }

  function tMessageNode(message) {
    const wrap = el("div", `msg msg-${message.role}`);

    if (message.role === "assistant") {
      const head = el("div", "msg-head");
      head.appendChild(el("span", "msg-label", modeLabel(message.mode_id)));
      const copy = el("button", "", "Copy");
      copy.type = "button";
      copy.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(message.content);
          copy.textContent = "Copied";
        } catch {
          copy.textContent = "Copy failed";
        }
        setTimeout(() => { copy.textContent = "Copy"; }, 1500);
      });
      head.appendChild(copy);
      wrap.appendChild(head);
    }

    wrap.appendChild(el("div", "msg-body", message.content));

    if (message.role === "user") {
      const actions = el("div", "msg-actions");
      const remove = el("button", "", "Delete");
      remove.type = "button";
      remove.addEventListener("click", () => tDeleteMessage(message));
      actions.appendChild(remove);
      wrap.appendChild(actions);
    }
    return wrap;
  }

  function tRenderMessages() {
    const list = tState.messages[tState.activeId];
    const pending = tState.pending && tState.pending.tabId === tState.activeId ? tState.pending : null;
    tMessagesEl.replaceChildren();

    if (!list) {
      tMessagesEl.appendChild(el("p", "empty", "Loading conversation..."));
      return;
    }
    if (!list.length && !pending) {
      tMessagesEl.appendChild(el("p", "empty", "Choose a mode, then paste the text you want translated below."));
      return;
    }
    list.forEach((message) => tMessagesEl.appendChild(tMessageNode(message)));
    if (pending) {
      tMessagesEl.appendChild(el("div", "msg msg-user")).appendChild(el("div", "msg-body", pending.text));
      const wait = el("div", "msg msg-assistant msg-pending");
      wait.appendChild(el("div", "msg-body", "Translating..."));
      tMessagesEl.appendChild(wait);
    }
    tMessagesEl.scrollTop = tMessagesEl.scrollHeight;
  }

  /* ---------- Tabs and messages ---------- */

  async function tSetActive(id) {
    tSetTitleEditing(false);
    tState.activeId = id;
    store.set(KEY_T_TAB, String(id));
    showError("");
    tRenderTabs();
    tRenderHeader();
    tRenderMessages();
    if (tState.messages[id]) return;
    try {
      const data = await api(`/api/translate/tabs/${id}/messages`);
      tState.messages[id] = data.messages;
    } catch (error) {
      showError(error.message);
      return;
    }
    if (tState.activeId === id) tRenderMessages();
  }

  async function tCreateTab() {
    showError("");
    try {
      const modeId = (tActiveTab() || {}).mode_id || tState.modes[0].id;
      const data = await api("/api/translate/tabs", { method: "POST", body: { mode_id: modeId } });
      tState.tabs.unshift(data.tab);
      tState.messages[data.tab.id] = [];
      await tSetActive(data.tab.id);
      tInputText.focus();
    } catch (error) {
      showError(error.message);
    }
  }

  async function tLoadAll() {
    try {
      const [modes, tabs] = await Promise.all([api("/api/translate/modes"), api("/api/translate/tabs")]);
      tState.modes = modes.modes;
      tState.tabs = tabs.tabs;
    } catch (error) {
      if (state.token) showError(error.message);
      return;
    }
    if (!tState.modes.length) {
      showError("No translation modes are configured in the Worker.");
      return;
    }
    if (!tState.tabs.length) {
      await tCreateTab();
      return;
    }
    const saved = Number(store.get(KEY_T_TAB));
    await tSetActive(tState.tabs.some((tab) => tab.id === saved) ? saved : tState.tabs[0].id);
  }

  /* ---------- Edit the tab title ---------- */

  function tSetTitleEditing(on) {
    tState.editingTitle = Boolean(on && tActiveTab());
    tConvTitle.hidden = tState.editingTitle;
    tTitleInput.hidden = !tState.editingTitle;
    tEditTitleButton.hidden = tState.editingTitle;
    tSaveTitleButton.hidden = !tState.editingTitle;
    if (tState.editingTitle) {
      tTitleInput.value = tActiveTab().title;
      tTitleInput.focus();
      tTitleInput.select();
    }
  }

  async function tSaveTitle() {
    const tab = tActiveTab();
    if (!tab || !tState.editingTitle) return;
    const title = tTitleInput.value.replace(/\s+/g, " ").trim();
    if (!title) {
      showError("Type a title for this tab.");
      tTitleInput.focus();
      return;
    }
    if (title === tab.title) {
      showError("");
      tSetTitleEditing(false);
      return;
    }
    tSaveTitleButton.disabled = true;
    try {
      const data = await api(`/api/translate/tabs/${tab.id}`, { method: "PUT", body: { title } });
      tab.title = data.tab.title;
      showError("");
      tSetTitleEditing(false);
      tRenderTabs();
    } catch (error) {
      showError(error.message);
    } finally {
      tSaveTitleButton.disabled = false;
    }
  }

  async function tChangeMode() {
    const tab = tActiveTab();
    if (!tab) return;
    const previous = tab.mode_id;
    tab.mode_id = tModeSelect.value;
    tRenderTabs();
    try {
      await api(`/api/translate/tabs/${tab.id}`, { method: "PUT", body: { mode_id: tab.mode_id } });
    } catch (error) {
      tab.mode_id = previous;
      tRenderHeader();
      tRenderTabs();
      showError(error.message);
    }
  }

  async function tDeleteMessage(message) {
    if (!window.confirm("Delete this message and its translation? They will also be removed from the database.")) return;
    const tabId = tState.activeId;
    try {
      const data = await api(`/api/translate/messages/${message.id}`, { method: "DELETE" });
      const gone = Array.isArray(data.deleted_ids) ? data.deleted_ids : [message.id];
      tState.messages[tabId] = tState.messages[tabId].filter((item) => !gone.includes(item.id));
      if (tState.activeId === tabId) tRenderMessages();
    } catch (error) {
      showError(error.message);
    }
  }

  async function tDeleteTab(event) {
    event.preventDefault();
    if (tDeletePhrase.value.trim() !== DELETE_PHRASE) return;
    const tab = tActiveTab();
    if (!tab) return;
    tDeleteConfirm.disabled = true;
    try {
      await api(`/api/translate/tabs/${tab.id}`, { method: "DELETE", body: { confirm: DELETE_PHRASE } });
    } catch (error) {
      tDeleteError.textContent = error.message;
      tDeleteError.hidden = false;
      tDeleteConfirm.disabled = tDeletePhrase.value.trim() !== DELETE_PHRASE;
      return;
    }
    popClose(tDeleteModal);
    tState.tabs = tState.tabs.filter((item) => item.id !== tab.id);
    delete tState.messages[tab.id];
    if (tState.tabs.length) await tSetActive(tState.tabs[0].id);
    else await tCreateTab();
  }

  async function tClearConversation(event) {
    event.preventDefault();
    if (tClearPhrase.value.trim() !== CLEAR_PHRASE) return;
    const tab = tActiveTab();
    if (!tab) return;
    tClearConfirm.disabled = true;
    try {
      await api(`/api/translate/tabs/${tab.id}/messages`, { method: "DELETE", body: { confirm: CLEAR_PHRASE } });
      tState.messages[tab.id] = [];
      tab.title = T_DEFAULT_TITLE;
      popClose(tClearModal);
      tRenderTabs();
      tRenderMessages();
    } catch (error) {
      tClearError.textContent = error.message;
      tClearError.hidden = false;
    } finally {
      tClearConfirm.disabled = tClearPhrase.value.trim() !== CLEAR_PHRASE;
    }
  }

  async function tTranslate(event) {
    event.preventDefault();
    const text = tInputText.value.trim();
    if (!text || tState.busy || !tActiveTab()) return;

    const tabId = tState.activeId;
    tState.busy = true;
    tTranslateButton.disabled = true;
    tState.pending = { tabId, text };
    tInputText.value = "";
    tAutoGrow();
    showError("");
    tRenderMessages();

    try {
      const data = await api(`/api/translate/tabs/${tabId}/translate`, { method: "POST", body: { text } });
      (tState.messages[tabId] ||= []).push(data.user, data.assistant);
      const tab = tState.tabs.find((item) => item.id === tabId);
      if (tab) tab.title = data.title;
    } catch (error) {
      if (tState.activeId === tabId) {
        tInputText.value = text;
        tAutoGrow();
      }
      showError(error.message);
    } finally {
      tState.pending = null;
      tState.busy = false;
      tTranslateButton.disabled = false;
      if (state.token) {
        tRenderTabs();
        tRenderMessages();
        tInputText.focus();
      }
    }
  }

  function tAutoGrow() {
    tInputText.style.height = "auto";
    tInputText.style.height = `${Math.min(tInputText.scrollHeight, 200)}px`;
  }

  function tCloseSettings() {
    tSettingsMenu.hidden = true;
    tSettingsButton.setAttribute("aria-expanded", "false");
  }

  tModeSelect.addEventListener("change", tChangeMode);
  tComposer.addEventListener("submit", tTranslate);
  tInputText.addEventListener("input", tAutoGrow);
  tInputText.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) tComposer.requestSubmit();
  });

  tSettingsButton.addEventListener("click", (event) => {
    event.stopPropagation();
    const open = tSettingsMenu.hidden;
    tSettingsMenu.hidden = !open;
    tSettingsButton.setAttribute("aria-expanded", String(open));
  });
  document.addEventListener("click", (event) => {
    if (!tSettingsMenu.contains(event.target)) tCloseSettings();
  });

  tClearButton.addEventListener("click", () => {
    tCloseSettings();
    tClearPhrase.value = "";
    tClearConfirm.disabled = true;
    tClearError.hidden = true;
    popOpen(tClearModal, tClearPhrase);
  });
  tClearPhrase.addEventListener("input", () => {
    tClearConfirm.disabled = tClearPhrase.value.trim() !== CLEAR_PHRASE;
  });
  tClearForm.addEventListener("submit", tClearConversation);

  tDeleteTabButton.addEventListener("click", () => {
    tCloseSettings();
    tDeletePhrase.value = "";
    tDeleteConfirm.disabled = true;
    tDeleteError.hidden = true;
    popOpen(tDeleteModal, tDeletePhrase);
  });
  tDeletePhrase.addEventListener("input", () => {
    tDeleteConfirm.disabled = tDeletePhrase.value.trim() !== DELETE_PHRASE;
  });
  tDeleteForm.addEventListener("submit", tDeleteTab);

  tEditTitleButton.addEventListener("click", () => tSetTitleEditing(true));
  tSaveTitleButton.addEventListener("click", tSaveTitle);
  tTitleInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      tSaveTitle();
    } else if (event.key === "Escape") {
      event.preventDefault();
      tSetTitleEditing(false);
    }
  });

  /* =====================================================================
     Image to Text (from image2text.js). Photos are stored in Google Drive.
     ===================================================================== */

  const MAX_PHOTOS = 5;
  const MAX_PHOTO_BYTES = 10 * 1024 * 1024;   // must match the Worker
  const RESIZE_ABOVE_BYTES = 2.5 * 1024 * 1024; // bigger photos are shrunk before upload
  const MAX_EDGE = 2560;
  const TEXT_DELETED = "The photos shown here have already been deleted from Google Drive.";
  const TEXT_EXTRACTED = "The text in the photos shown here has already been extracted, and these photos have been deleted from Google Drive.";

  const addTabPopover = $("i-addTab");
  const addTabForm = $("i-addTabForm");
  const addTabTitle = $("i-addTabTitle");
  const addTabError = $("i-addTabError");
  const addTabSubmit = $("i-addTabSubmit");
  const iTabList = $("nav-image2text");
  const iConvTitle = $("i-convTitle");
  const iDeleteTabButton = $("i-deleteTabButton");
  const iTitleInput = $("i-titleInput");
  const iEditTitleButton = $("i-editTitleButton");
  const iSaveTitleButton = $("i-saveTitleButton");
  const iMessagesEl = $("i-messages");
  const iComposer = $("i-composer");
  const slotsEl = $("i-slots");
  const uploadHint = $("i-uploadHint");
  const uploadButton = $("i-uploadButton");
  const fileInput = $("i-fileInput");
  const iDeleteTabModal = $("i-deleteTabModal");
  const iDeleteTabForm = $("i-deleteTabForm");
  const iDeleteTabPhrase = $("i-deleteTabPhrase");
  const iDeleteTabError = $("i-deleteTabError");
  const iDeleteTabConfirm = $("i-deleteTabConfirm");
  const iDeleteMessageModal = $("i-deleteMessageModal");
  const iDeleteMessageForm = $("i-deleteMessageForm");
  const iDeleteMessagePhrase = $("i-deleteMessagePhrase");
  const iDeleteMessageError = $("i-deleteMessageError");
  const iDeleteMessageConfirm = $("i-deleteMessageConfirm");
  const viewerModal = $("i-viewerModal");
  const viewerPhoto = $("i-viewerPhoto");
  const viewerName = $("i-viewerName");

  const iState = {
    editingTitle: false,
    tabs: [],
    messages: {},        // tabId -> messages
    slots: {},           // tabId -> photos waiting in the upload field
    activeId: null,
    pending: null,       // upload in progress
    extracting: null,    // extraction in progress
    busy: false,
    adding: false,
    deleteTarget: null,
    photoUrls: {},       // photoId -> object URL
    photoLoads: {}       // photoId -> loading promise
  };

  function iReset() {
    Object.values(iState.photoUrls).forEach((url) => URL.revokeObjectURL(url));
    Object.values(iState.slots).forEach((list) => list.forEach((slot) => URL.revokeObjectURL(slot.url)));
    iState.tabs = [];
    iState.messages = {};
    iState.slots = {};
    iState.activeId = null;
    iState.pending = null;
    iState.extracting = null;
    iState.busy = false;
    iState.adding = false;
    iState.deleteTarget = null;
    iState.photoUrls = {};
    iState.photoLoads = {};
    iMessagesEl.replaceChildren();
    iTabList.replaceChildren();
    slotsEl.replaceChildren();
    iConvTitle.textContent = "";
    iSetTitleEditing(false);
    closeAddTab();
  }

  /* ---------- API (photos and uploads need the raw response) ---------- */

  function captureToken(refreshed) {
    if (refreshed && state.token) {
      state.token = refreshed;
      store.set(KEY_TOKEN, refreshed);
    }
  }

  async function iRequest(path, headers = {}) {
    const allHeaders = { Accept: "application/json", ...headers };
    if (state.token) allHeaders.Authorization = `Bearer ${state.token}`;
    let response;
    try {
      response = await fetch(`${API_BASE_URL.replace(/\/+$/, "")}${path}`, {
        headers: allHeaders,
        cache: "no-store",
        credentials: "omit"
      });
    } catch {
      throw new Error("Could not reach the server. Check your connection and try again.");
    }
    captureToken(response.headers.get("X-Refreshed-Token"));
    if (response.status === 401) {
      signOut("Your session expired. Log in again.");
      throw new Error("Your session expired. Log in again.");
    }
    return response;
  }

  // Upload with progress events so the estimated time can be shown.
  function uploadWithProgress(path, formData, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `${API_BASE_URL.replace(/\/+$/, "")}${path}`);
      xhr.setRequestHeader("Accept", "application/json");
      if (state.token) xhr.setRequestHeader("Authorization", `Bearer ${state.token}`);
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) onProgress(event.loaded, event.total);
      };
      xhr.onerror = () => reject(new Error("Could not reach the server. Check your connection and try again."));
      xhr.onload = () => {
        captureToken(xhr.getResponseHeader("X-Refreshed-Token"));
        let data = {};
        try { data = JSON.parse(xhr.responseText); } catch { /* keep empty */ }
        if (xhr.status === 401) {
          signOut("Your session expired. Log in again.");
          reject(new Error("Your session expired. Log in again."));
          return;
        }
        if (xhr.status < 200 || xhr.status >= 300) {
          reject(new Error(data.error || `Upload failed (${xhr.status}).`));
          return;
        }
        resolve(data);
      };
      xhr.send(formData);
    });
  }

  /* ---------- Photo URLs (photos need the login token, so they load as blobs) ---------- */

  function loadPhoto(id) {
    if (iState.photoUrls[id]) return Promise.resolve(iState.photoUrls[id]);
    if (!iState.photoLoads[id]) {
      iState.photoLoads[id] = iRequest(`/api/image2text/photos/${id}`, { Accept: "image/jpeg" })
        .then((response) => {
          if (!response.ok) throw new Error("Photo could not be loaded.");
          return response.blob();
        })
        .then((blob) => {
          const url = URL.createObjectURL(blob);
          iState.photoUrls[id] = url;
          return url;
        })
        .finally(() => { delete iState.photoLoads[id]; });
    }
    return iState.photoLoads[id];
  }

  function paintPhoto(node, url) {
    node.style.backgroundImage = `url("${url}")`;
    node.classList.add("has-photo");
  }

  function applyPhoto(node, photoId) {
    if (iState.photoUrls[photoId]) {
      paintPhoto(node, iState.photoUrls[photoId]);
      return;
    }
    loadPhoto(photoId).then((url) => paintPhoto(node, url)).catch(() => {});
  }

  function releasePhotos(message) {
    (message.photos || []).forEach((photo) => {
      const url = iState.photoUrls[photo.id];
      if (url) URL.revokeObjectURL(url);
      delete iState.photoUrls[photo.id];
    });
  }

  /* ---------- Pop-ups ---------- */

  function openAddTab() {
    addTabTitle.value = "";
    showFormError(addTabError, "");
    addTabPopover.hidden = false;
    sideAction.setAttribute("aria-expanded", "true");
    addTabTitle.focus();
  }

  function closeAddTab() {
    addTabPopover.hidden = true;
    if (state.tool === "image2text") sideAction.setAttribute("aria-expanded", "false");
  }

  /* ---------- Rendering ---------- */

  const iActiveTab = () => iState.tabs.find((tab) => tab.id === iState.activeId);
  const slotsFor = (id) => (id == null ? [] : (iState.slots[id] ||= []));

  function iRenderTabs() {
    iTabList.replaceChildren();
    iState.tabs.forEach((tab) => {
      const button = el("button", "tab-item");
      button.type = "button";
      if (tab.id === iState.activeId) button.setAttribute("aria-current", "true");
      button.append(el("span", "tab-title", tab.title));
      button.addEventListener("click", () => {
        iSetActive(tab.id);
        closeSidebarOnNarrow();
      });
      iTabList.appendChild(button);
    });
  }

  function iRenderHeader() {
    const tab = iActiveTab();
    iConvTitle.textContent = tab ? tab.title : "";
    iDeleteTabButton.disabled = !tab;
    iEditTitleButton.disabled = !tab;
  }

  function renderSlots() {
    const tab = iActiveTab();
    const slots = slotsFor(iState.activeId);
    slotsEl.replaceChildren();
    for (let i = 0; i < MAX_PHOTOS; i++) {
      const slot = slots[i];
      if (slot) {
        const box = el("div", "slot slot-filled ph has-photo");
        box.title = slot.name;
        box.style.backgroundImage = `url("${slot.url}")`;
        box.appendChild(el("span", "slot-name", slot.name));
        const remove = el("button", "slot-remove", "\u00d7");
        remove.type = "button";
        remove.setAttribute("aria-label", `Remove photo ${i + 1}`);
        remove.disabled = iState.busy;
        remove.addEventListener("click", () => removeSlot(i));
        box.appendChild(remove);
        slotsEl.appendChild(box);
      } else {
        const button = el("button", "slot slot-empty", "+");
        button.type = "button";
        button.setAttribute("aria-label", `Add photo ${i + 1}`);
        button.disabled = !tab || iState.busy || iState.adding;
        button.addEventListener("click", () => fileInput.click());
        slotsEl.appendChild(button);
      }
    }
    uploadHint.textContent = `${slots.length} of ${MAX_PHOTOS} photos added`;
    uploadButton.disabled = !tab || !slots.length || iState.busy || iState.adding;
  }

  function removedNode(text) {
    const wrap = el("div", "msg msg-user msg-removed");
    wrap.appendChild(el("p", "", text));
    return wrap;
  }

  function assistantNode(message) {
    const wrap = el("article", "msg msg-assistant");
    const head = el("div", "msg-head");
    head.appendChild(el("span", "msg-label", "Extracted text"));
    const copy = el("button", "text-btn", "Copy");
    copy.type = "button";
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(message.content);
        copy.textContent = "Copied";
      } catch {
        copy.textContent = "Copy failed";
      }
      setTimeout(() => { copy.textContent = "Copy"; }, 1500);
    });
    head.appendChild(copy);
    wrap.appendChild(head);
    wrap.appendChild(el("div", "msg-body", message.content));
    return wrap;
  }

  function userNode(message) {
    if (message.status === "deleted") return removedNode(TEXT_DELETED);
    if (message.status === "extracted") return removedNode(TEXT_EXTRACTED);

    const wrap = el("article", "msg msg-user");
    const extractingThis = iState.extracting && iState.extracting.id === message.id;

    const head = el("div", "msg-head msg-head-end");
    const extract = el("button", "text-btn", extractingThis
      ? `Extracting ${Math.min(iState.extracting.done + 1, iState.extracting.total)} of ${iState.extracting.total}...`
      : "Extract");
    extract.type = "button";
    extract.disabled = iState.busy;
    extract.addEventListener("click", () => extractMessage(message));
    head.appendChild(extract);
    wrap.appendChild(head);

    const photos = el("div", "msg-photos");
    message.photos.forEach((photo, index) => {
      const thumb = el("button", "thumb ph");
      thumb.type = "button";
      thumb.setAttribute("aria-label", `View photo ${index + 1}`);
      applyPhoto(thumb, photo.id);
      thumb.addEventListener("click", () => openViewer(photo));
      photos.appendChild(thumb);
    });
    wrap.appendChild(photos);

    const foot = el("div", "msg-foot");
    const remove = el("button", "text-btn", "Delete");
    remove.type = "button";
    remove.disabled = iState.busy;
    remove.addEventListener("click", () => openDeleteMessage(message));
    foot.append(remove, el("span", "msg-status", "Uploaded"));
    wrap.appendChild(foot);
    return wrap;
  }

  function pendingNode(pending) {
    const wrap = el("article", "msg msg-user msg-pending");
    const photos = el("div", "msg-photos");
    pending.items.forEach((item) => {
      const thumb = el("span", "thumb ph has-photo");
      thumb.style.backgroundImage = `url("${item.url}")`;
      photos.appendChild(thumb);
    });
    wrap.appendChild(photos);
    const foot = el("div", "msg-foot msg-foot-end");
    pending.statusEl = el("span", "msg-status", pending.text);
    foot.appendChild(pending.statusEl);
    wrap.appendChild(foot);
    return wrap;
  }

  function iRenderMessages() {
    iMessagesEl.replaceChildren();
    if (!iActiveTab()) {
      iMessagesEl.appendChild(el("p", "empty", "Click the + button at the top right of the sidebar to add a tab and get started."));
      return;
    }
    const list = iState.messages[iState.activeId];
    const pending = iState.pending && iState.pending.tabId === iState.activeId ? iState.pending : null;
    if (!list) {
      iMessagesEl.appendChild(el("p", "empty", "Loading conversation..."));
      return;
    }
    if (!list.length && !pending) {
      iMessagesEl.appendChild(el("p", "empty", "Add up to 5 JPG photos below, then click Upload."));
      return;
    }
    list.forEach((message) => {
      iMessagesEl.appendChild(message.role === "assistant" ? assistantNode(message) : userNode(message));
    });
    if (pending) iMessagesEl.appendChild(pendingNode(pending));
    iMessagesEl.scrollTop = iMessagesEl.scrollHeight;
  }

  function iRenderAll() {
    iRenderTabs();
    iRenderHeader();
    renderSlots();
    iRenderMessages();
  }

  /* ---------- Tabs ---------- */

  async function iSetActive(id) {
    iSetTitleEditing(false);
    iState.activeId = id;
    if (id != null) store.set(KEY_I_TAB, String(id));
    showError("");
    iRenderAll();
    if (id == null || iState.messages[id]) return;
    try {
      const data = await api(`/api/image2text/tabs/${id}/messages`);
      iState.messages[id] = data.messages;
    } catch (error) {
      showError(error.message);
      return;
    }
    if (iState.activeId === id) iRenderMessages();
  }

  async function iLoadAll() {
    try {
      const data = await api("/api/image2text/tabs");
      iState.tabs = data.tabs;
    } catch (error) {
      if (state.token) showError(error.message);
      return;
    }
    if (!iState.tabs.length) {
      await iSetActive(null);
      return;
    }
    const saved = Number(store.get(KEY_I_TAB));
    await iSetActive(iState.tabs.some((tab) => tab.id === saved) ? saved : iState.tabs[0].id);
  }

  async function iAddTab(event) {
    event.preventDefault();
    const title = addTabTitle.value.trim();
    if (!title) {
      showFormError(addTabError, "Type what this tab is for.");
      return;
    }
    addTabSubmit.disabled = true;
    try {
      const data = await api("/api/image2text/tabs", { method: "POST", body: { title } });
      iState.tabs.unshift(data.tab);
      iState.messages[data.tab.id] = [];
      closeAddTab();
      await iSetActive(data.tab.id);
      closeSidebarOnNarrow();
    } catch (error) {
      showFormError(addTabError, error.message);
    } finally {
      addTabSubmit.disabled = false;
    }
  }

  /* ---------- Edit the tab title ---------- */

  function iSetTitleEditing(on) {
    iState.editingTitle = Boolean(on && iActiveTab());
    iConvTitle.hidden = iState.editingTitle;
    iTitleInput.hidden = !iState.editingTitle;
    iEditTitleButton.hidden = iState.editingTitle;
    iSaveTitleButton.hidden = !iState.editingTitle;
    if (iState.editingTitle) {
      iTitleInput.value = iActiveTab().title;
      iTitleInput.focus();
      iTitleInput.select();
    }
  }

  async function iSaveTitle() {
    const tab = iActiveTab();
    if (!tab || !iState.editingTitle) return;
    const title = iTitleInput.value.replace(/\s+/g, " ").trim();
    if (!title) {
      showError("Type what this tab is for.");
      iTitleInput.focus();
      return;
    }
    if (title === tab.title) {
      showError("");
      iSetTitleEditing(false);
      return;
    }
    iSaveTitleButton.disabled = true;
    try {
      const data = await api(`/api/image2text/tabs/${tab.id}`, { method: "PUT", body: { title } });
      tab.title = data.tab.title;
      showError("");
      iSetTitleEditing(false);
      iRenderTabs();
      iRenderHeader();
    } catch (error) {
      showError(error.message);
    } finally {
      iSaveTitleButton.disabled = false;
    }
  }

  function openDeleteTab() {
    if (!iActiveTab()) return;
    if (iState.busy) {
      showError("Wait for the current upload or extraction to finish first.");
      return;
    }
    iDeleteTabPhrase.value = "";
    iDeleteTabConfirm.disabled = true;
    showFormError(iDeleteTabError, "");
    popOpen(iDeleteTabModal, iDeleteTabPhrase);
  }

  async function iDeleteTab(event) {
    event.preventDefault();
    if (iDeleteTabPhrase.value.trim() !== DELETE_PHRASE) return;
    const tab = iActiveTab();
    if (!tab) return;
    iDeleteTabConfirm.disabled = true;
    try {
      await api(`/api/image2text/tabs/${tab.id}`, { method: "DELETE", body: { confirm: DELETE_PHRASE } });
    } catch (error) {
      showFormError(iDeleteTabError, error.message);
      iDeleteTabConfirm.disabled = iDeleteTabPhrase.value.trim() !== DELETE_PHRASE;
      return;
    }
    (iState.messages[tab.id] || []).forEach(releasePhotos);
    slotsFor(tab.id).forEach((slot) => URL.revokeObjectURL(slot.url));
    delete iState.slots[tab.id];
    delete iState.messages[tab.id];
    iState.tabs = iState.tabs.filter((item) => item.id !== tab.id);
    popClose(iDeleteTabModal);
    await iSetActive(iState.tabs.length ? iState.tabs[0].id : null);
  }

  /* ---------- Photo upload field ---------- */

  async function isJpeg(file) {
    if (!/\.jpe?g$/i.test(file.name)) return false;
    if (file.type && file.type !== "image/jpeg") return false;
    try {
      const head = new Uint8Array(await file.slice(0, 3).arrayBuffer());
      return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    } catch {
      return false;
    }
  }

  // Large phone photos are shrunk to keep uploads fast. The result is still a JPEG.
  async function prepareJpeg(file) {
    if (file.size <= RESIZE_ABOVE_BYTES) return file;
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
      return blob && blob.size < file.size ? blob : file;
    } catch {
      return file;
    }
  }

  async function addFiles(fileList) {
    const tab = iActiveTab();
    if (!tab || iState.adding || iState.busy) return;
    const slots = slotsFor(tab.id);
    const room = MAX_PHOTOS - slots.length;
    const files = Array.from(fileList);
    if (!files.length) return;
    if (!room) {
      showError(`You can only add ${MAX_PHOTOS} photos at a time.`);
      return;
    }

    iState.adding = true;
    renderSlots();
    showError("");
    const problems = [];
    try {
      const accepted = [];
      for (const file of files) {
        if (accepted.length >= room) {
          problems.push(`Only ${MAX_PHOTOS} photos are allowed, so the extra photos were skipped.`);
          break;
        }
        if (!(await isJpeg(file))) {
          problems.push(`"${file.name}" was skipped because only JPG or JPEG photos are accepted.`);
          continue;
        }
        const prepared = await prepareJpeg(file);
        if (prepared.size > MAX_PHOTO_BYTES) {
          problems.push(`"${file.name}" was skipped because it is larger than 10 MB.`);
          continue;
        }
        accepted.push(prepared);
      }
      if (accepted.length) {
        const data = await api("/api/image2text/filenames", {
          method: "POST",
          body: { count: accepted.length, used: slots.map((slot) => slot.name) }
        });
        accepted.forEach((blob, index) => {
          slots.push({ name: data.names[index], blob, url: URL.createObjectURL(blob), size: blob.size });
        });
      }
    } catch (error) {
      problems.push(error.message);
    } finally {
      iState.adding = false;
      renderSlots();
      if (problems.length) showError(problems.join(" "));
    }
  }

  function removeSlot(index) {
    const slots = slotsFor(iState.activeId);
    const [removed] = slots.splice(index, 1);
    if (removed) URL.revokeObjectURL(removed.url);
    renderSlots();
  }

  function estimateText(seconds) {
    const s = Math.max(1, Math.ceil(seconds));
    if (s < 60) return `Estimated upload time: about ${s} second${s === 1 ? "" : "s"}`;
    const m = Math.ceil(s / 60);
    return `Estimated upload time: about ${m} minute${m === 1 ? "" : "s"}`;
  }

  async function iUpload(event) {
    event.preventDefault();
    const tab = iActiveTab();
    if (!tab || iState.busy || iState.adding) return;
    const items = slotsFor(tab.id).slice();
    if (!items.length) return;

    const tabId = tab.id;
    const totalBytes = items.reduce((sum, item) => sum + item.size, 0);
    const startedAt = performance.now();
    iState.busy = true;
    iState.pending = { tabId, items, text: estimateText(totalBytes / (1024 * 1024)), statusEl: null };
    iState.slots[tabId] = [];
    showError("");
    iRenderAll();

    const formData = new FormData();
    items.forEach((item) => formData.append("photos", new File([item.blob], `${item.name}.jpg`, { type: "image/jpeg" })));

    try {
      const data = await uploadWithProgress(`/api/image2text/tabs/${tabId}/upload`, formData, (loaded, total) => {
        const elapsed = (performance.now() - startedAt) / 1000;
        if (!iState.pending || loaded <= 0 || elapsed < 0.3) return;
        const remaining = (total - loaded) / (loaded / elapsed);
        iState.pending.text = estimateText(remaining);
        if (iState.pending.statusEl) iState.pending.statusEl.textContent = iState.pending.text;
      });
      data.message.photos.forEach((photo) => {
        const item = items.find((entry) => entry.name === photo.name);
        if (item) iState.photoUrls[photo.id] = item.url;
      });
      (iState.messages[tabId] ||= []).push(data.message);
    } catch (error) {
      if (state.token) {
        iState.slots[tabId] = items;
        showError(error.message);
      }
    } finally {
      iState.pending = null;
      iState.busy = false;
      if (state.token) iRenderAll();
    }
  }

  /* ---------- Photo viewer ---------- */

  function openViewer(photo) {
    viewerPhoto.style.backgroundImage = "";
    viewerPhoto.classList.remove("has-photo");
    viewerName.textContent = photo.name;
    applyPhoto(viewerPhoto, photo.id);
    popOpen(viewerModal);
  }

  /* ---------- Extract ---------- */

  async function extractMessage(message) {
    if (iState.busy) return;
    const tabId = iState.activeId;
    iState.busy = true;
    iState.extracting = { id: message.id, done: 0, total: message.photos.length };
    showError("");
    iRenderAll();
    try {
      for (;;) {
        const data = await api(`/api/image2text/messages/${message.id}/extract-next`, { method: "POST" });
        if (data.assistant) {
          (iState.messages[tabId] ||= []).push(data.assistant);
          iState.extracting.done += 1;
        }
        if (data.done) {
          releasePhotos(message);
          message.status = "extracted";
          message.photos = [];
          break;
        }
        iRenderMessages();
      }
    } catch (error) {
      if (state.token) showError(`${error.message} Click Extract to continue with the remaining photos.`);
    } finally {
      iState.extracting = null;
      iState.busy = false;
      if (state.token) iRenderAll();
    }
  }

  /* ---------- Delete photos in a message ---------- */

  function openDeleteMessage(message) {
    if (iState.busy) return;
    iState.deleteTarget = message;
    iDeleteMessagePhrase.value = "";
    iDeleteMessageConfirm.disabled = true;
    showFormError(iDeleteMessageError, "");
    popOpen(iDeleteMessageModal, iDeleteMessagePhrase);
  }

  async function iDeleteMessage(event) {
    event.preventDefault();
    const message = iState.deleteTarget;
    if (!message || iDeleteMessagePhrase.value.trim() !== DELETE_PHRASE) return;
    iDeleteMessageConfirm.disabled = true;
    try {
      await api(`/api/image2text/messages/${message.id}`, { method: "DELETE", body: { confirm: DELETE_PHRASE } });
    } catch (error) {
      showFormError(iDeleteMessageError, error.message);
      iDeleteMessageConfirm.disabled = iDeleteMessagePhrase.value.trim() !== DELETE_PHRASE;
      return;
    }
    releasePhotos(message);
    message.status = "deleted";
    message.photos = [];
    iState.deleteTarget = null;
    popClose(iDeleteMessageModal);
    iRenderMessages();
  }

  addTabForm.addEventListener("submit", iAddTab);

  iDeleteTabButton.addEventListener("click", openDeleteTab);
  iEditTitleButton.addEventListener("click", () => iSetTitleEditing(true));
  iSaveTitleButton.addEventListener("click", iSaveTitle);
  iTitleInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      iSaveTitle();
    } else if (event.key === "Escape") {
      event.preventDefault();
      iSetTitleEditing(false);
    }
  });
  iDeleteTabPhrase.addEventListener("input", () => {
    iDeleteTabConfirm.disabled = iDeleteTabPhrase.value.trim() !== DELETE_PHRASE;
  });
  iDeleteTabForm.addEventListener("submit", iDeleteTab);

  iDeleteMessagePhrase.addEventListener("input", () => {
    iDeleteMessageConfirm.disabled = iDeleteMessagePhrase.value.trim() !== DELETE_PHRASE;
  });
  iDeleteMessageForm.addEventListener("submit", iDeleteMessage);

  fileInput.addEventListener("change", () => {
    const files = Array.from(fileInput.files || []);
    fileInput.value = "";
    addFiles(files);
  });
  iComposer.addEventListener("submit", iUpload);

  document.addEventListener("click", (event) => {
    if (!addTabPopover.hidden && !addTabPopover.contains(event.target) && !sideAction.contains(event.target)) closeAddTab();
  });

  /* ---------- Login ---------- */

  async function handleLogin(event) {
    event.preventDefault();
    loginSubmit.disabled = true;
    loginError.hidden = true;
    try {
      const result = await api("/api/auth/login", {
        method: "POST",
        body: { username: loginUsername.value.trim(), password: loginPassword.value }
      });
      state.token = result.token;
      state.user = result.user.username;
      store.set(KEY_TOKEN, state.token);
      store.set(KEY_USER, state.user);
      loginPassword.value = "";
      showApp();   // also loads the data of the tool on screen
    } catch (error) {
      loginError.textContent = error.message;
      loginError.hidden = false;
    } finally {
      loginSubmit.disabled = false;
    }
  }

  /* ---------- Events ---------- */

  loginForm.addEventListener("submit", handleLogin);
  logoutButton.addEventListener("click", () => signOut(""));

  document.querySelectorAll(".sbtn").forEach((button) => {
    button.addEventListener("click", () => setSection(button.dataset.section));
  });

  document.querySelectorAll(".js-sidebar-toggle").forEach((button) => {
    button.addEventListener("click", () => setSidebar(appView.classList.contains("sidebar-collapsed")));
  });

  MODALS.forEach((modal) => {
    modal.addEventListener("click", (event) => {
      if (event.target.classList.contains("backdrop") || event.target.closest("[data-close]")) {
        if (modal === deleteModal) state.deleting = null;
        else state.editing = null;
        closeModal(modal);
      }
    });
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeTop();
  });

  /* Tool picker */
  toolButton.addEventListener("click", (event) => {
    event.stopPropagation();
    if (toolMenu.hidden) openToolMenu();
    else closeToolMenu();
  });
  toolMenu.addEventListener("click", (event) => {
    const item = event.target.closest("[data-tool]");
    if (!item) return;
    setTool(item.dataset.tool, true);
    toolButton.focus();
  });
  toolMenu.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const items = [...toolMenu.querySelectorAll("[data-tool]")];
    const index = items.indexOf(document.activeElement);
    const next = event.key === "ArrowDown" ? (index + 1) % items.length : (index - 1 + items.length) % items.length;
    items[next].focus();
  });
  document.addEventListener("click", (event) => {
    if (!toolMenu.hidden && !toolMenu.contains(event.target) && !toolButton.contains(event.target)) closeToolMenu();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (!toolMenu.hidden) {
      closeToolMenu();
      toolButton.focus();
    }
    tCloseSettings();
    closeAddTab();
  });

  // The back and forward buttons, or a hash typed in the address bar, switch tools too.
  window.addEventListener("popstate", () => { if (state.token) setTool(currentHashTool(), false); });
  window.addEventListener("hashchange", () => { if (state.token && currentHashTool() !== state.tool) setTool(currentHashTool(), false); });

  /* New translation (Translate) or Add tab (Image to Text) at the top right of the sidebar */
  sideAction.addEventListener("click", (event) => {
    event.stopPropagation();
    if (state.tool === "translate") {
      tCreateTab();
      closeSidebarOnNarrow();
    } else if (state.tool === "image2text") {
      if (addTabPopover.hidden) openAddTab();
      else closeAddTab();
    }
  });

  /* ---------- Start ---------- */

  if (state.token) {
    showApp();
  } else {
    showLogin("");
  }
})();
