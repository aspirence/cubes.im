import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { serviceClient } from "@/lib/apps/server";

/**
 * Biometric device ka punch yahan girta hai.
 *
 * Machine ke paas koi login nahi hota, isliye pehchan uske push token se hoti
 * hai: header me aaya token hash karke device dhoonda jata hai (database me
 * sirf hash rakha hai). Device mila to uski team mil gayi — body me aayi koi
 * team id par bharosa nahi kiya jata, warna ek device doosri team me punch
 * daal sakta tha.
 *
 *   POST /api/webhooks/management-punch
 *   x-device-token: cubes_dev_…
 *   { "serial": "AW-ENT-1001", "userId": "101",
 *     "time": "2026-12-16T10:42:00+05:30", "method": "finger", "dir": "auto" }
 *
 * `userId` machine ke andar ka user id hai. Usko naam Fingerprint Enrollment
 * deta hai — (device, enroll_id) ki jodi se. Jodi na mile to punch kisi ke
 * naam nahi chadhaya jata, 404 wapas jata hai; andaza lagana yahan sabse
 * mehnga galti hai.
 *
 * Duplicate (ek hi ungli do baar padh li) par 200 aur `duplicate: true` jata
 * hai, error nahi — warna device usi punch ko baar baar bhejta rehta.
 */

export const runtime = "nodejs";

const MAX_BODY_BYTES = 16_000;
/** Device ki ghadi thodi aage ho sakti hai; itna aage chalta hai. */
const FUTURE_TOLERANCE_MS = 5 * 60_000;
const METHODS = ["finger", "face", "card", "mobile", "manual"];
const DIRECTIONS = ["auto", "in", "out"];

function json(body: unknown, status: number) {
  return NextResponse.json(body, { status });
}

/** Token header me, bearer me, ya query me — device jo de sake. */
function presentedToken(req: NextRequest): string {
  const header = req.headers.get("x-device-token");
  if (header) return header.trim();
  const bearer = (req.headers.get("authorization") ?? "").match(
    /^Bearer\s+(.+)$/i,
  );
  if (bearer) return bearer[1].trim();
  return req.nextUrl.searchParams.get("token")?.trim() ?? "";
}

