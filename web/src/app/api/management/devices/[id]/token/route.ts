import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { createClient as createServerSupabase } from "@/lib/supabase/server";

/**
 * Ek biometric device ka push token banata (ya badalta) hai.
 *
 * Machine ke paas login nahi hota — wo sirf ek URL par POST karti hai. Token
 * hi uski pehchan hai, isliye wo yahan banta hai aur database me sirf uska
 * SHA-256 hash jata hai. Raw token is ek response me milta hai aur phir kahin
 * nahi — wahi tarika jo attendance webhooks ka hai.
 *
 * Purana token isi waqt bekaar ho jata hai, kyunki hash overwrite ho jata hai.
 *
 * Gate: caller ka apna session (service role nahi), yani RLS khud hi tay karta
 * hai ki yeh device uski team ka hai aur wo team admin hai. Admin nahi hai to
 * update zero rows chhuyega aur jawab 404 hoga — kaunsi id maujood hai, yeh
 * bahar wale ko nahi pata chalta.
 */

export const runtime = "nodejs";

const TOKEN_PREFIX = "cubes_dev_";

export async function POST(
  _request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;

  const supabase = await createServerSupabase();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const token = `${TOKEN_PREFIX}${randomBytes(24).toString("hex")}`;
  const hash = createHash("sha256").update(token).digest("hex");

  // RLS is update ko team admin tak seemit rakhta hai; zero rows ka matlab
  // "nahi mila ya aapka nahi hai".
  const { data, error } = await supabase
    .from("app_management_devices")
    .update({
      push_token_hash: hash,
      push_token_set_at: new Date().toISOString(),
    })
    .eq("id", id)
    .select("id, name, serial")
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json(
      { error: "Device nahi mila, ya aap is team ke admin nahi hain." },
      { status: 404 },
    );
  }

  return NextResponse.json({
    device: data,
    token,
    note: "Yeh token dobara nahi dikhega. Device ke ADMS/Cloud Server setup me abhi daal dein.",
  });
}
