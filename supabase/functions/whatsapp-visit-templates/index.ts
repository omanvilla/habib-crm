// Submits the four visit follow-up templates (SQL54) to Meta for the Barka and Muscat numbers,
// or refreshes their approval status, and keeps whatsapp_template_registry in step.
// Only these fixed texts can be created here (approved by the owner on 2 Nov and 5 Nov 2026), plus the follow-up
// wordings he approved for a test on the screen (R36, SQL93); nothing is sent to customers. Called with the reply-agent secret (x-crm-agent), e.g. from SQL net.http_post.
import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const CID = Deno.env.get("CRM_COMPANY_ID") ?? "";
const META_APP_SECRET = Deno.env.get("META_APP_SECRET") ?? "";
const GRAPH = Deno.env.get("META_GRAPH_VERSION") || "v25.0";

const TEMPLATES: Record<string, string> = {
  visit_followup_1_ar_v1: "بخصوص الزيارة قدرت تشوف العقار ؟ كيف لقيته ؟",
  visit_followup_2_ar_v1: "اذا العقار ما ناسبك خبرني ايش اللي تدور عليه بالضبط عشان اشوف لك شي يناسبك",
  visit_followup_3_ar_v1: "لين الحين تدور على عقار ؟ اذا تحب برسلك المتوفر عندنا الحين",
  visit_followup_4_ar_v1: "اذا لين الحين ما حصلت اللي يناسبك خبرني وبشوف لك الجديد اول ما يتوفر",
  // Meta rated versions 1 of steps 2 to 4 as MARKETING. These ask about the visit or request only (SQL60).
  visit_followup_2_ar_v2: "بخصوص زيارتك الاخيرة للعقار هل عندك ملاحظة عليه ؟",
  visit_followup_3_ar_v2: "بخصوص زيارتك الاخيرة للعقار هل وصلت لقرار ؟",
  visit_followup_4_ar_v2: "نراجع طلبك المسجل عندنا هل طلبك لين الحين قائم ؟",
  // 12 Nov (Ahmed, R29): «كيف لقيته» was read as «did you find the place»; step 1 asks the opinion in plain words (SQL90)
  visit_followup_1_ar_v2: "السلام عليكم كيف شفت العقار وايش انطباعك عنه ؟",
  // 18 Nov (Ahmed, decision 74): v2 of step 3 was rated MARKETING on Muscat; v3 names the visit day ({{1}} = «15 أكتوبر»), SQL140
  visit_followup_3_ar_v3: "السلام عليكم بخصوص زيارتك للعقار يوم {{1}} لين الحين تدور على عقار ؟",
  // 18 Nov (Ahmed, decision 77, step F): sent from the right branch number to a client who wrote to the other one about its
  // area ({{1}} = the area, {{2}} = the branch); whatsapp-outreach kind branch_transfer sends it (SQL140)
  branch_transfer_ar_v1: "السلام عليكم بخصوص استفسارك عن عقار في {{1}} هذا رقم فرع {{2}} المسؤول عن المنطقة تقدر تكمل معنا هنا",
  // 23 Nov (Ahmed's note on سالم الطوقي, «سوي كل اللي قلت عليه»): an owner who did not send the kroki and documents after we
  // asked; whatsapp-outreach kind owner_docs sends it outside the 24 hours (SQL155)
  owner_docs_reminder_ar_v1: "السلام عليكم بخصوص عرض عقارك عندنا ننتظر منك الكروكي والملكية عشان نبدأ دراسة السعر",
  // 29 Nov (Ahmed, SQL178): a visitor found the property locked and we do not know where the key is; whatsapp-outreach kind
  // owner_key sends it outside the 24 hours ({{1}} = the area)
  owner_key_ask_ar_v1: "السلام عليكم بخصوص عقارك في {{1}} زبون راح يشوفه ولقاه مقفول وين يخلون العمال المفتاح لما يطلعون ؟ لأن زياراتنا ما تتوقف",
  // 30 Nov (Ahmed, SQL180: «قولوا له في زبون يسأل … فهو يتشجع»): the buyers' questions about a property, asked to its owner in
  // one message; whatsapp-outreach kind owner_question sends it outside the 24 hours ({{1}} = the area, {{2}} = the questions)
  // 30 Nov (Ahmed, SQL181 step B: «إذا المتابعة الأولى ما نفعت لازم طريقة ثانية»): a buyer who said he would come back
  // («بتواصل معك لما …»), 3 to 5 days later ({{1}} = «الفيلا في الرميس بـ 64 الف»)
  lead_visit_week_ar_v1: "السلام عليكم بخصوص سؤالك عن {{1}} يناسبك هالأسبوع نرتب لك زيارة ؟",
  owner_buyer_question_ar_v1: "السلام عليكم بخصوص عقارك في {{1}} في زبون يسأل عن {{2}} لو تجاوبنا كتابة او فويس عشان نرد عليه",
  // 5 Dec (Ahmed, SQL224): no «كتابة او فويس»; the question is about this owner's own property only
  owner_buyer_question_ar_v2: "السلام عليكم بخصوص عقارك في {{1}} في زبون يسأل عن {{2}} لو تجاوبنا عشان نرد عليه",
};
// the example Meta asks for with each variable, and the quick-reply buttons Ahmed approved with the two texts (18 Nov)
const EXAMPLES: Record<string, string[]> = { visit_followup_3_ar_v3: ["15 أكتوبر"], branch_transfer_ar_v1: ["الرميس", "بركاء"], owner_key_ask_ar_v1: ["الرميس"], owner_buyer_question_ar_v1: ["الرميس", "توصيل الماي"], owner_buyer_question_ar_v2: ["الرميس", "توصيل الماي"], lead_visit_week_ar_v1: ["الفيلا في الرميس بـ 64 الف"] };
const BUTTONS: Record<string, string[]> = { visit_followup_3_ar_v3: ["نعم", "لا"], branch_transfer_ar_v1: ["تمام"] };
function templateComponents(name: string, text: string, example: string[] | null) {
  const ex = example || EXAMPLES[name] || null;
  const c: any[] = [{ type: "BODY", text, ...(ex ? { example: { body_text: [ex] } } : {}) }];
  if (BUTTONS[name]) c.push({ type: "BUTTONS", buttons: BUTTONS[name].map((t) => ({ type: "QUICK_REPLY", text: t })) });
  return c;
}

