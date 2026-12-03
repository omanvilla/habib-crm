// Daily follow-ups (owner's decisions, 5 Nov 2026). Called by cron with the reply-agent secret.
// 1. Reads each waiting follow-up's whole chat, voice notes included. It either writes a text for this client to send
//    from the branch phone, removes it (owner offering, moved to the other branch, topic closed), or saves what the client wants.
// 2. Owner's decision: everything reaches his list first and he sends it from the branch phone. What he has not sent by
//    10am the day after it reached the list goes out by itself, 20 a day at most, if the review says the fixed text fits:
//    a UTILITY template, or free text inside the 24 hour window. MARKETING cost keeps waiting for him.
// 3. 90 minutes after a visit it asks the client's opinion as free text inside the 24 hour window, never a template (SQL68).
// 4. If the window would close before that moment, it asks the client to confirm the visit while the window is still open,
//    so a reply keeps the after-visit follow-up free (SQL70).
// 5. «أمر للذكاء الاصطناعي» on the list (owner only, SQL72): the owner's instruction rewrites one follow-up from the whole chat,
//    or removes it with the reason kept. The instruction is saved in crm_owner_notes as a lesson that every later review reads.
//    It also covers voice notes nobody can read: he writes what was said and the text follows his words.
// 6. Owner's decision 6 Nov: a reviewed follow-up whose 24 hour window is still open goes out from the AI at once as free text
//    (the review's own text for this client). He does not have to send it. Outside the window nothing changes.
// 7. Owner's decision 6 Nov (SQL73): visit results are the AI's job. A past visit with no result (last 30 days) whose client
//    has written since the last check is read from the chat; done / no_show / postponed / cancelled and the client's opinion
//    are saved on the visit (sync_viewing_to_crm moves the deal). A serious buyer raises «🔥 مشتري جاد» for the owner.
// 8. Ahmed 10 Nov (point 1): a visit already recorded done with no opinion (last 30 days) gets the client's opinion from the
//    chat the same way (liked / hesitant / wants to negotiate / disliked and why). Only the opinion is written, never the status.
//    AGENTS.md deals rule: an opinion is written only while the client's card is still at the visit and the property is
//    available (opinionBlocked); a card at negotiation, a booking or later, or lost is Ahmed's. This pass starts only after
//    SQL77 and its 77b cleanup (a merged card exists). Deploy: apply every 10 Nov SQL file first (76 -> 77 -> 77b -> 76b ->
//    77c -> 78), and only then re-pin this function: an opinion or an R21 row written while 77b runs stops 77b.
// 9. R21 (Ahmed 10 Nov): a client who said «بشوف وبرد عليك» / «بشوف الأهل وأرجع لك» and went quiet gets ONE light question
//    before his 24 hour window closes, then space (once per chat in 14 days). Free text only. It starts with «السلام عليكم»
//    like every follow-up, never «هلا».
// Stops when whatsapp_automation_runtime.visit_followups_auto is false. A failed send stays on the list. Every feature keeps its
// own switch (R39, Ahmed 18 Nov «كل شي بمفتاحه»): this flag does not stop the sold notice (cron outreach_auto_sold_notice) nor
// the review and visit results.
// 18 Nov review (SQL136): R37 an open handoff holds every follow-up (the opinion question too); a chat a person typed in gets
// the opinion question only. R38 inside the window auto_ok is still not asked. R40 nothing about a property that is gone.
// R43 two unanswered stop (SQL136). R46 no investor follow-up until 12 Feb 2027. R49 the chat is read before a visit
// confirmation. R50 an unanswered confirmation gets «تحب نحدد لك موعد ثاني ؟» once. R72 one a week after the first week (SQL136).
import { createClient } from "npm:@supabase/supabase-js@2";

const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const META_APP_SECRET = Deno.env.get("META_APP_SECRET") ?? "";
const WHATSAPP_ACCESS_TOKEN = Deno.env.get("WHATSAPP_ACCESS_TOKEN") ?? "";
const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY") ?? "";
const OPENAI_MODEL = Deno.env.get("REPLY_AGENT_MODEL") || Deno.env.get("OPENAI_MODEL") || "gpt-5.6-luna";
const GRAPH = Deno.env.get("META_GRAPH_VERSION") || "v25.0";
const WINDOW_MS = 24 * 3600 * 1000;
const ALLOWED_ORIGINS = ["https://omanvilla.github.io"]; // «متابعات اليوم» sends the owner's instruction from here
const DAILY_LIMIT = 20, REVIEWS_PER_RUN = 24, REVIEWS_AT_ONCE = 6, AFTER_VISIT_PER_RUN = 10;

const db = createClient(Deno.env.get("SUPABASE_URL") ?? "", SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const enc = new TextEncoder();
const json = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8" } });
const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");
const short = (v: unknown, n = 500) => { const s = String(v ?? "").trim(); return s.length > n ? s.slice(0, n) + "…" : s; };
function cors(req: Request) {
  const origin = req.headers.get("origin") || "";
  return { "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0], "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
}
function b64(s: string) { const b = atob(s); const o = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o; }
// due at 10am Muscat on the day after it reached his list (the review puts it there)
function autoAfter(created: string) {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Muscat" }).format(new Date(created));
  return new Date(new Date(`${day}T10:00:00+04:00`).getTime() + 24 * 3600 * 1000).getTime();
}

async function routeTokens(companyId: string, routeKey: string) {
  const out: string[] = [];
  try {
    const c = await db.from("whatsapp_route_credentials").select("token_ciphertext,token_iv,expires_at").eq("company_id", companyId).eq("route_key", routeKey).maybeSingle();
    if (c.data && (!c.data.expires_at || new Date(c.data.expires_at).getTime() > Date.now() + 60000)) {
      const seed = enc.encode(`${META_APP_SECRET}|${companyId}|${routeKey}|habib-crm-whatsapp-v1`);
      const key = await crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", seed), { name: "AES-GCM" }, false, ["decrypt"]);
      out.push(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(c.data.token_iv) }, key, b64(c.data.token_ciphertext))));
    }
  } catch (e) { console.error("[followup-auto] credential", String((e as any)?.message || e)); }
  if (WHATSAPP_ACCESS_TOKEN && !out.includes(WHATSAPP_ACCESS_TOKEN)) out.push(WHATSAPP_ACCESS_TOKEN);
  return out;
}

async function metaSend(tokens: string[], phoneId: string, to: string, payload: any) {
  let last = "meta_send_failed";
  for (const t of tokens) {
    const r = await fetch(`https://graph.facebook.com/${GRAPH}/${phoneId}/messages`, {
      method: "POST", headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to, ...payload }),
    });
    const d = await r.json().catch(() => ({}));
    if (r.ok) return d?.messages?.[0]?.id || null;
    last = short(d?.error?.message || `HTTP ${r.status}`, 300);
    console.error("[followup-auto] meta", r.status, JSON.stringify(d).slice(0, 400));
  }
  throw new Error(last);
}

const REVIEW_RULES = `أنت تراجع متابعة عميل لمكتب عقاري في عمان قبل ما يرسلها صاحب المكتب. اقرأ المحادثة كاملة، ومحادثة الرقم الثاني إذا موجودة، وقرر واحد:
- skip: ما يحتاج متابعة. مثل: مالك أو وسيط يعرض عقار أو بناية، أو حولناه للرقم الثاني أو موضوعه ماشي هناك، أو موضوعه انتهى، أو اشترى أو حصل، أو قال ما يبغى، أو مو عميل يدور عقار (موظف، بنك، شركة، مقاول). وكذلك: سأل عن عقار واستلم التفاصيل أو الموقع وبعدها ما رد ولا طلب زيارة، سكوته جواب.
- wait_for_match: شاف أو سأل ووضح اللي يبغاه، وما عندنا الحين شي يناسبه. سؤال "لين الحين تبحث" ما له داعي. مثال: شاف فيلا وسأل عن السعر النهائي وقال ما يناسبه قيد الإنشاء ويدور جاهز. احفظ اللي يبغاه في request، ونرسله لما يتوفر.
- followup: في سبب حقيقي نتابعه، وهو واحد من هذي بس: طلب زيارة أو تحدد له موعد وما نعرف النتيجة، أو زار والكلام لسه مفتوح، أو سأل سؤال وما جاه رد، أو في القائمة عقار متاح يطابق اللي قال يبغاه. إذا في القائمة عقار متاح يطابق اللي يبغاه، اعرضه في text باختصار.

قواعد ثابتة من أحمد (6 و7 نوفمبر)، تنطبق دايماً:
- اقرأ المحادثة كاملة وافهم أي عقار يتكلمون عنه بالضبط (مثل الحيل الجنوبية مو الخوض السابعة) قبل ما تكتب. إذا مو واضح، skip مع reason يشرح، بدل ما تخمن. وافق قواعد الردود الآلية، وما تتعارض معها.
- ما تقول "عزيزتي" أبداً لأنثى، خاطبها بالمؤنث بدون "عزيزتي".
- متابعة بعد زيارة: سمّ العقار بالضبط واسأل هل شافه وهل ناسبه. لو الكلام عن عقار أرسلنا فيه رقم صاحب العقار للزيارة، اسأل هل شاف البيت وهل ناسبه.
- العميل اللي أرسلنا له التفاصيل بس وما سألناه متى يزور، أو ما أرسلنا له رقم صاحب العقار: لا تسأله "كيف لقيت"، اسأله "متى يناسبك تزور ؟".
- العقار اللي سأل عنه العميل وانباع أو انحجز: إذا مكتوب تحت في "وحدات انحجزت ولها وحدة متاحة من نفس المجموعة" (R38، أحمد 12 نوفمبر): لا تقول انباع وخلاص ولا تعرض بديل ثاني. المتابعة تقول السطر المكتوب له بالحرف (مثل "انحجزت وحدة منها والمتبقي الثانية والثالثة") وتسأله "تحب تشوفها ؟". إذا مو مكتوب هناك: المتابعة تقول إنه انباع (أو انحجز) وتعرض الخيارات المتاحة في نفس المنطقة، وإذا ما في خيارات skip.
- متابعة بعد زيارة لعقار مكتوب جنبه "(انباع)" أو "(انحجز)" أو "(ما عاد متوفر)" (R44، أحمد 12 نوفمبر: أمير الرحبي وعبدالله الحارثي): skip. لا تسأله "كيف شفت" عن عقار انباع، رسالة «انحجز/انباع» الجماعية هي اللي توصله. وكذلك أي عميل موضوعه مع أحمد خلص (زار وسأل السعر النهائي ورد عليه أحمد، أو مشتري جاد) وانباع العقار: skip.
- "مشيت شفته" أو "رحت شفته" أو "مريت عليه" أو "شفته" = زار وشاف العقار (R44، مازن). إذا بعدها سأل "في عندك بيوت ثانية ؟" أو "غيره ؟" فهو visited_no_fit: لا تسأله عن انطباعه، اعرض الأقرب من القائمة غير اللي شافه (offer_no)، وإذا ما عرفنا وش يبي subject = "بيت ثاني في [المنطقة]".
- إذا تواصلنا معه مرتين في نفس الموضوع وما رد (حتى لو من أشهر): skip، ولا تكتب له مرة ثالثة (R43، أحمد 18 نوفمبر: «2 للكل»). نفس الحال في أي متابعة ثانية بنفس الوضع، بدون ما ينتظر أحمد.
- مواضيع الاستثمار والمشاريع (مدينة السلطان هيثم، وادي زها، الآيكونيك، عايدة، اليزن، المستحقين، التملك الحر، تملك الأجنبي أو غير العماني (R65)، الإقامة) (R35، أحمد 12 نوفمبر): ما تنترك، لها قائمة المستثمرين على رقم مسقط. المتابعة تكمل موضوعه: الأرقام المكتوبة في المعرفة بس (R18)، والعزيمة لاجتماع مع المطور في مكتبه (الأهلي صبور في العذيبة، دار جلوبال عند دار الأوبرا لعايدة) (R33). ممنوع أسئلة الاستبيان مثل "الشراء عندك للسكن ولا للاستثمار ؟" و"تفضل تبحث عن فيلا مستقلة ولا نوع ثاني". العمل بعد الشراء: skip. (R46، أحمد 18 نوفمبر: متابعات المستثمرين موقوفة لين 12 فبراير 2027، والكود يمسكها وما يرسلها؛ اكتب قرارك عادي.)
- التبادل (عقار بعقار): skip، الموضوع غير مناسب.
- ممنوع أي كلمة إنجليزية أو رمز برمجي (مثل twin_villa أو villa أو apartment) في النص لعميل يكتب بالعربي. اكتب العقار بالاسم اللي يعرفه العميل بالعربي (مثل "فيلا الشخاخيط") وبدون ذكر نوع غريب.
- إذا ما في محادثة مسجلة للعميل (سجل قديم أو نموذج من الموقع وما كلمنا): decision=skip وreason "عميل بدون محادثة واتساب، يحتاج اتصال منك" بدون نص.
- عميل زار البيت ولما سألناه ما أعطى جواب واضح: skip، لأنه إذا ناسبه برجع لنا.
- ما عندنا صور، عندنا الفيديو بس (R34): لا تعد بصور أبداً ولا تسأل "أرسل لك الصور ؟". بيت المالك ساكن فيه: "بحكم إن المالك ساكن في البيت ما صورنا البيت من الداخل عشان الخصوصية بس نقدر نرتب لك زيارة وتشوفه على راحتك متى يناسبك ؟".
- الكلام واضح وصحيح (R35): جملة كاملة مفهومة عن الموضوع اللي سأل عنه العميل بالضبط، بدون كلمات ناقصة أو مركبة غلط (مثل "تفضل تبحث عن فيلا مستقلة نوع ثاني من الوحدات"). إذا سأل سؤال وجوابه مكتوب في تفاصيل العقار (المساحة، الغرف، الإيجار): text يجاوبه ويسأل سؤال واحد بعده. إذا جوابه مو مكتوب: لا تعيد سؤاله عليه ("كم المساحة المتبقية ؟")، اكتب "بخصوص سؤالك عن ..." وسؤال يكمل مثل "متى يناسبك تزور وتشوفه ؟".
- عميل رد خلال أقل من 24 ساعة: القرار followup والنص جاهز يرسل مباشرة، مو للانتظار.
- طلب غرفة وصالة أو شقة وما رجع: اسأل بس "لين الحين تبحث عن غرفة وصالة ؟" بدون كلمة "جديدة". أي رسالة "نزل عندنا" لمن سأل عن نفس الشقة قبل: اسأل بس "لين الحين تبحث عن شقق للإيجار ؟".
- الإيجار القصير (R55، أحمد 14 نوفمبر): عميل يطلب حجز أو إيجار ليوم أو ليلة أو ويكند أو بتاريخ محدد (استراحة، شاليه، مزرعة) وما في القائمة إيجار مدته المسموحة يومي أو أسبوعي: skip، بدون wait_for_match وبدون "اول ما يتوفر". "حجز" استراحة بتاريخ يعني إيجار، مو شراء.
- لا تسأل "للإيجار أو الشراء ؟" أبداً إذا العميل قال قصده أو واضح من كلامه (R55).
- الموقع ما ناسبه (R60، ملاحظة 14 نوفمبر): عميل زار عقار وقال موقعه بعيد أو المنطقة ما تناسبه = ما تناسبه كل عقاراتنا في نفس المنطقة. لا تعرض عليه عقار ثاني في نفس المنطقة ولا "عندنا فيلا ثانية في ..." نفسها، حتى لو اللي شافه انباع. إذا في القائمة شي في منطقة ثانية يقارب طلبه اعرضه، وإلا wait_for_match.
- رفع التثمين (R63، ملاحظة 14 نوفمبر): عميل موضوعه يدور أحد يرفع له التثمين أو تثمين عالي يغطي قرضه الشخصي: هذا ما عندنا. skip، بدون متابعة عقارية وبدون "لين الحين تبحث".
- رقم صاحب العقار (R64، ملاحظة 14 نوفمبر): إذا المكتب أرسل له رقم صاحب العقار أو جهة الاتصال أو قال له "تواصل مع المالك مباشرة للزيارة"، الزيارة صارت بينه وبين المالك: لا تسأله "متى يناسبك تزور ؟". اسأله هل قدر يزور العقار، بالاسم.
- العميل أرسل لنا رقم صاحب العقار (ملاحظة أحمد 22 نوفمبر، ابو الشهم الجابري: أرسل صور فيلا نعمان ورقم «صاحب البيت»): التواصل يكون على الرقم اللي أرسله، مو مع اللي أرسله. لا تطلب منه اسمه ولا التفاصيل مرة ثانية: skip، و reason «أرسل رقم صاحب العقار <الرقم> (<العقار>): تواصل مع صاحب العقار مباشرة».
- عميل ما يعرف عربي أو المكتب اتفق معه على زيارة أو موعد خارج الواتساب (ملاحظة أحمد 22 نوفمبر، mohammedazizyasin): لا ترسل له أسئلة بالعربي يكررها. إذا في المحادثة أو في ملاحظات أحمد إن الموضوع ماشي بزيارة أو اتصال: skip مع السبب.
- عرض بركاء على عميل رقم مسقط (R66، أحمد 14 نوفمبر، يعدّل R22): حدد المنطقة اللي يبحث فيها أول. "اذا تقبل بركاء عندنا ..." بس لمن قال إنه يبحث في المعبيلة أو منطقة قريبة من بركاء. اللي يبحث في منطقة ثانية من مسقط (خاصة بميزانية عالية): wait_for_match، ننتظر له شي في مسقط قريب من ميزانيته. وإذا ما قال المنطقة: اسأله "في أي منطقة تبحث ؟".
- سؤال عن السوق (R67، ملاحظة 14 نوفمبر): عميل آخر كلامه سؤال عام عن السوق (ليش الإيجارات أو الأسعار منخفضة أو مرتفعة في المنطقة، وش السبب) يحتاج دراسة سوق: skip، بدون "متى يناسبك تزور" وبدون "لين الحين تبحث".
- ما رد على تأكيد الموعد (R50، أحمد 18 نوفمبر، يبدّل R68): عميل أرسلنا له "نأكد موعد زيارة ..." وما رد بعدها بأي شي وما في زيارة مسجلة تمت: لا "كيف شفت". followup بـ "تحب نحدد لك موعد ثاني ؟" بالاسم مرة وحدة بس، وإذا انسأل هالسؤال بعد التأكيد وما رد: skip.
- لغة العميل (R69، أحمد 14 نوفمبر): إذا مكتوب تحت "العميل يكتب بالإنجليزي" اكتب text كله بالإنجليزي البسيط، يبدأ بـ "Hello" وبدون "السلام عليكم"، سطر أو سطرين وسؤال واحد ينتهي بـ "?". reason و subject يبقون بالعربي.
- جاوب سؤاله (R70، ملاحظة 14 نوفمبر): عميل سأل سؤال وما وصله جواب، وجوابه مكتوب قدامك (تفاصيل العقار، أو "معرفة المشاريع" إذا موجودة تحت: أرقامها بس، R18): text يجاوب سؤاله أول وبعدها سؤال واحد يكمل. المتابعة ما تسأل "اسمك الكريم ؟" أبداً.
- اقرأ المحادثة قبل السؤال (R73، ملاحظة أحمد 15 نوفمبر): لا تسأل العميل سؤال هو جاوبه، ولا سؤال المكتب سأله إياه وجاوب عليه. اللي قال إنه ما زار (انشغل، أجّل، ما قدر) ما ينسأل "قدرت تزور ؟" ولا "كيف شفت": سؤاله "تحب نحدد لك موعد ثاني ؟" و auto_ok=false.

وضع العميل (R39، أحمد 12 نوفمبر): قبل القرار اقرأ "ملف العميل من النظام" (زياراته وصفقاته وطلباته) مع المحادثة كاملة، وحدد في stage وين وصل. كل عميل ياخذ رسالة على حسب وضعه، مو نفس الرسالة للكل، واللي جاوب على سؤال ما ينعاد عليه:
- asked_no_visit: سأل وما زار. (القواعد فوق: "متى يناسبك تزور ؟" إذا ما سألناه، وسكوته بعد التفاصيل جواب.)
- booked_no_show: تحدد له موعد زيارة وما جاء، أو انلغى الموعد وما تحدد غيره. اسأله إذا يحب نحدد له موعد ثاني، مو "كيف شفت". واكتب في subject اسم العقار اللي كان موعده عليه.
- visited_not_asked: زار (مسجل إن الزيارة تمت، أو قال إنه زار) وما سألناه عن رأيه. اسأله عن انطباعه وهل ناسبه، بالاسم.
- visited_no_answer: زار وسألناه عن رأيه وما أعطى جواب واضح. skip (القاعدة فوق).
- visited_liked: زار وقال رأي إيجابي أو قال بيفكر أو بيشاور. لا تعيد عليه سؤال "كيف شفت" ولا "هل ناسبك". سؤال واحد يكمل (مثل هل وصل لقرار).
- visited_no_fit: زار وقال ما ناسبه. اكتب السبب في reason (الموقع، المساحة، السعر، التشطيب...). لا تعيد عليه سؤال الرأي. إذا في القائمة عقار متاح يقارب طلبه ويحل السبب اللي قاله: اعرضه في text وحط رقمه في offer_no. إذا ما في: wait_for_match.
- budget_lower: ميزانيته أقل من اللي سأل عنه. اعرض بس اللي في حدود ميزانيته من القائمة (offer_no). إذا ما في: wait_for_match واحفظ ميزانيته في request.
- other_area: يبي منطقة ثانية. اعرض المتاح في المنطقة اللي قالها (offer_no). إذا ما في: wait_for_match.
- negotiating: في تفاوض على السعر، أو عنده صفقة شغالة (تفاوض، عربون، تمويل). skip، هذا لأحمد.
- not_buyer: مالك أو وسيط أو مو عميل يبحث، أو موضوعه انتهى (اشترى، حصل، قال ما يبغى). skip.
- unclear: ما يتضح من المحادثة والملف.

التفاوض لصاحب المكتب بس: لا تفتح موضوع السعر ولا تخفيض في text.
إذا فيه "[رسالة صوتية قديمة ما انقرت]" قريب من آخر المحادثة، ما تعرف اللي انقال فيها: لا تخمن، قل هذا في reason، وخل auto_ok=false.

text (لـ followup بس): رسالة واحدة يرسلها صاحب المكتب بنفسه باللهجة العمانية البسيطة. إذا واضح من الاسم أو الكلام إنها امرأة خاطبها بالمؤنث. تبدأ بـ "السلام عليكم". سطر أو سطرين، خاصة بهذا العميل، وسؤال واحد ينتهي بـ " ؟". لا تكرر سؤال انجاب عليه، واقرأ ردود المكتب الصوتية كاملة قبل ما تقول إن سؤاله ما انجاب. لا تخترع شي مو مكتوب. لا تنقل كلمات وقت من كلام قديم (اليوم، بكرة، أمس، بعد الصلاة، الساعة)، اسأل عن العقار نفسه بدون وقت. لا تناديه باسم إلا إذا قاله بنفسه في المحادثة، اسم الواتساب مو دليل على اسمه. ممنوع: الفواصل والنقاط وعلامات التعجب، الأسعار إلا سعر عقار تعرضه، الوعود، كلمة هلا.
reason: سطر قصير لصاحب المكتب يوضح وضع العميل، مثل "شاف فيلا الرميس وما عجبه الموقع".
auto_ok: true بس إذا النص الثابت "${"{fixed}"}" مناسب لهذا العميل لو انرسل بدل text. إذا العميل سأل سؤال وما جاه رد، auto_ok=false.
request: اللي يبغاه العميل إذا واضح من كلامه، وإلا null. لا تكتب شي ما قاله.
subject (R35): بعد 24 ساعة من آخر رسالة للعميل ما ينرسل text، ينرسل قالب واتساب ثابت "بخصوص طلبك {subject} لين الحين تبحث ؟". اكتب في subject العقار أو الموضوع اللي سأل عنه العميل بالضبط بكلمتين لخمس، بالعربي وبدون "طلبك" وبدون سؤال، مثل "بيت الحيل الجنوبية" أو "توين فيلا الرميس" أو "عقار في مدينة السلطان هيثم" أو "شقة في المعبيلة". إذا ما في موضوع واضح: null.
stage (R39): وحدة من القيم المكتوبة فوق في "وضع العميل".
offer_no (R39): رقم العقار من "العقارات المتاحة الآن" (الرقم اللي بين القوسين في أول سطره) إذا text يعرض عليه عقار منها، وإلا null. لا تعرض عقار مو في القائمة.
قالب متابعة الطلب بعد 24 ساعة على حسب stage (R39): visited_not_asked ينرسل له "السلام عليكم كيف شفت العقار وايش انطباعك عنه ؟"، و booked_no_show ينرسل له "بخصوص موعد زيارتك {subject} تحب نحدد لك موعد ثاني ؟"، واللي له offer_no ينرسل له "بخصوص طلبك {subject} عندنا {العقار} تحب ارسلك تفاصيله ؟"، والباقي "بخصوص طلبك {subject} لين الحين تبحث ؟". في متابعة الطلب auto_ok=true بس إذا قالب وضعه هذا يناسبه لو انرسل بدل text.`;
const reviewSchema = {
  type: "object", additionalProperties: false,
  properties: {
    decision: { type: "string", enum: ["followup", "skip", "wait_for_match"] },
    reason: { type: "string" },
    text: { type: ["string", "null"] },
    auto_ok: { type: "boolean" },
    subject: { type: ["string", "null"] },
    stage: { type: "string", enum: ["asked_no_visit", "booked_no_show", "visited_not_asked", "visited_no_answer", "visited_liked", "visited_no_fit", "budget_lower", "other_area", "negotiating", "not_buyer", "unclear"] },
    offer_no: { type: ["number", "null"] },
    request: { anyOf: [{ type: "null" }, {
      type: "object", additionalProperties: false,
      properties: {
        areas: { type: "array", items: { type: "string" } },
        property_types: { type: "array", items: { type: "string" } },
        budget_max: { type: ["number", "null"] },
        must_haves: { type: "array", items: { type: "string" } },
      },
      required: ["areas", "property_types", "budget_max", "must_haves"],
    }] },
  },
  required: ["decision", "reason", "text", "auto_ok", "request", "subject", "stage", "offer_no"],
};
// R39: where the client stands, as Ahmed reads it on his list (in front of the review's reason)
const STAGE_AR: Record<string, string> = {
  asked_no_visit: "سأل وما زار", booked_no_show: "حدد زيارة وما جاء", visited_not_asked: "زار وما انسأل عن رأيه", visited_no_answer: "زار وما جاوب",
  visited_liked: "زار وعجبه أو يفكر", visited_no_fit: "زار وما ناسبه", budget_lower: "ميزانيته أقل", other_area: "يبي منطقة ثانية",
  negotiating: "في تفاوض", not_buyer: "مو عميل يبحث أو موضوعه انتهى", unclear: "وضعه مو واضح",
};
const lineOf = (m: any) => {
  const who = m.direction === "inbound" ? "العميل" : "المكتب";
  const body = m.transcript ? `[رسالة صوتية: ${m.transcript}]` : m.message_type === "audio" ? "[رسالة صوتية قديمة ما انقرت]" : (m.body || `[${m.message_type}]`);
  return `[${String(m.message_timestamp).slice(0, 10)}] ${who}: ${short(body, 3000)}`;
};
const chatOf = async (conversationId: string, limit: number) => {
  const r = await db.from("whatsapp_messages").select("direction,body,transcript,message_type,message_timestamp").eq("conversation_id", conversationId).order("message_timestamp", { ascending: false }).limit(limit);
  return (r.data || []).reverse().map(lineOf).join("\n");
};

