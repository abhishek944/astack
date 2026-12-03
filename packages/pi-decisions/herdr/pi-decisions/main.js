import { View, div, svg } from "gpui-kit";
import { Button, ScrollHandle, h_flex, v_flex } from "gpui-base";
import { appHome, checking, exec, focused, layout, panes, props, readTextFile, run, setShared, shared, theme } from "herdr";

const MOD = "pi-decisions";
const STATUSES = ["all", "pending", "expired", "answered", "failed", "invalid", "withdrawn"];
function button(t, id, label, action) {
  return Button.new(id).h(28).px(10).rounded(6).border(1).border_color(t.input).bg(t.background)
    .text_color(t.foreground).text_size(12).accessibility_label(label).tab_stop(true)
    .hover((style) => style.bg(t.hover)).on_click((_event, cx) => action(cx)).child(label);
}
function findBar(node) {
  if (node?.id === "decisions-bar" && node?.content?.mod === MOD) return node;
  for (const child of node?.children ?? []) {
    const found = findBar(child);
    if (found) return found;
  }
  return null;
}
function age(value) {
  const seconds = Math.max(0, Math.floor((Date.now() - Date.parse(value)) / 1000));
  return seconds < 60 ? `${seconds}s` : seconds < 3600 ? `${Math.floor(seconds / 60)}m` : seconds < 86400 ? `${Math.floor(seconds / 3600)}h` : `${Math.floor(seconds / 86400)}d`;
}
export default class Decisions extends View {
  init(_props, cx) {
    this.slot = props()?.slot ?? "bar";
    this.cwd = props()?.cwd ?? focused()?.cwd ?? shared("pi-decisions-cwd") ?? null;
    this.rows = [];
    this.paneId = null;
    this.scroll = ScrollHandle.new();
    this.error = "";
    this.actionError = "";
    this.loading = false;
    this.opening = false;
    if (!checking()) {
      if (this.slot === "bar" && focused()?.cwd) setShared("pi-decisions-cwd", this.cwd);
      if (this.slot === "page") this.syncHeader();
      void this.load(cx);
      cx.timer.every(5000, (inner) => {
        if (this.slot === "bar" && focused()?.cwd && focused().cwd !== this.cwd) {
          this.cwd = focused().cwd;
          setShared("pi-decisions-cwd", this.cwd);
        }
        if (this.slot === "page" && this.paneId) this.syncHeader();
        void this.load(inner);
      });
    }
  }
  async load(cx) {
    if (this.loading || !this.cwd) return false;
    const cwd = this.cwd;
    this.loading = true;
    try {
      const host = JSON.parse(await readTextFile(`${appHome()}/mods/${MOD}/host.json`));
      if (typeof host.command !== "string" || !Array.isArray(host.args)) throw new Error("Reinstall Decisions to restore its host command.");
      const result = await exec(host.command, [...host.args, "list", "--json", "--cwd", cwd]);
      if (result.code !== 0) throw new Error("Could not load decisions.");
      const rows = JSON.parse(result.stdout);
      if (!Array.isArray(rows)) throw new Error("Invalid decisions response.");
      if (cwd === this.cwd) { this.rows = rows; this.error = ""; if (this.slot === "page") this.syncHeader(); return true; }
      return false;
    } catch (error) { this.error = error instanceof Error ? error.message : String(error); return false; }
    finally { this.loading = false; cx.notify(); }
  }
  async open(row, cx) {
    if (this.opening) { this.actionError = "Another decision is opening."; cx.notify(); return; }
    this.opening = true;
    this.actionError = "";
    cx.notify();
    try {
      const host = JSON.parse(await readTextFile(`${appHome()}/mods/${MOD}/host.json`));
      if (typeof host.command !== "string" || !Array.isArray(host.args)) throw new Error("Reinstall Decisions to restore its host command.");
      const result = await exec(host.command, [...host.args, "reopen", "--cwd", row.cwd, "--session-id", row.sessionId, "--question-id", row.questionId, "--open"]);
      if (result.code !== 0) {
        let detail = "Could not open this decision.";
        try { const reply = JSON.parse(result.stderr); if (typeof reply?.error === "string") detail = reply.error; } catch { /* use the safe fallback */ }
        throw new Error(detail);
      }
      await this.load(cx);
    } catch (error) {
      this.actionError = error instanceof Error ? error.message : "Could not open this decision.";
    } finally { this.opening = false; cx.notify(); }
  }
  syncHeader() {
    const allPanes = panes();
    if (this.paneId && !allPanes.some((pane) => pane.pane === this.paneId && pane.mod === MOD)) this.paneId = null;
    if (!this.paneId) this.paneId = allPanes.find((pane) => pane.focused && pane.mod === MOD && pane.terminal === null)?.pane ?? null;
    if (!this.paneId) return;
    const key = `pi-decisions-status:${this.paneId}`;
    const saved = shared(key);
    if (!STATUSES.includes(saved)) setShared(key, "pending");
    const counts = { all: this.rows.length, pending: 0, expired: 0, answered: 0, failed: 0, invalid: 0, withdrawn: 0 };
    for (const row of this.rows) if (row.status in counts && row.status !== "all") counts[row.status]++;
    const countsKey = `pi-decisions-counts:${this.paneId}`;
    if (JSON.stringify(shared(countsKey)) !== JSON.stringify(counts)) setShared(countsKey, counts);
  }
  render(cx) {
    const t = theme();
    if (this.slot === "bar") {
      const selected = panes().some((pane) => pane.mod === MOD && pane.focused);
      const count = this.rows.filter((row) => row.status === "pending").length;
      return h_flex().id("decisions-bar").size_full().min_w(0).items_center().bg(t.chrome).border_b(1).border_color(t.border)
        .on_mouse_down("left", (_event, inner) => inner.stop_propagation())
        .child(h_flex().id("decisions-open").h(26).px(9).gap(6).flex_none().items_center().rounded(6).bg(selected ? t.selected : t.chrome)
          .text_color(selected ? t.foreground : t.muted).text_size(12).hover((s) => s.bg(t.hover).text_color(t.foreground))
          .focus((style) => style.border(1).border_color(t.accent))
          .accessibility_label(`Open Decisions, ${count} pending`).on_mouse_down("left", (_event, inner) => inner.stop_propagation())
          .on_size_change((size) => {
            const width = Math.ceil(size.width);
            const bar = findBar(layout());
            if (!checking() && width > 0 && bar && bar.size?.px !== width) run("layout.resize", { id: "decisions-bar", px: width });
          })
          .on_click(() => { if (this.cwd) setShared("pi-decisions-cwd", this.cwd); run("tab.new", { name: "Decisions", mod: MOD, props: { slot: "page", cwd: this.cwd }, focus: true }); })
          .child(svg(`mods/${MOD}/decisions.svg`).size(14))
          .child(div().flex_none().child("Decisions"))
          .child(div().id("decisions-count").h(16).min_w(16).px(4).flex_none().flex().items_center().justify_center()
            .rounded(8).bg(t.accent).text_color(t.accent_foreground).text_size(10).font_semibold().child(String(count))));
    }
    const saved = this.paneId ? shared(`pi-decisions-status:${this.paneId}`) : null;
    const status = STATUSES.includes(saved) ? saved : "pending";
    const rows = status === "all" ? this.rows : this.rows.filter((row) => row.status === status);
    return v_flex().id("decisions-page").size_full().p(24).gap(12).bg(t.background).text_color(t.foreground)
      .when(Boolean(this.error), (el) => el.child(div().text_color(t.ansi1).child(this.error)))
      .when(Boolean(this.actionError), (el) => el.child(div().role("alert").text_color(t.ansi1).child(this.actionError)))
      .when(!this.cwd, (el) => el.child(div().text_color(t.muted).child("Open Decisions from a repository terminal.")))
      .when(Boolean(this.cwd) && !this.error && this.rows.length === 0, (el) => el.child(div().text_color(t.muted).child("No local decisions.")))
      .when(this.rows.length > 0 && rows.length === 0, (el) => el.child(div().text_color(t.muted).child("No decisions with this status.")))
      .when(rows.length > 0, (el) => el.child(v_flex().w_full().flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll).children(rows.map((row) => v_flex().min_h(92).p(10).gap(4).border_b(1).border_color(t.border)
          .child(h_flex().w_full().items_center().justify_between().child(div().flex_1().min_w(0).truncate().font_semibold().child(row.title))
            .when(row.status === "pending" || row.status === "expired", (line) => line.child(button(t, `open-${row.sessionId}-${row.questionId}`, row.status === "pending" ? "Open" : "Reopen", (inner) => inner.spawn((task) => this.open(row, task))))))
          .child(div().text_size(12).text_color(t.muted).truncate().child(`${row.mode} · ${row.status} · ${age(row.createdAt)}`))
          .when(row.prompt !== row.title, (line) => line.child(div().text_size(12).text_color(t.muted).truncate().child(row.prompt)))
          .when(Boolean(row.answer), (line) => line.child(div().text_size(12).truncate().child([...(row.answer.selectedLabels ?? []), row.answer.response].filter(Boolean).join(" · ")))))
      )));
  }
}
