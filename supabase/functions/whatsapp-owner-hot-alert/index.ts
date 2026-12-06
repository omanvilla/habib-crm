// Ahmed 8 Nov 2026 (docs/agent-rules.md R7): a serious buyer / negotiation handoff (after a visit, R2) is sent at once to
// Ahmed's private WhatsApp from the branch number of that chat (Barka chat → Barka number, Muscat chat → Muscat number),
// with the customer's name, number, the reason and a link to open the chat. CRM notifications do not reach his phone.
// Called by the trigger crm_owner_hot_alert on whatsapp_conversations (pg_net, x-crm-agent secret). Free text works inside
// the 24-hour window Ahmed opens every day by writing «هلا» to both company numbers; outside it Meta refuses and the
// failure is recorded (whatsapp_automation_events action_type=owner_hot_alert) so it is visible, never silent.
import { createClient } from "npm:@supabase/supabase-js@2";
import { transcribeVoice } from "../_shared/voice.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const META_APP_SECRET = Deno.env.get("META_APP_SECRET") ?? "";
const WHATSAPP_ACCESS_TOKEN = Deno.env.get("WHATSAPP_ACCESS_TOKEN") ?? "";
const GRAPH = Deno.env.get("META_GRAPH_VERSION") || "v25.0";
const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY") ?? "";
const OPENAI_MODEL = Deno.env.get("REPLY_AGENT_MODEL") || Deno.env.get("OPENAI_MODEL") || "gpt-5.6-luna";
// R19 (10 Nov) / R45 (14 Nov): a meeting request («اجتماع:») reaches Ahmed; since R45 it is a hard handoff, the agent stays out.
// 18 Nov 2026 (Ahmed: «كل تنبيه لازم يوصلني على الواتساب»): a call request («طلب اتصال:») is in «عملاء يحتاجونك الحين»
// too, so it reaches his WhatsApp the same way (SQL129 adds it to the trigger).
const HOT = /^\s*(مشتري جاد|تفاوض|اجتماع|طلب اتصال)\s*:/;
// R158 part 2 (Ahmed 3 Dec 2026, rulebook 3.37: one office number, Barka 92344273): every alert to Ahmed left from Barka.
// SQL213 (Ahmed 4 Dec 2026, decision card «رقم مسقط + زر صباحي», rulebook 1.21): every alert to Ahmed now leaves from the
// old Muscat number 71770030, his internal line (Barka stays for customers only: the alerts no longer show on the Barka
// phone Maram holds, and Muscat's own 1,000 free service messages a month carry them). The keep-alive «هلا» runs on Muscat.
const ALERT_ROUTE = "muscat";
// SQL213 (Ahmed 4 Dec: «اول ما ارسل بتجيني الرسائل عادي حتى لو دفعة واحدة»): WhatsApp drops a plain message to Ahmed when he
// has not written to the alert number for 24 hours (error 131047; 17 of 17 alerts failed on 4 Dec). An alert sent while that
// window is closed is not lost: it is kept (owner_notify / owner_hot_alert, status pending_review, reason window_closed,
// payload.text) and the next message Ahmed writes to the number releases all of them together (action flush_owner_queue,
// called by a database trigger on his inbound message). The morning report tells him when alerts are waiting.
async function ownerLine(companyId: string) {
  const rts = await db.from("company_lead_routes").select("route_key,meta_phone_number_id").eq("company_id", companyId).eq("route_key", ALERT_ROUTE).limit(1).maybeSingle();
  const pf = await db.from("profiles").select("phone").eq("company_id", companyId).eq("role", "owner").eq("is_active", true).limit(1).maybeSingle();
  const raw = digits(pf.data?.phone), to = raw.length === 8 ? "968" + raw : raw, phoneId = digits(rts.data?.meta_phone_number_id);
  let lastIn = 0;
  if (to) {
    const convs = await db.from("whatsapp_conversations").select("id").eq("company_id", companyId).eq("route_key", ALERT_ROUTE).like("customer_wa_id", `%${to.slice(-8)}`);
    const ids = (convs.data || []).map((c: any) => c.id);
    const li = ids.length ? await db.from("whatsapp_messages").select("message_timestamp,created_at").in("conversation_id", ids).eq("direction", "inbound").order("created_at", { ascending: false }).limit(1).maybeSingle() : { data: null };
    lastIn = li.data ? Date.parse(String((li.data as any).message_timestamp || (li.data as any).created_at)) : 0;
  }
  // 3 minutes of margin before the 24 hours end
  return { to, phoneId, open: !!lastIn && Date.now() < lastIn + 24 * 3600 * 1000 - 3 * 60 * 1000, lastIn };
}
// SQL214 / rulebook 1.22 (Ahmed 4 Dec: «دائما لما يوصلني موضوع يكون خلاص انا فاهم ايش موضوعه بالضبط»): every alert that is
// not already a card (chat alerts from owner_alert_card carry «👉 المطلوب») gets the same shape here, whatever built it:
// headline first, labelled lines with the same icons (👤 🏠 💬 📝), internal markers removed, one «👉 المطلوب» line, and the
// wa.me link last. The action comes from the text's own instruction line when it has one, else from the alert type.
const OWNER_ACTIONS: [RegExp, string][] = [
  [/^viewing_notice:/, "ما يحتاج منك شي، هذا للعلم بالموعد"],
  [/^reply_audit_report:/, "ما يحتاج منك شي الحين. اللي يحتاج قرارك يجيك في تقرير الصباح"],
  [/^reply_audit:/, "رد على العميل بنفسك، أو اكتب «كمّل يا عقل» في محادثته"],
  [/^price_study_ready:/, "راجع الدراسة ووافق عليها من الرابط"],
  [/^price_study_reaction:/, "رد على المالك أو اتصل فيه"],
  [/^price_study_(unpriced_day|requeued):/, "ما يحتاج منك شي، التسعير بيعيد المحاولة لحاله"],
  [/^land_study:/, "ما يحتاج منك شي الحين، الدراسة توصلك لما تخلص"],
  [/^missing:/, "كمّل التفاصيل الناقصة من المالك"],
  [/^agreement_ending:/, "جدد العقد مع المالك أو بلّغه"],
  [/^missed_call/, "اتصل فيه أو رد عليه"],
  [/^coming_now:/, "استعد، العميل جاي الحين"],
  [/^owner_question:/, "رد على سؤال المالك"],
];
function shapeOwnerText(text: string, key: string): string {
  if (!text || /\n👉 المطلوب:/.test(text) || /^📋 /.test(text)) return text;
  const lines = text.replace(/\[أُغلق تلقائياً:[^\]]*\]\s*/g, "").replace(/\s*\((R|SQL)\d+[^)]*\)/g, "").split("\n").map((l) => l.trim());
  const links: string[] = []; const body: string[] = []; let todo = ""; let phone = "";
  for (const l of lines) {
    if (!l) { if (body.length && body[body.length - 1] !== "") body.push(""); continue; }
    const wa = l.match(/https:\/\/wa\.me\/\d+/);
    if (wa && /^(افتح المحادثة|المحادثة|الرابط)?\s*:?\s*https:\/\/wa\.me\/\d+\s*$/.test(l)) { links.push(wa[0]); continue; }
    if (/^https?:\/\/\S+$/.test(l)) { links.push(l); continue; }
    const ph = l.match(/^الرقم\s*:\s*\+?([\d\s]{8,})$/); if (ph) { phone = ph[1].replace(/\D/g, ""); continue; }
    if (!todo && body.length && /^(المطلوب\s*:|رد عليه|رد على|اتصل|جدده|جدد |أرسل له|راجع|كمّل|ترجّعه|افتح )/.test(l)) { todo = l.replace(/^المطلوب\s*:\s*/, ""); continue; }
    body.push(l.replace(/^(الاسم|العميل|المالك)\s*:\s*/, "👤 ").replace(/^العقار\s*:\s*/, "🏠 ")
      .replace(/^(كلامه|آخر رسالة منه|آخر رسالة|قال)\s*:\s*/, "💬 ").replace(/^(الموضوع|السبب|الغلط)\s*:\s*/, "📝 $1: "));
  }
  while (body.length && body[body.length - 1] === "") body.pop();
  if (phone && !links.length) links.push(`https://wa.me/${phone.length === 8 ? "968" + phone : phone}`);
  if (!todo) todo = (OWNER_ACTIONS.find(([re]) => re.test(key)) || [, ""])[1] as string;
  return [...body, todo ? `👉 المطلوب: ${todo}` : "", ...links].filter((l, i, a) => l !== "" || (i > 0 && a[i - 1] !== "")).join("\n").trim();
}
// SQL215: which client / property an alert is about, kept on the event row so Ahmed's reply (quote) to that WhatsApp message
// finds them (owner_alert_reply_capture matches payload.meta_message_id).
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function linkCols(x: Record<string, unknown> = {}) {
  const o: Record<string, string> = {};
  for (const k of ["conversation_id", "client_id", "property_id"]) if (UUID_RE.test(String(x[k] || ""))) o[k] = String(x[k]);
  return o;
}
// The client's whole story in a few lines + a suggested reply (Ahmed 4 Dec: «ما اعرف تاريخ هذا العميل ايش اللي صار معه
// بالضبط كامل»). Reads the whole chat (up to 200 messages, oldest first); kept per chat until a new message arrives.
const STORY_RULES = `أنت مساعد أحمد (وسيط عقاري في عمان، أبناء حبيب للعقارات). تقرأ محادثة واتساب كاملة بين المكتب وعميل، وتكتب لأحمد قصة العميل باختصار مرتب عشان يفهم موضوعه من أول نظرة ويعرف كيف يرد.
اكتب باللهجة الخليجية البسيطة، جمل قصيرة، بدون مقدمات.
story: من 3 لين 5 أسطر، كل سطر يبدأ بـ «• »، بالترتيب: من متى يتواصل ومن وين جا (إعلان، ريل...)، إيش يبي بالضبط (شراء/إيجار، المنطقة، الميزانية، العائلة لو قالها)، إيش انعرض عليه أو أرسلنا له، إيش صار (زيارة، رفض وسببه، تفاوض...)، ووين وصلنا الحين وإيش ينتظر منا.
suggested_reply: رد واحد قصير مقترح يرسله أحمد للعميل الحين، بنفس لهجة العميل. قواعد المكتب: التفاوض والسعر النهائي والخرائط والمستندات ما تنقال بالواتساب، العزومة للمكتب أو الزيارة بالنهار. لا تخترع أي معلومة مب موجودة في المحادثة (سعر، مساحة، موعد). لو آخر شي كان من المكتب والعميل ما رد، اقترح متابعة خفيفة.
لا تذكر أي بيعة أو صفقة ثانية.`;
async function storyFor(companyId: string, convId: string) {
  if (!OPENAI_API_KEY || !UUID_RE.test(convId)) return null;
  const c = await db.from("whatsapp_conversations").select("id,company_id,client_id,customer_name,last_message_at,route_key").eq("id", convId).maybeSingle();
  if (!c.data || c.data.company_id !== companyId) return null;
  const at = String(c.data.last_message_at || "");
  const cached = await db.from("whatsapp_automation_events").select("payload").eq("conversation_id", convId).eq("action_type", "owner_story").eq("reason", at).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (cached.data?.payload?.story) return cached.data.payload as { story: string; suggested_reply: string };
  const m = await db.from("whatsapp_messages").select("direction,actor_type,message_type,body,transcript,message_timestamp").eq("conversation_id", convId)
    .not("message_type", "in", "(reaction,edit,revoke,system,unsupported)").order("message_timestamp", { ascending: false }).limit(200);
  const rows = (m.data || []).reverse();
  if (!rows.length) return null;
  const stamp = (t: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Muscat", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(t));
  const chat = rows.map((h: any) => `[${stamp(h.message_timestamp)}] ${h.direction === "inbound" ? "العميل" : h.actor_type === "human" ? "المكتب (شخص)" : "المكتب (العقل)"}: ${short(h.transcript ? `[صوتية] ${h.transcript}` : (h.body || `[${h.message_type}]`), 400).replace(/\n+/g, " / ")}`).join("\n");
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Muscat" }).format(new Date());
  try {
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 40000);
    const r = await fetch("https://api.openai.com/v1/responses", { method: "POST", signal: ctl.signal, headers: { Authorization: `Bearer ${OPENAI_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: OPENAI_MODEL, store: false, reasoning: { effort: "low" }, instructions: STORY_RULES,
        input: `تاريخ اليوم: ${today}\nاسم العميل في واتساب: ${c.data.customer_name || "؟"}\n\nالمحادثة كاملة (الأقدم أول):\n${chat}`,
        text: { format: { type: "json_schema", name: "client_story", strict: true, schema: { type: "object", additionalProperties: false, required: ["story", "suggested_reply"],
          properties: { story: { type: "string" }, suggested_reply: { type: "string" } } } } } }) });
    clearTimeout(tm);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { console.error("[owner-hot-alert] story", j?.error?.message || r.status); return null; }
    const out = JSON.parse(j.output_text || j.output?.flatMap((x: any) => x?.content || []).find((x: any) => x?.type === "output_text")?.text || "{}");
    if (!out?.story) return null;
    const v = { story: short(out.story, 900), suggested_reply: short(out.suggested_reply, 400) };
    await db.from("whatsapp_automation_events").insert({ company_id: companyId, conversation_id: convId, client_id: c.data.client_id, action_type: "owner_story", status: "applied",
      applied_at: new Date().toISOString(), reason: at, payload: { ...v, messages: rows.length } });
    return v;
  } catch (e) { console.error("[owner-hot-alert] story", String((e as any)?.message || e)); return null; }
}
// the story goes after the facts and before «👉 المطلوب»
async function withStory(companyId: string, convId: string, text: string) {
  const st = await storyFor(companyId, convId);
  if (!st) return text;
  const add = [`📖 القصة:\n${st.story.trim()}`, st.suggested_reply ? `💡 رد مقترح: «${st.suggested_reply.trim()}»` : ""].filter(Boolean).join("\n");
  const i = text.indexOf("\n👉 المطلوب:");
  return short(i >= 0 ? `${text.slice(0, i)}\n${add}${text.slice(i)}` : `${text}\n${add}`, 3800);
}
// one alert to Ahmed on the alert line: queued while his window is closed, else sent and logged with its link columns
// Ahmed 6 Dec 2026 (rulebook 1.35): «واتساب فقط الشيء ضروري … اهم شيء ان نخفف التكلفة». Only these alerts still go to his
// WhatsApp: a serious buyer (hot), a client on his way, a buyer waiting on his answer (owner_question_ask + its reminder), and
// missed calls. Everything else is kept as an owner_notify row (status applied so every dedupe still works, payload.digest true,
// no Meta message) and reaches him in Claude through crm_repair_private.ahmed_digest(). A caller can force WhatsApp with
// essential: true (a schedule Ahmed approved in Claude, sent as one message).
export const ESSENTIAL_ALERT = /^(hot|coming_now|owner_question_ask|missed_call)/;
export const isEssentialAlert = (eventKey: string, extra: Record<string, unknown> = {}) => (extra as any)?.essential === true || ESSENTIAL_ALERT.test(String(eventKey || ""));
async function sendOwnerAlert(companyId: string, text: string, eventKey: string, extra: Record<string, unknown> = {}) {
  if (!isEssentialAlert(eventKey, extra)) {
    const { essential: _e, ...cols } = extra as any;
    await db.from("whatsapp_automation_events").insert({ company_id: companyId, action_type: "owner_notify", status: "applied", ...linkCols(cols),
      applied_at: new Date().toISOString(), reason: "claude_digest",
      payload: { route_key: ALERT_ROUTE, event_key: eventKey || null, to_owner: true, digest: true, meta_message_id: null, text: short(text, 3800) } });
    return { sent: true, digest: true };
  }
  const line = await ownerLine(companyId);
  if (!line.to || !line.phoneId) return { sent: false, error: "route_missing" };
  if (!line.open) return { sent: false, ...(await queueOwnerAlert(companyId, "owner_notify", text, eventKey, extra)) };
  const r = await metaText(await routeTokens(companyId, ALERT_ROUTE), line.phoneId, line.to, text);
  await db.from("whatsapp_automation_events").insert({ company_id: companyId, action_type: "owner_notify", status: r.id ? "applied" : "failed", ...linkCols(extra),
    applied_at: r.id ? new Date().toISOString() : null, reason: r.error ? short(r.error, 400) : eventKey,
    payload: { route_key: ALERT_ROUTE, event_key: eventKey || null, to_owner: true, meta_message_id: r.id, text: short(text, 3800) } });
  return { sent: !!r.id, error: r.error, meta_message_id: r.id };
}
// SQL215: Ahmed answered an alert with WhatsApp's Reply (or sent photos right after): owner_alert_reply_capture saved the row;
// here the photos are copied from Meta into storage (Meta's media ids expire) and Ahmed gets one line saying where it went.
async function ownerReply(replyId: string) {
  const r = await db.from("owner_alert_replies").select("*").eq("id", replyId).maybeSingle();
  const x: any = r.data; if (!x) return { ok: false, error: "reply_not_found" };
  const upd: Record<string, unknown> = {};
  // Shoot day 5 Dec 2026 (Ahmed: «كل ما اصور عقار … ارسله حالك، ويكون انت تحتفظ فيه وتخليه جاهز»): a property video he
  // sends as a Reply must really be kept, and he is told the truth. Storage takes one file up to 50 MB (free plan limit):
  // a bigger one is not downloaded (memory), its Meta media id stays on the row, and the ack says to send it again.
  let mediaBytes = 0, mediaTooBig = false, mediaFailed = false;
  if (x.media_id && !x.media_path) {
    mediaFailed = true;
    for (const t of await routeTokens(x.company_id, ALERT_ROUTE)) {
      try {
        const meta = await fetch(`https://graph.facebook.com/${GRAPH}/${x.media_id}`, { headers: { Authorization: `Bearer ${t}` } }).then((q) => q.json());
        if (!meta?.url) continue;
        mediaBytes = Number(meta.file_size || 0);
        if (mediaBytes > MAX_STORE_BYTES) { mediaTooBig = true; mediaFailed = false; upd.media_type = String(meta.mime_type || ""); break; }
        const bin = await fetch(meta.url, { headers: { Authorization: `Bearer ${t}` } });
        if (!bin.ok) continue;
        const type = String(meta.mime_type || bin.headers.get("content-type") || "application/octet-stream");
        const ext = (type.split("/")[1] || "bin").split(";")[0].replace("jpeg", "jpg");
        const path = `${x.company_id}/${x.property_id || x.client_id || "other"}/${x.id}.${ext}`;
        const up = await db.storage.from("owner-replies").upload(path, new Uint8Array(await bin.arrayBuffer()), { contentType: type, upsert: true });
        if (!up.error) { upd.media_path = path; upd.media_type = type; mediaFailed = false; }
        else { console.error("[owner-hot-alert] media upload", up.error.message); if (/size|large|413/i.test(up.error.message)) { mediaTooBig = true; mediaFailed = false; } }
        break;
      } catch (e) { console.error("[owner-hot-alert] media", String((e as any)?.message || e)); }
    }
  }
  // SQL221 / R174 (Ahmed 5 Dec 2026, Yousef Al-Nabhani alert: «سوي انت كل هذا» then a voice note «هذا الرد المقترح … هو اللي
  // تسويه»): a voice note he sends on an alert was kept but never turned into text, so neither the agent nor anyone could read
  // it. It is transcribed here (same voice helper as the clients' notes, with the alert as context) into the reply's body and
  // the message's transcript, before the confirmation, which repeats what was understood so he can correct it.
  let heard = "";
  if (x.message_type === "audio" && x.media_id && !String(x.body || "").trim()) {
    try {
      let ctx = "";
      if (x.alert_event_id) {
        const ev = await db.from("whatsapp_automation_events").select("payload").eq("id", x.alert_event_id).maybeSingle();
        const t = String((ev.data as any)?.payload?.text || "");
        if (t) ctx = `المكتب: ${t.replace(/\s+/g, " ").slice(0, 600)}`;
      }
      const v = await transcribeVoice(await routeTokens(x.company_id, ALERT_ROUTE), String(x.media_id), GRAPH, ctx);
      if (v?.text) {
        heard = v.unclear ? `${v.text} (الصوت مب واضح كامل)` : v.text;
        upd.body = heard;
        await db.from("whatsapp_messages").update({ transcript: heard, transcription_status: "completed" }).eq("id", x.message_id);
      } else console.warn("[owner-hot-alert] voice reply not transcribed", x.id);
    } catch (e) { console.error("[owner-hot-alert] voice", String((e as any)?.message || e)); }
  }
  if (Object.keys(upd).length) await db.from("owner_alert_replies").update(upd).eq("id", x.id);
  const heardLine = heard ? `\n🎙 فهمت من الصوتية: «${heard.length > 400 ? heard.slice(0, 400) + "…" : heard}»` : "";
  // one confirmation per reply burst: on the quoted message, not on every photo after it
  const isClip = x.message_type === "video" || (x.message_type === "document" && /^video\//.test(String(upd.media_type || "")));
  const mb = mediaBytes ? ` (${(mediaBytes / 1048576).toFixed(0)} MB)` : "";
  const mediaWarn = mediaTooBig
    ? `⚠️ ${isClip ? "الفيديو" : "الملف"} كبير${mb} وما انحفظ عندنا (الحد 50 MB). أرسله مرة ثانية Reply على نفس الرسالة ${x.message_type === "document" ? "كفيديو عادي (مب ملف)" : "بدون HD"}.`
    : mediaFailed ? `⚠️ ${isClip ? "الفيديو" : "الملف"} ما انحفظ (ما قدرت أنزله من واتساب). أرسله مرة ثانية Reply على نفس الرسالة.` : "";
  if (x.linked_by === "follow_on") {
    // a video that joins a shoot message: he hears about it too, because a video is the whole point of that message
    if (isClip || mediaWarn || heard) await ackToClaude(x, mediaWarn || (isClip ? `✅ انحفظ الفيديو${mb}.` : heardLine.trim()));
    return { ok: true, media: upd.media_path || null, too_big: mediaTooBig, heard: heard || null };
  }
  let who = "";
  if (x.conversation_id) {
    const c = await db.from("whatsapp_conversations").select("customer_name,client_id").eq("id", x.conversation_id).maybeSingle();
    const cl = c.data?.client_id ? await db.from("clients").select("name").eq("id", c.data.client_id).maybeSingle() : { data: null };
    who = String((cl.data as any)?.name || c.data?.customer_name || "العميل").trim();
  }
  let prop = "";
  if (x.property_id) { const p = await db.from("properties").select("title").eq("id", x.property_id).maybeSingle(); prop = String(p.data?.title || ""); }
  // SQL224: Ahmed's answer to «❓ زبون يسأل عن … وجوابه مب مكتوب عندنا» (owner_question_ask:…)
  let askKey = "";
  if (x.alert_event_id) { const ev = await db.from("whatsapp_automation_events").select("payload").eq("id", x.alert_event_id).maybeSingle(); askKey = String((ev.data as any)?.payload?.event_key || ""); }
  const askOwner = /((اسأل|اسال|إسأل|سأل|سال)\s*(ه|المالك|صاحب)|ما ?(ا|أ)عرف|ما ?(ا|أ)دري|لا (ا|أ)عرف|ما عندي (جواب|فكر|علم))/.test(String(heard || x.body || ""));
  const ack = askKey.startsWith("owner_question_ask:") && !mediaWarn
    ? (askOwner ? `✅ تمام، بنسأل المالك عن عقاره بس (${prop || "العقار"}) خلال 5 دقايق، وجوابه يوصلك.` : `✅ انحفظ جوابك عن ${prop || "العقار"}. ما بنسأل المالك، وبنرد على الزبون بجوابك من واتساب بركاء.`)
    : mediaWarn ? `${mediaWarn}${prop || who ? `\n(${[who, prop].filter(Boolean).join(" · ")})` : ""}`
    : isClip && (x.conversation_id || x.property_id)
    ? `✅ انحفظ الفيديو${mb} على ${[prop, who].filter(Boolean).join(" · ")}، وجاهز للنشر.`
    : x.conversation_id || x.property_id
    ? `✅ انحفظ ردك على ${[who, prop].filter(Boolean).join(" · ")}.${x.conversation_id && (x.message_type === "text" || x.message_type === "audio") ? " ما برسل للعميل شي الحين: براجع ردك مع المحادثة وأرسل لك قائمة وحدة فيها اللي فهمته والرد المقترح واللي مب واضح، وبعد ما تأكد نرسل لهم كلهم مرة وحدة (1.27)." : " العقل يشوفه قبل ما يرد عليه، ويبين في صفحته في الـ CRM."}${x.message_type === "image" || x.message_type === "video" ? " والصور اللي ترسلها بعدها خلال 10 دقايق تنحفظ معه." : ""}`
    : "⚠️ ما عرفت ردك عن أي عميل: هذي الرسالة فيها أكثر من عميل أو ما تخص عميل. سوّ Reply على رسالة العميل نفسه.";
  await ackToClaude(x, ack + heardLine);
  return { ok: true, media: upd.media_path || null, too_big: mediaTooBig, ack: ack + heardLine };
}
// Ahmed 6 Dec 2026 (rulebook 1.34): «حتى لو رسلت لك ريبلاي لا ترد علي، رد علي هنا بعدين». His Reply on WhatsApp is read and
// acted on as before, but NOTHING goes back to him on WhatsApp (no «✅ انحفظ ردك»): the confirmation is kept as an event
// (owner_reply_ack, reason claude_only) that the Claude threads and the morning report show him in Claude instead.
async function ackToClaude(x: any, text: string) {
  if (!String(text || "").trim()) return;
  await db.from("whatsapp_automation_events").insert({ company_id: x.company_id, action_type: "owner_reply_ack", status: "applied", applied_at: new Date().toISOString(),
    reason: "claude_only", payload: { reply_id: x.id, conversation_id: x.conversation_id || null, property_id: x.property_id || null, text: short(text, 1500) } });
}
const MAX_STORE_BYTES = 50 * 1024 * 1024;
const normKey = (k: string) => String(k || "").replace(/:\d{4}-\d{2}-\d{2}( \d{2})?$/, "");
async function queueOwnerAlert(companyId: string, actionType: string, text: string, eventKey: string, extra: Record<string, unknown> = {}) {
  if (eventKey) {
    const dup = await db.from("whatsapp_automation_events").select("id").eq("company_id", companyId).eq("action_type", actionType).eq("status", "pending_review").eq("reason", "window_closed").contains("payload", { event_key: eventKey }).limit(1);
    if ((dup.data || []).length) return { queued: true, duplicate: true };
  }
  const link = linkCols(extra);
  await db.from("whatsapp_automation_events").insert({ company_id: companyId, action_type: actionType, status: "pending_review", reason: "window_closed", ...link,
    payload: { ...extra, route_key: ALERT_ROUTE, event_key: eventKey || null, text, to_owner: true, queued_at: new Date().toISOString() } });
  return { queued: true };
}
async function flushOwnerQueue(companyId: string) {
  const line = await ownerLine(companyId);
  if (!line.open) return { flushed: 0, window: "closed" };
  if (!line.to || !line.phoneId) return { flushed: 0, error: "route_missing" };
  const q = await db.from("whatsapp_automation_events").select("id,action_type,payload,created_at").eq("company_id", companyId).in("action_type", ["owner_notify", "owner_hot_alert"])
    .eq("status", "pending_review").eq("reason", "window_closed").gte("created_at", new Date(Date.now() - 3 * 86400 * 1000).toISOString()).order("created_at", { ascending: true }).limit(200);
  const rows: any[] = q.data || [];
  if (!rows.length) return { flushed: 0 };
  // one alert per subject: an hourly reminder repeated while the window was closed keeps only its latest text
  const latest = new Map<string, any>();
  for (const r of rows) latest.set(r.payload?.event_key ? normKey(r.payload.event_key) : r.id, r);
  const keep = [...latest.values()].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  // SQL214 (Ahmed 4 Dec: «يكون خلاص انا فاهم ايش موضوعه بالضبط»): one waiting alert goes out as it is, with one line saying
  // when it happened; several go under a short header, oldest first, each with its time, separated by a line.
  const at = (r: any) => {
    const d = new Date(new Date(r.created_at).toLocaleString("en-US", { timeZone: "Asia/Muscat" }));
    const h = d.getHours(), m = String(d.getMinutes()).padStart(2, "0");
    return `${h % 12 || 12}:${m} ${h < 12 ? "الصبح" : h < 15 ? "الظهر" : h < 18 ? "العصر" : "المسا"}`;
  };
  const txt = (r: any) => String(r.payload?.text || "").trim();
  // SQL215 (Ahmed 4 Dec: «لما اسوي الرد على الرسالة يبين عندك اني انا رديت على هذه الرسالة بالضبط»): every alert is its own
  // WhatsApp message, so a reply (quote) to it names one client; several get a short header first.
  const tokens = await routeTokens(companyId, ALERT_ROUTE);
  if (keep.length > 1) {
    const h = await metaText(tokens, line.phoneId, line.to, `📬 ${keep.length} تنبيهات تأخرت لأن الخط كان مسكر (الأقدم أول). كل واحد في رسالة لحاله، ورد على رسالته لو عندك كلام عنه.`);
    if (!h.id) return { flushed: 0, error: "send_failed" };
  }
  const idOf = new Map<string, string>();
  let sent = 0;
  for (const r of keep) {
    const t = keep.length === 1 ? `${txt(r)}\n\n🕒 هذا التنبيه من ${at(r)}، وتأخر لأن الخط كان مسكر` : `🕒 ${at(r)}\n${txt(r)}`;
    const m = await metaText(tokens, line.phoneId, line.to, short(t, 3800));
    if (!m.id) break;
    idOf.set(r.payload?.event_key ? normKey(r.payload.event_key) : r.id, m.id); sent++;
    await new Promise((res) => setTimeout(res, 1200));
  }
  if (!sent) return { flushed: 0, error: "send_failed" };
  const now = new Date().toISOString();
  for (const r of rows) {
    const mid = idOf.get(r.payload?.event_key ? normKey(r.payload.event_key) : r.id);
    if (!mid) continue;
    await db.from("whatsapp_automation_events").update({ status: "applied", applied_at: now, reason: "flushed",
      payload: { ...(r.payload || {}), flushed_at: now, merged: !keep.includes(r), meta_message_id: mid } }).eq("id", r.id).eq("status", "pending_review");
  }
  const ids = [...idOf.values()];
  return { flushed: keep.length, merged: rows.length - keep.length, messages: ids.length };
}

const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const enc = new TextEncoder();
const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");
const short = (v: unknown, n = 400) => { const s = String(v ?? "").trim(); return s.length > n ? s.slice(0, n) + "…" : s; };
const json = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8" } });
function b64(s: string) { const b = atob(s); const o = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o; }

async function routeTokens(companyId: string, routeKey: string) {
  const out: string[] = [];
  try {
    const c = await db.from("whatsapp_route_credentials").select("token_ciphertext,token_iv,expires_at").eq("company_id", companyId).eq("route_key", routeKey).maybeSingle();
    if (c.data && (!c.data.expires_at || new Date(c.data.expires_at).getTime() > Date.now() + 60000)) {
      const seed = enc.encode(`${META_APP_SECRET}|${companyId}|${routeKey}|habib-crm-whatsapp-v1`);
      const key = await crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", seed), { name: "AES-GCM" }, false, ["decrypt"]);
      out.push(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(c.data.token_iv) }, key, b64(c.data.token_ciphertext))));
    }
  } catch (e) { console.error("[owner-hot-alert] credential", String((e as any)?.message || e)); }
  if (WHATSAPP_ACCESS_TOKEN && !out.includes(WHATSAPP_ACCESS_TOKEN)) out.push(WHATSAPP_ACCESS_TOKEN);
  return out;
}

