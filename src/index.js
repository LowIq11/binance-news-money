export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== "/health" && url.pathname !== "/") return new Response("Not found", {status:404});
    return Response.json({project:"BNM",version:"0.0.4",mode:"shadow",publishing:false});
  },
  async scheduled(controller, env, ctx) {
    console.log(JSON.stringify({event:"scheduler_heartbeat",at:new Date(controller.scheduledTime).toISOString(),publishing:false}));
  }
};