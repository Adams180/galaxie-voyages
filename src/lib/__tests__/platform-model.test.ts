import assert from "node:assert/strict";
import { test } from "node:test";
import { approvedLink, slugify, kind } from "../platform/catalog-model.ts";
import { canAssign, globalScope, hasCapability, type Actor } from "../platform/permissions.ts";

const territory={agency_id:"agency-a",itinerary_id:"itinerary-a"};
const actor:Actor={id:"employee",email:"fixture@example.invalid",name:"Fixture",fresh:true,assignments:[{bundle:"agency-it",...territory}]};

test("a scoped posting permission cannot be widened by a different agency or itinerary",()=>{
  assert.equal(hasCapability(actor,"publish",territory),true);
  assert.equal(hasCapability(actor,"publish",{...territory,agency_id:"agency-b"}),false);
  assert.equal(hasCapability(actor,"publish",{...territory,itinerary_id:"route-b"}),false);
  assert.equal(hasCapability(actor,"publish",globalScope),false);
});

test("multiple assignment bundles do not combine rights and scope across assignments",()=>{
  const composite:Actor={...actor,assignments:[...actor.assignments,{bundle:"viewer",...globalScope}]};
  assert.equal(hasCapability(composite,"read",globalScope),true);
  assert.equal(hasCapability(composite,"publish",globalScope),false);
});

test("corporate administrators require fresh identity and cannot grant privileged bundles",()=>{
  const corporate:Actor={...actor,assignments:[{bundle:"corporate",...globalScope}]};
  assert.equal(canAssign(corporate,{bundle:"custodian",...territory}),true);
  assert.equal(canAssign({...corporate,fresh:false},{bundle:"editor",...globalScope}),false);
  assert.equal(canAssign(corporate,{bundle:"corporate",...globalScope}),false);
  assert.equal(canAssign(corporate,{bundle:"technical",...globalScope}),false);
});

test("supported legacy publishers retain newsroom access without structured authority",()=>{
  const legacy:Actor={...actor,id:null,assignments:[{bundle:"publisher",...globalScope},{bundle:"moderator",...globalScope}]};
  assert.equal(hasCapability(legacy,"news",globalScope),true);
  assert.equal(hasCapability(legacy,"moderate",globalScope),true);
  assert.equal(hasCapability(legacy,"edit",globalScope),false);
  assert.equal(hasCapability(legacy,"users",globalScope),false);
});

test("navigation rejects open redirects, userinfo and executable schemes",()=>{
  for (const href of ["//example.invalid","https://www.galaxievoyages.cm@example.invalid/","/\\example.invalid","javascript:alert(1)","https://example.invalid","/%2fexample.invalid"]) assert.equal(approvedLink(href),false,href);
  assert.equal(approvedLink("/en/destinations?from=Yaounde"),true);
  assert.equal(approvedLink("https://www.galaxievoyages.cm/en/contact"),true);
  assert.equal(approvedLink("https://wa.me/237000000000"),true);
});

test("stable itinerary slugs normalize accents and keep closed module names",()=>{
  assert.equal(slugify("Yaoundé — Djoum"),"yaounde-djoum");
  assert.equal(kind("itineraries"),"itineraries");
  assert.equal(kind("constructor"),undefined);
});
