import { View, div, svg } from "gpui-kit";
import { Button, ScrollHandle, h_flex, v_flex } from "gpui-base";
import { readFile } from "fs/promises";
import { agents, panes, props, readTextFile, run, setShared, shared, terminals, theme, watchFolder } from "herdr";

const SESSION = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const TERMINAL = /^(?:[A-Za-z0-9][A-Za-z0-9._-]*\/)?t[0-9a-z]+$/;
const STATUSES = ["active", "blocked", "completed", "closed", "cancelled"];
const FILTERS = ["all", "active", "blocked", "blocked-user", "blocked-agent", "completed", "cancelled"];
const DEPENDENCIES = ["user-decision", "another-agent"];
const DEPENDENCY_LABELS = { "user-decision": "User decision", "another-agent": "Another agent" };
// The pane this view is drawn in; the opener publishes it because a pane content copy
// receives only its creation props, and the live pane inventory names it. See README "Status filter".
const PANE = /^p[A-Za-z0-9]+$/;
const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const number = (value) => Number.isSafeInteger(value) && value >= 0;
const text = (value) => typeof value === "string" && value.trim().length > 0;

function owner(info) {
  const owners = new Set([...info.matchAll(/^[ \t]*owner:[ \t]*(self|delegate)(?=[ \t.,;:\r]|$)/gim)].map((match) => match[1].toLowerCase()));
  return owners.size === 1 ? [...owners][0] : "unassigned";
}

function delegate(todo) {
  if (owner(todo.taskInfo) !== "delegate") return null;
  const links = [...todo.taskInfo.matchAll(/^[ \t]*hc-terminal:[ \t]*([^\r\n]*)$/gim)].map((match) => match[1].trim());
  return links.length > 0 && links.every((link) => TERMINAL.test(link)) && new Set(links).size === 1 ? links[0] : null;
}

function completion(todo) {
  if (todo.status === "completed" || todo.status === "closed") return 100;
  return number(todo.completionPercent) && todo.completionPercent < 100 ? todo.completionPercent : null;
}

function progress(todos) {
  const eligible = todos.filter((todo) => todo.status !== "cancelled");
  const values = eligible.map(completion);
  return !values.length || values.includes(null) ? null : Math.floor(values.reduce((a, b) => a + b, 0) / values.length);
}

function elapsed(todo, at) {
  if (owner(todo.taskInfo) === "delegate" && !todo.delegatedTimes?.length) return null;
  if (!number(todo.elapsedMs)) return null;
  let total = todo.elapsedMs + (todo.workingSince === undefined ? 0 : Math.max(0, at - todo.workingSince));
  for (const source of todo.delegatedTimes ?? []) {
    if (!number(source.elapsedMs)) return null;
    total += source.elapsedMs;
  }
  return number(total) ? total : null;
}

function totalTime(todos, at) {
  const values = todos.map((todo) => elapsed(todo, at));
  if (!values.length || values.includes(null)) return null;
  const total = values.reduce((a, b) => a + b, 0);
  return number(total) ? total : null;
}

function duration(ms) {
  if (ms === null) return "—";
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return seconds < 60 ? `${seconds}s` : minutes < 60 ? `${minutes}m ${String(seconds % 60).padStart(2, "0")}s` : hours < 1000 ? `${hours}h ${String(minutes % 60).padStart(2, "0")}m` : `${Math.floor(hours / 24)}d`;
}

// Legacy blocked records have no blockedAt: omit the age entirely, never an invented or zero one.
function blockedAge(todo, now = Date.now()) {
  if (todo.status !== "blocked" || !number(todo.blockedAt)) return null;
  return Math.max(0, now - todo.blockedAt);
}

// Null, not a label: callers drop the age when this record does not store one.
function ageLabel(ms) {
  if (ms === null) return null;
  const minutes = Math.floor(ms / 60000);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
}

