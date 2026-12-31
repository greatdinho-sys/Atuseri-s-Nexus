import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(405, { error: "Method not allowed." });

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const paystackSecret = Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!supabaseUrl || !serviceRoleKey || !paystackSecret) {
      return json(500, { error: "Secure checkout is not configured. Please contact support." });
    }

    const body = await req.json();
    const fullName = String(body.full_name ?? "").trim();
    const businessName = String(body.business_name ?? "").trim();
    const email = String(body.email ?? "").trim().toLowerCase();
    const phone = String(body.phone ?? "").trim();
    const country = String(body.country ?? "").trim();
    const website = String(body.business_website ?? "").trim();
    const notes = [String(body.client_notes ?? "").trim(), `Country: ${country}`, website ? `Business website: ${website}` : ""].filter(Boolean).join("\n");
    const items = body.items;

    if (!fullName || !email || !phone || !country || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return json(400, { error: "Please provide your name, valid email, phone number and country." });
    }
    if (website) {
      try { const parsed = new URL(website); if (parsed.protocol !== "https:") throw new Error(); }
      catch { return json(400, { error: "Business website must be a valid HTTPS URL or left blank." }); }
    }
    if (!Array.isArray(items) || items.length < 1 || items.length > 12) {
      return json(400, { error: "Please select between 1 and 12 catalogue items." });
    }
    const cleanItems = items.map((item: Record<string, unknown>) => ({
      catalogue_key: String(item.catalogue_key ?? ""),
      quantity: Number(item.quantity),
    }));
    if (cleanItems.some((item: { catalogue_key: string; quantity: number }) => !item.catalogue_key || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 10)) {
      return json(400, { error: "One or more selected items are invalid." });
    }

    const db = createClient(supabaseUrl, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: order, error: orderError } = await db.rpc("submit_public_client_order", {
      p_full_name: fullName,
      p_business_name: businessName,
      p_email: email,
      p_phone: phone,
      p_client_notes: notes,
      p_items: cleanItems,
    });
    if (orderError || !order?.order_id) {
      console.error("Secure order creation failed:", orderError?.message);
      return json(400, { error: "We could not create your order. Please review your details and try again." });
    }

    const amount = Number(order.original_total);
    if (!Number.isFinite(amount) || amount <= 0) {
      return json(400, { error: "This selection needs a quotation before payment. Please contact ATUSERI'S NEXUS." });
    }

    const reference = `ANX-${crypto.randomUUID().replaceAll("-", "").toUpperCase()}`;
    const { data: payment, error: paymentError } = await db.from("order_payments").insert({
      order_id: order.order_id,
      payment_provider: "Paystack",
      payment_reference: reference,
      amount,
      currency: "NGN",
      status: "Pending",
    }).select("id").single();
    if (paymentError) throw paymentError;

    const response = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { Authorization: `Bearer ${paystackSecret}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        amount: Math.round(amount * 100),
        currency: "NGN",
        reference,
        callback_url: "https://greatdinho-sys.github.io/Atuseri-s-Nexus/payment-callback.html",
        metadata: { order_id: order.order_id, order_number: order.order_number, custom_fields: [{ display_name: "Customer name", variable_name: "customer_name", value: fullName }] },
      }),
    });
    const result = await response.json();
    if (!response.ok || !result.status || !result.data?.authorization_url) {
      await db.from("order_payments").update({ status: "Failed" }).eq("id", payment.id);
      throw new Error(result.message || "Paystack could not start your payment. Please try again.");
    }

    const now = new Date().toISOString();
    const { error: paymentUpdateError } = await db.from("order_payments").update({
      authorization_url: result.data.authorization_url,
      link_created_at: now,
    }).eq("id", payment.id);
    if (paymentUpdateError) throw paymentUpdateError;

    const { error: orderUpdateError } = await db.from("client_orders").update({ status: "Awaiting Payment", updated_at: now }).eq("id", order.order_id);
    if (orderUpdateError) throw orderUpdateError;

    return json(200, {
      success: true,
      authorization_url: result.data.authorization_url,
      reference,
      order_number: order.order_number,
      amount,
    });
  } catch (error) {
    console.error("initialize-payment:", error);
    return json(400, { error: error instanceof Error ? error.message : "Unable to start checkout." });
  }
});
