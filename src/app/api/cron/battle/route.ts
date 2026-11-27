import { NextResponse, type NextRequest } from "next/server";

// Daily Vercel Cron tick for the Startup Battle. The page also calls
// ensure_startup_battle() lazily, so this exists for reliability: it closes
// yesterday's battle and crowns the finished week even when nobody visits.
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret && request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

  try {
    const res = await fetch(`${url}/rest/v1/rpc/ensure_startup_battle`, {
      method: "POST",
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: "{}",
      cache: "no-store",
    });

    const battleId = res.ok ? await res.text() : null;
    return NextResponse.json({
      ok: res.ok,
      status: res.status,
      battleId,
      at: new Date().toISOString(),
    });
  } catch {
    return NextResponse.json({ ok: false, at: new Date().toISOString() }, { status: 500 });
  }
}
