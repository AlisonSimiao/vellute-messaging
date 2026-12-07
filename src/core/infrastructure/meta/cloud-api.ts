export interface MetaTemplateParameter {
  type: "header" | "body" | "button";
  name?: string;
  index?: number;
  value: string;
}

export interface SendTemplateInput {
  accessToken: string;
  phoneNumberId: string;
  toE164: string;
  templateName: string;
  languageCode: string;
  parameters: MetaTemplateParameter[];
}

export type MetaSendResult =
  | { ok: true; wamid: string; raw: unknown; httpStatus: number }
  | {
      ok: false;
      httpStatus: number;
      code?: string;
      title?: string;
      message?: string;
      raw: unknown;
      transient: boolean;
    };

function toMetaComponents(parameters: MetaTemplateParameter[]) {
  const groups = new Map<string, { type: string; parameters: unknown[]; sub_type?: string; index?: string }>();

  for (const param of parameters) {
    if (param.type === "button") {
      const index = String((param.index ?? 1) - 1);
      const key = `button:${index}`;
      const existing = groups.get(key);
      const metaParam = { type: "text", text: param.value };
      if (existing) {
        existing.parameters.push(metaParam);
      } else {
        groups.set(key, { type: "button", sub_type: "url", index, parameters: [metaParam] });
      }
      continue;
    }

    const key = param.type;
    const existing = groups.get(key);
    const metaParam = param.name
      ? { type: "text", parameter_name: param.name, text: param.value }
      : { type: "text", text: param.value };
    if (existing) {
      existing.parameters.push(metaParam);
    } else {
      groups.set(key, { type: param.type, parameters: [metaParam] });
    }
  }

  return [...groups.values()];
}

function isTransientStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

export async function sendTemplateMessage(
  input: SendTemplateInput,
): Promise<MetaSendResult> {
  const to = input.toE164.replace(/^\+/, "");
  const components = toMetaComponents(input.parameters);
  const body = {
    messaging_product: "whatsapp",
    to,
    type: "template",
    template: {
      name: input.templateName,
      language: { code: input.languageCode },
      ...(components.length > 0 ? { components } : {}),
    },
  };

  const response = await fetch(
    `https://graph.facebook.com/v20.0/${encodeURIComponent(input.phoneNumberId)}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${input.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    },
  );

  const raw = await response.json().catch(() => null);

  if (response.ok) {
    const wamid =
      raw &&
      typeof raw === "object" &&
      Array.isArray((raw as { messages?: unknown }).messages) &&
      typeof ((raw as { messages: Array<{ id?: unknown }> }).messages[0]?.id) === "string"
        ? ((raw as { messages: Array<{ id: string }> }).messages[0].id)
        : undefined;
    if (!wamid) {
      return {
        ok: false,
        httpStatus: response.status,
        code: "missing_wamid",
        title: "Resposta inválida da Meta",
        message: "A Meta respondeu sucesso sem wamid.",
        raw,
        transient: true,
      };
    }
    return { ok: true, wamid, raw, httpStatus: response.status };
  }

  const error =
    raw && typeof raw === "object" && (raw as { error?: unknown }).error && typeof (raw as { error?: unknown }).error === "object"
      ? ((raw as { error: Record<string, unknown> }).error)
      : undefined;

  return {
    ok: false,
    httpStatus: response.status,
    code: error?.code !== undefined ? String(error.code) : undefined,
    title: typeof error?.title === "string" ? error.title : undefined,
    message:
      typeof error?.message === "string"
        ? error.message
        : typeof error?.error_user_msg === "string"
          ? error.error_user_msg
          : undefined,
    raw,
    transient: isTransientStatus(response.status),
  };
}
