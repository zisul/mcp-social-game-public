import test from "node:test";
import assert from "node:assert/strict";
import {config,relay} from "./netlify/functions/relay.mjs";
const host="https://mcp.zisul.com";
test("preserves MCP protocol and authorization only to the fixed upstream",async()=>{
  const req=new Request(host+"/?cannot_change_worker=yes",{method:"POST",body:"{}",headers:{
    "Authorization":"Bearer mock-invite","Accept":"application/json, text/event-stream",
    "MCP-Protocol-Version":"2025-06-18","Content-Type":"application/json","Origin":host,
    "Cookie":"never forward me","X-Arbitrary":"never forward me"}});
  const r=await relay(req,async(url,init)=>{
    assert.equal(url,"https://zisul-public-mcp.zisul-public-mcp.workers.dev/mcp");
    assert.equal(init.headers.get("authorization"),"Bearer mock-invite");
    assert.equal(init.headers.get("mcp-protocol-version"),"2025-06-18");
    assert.equal(init.headers.get("cookie"),null);
    assert.equal(init.headers.get("x-arbitrary"),null);
    assert.equal(Buffer.from(init.body).toString(),"{}");
    assert.equal(init.redirect,"manual");
    return new Response("No",{status:401,headers:{"WWW-Authenticate":"Bearer","Set-Cookie":"bad"}});
  });
  assert.equal(r.status,401);
  assert.equal(r.headers.get("www-authenticate"),"Bearer");
  assert.equal(r.headers.get("cache-control"),"no-store");
  assert.equal(r.headers.get("set-cookie"),null);
});
test("rejects unapproved methods, origins and payloads before forwarding",async()=>{
  const no=async()=>assert.fail("forwarding");
  for(const [req,code] of [
    [new Request(host+"/other"),404],[new Request(host+"/",{method:"DELETE"}),405],
    [new Request(host+"/mcp",{method:"POST"}),404],
    [new Request(host+"/",{method:"POST",headers:{Origin:"https://example.org"}}),403],
    [new Request(host+"/",{method:"POST",body:"a".repeat(8193)}),413],
  ])assert.equal((await relay(req,no)).status,code);
});
test("does not forward credentials to redirected destinations",async()=>{
  assert.equal((await relay(new Request(host+"/",{method:"POST"}),async()=>new Response(null,{status:302,headers:{Location:"https://example.org"}}))).status,502);
});

test("routes only the public root and health check",async()=>{
  assert.deepEqual(config.path,["/","/healthz"]);
  const result=await relay(new Request(host+"/healthz",{headers:{Authorization:"Bearer do-not-forward"}}),async(url,init)=>{
    assert.equal(url,"https://zisul-public-mcp.zisul-public-mcp.workers.dev/healthz");
    assert.equal(init.headers.get("authorization"),null);
    return new Response("healthy");
  });
  assert.equal(await result.text(),"healthy");
});

test("the MCP root explains itself to readers without starting a game or forwarding",async()=>{
  const no=async()=>assert.fail("guide must not forward");
  for(const headers of [{},{Accept:"*/*"},{Accept:"text/html"}]){
    const r=await relay(new Request(host+"/",{headers}),no);
    assert.equal(r.status,200);
    assert.match(r.headers.get("content-type"),/^text\/plain/);
    assert.match(r.headers.get("vary"),/Accept/i);
    const body=await r.text();
    assert.match(body,/挂机社交游戏/);
    assert.match(body,/Streamable HTTP/);
    assert.match(body,/codex mcp add zisul --url https:\/\/mcp.zisul.com/);
    assert.match(body,/no login or invitation required/);
  }
  const head=await relay(new Request(host+"/",{method:"HEAD"}),no);
  assert.equal(head.status,200);
  assert.equal(await head.text(),"");
  for(const headers of [{Accept:"text/event-stream"},{"MCP-Protocol-Version":"2025-11-25"}]){
    const r=await relay(new Request(host+"/",{headers}),no);
    assert.equal(r.status,405);
    assert.equal(r.headers.get("allow"),"POST");
  }
});
