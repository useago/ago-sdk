import { describe, expect, it } from "vitest";
import type { TicketField, TicketForm } from "../src/client/types";
import { availableOptions, pruneCustomFields, visibleCustomFields } from "../src/widget/ticketFormFields";
import { computeTicketFormErrors, createTicketFormState, createTicketFormView } from "../src/widget/renderTicketForm";
import { DEFAULT_TOOL_CALL_FORM_LABELS as labels } from "../src/widget/toolCallLabels";

function field(id: string, extra: Partial<TicketField> = {}): TicketField {
  return { id, title: id, required: false, hidden: false, position: 0, options: [], ...extra };
}
function form(fields: TicketField[]): TicketForm {
  return { id: "support", mode: "form", showSubject: false, showBody: false, showTypology: false, showPriority: false, fields };
}
const option = (value: string, extra = {}) => ({ id: value, value, default: false, messageType: "info" as const, ...extra });

describe("ticket form questions", () => {
  it("accepts UUID parents, multiple values and the legacy comma-separated format outside Mirakl", () => {
    const f = form([
      field("uuid", { externalId: "category" }),
      field("child", { conditionalFieldId: "uuid", conditionalFieldValue: "app, api" }),
    ]);
    expect(visibleCustomFields(f, { category: "api" }).map(f => f.id)).toEqual(["uuid", "child"]);
    expect(visibleCustomFields(f, { category: "other" }).map(f => f.id)).toEqual(["uuid"]);
    f.fields[1].conditionalFieldValues = ["other"];
    expect(visibleCustomFields(f, { category: "api" }).map(f => f.id)).toEqual(["uuid"]);
    expect(visibleCustomFields(f, { category: "other" }).map(f => f.id)).toEqual(["uuid", "child"]);
  });

  it("skips hidden, inactive and inapplicable predecessors, and respects alwaysVisible", () => {
    const f = form([
      field("hidden", { hidden: true }),
      field("inactive", { active: false }),
      field("parent"),
      field("conditional", { conditionalFieldId: "parent", conditionalFieldValues: ["yes"] }),
      field("next"),
      field("always", { alwaysVisible: true }),
    ]);
    expect(visibleCustomFields(f, { parent: "no" }).map(f => f.id)).toEqual(["parent", "next", "always"]);
  });

  it("clears nested branch values but preserves unconditional hidden defaults", () => {
    const f = form([
      field("parent"),
      field("child", { conditionalFieldId: "parent", conditionalFieldValues: ["yes"] }),
      field("grandchild", { conditionalFieldId: "child", conditionalFieldValues: ["yes"] }),
      field("internal", { hidden: true }),
    ]);
    const values = { parent: "no", child: "yes", grandchild: "stale", internal: "default" };
    expect(visibleCustomFields(f, values).map(f => f.id)).toEqual(["parent"]);
    pruneCustomFields(f, values);
    expect(values).toEqual({ parent: "no", internal: "default" });
  });

  it("drops a whole branch when its request type changes, even for required fields", () => {
    const f = form([
      field("incident", { conditionalTypologies: ["Incident"], required: true }),
      field("details", { conditionalFieldId: "incident", conditionalFieldValues: ["yes"], required: true }),
    ]);
    const state = createTicketFormState({ typology: "Incident" }, f, "");
    state.customFields = { incident: "yes", details: "Lost" };
    expect(visibleCustomFields(f, state.customFields, "Incident")).toHaveLength(2);
    state.ticket.typology = "Question";
    expect(visibleCustomFields(f, state.customFields, "Question")).toHaveLength(0);
    pruneCustomFields(f, state.customFields, "Question");
    expect(state.customFields).toEqual({});
    expect(computeTicketFormErrors(f, state, labels, false)).toEqual({});
  });

  it("validates calendar dates, including prefilled dates that the browser cannot display", () => {
    const f = form([field("when", { type: "date", required: true, regexpForValidation: "^[0-9]{2}/[0-9]{2}/[0-9]{4}$" })]);
    const state = createTicketFormState({ custom_fields: { when: "2025-02-29" } }, f, "");
    expect(computeTicketFormErrors(f, state, labels, false).when).toBeTruthy();
    state.customFields.when = "2024-02-29";
    expect(computeTicketFormErrors(f, state, labels, false)).toEqual({});
  });

  it.each([
    ["fr", "02/03/2026", "2026-03-02"],
    ["en-US", "02/03/2026", "2026-02-03"],
    ["fr", "03/25/2026", "2026-03-25"],
    ["fr", "25032026", "2026-03-25"],
    ["en", "2026-03-25T10:00:00", "2026-03-25"],
  ])("normalizes prefilled dates in %s (%s)", (language, when, iso) => {
    const f = form([field("when", { type: "date" })]);
    const state = createTicketFormState({ custom_fields: { when } }, f, "", language);
    expect(state.customFields.when).toBe(iso);
  });

  it("keeps configured date options in their original format", () => {
    const when = "25/03/2026";
    const f = form([field("when", { type: "date", required: true, options: [option(when)] })]);
    const state = createTicketFormState({ custom_fields: { when } }, f, "", "fr");
    expect(state.customFields.when).toBe(when);
    expect(computeTicketFormErrors(f, state, labels, false)).toEqual({});
  });

  it("handles cycles without exposing their fields or crashing", () => {
    const f = form([
      field("a", { conditionalFieldId: "b", conditionalFieldValues: ["yes"] }),
      field("b", { conditionalFieldId: "a", conditionalFieldValues: ["yes"] }),
    ]);
    const values = { a: "yes", b: "yes" };
    expect(visibleCustomFields(f, values)).toEqual([]);
    pruneCustomFields(f, values);
    expect(values).toEqual({});
  });

  it("filters options and removes an invalid selection plus its descendants", () => {
    const f = form([
      field("region"),
      field("city", { options: [
        option("Paris", { conditionalFieldId: "region", conditionalFieldValues: ["FR", "EU"], position: 2 }),
        option("Berlin", { conditionalFieldId: "region", conditionalFieldValues: ["DE", "EU"], position: 1 }),
      ] }),
      field("address", { conditionalFieldId: "city", conditionalFieldValues: ["Paris"] }),
    ]);
    expect(availableOptions(f, f.fields[1], { region: "EU" }).map(o => o.value)).toEqual(["Berlin", "Paris"]);
    const values = { region: "DE", city: "Paris", address: "stale" };
    pruneCustomFields(f, values);
    expect(values).toEqual({ region: "DE" });
  });

  it("validates all applicable required questions and regex patterns, including unrevealed fields", () => {
    const f = form([
      field("first", { required: true }),
      field("second", { required: true }),
      field("code", { regexpForValidation: "^[0-9]{3}$", alwaysVisible: true }),
      field("conditional", { required: true, conditionalFieldId: "first", conditionalFieldValues: ["yes"] }),
      field("invalidPattern", { regexpForValidation: "[" }),
    ]);
    const state = createTicketFormState(undefined, f, "");
    state.customFields = { code: "abc", invalidPattern: "test" };
    expect(computeTicketFormErrors(f, state, labels, false)).toEqual({
      first: "first is required.", second: "second is required.", code: "code has an invalid format.",
    });
  });

  it.each(["Priority", "Priorité"])("restricts only native priority while custom %s stays visible and required", (title) => {
    const f = { ...form([field("custom-priority", { title, required: true })]), showPriority: true, priorityTypologies: ["Incident"] };
    const state = createTicketFormState({ priority: "", typology: "Question" }, f, "");
    const view = createTicketFormView({ state, ticketForm: f, labels, requireEmail: false, allowFiles: false,
      createTicket: async () => ({ id: "ticket" }), onCreated: () => {} });
    expect(view.el.querySelector("#ago-ticket-priority")).toBeNull();
    expect(view.el.querySelector("#ago-ticket-field-custom-priority")).not.toBeNull();
    expect(computeTicketFormErrors(f, state, labels, false)).toEqual({ "custom-priority": `${title} is required.` });
    state.ticket.typology = "Incident";
    expect(Object.keys(computeTicketFormErrors(f, state, labels, false))).toEqual(["priority", "custom-priority"]);
    state.ticket.priority = "Normal";
    state.customFields["custom-priority"] = "high";
    state.ticket.typology = "Question";
    pruneCustomFields(f, state.customFields, state.ticket.typology);
    expect(state.customFields).toEqual({ "custom-priority": "high" });
    expect(computeTicketFormErrors(f, state, labels, false)).toEqual({});
  });

  it("renders groups in order and keeps an empty conditional select as a select", () => {
    const f = form([field("region"), field("city", { alwaysVisible: true, options: [
      option("Paris", { group: "France", position: 2, conditionalFieldId: "region", conditionalFieldValues: ["EU"] }),
      option("Lyon", { group: "France", position: 1, conditionalFieldId: "region", conditionalFieldValues: ["EU"] }),
      option("Hidden", { noDisplay: true }),
    ] })]);
    const state = createTicketFormState(undefined, f, "");
    state.customFields.region = "EU";
    const view = createTicketFormView({ state, ticketForm: f, labels, requireEmail: false, allowFiles: false,
      createTicket: async () => ({ id: "ticket" }), onCreated: () => {} });
    expect(view.el.querySelector("optgroup")?.label).toBe("France");
    expect([...view.el.querySelectorAll("optgroup option")].map(o => o.textContent)).toEqual(["Lyon", "Paris"]);
    state.customFields.region = "US";
    view.rebuild();
    const select = view.el.querySelector<HTMLSelectElement>("#ago-ticket-field-city")!;
    expect(select.tagName).toBe("SELECT");
    expect(select.options).toHaveLength(1);
  });
});