// Ahmed 6 Dec 2026 («لما ترسل الأرقام وبعدين تكتب حرف الواو خليه بينهم فراغ عشان يجي واضح بعدين حال اتصال»): «و» glued to a
// phone number («95112055 و99385584») breaks WhatsApp's tap-to-call link, so a space goes between them (rulebook 1.33)
export function unglueNumbers(s: string) {
  return String(s || "").replace(/([0-9٠-٩]{4,})و(?=\s|[0-9٠-٩]|$)/g, "$1 و").replace(/(^|[\s(،,])و(?=[0-9٠-٩]{4,})/g, "$1و ");
}
async function metaText(tokens: string[], phoneId: string, to: string, body: string) {
  body = unglueNumbers(body);
  let last = "";
  for (const t of tokens) {
    const r = await fetch(`https://graph.facebook.com/${GRAPH}/${phoneId}/messages`, {
      method: "POST", headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to, type: "text", text: { preview_url: false, body } }),
    });
    const d = await r.json().catch(() => ({}));
    if (r.ok) return { id: d?.messages?.[0]?.id || null, error: null };
    last = short(d?.error?.message || `meta_${r.status}`, 300) + (d?.error?.code ? ` (${d.error.code})` : "");
  }
  return { id: null, error: last || "no_token" };
}

