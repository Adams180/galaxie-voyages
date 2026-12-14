import { handlers } from "@/lib/auth";
import type { NextRequest } from "next/server";

async function authRoute(request:NextRequest, context:RouteContext<"/api/auth/[...nextauth]">) {
  const {nextauth}=await context.params;
  // The sign-in form admits requests through its neutral server action. Keep
  // Auth.js callback, session and sign-out paths available to the browser.
  if (nextauth[0]==="signin") return new Response(null,{
    status:303,headers:{Location:"/fr/admin/signin","Cache-Control":"no-store"},
  });
  return request.method==="POST" ? handlers.POST(request) : handlers.GET(request);
}

export {authRoute as GET,authRoute as POST};