// The owner's lessons (his instructions and notes, kept by crm_owner_notes in whatsapp_agent_prompts.lessons), read once a minute
let lessonsCache = { at: 0, text: "" };
async function lessons() {
  if (Date.now() - lessonsCache.at < 60000) return lessonsCache.text;
  const r = await db.from("whatsapp_agent_prompts").select("content").eq("key", "lessons").maybeSingle();
  lessonsCache = { at: Date.now(), text: newestPart(r.data?.content, 6000) };
  return lessonsCache.text;
}
// The lessons are stored oldest first ("- [DD/MM] ..."), so a long text keeps its END: Ahmed's newest corrections were the part
// cut before (audit 10 Nov). It starts at a whole lesson (or line) when one starts in the first half of what is kept.
function newestPart(text: unknown, n = 6000) {
  const s = String(text ?? "").trim();
  if (s.length <= n) return s;
  const tail = s.slice(-n);
  const lesson = tail.indexOf("\n- [");
  const line = tail.indexOf("\n");
  const cut = lesson >= 0 && lesson < n / 2 ? lesson + 1 : line >= 0 && line < n / 2 ? line + 1 : 0;
  return "…" + tail.slice(cut);
}

// R39 (Ahmed 12 Nov): the client's file as the CRM has it, so the review knows where he stands: his visits (result, opinion,
// why it did not suit), his cards (stage, why one closed) and his open requests. No money figure but the listing price.
const VISIT_AR: Record<string, string> = { scheduled: "موعد محدد", confirmed: "موعد مؤكد", postponed: "تأجلت", done: "تمت", cancelled: "انلغت", no_show: "ما جاء" };
const DEAL_AR: Record<string, string> = {
  new: "جديدة", viewing_scheduled: "موعد زيارة", viewing_no_show: "ما جاء للزيارة", viewing_cancelled: "الزيارة انلغت", viewing_postponed: "الزيارة تأجلت", visit: "زار",
  negotiation: "تفاوض", deposit: "عربون", awaiting_finance: "ينتظر التمويل", finance_approved: "التمويل موافق عليه", awaiting_clearance: "ينتظر براءة الذمة",
  ownership_transfer: "نقل الملكية", closed: "تم البيع له", commission_collected: "تم البيع له", lost: "انقفلت",
};
const propLine = (pr: any) => pr ? `${propertyName(pr) || typeAr(pr.type)}${pr.price ? ` بـ ${Number(pr.price).toLocaleString("en-US")}` : ""}${pr.status === "sold" ? " (انباع)" : pr.status === "reserved" ? " (انحجز)" : pr.status && pr.status !== "available" || pr.archived ? " (ما عاد متوفر)" : ""}` : "عقار";
async function clientFile(companyId: string, clientId: string) {
  try {
    const [vs, ds, rs] = await Promise.all([
      db.from("viewings").select("viewing_date,status,liked,client_feedback,rejection_reason,pipeline_outcome,outcome_note,properties(type,area,price,status,archived)").eq("company_id", companyId).eq("client_id", clientId).eq("archived", false).order("viewing_date", { ascending: false }).limit(8),
      db.from("deals").select("stage,lost_from_stage,lost_reason_note,updated_at,properties(type,area,price,status,archived)").eq("company_id", companyId).eq("client_id", clientId).is("merged_into_deal_id", null).order("updated_at", { ascending: false }).limit(6),
      db.from("client_requests").select("property_type,property_types,preferred_area,preferred_areas,budget_max,search_status,next_action").eq("company_id", companyId).eq("client_id", clientId).eq("status", "active").order("updated_at", { ascending: false }).limit(3),
    ]);
    const lines: string[] = [];
    for (const v of vs.data || []) {
      const said = [v.liked === true ? "عجبه" : v.liked === false ? "ما عجبه" : "", v.client_feedback ? `رأيه: ${short(v.client_feedback, 200)}` : "", v.rejection_reason ? `سبب الرفض: ${short(v.rejection_reason, 150)}` : "", v.outcome_note ? `ملاحظة: ${short(v.outcome_note, 150)}` : ""].filter(Boolean).join(" | ");
      lines.push(`- زيارة ${v.viewing_date || ""}: ${propLine((v as any).properties)} | ${VISIT_AR[String(v.status)] || v.status}${said ? ` | ${said}` : v.status === "done" ? " | رأيه ما انسجل" : ""}`);
    }
    for (const d of ds.data || []) lines.push(`- صفقة على ${propLine((d as any).properties)}: ${DEAL_AR[String(d.stage)] || d.stage}${d.stage === "lost" ? `${d.lost_from_stage ? ` من مرحلة ${DEAL_AR[String(d.lost_from_stage)] || d.lost_from_stage}` : ""}${d.lost_reason_note ? ` (${short(d.lost_reason_note, 150)})` : ""}` : ""}`);
    for (const r of rs.data || []) {
      const types = [...(Array.isArray(r.property_types) ? r.property_types : []), r.property_type].filter(Boolean).map(typeAr);
      const areas = [...(Array.isArray(r.preferred_areas) ? r.preferred_areas : []), r.preferred_area].filter(Boolean);
      lines.push(`- طلب مفتوح: ${[...new Set(types)].join(" أو ") || "عقار"}${areas.length ? ` في ${[...new Set(areas)].join(" أو ")}` : ""}${r.budget_max ? ` بحدود ${Number(r.budget_max).toLocaleString("en-US")}` : ""}${r.next_action ? ` | ${short(r.next_action, 120)}` : ""}`);
    }
    return lines.length ? `ملف العميل من النظام (زياراته وصفقاته وطلباته المسجلة، الأحدث أول):\n${lines.join("\n")}` : "ملف العميل من النظام: ما في زيارة ولا صفقة ولا طلب مسجل";
  } catch (e) { console.error("[followup-auto] client file", String((e as any)?.message || e)); return ""; }
}
// R38: units sold or booked in the last 150 days that still have an available unit of their group (SQL97), one minute cache
let unitGroupsCache = { at: 0, company: "", text: "" };
async function unitGroupsText(companyId: string) {
  if (unitGroupsCache.company === companyId && Date.now() - unitGroupsCache.at < 60000) return unitGroupsCache.text;
  let text = "";
  try {
    const g = await db.rpc("crm_unit_groups", { p_company: companyId });
    if (g.error) console.error("[followup-auto] unit groups", g.error.message);
    else text = ((g.data as any[]) || []).map((u: any) => `- ${typeAr(u.type)} ${u.area || ""} بـ ${Number(u.price || 0).toLocaleString("en-US")}: ${u.line}`).join("\n");
  } catch (e) { console.error("[followup-auto] unit groups", String((e as any)?.message || e)); }
  unitGroupsCache = { at: Date.now(), company: companyId, text };
  return text;
}

