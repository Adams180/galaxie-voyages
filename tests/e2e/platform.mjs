import assert from "node:assert/strict";
import { execFile,execFileSync,spawn } from "node:child_process";
import { randomBytes,randomUUID } from "node:crypto";
import { access,mkdir } from "node:fs/promises";
import { createServer } from "node:http";
import { createServer as createSocket } from "node:net";
import { join } from "node:path";
import { once } from "node:events";
import { promisify } from "node:util";
import { chromium,expect } from "@playwright/test";
import { Pool } from "pg";
import sharp from "sharp";

const run=promisify(execFile);
const wait=(ms)=>new Promise((resolve)=>setTimeout(resolve,ms));
const suffix=randomBytes(4).toString("hex");
const pgName="gv-web-test-db-"+suffix;
const redisName="gv-web-test-kv-"+suffix;
const password=randomBytes(20).toString("hex");
const evidence=process.env.GV_EVIDENCE_DIR;
const emails={tech:"technical@example.invalid",a:"agency-a@example.invalid",b:"agency-b@example.invalid",news:"publisher@example.invalid"};
const mail=new Map();
const output=[];
let bridge,app,browser,pool;
const docker=(args,environment=process.env)=>execFileSync("docker",args,{encoding:"utf8",env:environment,stdio:["ignore","pipe","pipe"]}).trim();
const verify=(name)=>console.log(`PASS ${name}`);
const listen=async(server)=>{server.listen(0,"127.0.0.1");await once(server,"listening");return server.address().port;};
async function eventually(operation,timeout=30_000) {
  const deadline=Date.now()+timeout;
  while(Date.now()<deadline) {
    try {const result=await operation();if(result)return result;}catch{}
    await wait(300);
  }
  throw new Error("Timed out waiting for disposable fixture readiness.");
}

async function redisCommand(command) {
  const args=command.map((value)=>typeof value==="string"?value:JSON.stringify(value));
  const {stdout}=await run("docker",["exec",redisName,"redis-cli","--json",...args],{timeout:5000,maxBuffer:4_000_000});
  return {result:JSON.parse(stdout)};
}

