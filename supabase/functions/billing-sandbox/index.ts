import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

// Sample values for UI and flow testing only. They are NOT approved live prices or exchange-rate conversions.
const TEST_PRICES: Record<string, number> = { plus: 74.99, premium: 149.99 };

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return json({ error: "Sandbox checkout is not configured." }, 503);

  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return json({ error: "Sign-in required." }, 401);

  const userClient = createClient(url, anonKey, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) return json({ error: "Your session could not be verified." }, 401);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  let body: { action?: string; plan?: string; sessionId?: string };
  try { body = await req.json(); } catch { return json({ error: "Invalid request body." }, 400); }

  if (body.action === "create") {
    const plan = body.plan;
    if (plan !== "plus" && plan !== "premium") return json({ error: "Choose a valid plan." }, 400);
    const { data, error } = await admin.from("stash_billing_sandbox_sessions").insert({
      user_id: userData.user.id,
      plan,
      amount_zar: TEST_PRICES[plan],
    }).select("id,plan,amount_zar,currency,status,expires_at").single();
    if (error || !data) return json({ error: "Could not create a test checkout session." }, 500);
    return json({ mode: "SIMULATED", session: { id: data.id, plan: data.plan, amount: data.amount_zar, currency: data.currency, status: data.status, expiresAt: data.expires_at }, notice: "Sample amount for testing only. No payment will be taken." });
  }

  if (body.action === "complete") {
    if (typeof body.sessionId !== "string") return json({ error: "Checkout session is required." }, 400);
    const { data, error } = await admin.from("stash_billing_sandbox_sessions")
      .update({ status: "completed", completed_at: new Date().toISOString() })
      .eq("id", body.sessionId)
      .eq("user_id", userData.user.id)
      .eq("status", "created")
      .gt("expires_at", new Date().toISOString())
      .select("id,plan,amount_zar,currency,status")
      .maybeSingle();
    if (error) return json({ error: "Could not complete the test session." }, 500);
    if (!data) return json({ error: "This test checkout has expired or was already completed." }, 409);
    return json({ mode: "SIMULATED", result: data, paidAccessGranted: false, notice: "Test flow completed. No money was charged and no paid features were unlocked." });
  }

  return json({ error: "Unknown sandbox action." }, 400);
});