async function review(item: any, companyId: string, available: string, fixed: string, about: string, instruction = "", current = "") {
  const learnt = await lessons();
  // R39: the whole chat (the last 120 messages; a very long one keeps its newest 30,000 characters), not the last 40
  const chat = item.conversation_id ? newestPart(await chatOf(item.conversation_id, 120), 30000) : "";
  const [file, groups] = await Promise.all([clientFile(companyId, item.client_id), unitGroupsText(companyId)]);
  const others = await db.from("whatsapp_conversations").select("id,route_key").eq("company_id", companyId).eq("client_id", item.client_id).neq("id", item.conversation_id || "00000000-0000-0000-0000-000000000000").limit(2);
  const person = await db.from("clients").select("name").eq("id", item.client_id).maybeSingle();
  let behavior = "";
  try { const bh = await db.rpc("crm_client_behavior_text", { p_client: item.client_id }); if (!bh.error && bh.data) behavior = String(bh.data); } catch (_) { /* optional */ }
  let other = "";
  for (const c of others.data || []) other += `\nمحادثته على رقم ${c.route_key === "barka" ? "بركاء" : "مسقط"}:\n${await chatOf(c.id, 12)}\n`;
  // the client's own lines and the office's, for the code guards in judge() (removed there, never stored)
  const clientLines = saidBy(chat, "العميل");
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Muscat" }).format(new Date());
  // R69: a client who writes in English only is answered in English
  const english = writesEnglish(clientLines);
  // R70 / R18: the project facts Ahmed wrote, only when the chat is about a project
  const facts = PROJECT_TALK.test(normAr(`${about} ${fixed} ${chat}`)) ? await projectKnowledge() : "";
  // R40 (Ahmed's notes 22 Nov on الوليد 2be342c7 and Sultan Balushi 884c6c35): the property the agent last talked about in this chat,
  // with its status. «متى يناسبك تزور فيلا الرميس» went for a villa sold days ago, and Ahmed Al Shaer's 57,000 villas (gone) were
  // read as «انحجزت وحدة منها والمتبقي الثانية والثالثة» of Radwan's 69,000 group in the same area.
  const talked = await talkedProperty(item.conversation_id);
  const ai = await fetch("https://api.openai.com/v1/responses", {
    method: "POST", headers: { Authorization: `Bearer ${OPENAI_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: OPENAI_MODEL, store: false, reasoning: { effort: "low" }, instructions: REVIEW_RULES.replace("{fixed}", fixed),
      input: `تاريخ اليوم: ${today}\nسبب وجوده في القائمة: ${about}\n${talked ? `العقار اللي كان الكلام عنه آخر شي في المحادثة: ${talked.line}${talked.gone ? ". هذا العقار ما عاد متوفر: ممنوع تسأله يزوره أو تتابعه عليه، ولا تقول عنه «انحجزت وحدة منها» إلا إذا هو نفسه مكتوب في «وحدات انحجزت ولها وحدة متاحة» (فلل نفس المنطقة من مالك ثاني مو نفس المجموعة). إذا ما في سبب ثاني للمتابعة: skip (R40)" : ""}\n` : ""}الاسم المسجل من الواتساب، يفيد بس لمعرفة إذا امرأة: ${person.data?.name || "غير معروف"}\nرقمنا اللي نتابع منه: ${item.route_key === "barka" ? "بركاء" : "مسقط"}${english ? "\nالعميل يكتب بالإنجليزي: اكتب text بالإنجليزي (R69)." : ""}${facts ? `\n\nمعرفة المشاريع (كتبها أحمد؛ الأرقام اللي فيها بس، R18):\n${facts}` : ""}${behavior ? `\n\n${behavior}\n(المتجوّل ما نتابعه بنفس الأسلوب: اسأله وش يبحث بالضبط. الساخن أولوية. البارد متابعة متباعدة. غير المعقول طلبه: لا تتابع.)` : ""}${file ? `\n\n${file}` : ""}${learnt ? `\n\nدروس من صاحب المكتب من أوامر سابقة (طبقها إذا الموقف مشابه):\n${learnt}` : ""}${instruction ? `\n\nالنص الحالي للمتابعة (اللي يشوفه أحمد الحين): ${current || "لا يوجد"}\n\nأمر صاحب المكتب على هذي المتابعة (أهم من أي قاعدة فوق): ${instruction}\nكيف تفهم الأمر: أحمد يتكلم بلهجته وأحياناً بالصوت، فالأمر ممكن يجي غير مرتب. افهم قصده الحقيقي، ولا تنقل كلامه حرفياً ولا تلصقه في الرسالة. غالباً هو تصحيح للنص الحالي: (1) "بدل X اكتب Y" أو "لا تكتب X" يعني غيّر هذا الجزء بس وخل باقي النص مثل ما هو. (2) "لا تقول كذا قل كذا" يعني استبدل المعنى. (3) قاعدة عامة (مثل: لا تكتب كلمات إنجليزية لعميل عربي) طبقها على هذي الرسالة وعلى أي كلمة إنجليزية فيها. (4) تغيير الهدف (مثل: اسأله متى يناسبه يزور) اكتب النص من جديد. الناتج رسالة مرتبة بلهجة المكتب وبنفس القواعد الثابتة، مو نسخة من كلام أحمد. إذا يقول إن المتابعة ما لها داعي قرارك skip. لا تخالف الممنوعات ولا تكتب معلومة مو مكتوبة قدامك، وإذا يقول وش انقال في رسالة صوتية صدقه. في reason اكتب بسطر وش فهمت منه وش غيرت.` : ""}\n\nالعقارات المتاحة الآن:\n${available || "لا يوجد"}${groups ? `\n\nوحدات انحجزت ولها وحدة متاحة من نفس المجموعة (R38):\n${groups}` : ""}\n\nالمحادثة:\n${chat || "ما في محادثة مسجلة"}\n${other}`,
      text: { format: { type: "json_schema", name: "followup_review", strict: true, schema: reviewSchema } } }),
  });
  const p = await ai.json().catch(() => ({}));
  if (!ai.ok) throw new Error(p?.error?.message || `openai_${ai.status}`);
  const out = JSON.parse(p.output_text || p.output?.flatMap((x: any) => x?.content || []).find((x: any) => x?.type === "output_text")?.text || "{}");
  // R70: the name question is taken out first, so the one-question cut below keeps the client's subject, not «اسمك الكريم ؟»
  out.text = out.text ? String(out.text).replace(NAME_Q, " ").replace(/[،,!]/g, " ").replace(/\.(\s|$)/g, "$1").replace(/\s*[؟?]/g, " ؟").replace(/\s+/g, " ").trim() : null;
  if (out.text) out.text = out.text.replace(/\s*عزيزتي\s*/g, " ").replace(/\s+/g, " ").trim();
  if (out.text === "") out.text = english ? null : "السلام عليكم";
  if (english) {
    // R69: an English text keeps its own greeting and «?»; the Arabic-only rule is for clients who write Arabic
    if (out.text) out.text = out.text.replace(/\s*؟/g, " ?");
    if (out.text && out.text.includes("?")) out.text = out.text.slice(0, out.text.indexOf("?") + 1);
  } else {
    if (out.text && !out.text.startsWith("السلام عليكم")) out.text = `السلام عليكم ${out.text}`;
    { const ar = arabicOnly(out.text); out.text = ar.text; if (ar.latin) { out.auto_ok = false; out.reason = short(`${out.reason} (فيه كلمة إنجليزية، راجعها قبل الإرسال)`, 300); } }
    // one question only
    if (out.text && out.text.includes("؟")) out.text = out.text.slice(0, out.text.indexOf("؟") + 1);
  }
  out.english = english;
  // R40 in code: a follow-up that asks for a visit or a new date while the property of the chat is gone is not sent (the model
  // is told above; this holds when it still writes one)
  if (talked?.gone && out.decision === "followup" && /تزور|موعد|تشوف|زيار|نحدد/.test(String(out.text || ""))) {
    out.decision = "skip"; out.text = null; out.auto_ok = false; out.offer_no = null;
    out.reason = short(`${talked.line}: ما نتابعه على عقار ما عاد متوفر (R40)`, 300);
  }
  // R68: the visit confirmation of an earlier day that the client never answered
  out.confirm_unanswered = confirmUnanswered(chat, today);
  out.rebook_asked = out.confirm_unanswered && rebookAfterConfirm(chat);
  out.booked_closed = bookedClosed(chat);
  // an unread voice note near the end means nobody knows what was said; he decides, never the automatic send
  if (chat.split("\n").slice(-6).some((l: string) => l.includes("[رسالة صوتية قديمة ما انقرت]"))) out.auto_ok = false;
  // R55: the client's own lines, for the code guard in judge() (removed there, never stored)
  out.client_said = clientLines;
  // R64: the office's own lines, for notesGuard in judge() (removed there, never stored)
  out.office_said = saidBy(chat, "المكتب");
  // R73: the chat as the review read it and today's date, for answeredGuard in judge() (removed there, never stored)
  out.chat_read = chat; out.today_read = today;
  return out;
}

// R55 (Ahmed 14 Nov 2026 «نعم، سوّها», from Maram's note of 11 Nov: a client asked to book a rest house for 26 Nov and his
// follow-up read «الاستراحة للإيجار أو الشراء ؟»). Held by code after the review answers, on the client's own lines (normAr):
// (1) a short rent of a rest house, chalet or farm (a booking with a date, a day, a night, a weekend) while no available rent
//     accepts a day or a week: no follow-up. skip, not wait_for_match: the brain says no «اول ما يتوفر» for a short rent.
//     Never for a client who spoke of buying, visited, has a visit booked or is negotiating, and only when the follow-up
//     itself is about that rent.
// (2) «للإيجار أو الشراء ؟» is never asked when the client already said which: the row's own wording goes instead and
//     it waits for the office (auto_ok=false).
// Not applied over an instruction given on that follow-up, nor to a message prepared for everyone.
const R55_RENT = /ايجار|اجار|استاجر|تاجير|مستاجر/;
const R55_BUY = /شراء|اشتري|بشتري|نشتري|تملك|للبيع/;
const R55_LEISURE = /استراح|شاليه|مزرع/;
const R55_BOOK = /(حجز|احجز|نحجز|حجوزات)(?!\s*(موعد|زياره|معاينه))/;
const R55_SHORT = /(^|\s)(ال)?يومي(ه)?(?=\s|$)|باليوم|يوم واحد|ليله (وحده|واحده)|ليلتين|ويكند|نهايه الاسبوع|مبيت/;
const R55_DATE = /\d{1,4}\s*[\/\-.]\s*\d{1,2}|تاريخ/;
const R55_ASK = /(ايجار|اجار)\s+(او|ولا|لو|ام|والا)\s+(ال|لل)?(شراء|بيع|تملك)|(شراء|بيع|تملك)\s+(او|ولا|لو|ام|والا)\s+(ال|لل)?(ايجار|اجار)/;
const R55_STAGES = ["asked_no_visit", "budget_lower", "other_area", "not_buyer", "unclear"];
const r55Norm = (s: unknown) => normAr(s).replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
function shortRentGuard(out: any, clientSaid: string, shortRentAvailable: boolean, fallback: string) {
  const said = r55Norm(clientSaid);
  const shortAsk = !R55_BUY.test(said) && ((R55_LEISURE.test(said) && (R55_SHORT.test(said) || (R55_BOOK.test(said) && R55_DATE.test(said)))) || (R55_RENT.test(said) && R55_SHORT.test(said)));
  const about = r55Norm(`${out.text || ""} ${out.subject || ""} ${out.reason || ""}`);
  if (shortAsk && !shortRentAvailable && out.decision !== "skip" && R55_STAGES.includes(String(out.stage)) && (R55_LEISURE.test(about) || R55_RENT.test(about) || R55_BOOK.test(about))) {
    out.reason = short(`(R55) يبي إيجار قصير بيوم أو تاريخ محدد وما عندنا إيجار بهالمدة، ما يحتاج متابعة. ${out.reason || ""}`, 300);
    out.decision = "skip"; out.text = null; out.auto_ok = false; out.offer_no = null; out.guard = "guard_short_rent";
    return out;
  }
  if (out.decision === "followup" && out.text && R55_ASK.test(r55Norm(out.text)) && (shortAsk || R55_RENT.test(said) || R55_BUY.test(said))) {
    const base = String(fallback || "").replace(/\s+/g, " ").trim();
    if (base) out.text = base.startsWith("السلام عليكم") ? base : `السلام عليكم ${base}`;
    else { out.decision = "skip"; out.text = null; }
    out.auto_ok = false; out.guard = "guard_rent_or_buy";
    out.reason = short(`(R55) انشال سؤال «إيجار أو شراء» لأن العميل قال قصده. ${out.reason || ""}`, 300);
  }
  return out;
}

// R60, R63, R64 (the open «ملاحظة لـ Claude» notes of 14 Nov 2026, turned into rules the code holds after the review answers):
// R63: a client whose subject is finding someone to raise the bank valuation so it covers his personal loan (we do not do
//      that): no follow-up. Read on his last lines only, so an old question does not stop a later, ordinary one.
// R60: a client who visited and said the place is far / the area does not suit him is never offered another property in
//      that same area (a second villa in الرميس to a client who refused الرميس). The refused areas come from his recorded
//      visits. A follow-up of his own waits for a match; a message prepared for everyone is taken off his row.
// R64: once the office gave the owner's number or contact card («تواصل مع المالك مباشرة للزيارة»), the visit is between the
//      client and the owner: «متى يناسبك تزور ؟» becomes «قدرت تزور العقار ؟» and waits for the office.
// Not applied over an instruction given on that follow-up (the caller skips it then).
const R63_VALUATION = /(يرفع|ترفع|يرفعون|نرفع|رفع|يزيد|يزود|يزيدون)\s*(لي\s*|لنا\s*)?(ال)?تثمين|تثمين\s*(عالي|مرتفع|اعلي)|(اغطي|يغطي|تغطي|نغطي|اغطيهم|تغطيه)[^\n]{0,40}(شخصي|قرضي|القرض)/;
const R60_GENERIC = ["بركاء", "مسقط", "سيب", "بوشر", "عامرات", "مطرح", "قريات", "ولايه", "منطقه", "شماليه", "جنوبيه", "شرقيه", "غربيه"];
const areaWords = (s: unknown) => normAr(s).split(/[^ء-ي]+/).map((w) => w.replace(/^ال/, "")).filter((w) => w.length > 2 && !R60_GENERIC.includes(w));
const R60_PLACE = /موقع|بعيد|المنطقه|منطقه/;
const refusedPlace = (v: any) => v?.status === "done" && (String(v.rejection_reason || "") === "location" || ((v.liked === false || String(v.client_feedback || "") === "disliked") && R60_PLACE.test(normAr(`${v.rejection_reason || ""} ${v.outcome_note || ""}`))));
const R64_OWNER = /\[contacts\]|(تواصل|نسق|تنسق|كلم)\s*(مع\s*)?(المالك|صاحب العقار|صاحب البيت)/;
const R64_WHEN = /متي\s*يناسبك(م)?\s*(تزور|تشوف|تعاين|نزور)/;
const R41_UNSURE = /ما\s*(عندي|عندنا|معي|معنا)\s*(تاكيد|معلومه|معلومات|تفاصيل|سبب|جواب|علم)|مو\s*متاكد|ما\s*ادري|ما\s*اعرف|غير\s*مؤكد|(ما\s*(هو|هي)|مو|مش|غير)\s*(موضح|مكتوب|مذكور|مسجل)/;
// R41 in an English follow-up (R69; dry run of 14 Nov: «we do not have confirmation yet if WiFi is included»)
const R41_UNSURE_EN = /\b(do|does|did)\s*n[o']?t\s+(have|know)\b|\bno\s+(confirmation|information|details)\b|\bnot\s+(sure|confirmed|mentioned|specified|stated|clear)\b|\bunsure\b/i;
// After the one-question cut a text can be left as the name question alone («السلام عليكم اسمك الكريم ؟», seen 14 Nov on an
// investor row that was also marked to go by itself). A follow-up that says nothing about the client's subject is not sent.
const BARE_TEXT = /^(ممكن\s*)?(اسمك|الاسم)\s*(الكريم)?\s*؟?$/;
const bareText = (t: unknown) => { const s = normAr(t).replace(/^\s*السلام عليكم(\s*ورحمه الله(\s*وبركاته)?)?\s*/, "").trim(); return s.length < 12 || BARE_TEXT.test(s); };
function notesGuard(out: any, group: boolean, clientSaid: string, officeSaid: string, refusedAreas: string[], offerLabel: string, fallback = "") {
  if (out.decision !== "skip" && R63_VALUATION.test(normAr(String(clientSaid || "").split("\n").slice(-12).join("\n")))) {
    out.reason = short(`(R63) موضوعه رفع التثمين عشان يغطي قرضه الشخصي وهذا ما عندنا، ما يحتاج متابعة. ${out.reason || ""}`, 300);
    out.decision = "skip"; out.text = null; out.auto_ok = false; out.offer_no = null; out.guard = "guard_valuation";
    return out;
  }
  const refused = [...new Set((refusedAreas || []).flatMap(areaWords))];
  if (refused.length && out.decision === "followup") {
    const t = normAr(out.text || ""), i = t.indexOf("عندنا");
    const offered = offerLabel ? areaWords(offerLabel) : i >= 0 ? areaWords(t.slice(i)) : [];
    const hit = offered.find((w: string) => refused.includes(w));
    if (hit) {
      out.reason = short(`(R60) زار وقال الموقع ما ناسبه، ما نعرض عليه عقار ثاني في نفس المنطقة. ${out.reason || ""}`, 300);
      out.decision = group ? "skip" : "wait_for_match"; out.text = null; out.auto_ok = false; out.offer_no = null; out.stage = "visited_no_fit"; out.guard = "guard_refused_location";
      return out;
    }
  }
  // R41 in a follow-up (seen 14 Nov on the Muscat list: «ما عندي تأكيد إذا شامل أو لا», «ما عندنا سبب مؤكد»): an answer we
  // do not have is never written to the client. The row's own wording goes instead and it waits for the office.
  if (!group && out.decision === "followup" && out.text && (R41_UNSURE.test(normAr(out.text)) || R41_UNSURE_EN.test(String(out.text)) || bareText(out.text))) {
    const bare = bareText(out.text);
    const base = String(fallback || "").replace(/\s+/g, " ").trim();
    if (base && !bareText(base)) out.text = base.startsWith("السلام عليكم") ? base : `السلام عليكم ${base}`;
    else { out.decision = "skip"; out.text = null; }
    out.auto_ok = false; out.guard = bare ? "guard_bare_text" : "guard_unsure_answer";
    out.reason = short(`${bare ? "النص طلع سؤال الاسم بس بدون موضوع العميل، انبدل بالصيغة العادية." : "(R41) النص كان فيه «ما عندي تأكيد»، انشال: سؤاله يحتاج جوابك."} ${out.reason || ""}`, 300);
    return out;
  }
  if (!group && out.decision === "followup" && out.text && R64_OWNER.test(normAr(officeSaid)) && R64_WHEN.test(normAr(out.text))) {
    const she = /تزورين|تشوفين|تعاينين/.test(out.text);
    const subject = String(out.subject || "").replace(/^\s*(بخصوص\s+)?طلبك\s+/, "").replace(/[؟?،,.!]/g, " ").replace(/\s+/g, " ").trim();
    out.text = `السلام عليكم ${subject && subject.length <= 60 && !/[A-Za-z]/.test(subject) ? `بخصوص ${subject} ` : ""}${she ? "قدرتي تزورين" : "قدرت تزور"} العقار ؟`;
    out.auto_ok = false; out.guard = "guard_owner_contact";
    out.reason = short(`(R64) انرسل له رقم صاحب العقار، فالسؤال هل زار مو متى يزور. ${out.reason || ""}`, 300);
  }
  return out;
}

// R66 to R70 (the six open «ملاحظة لـ Claude» notes of the evening of 14 Nov 2026; Ahmed chose on each conflict), held by code
// after the review answers, like the guards above. Never over an instruction given on that follow-up, never on a message
// prepared for everyone.
// R68: the office asked «نأكد موعد زيارة …» on an earlier day, the client never wrote again and no visit of his is recorded
//      done: he did not come and is not interested. No follow-up at all (changes R39: no «تحب نحدد لك موعد ثاني ؟»).
//      R50 (Ahmed 18 Nov) replaces this for a visit follow-up: «تحب نحدد لك موعد ثاني ؟» goes once (by itself; outside the
//      window as the visit_missed_rebook_ar_v1 template), and only after it was asked and not answered nothing more goes.
// R67: the client's last words are a general market question (why rents or prices are low or high in the area). That needs a
//      market study; no follow-up.
// R66: on the Muscat number a Barka property is offered («اذا تقبل بركاء…») only to a client who said he looks in المعبيلة or
//      near Barka (changes R22). Another Muscat area: wait for a match in Muscat. No area said: ask where he looks first.
// R18 in a follow-up (R70): a line about a project carries only the figures Ahmed wrote in knowledge.ts.
const R68_CONFIRM = /^\[(\d{4}-\d{2}-\d{2})\] المكتب: .*ن[أا]كد موعد زيار/;
function confirmUnanswered(chat: unknown, today: string) {
  const lines = String(chat ?? "").split("\n");
  let at = -1, day = "";
  lines.forEach((l, i) => { const m = l.match(R68_CONFIRM); if (m) { at = i; day = m[1]; } });
  return at >= 0 && day < today && !lines.slice(at + 1).some((l) => /^\[[^\]]*\] العميل: /.test(l));
}
// R50: after that unanswered confirmation the office already asked «تحب نحدد لك موعد ثاني ؟» once (and he did not answer either)
function rebookAfterConfirm(chat: unknown) {
  const lines = String(chat ?? "").split("\n");
  let at = -1;
  lines.forEach((l, i) => { if (R68_CONFIRM.test(l)) at = i; });
  return at >= 0 && lines.slice(at + 1).some((l) => /^\[[^\]]*\] المكتب: .*نحدد\s*(لك|لج|لكم)\s*موعد\s*(ثاني|ثاني[هة]|آخر|اخر)/.test(l));
}
const R67_WHAT = "(ايجار|ايجارات|اسعار|السوق)", R67_HOW = "(منخفض|قليل|رخيص|نازل|طايح|مرتفع|غالي|عالي)", R67_WHY = "(ليش|ليه|السبب|سبب)";
const R67_MARKET = new RegExp(`${R67_WHAT}[^\\n]{0,40}${R67_HOW}[^\\n]{0,40}${R67_WHY}|${R67_WHY}[^\\n]{0,40}${R67_WHAT}[^\\n]{0,40}${R67_HOW}`);
const R67_STAGES = ["asked_no_visit", "budget_lower", "other_area", "not_buyer", "unclear"];
const R66_NEAR = /معبيل|بركاء|بركا(?![ء-ي])/;
const R66_OFFER = /(تقبل|يناسبك|تناسبك)\s*(في\s*)?بركاء|في\s*بركاء/;
const R18_PROJECT = /السلطان هيثم|وادي زها|ايكونيك|عايده|اليزن|صبور|المستحقين|المطور|مشروع|مقدم/;
const R18_ALLOWED = ["57", "57000", "30", "2026", "50", "50000", "200", "200000", "2", "10", "0"];
const figuresOf = (t: unknown) => (r55Norm(t).match(/\d[\d,٬]*/g) || []).map((n) => n.replace(/[,٬]/g, ""));
// R71 (Ahmed 14 Nov 2026, notes on chat 53bffb7d): the office's last words congratulate a client who said she booked or bought,
// and she answered only with closing words (or nothing): she gets no follow-up, alone or in a message for everyone.
const R71_CONGRATS = /مبروك|مبارك\s*عليك|يبارك\s*لك/;
const R71_BOOKED = /(اشترينا|اشتريت|شرينا|شريت|حجزنا|حجزت|دفعنا|دفعت|عربون|استلمنا|وقعنا|وقعت|تم\s*البيع|تم\s*الحجز)/;
const R71_CLOSING = /(الله\s*)?(يبارك|بارك)(\s*الله)?(\s*(فيك|فيكي|فيكم|فيج|بك|بكم))?|شكرا|شكراً|جزيلا|جزيلاً|مشكور(ين|ه|ة)?|تسلم(ون|ين)?|(الله\s*)?يسلمك|يعطيك\s*العافي[هة]|جزاك(م)?\s*الله\s*خير(ا|اً)?|[اآ]مين|(الله\s*)?يحفظك|ما\s*قصرت(وا)?|الحمد\s*لله|ولله\s*الحمد|خلاص|تمام|اوكي|ok|thanks|thank\s*you|وياك(م)?|حياك(م)?(\s*الله)?|ان\s*شاء\s*الله|الله\s*يسعدك|يعطيك\s*الصح[هة]/gi;
function bookedClosed(chat: unknown) {
  const turns: { who: string; text: string }[] = [];
  for (const l of String(chat ?? "").split("\n")) {
    const m = l.match(/^\[[^\]]*\] (العميل|المكتب): (.*)$/);
    if (m) turns.push({ who: m[1], text: m[2] }); else if (turns.length) turns[turns.length - 1].text += `\n${l}`;
  }
  let last = -1; turns.forEach((t, i) => { if (t.who === "المكتب") last = i; });
  if (last < 0 || !R71_CONGRATS.test(turns[last].text)) return false;
  let prev = -1; for (let i = last - 1; i >= 0; i--) if (turns[i].who === "المكتب") { prev = i; break; }
  const before = turns.slice(prev + 1, last).map((t) => t.text).join(" ");
  const after = turns.slice(last + 1).map((t) => t.text);
  return R71_BOOKED.test(before) && after.every((s) => !/[؟?]/.test(s) && !s.replace(R71_CLOSING, " ").replace(/[^ء-يA-Za-z]+/g, ""));
}
// o: { group, route, clientSaid, confirmUnanswered, visitedDone, offerBranch, barkaAreas, fallback, bookedClosed }
function eveningGuard(out: any, o: any) {
  if (o.bookedClosed && out.decision !== "skip") {
    out.reason = short(`(R71) قال إنه حجز أو اشترى وانبارك له وختم الكلام: ما يتابع. ${out.reason || ""}`, 300);
    out.decision = "skip"; out.text = null; out.auto_ok = false; out.offer_no = null; out.guard = "guard_booked_closed";
    return out;
  }
  if (o.group || out.decision === "skip") return out;
  const stage = String(out.stage || "");
  if (o.confirmUnanswered && !o.visitedDone && !["visited_liked", "visited_no_fit", "negotiating"].includes(stage)) {
    // R50 (Ahmed 18 Nov «ينرسل له موعد ثاني مرة», replaces R68's skip): one «تحب نحدد لك موعد ثاني ؟», then nothing more
    if (o.rebookAsked || o.kind !== "visit") {
      out.reason = short(`(R50) أكدنا عليه موعد الزيارة وما رد${o.rebookAsked ? "، وانسأل «تحب نحدد لك موعد ثاني ؟» مرة وما رد" : ""}: ما يتابع. ${out.reason || ""}`, 300);
      out.decision = "skip"; out.text = null; out.auto_ok = false; out.offer_no = null; out.stage = "booked_no_show"; out.guard = "guard_no_confirm";
      return out;
    }
    const name = String(o.name || "").trim(), she = /(قدرتي|شفتي|تزورين|تشوفين|تحبين)/.test(String(out.text || ""));
    out.decision = "followup"; out.text = `السلام عليكم ${name ? `بخصوص ${name} ` : ""}${she ? "تحبين" : "تحب"} نحدد لك موعد ثاني ؟`;
    out.auto_ok = !!name; out.offer_no = null; out.stage = "booked_no_show"; out.guard = "guard_rebook_once"; out.rebook = name;
    out.reason = short(`(R50) أكدنا عليه موعد الزيارة وما رد وزيارته ما انسجلت: نسأله مرة وحدة «تحب نحدد لك موعد ثاني ؟» وبعدها نوقف. ${out.reason || ""}`, 300);
    return out;
  }
  if (R67_STAGES.includes(stage) && R67_MARKET.test(normAr(String(o.clientSaid || "").split("\n").slice(-3).join(" ")))) {
    out.reason = short(`(R67) آخر كلامه سؤال عام عن السوق يحتاج دراسة، ما يتابع الحين. ${out.reason || ""}`, 300);
    out.decision = "skip"; out.text = null; out.auto_ok = false; out.offer_no = null; out.guard = "guard_market_question";
    return out;
  }
  if (out.decision !== "followup" || !out.text) return out;
  const t = normAr(out.text), i = t.indexOf("عندنا");
  if (o.route === "muscat") {
    const barka = [...new Set((o.barkaAreas || []).flatMap(areaWords))];
    const offers = R66_OFFER.test(t) || o.offerBranch === "barka" || (i >= 0 && areaWords(t.slice(i)).some((w: string) => barka.includes(w)));
    const said = normAr(o.clientSaid);
    if (offers && !(R66_NEAR.test(said) || areaWords(said).some((w: string) => barka.includes(w)))) {
      out.auto_ok = false; out.offer_no = null; out.guard = "guard_barka_offer";
      if ((out.request?.areas || []).length) {
        out.reason = short(`(R66) يبحث في مسقط مو قريب من بركاء، ما نعرض عليه بركاء: ننتظر له شي في مسقط قريب من ميزانيته. ${out.reason || ""}`, 300);
        out.decision = "wait_for_match"; out.text = null;
      } else {
        const subject = String(out.subject || "").replace(/^\s*(بخصوص\s+)?طلبك\s+/, "").replace(/[؟?،,.!]/g, " ").replace(/\s+/g, " ").trim();
        out.text = `السلام عليكم ${subject && subject.length <= 60 && !/[A-Za-z]/.test(subject) ? `بخصوص طلبك ${subject} ` : ""}في أي منطقة تبحث ؟`;
        out.reason = short(`(R66) ما حدد المنطقة اللي يبحث فيها، نسأله عنها قبل ما نعرض بركاء. ${out.reason || ""}`, 300);
      }
      return out;
    }
  }
  if (!Number.isInteger(out.offer_no) && R18_PROJECT.test(t) && figuresOf(out.text).some((n: string) => !R18_ALLOWED.includes(n))) {
    const base = String(o.fallback || "").replace(/\s+/g, " ").trim();
    if (base && !bareText(base) && !figuresOf(base).some((n: string) => !R18_ALLOWED.includes(n))) out.text = base.startsWith("السلام عليكم") ? base : `السلام عليكم ${base}`;
    else { out.decision = "skip"; out.text = null; }
    out.auto_ok = false; out.guard = "guard_project_figure";
    out.reason = short(`(R18) النص كان فيه رقم عن مشروع مو من أرقام أحمد، انشال. ${out.reason || ""}`, 300);
  }
  return out;
}
// R73 (Ahmed's note of 15 Nov 2026 on chat 20318506: «العقل يقرا المحادثه قبل لان راح سأل نفس السؤال … خليها قاعده ثابته»):
// a follow-up never asks a question the client already answered. Ahmed asked «كيف شفت فيلا بركاء الرميس …» by hand, the client
// answered that he got busy and would try these days, and 12 minutes later the automatic «هل قدرت تزور فيلا بركاء الرميس ؟»
// went out (the after-visit prompt told the review to ask it when the client had not visited). Held by code on the chat the
// review read, after it answers:
// (1) the client himself said, on or after the day of the visit, that he did not go (busy, postponed, could not): no visit
//     question is asked. The row becomes R39's question for a missed visit («تحب نحدد لك موعد ثاني ؟»), waits for the office
//     and never goes by itself, also on the after-visit path (R47).
// (2) the office already asked the visit question (the opinion or «قدرت تزور») on or after that day and the client answered:
//     the same question is not asked again (skip).
// (3) any follow-up whose question the office asked in the last three days and the client answered waits for the office.
// Never over an instruction given on that follow-up, never on a message prepared for everyone.
const R73_DID_VISIT_Q = /(قدرت(ي)?|هل)\s*(تزور(ين|ي)?|زرت(ي)?|تشوف(ين|ي)?|شفت(ي)?|تعاين(ين|ي)?|عاينت(ي)?|تمر(ين|ي)?|مريت(ي)?)|(^|\s)زرت(ي)?\s*(ال)?(عقار|بيت|فيلا|شقه|ارض|مكان|موقع)/;
const R73_OPINION_Q = /كيف\s*شفت|انطباعك|كيف\s*لقيت|عجبتك\s*ولا/;
const R73_NOT_VISITED = /(^|\s)(ما|لم|مو|مب)\s*(قدرت|زرت|رحت|سرت|مريت|جيت|تمكنت|لحقت|امداني|مداني|(حصلت|لقيت|صار|حصل)\s*(لي\s*)?(وقت|نصيب|فرصه))|ماقدرت|ا?نشغل(ت|نا)|(^|\s)(مشغول|منشغل)(ين|ه)?(\s|$)|تاجل|اجلنا|اجلت|(^|\s)(لسا|لسه|بعدني|للحين|لين\s*الحين)\s*ما\s*(زرت|رحت|مريت|شفت|جيت)|(^|\s)(ب|ا|بن|ن)?حاول\s*(هذه|هذي|ه)?\s*(ال)?(ايام|يومين|اسبوع)/;
const R73_GREET = /^\s*(السلام عليكم(\s*ورحمه الله(\s*وبركاته)?)?|هلا|مرحبا|اهلا)\s*/;
function chatTurns(chat: unknown) {
  const turns: { day: string; who: string; text: string }[] = [];
  for (const l of String(chat ?? "").split("\n")) {
    const m = l.match(/^\[(\d{4}-\d{2}-\d{2})\] (العميل|المكتب): (.*)$/);
    if (m) turns.push({ day: m[1], who: m[2], text: m[3] }); else if (turns.length) turns[turns.length - 1].text += `\n${l}`;
  }
  return turns;
}
const questionsOf = (t: unknown) => normAr(t).split(/[؟?]/).slice(0, -1).map((q) => String(q.split("\n").pop() || "").replace(R73_GREET, "").replace(/[^ء-يA-Za-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim()).filter((q) => q.length >= 8);
const sameQuestion = (a: string, b: string) => a === b || (a.length >= 12 && b.includes(a)) || (b.length >= 12 && a.includes(b));
function repeatsAnswered(turns: any[], text: unknown, today: string) {
  const mine = questionsOf(text);
  if (!mine.length || !today) return false;
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - 3 * 86400000).toISOString().slice(0, 10);
  return turns.some((x: any, i: number) => x.who === "المكتب" && x.day >= from && turns.slice(i + 1).some((n: any) => n.who === "العميل") && questionsOf(x.text).some((q) => mine.some((m) => sameQuestion(q, m))));
}
// o: { group, kind, chat, visitDay, visitDone, today, name }
function answeredGuard(out: any, o: any) {
  if (o.group || out.decision !== "followup" || !out.text) return out;
  const turns = chatTurns(o.chat), t = normAr(out.text);
  if (o.kind === "visit" && o.visitDay && (R73_OPINION_Q.test(t) || R73_DID_VISIT_Q.test(t))) {
    const since = turns.filter((x) => x.day >= o.visitDay);
    if (!o.visitDone && since.some((x) => x.who === "العميل" && R73_NOT_VISITED.test(normAr(x.text)))) {
      const she = /(قدرتي|شفتي|تزورين|تشوفين)/.test(out.text), name = String(o.name || "").trim();
      out.text = `السلام عليكم ${name ? `بخصوص ${name} ` : ""}${she ? "تحبين" : "تحب"} نحدد لك موعد ثاني ؟`;
      out.auto_ok = false; out.stage = "booked_no_show"; out.guard = "guard_answered_not_visited";
      out.reason = short(`(R73) قال بنفسه إنه ما زار، فما ينسأل عن الزيارة مرة ثانية: السؤال موعد ثاني وينتظر المكتب. ${out.reason || ""}`, 300);
      return out;
    }
    if (since.some((x, i) => x.who === "المكتب" && (R73_OPINION_Q.test(normAr(x.text)) || R73_DID_VISIT_Q.test(normAr(x.text))) && since.slice(i + 1).some((n) => n.who === "العميل"))) {
      out.reason = short(`(R73) انسأل عن الزيارة بعد موعدها وجاوب، ما ينعاد عليه نفس السؤال. ${out.reason || ""}`, 300);
      out.decision = "skip"; out.text = null; out.auto_ok = false; out.offer_no = null; out.guard = "guard_question_answered";
      return out;
    }
  }
  if (repeatsAnswered(turns, out.text, String(o.today || ""))) {
    out.auto_ok = false; out.guard = out.guard || "guard_repeated_question";
    out.reason = short(`(R73) نفس السؤال انسأل له في آخر ثلاث أيام وجاوب عليه: راجعها قبل الإرسال. ${out.reason || ""}`, 300);
  }
  return out;
}
// R83 (audit of the sent follow-ups, 16 Nov 2026; waits for Ahmed's word): on 15 Nov «كيف شفت بيت الحيل الجنوبية …» and «كيف شفت
// فيلا بركاء الرميس …» went by themselves to two clients who had only said «ان شاء الله بكره» / «احاول اليوم المساء او بكره»:
// the visit was recorded at the default 16:00, but neither the location nor the owner's number was ever sent, so they could
// not have gone. A visit question (the opinion or «قدرت تزور») is asked only when the chat shows the place reached the client
// (a map link, a location or a contact card, «تواصل مع صاحب العقار»), the visit is recorded done, or he wrote that he went.
// Otherwise the row becomes R39's question for a missed visit and waits for the office (never by itself).
const R83_PLACE = /maps\.|goo\.gl|\[(contacts|location)\]/;
const R83_WAS_THERE = /(^|\s)(واصل|وصلت|وصلنا|شفت(ه|ها)?|شفنا(ه|ها)?|زرت(ه|ها)?|زرنا(ه|ها)?|دخلت|دخلنا|عاينت|عاينا|مريت|رحت|رحنا)(\s|$)/;
// o: { group, kind, chat, visitDay, visitDone, name }
function placeGuard(out: any, o: any) {
  if (o.group || o.kind !== "visit" || o.visitDone || out.decision !== "followup" || !out.text) return out;
  const t = normAr(out.text);
  if (!(R73_OPINION_Q.test(t) || R73_DID_VISIT_Q.test(t))) return out;
  const turns = chatTurns(o.chat);
  if (!turns.length) return out;
  if (turns.some((x) => x.who === "المكتب" && (R83_PLACE.test(x.text) || R64_OWNER.test(normAr(x.text))))) return out;
  if (turns.some((x) => x.who === "العميل" && (!o.visitDay || x.day >= o.visitDay) && R83_WAS_THERE.test(normAr(x.text)) && !R73_NOT_VISITED.test(normAr(x.text)))) return out;
  const she = /(قدرتي|شفتي|تزورين|تشوفين)/.test(out.text), name = String(o.name || "").trim();
  out.text = `السلام عليكم ${name ? `بخصوص ${name} ` : ""}${she ? "تحبين" : "تحب"} نحدد لك موعد ثاني ؟`;
  out.auto_ok = false; out.stage = "booked_no_show"; out.guard = "guard_place_not_sent";
  out.reason = short(`(R83) ما انرسل له اللوكيشن ولا رقم صاحب العقار، يعني ما زار: ما ينسأل عن رأيه، والسؤال ينتظر المكتب. ${out.reason || ""}`, 300);
  return out;
}
// R47 / R73 / R83: what may go by itself after a visit is the opinion question only. A row the guards marked for the office, a
// client the review read as «حدد زيارة وما جاء», or any other text (15 Nov 17:30: «تحب نحدد لك موعد ثاني ؟» went by itself
// with auto_ok=false) stays on the list for the office.
function heldForOffice(f: any) {
  if (/\((R73|R83)\)/.test(String(f?.review_reason || ""))) return "marked";
  // R50: the one «تحب نحدد لك موعد ثاني ؟» after an unanswered confirmation goes by itself
  if (/\(R50\)/.test(String(f?.review_reason || "")) && f?.auto_ok) return "";
  if (String(f?.client_stage || "") === "booked_no_show") return "no_show";
  const t = String(f?.owner_text || "");
  if (t && !(R73_OPINION_Q.test(normAr(t)) || t === EN_VISIT)) return "not_opinion";
  return "";
}
// R69 (Ahmed 14 Nov 2026): a client who writes to us in English only gets his follow-up in English. Meta's templates are Arabic,
// so nothing goes to him by itself past the 24 hours (auto_ok=false): the office sends from the phone. If the text still came
// out Arabic (the model, or a guard's Arabic wording) a fixed English line goes instead.
const writesEnglish = (clientSaid: unknown) => { const s = String(clientSaid ?? "").replace(/https?:\/\/\S+/g, " "); return /[A-Za-z]{2,}/.test(s) && !/[ء-ي]/.test(s); };
const EN_VISIT = "Hello what did you think of the property after your visit ?", EN_REQUEST = "Hello are you still looking for a property ?";
const EN_REBOOK = "Hello would you like us to set another time for your visit ?";
function languageGuard(out: any, english: boolean, kind: string, group: boolean) {
  if (!english || group || out.decision !== "followup") return out;
  const arabic = !out.text || /[ء-ي]/.test(out.text);
  if (arabic) { out.text = out.guard === "guard_rebook_once" ? EN_REBOOK : kind === "visit" ? EN_VISIT : EN_REQUEST; out.guard = out.guard || "guard_language"; }
  out.auto_ok = false; out.lang = "en";
  out.reason = short(`(R69) العميل يكتب بالإنجليزي: النص بلغته${arabic ? " (النص طلع عربي فانبدل بسطر إنجليزي ثابت)" : ""}، والقالب العربي ما ينرسل له لحاله. ${out.reason || ""}`, 300);
  return out;
}
// What one side wrote in the chat text the review read («[date] العميل: …»), every line of a message with several lines too
// (before 14 Nov only the first line of each message was kept, so a question on a later line was not seen by the guards)
function saidBy(chat: unknown, who: string) {
  const keep: string[] = [];
  let on = false;
  for (const l of String(chat ?? "").split("\n")) {
    const m = l.match(/^\[[^\]]*\] (العميل|المكتب): (.*)$/);
    if (m) { on = m[1] === who; if (on) keep.push(m[2]); } else if (on) keep.push(l);
  }
  return keep.join("\n");
}
// R70: the name question is never part of a follow-up (14 Nov: a text that began with it was cut down to it alone)
const NAME_Q = /(ممكن\s*)?(اسمك|الاسم)\s*الكريم\s*[؟?]?/g;
// R70 / R18: what Ahmed wrote about the projects (knowledge.ts, synced into whatsapp_agent_prompts), read once a minute and
// given to the review only when the chat is about a project, so an unanswered project question is answered from it
let knowledgeCache = { at: 0, text: "" };
async function projectKnowledge() {
  if (Date.now() - knowledgeCache.at < 60000) return knowledgeCache.text;
  const r = await db.from("whatsapp_agent_prompts").select("content").eq("key", "knowledge").maybeSingle();
  knowledgeCache = { at: Date.now(), text: short(r.data?.content, 7000) };
  return knowledgeCache.text;
}
const PROJECT_TALK = /السلطان هيثم|وادي زها|ايكونيك|عايده|اليزن|صبور|المستحقين|المطور|مشروع|تملك|اقامه|مقدم|استثمار|freehold|residen|invest|payment|project/i;

// What the client said he wants goes on his open request, so a matching listing finds him. Staff notes are kept.
async function saveRequest(companyId: string, item: any, wanted: any, reason: string) {
  const now = new Date().toISOString();
  const patch: any = { updated_at: now, next_followup: null, next_action: short(`ننتظر عقار يناسبه: ${reason}`, 300) };
  if (wanted?.areas?.length) { patch.preferred_areas = wanted.areas.slice(0, 6); patch.preferred_area = wanted.areas[0]; }
  if (wanted?.property_types?.length) { patch.property_types = wanted.property_types.slice(0, 4); patch.property_type = wanted.property_types[0]; }
  if (wanted?.budget_max) patch.budget_max = wanted.budget_max;
  if (wanted?.must_haves?.length) patch.must_haves = wanted.must_haves.slice(0, 8);
  const open = await db.from("client_requests").select("id").eq("client_id", item.client_id).eq("status", "active").order("created_at", { ascending: false }).limit(1).maybeSingle();
  const w = open.data
    ? await db.from("client_requests").update(patch).eq("id", open.data.id)
    : await db.from("client_requests").insert({ ...patch, company_id: companyId, client_id: item.client_id, request_type: "buyer", route_key: item.route_key, branch_key: item.route_key, status: "active", source: "whatsapp", created_via: "ai" });
  if (w.error) console.error("[followup-auto] request", w.error.message);
}

async function judge(kind: "visit" | "request", x: any, companyId: string, available: string, instruction = "") {
  // a new voice note still being transcribed: read this client on a later run, so nothing reaches him half read
  // (not when the owner has given an instruction: he has told us what he wants)
  if (x.conversation_id && !instruction) {
    const pending = await db.from("whatsapp_messages").select("id").eq("conversation_id", x.conversation_id).eq("message_type", "audio").is("transcript", null).gte("message_timestamp", new Date(Date.now() - 48 * 3600 * 1000).toISOString()).limit(1);
    if ((pending.data || []).length) throw new Error("voice_note_pending");
  }
  let about = "متابعة طلب: هل لين الحين يبحث";
  let name = "", visitDay = "", visitDone = false;
  if (kind === "visit") {
    const v = await db.from("viewings").select("viewing_date,status,properties(type,area)").eq("id", x.viewing_id).maybeSingle();
    const pr: any = (v.data as any)?.properties;
    name = propertyName(pr);
    visitDay = String(v.data?.viewing_date || "").slice(0, 10); visitDone = v.data?.status === "done";
    about = `متابعة بعد زيارة ${name || "عقار"} يوم ${v.data?.viewing_date || "غير معروف"}. ${v.data?.status === "done" ? "الزيارة تمت" : "ما نعرف هل زار"}.`;
    if (name) about += ` اسم العقار للعميل: ${name}. إذا سؤالك عن الزيارة اسأله عن رأيه في ${name} بالاسم، مثل "كيف شفت ${name} وايش انطباعك عنها ؟" ("عنه" للبيت والمبنى والمحل). ممنوع سؤال عام مثل "قدرت تشوف العقار ؟" أو "شفت العقار ؟" أو "بخصوص الزيارة"، وممنوع "كيف لقيت" (تنفهم «لقيتوا مكانها ؟»، R29).`;
    if (x.after_visit) about += " هذي متابعة بعد موعد الزيارة بساعة ونص، وهذا أهم وقت للبيع (R47، أحمد 14 نوفمبر: بدون استثناء). قرارك followup واسأله عن رأيه في العقار بالاسم، حتى لو أحمد أو الموظفة كتبوا له أو كلمنا بعد الزيارة في شي ثاني. skip بس في ثلاث حالات: قال رأيه في العقار بنفسه بعد الزيارة، أو العقار انباع أو انحجز أو انسحب (R44، R40)، أو في تفاوض أو صفقة شغالة مع أحمد. اقرأ المحادثة أول (R73، أحمد 15 نوفمبر): إذا العميل قال بنفسه بعد الموعد إنه ما زار (انشغل، أجّل، ألغى، ما قدر) لا تسأله هل قدر يزور ولا عن رأيه، هو جاوب: اكتب \"تحب نحدد لك موعد ثاني ؟\" بالاسم و auto_ok=false. وإذا المكتب سأله عن رأيه أو عن الزيارة بعد الموعد وجاوب: skip، لا تعيد نفس السؤال.";
  }
  const fixed = kind === "visit" ? String(x.body || "") : (x.messages || []).join(" ");
  // R39: a message prepared for everyone who asked about one property is read against each client's chat and file too.
  // Its wording is Ahmed's and stays; the review only says whether it fits this client.
  // audit #22 / SQL132-133: a kept sold notice goes out by itself (inside the window as text, outside as its template); Ahmed
  // does not see it first, so this review is the last check
  if (kind === "request" && x.kind === "property_sold") about = `رسالة جماعية لكل من سأل عن عقار انحجز أو انباع (${short(x.summary, 150) || "عقار"}). نصها ثابت من أحمد وما يتغير: "${fixed}". إذا قررت followup الرسالة تنرسل لحالها على طول (SQL132/133، أحمد 18 نوفمبر: «إيوا، تلقائي») بدون ما يشوفها أحمد، فقرارك هو آخر حاجز. قرارك followup إذا الرسالة تناسب وضع هذا العميل (واكتب text نفس النص)، و skip إذا ما تناسبه: اشترى أو حجز هو نفسه، حصل، قال ما يبغى، زار وقال ما ناسبه، موضوعه انتهى، مو عميل يبحث، أو في تفاوض. auto_ok=false.`;
  if (kind === "request" && x.kind === "new_listing") about = `رسالة جماعية عن عقار جديد نزل ممكن يناسب طلبه (${short(x.summary, 150) || "طلبه"}). نصها ثابت من أحمد وما يتغير: "${fixed}". إذا قررت followup الرسالة تنرسل لحالها على طول (SQL166، أحمد 27 نوفمبر: «على طول توصل له رسالة») بدون ما يشوفها أحمد، فقرارك هو آخر حاجز. قرارك followup إذا لين الحين يبحث والعقار يناسب اللي قاله (المنطقة والنوع والميزانية وعدد الغرف لو ذكرها) (واكتب text نفس النص)، و skip إذا ما يناسبه: حصل أو اشترى، قال ما يبغى، رفض نفس المنطقة أو نفس العقار قبل، موضوعه انتهى، مو عميل يبحث، أو في تفاوض. auto_ok=false.`;
  const out = await review(x, companyId, available, fixed, about, instruction, x.owner_text || fixed);
  // R55: the short-rent guard, before anything else reads the decision
  const clientSaid = String(out.client_said || "");
  delete out.client_said;
  if (!instruction && !(kind === "request" && ["property_sold", "new_listing"].includes(String(x.kind)))) {
    const subject = String(out.subject || "").replace(/^\s*(بخصوص\s+)?طلبك\s+/, "").replace(/[؟?،,.!]/g, " ").replace(/\s+/g, " ").trim();
    const fallback = kind === "request" && subject && subject.length <= 60 && !/[A-Za-z]/.test(subject) ? `بخصوص طلبك ${subject} لين الحين تبحث ؟` : fixed;
    shortRentGuard(out, clientSaid, (await availableList(companyId)).shortRent, fallback);
  }
  // R60 / R63 / R64: the notes guard (a message prepared for everyone is read for R60 too; never over an instruction)
  const officeSaid = String(out.office_said || "");
  delete out.office_said;
  const chatRead = String(out.chat_read || ""), todayRead = String(out.today_read || "");
  delete out.chat_read; delete out.today_read;
  if (!instruction) {
    const group = kind === "request" && ["property_sold", "new_listing"].includes(String(x.kind));
    let refusedAreas: string[] = [], visitedDone = false;
    if (out.decision !== "skip" && x.client_id) {
      const vr = await db.from("viewings").select("status,liked,client_feedback,rejection_reason,outcome_note,properties(area)").eq("company_id", companyId).eq("client_id", x.client_id).eq("archived", false).order("viewing_date", { ascending: false }).limit(8);
      refusedAreas = out.decision === "followup" ? (vr.data || []).filter(refusedPlace).map((v: any) => String(v.properties?.area || "")).filter(Boolean) : [];
      visitedDone = (vr.data || []).some((v: any) => v.status === "done");
    }
    const l = await availableList(companyId);
    const sameList = Number.isInteger(out.offer_no) && out.offer_no > 0 && l.text === available;
    const offerLabel = sameList ? l.labels[out.offer_no - 1] || "" : "";
    const offerBranch = sameList ? l.branches[out.offer_no - 1] || "" : "";
    const subj = String(out.subject || "").replace(/^\s*(بخصوص\s+)?طلبك\s+/, "").replace(/[؟?،,.!]/g, " ").replace(/\s+/g, " ").trim();
    const fallback = kind === "request" && subj && subj.length <= 60 && !/[A-Za-z]/.test(subj) ? `بخصوص طلبك ${subj} لين الحين تبحث ؟` : fixed;
    notesGuard(out, group, clientSaid, officeSaid, refusedAreas, offerLabel, kind === "request" && subj && subj.length <= 60 && !/[A-Za-z]/.test(subj) ? `بخصوص طلبك ${subj} لين الحين تبحث ؟` : fixed);
    // R66, R67, R68 and R18 in a follow-up (the notes of the evening of 14 Nov)
    eveningGuard(out, { group, route: String(x.route_key || ""), clientSaid, confirmUnanswered: !!out.confirm_unanswered, rebookAsked: !!out.rebook_asked, kind, name, visitedDone, offerBranch, barkaAreas: l.barkaAreas, fallback, bookedClosed: !!out.booked_closed });
    // R73: a question the client already answered is not asked again (the note of 15 Nov)
    answeredGuard(out, { group, kind, chat: chatRead, visitDay, visitDone, today: todayRead, name });
    // R83: no visit question when the place never reached the client
    placeGuard(out, { group, kind, chat: chatRead, visitDay, visitDone, name });
  }
  const english = !!out.english;
  delete out.english; delete out.confirm_unanswered; delete out.rebook_asked; delete out.booked_closed;
  if (kind === "visit" && !english) out.text = namedVisitQuestion(out.text, name);
  // R39: a client who already gave his opinion is never asked the step-1 opinion question again by the fixed template
  if (kind === "visit" && Number(x.step) === 1 && ["visited_liked", "visited_no_fit"].includes(String(out.stage))) out.auto_ok = false;
  // R39: the offered property is taken from the very list the review read (same snapshot), by its number
  out.offer_label = "";
  if (Number.isInteger(out.offer_no) && out.offer_no > 0) { const l = await availableList(companyId); if (l.text === available) out.offer_label = l.labels[out.offer_no - 1] || ""; }
  // R36: a step-1 follow-up on a test wording asks the same opinion question in that wording (his instruction still wins)
  if (kind === "visit" && Number(x.step) === 1 && !instruction && !english) out.text = variantVisitQuestion(out.text, name, await variantFor(companyId, "visit_step1", x.variant_label));
  // R69: an English-writing client gets his text in English and nothing goes to him by itself (never over an instruction)
  if (!instruction) languageGuard(out, english, kind, kind === "request" && ["property_sold", "new_listing"].includes(String(x.kind)));
  return out;
}

// R36 (Ahmed 11 Nov 2026, SQL93): comparison of follow-up wordings. A row carries variant_label. «A» (or no label) is today's
// wording and nothing here changes for it: no read, no rewrite. Another letter is a wording Ahmed wrote and approved on the
// screen, whose template Meta approved as UTILITY on both numbers; it is read from whatsapp_followup_variants (one minute cache).
const variantCache = new Map<string, { at: number; v: any }>();
async function variantFor(companyId: string, kind: "visit_step1" | "request_followup", label: unknown) {
  const l = String(label || "");
  if (!l || l === "A") return null;
  const k = `${companyId}|${kind}|${l}`, hit = variantCache.get(k);
  if (hit && Date.now() - hit.at < 60000) return hit.v;
  const r = await db.from("whatsapp_followup_variants").select("label,text,template_name").eq("company_id", companyId).eq("kind", kind).eq("label", l).in("status", ["testing", "winner"]).maybeSingle();
  variantCache.set(k, { at: Date.now(), v: r.data || null });
  return r.data || null;
}
const oneLine = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim();
// today's after-visit opinion question (R29), as namedVisitQuestion or the review writes it
const OPINION_Q = /كيف\s+شفت(ي)?\s.*انطباعك/;
function variantVisitQuestion(text: string | null, name: string, v: any) {
  if (!v || !text || !(OPINION_Q.test(text) || GENERIC_VISIT_Q.test(text))) return text;
  return oneLine(String(v.text).replace("{العقار}", name || "العقار"));
}
// Is this text the wording itself, with any property or subject in its place ? A text the review wrote for one client is not.
function isVariantText(text: unknown, wording: unknown, word: string) {
  const quote = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^${quote(oneLine(wording)).replace(quote(word), ".+")}$`).test(oneLine(text));
}
// Which wording really went, for the results. undefined = the row is not part of the comparison, leave its label alone.
// A template is its row's wording. Free text counts only when it is that wording; otherwise the label is cleared.
async function sentVisitLabel(f: any, service: boolean, body: string) {
  if (Number(f.step) !== 1 || !f.variant_label) return undefined;
  if (!service) return f.variant_label;
  if (f.variant_label === "A") return OPINION_Q.test(body) || oneLine(body) === oneLine(f.body) ? "A" : null;
  const v = await variantFor(f.company_id, "visit_step1", f.variant_label);
  return v && isVariantText(body, v.text, "{العقار}") ? f.variant_label : null;
}
// The subject the review found goes into a request follow-up on a test wording: its own lines and template variable.
async function variantSubject(id: string, subject: string) {
  const r = await db.from("whatsapp_outreach_queue").select("company_id,variant_label,template_name").eq("id", id).maybeSingle();
  const v = r.data ? await variantFor(r.data.company_id, "request_followup", r.data.variant_label) : null;
  if (!v || v.template_name !== r.data?.template_name) return;
  await db.from("whatsapp_outreach_queue").update({ template_params: [subject], messages: String(v.text).replace("{الموضوع}", subject).split("\n").map(oneLine).filter(Boolean) })
    .eq("id", id).eq("status", "pending").eq("variant_label", v.label);
}

// The property as the client knows it: type and area ("فيلا الرميس"). The title is internal (owner names, numbers).
function propertyName(pr: any) {
  const area = String(pr?.area || "").trim();
  return area ? `${typeAr(pr?.type)} ${area}` : "";
}
// Owner's rule 6 Nov: after a recorded visit the client is asked his opinion of the property by name, never a generic
// "قدرت تشوف العقار ؟" / "بخصوص الزيارة". If the review still wrote one, it becomes the opinion question below.
// R29 (Ahmed 11 Nov): «كيف لقيتي فيلا الشخاخيط ؟» was read as «did you find the place ?» («ايوه لقيناها») and the agent said
// «مبروك». The question asks the opinion in plain words; Ahmed's wording (11 Nov, later): «السلام عليكم كيف شفت(ي) <name>
// وايش انطباعك عنها ؟» («عنه» for a house, building, shop...). Any «كيف لقيت» or the first wording («عجبتك ولا ما ناسبتك») becomes it.
const GENERIC_VISIT_Q = /(تشوف|تشوفين|تشوفي|شفت|شفتي)\s+العقار|بخصوص\s+الزيارة|كيف\s+لقيت(ي|وا|و)?|عجبتك\s+ولا\s+ما\s+ناسبتك/;
function namedVisitQuestion(text: string | null, name: string) {
  if (!text || !GENERIC_VISIT_Q.test(text)) return text;
  const she = /(قدرتي|شفتي|تشوفين|تشوفي|لقيتي)/.test(text);
  // no property name: keep the text, only «كيف لقيت» becomes «كيف شفت» with the impression question
  if (!name) return /كيف\s+لقيت/.test(text) ? text.replace(/كيف\s+لقيت(ي|وا|و)?/, (_m, s) => "كيف شفت" + (s === "ي" ? "ي" : "")).replace(/\s*؟?\s*$/, " وايش انطباعك عنه ؟") : text;
  const him = /^(بيت|منزل|مبنى|محل|مكتب|مستودع|مخزن|معرض)(\s|$)/.test(name);
  return `السلام عليكم كيف شفت${she ? "ي" : ""} ${name} وايش انطباعك ${him ? "عنه" : "عنها"} ؟`;
}

async function reviewOne(kind: "visit" | "request", x: any, companyId: string, available: string) {
  return applyDecision(kind, x, companyId, await judge(kind, x, companyId, available));
}

// R39 (Ahmed 12 Nov 2026): outside the 24 hours a request follow-up goes as the template that fits where the client stands,
// as Ahmed chose by hand for the 35 Rizwan clients on 12 Nov. Only rows on today's template or on one of these (never the
// financing follow-up, never a test wording of R36), and only when the template is approved on the client's number; whether
// it may go by itself is still the UTILITY rule of the sender. null = today's template «بخصوص طلبك … لين الحين تبحث ؟».
const STAGE_TEMPLATES = ["request_followup_ar_v2", "visit_followup_1_ar_v1", "visit_followup_1_ar_v2", "visit_missed_rebook_ar_v1", "request_offer_match_ar_v1"];
async function stageTemplate(x: any, companyId: string, out: any, subject: string) {
  if (x.kind && x.kind !== "request_followup") return null;
  if (x.template_name && !STAGE_TEMPLATES.includes(String(x.template_name))) return null;
  const approved = async (name: string) => {
    const r = await db.from("whatsapp_template_registry").select("status").eq("company_id", companyId).eq("route_key", x.route_key).eq("template_name", name).maybeSingle();
    return String(r.data?.status || "").toUpperCase() === "APPROVED";
  };
  const stage = String(out.stage || "");
  if (stage === "visited_not_asked") {
    const [t, tx] = await Promise.all([db.rpc("crm_visit_followup_template", { p_step: 1, p_route: x.route_key }), db.rpc("crm_visit_followup_text", { p_step: 1, p_route: x.route_key })]);
    const name = String(t.data || ""), text = String(tx.data || "");
    if (!t.error && !tx.error && name && text && await approved(name)) return { step: "visit_impression", template_name: name, template_params: [], messages: [text] };
    return null;
  }
  if (stage === "booked_no_show" && subject && await approved("visit_missed_rebook_ar_v1"))
    return { step: "missed_visit", template_name: "visit_missed_rebook_ar_v1", template_params: [subject], messages: [`بخصوص موعد زيارتك ${subject}`, "تحب نحدد لك موعد ثاني ؟"] };
  const offer = String(out.offer_label || "");
  if (offer && subject && ["visited_no_fit", "budget_lower", "other_area"].includes(stage) && await approved("request_offer_match_ar_v1"))
    return { step: "offer_available", template_name: "request_offer_match_ar_v1", template_params: [subject, offer], messages: [`بخصوص طلبك ${subject}`, `عندنا ${offer} تحب ارسلك تفاصيله ؟`] };
  return null;
}

// Writes the review's decision. With the owner's instruction the instruction is kept on the row and the day's wait
// (reviewed_at) does not move. Returns "kept", "waiting_match", "removed", or "not_pending" when it was sent or changed meanwhile.
async function applyDecision(kind: "visit" | "request", x: any, companyId: string, out: any, instruction = "") {
  const now = new Date().toISOString();
  const table = kind === "visit" ? "whatsapp_visit_followups" : "whatsapp_outreach_queue";
  const openStatus = kind === "visit" ? "awaiting_approval" : "pending";
  // R39: where the client stands goes in front of the reason Ahmed reads on his list, and on the row (client_stage)
  const stage = STAGE_AR[String(out.stage)] ? String(out.stage) : null;
  const reason = short(`${stage && stage !== "unclear" ? `[${STAGE_AR[stage]}] ` : ""}${out.reason}`, 300);
  const extra: any = instruction ? { owner_instruction: short(instruction, 1000), instructed_at: now, client_stage: stage } : { reviewed_at: now, client_stage: stage };
  // a message prepared for everyone (sold notice, new listing): its wording is Ahmed's, so a kept row only gets the reason
  const mass = kind === "request" && ["property_sold", "new_listing"].includes(String(x.kind));
  if (mass && out.decision === "followup") {
    const w = await db.from(table).update({ review_reason: reason, auto_ok: false, ...extra }).eq("id", x.id).eq("status", openStatus).select("id");
    return (w.data || []).length ? "kept" : "not_pending";
  }
  if (out.decision === "followup" && out.text) {
    // R50: outside the 24 hours the one rebook question goes as its own UTILITY template, not the visit step's
    const rebook = kind === "visit" && out.guard === "guard_rebook_once" && out.rebook ? { template_name: REBOOK_TPL, body: rebookBody(String(out.rebook)), variant_label: null } : {};
    const w = await db.from(table).update({ owner_text: short(out.text, 500), review_reason: reason, auto_ok: !!out.auto_ok, ...rebook, ...extra }).eq("id", x.id).eq("status", openStatus).select("id");
    // R35 (12 Nov): past 24 hours the template «بخصوص طلبك {1} لين الحين تبحث ؟» goes, so {1} is what the client really asked about
    const subject = String(out.subject || "").replace(/^\s*(بخصوص\s+)?طلبك\s+/, "").replace(/[؟?،,.!]/g, " ").replace(/\s+/g, " ").trim();
    const subjectOk = !!subject && subject.length <= 60 && !/[A-Za-z]/.test(subject);
    // R39 (12 Nov): past 24 hours the template follows where the client stands (asked his opinion after a visit, offered a new
    // time for a missed visit, offered the available property that fits), when that template is approved on his number
    const staged = kind === "request" && (w.data || []).length ? await stageTemplate(x, companyId, out, subjectOk ? subject : "") : null;
    if (staged) {
      const s = await db.from(table).update({ ...staged, variant_label: null }).eq("id", x.id).eq("status", openStatus).in("template_name", STAGE_TEMPLATES).select("id");
      if (s.error) console.error("[followup-auto] stage template", s.error.message);
    } else if (kind === "request" && (w.data || []).length && subjectOk) {
      // a row that was on a stage template and no longer is goes back to today's template first
      if (x.template_name && x.template_name !== "request_followup_ar_v2" && STAGE_TEMPLATES.includes(String(x.template_name))) await db.from(table).update({ template_name: "request_followup_ar_v2", step: "still_searching" }).eq("id", x.id).eq("status", openStatus).eq("template_name", x.template_name);
      const a = await db.from(table).update({ template_params: [subject], messages: [`بخصوص طلبك ${subject}`, "لين الحين تبحث ؟"] }).eq("id", x.id).eq("status", openStatus).eq("template_name", "request_followup_ar_v2").select("id");
      // R36: not on today's template. If it is on a test wording, the subject goes into that wording instead.
      if (!a.error && !(a.data || []).length) await variantSubject(x.id, subject);
    }
    return (w.data || []).length ? "kept" : "not_pending";
  }
  // removed from the list; the reason stays on the record
  const w = kind === "visit"
    ? await db.from(table).update({ status: "stopped", error: `review_${out.decision}`, review_reason: reason, updated_at: now, ...extra, reviewed_at: instruction ? (x.reviewed_at || now) : now }).eq("id", x.id).eq("status", openStatus).select("id")
    : await db.from(table).update({ status: "skipped", reason: `review_${out.decision}`, review_reason: reason, ...extra, reviewed_at: instruction ? (x.reviewed_at || now) : now }).eq("id", x.id).eq("status", openStatus).select("id");
  if (!(w.data || []).length) return "not_pending";
  if (out.decision === "wait_for_match") { await saveRequest(companyId, x, out.request, reason); return "waiting_match"; }
  // (a sold notice or a new listing that does not fit this client says nothing about his request's own follow-up)
  if (kind === "request" && x.request_id && !mass) await db.from("client_requests").update({ next_followup: null, next_action: short(`ما يحتاج متابعة: ${reason}`, 300) }).eq("id", x.request_id);
  return "removed";
}

// The available list the review reads. R39: every line carries a number («[3]») the review returns in offer_no, so an offer
// outside the 24 hours names a property that really is on the list (labels[n - 1]), never one the model made up.
let availableCache = { at: 0, company: "", text: "", labels: [] as string[], branches: [] as string[], barkaAreas: [] as string[], shortRent: false };
// R55: the allowed rent terms, in the reply agent's words, so the review knows a short rent is not on the list
const RENT_TERMS: Record<string, string> = { daily: "يومي", weekly: "أسبوعي", monthly: "شهري", "3m": "3 شهور", "6m": "6 شهور", yearly: "سنة" };
const rentTerms = (p: any) => p.listing_purpose === "rent" && (p.rental_terms || []).length ? ` | مدة الإيجار المسموحة: ${(p.rental_terms as string[]).map((t) => RENT_TERMS[t] || t).join(" او ")}` : "";
// a rent that takes a day or a week; a rest house, chalet or farm for rent with no terms written counts too (not known = not refused)
const takesShortRent = (p: any) => p.listing_purpose === "rent" && ((p.rental_terms || []).some((t: string) => t === "daily" || t === "weekly") || (!(p.rental_terms || []).length && ["resthouse", "chalet", "farm"].includes(String(p.type || "").toLowerCase())));
const priceShort = (p: unknown) => { const n = Number(p || 0); return n >= 1000 ? `${String(Math.round(n / 100) / 10)} الف` : `${n} ريال`; };
async function availableList(companyId: string) {
  if (availableCache.company === companyId && Date.now() - availableCache.at < 60000) return availableCache;
  const props = await db.from("properties").select("type,area,price,bedrooms,listing_purpose,public_details,rented_units,rental_terms,branch_key").eq("company_id", companyId).eq("status", "available").eq("archived", false).order("area").order("price").order("id");
  const rows = props.data || [];
  const text = rows.map((p: any, i: number) => `- [${i + 1}] ${typeAr(p.type)} ${p.listing_purpose === "rent" ? "للإيجار" : "للبيع"} في ${p.area} بـ ${Number(p.price || 0).toLocaleString("en-US")} ${p.bedrooms ? `${p.bedrooms} غرف` : ""}${rentTerms(p)}${p.rented_units ? ` | المؤجر حالياً: ${short(p.rented_units, 200)}` : ""}${p.public_details ? ` | التفاصيل: ${short(p.public_details, 700).replace(/\n+/g, " / ")}` : ""}`).join("\n");
  const labels = rows.map((p: any) => `${typeAr(p.type)}${p.listing_purpose === "rent" ? " للإيجار" : ""} في ${p.area} بـ ${priceShort(p.price)}`.replace(/\s+/g, " ").trim());
  // R66: which branch each listed property belongs to, and the areas of the Barka ones
  availableCache = { at: Date.now(), company: companyId, text, labels, branches: rows.map((p: any) => String(p.branch_key || "")), barkaAreas: [...new Set(rows.filter((p: any) => p.branch_key === "barka").map((p: any) => String(p.area || "")).filter(Boolean))], shortRent: rows.some(takesShortRent) };
  return availableCache;
}
async function availableText(companyId: string) {
  return (await availableList(companyId)).text;
}

// Reads what is on the list again under the current rules and returns the decisions. Writes nothing.
// Follow-ups the owner decided himself (they carry a reason) are left out.
async function preview(companyId: string, offset: number) {
  const f = await db.from("whatsapp_visit_followups").select("id,client_id,route_key,conversation_id,viewing_id,step,body,variant_label").eq("company_id", companyId).eq("status", "awaiting_approval").not("reviewed_at", "is", null).order("id");
  const q = await db.from("whatsapp_outreach_queue").select("id,client_id,route_key,conversation_id,request_id,messages").eq("company_id", companyId).eq("status", "pending").eq("kind", "request_followup").eq("dry_run", false).is("reason", null).not("reviewed_at", "is", null).order("id");
  const all: ["visit" | "request", any][] = [...(f.data || []).map((x: any) => ["visit", x] as ["visit", any]), ...(q.data || []).map((x: any) => ["request", x] as ["request", any])];
  const jobs = all.slice(offset, offset + REVIEWS_PER_RUN);
  const names = await db.from("clients").select("id,name").in("id", jobs.map(([, x]) => x.client_id));
  const nameOf = new Map((names.data || []).map((c: any) => [c.id, c.name]));
  const available = await availableText(companyId);
  const items: any[] = [];
  for (let i = 0; i < jobs.length; i += REVIEWS_AT_ONCE) {
    await Promise.all(jobs.slice(i, i + REVIEWS_AT_ONCE).map(async ([kind, x]) => {
      try { const r = await judge(kind, x, companyId, available); items.push({ kind, id: x.id, client: nameOf.get(x.client_id), route: x.route_key, decision: r.decision, guard: r.guard || null, stage: r.stage, offer: r.offer_label || null, subject: r.subject, auto_ok: !!r.auto_ok, reason: short(r.reason, 200), text: r.text, request: r.request }); }
      catch (e) { items.push({ kind, id: x.id, client: nameOf.get(x.client_id), error: String((e as any)?.message || e) }); }
    }));
  }
  return { total: all.length, offset, items };
}

// R1/R3 at preparation too (Ahmed 12 Nov): a follow-up of a chat that is in a negotiation with Ahmed (تفاوض / مشتري جاد /
// دراسة سعر) or muted is not read, so it is not on any list until the chat is handed back. A chat someone typed in by hand
// is read as before (the office sees it on the list) and every send still refuses it (chatHeld). An error counts as held.
async function negotiationHold(conversationId: string) {
  const r = await db.rpc("crm_chat_hold", { p_conversation: conversationId });
  return r.error ? true : ["negotiation", "muted"].includes(String(r.data || ""));
}
async function notInNegotiation(rows: any[], max: number, out: Record<string, number>) {
  const keep: any[] = [];
  for (const r of rows) {
    if (keep.length >= max) break;
    if (r.conversation_id && await negotiationHold(r.conversation_id)) { out.review_held = (out.review_held || 0) + 1; continue; }
    // R46: an investor's follow-up is not read until 12 Feb 2027 (no model call); it is held, never closed here. A message
    // prepared for everyone (sold notice, new listing) is not a follow-up.
    const followup = !r.kind || r.kind === "request_followup";
    if (followup && await investorPaused(r.client_id, r.conversation_id || null, r.route_key, rowText(r))) { out.review_held_investor = (out.review_held_investor || 0) + 1; continue; }
    keep.push(r);
  }
  return keep;
}
async function reviewAll(companyId: string, out: Record<string, number>) {
  const fAll = await db.from("whatsapp_visit_followups").select("id,client_id,route_key,conversation_id,viewing_id,step,body,variant_label").eq("company_id", companyId).eq("status", "awaiting_approval").is("reviewed_at", null).order("created_at").limit(REVIEWS_PER_RUN * 4);
  const f = { data: await notInNegotiation(fAll.data || [], REVIEWS_PER_RUN, out) };
  const left = REVIEWS_PER_RUN - (f.data || []).length;
  // R39: the messages prepared for everyone (sold notice, new listing) are read against each client's chat and file as well
  const qAll = left > 0 ? await db.from("whatsapp_outreach_queue").select("id,client_id,route_key,conversation_id,request_id,messages,kind,summary,template_name,step").eq("company_id", companyId).eq("status", "pending").in("kind", ["request_followup", "property_sold", "new_listing"]).eq("dry_run", false).is("reviewed_at", null).order("created_at").limit(left * 4) : { data: [] as any[] };
  const q = { data: left > 0 ? await notInNegotiation((qAll as any).data || [], left, out) : [] as any[] };
  const jobs: ["visit" | "request", any][] = [...(f.data || []).map((x: any) => ["visit", x] as ["visit", any]), ...((q as any).data || []).map((x: any) => ["request", x] as ["request", any])];
  if (!jobs.length) return;
  const available = await availableText(companyId);
  for (let i = 0; i < jobs.length; i += REVIEWS_AT_ONCE) {
    await Promise.all(jobs.slice(i, i + REVIEWS_AT_ONCE).map(async ([kind, x]) => {
      try { const r = await reviewOne(kind, x, companyId, available); out[r] = (out[r] || 0) + 1; }
      catch (e) { out.review_failed = (out.review_failed || 0) + 1; console.error("[followup-auto] review", String((e as any)?.message || e)); }
    }));
  }
}

// Free text only: if the window closed meanwhile it stays on the daily list and no template goes.
async function afterVisit(companyId: string, numbers: string[], out: Record<string, number>) {
  const q = await db.rpc("crm_queue_fast_visit_followups", { p_limit: AFTER_VISIT_PER_RUN });
  if (q.error) { console.error("[followup-auto] after visit", q.error.message); return; }
  const ids: string[] = (q.data || []);
  if (!ids.length) return;
  const available = await availableText(companyId);
  for (const id of ids) {
    try {
      const x = await db.from("whatsapp_visit_followups").select("*").eq("id", id).single();
      if (x.error || x.data.company_id !== companyId) continue;
      const r = await reviewOne("visit", { ...x.data, after_visit: true }, companyId, available);
      const k = `after_visit_${r}`; out[k] = (out[k] || 0) + 1;
      if (r !== "kept") continue;
      const f = await db.from("whatsapp_visit_followups").select("*").eq("id", id).single();
      // R73: the client already answered about this visit, so the row waits for the office and nothing goes by itself
      if (/\(R73\)/.test(String(f.data?.review_reason || ""))) { out.after_visit_held_answered = (out.after_visit_held_answered || 0) + 1; continue; }
      { const why = heldForOffice(f.data); if (why) { const kh = `after_visit_held_${why}`; out[kh] = (out[kh] || 0) + 1; continue; } }
      const s = await sendOne(f.data, numbers, "after_visit");
      const k2 = `after_visit_${s}`; out[k2] = (out[k2] || 0) + 1;
    } catch (e) { out.after_visit_failed = (out.after_visit_failed || 0) + 1; console.error("[followup-auto] after visit", String((e as any)?.message || e)); }
  }
}

// An unread voice note among the last messages: the text may miss what was said, so it waits for him.
async function unreadVoiceNearEnd(conversationId: string) {
  const r = await db.from("whatsapp_messages").select("message_type,transcript").eq("conversation_id", conversationId).order("message_timestamp", { ascending: false }).limit(8);
  return (r.data || []).some((m: any) => m.message_type === "audio" && !m.transcript);
}
// R1/R3 (Ahmed 8 Nov, docs/agent-rules.md): no follow-up to a chat Ahmed took (typed in it and has not handed it back)
// or that is in a negotiation with him. Same answer as the reply agent: crm_chat_hold(). Fails closed.
async function chatHeld(conversationId: string) {
  const r = await db.rpc("crm_chat_hold", { p_conversation: conversationId });
  return r.error ? true : !!r.data;
}
// R40 (Ahmed 18 Nov «نوقفها كلها»): no follow-up of any kind about a property that is gone. Same test as
// crm_repair_private.property_is_gone (SQL134): sold, reserved, withdrawn or archived. Such a row is held, never sent; the SQL
// that prepares follow-ups (SQL136) no longer prepares one. An error counts as gone.
const propertyGone = (p: any) => ["sold", "reserved", "withdrawn", "not_available"].includes(String(p?.status || "")) || p?.archived === true;
// R40 (Ahmed's notes 22 Nov): the property the reply agent last named in this chat (its drafts' analysis.property_id), with its
// status, so a request follow-up is not about a property that is gone. null when none was named or on an error.
async function talkedProperty(conversationId: string | null) {
  if (!conversationId) return null;
  const d = await db.from("whatsapp_reply_drafts").select("analysis").eq("conversation_id", conversationId).not("analysis->>property_id", "is", null)
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  const id = String((d.data as any)?.analysis?.property_id || "");
  if (d.error || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const p = await db.from("properties").select("id,title,type,area,price,status,archived").eq("id", id).maybeSingle();
  if (p.error || !p.data) return null;
  const gone = propertyGone(p.data);
  const st = p.data.status === "sold" ? "انباع" : p.data.status === "reserved" ? "انحجز" : gone ? "ما عاد متوفر" : "متوفر";
  return { gone, line: `${propertyName(p.data) || typeAr(p.data.type)}${p.data.price ? ` بـ ${Number(p.data.price).toLocaleString("en-US")}` : ""} (${st})` };
}
async function visitPropertyGone(viewingId: string | null) {
  if (!viewingId) return false;
  const v = await db.from("viewings").select("property_id,properties(status,archived)").eq("id", viewingId).maybeSingle();
  if (v.error) return true;
  return !!(v.data as any)?.properties && propertyGone((v.data as any).properties);
}
// R46 (Ahmed 18 Nov «نوقف متابعات المستثمرين»): no follow-up of ours to an investor (SQL91's investor lane) until 12 Feb 2027;
// booked meetings and their confirmation stay. crm_followup_investor_paused (SQL136). Such a row is held, never sent or closed.
// An error counts as paused.
async function investorPaused(clientId: string, conversationId: string | null, routeKey: string | null, text: string) {
  const r = await db.rpc("crm_followup_investor_paused", { p_client: clientId, p_conversation: conversationId, p_route: routeKey, p_text: short(text, 2000) });
  return r.error ? true : r.data === true;
}
const rowText = (x: any) => `${x?.review_reason || ""} ${x?.owner_text || ""} ${x?.body || ""} ${Array.isArray(x?.messages) ? x.messages.join(" ") : ""}`;
// R50 (Ahmed 18 Nov «ينرسل له موعد ثاني مرة»): the one «تحب نحدد لك موعد ثاني ؟» after an unanswered visit confirmation. Outside
// the 24 hours it goes as the UTILITY template visit_missed_rebook_ar_v1 ({{1}} = the property), its body kept on the row.
const REBOOK_TPL = "visit_missed_rebook_ar_v1";
// decision 74 (SQL140): step 3 on Muscat, once Meta approved it there as UTILITY; its one variable is the visit day «15 أكتوبر»
const STEP3_V3_TPL = "visit_followup_3_ar_v3";
const AR_MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const arDayMonth = (d: unknown) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d ?? "")); return m ? `${Number(m[3])} ${AR_MONTHS[Number(m[2]) - 1]}` : ""; };
const rebookBody = (name: string) => `بخصوص موعد زيارتك ${name}\nتحب نحدد لك موعد ثاني ؟`;
const rebookParam = (body: unknown) => String(body ?? "").split("\n")[0].replace(/^بخصوص موعد زيارتك\s*/, "").trim();
// R37 / R47: what may go to a chat a person typed in (no handoff) is the after-visit opinion question only
const isOpinionRow = (f: any) => !/\(R50\)/.test(String(f?.review_reason || "")) && (R73_OPINION_Q.test(normAr(f?.owner_text || f?.body || "")) || String(f?.owner_text || "") === EN_VISIT);

