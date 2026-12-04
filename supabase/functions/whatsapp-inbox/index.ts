import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const CRM_COMPANY_ID = Deno.env.get("CRM_COMPANY_ID") ?? "";
const META_APP_SECRET = Deno.env.get("META_APP_SECRET") ?? "";
const WHATSAPP_ACCESS_TOKEN = Deno.env.get("WHATSAPP_ACCESS_TOKEN") ?? "";
const META_GRAPH_VERSION = Deno.env.get("META_GRAPH_VERSION") || "v25.0";
const MEDIA_MAX_BYTES = 10 * 1024 * 1024;
const VOICE_BUCKET = "whatsapp-voice";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store" } });
}

// Unverified "sub" claim, used only to prefetch a profile that is discarded
// unless auth.getUser() returns the same user id.
function jwtSubject(authHeader: string) {
  try {
    const part = authHeader.slice(7).trim().split(".")[1] || "";
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=");
    const sub = JSON.parse(atob(b64))?.sub;
    return typeof sub === "string" && /^[0-9a-f-]{36}$/i.test(sub) ? sub : "";
  } catch { return ""; }
}

function allowedMediaUrl(value: string) {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && !u.username && !u.password && (!u.port || u.port === "443") &&
      (u.hostname === "graph.facebook.com" || u.hostname === "lookaside.fbsbx.com" || u.hostname.endsWith(".fbsbx.com") || u.hostname.endsWith(".fbcdn.net"));
  } catch { return false; }
}
async function boundedBytes(response: Response, maxBytes: number) {
  if (Number(response.headers.get("content-length") || 0) > maxBytes) {
    await response.body?.cancel(); throw new Error("media_size_limit");
  }
  if (!response.body) throw new Error("media_unavailable");
  const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let size = 0;
  try {
    while (true) {
      const part = await reader.read(); if (part.done) break;
      size += part.value.byteLength;
      if (size > maxBytes) { await reader.cancel(); throw new Error("media_size_limit"); }
      chunks.push(part.value);
    }
  } finally { reader.releaseLock(); }
  if (!size) throw new Error("media_unavailable");
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}
function validImageBytes(bytes: Uint8Array, mime: string) {
  if (mime === "image/jpeg") return bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (mime === "image/png") return [137,80,78,71,13,10,26,10].every((n,i)=>bytes[i]===n);
  if (mime === "image/webp") return bytes.length >= 12 && [82,73,70,70].every((n,i)=>bytes[i]===n) && [87,69,66,80].every((n,i)=>bytes[i+8]===n);
  return false;
}
function imageDataUrl(bytes: Uint8Array, mime: string) {
  let binary = "";
  for (let i=0;i<bytes.length;i+=32768) binary += String.fromCharCode(...bytes.subarray(i,i+32768));
  return `data:${mime};base64,${btoa(binary)}`;
}
async function decryptMediaToken(ciphertext: string, iv: string, companyId: string, routeKey: string) {
  const decode = (value:string)=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));
  const seed = new TextEncoder().encode(`${META_APP_SECRET}|${companyId}|${routeKey}|habib-crm-whatsapp-v1`);
  const digest = await crypto.subtle.digest("SHA-256",seed);
  const key = await crypto.subtle.importKey("raw",digest,{name:"AES-GCM"},false,["decrypt"]);
  return new TextDecoder().decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:decode(iv)},key,decode(ciphertext)));
}
// Media types the chat can show or play, per WhatsApp message type.
const MEDIA_TYPES: Record<string, RegExp> = {
  image: /^image\/(jpeg|png|webp)$/,
  sticker: /^image\/webp$/,
  audio: /^audio\/(ogg|mpeg|mp4|aac|amr|opus|x-m4a|mp3)$/,
  video: /^video\/(mp4|3gpp)$/,
  document: /^(application\/(pdf|msword|vnd\.openxmlformats-officedocument\.[a-z.]+|vnd\.ms-excel|vnd\.ms-powerpoint|zip|x-zip-compressed)|text\/plain|image\/(jpeg|png|webp)|audio\/[a-z0-9.+-]+|video\/(mp4|3gpp))$/,
};
const MEDIA_LIMIT: Record<string, number> = { image: 10 * 1024 * 1024, sticker: 2 * 1024 * 1024, audio: 16 * 1024 * 1024, video: 16 * 1024 * 1024, document: 16 * 1024 * 1024 };
async function fetchMedia(mediaId: string, tokens: string[], kind: string) {
  for (const token of tokens) {
    const options = { headers: { Authorization: `Bearer ${token}` }, redirect: "error" as const };
    const mr = await fetch(`https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(mediaId)}`,{...options,signal:AbortSignal.timeout(10000)});
    if (!mr.ok) { await mr.body?.cancel(); continue; }
    const metadata = JSON.parse(new TextDecoder().decode(await boundedBytes(mr,65536)));
    const mime = String(metadata?.mime_type || "").toLowerCase().split(";")[0].trim();
    const limit = MEDIA_LIMIT[kind] || MEDIA_MAX_BYTES;
    if (!MEDIA_TYPES[kind]?.test(mime)) throw new Error("unsupported_media_type");
    if (Number(metadata?.file_size || 0) > limit) throw new Error("media_size_limit");
    if (metadata?.id && String(metadata.id)!==mediaId) throw new Error("media_unavailable");
    if (!allowedMediaUrl(String(metadata?.url || ""))) throw new Error("untrusted_media_host");
    const br = await fetch(String(metadata.url),{...options,signal:AbortSignal.timeout(30000)});
    if (!br.ok) { await br.body?.cancel(); continue; }
    const bytes = await boundedBytes(br,limit);
    if (["image","sticker"].includes(kind) && !validImageBytes(bytes,mime)) throw new Error("unsupported_media_type");
    return {media_type:mime,data_url:imageDataUrl(bytes,mime),size_bytes:bytes.length};
  }
  throw new Error("media_unavailable");
}
async function fetchImagePreview(mediaId: string, tokens: string[]) {
  for (const token of tokens) {
    const options = { headers: { Authorization: `Bearer ${token}` }, redirect: "error" as const };
    const mr = await fetch(`https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(mediaId)}`,{...options,signal:AbortSignal.timeout(10000)});
    if (!mr.ok) { await mr.body?.cancel(); continue; }
    const metadata = JSON.parse(new TextDecoder().decode(await boundedBytes(mr,65536)));
    const mime = String(metadata?.mime_type || "").toLowerCase();
    if (!["image/jpeg","image/png","image/webp"].includes(mime)) throw new Error("unsupported_media_type");
    if (Number(metadata?.file_size || 0) > MEDIA_MAX_BYTES) throw new Error("media_size_limit");
    if (metadata?.id && String(metadata.id)!==mediaId) throw new Error("media_unavailable");
    if (!allowedMediaUrl(String(metadata?.url || ""))) throw new Error("untrusted_media_host");
    const br = await fetch(String(metadata.url),{...options,signal:AbortSignal.timeout(20000)});
    if (!br.ok) { await br.body?.cancel(); continue; }
    const binaryMime = String(br.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (binaryMime && binaryMime !== mime && binaryMime !== "application/octet-stream") { await br.body?.cancel(); throw new Error("unsupported_media_type"); }
    const bytes = await boundedBytes(br,MEDIA_MAX_BYTES);
    if (!validImageBytes(bytes,mime)) throw new Error("unsupported_media_type");
    return {media_type:mime,data_url:imageDataUrl(bytes,mime),size_bytes:bytes.length};
  }
  throw new Error("media_unavailable");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) return json({ ok: false, error: "server_not_configured" }, 503);
  const authHeader = req.headers.get("authorization") || "";
  if (!authHeader.toLowerCase().startsWith("bearer ")) return json({ ok: false, error: "missing_auth" }, 401);

  try {
    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } }, auth: { persistSession: false, autoRefreshToken: false },
    });
    const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    // Fetch the profile for the token subject alongside getUser() (each is a
    // round trip to the database region). It is used only when getUser()
    // confirms that same user; otherwise the profile is read for user.id.
    const tokenSubject = jwtSubject(authHeader);
    const profileQuery = (id: string) => admin.from("profiles")
      .select("id,company_id,role,is_active,full_name").eq("id", id).single();
    const [{ data: userData, error: userError }, earlyProfile] = await Promise.all([
      userClient.auth.getUser(),
      tokenSubject ? profileQuery(tokenSubject) : Promise.resolve(null),
    ]);
    const user = userData?.user;
    if (userError || !user) return json({ ok: false, error: "invalid_auth" }, 401);

    const { data: profile, error: profileError } =
      earlyProfile && user.id === tokenSubject ? earlyProfile : await profileQuery(user.id);
    if (profileError || !profile || profile.is_active === false) return json({ ok: false, error: "profile_not_authorized" }, 403);
    if (CRM_COMPANY_ID && profile.company_id !== CRM_COMPANY_ID) return json({ ok: false, error: "wrong_company" }, 403);
    if (!["owner","manager","agent"].includes(String(profile.role))) return json({ ok: false, error: "whatsapp_inbox_not_allowed" }, 403);

    const payload = await req.json().catch(() => ({}));
    const action = String(payload?.action || "list");
    const companyId = profile.company_id;

    const [routesR, staffR] = await Promise.all([
      admin.from("company_lead_routes").select("route_key,owner_only_inbox").eq("company_id", companyId),
      admin.from("profiles").select("phone").eq("company_id",companyId).eq("is_active",true),
    ]);
    if (routesR.error) throw new Error(`route_access_failed: ${routesR.error.message}`);
    // 11 Nov 2026 (Ahmed): staff see both branches and investors; only the owner's private line stays owner-only.
    const ownerOnly = new Set((routesR.data || []).filter((r:any)=>r.owner_only_inbox===true&&r.route_key!=="investment").map((r:any)=>String(r.route_key)));
    if(staffR.error)throw new Error("internal_contacts_unavailable");
    const internalWaIds=new Set((staffR.data||[]).map((p:any)=>{const digits=String(p.phone||"").replace(/\D/g,"");return digits.length===8?"968"+digits:digits.startsWith("00")?digits.slice(2):digits}).filter((phone:string)=>phone.length>=8));

    async function getConversation(conversationId: string) {
      const r = await userClient.from("whatsapp_conversations").select("*")
        .eq("id", conversationId).eq("company_id", companyId).maybeSingle();
      if (r.error) throw new Error(`conversation_lookup_failed: ${r.error.message}`);
      if (profile.role !== "owner" && ownerOnly.has(String(r.data?.route_key || ""))) return null;
      if(r.data && internalWaIds.has(String(r.data.customer_wa_id||"").replace(/\D/g,"")))return null;
      return r.data;
    }
    const pageSize = Math.min(300, Math.max(1, Math.floor(Number(payload?.limit) || 100)));

    // Voice notes, videos and files are streamed as bytes (no base64), so large
    // videos customers send (over 16 MB) still open. Same access checks as "media".
    if (action === "media_stream") {
      const conversationId=String(payload?.conversation_id||"").trim(), messageId=String(payload?.message_id||"").trim();
      if (!conversationId || !messageId) return json({ok:false,error:"conversation_message_required"},400);
      const conversation=await getConversation(conversationId);
      if (!conversation) return json({ok:false,error:"conversation_not_found"},404);
      const message=await userClient.from("whatsapp_messages").select("id,media_id,direction,message_type")
        .eq("company_id",companyId).eq("conversation_id",conversationId).eq("id",messageId).maybeSingle();
      if (message.error || !message.data) return json({ok:false,error:"message_not_found"},404);
      const kind=String(message.data.message_type||"");
      if (!["audio","video","document","image","sticker"].includes(kind) || !/^\d{1,40}$/.test(String(message.data.media_id||"")))
        return json({ok:false,error:"media_message_required"},400);
      const physical=await admin.rpc("resolve_whatsapp_route",{p_company_id:companyId,p_meta_phone_number_id:String(conversation.meta_phone_number_id||"")});
      const physicalRoute=Array.isArray(physical.data)?physical.data[0]:physical.data;
      const credentialRoute=String(physicalRoute?.route_key||"");
      // SQL68: the owner's private line is owner-only; getConversation already refused staff.
      if(physical.error||!physicalRoute?.whatsapp_number||!["muscat","barka","owner"].includes(credentialRoute)||(credentialRoute==="owner"&&profile.role!=="owner")) return json({ok:false,error:"media_credentials_unavailable"},502);
      const tokens:string[]=[];
      const credential=await admin.from("whatsapp_route_credentials").select("token_ciphertext,token_iv,expires_at").eq("company_id",companyId).eq("route_key",credentialRoute).maybeSingle();
      if (credential.data && META_APP_SECRET && (!credential.data.expires_at || Date.parse(credential.data.expires_at)>Date.now()+60000)) {
        try { tokens.push(await decryptMediaToken(credential.data.token_ciphertext,credential.data.token_iv,companyId,credentialRoute)); } catch { /* fall back */ }
      }
      if (WHATSAPP_ACCESS_TOKEN && !tokens.includes(WHATSAPP_ACCESS_TOKEN)) tokens.push(WHATSAPP_ACCESS_TOKEN);
      const STREAM_LIMIT = 100 * 1024 * 1024;
      // Voice notes are kept in private storage the first time they open, so they still open
      // after WhatsApp drops the file (30 days) or when a route token stops working.
      const cachePath=`${companyId}/${String(message.data.media_id)}`;
      if (kind==="audio") {
        const cached=await admin.storage.from(VOICE_BUCKET).download(cachePath);
        if (!cached.error && cached.data && cached.data.size>0)
          return new Response(cached.data,{status:200,headers:{...corsHeaders,"Access-Control-Expose-Headers":"x-media-type","content-type":"application/octet-stream","x-media-type":cached.data.type&&cached.data.type!=="application/octet-stream"?cached.data.type:"audio/ogg","cache-control":"private, no-store"}});
      }
      const failures:string[]=[];
      for (const token of tokens) {
        const options = { headers: { Authorization: `Bearer ${token}` }, redirect: "error" as const };
        const mr = await fetch(`https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(String(message.data.media_id))}`,{...options,signal:AbortSignal.timeout(10000)});
        if (!mr.ok) { failures.push(`meta_${mr.status}:${(await mr.text().catch(()=>"")).slice(0,140)}`); continue; }
        const metadata = JSON.parse(new TextDecoder().decode(await boundedBytes(mr,65536)));
        const mime = String(metadata?.mime_type || "").toLowerCase().split(";")[0].trim();
        if (!MEDIA_TYPES[kind]?.test(mime)) return json({ok:false,error:"unsupported_media_type"},415);
        if (Number(metadata?.file_size || 0) > STREAM_LIMIT) return json({ok:false,error:"media_size_limit",message:"الملف أكبر من 100 ميجابايت؛ افتحه من واتساب."},413);
        if (!allowedMediaUrl(String(metadata?.url || ""))) return json({ok:false,error:"untrusted_media_host"},502);
        const br = await fetch(String(metadata.url),{...options,signal:AbortSignal.timeout(120000)});
        if (!br.ok || !br.body) { failures.push(`file_${br.status}`); await br.body?.cancel(); continue; }
        if (kind==="audio") {
          const bytes=await boundedBytes(br,MEDIA_LIMIT.audio);
          await admin.storage.from(VOICE_BUCKET).upload(cachePath,new Blob([bytes],{type:mime}),{contentType:mime,upsert:true}).catch(()=>null);
          return new Response(bytes,{status:200,headers:{...corsHeaders,"Access-Control-Expose-Headers":"x-media-type","content-type":"application/octet-stream","x-media-type":mime,"cache-control":"private, no-store"}});
        }
        if (Number(br.headers.get("content-length")||0) > STREAM_LIMIT) { await br.body.cancel(); return json({ok:false,error:"media_size_limit"},413); }
        return new Response(br.body, { status: 200, headers: { ...corsHeaders, "Access-Control-Expose-Headers": "x-media-type", "content-type": "application/octet-stream", "x-media-type": mime, "cache-control": "private, no-store", ...(br.headers.get("content-length") ? { "content-length": String(br.headers.get("content-length")) } : {}) } });
      }
      console.error("[media_stream] unavailable",JSON.stringify({message_id:messageId,kind,route:credentialRoute,tokens:tokens.length,failures}));
      return json({ok:false,error:"media_unavailable",message:"تعذر فتح المرفق من واتساب؛ الملفات الأقدم من 30 يومًا قد لا تكون متاحة."},502);
    }

    if (action === "media") {
      const conversationId=String(payload?.conversation_id||"").trim(), messageId=String(payload?.message_id||"").trim();
      if (!conversationId || !messageId) return json({ok:false,error:"conversation_message_required"},400);
      // Caller RLS and owner-only authorization precede all credential reads/Meta access.
      const conversation=await getConversation(conversationId);
      if (!conversation) return json({ok:false,error:"conversation_not_found"},404);
      const message=await userClient.from("whatsapp_messages").select("id,media_id,direction,message_type,doc_name:raw_payload->document->>filename")
        .eq("company_id",companyId).eq("conversation_id",conversationId).eq("id",messageId).maybeSingle();
      if (message.error || !message.data) return json({ok:false,error:"message_not_found"},404);
      // Images, stickers, voice notes, videos and files, sent or received, as in WhatsApp.
      const kind=String(message.data.message_type||"");
      if (!MEDIA_TYPES[kind] || !["inbound","outbound"].includes(String(message.data.direction)) || !/^\d{1,40}$/.test(String(message.data.media_id||"")))
        return json({ok:false,error:"media_message_required"},400);
      try {
        const tokens:string[]=[];
        const physical=await admin.rpc("resolve_whatsapp_route",{p_company_id:companyId,p_meta_phone_number_id:String(conversation.meta_phone_number_id||"")});
        const physicalRoute=Array.isArray(physical.data)?physical.data[0]:physical.data;
        const credentialRoute=String(physicalRoute?.route_key||"");
        if(physical.error||!physicalRoute?.whatsapp_number||!["muscat","barka","owner"].includes(credentialRoute)||(credentialRoute==="owner"&&profile.role!=="owner")) throw new Error("media_credentials_unavailable");
        const credential=await admin.from("whatsapp_route_credentials").select("token_ciphertext,token_iv,expires_at")
          .eq("company_id",companyId).eq("route_key",credentialRoute).maybeSingle();
        if (credential.error) throw new Error("media_credentials_unavailable");
        if (credential.data && META_APP_SECRET && (!credential.data.expires_at || Date.parse(credential.data.expires_at)>Date.now()+60000)) {
          try { tokens.push(await decryptMediaToken(credential.data.token_ciphertext,credential.data.token_iv,companyId,credentialRoute)); }
          catch { /* The existing server credential may still read this route's media. */ }
        }
        if (WHATSAPP_ACCESS_TOKEN && !tokens.includes(WHATSAPP_ACCESS_TOKEN)) tokens.push(WHATSAPP_ACCESS_TOKEN);
        if (!tokens.length) throw new Error("media_credentials_unavailable");
        const preview=kind==="image"&&message.data.direction==="inbound"?await fetchImagePreview(String(message.data.media_id),tokens):await fetchMedia(String(message.data.media_id),tokens,kind);
        // A permission revoked during download must not release the media afterwards.
        if (!await getConversation(conversationId)) return json({ok:false,error:"conversation_not_found"},404);
        return json({ok:true,message_id:message.data.id,kind,filename:message.data.doc_name?String(message.data.doc_name).slice(0,200):null,...preview});
      } catch (error) {
        const code=String((error as Error)?.message||"");
        const allowed=["media_size_limit","unsupported_media_type","untrusted_media_host","media_credentials_unavailable","media_unavailable"];
        return json({ok:false,error:allowed.includes(code)?code:"media_unavailable",message:kind==="image"?"تعذر عرض الصورة بأمان. راجع الصورة في واتساب الأصلي قبل تحديد العقار.":"تعذر فتح المرفق من واتساب؛ الملفات الأقدم من 30 يومًا قد لا تكون متاحة."},code==="media_size_limit"?413:502);
      }
    }

    // The 30-second unread badge only needs the totals; reading 100 conversations,
    // their clients and latest messages for it was the largest database load.
    if (action === "counts") {
      const [counters, hidden] = await Promise.all([
        userClient.rpc("crm_whatsapp_inbox_counts"),
        internalWaIds.size
          ? userClient.from("whatsapp_conversations").select("unread_count,human_handoff_required").eq("company_id",companyId).in("customer_wa_id",[...internalWaIds])
          : Promise.resolve(null),
      ]);
      if (counters.error) throw new Error(`inbox_counts_failed: ${counters.error.message}`);
      const counts = (Array.isArray(counters.data) ? counters.data[0] : counters.data) || {};
      if (hidden) {
        if (hidden.error) throw new Error("internal_counts_failed");
        counts.unread_total=Math.max(0,Number(counts.unread_total||0)-(hidden.data||[]).reduce((n:any,c:any)=>n+Number(c.unread_count||0),0));
        counts.handoff_total=Math.max(0,Number(counts.handoff_total||0)-(hidden.data||[]).filter((c:any)=>c.human_handoff_required).length);
      }
      return json({ ok:true, unread_total:Number(counts.unread_total||0), handoff_total:Number(counts.handoff_total||0) });
    }

    if (action === "list") {
      const offset = Math.max(0, Math.min(100000, Math.floor(Number(payload?.offset) || 0)));
      // RLS filters the user's accessible rows BEFORE pagination.
      let q = userClient.from("whatsapp_conversations")
        .select("id,client_id,route_key,assigned_to,meta_phone_number_id,inbound_number,customer_wa_id,customer_phone,customer_name,status,unread_count,last_message_at,last_inbound_at,last_outbound_at,ai_summary,human_handoff_required,handoff_reason,handoff_updated_at,last_automation_action,updated_at")
        .eq("company_id", companyId);
      if (profile.role !== "owner" && ownerOnly.size) q = q.not("route_key", "in", `(${[...ownerOnly].join(",")})`);
      if(internalWaIds.size)q=q.not("customer_wa_id","in",`(${[...internalWaIds].join(",")})`);
      // Search across ALL accessible chats (not only the loaded page): name, or phone in any
      // form (92236346 / 96892236346 / +968 9223 6346) matched on its last 8 digits.
      const search=String(payload?.q||"").trim().slice(0,80)
        .replace(/[٠-٩]/g,(d)=>String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[۰-۹]/g,(d)=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));
      if (search) {
        const digits=search.replace(/\D/g,"").replace(/^00/,"");
        const phoneLike=/^[+\d\s().\-]+$/.test(search)&&digits.length>=3;
        // Only Oman's 968 is dropped: +968 4165551234 must not match a foreign +1 416 555 1234.
        const key=phoneLike?(digits.length===11&&digits.startsWith("968")?digits.slice(3):digits):"";
        const text=phoneLike?"":search.replace(/[,()*%\\"'.:]/g," ").replace(/\s+/g," ").trim();
        if (!key && !text) return json({ ok:true, conversations:[], has_more:false, next_offset:null, unread_total:0, handoff_total:0 });
        const ors=phoneLike?[`customer_wa_id.ilike.*${key}*`,`customer_phone.ilike.*${key}*`]:[`customer_name.ilike."*${text}*"`];
        const matched=await userClient.from("clients").select("id").eq("company_id",companyId)
          .or(phoneLike?`phone_normalized.ilike.*${key}*,phone.ilike.*${key}*`:`name.ilike."*${text}*"`).limit(200);
        if (matched.error) throw new Error(`client_search_failed: ${matched.error.message}`);
        const ids=(matched.data||[]).map((c:any)=>c.id).filter((id:string)=>/^[0-9a-f-]{36}$/i.test(id));
        if (ids.length) ors.push(`client_id.in.(${ids.join(",")})`);
        q=q.or(ors.join(","));
      }
      // Independent reads run together; errors are still reported in the original order.
      const [r, counters, hidden] = await Promise.all([
        q.order("last_message_at", { ascending: false, nullsFirst: false })
          .order("id", { ascending: false }).range(offset, offset + pageSize),
        userClient.rpc("crm_whatsapp_inbox_counts"),
        internalWaIds.size
          ? userClient.from("whatsapp_conversations").select("unread_count,human_handoff_required").eq("company_id",companyId).in("customer_wa_id",[...internalWaIds])
          : Promise.resolve(null),
      ]);
      if (r.error) throw new Error(`conversation_list_failed: ${r.error.message}`);
      const hasMore = (r.data || []).length > pageSize;
      const conversations = (r.data || []).slice(0, pageSize);
      const clientIds = [...new Set(conversations.map((c:any)=>c.client_id).filter(Boolean))];
      const clientsMap: Record<string, any> = {};
      const [cr, previews] = await Promise.all([
        clientIds.length
          ? userClient.from("clients")
            .select("id,name,phone,phone_normalized,preferred_area,lead_temperature,status,pipeline_stage,assigned_to")
            .eq("company_id", companyId).in("id", clientIds)
          : Promise.resolve(null),
        userClient.rpc("crm_whatsapp_latest_messages", { p_conversation_ids: conversations.map((c:any)=>c.id) }),
      ]);
      if (cr) {
        if (cr.error) throw new Error(`client_list_failed: ${cr.error.message}`);
        for (const c of cr.data || []) clientsMap[c.id] = c;
      }
      if (counters.error) throw new Error(`inbox_counts_failed: ${counters.error.message}`);
      const counts = Array.isArray(counters.data) ? counters.data[0] : counters.data;
      if(hidden){
        if(hidden.error)throw new Error("internal_counts_failed");
        counts.unread_total=Math.max(0,Number(counts.unread_total||0)-(hidden.data||[]).reduce((n:any,c:any)=>n+Number(c.unread_count||0),0));
        counts.handoff_total=Math.max(0,Number(counts.handoff_total||0)-(hidden.data||[]).filter((c:any)=>c.human_handoff_required).length);
      }
      if (previews.error) throw new Error(`message_previews_failed: ${previews.error.message}`);
      const latestMap: Record<string, any> = {};
      for (const m of previews.data || []) latestMap[m.conversation_id] = m;
      return json({ ok:true,
        conversations:conversations.map((c:any)=>({...c,client:c.client_id?clientsMap[c.client_id]||null:null,last_message:latestMap[c.id]||null})),
        has_more:hasMore,next_offset:hasMore?offset+pageSize:null,
        unread_total:Number(counts?.unread_total||0),handoff_total:Number(counts?.handoff_total||0) });
    }

    if (action === "messages") {
      const conversationId = String(payload?.conversation_id || "").trim();
      if (!conversationId) return json({ ok:false,error:"conversation_id_required" },400);
      const conversation = await getConversation(conversationId);
      if (!conversation) return json({ ok:false,error:"conversation_not_found" },404);
      let mq = userClient.from("whatsapp_messages")
        .select("id,conversation_id,client_id,request_id,sent_by_user_id,actor_type,channel_source,whatsapp_message_id,direction,message_type,sender_wa_id,recipient_wa_id,body,transcript,transcription_status,automation_result,media_id,reply_to_message_id,message_timestamp,created_at,ingestion_seq,delivery_status,processing_error,ai_processed_at,matched_property_id,property_match_status,doc_name:raw_payload->document->>filename,location:raw_payload->location,contacts:raw_payload->contacts,reaction:raw_payload->reaction,forwarded:raw_payload->context->>forwarded,context_id:raw_payload->context->>id,crm_media:raw_payload->media,edit_text:raw_payload->edit->message->text->>body,edit_of:raw_payload->edit->>original_message_id,revoke_of:raw_payload->revoke->>original_message_id,voice:raw_payload->audio->>voice")
        .eq("company_id",companyId).eq("conversation_id",conversationId);
      const beforeId = String(payload?.before_message_id || "").trim();
      if (beforeId) {
        const cursor = await userClient.from("whatsapp_messages").select("id,message_timestamp")
          .eq("id",beforeId).eq("company_id",companyId).eq("conversation_id",conversationId).maybeSingle();
        if (cursor.error || !cursor.data) return json({ok:false,error:"invalid_message_cursor"},400);
        mq = mq.or(`message_timestamp.lt.${cursor.data.message_timestamp},and(message_timestamp.eq.${cursor.data.message_timestamp},id.lt.${cursor.data.id})`);
      }
      // The page, client, requests and automation events are independent reads:
      // run them together and check errors in the original order.
      const [mr, cr, rr, ar] = await Promise.all([
        mq.order("message_timestamp",{ascending:false}).order("id",{ascending:false}).limit(pageSize+1),
        conversation.client_id
          ? userClient.from("clients").select("id,name,phone,phone_normalized,email,preferred_area,lead_temperature,status,pipeline_stage,assigned_to").eq("company_id",companyId).eq("id",conversation.client_id).maybeSingle()
          : Promise.resolve(null),
        conversation.client_id
          ? userClient.from("client_requests")
            .select("id,request_type,property_type,property_types,preferred_area,preferred_areas,alternative_areas,wilayat,budget_min,budget_max,payment_method,financing_readiness,purchase_timing,purpose,bedrooms_min,bathrooms_min,must_haves,flexible_preferences,decision_maker_status,search_status,next_action,next_followup,status,pipeline_stage,priority,route_key,branch_key,assigned_to,closed_reason,needs_human_review,first_human_response_at,first_mutual_dialogue_at,requirements_completed_at,qualified_at,first_match_sent_at,first_appointment_booked_at,first_appointment_confirmed_at,first_attended_at,serious_interest_at,opportunity_opened_at,negotiation_started_at,deposit_paid_at,contract_completed_at,closed_won_at,last_mutual_contact_at,updated_at")
            .eq("company_id",companyId).eq("client_id",conversation.client_id).order("updated_at",{ascending:false}).limit(20)
          : Promise.resolve(null),
        userClient.from("whatsapp_automation_events").select("id,message_id,property_id,viewing_id,deal_id,action_type,status,confidence,reason,payload,created_at,applied_at").eq("company_id",companyId).eq("conversation_id",conversationId).order("created_at",{ascending:false}).limit(50),
      ]);
      if (mr.error) throw new Error(`messages_failed: ${mr.error.message}`);
      const hasMore = (mr.data||[]).length>pageSize;
      const pageMessages = (mr.data||[]).slice(0,pageSize);
      const nextBefore = hasMore ? pageMessages[pageMessages.length-1]?.id || null : null;
      const readThrough = [...pageMessages].sort((a:any,b:any)=>
        Number(b.ingestion_seq||0)-Number(a.ingestion_seq||0) || String(b.id).localeCompare(String(a.id)))[0]?.id || null;
      const messages = pageMessages.reverse();
      let client:any=null, requests:any[]=[];
      if (conversation.client_id && cr && rr) {
        client=cr.data||null;
        if (rr.error) throw new Error(`requests_failed: ${rr.error.message}`);
        requests=rr.data||[];
      }
      if (ar.error) throw new Error(`automation_events_failed: ${ar.error.message}`);
      // R161 (Ahmed 4 Dec 2026: «حتى في النظام ما يبين على ايش هو كان مسوي ريبلاي»): a reply to a message older than this page
      // showed only «رد على رسالة أقدم». The quoted messages missing from the page come with it (same conversation, same RLS).
      const onPage = new Set(messages.map((m:any)=>m.whatsapp_message_id).filter(Boolean));
      const missingQ = [...new Set(messages.map((m:any)=>String(m.reply_to_message_id||m.context_id||"")).filter((q:string)=>q&&!onPage.has(q)))].slice(0,30);
      let quoted:any[] = [];
      if (missingQ.length) {
        const qr = await userClient.from("whatsapp_messages").select("id,whatsapp_message_id,direction,message_type,body,transcript,media_id,message_timestamp,doc_name:raw_payload->document->>filename")
          .eq("company_id",companyId).eq("conversation_id",conversationId).in("whatsapp_message_id",missingQ);
        if (!qr.error) quoted = qr.data||[];
      }
      return json({ok:true,conversation,client,requests,messages,quoted,automation_events:ar.data||[],
        has_more:hasMore,next_before:nextBefore,read_through_message_id:readThrough});
    }

    if (action === "link_message_request") {
      const conversationId=String(payload?.conversation_id||"").trim(), messageId=String(payload?.message_id||"").trim(), requestId=String(payload?.request_id||"").trim();
      if(!conversationId||!messageId||!requestId)return json({ok:false,error:"conversation_message_request_required"},400);
      const conversation=await getConversation(conversationId);if(!conversation)return json({ok:false,error:"conversation_not_found"},404);
      // The request must pass the caller's current branch and request policies.
      // A stale assignment/team membership is not a substitute for those rules.
      const rr=await userClient.from("client_requests").select("id,client_id").eq("id",requestId).eq("company_id",companyId).eq("client_id",conversation.client_id).maybeSingle();
      if(rr.error||!rr.data)return json({ok:false,error:"request_not_found"},404);
      const mr=await admin.from("whatsapp_messages").select("id,direction").eq("id",messageId).eq("company_id",companyId).eq("conversation_id",conversationId).maybeSingle();
      if(mr.error||!mr.data)return json({ok:false,error:"message_not_found"},404);
      const ur=await admin.from("whatsapp_messages").update({request_id:requestId}).eq("id",messageId).eq("company_id",companyId);if(ur.error)throw new Error(`message_request_link_failed: ${ur.error.message}`);
      return json({ok:true,request_id:requestId});
    }

    if (action === "mark_read") {
      const conversationId=String(payload?.conversation_id||"").trim();
      const throughId=String(payload?.through_message_id||"").trim();
      if(!conversationId||!throughId)return json({ok:false,error:"conversation_message_required"},400);
      if(!await getConversation(conversationId))return json({ok:false,error:"conversation_not_found"},404);
      const result=await userClient.rpc("crm_mark_whatsapp_read",{p_conversation_id:conversationId,p_message_id:throughId});
      if(result.error)throw new Error(`crm_read_failed: ${result.error.message}`);
      return json(result.data);
    }

    if (action === "clear_handoff") {
      const conversationId=String(payload?.conversation_id||"").trim();if(!conversationId)return json({ok:false,error:"conversation_id_required"},400);
      const conversation=await getConversation(conversationId);if(!conversation)return json({ok:false,error:"conversation_not_found"},404);
      // R1/R3 (Ahmed 8 Nov): «تمت المعالجة» / «رجّعها للعقل» is Ahmed handing the chat back to the reply agent.
      // 11 Nov (Ahmed): staff may hand chats back too, except a «دراسة سعر» (R26: the price study stays with him).
      const staffCaller=profile.role!=="owner";
      if(staffCaller){
        const h=await admin.from("whatsapp_conversations").select("handoff_reason,human_handoff_required").eq("id",conversationId).eq("company_id",companyId).maybeSingle();
        if(h.data?.human_handoff_required&&/^\s*دراسة\s*سعر/.test(String(h.data.handoff_reason||"")))return json({ok:false,error:"price_study_owner_only"},403);
      }
      const nowIso=new Date().toISOString();
      const ur=await admin.from("whatsapp_conversations").update({human_handoff_required:false,handoff_reason:null,handoff_updated_at:nowIso,agent_muted:false,agent_muted_reason:null,agent_returned_at:nowIso,updated_at:nowIso}).eq("id",conversationId).eq("company_id",companyId);if(ur.error)throw new Error(`clear_handoff_failed: ${ur.error.message}`);
      // 11 Nov (Ahmed): «كمّل يا عقل» — when the customer's last message is still unanswered, the agent reads the whole chat
      // and carries on now (owner and staff since 11 Nov; the agent checks the caller). Otherwise it answers the customer's next message as usual.
      if(payload?.resume===true&&["owner","manager","agent"].includes(profile.role)){
        const [li,lo]=await Promise.all([
          admin.from("whatsapp_messages").select("message_timestamp").eq("conversation_id",conversationId).eq("direction","inbound").order("message_timestamp",{ascending:false}).limit(1).maybeSingle(),
          admin.from("whatsapp_messages").select("message_timestamp").eq("conversation_id",conversationId).eq("direction","outbound").order("message_timestamp",{ascending:false}).limit(1).maybeSingle(),
        ]);
        const inAt=li.data?.message_timestamp?Date.parse(li.data.message_timestamp):0,outAt=lo.data?.message_timestamp?Date.parse(lo.data.message_timestamp):0;
        if(!inAt||outAt>=inAt)return json({ok:true,resume:"nothing_to_answer"});
        // 19 Nov 2026 (Ahmed: «نعم، عدّله»): «كمّل يا عقل» on a chat whose last client message is older than 24 hours ran the agent
        // on a days-old message (16 Nov ×24, 19 Nov ×19): it handed the client over again as new, with an alert, and sent nothing
        // (the free-text window is closed). Now the chat only goes back to the agent, which answers the client's next message.
        if(Date.now()-inAt>24*3600000)return json({ok:true,resume:"too_old",last_inbound_at:li.data?.message_timestamp||null});
        try{
          const r=await fetch(`${SUPABASE_URL}/functions/v1/whatsapp-reply-agent`,{method:"POST",headers:{"Content-Type":"application/json",Authorization:authHeader},body:JSON.stringify({resume:true,conversation_id:conversationId}),signal:AbortSignal.timeout(110000)});
          const agent=await r.json().catch(()=>null);
          return json({ok:true,resume:"agent_ran",agent});
        }catch(_){return json({ok:true,resume:"agent_pending"});}
      }
      return json({ok:true});
    }

    if (action === "mute_agent") {
      // Ahmed 9 Nov: «وقّف العقل هنا» — the reply agent, visit follow-ups and outreach stay out of this chat until he hands it back
      const conversationId=String(payload?.conversation_id||"").trim();if(!conversationId)return json({ok:false,error:"conversation_id_required"},400);
      const conversation=await getConversation(conversationId);if(!conversation)return json({ok:false,error:"conversation_not_found"},404);
      const nowIso=new Date().toISOString();
      const reason=String(payload?.reason||"").trim().slice(0,200)||"أحمد أوقف العقل هنا وبيرد بنفسه";
      const ur=await admin.from("whatsapp_conversations").update({agent_muted:true,agent_muted_reason:reason,updated_at:nowIso}).eq("id",conversationId).eq("company_id",companyId);if(ur.error)throw new Error(`mute_agent_failed: ${ur.error.message}`);
      return json({ok:true});
    }

    if (action === "chat_hold") {
      const conversationId=String(payload?.conversation_id||"").trim();if(!conversationId)return json({ok:false,error:"conversation_id_required"},400);
      const conversation=await getConversation(conversationId);if(!conversation)return json({ok:false,error:"conversation_not_found"},404);
      const h=await admin.rpc("crm_chat_hold",{p_conversation:conversationId});if(h.error)throw new Error(`chat_hold_failed: ${h.error.message}`);
      return json({ok:true,hold:h.data||null});
    }

    return json({ok:false,error:"unknown_action"},400);
  } catch (err) {
    console.error("[whatsapp-inbox]",err);
    return json({ok:false,error:"internal_error",message:String((err as any)?.message||err).slice(0,1200)},500);
  }
});
