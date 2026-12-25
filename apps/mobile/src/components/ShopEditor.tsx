import { View, Text, Pressable, TextInput } from "react-native";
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
  <View
    style={{
      gap: 12,
      padding: 12,
      backgroundColor: "white",
      borderColor: "#dbe5e2",
      borderWidth: 1,
      borderRadius: 16,
    }}
  >
    {children}
  </View>
);
const Line = ({ children }: Children) => (
  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
    {children}
  </View>
);
const Heading = ({ text }: { text: string }) => (
  <Text style={{ fontSize: 18, fontWeight: "800", color: "#102445" }}>
    {text}
  </Text>
);
const Note = ({ text }: { text: string }) => (
  <Text
    accessibilityLiveRegion="polite"
    style={{ color: "#445368", lineHeight: 20 }}
  >
    {text}
  </Text>
);
const Action = ({ text, active, run }: ActionProps) => (
  <Pressable
    accessibilityRole="button"
    onPress={run}
    style={{
      backgroundColor: active ? "#086447" : "#eef3f6",
      padding: 11,
      borderRadius: 10,
    }}
  >
    <Text style={{ fontWeight: "700", color: active ? "white" : "#102445" }}>
      {text}
    </Text>
  </Pressable>
);
const Field = ({ label, value, edit }: FieldProps) => (
  <View style={{ gap: 5 }}>
    <Note text={label} />
    <TextInput
      accessibilityLabel={label}
      value={value}
      onChangeText={edit}
      style={{
        borderRadius: 10,
        borderColor: "#b4c4c2",
        borderWidth: 1,
        padding: 10,
        color: "#102445",
      }}
    />
  </View>
);
function Sources({ options, value, edit }: SourceProps) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Action
        text={
          "Product group · " +
          (options.find((o) => o.id === value)?.name ?? "Select")
        }
        run={() => setOpen(!open)}
      />
      {open && (
        <Line>
          {options.map((o) => (
            <Action
              key={o.id}
              text={o.name}
              active={value === o.id}
              run={() => {
                edit(o.id);
                setOpen(false);
              }}
            />
          ))}
        </Line>
      )}
    </View>
  );
}