async function fixture() {
  docker(["run","--rm","-d","--name",pgName,"-e","POSTGRES_PASSWORD","-p","127.0.0.1::5432","postgres:16-alpine"],
    {...process.env,POSTGRES_PASSWORD:password});
  docker(["run","--rm","-d","--name",redisName,"redis:7-alpine"]);
  const dbPort=docker(["port",pgName,"5432/tcp"]).split(":").at(-1);
  const database=`postgresql://postgres:${password}@127.0.0.1:${dbPort}/postgres`;
  pool=new Pool({connectionString:database,connectionTimeoutMillis:500});
  await eventually(async()=>{await pool.query("SELECT 1");return true;});
  const socket=createSocket();
  const webPort=await listen(socket);
  await new Promise((resolve)=>socket.close(resolve));
  const origin=`http://127.0.0.1:${webPort}`;
  bridge=createServer(async (request,response)=>{
    let raw="";
    for await (const chunk of request) {
      raw+=chunk;
      if(raw.length>5_000_000){response.writeHead(413).end();return;}
    }
    response.setHeader("Content-Type","application/json");
    try {
      if(request.url==="/scan"){
        if (request.headers.authorization!=="Bearer synthetic-fixture-scan") response.writeHead(403).end("{}");
        else response.end(JSON.stringify({clean:true}));
        return;
      }
      const body=JSON.parse(raw);
      if (request.url==="/mail") {
        const link=body.text.match(/https?:\/\/[^\s]+/)?.[0];
        if (!link||new URL(link).origin!==origin) throw new Error("Unexpected fixture link");
        mail.set(body.to[0],link);
        response.end(JSON.stringify({id:"fixture-delivery"}));
        return;
      }
      if(request.headers.authorization!=="Bearer synthetic-fixture-redis"){
        response.writeHead(403).end("{}");return;
      }
      if(request.url==="/pipeline"){
        const results=[];
        for(const command of body) results.push(await redisCommand(command));
        response.end(JSON.stringify(results));
      }else response.end(JSON.stringify(await redisCommand(body)));
    } catch {response.writeHead(502).end(JSON.stringify({error:"fixture command failed"}));}
  });
  const edgePort=await listen(bridge);
  const env={
    ...process.env, GV_DATABASE_URL:database, GV_MIGRATION_DATABASE_URL:database, GV_CONTENT_LIVE:"true",
    KV_REST_API_URL:`http://127.0.0.1:${edgePort}`, KV_REST_API_TOKEN:"synthetic-fixture-redis",
    AUTH_URL:origin, AUTH_SECRET:randomBytes(36).toString("hex"),
    GV_FIXTURE:"local", GV_FIXTURE_MAILBOX:`http://127.0.0.1:${edgePort}/mail`, GV_VERIFIED_SENDER_DOMAIN:"example.invalid",
    AUTH_EMAIL_FROM:"Galaxie Fixture <office@example.invalid>", NEWS_PUBLISHER_EMAILS:emails.news,
    GV_BOOTSTRAP_EMAIL:emails.tech, GV_PRIVATE_DATA_KEY:randomBytes(32).toString("hex"), GV_RECOVERY_RETENTION_DAYS:"1",
    GV_PRIVATE_SCAN_URL:`http://127.0.0.1:${edgePort}/scan`, GV_PRIVATE_SCAN_TOKEN:"synthetic-fixture-scan",
    NEWS_ADMIN_TOKEN:randomBytes(16).toString("hex"), NEWS_LEGACY_CUTOVER:"false", NEXT_TELEMETRY_DISABLED:"1",
  };
  for (const marker of ["VERCEL","VERCEL_URL","VERCEL_ENV","RESEND_API_KEY","BLOB_READ_WRITE_TOKEN"]) delete env[marker];
  const dbScript=(...args)=>execFileSync(process.execPath,["--experimental-strip-types","scripts/gv-db.mjs",...args],{env,encoding:"utf8"});
  dbScript("migrate");
  const seeded=dbScript("seed-content");
  assert.match(seeded,/"itineraries":5/);
  assert.match(seeded,/"agencies":4/);
  const again=dbScript("seed-content");
  assert.match(again,/"agencies":0,"itineraries":0,"gallery":0,"pages":0,"media":0/);
  dbScript("bootstrap","Fixture Administrator");
  await redisCommand(["RPUSH","galaxie:comments",JSON.stringify({id:"legacy-fixture-comment",name:"Fixture visitor",text:"Synthetic pre-moderation comment",ts:Date.now()})]);
  verify("PostgreSQL schema, baseline migration, idempotent replay and controlled bootstrap");
  app=spawn(process.execPath,["node_modules/next/dist/bin/next",process.env.GV_TEST_DEV==="1"?"dev":"start","-H","127.0.0.1","-p",String(webPort)],{env,windowsHide:true});
  for(const stream of [app.stdout,app.stderr])stream.on("data",(chunk)=>{if(output.length<100)output.push(chunk.toString().replaceAll(password,"[redacted]"));});
  await eventually(async()=> (await fetch(origin+"/en/admin/signin")).ok,90_000);
  const custom=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
  const installed="C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
  const executablePath=custom||(await access(installed).then(()=>installed,()=>undefined));
  browser=await chromium.launch({executablePath,headless:true});
  return {origin,legacyToken:env.NEWS_ADMIN_TOKEN};
}

