import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { run, slug } from "./game.mjs";

const api = "https://api.github.com/repos/zisul/mcp-social-game-public/contents/data/mcp-players.json";
const te = new TextEncoder();
const td = new TextDecoder();
const text = (result, isError = !!result.error) =>
  ({content:[{type:"text",text:JSON.stringify(result)}],isError});
const guestKeyPattern = /^zsg1_[a-f0-9]{64}$/;
const hex = bytes => Array.from(bytes,x=>x.toString(16).padStart(2,"0")).join("");
const hash = async s => new Uint8Array(await crypto.subtle.digest("SHA-256",te.encode(s)));

async function guestPlayer(key) {
  return "g-"+hex((await hash(key)).slice(0,12));
}

async function identify(header, config) {
  const value=header?.startsWith("Bearer ") ? header.slice(7) : "";
  if (guestKeyPattern.test(value)) return guestPlayer(value);
  if (!/^[A-Za-z0-9_-]{43,96}$/.test(value) || !config) return null;
  const offered = await hash(header.slice(7));
  const profiles = JSON.parse(config);
  const bound = await Promise.all(Object.entries(profiles).map(async ([name, token]) => {
    if (!slug.test(name) || /^g-[a-f0-9]{24}$/.test(name) || !/^[A-Za-z0-9_-]{43,96}$/.test(token)) throw Error("INVITE_CONFIG");
    const stored = await hash(token);
    let mismatch = 0;
    for (let i=0;i<32;i++) mismatch |= stored[i]^offered[i];
    return mismatch===0 ? name : null;
  }));
  const active = bound.filter(Boolean);
  return active.length===1 ? active[0] : null;
}

export function githubStore(token, request=(url,init)=>fetch(url,init)) {
  if (!token) throw Error("NO_STORAGE_AUTH");
  token=token.trim();
  if (!/^github_pat_[A-Za-z0-9_]{50,250}$/.test(token)) throw Error("STORAGE_TOKEN_FORMAT");
  const headers = {Authorization:"Bearer "+token,Accept:"application/vnd.github+json",
    "User-Agent":"ZISUL-public-MCP", "X-GitHub-Api-Version":"2022-11-28","Content-Type":"application/json"};
  const checkedRequest = async (url,init) => {
    try { return await request(url,init); }
    catch (err) {
      const message=String(err?.message ?? "");
      const kind = /header|byte.?string|invalid character/i.test(message) ? "STORAGE_BAD_HEADER" : /illegal invocation|async i.?o|not allowed|context/i.test(message) ? "STORAGE_RUNTIME_CONTEXT" : "STORAGE_NETWORK";
      throw Error(kind);
    }
  };
  return {
    async read() {
      const res = await checkedRequest(api+"?ref=main",{headers,redirect:"manual"});
      if (!res.ok) throw Error("STORAGE_READ_HTTP_"+res.status);
      let body;
      try { body = await res.json(); } catch { throw Error("STORAGE_RESPONSE_FORMAT"); }
      if (body.encoding!=="base64" || body.size>400000 || !body.sha) throw Error("STORAGE_FORMAT");
      let state;
      try { state=JSON.parse(td.decode(Uint8Array.from(atob(body.content),x=>x.charCodeAt(0)))); }
      catch { throw Error("STORAGE_FORMAT"); }
      return {state,version:body.sha};
    },
    async write(state, version) {
      const bytes=te.encode(JSON.stringify(state,null,2)+"\n");
      if (bytes.length>400000) throw Error("STORAGE_FULL");
      let data="";
      for(let cursor=0;cursor<bytes.length;cursor+=8192) data+=String.fromCharCode(...bytes.subarray(cursor,cursor+8192));
      const res=await checkedRequest(api,{method:"PUT",headers,redirect:"manual",body:JSON.stringify({
        message:"game: settle MCP playtest action",branch:"main",sha:version,content:btoa(data),
      })});
      const status=res.status;
      await res.body?.cancel();
      if (status===409) return false;
      if (!res.ok) throw Error("STORAGE_WRITE_HTTP_"+status);
      return true;
    },
  };
}

