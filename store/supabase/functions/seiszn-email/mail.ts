// Only the verified Auth hook or a trusted server-side order event may construct a message.
type Message = {
  to: string;
  subject: string;
  body: string;
  action?: string;
  url?: string;
};
function escape(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
export function envelope(m: Message) {
  if (
    typeof m.to !== "string" ||
    m.to.length > 254 ||
    !/^[a-zA-Z0-9._%+'-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,63}$/.test(m.to)
  )
    throw Error("Recipient");
  const footer = "If you did not request this, you can ignore this email.";
  const text = [
    "SEISZN",
    m.subject,
    m.body,
    m.url && m.action + "\n" + m.url,
    footer,
  ]
    .filter(Boolean)
    .join("\n\n");
  const html = `<!doctype html><html lang="en"><body style="background:#f9f6f1;color:#302421;margin:0;font:16px/1.6 Arial,sans-serif">
    <div style="max-width:500px;margin:32px auto;padding:30px;background:white;border-top:4px solid #702c40">
    <div style="font:26px Georgia,serif;letter-spacing:5px;color:#702c40">SEISZN</div>
    <h1 style="font:30px/1.2 Georgia,serif;margin-top:32px">${escape(m.subject)}</h1>
    <p>${escape(m.body)}</p>
    ${m.url && m.action ? `<p style="margin:26px 0"><a href="${escape(m.url)}" style="display:inline-block;padding:13px 22px;background:#702c40;color:white;text-decoration:none;border-radius:6px">${escape(m.action)}</a></p>` : ""}
    <p style="font-size:13px;color:#706660">${footer}</p></div></body></html>`;
  return { from: "admin", to: m.to, subject: m.subject, text, html };
}
export async function send(key: string, mail: ReturnType<typeof envelope>) {
  if (!key) throw Error("Missing configuration");
  const response = await fetch(
    "https://api.improvmx.com/v4/domains/seiszn.in/emails/outbound",
    {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(3900),
      headers: {
        Authorization: "Basic " + btoa("api:" + key),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(mail),
    },
  );
  if (!response.ok) {
    console.error("ImprovMX send status", response.status);
    throw Error("Provider rejected email");
  }
  const result = await response.json();
  if (!result?.id) throw Error("No receipt");
}