function blockedLabel(todo, now = Date.now()) {
  if (todo.status !== "blocked") return null;
  const dependency = todo.dependentOn === "user-decision" ? "Blocked on you" : todo.dependentOn === "another-agent" ? "Waiting on agents" : "Blocked";
  const age = ageLabel(blockedAge(todo, now));
  return age === null ? dependency : dependency + " · " + age;
}

// A filter names an outcome, not always one stored status. Verified work is completed first and
// then closed, so Completed lists both: a closed task is finished work that must not disappear
// from the view the person uses to find finished work.
function matchesFilter(todo, filter) {
  if (filter === "all") return true;
  if (filter === "completed") return todo.status === "completed" || todo.status === "closed";
  if (filter === "blocked-user") return todo.status === "blocked" && todo.dependentOn === "user-decision";
  if (filter === "blocked-agent") return todo.status === "blocked" && todo.dependentOn === "another-agent";
  return todo.status === filter;
}

// The list and the header counts read this one selection, so a count always equals what its entry
// shows. All statuses stays the live view a running session needs; finished-and-closed and
// cancelled records are listed by their own entries instead of by every view.
function visibleTodos(todos, filter) {
  if (filter !== "all") return todos.filter((todo) => matchesFilter(todo, filter));
  return todos.filter((todo) => todo.status !== "closed" && todo.status !== "cancelled");
}

function validate(value, sessionId) {
  if (!object(value) || value.version !== 1 || value.sessionId !== sessionId || !text(value.cwd) || !number(value.updatedAt)
    || typeof value.agentRunning !== "boolean" || !Array.isArray(value.works) || value.works.length > 100
    || !Array.isArray(value.todos) || value.todos.length > 500) throw new Error("Invalid or mismatched session task snapshot.");
  const works = new Set();
  const tasks = new Set();
  for (const work of value.works) {
    if (!object(work) || !/^W[1-9][0-9]*$/.test(work.workId) || works.has(work.workId) || !text(work.workName) || !text(work.workInfo)) throw new Error("Invalid work in the task snapshot.");
    works.add(work.workId);
  }
  for (const todo of value.todos) {
    if (!object(todo) || !/^T[1-9][0-9]*$/.test(todo.taskId) || tasks.has(todo.taskId) || !works.has(todo.workId)
      || !text(todo.taskName) || !text(todo.taskInfo) || !STATUSES.includes(todo.status)
      || (todo.worktree !== undefined && (typeof todo.worktree !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(todo.worktree)))
      || (todo.blockedReason != null && typeof todo.blockedReason !== "string")
      || (todo.dependentOn !== undefined && (todo.status !== "blocked" || !DEPENDENCIES.includes(todo.dependentOn)))
      || (todo.blockedAt !== undefined && (todo.status !== "blocked" || !number(todo.blockedAt)))
      || (todo.decisionQuestionId !== undefined && (todo.status !== "blocked" || todo.dependentOn !== "user-decision" || typeof todo.decisionQuestionId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(todo.decisionQuestionId)))
      || (todo.finalThoughts !== undefined && !text(todo.finalThoughts))
      || (todo.goal !== undefined && (!object(todo.goal) || !text(todo.goal.goal) || !Array.isArray(todo.goal.criteria) || !todo.goal.criteria.every(text)))
      || (todo.workingSince !== undefined && !number(todo.workingSince))
      || (todo.delegatedTimes !== undefined && (!Array.isArray(todo.delegatedTimes) || todo.delegatedTimes.some((source) => !object(source) || (source.elapsedMs !== null && !number(source.elapsedMs)))))) throw new Error("Invalid task in the task snapshot.");
    tasks.add(todo.taskId);
  }
  return value;
}