async function lastInbound(conversationId: string) {
  const r = await db.from("whatsapp_messages").select("message_timestamp").eq("conversation_id", conversationId).eq("direction", "inbound").order("message_timestamp", { ascending: false }).limit(1).maybeSingle();
  return r.data?.message_timestamp ? new Date(r.data.message_timestamp).getTime() : 0;
}

// Follow-ups on his list whose window is still open: the AI sends the review's text now, free. Request follow-ups too.
async function sendInWindow(companyId: string, numbers: string[], out: Record<string, number>) {
  const since = new Date(Date.now() - WINDOW_MS + 10 * 60000).toISOString();
  const open = await db.from("whatsapp_conversations").select("id").eq("company_id", companyId).in("route_key", ["barka", "muscat"]).gte("last_inbound_at", since).limit(200);
  const ids = (open.data || []).map((c: any) => c.id);
  if (!ids.length) return;
  const fs = await db.from("whatsapp_visit_followups").select("*").eq("company_id", companyId).eq("status", "awaiting_approval").not("reviewed_at", "is", null).not("owner_text", "is", null).in("conversation_id", ids).limit(AFTER_VISIT_PER_RUN);
  for (const f of fs.data || []) {
    if (await unreadVoiceNearEnd(f.conversation_id)) { out.in_window_voice_wait = (out.in_window_voice_wait || 0) + 1; continue; }
    // R73 / R83: a row the guards left for the office never goes by itself, in the open window either
    if (/\((R73|R83)\)/.test(String(f.review_reason || ""))) { out.in_window_held_marked = (out.in_window_held_marked || 0) + 1; continue; }
    // R37: an open handoff holds every row; a chat a person typed in gets the opinion question only (sendOne, mode in_window)
    const r = await sendOne(f, numbers, "in_window");
    const k = `in_window_${r}`; out[k] = (out[k] || 0) + 1;
  }
  const qs = await db.from("whatsapp_outreach_queue").select("*").eq("company_id", companyId).eq("status", "pending").eq("kind", "request_followup").eq("dry_run", false).not("reviewed_at", "is", null).not("owner_text", "is", null).in("conversation_id", ids).limit(AFTER_VISIT_PER_RUN);
  for (const q of qs.data || []) {
    // one message per client per run: a visit follow-up already went to this client
    const already = await db.from("whatsapp_visit_followups").select("id").eq("client_id", q.client_id).eq("status", "sent").gte("sent_at", new Date(Date.now() - 3600000).toISOString()).limit(1);
    if ((already.data || []).length) continue;
    if (await unreadVoiceNearEnd(q.conversation_id)) { out.in_window_voice_wait = (out.in_window_voice_wait || 0) + 1; continue; }
    const r = await sendQueueText(q, numbers);
    const k = `in_window_request_${r}`; out[k] = (out[k] || 0) + 1;
  }
}

