export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== "/health" && url.pathname !== "/") return new Response("Not found", {status:404});
    let database = "unavailable";
    try {
      await env.DB.prepare("SELECT 1").first();
      database = "connected";
    } catch {}
    return Response.json({project:"BNM",version:"0.0.5",mode:"shadow",publishing:false,database},{status:database==="connected"?200:503});
  },
  async scheduled(controller, env) {
    const at = new Date(controller.scheduledTime).toISOString();
    try {
      await env.DB.prepare("INSERT OR IGNORE INTO system_runs (scheduled_at,status) VALUES (?,?)").bind(at,"ok").run();
      console.log(JSON.stringify({event:"scheduler_heartbeat",at,publishing:false,database:"connected"}));
    } catch (error) {
      console.error(JSON.stringify({event:"scheduler_error",at,message:String(error)}));
      throw error;
    }
  }
};