export default class Tasks extends View {
  init(_props, cx) {
    const binding = props() ?? {};
    this.sessionId = binding.sessionId;
    this.path = binding.snapshot;
    this.terminal = binding.terminal;
    this.selected = null;
    this.expanded = new Set();
    this.collapsed = new Set();
    this.document = null;
    this.error = "";
    this.actionError = "";
    this.closed = false;
    this.loading = false;
    this.bound = false;
    this.width = 800;
    this.handle = cx.focus_handle();
    if (typeof this.sessionId !== "string" || !SESSION.test(this.sessionId)) {
      this.error = "Reopen Tasks from the intended Pi session with /works-panel herdr.";
      return;
    }
    if (typeof this.path !== "string" || !/^(?:\/|[A-Za-z]:[\\/])/.test(this.path) || this.path.includes("\0")) {
      this.error = "Restart Pi, resume this session, then reopen Tasks with /works-panel herdr.";
      return;
    }
    this.paneFile = typeof binding.paneFile === "string" && /^(?:\/|[A-Za-z]:[\\/])/.test(binding.paneFile) && !binding.paneFile.includes("\0")
      ? binding.paneFile : null;
    this.paneId = null;
    this.filter = "all";
    this.scroll = ScrollHandle.new();
    this.bound = true;
    this.directory = this.path.replace(/[\\/][^\\/]+$/, "");
    cx.spawn(async (cx) => {
      await this.reload(cx);
      try {
        while (!this.closed) {
          const changed = await watchFolder(this.directory);
          if (this.closed) return;
          if (changed.some((path) => path.replace(/\\/g, "/") === this.path.replace(/\\/g, "/"))) await this.reload(cx);
        }
      } catch {
        if (!this.closed) { this.error = "Live updates stopped. Reopen Tasks with /works herdr-off then /works herdr-on."; cx.notify(); }
      }
    });
    // A measured clock, not a spinner animation. Offline/saved values never tick.
    cx.timer.every(1000, (cx) => {
      if (this.document?.todos.some((todo) => todo.workingSince !== undefined && this.running(todo))) cx.notify();
    });
  }

  async reload(cx) {
    if (this.closed || !this.bound) return;
    if (this.loading) { this.reloadPending = true; return; }
    this.loading = true;
    try {
      await this.readPane(cx);
      let content;
      try { content = await readTextFile(this.path); }
      catch { content = await readFile(this.path, "utf8"); }
      if (content === null) throw new Error("The session task file is missing. Resume Pi or restore the file.");
      if (content.length > 16 * 1024 * 1024) throw new Error("The task file exceeds 16 MiB.");
      const next = validate(JSON.parse(content), this.sessionId);
      if (this.closed) return;
      this.document = next;
      this.publishCounts(next);
      this.error = "";
      const ids = new Set(next.todos.map((todo) => todo.taskId));
      for (const id of this.expanded) if (!ids.has(id)) this.expanded.delete(id);
      if (!ids.has(this.selected)) this.selected = null;
    } catch (error) {
      this.document = null;
      this.publishCounts(null);
      this.error = error instanceof Error ? error.message : String(error);
    } finally {
      this.loading = false;
      if (!this.closed) {
        cx.notify();
        if (this.reloadPending) { this.reloadPending = false; await this.reload(cx); }
      }
    }
  }

  publishCounts(document) {
    if (this.paneId === null) return;
    // Keys are the filter values the header offers, so its lookup by value and the count it shows
    // cannot drift from the rows a selection lists.
    const counts = document ? Object.fromEntries(FILTERS.map((filter) => [filter, visibleTodos(document.todos, filter).length])) : null;
    setShared("pi-tasks-counts:" + this.paneId, counts);
  }

  close() { this.publishCounts(null); this.closed = true; }

