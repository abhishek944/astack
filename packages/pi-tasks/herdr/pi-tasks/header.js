// Installed as the entry point of a personal clone of the current pane header.
// base.js and its assets come from Herdr's official mod.clone, never a shipped-file edit.
import BaseHeader from "./base.js";
import { div } from "gpui-kit";
import { Button, h_flex, Popup, Select, v_flex } from "gpui-base";
import { panes, props, run, setShared, shared, theme } from "herdr";

// Stored task statuses only; "Running" is derived from an active task with a live source, so it
// belongs to Active. Works have no status and are never filtered by value.
const STATUSES = [
  { value: "all", label: "All statuses" },
  { value: "active", label: "Active" },
  { value: "blocked", label: "Blocked (all)" },
  { value: "blocked-user", label: "Blocked on you" },
  { value: "blocked-agent", label: "Waiting on agents" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
];

const DECISION_STATUSES = [
  { value: "all", label: "All" },
  { value: "pending", label: "Pending" },
  { value: "expired", label: "Expired" },
  { value: "answered", label: "Answered" },
  { value: "failed", label: "Failed" },
  { value: "invalid", label: "Invalid" },
];

export default class TasksHeader extends BaseHeader {
  init(props, cx) {
    super.init?.(props, cx);
    this.activityFocus = [cx.focus_handle(), cx.focus_handle()];
    this.statusIndex = 0;
    this.statusTrigger = cx.focus_handle();
    this.statusContent = cx.focus_handle();
  }

  activityHeader(id) {
    const t = theme();
    const key = "pi-activity-section:" + id;
    const selected = shared(key) === "monitors" ? "monitors" : "loops";
    const sections = ["loops", "monitors"];
    const select = (index) => {
      const target = panes().find((item) => item.pane === id);
      if (target?.mod !== "pi-loop-monitor" || target.terminal !== null) return;
      run("pane.focus", { pane: id });
      setShared(key, sections[index]);
      this.activityFocus[index].focus();
    };
    return h_flex().id("activity-header-" + id).size_full().px(10).gap(12).items_center()
      .bg(t.background).border_b(1).border_color(t.border).text_size(12)
      .child(h_flex().h_full().gap(12).role("tab_list").accessibility_label("Loops and Monitors sections")
        .children(sections.map((section, index) => Button.new("activity-tab-" + id + section)
          .h_full().px(4).role("tab").selected(selected === section).set_position(index + 1, 2)
          .track_focus(this.activityFocus[index]).tab_stop(selected === section)
          .text_color(selected === section ? t.foreground : t.dim)
          .when(selected === section, (style) => style.font_semibold().border_b(2).border_color(t.accent))
          .hover((style) => style.bg(t.hover)).focus((style) => style.bg(t.selected))
          .accessibility_label(section === "loops" ? "Loops" : "Monitors")
          .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
          .on_click((_event, cx) => { cx.stop_propagation(); select(index); })
          .on_key_down((event, cx) => {
            if (!["left", "right", "home", "end"].includes(event.key)) return;
            cx.stop_propagation();
            const next = event.key === "home" ? 0 : event.key === "end" ? 1 : 1 - index;
            select(next);
          }).child(section === "loops" ? "Loops" : "Monitors"))))
      .child(div().flex_1())
      .child(Button.new("activity-close-" + id).size(30).flex_none().rounded(4).cursor_pointer()
        .text_size(22).text_color(t.muted).hover((style) => style.bg(t.hover).text_color(t.foreground))
        .focus((style) => style.bg(t.selected).text_color(t.accent)).tab_stop(true)
        .accessibility_label("Close Loops and Monitors view").tooltip("Close only this view; Tasks, Pi, loops and monitors continue")
        .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
        .on_click((_event, cx) => {
          cx.stop_propagation();
          const target = panes().find((item) => item.pane === id);
          if (target?.mod === "pi-loop-monitor" && target.terminal === null) run("pane.close", { pane: id });
        }).child("×"));
  }

  // The content copy cannot name its own pane, so this pane's header publishes the selected status
  // under a pane-scoped key; the Tasks view reads the same key through the pane id it is given.
  statusKey(id, kind) {
    return "pi-" + kind + "-status:" + id;
  }

  statusValue(id, kind, statuses) {
    const value = shared(this.statusKey(id, kind));
    return statuses.some((item) => item.value === value) ? value : kind === "decisions" ? "pending" : "all";
  }

  // Open state is shared with this pane's view, which closes the menu when the pointer goes down
  // anywhere in the task list: Herdr's Select owns Escape and its own dismissal, but a click
  // outside this mod never reaches it.
  statusOpenKey(id, kind) {
    return "pi-" + kind + "-status-open:" + id;
  }

  statusOpen(id, kind) {
    return shared(this.statusOpenKey(id, kind)) === true;
  }

  setStatusOpen(id, kind, open) {
    setShared(this.statusOpenKey(id, kind), open);
  }

  statusControl(id, t, counts, kind, statuses) {
    const noun = kind === "tasks" ? "Task" : "Decision";
    const label = (entry) => counts ? `${entry.label} (${counts[entry.value]})` : entry.label;
    const value = this.statusValue(id, kind, statuses);
    const current = statuses.find((item) => item.value === value) ?? statuses[0];
    const open = this.statusOpen(id, kind);
    const choose = (entry, cx) => {
      setShared(this.statusKey(id, kind), entry.value);
      this.setStatusOpen(id, kind, false);
      this.statusIndex = Math.max(0, statuses.findIndex((item) => item.value === entry.value));
      this.statusTrigger.focus();
      cx.notify();
    };
    const close = (cx) => {
      this.setStatusOpen(id, kind, false);
      this.statusTrigger.focus();
      cx.notify();
    };
    const trigger = h_flex().id("tasks-status-trigger-" + id).h(26).w(120).flex_none().min_w(0).px(8).gap(4).items_center()
      .bg(t.background).rounded(6).border(1).border_color(t.input)
      .track_focus(this.statusTrigger).tab_index(0).cursor_pointer()
      .accessibility_label(noun + " status: " + label(current)).tooltip("Show only " + kind + " with one status")
      .focus((style) => style.border_color(t.accent))
      .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
      .on_click((_event, cx) => {
        cx.stop_propagation();
        const next = !open;
        this.setStatusOpen(id, kind, next);
        if (next) this.statusIndex = Math.max(0, statuses.findIndex((item) => item.value === value));
        (next ? this.statusContent : this.statusTrigger).focus();
        cx.notify();
      })
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.foreground).child(label(current)))
      .child(div().flex_none().text_size(11).text_color(t.muted).child("⌄"));
    // Anchoring to the trigger and growing down-right is the one placement this 32px pane header
    // supports: an anchor above the trigger would land outside the window.
    const menu = v_flex().id("tasks-status-menu-" + id).w(190).min_w(0).p(5).gap(1).rounded(6)
      .border(1).border_color(t.input).bg(t.popover).text_color(t.foreground)
      .track_focus(this.statusContent).role("list_box").accessibility_label(noun + " status")
      // GPUI observes presses outside the painted menu across the window, including other mods.
      .on_mouse_down_out((_event, cx) => { this.setStatusOpen(id, kind, false); cx.notify(); })
      .on_key_down((event, cx) => {
        if (event.key === "up" || event.key === "down") {
          const step = event.key === "down" ? 1 : -1;
          this.statusIndex = (this.statusIndex + step + statuses.length) % statuses.length;
          cx.stop_propagation(); cx.notify();
        } else if (event.key === "enter" || event.key === "return") {
          choose(statuses[this.statusIndex], cx); cx.stop_propagation();
        } else if (event.key === "escape") {
          close(cx); cx.stop_propagation();
        }
      })
      .children(statuses.map((entry, index) => h_flex().id("tasks-status-option-" + id + entry.value).h(30).flex_none().min_w(0).px(6).gap(6).items_center()
        .rounded(4).role("list_box_option").accessibility_label(label(entry)).selected(entry.value === value)
        .when(index === this.statusIndex, (row) => row.aria_active_descendant())
        .bg(index === this.statusIndex ? t.selected : t.popover).hover((style) => style.bg(t.hover))
        .cursor_pointer()
        .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
        .on_click((_event, cx) => { cx.stop_propagation(); choose(entry, cx); })
        .child(div().w(12).flex_none().text_size(12).text_color(t.foreground).child(entry.value === value ? "✓" : ""))
        .child(div().flex_1().min_w(0).truncate().text_size(12).child(label(entry)))));
    const select = Select.new("tasks-status-" + id).accessibility_label(noun + " status").open(open)
      .track_focus(this.statusTrigger).content_focus_handle(this.statusContent)
      .on_open_change((next, cx) => {
        this.setStatusOpen(id, kind, next);
        if (next) this.statusIndex = Math.max(0, statuses.findIndex((item) => item.value === value));
        cx.notify();
      })
      .on_confirm((_event, cx) => choose(statuses[this.statusIndex], cx))
      .on_dismiss((_event, cx) => close(cx))
      .child(Popup.new("tasks-status-popup-" + id, trigger).anchor("bottom_right")
        .when(open, (el) => el.content(menu)));
    return select;
  }

  render(cx) {
    const id = props()?.pane;
    const pane = panes().find((item) => item.pane === id);
    if (pane?.mod === "pi-loop-monitor" && pane.terminal === null) return this.activityHeader(id);
    if ((pane?.mod !== "pi-tasks" && pane?.mod !== "pi-decisions") || pane.terminal !== null) return super.render(cx);
    const kind = pane.mod === "pi-tasks" ? "tasks" : "decisions";
    const title = kind === "tasks" ? "Tasks" : "Decisions";
    const t = theme();
    const counts = shared("pi-" + kind + "-counts:" + id);
    const statuses = kind === "tasks" ? STATUSES : DECISION_STATUSES;
    const validCounts = counts && statuses.every(({ value }) => Number.isSafeInteger(counts[value]) && counts[value] >= 0) ? counts : null;
    return h_flex().id("tasks-header-" + id).size_full().px(10).items_center().gap(8)
      .bg(t.background).border_b(1).border_color(t.border).text_size(12)
      .on_click(() => {
        if (this.statusOpen(id, kind)) this.setStatusOpen(id, kind, false);
        run("pane.focus", { pane: id });
      })
      .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(validCounts ? `${title} (${validCounts.all})` : title))
      .child(this.statusControl(id, t, validCounts, kind, statuses))
      .child(Button.new("tasks-close-" + id).size(32).flex_none().rounded(4).cursor_pointer()
        .text_size(22).text_color(t.muted).hover((style) => style.bg(t.hover).text_color(t.foreground))
        .focus((style) => style.bg(t.selected).text_color(t.accent))
        .accessibility_label("Close " + title + " view").tooltip(kind === "tasks" ? "Close Tasks only; Pi, agents and tracking continue" : "Close Decisions only; Pi and agents continue").tab_stop(true)
        .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
        .on_click((_event, cx) => {
          cx.stop_propagation();
          const target = panes().find((item) => item.pane === id);
          if (target?.mod === "pi-" + kind && target.terminal === null) run("pane.close", { pane: id });
        }).child("×"));
  }
}