export async function POST(request: NextRequest) {
  const admin = serviceClient();
  if (!admin) {
    return json({ error: "Server is not configured for device punches." }, 500);
  }

  const token = presentedToken(request);
  if (!token) {
    return json({ error: "Missing device token." }, 401);
  }

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) {
    return json({ error: "Body too large." }, 413);
  }
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw || "{}") as Record<string, unknown>;
  } catch {
    return json({ error: "Body must be JSON." }, 400);
  }

  const hash = createHash("sha256").update(token).digest("hex");
  const { data: device, error: deviceError } = await admin
    .from("app_management_devices")
    .select("id, team_id, name, serial, status")
    .eq("push_token_hash", hash)
    .maybeSingle();
  if (deviceError) {
    return json({ error: "Device lookup failed." }, 500);
  }
  if (!device) {
    return json({ error: "Unknown device or invalid token." }, 401);
  }

  // Serial optional hai, par bheja ho to milna chahiye: ek device ka token
  // doosre device ke naam par punch na daal sake.
  const serial = typeof body.serial === "string" ? body.serial.trim() : "";
  if (serial && serial.toLowerCase() !== device.serial.toLowerCase()) {
    return json(
      { error: "Serial does not match the device this token belongs to." },
      401,
    );
  }

  const userId =
    typeof body.userId === "string"
      ? body.userId.trim()
      : typeof body.userId === "number"
        ? String(body.userId)
        : "";
  if (!userId) {
    return json({ error: "userId (device ka enroll id) is required." }, 400);
  }

  const method =
    typeof body.method === "string" && METHODS.includes(body.method)
      ? body.method
      : "finger";
  const direction =
    typeof body.dir === "string" && DIRECTIONS.includes(body.dir)
      ? body.dir
      : "auto";

  const at = body.time ? new Date(String(body.time)) : new Date();
  if (Number.isNaN(at.getTime())) {
    return json({ error: "time must be an ISO timestamp." }, 400);
  }
  if (at.getTime() > Date.now() + FUTURE_TOLERANCE_MS) {
    return json({ error: "Punch time is in the future." }, 400);
  }

  const { data: enrollment, error: enrollError } = await admin
    .from("app_management_enrollments")
    .select("employee_id, enroll_id")
    .eq("device_id", device.id)
    .eq("enroll_id", userId)
    .maybeSingle();
  if (enrollError) {
    return json({ error: "Enrollment lookup failed." }, 500);
  }
  if (!enrollment) {
    return json(
      {
        error: `Enroll id ${userId} is not registered on ${device.name}. Add it on the Fingerprint Enrollment page.`,
      },
      404,
    );
  }

  const { data: employee, error: employeeError } = await admin
    .from("app_management_employees")
    .select("id, name, emp_code, active")
    .eq("id", enrollment.employee_id)
    .maybeSingle();
  if (employeeError || !employee) {
    return json({ error: "Employee lookup failed." }, 500);
  }
  if (!employee.active) {
    return json(
      { error: `${employee.name} is marked inactive; punch not recorded.` },
      409,
    );
  }

  const { data: settings } = await admin
    .from("app_management_settings")
    .select("duplicate_window_secs, allowed_methods")
    .eq("team_id", device.team_id)
    .maybeSingle();

  const allowed = settings?.allowed_methods ?? ["finger", "mobile", "manual"];
  if (!allowed.includes(method)) {
    return json(
      { error: `Punch method "${method}" is switched off for this team.` },
      403,
    );
  }

  // Ek ungli do baar padhi jaana aam baat hai. Ise error kehna galat hoga:
  // device wahi punch dobara bhejta rahega. Isliye "le liya, par naya nahi".
  const window = settings?.duplicate_window_secs ?? 60;
  if (window > 0) {
    const { data: near } = await admin
      .from("app_management_punches")
      .select("id")
      .eq("team_id", device.team_id)
      .eq("employee_id", employee.id)
      .gte("punched_at", new Date(at.getTime() - window * 1000).toISOString())
      .lte("punched_at", new Date(at.getTime() + window * 1000).toISOString())
      .limit(1);
    if ((near ?? []).length > 0) {
      return json(
        {
          ok: true,
          duplicate: true,
          employee: { name: employee.name, code: employee.emp_code },
          message: `Already have a punch for ${employee.name} within ${window} seconds.`,
        },
        200,
      );
    }
  }

  const { data: punch, error: insertError } = await admin
    .from("app_management_punches")
    .insert({
      team_id: device.team_id,
      employee_id: employee.id,
      device_id: device.id,
      punched_at: at.toISOString(),
      direction,
      method,
      source: "device",
      created_by: null,
    })
    .select("id, punched_at")
    .single();
  if (insertError) {
    return json({ error: insertError.message }, 500);
  }

  // Device bol raha hai, matlab zinda hai — status aur dono stamps saath me.
  // Isi se Biometric Devices page par "kab se chup hai" dikhta hai.
  await admin
    .from("app_management_devices")
    .update({
      last_punch_at: punch.punched_at,
      last_sync_at: new Date().toISOString(),
      status: "online",
    })
    .eq("id", device.id);

  return json(
    {
      ok: true,
      punch_id: punch.id,
      punched_at: punch.punched_at,
      direction,
      method,
      employee: { name: employee.name, code: employee.emp_code },
      device: device.name,
    },
    201,
  );
}

/** Device ko galat method par saaf jawab mile, 404 ka andaza nahi. */
export async function GET() {
  return json(
    {
      error: "Use POST with an x-device-token header.",
      example: {
        serial: "AW-ENT-1001",
        userId: "101",
        time: new Date().toISOString(),
        method: "finger",
        dir: "auto",
      },
    },
    405,
  );
}