  // A pane content copy is given only its creation props, so the opener publishes the hosting pane
  // id beside the snapshot. A pane opened before that hand-off existed carries no `paneFile` prop,
  // and its stored props never change, so the live inventory is the fallback: the opener always
  // splits the view into the source terminal's tab, where exactly one Tasks pane is this one.
  // Anything absent, malformed or ambiguous leaves this view unfiltered instead of guessing another
  // pane's selection. The file lives beside the watched snapshot, so the directory retries a
  // first-mount race.
  async readPane(_cx) {
    let published = null;
    if (this.paneFile) {
      try {
        const content = await readTextFile(this.paneFile);
        const value = content === null ? "" : content.trim();
        published = PANE.test(value) ? value : null;
      } catch { published = null; }
    }
    const next = published ?? this.paneFromInventory();
    if (this.paneId !== next) {
      this.publishCounts(null);
      this.paneId = next;
      this.publishCounts(null);
    }
  }

  paneFromInventory() {
    if (typeof this.terminal !== "string") return null;
    const host = panes().find((pane) => pane.terminal === this.terminal);
    if (!host) return null;
    const siblings = panes().filter((pane) => pane.mod === "pi-tasks" && pane.terminal === null && pane.tab === host.tab);
    const id = siblings.length === 1 ? siblings[0].pane : null;
    return typeof id === "string" && PANE.test(id) ? id : null;
  }

  statusFilter() {
    const value = this.paneId === null ? "all" : shared("pi-tasks-status:" + this.paneId);
    return FILTERS.includes(value) ? value : "all";
  }

  // The header owns the menu, so a press in this view must dismiss it: Herdr closes a Select on
  // Escape and on presses inside its own mod, never on one that lands here. A press anywhere in the
  // view reaches this root handler; the selected status is a separate value, so dismissing keeps it.
  dismissOnPress(element) {
    if (this.paneId === null) return element;
    return element.on_mouse_down("left", (_event, cx) => {
      if (shared("pi-tasks-status-open:" + this.paneId) !== true) return;
      setShared("pi-tasks-status-open:" + this.paneId, false);
      cx.notify();
    });
  }

  linked(todo) {
    const link = delegate(todo);
    return link && terminals().some((terminal) => terminal.address === link && terminal.state === "live") ? link : null;
  }

  running(todo) {
    if (todo.status !== "active") return false;
    const link = this.linked(todo);
    if (link) return agents().some((agent) => agent.address === link && agent.status === "working");
    const source = this.document?.terminalId ?? this.terminal;
    return owner(todo.taskInfo) === "self" && todo.status === "active" && todo.workingSince !== undefined
      && this.document?.agentRunning && this.document.focusedTaskId === todo.taskId
      && terminals().some((terminal) => terminal.address === source && terminal.state === "live")
      && agents().some((agent) => agent.address === source && agent.status === "working");
  }

  at(todo) {
    return todo.workingSince !== undefined && this.running(todo) ? Date.now() : this.document.updatedAt;
  }

  state(todo) {
    return this.running(todo) ? "Running" : todo.status === "blocked" ? "Blocked"
      : todo.status === "completed" ? "Completed" : todo.status === "closed" ? "Closed"
      : todo.status === "cancelled" ? "Cancelled" : "Active; not running";
  }

  button(id, label, accessible, callback, t, underlineFocus = false) {
    return Button.new(id).min_w(0).rounded(4).cursor_pointer().text_color(t.foreground)
      .accessibility_label(accessible).tooltip(accessible).tab_stop(true)
      // Name controls underline on focus; a selected background fill looks like
      // selected text. Task-row selection keeps its own background.
      .focus((style) => underlineFocus ? style.underline() : style.bg(t.selected).text_color(t.accent))
      .on_click((event, cx) => { cx.stop_propagation(); callback(cx, event); }).child(label);
  }

  nameButton(id, label, accessible, callback, t) {
    // Constrain the label itself so long names ellipsize at the end, not under the status glyph.
    return this.button(id, div().flex_1().min_w(0).truncate().text_left().child(label), accessible, callback, t, true)
      .flex().flex_1().min_w(0).items_center().justify_start().overflow_hidden();
  }