// Free text for a request follow-up inside the window. Same guards as sendOne. It also sends the R21 question (thinking_followup).
async function sendQueueText(q: any, numbers: string[]) {
  const thinking = q.kind === "thinking_followup";
  const [convR, clientR] = await Promise.all([
    db.from("whatsapp_conversations").select("*").eq("id", q.conversation_id).single(),
    db.from("clients").select("id,phone,phone_normalized,followup_suppressed,archived").eq("id", q.client_id).single(),
  ]);
  const conv = convR.data, client = clientR.data;
  if (!conv || !client) return "context_missing";
  const to = digits(client.phone_normalized || client.phone);
  if (!to || numbers.includes(to)) return "company_number";
  if (!["barka", "muscat"].includes(conv.route_key) || conv.route_key !== q.route_key) return "route_blocked";
  // R158 part 2 (SQL201, Ahmed 3 Dec 2026): nothing leaves the Muscat number; a waiting row there was not moved to Barka on purpose
  if (q.route_key === "muscat") return "held_unified_number";
  if (client.followup_suppressed || client.archived || conv.agent_muted || conv.human_handoff_required) return "held";
  if (await chatHeld(conv.id)) return "held_owner_chat";
  // R46: no investor until 12 Feb 2027 (the row waits, nothing closes it)
  if (await investorPaused(q.client_id, conv.id, q.route_key, rowText(q))) return "held_investor";
  const lastIn = await lastInbound(conv.id);
  if (lastIn > new Date(q.created_at).getTime()) {
    await db.from("whatsapp_outreach_queue").update({ status: "skipped", reason: "client_wrote_after" }).eq("id", q.id).eq("status", "pending");
    return "superseded";
  }
  if (!(lastIn > 0 && Date.now() - lastIn < WINDOW_MS)) return "window_closed";
  const claim = await db.from("whatsapp_outreach_queue").update({ status: "sent", reason: "auto_in_window" }).eq("id", q.id).eq("status", "pending").select("id").maybeSingle();
  if (claim.error || !claim.data) return "taken";
  const now = new Date().toISOString();
  try {
    const wamid = await metaSend(await routeTokens(q.company_id, q.route_key), digits(conv.meta_phone_number_id), to, { type: "text", text: { preview_url: false, body: q.owner_text } });
    if (wamid) await db.from("whatsapp_messages").insert({
      company_id: q.company_id, conversation_id: conv.id, client_id: q.client_id, whatsapp_message_id: wamid,
      direction: "outbound", message_type: "text", sender_wa_id: digits(conv.meta_phone_number_id), recipient_wa_id: to,
      body: q.owner_text, message_timestamp: now, delivery_status: "sent", actor_type: "automated", channel_source: "crm_followup",
      raw_payload: { source: thinking ? "thinking_followup" : "request_followup", outreach_id: q.id, auto: true, in_window: true },
    });
    // R36: this text was written by the review for this client, so it is no wording's result (label cleared, A and the others alike)
    await db.from("whatsapp_outreach_queue").update({ send_mode: "service", sent_at: now, approved_at: now, meta_message_id: wamid, error: null, ...(q.variant_label ? { variant_label: null } : {}) }).eq("id", q.id);
    await db.from("whatsapp_conversations").update({ last_message_at: now, last_outbound_at: now, updated_at: now }).eq("id", conv.id);
    return "sent";
  } catch (e) {
    const why = short((e as any)?.message || e);
    // a request follow-up goes back on his list; the light R21 question is not tried again (a pending row would show on his
    // approvals list, and approving it there later could send it outside the moment it was written for)
    await db.from("whatsapp_outreach_queue").update(thinking ? { status: "failed", error: why } : { status: "pending", reason: null, error: why }).eq("id", q.id);
    await alertOwner(q.company_id, why);
    return "failed";
  }
}

