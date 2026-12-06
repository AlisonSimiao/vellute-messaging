import { readFileSync } from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import SwaggerUI from "./swagger-ui";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function loadOpenApiSpec(): Record<string, unknown> {
  const openapiYaml = readFileSync(
    path.join(process.cwd(), "docs/api/openapi.yaml"),
    "utf8",
  );
  const spec: unknown = parse(openapiYaml);
  if (!isRecord(spec)) {
    throw new Error("OpenAPI document must contain a YAML object");
  }
  return spec;
}

const parsedSpec = loadOpenApiSpec();

export const metadata = {
  title: "API docs | Vellute Messaging",
};

export default function DocsPage() {
  return <SwaggerUI spec={parsedSpec} />;
}
