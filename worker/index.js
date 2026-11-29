const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});

const clean = (value, max) => String(value ?? "").trim().slice(0, max);

async function sendMail(env, { subject, text, replyTo }) {
  if (!env.RESEND_API_KEY || !env.CONTACT_TO || !env.MAIL_FROM) return false;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ from: env.MAIL_FROM, to: [env.CONTACT_TO], reply_to: replyTo, subject, text }),
  });
  if (!response.ok) throw new Error(`mail ${response.status}`);
  return true;
}

async function handleForm(request, env, kind) {
  if (request.method !== "POST") return json(405, { error: "method_not_allowed" });
  const form = await request.formData();
  if (clean(form.get("website"), 200)) return json(200, { ok: true });

  const email = clean(form.get("email"), 200);
  if (!emailPattern.test(email) || form.get("consent") !== "on") return json(422, { error: "invalid" });

  let mail;
  if (kind === "contact") {
    const name = clean(form.get("name"), 200);
    const message = clean(form.get("message"), 5000);
    if (!name || !message) return json(422, { error: "invalid" });
    mail = { subject: `Wiadomość ze strony od ${name}`, text: `${name} <${email}>\n\n${message}`, replyTo: email };
  } else {
    mail = { subject: "Nowy zapis do newslettera", text: `Adres: ${email}`, replyTo: email };
  }

  try {
    const sent = await sendMail(env, mail);
    return sent ? json(200, { ok: true }) : json(503, { error: "not_configured" });
  } catch {
    return json(502, { error: "send_failed" });
  }
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === "/api/contact") return handleForm(request, env, "contact");
    if (pathname === "/api/newsletter") return handleForm(request, env, "newsletter");
    if (pathname.startsWith("/api/")) return json(404, { error: "not_found" });
    return env.ASSETS.fetch(request);
  },
};