// R21 (Ahmed 10 Nov, docs/agent-rules.md): a client who said «بشوف وبرد عليك» / «بشوف الأهل وأرجع لك» and went quiet gets ONE
// light question before his 24 hour window closes (18 to 23 hours after his last message), then space: once per chat in 14 days.
// Never over a chat Ahmed holds (R1), a muted chat, an open handoff, a running deal, a reply waiting for Ahmed, a follow-up already
// queued, an unread voice note, a company or staff number, an owner of a listed property or a paused client. The model writes the
// line or says it is not that case; the code refuses a number, a promise, pressure, «هلا» or English. Free text only, never a
// template. Like every follow-up (REVIEW_RULES) it starts with «السلام عليكم»; «هلا» is banned in follow-ups.
const THINK_PER_RUN = 10, THINK_EVERY_DAYS = 14, HOUR_MS = 3600 * 1000;
const ACTIVE_DEAL_STAGES = ["negotiation", "deposit", "awaiting_finance", "finance_approved", "awaiting_clearance", "ownership_transfer"];
// Arabic written either way: harakat and tatweel dropped, أ إ آ ٱ -> ا, ى -> ي, ة -> ه
const normAr = (s: unknown) => String(s ?? "").replace(/[\u064B-\u065F\u0670\u0640]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/\s+/g, " ");
// «بشوف وبرد عليك» and close ways of saying it, on normAr text: برد/ارد عليك، برجع لك، بشوف وارد، بشاور، بشوف الاهل، بكلم الاهل،
// بفكر، بخبرك، بعطيك خبر، بعلمك، بكلمك، بتواصل معك، خلني افكر، عطني وقت. The model still decides if it is really that case.
const THINK_RE = /(ب|ا|ن|بن)(رد|رجع)\s*(عليك|عليكم|لك|لكم)|(ب|ا|ن|بن)شوف\s*و\s*(ب|ا|ن|بن)?(رد|رجع|خبر|كلم|قول)|(ب|ا|ن|بن)(شاور|ستشير)|(ب|ا|ن|بن)(شوف|كلم|سال|شاور|تاكد من)\s*(ال)?(اهل|عايله|مدام|زوج|والد)|(ب|ا|ن|بن)فكر|(ب|ا|ن|بن)خبر(ك|كم)|(ب|ا|ن|بن)?عطي(ك|كم)\s*خبر|(ب|ا|ن|بن)علم(ك|كم)|(ب|ا|ن|بن)كلم(ك|كم)|(ب|ا|ن|بن)تواصل\s*مع|خلني\s*(اشوف|افكر|اشاور|اراجع)|(اعطني|عطني|عطوني)\s*(وقت|فرصه)|امهلني/;
const THINK_RULES = `تكتب متابعة خفيفة وحدة لعميل مكتب عقاري في عمان (رقم بركاء أو رقم مسقط). آخر كلام العميل فيه إنه بيشوف أو بيشاور أهله أو بيفكر وبيرد علينا، وفات حوالي يوم وما رد، ونافذة الواتساب قربت تتسكر. قرار أحمد (R21): سؤال خفيف واحد بس قبل ما تتسكر النافذة، وبعدها نعطيه مساحة.
اقرأ المحادثة كاملة وقرر:
- send=true بس إذا العميل فعلاً قال إنه بيفكر أو بيشاور أو بيشوف موضوع عقار أو عرض أرسلناه له وبيرجع لنا، والكلام واقف عنده.
- send=false إذا: كلامه عن وقت زيارة أو وصول (مثل "بخبرك متى أوصل")، أو هو مالك أو وسيط يعرض عقار، أو موضوعه انتهى أو قال ما يبغى أو لقى شي، أو عنده سؤال ما انجاب، أو فيه تفاوض أو حجز أو صفقة شغالة أو طلب اتصال أو اجتماع، أو مو واضح وش يقصد.
text (لـ send=true بس، وإلا null): سطر واحد قصير باللهجة العمانية يبدأ بـ "السلام عليكم" مثل كل المتابعات، وبعده سؤال خفيف واحد عن اللي قال إنه بيسويه، ينتهي بـ " ؟". مثل "السلام عليكم شاورت الأهل ؟" أو "السلام عليكم شفت الموضوع ؟" أو "السلام عليكم فكرت في الموضوع ؟"، وإذا تعرف اسمه "السلام عليكم <اسمه> شاورت الأهل ؟". بدون ضغط ولا استعجال، بدون وعد، بدون أي سعر أو رقم، بدون معلومة أو عرض جديد، ولا تسمّي العقار ولا أي مشروع. لا تناديه باسم إلا إذا قاله بنفسه في المحادثة أو المكتب ناداه به (اسم الواتساب مو دليل). المؤنث بس إذا الاسم أنثوي واضح أو "أم فلان" أو العميلة تكتب بالمؤنث، غير كذا مذكر. ممنوع الفواصل والنقاط وعلامات التعجب والكلمات الإنجليزية وكلمة هلا.
reason: سطر قصير لصاحب المكتب عن قرارك.`;
const thinkSchema = {
  type: "object", additionalProperties: false,
  properties: { send: { type: "boolean" }, text: { type: ["string", "null"] }, reason: { type: "string" } },
  required: ["send", "text", "reason"],
};
// one short line and one question, in Ahmed's punctuation: no commas, full stops or exclamation marks, a space before ؟
function thinkingText(t: unknown) {
  let s = String(t ?? "").replace(/[،,!.]/g, " ").replace(/\s*[؟?]/g, " ؟").replace(/\s+/g, " ").trim();
  if (s.includes("؟")) s = s.slice(0, s.indexOf("؟") + 1);
  // it starts with «السلام عليكم» like every follow-up (a greeting the model wrote itself is not doubled)
  s = s.replace(/^(ال)?سلام\s*عليكم\s*/, "");
  return s ? `السلام عليكم ${s}` : "";
}
// what the code never sends by itself (on normAr text): a number or a price, the word hala (banned in follow-ups, REVIEW_RULES),
// a promise (R5, R12), pressure, the unreleased projects (R18), English
const THINK_BAD = /[0-9\u0660-\u0669\u06F0-\u06F9]|(^|\s)(الف|ريال)(\s|$)|(^|\s)هلا+(\s|$)|اتصل|بتصل|نتصل|بكلمك|ارد عليك|برد عليك|برجع لك|ارجع لك|بخبرك|اتاكد|بتاكد|نتاكد|بسرعه|اخر فرصه|ينباع|ينحجز|احجز|تحجز|نحجز|عربون|خصم|يروح عليك|وادي/;
// the greeting, then a real question of two words at least
function thinkingOk(s: string) {
  const ask = String(s || "").replace(/^السلام عليكم/, "").replace("؟", "").trim();
  return !!s && s.startsWith("السلام عليكم") && s.endsWith("؟") && ask.split(" ").filter(Boolean).length >= 2 && s.length <= 90 && !THINK_BAD.test(normAr(s)) && !arabicOnly(s).latin;
}

// The client's last words: his last message 18 to 23 hours ago and after it only the reply agent's own answer (within 15 minutes);
// «بشوف وبرد عليك» in what he wrote in the half hour up to it; and the office or the agent had written to him before he said it.
async function thinkingMoment(conversationId: string, nowMs: number) {
  const r = await db.from("whatsapp_messages").select("direction,actor_type,channel_source,body,transcript,message_timestamp").eq("conversation_id", conversationId).order("message_timestamp", { ascending: false }).limit(12);
  const ms: any[] = r.data || [];
  const li = ms.findIndex((m: any) => m.direction === "inbound");
  if (li < 0) return null;
  const lastAt = new Date(ms[li].message_timestamp).getTime();
  if (nowMs - lastAt < 18 * HOUR_MS || nowMs - lastAt > 23 * HOUR_MS) return null;
  // a person, a follow-up or a later message after his last words: not this case
  if (ms.slice(0, li).some((m: any) => m.direction !== "outbound" || m.actor_type !== "automated" || m.channel_source !== "crm_reply_agent" || new Date(m.message_timestamp).getTime() - lastAt > 15 * 60000)) return null;
  let ti = -1;
  for (let i = li; i < ms.length; i++) {
    if (lastAt - new Date(ms[i].message_timestamp).getTime() > 30 * 60000) break;
    if (ms[i].direction === "inbound" && THINK_RE.test(normAr(`${ms[i].body || ""} ${ms[i].transcript || ""}`))) ti = i;
  }
  if (ti < 0) return null;
  let answered = ms.slice(ti + 1).some((m: any) => m.direction === "outbound");
  if (!answered && ms.length === 12) {
    const o = await db.from("whatsapp_messages").select("id").eq("conversation_id", conversationId).eq("direction", "outbound").lt("message_timestamp", ms[ti].message_timestamp).limit(1);
    answered = (o.data || []).length > 0;
  }
  return answered ? { lastAt } : null;
}

// Owners of a listed property (available or reserved) are answered by Ahmed himself, as in the reply agent.
async function listedOwnerPhones(companyId: string) {
  const [ow, lp] = await Promise.all([
    db.from("owners").select("id,phone").eq("company_id", companyId).limit(2000),
    db.from("properties").select("owner_id").eq("company_id", companyId).in("status", ["available", "reserved"]).eq("archived", false).limit(2000),
  ]);
  const listed = new Set((lp.data || []).map((p: any) => p.owner_id));
  return (ow.data || []).filter((o: any) => listed.has(o.id)).map((o: any) => digits(o.phone).slice(-8)).filter((x: string) => x.length === 8);
}

async function judgeThinking(c: any, name: string, today: string) {
  const chat = await chatOf(c.id, 30);
  const ai = await fetch("https://api.openai.com/v1/responses", {
    method: "POST", headers: { Authorization: `Bearer ${OPENAI_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: OPENAI_MODEL, store: false, reasoning: { effort: "low" }, instructions: THINK_RULES,
      input: `تاريخ اليوم: ${today}\nرقمنا: ${c.route_key === "barka" ? "بركاء" : "مسقط"}\nالاسم المسجل من الواتساب، يفيد بس لمعرفة إذا امرأة: ${name || "غير معروف"}\n\nالمحادثة:\n${chat}`,
      text: { format: { type: "json_schema", name: "thinking_followup", strict: true, schema: thinkSchema } } }),
  });
  const p = await ai.json().catch(() => ({}));
  if (!ai.ok) throw new Error(p?.error?.message || `openai_${ai.status}`);
  return JSON.parse(p.output_text || p.output?.flatMap((x: any) => x?.content || []).find((x: any) => x?.type === "output_text")?.text || "{}");
}

// Once a run, after the other sends. dry (preview_thinking) reads and writes the line, but inserts and sends nothing.
async function thinkingFollowups(companyId: string, numbers: string[], out: Record<string, number>, dry = false) {
  const items: any[] = [];
  const nowMs = Date.now();
  const cs = await db.from("whatsapp_conversations").select("id,client_id,route_key,agent_muted,human_handoff_required")
    .eq("company_id", companyId).in("route_key", ["barka", "muscat"]).not("client_id", "is", null)
    .gte("last_inbound_at", new Date(nowMs - 23 * HOUR_MS).toISOString()).lte("last_inbound_at", new Date(nowMs - 18 * HOUR_MS).toISOString())
    .order("last_inbound_at", { ascending: true }).limit(100);
  if (cs.error) { console.error("[followup-auto] thinking", cs.error.message); return items; }
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Muscat" }).format(new Date());
  const since = new Date(nowMs - THINK_EVERY_DAYS * 24 * HOUR_MS).toISOString();
  const seenClients = new Set<string>();
  let staff: string[] | null = null, owners: string[] | null = null, budget = THINK_PER_RUN;
  for (const c of cs.data || []) {
    if (budget <= 0) break;
    // muted or an open handoff (hard or not): the chat is Ahmed's
    if (c.agent_muted || c.human_handoff_required) continue;
    const skip = (why: string) => { out[`thinking_${why}`] = (out[`thinking_${why}`] || 0) + 1; if (dry) items.push({ conversation_id: c.id, skipped: why }); };
    try {
      const moment = await thinkingMoment(c.id, nowMs);
      if (!moment) continue;
      if (seenClients.has(c.client_id)) { skip("same_client"); continue; }
      const lastIso = new Date(moment.lastAt).toISOString();
      const [clientR, holdR, visitQ, queueQ, prevQ, dealQ, draftQ, tierR, elsewhereQ] = await Promise.all([
        db.from("clients").select("id,name,phone,phone_normalized,followup_suppressed,archived").eq("id", c.client_id).maybeSingle(),
        db.rpc("crm_chat_hold", { p_conversation: c.id }),
        db.from("whatsapp_visit_followups").select("id").eq("client_id", c.client_id).in("status", ["awaiting_approval", "sending"]).limit(1),
        db.from("whatsapp_outreach_queue").select("id").eq("client_id", c.client_id).in("status", ["pending", "approved"]).eq("dry_run", false).limit(1),
        db.from("whatsapp_outreach_queue").select("status,created_at").eq("conversation_id", c.id).eq("kind", "thinking_followup").gte("created_at", since),
        db.from("deals").select("id").eq("client_id", c.client_id).in("stage", ACTIVE_DEAL_STAGES).limit(1),
        db.from("whatsapp_reply_drafts").select("analysis").eq("conversation_id", c.id).eq("status", "pending").limit(5),
        db.from("client_behavior").select("tier").eq("client_id", c.client_id).maybeSingle(),
        db.from("whatsapp_conversations").select("id").eq("client_id", c.client_id).neq("id", c.id).gt("last_inbound_at", lastIso).limit(1),
      ]);
      if ([clientR, holdR, visitQ, queueQ, prevQ, dealQ, draftQ, tierR, elsewhereQ].some((x: any) => x.error)) { skip("check_failed"); continue; }
      const client: any = clientR.data;
      if (!client || client.followup_suppressed || client.archived || tierR.data?.tier === "unrealistic") { skip("paused_client"); continue; }
      const to = digits(client.phone_normalized || client.phone);
      if (!to || numbers.includes(to)) { skip("company_number"); continue; }
      if (!staff) staff = ((await db.from("profiles").select("phone").eq("company_id", companyId)).data || []).map((p: any) => digits(p.phone).slice(-8)).filter((x: string) => x.length === 8);
      if (staff.includes(to.slice(-8))) { skip("staff_number"); continue; }
      if (!owners) owners = await listedOwnerPhones(companyId);
      if (owners.includes(to.slice(-8))) { skip("property_owner"); continue; }
      if (holdR.data) { skip("held_owner_chat"); continue; }
      if (await investorPaused(c.client_id, c.id, c.route_key, "")) { skip("investor_paused"); continue; }
      if ((dealQ.data || []).length || (draftQ.data || []).some((d: any) => !d.analysis?.dry_run)) { skip("with_ahmed"); continue; }
      if ((visitQ.data || []).length || (queueQ.data || []).length) { skip("other_followup_queued"); continue; }
      // once per chat in 14 days, and this silence is read once
      if ((prevQ.data || []).some((q: any) => q.status === "sent" || new Date(q.created_at).getTime() > moment.lastAt)) { skip("done_before"); continue; }
      if ((elsewhereQ.data || []).length) { skip("active_on_other_number"); continue; }
      if (await unreadVoiceNearEnd(c.id)) { skip("voice_wait"); continue; }
      budget--;
      seenClients.add(c.client_id);
      const r = await judgeThinking(c, client.name, today);
      const text = r?.send ? thinkingText(r.text) : "";
      const ok = !!text && thinkingOk(text);
      if (dry) { items.push({ conversation_id: c.id, send: !!r?.send, ok, text: text || null, reason: short(r?.reason, 300) }); continue; }
      // he wrote while the line was being written: the reply agent has the live chat
      if ((await lastInbound(c.id)) > moment.lastAt) { skip("client_wrote"); continue; }
      const now = new Date().toISOString();
      const row = { company_id: companyId, kind: "thinking_followup", conversation_id: c.id, client_id: c.client_id, route_key: c.route_key, review_reason: short(r?.reason, 300), reviewed_at: now, dry_run: false };
      if (!ok) {
        // not that case, or the line broke a rule: kept as skipped so this silence is not read again
        await db.from("whatsapp_outreach_queue").insert({ ...row, messages: [], owner_text: text || null, status: "skipped", reason: r?.send ? "thinking_text_refused" : "thinking_not_needed" });
        skip(r?.send ? "text_refused" : "not_needed");
        continue;
      }
      const ins = await db.from("whatsapp_outreach_queue").insert({ ...row, messages: [text], owner_text: text, summary: "متابعة «بشوف وبرد عليك» (R21)", auto_ok: true, status: "pending" }).select("*").maybeSingle();
      if (ins.error || !ins.data) { skip("not_queued"); continue; }
      // two runs at once: only the first row for this silence goes out
      const first = await db.from("whatsapp_outreach_queue").select("id").eq("conversation_id", c.id).eq("kind", "thinking_followup").gt("created_at", lastIso).order("created_at", { ascending: true }).limit(1).maybeSingle();
      if (first.data?.id !== ins.data.id) {
        await db.from("whatsapp_outreach_queue").update({ status: "skipped", reason: "thinking_duplicate" }).eq("id", ins.data.id).eq("status", "pending");
        skip("duplicate");
        continue;
      }
      const s = await sendQueueText(ins.data, numbers);
      // a guard stopped it at the last moment: the row leaves the queue instead of waiting on a list
      if (!["sent", "failed", "superseded", "taken"].includes(s)) await db.from("whatsapp_outreach_queue").update({ status: "skipped", reason: `thinking_${s}` }).eq("id", ins.data.id).eq("status", "pending");
      out[`thinking_${s}`] = (out[`thinking_${s}`] || 0) + 1;
      if (s === "failed") break;
    } catch (e) { out.thinking_error = (out.thinking_error || 0) + 1; console.error("[followup-auto] thinking", String((e as any)?.message || e)); }
  }
  return items;
}

const RESULT_RULES = `تقرأ محادثة واتساب لمكتب عقاري عن زيارة عقار فات موعدها، وتحدد وش صار. رجّع:
result: done إذا العميل قال إنه زار أو شاف العقار، أو كلامه يبين إنه شافه (مثل "في خيارات وبعد ما قررنا" بعد سؤال عن الزيارة). no_show إذا قال إنه ما راح أو ما قدر يروح وما حدد موعد ثاني. postponed إذا قال بيروح في يوم ثاني. cancelled إذا قال ما يبغى يزور أو لقى شي ثاني قبل الزيارة. unknown إذا ما رد أو كلامه ما يوضح.
opinion (لـ done بس، وإلا unknown): liked عجبه، negotiate يبغى يتفاوض أو سأل عن آخر سعر، hesitant يفكر أو متردد أو يشاور، disliked ما ناسبه، unknown ما قال.
reason (لـ disliked بس، وإلا null): واحد من price location area room_layout design finishing parking financing found_other not_interested not_serious.
new_date: لـ postponed إذا حدد يوم، بصيغة YYYY-MM-DD حسب تاريخ اليوم، وإلا null.
serious: true بس إذا العميل جاد يبغى يشتري أو يستأجر الحين: عجبه وطلب يحجز أو يدفع عربون، أو سأل عن آخر سعر أو يبغى يتفاوض، أو طلب يقابل المالك أو يكلم صاحب المكتب عشان يكمل.
note: سطر قصير بالعربي لصاحب المكتب عن اللي قاله العميل، بدون أسماء. لا تخترع شي مو مكتوب.
confidence من 0 إلى 1.`;
const resultSchema = {
  type: "object", additionalProperties: false,
  properties: {
    result: { type: "string", enum: ["done", "no_show", "postponed", "cancelled", "unknown"] },
    opinion: { type: "string", enum: ["liked", "negotiate", "hesitant", "disliked", "unknown"] },
    reason: { type: ["string", "null"], enum: ["price", "location", "area", "room_layout", "design", "finishing", "parking", "financing", "found_other", "not_interested", "not_serious", null] },
    new_date: { type: ["string", "null"] },
    serious: { type: "boolean" },
    note: { type: "string" },
    confidence: { type: "number" },
  },
  required: ["result", "opinion", "reason", "new_date", "serious", "note", "confidence"],
};
// Ahmed 10 Nov (point 1): a visit already recorded done is read for the client's opinion only; its status stays as it is
const OPINION_RULES = `تقرأ محادثة واتساب لمكتب عقاري عن عقار زاره العميل (الزيارة مسجلة إنها تمت)، وتحدد رأي العميل في هذا العقار بالذات من كلامه هو. رجّع:
opinion: liked عجبه أو ناسبه، negotiate يبغى يتفاوض أو سأل عن آخر سعر، hesitant يفكر أو متردد أو يشاور، disliked ما ناسبه، unknown ما قال رأيه أو كلامه عن عقار ثاني أو مو واضح.
reason (لـ disliked بس، وإلا null): واحد من price location area room_layout design finishing parking financing found_other not_interested not_serious.
serious: true بس إذا العميل جاد يبغى يشتري أو يستأجر الحين: عجبه وطلب يحجز أو يدفع عربون، أو سأل عن آخر سعر أو يبغى يتفاوض، أو طلب يقابل المالك أو يكلم صاحب المكتب عشان يكمل.
note: سطر قصير بالعربي لصاحب المكتب عن رأي العميل، بدون أسماء. لا تخترع شي مو مكتوب.
confidence من 0 إلى 1.`;
const opinionSchema = {
  type: "object", additionalProperties: false,
  properties: {
    opinion: { type: "string", enum: ["liked", "negotiate", "hesitant", "disliked", "unknown"] },
    reason: { type: ["string", "null"], enum: ["price", "location", "area", "room_layout", "design", "finishing", "parking", "financing", "found_other", "not_interested", "not_serious", null] },
    serious: { type: "boolean" },
    note: { type: "string" },
    confidence: { type: "number" },
  },
  required: ["opinion", "reason", "serious", "note", "confidence"],
};
const TYPE_AR: Record<string, string> = { house: "بيت", villa: "فيلا", twin_villa: "فيلا", "twin villa": "فيلا", apartment: "شقة", flat: "شقة", land: "أرض", land_residential: "أرض سكنية", land_commercial: "أرض تجارية", land_mixed: "أرض", building: "بناية", commercial_building: "مبنى تجاري", residential_building: "مبنى سكني", income_property: "عقار مؤجر", shop: "محل", office: "مكتب", farm: "مزرعة", chalet: "شاليه", resthouse: "استراحة", townhouse: "تاون هاوس", penthouse: "بنتهاوس", warehouse: "مخزن" };
// an internal type code must never reach a client: unknown English codes become "عقار"
const typeAr = (t: unknown) => TYPE_AR[String(t || "").toLowerCase()] || (/[a-z]/i.test(String(t || "")) || !t ? "عقار" : String(t));
// Owner's rule (8 Nov): no English words or codes in a text for an Arabic-writing client (twin_villa went out in follow-ups).
// Known type codes become Arabic; anything else in Latin letters (not a link) is left for him to see and blocks the automatic send.
function arabicOnly(text: string | null): { text: string | null; latin: boolean } {
  if (!text) return { text, latin: false };
  let s = text.replace(/\btwin[\s_-]*villa\b/gi, "فيلا");
  for (const [k, v] of Object.entries(TYPE_AR)) s = s.replace(new RegExp(`\\b${k.replace(/_/g, "[\\s_]")}\\b`, "gi"), v);
  s = s.replace(/(فيلا\s+){2,}/g, "فيلا ").replace(/\s+/g, " ").trim();
  return { text: s, latin: /[A-Za-z]{2,}/.test(s.replace(/https?:\/\/\S+/g, "")) };
}

const OPINION: Record<string, { feedback: string; outcome: string; liked: boolean | null }> = {
  liked: { feedback: "liked", outcome: "followup", liked: true },
  negotiate: { feedback: "wants_negotiate", outcome: "negotiation", liked: true },
  hesitant: { feedback: "hesitant", outcome: "followup", liked: null },
  disliked: { feedback: "disliked", outcome: "lost", liked: false },
};

// opinionOnly: a visit recorded done, read for the client's opinion only (OPINION_RULES)
async function judgeResult(v: any, today: string, opinionOnly = false) {
  const convs = await db.from("whatsapp_conversations").select("id,route_key").eq("company_id", v.company_id).eq("client_id", v.client_id).in("route_key", ["barka", "muscat"]).limit(2);
  let chat = "";
  for (const c of convs.data || []) chat += `${(convs.data || []).length > 1 ? `\nعلى رقم ${c.route_key === "barka" ? "بركاء" : "مسقط"}:\n` : ""}${await chatOf(c.id, 30)}\n`;
  if (!chat.trim()) return null;
  const pr: any = v.properties || {};
  const ai = await fetch("https://api.openai.com/v1/responses", {
    method: "POST", headers: { Authorization: `Bearer ${OPENAI_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: OPENAI_MODEL, store: false, reasoning: { effort: "low" }, instructions: opinionOnly ? OPINION_RULES : RESULT_RULES,
      input: `تاريخ اليوم: ${today}\nالزيارة: ${typeAr(pr.type)} في ${pr.area || "غير معروف"} يوم ${v.viewing_date}${v.viewing_time ? ` الساعة ${String(v.viewing_time).slice(0, 5)}` : ""}${opinionOnly ? " (تمت)" : ""}\n\nالمحادثة:\n${chat}`,
      text: { format: { type: "json_schema", name: opinionOnly ? "visit_opinion" : "visit_result", strict: true, schema: opinionOnly ? opinionSchema : resultSchema } } }),
  });
  const p = await ai.json().catch(() => ({}));
  if (!ai.ok) throw new Error(p?.error?.message || `openai_${ai.status}`);
  const res = JSON.parse(p.output_text || p.output?.flatMap((x: any) => x?.content || []).find((x: any) => x?.type === "output_text")?.text || "{}");
  return { ...res, client_said: saidBy(chat, "العميل") };
}