// Price study report (11 Nov 2026, Ahmed): every «دراسة سعر:» chat is sent to his private WhatsApp from the branch number
// of that chat, as one block per client: a separator header «📋 دراسة سعر n من N», the name, number and chat link, what the
// agent handed over, the owner offer on record (type, area, price, land, built, plot, notes), the chat summary and the
// owner's own words (voice notes as their transcript), then every image, document and video he sent (downloaded from Meta
// and sent again from the branch number), and an end line. Nothing goes to the customer. One report per handoff.
async function graphJson(tokens: string[], path: string) {
  for (const t of tokens) {
    const r = await fetch(`https://graph.facebook.com/${GRAPH}/${path}`, { headers: { Authorization: `Bearer ${t}` } });
    if (r.ok) return { data: await r.json(), token: t };
  }
  return { data: null, token: "" };
}
async function metaSend(tokens: string[], phoneId: string, to: string, payload: Record<string, unknown>) {
  let last = "";
  for (const t of tokens) {
    const r = await fetch(`https://graph.facebook.com/${GRAPH}/${phoneId}/messages`, {
      method: "POST", headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to, ...payload }),
    });
    const d = await r.json().catch(() => ({}));
    if (r.ok) return { id: d?.messages?.[0]?.id || null, error: null };
    last = short(d?.error?.message || `meta_${r.status}`, 300) + (d?.error?.code ? ` (${d.error.code})` : "");
  }
  return { id: null, error: last || "no_token" };
}
// one media message of the customer, sent again to Ahmed from the branch number
async function forwardMedia(tokens: string[], phoneId: string, to: string, m: any, caption: string) {
  const meta = await graphJson(tokens, String(m.media_id));
  const url = meta.data?.url, mime = String(meta.data?.mime_type || "application/octet-stream").split(";")[0];
  if (!url) return { id: null, error: "media_expired" };
  const f = await fetch(url, { headers: { Authorization: `Bearer ${meta.token}` } });
  if (!f.ok) return { id: null, error: `download_${f.status}` };
  const buf = await f.arrayBuffer();
  if (buf.byteLength > 15 * 1024 * 1024) return { id: null, error: "too_big" };
  const raw = m.raw_payload || {};
  const filename = String(raw?.document?.filename || raw?.message?.document?.filename || `${m.message_type}-${String(m.id).slice(0, 8)}`);
  let upId = "", upErr = "";
  for (const t of tokens) {
    const form = new FormData();
    form.append("messaging_product", "whatsapp"); form.append("type", mime);
    form.append("file", new Blob([buf], { type: mime }), filename);
    const u = await fetch(`https://graph.facebook.com/${GRAPH}/${phoneId}/media`, { method: "POST", headers: { Authorization: `Bearer ${t}` }, body: form });
    const d = await u.json().catch(() => ({}));
    if (u.ok && d?.id) { upId = d.id; break; }
    upErr = short(d?.error?.message || `upload_${u.status}`, 200);
  }
  if (!upId) return { id: null, error: upErr || "upload_failed" };
  const kind = m.message_type === "image" ? "image" : m.message_type === "video" ? "video" : "document";
  const body: any = kind === "document" ? { id: upId, caption, filename } : { id: upId, caption };
  return await metaSend(tokens, phoneId, to, { type: kind, [kind]: body });
}
const OWNER_KINDS: Record<string, string> = { land: "أرض", villa: "فيلا", house: "بيت", building: "مبنى", apartment: "شقة", farm: "مزرعة", shop: "محل", chalet: "شاليه", rest_house: "استراحة" };
// SQL99 (Ahmed 13 Nov 2026): the scheduled tasks «تسعير آلي: الأراضي» and «تسعير آلي: العقارات الجاهزة» price the open studies
// from his laptop, so the report of every new study ends with this line (in the same message, no second alert).
const LAPTOP_LINE = "افتح اللابتوب وتطبيق Claude عشان يتسعر";
async function priceStudy(convId: string, n: number, total: number, force: boolean, queuedId = "") {
  const c = await db.from("whatsapp_conversations").select("id,company_id,client_id,route_key,customer_name,customer_phone,customer_wa_id,human_handoff_required,handoff_reason,handoff_updated_at,meta_phone_number_id,ai_summary,agent_note").eq("id", convId).maybeSingle();
  const conv: any = c.data;
  if (!conv) return { conversation_id: convId, error: "conversation_not_found" };
  if (!["barka", "muscat"].includes(conv.route_key)) return { conversation_id: convId, skipped: "route" };
  if (!/^\s*دراسة\s*سعر/.test(String(conv.handoff_reason || ""))) return { conversation_id: convId, skipped: "not_price_study" };
  const at = String(conv.handoff_updated_at || "");
  if (!force) {
    const seen = await db.from("whatsapp_automation_events").select("id").eq("conversation_id", conv.id).eq("action_type", "owner_price_study").eq("status", "applied").contains("payload", { handoff_at: at }).limit(1);
    if ((seen.data || []).length) return { conversation_id: convId, skipped: "already_sent" };
  }
  const routes = await db.from("company_lead_routes").select("route_key,meta_phone_number_id").eq("company_id", conv.company_id);
  const route = (routes.data || []).find((r: any) => r.route_key === ALERT_ROUTE);
  const prof = await db.from("profiles").select("phone").eq("company_id", conv.company_id).eq("role", "owner").eq("is_active", true).limit(1).maybeSingle();
  const raw = digits(prof.data?.phone), to = raw.length === 8 ? "968" + raw : raw;
  const phoneId = digits(route?.meta_phone_number_id);
  if (!to || !phoneId) return { conversation_id: convId, error: "route_missing" };
  const tokens = await routeTokens(conv.company_id, ALERT_ROUTE);

  const cl = conv.client_id ? await db.from("clients").select("name,phone,phone_normalized").eq("id", conv.client_id).maybeSingle() : { data: null };
  const phone = digits((cl.data as any)?.phone_normalized || (cl.data as any)?.phone || conv.customer_phone || conv.customer_wa_id);
  const name = (cl.data as any)?.name || conv.customer_name || "مالك";
  const branch = conv.route_key === "barka" ? "بركاء" : "مسقط";
  const tag = total > 1 ? `${n} من ${total}` : `${n}`;
  let lq = db.from("owner_leads").select("kind,area,wilayat,price,land_size,built_size,plot_no,notes,created_at").eq("company_id", conv.company_id).order("created_at", { ascending: false }).limit(1);
  lq = conv.client_id ? lq.or(`conversation_id.eq.${conv.id},client_id.eq.${conv.client_id}`) : lq.eq("conversation_id", conv.id);
  const lead: any = (await lq.maybeSingle()).data;
  const msgs = await db.from("whatsapp_messages").select("id,message_type,body,transcript,media_id,raw_payload,message_timestamp").eq("conversation_id", conv.id).eq("direction", "inbound")
    .gte("message_timestamp", new Date(Date.now() - 45 * 86400000).toISOString()).order("message_timestamp", { ascending: true }).limit(300);
  const all = msgs.data || [];
  const words = all.map((m: any) => m.message_type === "audio" ? (m.transcript ? `🎤 ${m.transcript}` : "") : m.message_type === "text" ? String(m.body || "") : "")
    .map((s: string) => s.trim()).filter(Boolean);
  let said = ""; for (const w of words.slice(-25)) { const line = `- ${short(w, 300)}\n`; if ((said + line).length > 1600) break; said += line; }
  const media = all.filter((m: any) => ["image", "document", "video"].includes(m.message_type) && m.media_id).slice(-15);
  const leadLine = lead ? [OWNER_KINDS[lead.kind] || lead.kind || "", [lead.area, lead.wilayat].filter(Boolean).join(" ، "),
    lead.price ? `السعر اللي في باله ${Number(lead.price).toLocaleString("en-US")}` : "بدون سعر", lead.land_size ? `أرض ${lead.land_size} م²` : "",
    lead.built_size ? `بناء ${lead.built_size} م²` : "", lead.plot_no ? `قطعة ${lead.plot_no}` : ""].filter(Boolean).join(" · ") : "";
  const head = [
    "━━━━━━━━━━━━━━━━━━",
    `📋 دراسة سعر ${tag} · ${branch}`,
    "━━━━━━━━━━━━━━━━━━",
    `الاسم: ${name}`,
    `الرقم: ${phone}`,
    `المحادثة: https://wa.me/${phone}`,
    `المطلوب: ${short(String(conv.handoff_reason || "").replace(/^\s*دراسة\s*سعر\s*:?\s*/, ""), 500)}`,
    leadLine ? `العقار: ${leadLine}` : "",
    lead?.notes ? `ملاحظات العرض: ${short(lead.notes, 400)}` : "",
    conv.ai_summary ? `ملخص المحادثة: ${short(conv.ai_summary, 600)}` : "",
    said ? `كلام المالك:\n${said.trim()}` : "",
    media.length ? `المستندات والصور: ${media.length} (تحت)` : "المستندات والصور: ما أرسل شي",
  ].filter(Boolean).join("\n");
  const results: any[] = [];
  // Ahmed 11 Nov: the parts of one client arrived mixed with the next one. WhatsApp does not keep the order of messages
  // sent back to back, so every part waits for the one before it (a pause after each, longer after a video or document).
  const laptop = `\n${LAPTOP_LINE}`;
  const first = await metaText(tokens, phoneId, to, short(head, 3900 - laptop.length) + laptop);
  results.push({ part: "details", ok: !!first.id, error: first.error });
  if (first.id) {
    await pause(3000);
    let k = 0;
    for (const m of media) {
      k++;
      const cap = short(`${tag} · ${name} · ${k}/${media.length}${m.body ? ` · ${m.body}` : ""}`, 900);
      const r = await forwardMedia(tokens, phoneId, to, m, cap);
      results.push({ part: m.message_type, ok: !!r.id, error: r.error });
      if (r.id) await pause(m.message_type === "image" ? 2500 : 6000);
    }
    await pause(3000);
    const end = await metaText(tokens, phoneId, to, `✅ نهاية دراسة السعر ${tag} (${name})\n━━━━━━━━━━━━━━━━━━`);
    results.push({ part: "end", ok: !!end.id, error: end.error });
  }
  const okAll = results.every((r) => r.ok);
  const ev = {
    company_id: conv.company_id, conversation_id: conv.id, client_id: conv.client_id, action_type: "owner_price_study",
    status: first.id ? "applied" : "failed", applied_at: first.id ? new Date().toISOString() : null,
    reason: first.error ? short(first.error, 400) : (okAll ? "sent" : "sent_with_missing_media"),
    payload: { handoff_at: at, route_key: conv.route_key, to_owner: true, parts: results.length, media: media.length, failed: results.filter((r) => !r.ok), n, total },
  };
  if (queuedId) await db.from("whatsapp_automation_events").update(ev).eq("id", queuedId);
  else await db.from("whatsapp_automation_events").insert(ev);
  return { conversation_id: convId, name, sent: !!first.id, media: media.length, failed: results.filter((r) => !r.ok) };
}

