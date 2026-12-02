// Next.js calls onRequestError whenever a page, API route or server action crashes on the server.
// We record it for Admin > Errors and the email alert (fix 041).
export async function register() {}

export async function onRequestError(err: unknown, request: { path: string; method: string }, context: { routerKind: string; routePath: string; routeType: string }) {
  const { reportServerError } = await import("./lib/serverErrors");
  const kind = context.routeType === "route" ? "API" : context.routeType === "action" ? "Action" : context.routeType === "middleware" ? "Middleware" : "Page";
  await reportServerError(err, `${kind} ${context.routePath || ""}`.trim(), request.path);
}
