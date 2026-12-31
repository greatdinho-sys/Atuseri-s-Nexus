export async function activateClientForPaidOrder(db: any, orderId: string) {
  const { data: order, error: orderError } = await db.from("client_orders")
    .select("id,order_number,client_profile_id,client_enquiry_id,items:client_order_items(catalogue_key,item_name,category),enquiry:client_enquiries!client_orders_client_enquiry_id_fkey(full_name,business_name,email,phone)")
    .eq("id", orderId).single();
  if (orderError || !order) throw new Error(orderError?.message || "Paid order could not be loaded for account activation.");
  const enquiry = order.enquiry || {};
  let profile: any = null;
  if (order.client_profile_id) {
    const { data, error } = await db.from("client_profiles").select("id,user_id,full_name,business_name,email,phone").eq("id", order.client_profile_id).maybeSingle();
    if (error) throw new Error(`Client profile lookup failed: ${error.message}`);
    profile = data;
  }
  const email = String(enquiry.email || profile?.email || "").trim().toLowerCase();
  if (!email) throw new Error("The paid order does not contain a customer email address.");
  if (!profile) {
    const { data, error } = await db.from("client_profiles").select("id,user_id,full_name,business_name,email,phone").eq("email", email).limit(1).maybeSingle();
    if (error) throw new Error(`Client profile lookup failed: ${error.message}`);
    profile = data;
  }
  let userId = profile?.user_id || null;

  if (!userId) {
    const { data: users, error: usersError } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (usersError) throw new Error(`Could not check existing client accounts: ${usersError.message}`);
    const existing = (users?.users || []).find((u: any) => String(u.email || "").toLowerCase() === email);
    if (existing) userId = existing.id;
    else {
      const { data: invite, error: inviteError } = await db.auth.admin.inviteUserByEmail(email, {
        data: { full_name: enquiry.full_name || profile?.full_name || email, business_name: enquiry.business_name || profile?.business_name || "", phone: enquiry.phone || profile?.phone || "" },
        redirectTo: "https://greatdinho-sys.github.io/Atuseri-s-Nexus/client-login.html?invite=1",
      });
      if (inviteError) throw new Error(`Payment is verified, but the client invitation could not be sent: ${inviteError.message}`);
      userId = invite?.user?.id || null;
    }
  }
  if (!userId) throw new Error("Payment is verified, but the client account could not be prepared.");
  if (!profile?.id) {
    const { data: linkedProfile, error: linkedProfileError } = await db.from("client_profiles").select("id,user_id").eq("user_id", userId).limit(1).maybeSingle();
    if (linkedProfileError) throw new Error(`Client profile lookup failed: ${linkedProfileError.message}`);
    if (linkedProfile) profile = linkedProfile;
  }

  if (profile?.id) {
    const { error } = await db.from("client_profiles").update({ user_id: userId, full_name: enquiry.full_name || profile?.full_name || email, email, business_name: enquiry.business_name || profile?.business_name || null, phone: enquiry.phone || profile?.phone || null, status: "Active" }).eq("id", profile.id);
    if (error) throw new Error(`Client profile activation failed: ${error.message}`);
  } else {
    const { data: newProfile, error } = await db.from("client_profiles").insert({ user_id: userId, full_name: enquiry.full_name || profile?.full_name || email, email, business_name: enquiry.business_name || profile?.business_name || null, phone: enquiry.phone || profile?.phone || null, status: "Active" }).select("id").single();
    if (error) throw new Error(`Client profile creation failed: ${error.message}`);
    profile = newProfile;
  }
  const profileId = profile.id;
  const { error: linkError } = await db.from("client_orders").update({ client_profile_id: profileId, updated_at: new Date().toISOString() }).eq("id", orderId);
  if (linkError) throw new Error(`Could not link the paid order to the client workspace: ${linkError.message}`);

  for (const item of order.items || []) {
    const key = String(item.catalogue_key || "");
    if (!key.startsWith("training-")) continue;
    const { error: enrolmentError } = await db.from("training_enrolments").insert({ user_id: userId, learner_email: email, client_profile_id: profileId, order_id: orderId, programme_key: key, enrolment_type: "individual", delivery_modes: ["live_zoom", "recorded"], status: "Awaiting Onboarding" });
    if (enrolmentError && !String(enrolmentError.message || "").toLowerCase().includes("duplicate")) {
      console.error("Training enrolment could not be created:", enrolmentError.message);
    }
  }
  return { client_profile_id: profileId, user_id: userId, invitation_sent: true };
}