const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const enc = new TextEncoder();
const json = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8" } });
const short = (v: unknown, n = 300) => { const s = String(v ?? "").trim(); return s.length > n ? s.slice(0, n) + "…" : s; };
function b64(s: string) { const b = atob(s); const o = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o; }

async function route(rk: string) {
  const a = await db.from("company_lead_routes").select("route_key,meta_waba_id").eq("company_id", CID).eq("route_key", rk).eq("is_active", true).maybeSingle();
  if (a.error || !a.data?.meta_waba_id) return null;
  const c = await db.from("whatsapp_route_credentials").select("token_ciphertext,token_iv,expires_at").eq("company_id", CID).eq("route_key", rk).maybeSingle();
  if (c.error || !c.data || (c.data.expires_at && new Date(c.data.expires_at).getTime() <= Date.now() + 60000)) return null;
  const key = await crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", enc.encode(`${META_APP_SECRET}|${CID}|${rk}|habib-crm-whatsapp-v1`)), { name: "AES-GCM" }, false, ["decrypt"]);
  const token = new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(c.data.token_iv) }, key, b64(c.data.token_ciphertext)));
  return { waba: String(a.data.meta_waba_id), token };
}

// R36 (Ahmed 11 Nov 2026, SQL93): a follow-up wording Ahmed wrote and approved on the screen («جرّبها») gets its own template
// here, on both numbers, and its Meta status is tracked like the fixed ones. Only wordings in status testing / winner; the
// name was fixed when he approved. {العقار} goes as the word itself (the template has no variable), {الموضوع} is variable 1.
async function variantTemplates() {
  const r = await db.from("whatsapp_followup_variants").select("kind,text,template_name").eq("company_id", CID).in("status", ["testing", "winner"]).neq("label", "A").not("template_name", "is", null);
  return (r.data || []).map((v: any) => v.kind === "request_followup"
    ? { name: String(v.template_name), text: String(v.text).replace("{الموضوع}", "{{1}}"), example: String(v.text).includes("{الموضوع}") ? ["فيلا في العامرات بحدود 66 الف"] : null }
    : { name: String(v.template_name), text: String(v.text).replace("{العقار}", "العقار").replace(/\s+/g, " ").trim(), example: null });
}

