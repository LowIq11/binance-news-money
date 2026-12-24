import { squarePublisherStatus } from "./square-publisher.js";
const PRIORITY=["BTC","SOL","ETH","HYPE"];
const BASE="hyperliquid_perp_mid_usdc";
const rank=s=>{const i=PRIORITY.indexOf(s);return i<0?4:i;};
async function info(body){
  const r=await fetch("https://api.hyperliquid.xyz/info",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(12000)});
  if(!r.ok) throw new Error("Hyperliquid HTTP "+r.status);
  return r.json();
}
function perpRows(payload,dex=""){
  const [meta,ctx]=payload;
  return meta.universe.flatMap((m,i)=>{
    const v=ctx[i]||{};
    const price=Number(v.midPx);
    return !m.isDelisted&&Number.isFinite(price)&&price>0?[{symbol:m.name,price,source:dex?"hyperliquid_hip3_mid_quote:"+dex:BASE}]:[];
  });
}
async function spotRows(){
  const [meta,ctx]=await info({type:"spotMetaAndAssetCtxs"});
  const tokens=new Map(meta.tokens.map(t=>[t.index,t.name]));
  return meta.universe.flatMap(m=>{
    const v=ctx.find(x=>x.coin===m.name)||{};
    const price=Number(v.midPx);
    const pair=m.tokens.map(t=>tokens.get(t));
    return pair.length===2&&pair.every(Boolean)&&["USDC","USDT","USDH"].includes(pair[1])&&Number.isFinite(price)&&price>0?[{symbol:pair.join("/"),price,source:"hyperliquid_spot_mid_"+pair[1].toLowerCase()}]:[];
  });
}
async function collect(env,at){
  const base=perpRows(await info({type:"metaAndAssetCtxs"}));
  const missing=PRIORITY.filter(s=>!base.some(v=>v.symbol===s));
  const broad=new Date(at).getUTCMinutes()<5;
  let rows=base.filter(v=>PRIORITY.includes(v.symbol)),errors=[];
  if(broad){
    rows=base.slice();
    const tasks=await Promise.allSettled([spotRows(),info({type:"perpDexs"})]);
    if(tasks[0].status==="fulfilled") rows.push(...tasks[0].value);else errors.push("spot");
    if(tasks[1].status==="fulfilled"){
      const dexes=tasks[1].value.filter(d=>d&&d.name);
      for(const d of dexes){
        try{rows.push(...perpRows(await info({type:"metaAndAssetCtxs",dex:d.name}),d.name));}catch{errors.push("dex:"+d.name);}
      }
    }else errors.push("perpDexs");
  }
  rows.sort((a,b)=>rank(a.symbol)-rank(b.symbol)||a.symbol.localeCompare(b.symbol));
  // Bound statements per invocation and keep priority rows first.
  const capped=rows.length>900;
  rows=rows.slice(0,900);
  for(let i=0;i<rows.length;i+=50){
    await env.DB.batch(rows.slice(i,i+50).map(v=>env.DB.prepare("INSERT OR IGNORE INTO market_snapshots(symbol,observed_at,price_usd,source) VALUES (?,?,?,?)").bind(v.symbol,at,v.price,v.source)));
  }
  return {count:rows.length,missing,errors,broad,capped};
}
export default {
  async fetch(request,env){
    const path=new URL(request.url).pathname;
    if(path!=="/health"&&path!=="/")return new Response("Not found",{status:404});
    try{
      const latest=await env.DB.prepare("SELECT symbol,source,MAX(observed_at) AS latest_at FROM market_snapshots WHERE source LIKE 'hyperliquid_%' GROUP BY symbol,source").all();
      const runs=await env.DB.prepare("SELECT scheduled_at,status FROM system_runs ORDER BY scheduled_at DESC LIMIT 1").first();
      return Response.json({project:"BNM",version:"0.0.9",mode:"shadow",publishing:false,database:"connected",lastRun:runs,market:latest.results.sort((a,b)=>rank(a.symbol)-rank(b.symbol)||a.symbol.localeCompare(b.symbol)),square:squarePublisherStatus(env)});
    }catch{return Response.json({project:"BNM",version:"0.0.9",publishing:false,database:"unavailable"},{status:503});}
  },
  async scheduled(controller,env){
    const at=new Date(controller.scheduledTime).toISOString();
    let status="failed";
    try{
      const result=await collect(env,at);
      status=!result.count?"failed":result.missing.length||result.errors.length||result.capped?"partial":"ok";
      console.log(JSON.stringify({event:"market_collection",at,...result,status}));
    }catch(e){console.error(JSON.stringify({event:"market_collection_error",at,message:String(e)}));throw e;}
    finally{await env.DB.prepare("INSERT INTO system_runs(scheduled_at,status) VALUES (?,?) ON CONFLICT(scheduled_at) DO UPDATE SET status=excluded.status").bind(at,status).run();}
  }
};