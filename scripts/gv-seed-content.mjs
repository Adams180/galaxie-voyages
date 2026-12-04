import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { routes, contact, galleryPageImages } from "../src/lib/data.ts";

const slug = (value) => value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g,"-");
const fr=JSON.parse(await readFile(new URL("../src/dictionaries/fr.json",import.meta.url),"utf8"));
const en=JSON.parse(await readFile(new URL("../src/dictionaries/en.json",import.meta.url),"utf8"));

export async function seedContent(db) {
  const contents={agencies:0,itineraries:0,gallery:0,pages:0,media:0};
  async function put(kind,key,data) {
    const rows=await db.query(`INSERT INTO gv.content(kind,slug,state,draft,published)
      VALUES ($1,$2,'published',$3,$3) ON CONFLICT (kind,slug) DO NOTHING RETURNING id`,[kind,key,data]);
    if (rows.rowCount) {
      const identifier=rows.rows[0].id;
      await db.query("INSERT INTO gv.content_revision(content_id,revision,state,data) VALUES ($1,1,'published',$2)",[identifier,data]);
      await db.query("INSERT INTO gv.audit(action,subject) VALUES ('baseline-content-imported',$1)",[identifier]);
      contents[kind]++;
      return identifier;
    }
    return (await db.query("SELECT id FROM gv.content WHERE kind=$1 AND slug=$2",[kind,key])).rows[0].id;
  }
  const agencies=new Map();
  for (const [order,agency] of contact.agencies.entries()) {
    const primary=agency.city==="Yaoundé";
    const id=await put("agencies",slug(agency.city),{
      frTitle:agency.city,enTitle:agency.city,city:agency.city,address:agency.area,order,
      phones:agency.phones.map((p)=>p.number),phoneCities:agency.phones.map((p)=>p.toCity??""),
      ...(primary?{corporatePhone:contact.phone,whatsapp:contact.whatsapp,email:contact.email,poBox:contact.poBox}:{}),
    });
    agencies.set(agency.city,id);
  }
  for (const [order,route] of routes.entries()) {
    await put("itineraries",slug(route.code),{
      frTitle:`${route.a} – ${route.b}`,enTitle:`${route.a} – ${route.b}`,origin:route.a,destination:route.b,
      code:route.code,order,bidirectional:route.bidirectional!==false,popular:route.popular===true,
      ...(route.hours!==undefined?{hours:route.hours}:{}),...(route.departures?{departures:route.departures}:{}),
      ...(agencies.has(route.a)?{originAgency:agencies.get(route.a)}:{}),...(agencies.has(route.b)?{destinationAgency:agencies.get(route.b)}:{}),
    });
  }
  const images=[];
  for (const url of galleryPageImages) {
    const buffer=await readFile(new URL("../public"+url,import.meta.url));
    const hash=createHash("sha256").update(buffer).digest("hex");
    const row=await db.query("INSERT INTO gv.media(sha256,url,thumb_url) VALUES ($1,$2,$2) ON CONFLICT DO NOTHING RETURNING id",[hash,url]);
    if (row.rowCount) contents.media++;
    images.push(row.rows[0]?.id??(await db.query("SELECT id FROM gv.media WHERE agency_id IS NULL AND sha256=$1",[hash])).rows[0].id);
  }
  await put("gallery","galaxie-voyages",{frTitle:"Galerie Galaxie Voyages",enTitle:"Galaxie Voyages gallery",images:[...new Set(images)],cover:images[0],
    frAlt:"Photographie de Galaxie Voyages",enAlt:"Galaxie Voyages photograph"});
  await put("pages","home-hero",{frTitle:fr.hero.title,enTitle:en.hero.title,frBody:fr.hero.subtitle,enBody:en.hero.subtitle,
    frCta:fr.hero.ctaPrimary,enCta:en.hero.ctaPrimary});
  return contents;
}