async function find(r: any, name: string) {
  const q = await fetch(`https://graph.facebook.com/${GRAPH}/${r.waba}/message_templates?name=${encodeURIComponent(name)}&fields=name,status,category,language,id`, { headers: { Authorization: `Bearer ${r.token}` } });
  const p = await q.json().catch(() => ({}));
  if (!q.ok) throw new Error(short(p?.error?.message || `HTTP ${q.status}`));
  return (p.data || []).find((t: any) => t.name === name && String(t.language).toLowerCase().startsWith("ar")) || null;
}

async function record(rk: string, waba: string, name: string, t: any, error: string | null) {
  const row = { company_id: CID, route_key: rk, waba_id: waba, template_name: name, language: "ar", template_id: t?.id || null,
    status: t ? String(t.status || "PENDING").toUpperCase() : "ERROR", category: t?.category || "UTILITY", last_error: error,
    last_checked_at: new Date().toISOString(), updated_at: new Date().toISOString() };
  const r = await db.from("whatsapp_template_registry").upsert(row, { onConflict: "company_id,route_key,template_name,language" });
  if (r.error) throw new Error(r.error.message);
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false }, 405);
  const ok = await db.rpc("crm_reply_agent_secret_ok", { p_secret: req.headers.get("x-crm-agent") || "" });
  if (ok.error || ok.data !== true) return json({ ok: false, error: "forbidden" }, 403);
  const { action, names } = await req.json().catch(() => ({}));
  if (!["create", "status"].includes(action)) return json({ ok: false, error: "action_must_be_create_or_status" }, 400);
  const out: any[] = [];
  const wanted: { name: string; text: string; example: string[] | null }[] = [...Object.entries(TEMPLATES).map(([name, text]) => ({ name, text, example: null })), ...(await variantTemplates())]
    // optional {names: [...]}: only these (18 Nov: the two new templates are submitted without touching the others)
    .filter((t) => !Array.isArray(names) || !names.length || names.includes(t.name));
  for (const rk of ["barka", "muscat"]) {
    let r: any = null;
    try { r = await route(rk); } catch (e) { out.push({ route: rk, error: short((e as any)?.message || e) }); continue; }
    if (!r) { out.push({ route: rk, error: "route_not_ready" }); continue; }
    for (const { name, text, example } of wanted) {
      try {
        let t = await find(r, name);
        let err: string | null = null;
        if (!t && action === "create") {
          const q = await fetch(`https://graph.facebook.com/${GRAPH}/${r.waba}/message_templates`, {
            method: "POST", headers: { Authorization: `Bearer ${r.token}`, "Content-Type": "application/json" },
            body: JSON.stringify({ name, language: "ar", category: "UTILITY", components: templateComponents(name, text, example) }),
          });
          const p = await q.json().catch(() => ({}));
          if (q.ok) t = { id: p.id, status: p.status || "PENDING", category: p.category || "UTILITY" };
          else err = short(p?.error?.error_user_msg || p?.error?.message || `HTTP ${q.status}`);
        }
        await record(rk, r.waba, name, t, err);
        out.push({ route: rk, name, status: t ? String(t.status).toUpperCase() : (err ? "ERROR" : "MISSING"), category: t?.category || null, error: err });
      } catch (e) { out.push({ route: rk, name, error: short((e as any)?.message || e) }); }
    }
  }
  return json({ ok: true, action, results: out });
});
