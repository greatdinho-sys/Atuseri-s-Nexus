import { createClient } from "npm:@supabase/supabase-js@2";

const ADMIN_ID = "989014d1-a958-4915-8652-d1637626e50a";
const esc = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));

export async function sendAdminNotification(subject: string, details: Array<[string, unknown]>) {
  const apiKey = Deno.env.get("RESEND_API_KEY");
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const from = Deno.env.get("NOTIFICATION_FROM_EMAIL") || "ATUSERI'S NEXUS <onboarding@resend.dev>";
  if (!apiKey || !url || !serviceKey) {
    console.error("Admin email notification not sent: configure RESEND_API_KEY and Supabase function secrets.");
    return false;
  }
  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await db.auth.admin.getUserById(ADMIN_ID);
  const recipient = data?.user?.email;
  if (error || !recipient) { console.error("Could not resolve primary administrator email", error); return false; }
  const rows = details.map(([label, value]) => `<tr><th align="left" style="padding:9px;border-bottom:1px solid #e8edf0;color:#657386">${esc(label)}</th><td style="padding:9px;border-bottom:1px solid #e8edf0;color:#17243a">${esc(value)}</td></tr>`).join("");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [recipient], subject, html: `<div style="font-family:Arial,sans-serif;max-width:640px;margin:auto;color:#17243a"><h2 style="margin:0 0 8px">New activity received</h2><p style="color:#657386">ATUSERI'S NEXUS Business Solutions</p><table style="width:100%;border-collapse:collapse">${rows}</table><p style="margin-top:22px;color:#657386;font-size:12px">This is an automatic notification from your website.</p></div>` }),
  });
  if (!response.ok) { console.error("Resend notification failed", response.status, await response.text()); return false; }
  return true;
}
