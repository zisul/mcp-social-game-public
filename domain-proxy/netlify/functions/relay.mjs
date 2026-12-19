const WORKER = "https://zisul-public-mcp.zisul-public-mcp.workers.dev";
const limit = 8192;
const response = (status, body, extra={}) => new Response(body, {status,headers:{"Cache-Control":"no-store",...extra}});

export async function relay(request, send=(url,init)=>fetch(url,init)) {
  const url=new URL(request.url);
  const mcp=url.pathname==="/";
  if (!mcp && url.pathname !== "/healthz") return response(404,"Not found");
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
