"use client";

import { useState } from "react";

export default function AlbumPicker({initial,assets,lang}:{initial:string[];assets:{id:string;label:string}[];lang:"fr"|"en"}) {
  const [selected,setSelected]=useState(initial);
  const [candidate,setCandidate]=useState("");
  const text=(fr:string,en:string)=>lang==="fr"?fr:en;
  const names=new Map(assets.map((asset)=>[asset.id,asset.label]));
  function move(from:number,to:number) {
    if (to<0||to>=selected.length) return;
    setSelected((current)=>{
      const next=[...current];
      [next[from],next[to]]=[next[to],next[from]];
      return next;
    });
  }
  return <div className="gv-ad-wide gv-ad-album">
    <input type="hidden" name="images" value={selected.join("\n")}/>
    <label>{text("Photos disponibles","Available photos")}<select value={candidate} onChange={(event)=>setCandidate(event.target.value)}>
      <option value="">—</option>{assets.filter((asset)=>!selected.includes(asset.id)).map((asset)=><option value={asset.id} key={asset.id}>{asset.label}</option>)}
    </select></label>
    <button type="button" className="gv-ad-button gv-ad-secondary" disabled={!candidate} onClick={()=>{
      if (candidate&&!selected.includes(candidate)) setSelected((rows)=>[...rows,candidate]);
      setCandidate("");
    }}>{text("Ajouter la photo","Add photo")}</button>
    <ol>{selected.map((row,index)=><li key={row}>
      <span>{index+1} · {names.get(row)??row}</span>
      <button type="button" title={text("Monter","Move up")} aria-label={text("Monter","Move up")} disabled={index===0} onClick={()=>move(index,index-1)}>↑</button>
      <button type="button" title={text("Descendre","Move down")} aria-label={text("Descendre","Move down")} disabled={index===selected.length-1} onClick={()=>move(index,index+1)}>↓</button>
      <button type="button" onClick={()=>setSelected((rows)=>rows.filter((entry)=>entry!==row))}>{text("Retirer","Remove")}</button>
    </li>)}</ol>
  </div>;
}