// Ahmed 11 Nov: price study reports go one client at a time, in order, with at least 2 minutes between two clients, so
// each client's details and documents arrive complete before the next starts. Every report (live handoff or a resend of
// all of them) is queued as an «owner_price_study» event (status detected, reason queued → sending → applied); the tick (cron every minute, and right
// after a report is queued) sends the oldest one only when nothing is being sent and the last one finished 2+ minutes ago.
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const GAP_MS = 2 * 60 * 1000;
// R57 (Ahmed 14 Nov 2026: «لا تخليه يرسل لي دراسة سعر بهذه الطريقة، يرسل لي من بعد ما يخلص الدراسة»): the report of a NEW
// study is no longer sent to his WhatsApp. Pricing is automatic now, so the one message he gets is «📊 دراسة سعر جاهزة
// لموافقتك» (price-study, when the study is handed in). Nothing new is queued here, by the trigger or by a batch; the code
// of the report stays for the day he wants it back (set this to true). The two-hour «العقار لسه ما تسعّر» alert is separate.
const PRICE_STUDY_REPORT = false;
async function enqueuePriceStudy(convId: string, n: number, total: number, force: boolean, seq: number) {
  if (!PRICE_STUDY_REPORT) return { conversation_id: convId, skipped: "report_off" };
  const c = await db.from("whatsapp_conversations").select("id,company_id,client_id,route_key,handoff_reason,handoff_updated_at").eq("id", convId).maybeSingle();
  const conv: any = c.data;
  if (!conv) return { conversation_id: convId, error: "conversation_not_found" };
  if (!/^\s*دراسة\s*سعر/.test(String(conv.handoff_reason || ""))) return { conversation_id: convId, skipped: "not_price_study" };
  const at = String(conv.handoff_updated_at || "");
  const open = await db.from("whatsapp_automation_events").select("id,status").eq("conversation_id", conv.id).eq("action_type", "owner_price_study")
    .in("status", force ? ["detected"] : ["detected", "applied"]).contains("payload", { handoff_at: at }).limit(1);
  if ((open.data || []).length) return { conversation_id: convId, skipped: "already_queued_or_sent" };
  const ins = await db.from("whatsapp_automation_events").insert({
    company_id: conv.company_id, conversation_id: conv.id, client_id: conv.client_id, action_type: "owner_price_study", status: "detected",
    reason: "queued", payload: { handoff_at: at, route_key: conv.route_key, to_owner: true, n, total, force, seq },
  }).select("id").single();
  return { conversation_id: convId, queued: !ins.error, error: ins.error?.message || null };
}
async function priceStudyTick() {
  const now = Date.now();
  const busy = await db.from("whatsapp_automation_events").select("id,created_at,payload").eq("action_type", "owner_price_study").eq("status", "detected").eq("reason", "sending").limit(5);
  for (const b of busy.data || []) {
    const since = Date.parse(String((b.payload as any)?.sending_at || b.created_at));
    if (now - since < 10 * 60 * 1000) return { waiting: "sending" };
    await db.from("whatsapp_automation_events").update({ status: "failed", reason: "stuck_sending" }).eq("id", b.id).eq("status", "detected").eq("reason", "sending");
  }
  const last = await db.from("whatsapp_automation_events").select("applied_at").eq("action_type", "owner_price_study").in("status", ["applied"])
    .not("applied_at", "is", null).order("applied_at", { ascending: false }).limit(1).maybeSingle();
  const lastAt = last.data?.applied_at ? Date.parse(last.data.applied_at) : 0;
  if (now - lastAt < GAP_MS) return { waiting: "gap", next_at: new Date(lastAt + GAP_MS).toISOString() };
  const q = await db.from("whatsapp_automation_events").select("id,conversation_id,payload,created_at").eq("action_type", "owner_price_study").eq("status", "detected").eq("reason", "queued")
    .order("created_at", { ascending: true }).limit(50);
  const rows = (q.data || []).sort((a: any, b: any) => (a.created_at === b.created_at ? Number(a.payload?.seq || 0) - Number(b.payload?.seq || 0) : 0));
  const next: any = rows[0];
  if (!next) return { idle: true };
  // SQL213: while Ahmed's window on the alert number is closed the report stays queued (it would be dropped by WhatsApp)
  const nc = await db.from("whatsapp_conversations").select("company_id").eq("id", next.conversation_id).maybeSingle();
  if (nc.data?.company_id && !(await ownerLine(String(nc.data.company_id))).open) return { waiting: "owner_window_closed" };
  const claim = await db.from("whatsapp_automation_events").update({ reason: "sending", payload: { ...next.payload, sending_at: new Date().toISOString() } })
    .eq("id", next.id).eq("status", "detected").eq("reason", "queued").select("id");
  if (!(claim.data || []).length) return { waiting: "claimed_elsewhere" };
  const p = next.payload || {};
  const r = await priceStudy(String(next.conversation_id), Math.max(1, Number(p.n) || 1), Math.max(1, Number(p.total) || 1), p.force === true, next.id);
  if ((r as any).skipped || (r as any).error && !(r as any).name) {
    await db.from("whatsapp_automation_events").update({ status: "skipped", reason: String((r as any).skipped || (r as any).error) }).eq("id", next.id);
  }
  return { sent: r, left: rows.length - 1 };
}