  toggleTask(todo, cx) {
    this.selected = todo.taskId;
    if (this.expanded.has(todo.taskId)) this.expanded.delete(todo.taskId);
    else this.expanded.add(todo.taskId);
    cx.notify();
  }

  openAgent(todo, cx) {
    const link = this.linked(todo);
    if (!link) { this.actionError = "The linked agent is no longer available."; cx.notify(); return; }
    // A pane-less sub-agent cannot be selected; agent.focus acknowledges it but
    // shows nothing. Present its own screen over the current tab instead. The
    // app lists only the first child level, so a deeper child is recognized by
    // its Core parent. A terminal that owns a pane, or another machine's
    // terminal, keeps the normal agent focus. Never navigate to the parent.
    let command;
    if (link.includes("/") || panes().some((pane) => pane.terminal === link)) command = "agent.focus";
    else {
      const record = terminals().find((terminal) => terminal.address === link);
      command = record?.parent ? "terminal.peek" : null;
    }
    if (!command) { this.actionError = "Herdr is not showing this agent. Open its space, then retry."; cx.notify(); return; }
    try { run(command, { terminal: link }); this.actionError = ""; }
    catch { this.actionError = command === "terminal.peek" ? "Could not open the linked agent's screen." : "Could not focus the linked agent."; }
    cx.notify();
  }

  finalThoughts(todo) {
    if (todo.status === "blocked") return (todo.blockedReason || "").trim() || (todo.finalThoughts || "").trim();
    return (todo.finalThoughts || "").trim();
  }

  stateMark(todo, t) {
    const state = this.state(todo);
    if (state === "Running") {
      return svg("mods/pi-tasks/spinner.svg").size(11).flex_none().text_color(t.working)
        .spin(900).role("image").accessibility_label(state).tooltip(state);
    }
    const mark = state === "Blocked" ? "!" : state === "Completed" || state === "Closed" ? "✓" : state === "Cancelled" ? "×" : "○";
    return div().w(11).flex_none().text_size(12).text_center()
      .text_color(state === "Blocked" ? t.blocked : state === "Completed" ? t.done : t.dim)
      .role("image").accessibility_label(state).tooltip(state).child(mark);
  }

  effortDescription(todo, value) {
    if (value === null) {
      if (owner(todo.taskInfo) === "delegate" && !todo.delegatedTimes?.length) return "Unknown effort; delegate measurement has not been imported";
      if (todo.delegatedTimes?.some((report) => report.elapsedMs === null)) return "Unknown effort; an imported delegate report is unmeasured";
      return "Unknown effort; no complete measurement is recorded, not zero";
    }
    const state = this.running(todo) && todo.workingSince !== undefined ? "Running own measurement"
      : todo.status === "completed" || todo.status === "closed" || todo.status === "cancelled" ? "Stopped own measurement" : "Saved measurement; not currently running";
    return state + (todo.delegatedTimes?.length ? "; includes imported delegate effort once" : "; own measured effort");
  }

  metric(id, value, label, width, t) {
    return div().id(id).w(width).flex_none().text_right().text_size(11).whitespace_nowrap().text_color(t.muted)
      .role("label").accessibility_label(label + ": " + value).tooltip(label + ": " + value).child(value);
  }

