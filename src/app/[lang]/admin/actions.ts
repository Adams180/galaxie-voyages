"use server";

import { redirect } from "next/navigation";
import { currentActor } from "@/lib/auth";
import { changeAccount } from "@/lib/platform/accounts";
import { changeContent, setReviewPolicy } from "@/lib/platform/catalog";
import { kind } from "@/lib/platform/catalog-model";
import { changeRecovery, changeClaim, uploadEvidence, staffExactLookup } from "@/lib/platform/recovery";
import { changeEnquiry } from "@/lib/platform/enquiries";
import { changeMedia, uploadMedia } from "@/lib/platform/media";
import { field, id, PlatformError } from "@/lib/platform/db";

export async function adminMutation(form:FormData) {
  const lang=form.get("lang")==="en"?"en":"fr";
  const actor=await currentActor();
  if (!actor) redirect(`/${lang}/admin/signin`);
  const raw=String(form.get("area")??"");
  const catalogKind=kind(raw);
  const area=catalogKind ?? (["users","recovery","claims","inbox","media","settings"].includes(raw)?raw:"");
  let target=`/${lang}/admin${area?"/"+(area==="claims"?"recovery":area):""}`;
  let code="saved";
  try {
    const operation=field(form,"op",32,true);
    if (catalogKind) {
      const identifier=field(form,"id",36);
      if (identifier) target+=`/${id(identifier)}`;
      else if (operation==="save") target+="/new";
      const saved=await changeContent(actor,operation,catalogKind,form);
      target=`/${lang}/admin/${catalogKind}/${saved}`;
    } else if (area==="users") await changeAccount(actor,operation,form);
    else if (area==="media") {
      if (operation==="upload") await uploadMedia(actor,field(form,"agency",36)||null,form.getAll("images").filter((value):value is File=>value instanceof File));
      else if (["archive","restore"].includes(operation)) await changeMedia(actor,id(field(form,"id",36,true)),operation==="restore");
      else throw new PlatformError("invalid");
    } else if (area==="recovery") {
      if (operation==="lookup") {
        const record=await staffExactLookup(actor,form);
        if (!record) throw new PlatformError("missing");
        target+=`/item/${record}`;
      } else if (operation==="evidence") {
        const file=form.get("file");
        if (!(file instanceof File)) throw new PlatformError("invalid");
        const record=id(field(form,"id",36,true));
        target+=`/item/${record}`;
        await uploadEvidence(actor,record,file);
      } else {
        const result=await changeRecovery(actor,operation,form);
        if (operation!=="transfer") target+=`/item/${result.id}`;
        if (result.duplicate) code="duplicate";
      }
    } else if (area==="claims") {
      const record=id(field(form,"id",36,true));
      target+=`/claim/${record}`;
      await changeClaim(actor,operation,form);
    } else if (area==="inbox") {
      target+=`/${id(field(form,"id",36,true))}`;
      await changeEnquiry(actor,operation,form);
    } else if (area==="settings" && operation==="policy") {
      const selected=kind(form.get("module"));
      if (!selected) throw new PlatformError("invalid");
      await setReviewPolicy(actor,selected,form.get("required")==="on");
    } else throw new PlatformError("invalid");
  } catch (error) {
    code=error instanceof PlatformError?error.code:"unavailable";
  }
  redirect(`${target}?result=${code}`);
}
