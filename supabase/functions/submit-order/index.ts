import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
      console.error("Missing required Supabase function secrets");
      return json(500, { error: "Order submission is temporarily unavailable" });
    }

    const body = await req.json();
    const fullName = String(body.full_name ?? "").trim();
    const businessName = String(body.business_name ?? "").trim();
    const email = String(body.email ?? "").trim().toLowerCase();
    const phone = String(body.phone ?? "").trim();
    const clientNotes = String(body.client_notes ?? "").trim();
    const items = body.items;

    if (!fullName || !email || !phone || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return json(400, { error: "Please provide your name, a valid email address and phone number" });
    }
    if (fullName.length > 150 || businessName.length > 180 || email.length > 254 || phone.length > 40 || clientNotes.length > 3000) {
      return json(400, { error: "One or more fields exceed the allowed length" });
    }
    if (!Array.isArray(items) || items.length < 1 || items.length > 12) {
      return json(400, { error: "Please select between 1 and 12 catalogue items" });
    }

    const cleanItems = items.map((item: unknown) => {
      const row = item as Record<string, unknown>;
      return { catalogue_key: String(row.catalogue_key ?? ""), quantity: Number(row.quantity) };
    });
    if (cleanItems.some((item) => !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 10)) {
      return json(400, { error: "One or more item quantities are invalid" });
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data, error } = await supabase.rpc("submit_public_client_order", {
      p_full_name: fullName,
      p_business_name: businessName,
      p_email: email,
      p_phone: phone,
      p_client_notes: clientNotes,
      p_items: cleanItems,
    });

    if (error) {
      console.error("Order RPC failed:", error.message);
      return json(400, { error: "We could not submit this order. Please review your details and try again." });
    }

    return json(201, { success: true, order: data });
  } catch (error) {
    console.error("Unexpected submit-order error:", error);
    return json(400, { error: "The order request could not be processed" });
  }
});
