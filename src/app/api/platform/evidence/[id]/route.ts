import { currentActor } from "@/lib/auth";
import { downloadEvidence } from "@/lib/platform/recovery";

export const dynamic = "force-dynamic";
export async function GET(_: Request,{params}: RouteContext<"/api/platform/evidence/[id]">) {
  const actor=await currentActor();
  try {
    if (!actor) throw new Error();
    const bytes=await downloadEvidence(actor,(await params).id);
    return new Response(new Uint8Array(bytes),{headers:{
      "Content-Type":"image/webp","Content-Disposition":'attachment; filename="evidence.webp"',
      "X-Content-Type-Options":"nosniff","Cache-Control":"private, no-store","X-Robots-Tag":"noindex,nofollow", "Referrer-Policy":"no-referrer",
    }});
  } catch {
    return new Response(null,{status:404,headers:{"Cache-Control":"private, no-store"}});
  }
}
