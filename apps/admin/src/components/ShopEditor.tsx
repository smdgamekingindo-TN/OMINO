"use client";
import { useEffect, useState } from "react";
import {
  localEnd,
  parseEnd,
  moveRow,
  shopSchema,
  type Shop,
  type ShopEditorData,
} from "@omino/shared";
import { API_URL } from "@/lib/api";

function draft(data: ShopEditorData) {
  return {
    ...data.shop,
    sections: data.shop.sections.map((s) => ({
      ...s,
      end: localEnd(s.endsAt),
    })),
  };
}

export function ShopEditor({ token }: { token: string }) {
  const [data, setData] = useState<ShopEditorData>();
  const [shop, setShop] = useState<ReturnType<typeof draft>>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let current = true;
    setData(undefined);
    setMessage("Loading shop…");
    fetch(API_URL + "/admin/shop", {
      headers: { Authorization: "Bearer " + token },
    })
      .then(async (r) => {
        if (!r.ok)
          throw Error(
            "Could not load shop settings. Check your admin session.",
          );
        const result: ShopEditorData = await r.json();
        if (current) {
          setShop(draft(result));
          setData(result);
          setMessage("");
        }
      })
      .catch((e) => {
        if (current) setMessage(e.message);
      });
    return () => {
      current = false;
    };
  }, [token, reload]);

  const refresh = (
    <Action text="Reload saved settings" run={() => setReload((v) => v + 1)} />
  );
  if (!data || !shop)
    return (
      <Panel>
        <Note text={message} />
        {refresh}
      </Panel>
    );
  const { sections, filters } = shop;
  function update(patch: Partial<ReturnType<typeof draft>>) {
    setShop((s) => s && { ...s, ...patch });
    setMessage("Unpublished changes");
  }
  async function publish() {
    if (!data || !shop || busy) return;
    setBusy(true);
    try {
      const parsed = shopSchema.safeParse({
        ...shop,
        sections: sections.map((s) => ({ ...s, endsAt: parseEnd(s.end) })),
      });
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw Error(issue.path.join(" ") + " " + issue.message);
      }
      const response = await fetch(API_URL + "/admin/shop", {
        method: "PUT",
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ revision: data.revision, shop: parsed.data }),
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "Publish failed");
      setData(result);
      setShop(draft(result));
      setMessage(
        "Published. Customers see these changes when they reload the shop.",
      );
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Publish failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel>
      <Heading text="Shop homepage" />
      <Note text="Choose which product sections appear and in what order. Empty, hidden and expired sections stay off the homepage." />
      {busy ? (
        <Note text="Publishing…" />
      ) : (
        <>
          <Line>
            <Action
              text="Combos"
              active={shop.showCombos}
              run={() => update({ showCombos: !shop.showCombos })}
            />
            <Action
              text="Buy again"
              active={shop.showBuyAgain}
              run={() => update({ showBuyAgain: !shop.showBuyAgain })}
            />
          </Line>
          <Heading text="Section headers & timers" />
          <Note text="End times use India time (24 hours). Leave blank for no countdown. This does not change prices." />
          {sections.map((s, i) => {
            const edit = (patch: Partial<typeof s>) =>
              update({
                sections: sections.map((row, j) =>
                  i === j ? { ...row, ...patch } : row,
                ),
              });
            return (
              <Panel key={i}>
                <Line>
                  <Action
                    text={s.enabled ? "Visible" : "Hidden"}
                    active={s.enabled}
                    run={() => edit({ enabled: !s.enabled })}
                  />
                  {i > 0 && (
                    <Action
                      text="Move up"
                      run={() => update({ sections: moveRow(sections, i, -1) })}
                    />
                  )}
                  {i < sections.length - 1 && (
                    <Action
                      text="Move down"
                      run={() => update({ sections: moveRow(sections, i, 1) })}
                    />
                  )}
                  <Action
                    text="Remove"
                    run={() =>
                      update({ sections: sections.filter((_, j) => j !== i) })
                    }
                  />
                </Line>
                <Field
                  label="Section title"
                  value={s.title}
                  edit={(title) => edit({ title })}
                />
                <Sources
                  options={data.sources}
                  value={s.source}
                  edit={(source) => edit({ source })}
                />
                <Field
                  label="Ends at (IST) · YYYY-MM-DD HH:mm"
                  value={s.end}
                  edit={(end) => edit({ end })}
                  date
                />
                {s.end !== "" && (
                  <Action text="Clear timer" run={() => edit({ end: "" })} />
                )}
              </Panel>
            );
          })}
          {sections.length < 20 && (
            <Action
              text="+ Add section"
              run={() =>
                update({
                  sections: [
                    ...sections,
                    {
                      title: "",
                      source: "best",
                      enabled: true,
                      end: "",
                      endsAt: null,
                    },
                  ],
                })
              }
            />
          )}
          <Heading text="Quick filters" />
          <Note text="Add All to reset filters, a maximum price in rupees, or a minimum discount. Remove every button to hide the row." />
          {filters.map((f, i) => {
            const edit = (patch: Partial<typeof f>) =>
              update({
                filters: filters.map((row, j) =>
                  i === j ? { ...row, ...patch } : row,
                ),
              });
            return (
              <Panel key={i}>
                <Field
                  label="Button label"
                  value={f.label}
                  edit={(label) => edit({ label })}
                />
                <Line>
                  {(
                    [
                      "all",
                      "price",
                      "discount",
                    ] as Shop["filters"][number]["kind"][]
                  ).map((kind) => (
                    <Action
                      key={kind}
                      text={
                        kind === "all"
                          ? "All"
                          : kind === "price"
                            ? "Max price"
                            : "Min discount"
                      }
                      active={f.kind === kind}
                      run={() => edit({ kind })}
                    />
                  ))}
                </Line>
                {f.kind !== "all" && (
                  <Field
                    label={
                      f.kind === "price"
                        ? "Maximum price (₹)"
                        : "Minimum discount (%)"
                    }
                    value={String(f.value || "")}
                    edit={(v) => {
                      if (/^\d{0,7}$/.test(v)) edit({ value: Number(v) });
                    }}
                  />
                )}
                <Line>
                  {i > 0 && (
                    <Action
                      text="Move up"
                      run={() => update({ filters: moveRow(filters, i, -1) })}
                    />
                  )}
                  {i < filters.length - 1 && (
                    <Action
                      text="Move down"
                      run={() => update({ filters: moveRow(filters, i, 1) })}
                    />
                  )}
                  <Action
                    text="Remove"
                    run={() =>
                      update({ filters: filters.filter((_, j) => j !== i) })
                    }
                  />
                </Line>
              </Panel>
            );
          })}
          {filters.length < 12 && (
            <Action
              text="+ Add filter"
              run={() =>
                update({
                  filters: [
                    ...filters,
                    filters.length
                      ? { kind: "price", label: "", value: 99 }
                      : { kind: "all", label: "All", value: 0 },
                  ],
                })
              }
            />
          )}
          <Line>
            <Action text="Publish shop" active run={publish} />
            {refresh}
          </Line>
          <Note text={message} />
        </>
      )}
    </Panel>
  );
}

