import { currentActor } from "@/lib/auth";
import { loadMedia } from "@/lib/platform/media";

export const dynamic = "force-dynamic";
export async function GET(request: Request,{params}: RouteContext<"/api/platform/media/[id]">) {
  const url=new URL(request.url);
  const admin=url.searchParams.get("preview")==="1";
  const actor=admin?await currentActor():null;
  if (admin && !actor) return new Response(null,{status:404});
  try {
    const {id}=await params;
    const bytes=await loadMedia(id,url.searchParams.get("size")==="thumb",actor);
    return new Response(new Uint8Array(bytes),{headers:{"Content-Type":"image/webp","X-Content-Type-Options":"nosniff","Cache-Control":admin?"private, no-store":"no-cache"}});
  } catch {
    return new Response(null,{status:404,headers:{"Cache-Control":"no-store"}});
  }
}
