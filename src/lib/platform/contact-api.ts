import "server-only";
import { Redis } from "@upstash/redis";
import { createHmac } from "node:crypto";
import { enquiryInput, acceptEnquiry } from "./enquiries";
import { consumeRate, publicError, publicField, publicJson } from "./private";
import { PlatformError } from "./db";
import { contactMail, redisConfig } from "./config";

export async function submitEnquiry(request:Request, service:boolean) {
  try {
    const body=await publicJson(request);
    const topic=service?publicField(body.variant,20,true):"contact";
    if (!["contact","rental","deposit"].includes(topic) || service && topic==="contact") throw new PlatformError("invalid");
    if (body.website) throw new PlatformError("invalid");
    if (process.env.GV_DATABASE_URL && process.env.GV_PRIVATE_DATA_KEY) await consumeRate(request,"enquiry",24);
    else {
      if (!contactMail()) return Response.json({enabled:false},{status:503});
      const settings=redisConfig();
      if (!settings || !process.env.AUTH_SECRET) return Response.json({enabled:false},{status:503});
      const redis=new Redis(settings);
      const address=process.env.VERCEL ? request.headers.get("x-vercel-forwarded-for") ?? "unknown" : "local";
      const hash=createHmac("sha256",process.env.AUTH_SECRET).update(address.split(",")[0]).digest("hex");
      const count=await redis.eval<[], number>("local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],3600) end; return n",
        [`gv:contact:rate:${hash}`],[]);
      if (count>24) throw new PlatformError("limited");
    }
    const raw=service&&body.fields&&typeof body.fields==="object"?body.fields as Record<string,unknown>:body;
    const result=await acceptEnquiry(topic,enquiryInput(raw),body.requestId,null);
    if (!result.accepted && !result.sent) return Response.json({enabled:false},{status:503});
    return Response.json({enabled:true,...result},{status:result.accepted?202:200,headers:{"Cache-Control":"private, no-store"}});
  } catch (error) { return publicError(error); }
}
