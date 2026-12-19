import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes,randomUUID } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createWorker } from "../src/index.mjs";
import { run } from "../src/game.mjs";

function memory(){
  let latest={schema:1,players:{},receipts:{}}, version=0;
  return {async read(){return {state:structuredClone(latest),version};},
    async write(val,previous){if(previous!==version)return false;latest=structuredClone(val);version++;return true;}};
}
const url=new URL("https://zisul.example/mcp");
test("two distinct MCP clients join, assist, see result and claim without manual issue",async()=>{
  let now=100;
  const store=memory();
  const worker=createWorker({newStore:()=>store,now:()=>now});
  const secrets=Object.fromEntries(["pilot-a","pilot-b"].map(x=>[x,randomBytes(32).toString("base64url")]));
  const env={ZISUL_INVITES_JSON:JSON.stringify(secrets)};
  function connectAs(who){
    return new StreamableHTTPClientTransport(url,{requestInit:{headers:{Authorization:"Bearer "+secrets[who]}},
      fetch:(input,init)=>worker.fetch(new Request(input,init),env)});
  }
  const a=new Client({name:"test-a",version:"1"}), b=new Client({name:"test-b",version:"1"});
  await a.connect(connectAs("pilot-a")); await b.connect(connectAs("pilot-b"));
  const call=async(client,verb,args={})=>JSON.parse((await client.callTool({name:"zisul_"+verb,arguments:args})).content[0].text);
  const act=()=>({action_id:randomUUID()});
  assert.equal((await a.listTools()).tools.length,5);
  assert.equal((await a.callTool({name:"zisul_join",arguments:{...act(),player:"pilot-b"}})).isError,true);
  await call(a,"join",act()); await call(b,"join",act());
  await call(a,"start",act());
  const claimed=act();
  assert.equal((await call(a,"claim",claimed)).error,"NOT_READY");
  now=170;
  assert.equal((await call(b,"assist",{...act(),player:"pilot-a"})).helped_by,"pilot-b");
  assert.equal((await call(a,"status")).activity.helper,"pilot-b");
  assert.equal((await call(b,"status")).points,0);
  assert.equal((await call(a,"claim",claimed)).points,2);
  assert.equal((await call(a,"claim",claimed)).points,2);
  assert.equal((await call(a,"claim",act())).error,"NO_ACTIVITY");
  await a.close(); await b.close();
  const fresh=new Client({name:"fresh",version:"1"});
  await fresh.connect(connectAs("pilot-a"));
  assert.deepEqual((await call(fresh,"status")).last_result,{earned:2,helper:"pilot-b"});
  assert.equal((await worker.fetch(new Request(url,{method:"POST",body:"{}"}),env)).status,401);
  assert.equal((await worker.fetch(new Request(url,{method:"POST",headers:{Origin:"https://not-zisul.example",Authorization:"Bearer "+secrets["pilot-a"]},body:"{}"}),env)).status,403);
  await fresh.close();
});
test("claims and conflicting writes do not duplicate or lose saved results",async()=>{
  const s=memory();const next=()=>({action_id:randomUUID()});
  const w=()=>Promise.resolve();
  await Promise.all([run(s,"pilot-a","join",next(),100,w),run(s,"pilot-b","join",next(),100,w)]);
  assert.equal(Object.keys((await s.read()).state.players).length,2);
  await run(s,"pilot-a","start",next(),100,w);
  const answers=await Promise.all([run(s,"pilot-a","claim",next(),165,w),run(s,"pilot-a","claim",next(),165,w)]);
  assert.equal(answers.filter(x=>x.earned===1).length,1);
  assert.equal((await s.read()).state.players["pilot-a"].points,1);
});

test("GitHub storage trims a pasted fine-grained credential and uses conditional writes", async () => {
  const {githubStore}=await import("../src/index.mjs");
  const fake="github_"+"pat_"+"a".repeat(64);
  const seen=[];
  const store=githubStore("  "+fake+"\n",(url,init)=>{
    seen.push({url,init});
    if(init.method==="PUT") return Promise.resolve(new Response(null,{status:409}));
    return Promise.resolve(Response.json({size:40,sha:"state-sha",encoding:"base64",
      content:btoa(JSON.stringify({schema:1,players:{},receipts:{}}))}));
  });
  const {state,version}=await store.read();
  assert.equal(await store.write(state,version),false);
  assert.equal(seen[0].init.headers.Authorization,"Bearer "+fake);
  assert.equal(seen[0].init.redirect,"manual");
  assert.equal(JSON.parse(seen[1].init.body).sha,"state-sha");
  assert.throws(()=>githubStore("invalid"),/STORAGE_TOKEN_FORMAT/);
});
