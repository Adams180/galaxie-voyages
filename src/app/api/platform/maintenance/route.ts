import { maintenance,runAuthorized } from "@/lib/platform/jobs";
export const dynamic="force-dynamic";
export async function POST(request:Request) {
  if (!runAuthorized(request)) return new Response(null,{status:404});
  try {
    return Response.json(await maintenance(),{headers:{"Cache-Control":"no-store"}});
  } catch {
    return Response.json({error:"unavailable"},{status:503,headers:{"Cache-Control":"no-store"}});
  }
}
