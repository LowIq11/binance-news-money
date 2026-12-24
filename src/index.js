import { squarePublisherStatus } from "./square-publisher.js";
async function json(url, options={}) {
  const r=await fetch(url,{...options,signal:AbortSignal.timeout(12000)});
  if(!r.ok) throw new Error("HTTP "+r.status);
  return r.json();
}
const PRIORITY=["BTC","SOL","ETH","HYPE"];
const SOURCE="hyperliquid_perp_mid_usdc";
function rank(symbol){const i=PRIORITY.indexOf(symbol);return i<0?PRIORITY.length:i;}
async function collect(env, at) {
  const data=await json("https://api.hyperliquid.xyz/info",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({type:"allMids"})});
  if(!data || typeof data!=="object" || Array.isArray(data)) throw new Error("Invalid Hyperliquid response");
  const rows=Object.entries(data).filter(([symbol,value])=>/^[A-Za-z0-9]+$/.test(symbol)&&Number.isFinite(Number(value))&&Number(value)>0)
    .map(([symbol,value])=>({symbol,price:Number(value)}))
    .sort((a,b)=>rank(a.symbol)-rank(b.symbol)||a.symbol.localeCompare(b.symbol));
  for(let i=0;i<rows.length;i+=50){
    await env.DB.batch(rows.slice(i,i+50).map(v=>env.DB.prepare("INSERT OR IGNORE INTO market_snapshots(symbol,observed_at,price_usd,source) VALUES (?,?,?,?)").bind(v.symbol,at,v.price,SOURCE)));
  }
  return {count:rows.length,missing:PRIORITY.filter(s=>!rows.some(v=>v.symbol===s))};
}
export default {
  async fetch(request,env){
    const path=new URL(request.url).pathname;
    if(path!=="/health" && path!=="/") return new Response("Not found",{status:404});
    try {
      await env.DB.prepare("SELECT 1").first();
      const latest=await env.DB.prepare("SELECT symbol,MAX(observed_at) AS latest_at FROM market_snapshots WHERE source = ? GROUP BY symbol").bind(SOURCE).all();
      return Response.json({project:"BNM",version:"0.0.8",mode:"shadow",publishing:false,database:"connected",market:latest.results.sort((a,b)=>rank(a.symbol)-rank(b.symbol)||a.symbol.localeCompare(b.symbol)),square:squarePublisherStatus(env)});
    } catch {return Response.json({project:"BNM",version:"0.0.8",publishing:false,database:"unavailable"},{status:503});}
  },
  async scheduled(controller,env){
    const at=new Date(controller.scheduledTime).toISOString();
    let status="failed";
    try {
      const {count,missing}=await collect(env,at);
      status=count===0?"failed":missing.length?"partial":"ok";
      console.log(JSON.stringify({event:"market_collection",at,count,missing,status,publishing:false}));
    } finally {
      await env.DB.prepare("INSERT INTO system_runs(scheduled_at,status) VALUES (?,?) ON CONFLICT(scheduled_at) DO UPDATE SET status=excluded.status").bind(at,status).run();
    }
    if(status==="failed") throw new Error("Market collection failed");
  }
};