  taskRow(todo, t, columns) {
    const link = this.linked(todo);
    const pct = completion(todo);
    const time = elapsed(todo, this.at(todo));
    const row = h_flex().id("task-" + todo.taskId).h(30).flex_none().min_w(0).px(10).gap(12).items_center().rounded(5)
      .when(this.selected === todo.taskId, (element) => element.bg(t.selected))
      .hover((style) => style.bg(this.selected === todo.taskId ? t.selected : t.hover))
      .child(h_flex().flex_1().min_w(0).pl(this.width < 450 ? 8 : 18).gap(7).items_center()
        .child(div().w(10).h(17).flex_none().border_l(1).border_b(1).border_color(t.input).rounded_bl(4))
        .child(this.stateMark(todo, t))
        .child(this.nameButton("name-" + todo.taskId, todo.taskName,
          todo.taskName + ". " + this.state(todo) + ". " + (this.expanded.has(todo.taskId) ? "Hide final thoughts" : "Show final thoughts"),
          (cx, event) => {
            // A double-click is one activation, not an immediate open followed by close.
            if (event.click_count === 1) this.toggleTask(todo, cx);
          }, t).text_size(this.width < 450 ? 11 : 12.5).font_medium())
        .child(div().flex_none().text_size(this.width < 450 ? 9 : 11).text_color(t.dim).child(todo.taskId))
        .when(todo.status === "blocked", (element) => element.child(div().flex_none().text_size(10).text_color(t.blocked)
          .child(this.width < 450 ? (ageLabel(blockedAge(todo)) ?? blockedLabel(todo)) : blockedLabel(todo))))
        .when(Boolean(link), (element) => element.child(this.button("agent-" + todo.taskId, "Agent ↗",
          "Focus existing linked agent for " + todo.taskName, (cx) => this.openAgent(todo, cx), t)
          .flex_none().px(5).h(23).text_size(this.width < 450 ? 9 : 10).border(1).border_color(t.input).text_color(t.accent))))
      .child(this.metric("progress-" + todo.taskId, pct === null ? "—" : pct + "%", "Estimated progress", columns.progress, t))
      .child(this.metric("time-" + todo.taskId, duration(time), this.effortDescription(todo, time), columns.time, t));
    const elements = [row];
    if (this.expanded.has(todo.taskId)) {
      const thoughts = this.finalThoughts(todo);
      const dependency = todo.status === "blocked" ? DEPENDENCY_LABELS[todo.dependentOn] : undefined;
      const age = todo.status === "blocked" ? ageLabel(blockedAge(todo)) : null;
      const detail = v_flex().id("description-" + todo.taskId).flex_none().min_w(0).ml(this.width < 450 ? 20 : 38)
        .pl(23).pr(10).py(10).gap(8).border_l(1).border_color(t.input).text_size(12).text_color(t.muted);
      if (todo.goal) {
        detail.child(div().min_w(0).whitespace_normal().child("Goal: " + todo.goal.goal));
        detail.child(div().min_w(0).text_size(10).text_color(t.dim).child("Acceptance criteria"));
        for (const criterion of todo.goal.criteria) detail.child(div().min_w(0).whitespace_normal().child("• " + criterion));
      }
      detail.child(h_flex().min_w(0).gap(8).items_center()
        .child(div().flex_none().text_size(10).text_color(t.dim).child("Final thoughts"))
        .when(dependency !== undefined, (row) => row.child(div().min_w(0).truncate().text_size(10).text_color(t.blocked).child("Dependent on: " + dependency)))
        .when(age !== null, (row) => row.child(div().flex_none().text_size(10).text_color(t.blocked).child("Blocked for: " + age))));
      detail.child(div().min_w(0).whitespace_normal().text_color(todo.status === "blocked" ? t.blocked : t.muted)
        .child(thoughts || "No final thoughts recorded."));
      elements.push(detail);
    }
    return elements;
  }