// Ahmed 8 Nov (R8): every day, an hour before the 24-hour window of each company number would close, that number writes
// «هلا» to Ahmed's private number, so he answers it (even a dot) and the window stays open for the hot buyer alerts.
// The hour is counted from Ahmed's last message to that number, so it moves with him day by day. Runs every 15 minutes.
// WhatsApp only renews the window when Ahmed's message reaches the number; the «هلا» is what reminds him in time.
async function keepAlive(force = false) {
  const out: any[] = [];
  const routes = await db.from("company_lead_routes").select("company_id,route_key,meta_phone_number_id").eq("route_key", ALERT_ROUTE);
  for (const rt of routes.data || []) {
    const prof = await db.from("profiles").select("phone").eq("company_id", rt.company_id).eq("role", "owner").eq("is_active", true).limit(1).maybeSingle();
    const raw = digits(prof.data?.phone), to = raw.length === 8 ? "968" + raw : raw;
    if (!to) { out.push({ route: rt.route_key, skipped: "no_owner_phone" }); continue; }
    const convs = await db.from("whatsapp_conversations").select("id").eq("company_id", rt.company_id).eq("route_key", rt.route_key).like("customer_wa_id", `%${to.slice(-8)}`);
    const ids = (convs.data || []).map((c: any) => c.id);
    const lastIn = ids.length ? await db.from("whatsapp_messages").select("message_timestamp").in("conversation_id", ids).eq("direction", "inbound").order("message_timestamp", { ascending: false }).limit(1).maybeSingle() : { data: null };
    const last = lastIn.data?.message_timestamp ? new Date(lastIn.data.message_timestamp).getTime() : 0;
    const now = Date.now(), closes = last + 24 * 3600 * 1000;
    if (!last) { out.push({ route: rt.route_key, skipped: "ahmed_never_wrote" }); continue; }
    const sent = await db.from("whatsapp_automation_events").select("id,status").eq("company_id", rt.company_id).eq("action_type", "owner_keepalive").contains("payload", { route_key: rt.route_key, window_from: new Date(last).toISOString() }).limit(5);
    const already = (sent.data || []).some((e: any) => e.status === "applied");
    if (!force && (already || now < closes - 3600 * 1000)) { out.push({ route: rt.route_key, waiting: true, closes_at: new Date(closes).toISOString(), already }); continue; }
    if (!force && now >= closes) {
      if (!(sent.data || []).length) await db.from("whatsapp_automation_events").insert({ company_id: rt.company_id, action_type: "owner_keepalive", status: "failed", reason: "window_closed: Ahmed did not answer the last «هلا»", payload: { route_key: rt.route_key, window_from: new Date(last).toISOString() } });
      out.push({ route: rt.route_key, closed: true });
      continue;
    }
    const r = await metaText(await routeTokens(rt.company_id, rt.route_key), digits(rt.meta_phone_number_id), to, "هلا");
    await db.from("whatsapp_automation_events").insert({ company_id: rt.company_id, action_type: "owner_keepalive", status: r.id ? "applied" : "failed", applied_at: r.id ? new Date().toISOString() : null, reason: r.error ? short(r.error, 400) : "هلا", payload: { route_key: rt.route_key, window_from: new Date(last).toISOString(), closes_at: new Date(closes).toISOString(), meta_message_id: r.id, forced: force } });
    out.push({ route: rt.route_key, sent: !!r.id, error: r.error });
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false }, 405);
  const secret = req.headers.get("x-crm-agent") || "";
  const ok = secret ? await db.rpc("crm_reply_agent_secret_ok", { p_secret: secret }) : null;
  if (!ok || ok.error || ok.data !== true) return json({ ok: false, error: "not_authorized" }, 403);
  const body = await req.json().catch(() => ({}));
  if (body?.action === "keepalive") return json({ ok: true, routes: await keepAlive(body?.force === true) });
  if (body?.action === "flush_owner_queue") {
    const companyId = String(body?.company_id || "");
    if (!companyId) return json({ ok: false, error: "company_required" }, 400);
    const f = await flushOwnerQueue(companyId);
    return json({ ok: true, ...f, price_study: await priceStudyTick() });
  }
  // price study report: one chat (trigger) or every open «دراسة سعر» chat now (batch, numbered «n من N»)
  // both only queue the reports; the tick sends them one client at a time with 2+ minutes between clients
  if (body?.action === "price_study") {
    const q1 = await enqueuePriceStudy(String(body?.conversation_id || ""), Math.max(1, Number(body?.n) || 1), Math.max(1, Number(body?.total) || 1), body?.force === true, 1);
    return json({ ok: true, queued: q1, tick: await priceStudyTick() });
  }
  if (body?.action === "price_study_batch") {
    const q = await db.from("whatsapp_conversations").select("id,route_key,handoff_updated_at").eq("human_handoff_required", true).in("route_key", ["barka", "muscat"])
      .ilike("handoff_reason", "دراسة%سعر%").order("handoff_updated_at", { ascending: true }).limit(40);
    // Ahmed 11 Nov: numbered per branch («1 من 6» Barka, «1 من 3» Muscat), Barka first then Muscat, each oldest first
    const all = q.data || [], out: any[] = [];
    const rows = ["barka", "muscat"].flatMap((rk) => all.filter((r: any) => r.route_key === rk));
    const totals: Record<string, number> = {}, counts: Record<string, number> = {};
    for (const r of rows) totals[r.route_key] = (totals[r.route_key] || 0) + 1;
    for (let i = 0; i < rows.length; i++) {
      const rk = rows[i].route_key; counts[rk] = (counts[rk] || 0) + 1;
      out.push(await enqueuePriceStudy(rows[i].id, counts[rk], totals[rk], body?.force === true, i + 1));
    }
    return json({ ok: true, total: rows.length, queued: out, tick: await priceStudyTick() });
  }
  if (body?.action === "price_study_tick") return json({ ok: true, tick: await priceStudyTick() });
  if (body?.action === "notify_owner") {
    // Ahmed 8 Nov: plain alert text to his private number (since SQL213 from the alert line). SQL215: an alert about one chat
    // carries conversation_id (and property_id), gets the client's story, and is logged with them so his Reply finds the client.
    const companyId = String(body?.company_id || "");
    const extra: Record<string, unknown> = { ...linkCols(body || {}), ...(body?.essential === true ? { essential: true } : {}) };
    let text = shapeOwnerText(short(body?.text, 3800), String(body?.event_key || ""));
    if (!companyId || !text) return json({ ok: false, error: "company_and_text_required" }, 400);
    if (extra.conversation_id && body?.story !== false) text = await withStory(companyId, extra.conversation_id, text);
    // fallback if the SQL213 trigger missed Ahmed's message: anything still waiting goes out before the new alert
    if ((await ownerLine(companyId)).open) await flushOwnerQueue(companyId).catch(() => null);
    const r = await sendOwnerAlert(companyId, text, String(body?.event_key || ""), extra);
    return json({ ok: r.sent || (r as any).queued === true, ...r });
  }
  if (body?.action === "notify_owner_batch") {
    // SQL215: several alerts (the SQL208 digest, a backlog list): a short header, then every client in his own message, in order
    const companyId = String(body?.company_id || "");
    const items: any[] = Array.isArray(body?.items) ? body.items.slice(0, 20) : [];
    if (!companyId || !items.length) return json({ ok: false, error: "company_and_items_required" }, 400);
    if ((await ownerLine(companyId)).open) await flushOwnerQueue(companyId).catch(() => null);
    const out: any[] = [];
    if (body?.header && items.length > 1) out.push(await sendOwnerAlert(companyId, String(body.header).slice(0, 600), String(body?.event_key || "") ? `${body.event_key}:header` : ""));
    // the stories are read in parallel first (one model call per client), then the messages go out one by one in order
    const texts = await Promise.all(items.map(async (it: any) => {
      const extra = linkCols(it || {}); const t = shapeOwnerText(short(it?.text, 3800), String(it?.event_key || ""));
      return t && extra.conversation_id && body?.story !== false ? await withStory(companyId, extra.conversation_id, t) : t;
    }));
    for (let i = 0; i < items.length; i++) {
      const it = items[i]; const extra = linkCols(it || {});
      let text = texts[i];
      if (!text) continue;
      if (items.length > 1) text = `${i + 1} من ${items.length}\n${text}`;
      out.push(await sendOwnerAlert(companyId, text, String(it?.event_key || ""), extra));
      await new Promise((res) => setTimeout(res, 1200));
    }
    return json({ ok: true, sent: out.filter((x) => x.sent).length, queued: out.filter((x) => x.queued).length, total: out.length });
  }
  if (body?.action === "owner_reply") return json(await ownerReply(String(body?.reply_id || "")));
  const convId = String(body?.conversation_id || "");
  const test = body?.test === true;
  if (!convId) return json({ ok: false, error: "conversation_id_required" }, 400);

  const c = await db.from("whatsapp_conversations").select("id,company_id,client_id,route_key,customer_name,customer_phone,customer_wa_id,human_handoff_required,handoff_reason,handoff_updated_at,meta_phone_number_id").eq("id", convId).single();
  const conv = c.data;
  if (!conv) return json({ ok: false, error: "conversation_not_found" }, 404);
  if (!["barka", "muscat"].includes(conv.route_key)) return json({ ok: true, skipped: "route" });
  if (!test && !(conv.human_handoff_required && HOT.test(String(conv.handoff_reason || "")))) return json({ ok: true, skipped: "not_hot" });

  // one alert per handoff
  const at = String(conv.handoff_updated_at || "");
  if (!test) {
    const seen = await db.from("whatsapp_automation_events").select("id").eq("conversation_id", conv.id).eq("action_type", "owner_hot_alert").eq("status", "applied").contains("payload", { handoff_at: at }).limit(1);
    if ((seen.data || []).length) return json({ ok: true, skipped: "already_sent" });
  }

  const routes = await db.from("company_lead_routes").select("route_key,whatsapp_number,meta_phone_number_id").eq("company_id", conv.company_id);
  const route = (routes.data || []).find((r: any) => r.route_key === ALERT_ROUTE);
  // Ahmed's private number: the owner's profile phone (8 digits get the Oman code)
  const prof = await db.from("profiles").select("phone").eq("company_id", conv.company_id).eq("role", "owner").eq("is_active", true).limit(1).maybeSingle();
  const raw = digits(prof.data?.phone);
  const to = raw.length === 8 ? "968" + raw : raw;
  const phoneId = digits(route?.meta_phone_number_id);
  if (!to || !phoneId) return json({ ok: false, error: "route_missing" }, 500);

  const cl = conv.client_id ? await db.from("clients").select("name,phone,phone_normalized").eq("id", conv.client_id).maybeSingle() : { data: null };
  const phone = digits(cl.data?.phone_normalized || cl.data?.phone || conv.customer_phone || conv.customer_wa_id);
  const name = cl.data?.name || conv.customer_name || "عميل";
  const branch = conv.route_key === "barka" ? "بركاء" : "مسقط";
  const reason = String(conv.handoff_reason || "").replace(/^\s*(مشتري جاد|تفاوض|اجتماع|طلب اتصال)\s*:\s*/, "");
  const meeting = /^\s*اجتماع/.test(String(conv.handoff_reason || ""));
  const callAsk = /^\s*طلب اتصال/.test(String(conv.handoff_reason || ""));
  const kind = meeting ? "اجتماع" : callAsk ? "طلب اتصال" : /^\s*تفاوض/.test(String(conv.handoff_reason || "")) ? "يبي يتفاوض" : "مشتري جاد";
  const legacy = [
    `${test ? "🧪 تجربة تنبيه\n" : ""}${meeting ? "📅 طلب اجتماع ينتظر تأكيدك" : callAsk ? "📞 طلب اتصال" : `🔥 عميل ساخن (${kind})`} · ${branch}`,
    `الاسم: ${name}`,
    `الرقم: ${phone}`,
    reason ? `${meeting ? "الموعد اللي طلبه" : "الموضوع"}: ${short(reason, 300)}` : "",
    `افتح المحادثة: https://wa.me/${phone}`,
    // R45 (Ahmed 14 Nov): the agent said nothing and stays out of the chat; Ahmed answers and confirms with «أكّد الموعد»
    meeting ? "العقل ما رد عليه وواقف في المحادثة. رد عليه انت، والتأكيد من زر «أكّد الموعد» في مهمة الاجتماع" : "العقل ساكن في محادثته لين ترد عليه",
  ].filter(Boolean).join("\n");
  // SQL214: the same card as every other chat alert (headline, topic, property, last words, how long, what to do, link)
  const card = await db.rpc("owner_alert_card_service", { p_conv: conv.id, p_kind: "hot", p_mins: null, p_note: conv.handoff_reason || null });
  const text = (test ? "🧪 تجربة تنبيه\n" : "") + await withStory(conv.company_id, conv.id, card.error || !card.data ? legacy.replace(/^🧪 تجربة تنبيه\n/, "") : String(card.data));

  if (!test && !(await ownerLine(conv.company_id)).open) {
    // queued: the «seen» check above counts applied rows only, so the handoff's own event key stops a second copy
    return json({ ok: true, sent: false, ...(await queueOwnerAlert(conv.company_id, "owner_hot_alert", text, `hot:${conv.id}:${at}`, { handoff_at: at, conversation_id: conv.id, client_id: conv.client_id })) });
  }
  const r = await metaText(await routeTokens(conv.company_id, ALERT_ROUTE), phoneId, to, text);
  await db.from("whatsapp_automation_events").insert({
    company_id: conv.company_id, conversation_id: conv.id, client_id: conv.client_id, action_type: "owner_hot_alert",
    status: r.id ? "applied" : "failed", applied_at: r.id ? new Date().toISOString() : null, reason: r.error ? short(r.error, 400) : (test ? "test" : kind),
    payload: { handoff_at: at, route_key: conv.route_key, to_owner: true, meta_message_id: r.id, test, text: short(text, 3800) },
  });
  return json({ ok: !!r.id, sent: !!r.id, error: r.error });
});
