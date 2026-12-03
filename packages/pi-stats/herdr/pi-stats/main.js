// pi-stats: generic Pi usage statistics in a full native Herdr page.
//
//   bar   the Stats entry in the top row beside Files, Changes and others.
//   page  the native tab: one selector row, three stat cards, dimension rows,
//         an optional split detail, and honest empty/error states.
//
// The page reads reports through the trusted package host command. It sends
// only nonsecret filters by file path and never sees a database URL.
import { View, div, svg } from "gpui-kit";
import { Button, h_flex, v_flex } from "gpui-base";
import { appHome, checking, exec, nextCommand, notify, panes, props, readTextFile, run, theme, writeTextFile } from "herdr";
import { Dropdown } from "./dropdown.js";

const MOD = "pi-stats";
const TIME_OPTIONS = [
  { value: "today", label: "Today (UTC)" },
  { value: "yesterday", label: "Yesterday (UTC)" },
  { value: "last24h", label: "Last 24 hours" },
  { value: "last7d", label: "Last 7 days" },
  { value: "last30d", label: "Last 30 days" },
  { value: "all", label: "All recorded usage" },
];
const DIMENSIONS = [
  { value: "repository", label: "Repository" },
  { value: "model", label: "Model" },
  { value: "provider", label: "Provider" },
  { value: "thinking", label: "Thinking" },
  { value: "time", label: "Time" },
];

function parse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function message(error) {
  return error instanceof Error ? error.message : String(error);
}

class HostRequestError extends Error {
  constructor(code, detail) {
    super(detail);
    this.name = "HostRequestError";
    this.code = code;
  }
}

function money(summary) {
  if (!summary || summary.status === "empty") return "—";
  if (summary.status === "unavailable") return "Unavailable";
  return `$${summary.reportedSubtotal.toFixed(2)}`;
}

