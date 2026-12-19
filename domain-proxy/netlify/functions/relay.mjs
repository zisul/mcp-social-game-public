const WORKER = "https://zisul-public-mcp.zisul-public-mcp.workers.dev";
const limit = 8192;
const guide = [
  "# ZISUL：AI 挂机社交游戏（公开试玩）",
  "",
  "这是远程 MCP 服务器，不是需要下载的应用。玩家通过自己的 AI 试玩挂机和好友互助。",
  "",
  "服务器名 / Server name: zisul",
  "MCP 接入地址 / Endpoint: https://mcp.zisul.com",
  "传输方式 / Transport: Streamable HTTP",
  "认证 / Authentication: none to connect; no login or invitation required.",
  "",
  "Codex CLI 添加命令：",
  "codex mcp add zisul --url https://mcp.zisul.com",
  "",
  "图形界面：在支持远程 MCP 的客户端里添加服务器，名称填 zisul，选择 Streamable HTTP，粘贴上面的地址。不要再加 /mcp。",
  "连接后对 AI 说「加入 ZISUL」，它可以在你同意后创建游客档案。试玩档案公开，玩家密钥不公开。只分享公开玩家编号。",
  "没有安装权限的客户端可以展示这些步骤，但只收到链接不会自动安装。",
  "",
  "English: ZISUL is a public AI-driven social idle game. After connecting, say “Join ZISUL” to create a guest profile. Game records are public; keep player keys private.",
].join("\n")+"\n";
const response = (status, body, extra={}) => new Response(body, {status,headers:{"Cache-Control":"no-store",...extra}});

export async function relay(request, send=(url,init)=>fetch(url,init)) {
  const url=new URL(request.url);
  const mcp=url.pathname==="/";
  if (!mcp && url.pathname !== "/healthz") return response(404,"Not found");
  if (mcp && ["GET","HEAD"].includes(request.method)) {
    const eventStream=request.headers.get("accept")?.toLowerCase().includes("text/event-stream");
    if (eventStream || request.headers.has("mcp-protocol-version"))
      return response(405,request.method==="HEAD"?null:"This MCP server does not open a GET event stream",{
        Allow:"POST",Vary:"Accept, MCP-Protocol-Version"
      });
    return response(200,request.method==="HEAD"?null:guide,{
      "Content-Type":"text/plain; charset=utf-8",
      "X-Content-Type-Options":"nosniff",
      Vary:"Accept, MCP-Protocol-Version"
    });
  }
  const upstreamPath=mcp?"/mcp":"/healthz";
  if (request.method !== (mcp?"POST":"GET")) return response(405,"Method not allowed",{Allow:mcp?"POST":"GET"});
  const origin=request.headers.get("origin");
  if (origin && origin !== url.origin) return response(403,"Origin not allowed");
  const headers=new Headers();
  for (const n of mcp?["accept","authorization","content-type","mcp-protocol-version"]:["accept"]) {
    const value=request.headers.get(n);
    if (value) headers.set(n,value);
  }
  if (origin) headers.set("origin",WORKER);
  let body;
  if (mcp && request.body) {
    if(Number(request.headers.get("content-length"))>limit) return response(413,"Request too large");
    const reader=request.body.getReader(), pieces=[];
    let size=0;
    for (;;) {
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>limit){await reader.cancel();return response(413,"Request too large");}
      pieces.push(value);
    }
    const bytes=new Uint8Array(size);
    let offset=0;
    for(const piece of pieces){bytes.set(piece,offset);offset+=piece.byteLength;}
    body=bytes;
  }
  try {
    const upstream=await send(WORKER+upstreamPath,{method:request.method,body,headers,redirect:"manual",signal:AbortSignal.timeout(15000)});
    if(upstream.status>=300 && upstream.status<400){await upstream.body?.cancel();return response(502,"Unexpected upstream redirect");}
    const out=new Headers({"Cache-Control":"no-store"});
    for(const n of ["content-type","www-authenticate","allow","mcp-protocol-version","retry-after"]) {
      const value=upstream.headers.get(n);
      if(value)out.set(n,value);
    }
    return new Response(upstream.body,{status:upstream.status,headers:out});
  } catch {return response(502,"MCP upstream unavailable");}
}

export default relayEntry;
function relayEntry(request){return relay(request);}
export const config={path:["/","/healthz"]};
