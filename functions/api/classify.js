import { classify, textReply } from "../_lib/classify.js";

export async function onRequestPost({ request }) {
  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: "Send JSON." }, { status: 400 });
  }
  const result = classify(body.text);
  if (!result.ok) return Response.json(result, { status: 400 });
  return Response.json({ ...result, reply: textReply(result) }, { headers: { "cache-control": "no-store" } });
}
