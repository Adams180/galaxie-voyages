import { recoveryReady } from "@/lib/platform/config";
import { submitClaim } from "@/lib/platform/recovery";
import { consumeRate, publicError, publicJson } from "@/lib/platform/private";

export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  if (!recoveryReady()) return Response.json({error:"unavailable"},{status:503});
  try {
    const body = await publicJson(request);
    await consumeRate(request,"claim",12);
    const reference = await submitClaim(body);
    return Response.json({received:true,reference},{status:202,headers:{"Cache-Control":"private, no-store"}});
  } catch (error) { return publicError(error); }
}