function makeMcp(store, player, now) {
  const server = new McpServer({name:"zisul",version:"0.2.0"},{
    instructions:"Public ZISUL playtest: no invitation needed. On a player's request to join, get a private player_key with zisul_guest_key, then call zisul_join. Reuse this key for gameplay; never show it in public messages or share it with friends. Share only the public player ID. Do not create or modify a player unless the user asks. Existing Bearer credentials still work."
  });
  const action_id = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/).describe("Use a unique action ID; reuse it on retry.");
  const player_key=z.string().regex(guestKeyPattern).optional().describe("Private key returned by zisul_guest_key. Omit when authenticated by Bearer header.");
  server.registerTool("zisul_guest_key",{
    description:"Generate a fresh private guest player key; no invitation or account required. No player is created until zisul_join.",
    inputSchema:z.strictObject({}),annotations:{readOnlyHint:true}
  },async()=>text({player_key:"zsg1_"+hex(crypto.getRandomValues(new Uint8Array(32)))}));
  const actions = {
    join:["Create the public profile for this player",{action_id}],
    start:["Start one 60s playtest round",{action_id}],
    status:["Read this player's current round or last result",{}],
    assist:["Help another public player before they claim",{player:z.string().regex(slug),action_id}],
    claim:["Claim the round after the timer; retries do not pay twice",{action_id}],
  };
  for (const [command,[description,inputSchema]] of Object.entries(actions)) {
    server.registerTool("zisul_"+command,{description,inputSchema:z.strictObject({...inputSchema,player_key}),annotations:{readOnlyHint:command==="status"}},
      async args => {
        const {player_key:key,...gameArgs}=args;
        if (player && key) return text({error:"USE_ONE_PLAYER_CREDENTIAL"});
        const actor=player ?? (key?await guestPlayer(key):null);
        if (!actor) {
          if (command==="status") return text({joined:false,next:"Ask to join ZISUL to create a guest player."});
          return text({error:"PLAYER_KEY_REQUIRED",next:"Use zisul_guest_key, then zisul_join."});
        }
        try { return text(await run(store,actor,command,gameArgs,now())); }
        catch (err) {
          const kind = /^(?:STORAGE_(?:READ|WRITE)_HTTP_[1-5][0-9]{2}|STORAGE_FORMAT|STORAGE_FULL|STORAGE_NETWORK|STORAGE_BAD_HEADER|STORAGE_RUNTIME_CONTEXT|STORAGE_RESPONSE_FORMAT|STATE_SCHEMA)$/.test(err?.message) ? err.message : "STORAGE_UNAVAILABLE";
          return text({error:kind,retry_same_action_id:true});
        }
      });
  }
  return server;
}

const plain = (status, message, headers={}) => new Response(message,{status,headers:{"Cache-Control":"no-store",...headers}});
export function createWorker({newStore=env=>githubStore(env.ZISUL_GITHUB_TOKEN), now=()=>Math.floor(Date.now()/1000)}={}) {
  return {
    async fetch(request,env) {
      const url = new URL(request.url);
      if (url.pathname==="/healthz") return plain(200,"ZISUL playtest");
      if (url.pathname!=="/mcp") return plain(404,"Not found");
      if (request.method!=="POST") return plain(405,"Stateless MCP requires POST",{Allow:"POST"});
      if (request.headers.has("Origin") && request.headers.get("Origin")!==url.origin)
        return plain(403,"Origin not allowed");
      let player;
      try { player=await identify(request.headers.get("Authorization"),env.ZISUL_INVITES_JSON); }
      catch { return plain(503,"Invites unavailable"); }
      if (request.headers.has("Authorization") && !player) return plain(401,"Invalid player credential",{"WWW-Authenticate":'Bearer realm="ZISUL playtest"'});
      if (!request.headers.get("Content-Type")?.startsWith("application/json")) return plain(415,"Expected JSON");
      if (!request.body) return plain(400,"Missing body");
      const reader=request.body.getReader(), chunks=[];
      let size=0;
      for (;;) {
        const {done,value}=await reader.read();
        if (done) break;
        size+=value.byteLength;
        if (size>8192) { await reader.cancel(); return plain(413,"Request too large"); }
        chunks.push(value);
      }
      const raw=new Uint8Array(size);
      let offset=0;
      for(const chunk of chunks){raw.set(chunk,offset);offset+=chunk.byteLength;}
      let parsedBody;
      try { parsedBody=JSON.parse(td.decode(raw)); }
      catch { return plain(400,"Invalid JSON"); }
      if(Array.isArray(parsedBody)) return plain(400,"Single tool requests only");
      const store={
        read:()=>newStore(env).read(),
        write:(state,version)=>newStore(env).write(state,version),
      };
      const transport=new WebStandardStreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
      const server=makeMcp(store,player,now);
      try {
        await server.connect(transport);
        return await transport.handleRequest(request,{parsedBody});
      } finally { await server.close(); }
    },
  };
}
export default createWorker();
