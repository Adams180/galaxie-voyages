import "server-only";
import { contact, routes as baseline, type Route } from "@/lib/data";
import { catalogEnabled, publicRecords, type PublicRecord } from "./catalog";
import { publishedMedia } from "./media";
import type { Payload } from "./catalog-model";

export type LocalLang = "fr"|"en";
export const text=(data:Payload,key:"Title"|"Body"|"Meta"|"Instructions"|"Exception"|"Access"|"Faq"|"Cta",lang:LocalLang)=>String(data[lang+key]??data["fr"+key]??"");
export const list=(value:Payload[string]|undefined)=>Array.isArray(value)?value:[];
export const tel=(value:string)=>"tel:"+value.replace(/[^+\d]/g,"");
export const wa=(value:string)=>"https://wa.me/"+value.replace(/\D/g,"");
export const unexpired=(value:Payload[string]|undefined)=>!!value && Date.parse(String(value))>Date.now();
export type PublicRoute=Route & { id?:string;slug?:string; agencyIds?:string[]; suspended?:boolean; description?:Payload };

export async function siteRoutes():Promise<PublicRoute[]> {
  if (!catalogEnabled()) return baseline;
  return (await publicRecords("itineraries")).map(({id,slug,data})=>({
    id,slug,code:String(data.code??slug),a:String(data.origin),b:String(data.destination),
    hours:typeof data.hours==="number"?data.hours:undefined,
    departures:data.suspended===true?undefined:list(data.departures),
    bidirectional:data.bidirectional===true,popular:data.popular===true,suspended:data.suspended===true,description:data,
    agencyIds:[data.originAgency,data.destinationAgency].filter((value):value is string=>typeof value==="string"),
  }));
}
export async function siteContact() {
  if (!catalogEnabled()) return contact;
  const entries=await publicRecords("agencies");
  const primary=entries.find((entry)=>entry.slug==="yaounde");
  const agencyDirectory=entries.map(({id,slug,data})=>({
    id,slug,city:String(data.city),area:String(data.address),
    phones:list(data.phones).map((number,index)=>({number,toCity:list(data.phoneCities)[index]})),
  }));
  const data=primary?.data;
  return {
    phone:String(data?.corporatePhone??list(data?.phones)[0]??""),
    whatsapp:String(data?.whatsapp??""),email:String(data?.email??""),
    addressLine:String(data?.address??""),city:String(data?.city??""),poBox:String(data?.poBox??""),
    agencies:agencyDirectory,
  };
}
export async function siteNavigation(lang:LocalLang) {
  return (await publicRecords("navigation")).filter((row)=>row.data.link).map(({id,data})=>({
    id,href:String(data.link),label:text(data,"Title",lang),footer:data.footer===true,formerPath:typeof data.formerPath==="string"?data.formerPath:null,
  }));
}
export async function imageFor(record:PublicRecord) {
  const id=record.data.image;
  if (typeof id!=="string") return undefined;
  return (await publishedMedia([id]).catch(()=>[]))[0]?.url;
}