function tokens(amount) {
  const value = Number(amount ?? 0);
  if (value >= 1_000_000_000_000 || (value >= 1_000_000_000 && Number((value / 1_000_000_000).toFixed(2)) >= 1_000)) return `${(value / 1_000_000_000_000).toFixed(2)}T`;
  if (value >= 1_000_000_000 || (value >= 1_000_000 && Number((value / 1_000_000).toFixed(2)) >= 1_000)) return `${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000 || (value >= 1_000 && Number((value / 1_000).toFixed(1)) >= 1_000)) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return String(value);
}

function options(values, allLabel) {
  const list = Array.isArray(values) ? values.filter((value) => typeof value === "string") : [];
  return [
    { value: "", label: allLabel },
    ...[...new Set(list)].sort((a, b) => a.localeCompare(b)).map((value) => ({ value, label: value })),
  ];
}

function actionButton(t, id, label, action, accessibility = label) {
  return Button.new(id)
    .h(28)
    .px(10)
    .flex_none()
    .items_center()
    .rounded(6)
    .border(1)
    .border_color(t.input)
    .bg(t.background)
    .text_color(t.foreground)
    .text_size(12)
    .accessibility_label(accessibility)
    .tab_stop(true)
    .hover((style) => style.bg(t.hover))
    .focus((style) => style.border_color(t.accent))
    .on_mouse_down("left", (_event, inner) => inner.stop_propagation())
    .on_click((_event, inner) => action(inner))
    .child(label);
}

export default class Stats extends View {
  init(_props, cx) {
    this.slot = props()?.slot ?? "bar";
    if (this.slot === "bar") return;
    this.handle = cx.focus_handle();
    this.time = "last30d";
    this.userId = "";
    this.repositoryKey = "";
    this.provider = "";
    this.modelGroup = "";
    this.thinkingLevel = "";
    this.dimension = "repository";
    this.initialSelect = typeof props()?.select === "string" ? props().select : null;
    this.selected = null;
    this.report = null;
    this.detail = null;
    this.queryFile = `stats-query-${Date.now()}-${Math.random().toString(36).slice(2)}.json`;
    this.loading = false;
    this.error = "";
    this.disabled = false;
    this.disclosed = false;
    this.menus = {
      time: new Dropdown("stats-time", "Time range", cx),
      user: new Dropdown("stats-user", "User", cx),
      repository: new Dropdown("stats-repository", "Repository", cx),
      model: new Dropdown("stats-model", "Model", cx),
      provider: new Dropdown("stats-provider", "Provider", cx),
      thinking: new Dropdown("stats-thinking", "Thinking level", cx),
    };
    if (!checking()) {
      void this.load(cx);
      cx.spawn(async (task) => {
        for (;;) {
          const command = await nextCommand();
          if (!command.startsWith("select:")) continue;
          const key = command.slice("select:".length);
          const row = this.rows().find((item) => item.key === key);
          if (row) this.selectRow(row, task);
        }
      });
    }
  }

  async hostConfig() {
    if (!this.host) {
      const info = parse(await readTextFile(`${appHome()}/mods/${MOD}/host.json`));
      if (typeof info?.command !== "string" || !Array.isArray(info.args)) {
        throw new Error("Reinstall Stats to restore its host command.");
      }
      this.host = info;
    }
    return this.host;
  }

  async writeQuery(query) {
    const path = `${appHome()}/data/${MOD}/${this.queryFile}`;
    const current = await readTextFile(path).catch(() => null);
    await writeTextFile(path, JSON.stringify(query, null, 2), current);
    return path;
  }

  async request(query, cx) {
    const host = await this.hostConfig();
    const path = await this.writeQuery(query);
    const result = await exec(host.command, [...host.args, "report", "--input", path]);
    if (result.code !== 0) {
      const reply = parse(result.stdout);
      const code = typeof reply?.error?.code === "string" ? reply.error.code : "host";
      const detail = typeof reply?.error?.message === "string"
        ? reply.error.message
        : String(result.stderr ?? "").trim().split("\n")[0] || `The Stats host exited ${result.code}.`;
      throw new HostRequestError(code, detail);
    }
    const report = parse(result.stdout);
    if (!report || typeof report !== "object") throw new Error("The Stats host did not return a report.");
    return report;
  }

  filters(extra = {}) {
    const filters = { ...extra };
    if (this.userId) filters.userId = this.userId;
    if (this.repositoryKey) filters.repositoryKey = this.repositoryKey;
    if (this.provider) filters.provider = this.provider;
    if (this.modelGroup) filters.modelGroup = this.modelGroup;
    if (this.thinkingLevel) filters.thinkingLevel = this.thinkingLevel;
    return filters;
  }

  async load(cx, { detail = false } = {}) {
    this.loading = true;
    this.error = "";
    this.disabled = false;
    cx.notify();
    try {
      if (!this.disclosed) {
        notify({
          title: "Stats reads through a local host command",
          body: "Pi database configuration stays with the host process; only nonsecret filters are sent.",
          level: "info",
        });
        this.disclosed = true;
      }
      const report = await this.request({ preset: this.time, filters: this.filters() }, cx);
      this.report = report;
      const initial = this.initialSelect
        ? this.rows().find((item) => item.label === this.initialSelect || item.key.endsWith(`/${this.initialSelect}`))
        : undefined;
      if (initial) {
        this.selected = initial;
        this.initialSelect = null;
      } else if (!detail) {
        this.selected = null;
      }
      if (this.selected) await this.loadDetail(cx);
      else this.detail = null;
    } catch (error) {
      const failure = error instanceof HostRequestError ? error : new HostRequestError("host", message(error));
      this.disabled = failure.code === "disabled";
      this.error = this.disabled ? "" : failure.message;
      this.report = null;
      this.detail = null;
    } finally {
      this.loading = false;
      cx.notify();
    }
  }

  async loadDetail(cx) {
    const selected = this.selected;
    if (!selected) {
      this.detail = null;
      return;
    }
    const extra = {};
    if (this.dimension === "repository") extra.repositoryKey = selected.key;
    if (this.dimension === "model") extra.modelGroup = selected.key;
    if (this.dimension === "provider") extra.provider = selected.key;
    if (this.dimension === "thinking") extra.thinkingLevel = selected.key;
    if (this.dimension === "time" && typeof selected.startMs === "number" && typeof selected.endMs === "number") {
      extra.fromMs = selected.startMs;
      extra.toMs = selected.endMs;
    }
    try {
      this.detail = await this.request({ preset: this.time, filters: this.filters(extra) }, cx);
    } catch {
      this.detail = null;
    }
  }

  choose(name, value, inner) {
    this[name] = value;
    this.selected = null;
    this.detail = null;
    void this.load(inner);
  }

  selectDimension(value, inner) {
    this.dimension = value;
    this.selected = null;
    this.detail = null;
    inner.notify();
  }

  selectRow(row, inner) {
    this.selected = this.selected?.key === row.key ? null : row;
    this.detail = null;
    if (this.selected) void this.loadDetail(inner);
    else inner.notify();
  }

  rows() {
    const report = this.report;
    if (!report) return [];
    switch (this.dimension) {
      case "model": return report.byModel ?? [];
      case "provider": return report.byProvider ?? [];
      case "thinking": return report.byThinking ?? [];
      case "time": return report.byTime ?? [];
      default: return report.byRepository ?? [];
    }
  }

  card(t, id, label, value, sub) {
    return v_flex()
      .id(`stats-card-${id}`)
      .relative()
      .overflow_hidden()
      .flex_1()
      .min_w(0)
      .h(160)
      .p(18)
      .rounded(9)
      .border(1)
      .border_color(t.border)
      .bg(t.background)
      // A bundled static Bayer mask: native vector paint, no animation or web runtime.
      .child(svg(`mods/${MOD}/card-dither.svg`).absolute().inset_0().size_full().text_color(t.accent).opacity(0.16))
      .child(div().text_size(12).text_color(t.muted).child(label))
      .child(div().pt(10).text_size(27).font_semibold().truncate().child(value))
      .child(div().pt(9).text_size(11).text_color(t.muted).truncate().child(sub))
      .child(
        div()
          .mt_auto()
          .text_size(10)
          .text_color(t.accent)
          .child("· · · · · · · · · · · · · · · ·"),
      );
  }

  selectorRow(t, cx) {
    const report = this.report;
    const users = options(report?.users ?? [], "All accessible users");
    const repositories = options((report?.byRepository ?? []).map((row) => row.key), "All repositories");
    const models = options((report?.byModel ?? []).map((row) => row.key), "All models");
    const providers = options((report?.byProvider ?? []).map((row) => row.key), "All providers");
    const thinking = options((report?.byThinking ?? []).map((row) => row.key), "All thinking levels");
    return h_flex()
      .id("stats-selectors")
      .w_full()
      .min_h(38)
      .flex_none()
      .flex_wrap()
      .gap(8)
      .py(12)
      .child(this.menus.time.render(t, this.time, TIME_OPTIONS, (value, inner) => this.choose("time", value, inner)))
      .child(this.menus.user.render(t, this.userId, users, (value, inner) => this.choose("userId", value, inner)))
      .child(this.menus.repository.render(t, this.repositoryKey, repositories, (value, inner) => this.choose("repositoryKey", value, inner)))
      .child(this.menus.model.render(t, this.modelGroup, models, (value, inner) => this.choose("modelGroup", value, inner)))
      .child(this.menus.provider.render(t, this.provider, providers, (value, inner) => this.choose("provider", value, inner)))
      .child(this.menus.thinking.render(t, this.thinkingLevel, thinking, (value, inner) => this.choose("thinkingLevel", value, inner)))
      .child(actionButton(t, "stats-refresh", "Refresh", (inner) => void this.load(inner), "Refresh report"));
  }

  cards(t) {
    const totals = this.report?.totals;
    const cost = totals?.cost;
    const coverage = !cost || cost.totalCount === 0
      ? ""
      : cost.status === "reported"
        ? " · 100% coverage"
        : ` · ${cost.reportedCount} of ${cost.totalCount} records reported`;
    return h_flex()
      .id("stats-cards")
      .w_full()
      .h(160)
      .flex_none()
      .gap(12)
      .child(this.card(t, "cost", "Reported cost", money(cost), `Pi-reported subtotal${coverage}`))
      .child(this.card(t, "tokens", "Tokens", tokens(totals?.totalTokens), "Input, output and cache"))
      .child(this.card(t, "sessions", "Sessions", String(totals?.sessions ?? 0), "Selected period"));
  }

  breakdown(t, cx) {
    const rows = this.rows();
    const tabs = h_flex()
      .id("stats-dimensions")
      .w_full()
      .gap(7)
      .pb(12)
      .mb(12)
      .border_b(1)
      .border_color(t.border)
      .children(DIMENSIONS.map((dimension, index) => {
        const selected = this.dimension === dimension.value;
        return Button.new(`stats-dim-${dimension.value}`)
          .h(28)
          .px(10)
          .flex_none()
          .rounded(6)
          .selected(selected)
          .bg(selected ? t.selection : t.background)
          .text_color(selected ? t.foreground : t.muted)
          .border(1)
          .border_color(selected ? t.accent : t.input)
          .text_size(12)
          .accessibility_label(dimension.label)
          .tab_stop(true)
          .set_position(index + 1, DIMENSIONS.length)
          .hover((style) => style.text_color(t.foreground))
          .focus((style) => style.border_color(t.accent))
          .on_click((_event, inner) => this.selectDimension(dimension.value, inner))
          .child(dimension.label);
      }));
    const list = v_flex()
      .id("stats-breakdown-list")
      .flex_1()
      .min_w(0)
      .children(rows.map((row) => {
        const selected = this.selected?.key === row.key;
        return Button.new(`stats-row-${this.dimension}-${row.key}`)
          .w_full()
          .h(42)
          .px(10)
          .items_center()
          .justify_between()
          .rounded(6)
          .bg(selected ? t.selected : t.background)
          .text_color(t.foreground)
          .text_size(13)
          .accessibility_label(`${row.label}, ${money(row.cost)}`)
          .tab_stop(true)
          .hover((style) => style.bg(t.hover))
          .focus((style) => style.border(1).border_color(t.accent))
          .on_click((_event, inner) => this.selectRow(row, inner))
          .child(div().truncate().child(row.label))
          .child(div().text_size(12).child(money(row.cost)));
      }));
    const panel = v_flex()
      .id("stats-breakdown")
      .flex_1()
      .min_w(0)
      .p(18)
      .rounded(9)
      .border(1)
      .border_color(t.border)
      .bg(t.popover)
      .child(div().font_semibold().text_size(13).child("Breakdown"))
      .child(tabs)
      .child(list);
    return panel;
  }

  detailView(t) {
    const selected = this.selected;
    if (!selected) return div();
    const report = this.detail;
    const identityLabel = (source) => ({
      host: "host",
      "configured-local": "configured local",
      "persistent-local": "local pseudonym",
      service: "service",
    })[source] ?? source;
    const users = report?.identities?.length
      ? report.identities.map((identity) => `${identity.userId} (${identityLabel(identity.identitySource)})`)
      : (selected.users ?? []).map((userId) => `${userId} (source unavailable)`);
    const models = report?.byModel ?? [];
    return v_flex()
      .id("stats-detail")
      .w(360)
      .flex_none()
      .min_h(0)
      .p(18)
      .gap(8)
      .rounded(9)
      .border(1)
      .border_color(t.accent)
      .bg(t.chrome)
      .child(
        h_flex()
          .w_full()
          .items_center()
          .justify_between()
          .child(div().font_semibold().text_size(13).truncate().child(selected.label))
          .child(actionButton(t, "stats-detail-close", "×", (inner) => {
            this.selected = null;
            this.detail = null;
            inner.notify();
          }, "Close detail")),
      )
      .child(div().text_size(11).text_color(t.muted).child(`Reported cost · ${money(selected.cost)}`))
      .children(models.map((row) => h_flex().w_full().justify_between().py(8).border_b(1).border_color(t.border)
        .child(div().text_size(12).truncate().child(row.label))
        .child(div().text_size(12).child(money(row.cost)))))
      .when(models.length === 0, (el) => el.child(div().text_size(11).text_color(t.muted).child("No model detail in this slice.")))
      .child(div().pt(8).text_size(11).text_color(t.muted).child(`Users: ${users.length > 0 ? users.join(", ") : "None"}`));
  }

  notice(t, title, body) {
    return v_flex()
      .id("stats-empty")
      .flex_1()
      .min_h(0)
      .items_center()
      .justify_center()
      .gap(8)
      .rounded(9)
      .border(1)
      .border_color(t.border)
      .bg(t.popover)
      .child(div().font_semibold().text_size(17).child(title))
      .child(div().text_size(12).text_color(t.muted).child(body));
  }

  renderBar(cx) {
    const t = theme();
    const selected = panes().some((pane) => pane.mod === MOD && pane.focused);
    return h_flex()
      .id("stats-bar")
      .size_full()
      .min_w(0)
      .items_center()
      .bg(t.chrome)
      .border_b(1)
      .border_color(t.border)
      .on_mouse_down("left", (_event, inner) => inner.stop_propagation())
      .child(
        h_flex()
          .id("stats-open")
          .h(26)
          .px(9)
          .gap(6)
          .items_center()
          .rounded(6)
          .min_w(0)
          .bg(selected ? t.selected : t.chrome)
          .text_color(selected ? t.foreground : t.muted)
          .text_size(12)
          .hover((style) => style.bg(t.hover).text_color(t.foreground))
          .focus((style) => style.border(1).border_color(t.accent))
          .accessibility_label("Open Stats")
          .on_mouse_down("left", (_event, inner) => inner.stop_propagation())
          .on_click(() => run("tab.new", { name: "Stats", mod: MOD, props: { slot: "page" }, focus: true }))
          .child(svg(`mods/${MOD}/stats.svg`).size(14))
          .child(div().min_w(0).truncate().child("Stats")),
      );
  }

  render(cx) {
    if (this.slot === "bar") return this.renderBar(cx);
    const t = theme();
    const body = (() => {
      if (this.loading && !this.report) return this.notice(t, "Loading Stats…", "Reading the selected report from the local host.");
      if (this.disabled) return this.notice(t, "Stats collection is disabled", "Enable Pi Stats to record and display new usage.");
      if (this.error) return this.notice(t, "Stats could not load", this.error);
      const totals = this.report?.totals;
      if (!totals || totals.events === 0) {
        const filtered = Object.values(this.filters()).some(Boolean);
        return filtered
          ? this.notice(t, "No matching usage", "Widen the selectors to include recorded events.")
          : this.notice(t, "No usage yet", "Statistics appear as new usage is recorded after enablement.");
      }
      const cost = totals.cost;
      const content = h_flex()
        .id("stats-content")
        .w_full()
        .h(300)
        .flex_none()
        .items_start()
        .gap(12)
        .child(this.breakdown(t, cx))
        .when(Boolean(this.selected), (el) => el.child(this.detailView(t)));
      return v_flex()
        .id("stats-body")
        .w_full()
        .flex_1()
        .min_h(0)
        .justify_start()
        .gap(12)
        .child(this.cards(t))
        .child(content)
        .when(cost?.status === "partial", (el) => el.child(
          div().id("stats-partial").p(12).rounded(7).border(1).border_color(t.ansi3).bg(t.chrome)
            .text_size(12).text_color(t.foreground)
            .child("Some costs unavailable · reported subtotal only"),
        ))
        .when(cost?.status === "unavailable", (el) => el.child(
          div().id("stats-unavailable").p(12).rounded(7).border(1).border_color(t.border).bg(t.chrome)
            .text_size(12).text_color(t.muted)
            .child("Costs unavailable · token counts are still reported"),
        ));
    })();
    return v_flex()
      .id("stats-page")
      .relative()
      .h_full()
      .w_full()
      .flex_1()
      .min_h(0)
      .min_w(0)
      .p(24)
      .justify_start()
      .bg(t.background)
      .text_color(t.foreground)
      .text_size(13)
      .track_focus(this.handle)
      .on_key_down((event, inner) => {
        if (event.key === "escape" && this.selected) {
          this.selected = null;
          this.detail = null;
          inner.notify();
          inner.stop_propagation();
        }
      })
      .child(this.selectorRow(t, cx))
      .child(body)
      .child(div().id("stats-foot").pt(10).text_size(11).text_color(t.muted)
        .child("Stats collects from enablement onward · Pi-reported cost only"))
      // Popup content is rendered in a deferred layer above this page. Catch
      // presses elsewhere on the page without covering the open options.
      .when(Object.values(this.menus).some((menu) => menu.open), (page) => page.child(
        div().id("stats-dropdown-backdrop").absolute().inset_0()
          .on_mouse_down("left", (_event, inner) => {
            for (const menu of Object.values(this.menus)) menu.open = false;
            inner.notify();
          }),
      ));
  }
}
