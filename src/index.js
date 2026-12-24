import { squarePublisherStatus } from "./square-publisher.js";
async function json(url, options={}) {
  const r=await fetch(url,{...options,signal:AbortSignal.timeout(12000)});
  if(!r.ok) throw new Error("HTTP "+r.status);
  return r.json();
}
async function collect(env, at) {
  const tasks=["BTC","ETH","SOL"].map(async symbol=>{
    const data=await json("https://data-api.binance.vision/api/v3/ticker/price?symbol="+symbol+"USDT");
    return {symbol,price:Number(data.price),source:"binance_spot_usdt"};
  });
  tasks.push((async()=>{
    const data=await json("https://api.hyperliquid.xyz/info",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({type:"allMids"})});
    return {symbol:"HYPE",price:Number(data.HYPE),source:"hyperliquid_perp_mid_usdc"};
  })());
  const results=await Promise.allSettled(tasks);
  let count=0;
  for(let i=0;i<results.length;i++){
    const r=results[i];
    if(r.status!=="fulfilled" || !Number.isFinite(r.value.price) || r.value.price<=0){
      console.error(JSON.stringify({event:"market_source_error",symbol:["BTC","ETH","SOL","HYPE"][i],message:r.status==="rejected"?String(r.reason):"Invalid price"}));
      continue;
    }
    const v=r.value;
    await env.DB.prepare("INSERT OR IGNORE INTO market_snapshots(symbol,observed_at,price_usd,source) VALUES (?,?,?,?)").bind(v.symbol,at,v.price,v.source).run();
    count++;
  }
  return count;
}
export default {
  async fetch(request,env){
    const path=new URL(request.url).pathname;
    if(path!=="/health" && path!=="/") return new Response("Not found",{status:404});
    try {
      await env.DB.prepare("SELECT 1").first();
      const latest=await env.DB.prepare("SELECT symbol,MAX(observed_at) AS latest_at FROM market_snapshots GROUP BY symbol").all();
      return Response.json({project:"BNM",version:"0.0.7",mode:"shadow",publishing:false,database:"connected",market:latest.results,square:squarePublisherStatus(env)});
    } catch {return Response.json({project:"BNM",version:"0.0.7",publishing:false,database:"unavailable"},{status:503});}
  },
  async scheduled(controller,env){
    const at=new Date(controller.scheduledTime).toISOString();
    let status="failed";
    try {
      const count=await collect(env,at);
      status=count===4?"ok":count>0?"partial":"failed";
      console.log(JSON.stringify({event:"market_collection",at,count,status,publishing:false}));
    } finally {
      await env.DB.prepare("INSERT INTO system_runs(scheduled_at,status) VALUES (?,?) ON CONFLICT(scheduled_at) DO UPDATE SET status=excluded.status").bind(at,status).run();
    }
    if(status==="failed") throw new Error("Market collection failed");
  }
};