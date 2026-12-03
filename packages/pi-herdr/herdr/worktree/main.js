// Worktree dialog: { space, action: "new" | "open" | "remove" } or
// { folder, machine } for a repo without a space; optional { branch, tab, argv }.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar, Button } from "gpui-base";
import { run, props, closeOverlay, theme, spaces, panes, terminals, exec, home, appHome, readTextFile, focused, layout, checking, window as appWindow } from "herdr";

// Where a space is now: its first terminal's live folder, else where it was made.
function place(s, all = panes()) {
  if (!s) return null;
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return all.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder || null;
}

// The mod owns this preference; paths belong to the space's machine, not the app.
async function root(userHome) {
  const raw = await readTextFile(`${appHome()}/settings.json`);
  const directory = (raw === null ? {} : JSON.parse(raw))?.worktrees?.directory ?? "~/.herdr/worktrees";
  if (typeof directory !== "string" || !directory.trim()) throw new Error("worktrees.directory must be a non-empty path.");
  let path = directory.replace(/\\/g, "/");
  if (path === "~" || path.startsWith("~/")) path = userHome.replace(/\\/g, "/").replace(/\/$/, "") + path.slice(1);
  if (!path.startsWith("/") && !/^[A-Za-z]:\//.test(path)) throw new Error("worktrees.directory must be an absolute path or start with ~/.");
  return path.replace(/\/+$/, "");
}
// Home as ~ (git says C:/Users/x where Windows says C:\Users\x).
const tilde = (path, userHome) => {
  const [p, h] = [path, userHome].map((s) => s.replace(/\\/g, "/"));
  return h && (p === h || p.startsWith(`${h}/`)) ? `~${p.slice(h.length)}` : path;
};
const slug = (branch) => {
  const normalized = branch.normalize("NFC");
  const name = normalized.replace(/[^\p{L}\p{M}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, "");
  if (name) return name;
  // Hash the original name so symbol-only branches do not share a folder.
  let hash = 2166136261;
  for (const char of normalized) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
  return `branch-${(hash >>> 0).toString(16).padStart(8, "0")}`;
};
const ago = (s) => {
  const d = Date.now() / 1000 - s;
  return d < 3600 ? `${Math.max(1, Math.round(d / 60))}m` : d < 86400 ? `${Math.round(d / 3600)}h` : d < 86400 * 60 ? `${Math.round(d / 86400)}d` : `${Math.round(d / 86400 / 30)}mo`;
};

// Every checkout of a repo (`git worktree list`), the main one first, then
// the most recently committed: { path, branch, main, at }.
async function checkouts(repo, on) {
  const list = await git(repo.main, ["worktree", "list", "--porcelain"], on);
  if (!list.ok) return [];
  const refs = await git(repo.main, ["for-each-ref", "--format=%(refname:short)%09%(committerdate:unix)", "refs/heads"], on);
  const when = new Map(refs.out.split("\n").map((l) => l.split("\t")).map(([b, at]) => [b, Number(at) || 0]));
  const out = [];
  for (const block of list.out.split(/\n\n+/)) {
    const lines = block.split("\n");
    const path = lines.find((l) => l.startsWith("worktree "))?.slice(9);
    if (!path || lines.some((l) => l === "bare" || l.startsWith("prunable"))) continue;
    const branch = lines.find((l) => l.startsWith("branch "))?.slice(7).replace(/^refs\/heads\//, "") ?? null;
    out.push({ path, branch, main: out.length === 0, at: branch ? (when.get(branch) ?? 0) : 0 });
  }
  return out.sort((a, b) => b.main - a.main || b.at - a.at);
}

// Registry entries supplement Git's list; unregistered checkouts remain visible.
async function registry() {
  const result = new Map();
  try {
    const host = JSON.parse(await readTextFile(`${appHome()}/mods/pi-worktrees/host.json`));
    if (typeof host.command !== "string" || !Array.isArray(host.args)) return result;
    const response = await exec(host.command, host.args);
    if (response.code !== 0) throw new Error("Could not load worktree registry.");
    const entries = JSON.parse(response.stdout);
    if (!Array.isArray(entries)) throw new Error("Invalid worktree registry response.");
    for (const entry of entries) {
      if (typeof entry?.path !== "string") continue;
      const rows = result.get(entry.path) ?? [];
      rows.push(entry);
      result.set(entry.path, rows);
    }
  } catch { /* Registry failures do not hide Git checkouts. */ }
  return result;
}

// The space showing a checkout: its first terminal is in it (the deepest checkout wins).
function spaceOf(path, all, on, spaceList, paneList) {
  const inside = (p, dir) => p === dir || p.startsWith(dir + "/");
  return spaceList.find((s) => (s.machine ?? null) === (on ?? null) && (() => {
    const at = place(s, paneList)?.replace(/\\/g, "/");
    if (!at || !inside(at, path)) return false;
    return !all.some((c) => c.path !== path && c.path.length > path.length && inside(at, c.path));
  })());
}

async function git(cwd, args, on, timeout) {
  const r = await exec("git", args, { cwd, on, ...(timeout === undefined ? {} : { timeout }) });
  return { ok: r.code === 0, out: (r.stdout ?? "").trim(), err: (r.stderr ?? r.stdout ?? "").trim() };
}

// The submodule repos git keeps for a checkout (nested ones too, checked out
// or not): { name, dir, pinned }. `config` is the args that read its
// .gitmodules; `pinned` is the commit its parent records ("" if none).
async function modules(gitDir, config, on, out = [], parent = "") {
  const keys = await git(gitDir, ["--git-dir", gitDir, "config", ...config, "-z", "--get-regexp", "^submodule\\..*\\.path$"], on);
  if (!keys.ok) return out; // no .gitmodules, or no submodules in it
  // -z: "key\nvalue" records ended by NUL, so names and paths may hold spaces.
  for (const record of keys.out.split("\0").filter(Boolean)) {
    const at = record.indexOf("\n");
    const name = record.slice("submodule.".length, at - ".path".length);
    const dir = `${gitDir}/modules/${name}`;
    if (!(await git(gitDir, ["--git-dir", dir, "rev-parse", "--git-dir"], on)).ok) continue; // never checked out
    const pinned = await git(gitDir, ["--git-dir", gitDir, "rev-parse", `HEAD:${record.slice(at + 1)}`], on);
    // Names are only unique within their parent: nested ones carry its name.
    out.push({ name: parent + name, dir, pinned: pinned.ok ? pinned.out : "" });
    if ((await git(gitDir, ["--git-dir", dir, "cat-file", "-e", "HEAD:.gitmodules"], on)).ok) await modules(dir, ["--blob", "HEAD:.gitmodules"], on, out, `${parent + name}/`);
  }
  return out;
}

// The worktree's submodules, and the names of those with commits that exist
// nowhere else: not on a remote, and not the commit the parent pins (git
// fetches that by hash, so it is often on no remote branch here).
async function submodules(top, on) {
  const gitDir = await git(top, ["rev-parse", "--absolute-git-dir"], on);
  if (!gitDir.ok) throw new Error(gitDir.err || "git rev-parse failed.");
  const mods = await modules(gitDir.out, ["--file", `${top}/.gitmodules`], on);
  const unpushed = [];
  for (const m of mods) {
    const local = await git(gitDir.out, ["--git-dir", m.dir, "rev-list", "-n1", "--all", "--not", "--remotes", ...(m.pinned ? [m.pinned] : [])], on);
    if (!local.ok) throw new Error(local.err || `Couldn't check submodule ${m.name}.`);
    if (local.out) unpushed.push(m.name);
  }
  return { mods, unpushed };
}

// The repo a folder belongs to: its main checkout and name, and whether
// the folder is itself a linked worktree. null outside git.
async function repoOf(folder, on) {
  const top = await git(folder, ["rev-parse", "--show-toplevel"], on);
  const common = await git(folder, ["rev-parse", "--path-format=absolute", "--git-common-dir"], on);
  if (!top.ok || !common.ok) return null;
  const main = common.out.endsWith("/.git") ? common.out.slice(0, -5) : common.out;
  // A bare repo hidden beside its worktrees (<project>/.bare) is named after its project.
  const parts = main.split("/"), name = parts.at(-1) === ".bare" ? parts.at(-2) : parts.at(-1);
  return { top: top.out, main, name, linked: main !== top.out };
}

function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

export default class Worktree extends View {
  init(_props, cx) {
    this.bar = props()?.slot === "bar";
    if (this.bar) return;
    this.panel = props()?.slot === "panel";
    this.on = this.panel ? spaces().find((space) => space.id === focused()?.space)?.machine : this.space()?.machine;
    this.userHome = this.on ? null : home();
    this.opening = this.panel || props()?.action === "open";
    this.text = props()?.branch ?? "";
    this.list = undefined; // open: the checkouts, once read
    this.metadata = new Map();
    this.refreshing = false;
    this.at = 0;
    this.input = InputState.new({ value: this.text, placeholder: this.opening ? "filter worktrees" : "branch name" });
    this.input.on("change", (_e, cx) => { this.text = this.input.value(); this.error = ""; this.at = 0; cx.notify(); });
    this.input.on("submit", (_e, cx) => { if (!this.panel) this.go(cx); });
    this.inputFocused = !this.panel;
    this.input.on("focus", (_e, cx) => { this.inputFocused = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.inputFocused = false; cx.notify(); });
    this.handle = cx.focus_handle();
    if (!this.panel) this.handle.focus(); // Keep dialog keyboard input while loading.
    if (!this.panel && props()?.action !== "remove") this.input.focus();
    this.busy = false;
    this.error = "";
    this.repo = undefined; // undefined: looking, null: not in git
    this.dirty = false;
    this.unpushed = [];
    if (checking()) return;
    cx.spawn(async (cx) => {
      try {
        if (this.on) {
          let result;
          try { result = await exec("sh", ["-c", 'printf %s "$HOME"'], { on: this.on }); } catch {}
          if (!result || result.code !== 0 || !result.stdout.trim()) result = await exec("powershell.exe", ["-NoProfile", "-Command", "[Console]::Write($HOME)"], { on: this.on });
          if (result.code !== 0 || !result.stdout.trim()) throw new Error("Could not find the remote home folder.");
          this.userHome = result.stdout.trim().replace(/\\/g, "/");
        }
        if (!this.opening && props()?.action !== "remove") this.root = await root(this.userHome);
        this.folder = props()?.folder || (this.panel ? focused()?.cwd : null) || place(this.space()) || this.userHome;
        // The repo is set last: Enter does nothing until the warnings it consents to are known.
        const repo = await repoOf(this.folder, this.on);
        if (repo && props().action === "remove") {
          this.dirty = (await git(repo.top, ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain"], this.on)).out !== "";
          this.unpushed = (await submodules(repo.top, this.on)).unpushed;
        }
        if (repo && this.opening) {
          this.list = await checkouts(repo, this.on);
          if (this.panel && !this.on) this.metadata = await registry();
        }
        this.repo = repo;
        cx.notify();
        // The list (and with it the filter input) only mounts once loading is
        // done, so the keyboard must move there now — a focus call made while
        // loading lands on nothing and the dialog stays keyboard-dead.
        if (!this.panel) {
          this.handle.focus();
          if (props().action !== "remove") cx.timer.after(100, () => this.input.focus());
        }
        if (props().branch) await this.work(cx);
      } catch (error) { this.repo = null; this.error = String(error); cx.notify(); }
    });
    if (this.panel) cx.timer.every(10000, (inner) => {
      if (appWindow()?.visible && !findNode(layout(), "panel")?.hidden && findNode(layout(), "panel-body")?.active === "worktrees") void this.refresh(inner);
    });
  }

  async refresh(cx) {
    if (this.refreshing) return;
    this.refreshing = true;
    try {
      const focus = focused();
      const folder = focus?.cwd || this.folder;
      if (!folder) return;
      const machine = spaces().find((space) => space.id === focus?.space)?.machine ?? null;
      if (machine !== (this.on ?? null)) {
        this.on = machine;
        this.userHome = machine ? null : home();
      }
      const repo = await repoOf(folder, this.on);
      const list = repo ? await checkouts(repo, this.on) : undefined;
      const metadata = repo && !this.on ? await registry() : new Map();
      this.folder = folder;
      this.repo = repo;
      this.list = list;
      this.metadata = metadata;
      this.error = "";
    } catch (error) { this.error = String(error); }
    finally { this.refreshing = false; cx.notify(); }
  }

  space() {
    const p = props() ?? {};
    return spaces().find((s) => s.id === p.space) ?? (p.folder ? { folder: p.folder, machine: p.machine ?? null, name: "" } : undefined);
  }

  close() {
    closeOverlay(props().overlay);
  }

  go(cx) {
    if (this.busy || !this.repo) return;
    cx.spawn(async (cx) => this.work(cx));
  }

  async work(cx) {
    const remove = props()?.action === "remove";
    if (this.busy || !this.repo || (remove && !this.repo.linked)) return;
    this.busy = true;
    this.error = "";
    cx.notify();
    try { this.error = remove ? await this.remove(cx) : await this.create(); }
    catch (error) { this.error = String(error); }
    this.busy = false;
    if (!this.error) this.close();
    cx.notify();
  }

  async create() {
    const branch = this.text.trim();
    if (!branch) return "Type a branch name.";
    const path = `${this.root}/${this.repo.name}/${slug(branch)}`;
    const exists = (await git(this.repo.main, ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`], this.on)).ok;
    const add = exists ? ["worktree", "add", path, branch] : ["worktree", "add", "-b", branch, path, "HEAD"];
    const r = await git(this.repo.top, add, this.on, 600_000);
    if (!r.ok) return r.err || "git worktree add failed.";
    const p = props();
    // Leave spaces unnamed so they follow the checkout folder and nest under the repo.
    run("space.new", { folder: path, machine: this.on ?? "", tab: p.tab, argv: p.argv });
    return "";
  }

  shown() {
    const f = this.text.trim().toLowerCase();
    return (this.list ?? []).filter((c) => !f || `${c.branch ?? ""} ${c.path}`.toLowerCase().includes(f));
  }

  open(c) {
    if (!c) return;
    if (!this.panel) this.close();
    const s = spaceOf(c.path, this.list, this.on, spaces(), panes());
    if (s) run("space.select", { id: s.id });
    else run("space.new", { folder: c.path, machine: this.on ?? "" });
  }

  async remove(cx) {
    const s = this.space();
    const status = await git(this.repo.top, ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain"], this.on);
    if (!status.ok) return status.err || "git status failed.";
    // git refuses a worktree with submodules unless forced, because their
    // history goes with it. The popup already showed what's at risk; only
    // risk that appeared since it opened gets one more warning.
    const { mods, unpushed } = await submodules(this.repo.top, this.on);
    const changed = (status.out && !this.dirty) || unpushed.some((name) => !this.unpushed.includes(name));
    this.dirty ||= status.out !== "";
    this.unpushed = [...new Set([...this.unpushed, ...unpushed])];
    if (changed) return "It changed since this opened. Enter again removes it anyway.";
    const list = await git(this.repo.main, ["-c", "core.quotePath=false", "worktree", "list", "--porcelain"], this.on);
    if (!list.ok) return list.err || "git worktree list failed.";
    const checkout = list.out.split(/\n\n+/).map((record) => record.split("\n"))
      .find(([path]) => path === `worktree ${this.repo.top}`);
    const lock = checkout?.find((field) => field === "locked" || field.startsWith("locked "));
    if (lock) return lock === "locked" ? "This worktree is locked." : `This worktree is locked: ${lock.slice(7)}`;

    if (s?.id) {
      const tabs = new Set(s.tabs.map((tab) => tab.id));
      this.closingTerminals = new Set(panes().filter((p) => p.terminal && tabs.has(p.tab)).map((p) => p.terminal));
      run("space.close", { id: s.id, confirmed: true });
    }
    // Closing the space queues the kills. Wait for its programs to stop writing.
    const deadline = Date.now() + 10_000;
    while (this.closingTerminals?.size && terminals().some((t) => t.state === "live" && this.closingTerminals.has(t.address))) {
      if (Date.now() >= deadline) return "The space's terminals haven't stopped yet. Press Enter to check again.";
      await cx.sleep(50);
    }
    const force = this.dirty || mods.length > 0;
    const r = await git(this.repo.main, ["worktree", "remove", ...(force ? ["--force"] : []), this.repo.top], this.on, 600_000);
    if (!r.ok) return r.err || "git worktree remove failed.";
    return "";
  }

  key(e, cx) {
    if (this.panel) return;
    if (e.key === "escape") return this.close();
    if (this.opening) {
      const n = this.shown().length;
      if (e.key === "enter") this.open(this.shown()[this.at]);
      else if ((e.key === "down" || e.key === "up") && n) this.at = (this.at + (e.key === "down" ? 1 : n - 1)) % n;
      else return;
      cx.stop_propagation();
      return cx.notify();
    }
    if (e.key === "enter" && props()?.action === "remove") return this.go(cx);
  }

  renderOpen(t) {
    const r = this.repo;
    const rows = this.shown();
    const all = this.list ?? [];
    const spaceList = spaces();
    const paneList = panes();
    const row = (c, i) => {
      const on = i === this.at;
      const there = spaceOf(c.path, all, this.on, spaceList, paneList);
      const entries = this.panel ? (this.metadata.get(c.path) ?? []) : [];
      const services = entries.flatMap((entry) => Array.isArray(entry.services) ? entry.services : []).filter((service) =>
        typeof service?.name === "string" && typeof service.url === "string" && /^https?:\/\/[^\s/@]+(?:[/?#]|$)/i.test(service.url),
      );
      return v_flex()
        .id(`wt-${i}`)
        .flex_none()
        .h(entries.length ? 60 + services.length * 18 : 44)
        .px(10)
        .justify_center()
        .rounded(7)
        .cursor_pointer()
        .when(on, (el) => el.bg(t.selected))
        .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
        .on_click(() => this.open(c))
        .child(
          h_flex()
            .gap(8)
            .items_center()
            .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(c.branch ?? "detached"))
            .when(c.main, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child("main checkout")))
            .when(Boolean(there), (el) => el.child(div().flex_none().text_size(11).text_color(t.accent).child("open")))
            .when(!there && c.at > 0, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(ago(c.at)))),
        )
        .child(div().truncate().text_size(11.5).text_color(t.dim).child(tilde(c.path, this.userHome ?? "")))
        .when(entries.length > 0, (el) => el.child(div().truncate().text_size(11).text_color(t.dim).child(
          entries.map((entry) => `${entry.name} · ${typeof entry.status === "string" ? entry.status : "unknown"}`).join(" · "),
        )))
        .children(services.map((service) => div().text_size(11).text_color(t.accent).truncate().cursor_pointer()
          .accessibility_label(`Open ${service.name}`).on_click((_event, cx) => { cx.stop_propagation(); cx.open_url(service.url); })
          .child(`${service.name}: ${service.url}`)));
    };
    const count = rows.length === all.length ? `${all.length} checkouts` : `${rows.length}/${all.length} checkouts`;
    return v_flex()
      .id("worktree")
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .size_full()
      .p(16)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .child(h_flex().child(div().flex_1().font_semibold().text_color(t.foreground).child(this.panel ? "Worktrees" : `Open worktree${r ? ` of ${r.name}` : ""}`)).child(div().text_size(11).text_color(t.dim).child(r ? count : "")))
      .when(r === undefined || (r && this.list === undefined), (el) => el.child(div().text_color(t.muted).child("\u2026")))
      .when(Boolean(this.error), (el) => el.child(div().text_color(t.blocked).child(this.error)))
      .when(r === null && !this.error, (el) => el.child(div().text_color(t.muted).child(`${this.folder ? tilde(this.folder, this.userHome ?? "") : "This folder"} is not in a git repository.`)))
      .when(Boolean(r && this.list), (el) =>
        el
          .child(Input.new(this.input).h(32).px(10).items_center().rounded(6).border(1).border_color(this.inputFocused ? t.accent : t.input).bg(t.background).text_color(t.foreground))
          .child(
            div()
              .relative()
              .flex_1()
              .min_h(0)
              .child(
                v_flex()
                  .id("wt-list")
                  .size_full()
                  .overflow_y_scroll()
                  .children(rows.map(row))
                  .when(rows.length === 0, (el) => el.child(div().p(10).text_color(t.dim).child("No matching worktrees."))),
              )
              .child(Scrollbar.vertical("wt-list").absolute().inset_0()),
          ),
      )
      .when(!this.panel, (el) => el.child(h_flex().justify_end().text_size(11).text_color(t.dim).child("\u2191\u2193 choose \u00b7 \u21b5 open \u00b7 esc close")));
  }

  linkedAgent(checkout) {
    const owners = (this.metadata.get(checkout.path) ?? []).map((entry) => entry.owner).filter(Boolean);
    const matches = terminals().filter((terminal) => terminal.state === "live" && owners.some((owner) =>
      terminal.labels?.["pi.session"] === owner.sessionId && terminal.labels?.["pi.work"] === owner.workId &&
      terminal.labels?.["pi.task"] === owner.taskId && terminal.labels?.["pi.worktree.path"] === checkout.path));
    return matches.length === 1 ? matches[0].address : null;
  }

  openAgent(checkout, cx) {
    const link = this.linkedAgent(checkout);
    if (!link) { this.error = "The linked agent is no longer available."; cx.notify(); return; }
    const record = terminals().find((terminal) => terminal.address === link);
    const command = link.includes("/") || panes().some((pane) => pane.terminal === link) ? "agent.focus" : record?.parent ? "terminal.peek" : null;
    if (!command) { this.error = "Herdr is not showing this agent. Open its space, then retry."; cx.notify(); return; }
    try { run(command, { terminal: link }); this.error = ""; }
    catch { this.error = command === "terminal.peek" ? "Could not open the linked agent's screen." : "Could not focus the linked agent."; }
    cx.notify();
  }

  renderPanel(t) {
    const rows = this.shown();
    return v_flex().id("worktrees-panel").size_full().min_w(0).min_h(0).rounded(10).overflow_hidden()
      .border_1().border_color(t.border).bg(t.background).text_color(t.foreground)
      .child(h_flex().h(42).px(12).items_center().border_b(1).border_color(t.border)
        .child(div().flex_1().font_semibold().text_size(14).child("Worktrees"))
        .child(div().text_size(11).text_color(t.dim).child(`${rows.length} ${rows.length === 1 ? "checkout" : "checkouts"}`)))
      .when(Boolean(this.error), (el) => el.child(div().p(10).text_size(11.5).text_color(t.blocked).child(this.error)))
      .when(this.repo === null && !this.error, (el) => el.child(div().p(10).text_color(t.muted).child("Not in a Git repository.")))
      .when(Boolean(this.repo && this.list), (el) => el.child(v_flex().flex_1().min_h(0).min_w(0).p(10).gap(8)
        .child(Input.new(this.input).h(32).px(9).items_center().rounded(6).border(1).border_color(this.inputFocused ? t.accent : t.input)
          .bg(t.background).text_color(t.foreground).accessibility_label("Filter worktrees"))
        .child(v_flex().flex_1().min_h(0).min_w(0).overflow_y_scrollbar().gap(8)
          .when(rows.length === 0, (list) => list.child(div().p(10).text_color(t.dim).child("No matching worktrees.")))
          .children(rows.map((checkout, index) => {
            const entries = this.metadata.get(checkout.path) ?? [];
            const link = this.linkedAgent(checkout);
            const services = entries.flatMap((entry) => Array.isArray(entry.services) ? entry.services : []).filter((service) =>
              typeof service?.name === "string" && typeof service.url === "string" && /^https?:\/\/[^\s/@]+(?:[/?#]|$)/i.test(service.url));
            return v_flex().id(`worktree-card-${index}`).min_w(0).gap(5).p(10).rounded(8).bg(t.surface).border(1).border_color(t.border)
              .child(h_flex().gap(8).items_center()
                .child(div().flex_1().min_w(0).truncate().text_size(13).font_semibold().child(checkout.branch ?? "detached"))
                .when(checkout.main, (line) => line.child(div().text_size(11).text_color(t.dim).child("main checkout")))
                .when(Boolean(link), (line) => line.child(Button.new(`agent-${index}`).flex_none().px(5).h(23).rounded(4).border(1).border_color(t.input)
                  .text_size(10).text_color(t.accent).accessibility_label(`Focus existing linked agent for ${checkout.branch ?? "detached worktree"}`)
                  .tooltip(`Focus existing linked agent for ${checkout.branch ?? "detached worktree"}`).tab_stop(true)
                  .focus((style) => style.bg(t.selected).text_color(t.accent))
                  .on_click((event, cx) => { cx.stop_propagation(); this.openAgent(checkout, cx); }).child("Agent ↗"))))
              .child(div().truncate().text_size(11.5).text_color(t.dim).child(tilde(checkout.path, this.userHome ?? "")))
              .when(entries.length > 0, (card) => card.child(div().truncate().text_size(11).text_color(t.dim).child(entries.map((entry) => `${entry.name} · ${entry.status ?? "unknown"}`).join(" · "))))
              .children(services.map((service) => Button.new(`service-${index}-${service.name}`).min_w(0).text_size(11).text_color(t.accent)
                .accessibility_label(`Open ${service.name}`).tooltip(service.url).tab_stop(true)
                .on_click((event, cx) => { cx.stop_propagation(); cx.open_url(service.url); }).child(`${service.name}: ${service.url}`)));
          })))));
  }

  render(cx) {
    const t = theme();
    if (this.bar) {
      const selected = !findNode(layout(), "panel")?.hidden && findNode(layout(), "panel-body")?.active === "worktrees";
      return h_flex().size_full().items_center().bg(t.chrome).border_b(1).border_color(t.border)
        .child(div().id("worktrees-open").h(26).px(9).flex().items_center().rounded(6)
          .bg(selected ? t.selected : t.chrome).text_color(selected ? t.foreground : t.muted)
          .text_size(12).cursor_pointer().hover((style) => style.bg(t.hover).text_color(t.foreground))
          .accessibility_label("Worktrees")
          .on_click(() => {
            if (selected) run("layout.hide", { id: "panel" });
            else { run("layout.select", { stack: "panel-body", child: "worktrees" }); run("layout.show", { id: "panel" }); }
          }).child("Worktrees"));
    }
    if (this.panel) return this.renderPanel(t);
    if (this.opening) return this.renderOpen(t);
    const remove = props()?.action === "remove";
    const s = this.space();
    const r = this.repo;
    const title = remove ? `Remove worktree ${s?.name ?? ""}?` : `New worktree${r ? ` of ${r.name}` : ""}`;
    const detail =
      r === undefined
        ? "…"
        : r === null
          ? `${this.folder ? tilde(this.folder, this.userHome) : "This folder"} is not in a git repository.`
          : remove
            ? !r.linked
              ? "This is the repository's main checkout, not a worktree."
              : `Closes the space and deletes ${tilde(r.top, this.userHome)}. The branch stays.`
            : `A new space on a checkout in ${tilde(this.root, this.userHome)}/${r.name}/. A branch that exists is checked out; a new one starts from here.`;
    const blocked = !r || (remove && !r.linked);
    return v_flex()
      .id("worktree")
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .size_full()
      .p(16)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .child(div().font_semibold().text_color(t.foreground).child(title))
      .child(div().text_color(t.muted).child(detail))
      .when(remove && this.dirty, (el) => el.child(div().text_color(t.blocked).child("It has uncommitted changes: they will be lost.")))
      .when(remove && this.unpushed.length > 0, (el) => el.child(div().text_color(t.blocked).child(`Submodule ${this.unpushed.join(", ")} has commits that aren't pushed anywhere: they will be lost.`)))
      .when(!remove && !blocked, (el) =>
        el.child(
          Input.new(this.input)
            .h(32)
            .px(10)
            .items_center()
            .rounded(6)
            .border(1)
            .border_color(this.inputFocused ? t.accent : t.input)
            .bg(t.background)
            .text_color(t.foreground),
        ),
      )
      .when(Boolean(this.error), (el) => el.child(div().text_color(t.blocked).child(this.error)))
      .child(div().flex_1())
      .child(
        h_flex()
          .justify_end()
          .text_size(11)
          .text_color(t.dim)
          .gap(6)
          .when(this.busy, (el) => el.child(div().frames(["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"], 90)))
          .child(this.busy ? "working…" : blocked ? "esc close" : remove ? "↵ remove · esc cancel" : "↵ create · esc cancel"),
      );
  }
}
