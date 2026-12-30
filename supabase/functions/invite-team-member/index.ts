import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const OWNER_ID = "989014d1-a958-4915-8652-d1637626e50a";
const ALLOWED = new Set(["enquiries", "clients", "orders", "tasks", "insights"]);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed." });
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anon = Deno.env.get("SUPABASE_ANON_KEY");
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anon || !service) return reply(500, { error: "Supabase function secrets are incomplete." });
    const authorization = req.headers.get("Authorization");
    if (!authorization) return reply(401, { error: "Sign in as the primary administrator." });
    const caller = createClient(url, anon, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
    const { data: { user }, error: userError } = await caller.auth.getUser();
    if (userError || !user || user.id !== OWNER_ID) return reply(403, { error: "Only the primary administrator can invite or manage team members." });

    const body = await req.json();
    const email = String(body.email || "").trim().toLowerCase();
    const role = body.role === "administrator" ? "administrator" : "restricted";
    const requested = Array.isArray(body.permissions) ? body.permissions.map(String) : [];
    const permissions = role === "administrator" ? Object.fromEntries([...ALLOWED].map(k => [k, true])) : Object.fromEntries([...ALLOWED].map(k => [k, requested.includes(k)]));
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply(400, { error: "Enter a valid email address." });
    if (email === user.email?.toLowerCase()) return reply(400, { error: "You cannot invite your own administrator email." });

    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const siteUrl = Deno.env.get("NEXUS_SITE_URL") || "https://greatdinho-sys.github.io/Atuseri-s-Nexus";
    const redirectTo = `${siteUrl.replace(/\/$/, "")}/staff-setup.html`;
    const { data: inviteData, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
      redirectTo,
      data: { full_name: email.split("@")[0], nexus_team: true },
    });
    if (inviteError) return reply(400, { error: inviteError.message });
    const invitedUser = inviteData.user;
    if (!invitedUser) return reply(500, { error: "Supabase did not return the invited account." });
    const { error: saveError } = await admin.from("nexus_team_members").upsert({
      user_id: invitedUser.id, email, role, permissions, is_active: true,
      invited_by: user.id, invited_at: new Date().toISOString(), accepted_at: invitedUser.last_sign_in_at ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    }, { onConflict: "email" });
    if (saveError) return reply(500, { error: `Invitation was created, but saving team permissions failed: ${saveError.message}` });
    return reply(200, { success: true, email, role, permissions, message: `Invitation sent to ${email}.` });
  } catch (error) {
    return reply(500, { error: error instanceof Error ? error.message : "Unexpected invitation error." });
  }
});