// R72 (Ahmed 14 Nov 2026, note 13382d75: «انتظر أول شي مال وزارة الدفاع، وبعدها… أقل عن 65، فما ينفعنا هذا»): «🔥 مشتري جاد»
// never goes up for a client whose opinion of this property is not liked / negotiate, who says he waits for a procedure (a
// ministry, the bank, a loan, financing), or whose stated budget is below this property's price.
const R72_WAIT = /(انتظر|ننتظر|ينتظر|منتظر|انتظار|بانتظار)[^\n]{0,30}(اجراء|موافق|قرض|تمويل|راتب|وزار|بنك|اسكان|الدفاع|معامل)|(اجراءات|معامله|موافقه)[^\n]{0,20}(وزار|بنك|الدفاع|اسكان|قرض|تمويل)/;
const R72_BUDGET = /(ميزاني|مزاني|بحدود|حدود|اقصي|اقصى|budget)[^\d\n]{0,15}(\d+(?:[.,]\d+)?)/gi;
function seriousBlocked(r: any, clientSaid: unknown, price: unknown, requestBudget: unknown) {
  if (!["liked", "negotiate"].includes(String(r?.opinion || ""))) return "opinion";
  const said = r55Norm(String(clientSaid ?? "").split("\n").slice(-15).join("\n"));
  if (R72_WAIT.test(said) || R72_WAIT.test(normAr(r?.note))) return "waiting";
  let budget = Number(requestBudget) || 0;
  for (const m of said.matchAll(R72_BUDGET)) { const n = Number(m[2].replace(",", ".")); if (n > 0) budget = n < 1000 ? n * 1000 : n; }
  return budget > 0 && Number(price) > 0 && budget < Number(price) ? "budget" : "";
}

async function alertSerious(companyId: string, clientId: string, name: string, body: string) {
  const o = await db.from("profiles").select("id").eq("company_id", companyId).eq("role", "owner").eq("is_active", true).limit(1).maybeSingle();
  if (!o.data) return;
  const seen = await db.from("notifications").select("id").eq("user_id", o.data.id).eq("client_id", clientId).like("title", "🔥%").gte("created_at", new Date(Date.now() - 24 * 3600 * 1000).toISOString()).limit(1);
  if ((seen.data || []).length) return;
  await db.from("notifications").insert({ user_id: o.data.id, type: "whatsapp_handoff", is_read: false, client_id: clientId, link: "whatsapp", title: `🔥 مشتري جاد: ${name || "عميل"}`, body: short(body, 400) });
}

// Past visits with no result. Owner's rule 9 Nov: no visit stays open.
// 1. The client wrote after the visit day: the AI reads the chat and saves the result (done / no_show / postponed / cancelled).
// 2. Otherwise, or if the chat does not say: the property is sold or off the list -> «cancelled» with that reason (1 day after);
//    nothing known 5 days after the visit -> «cancelled» with a note that no result was found, so nothing hangs open.
// 3. A chat the owner holds himself (muted, he wrote by hand, negotiation) is never closed here; it shows on his list as held.
// 4. Ahmed 10 Nov (point 1): a visit already recorded done with no opinion (last 30 days: the agent's visit watcher, the office or a
//    repair saved "done" only) is read the same way when the client wrote after the visit day and the last check, for his opinion
//    only (liked / hesitant / wants to negotiate / disliked and why). Its status never changes and nothing closes it; unclear only
//    stamps the check; held chats get the same note. Repeated visits of one property are read once a run and saved on each.
// 5. AGENTS.md deals rule (review 10 Nov): an opinion is written only while the client's card is still at the visit
//    (opinionBlocked). A done visit whose card moved on (negotiation, a booking or later, a sale, lost) or whose property is
//    reserved is not read at all; an open visit is still closed with its result, but without the opinion when the card is
//    past the visit or the property is not available. The done-visit pass starts only once SQL77 and its 77b cleanup are
//    applied (a merged card exists): before 77 an opinion could add a second card, and before 77b it would change a card
//    that 77b checks, which stops that migration.
const NO_RESULT_DAYS = 5, OPINION_DAYS = 30;
const opinionSince = () => new Date(Date.now() - OPINION_DAYS * 24 * 3600 * 1000).toISOString().slice(0, 10);
// sync_viewing_to_crm moves this client's card of the property from the visit's opinion: «negotiate» sets negotiation and
// «disliked» sets lost on any card that is not closed (a booking too: lost cancels it), and «liked» / «hesitant» reopens a lost
// card and clears Ahmed's reason and dates. So the AI writes an opinion only when the property is available and every card of
// this client+property (merged duplicates aside) is new, a viewing_* stage or visit. Returns "" when it may, otherwise why it
// is left to Ahmed. Fails closed ("check_failed"). deals is read with * so this also works before SQL77 adds merged_into_deal_id.
const VISIT_STAGES = ["new", "viewing_scheduled", "viewing_no_show", "viewing_cancelled", "viewing_postponed", "visit"];
async function opinionBlocked(v: any) {
  try {
    const [cards, prop] = await Promise.all([
      db.from("deals").select("*").eq("company_id", v.company_id).eq("client_id", v.client_id).eq("property_id", v.property_id).limit(50),
      db.from("properties").select("status,archived").eq("id", v.property_id).maybeSingle(),
    ]);
    if (cards.error || prop.error || !prop.data) return "check_failed";
    if (prop.data.status !== "available" || prop.data.archived === true) return "property_not_available";
    const live = (cards.data || []).filter((d: any) => !d.merged_into_deal_id);
    if (live.some((d: any) => d.stage === "lost")) return "deal_lost";
    if (live.some((d: any) => !VISIT_STAGES.includes(d.stage))) return "deal_moved_on";
    return "";
  } catch (_) {
    return "check_failed";
  }
}
async function visitResults(companyId: string, out: Record<string, number>) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Muscat" }).format(new Date());
  const from = new Date(Date.now() - 90 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  const vs = await db.from("viewings").select("id,company_id,client_id,property_id,viewing_date,viewing_time,status,notes,ai_checked_at,row_version,properties(type,area,status,archived,price),clients(name)")
    .eq("company_id", companyId).eq("archived", false).in("status", ["scheduled", "confirmed", "postponed"]).lt("viewing_date", today).gte("viewing_date", from)
    .order("viewing_date", { ascending: false }).limit(80);
  // the done-visit pass waits for SQL77 and its 77b cleanup (point 5): 77b leaves merged cards and nothing removes them
  const merged = await db.from("deals").select("id").not("merged_into_deal_id", "is", null).limit(1);
  const opinionPass = !merged.error && (merged.data || []).length > 0;
  if (!opinionPass) out.visit_opinion_waits_sql77b = 1;
  const ds: any = opinionPass
    ? await db.from("viewings").select("id,company_id,client_id,property_id,viewing_date,viewing_time,status,notes,ai_checked_at,row_version,properties(type,area,status,archived,price),clients(name)")
      .eq("company_id", companyId).eq("archived", false).eq("status", "done").is("client_feedback", null).is("pipeline_outcome", null).lte("viewing_date", today).gte("viewing_date", opinionSince())
      .order("viewing_date", { ascending: false }).limit(60)
    : { data: [] };
  let budget = AFTER_VISIT_PER_RUN * 2;
  const dayMs = 24 * 3600 * 1000;
  const opinions = new Map<string, any>();
  // per client+property, once a run: "" when an opinion may be written, otherwise why it is left to Ahmed (opinionBlocked)
  const gates = new Map<string, string>();
  for (const v of [...(vs.data || []), ...(ds.data || [])]) {
    const now = new Date().toISOString();
    const done = v.status === "done";
    const pr: any = (v as any).properties || {};
    // a done visit of a property sold or off the list: the property automation closed its deal (Ahmed 10 Nov, point 2) and an
    // opinion written now would move that deal again (sync_viewing_to_crm reopens a lost card), so it is left as it is
    if (done && (["sold", "withdrawn", "not_available"].includes(pr.status) || pr.archived === true)) continue;
    // a done visit whose card is past the visit or lost, or whose property is reserved, is Ahmed's: not read, nothing written
    const key = `${v.client_id}|${v.property_id}`;
    if (done && !gates.has(key)) gates.set(key, await opinionBlocked(v));
    if (done && gates.get(key)) { const k = `visit_opinion_left_${gates.get(key)}`; out[k] = (out[k] || 0) + 1; continue; }
    const daysOver = Math.floor((new Date(`${today}T00:00:00+04:00`).getTime() - new Date(`${v.viewing_date}T00:00:00+04:00`).getTime()) / dayMs);
    const convs = await db.from("whatsapp_conversations").select("id").eq("company_id", companyId).eq("client_id", v.client_id).in("route_key", ["barka", "muscat"]).limit(2);
    const ids = (convs.data || []).map((c: any) => c.id);
    // the owner holds this chat: leave the visit as it is
    let held = false;
    let heldWhy = "";
    for (const id of ids) { const h = await db.rpc("crm_chat_hold", { p_conversation: id }); if (h.data) { held = true; heldWhy = String(h.data); } }
    if (held) {
      out.visit_held_by_owner = (out.visit_held_by_owner || 0) + 1;
      if (!String(v.notes || "").includes("[موقوفة عند أحمد]")) {
        const why = heldWhy === "muted" ? "العقل موقوف عندك" : heldWhy === "negotiation" ? "العميل في تفاوض معك" : "أنت ترد على المحادثة بنفسك";
        await db.from("viewings").update({ notes: [v.notes, `[موقوفة عند أحمد] ${today}: ${why}، ${done ? "رأي العميل بعد الزيارة ينتظرك" : "الزيارة تنتظر نتيجتك"}`].filter(Boolean).join("\n").slice(0, 2000) }).eq("id", v.id);
      }
      continue;
    }
    let patch: any = null, judged = false, writing = false;
    const since = [`${v.viewing_date}T00:00:00+04:00`, v.ai_checked_at].filter(Boolean).map((d: string) => new Date(d).getTime());
    let at = 0;
    if (ids.length) {
      const lastIn = await db.from("whatsapp_messages").select("message_timestamp").in("conversation_id", ids).eq("direction", "inbound").order("message_timestamp", { ascending: false }).limit(1).maybeSingle();
      at = lastIn.data?.message_timestamp ? new Date(lastIn.data.message_timestamp).getTime() : 0;
    }
    try {
      if (at && at > Math.max(...since) && budget > 0) {
        // repeated visits of one property (the visit watcher saved some twice): the opinion is read once a run, saved on each
        const again = done ? opinions.get(key) : undefined;
        if (!again) budget--;
        judged = true;
        const r = again || await judgeResult(v, today, done);
        if (done && r) opinions.set(key, r);
        if (r) {
          const stamp = `[الذكاء الاصطناعي ${today}] ${short(r.note, 300)}`;
          const notes = [v.notes, stamp].filter(Boolean).join("\n").slice(0, 2000);
          if (r.confidence >= 0.75) {
            if (done) {
              // recorded done: the opinion only, never the status
              const o = OPINION[r.opinion];
              if (o) patch = { client_feedback: o.feedback, liked: o.liked, pipeline_outcome: o.outcome, rejection_reason: r.opinion === "disliked" ? (r.reason || null) : null, outcome_note: short(r.note, 500), notes };
              // read the card again just before the write: it may have moved while the chat was read (Ahmed booked it). Then only
              // the check is stamped; repeated visits of this property in this run follow the same answer.
              if (patch && !again) {
                const why = await opinionBlocked(v);
                if (why) gates.set(key, why);
                if (why === "check_failed") throw new Error("deal_check_failed");
                if (why) patch = null;
              }
            } else if (r.result === "done") {
              // a card past the visit (negotiation, a booking or later) or a property not available: the visit is closed done and
              // its opinion is left to Ahmed, so the deal never moves. A lost card is left as before: any status write reopens it
              // in sync_viewing_to_crm (deals-sql guards that), and «disliked» at least keeps it lost.
              let o: any = OPINION[r.opinion];
              const why = o ? await opinionBlocked(v) : "";
              if (why === "check_failed") throw new Error("deal_check_failed");
              if (why && why !== "deal_lost") { o = undefined; out[`visit_opinion_left_${why}`] = (out[`visit_opinion_left_${why}`] || 0) + 1; }
              patch = { status: "done", client_feedback: o?.feedback || null, liked: o ? o.liked : null, pipeline_outcome: o?.outcome || "followup",
                rejection_reason: o && r.opinion === "disliked" ? (r.reason || null) : null, outcome_note: short(r.note, 500), notes };
            } else if (r.result === "no_show") patch = { status: "no_show", attendance: "not_attended", notes };
            else if (r.result === "cancelled") patch = { status: "cancelled", notes };
            else if (r.result === "postponed") patch = /^\d{4}-\d{2}-\d{2}$/.test(r.new_date || "") && r.new_date >= today ? { status: "scheduled", viewing_date: r.new_date, notes } : { status: "postponed", notes };
          }
          let blocked = "";
          if (r.serious && r.confidence >= 0.6 && !again) {
            const rq = await db.from("client_requests").select("budget_max").eq("client_id", v.client_id).eq("status", "active").order("created_at", { ascending: false }).limit(1).maybeSingle();
            blocked = seriousBlocked(r, r.client_said, pr.price, rq.data?.budget_max);
            if (blocked) out[`serious_blocked_${blocked}`] = (out[`serious_blocked_${blocked}`] || 0) + 1;
          }
          if (r.serious && r.confidence >= 0.6 && !again && !blocked) { await alertSerious(companyId, v.client_id, (v as any).clients?.name, `${typeAr(pr.type)} في ${pr.area || ""}: ${r.note}`); out.serious_alert = (out.serious_alert || 0) + 1; }
          if (done) { const k = patch ? `visit_opinion_${r.opinion}` : gates.get(key) ? `visit_opinion_left_${gates.get(key)}` : "visit_opinion_unclear"; out[k] = (out[k] || 0) + 1; }
          else if (patch) out[`visit_result_${r.result}`] = (out[`visit_result_${r.result}`] || 0) + 1; else out.visit_result_unclear = (out.visit_result_unclear || 0) + 1;
        }
      }
      // nothing found in the chat: close by rule so the visit does not stay open (open visits only: a done visit keeps its status)
      if (!patch && !done) {
        const unavailable = ["sold", "withdrawn"].includes(pr.status) || pr.archived === true;
        if (unavailable && daysOver >= 1) {
          patch = { status: "cancelled", notes: [v.notes, `[الذكاء الاصطناعي ${today}] الزيارة ما صار لها نتيجة والعقار ${pr.status === "sold" ? "انباع" : "ما عاد متاح"}`].filter(Boolean).join("\n").slice(0, 2000) };
          out.visit_closed_unavailable = (out.visit_closed_unavailable || 0) + 1;
        } else if (daysOver >= NO_RESULT_DAYS) {
          patch = { status: "cancelled", notes: [v.notes, `[الذكاء الاصطناعي ${today}] ما لقيت في المحادثة نتيجة للزيارة بعد ${daysOver} أيام، انغلقت بدون نتيجة`].filter(Boolean).join("\n").slice(0, 2000) };
          out.visit_closed_no_result = (out.visit_closed_no_result || 0) + 1;
        }
      }
      if (!patch && !judged) continue;
      // a done visit: written only while it is still done with no opinion (the office may have saved one meanwhile)
      writing = true;
      const w = done
        ? await db.from("viewings").update({ ...(patch || {}), ai_checked_at: now }).eq("id", v.id).eq("row_version", v.row_version).eq("status", "done").is("client_feedback", null)
        : await db.from("viewings").update({ ...(patch || {}), ai_checked_at: now }).eq("id", v.id).eq("row_version", v.row_version).in("status", ["scheduled", "confirmed", "postponed"]);
      if (w.error) throw new Error(w.error.message);
      // the follow-up for this visit on his list was written before the result: read it again with the result known
      if (patch) await db.from("whatsapp_visit_followups").update({ reviewed_at: null }).eq("viewing_id", v.id).eq("status", "awaiting_approval");
    } catch (e) {
      out.visit_result_failed = (out.visit_result_failed || 0) + 1; console.error("[followup-auto] visit result", String((e as any)?.message || e));
      // a done visit whose opinion was read but could not be saved (the deal sync can refuse a visit, e.g. viewing_request_ambiguous):
      // the check is stamped (a column the sync does not watch) so the same chat is not read again every run, only when he writes
      if (done && writing) { try { await db.from("viewings").update({ ai_checked_at: new Date().toISOString() }).eq("id", v.id).eq("status", "done").is("client_feedback", null); } catch (_) { /* read again next run */ } }
    }
  }
}

const HOUR_UNKNOWN = /الساعة ما تحددت/;
// "اليوم الساعة 4 العصر"; with no saved time only the day
function visitWhen(date: string, time: string | null) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Muscat" }).format(new Date());
  const day = date === today ? "اليوم" : "بكرة";
  if (!time) return day;
  const [h, m] = time.split(":").map(Number);
  const part = h < 12 ? "الصبح" : h < 15 ? "الظهر" : h < 18 ? "العصر" : h < 20 ? "المغرب" : "الليل";
  const mins = m === 30 ? " ونص" : m ? `:${String(m).padStart(2, "0")}` : "";
  return `${day} الساعة ${h % 12 || 12}${mins} ${part}`;
}

