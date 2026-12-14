"use client";
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";

export function AdminForm({ action, children, className }: { action:(data:FormData)=>void|Promise<void>; children:ReactNode; className?:string }) {
  const dirty=useRef(false);
  useEffect(()=>{
    const listener=(event:BeforeUnloadEvent)=>{
      if (!dirty.current) return;
      event.preventDefault();
      event.returnValue="";
    };
    window.addEventListener("beforeunload",listener);
    return ()=>window.removeEventListener("beforeunload",listener);
  },[]);
  return <form className={className} action={action} onChange={()=>{dirty.current=true;}} onSubmit={()=>{dirty.current=false;}}>{children}</form>;
}

export function Submit({ children, name, value, secondary=false }: {children:ReactNode;name?:string;value?:string;secondary?:boolean}) {
  const {pending}=useFormStatus();
  return <button className={secondary?"gv-ad-button gv-ad-secondary":"gv-ad-button"} type="submit" name={name} value={value} disabled={pending}>{children}</button>;
}