type Children = { children: React.ReactNode };
type ActionProps = { text: string; active?: boolean; run: () => void };
type FieldProps = {
  label: string;
  value: string;
  edit: (value: string) => void;
  date?: boolean;
};
type SourceProps = Omit<FieldProps, "label"> & {
  options: ShopEditorData["sources"];
};
const Panel = ({ children }: Children) => (
  <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
    {children}
  </div>
);
const Line = ({ children }: Children) => (
  <div className="flex flex-wrap gap-2">{children}</div>
);
const Heading = ({ text }: { text: string }) => (
  <h3 className="text-lg font-bold text-slate-900">{text}</h3>
);
const Note = ({ text }: { text: string }) => (
  <p role="status" className="text-sm text-slate-600">
    {text}
  </p>
);
const Action = ({ text, active, run }: ActionProps) => (
  <button
    type="button"
    onClick={run}
    className={
      "rounded-xl px-3 py-2 text-sm font-bold " +
      (active ? "bg-emerald-800 text-white" : "bg-slate-100 text-slate-800")
    }
  >
    {text}
  </button>
);
const Field = ({ label, value, edit, date }: FieldProps) => (
  <label className="block text-sm font-semibold">
    {label}
    <input
      className="mt-1 block w-full rounded-lg border p-2"
      type={date ? "datetime-local" : "text"}
      value={date ? value.replace(" ", "T") : value}
      onChange={(e) =>
        edit(date ? e.target.value.replace("T", " ") : e.target.value)
      }
    />
  </label>
);
const Sources = ({ options, value, edit }: SourceProps) => (
  <label className="block text-sm font-semibold">
    Product group
    <select
      className="mt-1 block w-full rounded-lg border p-2"
      value={value}
      onChange={(e) => edit(e.target.value)}
    >
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </select>
  </label>
);
