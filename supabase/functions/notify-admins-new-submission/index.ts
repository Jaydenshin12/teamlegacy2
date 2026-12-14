import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// Emails every marketplace admin when a seller submits a new listing, resubmits a
// declined listing, or submits an edit request. Called by the seller's browser
// right after the submission is saved; only the owner of a pending item can trigger it.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

const LISTING_REPEAT_WINDOW_MS = 10 * 60 * 1000;

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

function escapeHtml(value: unknown) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]!);
}

function ringgit(value: unknown) {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? `RM ${Math.round(amount).toLocaleString("en-US")}` : "";
}

async function updateDeliveryLog(client: any, id: string, values: Record<string, unknown>) {
  try {
    const { error } = await client.from("email_delivery_logs").update({ ...values, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) console.error("Could not update email delivery log.", error.code || "unknown");
  } catch (error) { console.error("Could not update email delivery log.", error); }
}

Deno.serve(async request => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return reply(405, { error: "Method not allowed." });

  const authorization = request.headers.get("Authorization");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const resendKey = Deno.env.get("RESEND_API_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey) return reply(500, { error: "Email service is not configured." });
  if (!authorization?.startsWith("Bearer ")) return reply(401, { error: "Sign in first." });

  let deliveryLogId = "";
  let adminClient: any = null;
  try {
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user: actor }, error: authError } = await userClient.auth.getUser();
    if (authError || !actor) return reply(401, { error: "Your session is invalid or expired." });

    const body = await request.json().catch(() => ({}));
    const kind = body.kind === "edit" ? "edit" : body.kind === "listing" ? "listing" : "";
    const listingId = typeof body.listingId === "string" ? body.listingId : "";
    const requestId = typeof body.requestId === "string" ? body.requestId : "";
    const uuid = /^[0-9a-f-]{36}$/i;
    if (!kind || !uuid.test(listingId) || (kind === "edit" && !uuid.test(requestId))) {
      return reply(400, { error: "A valid submission is required." });
    }

    adminClient = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: listing, error: listingError } = await adminClient.from("business_listings")
      .select("id,owner_id,listing_code,industry,area,state,asking_price,publication_status")
      .eq("id", listingId).maybeSingle();
    if (listingError) { console.error("Listing lookup failed.", listingError.code || "unknown"); return reply(500, { error: "Could not look up the listing." }); }
    if (!listing || listing.owner_id !== actor.id) return reply(404, { error: "No listing of yours matched this request." });

    const emailType = kind === "edit" ? "admin_new_edit" : "admin_new_listing";
    let editRequest: any = null;
    if (kind === "edit") {
      const { data, error } = await adminClient.from("business_listing_edit_requests")
        .select("id,listing_id,owner_id,status,proposed_changes,photo_files,license_storage_path")
        .eq("id", requestId).maybeSingle();
      if (error) { console.error("Edit request lookup failed.", error.code || "unknown"); return reply(500, { error: "Could not look up the edit request." }); }
      if (!data || data.owner_id !== actor.id || data.listing_id !== listing.id) return reply(404, { error: "No edit request of yours matched this request." });
      if (data.status !== "pending") return reply(409, { error: "This edit request is no longer pending." });
      editRequest = data;
    } else if (listing.publication_status !== "pending") {
      return reply(409, { error: "This listing is not awaiting review." });
    }

    // Don't alert twice for the same submission (double clicks, retries).
    let previous = adminClient.from("email_delivery_logs").select("id").eq("email_type", emailType).neq("status", "failed").limit(1);
    previous = kind === "edit"
      ? previous.eq("edit_request_id", requestId)
      : previous.eq("listing_id", listing.id).gte("created_at", new Date(Date.now() - LISTING_REPEAT_WINDOW_MS).toISOString());
    const { data: previousLogs, error: previousError } = await previous;
    if (previousError) { console.error("Delivery log lookup failed.", previousError.code || "unknown"); return reply(500, { error: "Could not check earlier alerts." }); }
    if (previousLogs?.length) return reply(200, { sent: false, skipped: "already_alerted" });

    const { data: adminRows, error: adminsError } = await adminClient.from("marketplace_admins").select("user_id");
    if (adminsError) { console.error("Admin lookup failed.", adminsError.code || "unknown"); return reply(500, { error: "Could not look up administrators." }); }
    const recipients: string[] = [];
    for (const row of adminRows || []) {
      const { data } = await adminClient.auth.admin.getUserById(row.user_id);
      const email = data?.user?.email;
      if (email && !recipients.includes(email)) recipients.push(email);
    }

    const listingLabel = listing.listing_code || "New listing";
    const { data: log, error: logError } = await adminClient.from("email_delivery_logs").insert({
      listing_id: listing.id, edit_request_id: kind === "edit" ? requestId : null, listing_code: listingLabel,
      email_type: emailType, recipient: recipients.join(", ") || null,
      status: recipients.length && resendKey ? "sending" : "failed",
      error_message: !recipients.length ? "No administrator has an email address." : !resendKey ? "RESEND_API_KEY is not configured." : null,
      triggered_by: actor.id,
    }).select("id").single();
    if (logError || !log) { console.error("Could not create email delivery log.", logError?.code || "unknown"); return reply(500, { error: "Could not record the alert." }); }
    deliveryLogId = String(log.id);
    if (!recipients.length) return reply(422, { error: "No administrator has an email address." });
    if (!resendKey) return reply(503, { error: "Email sending is not configured." });

    const siteUrl = (Deno.env.get("SITE_URL") || "https://thankyounext.my").replace(/\/$/, "");
    const location = [listing.area, listing.state].filter(Boolean).join(", ");
    const price = ringgit(listing.asking_price);
    const sellerEmail = actor.email || "unknown";
    const isResubmission = kind === "listing" && body.resubmitted === true;
    let heading: string, subject: string, detail: string;
    if (kind === "edit") {
      const changed = Object.keys(editRequest.proposed_changes || {}).length;
      const media = Array.isArray(editRequest.photo_files) ? editRequest.photo_files.length : 0;
      const parts = [changed ? `${changed} field${changed === 1 ? "" : "s"} changed` : "", media ? `${media} new photo/video file${media === 1 ? "" : "s"}` : "", editRequest.license_storage_path ? "new business registration document" : ""].filter(Boolean);
      heading = "Edit request waiting for review";
      subject = `Edit request to review: ${listingLabel}`;
      detail = parts.join(", ") || "Changes submitted";
    } else {
      heading = isResubmission ? "Declined listing resubmitted" : "New listing waiting for review";
      subject = `${isResubmission ? "Resubmitted listing" : "New listing"} to review: ${listingLabel}`;
      detail = [listing.industry, location, price].filter(Boolean).join(" · ");
    }
    const text = `${heading}\n\nListing: ${listingLabel}\n${detail}\nSeller: ${sellerEmail}\n\nReview it in the admin queue: ${siteUrl}\n\nthankyounext`;
    const html = `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#173b3a;max-width:600px;margin:auto;padding:24px"><h1 style="font-size:22px">${escapeHtml(heading)}</h1><p><strong>${escapeHtml(listingLabel)}</strong><br>${escapeHtml(detail)}</p><p>Seller: ${escapeHtml(sellerEmail)}</p><p><a href="${escapeHtml(siteUrl)}" style="display:inline-block;background:#167f78;color:white;text-decoration:none;padding:12px 18px;border-radius:6px">Open thankyounext admin</a></p><p style="color:#607674;font-size:13px">You get this because you are a thankyounext administrator.</p></div>`;

    const emailResponse = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json", "Idempotency-Key": `${emailType}/${deliveryLogId}` },
      body: JSON.stringify({ from: "thankyounext <notifications@thankyounext.my>", to: recipients, subject, text, html }),
    });
    if (!emailResponse.ok) {
      const providerError = await emailResponse.text();
      await updateDeliveryLog(adminClient, deliveryLogId, { status: "failed", error_message: providerError.slice(0, 1000) });
      console.error("Resend email request failed.", providerError.slice(0, 1200));
      return reply(502, { error: "The admin alert could not be sent." });
    }
    const providerResult = await emailResponse.json().catch(() => ({}));
    await updateDeliveryLog(adminClient, deliveryLogId, {
      status: "accepted", provider_message_id: typeof providerResult.id === "string" ? providerResult.id : null, error_message: null,
    });
    return reply(200, { sent: true, recipients: recipients.length });
  } catch (error) {
    if (adminClient && deliveryLogId) {
      const message = error instanceof Error ? error.message : "Unexpected email sending error.";
      await updateDeliveryLog(adminClient, deliveryLogId, { status: "failed", error_message: message.slice(0, 1000) });
    }
    console.error("Admin alert function failed.", error);
    return reply(500, { error: "The admin alert could not be sent." });
  }
});
