import { submitEnquiry } from "@/lib/platform/contact-api";
export const dynamic = "force-dynamic";
export const POST = (request: Request) => submitEnquiry(request, false);
