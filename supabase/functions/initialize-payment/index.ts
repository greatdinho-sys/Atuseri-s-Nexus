
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const response = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

const catalogue: Record<string, {
  name: string;
  category: string;
  period: string;
  price: number;
}> = {
  cx: { name: "Customer Experience Management", category: "Professional Service", period: "Monthly", price: 200000 },
  email: { name: "Email Management & Marketing", category: "Professional Service", period: "Monthly", price: 200000 },
  calendar: { name: "Calendar & Appointment Management", category: "Professional Service", period: "Monthly", price: 150000 },
  admin: { name: "Virtual Administrative Support", category: "Professional Service", period: "Monthly", price: 200000 },
  operations: { name: "Business Data & Operations", category: "Professional Service", period: "Monthly", price: 250000 },
  project: { name: "One-off & Project-Based Support", category: "Professional Service", period: "Per project", price: 125000 },
  "training-cx": { name: "Training: Customer Experience Management", category: "Professional Training", period: "Per programme", price: 150000 },
  "training-email": { name: "Training: Email Management & Marketing", category: "Professional Training", period: "Per programme", price: 150000 },
  "training-calendar": { name: "Training: Calendar & Appointment Management", category: "Professional Training", period: "Per programme", price: 150000 },
  "training-admin": { name: "Training: Virtual Administrative Support", category: "Professional Training", period: "Per programme", price: 150000 },
  "training-operations": { name: "Training: Business Data & Operations", category: "Professional Training", period: "Per programme", price: 150000 },
  "training-professional": { name: "Training: Professional Administrative Skills", category: "Professional Training", period: "Per programme", price: 150000 },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: cors });
  }

  if (req.method !== "POST") {
    return response(405, { error: "Method not allowed." });
  }

  let stage = "starting";

  try {
    stage = "checking environment";

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const paystackSecret = Deno.env.get("PAYSTACK_SECRET_KEY");

    if (!supabaseUrl || !anonKey || !serviceKey) {
      throw new Error("Supabase environment configuration is incomplete.");
    }

    if (!paystackSecret) {
      throw new Error("PAYSTACK_SECRET_KEY is missing from Edge Function secrets.");
    }

    stage = "authenticating client";

    const authorization = req.headers.get("Authorization");
    if (!authorization) {
      return response(401, { error: "Please sign in before checkout." });
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: { user }, error: authError } =
      await userClient.auth.getUser();

    if (authError || !user) {
      return response(401, { error: "Your session has expired. Please sign in again." });
    }

    if (user.id === "989014d1-a958-4915-8652-d1637626e50a") {
      return response(403, {
        error: "Please use a client account to place an order.",
      });
    }

    stage = "validating order";

    const body = await req.json();
    const phone = String(body.phone || "").trim();
    const business = String(body.business_name || "").trim();
    const notes = String(body.client_notes || "").trim();

    if (!phone) {
      return response(400, { error: "A phone number is required." });
    }

    if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 12) {
      return response(400, { error: "Your basket must contain between 1 and 12 items." });
    }

    const items = body.items.map((item: Record<string, unknown>) => ({
      key: String(item.catalogue_key || ""),
      quantity: Number(item.quantity),
    }));

    if (items.some((item) =>
      !catalogue[item.key] ||
      !Number.isInteger(item.quantity) ||
      item.quantity < 1 ||
      item.quantity > 10
    )) {
      return response(400, { error: "Your basket contains an invalid item or quantity." });
    }

    const total = items.reduce(
      (sum, item) => sum + catalogue[item.key].price * item.quantity,
      0,
    );

    stage = "connecting to database";

    const db = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    stage = "loading client profile";

    let { data: profile, error: profileError } = await db
      .from("client_profiles")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle();

    if (profileError) throw new Error(`Client profile: ${profileError.message}`);

    if (!profile) {
      const metadata = user.user_metadata || {};

      const { data, error } = await db
        .from("client_profiles")
        .insert({
          user_id: user.id,
          full_name: metadata.full_name || user.email,
          email: user.email,
          business_name: business || metadata.business_name || null,
          phone,
          status: "Active",
        })
        .select("*")
        .single();

      if (error) throw new Error(`Creating client profile: ${error.message}`);
      profile = data;
    } else {
      const { error } = await db
        .from("client_profiles")
        .update({
          phone,
          business_name: business || profile.business_name || null,
        })
        .eq("id", profile.id);

      if (error) throw new Error(`Updating client profile: ${error.message}`);
    }

    stage = "creating order";

    const orderNumber =
      `ANX-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}-${crypto.randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase()}`;

    const { data: order, error: orderError } = await db
      .from("client_orders")
      .insert({
        client_profile_id: profile.id,
        order_number: orderNumber,
        status: "Awaiting Payment",
        original_total: total,
        client_notes: notes || null,
      })
      .select("id, order_number")
      .single();

    if (orderError) throw new Error(`Creating order: ${orderError.message}`);

    stage = "saving order items";

    const itemRows = items.map((item) => ({
      order_id: order.id,
      catalogue_key: item.key,
      item_name: `${catalogue[item.key].name} (${catalogue[item.key].period})`,
      category: catalogue[item.key].category,
      quantity: item.quantity,
      unit_price: catalogue[item.key].price,
      line_total: catalogue[item.key].price * item.quantity,
    }));

    const { error: itemError } = await db
      .from("client_order_items")
      .insert(itemRows);

    if (itemError) throw new Error(`Saving order items: ${itemError.message}`);

    stage = "creating payment record";

    const reference = `ANX-${crypto.randomUUID().replaceAll("-", "")}`;

    const { error: paymentError } = await db
      .from("order_payments")
      .insert({
        order_id: order.id,
        payment_provider: "Paystack",
        payment_reference: reference,
        amount: total,
        currency: "NGN",
        status: "Pending",
      });

    if (paymentError) {
      throw new Error(`Creating payment record: ${paymentError.message}`);
    }

    stage = "connecting to Paystack";

    const paystackResponse = await fetch(
      "https://api.paystack.co/transaction/initialize",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${paystackSecret}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email: user.email,
          amount: Math.round(total * 100),
          currency: "NGN",
          reference,
          callback_url:
            "https://greatdinho-sys.github.io/Atuseri-s-Nexus/payment-callback.html",
          metadata: {
            order_id: order.id,
            order_number: orderNumber,
            client_profile_id: profile.id,
          },
        }),
      },
    );

    const paystackData = await paystackResponse.json();

    if (!paystackResponse.ok || !paystackData.status) {
      throw new Error(
        `Paystack: ${paystackData.message || "Transaction initialisation failed."}`,
      );
    }

    if (!paystackData.data?.authorization_url) {
      throw new Error("Paystack did not return a payment URL.");
    }

    console.log("Payment initialised successfully:", orderNumber);

    return response(200, {
      success: true,
      order_number: orderNumber,
      authorization_url: paystackData.data.authorization_url,
      reference,
    });

  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    console.error("INITIALIZE PAYMENT FAILURE", {
      stage,
      message,
    });

    return response(500, {
      success: false,
      stage,
      error: message,
    });
  }
});
