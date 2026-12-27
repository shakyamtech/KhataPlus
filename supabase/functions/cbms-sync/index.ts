// Supabase Edge Function: IRD Nepal CBMS Sync Proxy
// Keeps taxpayer CBMS credentials server-side and avoids browser CORS issues.
// Endpoints:
//   POST https://cbapi.ird.gov.np/api/bill        (mode: "bill")
//   POST https://cbapi.ird.gov.np/api/billreturn  (mode: "billreturn")

import { serve } from "https://deno.land/std@0.177.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const CBMS_STATUS_MAP: Record<string, string> = {
  "200": "Success — logged in IRD CBMS",
  "100": "API credentials do not match",
  "101": "Bill already exists (duplicate invoice number)",
  "102": "Exception while saving bill details",
  "103": "Unknown exception or invalid URL/payload format",
  "104": "Model invalid (missing mandatory fields)",
};

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const body = await req.json();
    const mode = body?.mode === "billreturn" ? "billreturn" : "bill";
    const payload = body?.payload;

    if (!payload || typeof payload !== "object") {
      return new Response(
        JSON.stringify({ ok: false, error: "Missing payload object" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const endpoint =
      mode === "billreturn"
        ? "https://cbapi.ird.gov.np/api/billreturn"
        : "https://cbapi.ird.gov.np/api/bill";

    const upstream = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const rawText = (await upstream.text()).trim();
    const code = rawText.replace(/"/g, "");
    const message = CBMS_STATUS_MAP[code] || rawText || "Unknown CBMS response";

    return new Response(
      JSON.stringify({
        ok: code === "200",
        code,
        message,
        httpStatus: upstream.status,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "CBMS sync error";
    return new Response(
      JSON.stringify({ ok: false, error: msg }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
