import { getVercelOidcToken } from "@vercel/oidc";
import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

const base = "/works/demos/retail-analysis";
const session = "retail_session";
const destination = "retail_destination";

function actionFor(path: string, post: boolean) {
  if (path === "/login") return "login";
  if (post) return path === "/logout" ? "logout" : path === "/tasks" ? "submit" : null;
  if (path === "/") return "index";
  if (path === "/weekly") return "weekly";
  if (path === "/comparison") return "comparison";
  if (/^\/tasks\/[0-9]{15}$/.test(path)) return "task";
  return null;
}

async function proxy(request: NextRequest) {
  const post = request.method === "POST";
  const path = request.nextUrl.pathname.slice(base.length).replace(/\/$/, "") || "/";
  const action = actionFor(path, post);
  if (!action) return new Response(null, { status: 404 });
  const protocol = process.env.VERCEL ? "https:" : request.nextUrl.protocol;
  const origin = protocol + "//" + request.headers.get("host");
  if (post && request.headers.get("origin") !== origin) {
    return new Response(null, { status: 403 });
  }
  const preview = process.env.VERCEL_ENV === "preview";
  const url = preview ? process.env.RETAIL_PREVIEW_AGENT_URL : process.env.EXPERIMENT_AGENT_URL;
  const token = process.env.EXPERIMENT_AGENT_TOKEN;
  if (!url || !token) return new Response("服务暂时不可用", { status: 503 });

  try {
    let params = request.nextUrl.searchParams;
    if (post) {
      if (!request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded")) {
        return new Response(null, { status: 415 });
      }
      const body = await request.text();
      if (body.length > 4096) return new Response(null, { status: 413 });
      params = new URLSearchParams(body);
    }
    const value = (name: string) => params.get(name)?.slice(0, 512) ?? "";
    const client = request.headers.get("x-vercel-forwarded-for") ?? "local";
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };
    if (preview) {
      headers["x-vercel-trusted-oidc-idp-token"] = await getVercelOidcToken();
    }
    const response = await fetch(`${url.replace(/\/$/, "")}/works/retail-analysis`, {
      method: "POST",
      redirect: "manual",
      cache: "no-store",
      headers,
      signal: AbortSignal.timeout(14000),
      body: JSON.stringify({
        action, login: action === "login" && post,
        session: request.cookies.get(session)?.value ?? "",
        destination: request.cookies.get(destination)?.value ?? "",
        start: value("start"), end: value("end"), mode: value("mode"), token: value("token"),
        week: value("week"), revision: value("revision"), expired: value("expired") === "1",
        task_id: action === "task" ? path.slice(7) : "",
        client: createHash("sha256").update(client).digest("hex"),
      }),
    });
    const result = new NextResponse(response.body, {
      status: response.status,
      headers: {
        "Content-Type": response.headers.get("content-type") ?? "text/plain",
        "Cache-Control": "private, no-store",
        "X-Robots-Tag": "noindex, nofollow",
        "Referrer-Policy": "same-origin",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
      },
    });
    const location = response.headers.get("location");
    if (location?.startsWith(base + "/")) result.headers.set("Location", location);
    for (const [name, header] of [[session, "x-retail-session"], [destination, "x-retail-destination"]]) {
      const cookie = response.headers.get(header);
      if (cookie) result.cookies.set(name, cookie === "clear" ? "" : cookie, {
        httpOnly: true, secure: protocol === "https:", sameSite: "lax", path: base,
        maxAge: cookie === "clear" ? 0 : name === session ? 43200 : 900,
      });
    }
    return result;
  } catch {
    return new Response("服务暂时不可用", { status: 503 });
  }
}

export const GET = proxy;
export const POST = proxy;
