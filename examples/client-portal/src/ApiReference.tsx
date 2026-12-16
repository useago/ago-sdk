import { t } from "./locale";
import { Markdown } from "./Content";

type RecordValue = Record<string, unknown>;

function record(value: unknown): RecordValue {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as RecordValue)
    : {};
}

function text(value: unknown) {
  return typeof value === "string" ? value : "";
}

function Description({ value }: { value: unknown }) {
  return text(value) ? <Markdown content={text(value)} /> : null;
}

function resolve(
  value: unknown,
  spec: RecordValue,
  seen = new Set<string>(),
): RecordValue {
  const schema = record(value);
  const ref = text(schema.$ref);
  if (!ref.startsWith("#/") || seen.has(ref) || seen.size >= 16) return schema;
  const target = ref
    .slice(2)
    .split("/")
    .reduce((data: unknown, key) => {
      const field = key.replace(/~1/g, "/").replace(/~0/g, "~");
      return Object.hasOwn(record(data), field)
        ? record(data)[field]
        : undefined;
    }, spec);
  if (!target) return schema;
  seen.add(ref);
  return resolve(target, spec, seen);
}

function properties(
  schema: RecordValue,
  spec: RecordValue,
  seen = new Set<RecordValue>(),
) {
  const fields = new Map<string, unknown>(),
    required = new Set<string>();
  function visit(part: RecordValue) {
    if (seen.has(part) || seen.size >= 64) return;
    seen.add(part);
    if (Array.isArray(part.allOf))
      for (const item of part.allOf) visit(resolve(item, spec));
    for (const [key, value] of Object.entries(record(part.properties)))
      fields.set(key, value);
    if (Array.isArray(part.required))
      for (const key of part.required) required.add(key);
  }
  visit(schema);
  return { fields: [...fields], required };
}
function Schema({
  value,
  spec,
  depth = 0,
}: {
  value: unknown;
  spec: RecordValue;
  depth?: number;
}) {
  const ref = text(record(value).$ref);
  const schema = resolve(value, spec);
  const { fields, required } = properties(schema, spec);
  const alternatives = schema.oneOf ?? schema.anyOf;
  const name =
    ref.split("/").at(-1) ||
    (Array.isArray(schema.type)
      ? schema.type.join(" | ")
      : text(schema.type)) ||
    (fields.length ? "object" : "");
  return (
    <>
      <code>
        {name}
        {text(schema.format) && " (" + text(schema.format) + ")"}
      </code>
      {Array.isArray(schema.enum) && (
        <span>
          {" "}
          · {schema.enum.map((item) => JSON.stringify(item)).join(", ")}
        </span>
      )}
      {depth < 5 &&
        Array.isArray(alternatives) &&
        alternatives.map((item, i) => (
          <span key={i}>
            {i > 0 ? " | " : ""}
            <Schema value={item} spec={spec} depth={depth + 1} />
          </span>
        ))}
      <Description value={schema.description} />
      {depth < 5 && !!schema.items && (
        <>
          {" "}
          <Schema value={schema.items} spec={spec} depth={depth + 1} />
        </>
      )}
      {depth < 5 && fields.length > 0 && (
        <details open={depth === 0}>
          <summary>
            {t("Propriétés (")}
            {fields.length})
          </summary>
          {fields.map(([key, item]) => (
            <div key={key} className="api-field">
              <strong>
                {key}
                {required.has(key) && " *"}
              </strong>{" "}
              <Schema value={item} spec={spec} depth={depth + 1} />
            </div>
          ))}
        </details>
      )}
    </>
  );
}

function Body({ value, spec }: { value: unknown; spec: RecordValue }) {
  const body = resolve(value, spec);
  return (
    <>
      <Description value={body.description} />
      {!!body.schema && <Schema value={body.schema} spec={spec} />}
      {Object.entries(record(body.content)).map(([format, media]) => (
        <div key={format}>
          <small>{format}</small>{" "}
          <Schema value={record(media).schema} spec={spec} />
        </div>
      ))}
    </>
  );
}

export function ApiReference({ content }: { content: string }) {
  let spec: RecordValue = {};
  try {
    spec = record(JSON.parse(content));
  } catch {
    return <p role="alert">{t("Cette référence API est illisible.")}</p>;
  }
  if (!spec.openapi && !spec.swagger && !spec.paths && !spec.webhooks)
    return <p role="alert">{t("Cette référence API est illisible.")}</p>;
  const info = record(spec.info);
  return (
    <div className="api-reference">
      <strong>
        {text(info.title)} {text(info.version)}
      </strong>
      <Description value={info.description} />
      {["paths", "webhooks"].map((section) =>
        Object.entries(record(spec[section])).map(([path, value]) => {
          const entry = record(value);
          return Object.entries(entry).map(([method, item]) => {
            if (
              !/^(get|post|put|delete|patch|head|options|trace)$/i.test(method)
            )
              return null;
            const operation = record(item);
            const params = [entry.parameters, operation.parameters].flatMap(
              (list) =>
                Array.isArray(list)
                  ? list.map((param) => resolve(param, spec))
                  : [],
            );
            const responses = Object.entries(record(operation.responses));
            return (
              <section key={section + path + method}>
                <div className="endpoint">
                  <b>{method.toUpperCase()}</b> <code>{path}</code>{" "}
                  {section === "webhooks" && "Webhook"}
                </div>
                <h2>
                  {text(operation.summary) ||
                    text(operation.operationId) ||
                    path}
                </h2>
                <Description value={operation.description} />
                {params.length > 0 && <h3>{t("Paramètres")}</h3>}
                {params.map((param, i) => (
                  <div key={i} className="api-field">
                    <strong>
                      {text(param.name) || text(param.$ref)}
                      {param.required === true && " *"}
                    </strong>{" "}
                    <small>{text(param.in)}</small>{" "}
                    <Schema
                      value={param.schema ?? { type: param.type }}
                      spec={spec}
                    />
                    <Description value={param.description} />
                  </div>
                ))}
                {!!operation.requestBody && (
                  <>
                    <h3>{t("Corps de la requête")}</h3>
                    <Body value={operation.requestBody} spec={spec} />
                  </>
                )}
                {responses.length > 0 && <h3>{t("Réponses")}</h3>}
                {responses.map(([code, response]) => (
                  <div key={code} className="api-field">
                    <strong>{code}</strong>
                    <Body value={response} spec={spec} />
                  </div>
                ))}
              </section>
            );
          });
        }),
      )}
    </div>
  );
}
