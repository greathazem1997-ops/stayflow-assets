const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };

Deno.serve((req: Request) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed." }), {
      status: 405,
      headers,
    });
  }

  // Paymob is retired for Hostavation. Payment methods are disabled and no
  // Paymob payment records or webhook traffic were found in the reviewed window.
  return new Response(JSON.stringify({
    error: "Paymob integration has been retired. Use the XPay payment integration.",
    code: "PAYMOB_RETIRED",
  }), {
    status: 410,
    headers,
  });
});