async function screenshot(page,name) {
  if (evidence) {await mkdir(evidence,{recursive:true});await page.screenshot({path:join(evidence,name+".png"),fullPage:true,animations:"disabled",caret:"initial"});}
}
async function signIn(page,origin,email) {
  mail.delete(email);
  await page.goto(origin+"/en/admin/signin");
  await page.getByRole("textbox",{name:"Email address"}).fill(email);
  await page.getByRole("button",{name:"Send sign-in link"}).click();
  await page.waitForURL("**/signin?sent=1");
  const link=await eventually(()=>mail.get(email),12_000);
  const destination=new URL(link).searchParams.get("callbackUrl");
  const response=await page.goto(link);
  assert.ok(response?.ok);
  if (new URL(page.url()).pathname!=="/en/admin") {
    const state=(await pool.query("SELECT status FROM gv.account WHERE email=$1",[email])).rows[0]?.status??"legacy";
    const session=await page.request.get(origin+"/api/auth/session").then((result)=>result.json()).catch(()=>null);
    const intended=destination?new URL(destination,origin).pathname:"missing";
    throw new Error(`Sign-in ended at ${new URL(page.url()).pathname} (link destination ${intended}, account ${state}, session ${session?.user?"present":"absent"}).`);
  }
  const session=await page.request.get(origin+"/api/auth/session").then((result)=>result.json());
  assert.equal(session.user?.email,email);
  assert.equal("sessionToken" in session,false);
  assert.equal("userId" in session,false);
  return link;
}
const click=async(page,name,result="saved")=>{
  await Promise.all([
    page.waitForResponse((response)=>response.request().method()==="POST"&&new URL(response.url()).pathname.startsWith("/en/admin")),
    page.getByRole("button",{name,exact:true}).click(),
  ]);
  await page.waitForURL((url)=>url.searchParams.get("result")===result);
};
async function openResult(page,pattern){
  await page.getByRole("link",{name:pattern}).first().click();
}
async function publicPost(page,origin,path,data){
  return page.request.post(origin+path,{headers:{origin,"content-type":"application/json"},data});
}