  render(cx) {
    const t = /** @type {any} */ (theme());
    const columns = this.width < 450 ? { progress: 36, time: 64 } : { progress: 48, time: 83 };
    const root = v_flex().id("pi-tasks-root").size_full().min_w(0).min_h(0).bg(t.background).text_color(t.foreground)
      .text_size(12.5).track_focus(this.handle)
      .on_size_change((size, cx) => { if (this.width !== size.width) { this.width = size.width; cx.notify(); } });
    if (this.actionError) root.child(div().px(16).py(6).text_size(12).text_color(t.blocked).whitespace_normal().child(this.actionError));
    if (!this.document) {
      return this.dismissOnPress(root.child(h_flex().px(16).py(12).gap(8)
        .child(div().flex_1().min_w(0).whitespace_normal().text_color(t.muted).child(this.error || "Loading tasks…"))));
    }
    if (this.error) root.child(div().px(16).py(6).text_color(t.blocked).whitespace_normal().child(this.error));
    if (!this.document.works.length) {
      return this.dismissOnPress(root.child(h_flex().px(16).py(12).gap(8)
        .child(div().flex_1().min_w(0).whitespace_normal().text_color(t.muted).child("No works or tasks yet."))));
    }
    // Visibility only: Work progress/effort below still use every task of the Work, and no record
    // is touched. A changed selection starts at the first matching result instead of an old offset.
    const filter = this.statusFilter();
    if (filter !== this.filter) {
      this.filter = filter;
      this.scroll.scroll_to_item(0);
    }
    // A Work is drawn only while it has a task this selection lists, so a Work with no tasks or no
    // match leaves no empty heading. Records stay untouched.
    const rows = [...this.document.works].reverse().map((work) => {
      const todos = this.document.todos.filter((todo) => todo.workId === work.workId);
      return { work, todos, shown: visibleTodos(todos, filter) };
    }).filter((row) => row.shown.length > 0);
    const list = v_flex().id("pi-task-list").flex_1().min_h(0).min_w(0).overflow_y_scrollbar().px(this.width < 450 ? 10 : 20).pt(22).pb(20)
      .track_scroll(this.scroll);
    if (!rows.length) {
      // The trigger beside this pane already names the selected status, so the empty state does not
      // repeat it, and a split blocked entry never leaks its stored value into the copy.
      return this.dismissOnPress(root.child(list.child(div().px(10).py(6).text_color(t.muted)
        .child(filter === "all" ? "No tasks yet." : "No matching tasks."))));
    }
    for (const [index, { work, todos, shown }] of rows.entries()) {
      if (index) list.child(div().h(1).flex_none().my(16).bg(t.border));
      const open = !this.collapsed.has(work.workId);
      const pct = progress(todos);
      const times = todos.map((todo) => elapsed(todo, this.at(todo)));
      const sum = times.length && !times.includes(null) ? times.reduce((a, b) => a + b, 0) : null;
      const total = number(sum) ? sum : null;
      list.child(h_flex().id("work-" + work.workId).h(30).flex_none().min_w(0).px(10).gap(12).items_center()
        .child(h_flex().flex_1().min_w(0).gap(6).items_center()
          .child(this.nameButton("work-name-" + work.workId, work.workName,
            work.workName + ". " + (open ? "Collapse work" : "Expand work"), (cx) => {
              if (this.collapsed.has(work.workId)) this.collapsed.delete(work.workId); else this.collapsed.add(work.workId);
              cx.notify();
            }, t).text_size(this.width < 450 ? 12 : 13).font_semibold())
          .child(div().flex_none().text_size(10).text_color(t.dim).child(work.workId)))
        .child(this.metric("work-progress-" + work.workId, pct === null ? "—" : pct + "%", "Work progress", columns.progress, t))
        .child(this.metric("work-time-" + work.workId, duration(total), total === null ? "Unknown Work effort; a task or report is unmeasured" : "All task effort including cancelled tasks and imported reports once", columns.time, t)));
      if (!open) continue;
      list.child(h_flex().h(25).flex_none().min_w(0).px(10).gap(12).items_center().text_size(10).text_color(t.dim)
        .child(div().flex_1().min_w(0).child("Task"))
        .child(div().w(columns.progress).flex_none().text_right().text_size(this.width < 450 ? 9 : 10).whitespace_nowrap().child("Progress"))
        .child(div().w(columns.time).flex_none().text_right().whitespace_nowrap().child("Effort")));
      for (const todo of shown) list.children(this.taskRow(todo, t, columns));
    }
    return this.dismissOnPress(root.child(list));
  }
}