// R49 (Ahmed 18 Nov: «لازم شي يقرأ المحادثة … إذا كنا ذاكرين موضوع الزيارة للشخص فما يرجع يسأله مرة ثانية … يمكن في المحادثة قال
// خلاص ما أريد أزور او … عقار ثاني»): before the confirmation the chat is read. No confirmation when the appointment was already
// confirmed in the chat, the client said he will not come (or postponed), or he moved to another property. A failed read sends
// nothing (the next run, 15 minutes later, reads it again).
const CONFIRM_RULES = `تقرأ محادثة واتساب بين مكتب عقاري في عمان وعميل عنده موعد زيارة عقار قريب، وتقرر هل نرسل له الحين رسالة "نأكد موعد زيارة العقار في <المنطقة> <الوقت> ؟".
send=false إذا واحد من هذي:
- الموعد نفسه (اليوم والوقت) اتأكد في المحادثة: العميل قال إنه جاي أو أكد الموعد أو قال "تمام" على الوقت، أو المكتب أكد عليه وهو رد بالموافقة، بعد ما تحدد الموعد. ما نسأله نفس السؤال مرة ثانية.
- العميل قال إنه ما بيزور، أو ألغى، أو أجّل لوقت ثاني، أو قال ما يريد العقار.
- العميل غيّر لعقار ثاني غير اللي موعده عليه، أو الكلام الأخير عن عقار ثاني.
- العميل في الطريق أو وصل أو يسأل عن اللوكيشن الحين (الكلام شغال عن الزيارة نفسها).
send=true إذا الموعد تحدد وما في تأكيد له في المحادثة بعدها، وما قال إنه غيّر رأيه.
reason: سطر قصير بالعربي يشرح قرارك.`;
const confirmSchema = { type: "object", additionalProperties: false, properties: { send: { type: "boolean" }, reason: { type: "string" } }, required: ["send", "reason"] };
async function judgeConfirm(v: any, when: string) {
  const chat = newestPart(await chatOf(v.conversation_id, 40), 12000);
  if (!chat.trim()) return { send: true, reason: "ما في محادثة مسجلة" };
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Muscat" }).format(new Date());
  const ai = await fetch("https://api.openai.com/v1/responses", {
    method: "POST", headers: { Authorization: `Bearer ${OPENAI_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: OPENAI_MODEL, store: false, reasoning: { effort: "low" }, instructions: CONFIRM_RULES,
      input: `تاريخ اليوم: ${today}\nالموعد المسجل: زيارة العقار في ${v.area || "غير معروف"} ${when} (${v.viewing_date}${v.viewing_time ? ` ${String(v.viewing_time).slice(0, 5)}` : ""})\n\nالمحادثة:\n${chat}`,
      text: { format: { type: "json_schema", name: "visit_confirm", strict: true, schema: confirmSchema } } }),
  });
  const p = await ai.json().catch(() => ({}));
  if (!ai.ok) throw new Error(p?.error?.message || `openai_${ai.status}`);
  const r = JSON.parse(p.output_text || p.output?.flatMap((x: any) => x?.content || []).find((x: any) => x?.type === "output_text")?.text || "{}");
  return { send: r.send === true, reason: short(r.reason, 300) };
}
async function confirmWhen(v: any) {
  const vn = await db.from("viewings").select("notes").eq("id", v.viewing_id).maybeSingle();
  return visitWhen(v.viewing_date, HOUR_UNKNOWN.test(String(vn.data?.notes || "")) ? null : v.viewing_time);
}

// Free text inside the window. One per visit: the message itself is the record.
async function confirmBeforeVisit(companyId: string, numbers: string[], out: Record<string, number>) {
  const c = await db.rpc("crm_visit_confirm_candidates");
  if (c.error) { console.error("[followup-auto] confirm", c.error.message); return; }
  for (const v of (c.data || []).filter((x: any) => x.company_id === companyId).slice(0, AFTER_VISIT_PER_RUN)) {
    const to = digits(v.phone);
    if (!to || numbers.includes(to)) continue;
    // R158 part 2 (Ahmed 3 Dec 2026, rulebook 3.37): nothing leaves the Muscat number any more, and this free text cannot go
    // from Barka to a chat that never wrote there (outside the window); the visit stays in Ahmed's visit list as it is.
    if (v.route_key === "muscat") { out.confirm_unified_skip = (out.confirm_unified_skip || 0) + 1; continue; }
    // R49: read the chat first
    try {
      const j = await judgeConfirm(v, await confirmWhen(v));
      if (!j.send) { out.confirm_not_needed = (out.confirm_not_needed || 0) + 1; console.log("[followup-auto] confirm skipped", v.viewing_id, j.reason); continue; }
    } catch (e) { out.confirm_read_failed = (out.confirm_read_failed || 0) + 1; console.error("[followup-auto] confirm read", String((e as any)?.message || e)); continue; }
    // R84 (Ahmed 16 Nov 2026): a visit saved with no hour said (its note carries «الساعة ما تحددت») is confirmed by its day only
    const vn = await db.from("viewings").select("notes").eq("id", v.viewing_id).maybeSingle();
    const body = `السلام عليكم نأكد موعد زيارة العقار في ${v.area || "الموقع"} ${visitWhen(v.viewing_date, HOUR_UNKNOWN.test(String(vn.data?.notes || "")) ? null : v.viewing_time)} ؟`;
    const now = new Date().toISOString();
    try {
      const wamid = await metaSend(await routeTokens(companyId, v.route_key), digits(v.meta_phone_number_id), to, { type: "text", text: { preview_url: false, body } });
      if (wamid) await db.from("whatsapp_messages").insert({
        company_id: companyId, conversation_id: v.conversation_id, client_id: v.client_id, whatsapp_message_id: wamid,
        direction: "outbound", message_type: "text", sender_wa_id: digits(v.meta_phone_number_id), recipient_wa_id: to,
        body, message_timestamp: now, delivery_status: "sent", actor_type: "automated", channel_source: "crm_followup",
        raw_payload: { source: "visit_confirm", viewing_id: v.viewing_id, auto: true },
      });
      await db.from("whatsapp_conversations").update({ last_message_at: now, last_outbound_at: now, updated_at: now }).eq("id", v.conversation_id);
      out.confirm_sent = (out.confirm_sent || 0) + 1;
    } catch (e) { out.confirm_failed = (out.confirm_failed || 0) + 1; console.error("[followup-auto] confirm", String((e as any)?.message || e)); }
  }
}

// mode: "template" (the daily send after the wait), "after_visit" (90 minutes after the visit, R47) or "in_window" (a reviewed
// row whose 24 hours are open). The last two send free text only.
async function sendOne(f: any, numbers: string[], mode: "template" | "after_visit" | "in_window" = "template") {
  const freeOnly = mode !== "template";
  const stop = async (status: string, why: string) => { await db.from("whatsapp_visit_followups").update({ status, error: why, updated_at: new Date().toISOString() }).eq("id", f.id).eq("status", "awaiting_approval"); return why; };
  const [convR, clientR, lastInR, tplR] = await Promise.all([
    db.from("whatsapp_conversations").select("*").eq("id", f.conversation_id).single(),
    db.from("clients").select("id,phone,phone_normalized,followup_suppressed,archived").eq("id", f.client_id).single(),
    db.from("whatsapp_messages").select("message_timestamp").eq("conversation_id", f.conversation_id).eq("direction", "inbound").order("message_timestamp", { ascending: false }).limit(1).maybeSingle(),
    db.from("whatsapp_template_registry").select("status,category").eq("company_id", f.company_id).eq("route_key", f.route_key).eq("template_name", f.template_name).maybeSingle(),
  ]);
  const conv = convR.data, client = clientR.data;
  if (!conv || !client) return "context_missing";
  const to = digits(client.phone_normalized || client.phone);
  // the two company numbers never message each other
  if (!to || numbers.includes(to)) return stop("rejected", "company_number");
  if (!["barka", "muscat"].includes(conv.route_key) || conv.route_key !== f.route_key) return "route_blocked";
  // R158 part 2 (SQL201, Ahmed 3 Dec 2026): nothing leaves the Muscat number; a waiting row there was not moved to Barka on purpose
  if (f.route_key === "muscat") return "held_unified_number";
  // R47 (Ahmed 14 Nov): the question after a visit goes to every client within 90 minutes, also when Ahmed or staff typed in
  // the chat. R37 (Ahmed 18 Nov): a chat handed to a person (open handoff) gets no follow-up at all, the opinion question
  // included, until it is handed back; a chat a person only typed in gets the opinion question and nothing else, in the
  // open window too (R38: inside the window auto_ok is still not asked).
  if (freeOnly) {
    if (client.followup_suppressed || client.archived || conv.agent_muted) return "held";
    if (conv.human_handoff_required) return "held_handoff";
    const h = await db.rpc("crm_chat_hold", { p_conversation: conv.id });
    if (h.error || ["negotiation", "muted"].includes(String(h.data || ""))) return "held_negotiation";
    if (h.data && !isOpinionRow(f)) return "held_owner_chat";
  } else {
    if (client.followup_suppressed || client.archived || conv.agent_muted || conv.human_handoff_required) return "held";
    if (await chatHeld(conv.id)) return "held_owner_chat";
  }
  // R40: nothing about a property that is gone; R46: no investor until 12 Feb 2027. Held, the row is not closed.
  if (await visitPropertyGone(f.viewing_id)) return "held_property_gone";
  if (await investorPaused(f.client_id, conv.id, f.route_key, rowText(f))) return "held_investor";
  const lastIn = lastInR.data?.message_timestamp ? new Date(lastInR.data.message_timestamp).getTime() : 0;
  // R47: after a visit the review read the chat when it decided, so only a message after that decision supersedes the question
  if (lastIn > new Date(freeOnly && f.reviewed_at ? f.reviewed_at : f.created_at).getTime()) return stop("superseded", "client_wrote_after");
  const service = lastIn > 0 && Date.now() - lastIn < WINDOW_MS;
  if (freeOnly && !service) return "window_closed";
  const tpl = tplR.data;
  const utility = String(tpl?.status || "").toUpperCase() === "APPROVED" && String(tpl?.category || "").toUpperCase() === "UTILITY";
  if (!service && !utility) return "waits_for_utility_template";
  const claim = await db.from("whatsapp_visit_followups").update({ status: "sending" }).eq("id", f.id).eq("status", "awaiting_approval").select("id").maybeSingle();
  if (claim.error || !claim.data) return "taken";
  const body = service ? (f.owner_text || f.body) : f.body;
  // R50: the rebook template carries the property as its one variable
  const rebook = f.template_name === REBOOK_TPL ? rebookParam(f.body) : "";
  if (!service && f.template_name === REBOOK_TPL && !rebook) { await db.from("whatsapp_visit_followups").update({ status: "awaiting_approval" }).eq("id", f.id).eq("status", "sending"); return "rebook_no_property"; }
  // decision 74: the v3 step-3 template carries the visit day
  const day = !service && f.template_name === STEP3_V3_TPL ? arDayMonth((await db.from("viewings").select("viewing_date").eq("id", f.viewing_id).maybeSingle()).data?.viewing_date) : "";
  if (!service && f.template_name === STEP3_V3_TPL && !day) { await db.from("whatsapp_visit_followups").update({ status: "awaiting_approval" }).eq("id", f.id).eq("status", "sending"); return "step3_no_day"; }
  const param = rebook || day;
  const payload = service
    ? { type: "text", text: { preview_url: false, body } }
    : { type: "template", template: { name: f.template_name, language: { code: "ar" }, ...(param ? { components: [{ type: "body", parameters: [{ type: "text", text: param }] }] } : {}) } };
  const now = new Date().toISOString();
  try {
    const wamid = await metaSend(await routeTokens(f.company_id, f.route_key), digits(conv.meta_phone_number_id), to, payload);
    if (wamid) await db.from("whatsapp_messages").insert({
      company_id: f.company_id, conversation_id: conv.id, client_id: f.client_id, whatsapp_message_id: wamid,
      direction: "outbound", message_type: service ? "text" : "template", sender_wa_id: digits(conv.meta_phone_number_id), recipient_wa_id: to,
      body, message_timestamp: now, delivery_status: "sent", actor_type: "automated", channel_source: "crm_followup",
      raw_payload: { source: "visit_followup", followup_id: f.id, step: f.step, viewing_id: f.viewing_id, template_name: service ? null : f.template_name, auto: true, after_visit: mode === "after_visit", in_window: mode === "in_window" },
    });
    // R36: the results count this follow-up under the wording that really went
    const went = await sentVisitLabel(f, service, body).catch(() => undefined);
    await db.from("whatsapp_visit_followups").update({ status: "sent", send_mode: service ? "service" : "template", sent_at: now, meta_message_id: wamid, decided_at: now, error: null, updated_at: now, ...(went === undefined ? {} : { variant_label: went }) }).eq("id", f.id);
    await db.from("whatsapp_conversations").update({ last_message_at: now, last_outbound_at: now, updated_at: now }).eq("id", conv.id);
    return "sent";
  } catch (e) {
    // stays on the list; a billing problem must not lose the follow-up
    const why = short((e as any)?.message || e);
    await db.from("whatsapp_visit_followups").update({ status: "awaiting_approval", error: why, updated_at: now }).eq("id", f.id);
    await alertOwner(f.company_id, why);
    return "failed";
  }
}

// «أمر للذكاء الاصطناعي» from the daily list. Nothing is sent: a rewritten text waits on the list.
// 11 Nov 2026 (Ahmed, R28): staff (manager, agent) get the button too, and their instruction becomes a lesson like his
// («نعم خلها دروس»); context.by_staff marks who gave it.
async function instruct(companyId: string, ownerId: string, kind: "visit" | "request", id: string, instruction: string, byOwner = true) {
  const table = kind === "visit" ? "whatsapp_visit_followups" : "whatsapp_outreach_queue";
  const openStatus = kind === "visit" ? "awaiting_approval" : "pending";
  const r = await db.from(table).select("*").eq("id", id).eq("company_id", companyId).maybeSingle();
  const x: any = r.data;
  if (!x || (kind === "request" && x.kind !== "request_followup")) return { ok: false, error: "followup_not_found" };
  if (x.status !== openStatus) return { ok: false, error: "followup_not_pending" };
  if (!["barka", "muscat"].includes(x.route_key)) return { ok: false, error: "route_blocked" };
  const before = x.owner_text || (kind === "visit" ? x.body : (x.messages || []).join(" "));
  const out = await judge(kind, x, companyId, await availableText(companyId), instruction);
  const result = await applyDecision(kind, x, companyId, out, instruction);
  if (result === "not_pending") return { ok: false, error: "followup_not_pending" };
  // the lesson: the next reviews (and the reply agent) read it from whatsapp_agent_prompts.lessons
  const note = await db.from("crm_owner_notes").insert({
    company_id: companyId, created_by: ownerId, conversation_id: x.conversation_id || null, outreach_id: kind === "request" ? x.id : null,
    note: short(instruction, 1000), apply_now: true,
    context: { source: "followup_instruction", by_staff: !byOwner, kind, followup_id: x.id, client_id: x.client_id, route_key: x.route_key, decision: out.decision, result, reason: short(out.reason, 300), before: short(before, 500), after: out.decision === "followup" ? out.text : null },
  });
  if (note.error) console.error("[followup-auto] lesson", note.error.message);
  return { ok: true, result, decision: out.decision, text: out.decision === "followup" ? out.text : null, reason: short(out.reason, 300), auto_ok: !!out.auto_ok, lesson_saved: !note.error };
}

async function alertOwner(companyId: string, why: string) {
  const title = "الإرسال التلقائي للمتابعات فشل";
  const o = await db.from("profiles").select("id").eq("company_id", companyId).eq("role", "owner").eq("is_active", true).limit(1).maybeSingle();
  if (!o.data) return;
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const seen = await db.from("notifications").select("id").eq("user_id", o.data.id).eq("title", title).gte("created_at", since).limit(1);
  if ((seen.data || []).length) return;
  await db.from("notifications").insert({ user_id: o.data.id, type: "system_alert", is_read: false, link: "dash", title, body: short(`تأكد من طريقة الدفع في Meta Billing Hub. الرسالة: ${why}`, 400) });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return json({ ok: false }, 405);
  const secret = req.headers.get("x-crm-agent") || "";
  const ok = secret ? await db.rpc("crm_reply_agent_secret_ok", { p_secret: secret }) : null;
  if (!ok || ok.error || ok.data !== true) {
    // the owner's instruction from the daily list; nothing else is reachable without the scheduler secret
    const reply = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { ...cors(req), "content-type": "application/json; charset=utf-8" } });
    const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const u = jwt ? await db.auth.getUser(jwt) : null;
    const prof = u?.data?.user ? await db.from("profiles").select("id,company_id,role,is_active").eq("id", u.data.user.id).maybeSingle() : null;
    if (!prof?.data || !["owner", "manager", "agent"].includes(prof.data.role) || prof.data.is_active === false) return reply({ ok: false, error: "owner_only" }, 403);
    const body = await req.json().catch(() => ({}));
    const instruction = short(body?.instruction, 1000);
    const kind = body?.kind === "request" ? "request" : body?.kind === "visit" ? "visit" : null;
    if (!kind || !body?.id || instruction.length < 3) return reply({ ok: false, error: "instruction_required" }, 400);
    try { const r = await instruct(prof.data.company_id, prof.data.id, kind, String(body.id), instruction, prof.data.role === "owner"); return reply(r, r.ok ? 200 : 409); }
    catch (e) { console.error("[followup-auto] instruct", String((e as any)?.message || e)); return reply({ ok: false, error: "rewrite_failed" }, 500); }
  }
  const input = await req.json().catch(() => ({}));
  // a test of the visit results: reads the chats of past visits with no result and writes nothing
  // (preview_results: "done" reads the visits recorded done with no opinion, for the opinion only; left_to_ahmed says why the
  // run would not write it: the card moved past the visit or is lost, or the property is not available)
  if (input?.preview_results) {
    const co = await db.from("whatsapp_automation_runtime").select("company_id").eq("mode", "live").limit(1).maybeSingle();
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Muscat" }).format(new Date());
    const doneOnly = input.preview_results === "done";
    const base = db.from("viewings").select("id,company_id,client_id,property_id,viewing_date,viewing_time,status,properties(type,area),clients(name)").eq("company_id", co.data?.company_id).eq("archived", false);
    const vs = await (doneOnly ? base.eq("status", "done").is("client_feedback", null).is("pipeline_outcome", null).gte("viewing_date", opinionSince()) : base.in("status", ["scheduled", "confirmed", "postponed"]).lt("viewing_date", today)).order("viewing_date", { ascending: false }).range(Number(input.offset) || 0, (Number(input.offset) || 0) + 11);
    const items = await Promise.all((vs.data || []).map(async (v: any) => { try { return { id: v.id, client: v.clients?.name, date: v.viewing_date, ...(doneOnly ? { left_to_ahmed: (await opinionBlocked(v)) || null } : {}), ...(await judgeResult(v, today, doneOnly)) }; } catch (e) { return { id: v.id, error: String((e as any)?.message || e) }; } }));
    return json({ ok: true, items });
  }
  // a test of the review (22 Nov, Ahmed's notes): {preview_review: [outreach ids]} reads each request follow-up again and returns
  // the decision; writes and sends nothing
  if (Array.isArray(input?.preview_review)) {
    const co = await db.from("whatsapp_automation_runtime").select("company_id").eq("mode", "live").limit(1).maybeSingle();
    const available = await availableText(co.data?.company_id);
    const rows = await db.from("whatsapp_outreach_queue").select("*").in("id", input.preview_review.slice(0, 10).map(String));
    const items = await Promise.all((rows.data || []).map(async (x: any) => {
      try {
        const r = await review(x, co.data?.company_id, available, (Array.isArray(x.messages) ? x.messages : []).join("\n"), String(x.review_reason || "متابعة طلب"));
        return { id: x.id, decision: r.decision, stage: r.stage, reason: r.reason, text: r.text };
      } catch (e) { return { id: x.id, error: String((e as any)?.message || e) }; }
    }));
    return json({ ok: true, items });
  }
  // a test of R21: finds the «بشوف وبرد عليك» chats and writes the question; inserts and sends nothing
  if (input?.preview_thinking) {
    const co = await db.from("whatsapp_automation_runtime").select("company_id").eq("mode", "live").limit(1).maybeSingle();
    const lines = await db.from("company_lead_routes").select("whatsapp_number");
    const items = await thinkingFollowups(co.data?.company_id, (lines.data || []).map((r: any) => digits(r.whatsapp_number)).filter(Boolean), {}, true);
    return json({ ok: true, items });
  }
  // a test of R49: reads the chat of chosen visits (viewing_ids, up to 12) or of today's confirmation candidates and says
  // whether the confirmation would go; inserts and sends nothing
  if (input?.preview_confirm) {
    const co = await db.from("whatsapp_automation_runtime").select("company_id").eq("mode", "live").limit(1).maybeSingle();
    const ids: string[] = (Array.isArray(input.preview_confirm.viewing_ids) ? input.preview_confirm.viewing_ids : []).map(String).slice(0, 12);
    let vs: any[] = [];
    if (ids.length) {
      for (const id of ids) {
        const v = await db.from("viewings").select("id,client_id,viewing_date,viewing_time,properties(area)").eq("id", id).eq("company_id", co.data?.company_id).maybeSingle();
        if (!v.data) { vs.push({ viewing_id: id, missing: true }); continue; }
        const cv = await db.from("whatsapp_conversations").select("id").eq("client_id", v.data.client_id).in("route_key", ["barka", "muscat"]).order("last_message_at", { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
        vs.push({ viewing_id: id, conversation_id: cv.data?.id, area: (v.data as any).properties?.area, viewing_date: v.data.viewing_date, viewing_time: v.data.viewing_time });
      }
    } else {
      const c = await db.rpc("crm_visit_confirm_candidates");
      vs = (c.data || []).filter((x: any) => x.company_id === co.data?.company_id).slice(0, 12);
    }
    const items = await Promise.all(vs.map(async (v: any) => {
      if (v.missing || !v.conversation_id) return { viewing_id: v.viewing_id, error: v.missing ? "viewing_not_found" : "no_conversation" };
      try { return { viewing_id: v.viewing_id, ...(await judgeConfirm(v, await confirmWhen(v))) }; } catch (e) { return { viewing_id: v.viewing_id, error: String((e as any)?.message || e) }; }
    }));
    return json({ ok: true, items });
  }
  // a test of the owner's instruction on one follow-up: reads and writes nothing
  if (input?.preview_instruction) {
    const pi = input.preview_instruction, kind = pi.kind === "request" ? "request" : "visit";
    const co = await db.from("whatsapp_automation_runtime").select("company_id").eq("mode", "live").limit(1).maybeSingle();
    const r = await db.from(kind === "visit" ? "whatsapp_visit_followups" : "whatsapp_outreach_queue").select("*").eq("id", String(pi.id || "")).eq("company_id", co.data?.company_id).maybeSingle();
    if (!r.data) return json({ ok: false, error: "followup_not_found" }, 404);
    const out = await judge(kind, r.data, co.data?.company_id, await availableText(co.data?.company_id), short(pi.instruction, 1000));
    return json({ ok: true, before: r.data.owner_text || r.data.body || null, decision: out.decision, text: out.text, reason: out.reason, auto_ok: out.auto_ok });
  }
  if (input?.preview) {
    const co = await db.from("whatsapp_automation_runtime").select("company_id").eq("mode", "live").limit(1).maybeSingle();
    return json({ ok: true, ...(await preview(co.data?.company_id, Number(input.offset) || 0)) });
  }
  // a test of R39 on chosen chats (up to 12): where each client stands, the text inside the 24 hours and the template outside
  // them, as a weekly request follow-up would get them today. Reads only: no row is created, changed or sent.
  if (input?.preview_stage) {
    const co = await db.from("whatsapp_automation_runtime").select("company_id").eq("mode", "live").limit(1).maybeSingle();
    const companyId = co.data?.company_id;
    const ids: string[] = (Array.isArray(input.preview_stage.conversation_ids) ? input.preview_stage.conversation_ids : []).map(String).slice(0, 12);
    const available = await availableText(companyId);
    const items: any[] = [];
    for (let i = 0; i < ids.length; i += REVIEWS_AT_ONCE) {
      await Promise.all(ids.slice(i, i + REVIEWS_AT_ONCE).map(async (cid) => {
        try {
          const c = await db.from("whatsapp_conversations").select("id,client_id,route_key").eq("id", cid).eq("company_id", companyId).maybeSingle();
          if (!c.data) { items.push({ conversation: cid, error: "conversation_not_found" }); return; }
          const x = { id: null, kind: "request_followup", client_id: c.data.client_id, conversation_id: c.data.id, route_key: c.data.route_key, template_name: "request_followup_ar_v2", messages: ["بخصوص طلبك", "لين الحين تبحث ؟"] };
          const r = await judge("request", x, companyId, available);
          const subject = String(r.subject || "").replace(/^\s*(بخصوص\s+)?طلبك\s+/, "").replace(/[؟?،,.!]/g, " ").replace(/\s+/g, " ").trim();
          const t = r.decision === "followup" ? await stageTemplate(x, companyId, r, subject && subject.length <= 60 && !/[A-Za-z]/.test(subject) ? subject : "") : null;
          items.push({ conversation: cid, held: await chatHeld(cid), decision: r.decision, guard: r.guard || null, stage: r.stage, stage_ar: STAGE_AR[String(r.stage)] || null, reason: short(r.reason, 220), text: r.decision === "followup" ? r.text : null,
            subject: subject || null, offer: r.offer_label || null, auto_ok: !!r.auto_ok,
            template: r.decision === "followup" ? (t?.template_name || "request_followup_ar_v2") : null, template_text: r.decision === "followup" ? (t?.messages || [`بخصوص طلبك ${subject}`, "لين الحين تبحث ؟"]).join(" / ") : null });
        } catch (e) { items.push({ conversation: cid, error: String((e as any)?.message || e) }); }
      }));
    }
    return json({ ok: true, items });
  }
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Muscat", hour: "2-digit", hour12: false }).format(new Date()));
  if (hour < 9 || hour >= 21) return json({ ok: true, reason: "outside_hours" });
  const rts = await db.from("whatsapp_automation_runtime").select("company_id,mode,visit_followups_auto");
  const out: Record<string, number> = {};
  const routes = await db.from("company_lead_routes").select("whatsapp_number");
  const numbers = (routes.data || []).map((r: any) => digits(r.whatsapp_number)).filter(Boolean);
  // R36: a waiting follow-up whose test wording was stopped, or whose template Meta no longer approves, goes back to A
  // before anything is read or sent. With no test wording this changes nothing.
  { const st = await db.rpc("crm_followup_variants_settle"); if (st.error) console.error("[followup-auto] variants", st.error.message); }
  for (const rt of rts.data || []) {
    if (rt.mode !== "live") continue;
    if (rt.visit_followups_auto) await confirmBeforeVisit(rt.company_id, numbers, out);
    if (rt.visit_followups_auto) await afterVisit(rt.company_id, numbers, out);
    await reviewAll(rt.company_id, out);
    await visitResults(rt.company_id, out);
    if (!rt.visit_followups_auto) continue;
    await sendInWindow(rt.company_id, numbers, out);
    // R21: one light question to a «بشوف وبرد عليك» client before his window closes (never to a client on the daily list)
    await thinkingFollowups(rt.company_id, numbers, out);
    const dayStart = new Date(`${new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Muscat" }).format(new Date())}T00:00:00+04:00`).toISOString();
    const sentF = await db.from("whatsapp_visit_followups").select("id", { count: "exact", head: true }).eq("company_id", rt.company_id).eq("send_mode", "template").gte("sent_at", dayStart);
    const relQ = await db.from("whatsapp_outreach_queue").select("id", { count: "exact", head: true }).eq("company_id", rt.company_id).eq("kind", "request_followup").eq("reason", "auto_after_wait").gte("approved_at", dayStart);
    let room = DAILY_LIMIT - (sentF.count || 0) - (relQ.count || 0);
    const list = await db.from("whatsapp_visit_followups").select("*").eq("company_id", rt.company_id).eq("status", "awaiting_approval").order("due_at").limit(60);
    const waiting = new Set((list.data || []).map((f: any) => f.client_id));
    let failed = false;
    for (const f of list.data || []) {
      if (room <= 0 || failed) break;
      // only what the review kept and said the fixed text fits
      if (!f.reviewed_at || !f.auto_ok || Date.now() < autoAfter(f.reviewed_at)) continue;
      const r = await sendOne(f, numbers);
      out[r] = (out[r] || 0) + 1;
      if (r === "failed") failed = true;
      if (r === "sent") { room--; await new Promise((x) => setTimeout(x, 1500)); }
    }
    if (failed || room <= 0) continue;
    // request follow-ups are sent by whatsapp-outreach once approved; only with an approved UTILITY template and a chat
    const reg = await db.from("whatsapp_template_registry").select("route_key,template_name,status,category").eq("company_id", rt.company_id);
    const usable = new Set((reg.data || []).filter((t: any) => String(t.status).toUpperCase() === "APPROVED" && String(t.category).toUpperCase() === "UTILITY").map((t: any) => `${t.route_key}|${t.template_name}`));
    const qs = await db.from("whatsapp_outreach_queue").select("id,client_id,route_key,template_name,created_at,conversation_id,reviewed_at,auto_ok,review_reason,owner_text,messages").eq("company_id", rt.company_id).eq("status", "pending").eq("kind", "request_followup").eq("dry_run", false).order("created_at").limit(60);
    for (const q of qs.data || []) {
      if (room <= 0) break;
      if (!q.reviewed_at || !q.auto_ok || waiting.has(q.client_id) || !q.conversation_id || Date.now() < autoAfter(q.reviewed_at) || !usable.has(`${q.route_key}|${q.template_name}`)) continue;
      // R46: no investor until 12 Feb 2027
      if (await investorPaused(q.client_id, q.conversation_id, q.route_key, rowText(q))) { out.held_investor = (out.held_investor || 0) + 1; continue; }
      await db.from("whatsapp_outreach_queue").update({ status: "approved", approved_at: new Date().toISOString(), reason: "auto_after_wait" }).eq("id", q.id).eq("status", "pending");
      out.released = (out.released || 0) + 1; room--;
    }
  }
  return json({ ok: true, results: out });
});