try {
  const {origin,legacyToken}=await fixture();
  const clean=await browser.newPage();
  await clean.goto(origin+"/en/admin");
  await clean.waitForURL("**/signin");
  await clean.getByRole("textbox",{name:"Email address"}).fill("unknown@example.invalid");
  await clean.getByRole("button",{name:"Send sign-in link"}).click();
  await clean.waitForURL("**/signin?sent=1");
  assert.equal(mail.has("unknown@example.invalid"),false);
  const techContext=await browser.newContext({viewport:{width:1360,height:900}});
  const tech=await techContext.newPage();
  const signInLink=await signIn(tech,origin,emails.tech);
  assert.ok(signInLink);
  await screenshot(tech,"01-admin-dashboard");
  const replay=await clean.goto(signInLink);
  assert.ok(replay?.url().includes("/api/auth/error")||clean.url().includes("error")||clean.url().includes("signin"));
  verify("Unauthenticated workspace, neutral unknown-account handling, Auth.js magic link and token replay");

  await tech.goto(origin+"/en/admin/itineraries/new");
  await tech.getByLabel("French title").fill("Itinéraire fictif");
  await tech.getByLabel("English title").fill("Synthetic route");
  await tech.getByLabel("Origin city").fill("Fixtureville");
  await tech.getByLabel("Destination city").fill("Test Junction");
  await tech.getByLabel("Feature this route").check();
  await click(tech,"Save draft");
  const routeAdmin=tech.url().split("?")[0];
  const routeId=routeAdmin.split("/").at(-1);
  await clean.goto(origin+"/en/destinations");
  await expect(clean.getByText("Fixtureville",{exact:false})).toHaveCount(0);
  await tech.getByRole("link",{name:"Preview draft"}).click();
  await expect(tech.getByRole("heading",{name:"Synthetic route"})).toBeVisible();
  await tech.goto(routeAdmin);
  await screenshot(tech,"02-admin-itinerary");
  await click(tech,"Publish");
  const stale = await tech.context().newPage();
  await stale.goto(routeAdmin);
  await tech.getByLabel("English description").fill("Verified synthetic route update.");
  await click(tech,"Save draft");
  await stale.getByLabel("English description").fill("Stale update.");
  await click(stale,"Save draft","conflict");
  await clean.goto(origin+"/en/destinations?from=Fixtureville");
  await expect(clean.getByRole("link",{name:/Fixtureville.*Test Junction/}).first()).toBeVisible();
  await expect(clean.getByText("Timetable unavailable",{exact:false}).first()).toBeAttached();
  await tech.goto(routeAdmin);
  await tech.locator('input[name="scheduled"]').fill(new Date(Date.now()+30*60_000).toISOString().slice(0,16));
  await click(tech,"Schedule");
  await clean.goto(origin+"/en/destinations/synthetic-route");
  await expect(clean.getByText("Verified synthetic route update.")).toHaveCount(0);
  await pool.query("UPDATE gv.content SET scheduled_at=clock_timestamp()-interval '1 second' WHERE id=$1",[routeId]);
  await clean.reload();
  await expect(clean.getByText("Verified synthetic route update.")).toBeVisible();
  await click(tech,"Unpublish");
  await clean.goto(origin+"/en/destinations?from=Fixtureville");
  await expect(clean.getByText("Test Junction").first()).toHaveCount(0);
  verify("Browser draft, preview, publish, timed visibility, unknown timetable, stale edit rejection and unpublish");

  const agencies=(await pool.query("SELECT id,slug FROM gv.content WHERE kind='agencies' ORDER BY slug")).rows;
  const a=agencies[0],b=agencies[1];
  for (const [email,name,agency] of [[emails.a,"Fixture Agency A",a],[emails.b,"Fixture Agency B",b]]) {
    await tech.goto(origin+"/en/admin/users");
    await tech.getByLabel("Full name").fill(name);
    await tech.getByLabel("Email",{exact:true}).fill(email);
    await click(tech,"Create invitation");
    const account=tech.locator("details").filter({hasText:email});
    await account.locator("summary").click();
    await account.getByLabel("Responsibility").selectOption("custodian");
    await account.getByLabel("Agency",{exact:true}).selectOption(agency.id);
    await click(tech,"Grant permission");
  }
  const aStaff=await browser.newPage(), bStaff=await browser.newPage();
  await signIn(aStaff,origin,emails.a);
  await signIn(bStaff,origin,emails.b);
  const noUsers=await aStaff.goto(origin+"/en/admin/users");
  assert.ok([200,404].includes(noUsers.status()));
  await expect(aStaff.getByText("Fixture Agency B", {exact:true})).toHaveCount(0);
  await expect(aStaff.getByRole("button",{name:"Create invitation"})).toHaveCount(0);
  verify("Named invitations, scoped bundles and administrative route denial");

  await aStaff.goto(origin+"/en/admin/recovery");
  await aStaff.getByText("Register a found item",{exact:true}).click();
  await aStaff.getByLabel("Custody agency").selectOption(a.id);
  await aStaff.getByLabel("Date found").fill(new Date(Date.now()-3*86400_000).toISOString().slice(0,10));
  await aStaff.getByLabel("Location found").fill("Synthetic location");
  await aStaff.getByLabel("Holder",{exact:false}).fill("Synthetic Holder");
  await aStaff.getByLabel("Exact identifier for matching").fill("SYN-ID-00382");
  await click(aStaff,"Register");
  const itemUrl=aStaff.url().split("?")[0];
  const itemId=itemUrl.split("/").at(-1);
  await click(aStaff,"Verify");
  const photo=await sharp({create:{width:36,height:27,channels:3,background:"#3b556e"}}).png().toBuffer();
  await aStaff.getByLabel("Private evidence",{exact:false}).setInputFiles({name:"fictional.png",mimeType:"image/png",buffer:photo});
  await click(aStaff,"Upload evidence");
  const imagePath=await aStaff.getByRole("link",{name:"Download private evidence"}).getAttribute("href");
  assert.equal((await clean.request.get(origin+imagePath)).status(),404);
  assert.equal((await bStaff.request.get(origin+imagePath)).status(),404);
  assert.equal((await aStaff.request.get(origin+imagePath)).status(),200);
  await bStaff.goto(itemUrl);
  await expect(bStaff.getByRole("alert")).toHaveText("This record is unavailable.");
  const claim=await publicPost(clean,origin,"/api/platform/claims",{category:"nationalId",identifier:"SYN-ID-00382",applicant:"Fictional claimant",contact:"claim@example.invalid",consent:true,requestId:randomUUID()});
  const claimData=await claim.json();
  assert.equal(claim.status(),202);
  assert.deepEqual(Object.keys(claimData).sort(),["received","reference"]);
  const unmatched=await publicPost(clean,origin,"/api/platform/claims",{category:"nationalId",identifier:"UNMATCHED-77701",applicant:"Fictional claimant",contact:"claim@example.invalid",consent:true,requestId:randomUUID()});
  assert.equal(unmatched.status(),202);
  assert.deepEqual(Object.keys(await unmatched.json()).sort(),Object.keys(claimData).sort());
  const screenshotPage=await browser.newPage({viewport:{width:393,height:852}});
  await screenshotPage.goto(origin+"/fr/lost-found");
  await expect(screenshotPage.getByRole("heading",{name:"Objets et documents retrouvés"})).toBeVisible();
  assert.equal(await screenshotPage.evaluate(()=>document.documentElement.scrollWidth),393);
  await screenshot(screenshotPage,"03-passenger-recovery-mobile");
  await aStaff.getByLabel("Receiving agency").selectOption(b.id);
  await click(aStaff,"Propose transfer");
  await bStaff.goto(origin+"/en/admin/recovery");
  await click(bStaff,"Confirm receipt");
  assert.equal((await aStaff.request.get(origin+imagePath)).status(),404);
  assert.equal((await bStaff.request.get(origin+imagePath)).status(),200);
  await bStaff.goto(origin+"/en/admin/recovery");
  await openResult(bStaff,new RegExp(claimData.reference));
  await bStaff.getByLabel("I verified proof of ownership in person.").check();
  await click(bStaff,"Verify");
  await bStaff.goto(itemUrl);
  await bStaff.getByLabel("I confirm the physical handover",{exact:false}).check();
  await click(bStaff,"Confirm handover");
  await click(bStaff,"Close");
  await bStaff.getByLabel("I confirm the physical handover",{exact:false}).check();
  await click(bStaff,"Apply retention");
  assert.equal((await bStaff.request.get(origin+imagePath)).status(),404);
  assert.equal((await pool.query("SELECT private_payload FROM gv.recovery WHERE id=$1",[itemId])).rows[0].private_payload,null);
  verify("Private intake and evidence, neutral matched/unmatched responses, cross-agency refusal, transfer receipt, verified return and retention");

  await tech.goto(origin+"/en/admin/media");
  await tech.getByLabel("JPEG, PNG or WebP photos",{exact:false}).setInputFiles({name:"not-an-image.png",mimeType:"image/png",buffer:Buffer.from("not an image")});
  await click(tech,"Upload","invalid");
  await tech.getByLabel("JPEG, PNG or WebP photos",{exact:false}).setInputFiles({name:"synthetic.png",mimeType:"image/png",buffer:photo});
  await click(tech,"Upload");
  const asset=(await pool.query("SELECT id,url FROM gv.media WHERE image_bytes IS NOT NULL")).rows[0];
  assert.equal((await clean.request.get(origin+asset.url)).status(),404);
  await tech.goto(origin+"/en/admin/gallery/new");
  await tech.getByLabel("French title").fill("Album fictif");
  await tech.getByLabel("English title").fill("Fixture album");
  await tech.getByLabel("Available photos",{exact:true}).selectOption(asset.id);
  await tech.getByRole("button",{name:"Add photo",exact:true}).click();
  await click(tech,"Save draft");
  await click(tech,"Publish");
  assert.equal((await clean.request.get(origin+asset.url)).status(),200);
  const assetPath=origin+"/en/admin/media";
  await tech.goto(assetPath);
  const card=tech.locator("article").filter({hasText:asset.id});
  await card.getByRole("button",{name:"Archive",exact:true}).click();
  await tech.waitForURL("**/media?result=conflict");
  verify("Image content validation, optimization, private draft media, album publication and reference-aware retirement");

  const enquiry=await publicPost(clean,origin,"/api/contact",{name:"Fictional sender",phone:"+237600000000",message:"Synthetic enquiry",requestId:randomUUID()});
  assert.equal(enquiry.status(),202);
  const enquiryResult=await enquiry.json();
  assert.equal(enquiryResult.sent,false);
  await tech.goto(origin+"/en/admin/inbox");
  await openResult(tech,new RegExp(enquiryResult.reference));
  await expect(tech.getByText("Synthetic enquiry")).toBeVisible();
  await click(tech,"Resolved");
  verify("Contact submission reaches authorized inbox without claiming email delivery");

  const article=await clean.request.post(origin+"/api/news",{headers:{"x-news-token":legacyToken},data:{title:"Synthetic legacy item",body:"Fixture legacy content"}});
  assert.equal(article.status(),201);
  // Existing Redis newsroom remains the live legacy data authority in the fixture.
  await clean.goto(origin+"/en/news");
  await expect(clean.getByText("Synthetic legacy item").first()).toBeVisible();
  const comments=await clean.request.get(origin+"/api/comments?scope=general").then((response)=>response.json());
  assert.match(JSON.stringify(comments),/Synthetic pre-moderation comment/);
  const news=await browser.newPage();
  await signIn(news,origin,emails.news);
  await news.goto(origin+"/en/newsroom");
  await expect(news.getByText("Synthetic legacy item").first()).toBeVisible();
  await news.getByRole("link",{name:"Edit",exact:true}).first().click();
  const editUrl=news.url();
  const oldEditor=await browser.newContext({storageState:await news.context().storageState()});
  const oldPage=await oldEditor.newPage();
  await oldPage.goto(editUrl);
  await news.locator('[name="fr_title"]').fill("Synthetic revised article");
  await news.getByRole("button",{name:"Save",exact:true}).click();
  await news.waitForURL("**/newsroom?saved=1");
  await oldPage.locator('[name="fr_title"]').fill("Stale synthetic newsroom edit");
  await oldPage.getByRole("button",{name:"Save",exact:true}).click();
  await oldPage.waitForURL("**?error=edit-conflict");
  await expect(oldPage.getByRole("alert")).toContainText("This article changed.");
  await oldEditor.close();
  await news.goto(editUrl);
  await news.getByRole("button",{name:"Restore",exact:true}).last().click();
  await news.waitForURL("**?restored=1");
  await expect(news.locator('[name="fr_title"]')).toHaveValue("Synthetic legacy item");
  verify("Legacy articles and comments migrated, publisher admission, stale newsroom edit rejected and revision restored");

  await tech.goto(origin+"/en/admin/users");
  const account=tech.locator("details").filter({hasText:emails.a});
  await account.locator("summary").click();
  await click(tech,"Revoke");
  const revoked=await aStaff.request.get(origin+"/api/auth/session").then((response)=>response.json());
  assert.equal(revoked.user,undefined);
  await aStaff.goto(origin+"/en/admin/recovery");
  await aStaff.waitForURL("**/signin");
  const sitemap=await clean.request.get(origin+"/sitemap.xml").then((response)=>response.text());
  assert.ok(!sitemap.includes("/admin")&&!sitemap.includes(routeId)&&!sitemap.includes("synthetic-route"));
  const full=(await pool.query("SELECT count(*)::int count FROM gv.audit")).rows[0].count;
  assert.ok(full>15);
  await assert.rejects(()=>pool.query("UPDATE gv.audit SET action='tampered'"),/immutable audit history/);
  verify("Immediate session revocation, unpublished exclusion from sitemap and protected audit history");
  console.log("Galaxie integrated browser qualification passed using disposable services.");
} catch(error) {
  console.error(error instanceof Error?error.message:"Fixture failure");
  if (process.env.GV_TEST_DEBUG==="1") for(const line of output) {
    if (!/token=|postgresql:|Bearer |(?:vm|authjs)\.session-token/i.test(line)) console.error(line.trim());
  }
  process.exitCode=1;
} finally {
  await browser?.close();
  if(app){const done=once(app,"exit").catch(()=>{});app.kill();await Promise.race([done,wait(2000)]);}
  if(bridge) await new Promise((resolve)=>bridge.close(resolve));
  await pool?.end();
  for(const name of [redisName,pgName])try{docker(["stop",name]);}catch{}
}
