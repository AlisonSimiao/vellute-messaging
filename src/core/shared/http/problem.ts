import { NextResponse } from "next/server";

export function problem(
  status: number,
  code: string,
  title: string,
  headers: Record<string, string> = {},
): NextResponse {
  return NextResponse.json(
    {
      type: "about:blank",
      title,
      status,
      code,
    },
    {
      status,
      headers: {
        "content-type": "application/problem+json",
        ...headers,
      },
    },
  );
}
