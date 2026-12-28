import { useEffect, useMemo, useState } from "react";
import cinzelUrl from "../../fonts/cinzel/Cinzel.ttf?url";
import {
  BASE_HEIGHT,
  BASE_PRESETS,
  CENTRE_ON,
  DEFAULT_SIZES,
  PRESET_IDS,
  RIM_INSET,
  type BaseProfile,
  type CentreOn,   type NameplateSizes,
  type PresetId,
} from "../../src/nameplate";
import { stlFileName } from "../../src/stl";
import { NumberField } from "./NumberField";
import { Preview } from "./Preview";
import { madeWithCustomFont, settingsFromQuery, settingsToQuery, settingsToRequest, type Settings } from "./settings";
import { useNameplate } from "./useNameplate";

const ROUND_FIELDS: [keyof BaseProfile, string][] = [["bottomDiameter", "Bottom diameter"]];
// An oval base is measured along its axes: the diameter is along the long one.
const OVAL_FIELDS: [keyof BaseProfile, string][] = [
  ["bottomDiameter", "Bottom length"],
  ["bottomWidth", "Bottom width"],
];
const AXIS_LABELS: Record<CentreOn, string> = {
  "short-axis": "Short axis, the middle of a long side",
  "long-axis": "Long axis, an end",
};
const SIZE_FIELDS: [keyof NameplateSizes, string][] = [
  ["stripHeight", "Strip height"],
  ["capHeight", "Cap height"],
  ["backing", "Backing"],
  ["relief", "Relief"],
  ["endPadding", "End padding"],
];

/** Sets or, for undefined, removes one key. */
const withValue = <K extends string>(values: Partial<Record<K, number>>, key: K, value: number | undefined) => {
  const { [key]: _, ...rest } = values;
  return (value === undefined ? rest : { ...rest, [key]: value }) as Partial<Record<K, number>>;
};

const presetLabel = (id: PresetId) => {
  const { bottomDiameter, bottomWidth } = BASE_PRESETS[id];
  return bottomWidth === undefined ? `${bottomDiameter} mm` : `${bottomDiameter} × ${bottomWidth} mm oval`;
};

/** What a preset gives for a dimension; a round base's width is its diameter. */
const presetValue = (id: PresetId, field: keyof BaseProfile) =>
  BASE_PRESETS[id][field] ?? BASE_PRESETS[id].bottomDiameter;

const loadCinzel = () => fetch(cinzelUrl).then((response) => response.arrayBuffer());

