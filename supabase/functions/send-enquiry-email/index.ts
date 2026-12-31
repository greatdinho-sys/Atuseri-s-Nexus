import { createClient } from "npm:@supabase/supabase-js@2";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const ADMIN_ID = "989014d1-a958-4915-8652-d1637626e50a";
const esc = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(405, { error: "Method not allowed." });
  try {
    const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY"), service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), apiKey = Deno.env.get("RESEND_API_KEY");
    if (!url || !anon || !service || !apiKey) return json(500, { error: "Email sending is not configured. Check the Resend and Supabase function secrets." });
    const authorization = req.headers.get("Authorization");
    if (!authorization) return json(401, { error: "Administrator sign-in is required." });
    const caller = createClient(url, anon, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: { user }, error: authError } = await caller.auth.getUser();
    if (authError || !user || user.id !== ADMIN_ID) return json(403, { error: "Only the primary administrator can send enquiry emails." });
    const body = await req.json();
    const enquiryId = String(body.enquiry_id || "").trim(), message = String(body.message || "").trim();
    if (!enquiryId || !message || message.length > 5000) return json(400, { error: "Enter a message before sending." });
    const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: enquiry, error: enquiryError } = await db.from("client_enquiries").select("id,full_name,email,status").eq("id", enquiryId).single();
    if (enquiryError || !enquiry) return json(404, { error: "The enquiry could not be found." });
    if (String(enquiry.status || "").toLowerCase() === "closed") return json(409, { error: "This enquiry is closed. Reopen it before sending an email." });
    const recipient = String(enquiry.email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) return json(400, { error: "This enquiry does not have a valid email address." });
    const from = Deno.env.get("NOTIFICATION_FROM_EMAIL") || "ATUSERI'S NEXUS <onboarding@resend.dev>";
    const html = `<div style="font-family:Arial,sans-serif;max-width:640px;margin:0 auto;color:#17243a;line-height:1.65"><div style="padding:22px 24px;background:#17243a;color:#fff"><strong style="font-size:16px;letter-spacing:.4px">ATUSERI'S NEXUS</strong><div style="font-size:11px;color:#c5cbd2;margin-top:4px">Business Solutions</div></div><div style="padding:24px;border:1px solid #e2e7eb;border-top:0"><p>Dear ${esc(enquiry.full_name || "Client")},</p><p>${esc(message).replace(/\n/g, "<br>")}</p><p style="margin-top:24px">Kind regards,<br><strong>ATUSERI'S NEXUS Business Solutions</strong></p></div></div>`;
    const response = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" }, body: JSON.stringify({ from, to: [recipient], subject: "Enquiry", html }) });
    const responseBody = await response.json().catch(() => ({}));
    const sent = response.ok;
    const { error: logError } = await db.from("client_enquiry_email_replies").insert({ enquiry_id: enquiryId, recipient, subject: "Enquiry", message, send_status: sent ? "sent" : "failed", provider_message_id: responseBody?.id || null, sent_by: user.id, provider_error: sent ? null : JSON.stringify(responseBody).slice(0, 1000) });
    if (logError) console.error("Email sent/log write failed:", logError.message);
    if (!sent) { console.error("Resend email failed:", response.status, responseBody); return json(502, { error: "The email provider could not accept this message. Please try again." }); }
    return json(200, { success: true, provider_message_id: responseBody?.id || null, history_saved: !logError });
  } catch (error) {
    console.error("send-enquiry-email failed:", error);
    return json(500, { error: error instanceof Error ? error.message : "Unable to send the enquiry email." });
  }
});