export function App() {
  const [settings, setSettings] = useState<Settings>(() => settingsFromQuery(window.location.search));
  const [cinzel, setCinzel] = useState<ArrayBuffer>();
  // The user's own font, by file name; it never leaves the browser. Without one, the plate is in Cinzel.
  const [uploaded, setUploaded] = useState<{ name: string; bytes: ArrayBuffer }>();
  // Shown for the opened link until the user picks a font of their own.
  const [customFontNote, setCustomFontNote] = useState(() => madeWithCustomFont(window.location.search));

  useEffect(() => {
    loadCinzel().then(setCinzel);
  }, []);

  useEffect(() => {
    window.history.replaceState(null, "", settingsToQuery(settings, uploaded !== undefined));
  }, [settings, uploaded]);

  const font = uploaded?.bytes ?? cinzel;
  const request = useMemo(() => (font ? settingsToRequest(settings, font) : undefined), [settings, font]);
  const { plate, refusal, failure, builtFor } = useNameplate(request);
  // Only offer a plate built from the settings as they are now, never one still being replaced.
  const downloadable =
    plate && !refusal && !failure && request && builtFor === request ? { stl: plate.stl, name: request.name } : undefined;
  const base = { ...BASE_PRESETS[settings.preset], ...settings.measured };
  const measuredFields = base.bottomWidth === undefined ? ROUND_FIELDS : OVAL_FIELDS;
  const update = (change: (current: Settings) => Partial<Settings>) =>
    setSettings((current) => ({ ...current, ...change(current) }));

  // A custom base starts from the size picked before it if that has the same shape, else from a common one.
  // Any new choice drops the measurements.
  const chooseBase = (value: string) =>
    update(({ preset }) => {
      if (value !== "custom-round" && value !== "custom-oval") {
        return { preset: value as PresetId, custom: false, measured: {} };
      }
      const oval = value === "custom-oval";
      const sameShape = (BASE_PRESETS[preset].bottomWidth !== undefined) === oval;
      return { preset: sameShape ? preset : oval ? "75x42" : "32", custom: true, measured: {} };
    });

  const chooseFont = async (file: File | undefined) => {
    if (!file) return;
    setUploaded({ name: file.name, bytes: await file.arrayBuffer() });
    setCustomFontNote(false);
  };

  const download = () => {
    if (!downloadable) return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([downloadable.stl as BlobPart], { type: "model/stl" }));
    link.download = stlFileName(downloadable.name);
    link.click();
    URL.revokeObjectURL(link.href);
  };

  return (
    <main className="app">
      <form className="settings" onSubmit={(event) => event.preventDefault()}>
        <h1>Warhammer Nameplates</h1>
        <p className="intro">A nameplate for the rim of a round or oval base, ready to print.</p>

        <div className="field">
          <label htmlFor="name">Name</label>
          <input id="name" value={settings.name} onChange={(event) => update(() => ({ name: event.target.value }))} />
        </div>
        <div className="field">
          <label htmlFor="base">Base</label>
          <select
            id="base"
            value={settings.custom ? (base.bottomWidth === undefined ? "custom-round" : "custom-oval") : settings.preset}
            onChange={(event) => chooseBase(event.target.value)}
          >
            {PRESET_IDS.map((id) => (
              <option key={id} value={id}>
                {presetLabel(id)}
              </option>
            ))}
            <option value="custom-round">Custom round</option>
            <option value="custom-oval">Custom oval</option>
          </select>
        </div>
        {base.bottomWidth !== undefined && (
          <div className="field">
            <label htmlFor="centre-on">Centre the plate on</label>
            <select
              id="centre-on"
              value={settings.centreOn}
              onChange={(event) => update(() => ({ centreOn: event.target.value as CentreOn }))}
            >
              {CENTRE_ON.map((axis) => (
                <option key={axis} value={axis}>
                  {AXIS_LABELS[axis]}
                </option>
              ))}
            </select>
          </div>
        )}

        {settings.custom && (
          <fieldset key={`${settings.preset}-${base.bottomWidth === undefined ? "round" : "oval"}`}>
            <legend>Measured base</legend>
            <p className="hint">
              Measure the bottom of your base with calipers for a tight fit. Every base is {BASE_HEIGHT} mm tall, with a
              top {2 * RIM_INSET} mm across less than its bottom.
              {base.bottomWidth !== undefined && " Lengths are along the long axis, widths along the short one."}
            </p>
            {measuredFields.map(([field, label]) => (
              <NumberField
                key={field}
                id={field}
                label={label}
                value={settings.measured[field]}
                fallback={presetValue(settings.preset, field)}
                onChange={(value) => update((current) => ({ measured: withValue(current.measured, field, value) }))}
              />
            ))}
          </fieldset>
        )}

        <fieldset>
          <legend>Plate</legend>
          <p className="hint">Heights are measured along the rim's slope. Empty fields use the default shown.</p>
          {SIZE_FIELDS.map(([field, label]) => (
            <NumberField
              key={field}
              id={field}
              label={label}
              value={settings.sizes[field]}
              fallback={DEFAULT_SIZES[field]}
              onChange={(value) => update((current) => ({ sizes: withValue(current.sizes, field, value) }))}
            />
          ))}
        </fieldset>

        <fieldset>
          <legend>Font</legend>
          <p className="hint">{uploaded ? `Using ${uploaded.name}. It stays in your browser.` : "Using Cinzel."}</p>
          {customFontNote && (
            <p className="note" role="note">
              This link was made with a custom font, which links can't include, so it's shown in Cinzel.
            </p>
          )}
          <div className="field">
            <label htmlFor="font">Your own font (TTF/OTF)</label>
            <input
              id="font"
              type="file"
              accept=".ttf,.otf,font/ttf,font/otf"
              onChange={(event) => chooseFont(event.target.files?.[0])}
            />
          </div>
          {uploaded && (
            <button type="button" className="secondary" onClick={() => setUploaded(undefined)}>
              Use Cinzel
            </button>
          )}
        </fieldset>

        <button type="button" onClick={download} disabled={!downloadable}>
          Download STL
        </button>
      </form>

      <section className="preview" aria-label="Preview">
        <Preview
          mesh={refusal || failure ? undefined : plate?.mesh}
          base={base}
          centreOn={settings.centreOn}
          preset={settings.preset}
        />
        {failure ? (
          <p role="alert" className="refusal">
            Couldn't build the nameplate: {failure}
          </p>
        ) : refusal ? (
          <p role="alert" className="refusal">
            {refusal.error.message}
          </p>
        ) : (
          <output role="status" className="report">
            {plate && `${plate.report.length.toFixed(1)} mm long, ${plate.report.arcDegrees.toFixed(1)}° of rim`}
          </output>
        )}
      </section>
    </main>
  );
}
