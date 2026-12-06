import { createClient } from "npm:@supabase/supabase-js@2";
import { transcribeVoice } from "../_shared/voice.ts";
// The brain and investor knowledge live in whatsapp_agent_prompts (synced from the repo by agent-prompt-sync),
// so wording changes do not need a redeploy.

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY") ?? "";
const OPENAI_MODEL = Deno.env.get("REPLY_AGENT_MODEL") || Deno.env.get("OPENAI_MODEL") || "gpt-5.6-luna";
const META_APP_SECRET = Deno.env.get("META_APP_SECRET") ?? "";
const WHATSAPP_ACCESS_TOKEN = Deno.env.get("WHATSAPP_ACCESS_TOKEN") ?? "";
const GRAPH = Deno.env.get("META_GRAPH_VERSION") || "v25.0";
const DEBOUNCE_MS = Number(Deno.env.get("REPLY_DEBOUNCE_MS") || 35000); // wait for the customer to finish typing (30 to 60 seconds)
// R168 (Ahmed 4 Dec 2026: «ما يهمني سرعة الرد … حتى لو يتأخر عليه شوية 3-4 دقائق … كأنه إنسان حقيقي … ياخذ وقته بس يجيب له
// المعلومات الحقيقية»): a customer message is answered about 3 minutes after his last message. The message trigger returns
// «deferred» while it is younger; crm_repair_private.reply_due_tick (every minute, SQL206) calls again with due:true.
// REPLY_DELAY_S=0 brings back the old 35-second wait.
const REPLY_DELAY_S = Number(Deno.env.get("REPLY_DELAY_S") ?? 180);
// Only these handoffs keep the agent out of the chat until Ahmed answers (negotiation, serious buyer, owner price study).
// Any other handoff ("send photos", "call me", "not sure") no longer silences the agent: the next message is answered
// and the open item stays on Ahmed's list.
// R45 (Ahmed 14 Nov): a meeting request («اجتماع:») silences the agent too; Ahmed answers the client himself
const HARD_HANDOFF = /^\s*(تفاوض|مشتري جاد|دراسة سعر|سؤال ما عندي جوابه|اجتماع)\s*:/;
// R61: a question about a contest (we run none). R62: a question about a YouTube channel or video of the property.
const CONTEST_ASK = /مسابق[ةه]|المسابقات/;
// R89 (Ahmed 16 Nov 2026, Jehan: he wrote «اليوم مناسب للتواصل الساعة 10:00 صباح، صحيح؟», she answered «نعم بإذن الله», and nobody was
// at the office phone): when a client confirms a meeting or a call time the office proposed, in a chat the agent stays out of,
// Ahmed gets a WhatsApp alert from that branch number. Not for a visit to an open house (the client goes alone).
const MEET_TALK = /اجتماع|ميتينج|ميتنج|meeting|[اأ]ونلاين|online|zoom|زوم|للتواصل|نتواصل|[اأ]تصل|اتصال|المكتب|مكتبهم|مكتبنا|موعد|نلتقي|نتقابل|[اأ]قابلك|نقابلك/i;
const MEET_TIME = /الساع[ةه]\s*[0-9٠-٩]|[0-9٠-٩]{1,2}\s*[:.]\s*[0-9٠-٩]{2}|[0-9٠-٩]\s*(صباح|الصبح|مساء|العصر|الظهر|المغرب)|اليوم|بكر[هة]|باكر|السبت|ال[اأ]حد|ال[اإ]ثنين|الثلاثاء|ال[اأ]ربعاء|الخميس|الجمع[ةه]/;
const MEET_VISIT = /تزور|زيار[ةه]|تشوف(ين|ون)?\s*(ال)?(بيت|فيلا|عقار|شق[ةه]|[اأ]رض)|معاين|لوكيشن|البيت\s*مفتوح/;
const MEET_YES = /^(?:[\s،,.!؟?]|\p{Extended_Pictographic}|نعم|[اإ]ي\s*نعم|اي|ايه|ايوه|ايوا|تمام|اوكي|اوك|ok(?:ay)?|yes|مناسب(?:\s*لي)?|يناسبني|موافق[ةه]?|[اأ]كيد|خلاص|صحيح|صح|زين|طيب|تم|[اإ]ن\s*شاء\s*الله|ب[اإ]ذن\s*الله|على\s*بركة\s*الله|حياك(?:\s*الله)?)+$/iu;
// rows: the last messages of the chat, oldest first. Returns what we proposed and what he answered, or null.
function meetingConfirmed(rows: any[]) {
  const text = (h: any) => String(h?.transcript || h?.body || "").trim();
  let lastOut = -1; (rows || []).forEach((h: any, i: number) => { if (h.direction === "outbound") lastOut = i; });
  if (lastOut < 0) return null;
  const said = rows.slice(lastOut + 1).filter((h: any) => h.direction === "inbound").map(text).filter(Boolean).join(" ");
  if (!said || said.length > 60 || !MEET_YES.test(said)) return null;
  let from = lastOut; while (from > 0 && rows[from - 1].direction === "outbound" && lastOut - from < 2) from--;
  const ours = rows.slice(from, lastOut + 1).map(text).filter(Boolean).join(" ");
  if (!MEET_TALK.test(ours) || !MEET_TIME.test(ours) || MEET_VISIT.test(ours)) return null;
  return { ours: text(rows[lastOut]), said, at: String(rows[lastOut].message_timestamp || "") };
}
const STRANGER_OPENER =/سيدي\s*الرئيس|هل\s*هذا\s*[اأ]نت(\s*حق[اًا]*)?\s*[؟?]|هل\s*سبق\s*لك\s*[اأ]ن\s*زرت|is\s*this\s*(really\s*)?you\s*[?؟]/i;
// R66 (Ahmed 14 Nov 2026, changes R22): a Barka property is offered on the Muscat number only to a client who said he looks
// in المعبيلة or near Barka (the word بركاء, or the area of a listed Barka property, in his own messages)
// R158 (Ahmed 3 Dec 2026, rulebook 1.19: «رقم موحد كامل … عشان ما نتلخبط»): Barka 92344273 is the office's only number. A Barka
// chat serves every branch (Muscat listings, investors, projects, meetings) with no «رقم مسقط» line; the Muscat number answers once
// with the unified number (MUSCAT_UNIFIED_LINES) and stays silent. UNIFIED_ON = false brings the two-branch rules back as they were.
const UNIFIED_ON = true;
const UNIFIED_ROUTE = "barka";
const UNIFIED_NUMBER = "92344273";
const MUSCAT_NUMBER_RE = /71770030|رقم\s*(فرع\s*)?مسقط|فرع\s*مسقط|هذا\s*الرقم\s*خاص\s*(ل|ب)عقارات\s*بركاء/;
// (review 3 Dec: the number in Arabic digits or with spaces counts too)
const muscatLine = (l: string) => MUSCAT_NUMBER_RE.test(l.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/(?<=\d)[\s-]+(?=\d)/g, ""));
const MUSCAT_UNIFIED_LINES = [`رقم المكتب الموحد صار ${UNIFIED_NUMBER}`, "هذا الرقم بيتوقف قريب، راسلنا على الرقم الموحد واتساب وبنكمل معك هناك في كل عقاراتنا في مسقط وبركاء"];
// (dry run 3 Dec, 1c028e76 «I need one room for al khoud»: a client who writes only in Latin letters gets it in English too)
const MUSCAT_UNIFIED_EN = `Our office now has one number: +968 ${UNIFIED_NUMBER}. Please message us there on WhatsApp and we will continue with you`;
const MUSCAT_UNIFIED_SAID = /رقم\s*المكتب\s*الموحد/;
// a property of this branch (or of no branch) is served on this chat's number; on the unified number every branch is served
const servesBranch = (route: unknown, branch: unknown) => !route || !["muscat", "barka"].includes(String(branch)) || branch === route
  || (UNIFIED_ON && route === UNIFIED_ROUTE);
// investors, projects and investment requests: the Muscat number, and since R158 the unified number
const investorRoute = (route: unknown) => route === "muscat" || (UNIFIED_ON && route === UNIFIED_ROUTE);
const R66_BARKA_OFFER = /(تقبل|تقبلين|يناسبك|تناسبك)\s*(في\s*)?بركاء/;
const R66_DETAILS_ASK = /تحب(ين)?\s*[اأ]رسل(ك|ج)?\s*(لك\s*)?تفاصيل/;
const R66_GENERIC = ["بركاء", "مسقط", "ولايه", "منطقه", "شماليه", "جنوبيه", "شرقيه", "غربيه"];
function nearBarka(said: unknown, barkaAreas: unknown[]) {
  const n = (s: unknown) => String(s ?? "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه");
  const words = (s: unknown) => n(s).split(/[^ء-ي]+/).map((w) => w.replace(/^ال/, "")).filter((w) => w.length > 2 && !R66_GENERIC.includes(w));
  const t = n(said), mine = words(said);
  return /معبيل|بركاء|بركا(?![ء-ي])/.test(t) || (barkaAreas || []).flatMap(words).some((w) => mine.includes(w));
}
const YOUTUBE_ASK = /يوتيوب|يوتوب|youtube/i;
const YOUTUBE_LINES = ["الافضل تشوف العقار على الطبيعة احسن من الفيديو والصور", "متى يناسبك تزور ؟"];
// R41 (Ahmed 12 Nov): a question whose answer is not written in front of the agent gets no reply at all; the chat goes back to Ahmed
const UNKNOWN_Q = /^\s*سؤال ما عندي جوابه\s*:/;
// R74 to R79: Ahmed's six decisions of 15 Nov 2026 after the dry run on 124 chats, held by code (brain.ts has no room left)
const LOCATION_ASK = /موقع|لوكيشن|لوكشن|location|الخريط|المكان\s*بالضبط/i;
// R175b: a request for our office location (not a property)
// R175b: the only office is in Al Khoudh (Ahmed 5 Dec 2026 «نعم الخوض ما عندنا في بركاء»); the office's own standard location message
export const OFFICE_LOC_TEXT = "موقع المكتب \nيسعدنا استقبالكم معنا في المكتب \nخلال اوقات العمل \nمن ٨ الصباح إلى ٤ المساء\nمن الأحد الى الخميس \nالموقع في الخوض \nشارع المزون \nبجانب جامع السيدة ميزون \nفي مزون سكوير\nمقابل محطة الوقود \nالبوابة بجانب بنك صحار \nالطابق الثالث Globex center\n\nفيديو توضيحي للموقع 📹\nhttps://www.instagram.com/reel/DR8xqY2gjNf/\nالموقع من الخرائط 🗺️\nhttps://maps.app.goo.gl/93DAr5ptmivsMHV16";
const OFFICE_LOC_ASK = /(موقع|لوكيشن|لوكشن|location|عنوان)\s*(ال)?مكتب|(وين|فين)\s*(ال)?مكتب|مكتب(كم)?\s*(وين|فين)/i;
// (review of the live replies after v101, 18 Nov: «اهم شي الموقع … بس رسلي الموقع اول واشوف البيت», «ما اريد إذا ما موقع
// أشوفه قبل … ما ادور شي ما مقتنعه بموقعه», «اريد اشوفه بعد بينه وبين الخوض»: the place decides, so R74 sends it; the last
// six alternatives of AREA_REASON)
const AREA_REASON = /ما\s*([اأ]ريد|[اأ]بي|[اأ]بغى|[اأ]با|بغيت)\s*[اأ]زور|[اأ]عرف\s*(ال)?(مكان|موقع)\s*بالضبط|(اعرف|أعرف|اشوف|أشوف|نشوف|اتاكد|أتأكد|اتأكد)[^\n]{0,40}(يناسب(ني|نا)|مناسب\s*(لي|لنا)|قريب|بعيد)|(يناسب|مناسب)(ني|نا|ه)?\s*(لي\s*)?(او|أو|ولا|والا)\s*(لا|ما)|مو\s*لازم\s*(لل)?زيار|الزيار[ةه]\s*تعتمد|تعتمد\s*(على|ع)\s*(ال)?موقع|[اأ]شوف\s*وين|(اذا|إذا|لو)\s*ي?ناسب(ني|نا)|([اأ]هم)\s*شي\s*(ال)?(موقع|لوكيشن|مكان)|(ال)?(موقع|لوكيشن)\s*(ال)?([اأ]ول|قبل)|[اأ]شوف(ه|ها)?\s*(ال)?(قبل|[اأ]ول)|مقتنع(ه|ة)?\s*ب?(ال)?موقع|بين(ه|ها)\s*وبين|كم\s*(يبعد|تبعد|بعيد|المساف)/;
// «اريد أشوف البيت من الخارج لان من سكان الحيل الشماليه» (eleventh dry-run batch): the same wish without the word «موقع»
const OUTSIDE_LOOK = /([اأ]شوف|نشوف|[اأ]مر|نمر|[اأ]طل)[^\n]{0,25}من\s*(ال)?(خارج|برع|برا)(\s|$)/;
const locationForArea = (said: string) => (LOCATION_ASK.test(said) && AREA_REASON.test(said)) || OUTSIDE_LOOK.test(said);
const LOCATION_HELD = /(موقع|لوكيشن)[^\n]{0,40}(قبل|مع|وقت|بعد)\s*(تحديد|الزيار|موعد)|برسلك\s*الموقع|نرسله/;
const AREA_LINES = ["تفضل هذا الموقع", "شوف اذا المنطقة تناسبك وخبرني متى يناسبك تزور"];
const INSIDE_VIDEO_ASK = /(فيديو|فديو|مقطع|تصوير)[^\n]{0,60}داخل|داخل[^\n]{0,30}(فيديو|فديو|مقطع)/;
const VIDEO_PROMISE = /(برسل|بنرسل|ارسل|نرسل)(ك|كم)?\s*(لك|لكم)?\s*(ال)?(فيديو|فديو)/;
const FAREWELL = /الله\s*(يوفقك|يسعدك|يحفظك)|بالتوفيق/;
// a question about the commission, not an advertisement that mentions one (ninth dry-run batch: a broker's ad got the owner's lines)
const COMMISSION_ASK = /(كم|على\s*من|من\s*(اللي\s*)?يدفع|مين|نسب[ةه]|مقدار)[^\n]{0,30}عمول|عمول[^\n]{0,30}(كم|على\s*من|على\s*مين|من\s*(اللي\s*)?يدفع|[؟?])/;
const THEIR_OFFICE = /(معنا|عندنا|معانا)\s*(في\s*)?(ال)?مكتب|مكتبنا|(بتجي|بتيجي|تجي|تيجي|تجون|تجينا|تزورنا|تزورونا|تمر(ون)?\s*علينا|تشرفنا|تشرفونا)(\s|$)/;
// a question that only repeats what the client said («قصدك البيت المعروض في الحيل الجنوبية ؟»)
const ASK_CONFIRM = /^(قصدك|تقصد(ين)?)\s[^\n]{0,90}؟\s*$/;
const WE_SHOW = /(^|\s)عارض(ين|ه|ة)?\s+(لل?بيع\s+)?(فل[ةه]|فيلا|بيت|منزل|شق[ةه]|[اأ]رض)|(فل[ةه]|فيلا|بيت|منزل)\s*(ال)?معروض|معروض\s*عندكم/;
const MY_OWN = /(^|\s)(عندي|بيتي|فلتي|[اأ]رضي|ملكي|عقاري)(\s|$)|[اأ](بي|بغى|با|ريد)\s*[اأ]عرض|(^|\s)نعرض/;
const PROJECT_MEDIA_ASK = /تصوير|صور(?!ة\s*ملكي)|فيديو|فديو|[اإ]علان(ات)?|بروشور|كتيب|video|photo|picture|brochure/i;
const MEET_ASK_CLIENT = /(نحدد|حدد|حددوا|نرتب)\s*(لي\s*)?(وقت|موعد)\s*(و\s*)?(نتقابل|نلتقي|نجتمع|اجي|أجي)|(ممكن|ابي|أبي|اريد|أريد|ودي)\s*(نتقابل|نلتقي|نجتمع|اقابلك|أقابلك|اقابلكم|أقابلكم)|(^|\s)(نتقابل|نجتمع)(\s|$|[؟?])/;
const SILENT_TYPES =["revoke", "reaction", "system", "edit", "unsupported"];
const COMMISSION_BUYER_LINES = ["ما عليك عمولة للمكتب", "العمولة على الطرف المفوض وهو المالك"];
const COMMISSION_OWNER_LINES = ["بخصوص العمولة نحتاج اول شي نزور الموقع بعد ما ترسل لنا المستندات ونطلع على العقار", "وبعدها نتفق ان شاء الله على كل شي"];
const ASK_LINK = /رابط\s*(ال)?(فيديو|اعلان|إعلان)|صور[ةه]\s*منه|[اأ]ي\s*(فيلا|بيت|عقار|شق[ةه]|[اأ]رض)\s*(بالضبط|تقصد|قصدك)/;
const areaKey = (s: unknown) => String(s ?? "").replace(/[ً-ْـ]/g, "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/(^|\s)ال/g, "$1").replace(/\s+/g, " ").trim();
const BOOKING_ASK = /عربون|(اذا|إذا|لو)\s*حجز(ت|نا)|([اأ]بي|[اأ]بغى|[اأ]با|[اأ]ريد|نبي|نبغى|بغيت|حاب|ودي)\s*[اأن]حجز|(كيف|طريق[ةه])\s*(ال)?حجز|[اأن]حجز\s*(ال)?(فيلا|فل[ةه]|بيت|شق[ةه]|منزل|عقار|[اأ]رض)|لحجز\s*(ال)?(فيلا|فل[ةه]|بيت|شق[ةه]|منزل|عقار|[اأ]رض)/;
const BOOKING_NOT = /موعد|زيار|معاين|استراح|شاليه|مزرع|يومي|ليل[ةه]|تاريخ|[0-9٠-٩]{1,2}\s*[\/\-]\s*[0-9٠-٩]/;
const ASK_HOUR = /كم\s*الساع[ةه]/;
const NEEDS_AHMED = /(يحتاج|تحتاج|ينتظر|تنتظر)\s*رد\s*(من\s*)?(الاستاذ\s*|الأستاذ\s*)?[اأ]حمد/;
const FIXED_PRICE_LINE ="الاسعار تختلف حسب الوحدة والمساحة والمرحلة";
const IG_CODE = /instagram\.com\/(?:reels?|p|tv)\/([A-Za-z0-9_-]+)/i;
const LAYOUT_ASK = /تقسيم|توزيع\s*(ال)?غرف|مساح(ة|ه|ات)\s*(كل\s*)?(ال)?غرف|مقاس(ات)?\s*(كل\s*)?(ال)?غرف|مخطط|خرا[ئي]ط/;
const LAYOUT_LINES = ["الافضل تشوف العقار على الطبيعة وتطلع على الخرائط وكل شي هناك مرة وحدة", "متى يناسبك تزور ؟"];
const OUR_HOUR = /الساع[ةه]\s*[0-9٠-٩]|[0-9٠-٩]\s*(العصر|الصبح|الصباح|المغرب|المسا|المساء|الظهر|الليل)/;
// Ahmed's note 27 Nov (Achar Delight: «اليوم ف حدود س ٥ بروح اشوفها» got «كم الساعة تقريباً ؟»): «س ٥», «ساعه 5», «حدود ٥» are an hour too
const HOUR_SAID = /((ال)?ساع[ةه]|على|حدود|حوالي|حوالى|تقريبا|تقريباً)\s*[0-9٠-٩]|(^|\s)س\s*[0-9٠-٩]|[0-9٠-٩]\s*(ونص|العصر|الصبح|الصباح|المغرب|المسا|الظهر|الليل|م(\s|$)|ص(\s|$)|pm|am)|(^|\n)\s*[0-9٠-٩]{1,2}([:.][0-9٠-٩]{2})?\s*(\n|$)|العصر|الصبح|الصباح|الفجر|الضحى|المغرب|العشا|الظهر|الليل|المسا|الحين|ال[اآ]ن|ذلحين|هالحين|(^|\s)تو(\s|$)|طالع|في\s*الطريق|جاي/;
const OWNER_TIME_LINE ="تواصل مع صاحب العقار مباشرة ونسق معه وقت الزيارة";
const REASON_Q = /الاسباب|ليش\s*ما\s*ناسب/;
// R78 is about one property and one visit: «once» counts the last 21 days only (R162, 4 Dec 2026: محسن was asked on 8 Oct about
// another villa, so his «ما واجد تناسبني» of 2 Dec about the 72k villa got nothing). Ahmed 3 Dec: a refusal gets its reason asked.
export function reasonAskedRecently(history: any[]): boolean {
  const since = Date.now() - 21 * 864e5;
  return (history || []).some((h: any) => h.direction === "outbound" && REASON_Q.test(String(h.body || ""))
    && new Date(h.message_timestamp || h.created_at || Date.now()).getTime() >= since);
}
const VISIT_Q = /(تزور|تزورون|تزورين)\s*؟/;
// c: { history, burstSaid, prop, visitedProp, visitedAny, saidVisited, handoffOpen, hardHandoff }. Returns the reply lines; marks out.
// R115 (18 Nov audit): a client who never visited answers our «… انحجزت» + «تحب تشوف خيارات ثانية ؟» with «نعم» / «صورة
// وموقع». He wants the alternative, not «ايش اللي ناقصك» nor a silent handoff. Returns the two fixed lines naming the nearest
// available home of this branch («تقدر تزيد شوي ؟» when it is over his budget by more than 15%), or null when the last
// office message was not that notice or no home is available.
function soldNoticeYes(out: any, c: any): string[] | null {
  let lastOut = ""; for (const h of c.history) if (h.direction === "outbound") lastOut = String(h.transcript || h.body || "");
  if (!/خيارات\s*ثاني/.test(lastOut)) return null;
  const homes = ((c.available || []) as any[]).filter((p: any) => ["villa", "twin_villa", "house"].includes(String(p.type)) && p.listing_purpose !== "rent"
    && servesBranch(c.route, p.branch_key) && Number(p.price) > 0)
    .sort((a: any, b: any) => Number(a.price) - Number(b.price));
  const h0 = homes.find((p: any) => !c.budget || Number(p.price) >= Number(c.budget) * 0.85) || homes[homes.length - 1];
  if (!h0) return null;
  const k = Math.round(Number(h0.price) / 1000), label = c.typeLabel ? c.typeLabel(h0.type) : "فيلا";
  out.action = "none"; out.handoff_reason = null; out.property_id = h0.id; out.guard_sold_notice_yes = true;
  return c.budget && Number(h0.price) > Number(c.budget) * 1.15
    ? [`حالياً ما عندنا ${label} بحدود ${Math.round(Number(c.budget) / 1000)} الف`, `اقرب شي عندنا في ${h0.area} ${label} بـ${k} الف تقدر تزيد شوي ؟`]
    : [`اقرب شي عندنا في ${h0.area} ${label} بـ${k} الف`, "تحب ارسلك تفاصيلها ؟"];
}
// R45 (reply audit 22 Nov, علي من الأحواز 2d32eee8): «ان شاء الله» right after our «… نرتب لك اجتماع … يناسبك ؟» is a yes, even when
// the same burst asks something else («تعرض لي فيديوهات الفيلا ؟»); the model answered nothing and booked nothing. Returns the place or null.
const INVITE_RE = /(نرتب|نرتبلك|نسوي|نحدد)\s*(لك|لكم|لج)?\s*اجتماع/;
const MEETING_YES = /(^|[\s.!،,])(ان\s*شاء\s*الله|إن\s*شاء\s*الله|انشاء\s*الله|انشالله|ايوا|ايوه|إيوه|اي\s*نعم|نعم|اكيد|أكيد|تمام|اوك|اوكي|ok|okay|يناسبني|مناسب|موافق|زين|طيب)(?=$|[\s.!،,؟?])/i;
const MEETING_NO = /ما\s*(يناسب|ابي|أبي|اريد|أريد|اقدر|أقدر)|مو\s*مناسب|مب\s*مناسب|لا\s*(شكرا|مشكور)|^\s*لا(\s|$)|بعدين|مب\s*الحين|مو\s*الحين|مشغول|بفكر|افكر|أفكر|بشوف|برد\s*عليك|برجع\s*لك|ارجع\s*لك|أرجع\s*لك/;
function meetingYes(history: any[]): string | null {
  let li = -1; history.forEach((h: any, i: number) => { if (h.direction === "outbound") li = i; });
  if (li < 0) return null;
  let s = li; while (s > 0 && history[s - 1].direction === "outbound") s--;
  const invite = history.slice(s, li + 1).map((h: any) => String(h.body || "")).join("\n");
  if (!INVITE_RE.test(invite) || !/يناسبك\s*؟\s*$/.test(invite.trim())) return null;
  const said = history.slice(li + 1).filter((h: any) => h.direction === "inbound").map((h: any) => String(h.transcript || h.body || "")).join("\n");
  if (!said.trim() || !MEETING_YES.test(said) || MEETING_NO.test(said)) return null;
  return /اونلاين|أونلاين/.test(invite) ? "online" : /المطور|مكتبهم|العذيبة|صبور/.test(invite) ? "developer" : "office";
}
// <final-send-guard>
// R132 (Ahmed 28 Nov 2026: «أنا ما أريد هذه الأغلاط تصير، أريد لازم يكون في شيء يوقف هذه الأغلاط»): one last check on the reply
// that is about to go out, whatever rule or model wrote it. Each check comes from a mistake really sent (27-28 Nov):
//  1. «تمام ان شاء الله» + «ان شاء الله برسلك الموقع» went as «ان شاء الله» twice (96930764, 95505576, 77341712)
//  2. the same line twice in one reply, or a line we already sent in the last 15 minutes (74774769: sold notice + alternative
//     twice within a minute, once for the link and once for his «السلام عليكم»)
//  3. «برسلك الموقع» with no location going out is a promise nobody keeps (Sana waited at the area): it becomes the question
//     «متى بتروح ؟ عشان ارسلك اللوكيشن على طول», so his answer brings the location (R130 / R131)
// It only takes words out or swaps the promise for the question; it never adds a fact.
const FG_LOC_PROMISE = /(برسل|ارسل|أرسل|نرسل|بنرسل|برسلك|ارسلك)\s*(لك|ل[كج])?\s*(ال)?(موقع|لوكيشن|اللوكيشن)/;
const FG_LOC_WHEN = "متى بتروح ؟ عشان ارسلك اللوكيشن على طول";
const FG_INSHA = "ان\\s*شاء\\s*الله|إن\\s*شاء\\s*الله|انشالله|انشاءالله";
// recent = our messages of the last 15 minutes in this chat, read again just before sending (the agent's history stops at the
// customer's message, so a reply sent after it to an earlier message of the same burst is not in it: 74774769)
//  4. an hour the client never said: «اليوم العصر» got «تقدر تشوفه اليوم الساعة 4» (dry run 96930764); «الساعة N» stays only when
//     he wrote a number himself (said = his last messages)
export function finalSendGuard(out: any, recent: any[], nowMs: number, said = "", newest = "", budgetMsgs: string[] = []) {
  const fixes: string[] = [];
  const norm = (s: any) => String(s || "").replace(/[ً-ْـ]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  let t: string[] = (out.reply_messages || []).map((x: any) => String(x || ""));
  // 1. «ان شاء الله» twice in a row, inside one line or across two lines
  const twice = new RegExp(`(${FG_INSHA})((?:[\\s،,.!]|\\n)*(?:${FG_INSHA}))+`, "g");
  t = t.map((x) => { const y = x.replace(twice, "$1"); if (y !== x) fixes.push("insha_twice"); return y; });
  for (let i = 0; i + 1 < t.length; i++) {
    if (new RegExp(`(${FG_INSHA})\\s*[.!]?\\s*$`).test(t[i]) && new RegExp(`^\\s*(${FG_INSHA})`).test(t[i + 1])) {
      const cut = t[i].replace(new RegExp(`\\s*(${FG_INSHA})\\s*[.!]?\\s*$`), "").trim();
      t[i] = cut; fixes.push("insha_twice");
    }
  }
  // R176 (Ahmed 5 Dec 2026 «نحن نكتب السموحة على التأخير، ما العفو على التأخير»): the apology for a late reply is «السموحة»
  t = t.map((x) => { const y = x.replace(/(?:العفو|نعتذر(?:\s*منك)?)\s*(?:على|عن|ع)\s*(?:ال)?تا?[أا]?خير/g, "السموحة على التأخير"); if (y !== x) fixes.push("samooha"); return y; });
  t = t.map((x) => x.trim()).filter((x) => x.replace(/[^ء-يA-Za-z0-9٠-٩]/g, "").length > 0);
  // 2. the same line twice, or a line (20+ letters) we sent in the last 15 minutes
  const recentOut = (recent || []).filter((h: any) => h.direction === "outbound" && nowMs - new Date(h.message_timestamp || h.created_at || 0).getTime() <= 15 * 60 * 1000)
    .flatMap((h: any) => String(h.body || "").split(/\n+/)).map(norm).filter((x: string) => x.length >= 20);
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const x of t) {
    const n = norm(x);
    if (seen.has(n)) { fixes.push("dup_line"); continue; }
    if (n.length >= 20 && !/https?:\/\//.test(x) && recentOut.includes(n)) { fixes.push("sent_15min"); continue; }
    seen.add(n); kept.push(x);
  }
  t = kept;
  // R154 (Ahmed 1 Dec 2026: «الحل إذا انحذف الرد كله يحولها لكم … نعم أوكي، سوي كذا»): 1 Dec a Meta-ad client asked «وكيف الدفع»,
  //    the model repeated the details it had sent 2 minutes before, this rule removed all of it, and she got nothing and no one
  //    was told. A reply emptied by the repeat rule, with no media action going out, becomes a handoff.
  if (!t.length && fixes.includes("sent_15min") && ["none", "", "undefined"].includes(String(out.action || "none"))) {
    out.action = "handoff";
    out.handoff_reason = `ما انرد: الرد طلع نفس الكلام اللي انرسل قبل شوي فانحذف. ${(String(said || "").trim() ? `آخر كلامه: «${String(said).trim().slice(-160)}»` : String(out.intent || "").slice(0, 160))}`.trim();
    fixes.push("empty_after_repeat");
  }
  // 3. a location promise with no location going out
  if (!["send_location", "send_lockbox", "send_owner_number"].includes(String(out.action || "")) && t.some((x) => x.length <= 200 && FG_LOC_PROMISE.test(x))) {
    t = t.flatMap((x) => {
      if (x.length > 200 || !FG_LOC_PROMISE.test(x)) return [x];
      const rest = x.split(/\n+/).filter((l) => !FG_LOC_PROMISE.test(l)).join("\n").trim();
      return rest ? [rest] : [];
    }).filter((x) => !(x.length <= 90 && /متى\s*يناسب|(تزور|تزورون|تزورين)\s*؟|الساع[ةه]\s*كم|كم\s*الساع/.test(x)));
    if (!t.some((x) => x.includes(FG_LOC_WHEN))) t.push(FG_LOC_WHEN);
    fixes.push("loc_promise");
  }
  // 4. «الساعة 4» when he named no hour
  if (said && !/[0-9٠-٩]/.test(said) && t.some((x) => x.length <= 200 && /(ال)?ساع[ةه]\s*[0-9٠-٩]/.test(x))) {
    t = t.map((x) => (x.length <= 200 ? x.replace(/\s*(في\s*|على\s*|ع\s*)?(ال)?ساع[ةه]\s*[0-9٠-٩]{1,2}([:٫.][0-9٠-٩]{2})?(\s*(العصر|الصبح|المغرب|الظهر|المسا|الليل|ص|م)(?=\s|$))?/g, "").trim() : x));
    fixes.push("hour_not_said");
  }
  // 5. R141 (Ahmed 30 Nov 2026, 92374446: «تمام تواصل معهم مباشرة دام الرقم موجود على واجهة الفيلا»): we never send a client to
  //    someone else. A line telling him to contact them goes; nothing else is changed.
  if (!["send_owner_number", "send_location", "send_lockbox"].includes(String(out.action || "")) && t.some((x) => FG_SEND_AWAY.test(x))) {
    t = t.flatMap((x) => { if (!FG_SEND_AWAY.test(x)) return [x]; const rest = x.split(/\n+/).filter((l) => !FG_SEND_AWAY.test(l)).join("\n").trim(); return rest ? [rest] : []; });
    fixes.push("send_away");
  }
  // R178 (Ahmed 6 Dec 2026: «اريد طريقة نتجنب هذه الاخطاء بالكامل … انت والعقل تكونوا نفس الردود»): the same fixed checks the
  //    threads pass before they send by hand (crm_repair_private.reply_precheck, SQL226, registry reply_mistakes):
  //    a. «مكتب بركاء» → «مكتبنا في الخوض» (1.26: the office is in Al Khoudh only; Rania insisted on coming to Barka, 5 Dec)
  //    b. «نعتذر» → «السموحة» (3.15ب; «نعتذر منك كان في خلل» went out 4 Dec)
  //    c. a promise to a broker («حقك محفوظ» / «لك نصيب») never goes in WhatsApp (4.2هـ): the line is dropped
  //    d. R22: a price above the budget he just gave goes with «تقدر تزيد شوي ؟» instead of a visit question (audit R22: 11
  //       times in 30 days, e.g. 6 Dec «حدود ٣٥ الى ٤٠ الف» got the 64k villa and «هذي الفيلا ؟»)
  t = t.map((x) => { const y = x.replace(/مكتب(نا)?\s*(في\s*|ف\s*)?بركاء/g, "مكتبنا في الخوض"); if (y !== x) fixes.push("office_khoudh"); return y; });
  t = t.map((x) => { const y = x.replace(/نعتذر(\s*منك(م)?)?/g, "السموحة"); if (y !== x) fixes.push("samooha"); return y; });
  if (t.some((x) => FG_BROKER_PROMISE.test(x))) {
    t = t.flatMap((x) => { if (!FG_BROKER_PROMISE.test(x)) return [x]; const rest = x.split(/\n+/).filter((l) => !FG_BROKER_PROMISE.test(l)).join("\n").trim(); return rest ? [rest] : []; });
    fixes.push("broker_promise");
  }
  // the newest budget he gave in his last 12 messages (6 Dec golden: «حدود ٣٥ الى ٤٠ الف» came 5 messages before «ما شيء سعر»)
  let budget = 0;
  // a budget typed over two messages («حدود» then «٣٥ الى ٤٠ الف», golden 41) is read as one
  for (let i = budgetMsgs.length - 1; i >= 0 && !budget; i--) budget = fgBudget(budgetMsgs[i]) || (i > 0 && budgetMsgs[i - 1].trim().length <= 20 ? fgBudget(`${budgetMsgs[i - 1]}\n${budgetMsgs[i]}`) : 0);
  if (!budget) budget = fgBudget(said);
  if (budget && !t.some((x) => FG_MORE_ASK.test(x)) && !(["seller", "landlord", "broker", "tenant"].includes(String(out.category || "")))) {
    // a line that says we have nothing at a price («حالياً ما عندنا شي بحدود 59 الف») is not a price above his budget
    const asked = Math.max(0, ...t.flatMap((x) => x.split(/\n+/)).filter((l) => !/ما\s*(عندنا|متوفر|في\s*عندنا)|مب\s*متوفر/.test(l)).map(fgPrices).flat());
    if (asked >= budget + 3) {
      t = t.flatMap((x) => { if (!FG_VISIT_Q.test(x)) return [x]; const rest = x.split(/\n+/).filter((l) => !(l.length <= 90 && FG_VISIT_Q.test(l))).join("\n").trim(); return rest ? [rest] : []; });
      if (t.length >= 3) t[t.length - 1] = `${t[t.length - 1]}\n\n${FG_MORE_LINE}`; else t.push(FG_MORE_LINE); // only 3 messages go out
      fixes.push("r178_budget");
    }
  }
  //    e. a real question answered with small talk only (Ahmed 6 Dec 2026: the developer الشاعر asked «كيف ماشي زبائن» on 5 Dec
  //       and got «الحمدلله»): when every line is a courtesy («الحمدلله» / «تمام» / «العفو» …) and his newest messages still ask
  //       something beyond greetings, nothing goes out and the chat is handed to us with his words
  if (newest && t.length && ["none", "", "undefined"].includes(String(out.action || "none")) && fgOnlyCourtesy(t.join(" ")) && fgRealQuestion(newest)) {
    t = [];
    out.action = "handoff";
    out.handoff_reason = `ما انرد: سؤاله كان بيروح له رد مجاملة بس. آخر كلامه: «${String(newest).trim().slice(-160)}»`;
    fixes.push("filler_to_question");
  }
  //    f. an owner asking how his listing is doing («كيف ماشي زبائن» / «حد سأل عن الفيلا ؟») gets real numbers from us, never the
  //       model's guess (6 Dec dry run: «في زبائن بس أغلبهم يدوروا مساحات أكبر» + «اسمك الكريم ؟» to the same owner): handed to us
  if (newest && ["seller", "landlord", "owner"].includes(String(out.category || "")) && FG_OWNER_STATUS.test(fgNorm(newest)) && !["send_location", "send_lockbox", "send_owner_number"].includes(String(out.action || ""))) {
    t = [];
    out.action = "handoff";
    out.handoff_reason = `المالك يسأل عن حركة عقاره، يحتاج رد منا بالأرقام الحقيقية (الطلبات والزيارات). آخر كلامه: «${String(newest).trim().slice(-160)}»`;
    fixes.push("owner_status");
  }
  //    g. a bare refusal («لا اخت رانيا ما ينفع», 6 Dec, rulebook 1.31): a «ما ينفع / ما يصير / مب ممكن» of 7 words or less with no
  //       reason and nothing that IS possible never goes alone; the chat is handed to us to write the full rule
  if (t.length && fgBareRefusal(t.join("\n"))) {
    out.handoff_reason = `ما انرد: الرد كان رفض بدون شرح ولا بديل («${t.join(" ").slice(0, 60)}»). اكتب القاعدة كاملة وإيش اللي ينفع. آخر كلامه: «${String(newest || said).trim().slice(-160)}»`;
    t = [];
    if (["none", "", "undefined"].includes(String(out.action || "none"))) out.action = "handoff";
    fixes.push("bare_refusal");
  }
  //    h. «و» glued to a phone number breaks tap-to-call (Ahmed 6 Dec, rulebook 1.33): a space goes between them
  t = t.map((x) => { const y = x.replace(/([0-9٠-٩]{4,})و(?=\s|[0-9٠-٩]|$)/g, "$1 و").replace(/(^|[\s(،,])و(?=[0-9٠-٩]{4,})/g, "$1و "); if (y !== x) fixes.push("unglue_numbers"); return y; });
  //    i. R179 (Ahmed 6 Dec, conflict ت7 closed: «نلغيها ويسأل بصمت وما يرد على العميل الا لما يوصل الجواب»): a model line
  //       «سألنا صاحب الفيلا ونرد عليك» / «بسأل المالك وبرد عليك» never goes out. When nothing else is left, the question is
  //       routed like any unknown fact (R138: asked quietly, answered with the answer)
  if (t.some((x) => FG_ASK_OWNER.test(x))) {
    t = t.flatMap((x) => { if (!FG_ASK_OWNER.test(x)) return [x]; const rest = x.split(/\n+/).filter((l) => !FG_ASK_OWNER.test(l)).join("\n").trim(); return rest ? [rest] : []; });
    if (!t.some((x) => !/[؟?]\s*$/.test(x)) && ["none", "", "undefined"].includes(String(out.action || "none"))) {
      t = [];
      out.action = "handoff";
      out.handoff_reason = `سؤال ما عندي جوابه: ${String(newest || said).trim().replace(/\s+/g, " ").slice(-120)}`;
    }
    fixes.push("ask_owner_promise");
  }
  if (fixes.length) { out.reply_messages = t.slice(0, 3); out.final_guard = [...new Set(fixes)]; }
  return out;
}
// R179: «سألنا صاحب … ونرد» / «بسأل المالك وبرد عليك» / «بنتواصل مع المالك ونرجع لك»
export const FG_ASK_OWNER = /(ب|بن|ن)سأل\s*(ال)?(مالك|صاحب)[^\n]{0,40}(ن|ب|بن|و)?(رد|رجع)|سألنا\s*(ال)?(مالك|صاحب)|(بنتواصل|بنكلم|بنشيك)\s*(مع\s*)?(ال)?(مالك|صاحب)[^\n]{0,30}(ن|ب|بن|و)?(رد|رجع)/;
export function fgBareRefusal(x: string) {
  const s = String(x || "");
  if (!/(ما|مب|مو|غير)\s*(ينفع|يصير|ممكن|نقدر|يمدي|مسموح)|مستحيل/.test(s)) return false;
  if (s.replace(/[^\p{L}\p{N}\s]/gu, " ").trim().split(/\s+/).length > 7) return false;
  return !/(لان|لأن|عشان|بس\s|لكن|واذا|اذا|إذا|يكون|نقدر\s|تقدر|ممكن\s+ن|في\s*المكتب|بدال|بدل|البديل|شيك|https?:\/\/)/.test(s);
}
const FG_OWNER_STATUS = /(كيف|شو|وش|ايش)\s*(ماشي|ماشيه|الوضع|الحركه|السوق|الاخبار|اخبار)\s*(ال)?(زبا[يئ]ن|زبون|بيع|فلل|فيلا|فله|بيت|عقار)|(زبا[يئ]ن|زبون|مشتري|مشترين)\s*(كيف|ماشي|في|فيه)|(حد|احد|اي\s*حد|اي\s*احد)\s*(سال|تواصل|شاف|زار|جا|جاء|حجز|طلب)|(كم)\s*(حد|واحد|زبون)\s*(سال|شاف|زار)|اخبار\s*(ال)?(فلل|فيلا|فله|بيت|بيع|عقار)|ما\s*(في|فيه|شي)\s*(زبا[يئ]ن|زبون)/;
const fgNorm = (s: any) => String(s || "").replace(/[ً-ْـ]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي");
const FG_COURTESY = /الحمد\s*لله|الحمدالله|بخير|تمام|طيب|زين|الله\s*يسلمك|يسلمك|حياك(م)?(\s*الله)?|العفو|هلا|اهلا(\s*وسهلا)?|مساء\s*النور|صباح\s*النور|وعليكم\s*السلام(\s*ورحمه\s*الله(\s*وبركاته)?)?|وانت(ي)?\s*بخير|الله\s*يعافيك|ان\s*شاء\s*الله|وياك|ويسلمك|مشكور|شكرا|و\s*/g;
export function fgOnlyCourtesy(reply: string) {
  const r = fgNorm(reply).replace(/[^\p{L}\s]/gu, " ").trim();
  return r.length > 0 && r.replace(FG_COURTESY, " ").trim().length === 0;
}
const FG_GREET = /السلام\s*عليكم(\s*ورحمه\s*الله(\s*وبركاته)?)?|(مساء|صباح|مسا)\s*(الخير|النور|الورد)|كيف\s*(ال)?(حال|احوال)(ك|كم|ج)?|كيفك|كيفكم|شخبارك|شخباركم|شلونك|علومك|اخبارك|عساك(م)?\s*(طيب|بخير)|ان\s*شاء\s*الله\s*(طيب|بخير)|جزاك(م)?\s*الله\s*خير(ا)?|شكرا(\s*لك)?|مشكور|يعطيك\s*العافيه|(^|\s)(يا\s*)?(اختي|اخوي|اخي|اخت|الغالي|عزيزي|شيخ)(?=\s|$)/g;
const FG_Q_WORD = /(^|\s)(كيف|وش|ايش|شو|متي|كم|هل|وين|ليش|ليه|منو|مين|شنو)(\s|$)/;
// his newest messages still ask something once greetings, how-are-you and thanks are taken out
export function fgRealQuestion(newest: string) {
  const r = fgNorm(newest).replace(FG_GREET, " ").replace(/[^\p{L}\s؟?]/gu, " ").replace(/\s+/g, " ").trim();
  if (!/[؟?]/.test(r) && !FG_Q_WORD.test(r)) return false;
  const words = r.replace(/[؟?]/g, " ").split(" ").filter((w) => w.length >= 3 && !/^(كيف|وش|ايش|متي|هل|وين|ليش|ليه|منو|مين|شنو|انت|انتي|الله|عندك|عندكم)$/.test(w));
  return words.length >= 1;
}
const FG_BROKER_PROMISE = /حق(ك|كم)\s*محفوظ|(لك|لكم)\s*نصيب|نعطي(ك|كم)\s*(نسب|حص)/;
export const FG_MORE_LINE = "السعر فوق الميزانية اللي ذكرتها شوي تقدر تزيد ؟";
const FG_MORE_ASK = /تزيد|فوق\s*(ال)?ميزاني/;
const FG_VISIT_Q = /(متى|وقت)\s*(يناسبك|يناسبكم|تحب|تبي)\s*(ت|ن)?(زور|شوف|مر)|تزور(ها|ه|ين|ون)?\s*؟|نرتب\s*لك\s*زيار|هذي\s*(ال)?(فيلا|فله|بيت)\s*؟|(هذي|هذا)\s*(ت|ي)?ناسبك\s*؟/;
const fgDigits = (s: any) => String(s || "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));
// thousands named in a line: «64 الف», «64,000», «64000»
function fgPrices(x: string) {
  const s = fgDigits(x); const out: number[] = [];
  for (const m of s.matchAll(/(^|[^0-9])([0-9]{2,3})\s*(الف|ألف|آلاف|k\b)/gi)) out.push(Number(m[2]));
  for (const m of s.matchAll(/(^|[^0-9])([0-9]{2,3})[,٬.]?000(?![0-9])/g)) out.push(Number(m[2]));
  return out.filter((n) => n >= 15 && n <= 500);
}
// the top of the budget he gave in his last messages («ميزانيتي 50», «حدود ٣٥ الى ٤٠ الف», «معي 45 الف»); 0 = none said
export function fgBudget(said: string) {
  const s = fgDigits(said);
  if (!/ميزاني|حدود|بحدود|(^|[^ء-ي])(معي|معاي|عندي)([^ء-ي]|$)|اقصى|أقصى|ما\s*(ي|ت)زيد|budget/i.test(s)) return 0;
  if (/ايجار|إيجار|للايجار|للإيجار|شهري|بالشهر|ريال\s*(في|بال)\s*الشهر/.test(s)) return 0;
  const m = s.match(/(ميزاني\S*|حدود|بحدود|(?<![ء-ي])(?:معي|معاي|عندي)(?![ء-ي])|اقصى|أقصى|budget)[^0-9]{0,15}([0-9]{2,3})(\s*(الى|إلى|الين|لين|-|و|او|أو)\s*([0-9]{2,3}))?\s*(الف|ألف|k)?/i);
  if (!m) return 0;
  if (!m[6] && !/ميزاني|حدود|budget/i.test(m[1])) return 0;            // «عندي 25 سنة» is not a budget: a unit or the word
  const top = Math.max(Number(m[2] || 0), Number(m[5] || 0));
  return top >= 15 && top <= 400 ? top : 0;
}
const FG_SEND_AWAY = /(^|[\s،,.])(تواصل|كلم|اتصل|راسل)\s*(معهم|معاهم|فيهم|عليهم|بهم|مع\s*(المعلن|الوسيط|اللي\s*نزل|المكتب\s*الثاني))|(^|[\s،,.])(كلمهم|راسلهم|كلموهم)($|[\s،,.!])/;
// R141 (Ahmed 30 Nov 2026): a broker (ضياء) filmed «فيلا في بركاء بـ 20 ألف» on Radwan's villa, which carries our Barka sign, so
// people write to us about that video. They get one line, «هذا الفيديو مب تابع لنا», and nothing more on it, even when they say
// the number on the sign is ours. A question about another property later is answered as usual.
export const V20_LINE = "إذا تقصد فيديو الفيلا اللي في بركاء بـ 20 ألف، هذا الفيديو مب تابع لنا";
export const V20_PHOTO_LINE = "هذا الإعلان مب تابع لنا";
const V20_MARK = "هذا الفيديو مب تابع لنا";
const V20_TOLD_OLD = /(ال)?(اعلان|إعلان|فيديو)\s*(هذا\s*)?(مو|مب|ما)\s*(هو\s*)?تابع\s*لنا/;
const V20_PRICE = /(^|[^0-9٠-٩۰-۹])(٢٠|20|۲۰)(\s*[,٬.]?\s*(٠٠٠|000|۰۰۰))?(?![0-9٠-٩۰-۹])\s*(الف|ألف|آلاف|الاف|ريال|ر\.?ع)|(^|[^0-9٠-٩۰-۹])(٢٠|20|۲۰)\s*[,٬.]\s*(٠٠٠|000|۰۰۰)(?![0-9٠-٩۰-۹])|عشرين\s*(الف|ألف)|DgKTpoDoaeK/i;
// the video showed a villa: villa / house / video words (whole words for «ريل»)
const V20_PROP = /فيل|فله|فلل|(^|[^ء-ي])(بيت|بيوت|منزل|منازل)($|[^ء-ي])|فيديو|مقطع|(^|[^ء-ي])(ال)?ريل($|[^ء-ي])|انست|DgKTpoDoaeK/i;
// 20k as land, an apartment, a down payment or a loan is a real request, and so is a burst that names another price or rent
const V20_NOT = /(^|[^ء-ي])(ال)?(ارض|أرض|اراضي|أراضي|شق[هة]|شقق|مقدم|دفع[هة]|قرض|عربون|اقساط|أقساط|ايجار|إيجار|للايجار|للإيجار)/;
const V20_SIGN = /(الرقم|رقمكم|رقمك|رقم\s*المكتب)[^\n]{0,30}(اللوح|الواجه|البيت|الفيلا|الفله|اليافط|معلق|مكتوب)|نفس\s*(ال)?رقم(ك|كم)?|رقمكم\s*(موجود|مكتوب|معلق)/;
// after the line, only these short replies stay quiet (a new question about anything else is answered)
const V20_ACK = /^[\s.!،,🙏👍😅🤣😂]*(طيب|اوكي|أوكي|اوك|ok|okay|تمام|شكرا|شكراً|مشكور|خلاص|طاف|عادي|سبحان\s*الله|الله\s*يعطيك\s*العافي[ةه]|حسنا|ماشي|اها|آها|اوه|معقول[ةه]?|يمكن|كيف|ليش|غريب[ةه]?)([\s.!،,🙏👍😅🤣😂]|طيب|خلاص|طاف|شكرا|مشكور|كذا|شفته|هو|اخوي|اخي|الغالي)*$/i;
function v20OtherPrice(t: string) {
  const nums = [...String(t).replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).matchAll(/(\d{2,3})\s*(الف|ألف)/g)].map((m) => Number(m[1]));
  return nums.some((n) => n !== 20);
}
function v20Other(t: string) { return V20_NOT.test(t) || v20OtherPrice(t); }
export function video20kGuard(out: any, history: any[]) {
  const body = (h: any) => String(h.transcript || h.body || "");
  // a PHOTO of that ad counts like its reel (92240898, 1 Dec: a screenshot «بيت في بركاء ٢٠ ألف» went to Ahmed as an owner
  // question). Stricter than typed words, because a picture carries areas and other numbers (review 1 Dec): a listing picture,
  // Barka, a house, «20 ألف» with its unit, and no other price on it. Its land area does not make it a land ad.
  const photoAd = (h: any) => {
    const a = h?.property_image_analysis;
    if (!(h?.direction === "inbound" && h?.message_type === "image" && a && a.is_property_listing === true && a.is_property_document !== true)) return false;
    const t = String(a.visible_text || "").replace(/\n+/g, " ").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));
    const big = [...t.matchAll(/(^|[^0-9])(\d{2,3}\s*[,٬.]\s*\d{3}|\d{5,6})(?![0-9])/g)].map((m) => m[2].replace(/[^0-9]/g, ""));
    return /بركا/.test(t) && /(^|[^0-9])20\s*(الف|ألف)|عشرين\s*(الف|ألف)|(^|[^0-9])20\s*[,٬.]\s*000(?![0-9])/.test(t) && /فيل|فله|(^|[^ء-ي])(بيت|منزل)($|[^ء-ي])/.test(t)
      && !/(^|[^ء-ي])(شق[هة]|شقق|مقدم|دفع[هة]|قرض|عربون|اقساط|أقساط|ايجار|إيجار|للايجار|للإيجار|مزرع[هة])/.test(t) && !v20OtherPrice(t) && !big.some((n) => n !== "20000");
  };
  let lo = -1; (history || []).forEach((h: any, i: number) => { if (h.direction === "outbound") lo = i; });
  const msgs = (history || []).slice(lo + 1).filter((h: any) => h.direction === "inbound").map(body).filter((x: string) => x.trim());
  const burst = msgs.join("\n");
  const photo = (history || []).slice(lo + 1).some(photoAd);
  if (!burst.trim() && !photo) return out;
  const wk = Date.now() - 7 * 86400000;
  // (92374446 was told before R141 in other words: «اذا نفس رقمنا فالاعلان مو تابع لنا اخوي» counts too)
  const sentBefore = (history || []).some((h: any) => h.direction === "outbound" && (body(h).includes(V20_MARK) || V20_TOLD_OLD.test(body(h)))
    && new Date(h.message_timestamp || h.created_at || Date.now()).getTime() >= wk);
  // the property word or the reel may be in his message just before ours (91996933: the reel, then «ف بركاء سعره ٢٠ الف»)
  const lately = (history || []).filter((h: any) => h.direction === "inbound").slice(-4).map(body).join("\n");
  const isV20msg = (t: string) => (/DgKTpoDoaeK/i.test(t) || (V20_PRICE.test(t) && (V20_PROP.test(t) || /DgKTpoDoaeK/i.test(lately) || (/بركا/.test(t) && V20_PROP.test(lately))))) && !v20Other(t);
  const isV20 = (msgs.some(isV20msg) || photo) && !v20OtherPrice(burst);
  const lastOurs = lo >= 0 ? body(history[lo]) : "";
  const quietOnly = msgs.every((m: string) => isV20msg(m) || V20_SIGN.test(m) || V20_ACK.test(m.replace(/\s+/g, " ").trim()));
  if (sentBefore && quietOnly && (isV20 || msgs.some((m: string) => V20_SIGN.test(m)) || lastOurs.includes(V20_MARK) || lastOurs.includes(V20_PHOTO_LINE))) {
    out.reply_messages = []; out.action = "none"; out.handoff_reason = null; out.video20k = "quiet";
  } else if (!sentBefore && isV20) {
    const greet = /(^|\s)(السلام|سلام)\s*عليكم/.test(burst) ? ["وعليكم السلام ورحمة الله وبركاته"] : [];
    // another real question in the same burst keeps the model's answer to it (lines about 20k / «مو حسابنا» / the name go)
    const otherAsk = msgs.some((m: string) => !isV20msg(m) && !V20_SIGN.test(m) && !V20_ACK.test(m.trim()) && m.replace(/\s+/g, "").length > 8
      && !/^\s*(ال)?(سلام|السلام|مرحبا|هلا|صباح|مساء)/.test(m));
    const kept = otherAsk ? (out.reply_messages || []).flatMap((x: any) => String(x || "").split(/\n+/)).map((l: string) => l.trim())
      .filter((l: string) => l && !/^\s*وعليكم\s*السلام/.test(l) && !/^\s*تفضل(ي|وا?)?(\s+(اخوي|اختي|أخوي|أختي))?\s*$/.test(l) && !/(20|٢٠|عشرين)|تابع\s*لنا|حسابنا|تزيد\s*شوي|اسمك\s*الكريم/.test(l)) : [];
    // he sent a picture of the ad, not the reel: «الإعلان», in the words Ahmed approved (1 Dec)
    const byPhoto = photo && !msgs.some(isV20msg);
    out.reply_messages = [[...greet, byPhoto ? V20_PHOTO_LINE : V20_LINE].join("\n\n"), ...(kept.length ? [kept.join("\n")] : [])];
    if (!kept.length) { out.action = "none"; out.handoff_reason = null; }
    out.video20k = "told";
  } else return out;
  out.crm_note = `فيديو الـ 20 ألف (مب تابع لنا، R141)${out.crm_note ? `\n${out.crm_note}` : ""}`.slice(0, 1000);
  return out;
}
// R153 (Ahmed 1 Dec 2026: «نخلي العقل يسأل كل زبون جديد شفتنا وين عشان نعرف اي منصة تجيب زباين … بس لازم السؤال ينسأل في وقت
// مناسب»): one question, once, and only at a good moment: a plain answer about a property he is asking about. Never in our first
// replies, next to another question, with a location, in price / bank / deal talk, after a «no» or a goodbye, or when the chat
// already shows where he came from (a link, an ad click, a picture or video, his own words). What the chat shows is saved too.
export const R153_Q = "شفتنا وين اذا ما عليك امر ؟";
const R153_ASKED = /شفتنا\s*وين|وين\s*شفت(نا|\s*(ال)?[اإ]علان)|من\s*وين\s*(عرفتنا|وصلت\s*لنا)/;
const R153_LINKS = [
  { n: "انستغرام", re: /instagram\.com|instagr\.am/i }, { n: "تيك توك", re: /tiktok\.com/i }, { n: "يوتيوب", re: /youtu\.?be/i },
  { n: "فيسبوك", re: /facebook\.com|fb\.watch|fb\.me/i }, { n: "عمان ريل", re: /omanreal/i }, { n: "السوق المفتوح", re: /opensooq/i }, { n: "سناب شات", re: /snapchat\.com/i },
];
const R153_PLATFORMS = [
  { n: "انستغرام", re: /[اإ]نست(ا|[غقج]را)|(^|[^a-z])insta/i }, { n: "تيك توك", re: /تي?ك\s*تو?ك|tik\s*tok/i }, { n: "يوتيوب", re: /يوتي?وب|you\s*tube/i },
  { n: "فيسبوك", re: /فيس\s*بوك|(^|[^ء-ي])(ال)?فيس($|[^ء-ي])|facebook/i }, { n: "سناب شات", re: /(^|[^ء-ي])(ال)?سناب(\s*شات)?($|[^ء-ي])|(^|[^a-z])snap(chat)?($|[^a-z])/i },
  { n: "عمان ريل", re: /عمان\s*ريل|oman\s*real/i }, { n: "السوق المفتوح", re: /السوق\s*المفتوح|open\s*sooq/i }, { n: "قوقل", re: /(^|[^ء-ي])(قوقل|جوجل)($|[^ء-ي])/ },
  { n: "لوحة على العقار", re: /(ال)?لوح[ةه]|يافط[ةه]/ }, { n: "واتساب (قروب أو حالة)", re: /حال[ةه]\s*(ال)?وات|قروب|جروب/ },
  { n: "من أحد يعرفنا", re: /صديق|صاحبي|ربيعي|(واحد|[اأ]خوي|ولد\s*عمي)\s*(قال|خبر|عطا|رسل|ارسل)|زميل|نصحني|عن\s*طريق\s*(واحد|شخص|احد|أحد)/ },
];
// the platform he names first, and never one he says he does not use («في الفيسبوك، ما استخدم انستغرام» is Facebook)
export function seenOn(t: string) {
  const x = String(t || ""); let best = "", at = Infinity;
  for (const p of R153_PLATFORMS) {
    const m = x.match(p.re); if (!m || m.index === undefined) continue;
    if (/(^|\s)(ما|مب|مو|مش|لا|بدون)\s+(\S+\s*){0,2}$/.test(x.slice(Math.max(0, m.index - 30), m.index))) continue;
    if (m.index < at) { at = m.index; best = p.n; }
  }
  return best;
}
// talk the question must stay out of (his words), and replies it must never follow (ours)
const R153_HIS_NO = /تفاوض|تخفيض|خصم|[اآ]خر\s*(سعر|كم)|نهائي|غالي|كم\s*(ال)?(سعر|[اإ]يجار)|بكم|عربون|مقدم|قرض|بنك|تمويل|حول[ت]?|مبلغ|عقد|ملكي|نصاب|كذاب|شكوى|ما\s*رديتوا|ما\s*تردون/;
const R153_OUR_NO = /نتكلم في[هة]?|السعر|ناسبتك|ناسبك|انباع|انحجز|محجوز|ما\s*(عاد\s*)?متوفر|ما\s*عندنا|مب\s*تابع|مو\s*تابع|ما\s*تابع|نعتذر|السموح[ةه]|العفو|الله\s*(يسهل|يوفق|يكتب|يعطيك)|مع\s*السلام[ةه]|في\s*[اأ]مان|وصل|العقد|الملكي[ةه]|ارسل\s*لنا|تشرفنا\s*$|لوكيشن|الموقع/;
// history: the chat rows the agent read (oldest first). notes: the client's saved notes. Sets out.seen_on (what to save) or adds
// the question (out.guard_r153 = "asked").
export function sourceAskGuard(out: any, history: any[], notes = "") {
  const body = (h: any) => String(h?.transcript || h?.body || "");
  const hist = history || [];
  const outb = hist.filter((h: any) => h.direction === "outbound"), inb = hist.filter((h: any) => h.direction === "inbound");
  if (/شافنا في:/.test(String(notes || ""))) return out;
  let lo = -1; hist.forEach((h: any, i: number) => { if (h.direction === "outbound") lo = i; });
  const burstRows = hist.slice(lo + 1).filter((h: any) => h.direction === "inbound");
  const burst = burstRows.map(body).join("\n");
  // 1. what the chat already shows: an ad click, a link, or the platform in his own «شفت…» sentence
  const allIn = inb.map(body).join("\n");
  const link = R153_LINKS.find((p) => p.re.test(allIn));
  const told = inb.map(body).find((t: string) => /شفت|شايف|[اإ]علان|عن\s*طريق|من\s*(ال)?(انست|تيك|يوتيوب|فيس|سناب)/.test(t) && seenOn(t));
  if (inb.some((h: any) => h.referral)) out.seen_on = "إعلان ممول (ميتا)";
  else if (link) out.seen_on = link.n;
  else if (told) out.seen_on = seenOn(told);
  // 2. his answer to our question: the short reply right after it
  else if (lo >= 0 && R153_ASKED.test(body(hist[lo])) && burst.replace(/\s+/g, " ").trim().length <= 60) { const p = seenOn(burst); if (p) out.seen_on = p; }
  if (out.seen_on) return out;
  // 3. ask
  const texts = (out.reply_messages || []).map((x: any) => String(x || "")).filter((x) => x.trim());
  if (!texts.length || String(out.action || "") !== "none" || !out.property_id) return out;                  // a plain answer about a property
  if (!["buyer", "tenant"].includes(String(out.category || ""))) return out;
  if (outb.filter((h: any) => body(h).replace(/\s+/g, "").length > 20).length < 1 || outb.length < 2 || outb.length > 12) return out;   // not our first replies, not an old chat
  if (outb.some((h: any) => R153_ASKED.test(body(h)))) return out;                                             // once
  if (texts.some((t) => /[؟?]/.test(t) || R153_OUR_NO.test(t))) return out;                                    // no other question, no «no», no goodbye
  if (hist.some((h: any) => h.direction === "inbound" && (["image", "video"].includes(String(h.message_type || "")) || h.property_link_key))) return out;
  if (R153_HIS_NO.test(inb.slice(-6).map(body).join("\n"))) return out;
  if (out.video20k || out.fact_handoff || out.guard_r151_call_topic || out.handoff_reason) return out;
  out.reply_messages = [...texts, R153_Q]; out.guard_r153 = "asked";
  return out;
}
// </final-send-guard>
// <fact-guard>
// R134 (Ahmed 29 Nov 2026: «ليش دايما تتكرر؟ … تعالجوا الموضوع من جذوره»): the model may only say what it was given. Two kinds
// of fact were said with nothing behind them for that property:
//  - a distance or a drive time: «تبعد عن بداية مسقط المعبيلة حوالي 30 كم يعني نص ساعة» to a Rumais villa buyer (97469080) was the
//    Sumhan villas' saved answer. A distance figure must be written on the chosen property's own line (its saved answers or the
//    computed «المسافة بالسيارة»), or the client said it. Otherwise the line goes and R129's «الافضل تشوف المنطقة» answers instead.
//  - a delivery / readiness time («خلال شهر», «لمسات بسيطة», «جاهزة بالكامل», «التسليم بعد …») must be on the chosen property's
//    own line. Otherwise the line goes; when the client asked about it, the question goes to Ahmed (R41) instead of a guess.
//  - a price or an area (… الف / ريال / م² / متر) must be written somewhere the model was given (the properties, the knowledge,
//    the brain, the chat). Otherwise nothing is sent and Ahmed is told which figure («فحص المعلومات:»).
// own = the chosen property's line (with its saved answers and distances) and the general saved answers; all = everything the
// model was given; said = the client's last messages. It only takes lines out or hands over; it never adds a fact.
const FX_AR = "٠١٢٣٤٥٦٧٨٩";
function fxDigits(s: any) { return String(s || "").replace(/[٠-٩]/g, (d: string) => String(FX_AR.indexOf(d))).replace(/(\d)[,٬](?=\d{3}\b)/g, "$1"); }
function fxNorm(s: any) { return fxDigits(s).replace(/[ً-ْـ]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/[^\p{L}\p{N}.]+/gu, " ").replace(/\s+/g, " ").trim(); }
function fxNumbers(s: any) {
  const out = new Set<number>();
  const re = /(\d+(?:\.\d+)?)\s*(الف|ألف|آلاف|الاف|k\b)?/gi;
  const t = fxDigits(s);
  let m: any;
  while ((m = re.exec(t))) {
    const n = Number(m[1]); if (!Number.isFinite(n)) continue;
    out.add(n); if (m[2]) out.add(n * 1000); if (n >= 1000 && n % 1000 === 0) out.add(n / 1000);
  }
  return out;
}
const FX_DIST = /\d+(?:\.\d+)?\s*(كم|كيلو|كلم|km)(?![ء-ي])|\d+\s*(دقيق|دقايق|دقائق)|نص\s*ساع|ربع\s*ساع|ساع[ةه]\s*(الا\s*ربع\s*)?بالسيار|تبعد|يبعد|بعيد[ةه]?\s*عن|المساف[ةه]/;
const FX_WHEN = /خلال\s*(\d+\s*)?(شهر|شهور|اشهر|أشهر|اسبوع|أسبوع|اسابيع|أسابيع|يوم|ايام|أيام)|جاهز[ةه]?\s*بالكامل|لمسات|موعد\s*التسليم|التسليم\s*(بعد|خلال|في|يكون)|تتسلم|تكتمل/;
const FX_WHEN_ASK = /تسليم|تتسلم|استلام|جاهز|تخلص|يخلص|تكتمل|يكتمل|متى\s*(تجهز|يجهز|تنتهي|ينتهي)|تشطيب/;
const FX_MONEY = /(\d+(?:\.\d+)?)\s*(الف|ألف|آلاف|الاف|ريال|ر\.?ع|م²|م2|متر|مترمربع)/g;
const FX_AREA_LINE = "الافضل تشوف المنطقة بنفسك لما تزور عشان تتأكد اذا تناسبك";
// an office note that reached a reply (95899468: «هامش التفاوض 1000 فقط»)
const FX_OFFICE = /هامش\s*(ال)?تفاوض|صافي\s*(ال)?مالك|لنفس\s*المالك|المشتري\s*الثاني|ملكي[ةه]\s*باسم|سند\s*(ال)?ملكي|قطع[ةه]\s*(رقم\s*)?\d{3,}|عمول[ةه][^\n]{0,20}\d/;
// R135 (Ahmed 29 Nov 2026: «التفاوض … ما يصير نذكر للزبون الا لما يجينا المكتب او نلتقي معاه عند العقار»): no reply line talks
// about negotiation room, a lower / last / final price or a discount. Only the fixed wordings pass (R2 «شوف العقار أول واذا ناسبك
// نتكلم في السعر», R42 «بالنسبة للسعر نعم ثابت», the meeting / office / property line), and never with a figure in them.
const FX_NEGO = /تفاوض|نتفاوض|مفاوض|ينزل\s*(السعر|المالك|شوي|شي|لك|ل?\d)|المالك\s*(ينزل|يقبل\s*ب|راضي\s*ب)|ننزل|نزلنا|نزله|تنزيل\s*(في\s*)?السعر|نزول\s*(في\s*)?السعر|خصم|تخفيض|اخر\s*سعر|السعر\s*(ال)?نهائي|افضل\s*سعر|نراعيك|بنراعيك|مجال\s*(في\s*السعر|بالسعر|للسعر)|فيه\s*مجال|في\s*مجال\s*(في\s*)?(السعر|للتفاوض)/;
const FX_NEGO_OK = /شوف العقار اول|نتكلم في السعر|نتكلم فيه لما|السعر (نعم )?ثابت|نعم ثابت|في الاجتماع|في المكتب|عند العقار|غير قابل للتفاوض|ما في تفاوض|مافي تفاوض/;
const FX_NEGO_LINE = "بالنسبة للسعر نتكلم فيه لما نلتقي عند العقار او تزورنا في المكتب";
// R135 (dry run of 98272287, 28 Nov: «مرينا هناك وحصلت المالك موجود … دخلت وألقيت نظرة … عجبني … كم آخر سعر البيت؟» got «شوف
// العقار أول»): a client who says he has seen it and asks the last price is a serious buyer (R42): no reply, Ahmed answers him.
const FX_SEEN = /مرينا|زرت|زرناه|زرناها|رحت\s*(شفت|اشوف|عند|للبيت|للفيلا)|رحنا\s*(شفنا|نشوف|عند)|شفت(ه|ها)?\s*(البيت|الفيلا|الفله|العقار|امس|اليوم|من\s*داخل)|شفناه|شفناها|دخلت|دخلنا|القيت\s*نظر|عاينت|عاينا|كنت\s*هناك|كنا\s*هناك|حصلت\s*المالك/;
const FX_LAST_ASK = /اخر\s*سعر|اخرك|اخر\s*شي|السعر\s*(ال)?نهائي|ينزل|تنزل|تفاوض|مجال|خصم|كم\s*تبيع(ه|ها)?\s*(لي|نهائي)/;
export function factGuard(out: any, own: string, all: string, said = "") {
  const msgs = (out.reply_messages || []).map((x: any) => String(x || ""));
  if (!msgs.length) return out;
  const saidN = fxNorm(said);
  if (FX_SEEN.test(saidN) && FX_LAST_ASK.test(saidN) && msgs.some((m: string) => /شوف (العقار|الفيلا|البيت|الشقه|الارض) اول/.test(fxNorm(m)))) {
    out.reply_messages = []; out.action = "handoff"; out.fact_handoff = true;
    out.handoff_reason = `مشتري جاد: قال إنه شاف العقار ويسأل عن آخر سعر: ${saidN.slice(-160)}`;
    out.fact_guard = ["seen_asks_last_price"];
    return out;
  }
  // R135 (dry run: «متى يناسبك تزور ؟ / اسمك الكريم ؟ / شوف العقار أول واذا ناسبك نتكلم في السعر»): the price line comes before the
  // questions, so the reply still ends with the question
  {
    const pi = msgs.findIndex((m: string) => /^شوف (العقار|الفيلا|البيت|الشقه|الارض) اول/.test(fxNorm(m)) && !/؟/.test(m));
    const qi = msgs.findIndex((m: string) => /؟\s*$/.test(m) && m.length <= 80);
    if (pi > 0 && qi >= 0 && qi < pi) { const [line] = msgs.splice(pi, 1); msgs.splice(qi, 0, line); out.reply_messages = [...msgs]; }
  }
  const ownN = fxNorm(own), ownNums = fxNumbers(own), saidNums = fxNumbers(said), allNums = fxNumbers(all);
  const fixes: string[] = [];
  let distGone = false, whenGone = false, noteGone = false, negoGone = false, linkGone = false;
  const linkSrc = `${own}\n${all}\n${said}`;
  const money: string[] = [];
  const kept = msgs.map((m: string) => m.split(/\n/).filter((line: string) => {
    if (/https?:\/\//.test(line)) {
      // R135: a video / post link must be one the model was given (a property's reel, the chat, a saved answer); a made-up or
      // misremembered code never goes out
      const codes = [...line.matchAll(/(?:instagram\.com\/(?:reel|reels|p|tv)\/|facebook\.com\/share\/[a-z]\/|youtu\.be\/|youtube\.com\/shorts\/|tiktok\.com\/[^\s]*?\/video\/)([A-Za-z0-9_-]{5,})/g)].map((x) => x[1]);
      if (codes.some((c) => !linkSrc.includes(c))) { linkGone = true; return false; }
      return true;
    }
    const d = fxDigits(line), n = fxNorm(line);
    if (FX_OFFICE.test(line)) {
      // the line with the office note goes (the ad is one line per fact, so the rest of the ad stays)
      noteGone = true; return false;
    }
    if (FX_NEGO.test(n) && (!FX_NEGO_OK.test(n) || /\d/.test(d))) { negoGone = true; return false; }
    if (FX_DIST.test(d)) {
      const nums = [...d.matchAll(/(\d+(?:\.\d+)?)/g)].map((x) => Number(x[1]));
      const phr = n.match(/نص ساعه|ربع ساعه/g) || [];
      const ok = (nums.length > 0 || phr.length > 0) && nums.every((x) => ownNums.has(x) || saidNums.has(x)) && phr.every((x) => ownN.includes(x));
      if (!ok) { distGone = true; return false; }
    }
    if (FX_WHEN.test(d)) {
      const keys = (n.match(/خلال (\d+ )?(شهر|شهور|اشهر|اسبوع|اسابيع|يوم|ايام)|جاهزه? بالكامل|لمسات|تكتمل/g) || []);
      const nums = [...d.matchAll(/(\d+)/g)].map((x) => Number(x[1]));
      const ok = keys.every((k) => ownN.includes(k)) && nums.every((x) => ownNums.has(x) || saidNums.has(x) || allNums.has(x));
      if (!ok) { whenGone = true; return false; }
    }
    for (const x of d.matchAll(FX_MONEY)) { const v = Number(x[1]); if (!allNums.has(v) && !saidNums.has(v)) money.push(x[0]); }
    return true;
  }).join("\n").trim()).filter((m: string) => m.replace(/[^ء-يA-Za-z0-9]/g, "").length > 0);
  if (money.length) {
    out.reply_messages = []; out.action = "handoff"; out.fact_handoff = true;
    out.handoff_reason = `فحص المعلومات: الرد كان فيه «${[...new Set(money)].slice(0, 3).join("، ")}» وهذا مو مكتوب في بيانات العقار ولا في المحادثة، فما انرسل. ${String(out.intent || "").slice(0, 120)}`.trim();
    out.fact_guard = ["money_not_written"];
    return out;
  }
  if (whenGone && FX_WHEN_ASK.test(fxNorm(said))) {
    out.reply_messages = []; out.action = "handoff"; out.fact_handoff = true;
    out.handoff_reason = `سؤال ما عندي جوابه: ${fxNorm(said).slice(0, 160)} (وقت التسليم أو الجاهزية مو مكتوب لهذا العقار)`;
    out.fact_guard = ["when_not_written"];
    return out;
  }
  if (linkGone && !kept.length) {
    out.reply_messages = []; out.action = "handoff"; out.fact_handoff = true;
    out.handoff_reason = `فحص المعلومات: الرد كان فيه رابط فيديو مو مسجل لأي عقار، فما انرسل. ${String(out.intent || "").slice(0, 120)}`.trim();
    out.fact_guard = ["link_not_written"];
    return out;
  }
  if (!distGone && !whenGone && !noteGone && !negoGone && !linkGone) return out;
  let t = kept;
  if (negoGone) {
    fixes.push("negotiation");
    // a client who only asked the price («بكم الإيجار») gets the price, and the model's own negotiation line just goes
    // (98187422, 1 Dec: the rent, then «بالنسبة للسعر نتكلم فيه…» nobody asked for). Any other case keeps the line, and a reply
    // is never left empty (review 1 Dec: «اخر كم», «كم نهايته», «غالي»).
    const sn = fxNorm(said);
    const plainPrice = /بكم|كم\s*(ال)?(سعر|ايجار|قيم)|(ال)?(سعر|ايجار)\s*(كم|\?|؟)/.test(sn)
      && !(FX_NEGO.test(sn) || R150_PRICE_TOO.test(String(said || "")) || /اخر|نهاي|اقل|يقبل|مجال|ينقص|ينزل|تنزل|غالي|كثير|شوي|يراع|كاش/.test(sn));
    if (!(plainPrice && t.length) && !t.some((x) => FX_NEGO_OK.test(fxNorm(x)))) {
      const qi = t.findIndex((x) => /؟\s*$/.test(x) && x.length <= 80);
      if (qi >= 0) t.splice(qi, 0, FX_NEGO_LINE); else t.push(FX_NEGO_LINE);
    }
  }
  if (distGone) {
    fixes.push("distance_not_written");
    if (!t.some((x) => x.includes(FX_AREA_LINE))) {
      const qi = t.findIndex((x) => /؟\s*$/.test(x) && x.length <= 80);
      if (qi >= 0) t.splice(qi, 0, FX_AREA_LINE); else t.push(FX_AREA_LINE);
    }
    if (!t.some((x) => /تزور|زيار|تشوف/.test(x) && /؟/.test(x)) && !["send_location", "send_lockbox", "send_owner_number"].includes(String(out.action || ""))) t.push("متى يناسبك تزور ؟");
  }
  if (whenGone) fixes.push("when_not_written");
  if (noteGone) fixes.push("office_note");
  if (linkGone) fixes.push("link_not_written");
  out.reply_messages = t.slice(0, 3);
  out.fact_guard = fixes;
  return out;
}
// R136 (Ahmed 29 Nov 2026: «اللي يزور … بعد الزياره العقل المفروض يسالهم ويتابع معاهم … حتى بخصوص الجادين … ما لازم مرام
// تتدخل هنا»): a buyer who visited and asks the last price is no longer left with no reply while Ahmed is alerted.
// R137 (Ahmed 29 Nov, same day: «ما نريد نذكر لهم … نتكلم مع المالك … نسأله بداية إذا ناسبت الفيلا، بعدين … يجي المكتب … حتى ما
// نذكر له إذا يناسبك عند الفيلا»): two steps, office only, the owner is never named.
//   1. he asks the price and has not said it suits him: «الفيلا ناسبتك ؟» (R136_FIT), nothing about the price.
//   2. he said it suits him (now or in answer to step 1): «بالنسبة للسعر نتكلم فيه في المكتب» + «نرتب لك اجتماع في المكتب، متى
//      يناسبك ؟»; his yes or his time books the meeting (R45 / meetingYes) and that alert reaches Ahmed.
// Once per chat in 7 days: asked again after the invitation, or a deposit / booking question (R79 / R81), or a fixed price
// (R42) stays as before. «لا / ما ناسبتني» to step 1 is left to the model (it asks what did not suit him).
export const R136_PRICE = "بالنسبة للسعر نتكلم فيه في المكتب";
// the invitation names the office only: a meeting «عند العقار» is read as a visit by R121 and meetingYes books «office"
export const R136_INVITE = "نرتب لك اجتماع في المكتب، متى يناسبك ؟";
// R175 (Ahmed 5 Dec 2026, Saturday review: «كل زائر يقول عجبني ينعزم المكتب في نفس الاسبوع بموعد محدد، يوم وساعة بدل متى يناسبك.
// ايوه كذا ممتاز»): the invitation names a day and an hour. The day is the next office day (Sunday to Thursday, never today);
// the hour is 11 in the morning, or 10 / 9 when a pending office meeting already holds it. His yes books that slot (R45 still
// sends Ahmed the «اجتماع:» alert to confirm). R136_INVITE stays as the fallback when no slot can be worked out.
const R175_EARLY_STAGES = new Set(["new", "viewing_scheduled", "viewing_no_show", "viewing_cancelled", "viewing_postponed", "visit"]);
// R177: office call hours, Sunday to Thursday 8 AM to 4 PM Muscat. Returns "weekend", "after_hours" or "" (open).
export function r177OffHours(nowMs: number) {
  const m = new Date(nowMs + 4 * 3600 * 1000); const wd = m.getUTCDay(); const h = m.getUTCHours();
  if (wd === 5 || wd === 6) return "weekend";
  return h >= 8 && h < 16 ? "" : "after_hours";
}
export function r177Line(kind: string) {
  return `السموحة ${kind === "weekend" ? "اليوم إجازة" : "الحين بعد الدوام"} والتواصل في الإجازات وبعد الدوام على الواتساب بس والاتصال متاح من الأحد للخميس من 8 الصبح لين 4 العصر`;
}
export const R175_DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const R175_HOURS = [["11:00", "11 الصبح"], ["10:00", "10 الصبح"], ["09:00", "9 الصبح"]];
// next office day after Muscat «today» (YYYY-MM-DD): Friday and Saturday are skipped
export function r175Day(todayM: string) {
  const d = new Date(`${todayM}T00:00:00Z`);
  for (let i = 1; i <= 7; i++) {
    const n = new Date(d.getTime() + i * 86400000), wd = n.getUTCDay(); // 0 Sunday … 6 Saturday
    if (wd >= 0 && wd <= 4) return { date: n.toISOString().slice(0, 10), name: R175_DAYS[wd] };
  }
  return null;
}
// busy = «YYYY-MM-DD HH:MM» slots already held by pending meetings
export function r175Slot(todayM: string, busy: string[] = []) {
  const day = r175Day(todayM);
  if (!day) return null;
  const h = R175_HOURS.find(([t]) => !busy.some((b) => String(b).includes(`${day.date} ${t}`))) || R175_HOURS[0];
  return { date: day.date, time: h[0], text: `نرتب لك اجتماع في المكتب يوم ${day.name} الساعة ${h[1]} يناسبك ؟` };
}
// the slot our last invitation named, for the booking when he says yes («يوم الأحد الساعة 11 الصبح» → next Sunday 11:00)
export function r175InviteSlot(invite: string, sentAtIso: string) {
  const m = String(invite || "").match(/نرتب لك اجتماع في المكتب يوم (\S+) الساعة (\d{1,2}) الصبح/);
  if (!m) return null;
  const wd = R175_DAYS.indexOf(m[1]);
  if (wd < 0) return null;
  const sent = new Date(new Date(sentAtIso).getTime() + 4 * 3600000); // Muscat
  for (let i = 1; i <= 7; i++) {
    const n = new Date(Date.UTC(sent.getUTCFullYear(), sent.getUTCMonth(), sent.getUTCDate()) + i * 86400000);
    if (n.getUTCDay() === wd) return { date: n.toISOString().slice(0, 10), time: `${m[2].padStart(2, "0")}:00` };
  }
  return null;
}
export function r136Fit(type: any) {
  const t = String(type || "");
  if (/villa|townhouse/.test(t)) return "الفيلا ناسبتك ؟";
  if (t === "apartment") return "الشقة ناسبتك ؟";
  if (t === "house") return "البيت ناسبك ؟";
  return "العقار ناسبك ؟";
}
const R136_FIT_RE = /^(الفيلا|الشقة) ناسبتك ؟$|^(البيت|العقار) ناسبك ؟$/;
// He already said when or where (dry run 98272287 29 Nov: «افضل عند الڤيلا فترة العصر … من 4 ونص لحد 5»): no second invitation, the
// silent handoff stays so a person confirms the time he gave. (Review 29 Nov: «المساحة» and «اقل من 60» are not a time.)
const R136_WHEN = /الساع[ةه]|[0-9٠-٩]{1,2}\s*(و\s*نص|ونص|:[0-9٠-٩])|من\s*[0-9٠-٩]{1,2}\s*(ل|الى|إلى|لين|لحد|-)|العصر|عصرا|الصبح|الصباح|المغرب|الظهر|بالليل|المساء|(^|\s)(المسا|مسا)(\s|$)|بكره|بكرة|بكرا|باجر|السبت|الاحد|الأحد|الاثنين|الإثنين|الثلاثاء|الاربعاء|الأربعاء|الخميس|الجمعه|الجمعة|عند\s*ال(ڤ|ف)يل|عند\s*(البيت|العقار)/;
const R136_ASK = /تخف[ضي]|تخفيض|يخفض|ينقص|تنقص|[اأ]رخص|اخر\s*سعر|آخر\s*سعر|اخرك|آخرك|اخر\s*شي|السعر\s*(ال)?نهائي|نهائي|ينزل|تنزل|تفاوض|مجال|خصم|كم\s*تبيع|بكم|كم\s*السعر|كم\s*سعر/;
const R136_MONEY = /عربون|العربون|حجز|احجز|أحجز|نحجز|يحجز|دفعه|دفعة|مقدم|تحويل|عقد|اوقع|أوقع|توقيع/;
// R137: «it suits me» said in his own words (step 2 straight away), and the yes / no to step 1
const R137_LIKED = /جميل|روع[هة]|عجبت|عجبني|عجبتني|عجبتنا|عجبنا|ناسبتني|ناسبني|ناسبتنا|ناسبنا|مرتاح(ين)?\s*لها/;
const R137_YES = /(^|[\s،.!])(اي|ايه|ايوه|ايوا|إيه|إيوه|اييه|نعم|اكيد|أكيد|تمام|زين|زينه|زينة|حلو|حلوه|حلوة|ممتاز|ممتازه|ممتازة|مناسب|مناسبه|مناسبة|الحمد\s*لله|الحمدلله)([\s،.!؟]|$)|عجب|ناسبت|ناسبني|ناسبنا/;
const R137_NO = /(^|[\s،.!])(لا|لاء|مب|مو|مش)([\s،.!؟]|$)|(ما|مب|مو|مش)\s*(ناسب|عجب|حلو|زين|مناسب|مرتاح)|غالي|صغير|ضيق|بعيد|بفكر|افكر|أفكر|بشاور|اشاور|أشاور|بعدين/;
// review 29 Nov: «ما عجبتني كثير كم اخر سعر» is not «it suits me»
const r137Liked = (t: any) => R137_LIKED.test(String(t || "")) && !R137_NO.test(String(t || ""));
// cheap check first (no database read on most messages)
export function seriousEligible(out: any, fixedPrice: boolean, said = "") {
  const why = String(out.handoff_reason || "");
  if (out.action !== "handoff" || !/^\s*مشتري جاد\s*:/.test(why)) return false;
  if (out.guard_deposit_serious || out.guard_booking_serious) return false; // R79 / R81: money stays with Ahmed
  // active deal, investor, owner… R175c (Sa 5 Dec dry run): a deal row still at a visit stage («زار العقار») is no real deal, so
  // «active_deal» there is read as a buyer (only a deal in negotiation, deposit, finance… keeps money talk with Ahmed)
  if (out.category && out.category !== "buyer" && !(out.category === "active_deal" && out.no_hot_deal === true)) return false;
  const s = String(said || "");
  if (R136_MONEY.test(s) || R136_MONEY.test(why)) return false;
  if (!R136_ASK.test(s)) return false; // the label alone is not a price question
  if (fixedPrice) return false; // R42: «ثابت» is answered by its own rule
  if (R136_WHEN.test(s)) return false; // he gave a time or place: a person confirms it
  if (out.redo || out.owner_instruction) return false; // an owner rewrite is never overridden
  return true;
}
function r136Invite(out: any, note: string, slot: any = null) {
  out.reply_messages = [R136_PRICE, slot?.text || R136_INVITE];
  if (slot?.text) { out.guard_r175_slot = true; out.r175_slot_at = `${slot.date} ${slot.time}`; }
  out.action = "none";
  out.crm_note = `مشتري جاد (R136): العقل عزمه المكتب عشان السعر. ${note}${out.crm_note ? `\n${out.crm_note}` : ""}`.slice(0, 1500);
  out.handoff_reason = null; out.fact_handoff = false; out.serious_invite = true;
  return out;
}
// step 1 or straight to step 2. recentOurs: our messages of the last 7 days; likedSaid: his recent messages.
export function seriousInvite(out: any, recentOurs: string[], fixedPrice: boolean, said = "", propType: any = null, likedSaid = "", slot: any = null) {
  if (!seriousEligible(out, fixedPrice, said)) return out;
  const ours = recentOurs.map((t) => String(t || "").trim());
  if (ours.some((t) => /نرتب لك اجتماع/.test(t))) return out; // invited already: a human takes it
  const why = String(out.handoff_reason || "").replace(/^\s*مشتري جاد\s*:\s*/, "");
  // he said it suits him, or we asked already and he asks the price again: the invitation
  if (r137Liked(said) || (!R137_NO.test(String(said || "")) && r137Liked(likedSaid)) || ours.some((t) => R136_FIT_RE.test(t))) return r136Invite(out, why, slot);
  out.reply_messages = [r136Fit(propType)];
  out.action = "none";
  out.crm_note = `مشتري جاد (R137): سأل عن السعر، العقل سأله إذا العقار ناسبه قبل عزومة المكتب. ${why}${out.crm_note ? `\n${out.crm_note}` : ""}`.slice(0, 1500);
  out.handoff_reason = null; out.fact_handoff = false; out.serious_invite = true; out.serious_step = "fit";
  return out;
}
// step 2 on his answer: our last message was the step-1 question and he says yes (no time, no money, no no)
export function fitAnswerInvite(out: any, lastOurs: string, recentOurs: string[], said = "", slot: any = null) {
  if (!R136_FIT_RE.test(String(lastOurs || "").trim())) return out;
  if (out.redo || out.owner_instruction) return out;
  if (out.guard_deposit_serious || out.guard_booking_serious) return out;
  // a real handoff (call request, question we cannot answer…) is kept (review 29 Nov: «ايوه بس ودي اكلم المالك»)
  if (out.action === "handoff" && !/^\s*مشتري جاد\s*:/.test(String(out.handoff_reason || ""))) return out;
  if (out.category && !["buyer", "general", "unknown"].includes(out.category)) return out;
  const s = String(said || "");
  if (!s.trim() || R136_MONEY.test(s) || R136_WHEN.test(s) || R137_NO.test(s) || !R137_YES.test(s)) return out;
  if (recentOurs.some((t) => /نرتب لك اجتماع/.test(String(t || "")))) return out;
  if (["send_location", "send_lockbox", "send_owner_number", "book_viewing", "book_meeting"].includes(String(out.action || ""))) return out;
  return r136Invite(out, `قال إن العقار ناسبه: «${s.slice(0, 80)}»`, slot);
}
// R138 (Ahmed 30 Nov 2026: «ليش تحولهم دائما اتصال اتصال؟ … الماي بس نحتاج نتأكد من المالك … قولوا له في زبون يسأل»):
// a question about the property itself that only its owner can answer no longer silences the chat (R41). The buyer hears
// that we asked the owner, the chat stays with the agent, and the question is queued for the owner (SQL180 batches it
// with «في زبون يسأل عن …»). Price, negotiation, payment and legal questions stay with Ahmed (R41 silence as before).
export function r138Noun(t: unknown) {
  const m: any = { villa: "الفيلا", twin_villa: "الفيلا", "twin villa": "الفيلا", house: "البيت", townhouse: "البيت", apartment: "الشقة", flat: "الشقة", penthouse: "الشقة", resthouse: "الاستراحة", farm: "المزرعة", chalet: "الشاليه", shop: "المحل" };
  return String(m[String(t || "").toLowerCase()] || "");
}
export const R138_NOT_OWNER = /سعر|[اأ]سعار|بكم|تفاوض|ينزل|تنزل|نهائي|مجال|[اأ]رخص|خصم|تخفيض|(آ|ا)خر(ك|ه)?\b|عمول|قسط|اقساط|أقساط|تقسيط|دفعات|مقدم|عربون|كاش|شيك|تمويل|بنك|قرض|حجز|ورث|رهن|مرهون|محكم|قضي[ةه]|محامي|عقد\s*البيع|ضريب|رسوم|اجتماع|مكتب|ملكي|صك|سند|سبب\s*البيع|ليش\s*(المالك\s*|صاحب\S*\s*)?(يبيع|بايع|عارض)|سؤال\s*عام|وافد|[اأ]جنب|جنسي|العماني|للعماني|عمانيين|خليجي|تملك|تمليك|[اإ]قام[ةه]|قانون|محلات|(^|\s)محل($|\s)|شقق/;
export function ownerQuestionTopic(reason: unknown) {
  let r = String(reason || "").replace(/^\s*سؤال ما عندي جوابه\s*:\s*/, "").trim();
  // factGuard's own reason (raw client words + «(وقت التسليم أو الجاهزية مو مكتوب …)») becomes a fixed topic
  if (/\(\s*وقت\s*التسليم/.test(r)) return "موعد التسليم والجاهزية";
  r = r.replace(/\([^)]*\)/g, " ").replace(/[«»"]/g, "").replace(/\s+/g, " ").trim();
  const i = r.lastIndexOf(" عن ");
  return (i > 3 ? r.slice(0, i) : r).trim().slice(0, 400);
}
// before any line is processed: is this R41 handoff one the owner answers? (then the model's partial lines are kept)
export function ownerQuestionEligible(out: any, prop: any, said = "") {
  if (out.action !== "handoff" || !/^\s*سؤال ما عندي جوابه\s*:/.test(String(out.handoff_reason || ""))) return false;
  if (!["buyer", "tenant", "active_deal"].includes(String(out.category || ""))) return false;
  if (!prop || !prop.owner_id || prop.visit_method === "owner_lives") return false; // an owner who lives there is asked at the visit
  if (out.guard_needs_ahmed || out.guard_market_price) return false; // reasons the code wrote for Ahmed
  const topic = ownerQuestionTopic(out.handoff_reason);
  // a very long topic is the client's raw words (not the model's short question): not sent to an owner
  // (R143, 30 Nov: 80 was too tight, a normal question with the property named stayed silent; ownerQuestionTopic cuts at 400)
  if (!topic || topic.length > 160 || R138_NOT_OWNER.test(topic) || R138_NOT_OWNER.test(String(out.handoff_reason || ""))) return false;
  // price, payment or negotiation in what he just wrote: Ahmed takes it
  if (R138_NOT_OWNER.test(String(said || "").slice(-400))) return false;
  return true;
}
export const BANK_FIT_RE = /(تناسب|يناسب|تدخل|يدخل|داخل[هة]?|يغطي|تغطي|يغطيها|يكفي|تكفي|حدود)(?!ك)[^\n]{0,40}بنك|بنك[^\n]{0,25}(يغطي|تغطي|يغطيها|يكفي|تكفي)/;
export const DECLINED_RE = /(^|\s)(ما|م|مب|مو|غير)\s*(مناسب|يناسبنا|يناسبني|تناسبني|تناسبنا|ناسبني|ناسبنا|ناسبتني)|(^|\s)خسار[ةه]\s*(للأسف|للاسف)?|(^|\s)بعيد[ةه]?\s*(علي|علينا)|(^|\s)ما\s*(عجبني|عجبتني|عجبنا)/;
// a turn-down of the property, not of a day: «اليوم ما يناسبني، بكرة العصر» is rescheduling; «مب بعيد علي» is a yes
export function declinedProperty(said: unknown) {
  const s = String(said || "").replace(/(^|\s)(مب|مو|ما|مش|غير)\s*بعيد[ةه]?/g, " ");
  if (/(^|\s)(ال)?(يوم|الحين|بكر[هة]|باكر|وقت|دوام|ساع[ةه]|عصر|صبح|مغرب|ليل|ظهر|اسبوع|أسبوع|جمع[ةه]|سبت|احد|أحد|اثنين|ثلاثاء|اربعاء|أربعاء|خميس)/.test(s)) return false;
  return DECLINED_RE.test(s) && !/[؟?]/.test(s);
}
export const VISIT_Q_LINE = /(متى|اي\s*وقت|أي\s*وقت|اي\s*يوم|أي\s*يوم)\s*(يناسبك|يناسبكم|تقدر|ناوي)?\s*(ت|ن)?(زور|زورين|زورون|مر|شوفها|شوفه)[^\n]{0,20}[؟?]\s*$/;
// R144b: «انباعت» on a line that names the price of a property that is only reserved (and of no sold one) becomes «انحجزت»
export function soldWordFix(texts: string[], soldRows: any[]) {
  const toK = (n: any) => Math.round(Number(n || 0) / 1000);
  const reservedK = new Set((soldRows || []).filter((p: any) => p.status === "reserved" && Number(p.price) >= 1000).map((p: any) => toK(p.price)));
  const soldK = new Set((soldRows || []).filter((p: any) => p.status === "sold" && Number(p.price) >= 1000).map((p: any) => toK(p.price)));
  let changed = false;
  const out = (texts || []).map((t) => {
    if (!/انباع/.test(t)) return t;
    const latin = String(t).replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
    // the price written just before the word («اللي بـ59 الف انباعت»), not the alternatives after it
    const r = latin.replace(/(\d{2,3})((?:[,،]?000)?\s*(?:ال[فاأ]|ألف|ريال)?[^\d\n،,و]{0,12}?)انباع(ت?)/g, (m0, k, mid, tt) => {
      const n = Number(k);
      if (!reservedK.has(n) || soldK.has(n)) return m0;
      changed = true;
      return `${k}${mid}انحجز${tt}`;
    });
    return r === latin ? t : r;
  });
  return { texts: out, changed };
}
// R145 (Ahmed 30 Nov 2026: «خلي كلاود كان يحجز لهم موعد، بس يخبرنا انه في زبون بيروح … حتى يحاول بالتوقيت» and
// «يسألهم … كاش ولا بنك … خليه يرسل ويشوف كيف»): a: an open or lockbox property still gets «كم الساعة تقريباً ؟» when
// the location goes and he named no time, so the office knows when he goes; b: a buyer with a visit going out (or an hour
// just set) is asked once «كاش ولا عن طريق البنك ؟», only when no other question is in the reply and he never spoke of payment.
export const PAY_SAID_RE = /كاش|(^|[^ء-ي])نقد(ا|اً|ي)?(?![ء-ي])|بنك|تمويل|قرض|اسكان|إسكان/;
export const PAY_ASKED_RE = /(كاش|نقد)\s*(ولا|او|أو)|(بنك|تمويل)\s*(ولا|او|أو)\s*(كاش|نقد)|عن\s*طريق\s*البنك\s*ولا|ولا\s*(عن\s*طريق\s*)?(تمويل|البنك)\s*[؟?]/;
export function r145Lines(texts: string[], c: any) {
  let t = [...(texts || [])];
  const f145: any = {};
  const inbound = (c.history || []).filter((h: any) => h.direction === "inbound").map((h: any) => String(h.transcript || h.body || ""));
  const outbound = (c.history || []).filter((h: any) => h.direction === "outbound").map((h: any) => String(h.transcript || h.body || ""));
  const serving = ["send_location", "send_lockbox", "book_viewing"].includes(String(c.action || ""));
  const placeReady = !!c.prop && !!c.prop.map_url && (c.action !== "send_lockbox" || !!c.prop.lockbox_image_url);
  if (serving && placeReady && ["open", "lockbox"].includes(String(c.prop.visit_method || "")) && !c.viewingTime
    && !t.some((x) => /[؟?]/.test(x)) && !outbound.slice(-8).some((x) => c.askHourRe.test(x)) && ["buyer", "tenant"].includes(String(c.category || ""))
    && !c.hourSaidRe.test(inbound.slice(-3).join(" \n ")) && !t.some((x) => c.askHourRe.test(x) || /متى\s*(ناوي|بت?مر|تقدر|يناسبك|تبي|تبغى)/.test(x))) {
    t.push("كم الساعة تقريباً بتمر عليها ؟"); f145.guard_open_hour = true;
  }
  if ((serving || !!c.viewingTime) && t.length > 0 && c.category === "buyer" && c.purpose !== "rent" && !c.paymentKnown
    && !outbound.some((x) => PAY_ASKED_RE.test(x)) && !inbound.some((x) => PAY_SAID_RE.test(x)) && !t.some((x) => /[؟?]/.test(x))) {
    t.push("وبالنسبة للشراء بيكون كاش ولا عن طريق البنك ؟"); f145.guard_pay_asked = true;
  }
  return { texts: t, flags: f145 };
}
// R143: a burst that points at a property of its own (link, reel, price or a size) is not given the last one
export const R143_OTHER_PROP = /https?:\/\/|instagram|reel|[0-9٠-٩]{2,}/i;
// R143: the property of the newest sent reply that named one (analysis.property_id), if it is still available
// R146 (Ahmed 30 Nov 2026 «نعم للثلاثة»): the dry run showed the model still asking a broker for the owner's number and
// rewording the question, whatever the prompt said. So the code makes sure: the question goes word for word, and a broker or
// office offering a property is never asked for the owner's number or a power of attorney; it carries on as an owner offer
// (category seller, owner_offer.party broker). A relative or someone with a وكالة keeps the old lines.
export const R146_Q = "العقار باسمك ولا تعرضه عن صاحبه ؟";
const R146_Q_LIKE = /((صاحب|مالك)\s*العقار|المالك)\s*(ولا|او|أو)\s*(وسيط|تعرض)|العقار\s*باسمك|انت\s*(المالك|صاحب\s*العقار)\s*(ولا|او|أو)/;
const R146_BROKER = /((انا|أنا|احنا|إحنا|نحن)\s*(وسيط|وسيطة|مكتب|دلال))|وسيط\s*عقار|مكتب\s*عقار|(اعرض|أعرض|نعرض|اسوق|أسوق|نسوق)(ه|ها)?\s*عن\s*(صاحب|مالك)|(مب|مو|مش|ماهو|ماهي|ما\s*هو|ما\s*هي)\s*(لي|حقي|حقنا|ملكي)(?=$|[\s،,.!؟?])|صاحب(ه|ها)?\s*(طلب|كلفني|عطاني)/;
const R146_RELATIVE = /(?<![\u0600-\u06FF])(ابوي|أبوي|والدي|الوالد|امي|أمي|والدتي|الوالدة|اخوي|أخوي|اختي|أختي|عمي|خالي|زوجتي|زوجي|ولدي|بنتي|وكالة|موكل|قريبي|نسيبي)(?![\u0600-\u06FF])/;
const R146_ASK_OWNER = /رقم\s*(صاحب\s*العقار|صاحب\s*البيت|صاحب\s*الفيلا|صاحب\s*الارض|صاحب\s*الأرض|المالك)|الوكالة|لازم\s*صاحب\s*العقار\s*يتواصل/;
export function r146Guard(out: any, recentInbound: string, recentOurs = "") {
  const fixes: string[] = [];
  let msgs: string[] = (out.reply_messages || []).map((t: any) => String(t));
  // only a line that is the question alone (≤ 60 chars, one question mark) is replaced, and the question goes once
  msgs = msgs.map((t) => (t.length <= 60 && R146_Q_LIKE.test(t) && (t.match(/[؟?]/g) || []).length <= 1 && t.trim() !== R146_Q ? (fixes.push("question_verbatim"), R146_Q) : t))
    .filter((t, i, a) => t !== R146_Q || a.indexOf(t) === i);
  const said = String(recentInbound || "");
  const party = out.owner_offer?.party || null;
  // the model's own party wins; the words only decide when it gave none (review 30 Nov: «عرضته قبل عند مكتب عقار» is an owner)
  const broker = party === "broker" || (!party && R146_BROKER.test(said) && !R146_RELATIVE.test(said));
  // an offer only: an owner offer, a seller, or a «broker» who says he offers one (never a broker or buyer looking for a client)
  const brokerOffers = out.category === "broker" && /(اعرض|أعرض|نعرض)(ه|ها)?\s*عن|(عندي|عندنا|معي)\s+(\S+\s+)?(فيلا|بيت|ارض|أرض|عقار|منزل|توين)\s+(\S+\s+)?للبيع/.test(said)
    && !/زبون|زبونة|عميل|(ابي|أبي|ابغى|نبي|يبي|يدور|ندور)\s/.test(said);
  const offering = !!out.owner_offer || out.category === "seller" || brokerOffers;
  if (broker && offering && out.action !== "send_owner_number") {
    if (out.category === "broker") { out.category = "seller"; fixes.push("category_seller"); }
    if (out.owner_offer && !out.owner_offer.party) { out.owner_offer.party = "broker"; fixes.push("party_broker"); }
    const land = out.owner_offer?.kind === "land";
    const next = land ? "ارسل الملكية والكروكي اذا ما عليك امر" : "ارسل تفاصيل العقار اذا ما عليك امر";
    const kept: string[] = [];
    for (const t of msgs) {
      if (!R146_ASK_OWNER.test(t)) { kept.push(t); continue; }
      fixes.push("no_owner_number");
      const cut = t.replace(/\s*(و|او|أو)\s*رقم\s*(صاحب\s*(العقار|البيت|الفيلا|الارض|الأرض)|المالك)/g, "").trim();
      if (cut !== t && !R146_ASK_OWNER.test(cut) && cut.length > 8) kept.push(cut);
      else if (!kept.includes(next)) kept.push(next);
    }
    msgs = kept;
    // he goes on like an owner: a handoff only to coordinate with the owner or get his number is not needed (the study and any
    // negotiation handoff stay)
    const hr = String(out.handoff_reason || "");
    if (out.action === "handoff" && !/^\s*دراسة\s*سعر/.test(hr) && !/تفاوض|سعر\s*نهائي|آخر\s*سعر|اخر\s*سعر/.test(hr)
        && /(تنسيق|يتواصل|التواصل|رقم)\s*.{0,15}(صاحب\s*العقار|المالك)|وسيط\s*يعرض/.test(hr)) {
      out.action = "none"; out.handoff_reason = null; fixes.push("no_owner_handoff");
    }
  } else if (offering && !party && !R146_RELATIVE.test(said) && !String(recentOurs || "").includes(R146_Q)
             && out.category === "seller" && msgs.some((t) => R146_ASK_OWNER.test(t))) {
    // not known yet whether he is the owner: the question first, not the owner's number (dry run 30 Nov, listing image)
    const kept: string[] = [];
    for (const t of msgs) {
      if (!R146_ASK_OWNER.test(t)) kept.push(t);
      else if (!kept.includes(R146_Q)) kept.push(R146_Q);
    }
    msgs = kept; fixes.push("question_before_owner_number");
  }
  // guard_r146: a pinned reply is not sent over this fix (the auto-rule check skips any guard_*)
  if (fixes.length) { out.reply_messages = msgs; out.r146_guard = [...new Set(fixes)]; out.guard_r146 = true; }
  return out;
}

// R147 (Ahmed 30 Nov 2026, أبو آلين 99685443: he said «الشخاخيط خلف بيبيتو», a villa we no longer market, and the agent tied his
// sign photo to رضوان's villa in الصومحان الجنوبية and told him «عندنا في الشخاخيط فيلتين»): when the client names an area and
// the property the agent picked is in another area, it does not guess. Nothing is sent; the question goes to Ahmed as R41
// («سؤال ما عندي جوابه:»), he answers by hand and taps «احفظ», and the saved answer tells the agent next time.
export function areaCore(a: unknown): string {
  const w = String(a || "").trim().split(/\s+/)[0] || "";
  return w.length >= 4 ? w : "";
}
// R157 (3 Dec 2026, Khaled 99559051 2 Dec 9:48 PM: «منطقة الرميس بشكل عام ما تعجبني … تزيد الميزانية شوية مو مشكلة», the agent
// offered a house in الحيل and his «7 غرف فوق الحاجة … 4 أقصى شي» was cut by R147 as «which property ?» and left unanswered all night):
// an area mentioned with a «no» around it (does not like / does not want / far / not suitable) is a rejection, not the property he means.
export const R157_NO = /ما\s*(تعجب|عجب|يعجب|ابي|أبي|ابغى|ابغي|نبي|يناسب|تناسب|ناسب|ينفع|تنفع|حب|احب|أحب)|(مب|مو|مش|ماني|مانيب)\s*(حاب|حابب|مرتاح|عاجب|مناسب|مهتم)|لا\s*(للاسف|للأسف)|(?<!(مب|مو|مش|ما|مهب)\s*)بعيد[ةه]?|غير\s*(منطق|مكان)|مب\s*حلو|مو\s*حلو|ما\s*حلو/;
export function r157Rejected(said: string, area: string) {
  const s = String(said || ""); let i = s.indexOf(area);
  while (i >= 0) {
    // only the clause around the area counts (review 3 Dec: «ابي الفيلا اللي في الرميس، ما ابي شقق» is not a «no»)
    const L = s.slice(Math.max(0, i - 35), i).split(/[\n.؟?!،,…]/).pop() || "";
    const R = s.slice(i + area.length, i + area.length + 35).split(/[\n.؟?!،,…]/)[0] || "";
    // «ما ابي غير الرميس» / «ما يناسبني الا الرميس» = only that area
    const only = /(الا|إلا|غير|بس)\s*$/.test(L.replace(/\s*(في|ف|منطقة|منطقه|فيلا|فيلة|بيت|ال)?\s*$/, ""));
    if (only || !R157_NO.test(L + area + R)) return false;   // one plain mention is enough to count the area
    i = s.indexOf(area, i + area.length);
  }
  return true;
}
export const R164_SEARCH = /(في|فيه)\s*(عند(ك|كم)?|عندك)\s*(فل|في?ل|بيت|شق|ارض|أرض|استراح|بيوت)|عندكم\s*(فل|في?ل|بيت|شق|ارض|أرض|بيوت)|(ابي|أبي|ابغى|أبغى|ادور|أدور|ابحث|أبحث|نبي|نبغى|محتاج|اريد|أريد)\s*(فل|في?ل|بيت|شق|ارض|أرض|استراح)/;
export function r147Guard(out: any, recentInbound: string, props: any[], gone: any[]) {
  if (!out.property_id || out.action === "handoff" || !(out.reply_messages || []).length) return out;
  const prop = (props || []).find((p: any) => p.id === out.property_id);
  if (!prop) return out;
  const said = String(recentInbound || "");
  const mine = areaCore(prop.area);
  if (!mine || said.includes(mine)) return out;
  // R157: an area he turns down («منطقة الرميس ما تعجبني») is not the one he means; only areas he names without a «no» next to them count
  const others = [...new Set([...(props || []), ...(gone || [])].map((p: any) => areaCore(p.area)).filter((a) => a && a !== mine && said.includes(a) && !r157Rejected(said, a)))];
  if (!others.length) return out;
  // R164 (4 Dec 2026): two answers it held back for nothing.
  //  a. Yousef 99893336 said «هذا الي ب 72 الف» about the villa we offered; a voice note transcribed «بخلص الصومحان المساء» and his
  //     bank request waited all day as «which property ?». He named its price: that is the property he means.
  const k = Math.round(Number(prop.price || 0) / 1000);
  const norm = said.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
  if (k >= 10 && new RegExp(`(^|[^0-9])${k}\\s*(الف|ألف)|(^|\\s)(ب|بـ|اللي|الي|هذا|هذي)\\s*${k}($|[^0-9])`).test(norm)) return out;
  //  b. 98578784 asked «في عند فله في المعبيله … وراه ثلاث شقق» (a search: nothing there) and the closest match elsewhere, offered by
  //     its own area, was cut as «which property ?». A search for an area, answered with a property that names its own area, is an offer.
  const reply = (out.reply_messages || []).join(" ");
  if (R164_SEARCH.test(said) && reply.includes(mine)) return out;
  out.reply_messages = []; out.action = "handoff"; out.guard_r147 = true;
  out.handoff_reason = `سؤال ما عندي جوابه: أي عقار يقصد بالضبط؟ قال «${said.replace(/\s+/g, " ").slice(-140)}» (ذكر ${others.join("، ")})، `
    + `والعقل كان بيربطه بـ ${prop.internal_name || prop.title || prop.area} في ${prop.area}. أكّد له، واضغط «احفظ» عشان العقل يعرفها المرة الجاية (R147)`;
  return out;
}

// R156 (Ahmed 2 Dec 2026, 95351533 at the Rumais villas from the ad: «العقل ما فهم هو يقصد أي إعلان، ونفس الشيء قاس يحاول يقول
// له يحدد وقت الزيارة أكثر من مرة … ارسل للزبون لأنه موجود عند الفيلا»): the agent did not know the property, got «تو الصباح»
// and «الحين، لان في هذا الصوب حاليا» and still sent «متى يناسبك تزور ؟» twice and then «اي فيلا تقصد» again. Now:
// (1) a line we sent among our last 3 messages is never sent again word for word; (2) «which property ?» is asked once, and
// (3) with no property known, a «when do you visit ?» answers no «send the location / I am here now»: in those cases, when no
// property is known, the question goes to Ahmed (R147 / rulebook 3.25, never a guess; R41: nothing is sent to the client).
export const R156_WHICH = /(أ|ا)ي\s*(فيلا|فلل|فل[ةه]|عقار|بيت|شق[ةه]|استراح[ةه]|وحد[ةه]|وحده|[اإ]علان)\s*(تقصد|تقصدين|تقصدون|بالضبط)?\s*[؟?]|(أ|ا)ي\s*(فيلا|فلل|فل[ةه]|عقار|بيت|شق[ةه]|استراح[ةه]|وحد[ةه]|وحده|[اإ]علان)\s*(تقصد|تقصدين|تقصدون|بالضبط)|رابط\s*(ال)?([اإ]علان|فيديو)\s*(او|أو|ولا)\s*صور[ةه]/;
// «here now» words; the bare «هنا / قريب / حاليا» are too common on their own (review 2 Dec)
export const R156_HERE = /(^|[\s،,.])(الحين|ال[اآ]ن|وصلت|وصلنا|بالطريق)($|[\s،,.؟?!])|في\s*الطريق|(في|ف|ب)\s*(هذا|ذا|هذاك)\s*الصوب|عند\s*(ال)?(فل|بيت|موقع)|(انا|أنا|احنا|إحنا)\s*(هنا|هني|قريب)/;
export const R156_LOC = /لوكيشن|لوكشن|لوكاشن|location|الخريط|المكان\s*بالضبط|موقع\s*(ال)?(فل|بيت|عقار|شق|استراح)|(ممكن|ارسل|أرسل|عط(ن|ني|ي)|ابي|أبي|ابغى|وين)\s*(ال)?موقع/i;
export const R156_VISITQ = /(متى|اي\s*وقت|أي\s*وقت|اي\s*يوم|أي\s*يوم)\s*(يناسبك|يناسبكم|تقدر|ناوي)?\s*(ب)?(ت|ن)?(زور|زورين|زورون|مر|روح|شوفها|شوفه)/;
export function r156Norm(t: unknown): string {
  return String(t || "").replace(/[‎‏‪-‮⁦-⁩]/g, "").replace(/[\s؟?!.،,🌷]+/g, " ").trim();
}
// said = the client's messages since our last reply; lastOuts = our last outbound bodies (oldest first)
export function r156Guard(out: any, said: string, lastOuts: any[], hasProp: any) {
  if (out.action === "handoff" || !(out.reply_messages || []).length) return out;
  // a reply is sent as one body joined by blank lines, so each past line counts on its own
  const recent = new Set((lastOuts || []).slice(-3).flatMap((t: any) => String(t || "").split(/\n+/)).map(r156Norm).filter(Boolean));
  const askedWhich = (lastOuts || []).slice(-8).some((t: any) => R156_WHICH.test(String(t || "")));
  const msgs = (out.reply_messages || []).map(String);
  const isRepeat = (t: any) => String(t).length <= 200 && recent.has(r156Norm(t));
  const kept = msgs.filter((t: any) => !isRepeat(t));
  const here = R156_HERE.test(String(said || ""));
  const wantsLoc = R156_LOC.test(String(said || "")) && !/مكتب/.test(String(said || ""));
  // the blind cases (property unknown): he wants the location / is there, and we already asked which one, or we would ask
  // «which property ?» again, or the only thing left to say is a visit question
  const blind = !hasProp && (((here || wantsLoc) && (askedWhich || msgs.some((t: any) => String(t).length <= 200 && R156_VISITQ.test(t))))
    || (askedWhich && !kept.length));
  const whichAgain = !hasProp && askedWhich && msgs.some((t: any) => R156_WHICH.test(t));
  if (!blind && !whichAgain) {
    if (hasProp) { const rest = kept.filter((t: any) => !R156_WHICH.test(t) || !askedWhich); if (rest.length && rest.length < msgs.length) { out.reply_messages = rest; out.guard_r156_repeat = true; } }
    else if (kept.length && kept.length < msgs.length) { out.reply_messages = kept; out.guard_r156_repeat = true; }
    return out;
  }
  // R41: a «سؤال ما عندي جوابه» handoff sends nothing; Ahmed answers (at once on WhatsApp when the client is there now).
  // guard_needs_ahmed keeps the owner-question path (R138) from turning it into a question to some owner.
  out.reply_messages = []; out.action = "handoff"; out.guard_r156 = true; out.guard_needs_ahmed = true;
  if (here) out.r156_here_alert = true;
  out.handoff_reason = `سؤال ما عندي جوابه: أي عقار يقصد بالضبط؟ قال «${String(said || "").replace(/\s+/g, " ").slice(-140)}»`
    + `${askedWhich ? "، وانسأل قبل أي عقار وما وضح" : ""}${here ? "، ويقول إنه في المنطقة الحين" : wantsLoc ? "، ويطلب اللوكيشن" : ""}. `
    + "أرسل له اللوكيشن أو أكّد العقار، واضغط «احفظ» عشان العقل يعرفها المرة الجاية (R156)";
  return out;
}
export function recentPropOf(analyses: any[], props: any[]) {
  for (const a of analyses || []) {
    const id = a && typeof a === "object" ? String(a.property_id || "") : "";
    if (!id) continue;
    return (props || []).find((p: any) => p.id === id) || null;
  }
  return null;
}
// R148 (Ahmed 30 Nov 2026, زكية 97327875 asked «امتى يركب صاحب بيت مكيفات» on the Hai Asim rent villa and the owner was asked
// though the listing says «بدون مكيفات»: «بدون تكييف وبدون أثاث … تركيب المكيفات تكون على المستأجر»). On a rent listing that
// says so, an AC or furniture question is answered from the listing and no owner is asked.
export const R148_TOPIC = /مكيف|تكييف|كندشن|كنديشن|(أ|ا)ثاث|مفروش|يفرش|تأثيث|تاثيث|يأثث|ياثث/;
// a line that promises installing or furnishing never stays next to the fixed answer, figure or not (Codex review, 30 Nov)
export const R148_PROMISE = /(ي|ب|بي|ن|بن|ت|بت)?(ركب|يركب|ركّب|يفرش|نفرش|أثث|اثث|يأثث|ياثث)/;
export function r148NoAcAnswer(out: any, prop: any, noun: string, oursRecent: string[]) {
  if (!prop || prop.listing_purpose !== "rent") return false;
  const topic = ownerQuestionTopic(out.handoff_reason);
  if (!R148_TOPIC.test(topic)) return false;
  const facts = `${prop.public_details || ""} ${prop.description || ""} ${prop.marketing || ""}`;
  // («بدون مكيف مركزي» with split units is not «بدون مكيفات»: review 30 Nov)
  const noAc = /(بدون|بلا|ما\s*فيها|مافيها)\s*(ال)?(مكيفات|مكيف|تكييف)(?!\s*(ال)?مركزي)/.test(facts);
  const unfurn = /غير\s*مفروش|بدون\s*(ال)?(أ|ا)ثاث|بدون\s*فرش/.test(facts);
  const askAc = /مكيف|تكييف|كندشن|كنديشن/.test(topic);
  let line = "";
  if (askAc && noAc) line = `${noun} بدون مكيفات${unfurn ? " وبدون أثاث" : ""}، وصاحب البيت ما بيركب مكيفات. تركيب المكيفات يكون على المستأجر`;
  else if (!askAc && unfurn) line = `${noun} غير مفروش${["الفيلا", "الشقة", "الاستراحة", "المزرعة"].includes(noun) ? "ة" : ""}${noAc ? " وبدون مكيفات" : ""}، والأثاث يكون على المستأجر`;
  if (!line) return false;
  let texts: string[] = (out.reply_messages || []).map((x: any) => String(x || "")).filter((x: string) => x.trim());
  // a model line about ACs or furniture goes (the answer replaces it), unless it carries a figure (rent, rooms) worth keeping
  texts = texts.filter((t) => !/سألنا\s*صاحب|بتأكد|بشوف|ما عندي معلوم/.test(t) && !(/مكيف|تكييف|(أ|ا)ثاث|مفروش/.test(t) && (!/[0-9٠-٩]/.test(t) || R148_PROMISE.test(t))));
  let at = texts.length;
  while (at > 0 && /[؟?]\s*$/.test(texts[at - 1]) && texts[at - 1].length <= 80) at--;
  texts.splice(at, 0, line);
  const ours = (oursRecent || []).map((x) => String(x || ""));
  const visitAsked = ours.some((t) => /(تزور|تزورون|تزورين)\s*؟/.test(t)) || texts.some((t) => /(تزور|تزورون|تزورين)\s*؟/.test(t));
  if (!visitAsked && out.category !== "active_deal") texts.splice(at + 1, 0, "متى يناسبك تزور ؟");
  // (review 30 Nov: slice(0, 3) could cut the answer itself when the model left 3 lines) the earlier lines are joined instead
  out.reply_messages = texts.length > 3 ? [texts.slice(0, -2).join("\n\n"), ...texts.slice(-2)] : texts;
  out.action = "none"; out.handoff_reason = null; out.guard_r148_no_ac = true;
  return true;
}
// after the last guards: the chat is kept, the known answers go out (R179: no «سألنا صاحب»), and out.owner_question tells SQL180 what to ask.
// oursRecent = our outbound bodies of the last 48 hours in this chat.
export function ownerQuestionReply(out: any, prop: any, oursRecent: string[], said = "") {
  const silent = () => { if (out.action === "handoff" && /^\s*سؤال ما عندي جوابه\s*:/.test(String(out.handoff_reason || ""))) out.reply_messages = []; return out; };
  if (!ownerQuestionEligible(out, prop, said)) return silent();
  const noun = r138Noun(prop.type) || "العقار";
  if (r148NoAcAnswer(out, prop, noun, oursRecent)) return out;
  const ours = (oursRecent || []).map((x) => String(x || ""));
  // told him «سألنا صاحب» (before R179) in the last 48 hours and he asks again: Ahmed takes it, as before
  if (ours.some((t) => /سألنا\s*صاحب/.test(t))) return silent();
  let texts: string[] = (out.reply_messages || []).map((x: any) => String(x || "")).filter((x: string) => x.trim());
  texts = texts.filter((t) => !/سألنا\s*صاحب|بتأكد|بشوف|ما عندي معلوم/.test(t) && !/(ب|بن|ن)سأل\s*(ال)?(مالك|صاحب)/.test(t));
  // R179 (Ahmed 6 Dec, ت7): no «سألنا صاحب … ونرد عليك». The known answers go out; the unknown part waits quietly and is
  // answered with the answer itself. Nothing known to say = no message at all (owner_q_silent: SQL231 still asks it at once)
  const answers = texts.filter((t) => !(/[؟?]\s*$/.test(t) && t.length <= 80));
  if (!answers.length) { texts = []; out.owner_q_silent = true; }
  else {
    const visitAsked = ours.some((t) => /(تزور|تزورون|تزورين)\s*؟/.test(t)) || texts.some((t) => /(تزور|تزورون|تزورين)\s*؟/.test(t));
    let at = texts.length;
    while (at > 0 && /[؟?]\s*$/.test(texts[at - 1]) && texts[at - 1].length <= 80) at--;
    if (!visitAsked && out.category !== "active_deal") texts.splice(at, 0, "متى يناسبك تزور ؟");
  }
  out.reply_messages = texts.length > 3 ? [texts.slice(0, -2).join("\n\n"), ...texts.slice(-2)] : texts;
  out.owner_question = { property_id: prop.id, question: ownerQuestionTopic(out.handoff_reason), client_words: String(said || "").slice(-300) };
  out.crm_note = `سؤال للمالك (R138): ${ownerQuestionTopic(out.handoff_reason)}${out.crm_note ? `\n${out.crm_note}` : ""}`.slice(0, 1000);
  out.action = "none"; out.handoff_reason = null; out.guard_owner_question = true;
  return out;
}
// R138a (same day; the Meta ad study of 24 chats: 8 went quiet after «اسمك الكريم ؟ متى يناسبك تزور ؟» with no details,
// 7 asked for details or the video, 2 asked the price that was in the ad): the first reply to an ad lead carries the ad
// text, the video, «مفتوحة» for an open villa, then the visit question and the name.
// R149: the Meta ad's ready-made buttons (the client tapped, he did not type a day): interest, not a booked visit
export const AD_BUTTON_R149 = /^(أبي|ابي|أبغى|ابغى)\s*[اأ]زور\s*(ال)?(فيلا|بيت|شق[ةه])[^\n]{0,30}\s(اليوم|باكر|بكر[ةه])[\s.!؟?]*$|^عندي\s*سؤال\s*عن\s*(ال)?(فيلا|بيت|شق[ةه])[^\n]{0,30}قبل\s*الزيار[ةه][\s.!؟?]*$/;
export const isAdButtonR149 = (t: string) => AD_BUTTON_R149.test(String(t || "").replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim());
export const R138_AD_OPENER = /شفت\s*(ال)?(إ|ا)علان|من\s*(ال)?(إ|ا)علان|(ابي|أبي|ابغى|أبغى)\s*(أ|ا)?(عاين|زور)|عندي\s*سؤال\s*عن\s*(فيل|بيت|شق)/;
// R160: the owner's own words that his property went (sold, or no longer for sale); same words as SQL204's reminder stop
export const OWNER_SOLD_R160 = /انباع|ابتاع|اتباع|تم\s*(ال)?بيع|بعناه|بعناها|بعتها|بعته|ما\s*عاد\s*(للبيع|معروض)|[اأ]لغيت\s*البيع|خلاص\s*ما\s*(ابي|أبي|ابغى|نبي)\s*(ابيع|أبيع|نبيع)/;
export const R166_OTHER_KIND = /شق[قةه]|محل|(^|\s)(ارض|أرض|اراضي|أراضي)($|\s)|مكتب\s*(للايجار|للإيجار|للبيع|تجاري)|عمار[ةه]|مستودع/;
export function adFirstReply(out: any, texts: string[], prop: any, history: any[]) {
  // (the ad's buttons «أبي أزور فيلا الرميس اليوم / باكر» bring the location at once (R131): the ad and video go before it)
  if (!["none", "send_location"].includes(String(out.action)) || out.category !== "buyer" || !prop || !String(prop.marketing || "").trim()) return texts;
  const loc = out.action === "send_location";
  if (prop.status && prop.status !== "available") return texts;
  if ((history || []).some((h: any) => h.direction === "outbound")) return texts;
  const ins = (history || []).filter((h: any) => h.direction === "inbound");
  if (!ins.some((h: any) => h.referral || R138_AD_OPENER.test(String(h.transcript || h.body || "")))) return texts;
  // R166 (4 Dec 2026, له الحمد +20 1212980755: the ad button, then «هل عندكم شقق غرفه وغرفتين» «ومحلات»): a client who asks for
  // another kind of property is answered on that; the villa ad is not pushed over his question
  const typed166 = ins.map((h: any) => String(h.transcript || h.body || "")).filter((t: string) => !isAdButtonR149(t)).join(" ");
  if (R166_OTHER_KIND.test(typed166) && !R166_OTHER_KIND.test(r138Noun(prop.type))) { out.guard_r166_other_kind = true; return texts; }
  const ad = String(prop.marketing).trim();
  const head = ad.replace(/\s+/g, " ").slice(0, 30);
  if (texts.some((t) => t.length > 120 || t.replace(/\s+/g, " ").includes(head))) return texts;
  const greet = (texts.find((t) => /^\s*وعليكم\s*السلام/.test(t)) || "").split("\n")[0].trim();
  const visitQ = texts.flatMap((t) => t.split("\n")).map((l) => l.trim()).find((l) => /(تزور|تزورون|تزورين)\s*؟$/.test(l)) || "متى يناسبك تزور ؟";
  const noun = r138Noun(prop.type);
  // (R140: a night visit was just turned to a day question: no «مفتوحة تقدر تشوفها» line under it)
  const open = prop.visit_method === "open" && noun && !out.guard_r140_day_visit ? (noun === "البيت" ? "البيت مفتوح تقدر تشوفه على راحتك" : `${noun} مفتوحة تقدر تشوفها على راحتك`) : "";
  // what else the model answered (a price or financing line, an answer to his question) is kept after the video; a line that
  // only restates availability, price or area (the ad says it), the greeting and the questions are not
  const rest = texts.flatMap((t) => t.split("\n")).map((l) => l.trim()).filter((l) => l
    && !/^\s*وعليكم\s*السلام/.test(l) && !/(تزور|تزورون|تزورين)\s*؟$/.test(l) && !/^اسمك\s*الكريم/.test(l) && !(!loc && /مفتوح/.test(l))
    && !(/متوفر|متاح/.test(l) && l.length <= 120) && !(/^(السعر|المساح|مساح[ةه]|الارض|الأرض|البناء)/.test(l) && l.length <= 120));
  const out3 = [[greet, ad].filter(Boolean).join("\n\n")];
  if (prop.video && /^https:\/\//.test(String(prop.video))) out3.push(String(prop.video));
  const asks = rest.some((l) => /[؟?]$/.test(l));
  const name = rest.some((l) => /اسمك\s*الكريم/.test(l)) ? "" : "اسمك الكريم ؟";
  const tail = loc ? [...rest, "", name] : [...rest, ...(rest.length ? [""] : []), open, asks ? "" : visitQ, "", name];
  out3.push(tail.filter((x, i, a) => x || (i > 0 && a[i - 1])).join("\n").replace(/\n{3,}/g, "\n\n").trim());
  out.guard_ad_first_reply = true;
  return out3;
}
// R150 (Ahmed 1 Dec 2026, answers on the Hai Asim rent villa): four things a rent chat got wrong or left silent.
//  a. «لو ركبت المكيفات بنفسي تنخصم من الايجار ؟» was read as price talk and got «شوف العقار أول»: on a rent listing «بدون مكيفات»
//     the answer is «تركيب المكيفات على المستأجر وما تنخصم تكلفتها من الإيجار». A real discount request («ابي خصم 20») stays price talk.
//  b. «هل قابل للتفاوض وفيه مكيفات» left the whole message unanswered (ام نوف waited a day): the AC answer goes out even when the
//     other half of the message is handled by another rule (the negotiation half is R16's «شوف العقار أول…», rentNegoReason below).
//  c. the contract length («أقل شي سنة») is said only to a client who asks about it.
//  d. a listing whose key is left at the property: visit_method open + a line in visit_instructions that starts with «للزبون:»
//     (written by the office on Ahmed's word, never by the owner intake). The client goes alone; that line, and only that line,
//     goes out with the location; «مفتوحة تقدر تشوفها» is never said for it.
// It runs last (review 1 Dec: it never clears a «تفاوض:» handoff, never speaks to an owner, never repeats a line we just sent).
// said = the client's newest messages; ours = our recent messages in this chat.
export const R150_AC = /مكيف|تكييف|كندشن|كنديشن/;
const R150_ACW = "(?:مكيف|تكييف|كندشن|كنديشن)";
const R150_DED = "(?:خصم|مخصوم|(?:ت|ي)حسب|(?:ت|ي)نحسب|(?:ت|ي)حتسب|(?:ت|ي|ن)نقص|تنقصو|(?:ت|ي|ن)نزل\\S*\\s*من|تنزلو\\S*\\s*من|على\\s*حساب)";
// the AC word and the deduction word in the same question (review 1 Dec: bare «خصم» or «من الايجار» is not this question)
export const R150_DEDUCT = new RegExp(`${R150_ACW}[^؟?\\n]{0,45}${R150_DED}|${R150_DED}[^؟?\\n]{0,45}${R150_ACW}`);
export const R150_PRICE_TOO = /تفاوض|تخفيض|تراع|(آ|ا)خر\s*سعر|[اأ]قل\s*سعر|كم\s*(آ|ا)خر|(ينزل|تنزل|تنزلون)\s*(ال)?(سعر|[اإ]يجار)|خصم\s*[0-9٠-٩]|[0-9٠-٩]+\s*(ريال)?\s*خصم|([اأ]بي|[اأ]بغى|[اأ]بغا|[اأ]ريد|نبي|نبغى|عطني|عطونا|سو\s*لي|سوو\s*لنا)\s*خصم|في[هة]?\s*خصم/;
export const R150_AC_QUESTION = /[؟?]|(^|\s)(هل|كم|متى|على\s*من|على\s*منو)(\s|$)|في[هة]ا?\s*(ال)?(مكيف|تكييف)|(شي|مع)\s*(ال)?(مكيف|تكييف)|(مكيف\S*|تكييف)\s*(موجود|ولا|او|أو)/;
export const R150_TERM_ASK = /مد[ةه]|عقد|كم\s*(سن|شهر)|[0-9٠-٩]+\s*(شهور|[اأ]شهر|شهر)|(ثلاث|ثلاثة|ست|ستة|تسع)\s*(شهور|[اأ]شهر)|شهرين|سنتين|قصير|مؤقت|يومي|[اأ]سبوع/;
export const R150_TERM_LINE = /مد[ةه]\s*(ال)?(عقد|[اإ]يجار)|(ال)?عقد\s*(سنوي|سن[ةه]|لمد)|[اأ]قل\s*(شي[ءئ]?|مد[ةه])\s*سن[ةه]/;
export const R150_SEE_FIRST = /شوف[يوا]{0,2}\s*(العقار|البيت|الفيلا|الشقة|المكان)\s*(أول|اول)/;
export const R150_OPEN_LINE = /(العقار|البيت|الفيلا|الشقة|الاستراحة|المكان)\s*مفتوح[ةه]?(\s*(تقدر|تقدرين|تقدرون|تفضل))?/;
const R150_NO_AC = /(بدون|بلا|من\s*غير|ما\s*في[هة]ا?|مافي[هة]ا?|لا\s*يوجد)\s*(ال)?(مكيفات|مكيف|تكييف)(?!\s*(ال)?مركزي)|غير\s*مكيف/;
// the client line the office wrote for a key left at the property; "" when there is none
export function keyLine(prop: any) {
  if (!prop || prop.visit_method !== "open") return "";
  const m = String(prop.visit_instructions || "").match(/للزبون\s*:\s*([^\n]{8,220})/);
  // an office note written on the same line never rides along (review 1 Dec)
  return m ? m[1].split(/\s*[.،|-]?\s*(?:للمكتب|داخلي|ملاحظ[ةه])\s*:/)[0].trim() : "";
}
export function rentNegoReason(out: any, prop: any) {
  const why = String(out.handoff_reason || "");
  if (!prop || prop.listing_purpose !== "rent" || out.action !== "handoff" || !/^\s*سؤال ما عندي جوابه\s*:/.test(why)) return false;
  const q = why.replace(/^\s*سؤال ما عندي جوابه\s*:\s*/, "");
  const NEGO = /تفاوض|تخفيض|(ينزل|تنزل|تنزلون|ينقص|نزول)[^،.؟]{0,15}(سعر|[اإ]يجار|مبلغ)|(سعر|[اإ]يجار|مبلغ)[^،.؟]{0,15}(ينزل|تنزل|ينقص|نزول)|(آ|ا)خر\s*سعر|[اأ]قل\s*سعر|يقبل\s*(المالك\s*)?(ب)?\s*[0-9٠-٩]/;
  if (!NEGO.test(q)) return false;
  // a second question for the owner in the same reason (bills, rooms…) is not dropped: it stays as it was (review 1 Dec)
  if (/كهرب|فاتور|(^|\s)(ال)?ما[يء](\s|$)|غرف|مساح|عمر\s*(ال)?بنا|مطبخ|حوش|صيان|موقف|عداد|ت[أا]مين|شيك|مستأجر|مستاجر|متى/.test(q)) return false;
  out.handoff_reason = `تفاوض: ${q}`.slice(0, 300); out.guard_r150_rent_nego = true;
  return true;
}
export function rentGuard(out: any, prop: any, said: string, ours: string[] = []) {
  if (!prop) return out;
  const before: string[] = (out.reply_messages || []).map((x: any) => String(x || "")).filter((x: string) => x.trim());
  let texts = [...before];
  const sayS = String(said || ""), oursS = (ours || []).map((x) => String(x || ""));
  const sentBefore = (line: string) => oursS.some((t) => t.includes(line));
  // d. the key left at the property
  const key = keyLine(prop);
  if (key) {
    const going = out.action === "send_location";
    const n = texts.length;
    texts = texts.filter((t) => !(t.length <= 200 && R150_OPEN_LINE.test(t)));
    if (texts.length !== n) out.guard_r150_key = "open_line_removed";
    // the model's own words about the key: with the location they give way to the office line; before any location they go
    const KEY_TALK = /مفتاح|بيب\s*التنكر/;
    // only a line that says WHERE the key is; «تستلم المفتاح بعد العقد» is not one (review 1 Dec)
    const KEY_PLACE = /بيب\s*التنكر|(ال)?مف[اا]تيح?\S*\s*(موجود[ةه]?\s*)?(في|عند|تحت|داخل|جنب|فوق|ورا|خلف)(\s|$)|مفتاح\S*\s*موجود/;
    const OTHER_FACT = /[0-9٠-٩]|ريال|[اإ]يجار|عقد|ت[أا]مين|ملكي[ةه]/;
    if (going && !sentBefore(key)) {
      texts = texts.filter((t) => !(t.length <= 200 && KEY_TALK.test(t) && !t.includes(key) && !OTHER_FACT.test(t)));
      if (!texts.some((t) => t.includes(key))) { texts.push(key); out.guard_r150_key = "sent"; }
    } else if (!going && !sentBefore(key)) {
      const m = texts.length;
      texts = texts.filter((t) => !(t.length <= 200 && KEY_PLACE.test(t)));
      if (texts.length !== m) {
        out.guard_r150_key = "held_until_location";
        // never leave him with silence: the place waits for the location, the offer does not
        if (!texts.length && out.action === "none") texts.push("ارسل لك الموقع ؟");
      }
    }
  }
  if (prop.listing_purpose === "rent" && ["tenant", "buyer"].includes(String(out.category || ""))) {
    const facts = `${prop.public_details || ""} ${prop.description || ""} ${prop.marketing || ""}`;
    const noAc = R150_NO_AC.test(facts);
    const priceToo = R150_PRICE_TOO.test(sayS);
    const deductAsked = R150_DEDUCT.test(sayS) && !priceToo;
    const acAsked = deductAsked || (R150_AC.test(sayS) && R150_AC_QUESTION.test(sayS));
    const why = String(out.handoff_reason || "");
    const softHandoff = out.action === "handoff" && /^\s*(سؤال ما عندي جوابه|تفاوض)\s*:/.test(why);
    if (noAc && acAsked && ((out.action === "none" && texts.length > 0) || softHandoff)) {
      const noun = r138Noun(prop.type) || "العقار";
      const line = deductAsked ? "تركيب المكيفات يكون على المستأجر وما تنخصم تكلفتها من الإيجار" : `${noun} بدون مكيفات وتركيب المكيفات يكون على المستأجر`;
      const answered = texts.some((t) => deductAsked ? /ما\s*(ت|ي)?ن?خصم|بدون\s*خصم/.test(t) : /بدون\s*(ال)?(مكيف|تكييف)|على\s*المست[أا]جر/.test(t));
      if (!answered && !sentBefore(line)) {
        // the deduction question alone was taken for price talk: that line goes, the answer takes its place
        if (deductAsked) texts = texts.filter((t) => !R150_SEE_FIRST.test(t));
        texts = texts.filter((t) => !(t.length <= 90 && R150_AC.test(t) && R148_PROMISE.test(t)));
        let at = texts.length;
        while (at > 0 && /[؟?]\s*$/.test(texts[at - 1]) && texts[at - 1].length <= 80) at--;
        texts.splice(at, 0, line);
        // only an owner question about the ACs themselves is closed by this answer; «تفاوض:» always stays with Ahmed
        if (out.action === "handoff" && /^\s*سؤال ما عندي جوابه\s*:/.test(why) && R150_AC.test(why) && !/كهرب|فاتور|غرف|مساح|صيان|عداد|ت[أا]مين/.test(why)) { out.action = "none"; out.handoff_reason = null; }
        out.guard_r150_ac = true;
      }
    }
    // b. he asked if the rent can come down and the model answered everything else (golden run 1 Dec, one in four): the R16 line
    // is put in, so the question is never left without an answer
    const R16_RENT = "شوف العقار أول واذا ناسبك نتكلم في السعر";
    if (priceToo && out.action === "none" && texts.length > 0 && !texts.some((t) => /نتكلم في|السعر|تفاوض|ثابت|الايجار\s*(النهائي|ثابت)/.test(t)) && !sentBefore(R16_RENT)) {
      let at = texts.length;
      while (at > 0 && /[؟?]\s*$/.test(texts[at - 1]) && texts[at - 1].length <= 80) at--;
      texts.splice(at, 0, R16_RENT); out.guard_r150_rent_line = true;
    }
    // c. the contract length only when he asks: a short line that says nothing else
    if (!R150_TERM_ASK.test(sayS)) {
      const kept = texts.filter((t) => !(t.length <= 60 && R150_TERM_LINE.test(t) && !/[0-9٠-٩]/.test(t)));
      if (kept.length !== texts.length) { texts = kept; out.guard_r150_term = true; }
    }
  }
  // nothing applied: the reply is left exactly as it was
  if (texts.length === before.length && texts.every((t, i) => t === before[i])) return out;
  out.reply_messages = texts.length > 3 ? [texts.slice(0, -2).join("\n\n"), ...texts.slice(-2)] : texts;
  return out;
}
// R151 (Ahmed 1 Dec 2026: «يريد اتصال وما يريد يقول وش موضوعه ما ينفع، لازم على الاقل نعرف وش موضوعه مبدئيا وبعدين نتصل فيه.
// ما رضى يقول عن موضوعه هذا ما يجيني»). A call request in a chat where no subject is known (no property, no visit, no word about
// what he wants, and the model's own reason names none) does not reach Ahmed: he is asked the subject, once more in other words,
// and after that the chat stays quiet with a note. (It narrows decision 9 / R12 / R95, which sent «طلب اتصال: ما قال الموضوع» to
// Ahmed.) inboundAll = his messages in this chat, ours = our messages of the last 48 hours.
const R151_PRE = "(^|[^ء-يa-z])(?:ال|لل|بال|ب|و|ف|ل)?";
const R151_WORDS = "فيلا|فل[ةه]|فلل|بيت|بيوت|منزل|شق[ةه]|شقق|[اأ]رض|[اأ]راضي|محل|مبنى|بناي[ةه]|برج|سكن|دكان|غرف[ةه]?|استوديو|تاور|بنك|قرض|تمويل|قسط|[اأ]قساط|دفع[ةه]|سعر|[اأ]سعار|بكم|حجز|عربون|زيار[ةه]|معاين[ةه]|مخطط|كروكي|ملكي[ةه]|[اإ]يجار|[اأ]جار|بيع|شرا|شراء|استثمار|عمول[ةه]|تثمين|لوكيشن|شكوى|تسويق";
const R151_STEMS = "عمار|مزرع|[اإ]ستراح|[اأ]?ست[اأ]جر|ت[اأ]جير|[اأنت]شتري|[اأن]بيع|[اإ]علان|[اأ]شوف|[اأ]زور|معامل";
export const R151_TOPIC = new RegExp(`${R151_PRE}(?:${R151_WORDS})(?![ء-ي])|${R151_PRE}(?:${R151_STEMS})|\\b(villa|house|flat|apartment|land|rent|buy|sell|price|property|instagram|omanreal|http)`, "i");
export const R151_ASKED = /(وش|[اإ]يش|شو|شنو)\s*(هو\s*)?(الموضوع|استفسارك)|موضوعك\s*باختصار/;
export function callTopicGuard(out: any, known: boolean, inboundAll: string, ours: string[]) {
  const why = String(out.handoff_reason || "");
  if (out.action !== "handoff" || !/^\s*طلب اتصال/.test(why)) return out;
  // the model's own reason names a subject («طلب اتصال: يبي يأجر عمارته»): it is known
  if (known || out.property_id || R151_TOPIC.test(why.replace(/^\s*طلب اتصال\s*:?/, "").replace(/(ال)?موضوع\S*/g, " ")) || R151_TOPIC.test(String(inboundAll || ""))) return out;
  // (R12's own sentence «… خبرنا وش الموضوع …» is not one of these asks)
  const asked = (ours || []).filter((t) => R151_ASKED.test(String(t || "")) && !/مشغول/.test(String(t || ""))).length;
  out.guard_r151_call_topic = asked + 1;
  out.action = "none"; out.handoff_reason = null;
  out.reply_messages = asked === 0 ? ["تفضل وش الموضوع ؟"] : asked === 1 ? ["نقدر نخدمك هنا في الواتساب اكتب لنا موضوعك باختصار"] : [];
  if (asked >= 2) out.crm_note = `طلب اتصال وما رضى يقول الموضوع (R151): ما يتحول لأحمد${out.crm_note ? `\n${out.crm_note}` : ""}`.slice(0, 1500);
  return out;
}
// </fact-guard>
// R44 again (30 Nov 2026, زكية 97327875 «فين مكان حي عاصم ولا رمسي»): the model tells «حي عاصم» and «الرميس» apart, and after the
// replacement the sent lines read «الرميس هو الرميس» and «الرميس هو نفسه الرميس في بركاء» (dry runs of the same chat: «… الرميس ببركاء
// مو الرميس», «الرميس في الرميس بركاء», «الرميس غير عن الرميس والاثنين في بركاء»). The naming is never explained, so a short line
// that named «حي عاصم» and now names «الرميس» twice just says where it is. «… او الرميس» lines are left to ownerDecisions (R44 above).
export function r44Line(t: string) {
  if (!/حي\s*(ال)?عاصم/.test(t)) return t;
  const r = t.replace(/حي\s*(ال)?عاصم/g, "الرميس");
  // (Codex review: «في حي عاصم عندنا فيلا في الرميس بـ 59 الف» kept its offer: a line with a figure is never collapsed)
  if (r.length <= 100 && !/[0-9٠-٩]/.test(r) && (r.match(/(?<![ء-ي])(ال)?رميس(?![ء-ي])/g) || []).length >= 2 && !/(?<![ء-ي])(او|أو|ولا|و)\s*(في\s*|ب)?الرميس(?![ء-ي])/.test(r)) return "في الرميس في بركاء";
  return r;
}
function ownerDecisions(out: any, lines: string[], c: any) {
  let texts = [...lines];
  const body = (h: any) => String(h.transcript || h.body || "");
  const inbound = c.history.filter((h: any) => h.direction === "inbound");
  const recentIn = inbound.slice(-6).map(body).join(" ");
  const sentBefore = (s: string) => c.history.some((h: any) => h.direction === "outbound" && String(h.body || "").includes(s));
  // ninth dry-run batch: the client's last messages are only deleted ones, reactions or edits (no word of his): nothing is
  // answered («اسمك الكريم ؟ ارسل الملكية…» went to three deleted messages)
  let lastOut = -1; c.history.forEach((h: any, i: number) => { if (h.direction === "outbound") lastOut = i; });
  const tail = c.history.slice(lastOut + 1).filter((h: any) => h.direction === "inbound");
  // (on the real chat the deleted messages were not in the history at all: the message being answered is checked too)
  const silentMsg = SILENT_TYPES.includes(String(c.msgType || "")) && !String(c.burstSaid || "").trim();
  // R118 (reply audit 22 Nov, «..» cc5cd665; Ahmed 23 Nov «سوي كل اللي قلت عليه»): an attachment WhatsApp could not show us
  // («unsupported»: view-once, a poll, a file type Meta does not pass) got silence. He is asked once to send it again.
  const UNSUPPORTED_ASK = "الرسالة ما وضحت عندي ارسلها مرة ثانية اذا ما عليك امر";
  if (out.action !== "handoff" && !c.hardHandoff && (c.msgType === "unsupported" || (tail.length && tail.every((h: any) => h.message_type === "unsupported")))
    && !String(c.burstSaid || "").trim() && !sentBefore(UNSUPPORTED_ASK)) {
    out.action = "none"; out.handoff_reason = null; out.guard_unsupported_ask = true; return [UNSUPPORTED_ASK];
  }
  if (out.action === "none" && texts.length && (silentMsg || (tail.length && tail.every((h: any) => SILENT_TYPES.includes(String(h.message_type || "")))))) {
    out.guard_nothing_said = true; return [];
  }
  // R78 (Ahmed: «يسأل مره اخيره عن السبب واذا ما جاوب ما يضغط عليه»): why the property did not suit is asked once in a chat
  if (texts.some((t) => REASON_Q.test(t)) && reasonAskedRecently(c.history)) {
    texts = texts.filter((t) => !REASON_Q.test(t)); out.guard_reason_once = true;
  }
  // R11 day words (used by R74 below and by R11 further down; declared here so both read the same ones)
  const DAY_WITH = /(^|[\s،,.])(ا?ليوم|الحين|ال[اآ]ن|بكر[ةه]?|باكر|الليل[ةه]|السبت|ال[اأ]حد|ال[اإ]ثنين|الثلاثاء|ال[اأ]ربعاء|الخميس|الجمع[ةه])($|[\s،,.؟?!])/;
  const DAY_NOT = /ما\s*(يناسب|[اأ]قدر|بقدر|اقدر|بيمدي|يمدي)|صعب|مب\s*ا?ليوم|مو\s*ا?ليوم/;
  // R74 (Ahmed: «نعم نرسل الموقع في هذه الحاله»; changes R11 in this case only): a client who asks for the location to see
  // whether the place suits him, before he chooses a time, gets it, once. No visit is recorded from it (location_for_area).
  // (rows 1521-1560: «الفيلا اللي سألت عنها ما متوفره حالياً» went with the location of that same villa: not for a property the
  // reply says is gone, nor one whose status is not available)
  // (18 Nov, Blessed «اريد اشوفه بعد بينه وبين الخوض»: the distance question became a silent «سؤال ما عندي جوابه»; the location answers it)
  const distanceUnknown = out.action === "handoff" && UNKNOWN_Q.test(String(out.handoff_reason || "")) && /مساف|بعيد|يبعد|بين[^\n]{0,30}وبين|قريب/.test(String(out.handoff_reason || ""));
  // (same review: «اهم شي الموقع» and the distance question came with no property_id, so the location never went. The
  // property is then the available one whose area our last messages named, when exactly one map fits.)
  let areaProp = c.prop;
  if (!areaProp && locationForArea(recentIn)) {
    const recentOut = c.history.filter((h: any) => h.direction === "outbound").slice(-8).map(body).join(" ");
    const fits = ((c.available || []) as any[]).filter((p: any) => p.map_url && p.area && recentOut.includes(String(p.area)));
    if (fits.length && new Set(fits.map((p: any) => String(p.map_url).split("?")[0])).size === 1) areaProp = fits[0];
  }
  // R173 (Ahmed 5 Dec 2026, card «لا، بس للبيوت الفاضية»; chat c1d827d6: a buyer who refused a visit got the location of a
  // house its owner lives in): R74 is for empty properties only. A house the owner lives in (owner_lives) or one we coordinate
  // (office) keeps R11: the location comes when he says when he is coming.
  const occupiedArea = ["owner_lives", "office"].includes(String(areaProp?.visit_method || ""));
  if (occupiedArea && locationForArea(recentIn) && out.action === "none" && areaProp?.map_url && ["buyer", "tenant"].includes(out.category)
    && !sentBefore(String(areaProp.map_url)) && !c.hardHandoff && (!areaProp.status || areaProp.status === "available")) {
    if (!c.prop) { out.property_id = areaProp.id; c.prop = areaProp; }
    out.guard_r173_occupied_location = true;
    texts = texts.filter((t) => !(t.length <= 200 && (LOCATION_HELD.test(t) || FG_LOC_PROMISE.test(t) || VISIT_Q.test(t) || /ساكن|مسكون|متى\s*بتروح/.test(t)))).slice(0, 1);
    texts.push(...(areaProp.visit_method === "owner_lives" ? ["البيت صاحبه ساكن فيه"] : []), FG_LOC_WHEN);
  }
  if (!occupiedArea && locationForArea(recentIn) && (out.action === "none" || distanceUnknown) && areaProp?.map_url && ["buyer", "tenant"].includes(out.category) && !sentBefore(String(areaProp.map_url))
    && !texts.some((t) => t.length <= 200 && /ما\s*متوفر|انباع|انحجز(ت)?\s*(ال|$)/.test(t)) && (!areaProp.status || areaProp.status === "available")) {
    if (distanceUnknown) { out.handoff_reason = null; delete out.soft_handoff_no_reply; }
    if (!c.prop) { out.property_id = areaProp.id; c.prop = areaProp; }
    out.action = "send_location"; out.location_for_area = true; out.guard_location_for_area = true;
    // (17 Nov: «تمام شوف الموقع اول واذا ناسبك خبرني» before «تفضل هذا الموقع / شوف اذا المنطقة تناسبك» said it twice)
    // (19 Nov, R11 test back in CI: «اريد اعرف الموقع اول حاجه يمكن السبت» got «اذا تأكدت من الوقت يوم الخميس خبرني عشان ارسل
    // لك الموقع» beside the location itself. The promise to send it goes, and a client who already named a day is not asked
    // «متى يناسبك تزور» again.)
    texts = texts.filter((t) => !(t.length <= 200 && (LOCATION_HELD.test(t) || FAREWELL.test(t) || /شوف\s*(ال)?(موقع|لوكيشن|منطق)|ناسب(ك|تك)\s*خبرني/.test(t)
      || /(ارسل|أرسل|برسل|نرسل)\s*(لك|ل[كج])?\s*(ال)?(موقع|لوكيشن|اللوكيشن)/.test(t))) && !VISIT_Q.test(t)).slice(0, 1);
    const dayNamed = DAY_WITH.test(String(c.burstSaid || "")) && !DAY_NOT.test(String(c.burstSaid || ""));
    texts.push(...(dayNamed ? AREA_LINES.slice(0, 1) : AREA_LINES));
  }
  // R75 (Ahmed gave the reel): a request for a video of the inside gets the reel marked «من الداخل» in the property's
  // marketing journal. The agent says nothing of its own about what a video shows.
  // («اقصد من الداخل» after «هل متوفر فيديو للفله» is the same request: the last lines are read together when the new ones say «داخل»)
  if ((INSIDE_VIDEO_ASK.test(c.burstSaid) || (/داخل/.test(c.burstSaid) && INSIDE_VIDEO_ASK.test(recentIn))) && c.prop?.videoInside && out.action !== "handoff") {
    const code = (String(c.prop.videoInside).match(IG_CODE) || [])[1] || String(c.prop.videoInside);
    const sent = sentBefore(code);
    texts = texts.filter((t) => !(t.length <= 200 && /فيديو|فديو|تصوير|مصور|الصور|التقسيم/.test(t)) && !/instagram\.com/.test(t));
    texts = [...(sent ? ["الفيديو من الداخل ارسلته لك فوق"] : ["هذا الفيديو من الداخل", String(c.prop.videoInside)]), ...texts];
    if (out.action === "none" && !c.visitedProp && !texts.some((t) => VISIT_Q.test(t))) texts.push("متى يناسبك تزور ؟");
    out.guard_inside_video = true;
  }
  // R5 / R34 (dry run of 15 Nov, second part: «تمام برسلك الفيديو» with a handoff «طلب فيديو»): the video is never promised.
  // The property's reel goes now when it has one and it was not sent in this chat; with no reel the promise is only taken out.
  if (texts.some((t) => t.length <= 200 && VIDEO_PROMISE.test(t) && !/instagram\.com/.test(t))) {
    texts = texts.filter((t) => !(t.length <= 200 && VIDEO_PROMISE.test(t) && !/instagram\.com/.test(t)));
    const vcode = c.prop?.video ? (String(c.prop.video).match(IG_CODE) || [])[1] || String(c.prop.video) : "";
    if (vcode && !sentBefore(vcode) && !texts.some((t) => t.includes(vcode))) {
      texts.push(String(c.prop.video));
      if (out.action === "handoff" && /فيديو|فديو/.test(String(out.handoff_reason || "")) && !c.hardHandoff) { out.action = "none"; out.handoff_reason = null; delete out.soft_handoff_no_reply; }
    }
    out.guard_video_promise = true;
  }
  // R34 (third dry-run batch: «ممكن صور الفيلا» got «ما عندنا صور» and the visit question, without the video): a photo
  // request about a property that has a reel gets the reel with it, when it was not sent in this chat
  if (/صور/.test(c.burstSaid) && out.action === "none" && texts.length && c.prop?.video && !texts.some((t) => /instagram\.com/.test(t)) && texts.some((t) => /صور/.test(t))) {
    const pcode = (String(c.prop.video).match(IG_CODE) || [])[1] || String(c.prop.video);
    if (!sentBefore(pcode)) {
      const q = texts.filter((t) => VISIT_Q.test(t));
      texts = [...texts.filter((t) => !VISIT_Q.test(t)).slice(0, 1), String(c.prop.video), ...q.slice(0, 1)];
      out.guard_photo_video = true;
    }
  }
  // fourth dry-run batch: «الفيلا اللي سألت عنها ما متوفره حالياً» + «متى يناسبك تزور ؟» with nothing offered in its place.
  // The visit question goes only with a property to visit.
  // (dry run rows 701-740, 17 Nov: the other property's full ad, with no «عندنا» in it, counts as the offer: the visit question stays)
  if (texts.some((t) => t.length <= 200 && /ما\s*متوفر[هة]?\s*حالي|انباع/.test(t)) && !texts.some((t) => t.length > 200 || /عندنا|متوفر[هة]?\s*(الحين|حالياً\s*و)|المتبقي/.test(t.replace(/ما\s*متوفر[هة]?\s*حالي\S*/g, ""))) && out.action === "none") {
    const kept = texts.filter((t) => !VISIT_Q.test(t));
    if (kept.length !== texts.length) { texts = kept; out.guard_visit_nothing = true; }
  }
  // R75, eighth dry-run batch: «هذا فيديو الفيلا من الداخل والخارج» with the ordinary reel. What a video shows is said only
  // for the reel marked «من الداخل» (above); elsewhere the claim is taken out of the line.
  if (!out.guard_inside_video) texts = texts.map((t) => (t.length <= 200 && /فيديو|فديو/.test(t) ? t.replace(/\s*من\s*(ال)?(داخل|خارج|برع)(\s*و\s*(من\s*)?(ال)?(داخل|خارج|برع))?/g, "") : t));
  // «… والتملك حر لأي جنسية واسمك الكريم ؟»: the name question is not glued to the end of a sentence about something else
  // (dry run rows 711-776, 17 Nov: «الفيلا اللي سألت عنها انباعت واسمك الكريم ؟» is short; the sold line is cut too, and the
  // name question comes back on its own before the last question)
  {
    const glued = (t: string) => (t.length > 60 || VISIT_Q.test(t) || /انباع|ما\s*متوفر/.test(t)) && !/^https?:/.test(t) && /\S\s*و\s*اسمك\s*الكريم\s*؟/.test(t);
    const cut = texts.some(glued);
    texts = texts.map((t) => (glued(t) ? t.replace(/\s*و\s*اسمك\s*الكريم\s*؟/g, "").trim() : t)).filter(Boolean);
    if (cut && /انباع|ما\s*متوفر/.test(texts.join("\n")) && !texts.some((t) => /اسمك\s*الكريم/.test(t))) {
      if (texts.length > 1 && /؟\s*$/.test(texts[texts.length - 1])) texts.splice(texts.length - 1, 0, "اسمك الكريم ؟"); else texts.push("اسمك الكريم ؟");
    }
  }
  // (same rows: an owner was told «وبعدها نسألك عن سكن المالك والرهن»: the next questions are asked, not announced)
  texts = texts.filter((t) => !(t.length <= 120 && /^\s*(و\s*)?بعدها\s*(ن|ب)?(سأل|نسأل)/.test(t)));
  // the fixed project line is said once («… ⏎ العرض الحالي … والاسعار تختلف حسب الوحدة والمساحة والمرحلة»)
  if (texts.includes(FIXED_PRICE_LINE)) texts = texts.map((t) => (t === FIXED_PRICE_LINE ? t : t.replace(new RegExp(`\\s*و?${FIXED_PRICE_LINE}`), "").trim())).filter(Boolean);
  // R76 (Ahmed: «اللي يسأل عن التقسيم يفضل يزور الموقع لان الخرائط تختلف عن الواقع»; changes R41 for this question only)
  if (out.action === "handoff" && UNKNOWN_Q.test(String(out.handoff_reason || "")) && LAYOUT_ASK.test(`${c.burstSaid} ${out.handoff_reason}`)
    && ["buyer", "tenant"].includes(out.category) && !c.visitedProp
    // decision 21 (Ahmed 18 Nov 2026, a fixed rule): invited to the visit once; if he insists on the sizes, the agent stays
    // silent and the chat goes to the office (the R41 handoff is kept)
    && !c.history.some((h: any) => h.direction === "outbound" && /على\s*الطبيع[ةه]/.test(body(h)) && /الخرائط/.test(body(h)))) {
    out.action = "none"; out.handoff_reason = null; out.guard_layout = true;
    texts = [...texts.filter((t) => !VISIT_Q.test(t)).slice(0, 1), ...LAYOUT_LINES];
  }
  // R77 (Ahmed: «ما يحدد الوقت لازم ينسق مع المالك»): a visit arranged with the owner carries no hour of ours
  if (out.action === "send_owner_number" && texts.some((t) => t.length <= 200 && OUR_HOUR.test(t))) {
    texts = [...texts.filter((t) => !(t.length <= 200 && OUR_HOUR.test(t)) && !/نسق|تنسق/.test(t)), OWNER_TIME_LINE];
    out.guard_owner_time = true;
  }
  // R77, fifth dry-run batch: on a property whose owner lives in it the agent wrote «الزيارة تحتاج تنسيق مع المالك قبل يوم»
  // and then «كم الساعة تقريباً اليوم ؟». The hour is the owner's: the question about it is taken out.
  if (c.prop?.visit_method === "owner_lives" && texts.some((t) => t.length <= 200 && ASK_HOUR.test(t))) {
    texts = texts.map((t) => (t.length <= 200 && ASK_HOUR.test(t) ? t.replace(/\s*و?\s*كم\s*الساع[ةه][^؟?\n]*[؟?]?/g, "").trim() : t)).filter(Boolean);
    out.guard_owner_time = true;
    // dry run of 16 Nov (rows 513 to 552): «متى ممكن الزيارة؟ بكرة ممكن؟» was left with «اسمك الكريم ؟» alone. He named the
    // day, the hour is the owner's: the owner's number goes with the fixed line, as on the chats where the model sends it itself.
  }
  // dry run of 16 Nov (rows 513 to 552): «متى ممكن الزيارة؟ بكرة ممكن؟» for a house the owner lives in came back as «اسمك الكريم ؟»
  // alone, and on a second run as «خبرني باليوم والوقت المناسب». He named the day and the hour is the owner's (R77, R11): the
  // owner's number goes with the fixed line, as on the chats where the model sends it itself. Only when the model itself read a
  // visit day, the client's words name one, and what is left of the reply is the name question or a question about the time.
  if (c.prop?.visit_method === "owner_lives" && out.action === "none" && ["buyer", "tenant"].includes(out.category) && out.viewing_date
    && /بكر|باكر|السبت|ال[اأ]حد|ال[اإ]ثنين|الثلاثاء|ال[اأ]ربعاء|الخميس|الجمع[ةه]/.test(String(c.burstSaid || ""))
    && !c.history.some((h: any) => h.direction === "outbound" && /تواصل\s*مع\s*(صاحب\s*العقار|المالك)/.test(String(h.body || "")))) {
    // (third run of the same message: «ممكن بكره بس». Any short reply goes, unless it says the day does not work.)
    // («الزيارة تحتاج تنسيق مع المالك قبل بيوم» does not hold him back when the day he named is tomorrow or later)
    const ahead = String(out.viewing_date) > new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Muscat" }).format(new Date());
    const NAME_Q = /^\s*و?اسمك\s*الكريم\s*؟\s*$/, DAY_NO = ahead ? /يوم\s*ثاني|صعب|ما\s*(ينفع|يصير|يمدي)/ : /قبل\s*ب?يوم|يوم\s*ثاني|صعب|ما\s*(ينفع|يصير|يمدي)/;
    if (!texts.some((t) => t.length > 200 || DAY_NO.test(t))) {
      out.action = "send_owner_number"; texts = [OWNER_TIME_LINE, ...texts.filter((t) => NAME_Q.test(t))]; out.guard_owner_number_day = true;
    }
  }
  // R41, same batch: «… يحتاج رد أحمد» with no handoff leaves the client waiting for nobody. It becomes the silent handoff
  // «سؤال ما عندي جوابه:» (R41), unless a handoff or a location is already going out.
  if (out.action === "none" && texts.some((t) => t.length <= 200 && NEEDS_AHMED.test(t))) {
    texts = []; out.action = "handoff"; out.guard_needs_ahmed = true;
    out.handoff_reason = `سؤال ما عندي جوابه: ${String(c.burstSaid || "").replace(/\s+/g, " ").trim().slice(0, 200)}`;
  }
  // R80 (Ahmed 15 Nov 2026 evening): who pays the commission. A buyer on a property we list for its owner is told he pays the
  // office nothing: the party who mandated us (the owner) does. An owner who asks our commission is told we visit first and
  // agree after. No figure ever (the brain's line stays). A broker is still not answered (brain, 9 Nov).
  // (rows 1321-1360: «نعتذر منك احنا ما نستلم عقارات مرهونة» then the commission lines; after a decline nothing more is said)
  if (COMMISSION_ASK.test(c.burstSaid) && !texts.some((t) => /ما\s*(نقدر\s*)?(نستلم|نقبل)|نعتذر[^\n]{0,40}(ورث|مرهون|مسكون|ساكن)|نشتغل\s*في\s*مسقط\s*وبركاء\s*فقط/.test(t)) && (out.action === "none" || (out.action === "handoff" && !c.hardHandoff) || UNKNOWN_Q.test(String(out.handoff_reason || "")))) {
    const lines = out.category === "seller" ? COMMISSION_OWNER_LINES : out.category === "buyer" && c.prop?.owner_id && c.prop?.listing_purpose !== "rent" ? COMMISSION_BUYER_LINES : null;
    if (lines) {
      texts = [...texts.filter((t) => !(t.length <= 250 && /عمول|[اأ]حمد/.test(t))).slice(0, 1), ...lines];
      if (out.action === "handoff") { out.action = "none"; out.handoff_reason = null; delete out.soft_handoff_no_reply; }
      out.guard_commission = true;
    }
  }
  // R82 (Ahmed, same evening: «كان محدد أي عقار بالضبط ومعانا هذا العقار كان، بس الحين ما معانا… يحول حال أقرب عقار»): the
  // client names a property by its area, we no longer have it, and the model asked for a link: he is told it is not available
  // and offered the nearest one we have (same number, same kind, price within 10,000), as R24 / R6 say.
  if (out.action === "none" && !c.prop && ["buyer", "tenant"].includes(out.category) && texts.some((t) => t.length <= 200 && ASK_LINK.test(t))) {
    const said = areaKey(c.burstSaid), named = (rows: any[]) => (rows || []).filter((p: any) => areaKey(p.area).length > 2 && said.includes(areaKey(p.area)));
    const gone = named(c.gone)[0];
    if (gone && !named(c.available).length) {
      const group = (t: unknown) => (/villa|house|twin/i.test(String(t || "")) ? "home" : String(t || ""));
      const alt = (c.available || []).filter((p: any) => servesBranch(c.route, p.branch_key) && (p.listing_purpose || "sale") === (gone.listing_purpose || "sale") && group(p.type) === group(gone.type)
        && Math.abs(Number(p.price || 0) - Number(gone.price || 0)) <= 10000).sort((a: any, b: any) => Math.abs(Number(a.price) - Number(gone.price)) - Math.abs(Number(b.price) - Number(gone.price)))[0];
      const label = (p: any) => `${c.typeLabel ? c.typeLabel(p.type) : "عقار"} ${String(p.area || "").trim()}`;
      texts = [`${label(gone)} اللي سألت عنها ما متوفره حالياً`,
        ...(alt ? [`بس عندنا ${c.typeLabel ? c.typeLabel(alt.type) : "عقار"} في ${String(alt.area || "").trim()} بـ ${Math.round(Number(alt.price || 0) / 1000)} الف`, "تحب ارسلك تفاصيلها ؟"] : ["اول ما يتوفر بتواصل معك"])];
      out.guard_named_gone = true;
    }
  }
  const SOLD_AD = /تم\s*البيع|sold\s*out|نبارك\s*للشاري|تم\s*الحجز|انباع(ت)?(\s|$)/i;
  // R44 / R32, tenth dry-run batch: «شفت بيت معروض فحيل الجنوبية عطوني تفاصيل» got «قصدك البيت المعروض في الحيل الجنوبية ؟»,
  // and «عارضين بيت للبيع ف الحيل الجنوبية» was answered as an owner («ارسل تفاصيل البيت والمستندات»). The client names an
  // area where this number has exactly one available property and no word says the property is his: he gets its details.
  {
    const echo = out.action === "none" && texts.some((t) => ASK_CONFIRM.test(t.trim()));
    const asOwner = out.action === "none" && out.category === "seller" && WE_SHOW.test(c.burstSaid) && !MY_OWN.test(recentIn);
    // (dry run rows 1086-1125, 17 Nov: «بكم الفلل الي ف الصومحان» got «ارسل لي رابط الفيديو» although the Al Sawmhan units are
    // listed: a link asked for an area we have counts too, and units with the same ad and price count as one)
    // (rows 1441-1480: «صومحان» alone got «ايش المواصفات اللي تبحث عنها في الصومحان…»: a short message naming an area we list
    // counts like a link request)
    const linkAsk = out.action === "none" && !c.prop && ["buyer", "tenant"].includes(out.category)
      && texts.some((t) => t.length <= 200 && (ASK_LINK.test(t) || (/ايش\s*المواصفات\s*اللي\s*تبحث/.test(t) && String(c.burstSaid || "").trim().length <= 30)));
    if (echo || asOwner || linkAsk) {
      const said = areaKey(c.burstSaid);
      // «الصومحان» names «الصومحان الجنوبية» and «الرميس» names «بركاء الرميس» when the client gives no north / south of his own
      const base = (a: unknown) => areaKey(a).replace(/^(ولايه\s+)?(بركاء|مسقط)\s+/, "").replace(/\s+(جنوبيه|شماليه|جنوب|شمال)$/, "");
      const names = (a: unknown) => said.includes(areaKey(a)) || (base(a).length > 2 && said.includes(base(a)) && !/جنوب|شمال/.test(said));
      const here = (c.available || []).filter((p: any) => servesBranch(c.route, p.branch_key) && areaKey(p.area).length > 2 && names(p.area))
        // (units of one owner, same area, type and price are one offer; the fullest ad of them is sent)
        // (dry run on the branch: one unit's longest caption is the «تم البيع Sold out … نبارك للشاري» post of its sold sibling;
        // an ad that says sold is never the one sent, and goes last)
        .sort((a: any, b: any) => (SOLD_AD.test(String(a.marketing || "")) ? 1 : 0) - (SOLD_AD.test(String(b.marketing || "")) ? 1 : 0)
          || String(b.marketing || "").length - String(a.marketing || "").length)
        .filter((p: any, i: number, a: any[]) => a.findIndex((q: any) => Number(q.price || 0) === Number(p.price || 0)
          && (String(q.marketing || "").slice(0, 80) === String(p.marketing || "").slice(0, 80) || (!!q.owner_id && q.owner_id === p.owner_id && q.type === p.type && q.area === p.area))) === i);
      // («شفتك مصور بيت في رميس فله»: Al Rumais has a villa and a rest house; the word «فله» picks the villa)
      const homes = /فيل|فل[ةه]|فلل|توين/.test(said) ? here.filter((x: any) => /villa|twin/i.test(String(x.type || "")) || String(x.type || "") === "house") : here;
      const p = here.length === 1 ? here[0] : homes.length === 1 ? homes[0] : null;
      // R124 (reply audit 23 Nov, Rashid Al Shibli ae454984: «في عندكم شقه … 2BHK» got the full rent ad of the Sultan Qaboos City
      // flats): when the client said neither rent nor buy and the model did not know either, he is asked first
      const PURPOSE_SAID = /[اإ]يجار|استئجار|[اأ]جار|مستأجر|للبيع|شراء|[اأ]شتري|نشتري|تمليك|تملك|rent|buy|purchase|sale|lease/i;
      if (p && out.category !== "buyer" && out.category !== "tenant" && !PURPOSE_SAID.test(recentIn)) {
        texts = ["للإيجار ولا للشراء ؟"]; out.guard_ask_purpose = true;
      } else if (p && p.marketing && !SOLD_AD.test(String(p.marketing)) && !sentBefore(String(p.marketing).slice(0, 40))) {
        texts = [String(p.marketing), "متى يناسبك تزور ؟"];
        out.property_id = p.id; if (asOwner) out.category = "buyer";
        out.guard_named_available = true;
      }
    }
  }
  // R81 (Ahmed, same evening: «دام إنه وصل موضوع حجز مفروض يتحول عندي… مشتري جاد… ما يرد عليه بشيء»; widens R79): a buyer who
  // asks about booking a property or a deposit, visited or not, gets no reply: the chat goes to Ahmed as «مشتري جاد:» with
  // the WhatsApp alert. Not a visit appointment, not a short rent of a rest house, not over another hard handoff or a call request.
  if (["buyer", "active_deal"].includes(out.category) && (!c.hardHandoff || UNKNOWN_Q.test(String(out.handoff_reason || ""))) && !/^\s*طلب اتصال/.test(String(out.handoff_reason || ""))
    && BOOKING_ASK.test(c.burstSaid) && !BOOKING_NOT.test(c.burstSaid)) {
    texts = []; out.action = "handoff"; out.guard_booking_serious = true; delete out.soft_handoff_no_reply;
    out.handoff_reason = `مشتري جاد: يسأل عن الحجز: ${String(c.burstSaid || "").replace(/\s+/g, " ").trim().slice(0, 160)}`;
  }
  // R79 (Ahmed: «افضل على واتسابي»): a client who visited and asks about a deposit or booking is «مشتري جاد:», so the
  // WhatsApp alert of R7 reaches Ahmed. Once, when the chat is not already with him; never over a hard handoff or a call request.
  if (out.action === "handoff" && !c.handoffOpen && !c.hardHandoff && !/^\s*طلب اتصال/.test(String(out.handoff_reason || "")) && ["buyer", "active_deal"].includes(out.category)
    && DEPOSIT_SAID.test(recentIn) && (c.visitedProp || c.visitedAny || c.saidVisited)) {
    out.handoff_reason = `مشتري جاد: ${String(out.handoff_reason || out.intent || "زار ويسأل عن العربون والحجز").replace(/^[^:\n]{0,30}:\s*/, "")}`;
    out.guard_deposit_serious = true; delete out.soft_handoff_no_reply;
  }
  // R84 (Ahmed 16 Nov 2026: «أفضل يسأله يعني الساعة كم بدل لا هو يحدد»): the client named a day and no hour («بكره»), and the
  // agent wrote «تقدر تشوفه بكره الساعة 4 العصر» (the 16:00 a visit with no hour is saved at). The hour is his to say: ours is
  // taken out of the line and he is asked «كم الساعة تقريباً ؟». The location still goes (R11 is about the day or the hour).
  // Not for a visit arranged with the owner (R77) and not for the location sent to judge the area (R74).
  // The same line with no location going out (it went earlier in the chat): only a line about seeing the open house, and only
  // when the client never said an hour anywhere in the chat.
  const sendingPlace = ["send_location", "send_lockbox"].includes(out.action);
  const OPEN_HOURS_LINE = /بالنهار\s*من|من\s*[0-9٠-٩]{1,2}\s*(الصبح|الصباح)?\s*(لين|الى|إلى|لحد)\s*[0-9٠-٩]/;
  // (30 Nov dry run 92499699: the R140 opening hours «من 8 الصبح لين 5 العصر» lost its hours here: «من لين»)
  const ourHour = (t: string) => t.length <= 200 && OUR_HOUR.test(t) && !OPEN_HOURS_LINE.test(t) && (sendingPlace || (/مفتوح|تشوف/.test(t) && !/[اأ]مس|كانت/.test(t)));
  if ((sendingPlace || (out.action === "none" && ["buyer", "tenant"].includes(out.category))) && !out.location_for_area && c.prop?.visit_method !== "owner_lives"
    && !HOUR_SAID.test((sendingPlace ? inbound.slice(-3) : inbound).map(body).join(" \n ")) && texts.some(ourHour)) {
    const PART = "(العصر|الصبح|الصباح|المغرب|المسا|المساء|الظهر|الليل)";
    texts = texts.map((t) => (ourHour(t)
      ? t.replace(new RegExp(`\\s*(على\\s*)?الساع[ةه]\\s*[0-9٠-٩]+(\\s*ونص)?(\\s*${PART})?`, "g"), "").replace(new RegExp(`\\s*[0-9٠-٩]+(\\s*ونص)?\\s*${PART}`, "g"), "").replace(/\s+/g, " ").trim() : t)).filter(Boolean);
    if (!texts.some((t) => ASK_HOUR.test(t))) texts.push("كم الساعة تقريباً ؟");
    out.viewing_time = null; out.guard_hour_asked = true;
  }
  // decision 17 (Ahmed 18 Nov 2026: «يرسل له لوكيشن حق العصر… بعد ما يرسل له لوكيشن يسأله الساعة كم تقريبا إذا كان ما محدد»,
  // changes the «العصر» exception of R84): a part of the day with no hour («بكره العصر», «المغرب») gets the location, then
  // «كم الساعة تقريباً ؟» after it. Not «الحين» or «في الطريق» (the time is now), not when he said a clock hour, not where the
  // owner arranges the visit (R77), not for the R74 area location.
  {
    const PERIOD = /(^|[^ء-ي])(ال|بال|في\s*ال)?(عصر|مغرب|صبح|صباح|ظهر|ضحى|فجر|عشا|عشاء|ليل|مسا|مساء)(?![ء-ي])/;
    const NOW_OR_CLOCK = /[0-9٠-٩]|الساع[ةه]\s*(وحد[ةه]|ثنت|ثلاث|[اأ]ربع|خمس|ست|سبع|ثمان|تسع|عشر)|الحين|ال[اآ]ن|ذلحين|هالحين|(^|\s)تو(\s|$)|طالع|في\s*الطريق|جاي|واصل|وصلت/;
    const lastSaid = inbound.slice(-3).map(body).join(" \n ");
    const methodOk = c.prop && ["open", "lockbox"].includes(String(c.prop.visit_method || ""));
    if (PERIOD.test(lastSaid) && !NOW_OR_CLOCK.test(lastSaid) && methodOk && !out.location_for_area && ["buyer", "tenant"].includes(out.category) && !c.hardHandoff) {
      // the model held the location back and only asked the hour: the location goes now
      if (out.action === "none" && c.prop.map_url && !sentBefore(String(c.prop.map_url)) && texts.some((t) => t.length <= 200 && ASK_HOUR.test(t))) {
        out.action = c.prop.visit_method === "lockbox" ? "send_lockbox" : "send_location";
        texts = texts.filter((t) => !(t.length <= 200 && (ASK_HOUR.test(t) || LOCATION_HELD.test(t))));
        if (!texts.length) texts = [c.prop.visit_method === "lockbox" ? "تفضل هذا الموقع" : "البيت مفتوح تقدر تشوفه"];
      }
      if (["send_location", "send_lockbox"].includes(out.action)) {
        const PART = "(العصر|الصبح|الصباح|المغرب|المسا|المساء|الظهر|الليل)";
        texts = texts.map((t) => (t.length <= 200 && OUR_HOUR.test(t) && !OPEN_HOURS_LINE.test(t)
          ? t.replace(new RegExp(`\\s*(على\\s*)?الساع[ةه]\\s*[0-9٠-٩]+(\\s*ونص)?(\\s*${PART})?`, "g"), "").replace(new RegExp(`\\s*[0-9٠-٩]+(\\s*ونص)?\\s*${PART}`, "g"), "").replace(/\s+/g, " ").trim() : t))
          .filter((t) => !(t.length <= 200 && ASK_HOUR.test(t))).filter(Boolean);
        texts.push("كم الساعة تقريباً ؟");
        out.viewing_time = null; out.guard_period_hour = true;
      }
    }
  }
  // Audit of the replies really sent (11 to 15 Nov 2026), three wordings the code itself produced or let through:
  // R44: «حي عاصم» becomes «الرميس», which left «الرميس ولا الرميس ؟» and «… قريب الشارع العام او الرميس» in two sent replies.
  // The second mention in the same line is taken out.
  if (out.guard_r44) texts = texts.map((t) => (t.length <= 250 ? t.replace(/(الرميس[^\n؟?]{0,60}?)\s+(او|أو|ولا|و)\s*(في\s*|ب)?الرميس(?![ء-ي])/g, "$1") : t));
  // R45: «متى يناسبك ؟» becomes «يناسبك ؟», which left «… ونعرض لك الوحدات المتوفرة ويناسبك ؟»
  texts = texts.map((t) => (t.length <= 250 ? t.replace(/\s+و\s*يناسبك\s*؟/g, " يناسبك ؟") : t));
  // «متى يناسبك تزور واسمك الكريم ؟» (dry run of 16 Nov): the name question is not glued inside the visit question
  texts = texts.map((t) => (t.length <= 120 ? t.replace(/(تزور(ون|ين)?)\s*و\s*اسمك\s*الكريم\s*؟/g, "$1 ؟") : t));
  // R66: Barka offered on the Muscat number in other words than «اذا تقبل بركاء» («الاقرب لمبلغ التمويل عندنا فيلا في الصومحان
  // الجنوبية بـ69 الف», 14 Nov, to a client who named no area). Same rule: only for a client who said المعبيلة or near Barka,
  // and never when he himself sent the property (a link or a picture: R48 answers that).
  if (c.route === "muscat" && out.action === "none" && ["buyer", "tenant"].includes(out.category)
    && !inbound.some((h: any) => /instagram\.com|facebook\.com|fb\.watch/.test(body(h)) || ["image", "video"].includes(String(h.message_type || "")))) {
    const barka = (c.available || []).filter((p: any) => p.branch_key === "barka");
    const keys = barka.map((p: any) => areaKey(String(p.area || "").replace(/^\s*(ولاية\s+)?بركاء\s+/, "")).split(" ")[0]).filter((k: string) => k.length > 2 && !R66_GENERIC.includes(k));
    // (the Barka branch line written by the model itself for a property the client never named is the same offer)
    const offers = (t: string) => t.length <= 250 && (/92344273/.test(t) || (/عندنا|[اأ]قرب|متوفر|[0-9٠-٩]\s*[اأ]لف|تزيد/.test(t) && keys.some((k: string) => areaKey(t).includes(k))));
    // (a property the office already named in this chat is the topic, not a new offer: R48 answers that)
    const raised = c.history.some((h: any) => h.direction === "outbound" && (/92344273/.test(body(h)) || keys.some((k: string) => areaKey(body(h)).includes(k))));
    if (texts.some(offers) && !raised && !nearBarka(inbound.map(body).join(" "), barka.map((p: any) => p.area))) {
      texts = texts.filter((t) => !offers(t) && !(t.length <= 250 && (R66_DETAILS_ASK.test(t) || /تزيد/.test(t))) && !VISIT_Q.test(t));
      const line = (out.request?.areas || []).length ? "اول ما يتوفر بتواصل معك" : "في اي منطقة تبحث ؟";
      if (!texts.includes(line)) texts.push(line);
      out.guard_barka_offer = true; out.property_id = null;
    }
  }
  // R34 (dry run of 16 Nov, c151bb05 «ما رحت .. انتظر صور الشقق من المالك»): the privacy line went with the reel link and no
  // visit offer. The house the owner lives in gets the two fixed lines after it, and no video link (that is for an empty one).
  // (live check after v85: «ما صورنا الشقق من الداخل» is the same line)
  if (texts.some((t) => /ما\s*صورنا\s*[^\n]{0,20}?من\s*الداخل/.test(t)) && out.action !== "handoff" && !c.visitedProp) {
    texts = texts.filter((t) => !/^\s*https?:\/\/(www\.)?instagram\.com\/\S+\s*$/.test(t));
    const at = texts.findIndex((t) => /ما\s*صورنا\s*[^\n]{0,20}?من\s*الداخل/.test(t));
    if (!texts.some((t) => /نرتب\s*لك\s*زيارة/.test(t))) texts.splice(at + 1, 0, "بس نقدر نرتب لك زيارة وتشوف البيت من الداخل على راحتك");
    if (!texts.some((t) => /يناسبك/.test(t))) texts.push("متى يناسبك ؟");
    out.guard_privacy_visit = true;
  }
  // R78 (dry run of 16 Nov, 550b4985 «ممكن تفاصيل» + a reel, then «؟؟»; de9733c5 «رسلت لهم ما ردوا علي»): «ايش اللي ناقصك او
  // ما ناسبك في اللي شفته ؟» went to clients who never visited (an old office line «هل الفيلا ما ناسبتك» was read as a visit).
  // Asked only after a recorded visit or the client's own words; a reel nobody recognised gets the R23 question instead.
  const SEEN_Q = /ما\s*ناسب(ك|ج|كم)\s*في\s*اللي\s*شف|اللي\s*ناقص(ك|ج|كم)\s*(او|أو)/;
  if (texts.some((t) => SEEN_Q.test(t)) && !c.visitedProp && !c.visitedSome && !c.saidVisited) {
    texts = texts.filter((t) => !SEEN_Q.test(t));
    const linkSent = tail.some((h: any) => /instagram\.com|facebook\.com|fb\.watch/.test(body(h)));
    if (linkSent && !out.property_id) texts.push("اكتب لي المنطقة او السعر اللي في الاعلان اذا ما عليك امر");
    // R115 (18 Nov audit, 99448993 «ارسل صورة وموقع ان امكن» after «… انحجزت» + «تحب تشوف خيارات ثانية ؟»): the yes to the
    // sold notice got «ايش اللي ناقصك» and then a silent «ما عرفنا» handoff (one dry run of two). He wants the alternative:
    // the nearest available home of this branch is named, with «تقدر تزيد شوي ؟» when it is over his budget by more than 15%.
    if (!texts.some((t) => !/^\s*اسمك\s*الكريم\s*؟?\s*$/.test(t))) texts = soldNoticeYes(out, c) || texts;
    if (!texts.some((t) => !/^\s*اسمك\s*الكريم\s*؟?\s*$/.test(t))) {
      texts = []; out.action = "handoff"; out.handoff_reason = `ما عرفنا: العميل ما زار وكتب «${String(c.burstSaid || "").slice(0, 120)}»`;
    }
    out.guard_seen_q = true;
  }
  // (live check of v100: the same yes got «ايش المواصفات اللي ناقصتك في الفيلا السابقة ؟», a wording SEEN_Q does not catch)
  const MISSING_Q = /ناقص(ك|تك|ج|تج|كم)|ما\s*ناسب(ك|تك|ج|كم)/;
  if (!c.visitedProp && !c.visitedSome && !c.saidVisited && texts.some((t) => MISSING_Q.test(t))) {
    const alt = soldNoticeYes(out, c);
    if (alt) texts = alt;
  }
  // dry run of 16 Nov (307af714, b387b2de, 2 more): «اسمك الكريم ؟» stuck inside «الفيلا اللي سألت عنها انباعت», before the
  // details of the other property, read as one message «انباعت / اسمك الكريم ؟ / بس عندنا…». It moves before the last question.
  // ---- audit of the replies really sent 16 Nov 12:20 to 17 Nov 13:00 (Ahmed 17 Nov: «إيه صلّحهم») ----
  // R11 (401f1402 «وزين ترسلي الموقع بحاول باذن الله امر ليوم»): he asked for the location and named the day, and got the reel
  // and «متى يناسبك تزور ؟» with no location. A day said with the request is enough (R11: the day or the hour).
  if (out.action === "none" && ["buyer", "tenant"].includes(out.category) && !c.hardHandoff && c.prop?.map_url
    && !["owner_lives", "office"].includes(String(c.prop.visit_method || "")) && !sentBefore(String(c.prop.map_url))
    && LOCATION_ASK.test(String(c.burstSaid || "")) && DAY_WITH.test(String(c.burstSaid || "")) && !DAY_NOT.test(String(c.burstSaid || ""))) {
    // (dry run on the branch: «اذا تأكدت من الوقت يوم الخميس خبرني عشان ارسل لك الموقع» stayed beside the location itself)
    texts = texts.filter((t) => !(t.length <= 200 && (LOCATION_HELD.test(t) || /(ارسل|أرسل|برسل|نرسل)\s*(لك|ل[كج])?\s*(ال)?(موقع|لوكيشن|اللوكيشن)/.test(t))) && !VISIT_Q.test(t));
    if (!texts.length) texts = ["تفضل هذا الموقع"];
    out.action = "send_location"; out.guard_location_day = true;
  }
  // R130 (Ahmed 28 Nov 2026, Sana 95505576: «اريد لوكيشن هذا البيت», «بعد شويا نروح», «احنا وصلنا رميس», «انتظر اللوكيشن»; the
  // agent wrote «برسلك الموقع» twice and handed off because the visit method was not set, and she waited at the area): strict
  // rule. A client who is on his way, near, has arrived or is waiting for the location, or who asks for it after we promised it,
  // gets the location now and the visit is recorded at this time. Ahmed is alerted when nobody can open the house alone.
  const lastOutsR130 = c.history.filter((h: any) => h.direction === "outbound").slice(-3).map(body).join(" ");
  // R132 (dry run on Ammar 96956265 «أنا رايح البنك مستفسر خبروني نعطيك لين ٦٨ الف»): going to the bank, work or the market is not
  // going to the house; those words are taken out before the «on his way» test
  const ELSEWHERE_R132 = /(رايح|رايحين|رحت|رحنا|طالع|طالعين|نروح|بنروح|[اأ]روح|بروح|جاي|جايين)\s*(من\s*|على\s*|ع\s*|الى\s*|إلى\s*|ل)?(ال)?(بنك|بنوك|دوام|شغل|عمل|مستشفى|سوق|مول|مدرس[ةه]|جامع[ةه]|مسجد|صلا[ةه]?|مطار|عزا[ءء]?|عرس|سفر)/g;
  const saidR130 = String(c.burstSaid || "").replace(ELSEWHERE_R132, " ");
  // R149: words that make a «coming» talk unsure (the location may go, no visit is noted from them)
  const UNSURE_R149 = /متى\s*(ما\s*)?(يفض|يفرغ|[اأ]فض|نفض|يصير|يناسب(هم|ني))|ما\s*[اأ]عرف\s*متى|(ما\s*|م)[اأ]?دري\s*متى|مادري|ما\s*ندري|(بشوف|[اأ]شوف|نشوف)(هم)?\s*متى|خلال\s*(ال)?[اأ]يام|قبل\s*(لا|ما)\s*([اأ]جي|نجي|بجي)|[اأ]قرب\s*فرص|(^|[\s،,.])يمكن($|[\s،,.!؟?])|احتمال\s*(اجي|أجي|نجي|بجي|نمر|بمر)|[اأ]يام\s*الجاي|ال[اأ]سبوع\s*(الجاي|القادم|الياي)|(اذا|إذا|لو)\s*(فضيت|فضينا|قدرت|تفرغت)|على\s*حسب\s*(ال)?(دوام|وقت|ظروف)|(مب|مو|مش)\s*متأكد|مب\s*متاكد|مو\s*متاكد/;
  // …unless he is clearly there or on the way («وصلت الحين بكلمك», «احنا بالطريق احتمال نتأخر»)
  const SURE_NOW_R149 = /وصلت|وصلنا|(^|[\s،,.])(واصل|واصلين|واصله|واصلة)($|[\s،,.!؟?])|عند\s*(ال)?(بيت|فيلا|فل[ةه]|موقع)|بالطريق|في\s*الطريق|على\s*الطريق|(^|[\s،,.])(طالع|طالعين)($|[\s،,.!؟?])|(الحين|ال[اآ]ن)\s*(جاي|جايين|جايه|جاية|طالع|طالعين|متحرك|بالطريق|في\s*الطريق)|(جاي|جايين|جايه|جاية|طالع|طالعين)\s*(الحين|ال[اآ]ن)/;
  const LOC_WHEN_Q = "متى بتروح ؟ عشان ارسلك اللوكيشن على طول";
  const PROMISED_LOC = /(برسل|ارسل|أرسل|نرسل|بنرسل|برسلك|ارسلك)\s*(لك|ل[كج])?\s*(ال)?(موقع|لوكيشن|اللوكيشن)|برسلك\s*الموقع/;
  const COMING_NOW = /(^|[\s،,.])(وصلت|وصلنا|واصل|واصلين|واصله|واصلة|([اأ]نا|احنا|صرت|صرنا)\s*قريب(ه|ة|ين)?|قريبين|بالطريق|في\s*الطريق|ع\s*الطريق|على\s*الطريق|جاي|جايه|جاية|جايين|نروح|بنروح|رايح|رايحين|طالع|طالعين|متحرك|متحركين|بعد\s*شوي[اهة]?|الحين|ال[اآ]ن|ا?ليوم|حالي[اًا]*\s*(ف|في|ب)\s*[ء-ي]+|عند\s*(ال)?(بيت|فيلا|فل[ةه]|موقع|منطق[ةه]))($|[\s،,.؟?!])|انتظر\s*(ال)?(لوكيشن|موقع)|وين\s*(ال)?(لوكيشن|موقع)/;
  if (out.action !== "send_location" && out.action !== "send_lockbox" && out.action !== "send_owner_number" && ["buyer", "tenant"].includes(out.category)
    && c.prop?.map_url && c.prop.visit_method !== "owner_lives" && !sentBefore(String(c.prop.map_url)) && !DAY_NOT.test(saidR130)
    && ((COMING_NOW.test(saidR130) && (LOCATION_ASK.test(saidR130 + " " + recentIn) || PROMISED_LOC.test(lastOutsR130) || /تزور|زيار[ةه]|معاين|لوكيشن/.test(lastOutsR130)))
      || (LOCATION_ASK.test(saidR130) && PROMISED_LOC.test(lastOutsR130)))) {
    texts = texts.filter((t) => !(t.length <= 200 && (LOCATION_HELD.test(t) || PROMISED_LOC.test(t) || /متى\s*يناسب|الساع[ةه]\s*كم|كم\s*الساع/.test(t))));
    if (!texts.length || !texts.some((t) => /موقع|لوكيشن/.test(t))) texts = ["تفضل هذا الموقع", ...texts.filter((t) => !/تفضل\s*هذا\s*الموقع/.test(t))].slice(0, 2);
    out.action = c.prop.visit_method === "lockbox" ? "send_lockbox" : "send_location";
    out.viewing_date = null; out.viewing_time = null; out.handoff_reason = null; out.guard_location_now = true;
    // R149 (sales review 1 Dec 2026: «بشوفهم متى يفضيو … و نروح نشوف؟» and «قبل لا أجي بيوم بتواصل معك، ما أعرف متى بجي» each got
    // a visit noted at that minute, then «تحب نحدد لك موعد ثاني ؟» as if he missed it): an unsure time sends the location but notes no visit
    const saidR149 = saidR130.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, " ");
    if (UNSURE_R149.test(saidR149) && !SURE_NOW_R149.test(saidR149)) out.no_location_visit = true;
    if (!["open", "lockbox"].includes(String(c.prop.visit_method || ""))) out.coming_alert = true;
  }
  // R131 (Ahmed 28 Nov 2026, after five clients who named a day got «برسلك الموقع» and nothing: «ايوه اسوي، بس اهم شيء نتاكد
  // اي يوم بالضبط هو بيروح يشوف… رساله عاديه… ما تحسسه انه قاسين نضغط عليه… نحسس انه في هذا الشيء عن مصلحته»): an open house
  // (nobody needed to let him in) gets its location as soon as the client says when he goes, even a day ahead or a vague time
  // («اليوم العصر», «الويكند الجاي», «من ارجع من الدوام»). When the day is not sure, one soft line asks him to say it, for his
  // own sake (the visit is noted and nobody else visits at the same time). The visit is recorded only for a day we know.
  const saidR131 = String(c.burstSaid || "");
  // «ما يناسبني إلا الخميس» names the one day that works: the «ما … إلا» part is no refusal (Codex on PR #110)
  const notR131 = saidR131.replace(/ما\s*(يناسب[ء-ي]*|[اأ]قدر|بقدر|اقدر|اروح|[اأ]فضى|فاضي)\s*(الا|إلا)\s/g, " ");
  const DAY_VAGUE = /ويكند|نهاي[ةه]\s*(ال)?[اأ]سبوع|ال[اأ]سبوع\s*(الجاي|القادم|الياي)|بعدين|(^|\s)يمكن(\s|$)|احتمال|[اأ]قرب\s*فرص|من\s*[اأ]رجع|بعد\s*(ال)?دوام|[اأ]خلص\s*(من\s*)?(ال)?دوام|[اأ]ول\s*ما\s*([اأ]فضى|[اأ]فضا|[اأ]تفرغ|يصير)|وقت\s*فراغ|[اأ]يام\s*الجاي|خلال\s*(ال)?[اأ]يام/;
  const DAY_SURE = /(^|[\s،,.])(ا?ليوم|بكر[ةه]?|باكر|الليل[ةه]|السبت|ال[اأ]حد|ال[اإ]ثنين|الثلاثاء|ال[اأ]ربعاء|الخميس|الجمع[ةه]|(ال|بال|في\s*ال)?(عصر|مغرب|صبح|صباح|ظهر|ضحى|عشا|عشاء|مسا|مساء))($|[\s،,.؟?!])|يوم\s*[0-9٠-٩]|[0-9٠-٩]{1,2}\s*\/\s*[0-9٠-٩]{1,2}/;
  const TODAY_R131 = /(^|[\s،,.])(ا?ليوم|الليل[ةه]|(ال|بال)?(عصر|مغرب|ظهر|مسا|مساء))($|[\s،,.؟?!])/;
  const OTHER_DAY_R131 = /بكر[ةه]?|باكر|السبت|ال[اأ]حد|ال[اإ]ثنين|الثلاثاء|ال[اأ]ربعاء|الخميس|الجمع[ةه]|يوم\s*[0-9٠-٩]|[0-9٠-٩]{1,2}\s*\/\s*[0-9٠-٩]{1,2}/;
  const VISIT_VERB = /[اأ]زور|نزور|بزور|بنزور|[اأ]شوف(ها|ه)?|نشوف|بشوف|بجي|نجي|بنجي|[اأ]جي|بمر|نمر|[اأ]مر(\s|$)|[اأ]طوف|نطوف|بطوف|[اأ]روح|نروح|بروح|زيار[ةه]|معاين|[اأ]عاين/;
  const lastOutsR131 = c.history.filter((h: any) => h.direction === "outbound").slice(-3).map(body).join(" ");
  const visitTalk = VISIT_Q.test(lastOutsR131) || /متى\s*يناسب|تزور|زيار[ةه]|معاين|الموقع|اللوكيشن/.test(lastOutsR131) || VISIT_VERB.test(saidR131) || LOCATION_ASK.test(saidR131 + " " + recentIn);
  const coordR131 = out.action === "handoff" && /^\s*(طلب\s*)?معاين[ةه]\s*تحتاج\s*تنسيق/.test(String(out.handoff_reason || ""));
  if ((out.action === "none" || coordR131) && ["buyer", "tenant"].includes(out.category) && !c.hardHandoff && !out.location_for_area
    && c.prop?.map_url && String(c.prop.visit_method || "") === "open" && (!c.prop.status || c.prop.status === "available") && !sentBefore(String(c.prop.map_url))
    && !DAY_NOT.test(notR131) && !/ما\s*(ناسب|يناسبني|عجب|ابي|ابغى|اريد)|مب\s*مناسب|خلاص\s*(لقيت|اشتريت)/.test(notR131)
    && (DAY_SURE.test(saidR131) || DAY_VAGUE.test(saidR131)) && visitTalk
    && !texts.some((t) => t.length <= 200 && /ما\s*متوفر|انباع|انحجز/.test(t))) {
    const vague = DAY_VAGUE.test(saidR131) || !DAY_SURE.test(saidR131);
    texts = texts.filter((t) => !(t.length <= 200 && (LOCATION_HELD.test(t) || PROMISED_LOC.test(t) || VISIT_Q.test(t) || /متى\s*يناسب|الساع[ةه]\s*كم|كم\s*الساع|خبرني|خذ\s*راحتك|تمام\s*ان\s*شاء\s*الله\s*$/.test(t)))).slice(0, 1);
    texts.push("تفضل هذا الموقع، الفيلا مفتوحة تقدر تشوفها على راحتك");
    if (vague) texts.push("واذا تأكدت من اليوم خبرني عشان اسجل لك الزيارة واتأكد ما في احد ثاني يزورها بنفس الوقت 🌷");
    out.action = "send_location"; out.handoff_reason = null; out.guard_location_on_day = true;
    // a day ahead or an unsure one: no visit is noted at today's hour (the visit extractor notes the day he gives)
    if (vague || (OTHER_DAY_R131.test(saidR131) && !out.viewing_date) || (!TODAY_R131.test(saidR131) && !out.viewing_date)) out.no_location_visit = true;
  }
  // (dry run 30 Nov, also on the live code: «وين موقع مكتبكم؟» got the office address AND the villa's map link) a question about
  // the office's place answered with the office address sends no property location
  if (out.action === "send_location" && /مكتب/.test(String(c.burstSaid || "")) && LOCATION_ASK.test(String(c.burstSaid || ""))
    && texts.some((t) => /(موقع|مكان)\s*(ال)?مكتب|مكتبنا/.test(t))) { out.action = "none"; out.guard_office_not_villa = true; }
  // R139 (Ahmed 30 Nov 2026, card «ابنِ الكل»; 3 ad leads asked for the location and 92789666 went quiet when it was held back):
  // an OPEN property sends its location when the client asks for it, even before he names a day (R11 waits for a day only for
  // the others). No visit is noted (no time given); he is asked when he plans to pass so the visit can be followed up.
  if (out.action === "none" && ["buyer", "tenant"].includes(out.category) && !c.hardHandoff && !out.location_for_area
    && c.prop?.visit_method === "open" && c.prop.map_url && !sentBefore(String(c.prop.map_url)) && (!c.prop.status || c.prop.status === "available")
    && !texts.some((t) => /ما\s*(عاد[ت]?\s*)?متوفر|انباع|انحجز|تم\s*البيع|ابتاع/.test(t))
    && LOCATION_ASK.test(String(c.burstSaid || "")) && !/مكتب|بعيد|قريب|يبعد|مساف|كم\s*(كيلو|كم|دقيق)/.test(String(c.burstSaid || "")) && /(ارسل|أرسل|ابي|أبي|ابغى|ابغي|نبي|ممكن|وين|عط(ن|ي)|اعطني|تقدر|ارسلي|لو\s*سمحت|[؟?])/.test(String(c.burstSaid || ""))) {
    const ty = String(c.prop.type || "").toLowerCase();
    const noun = /villa|townhouse/.test(ty) ? "الفيلا" : ty === "apartment" || ty === "flat" ? "الشقة" : ty === "resthouse" ? "الاستراحة" : ty === "chalet" ? "الشاليه" : "البيت";
    const masc = ["البيت", "الشاليه", "العقار", "المحل"].includes(noun);
    texts = texts.filter((t) => !(t.length <= 200 && (LOCATION_HELD.test(t) || PROMISED_LOC.test(t) || VISIT_Q.test(t) || /متى\s*(يناسب|بتروح)|مفتوح/.test(t))));
    texts = [...texts.slice(0, 1), [masc ? `تفضل هذا الموقع، ${noun} مفتوح تقدر تشوفه على راحتك` : `تفضل هذا الموقع، ${noun} مفتوحة تقدر تشوفها على راحتك`,
      masc ? "متى ناوي تمر تشوفه ؟" : "متى ناوي تمر تشوفها ؟"].join("\n")];
    out.action = "send_location"; out.handoff_reason = null; out.no_location_visit = true; out.guard_open_location = true;
  }
  // R130: «برسلك الموقع» with nothing going out and nobody told to send it (no handoff) is a promise nobody keeps: it goes
  // (dry run on Sana's first message: a visit-coordination handoff also wrote «ان شاء الله برسلك الموقع»; the handoff stays so
  // Ahmed knows, the promise becomes the question, and her next «بعد شوي» or «وصلت» gets the location from the rule above)
  const coordHandoff = out.action === "handoff" && /^\s*(طلب\s*)?معاين[ةه]\s*تحتاج\s*تنسيق/.test(String(out.handoff_reason || ""));
  // R172 (aa25aa86, 4 Dec: a warehouse owner was asked «ارسل الموقع بالتحديد»; this guard read it as our promise, dropped it and
  // asked him «متى يناسبك تزور ؟», so he answered «ايوه وين ازور؟»): an owner offering his property is never asked to visit
  const offeringR172 = out.category === "seller" || out.category === "landlord" || !!out.owner_offer;
  if ((out.action === "none" || coordHandoff) && !offeringR172 && texts.some((t) => t.length <= 200 && PROMISED_LOC.test(t))) {
    texts = texts.filter((t) => !(t.length <= 200 && PROMISED_LOC.test(t)));
    // he asked for the location: the question tells him it goes as soon as he says when he goes (R11 still wants the time)
    if (LOCATION_ASK.test(String(c.burstSaid || ""))) texts = [...texts.filter((t) => !(t.length <= 200 && (VISIT_Q.test(t) || /متى\s*يناسب/.test(t)))), LOC_WHEN_Q];
    else if (!texts.some((t) => VISIT_Q.test(t) || /متى\s*يناسب/.test(t))) texts.push("متى يناسبك تزور ؟");
    out.guard_no_empty_promise = true;
  }
  // 007be129 «هذا هو» at the door, e06229f1 «أنا موجود حالياً في الفيلا. جالس أشوفها»: «وايش انطباعك بعد ما شفتها ؟» went to a
  // client who had only arrived. The opinion is asked once he has seen it; now he gets «حياك الله خذ راحتك».
  const OPINION_Q = /انطباع(ك|ج|كم)|كيف\s*(شفت|لقيت)(ها|ه|يها|يه)?|(ايش|وش)\s*ر[اأ]ي(ك|ج)\s*(فيها|فيه|بعد)/;
  const ARRIVING = /^\s*(هذا|هذي|هذه|هاذا)\s*(هو|هي)?\s*[.!]*\s*$|(^|\s)(وصلت|وصلنا|واصل|واصلين|واصله|واصلة|بدخل|ندخل|[اأ]دخل|تدخل|جالس\s*[اأ]شوف|موجود\s*(حالياً|حاليا|الحين)?\s*(جنب|عند|قدام|في)\s*(ال)?(فيلا|فل[ةه]|بيت|موقع))/;
  const SEEN_WORDS = /عجب|حلو|حلوه|ناسب|ما\s*ناسب|شفته|شفتها|شفناه|شفناها|خلصت|طلعت|زرت|غال(ي|يه)|صغير|ضيق|واسع|زين/;
  // (rows 930-969: «انا قريبه», then a photo and «هذا البيت» right after «الاستاذ احمد وصل وينتظرك هناك»: also an arrival)
  const lastOuts = c.history.filter((h: any) => h.direction === "outbound").slice(-3).map(body).join(" ");
  const arrivedAtOurs = (/^\s*(هذا|هذي|هذه)\s*(البيت|الفيلا|الفل[ةه])\s*$/.test(String(c.burstSaid || "").trim()) && /وصل|ينتظرك|مفتوح|تقدر\s*تشوف/.test(lastOuts))
    || /(^|\s)[اأ]نا\s*قريب(ه|ة)?(\s|$)/.test(String(c.burstSaid || ""));
  if (texts.some((t) => t.length <= 200 && OPINION_Q.test(t)) && (ARRIVING.test(String(c.burstSaid || "")) || arrivedAtOurs) && !SEEN_WORDS.test(String(c.burstSaid || "")) && out.action !== "handoff") {
    texts = texts.map((t) => (t.length <= 200 && OPINION_Q.test(t) ? t.replace(/\s*و?\s*(ايش|وش|كيف)?\s*(انطباع(ك|ج|كم)|ر[اأ]ي(ك|ج)|شفت(ها|ه)?|لقيت(ها|ه)?)[^؟?\n]*[؟?]?/g, "").trim() : t))
      .filter((t) => t.replace(/[^ء-ي]/g, "").length > 0);
    // (dry run on the branch, e06229f1 «إذا تأذن لي إني أدخل أشوف الفيلا»: he asked to go in, he is told the house is open)
    if (/[اأ]دخل/.test(String(c.burstSaid || "")) && c.prop?.visit_method === "open" && !texts.some((t) => /مفتوح/.test(t))) texts.push("البيت مفتوح تفضل");
    // decision 30 (Ahmed 18 Nov 2026: «حياك» is banned always): «حياك الله» is taken out, and a reply left with nothing but the
    // name question gets «تمام خذ راحتك» first
    texts = texts.map((t) => t.replace(/^\s*حياك(\s*الله)?\s*/, "").trim()).filter((t) => t.replace(/[^ء-ي]/g, "").length > 0);
    if (!texts.some((t) => !/^\s*و?اسمك\s*الكريم\s*؟?\s*$/.test(t) && t.replace(/[^ء-ي]/g, "").length > 2)) texts = ["تمام خذ راحتك", ...texts.filter((t) => /اسمك\s*الكريم/.test(t))];
    out.guard_arrived = true;
  }
  // rows 1201-1240: «عاينت الفيلا ؟» → «ايوا» got «وايش انطباعك عن الفيلا بعد ما شفتها ؟» and «متى يناسبك تزور ؟» together. Asking
  // what he thought of it means he saw it: the visit question goes.
  if (texts.some((t) => t.length <= 200 && OPINION_Q.test(t) && /بعد\s*ما\s*شفت|شفتها|شفته|زرت/.test(t)) && texts.some((t) => VISIT_Q.test(t))) {
    texts = texts.filter((t) => !(VISIT_Q.test(t) && !OPINION_Q.test(t))); out.guard_opinion_no_visit = true;
  }
  // rows 1241-1280 (and 1132): «بنسق معك لما تكون لي جيه هناك» got «تمام خذ راحتك» + «متى يناسبك تزور ؟». «خذ راحتك» leaves
  // the time to him: no visit question beside it.
  if (texts.some((t) => t.length <= 80 && /خذ(وا|ي)?\s*راحت(ك|كم|ج)/.test(t)) && texts.some((t) => VISIT_Q.test(t))) {
    texts = texts.filter((t) => !(VISIT_Q.test(t) && t.length <= 40)); out.guard_take_time = true;
  }
  // 4736075f: a video we could not read, then «السعر موجود في الفيديو اللي رسلته لك», then «انت ما تعرف تقرأ الرقم ؟؟»: the
  // same «اكتب لي السعر / المنطقة» went three times. Asked once; asked again, it goes to Ahmed with no reply (he can watch it).
  // rows 930-969: «اشوف الموقع اخي اذا ناسبني بزورها» about an ad picture nobody recognised got «تمام» alone. A location asked
  // for a property the agent cannot name gets the R23 question instead of a filler.
  const FILLER_ONLY = /^\s*(تمام|طيب|اوكي|ان\s*شاء\s*الله|حياك\s*الله)(\s*(خذ\s*راحتك|ان\s*شاء\s*الله))?\s*$/;
  if (out.action === "none" && ["buyer", "tenant"].includes(out.category) && !c.prop && !out.property_id && LOCATION_ASK.test(String(c.burstSaid || "")) && texts.length && texts.every((t) => FILLER_ONLY.test(t))) {
    texts = ["اكتب لي المنطقة او السعر اللي في الاعلان اذا ما عليك امر"]; out.guard_location_which = true;
  }
  // rows 1441-1480: a reel link nobody recognised got «وعليكم السلام ورحمة الله وبركاته / الحمدلله» and nothing else: the R23
  // question is added
  if (out.action === "none" && !c.prop && !out.property_id && /instagram\.com|facebook\.com|fb\.watch/.test(String(c.burstSaid || ""))
    && texts.length && texts.every((t) => /^[\s\n]*(وعليكم\s*السلام(\s*ورحمة\s*الله(\s*وبركاته)?)?|الحمد\s*لله|مرحبتين|تفضل)[\s\n]*((وعليكم\s*السلام[^\n]*|الحمد\s*لله|تفضل)[\s\n]*)*$/.test(t))) {
    texts = [...texts, "اكتب لي المنطقة او السعر اللي في الاعلان اذا ما عليك امر"]; out.guard_link_greeting_only = true;
  }
  const WHICH_ASK = /اكتب\s*(لي\s*)?(ال)?(رقم|سعر|منطق[ةه])|رابط\s*(ال)?(فيديو|اعلان|إعلان)|صور[ةه]\s*منه|احدد\s*العقار/;
  if (out.action === "none" && !c.prop && texts.some((t) => t.length <= 200 && WHICH_ASK.test(t))
    && c.history.slice(-8).some((h: any) => h.direction === "outbound" && WHICH_ASK.test(String(h.body || "")))) {
    texts = []; out.action = "handoff"; out.guard_which_twice = true;
    out.handoff_reason = `ما عرفنا: العميل أرسل العقار وما قدرنا نحدده وكتب «${String(c.burstSaid || "").replace(/\s+/g, " ").trim().slice(0, 120)}»`;
  }
  // R129 (28 Nov 2026, Ahmed's card): «كم تبعد من العاصمة» / «هل قريب هالموقع ؟» went to Ahmed with no reply (R41). A question
  // about the surroundings, not the property itself, gets the visit invitation instead. The office's own place is left out.
  const AREA_Q = /(كم\s*(تبعد|يبعد|بعيد[ةه]?|المساف[ةه])|(قريب[ةه]?|بعيد[ةه]?)\s*(من|عن|هالموقع|الموقع)|هل\s*(هو|هي)?\s*قريب|كم\s*دقيق)/;
  if (out.action === "handoff" && /^سؤال ما عندي جوابه:/.test(String(out.handoff_reason || "")) && AREA_Q.test(String(c.burstSaid || ""))
    && !/المكتب|مكتبكم/.test(String(c.burstSaid || "")) && ["buyer", "tenant", "broker"].includes(out.category)) {
    const visitTimeKnown = c.history.slice(-8).some((h: any) => h.direction === "outbound" && /اللوكيشن|maps\.|goo\.gl/.test(String(h.body || "")));
    // R134: a distance to Muscat / Al Maabilah / the airport / Barka centre is answered from the property's computed drive
    const said = String(c.burstSaid || "");
    const place = /المطار|مطار/.test(said) ? "مطار" : /بركاء/.test(said) && !/مسقط|العاصم[ةه]|المعبيل[ةه]/.test(said) ? "بركاء" : /مسقط|العاصم[ةه]|المعبيل[ةه]|السيب|الموالح|الخوض/.test(said) ? "المعبيلة" : "";
    const dist = place && (c.prop?.distances || []).find((d: any) => String(d.name).includes(place));
    const distLine = dist ? `تبعد عن ${dist.name} حوالي ${dist.km} كم يعني تقريباً ${dist.min} دقيقة بالسيارة` : "";
    texts = [...texts.filter((t) => !VISIT_Q.test(t)), distLine || "الافضل تشوف المنطقة بنفسك لما تزور عشان تتأكد اذا تناسبك", ...(visitTimeKnown ? [] : ["متى يناسبك تزور ؟"])];
    out.action = "none"; out.handoff_reason = null; out.guard_area_question = true; if (distLine) out.guard_distance = true;
  }
  // 247f8277 «بكم تعرض البيت للبيع ؟» as a first message was answered as an owner («ارسل تفاصيل البيت كاملة والسعر اللي في
  // بالك»). «بكم تعرضون / بكم معروض» is a buyer asking our price: he is asked which property, as for any unnamed one.
  const ASK_OUR_PRICE = /بكم\s*(تعرض(ون)?|معروض[هة]?|عارضين|تبيع(ون)?)\s*(ال)?(بيت|فيلا|فل[ةه]|شق[ةه]|[اأ]رض|منزل|عقار)/;
  // 23 Nov 2026 (Ahmed's note on 743468e3: «هذا يبحث عن منزل وليس مالك عقار»): «عارض بيت للبيع في حي عاصم كم مطلوب» (you show a house
  // … how much do you ask) was taken as an owner and opened an owner offer. «عارض / معروض … كم مطلوب / كم السعر» is the same buyer.
  const ASK_THEIR_AD = /(عارض(ين)?|معروض[هة]?|تعرض(ون)?)\s*(ال)?(بيت|فيلا|فل[ةه]|شق[ةه]|[اأ]رض|منزل|عقار)[^؟?\n]{0,60}?(كم|بكم)\s*(ال)?(مطلوب|سعر[ها]?|يطلب|تطلبون|تبيعون)/;
  if (out.action === "none" && out.category === "seller" && (ASK_OUR_PRICE.test(String(c.burstSaid || "")) || ASK_THEIR_AD.test(String(c.burstSaid || ""))) && !MY_OWN.test(recentIn)) {
    // (dry run on the branch: «الحمدلله التثمين تبيه للبنك…» rode along; only a line that is nothing but the greeting stays)
    texts = [...texts.filter((t) => /^\s*(وعليكم\s*السلام(\s*ورحمة\s*الله(\s*وبركاته)?)?|الحمد\s*لله|مرحبتين(\s*تفضل)?)\s*$/.test(t)), "ارسل لي رابط الفيديو او صورة منه عشان ارسلك التفاصيل والسعر بالضبط"];
    out.category = "buyer"; out.guard_our_price = true;
  }
  // dry run rows 701-740 (17 Nov), 2abc2e0b «فلة الرميس اللي ب59 الف» with no ad sent: «الفيلا اللي سألتي عنها انباعت» + «بس عندنا
  // فيلا ثانية في الرميس بـ 59 الف». She named the one we have (another 59 in Al Rumais was sold): the sold line goes.
  {
    // (live check after v91: «سألتِ» with a kasra slipped through; the diacritics are allowed)
    // (dry run, same day: «الفيلا اللي سألتي عنها في الرميس بـ59 الف انباعت»: words between «عنها» and «انباعت»)
    const SOLD_ASKED = /(اللي\s*)?(سألت|سألتي|سألتو|سألتوا)[ً-ْ]*\s*عنها[^\n]{0,40}?(انباعت|ما\s*متوفر[هة]?(\s*حالي\S*)?)/;
    const west = String(c.burstSaid || "").replace(/[٠-٩]/g, (d: string) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
    const n = Number((west.match(/([0-9]{2,3})\s*(ال|أل|ا)?ف/) || [])[1] || 0);
    const said = areaKey(c.burstSaid);
    const adSent = inbound.slice(-6).some((h: any) => /instagram\.com|facebook\.com|fb\.watch/.test(body(h)) || ["image", "video"].includes(String(h.message_type || "")));
    const named = n && !adSent ? (c.available || []).find((p: any) => servesBranch(c.route, p.branch_key) && Math.round(Number(p.price || 0) / 1000) === n
      && areaKey(p.area).split(" ").some((w: string) => w.length > 2 && said.includes(w))) : null;
    if (named && texts.some((t) => t.length <= 250 && SOLD_ASKED.test(t))) {
      texts = texts.map((t) => (t.length <= 250 && SOLD_ASKED.test(t) ? t.split("\n").filter((l) => !SOLD_ASKED.test(l)).join("\n").trim() : t)).filter(Boolean)
        .map((t) => t.replace(/^(\s*)بس\s+عندنا/, "$1عندنا").replace(/(فيلا|فل[ةه]|بيت|شق[ةه])\s+ثاني[ةه]/, "$1"));
      // (and when what is left offers another area, the one she named is sent instead)
      const namedBase = areaKey(named.area).replace(/^(ولايه\s+)?(بركاء|مسقط)\s+/, "");
      if (!texts.some((t) => areaKey(t).includes(namedBase)) && named.marketing && !/تم\s*البيع|sold\s*out|نبارك\s*للشاري/i.test(String(named.marketing))) {
        texts = [String(named.marketing), "متى يناسبك تزور ؟"];
      }
      out.property_id = named.id; out.guard_named_price_available = true;
    }
  }
  // same rows (5d29…, Al Khoud 7): «اول ما يتوفر بتواصل معك» and then «بس عندنا بيت في الحيل الجنوبية…»: with something offered
  // the waiting-list line is taken out.
  if (texts.some((t) => /(^|\n)\s*بس\s*عندنا/.test(t)) && texts.some((t) => /اول\s*ما\s*يتوفر\s*بتواصل\s*معك/.test(t))) {
    texts = texts.map((t) => t.split("\n").filter((l) => !/^\s*اول\s*ما\s*يتوفر\s*بتواصل\s*معك\s*$/.test(l)).join("\n").trim()).filter(Boolean);
    out.guard_wait_and_offer = true;
  }
  // dry run rows 817-852 (17 Nov): «بروم» got «اكتب لي طلبك» and «ممكن لبرووم» got «تقصد البرومبت ولا عرض عقاري ؟». A short
  // message asking for the «برو…م» is the salary video's prompt (brain: «برو» / «برومت» = البرومبت): the fixed line answers it.
  {
    const said = String(c.burstSaid || "").replace(/\s+/g, " ").trim();
    const PROMPT_LINE = "ارسل على الفيديو نفسه في الانستجرام وراح يوصلك البرومبت";
    // (rows 853-892: «ماذا اقوول لشات جي بي تي» as a first message got no reply; asked once, before the line went in this chat)
    const askGpt = said.length <= 60 && /شات\s*جي\s*بي\s*تي|جي\s*بي\s*تي|chat\s*gpt/i.test(said) && !sentBefore(PROMPT_LINE);
    if (((said.length <= 50 && /(^|\s|ل)(ال)?بر+و+م+(ت|بت|يت)?(\s|$|[؟?.!])/.test(said)) || askGpt) && ["none", "handoff"].includes(out.action) && !c.hardHandoff && !texts.includes(PROMPT_LINE)) {
      texts = [...texts.filter((t) => /^\s*(وعليكم\s*السلام(\s*ورحمة\s*الله(\s*وبركاته)?)?|مرحبتين)\s*$/.test(t)), PROMPT_LINE];
      out.action = "none"; out.handoff_reason = null; out.guard_prompt_word = true;
    }
  }
  // dry run rows 1161-1200 (and 914, 1058): an owner the office already sent to the other number («تواصل على هذا الرقم» + the
  // contact card) answered «طيب», and got «عقارك تتابعه معنا على رقم مسقط…» again. A bare acknowledgement after that gets nothing.
  {
    const ACK_ONLY = /^\s*(طيب|تمام|اوك|اوكي|ok|okay|زين|ابشر|ان\s*شاء\s*الله|إن\s*شاء\s*الله|ان\s*شاءالله)\s*[.!]*\s*$/i;
    const REDIRECT = /تتابعه\s*معنا\s*على\s*رقم|هذا\s*الرقم\s*خاص|تتابعها\s*معنا\s*على\s*رقم/;
    // (only the office's own pointer: the contact card or «تواصل على هذا الرقم»; after the agent's own line R48 decides)
    const pointed = c.history.some((h: any) => h.direction === "outbound" && (String(h.message_type || "") === "contacts" || /\[contacts\]|تواصل\s*على\s*(هذا|هال)\s*الرقم/.test(String(h.body || ""))));
    if (ACK_ONLY.test(String(c.burstSaid || "")) && texts.length && texts.every((t) => REDIRECT.test(t)) && pointed) { texts = []; out.guard_ack_after_redirect = true; }
  }
  // rows 1361-1400 (and 900, 970): a tenant asking for a house in Salalah («بيوت ارضي للايجار في صلاله») or Ibri got «حالياً ما
  // متوفر… اول ما يتوفر بتواصل معك», a promise for a place the office does not work in (R56). He gets R56's line instead.
  {
    const FAR = /(^|\s|في|ف|ب)(صلال[هة]|ظفار|صحار|صحم|السويق|الخابور[هة]|شناص|لوى|البريمي|نزوى|بهلاء|ازكي|إزكي|سمائل|عبري|الرستاق|ابراء|إبراء|المضيبي|جعلان|الدقم|مسندم|خصب|بدي[ةه]|الغابي|الكامل|جعلان|صور\s+العفي)|(في|ولاي[ةه]|مدين[ةه])\s+صور(\s|$|[؟?])|\b(bidiy+a?h?|bidiya|al\s*ghabi|salalah|sohar|nizwa|ibri|sur|buraimi|duqm|rustaq|ibra)\b/i;
    const OURS = /مسقط|بركاء|بركا(\s|$)|المعبيل|السيب|بوشر|الخوض|العامرات|الموالح|الحيل|العذيب|الغبر|القرم|الانصب|الأنصب|الرميس|الصومحان|الشخاخيط|المنوم/;
    const said = String(c.burstSaid || "");
    // R125 (reply audit 24 Nov, Ansila 61597a60: «a room in muscut bidiya» got a Sultan Qaboos City flat in English): Bidiya and
    // the English names count, and an English client gets the same line in English, whatever the model offered
    const en = !/[؀-ۿ]/.test(said);
    if (["buyer", "tenant"].includes(out.category) && out.action === "none" && FAR.test(said) && !OURS.test(said) && (en || texts.some((t) => /اول\s*ما\s*يتوفر|ما\s*متوفر/.test(t)))) {
      texts = en ? ["Sorry, we currently work in Muscat and Barka only"] : [...texts.filter((t) => /^\s*(وعليكم\s*السلام(\s*ورحمة\s*الله(\s*وبركاته)?)?|مرحبتين)\s*$/.test(t)), "نعتذر منك احنا حالياً نشتغل في مسقط وبركاء فقط"];
      out.guard_far_request = true;
    }
  }
  // R115 (dry run of 799202aa on the branch, one run of three): the yes to «… انحجزت ⏎ تحب تشوف خيارات ثانية ؟» got only
  // «حاليا ما عندنا فيلا متوفره في الرميس ⏎ اول ما يتوفر بتواصل معك». A reply that offers nothing gets the nearest home instead.
  if (out.action === "none" && out.category === "buyer" && !c.visitedProp && texts.length
    && !/^\s*(لا|لاا|ما\s*(ابي|أبي|اريد|أريد|ابغى)|مب|مو|مشكور|شكرا)/.test(String(c.burstSaid || ""))
    // (live check of v103: «حالياً ما متوفر … ⏎ اول ما يتوفر بتواصل معك ⏎ متى يناسبك تزور ؟»: a visit question with nothing to visit
    // does not stop it)
    && texts.some((t) => !VISIT_Q.test(t)) && texts.filter((t) => !VISIT_Q.test(t)).every((t) => /ما\s*(عندنا|متوفر|في)|اول\s*ما\s*يتوفر|بتواصل\s*معك/.test(t))) {
    const alt = soldNoticeYes(out, c);
    if (alt) { texts = alt; out.guard_sold_yes_nothing = true; }
  }
  // R116 (reply audit 19 Nov, Ahmed chose «متى يناسبك تزور ؟» then «اسمك الكريم ؟»; c53c9aee and four more): an offer with no
  // question left the client with nothing to answer («ارسلي اشوف» got the ad of the Al Sawmhan villa only, 799202aa). An available
  // home offered to a buyer who has not seen it gets its reel (when not sent in this chat) and the visit question.
  // (dry run on the branch: the model now asked the visit question itself but left the reel out; the reel goes with the ad
  // before the last question either way)
  if (out.action === "none" && out.category === "buyer" && c.prop && (!c.prop.status || c.prop.status === "available") && !c.visitedProp && !out.viewing_date
    && texts.some((t) => t.length > 120 && !/^https?:/.test(t))) {
    const vcode = c.prop.video ? (String(c.prop.video).match(IG_CODE) || [])[1] || String(c.prop.video) : "";
    const hasQ = texts.some((t) => /[؟?]/.test(t));
    if (vcode && !sentBefore(vcode) && !texts.some((t) => t.includes(vcode))) {
      if (hasQ && /[؟?]\s*$/.test(texts[texts.length - 1])) texts.splice(texts.length - 1, 0, String(c.prop.video)); else texts.push(String(c.prop.video));
      out.guard_offer_question = true;
    }
    if (!hasQ) { texts.push("متى يناسبك تزور ؟"); out.guard_offer_question = true; }
  }
  // R22 (reply audit 22 Nov, اسماء الهنائي 35bb3ae0): «بـ60 الف ما عندنا … الصراحة» + «اقرب شي … بـ69 الف» with no question left her
  // nothing to answer; the nearest home above the budget ends with «تقدر تزيد شوي ؟» (Azza 4b7e6a19 got it right the next day)
  if (out.action === "none" && out.category === "buyer" && texts.length && !texts.some((t) => /[؟?]/.test(t))
    && texts.some((t) => t.length <= 250 && /ما\s*عندنا/.test(t) && /\d/.test(t)) && texts.some((t) => /(اقرب|أقرب)\s*شي/.test(t))) {
    texts.push("تقدر تزيد شوي ؟"); out.guard_budget_question = true;
  }
  // R45 (reply audit 22 Nov, احمد الشريف d4d12e25): the invitation «الافضل نرتب لك اجتماع …» always ends with «يناسبك ؟»
  if (texts.some((t) => t.length <= 300 && /(نرتب|نرتبلك|نسوي|نحدد)\s*(لك|لكم|لج)?\s*اجتماع/.test(t)) && !texts.some((t) => /[؟?]/.test(t))) { texts.push("يناسبك ؟"); out.guard_invite_question = true; }
  // brain «إذا سأل عن الحال: "الحمدلله" وكمل» (reply audit 22 Nov, Azza 4b7e6a19: «كيف الحال ؟» got no answer)
  if (texts.length && /(^|[\s.!،,])(كيف\s*(ال)?حال(ك|كم|ج)?|كيفك|كيفكم|شلونك|شلونكم|علومك|علومكم)\s*[؟?]?(?=$|[\s.!،,])/.test(String(c.burstSaid || "")) && !texts.some((t) => /الحمد\s*لله|الحمدالله/.test(t))) {
    // on the first line of the reply (inside the same message), never a message of its own: the reply keeps at most 3 and the
    // trimming below dropped the offer line for it (live check of v106, Azza 4b7e6a19)
    const i = /^\s*وعليكم\s*السلام/.test(texts[0]) && texts.length > 1 ? 1 : 0;
    texts[i] = i === 0 && /^\s*وعليكم\s*السلام/.test(texts[0]) ? `${texts[0]}\nالحمدلله` : `الحمدلله\n${texts[i]}`; out.guard_how_are_you = true;
  }
  // R127 (reply audit 26 Nov, معتصم e878fa6e: «انتو عندكم كيف اغلبية السعار» got «حالياً ما عندنا … عشان احدد لك متوسط الاسعار»):
  // a general question about market prices has no written answer (R67 / R41): no reply, it goes to Ahmed
  if (out.action === "none" && !c.hardHandoff && /(اغلبي[ةه]|غالبي[ةه]|متوسط|معدل|عموم)\s*(ال)?(اسعار|أسعار|سعار)|(ال)?(اسعار|أسعار)\s*(كيف|عموما|في\s*السوق)|(كيف|شو|ايش|وش)\s*(ال)?(اسعار|أسعار|سعار)\s*(ال)?(حين|حالي|السوق|عندكم)?\s*[؟?]?\s*$/.test(String(c.burstSaid || ""))
    && !texts.some((t) => /\d/.test(t))) {
    texts = []; out.action = "handoff"; out.handoff_reason = `سؤال ما عندي جوابه: سؤال عام عن الاسعار «${String(c.burstSaid || "").replace(/\s+/g, " ").trim().slice(0, 100)}»`;
    out.guard_market_price = true;
  }
  // R120 (reply audit 23 Nov, 8930e472): an investor who asked for videos or ads of the project gets its reel before the invitation
  if (c.projectReel && out.category === "investor" && out.action === "none" && PROJECT_MEDIA_ASK.test(String(c.burstSaid || "")) && !texts.some((t) => /instagram\.com/.test(t))) {
    // (inside the first message, not one of its own: the reply keeps at most 3, and «يناسبك ؟» was the one trimmed in the dry run)
    const reelLine = "هذا فيديو عن المشروع\n" + String(c.projectReel);
    texts = texts.length ? [reelLine + "\n" + texts[0], ...texts.slice(1)] : [reelLine]; out.guard_project_reel = true;
  }
  // R122 (reply audit 23 Nov, سلطان الجابري 63d66ac1): «اقرب شقة عندنا … بـ250 ريال» to a tenant who said 150 ended with no question.
  // A nearest offer with nothing to answer gets «تقدر تزيد شوي ؟» when his budget was named, else «تناسبك ؟».
  if (out.action === "none" && ["tenant", "buyer"].includes(out.category) && texts.some((t) => /(^|\n)\s*اقرب\s*(شي|شق[ةه]|فيل[اه]|فل[ةه]|بيت|خيار)/.test(t))
    && !texts.some((t) => /[؟?]/.test(t))) {
    texts.push(texts.some((t) => /بحدود|في\s*حدود/.test(t)) ? "تقدر تزيد شوي ؟" : "تناسبك ؟"); out.guard_nearest_question = true;
  }
  // R123 (reply audit 24 Nov, SGhulam a31871de: «If under construction then how can we view it ?» went to Ahmed as unknown): how to
  // see a property whose visit method is «open» is answered from it
  if (out.action === "handoff" && UNKNOWN_Q.test(String(out.handoff_reason || "")) && c.prop && c.prop.visit_method === "open" && !c.hardHandoff
    && /how\s*(can|do|could)\s*(we|i)\s*(view|see|visit|check)|كيف\s*(ن|ا|أ)?(شوف|عاين|زور)|طريق[ةه]\s*(الزيار[ةه]|المعاين[ةه])/i.test(String(c.burstSaid || ""))) {
    const en = !/[؀-ۿ]/.test(String(c.burstSaid || ""));
    texts = en ? ["The house is open, you can visit it anytime", "When would you like to visit?"] : ["البيت مفتوح تقدر تشوفه على راحتك", "متى يناسبك تزور ؟"];
    out.action = "none"; out.handoff_reason = null; out.guard_view_open = true;
  }
  // R140 (Ahmed 30 Nov 2026: «بالليل ما تخليهم يزوروا، بالليل أفضل الفترة النهارية، يعني يقولهم الزيارة من الساعة كذا للساعة كذا …
  // إلا إذا كنا شايفين يعني زبون جاد»; بني جابر wrote at 9:52 PM «أنا الحين قريب الفيلا»): a visit after Maghrib gets no location
  // and no booking. He is told visits are by day and asked for a day time instead. Not for a client who already visited one of
  // our properties (a recorded visit: a serious buyer), not where the owner arranges the visit himself (R77),
  // not for the R74 area location.
  {
    const NIGHT_WORD = /(^|[^ء-ي])(الليل[ةه]?|بالليل|في\s*الليل|ليلا|ليلاً|(ال|بال|بعد\s*ال|بعد\s*)?(عشا|عشاء|مغرب)|بعد\s*صلا[ةه]\s*(المغرب|العشا|العشاء))(?![ء-ي])/;
    const NOW_WORD = /(^|\s)(الحين|ال[اآ]ن|ذلحين|هالحين|تو|طالع|جاي|واصل|وصلت|وصلنا|اليوم|الليل[ةه])(?=\s|$|[؟?!.,،])|في\s*الطريق|قريب\s*(من\s*)?(ال)?(ف|ڤ)يل|عند\s*(ال)?(ف|ڤ)يل/;
    const OTHER_DAY = /بكر|باكر|باجر|السبت|ال[اأ]حد|ال[اإ]ثنين|الثلاثاء|ال[اأ]ربعاء|الخميس|الجمع[ةه]|الجاي|يوم\s*[0-9٠-٩]/;
    const DAY_PART = /(^|[^ء-ي])(ال|بال)?(صبح|صباح|ضحى|ظهر|عصر)(?![ء-ي])/;
    const LOC_ASK_ONLY = /(ارسل|ارسلي|ابي|أبي|ممكن|عطني|عطيني)\s*(لي\s*)?(ال)?(موقع|لوكيشن|اللوكيشن)/;
    // (the caller passes Oman's clock as c.nowHM «HH:MM»; without it only the words and the visit time count)
    const hm = typeof c.nowHM === "string" ? c.nowHM : "";
    const nightClock = (t: string) => /^\d{2}:\d{2}/.test(t) && (t.slice(0, 5) >= "17:30" || t.slice(0, 5) < "06:00");
    const dayClock = (t: string) => /^\d{2}:\d{2}/.test(t) && !nightClock(t);
    // only what he wrote since our last message (the review: an older «الليلة» kept blocking his «باكر الصبح» answer to our own
    // day question); «قبل المغرب» is the day window itself
    const said140 = String(c.burstSaid || "").replace(/قبل\s*(صلا[ةه]\s*)?(ال)?(مغرب|ليل|عشا|عشاء)/g, " ");
    const todayM = c.todayM || "";
    const notToday = !!out.viewing_date && !!todayM && out.viewing_date !== todayM;
    const placeAction = ["send_location", "send_lockbox"].includes(out.action);
    // (only a recorded visit counts: the model's own «strong» was given to nearly every buyer in the dry run of 30 Nov)
    const serious = c.visitedSome === true || c.visitedProp === true;
    const dayAsked = DAY_PART.test(said140) || dayClock(String(out.viewing_time || ""));
    const atNight = !dayAsked && (nightClock(String(out.viewing_time || "")) || NIGHT_WORD.test(said140)
      || (nightClock(hm) && NOW_WORD.test(said140) && !OTHER_DAY.test(said140) && !notToday && !(LOC_ASK_ONLY.test(said140) && !/قريب|وصلت|وصلنا|عند|واقف/.test(said140))));
    // (the model may also «confirm» the night visit in words with no location: «تقدر تشوفها اليوم الساعة 8»)
    const nightOk = out.action === "none" && ["buyer", "tenant"].includes(out.category)
      && texts.some((t) => t.length <= 250 && /مفتوح|تقدر\s*ت?شوف|تشوفو?ن?ها|الموقع/.test(t) && !/النهار|الصبح|بكر|باكر/.test(t));
    if ((placeAction || nightOk) && atNight && !serious && !out.location_for_area && c.prop?.visit_method !== "owner_lives" && !c.hardHandoff) {
      const VISIT_LINE = /مفتوح|تشوف|الموقع|لوكيشن|تفضل|الساع[ةه]|متى\s*يناسبك|يناسبك|https?:\/\//;
      texts = texts.filter((t) => !(t.length <= 250 && VISIT_LINE.test(t)));
      const noun = c.prop?.type === "villa" || !c.prop?.type ? "الفيلا" : c.prop?.type === "apartment" ? "الشقة" : "العقار";
      texts.push(`الزيارات تكون بالنهار من 8 الصبح لين 5 العصر، عشان تشوف ${noun} زين في الضوء`);
      // (said in the morning about tonight: this afternoon is still open)
      texts.push(hm && hm < "15:00" ? "يناسبك اليوم العصر ولا باكر الصبح ؟" : "يناسبك باكر الصبح ولا العصر ؟");
      out.action = "none"; out.viewing_date = null; out.viewing_time = null; out.guard_r140_day_visit = true;
      out.guard_hour_asked = undefined; out.guard_period_hour = undefined;
    }
  }
  // R116: «اسمك الكريم ؟ ومتى يناسبك تزور ؟» in one line: the other question first, the name question last on its own line
  {
    let moved = false;
    texts = texts.map((t) => t.split("\n").map((l) => {
      const m = l.match(/^\s*اسمك\s*الكريم\s*؟\s*و\s*(\S.*[؟?])\s*$/);
      if (!m) return l;
      moved = true; return m[1].trim();
    }).join("\n"));
    if (moved) {
      texts = texts.map((t) => t.split("\n").filter((l) => !/^\s*اسمك\s*الكريم\s*؟\s*$/.test(l)).join("\n")).filter((t) => t.trim());
      texts.push("اسمك الكريم ؟");
      out.guard_name_after_q = true;
    }
  }
  const NAME_LINE = /^\s*اسمك\s*الكريم\s*؟\s*$/;
  for (let i = 0; i < texts.length - 1; i++) {
    const ls = texts[i].split("\n");
    if (ls.length > 1 && ls.some((l) => NAME_LINE.test(l))) {
      texts[i] = ls.filter((l) => !NAME_LINE.test(l)).join("\n");
      if (!texts.some((t) => /اسمك\s*الكريم/.test(t))) {
        if (/؟\s*$/.test(texts[texts.length - 1])) texts.splice(texts.length - 1, 0, "اسمك الكريم ؟"); else texts.push("اسمك الكريم ؟");
      }
      out.guard_name_last = true;
    }
  }
  return texts;
}
const DEPOSIT_SAID = /عربون|مقدم\s*حجز|(ا|أ|ن)حجز\s*(ال)?(فيلا|فل[ةه]|بيت|شق[ةه]|منزل|عقار|[اأ]رض)|لحجز\s*(ال)?(فيلا|فل[ةه]|بيت|شق[ةه]|منزل|عقار|[اأ]رض)/;
// R40 (Ahmed 12 Nov): people the office never answers; the chat leaves «العقل موقوف عندهم» for the ignored list
const IGNORE_LABEL: Record<string, string> = { job: "طالب وظيفة", broker_signup: "يبي يتسجل وسيط عندنا", foreign_broker: "وسيط أو شركة من برا عمان", bank: "موظف بنك يعرض تعاون", service: "يعرض خدمة", contest: "يسأل عن مسابقة", stranger: "رسالة مشبوهة من رقم غريب", not_real_estate: "غريب يطلب شي مو عقاري (مساعدة، تبرع)" };
// Ahmed's strict rule (6 Nov): never promise the customer a reply ("بشوف وارد عليك"). Silence is better than a promise nobody keeps.
// R12 (9 Nov, in code 10 Nov): first-person call promises too ("بتصل عليك", "بكلمك"). The one allowed sentence is R12's third-person
// "اول ما يفضى يتصل فيك", which none of these match; "اول ما يتوفر بتواصل معك" is not a call promise and stays.
const PROMISE_RE = /(بشوف|بأشوف|اشوف|أشوف|بتأكد|باتأكد|أتأكد|اتأكد|بأكد|باكد|أأكد|اأكد|بنسق|براجع|بسأل|بنشوف)[^\n]{0,40}(وارد|و ارد|وبرد|وأرد|وارجع|وبرجع|ونرد|ونرجع)\s*(لك|عليك|عليج|عليكم)|(برد|بارد|برجع|بنرد|بنرجع|بيرد)\s*(لك|عليك|عليج|عليكم)\s*(بعدين|بعد شوي|قريب)?\s*$|(بتصل|باتصل|بأتصل)\s*(عليك|عليج|عليكم|فيك|فيج|فيكم)|بكلمك|بكلمج|بكلمكم|(ا|أ)تصل\s*(عليك|عليج|عليكم)|بتواصل\s*(معك|معج|معكم)\s*بالاتصال/;
const CALL_PROMISE_RE = /(بتصل|باتصل|بأتصل)\s*(عليك|عليج|عليكم|فيك|فيج|فيكم)|بكلمك|بكلمج|بكلمكم|(ا|أ)تصل\s*(عليك|عليج|عليكم)|بتواصل\s*(معك|معج|معكم)\s*بالاتصال/;
// R1 (Ahmed 8 Nov, docs/agent-rules.md): once a person from the office types in a chat, the agent stays out until Ahmed
// hands it back from the inbox. Decided in SQL by crm_chat_hold() so the agent, follow-ups and inbox agree.
// R2: no negotiation before the customer has visited that property: the agent books the visit instead.
const NEGOTIATION_HANDOFF = /^\s*(تفاوض|مشتري جاد)\s*:/;
// R15: a name that starts with «أم» / «ام» (Umm Rakan) is a woman
const FEMALE_KUNYA_RE = /(^|[\s|،,(])(أم|ام|إم)\s+[ء-ي]{2,}/;
// the same name typed in Latin letters («Om Muhsen», «Umm Ali»). «Om» is also an Indian man's name (Om Prakash), so the
// Latin form only counts when the customer writes to us in Arabic.
const FEMALE_KUNYA_LATIN_RE = /(^|[\s|,(])(umm|um|oum|omm|om)[\s_.-]+[a-z]{3,}/i;
// R15b (30 Nov 2026, 79475900: WhatsApp name «Um AyA», he wrote «محسن الجابري» and got «الفيلا مفتوحه تقدرين تشوفينها»):
// a man's name the client typed himself beats the WhatsApp «أم ...». Only clear male first names count.
const MALE_FIRST_NAMES = new Set(("محمد احمد أحمد علي محسن محمود حمود حمد سالم سليم سعيد سعد خالد خليفه خلفان سلمان سليمان حمزه عمار عمر عثمان " +
  "يوسف يعقوب ابراهيم إبراهيم اسماعيل إسماعيل اسحاق موسى عيسى يحيى زكريا ناصر منصور منذر هلال بلال طلال جمال كمال فيصل فهد ماجد " +
  "راشد رشيد حمدان سيف سعود مسعود مبارك هيثم هشام وليد خميس جمعه سلطان عزان عزيز عبدالله عبدالرحمن عبدالعزيز عبدالهادي عبدالمجيد " +
  "عبدالكريم عبدالرحيم عبدالحميد عبدالملك عبدالسلام عبدالوهاب عبدالحكيم مازن ياسر ياسين انور أنور اكبر أكبر اصيل أصيل حلمي عرفات " +
  "مرتضى صالح طالب غالب حسن حسين حسام زاهر زايد زياد مهند مالك نبيل نايف نواف بدر قيس مصطفى مرهون اسعد أسعد نزار ثاني " +
  "حارث حمير شهاب صقر عادل عامر عوض فايز فراس قاسم كريم لؤي مجدي مروان معاذ مهدي نادر هاني هود وائل وسام يونس ادريس إدريس").split(/\s+/).filter(Boolean));
export function maleStatedName(name: unknown): boolean {
  const n = String(name || "").replace(/[ً-ْـ]/g, "").replace(/ة/g, "ه").trim();
  if (!n || /^(ام|أم|إم)\s/.test(n)) return false;
  const first = n.replace(/^((م|د)\s*[/.]\s*|(المهندس|الدكتور|المهندسه|الدكتوره)\s+)/, "").split(/\s+/)[0] || "";
  if (/^(ابو|أبو|بو)$/.test(first) && n.split(/\s+/).length > 1) return true;
  if (/^(ابو|أبو)[ء-ي]{2,}/.test(first)) return true;
  if (/^عبد/.test(first) && (first.length >= 6 || (first === "عبد" && n.split(/\s+/).length > 1))) return true;
  return MALE_FIRST_NAMES.has(first) || MALE_FIRST_NAMES.has(first.replace(/ه$/, "ة").replace(/ة/g, "ه"));
}
// the feminine verb forms the brain uses for a woman, turned back to the masculine (only whole words)
const MASC_FIX: [RegExp, string][] = [
  [/تقدرين/g, "تقدر"], [/تشوفينها/g, "تشوفها"], [/تشوفينه/g, "تشوفه"], [/تشوفين/g, "تشوف"], [/تزورين/g, "تزور"], [/تحبين/g, "تحب"],
  [/تبين(?!\s*(أن|ان|لي|لنا))/g, "تبي"], [/تبغين/g, "تبغى"], [/تبحثين/g, "تبحث"], [/تريدين/g, "تريد"], [/تمرين/g, "تمر"], [/تجين/g, "تجي"],
  [/تعرفين/g, "تعرف"], [/تفضلين/g, "تفضل"], [/ارسلي/g, "ارسل"], [/أرسلي/g, "أرسل"], [/اكتبي/g, "اكتب"], [/خذي\s+راحتك/g, "خذ راحتك"],
  [/تشرفنا\s+فيكِ/g, "تشرفنا فيك"], [/حياكِ/g, "حياك"],
];
export function mascGuard(out: any, statedName: unknown) {
  if (!maleStatedName(statedName)) return out;
  let changed = false;
  out.reply_messages = (out.reply_messages || []).map((x: any) => {
    let y = String(x || "");
    for (const [re, to] of MASC_FIX) y = y.replace(new RegExp(`(^|[^ء-ي])(${re.source})(?=$|[^ء-ي])`, "g"), (_m: string, a: string) => a + to);
    if (y !== x) changed = true;
    return y;
  });
  if (changed) out.final_guard = [...new Set([...(out.final_guard || []), "masc_name"])];
  return out;
}
// R17 (dry run 10 Nov): a residency line must not promise it («الإقامة الدائمة ما لها سعر محدد ومضمونة بمجرد شراء العقار»).
// A line about work rights («ما تعطي حق العمل تلقائياً») is the allowed knowledge line and stays.
const RESIDENCY_WORD_RE = /(إقام|اقام)(ة|ه)/;
const RESIDENCY_PROMISE_RE = /مضمون|نضمن|يضمن\s*لك|تضمن\s*لك|تلقائي|بمجرد|ما\s*(لها|له)\s*سعر|100\s*%/;
const RESIDENCY_WORK_RE = /حق\s*العمل|الشغل|وزارة\s*العمل|تشتغل/;
const promisesResidency = (t: string) => RESIDENCY_WORD_RE.test(t) && RESIDENCY_PROMISE_RE.test(t) && !RESIDENCY_WORK_RE.test(t);
// R17: a residency answer that opens with a denial («ما في عقار يضمن إقامة», «ما في إقامة», «ما في قيمة عقار تضمن...»)
const NEG_RESIDENCY_RE = /^\s*(ما\s*(في|فيه)\s*(عقار|قيمة|شي)[^\n]{0,30}(يضمن|تضمن|يعطي|تعطي)[^\n]{0,20}(إقامة|اقامة)|ما\s*(في|فيه)\s*(إقامة|اقامة)|(لا\s*يوجد|ما\s*عندنا)\s*(عقار)?[^\n]{0,20}(يضمن|تضمن)[^\n]{0,20}(إقامة|اقامة))/;
const SAID_VISITED = /(?<!(?:ما|مب|مو|لسا|لسه|بعدني|بعدنا)\s{0,2})(مشيت شفت|مريت عليه|مريت عليها|زرت|زرنا|زرناه|زرناها|عاينت|عاينا|شفت البيت|شفت الفيلا|شفنا البيت|شفنا الفيلا|شفناه|شفناها|رحت شفت|رحنا شفنا|دخلت البيت|دخلنا|(?:[اأ]نا|احنا|الحين|حالي[اًا]*)\s*(?:عند|عنده|عندها|داخل|قدام)\s*(?:ال)?(?:بيت|فيلا|ڤيلا|فل[ةه]))/;
// (R132: 99685443 «الحين انا عنده البيت» then «طيب السعر كم اخرك» was told «شوف العقار أول»: standing at the house counts as seen)
// R16 (9 Nov): our after-visit question («كيف لقيت…» / «قدرت تشوفه ؟» / «قدرتي تشوفينه ؟»), not a question about a video or photos
const AFTER_VISIT_Q = /كيف\s*لقي|كيف\s*شفت|قدرت[يوا]*\s*تشوف/;
// R29 (Ahmed 11 Nov): «مبروك» only when the customer says they bought, reserved or paid. «ايوه لقيناها الفيلا» after our
// after-visit question means they found the place, not that they bought (Umm Mawadda got «مبروك الله يبارك لك 🌷»).
const CONGRATS_RE = /مبروك|مبارك\s*عليك|يبارك\s*لك/;
const BOUGHT_RE = /(اشتري|اشترينا|اشتريت|شرينا|شريت|حجزنا|حجزت|دفعنا|دفعت|عربون|تم\s*البيع|استلمنا|وقعنا|وقعت|سجلنا|تزوج|عرس|مولود|نجح|تخرج|توظف)/;
// R71 (Ahmed 14 Nov 2026, notes 6793c909 / 7c28d6ca / 41e2db0a: «دام إنه الشخص حجز عقاره وباركنا له… فما يحتاج إن نرد عليه»):
// a client told us she booked or bought, we congratulated her, and her answer is only closing words («الله يبارك فيك», «شكراً»,
// 🌷): no reply and no draft (this changes R49 here only), her active requests close (search_stopped) and nothing follows her.
const BOOKED_RE = /(اشترينا|اشتريت|شرينا|شريت|حجزنا|حجزت|دفعنا|دفعت|عربون|استلمنا|وقعنا|وقعت|تم\s*البيع|تم\s*الحجز)/;
const CLOSING_WORDS = /(الله\s*)?(يبارك|بارك)(\s*الله)?(\s*(فيك|فيكي|فيكم|فيج|بك|بكم))?|شكرا|شكراً|جزيلا|جزيلاً|مشكور(ين|ه|ة)?|تسلم(ون|ين)?|(الله\s*)?يسلمك|يعطيك\s*العافي[هة]|جزا(ك|كم)?\s*الله\s*خير(ا|اً)?|[اآ]مين|(الله\s*)?يحفظك|ما\s*قصرت(وا)?|الحمد\s*لله|ولله\s*الحمد|خلاص|تمام|اوكي|ok|thanks|thank\s*you|وياك(م)?|حياك(م)?(\s*الله)?|ان\s*شاء\s*الله|الله\s*يسعدك|يعطيك\s*الصح[هة]/gi;
function closingOnly(h: any) {
  if (["reaction", "sticker"].includes(String(h.message_type || ""))) return true;
  const s = `${h.body || ""} ${h.transcript || ""}`;
  if (/[؟?]/.test(s)) return false;
  return !s.replace(CLOSING_WORDS, " ").replace(/[^ء-يA-Za-z]+/g, "");
}
// R49 by code (15 Nov 2026): the client's words are thanks and nothing else (greeting and filler words aside)
// (rows 1321-1360: «جزا الله خيرا» got «تفضل»)
const THANKS_WORD = /شكر|مشكور|تسلم|يسلمو|يعطيك\s*العافي|جزاك|جزا\s*الله|جزيت|بارك\s*الله|يبارك|ما\s*قصرت|ما\s*تقصر|thank/i;
const THANKS_FILLER = /(^|\s)(تم|طيب|اخي|اخوي|أخي|أخوي|الغالي|عزيزي|حبيبي|يا|والله|خير|خيرا|خيراً|كثير|كثيرا|جدا|لك|لكم|وعليكم السلام|ورحمة الله|ورحمه الله|وبركاته|استاذ|أستاذ)(?=\s|$)/g;
const thanksOnly = (s: string) => !/[؟?]/.test(s) && THANKS_WORD.test(s) && !s.replace(/[ً-ْ]/g, "").replace(CLOSING_WORDS, " ").replace(THANKS_FILLER, " ").replace(/[^ء-يA-Za-z]+/g, "");
function closedAfterBooking(history: any[]) {
  const said = history.filter((h: any) => !["edit", "revoke", "system", "unsupported"].includes(String(h.message_type || "")));
  let lastOut = -1; said.forEach((h: any, i: number) => { if (h.direction === "outbound") lastOut = i; });
  if (lastOut < 0 || !CONGRATS_RE.test(String(said[lastOut].body || ""))) return false;
  const burst = said.slice(lastOut + 1).filter((h: any) => h.direction === "inbound");
  let prevOut = -1; for (let i = lastOut - 1; i >= 0; i--) if (said[i].direction === "outbound") { prevOut = i; break; }
  const before = said.slice(prevOut + 1, lastOut).filter((h: any) => h.direction === "inbound").map((h: any) => `${h.body || ""} ${h.transcript || ""}`).join(" ");
  return burst.length > 0 && BOOKED_RE.test(before) && burst.every(closingOnly);
}
// Ahmed 14 Nov 2026 (same notes): «أمر للذكاء الاصطناعي» that says not to answer («ما يحتاج نرد», «ما في أي رد», «لا ترد»,
// «الغي المتابعة», «خوزه من هنا») closes the draft at once instead of asking the model again; an order that also says what to send does not.
const NO_REPLY_ORDER = /ما\s*(في|فيه|فيها)\s*(أي|اي|اى)?\s*رد|ما\s*(يحتاج|نحتاج|تحتاج|له\s*داعي|لها\s*داعي)\s*(ا|إ)?(ن)?\s*(ن|ت)?رد|(^|\s)(لا|ما)\s*(ت|ن)رد(ون)?(\s*(عليه|عليها|عليهم|بشي|بشيء))?\s*($|[.!،,]|خلاص)|بدون\s*(أي|اي)?\s*رد|(ا|إ)?لغ(ي|ى|يه|يها)\s*(ال)?(رد|متابع[هة])|لغ(يه|يها)\s*من\s*هنا|(خوز|شيل)(ه|ها|ة)?\s*من\s*هنا/;
const ORDER_DO = /(^|\s)(ارسل|أرسل|رسل|ارسله|ارسلها|قل|قول|قوله|قولها|اكتب|اسأل|اسال|اسأله|اساله|عطه|عطيه|خبره|خبرها|بلغه|بلغها|اعرض|وضح)(\s|$)/;
const noReplyOrder = (t: string) => NO_REPLY_ORDER.test(t) && !ORDER_DO.test(t);
const NOT_A_VISIT_Q = /فيديو|الصور|صور البيت|صور الفيلا|الرابط|الريل|الاعلان|الإعلان/;
// R161: the quoted message as one note line (who wrote it, its text or kind, and its property if tied to one)
export function quoteNote(q: any): string {
  const kind = q.transcript ? `صوتية: ${q.transcript}` : (q.body || ({ image: "صورة", video: "فيديو", audio: "صوتية", document: "ملف", location: "لوكيشن", sticker: "ملصق" } as any)[String(q.message_type || "")] || `[${q.message_type}]`);
  return `رد على رسالة ${q.direction === "inbound" ? "منه هو" : "منا"}: «${String(kind).replace(/\s+/g, " ").slice(0, 220)}»${q.matched_property_id ? ` | عقار مرتبط: ${q.matched_property_id}` : ""}`;
}
// R162 (4 Dec 2026, محسن 79475900 2 Dec 12:56: «ما واجد تناسبني ،، بعدني اشوف خيارات اخرى» then a sticker; the model answered the
// sticker (the last line) with nothing, and the reason was never asked): when the message being answered is a sticker or a
// reaction and his words since our last reply were never answered, those words are what the model answers. Returns them, or "".
export const NOT_SUIT_R162 = /ما\s*(واجد|وايد|كثير|مر[ةه])?\s*(تناسب|يناسب|ناسب|عجب|تعجب|يعجب)|مب\s*(مناسب|عاجب)|مو\s*(مناسب|عاجب)|ما\s*(حبيت|حبيته|حبيتها)/;
export function stickerAfterText(history: any[], msgId: string): string {
  const h = history || [];
  const last = h[h.length - 1];
  if (!last || last.id !== msgId || last.direction !== "inbound" || !["sticker", "reaction"].includes(String(last.message_type || ""))) return "";
  let lo = -1; h.forEach((x: any, i: number) => { if (x.direction === "outbound") lo = i; });
  const said = h.slice(lo + 1).filter((x: any) => x.direction === "inbound" && !["sticker", "reaction", "edit", "revoke", "system", "unsupported"].includes(String(x.message_type || "")))
    .filter((x: any) => !closingOnly(x)).map((x: any) => String(x.transcript || x.body || "").trim()).filter(Boolean);
  return said.join(" / ");
}
// R10 / R20 (8 and 10 Nov): an owner is declined politely (heirs, occupied, mortgaged); this reply always goes out.
// A bare «نعتذر منك» (sorry for the delay) is not a decline.
const DECLINE_RE = /ما\s*(نقدر\s*)?(نستلم|نقبل|نتعامل\s*مع)|(نعتذر|المعذر[هة])[^\n]{0,40}(ورث|مرهون|مسكون|ساكن)|نشتغل\s*في\s*مسقط\s*وبركاء\s*فقط/;
// R56 (Ahmed 14 Nov 2026): the office works in Muscat governorate and wilayat Barka only, because a land or a building must be
// seen on site. An owner (or a broker) who offers a property anywhere else gets these lines, is asked for nothing, and no
// price study is opened (the lines match DECLINE_RE, so R37 closes the offer). The place is read from what the model wrote
// in owner_offer: a wilayat name outside the two, never when a Muscat or Barka name stands beside it. Names that are also
// plain words (نخل، صور، منح…) count only as the whole wilayat field.
// Step F (decision 77, Ahmed 18 Nov 2026): the branch line towards the other number, as the brain (old or new wording), R9 for
// owners or R48 write it, becomes «عقارات {area} يتابعها رقم فرع X {number} وبنرسلك منه» (an owner: «عقارك في {area} يتابعه …»).
// The model's branch_transfer adds the line when it forgot it. Returns the reply and the transfer, or null.
const BRANCH_OLD_RE = /^(هذا العقار|طلبك|عقارك)\s*تتابعه\s*معنا\s*على\s*رقم\s*(مسقط|بركاء)\s*(?:71770030|92344273)?\s*واتساب\s*$/;
const BRANCH_NEW_RE = /^(عقارات|عقارك)\s*(?:في\s+)?(.*?)\s*يتابع(?:ها|ه)\s*رقم\s*فرع\s*(مسقط|بركاء)\s*(?:71770030|92344273)?\s*وبنرسلك\s*منه\s*$/;
function transferArea(raw: unknown, branch: string) {
  const s = String(raw ?? "").replace(/[^ء-ي0-9A-Za-z ]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40).trim();
  return s && !/^(غير محدد|اي مكان|أي مكان|null)$/.test(s) ? s : branch;
}
function branchTransferLines(out: any, here: unknown, prop: any, branchOf: (k: any) => { name: string; number: string } | null) {
  if (!["muscat", "barka"].includes(String(here))) return null;
  // R158: the unified number moves nobody to another number (the R158 guard after step F takes out a Muscat line the model wrote)
  if (UNIFIED_ON && here === UNIFIED_ROUTE) return null;
  // R9 (reply audit 22 Nov, علي من الأحواز f0b8d16b): the investor line already sends him to Muscat; the model's branch_transfer
  // added «عقارات سلطنة عمان يتابعها رقم فرع مسقط …» under it. The investor line stays alone (decision 77).
  if ((out.reply_messages || []).some((t) => /الاستثمار والمشاريع\s*تتابعها\s*معنا\s*على\s*رقم\s*مسقط/.test(String(t)))) return null;
  const hit: { to: string; area: string }[] = [];
  const req: string[] = out.request && Array.isArray(out.request.areas) ? out.request.areas : [];
  const make = (to: string, owner: boolean, named: unknown) => {
    const b = branchOf(to)!;
    const area = transferArea((out.branch_transfer?.to === to ? out.branch_transfer.area : "") || named || (prop?.branch_key === to ? prop.area : "")
      || (owner ? out.owner_offer?.area || out.owner_offer?.wilayat : "") || req[0] || out.area, b.name);
    hit.push({ to, area });
    if (owner) return area === b.name ? `عقارك يتابعه رقم فرع ${b.name} ${b.number} وبنرسلك منه` : `عقارك في ${area} يتابعه رقم فرع ${b.name} ${b.number} وبنرسلك منه`;
    return `عقارات ${area} يتابعها رقم فرع ${b.name} ${b.number} وبنرسلك منه`;
  };
  let lines = (out.reply_messages || []).map((t: any) => {
    const s = String(t).trim();
    const o = BRANCH_OLD_RE.exec(s), n = o ? null : BRANCH_NEW_RE.exec(s);
    if (!o && !n) return t;
    const to = (o ? o[2] : n![3]) === "مسقط" ? "muscat" : "barka";
    return to === here ? t : make(to, (o ? o[1] : n![1]) === "عقارك", n ? n[2] : "");
  });
  const bt = out.branch_transfer;
  if (!hit.length && bt && ["muscat", "barka"].includes(bt.to) && bt.to !== here) lines = [...lines.slice(0, 2), make(bt.to, out.category === "seller", "")];
  // R126 (reply audit 25 Nov, موسى السعدي 3e0e55c5, and M Elhaj 22 Nov): the branch line went with «اسمك الكريم ؟»; the other
  // branch asks it there. The line goes alone (with a greeting if there is one).
  if (hit.length) lines = lines.filter((t) => !/^\s*اسمك\s*الكريم\s*[؟?]?\s*$/.test(String(t))).map((t) => String(t).replace(/\n\s*اسمك\s*الكريم\s*[؟?]?\s*$/, ""));
  return hit.length ? { lines, ...hit[hit.length - 1] } : null;
}
// R158: one number for both, the owner sends his Muscat or Barka property in this same chat
const OUT_OF_AREA_LINES = UNIFIED_ON ? ["نعتذر منك احنا حالياً نشتغل في مسقط وبركاء فقط", "اذا عندك عقار في مسقط او بركاء ارسل تفاصيله هنا"]
  : ["نعتذر منك احنا حالياً نشتغل في مسقط وبركاء فقط", "اذا عندك عقار في مسقط ارسله على رقم مسقط 71770030 واذا في بركاء على رقم بركاء 92344273"];
const OUT_OF_AREA_SAID = /نشتغل\s*في\s*مسقط\s*وبركاء\s*فقط/;
const areaNorm = (s: unknown) => String(s ?? "").replace(/[ً-ٰٟـ]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/[^ء-ي\s]/g, " ").replace(/\s+/g, " ").trim();
const IN_AREA = /(^| )(ال)?(بركاء|بركا|بركه|مسقط|سيب|بوشر|مطرح|عامرات|قريات|حيل|خوض|معبيله|موالح|خوير|غبره|عذيبه|قرم|انصب|سيفه|يتي|روي|وطيه)( |$)|مدينه السلطان/;
const OUT_AREA = /(^| )(ال)?(صلاله|ظفار|مرباط|ثمريت|مسندم|خصب|بريمي|نزوي|بهلاء|بهلا|ازكي|سمائل|سمايل|بدبد|جبل الاخضر|صحار|شناص|صحم|خابوره|سويق|رستاق|عوابي|وادي المعاول|وادي المعلول|مصنعه|جعلان|ابراء|مضيبي|سناو|عبري|دقم|هيماء)( |$)/;
const OUT_WILAYAT = ["طاقه", "رخيوت", "ضلكوت", "مزيونه", "مقشن", "شليم", "سدح", "دبا", "بخا", "مدحاء", "محضه", "سنينه", "منح", "حمراء", "ادم", "لوي", "نخل", "صور", "كامل", "كامل والوافي", "مصيره", "ابرا", "بديه", "قابل", "وادي بني خالد", "دماء والطائيين", "ينقل", "ضنك", "هيما", "محوت", "جازر", "داخليه", "شرقيه", "ظاهره", "وسطي", "شمال الباطنه"];
function outsideArea(area: unknown, wilayat: unknown) {
  const all = areaNorm(`${area || ""} ${wilayat || ""}`);
  if (!all || IN_AREA.test(all)) return "";
  const m = all.match(OUT_AREA);
  if (m) return m[3];
  const w = areaNorm(wilayat).replace(/^(ولايه|محافظه) /, "").replace(/^ال/, "");
  return OUT_WILAYAT.includes(w) ? w : "";
}
const ALLOWED_ORIGINS = ["https://omanvilla.github.io"]; // the approval screen asks for a rewrite from here

const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
// SQL137: the key-box photo is a path in the private bucket property-keys; WhatsApp gets a 10-minute signed URL.
// An old https value still works as it is.
async function lockboxLink(v: unknown): Promise<string> {
  const s = String(v ?? "").trim();
  if (!s) return "";
  if (/^https:\/\//.test(s)) return s;
  if (!/^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$/.test(s)) return "";
  const r = await db.storage.from("property-keys").createSignedUrl(s, 600);
  return r.error ? "" : (r.data?.signedUrl || "");
}
// the owner's order not to answer: the waiting draft leaves «ردود تنتظر موافقتك» as rejected, with his words kept
async function closeDraft(draftId: string, analysis: any, instruction: string, by: string | null) {
  const u = await db.from("whatsapp_reply_drafts").update({ status: "rejected", decided_at: new Date().toISOString(), decided_by: by, reply_messages: [],
    approver_note: `أمر المدير: ${instruction}`.slice(0, 500), analysis: { ...(analysis || {}), reply_messages: [], owner_instruction: instruction, closed_by_order: true } })
    .eq("id", draftId).eq("status", "pending").select("id");
  if (!(u.data || []).length) return { ok: false, error: "draft_not_pending" };
  return { ok: true, status: "closed", reply_messages: [] };
}
const enc = new TextEncoder();
const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");
// 1 Dec 2026: a cut that splits an emoji leaves half of it (a lone surrogate) and OpenAI refuses the whole request with
// «Invalid body: failed to parse JSON value» (every chat with the rent reel DgXsHZuiR8T failed: its caption cut at 300 ended
// inside 👨‍👩‍👧‍👦). wellFormed drops any half; short (self-contained, tests pick it alone) never leaves one; OpenAI bodies use wfJson.
export const wellFormed = (s: string) => String(s).replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "");
const wfJson = (v: unknown) => JSON.stringify(v, (_k, x) => typeof x === "string" ? wellFormed(x) : x);
const short = (v: unknown, n = 1500) => { const s = String(v ?? "").trim().replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, ""); return s.length > n ? s.slice(0, n).replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "") + "…" : s; };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
function cors(req: Request) {
  const origin = req.headers.get("origin") || "";
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
function b64(s: string) { const b = atob(s); const o = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o; }
function omanNow() {
  return new Intl.DateTimeFormat("ar-OM", { timeZone: "Asia/Muscat", weekday: "long", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date())
    + " | " + new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Muscat", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

// Make the text look typed by a person on a phone: no full stops, no commas,
// no exclamation marks, " ؟" spacing like the office writes.
function humanize(t: string) {
  // links are kept exactly as they are (7 Nov: "https://www instagram com/reel/..." did not open for the customer)
  const urls: string[] = [];
  let s = String(t || "").replace(/\r/g, "").replace(/https?:\/\/[^\s]+/gi, (u) => { urls.push(u.replace(/[.,،]+$/, "")); return `\u0001${urls.length - 1}\u0001`; });
  s = s.replace(/[“”«»"]/g, "").replace(/\s*[—–]\s*/g, " ").replace(/!+/g, "");
  s = s.replace(/(\D)\.(\s+|$)/g, "$1\n").replace(/(\D)\.(?=\S)/g, "$1 ");
  s = s.replace(/\s*[،,]\s*(?!\d)/g, " ");
  s = /[؀-ۿ]/.test(s) ? s.replace(/\s*[؟?]/g, " ؟") : s.replace(/\s*[؟?]/g, "?");
  s = s.replace(/[ \t]+/g, " ").split("\n").map((l) => l.trim()).filter(Boolean).join("\n");
  return s.replace(/\u0001(\d+)\u0001/g, (_, i) => urls[Number(i)] || "").trim();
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
  } catch (e) { console.error("[reply-agent] credential", String((e as any)?.message || e)); }
  if (WHATSAPP_ACCESS_TOKEN && !out.includes(WHATSAPP_ACCESS_TOKEN)) out.push(WHATSAPP_ACCESS_TOKEN);
  return out;
}

// 18 Nov audit (Mody, 10:10): Meta answered 500 #131000 «Something went wrong» (a passing error), the next token got 400
// Authorization Error and the reply was lost. A passing error (5xx, 429, or codes 1, 2, 4, 80007, 130429, 131000, 131016)
// is tried again on the same token after 1.5 s and 4 s before the next token.
const META_PASSING = new Set([1, 2, 4, 80007, 130429, 131000, 131016]);
async function metaSend(tokens: string[], phoneId: string, to: string, payload: any) {
  for (const t of tokens) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await fetch(`https://graph.facebook.com/${GRAPH}/${phoneId}/messages`, {
        method: "POST", headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" },
        body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to, ...payload }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok) return d?.messages?.[0]?.id || null;
      console.error("[reply-agent] meta", r.status, attempt, JSON.stringify(d).slice(0, 400));
      const passing = r.status >= 500 || r.status === 429 || META_PASSING.has(Number(d?.error?.code));
      if (!passing || attempt === 2) break;
      await new Promise((ok) => setTimeout(ok, attempt === 0 ? 1500 : 4000));
    }
  }
  throw new Error("meta_send_failed");
}

// Voice notes: see ../_shared/voice.ts (full transcribe model + Omani vocabulary + context correction).
async function saveVoice(id: string, v: { text: string; raw: string; model: string; unclear: boolean }) {
  const cur = await db.from("whatsapp_messages").select("automation_result").eq("id", id).maybeSingle();
  const ar = { ...((cur.data as any)?.automation_result || {}), voice: { raw: v.raw, model: v.model, unclear: v.unclear, at: new Date().toISOString() } };
  await db.from("whatsapp_messages").update({ transcript: v.text, transcription_status: "completed", automation_result: ar }).eq("id", id);
}

// Customer photos and PDFs: the agent looks at them itself (a screenshot of our reel, a photo of a villa,
// a kroki, an ownership deed or a listing sheet sent as a file).
async function imageDataUrl(tokens: string[], mediaId: string, kind = /^image\/(jpeg|png|webp)$/, maxBytes = 5 * 1024 * 1024) {
  for (const t of tokens) {
    try {
      const metaR = await fetch(`https://graph.facebook.com/${GRAPH}/${mediaId}`, { headers: { Authorization: `Bearer ${t}` } });
      const meta = await metaR.json().catch(() => ({}));
      if (!metaR.ok || !meta?.url || !kind.test(String(meta.mime_type || ""))) continue;
      if (Number(meta.file_size || 0) > maxBytes) return null;
      const fileR = await fetch(meta.url, { headers: { Authorization: `Bearer ${t}` } });
      if (!fileR.ok) continue;
      const buf = new Uint8Array(await fileR.arrayBuffer());
      if (buf.length > maxBytes) return null;
      let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return `data:${meta.mime_type};base64,${btoa(bin)}`;
    } catch (e) { console.error("[reply-agent] image", String((e as any)?.message || e)); }
  }
  return null;
}

// The cover of the newest reel of each available property, to compare with what the customer sent.
async function reelCovers(companyId: string, propIds: string[]) {
  const out: Record<string, string> = {};
  if (!propIds.length) return out;
  try {
    const cat = await db.from("instagram_media_catalog").select("property_id,instagram_media_id,account_id,published_at").eq("company_id", companyId).in("property_id", propIds)
      .not("instagram_media_id", "is", null).order("published_at", { ascending: false }).limit(60);
    const newest: Record<string, any> = {};
    for (const r of cat.data || []) if (!newest[r.property_id]) newest[r.property_id] = r;
    const tokens: Record<string, string> = {};
    for (const r of Object.values(newest)) {
      if (!tokens[r.account_id]) {
        const c = await db.from("instagram_account_credentials").select("token_ciphertext,token_iv").eq("account_id", r.account_id).eq("company_id", companyId).maybeSingle();
        if (!c.data) continue;
        const key = await crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", enc.encode(`${META_APP_SECRET}|${companyId}|${r.account_id}|habib-crm-instagram-v1`)), { name: "AES-GCM" }, false, ["decrypt"]);
        tokens[r.account_id] = new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(c.data.token_iv) }, key, b64(c.data.token_ciphertext)));
      }
      const g = await fetch(`https://graph.facebook.com/${GRAPH}/${digits(r.instagram_media_id)}?fields=thumbnail_url,media_url,media_type`, { headers: { Authorization: `Bearer ${tokens[r.account_id]}` } });
      const d = await g.json().catch(() => ({}));
      const url = d?.thumbnail_url || (d?.media_type === "IMAGE" ? d?.media_url : null);
      if (g.ok && url) out[r.property_id] = url;
    }
  } catch (e) { console.error("[reply-agent] covers", String((e as any)?.message || e)); }
  return out;
}

const IG_RE = /instagram\.com\/(?:reels?|p|tv)\/([A-Za-z0-9_-]+)/i;
// R142: the post an ad lead came from (referral.source_url is the Instagram post, or a Facebook link; video_url the ad video)
export function referralKeyOf(h: any): string {
  const r = h?.referral; if (!r) return "";
  const ig = String(r.source_url || "").match(IG_RE);
  if (ig) return `instagram:${ig[1]}`;
  return facebookKeyOf(String(r.video_url || "")) || facebookKeyOf(String(r.source_url || ""));
}

// Facebook (11 Nov 2026, Ahmed): properties are posted on the Facebook page and customers send its links, mostly
// «facebook.com/share/r|v/...». Same keys as normalize_property_marketing_link (SQL80).
const FB_URL_RE = /https?:\/\/(?:www\.|m\.|web\.|business\.)?(?:facebook\.com|fb\.com|fb\.watch)\/[^\s<>"']+/gi;
const FB_HOSTS = new Set(["facebook.com", "www.facebook.com", "m.facebook.com", "web.facebook.com", "business.facebook.com", "fb.com", "www.fb.com", "fb.watch", "www.fb.watch"]);
export function facebookKeyOf(url: string): string {
  const u = String(url || "").trim().replace(/&amp;/g, "&").replace(/[\])}>,.;!؟،]+$/, "");
  const host = "^(?:https?:\\/\\/)?(?:www\\.|m\\.|web\\.|business\\.)?(?:facebook|fb)\\.com";
  const tries: [RegExp, string][] = [
    [new RegExp(host + "\\/reel\\/([0-9]+)(?:[\\/?#]|$)", "i"), "facebook:"],
    [new RegExp(host + "\\/[^\\/?#]+\\/videos\\/(?:[^\\/?#]+\\/)?([0-9]+)(?:[\\/?#]|$)", "i"), "facebook:"],
    [new RegExp(host + "\\/watch\\/?\\?[^#]*\\bv=([0-9]+)", "i"), "facebook:"],
    [new RegExp(host + "\\/[^\\/?#]+\\/posts\\/([A-Za-z0-9]+)(?:[\\/?#]|$)", "i"), "facebook:"],
    [new RegExp(host + "\\/(?:permalink|story)\\.php\\?[^#]*\\bstory_fbid=([A-Za-z0-9]+)", "i"), "facebook:"],
    [new RegExp(host + "\\/share\\/(?:[a-z]\\/)?([A-Za-z0-9_-]+)(?:[\\/?#]|$)", "i"), "facebook-share:"],
    [/^(?:https?:\/\/)?(?:www\.)?fb\.watch\/([A-Za-z0-9_-]+)(?:[\/?#]|$)/i, "facebook-share:"],
  ];
  for (const [re, prefix] of tries) { const m = u.match(re); if (m) return prefix + m[1]; }
  return "";
}
const decodeHtml = (s: string) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#([0-9]+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
// Opens a Facebook link (fixed Facebook hosts only, at most 4 redirects) and reads the real video/post id and the
// public post text. Nothing is sent or posted. Returns null when the page cannot be read.
export async function readFacebookLink(url: string, fetcher: typeof fetch = fetch) {
  let current = url, key = facebookKeyOf(url), html = "";
  for (let hop = 0; hop < 5; hop++) {
    let host = "";
    try { host = new URL(current).hostname.toLowerCase(); } catch { return null; }
    if (!FB_HOSTS.has(host)) return null;
    const r = await fetcher(current, { redirect: "manual", headers: { "User-Agent": "facebookexternalhit/1.1", "Accept-Language": "ar,en" }, signal: AbortSignal.timeout(7000) });
    const loc = r.headers.get("location");
    if (r.status >= 300 && r.status < 400 && loc) {
      current = new URL(loc, current).toString();
      const k = facebookKeyOf(current); if (k.startsWith("facebook:")) key = k;
      continue;
    }
    if (!r.ok) return null;
    html = (await r.text()).slice(0, 900000);
    break;
  }
  const meta = (name: string) => decodeHtml((html.match(new RegExp(`<meta[^>]+property="${name}"[^>]+content="([^"]*)"`, "i")) || html.match(new RegExp(`<meta[^>]+content="([^"]*)"[^>]+property="${name}"`, "i")) || [])[1] || "");
  const canonical = decodeHtml((html.match(/<link rel="canonical" href="([^"]+)"/i) || [])[1] || "") || meta("og:url");
  const k2 = facebookKeyOf(canonical); if (k2.startsWith("facebook:")) key = k2;
  const page = (canonical.match(/(?:facebook|fb)\.com\/([0-9]{6,})\//i) || [])[1] || null;
  const caption = meta("og:description").slice(0, 2000);
  if (!key.startsWith("facebook:") && !caption) return null;
  return { resolved_key: key.startsWith("facebook:") ? key : null, page_id: page, caption: caption || null };
}

const NAME_NOT_GIVEN = "ما ذكر اسمه، الاسم المسجل من الواتساب مو اسمه الحقيقي";
const schema = {
  type: "object", additionalProperties: false,
  properties: {
    reply_messages: { type: "array", items: { type: "string" } },
    category: { type: "string", enum: ["buyer", "tenant", "investor", "seller", "general", "broker", "active_deal", "unclear", "ignore"] },
    ignore_kind: { type: ["string", "null"], enum: ["job", "broker_signup", "foreign_broker", "bank", "service", "contest", "not_real_estate", null] },
    source: { type: "string", enum: ["reel", "property_link", "image", "video", "ad", "referral", "direct", "unknown"] },
    intent: { type: "string" },
    budget_asked_now: { type: "boolean" },
    budget: { type: ["string", "null"] },
    area: { type: ["string", "null"] },
    property_id: { type: ["string", "null"] },
    action: { type: "string", enum: ["none", "send_location", "send_owner_number", "send_lockbox", "book_viewing", "book_meeting", "handoff"] },
    viewing_date: { type: ["string", "null"] },
    viewing_time: { type: ["string", "null"] },
    handoff_reason: { type: ["string", "null"] },
    crm_note: { type: "string" },
    client_name_stated: { type: ["string", "null"] },
    name_declined: { type: "boolean" },
    matched_rule_id: { type: ["string", "null"] },
    alternatives: { type: "array", items: { type: "array", items: { type: "string" } } },
    close_other_branch: { type: "boolean" },
    owner_offer: { anyOf: [{ type: "null" }, {
      type: "object", additionalProperties: false,
      properties: {
        kind: { type: "string", enum: ["land", "villa", "house", "building", "apartment", "other"] },
        area: { type: ["string", "null"] }, wilayat: { type: ["string", "null"] },
        price: { type: ["number", "null"] }, land_size: { type: ["number", "null"] }, built_size: { type: ["number", "null"] },
        // R46 (Ahmed 14 Nov): how we get in when Ahmed comes to inspect (open / key in a lockbox / the owner or someone opens)
        visit_method: { type: ["string", "null"], enum: ["open", "lockbox", "office", null] }, visit_instructions: { type: ["string", "null"] },
        // SQL101 (Ahmed 14 Nov): the owner's answer about electricity and water, asked once with the key question
        electricity: { type: ["string", "null"], enum: ["yes", "no", null] }, water: { type: ["string", "null"], enum: ["yes", "no", null] },
        // R146 (Ahmed 30 Nov 2026): «العقار باسمك ولا تعرضه عن صاحبه ؟», owner or broker before the study
        party: { type: ["string", "null"], enum: ["owner", "broker", "relative", null] },
      },
      required: ["kind", "area", "wilayat", "price", "land_size", "built_size", "visit_method", "visit_instructions", "electricity", "water", "party"],
    }] },
    request: { anyOf: [{ type: "null" }, {
      type: "object", additionalProperties: false,
      properties: {
        request_type: { type: "string", enum: ["buyer", "tenant", "seller", "consultation"] },
        areas: { type: "array", items: { type: "string" } },
        property_types: { type: "array", items: { type: "string" } },
        budget_max: { type: ["number", "null"] },
        bedrooms_min: { type: ["integer", "null"] },
        notes: { type: ["string", "null"] },
        followup_in_days: { type: ["integer", "null"] },
        followup_note: { type: ["string", "null"] },
      },
      required: ["request_type", "areas", "property_types", "budget_max", "bedrooms_min", "notes", "followup_in_days", "followup_note"],
    }] },
    // R22 (Ahmed 10 Nov): how serious the client is, judged every turn from his history and this chat
    seriousness: { type: "string", enum: ["strong", "possible", "weak", "unknown"] },
    seriousness_reason: { type: "string" },
    // R19 (Ahmed 10 Nov): the meeting the client fixed (office in Mawaleh, online, or the developer's office)
    meeting: { anyOf: [{ type: "null" }, {
      type: "object", additionalProperties: false,
      properties: {
        place: { type: "string", enum: ["office", "online", "developer", "dar_global", "project_tbd"] },
        date: { type: ["string", "null"] },
        time: { type: ["string", "null"] },
      },
      required: ["place", "date", "time"],
    }] },
    // R31 (Ahmed 11 Nov): the client asked about «المستحقين» units (stopped for now) and goes on the waiting list
    mustahiq_waitlist: { type: "boolean" },
    // step F (decision 77, Ahmed 18 Nov): the client wrote to the wrong branch number about the other branch's area; the right
    // number messages him (whatsapp-outreach kind branch_transfer, SQL140)
    branch_transfer: { anyOf: [{ type: "null" }, {
      type: "object", additionalProperties: false,
      properties: { to: { type: "string", enum: ["muscat", "barka"] }, area: { type: "string" } },
      required: ["to", "area"],
    }] },
  },
  required: ["reply_messages", "category", "ignore_kind", "source", "intent", "budget_asked_now", "budget", "area", "property_id", "action", "viewing_date", "viewing_time", "handoff_reason", "crm_note", "matched_rule_id", "alternatives", "close_other_branch", "owner_offer", "request", "seriousness", "seriousness_reason", "meeting", "branch_transfer", "client_name_stated", "name_declined", "mustahiq_waitlist"],
};

// The marketing text (property description, or the longest reel caption for it) is what the office
// sends customers as "the details"; links and phone numbers are taken out because the agent
// must not write links and the location goes through send_location.
function publicText(v: unknown) {
  return String(v ?? "").replace(/https?:\/\/\S+/gi, "").replace(/\+?968[\s-]?\d{8}|\b[79]\d{7}\b/g, "")
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, "").replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n")
    // reel calls to action ("ارسل كلمة صومحان على الواتساب"، "علق"، "تابعنا") are for Instagram, not for a customer already on WhatsApp
    .split("\n").filter((l) => !CTA_RE.test(l))
    // R117 (reply audit 19 Nov, Blessed da239273): a reel caption went out with «راسلني واتساب على وأرد عليك على طول» (number
    // taken out), «اللي يسبق يختار» and «تبي الموقع أو التفاصيل كاملة أو ترتيب معاينة؟». Those sentences are dropped from the line,
    // the description stays.
    .map((l) => l.split(/(?<=[.؟?!])\s+/).filter((s) => !AD_PITCH_RE.test(s)).join(" ").trim()).filter(Boolean)
    .join("\n").replace(/#\S+/g, "").trim();
}
// R134: office notes inside a property's description, never customer text
export const OFFICE_NOTE_RE = /هامش|عمول|صافي|المالك|مالكها|ملكي[ةه]\s*باسم|سند|قطع[ةه]\s*(رقم\s*)?\d|كروكي|not_available|available|السعر\s*المسجل|لا\s*نقول|نقول\s|يتأكد|انفعلت|المشتري\s*الثاني|تواصل\s*التسويق|أحمد|احمد|من\s*المخطط|من\s*المستندات|الحالة\s/i;
export function adText(v: unknown) {
  return publicText(v).split("\n").map((l) => l.split(/(?<=[.؟?!])\s+/).filter((x) => !OFFICE_NOTE_RE.test(x)).join(" ").trim()).filter(Boolean).join("\n").trim();
}
const AD_PITCH_RE = /راسل(ني|نا)|كلم(ني|نا)|واتس\s*اب|وارد\s*عليك|وأرد\s*عليك|يسبق\s*يختار|تبي\s*الموقع\s*(أو|او)|ترتيب\s*معاينة|لا\s*تفوت|سارع|العرض\s*لفترة/;
const CTA_RE = /(^|[\s،.:-])(ارسل|أرسل|ارسلوا|أرسلوا|اكتب|اكتبوا|ابعث|علق|علّق|كومنت|تابعنا|تابعونا|اضغط|للتواصل|التواصل|تواصل|تواصلوا)(?=$|[\s،.:])|الرابط في|البايو|في الخاص|\b(dm|comment|follow)\b/i;

// Internal type codes never reach the client (twin_villa went out in follow-ups, 7 Nov). Known codes become Arabic.
const TYPE_AR: Record<string, string> = { house: "بيت", villa: "فيلا", twin_villa: "فيلا", "twin villa": "فيلا", apartment: "شقة", flat: "شقة", land: "أرض", land_residential: "أرض سكنية", land_commercial: "أرض تجارية", land_mixed: "أرض", building: "بناية", commercial_building: "مبنى تجاري", residential_building: "مبنى سكني", income_property: "عقار مؤجر", shop: "محل", office: "مكتب", farm: "مزرعة", chalet: "شاليه", resthouse: "استراحة", townhouse: "تاون هاوس", penthouse: "بنتهاوس", warehouse: "مخزن" };
const typeAr = (t: unknown) => TYPE_AR[String(t || "").toLowerCase()] || (/[a-z]/i.test(String(t || "")) || !t ? "عقار" : String(t));
function arabicOnly(s: string): string {
  const t = String(s || "");
  // 10 Nov: this text is now really sent. An English reply to an English-speaking client stays English ("see the apartment first"),
  // and links stay exactly as they are (a reel code or a map link can hold "-land-" or "villa")
  if (!/[؀-ۿ]/.test(t)) return t;
  return t.split(/(https?:\/\/\S+)/i).map((part, i) => (i % 2 ? part : arabicWords(part))).join("");
}
function arabicWords(s: string): string {
  let x = s.replace(/\btwin[\s_-]*villa\b/gi, "فيلا");
  for (const [k, v] of Object.entries(TYPE_AR)) x = x.replace(new RegExp(`\\b${k.replace(/_/g, "[\\s_]")}\\b`, "gi"), v);
  return x.replace(/(فيلا\s+){2,}/g, "فيلا ");
}
// Contract A (10 Nov): property_archive_reasons labels. Only withdrawn / not_available rows reach the agent's "no longer available" list.
const ARCHIVE_REASON_AR: Record<string, string> = { contract_expired: "انتهى عقد التسويق", owner_withdrew: "المالك سحب العقار", sold_by_owner: "المالك باعه بنفسه أو عن طريق غيرنا", sold_by_us: "انباع عن طريقنا", rented: "انأجر", duplicate: "سجل مكرر", test_record: "سجل تجريبي أو خطأ إدخال", other: "سبب آخر", unrecorded: "سبب الأرشفة غير مسجل" };
const DEAL_STAGE_AR: Record<string, string> = { new: "جديدة", viewing_scheduled: "موعد زيارة", viewing_no_show: "ما حضر الزيارة", viewing_cancelled: "الزيارة انلغت", viewing_postponed: "الزيارة تأجلت", visit: "زار العقار", negotiation: "تفاوض", deposit: "عربون", awaiting_finance: "ينتظر التمويل", finance_approved: "التمويل انوافق", awaiting_clearance: "ينتظر المخالصة", ownership_transfer: "نقل الملكية" };
// A reply that names a developer project waits for the owner, whatever the category (7 Nov: Wadi Zaha and AIDA prices went out on their own).
let projectRe: { at: number; re: RegExp | null } = { at: 0, re: null };
async function mentionsProject(companyId: string, texts: string[]): Promise<boolean> {
  if (Date.now() - projectRe.at > 300000) {
    const r = await db.from("investment_projects").select("name,aliases").eq("company_id", companyId).eq("archived", false);
    const words = [...new Set((r.data || []).flatMap((p: any) => [p.name, ...(p.aliases || [])]).map((w: any) => String(w || "").trim()).filter((w: string) => w.length > 2)), "وادي زها", "الايكونيك", "الآيكونيك", "AIDA", "عايدة", "اليزن"].map((w) => String(w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    projectRe = { at: Date.now(), re: words.length ? new RegExp(words.join("|"), "i") : null };
  }
  return !!projectRe.re && texts.some((x) => projectRe.re!.test(x));
}

// SQL160: Ahmed's saved answers on this property, in his words (the agent answers from them instead of R41).
// R134 (29 Nov 2026): they belong to this property only. The Sumhan villas' «30 كم عن المعبيلة» went to a Rumais villa buyer
// (97469080) because the line did not say so; the fact guard below also holds a distance or a delivery time to this line.
const savedAnswersText = (p: any) => (p.savedAnswers || []).length
  ? `\n  أجوبة أحمد المحفوظة عن هذا العقار بس (جاوب منها بنفس المعنى بدل التحويل، وما تنفع لأي عقار ثاني ولو نفس المنطقة أو نفس المالك): ${(p.savedAnswers as any[]).map((a) => `س: ${String(a.question).replace(/\s+/g, " ").slice(0, 200)} ج: ${String(a.answer).replace(/\s+/g, " ").slice(0, 400)}`).join(" / ")}`
  : "";
// R134 / SQL174 (29 Nov 2026, Ahmed: «المسافات احسبوها من إحداثيات العقار بدل ما يخترعها»): the drive from the property's own
// location (map_url) to fixed places, from the OSRM road router, kept in property_distances per map_url. Shown on the property
// line, so «كم تبعد عن مسقط» is answered from the map of that property, never from another one or a guess.
export const LANDMARKS = [
  // Al Maabilah South (OSM): Sumhan → 30 km / 30 min, as Ahmed read on Google Maps on 28 Nov
  { name: "بداية مسقط (المعبيلة)", lat: 23.6379, lng: 58.1153 },
  { name: "مطار مسقط الدولي", lat: 23.5933, lng: 58.2844 },
  { name: "مركز بركاء (السوق والقلعة)", lat: 23.7086, lng: 57.8951 },
];
export function coordsOf(u: unknown): { lat: number; lng: number } | null {
  let s = String(u || "");
  try { s = decodeURIComponent(s); } catch (_) { /* as is */ }
  const m = s.match(/[?&](?:q|query|ll|destination|center)=(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/) || s.match(/@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/)
    || s.match(/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/) || s.match(/^\s*(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})\s*$/);
  if (!m) return null;
  const lat = Number(m[1]), lng = Number(m[2]);
  // Oman only (a link to a shop's page once gave a point in Japan)
  return Number.isFinite(lat) && Number.isFinite(lng) && lat > 16 && lat < 27 && lng > 51 && lng < 60.5 ? { lat, lng } : null;
}
async function resolveCoords(url: string) {
  let u = url;
  for (let i = 0; i < 4; i++) {
    const c = coordsOf(u); if (c) return c;
    // only Google Maps links are opened (a short link answers with a redirect that carries the coordinates)
    if (!/^https:\/\/(maps\.app\.goo\.gl|goo\.gl|maps\.google\.com|www\.google\.com\/maps|google\.com\/maps)/i.test(u)) return null;
    const r = await fetch(u, { redirect: "manual", signal: AbortSignal.timeout(3500) });
    const loc = r.headers.get("location");
    // only a redirect is trusted: a page's own text holds unrelated points (a place link with no coordinates has none)
    try { await r.body?.cancel(); } catch (_) { /* closed */ }
    if (!loc) return null;
    u = new URL(loc, u).toString();
  }
  return coordsOf(u);
}
// km rounded (to 5 above 10 km), minutes from the router's time plus a third for traffic and turns, rounded to 5
export const roundKm = (m: number) => { const k = m / 1000; return k < 10 ? Math.max(1, Math.round(k)) : Math.round(k / 5) * 5; };
export const roundMin = (s: number) => Math.max(5, Math.round((s * 1.35) / 60 / 5) * 5);
const DIST_VER = "#2"; // bump when LANDMARKS or the rounding change, so every property is computed again
async function attachDistances(props: any[]) {
  const withMap = props.filter((p: any) => p.map_url);
  if (!withMap.length) return;
  const r = await db.from("property_distances").select("property_id,src,lat,lng,items,error,computed_at").in("property_id", withMap.map((p: any) => p.id));
  if (r.error) return; // before SQL174 nothing changes
  const cache = new Map((r.data || []).map((x: any) => [x.property_id, x]));
  const todo: any[] = [];
  for (const p of withMap) {
    const c: any = cache.get(p.id);
    // a failed lookup is tried again after a day; a good one stays while the location link is the same
    if (c && c.src === p.map_url + DIST_VER && (c.items?.length || Date.now() - new Date(c.computed_at).getTime() < 86400000)) { if (c.items?.length) p.distances = c.items; if (!c.error && c.lat >= 16 && c.lat <= 27 && c.lng >= 51 && c.lng <= 60.5) p.coords = { lat: c.lat, lng: c.lng }; continue; }
    todo.push(p);
  }
  if (!todo.length) return;
  const pts: any[] = [];
  for (const p of todo.slice(0, 8)) {
    let c: any = null;
    try { c = await resolveCoords(p.map_url); } catch (_) { c = null; }
    if (c) pts.push({ p, c });
    else await db.from("property_distances").upsert({ property_id: p.id, src: p.map_url + DIST_VER, items: [], error: "no_coords", computed_at: new Date().toISOString() });
  }
  if (!pts.length) return;
  const coords = [...pts.map((x) => `${x.c.lng},${x.c.lat}`), ...LANDMARKS.map((l) => `${l.lng},${l.lat}`)].join(";");
  const src = pts.map((_, i) => i).join(";"), dst = LANDMARKS.map((_, i) => i + pts.length).join(";");
  let j: any = null;
  try {
    const t = await fetch(`https://router.project-osrm.org/table/v1/driving/${coords}?sources=${src}&destinations=${dst}&annotations=distance,duration`, { signal: AbortSignal.timeout(5000) });
    j = t.ok ? await t.json() : null;
  } catch (_) { j = null; }
  for (let i = 0; i < pts.length; i++) {
    const { p, c } = pts[i];
    const items = j?.code === "Ok" ? LANDMARKS.map((l, k) => {
      const d = j.distances?.[i]?.[k], s = j.durations?.[i]?.[k];
      return Number.isFinite(d) && Number.isFinite(s) && d > 0 ? { name: l.name, km: roundKm(d), min: roundMin(s) } : null;
    }).filter(Boolean) : [];
    if (items.length) p.distances = items;
    p.coords = c;
    await db.from("property_distances").upsert({ property_id: p.id, src: p.map_url + DIST_VER, lat: c.lat, lng: c.lng, items, error: items.length ? null : "router_failed", computed_at: new Date().toISOString() });
  }
}
// R135 (reply audit, 92719887: «انا فالرميس 23.6692507 | 58.0134688 الإستراحة الي معاك هل قريب هالموقع ؟» went silent to Ahmed):
// when the client sent his own location in the last messages, the drive from it to each property is computed too (one OSRM call).
export function clientPoint(text: string): { lat: number; lng: number } | null {
  const m = String(text || "").match(/(-?\d{1,2}\.\d{3,})\s*[|,،]\s*(-?\d{1,3}\.\d{3,})/) || String(text || "").match(/[?&](?:q|query|ll)=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/);
  if (!m) return null;
  const lat = Number(m[1]), lng = Number(m[2]);
  return lat >= 16 && lat <= 27 && lng >= 51 && lng <= 60.5 ? { lat, lng } : null;
}
async function attachClientDistances(props: any[], said: string) {
  const c = clientPoint(said);
  const ps = props.filter((p: any) => p.coords).slice(0, 24);
  if (!c || !ps.length) return;
  const coords = [`${c.lng},${c.lat}`, ...ps.map((p: any) => `${p.coords.lng},${p.coords.lat}`)].join(";");
  try {
    const t = await fetch(`https://router.project-osrm.org/table/v1/driving/${coords}?sources=0&annotations=distance,duration`, { signal: AbortSignal.timeout(5000) });
    const j: any = t.ok ? await t.json() : null;
    if (j?.code !== "Ok") return;
    ps.forEach((p: any, i: number) => {
      const d = j.distances?.[0]?.[i + 1], s = j.durations?.[0]?.[i + 1];
      if (Number.isFinite(d) && Number.isFinite(s)) p.clientDist = { km: roundKm(d), min: roundMin(s) };
    });
  } catch (_) { /* no answer: nothing is added */ }
}
export const distanceText = (p: any) => ((p.distances || []).length || p.clientDist)
  ? `\n  المسافة بالسيارة من لوكيشن هذا العقار (محسوبة من الخريطة، تقريبية، لهذا العقار بس): ${[...(p.distances || []) as any[], ...(p.clientDist ? [{ name: "الموقع اللي أرسله العميل", ...p.clientDist }] : [])].map((d) => `${d.name} حوالي ${d.km} كم (تقريباً ${d.min} دقيقة)`).join(" · ")}`
  : "";
// Office titles carry owner names ("فيلا الرميس 59 سلطان"), so the agent only sees a neutral label.
function propLine(p: any) {
  const name = `${typeAr(p.type)} ${p.listing_purpose === "rent" ? "للإيجار" : "للبيع"}`;
  const bits = [p.area, p.wilayat, p.price ? `${p.listing_purpose === "rent" ? "الإيجار " : ""}${Number(p.price).toLocaleString("en-US")} ريال` : "", p.bedrooms ? `${p.bedrooms} غرف` : "",
    p.land_size ? `أرض ${p.land_size}م` : "", p.built_size ? `بناء ${p.built_size}م` : ""].filter(Boolean).join("، ");
  const visit = { open: "مفتوح ويروح بروحه", lockbox: "صندوق مفتاح برمز", owner_lives: "المالك ساكن (يعطى رقم المالك)", office: "تنسيق منا (handoff)" }[p.visit_method as string] || "غير محدد (handoff للمعاينة)";
  const TERMS: Record<string, string> = { daily: "يومي", weekly: "أسبوعي", monthly: "شهري", "3m": "3 شهور", "6m": "6 شهور", yearly: "سنة" };
  const terms = p.listing_purpose === "rent" ? ` | مدة الإيجار المسموحة: ${(p.rental_terms || []).length ? (p.rental_terms as string[]).map((t) => TERMS[t] || t).join(" او ") : "غير محددة (handoff اذا سأل عن مدة قصيرة)"}` : "";
  const rented = p.rented_units ? ` | المؤجر حالياً: ${p.rented_units}` : "";
  // R42 (Ahmed 12 Nov): a fixed price is answered after the visit; negotiable or not set goes to Ahmed (R16)
  const nego = p.listing_purpose === "rent" ? "" : p.price_negotiable === "fixed" ? " | السعر: ثابت" : p.price_negotiable === "negotiable" ? " | السعر: قابل للتفاوض" : " | السعر: ما حدده أحمد";
  // SQL101 / R52 (Ahmed 14 Nov): electricity and water, said only when the office or the owner recorded them
  const util = `${p.electricity_connected === "yes" ? " | الكهرباء: موصلة" : p.electricity_connected === "no" ? " | الكهرباء: غير موصلة" : ""}${p.water_connected === "yes" ? " | الماء: موصل" : p.water_connected === "no" ? " | الماء: غير موصل" : ""}${p.utilities_note ? ` | الماي والكهرباء (جواب أحمد): ${String(p.utilities_note).replace(/\s+/g, " ").slice(0, 200)}` : ""}`;
  return `- id=${p.id} | ${name} | ${bits}${terms}${rented}${nego}${util} | الزيارة: ${visit}${p.visit_instructions ? ` (${p.visit_instructions})` : ""}${p.map_url ? " | اللوكيشن متوفر (action=send_location)" : " | اللوكيشن غير متوفر"} | الفرع: ${p.branch_key === "muscat" ? "مسقط (التواصل على رقم 92344273)" : p.branch_key === "barka" ? "بركاء (رقم 92344273)" : "غير محدد"}${p.video ? ` | رابط الفيديو (ترسله إذا طلب فيديو): ${p.video}` : ""}${p.public_details ? `\n  تفاصيل: ${short(p.public_details, 500).replace(/\n+/g, " / ")}` : ""}${p.marketing ? `\n  وصف الإعلان: ${short(p.marketing, 1600)}` : ""}${savedAnswersText(p)}${distanceText(p)}`;
}
// The same neutral label (type, area, price) for visits, deals and properties no longer available: never the office title
function neutralLabel(p: any) {
  if (!p) return "عقار";
  return [`${typeAr(p.type)} ${p.listing_purpose === "rent" ? "للإيجار" : "للبيع"}`, [p.area, p.wilayat].filter(Boolean).join("، "),
    p.price ? `${Number(p.price).toLocaleString("en-US")} ريال` : ""].filter(Boolean).join(" | ");
}

async function notifyHandoff(companyId: string, conv: any, client: any, reason: string, toOwner = false) {
  try {
    // 10 Nov: a booked meeting (R19) is Ahmed's own step, so it goes to the active owner whoever holds the chat (Barka chats sit
    // with the Barka agent). Any other handoff goes to the chat's assignee only while that account is active (352 chats still sit
    // on a retired account), otherwise to the owner
    let userId = toOwner ? null : (conv.assigned_to || null);
    if (userId) {
      const a = await db.from("profiles").select("is_active").eq("id", userId).eq("company_id", companyId).maybeSingle();
      if (a.data?.is_active !== true) userId = null;
    }
    if (!userId) {
      const o = await db.from("profiles").select("id").eq("company_id", companyId).eq("role", "owner").eq("is_active", true).limit(1).maybeSingle();
      userId = o.data?.id || null;
    }
    if (!userId) return;
    await db.from("notifications").insert({
      user_id: userId, type: "whatsapp_handoff", is_read: false, client_id: client.id, link: "whatsapp",
      title: `${/^طلب اتصال/.test(reason) ? "📞 طلب اتصال" : /^(مشتري جاد|تفاوض)/.test(reason) ? "🔥 مشتري جاد" : /^اجتماع/.test(reason) ? "📅 اجتماع" : "محادثة تحتاجك"}: ${client.name || conv.customer_name || client.phone || "عميل"}`,
      body: short(reason, 400),
    });
  } catch (e) { console.error("[reply-agent] notify", String((e as any)?.message || e)); }
}

// Visit watch: most visits are agreed in chats a person is handling, where the agent stays quiet, so visits are
// read from the conversation on their own path instead of depending on the reply. A location request or
// "I may pass by" is interest, not a visit. Manual visits are never moved or cancelled from here.
const VISIT_HINT = /زيار|زور|معاين|اشوف|أشوف|بشوف|نشوف|شفت|شفنا|زرت|زرنا|بمر|بجي|بوصل|رحت|رحنا|موعد|اليوم|بكره|بكرة|باكر|عصر|الصبح|صباح|ظهر|المغرب|الليل|الساعة|الساعه|السبت|الأحد|الاحد|الاثنين|الثلاثاء|الاربعاء|الأربعاء|الخميس|الجمعة|الجمعه|نخليها|خلها|أجل|اجل|تأجيل|تاجيل|نغير|تغيير|ما اقدر|ما أقدر|ما بقدر|ما بجي|ما بيجي|الغي|ألغي|الحين|الان|الآن|بروح|اروح|بنروح|بزور|نزور|طالع|وصلت|وصلنا|مفتاح|حصلته|حصلناه|دخلت|دخلنا|داخل|عند\s*(ال)?(فيلا|فل[ةه]|بيت|موقع)|visit|view|tomorrow|today|now/i;
const visitSchema = {
  type: "object", additionalProperties: false,
  properties: {
    event: { type: "string", enum: ["none", "agreed", "done", "cancelled", "postponed"] },
    property_id: { type: ["string", "null"] },
    date: { type: ["string", "null"] },
    time: { type: ["string", "null"] },
    confidence: { type: "number" },
    note: { type: "string" },
  },
  required: ["event", "property_id", "date", "time", "confidence", "note"],
};
const VISIT_RULES = `تقرأ محادثة واتساب لمكتب عقاري وتحدد هل آخر رسائل العميل فيها حدث زيارة لعقار. رجّع واحد بس:
- agreed (R165): العميل عند العقار الحين (قال "احنا عند الفيلا"، أو يسأل وين المفتاح، أو قال لقى المفتاح "حصلته"، أو "دخلنا") ولسا ما قال رأيه = agreed بتاريخ اليوم والساعة الحين، والعقار هو اللي انرسل له لوكيشنه أو تفاصيله آخر شي.
- agreed: العميل حدد يوم يزور فيه عقار (حتى لو الوقت تقريبي مثل "بكره العصر")، أو اتفق معه المكتب على موعد، أو غيّر موعد مسجل (اليوم أو الساعة) حتى لو كلامه مو أكيد مثل "نخليها 11". إذا غيّر الساعة بس، date هو يوم الموعد المسجل. وإذا له موعد مسجل واحد، property_id هو عقار هذا الموعد.
- postponed: العميل قال يبغى يأجل الموعد المسجل وما حدد موعد جديد.
- done: العميل قال إنه زار العقار أو شافه فعلاً.
- cancelled: العميل قال إنه ما بيجي أو ألغى موعد متفق عليه.
- none: أي شي ثاني. ضغط زر جاهز في الإعلان («أبي أزور … اليوم») لحاله = none لين العميل يأكد يوم بكلامه. العميل قال العقار ما يناسبه أو ميزانيته أقل = none. «بشوف متى يفضون» أو «بتواصل معك قبل لا أجي» = none. طلب اللوكيشن بدون يوم = none. "بمر" أو "بشوف" بدون يوم = none. سؤال "متى يناسبك" من المكتب بدون جواب = none. مقابلة مالك أو وسيط مع المكتب، أو مالك يعرض عقاره = none. موعد قديم فات وما تكلم عنه العميل الحين = none.
property_id: id العقار من القائمة، بس إذا واضح من المحادثة أي عقار. إذا مو واضح خله null.
date بصيغة YYYY-MM-DD حسب تاريخ اليوم المكتوب. time بصيغة HH:MM إذا مذكور، وإلا null (العصر=16:00، المغرب=18:00، الصبح=10:00).
confidence من 0 إلى 1. note سطر قصير بالعربي عن اللي قاله العميل، بدون أسماء.`;

// R169 (Ahmed 4 Dec 2026, card «جرّبه أسبوع على المهم»: «لازم في واحد قبل لا العقل يجي يرسل شيء يوقفه عن حده … ما يجيب شيء
// من عنده»): a second model reads the risky replies before they go out (a figure, an owner or a property fact) and stops the
// ones that say something not written in the property data or the chat, or that break a standing rule. A week's trial: every
// check is saved in analysis.precheck. On an error the reply goes out as before (the code guards above still ran).
export const PRECHECK_FACT = /[0-9٠-٩]|مكيف|مطبخ|مفتوح|مقفل|مسفلت|كهرب|الماي|تسليم|جاهز|اوراق|أوراق|ملكي|كروكي|خريط|عمول|بنك|تمويل|غرف|حمام|دور|طابق|مساح|سعر|ألف|الف|ريال/;
export function precheckWanted(out: any, texts: string[]): boolean {
  if (!texts.length) return false;
  if (["seller", "owner", "broker"].includes(String(out?.category || "")) || out?.owner_offer) return true;
  return texts.some((t) => PRECHECK_FACT.test(String(t || "")));
}
const PRECHECK_RULES = `أنت مدقق قبل الإرسال لمكتب عقار في عمان (أبناء حبيب). عندك: الوقت الحين، وبيانات العقار اللي شافها العقل، وقائمة كل العقارات المتاحة، وأجوبة أحمد المحفوظة، وآخر المحادثة، والرد اللي العقل بيرسله.
شغلك نوعين بس:
أ) غلط معلومة (facts_wrong=true): غلط واضح من هذي:
1. رقم أو معلومة (سعر، مساحة، غرف، تسليم، كهرباء/ماي، أوراق، مسافة، شي في العقار) مو مكتوبة في بيانات العقار ولا في القائمة ولا في أجوبة أحمد ولا في كلام العميل، أو تخالفها.
2. تفاوض أو سعر نهائي أو «آخر سعر» أو تخفيض على الواتساب، أو رقم عمولة.
3. لمالك: ذكر بيعة أو صفقة حقيقية لعقار ثاني (سعرها أو تاريخها أو صاحبها).
4. يرد على عقار ثاني غير اللي يسأل عنه العميل.
ب) طلب مكرر (repeat_lines): رسالة تطلب من العميل نفس الشي اللي أرسله أو قاله بالضبط (مستند، صورة، اسم، ميزانية). سؤال الزيارة أو الموعد مب تكرار إلا لو العميل قال يوم وساعة جاية واضحة والرد يسأله «متى» من جديد.
سياسات المكتب مب شغلك، وهذي كلها صح:
- «حي عاصم» نكتبه للعميل «الرميس» (نفس المنطقة).
- الزيارات بالنهار من 8 الصبح لين 5 العصر، واقتراح وقت زيارة، و«الساعة كذا فاتت» لو الوقت الحين بعدها، واسمك الكريم.
- «شوف العقار أول واذا ناسبك نتكلم في السعر»: هذا مب تفاوض.
- سؤال الأسباب «ليش ما ناسبتك» بعد ما العميل قال ما ناسبته: هذا مطلوب.
- عرض أقرب عقار متاح حتى لو مب مطابق طلبه كامل، وسؤال الميزانية أو المنطقة.
- عقار من القائمة بسعره ومنطقته صح، و«ما متوفر» لنوع مب موجود في القائمة صح.
- «هذا الإعلان أو الفيديو مب تابع لنا»، والرقم الموحد 92344273.
- كلام عن شغل المكتب نفسه: ترتيب اجتماع ومكانه (مثل اجتماع مع المطور الأهلي صبور في مكتبهم بالعذيبة).
- الخرائط والمستندات ما تنرسل بالواتساب وتنعطى في المكتب، والعزومة للمكتب.
- جملة مشروطة («إذا تقصد فيديو الفيلا اللي بـ 20 ألف، هذا مب تابع لنا») وكلام عن إعلان أو عقار مب تابع لنا: مب معلومة عن عقاراتنا.
- سؤال توضيح («تقصد باكر الساعة 4 ؟»، «أي فيلا ؟»)، واللوكيشن اللي ما انرسل (يتعامل معه النظام).
- العميل ممكن أرسل صورة أو فيديو أو صوتية انت ما تشوفها ([image] أو [video] أو [audio]): اللي يقوله الرد عن محتواها مب اختراع.
لا تحكم على الأسلوب أو الصياغة أو النقص. لو مو متأكد، facts_wrong=false.
problems: كل غلط في سطر قصير بالعربي يقول وش الغلط بالضبط.
remove_lines: لغلط المعلومة، لو الغلط كله في رسالة أو رسالتين وباقي الرد سليم ومفيد بروحه، أرقام هذي الرسايل (أول رسالة 0). لو الغلط في كل الرد، فاضية.
repeat_lines: أرقام رسايل الطلب المكرر.`;
// R169 verdict: a wrong fact in one or two lines drops those lines when the rest stands; a wrong fact elsewhere stops the reply;
// a repeated ask only drops its own line, and if nothing would be left the reply goes as it is
export function precheckVerdict(reply: string[], pc: { ok: boolean; remove: number[]; repeat: number[] }): { stop: boolean; kept: string[] } {
  let drop = new Set<number>(pc.repeat);
  if (!pc.ok) {
    if (!pc.remove.length) return { stop: true, kept: [] };
    pc.remove.forEach((i) => drop.add(i));
    const k = reply.filter((_, i) => !drop.has(i));
    if (k.length) return { stop: false, kept: k };
    const k2 = reply.filter((_, i) => !pc.remove.includes(i));
    return k2.length ? { stop: false, kept: k2 } : { stop: true, kept: [] };
  }
  const k = reply.filter((_, i) => !drop.has(i));
  return { stop: false, kept: k.length ? k : reply };
}
// facts_wrong may stop the reply; a repeated ask only drops its own line and never stops the reply (golden 4 Dec: visit
// questions were taken for repeats and whole replies stopped)
export async function precheckReply(p: { facts: string; answers: string; chat: string; reply: string[]; now?: string; ownerSaid?: string }): Promise<{ ok: boolean; problems: string[]; remove: number[]; repeat: number[] } | null> {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 45000);
  try {
    const ai = await fetch("https://api.openai.com/v1/responses", {
      method: "POST", signal: ctl.signal, headers: { Authorization: `Bearer ${OPENAI_API_KEY}`, "Content-Type": "application/json" },
      body: wfJson({ model: OPENAI_MODEL, store: false, reasoning: { effort: "medium" }, instructions: PRECHECK_RULES,
        input: [`الوقت الحين (مسقط): ${p.now || muscatStamp(Date.now())}`, "", "بيانات العقار اللي شافها العقل:", p.facts || "لا يوجد عقار محدد", "", "أجوبة أحمد المحفوظة:", p.answers || "لا يوجد", "",
          // R174: Ahmed's own answer on an alert about this client, given just now. What it says is a confirmed fact (the agent
          // is carrying it out): a reply line with the same meaning is right and is never removed for it.
          ...(p.ownerSaid ? ["كلام أحمد صاحب المكتب الحين عن هذا العميل (معلومة مثبتة منه والرد ينفذها: أي سطر بنفس معنى كلامه أو الرد المقترح اللي وافق عليه صحيح، لا تحسبه غلط ولا تشيله):", p.ownerSaid, ""] : []),
          "آخر المحادثة (الأقدم أولاً):", p.chat, "", "الرد اللي بينرسل (كل رسالة برقمها):", p.reply.map((r, i) => `[${i}] ${r}`).join("\n---\n")].join("\n"),
        text: { format: { type: "json_schema", name: "precheck", strict: true, schema: { type: "object", additionalProperties: false, required: ["facts_wrong", "problems", "remove_lines", "repeat_lines"],
          properties: { facts_wrong: { type: "boolean" }, problems: { type: "array", items: { type: "string" } }, remove_lines: { type: "array", items: { type: "integer" } }, repeat_lines: { type: "array", items: { type: "integer" } } } } } } }),
    });
    const j = await ai.json().catch(() => ({}));
    if (!ai.ok) return null;
    const o = JSON.parse(j.output_text || j.output?.flatMap((x: any) => x?.content || []).find((x: any) => x?.type === "output_text")?.text || "{}");
    const idx = (a: any) => Array.isArray(a) ? a.map((x: any) => Number(x)).filter((x: number) => Number.isInteger(x) && x >= 0 && x < p.reply.length) : [];
    return typeof o.facts_wrong === "boolean" ? { ok: !o.facts_wrong, problems: Array.isArray(o.problems) ? o.problems.map((x: any) => String(x).slice(0, 200)).slice(0, 5) : [],
      remove: idx(o.remove_lines), repeat: idx(o.repeat_lines) } : null;
  } catch (_) { return null; } finally { clearTimeout(t); }
}
// message times in Oman's clock for the visit classifier (UTC stamps made it guess the hour wrong, R165)
export function muscatStamp(ts: any): string {
  const d = new Date(ts || 0); if (isNaN(d.getTime())) return String(ts || "").slice(0, 16);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Muscat", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(d).replace(",", "");
}
async function watchVisit(msg: any, dry = false) {
  const hist = await db.from("whatsapp_messages").select("direction,actor_type,message_type,body,transcript,message_timestamp")
    .eq("conversation_id", msg.conversation_id).lte("message_timestamp", msg.message_timestamp).order("message_timestamp", { ascending: false }).limit(16);
  const rows = (hist.data || []).reverse();
  const lastIn = rows.filter((h: any) => h.direction === "inbound").slice(-3).map((h: any) => h.transcript || h.body || "").join(" ");
  // R149 (sales review 1 Dec 2026, 94229288: the ad button «أبي أزور فيلا الرميس اليوم» at 18:15, then «ميزانيتي 38 ألف» and
  // no interest, was saved as a visit today 16:00): a ready-made ad button is not a day the client chose
  const lastInTyped = rows.filter((h: any) => h.direction === "inbound").slice(-3).map((h: any) => h.transcript || h.body || "").filter((t: string) => !isAdButtonR149(t)).join(" ");
  if (!VISIT_HINT.test(lastInTyped)) return { event: "none", skipped: lastInTyped === lastIn ? "no_hint" : "ad_button" };
  const [propsR, openR] = await Promise.all([
    db.from("properties").select("id,type,area,price,bedrooms,land_size,listing_purpose,branch_key").eq("company_id", msg.company_id).in("status", ["available", "reserved"]).eq("archived", false),
    db.from("viewings").select("id,property_id,viewing_date,viewing_time,status,created_via,notes").eq("client_id", msg.client_id).eq("archived", false).in("status", ["scheduled", "confirmed", "postponed"]),
  ]);
  const props = propsR.data || [];
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Muscat" }).format(new Date());
  const input = [`تاريخ اليوم: ${today}`, "", "العقارات:",
    props.map((p: any) => `- id=${p.id} | ${typeAr(p.type)} ${p.listing_purpose === "rent" ? "للإيجار" : "للبيع"} | ${p.area} | ${Number(p.price || 0).toLocaleString("en-US")} | ${p.bedrooms || "?"} غرف | أرض ${p.land_size || "?"}م`).join("\n"),
    "", "مواعيد مسجلة الحين لهذا العميل:", (openR.data || []).map((v: any) => `- ${v.property_id} يوم ${v.viewing_date} الساعة ${String(v.viewing_time || "غير محددة").slice(0, 5)}`).join("\n") || "لا يوجد",
    "", "المحادثة (الأقدم أولاً):",
    rows.map((h: any) => `[${muscatStamp(h.message_timestamp)}] ${h.direction === "inbound" ? "العميل" : "المكتب"}: ${h.direction === "inbound" && isAdButtonR149(String(h.transcript || h.body || "")) ? `[ضغط زر جاهز في الإعلان: «${short(h.body, 80)}»، مو موعد]` : short(h.transcript || h.body || `[${h.message_type}]`, 400)}`).join("\n")].join("\n");
  const ai = await fetch("https://api.openai.com/v1/responses", {
    method: "POST", headers: { Authorization: `Bearer ${OPENAI_API_KEY}`, "Content-Type": "application/json" },
    body: wfJson({ model: OPENAI_MODEL, store: false, reasoning: { effort: "low" }, instructions: VISIT_RULES, input, text: { format: { type: "json_schema", name: "visit_event", strict: true, schema: visitSchema } } }),
  });
  const p = await ai.json().catch(() => ({}));
  if (!ai.ok) throw new Error(p?.error?.message || `openai_${ai.status}`);
  const out = JSON.parse(p.output_text || p.output?.flatMap((x: any) => x?.content || []).find((x: any) => x?.type === "output_text")?.text || "{}");
  const immediate = /(الحين|الان|الآن|طالع|وصلت|وصلنا|(موجود|واقف)\s*(حالياً|حاليا)?\s*(جنب|عند|قدام)|جالس\s*[اأ]شوف|مفتاح|حصلته|حصلناه|دخلت|دخلنا|(احنا|إحنا|نحن|انا|أنا)\s*عند\s*(ال)?(فيلا|فل[ةه]|بيت))/.test(lastIn) && !/بكر|باكر|العصر|الصبح|المغرب|الظهر/.test(lastIn);
  const nowHM = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Muscat", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
  // R165 (4 Dec 2026, سالم «حصلته المفتاح» at 12:24 Muscat was read as a visit at 07:30): a visit happening now is at the
  // current Muscat time, whatever hour the classifier guessed
  const time = out.event === "agreed" && immediate ? nowHM : (/^([01]\d|2[0-3]):[0-5]\d$/.test(out.time || "") ? out.time : null);
  if (dry || out.event === "none" || !(out.confidence >= 0.7)) return { ...out, time_final: time, applied: false };
  // one saved visit: a change with no clear property is about that visit
  const only = (openR.data || []).length === 1 ? openR.data![0] : null;
  const open = (openR.data || []).find((v: any) => v.property_id === out.property_id) || (!props.some((x: any) => x.id === out.property_id) ? only : null);
  const prop = props.find((x: any) => x.id === (out.property_id || open?.property_id)) || props.find((x: any) => x.id === open?.property_id);
  // R84: a visit saved with no hour said carries «(الساعة ما تحددت)» in its note until the client says one (the confirmation then names no hour)
  const addNote = () => [time ? String(open?.notes || "").replace(/ ?\(الساعة ما تحددت\)/g, "") : open?.notes, short(out.note, 500)].filter(Boolean).join("\n").slice(0, 1000);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(out.date || "") ? out.date : (open?.viewing_date || null);
  // "الحين" / "طالع" / "بروح الحين" (8 Nov, Ahmed): the visit is now, so it is recorded at the current Muscat time, not a guessed 16:00
  // (17 Nov, e06229f1 «أنا موجود جنب الفيلا… إذا تأذن لي إني أدخل»: saved at 16:00 with «الساعة ما تحددت», so the opinion
  // question went 5 minutes later while he was inside. Standing by the property is now too.)
  const provenance = { created_via: "whatsapp_ai", source_whatsapp_message_id: msg.id, auto_confidence: out.confidence };
  let w: any = null;
  if (out.event === "agreed") {
    if ((!prop && !open) || !date || date < today) return { ...out, applied: false, why: "no_property_or_date" };
    // R149: a new visit today with no hour said is not saved at 16:00 once that hour is (nearly) gone
    if (!open && !time && date === today && nowHM >= "15:30") return { ...out, applied: false, why: "r149_no_hour_late" };
    // R140 (Ahmed 30 Nov 2026): no night visits; the reply asked for a day time, so a night «agreed» is not saved (no follow-up
    // «كيف شفت البيت» later), unless the client already has a recorded visit (a serious buyer)
    if (time && (time >= "17:30" || time < "06:00")) {
      const seen = await db.from("viewings").select("id").eq("client_id", msg.client_id).eq("archived", false).eq("status", "done").limit(1);
      if (!(seen.data || []).length) return { ...out, applied: false, why: "r140_night" };
    }
    if (open) {
      // owner's decision, 6 Nov: any change the client makes is saved at once, whoever recorded the visit
      if (open.status !== "postponed" && open.viewing_date === date && (!time || open.viewing_time?.slice(0, 5) === time)) return { ...out, applied: false, why: "already_recorded" };
      w = await db.from("viewings").update({ viewing_date: date, viewing_time: time || open.viewing_time, status: "scheduled", notes: addNote() }).eq("id", open.id);
    } else {
      // R48: no new visit is booked from a chat on the other branch's number (the customer is sent to that number instead)
      if (["muscat", "barka"].includes(String(prop.branch_key))) {
        const cv = await db.from("whatsapp_conversations").select("route_key").eq("id", msg.conversation_id).maybeSingle();
        if (["muscat", "barka"].includes(String(cv.data?.route_key)) && !servesBranch(cv.data!.route_key, prop.branch_key)) return { ...out, applied: false, why: "other_branch" };
      }
      w = await db.from("viewings").insert({ company_id: msg.company_id, client_id: msg.client_id, property_id: prop.id, viewing_date: date, viewing_time: time || "16:00", duration_minutes: 30, status: "scheduled", notes: short(`${out.note || ""}${time ? "" : " (الساعة ما تحددت)"}`, 1000), ...provenance });
    }
  } else if (out.event === "done") {
    // R159 (sales review 3 Dec 2026, محسن 79475900: «أنا عند الفيلا» on 2 Dec was about the big villa, but with no clear property
    // the one open visit, 30 Nov for the small villa and postponed after «ما سمح وقتي», was marked done; the real visit was saved
    // apart 5 minutes later): «I saw it» with no clear property only closes an open visit of today or yesterday that is not postponed
    const fallbackOnly = !!open && open === only && !(out.property_id && open.property_id === out.property_id);
    const yesterday = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Muscat" }).format(new Date(Date.now() - 86400000));
    if (open && fallbackOnly && (open.status === "postponed" || String(open.viewing_date || "") < yesterday)) return { ...out, applied: false, why: "r159_stale_visit" };
    if (open) w = await db.from("viewings").update({ status: "done" }).eq("id", open.id);
    else if (prop) {
      // one real visit, one done viewing (Ahmed 10 Nov): "زرته" said again a few minutes later inserted 3 done viewings and a second deal card (7 Nov)
      const since14 = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Muscat" }).format(new Date(Date.now() - 14 * 86400000));
      const seen = await db.from("viewings").select("id").eq("client_id", msg.client_id).eq("property_id", prop.id).eq("archived", false).eq("status", "done").gte("viewing_date", since14).limit(1);
      if (seen.error) throw new Error(seen.error.message);
      if ((seen.data || []).length) return { ...out, applied: false, why: "already_recorded" };
      w = await db.from("viewings").insert({ company_id: msg.company_id, client_id: msg.client_id, property_id: prop.id, viewing_date: date && date <= today ? date : today, viewing_time: time, duration_minutes: 30, status: "done", notes: short(out.note, 1000), ...provenance });
    }
    else return { ...out, applied: false, why: "no_property" };
  } else if (out.event === "cancelled") {
    if (!open) return { ...out, applied: false, why: "nothing_to_cancel" };
    w = await db.from("viewings").update({ status: "cancelled", notes: addNote() }).eq("id", open.id);
  } else if (out.event === "postponed") {
    if (!open) return { ...out, applied: false, why: "nothing_to_postpone" };
    w = await db.from("viewings").update({ status: "postponed", notes: addNote() }).eq("id", open.id);
  }
  if (w?.error) throw new Error(w.error.message);
  return { ...out, applied: true };
}

Deno.serve(async (req) => {
  const headers = { ...cors(req), "content-type": "application/json; charset=utf-8" };
  const json = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s, headers });
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return json({ ok: false }, 405);
  const body = await req.json().catch(() => ({}));
  let message_id = body?.message_id;
  // the dry-run copy (whatsapp-reply-agent-dryrun) runs this same code: it can never send, even when the body leaves out dry_run (10 Nov)
  let forcedDry = false;
  try { forcedDry = new URL(req.url).pathname.includes("reply-agent-dryrun"); } catch (_) { forcedDry = String(req.url || "").includes("reply-agent-dryrun"); }
  // review only: never sends, never touches the CRM. An inline request is always a dry run, even when dry_run is left out
  let dry = body?.dry_run === true || body?.inline === true || forcedDry;
  // redo: the owner, from the approval screen, asks for a waiting draft to be rewritten following
  // their instruction ("ارسل له تفاصيل العقار"). The new reply replaces the draft and still waits for approval.
  let redo: { draftId: string; instruction: string; by: string } | null = null;
  // resume (11 Nov, Ahmed): «كمّل يا عقل» on a paused chat. The agent reads the whole chat again and answers the customer's
  // last message now, if nobody answered it; when it still cannot, the chat comes back to Ahmed with the reason.
  let resume = false;
  const resumeTarget = async (companyId: string | null, conversationId: string) => {
    let q = db.from("whatsapp_messages").select("id,company_id").eq("conversation_id", conversationId).eq("direction", "inbound")
      .order("message_timestamp", { ascending: false }).order("created_at", { ascending: false }).limit(1);
    if (companyId) q = q.eq("company_id", companyId);
    const r = await q.maybeSingle();
    return r.data?.id || null;
  };
  const secret = req.headers.get("x-crm-agent") || "";
  const ok = secret ? await db.rpc("crm_reply_agent_secret_ok", { p_secret: secret }) : null;
  // R174 (Ahmed 5 Dec 2026, Yousef Al-Nabhani: «سوي انت كل هذا» + a voice note «هذا الرد المقترح … هو اللي تسويه، لازم»): Ahmed
  // answered an alert about this client with a WhatsApp Reply (owner_alert_replies). The SQL221 tick calls this resume with
  // alert_reply_id once he stops writing; the agent carries out what he said now instead of waiting for the client's next
  // message. An inline dry run may pass alert_reply_id with resume_preview to test it.
  let alertResume: { id: string; eventId: string; evAt: string; alertText: string; said: string[]; hard?: boolean } | null = null;
  const loadAlertResume = async (replyId: string, convId: string) => {
    const r0 = await db.from("owner_alert_replies").select("id,alert_event_id,conversation_id").eq("id", replyId).maybeSingle();
    if (!r0.data?.alert_event_id || String(r0.data.conversation_id) !== convId) return null;
    // (review 5 Dec) only this round: the rows the SQL221 tick marked «called» just before calling (an earlier round was
    // already carried out); an inline dry run has none marked and reads the newest rows. Newest 12, oldest first.
    const [ev, cur, any] = await Promise.all([
      db.from("whatsapp_automation_events").select("payload,created_at").eq("id", r0.data.alert_event_id).maybeSingle(),
      db.from("owner_alert_replies").select("created_at,message_type,body").eq("alert_event_id", r0.data.alert_event_id).eq("resume_status", "called").order("created_at", { ascending: false }).limit(12),
      db.from("owner_alert_replies").select("created_at,message_type,body").eq("alert_event_id", r0.data.alert_event_id).order("created_at", { ascending: false }).limit(12),
    ]);
    const rowsR = (((cur.data || []) as any[]).length ? cur.data : any.data || []) as any[];
    const said = rowsR.slice().reverse().map((x: any) => String(x.body || "").trim() ? short(String(x.body).replace(/\s+/g, " "), 900)
      : x.message_type === "image" ? "(صورة)" : x.message_type === "audio" ? "(صوتية ما انفهمت)" : `(${x.message_type})`);
    return { id: replyId, eventId: String(r0.data.alert_event_id), evAt: String((ev.data as any)?.created_at || ""), alertText: short(String((ev.data as any)?.payload?.text || ""), 2500), said };
  };
  if (ok && !ok.error && ok.data === true && body?.resume === true && body?.conversation_id && !dry) {
    resume = true; message_id = await resumeTarget(null, String(body.conversation_id));
    if (body?.alert_reply_id) alertResume = await loadAlertResume(String(body.alert_reply_id), String(body.conversation_id));
  } else if (!ok || ok.error || ok.data !== true) {
    const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const u = jwt ? await db.auth.getUser(jwt) : null;
    const prof = u?.data?.user ? await db.from("profiles").select("id,company_id,role,is_active").eq("id", u.data.user.id).maybeSingle() : null;
    // 11 Nov (Ahmed): staff (manager, agent) may «كمّل يا عقل» too; every other caller action stays owner-only. Never on the
    // owner's private line, and a «دراسة سعر» chat stays with Ahmed (R26; whatsapp-inbox clears the hold first and checks it).
    const staffResume = !!prof?.data && ["manager", "agent"].includes(prof.data.role) && prof.data.is_active !== false
      && body?.resume === true && !!body?.conversation_id && !dry;
    if (staffResume) {
      const c = await db.from("whatsapp_conversations").select("route_key").eq("id", String(body.conversation_id)).eq("company_id", prof!.data.company_id).maybeSingle();
      if (!c.data || c.data.route_key === "owner") return json({ ok: false, error: "owner_only" }, 403);
    }
    if (!prof?.data || (prof.data.role !== "owner" && !staffResume) || prof.data.is_active === false) return json({ ok: false, error: "owner_only" }, 403);
    if (body?.resume === true && body?.conversation_id && !dry) {
      resume = true; message_id = await resumeTarget(prof.data.company_id, String(body.conversation_id));
      if (!message_id) return json({ ok: true, ignored: "nothing_to_answer" });
    } else {
    const instruction = short(body?.instruction, 1000);
    if (!body?.draft_id || !instruction) return json({ ok: false, error: "instruction_required" }, 400);
    const d = await db.from("whatsapp_reply_drafts").select("id,message_id,status,analysis").eq("id", String(body.draft_id)).eq("company_id", prof.data.company_id).maybeSingle();
    if (!d.data) return json({ ok: false, error: "draft_not_found" }, 404);
    if (d.data.status !== "pending") return json({ ok: false, error: "draft_not_pending" }, 409);
    // 14 Nov (Ahmed, three times on one draft): an order not to answer closes the draft at once, with no new reply
    if (noReplyOrder(instruction)) return json(await closeDraft(d.data.id, d.data.analysis, instruction, prof.data.id));
    redo = { draftId: d.data.id, instruction, by: prof.data.id };
    message_id = d.data.message_id;
    dry = forcedDry || d.data.analysis?.dry_run === true;
    }
  }
  if (!message_id) return json({ ok: false, error: "message_id_required" }, 400);
  // inline dry run (10 Nov): {dry_run:true, inline:true, message_id, brain_sha?} claims no draft and writes nothing (reads only), so it
  // also works on a message that already has a real draft; the answer comes back in the HTTP response
  const inline = !redo && dry && body?.inline === true;

  const m = await db.from("whatsapp_messages").select("id,company_id,conversation_id,client_id,direction,message_timestamp").eq("id", message_id).single();
  if (m.error || m.data.direction !== "inbound") return json({ ok: true, ignored: "not_inbound" });
  const msg = m.data;
  // a read-only look at what the visit watch would decide for this message
  if (body?.visit_test === true && ok?.data === true) return json(await watchVisit(msg, true));
  // a rewrite is reviewed like a dry run: the checks below that only decide whether to send are skipped
  const review = dry || !!redo;
  // never lets a visit problem get in the way of the reply
  const watch = async () => { if (review) return; try { const v = await watchVisit(msg); if (v?.applied) console.log("[reply-agent] visit", v.event); } catch (e) { console.error("[reply-agent] visit", String((e as any)?.message || e)); } };

  // let the customer finish typing; only the newest inbound message is answered
  const due = body?.due === true;
  if (!review && !resume && REPLY_DELAY_S > 0 && !due && Date.now() - new Date(msg.message_timestamp).getTime() < REPLY_DELAY_S * 1000) {
    return json({ ok: true, deferred: "reply_due_tick" });
  }
  if (!review && !resume && !due && REPLY_DELAY_S <= 0) await sleep(DEBOUNCE_MS);
  const latest = await db.from("whatsapp_messages").select("id").eq("conversation_id", msg.conversation_id).eq("direction", "inbound")
    .order("message_timestamp", { ascending: false }).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (!review && latest.data?.id !== msg.id) return json({ ok: true, ignored: "superseded" });
  // a bare greeting is usually followed by the question: give the customer a little longer
  if (!review && !resume && !due) {
    const lo = await db.from("whatsapp_messages").select("message_timestamp").eq("conversation_id", msg.conversation_id).eq("direction", "outbound")
      .order("message_timestamp", { ascending: false }).limit(1).maybeSingle();
    const burst = await db.from("whatsapp_messages").select("body,message_type").eq("conversation_id", msg.conversation_id).eq("direction", "inbound")
      .gt("message_timestamp", lo.data?.message_timestamp || "1970-01-01").limit(10);
    const GREET = /^\s*(السلام عليكم[\s\S]{0,30}|سلام[\s\S]{0,20}|مرحبا[\s\S]{0,20}|هلا[\s\S]{0,15}|مساء الخير|صباح الخير|كيف الحال[\s\S]{0,10}|عساك بخير|hi|hello|salam[\s\S]{0,15})\s*$/i;
    if ((burst.data || []).length && (burst.data || []).every((m: any) => m.message_type === "text" && GREET.test(String(m.body || "")))) {
      await sleep(25000);
      const l2 = await db.from("whatsapp_messages").select("id").eq("conversation_id", msg.conversation_id).eq("direction", "inbound")
        .order("message_timestamp", { ascending: false }).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (l2.data?.id !== msg.id) return json({ ok: true, ignored: "superseded" });
    }
  }

  let draftId = "";
  if (redo) draftId = redo.draftId;
  else if (resume) {
    // the message already had a run (it was handed to Ahmed): the same draft row is reopened, its earlier outcome kept
    const prev = await db.from("whatsapp_reply_drafts").select("id,status,error,analysis").eq("message_id", msg.id).maybeSingle();
    if (prev.data) {
      if (prev.data.status === "sent") return json({ ok: true, ignored: "already_answered" });
      // (Ahmed's note 22 Nov, أم محمود 74d9f11d: two «كمّل يا عقل» calls 4 seconds apart; the second found the draft «pending» from
      // the first, reopened it again, and both runs sent a reply.) A draft another run holds is left to that run.
      if (["pending", "sending", "approved"].includes(String(prev.data.status))) return json({ ok: true, ignored: "already_processing" });
      const reopened = await db.from("whatsapp_reply_drafts").update({ status: "pending", error: null, analysis: { ...(prev.data.analysis || {}), resumed: { from: prev.data.status, error: prev.data.error, at: new Date().toISOString() } } }).eq("id", prev.data.id).eq("status", prev.data.status).select("id").maybeSingle();
      if (!reopened.data) return json({ ok: true, ignored: "already_processed" });
      draftId = reopened.data.id;
    } else {
      const claim = await db.from("whatsapp_reply_drafts").insert({ company_id: msg.company_id, conversation_id: msg.conversation_id, message_id: msg.id, client_id: msg.client_id, status: "pending", analysis: { resumed: { from: null, at: new Date().toISOString() } } }).select("id").single();
      if (claim.error) return json({ ok: true, ignored: "already_processed" });
      draftId = claim.data.id;
    }
  }
  else if (!inline) {
    const claim = await db.from("whatsapp_reply_drafts").insert({ company_id: msg.company_id, conversation_id: msg.conversation_id, message_id: msg.id, client_id: msg.client_id, status: "pending", analysis: dry ? { dry_run: true } : {} }).select("id").single();
    if (claim.error) return json({ ok: true, ignored: "already_processed" });
    draftId = claim.data.id;
  }
  // a failed rewrite leaves the owner's waiting draft as it was; an inline dry run has no draft to mark
  const fail = async (why: string, status = "skipped") => { if (!redo && !inline) await db.from("whatsapp_reply_drafts").update({ status, error: why }).eq("id", draftId); return json({ ok: !redo, ignored: why, error: redo ? why : undefined, ...(inline ? { inline: true } : {}) }); };

  try {
    const [rtR, convR, clientR, routesR] = await Promise.all([
      db.from("whatsapp_automation_runtime").select("*").eq("company_id", msg.company_id).single(),
      db.from("whatsapp_conversations").select("*").eq("id", msg.conversation_id).single(),
      db.from("clients").select("id,name,phone,phone_normalized,followup_suppressed,notes,budget_min,budget_max,payment_method,purchase_timing").eq("id", msg.client_id).single(),
      db.from("company_lead_routes").select("route_key,whatsapp_number,meta_phone_number_id"),
    ]);
    const rt = rtR.data, conv = convR.data, client = clientR.data;
    if (!rt || (!review && rt.reply_agent_mode === "off")) return fail("agent_off");
    if (!conv || !client) return fail("context_missing", "failed");
    // SQL68: the owner's private line never gets drafts or replies from the agent.
    if (conv.route_key === "owner") return fail("owner_private_route");
    // R134: an inline dry run (writes and sends nothing) may test a muted chat with ignore_mute, e.g. the chat a mistake muted
    if (conv.agent_muted && !(inline && body?.ignore_mute === true)) { await watch(); return fail("agent_muted"); }
    const to = digits(client.phone_normalized || client.phone);
    const companyNumbers = (routesR.data || []).map((r: any) => digits(r.whatsapp_number)).filter(Boolean);
    if (companyNumbers.includes(to)) return fail("company_number");
    // Ahmed's own number and the staff phones are internal chats: never answered
    const staffR = await db.from("profiles").select("phone").eq("company_id", msg.company_id);
    const staffNums = (staffR.data || []).map((r: any) => digits(r.phone).slice(-8)).filter((x: string) => x.length === 8);
    if (staffNums.includes(to.slice(-8))) return fail("staff_number");
    if (!review && rt.mode === "test" && !(rt.allowed_customer_phones || []).map(digits).includes(to)) return fail("not_allowlisted");
    if (!(rt.allowed_routes || []).includes(conv.route_key)) return fail("route_blocked");
    const hardHandoff = !!conv.human_handoff_required && HARD_HANDOFF.test(String(conv.handoff_reason || ""));
    let silentOwner = false;
    // R89: the client confirmed a meeting or call time the office proposed, in a chat the agent stays out of → Ahmed is told
    // on WhatsApp from this branch number, once per proposal. An inline dry run sends nothing and shows the text.
    const meetingAlert = async (why: string) => {
      try {
        const r = await db.from("whatsapp_messages").select("direction,body,transcript,message_timestamp").eq("conversation_id", conv.id).lte("message_timestamp", msg.message_timestamp).order("message_timestamp", { ascending: false }).limit(8);
        const m = meetingConfirmed((r.data || []).reverse());
        if (!m) return null;
        const text = [`📅 العميل أكّد الموعد · ${conv.route_key === "barka" ? "بركاء" : "مسقط"}`, `الاسم: ${client.name || conv.customer_name || "عميل"}`, `الرقم: +${to}`, `رسالتنا: ${short(m.ours, 200)}`, `رده: ${short(m.said, 80)}`, "العقل ما رد عليه، الموعد عندك"].join("\n");
        if (inline) return json({ ok: true, inline: true, ignored: why, meeting_confirmed_alert: text });
        const key = `meeting_confirmed:${conv.id}:${m.at}`;
        const told = await db.from("whatsapp_automation_events").select("id").eq("company_id", msg.company_id).eq("action_type", "owner_notify").eq("status", "applied").eq("payload->>event_key", key).limit(1);
        if ((told.data || []).length) return null; // «نعم» then «بإذن الله» are two messages: one alert
        await fetch(`${SUPABASE_URL}/functions/v1/whatsapp-owner-hot-alert`, { method: "POST", headers: { "Content-Type": "application/json", "x-crm-agent": secret },
          body: JSON.stringify({ action: "notify_owner", company_id: msg.company_id, route_key: conv.route_key, text, event_key: key }) });
      } catch (e) { console.error("[reply-agent] meeting alert", String((e as any)?.message || e)); }
      return null;
    };
    if (body?.alert_reply_id && inline && body?.resume_preview === true && !alertResume) alertResume = await loadAlertResume(String(body.alert_reply_id), String(conv.id));
    // R174: Ahmed's own answer on the alert is his word on this chat: an open handoff (even a hard one) does not stop this run.
    // The handoff itself is only closed below when he answered the agent's own question and a reply went out.
    if (alertResume) {
      alertResume.hard = hardHandoff && /^\s*(تفاوض|مشتري جاد|دراسة سعر|اجتماع)\s*:/.test(String(conv.handoff_reason || ""));
      // (review 5 Dec) the client wrote after the alert (between the tick's check and this run): his new words come first
      if (alertResume.evAt && new Date(msg.message_timestamp).getTime() > new Date(alertResume.evAt).getTime()) return fail("client_wrote_after");
    }
    if (!review && hardHandoff && !alertResume) { await watch(); return (await meetingAlert("human_handoff_open")) || fail("human_handoff_open"); }
    if (!review && client.followup_suppressed) { await watch(); return fail("client_paused"); }

    // R1: Ahmed (or anyone in the office) typed in this chat and has not handed it back → stay out (fails closed).
    // Replaces the 6 Nov rule "carry on 30 seconds after Ahmed answers" that answered Tasnim mid-negotiation.
    // (an inline dry run with check_hold: true goes through the hold too, to test silentOwner; it writes nothing either way)
    if (!review || (inline && body?.check_hold === true)) {
      const hold = await db.rpc("crm_chat_hold", { p_conversation: conv.id });
      if (hold.error) { await watch(); return fail("hold_check_failed"); }
      if (hold.data === "manual_reply" && !alertResume) {
        // (Ahmed 22 Nov, عادل العامري 97f4e834: details and papers on 15 Nov while the office was typing, no price study until 22 Nov)
        // An owner's chat the office took is still read, silently, when he may have sent what a price study needs: an open owner
        // lead or a «seller» draft in this chat, and no open «دراسة سعر» task. Nothing is sent; see silentOwner after the model.
        const [lead, sold, task] = await Promise.all([
          db.from("owner_leads").select("id").eq("conversation_id", conv.id).eq("status", "open").limit(1),
          db.from("whatsapp_reply_drafts").select("id").eq("conversation_id", conv.id).eq("analysis->>category", "seller").limit(1),
          db.from("tasks").select("id").eq("client_id", client.id).ilike("title", "دراسة سعر%").eq("done", false).limit(1),
        ]);
        silentOwner = !resume && !redo && ((lead.data || []).length > 0 || (sold.data || []).length > 0) && !(task.data || []).length && !task.error;
        if (!silentOwner) { await watch(); return (await meetingAlert("staff_active")) || fail("staff_active"); }
      }
      if (hold.data === "negotiation" && !alertResume) { await watch(); return fail("human_handoff_open"); }
      if (hold.data === "muted") { await watch(); return fail("agent_muted"); }
    }
    // R87 (Ahmed 16 Nov 2026): the staff phoned this number as an owner or an advertiser («سجّل اتصال») and he now writes on
    // WhatsApp, usually to send what she asked for. The agent stays out and the chat goes to the office with the reason, until
    // someone hands it back (a handoff changed after the call) or presses «كمّل يا عقل». Fails open: with no answer from the
    // lookup the agent works as before. An inline dry run writes nothing.
    if (!review && !resume) {
      const called = await db.rpc("crm_staff_called", { p_company: msg.company_id, p_phone: to });
      const call = called.error ? null : called.data;
      const mine = /^\s*اتصال المكتب\s*:/.test(String(conv.handoff_reason || ""));
      if (call?.at && ((conv.human_handoff_required && mine) || new Date(call.at).getTime() > new Date(conv.handoff_updated_at || 0).getTime())) {
        if (!inline && !(conv.human_handoff_required && mine)) {
          const nowC = new Date().toISOString();
          await db.from("whatsapp_conversations").update({ human_handoff_required: true, handoff_updated_at: nowC, updated_at: nowC,
            handoff_reason: `اتصال المكتب: ${call.by || "الموظف"} اتصل على هذا الرقم (${call.kind === "owner" ? "مالك" : "معلن"}${call.name ? `، ${call.name}` : ""}) وهو الحين يرسل على الواتساب. الرد عندكم.` }).eq("id", conv.id);
        }
        await watch(); return fail("staff_called");
      }
    }
    await watch();
    // the owner of a property we list writes to us: Ahmed answers owners himself
    if (!review) {
      const ow = await db.from("owners").select("id,phone").eq("company_id", msg.company_id).limit(2000);
      const mine = (ow.data || []).filter((o: any) => digits(o.phone).slice(-8) && digits(o.phone).slice(-8) === to.slice(-8)).map((o: any) => o.id);
      if (mine.length) {
        const lp = await db.from("properties").select("id").in("owner_id", mine).in("status", ["available", "reserved"]).eq("archived", false).limit(1);
        if ((lp.data || []).length) return fail("property_owner");
      }
    }

    // R158 (Ahmed 3 Dec 2026, rulebook 1.19): the Muscat number is silent for three months (calls forward to Barka) and then
    // cancelled. A client who writes to it gets the unified number once (again after 30 days if he comes back) and nothing else:
    // no model run. The gates above still hold (a muted chat, a chat the office or Ahmed took, an owner of a listed property).
    if (UNIFIED_ON && conv.route_key === "muscat") {
      const said = await db.from("whatsapp_messages").select("body,message_timestamp").eq("conversation_id", conv.id).eq("direction", "outbound")
        .neq("delivery_status", "failed").ilike("body", "%رقم المكتب الموحد%").order("message_timestamp", { ascending: false }).limit(1);
      if (said.error) return fail("unified_check_failed");
      const lastAt = (said.data || []).length ? new Date(said.data![0].message_timestamp).getTime() : 0;
      if (lastAt && Date.now() - lastAt < 30 * 24 * 3600 * 1000) return fail("muscat_unified_already_sent");
      // (review 3 Dec: in approval mode a card already waiting with the same notice is not made again)
      if (!dry) {
        const waiting = await db.from("whatsapp_reply_drafts").select("id").eq("conversation_id", conv.id).in("status", ["pending", "approved", "sending"])
          .eq("analysis->>muscat_unified", "true").neq("id", draftId || "00000000-0000-0000-0000-000000000000").limit(1);
        if ((waiting.data || []).length) return fail("muscat_unified_waiting");
      }
      const burst = await db.from("whatsapp_messages").select("body,transcript").eq("conversation_id", conv.id).eq("direction", "inbound")
        .lte("message_timestamp", msg.message_timestamp).order("message_timestamp", { ascending: false }).limit(3);
      const greeted = (burst.data || []).some((h: any) => /السلام\s*عليكم|سلام\s*عليكم/.test(String(h.transcript || h.body || "")));
      const saidU = (burst.data || []).map((h: any) => String(h.transcript || h.body || "")).join(" ");
      const latinOnly = /[A-Za-z]{3}/.test(saidU) && !/[ء-ي]/.test(saidU);
      const lines = [...(greeted ? ["وعليكم السلام"] : []), ...MUSCAT_UNIFIED_LINES, ...(latinOnly ? [MUSCAT_UNIFIED_EN] : [])];
      const analysisU = { ...(dry ? { dry_run: true } : {}), muscat_unified: true, rule: "R158", reply_messages: lines, action: "none", category: "unified_number" };
      if (inline) return json({ ok: true, inline: true, forced_dry: forcedDry, reply_messages: lines, action: "none", handoff_reason: null, category: "unified_number", send_preview: [lines.join("\n")], analysis: analysisU });
      if (redo) return fail("muscat_unified_no_review");
      if (dry || rt.reply_agent_mode === "approval") {
        await db.from("whatsapp_reply_drafts").update({ analysis: analysisU, reply_messages: lines, status: "pending", error: null }).eq("id", draftId);
        return json({ ok: true, status: "awaiting_approval", muscat_unified: true });
      }
      const tokensU = await routeTokens(msg.company_id, conv.route_key);
      const phoneIdU = digits(conv.meta_phone_number_id);
      const bodyU = lines.join("\n");
      let wamid: string | null = null;
      try { wamid = await metaSend(tokensU, phoneIdU, to, { type: "text", text: { preview_url: false, body: bodyU } }); }
      catch (e) { console.error("[reply-agent] r158 send", String((e as any)?.message || e)); }
      const nowU = new Date().toISOString();
      if (wamid) {
        await db.from("whatsapp_messages").insert({ company_id: msg.company_id, conversation_id: conv.id, client_id: client.id, whatsapp_message_id: wamid,
          direction: "outbound", message_type: "text", sender_wa_id: phoneIdU, recipient_wa_id: to, body: bodyU, message_timestamp: nowU, delivery_status: "sent",
          actor_type: "automated", channel_source: "crm_reply_agent", raw_payload: { source: "reply_agent_r158_unified", draft_id: draftId } });
        await db.from("whatsapp_conversations").update({ last_message_at: nowU, last_outbound_at: nowU, updated_at: nowU }).eq("id", conv.id);
      }
      await db.from("whatsapp_reply_drafts").update({ analysis: analysisU, reply_messages: lines, status: wamid ? "sent" : "failed", error: wamid ? null : "send_failed", sent_at: wamid ? nowU : null }).eq("id", draftId);
      return json({ ok: !!wamid, muscat_unified: true, sent: !!wamid });
    }

    const [histR, propsR, rulesR, priorR] = await Promise.all([
      db.from("whatsapp_messages").select("id,whatsapp_message_id,reply_to_message_id,direction,message_type,body,transcript,media_id,actor_type,message_timestamp,delivery_status,matched_property_id,property_link_key,property_image_analysis,referral:raw_payload->referral")
        .eq("conversation_id", conv.id).lte("message_timestamp", msg.message_timestamp).order("message_timestamp", { ascending: false }).limit(60),
      db.from("properties").select("id,title,internal_name,type,area,wilayat,price,bedrooms,bathrooms,land_size,built_size,listing_purpose,public_details,description,map_url,visit_method,visit_instructions,lockbox_image_url,owner_id,branch_key,rental_terms,rented_units,price_negotiable,electricity_connected,water_connected")
        .eq("company_id", msg.company_id).eq("status", "available").eq("archived", false),
      db.from("whatsapp_reply_rules").select("id,situation,approved_reply,category,auto_send,auto_match_regex").eq("company_id", msg.company_id).eq("active", true).order("created_at", { ascending: false }).limit(40),
      db.from("whatsapp_reply_drafts").select("analysis,status").eq("conversation_id", conv.id).in("status", ["sent", "approved", "edited"]),
    ]);
    // 14 Nov 2026: a message Meta refused (delivery_status failed, e.g. 131042 when the free tier ran out on the Barka number)
    // never reached the customer, so it is not part of the chat the agent reads: otherwise the ad, the name question or the
    // branch line count as already sent and the customer is left without them.
    const history = (histR.data || []).reverse().filter((h: any) => !(h.direction === "outbound" && h.delivery_status === "failed"));
    // R135 adversarial tests: an inline dry run may add one made-up client message after the real chat (never on a real run)
    if (inline && typeof body?.probe_text === "string" && body.probe_text.trim()) {
      history.push({ ...(history.filter((h: any) => h.direction === "inbound").slice(-1)[0] || {}), id: "probe", direction: "inbound", actor_type: "client", message_type: "text", body: String(body.probe_text).slice(0, 1000), transcript: null, message_timestamp: new Date(Date.now()).toISOString() });
    }
    // R171 (Ahmed 4 Dec 2026: «العقل لازم يقرا المحادثات كاملة قبل ما يرد»): a chat longer than the 60 messages read in full
    // also carries the 140 before them, each line cut short, so the start of the story (what he asked, what was offered) is known
    let olderTranscript = "";
    try {
      const hd = (histR.data || []) as any[];
      if (hd.length >= 60) {
        const oR = await db.from("whatsapp_messages").select("direction,actor_type,message_type,body,transcript,message_timestamp,delivery_status")
          .eq("conversation_id", conv.id).lt("message_timestamp", hd[hd.length - 1].message_timestamp).order("message_timestamp", { ascending: false }).limit(140);
        olderTranscript = ((oR.data || []) as any[]).reverse()
          .filter((h: any) => !(h.direction === "outbound" && h.delivery_status === "failed") && !["reaction", "edit", "revoke", "system", "unsupported"].includes(h.message_type))
          .map((h: any) => {
            const when = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Muscat", day: "2-digit", month: "2-digit" }).format(new Date(h.message_timestamp));
            const t = h.transcript ? `[صوتية: ${h.transcript}]` : (h.body || `[${h.message_type}]`);
            return `[${when}] ${h.direction === "inbound" ? "العميل" : "المكتب"}: ${short(String(t).replace(/\s+/g, " "), 160)}`;
          }).join("\n");
      }
    } catch (_) { /* optional */ }
    const props = propsR.data || [];
    // decision 20 (Ahmed 18 Nov 2026): Ahmed's answer about water and electricity is kept on the property (utilities_note, SQL134)
    // so the agent answers it to this client and every one after. Read on its own: before the column exists the error is ignored.
    try {
      const un = props.length ? await db.from("properties").select("id,utilities_note").in("id", props.map((p: any) => p.id)) : null;
      if (un && !un.error) for (const r of (un.data || []) as any[]) { const p: any = props.find((x: any) => x.id === r.id); if (p && r.utilities_note) p.utilities_note = r.utilities_note; }
    } catch (_) { /* no column yet */ }
    // SQL160 (27 Nov 2026): Ahmed's saved answers. A question that went to him (R41) and that he answered by hand is kept
    // once he taps «احفظ» in the CRM: on the property (shown on its line) or general (its own block). Read on its own:
    // before the table exists the error is ignored and nothing changes.
    let generalAnswers: any[] = [];
    try {
      const sa = await db.from("agent_saved_answers").select("id,property_id,question,answer").eq("company_id", msg.company_id).eq("status", "active")
        .order("decided_at", { ascending: false }).limit(80);
      if (sa && !sa.error) for (const r of (sa.data || []) as any[]) {
        if (!r.property_id) { if (generalAnswers.length < 25) generalAnswers.push(r); continue; }
        const p: any = props.find((x: any) => x.id === r.property_id);
        if (p) (p.savedAnswers ||= []).length < 8 && p.savedAnswers.push(r);
      }
    } catch (_) { /* no table yet */ }
    // R135 (reply audit 29 Nov): twin units of one building («فيلا رضوان الصومحان الجنوبيه 69 -2» and «-3»: same location link,
    // price, land and built area) are one ad to the client. Ahmed's saved answers were split between them (1 and 4), so a question
    // about one unit missed the answer saved on the other. Twins share their saved answers.
    const twinKey = (p: any) => p.map_url ? [p.map_url, p.type, Number(p.price || 0), Number(p.land_size || 0), Number(p.built_size || 0)].join("|") : "";
    for (const p of props as any[]) {
      const k = twinKey(p); if (!k) continue;
      for (const q of props as any[]) if (q.id !== p.id && twinKey(q) === k) for (const a of q.savedAnswers || [])
        if (!(p.savedAnswers ||= []).some((x: any) => x.id === a.id || x.question === a.question) && p.savedAnswers.length < 8) p.savedAnswers.push(a);
    }
    // R134 / SQL174: the drive from each property's own location (cached; computed once per location link)
    try { await attachDistances(props); } catch (e) { console.error("[reply-agent] distances", String((e as any)?.message || e)); }
    try { await attachClientDistances(props, history.filter((h: any) => h.direction === "inbound").slice(-6).map((h: any) => String(h.body || "")).join("\n")); } catch (_) { /* never in the way */ }
    // decision 42 (Ahmed 18 Nov 2026: «العقل يبلغه أكيد»): a sold / reserved notice that was skipped because the client wrote
    // after it was queued (kind property_sold, status skipped, reason sold_client_wrote_after, older rows client_wrote_after) is
    // said by the agent in its first reply, while the property is still gone (not in the available list). Then its reason
    // becomes told_by_agent (the status stays skipped: the queue's status check has no other value for it).
    let soldUntold: any[] = [];
    try {
      const sq = await db.from("whatsapp_outreach_queue").select("id,property_id,messages,created_at").eq("conversation_id", conv.id).eq("kind", "property_sold")
        .eq("status", "skipped").in("reason", ["sold_client_wrote_after", "client_wrote_after"]).order("created_at", { ascending: false }).limit(5);
      soldUntold = ((sq.data || []) as any[]).filter((r: any) => r.property_id && !props.some((p: any) => p.id === r.property_id)
        && Array.isArray(r.messages) && /انحجز|انباع/.test(String(r.messages[0] || ""))
        // R132 (Hamza 98272287, 28 Nov: told «الفيلا اللي سألت عنها انحجزت» on 18 Nov, and the notice opened his reply again 10 days
        // later, before the new villa, so it read as if the new one was reserved): a notice already said in the chat is not said again
        && !history.some((h: any) => h.direction === "outbound" && /انحجز|انباع|ابتاع/.test(String(h.body || "")) && (!r.created_at || new Date(h.message_timestamp || 0).getTime() >= new Date(r.created_at).getTime() - 60000)));
    } catch (_) { /* the notice queue could not be read: nothing is added */ }
    const soldLine = soldUntold.length ? String(soldUntold[0].messages[0]).trim() : "";
    // R2: the customer's visits, so the agent knows whether a price talk can start (only after a visit).
    // Listed by a neutral label (type, area, price): the office title carries the owner's name (10 Nov)
    const visR = await db.from("viewings").select("property_id,viewing_date,viewing_time,status,properties(type,area,wilayat,price,listing_purpose)").eq("client_id", msg.client_id).eq("archived", false)
      .order("viewing_date", { ascending: false }).limit(20);
    const visits = visR.data || [];
    const visitedIds = new Set<string>(visits.filter((v: any) => v.status === "done" && v.property_id).map((v: any) => v.property_id));
    const VIS_AR: Record<string, string> = { done: "زارها", scheduled: "موعد محجوز", confirmed: "موعد مؤكد", postponed: "تأجلت", cancelled: "انلغت", no_show: "ما حضر" };
    const visitsText = visits.length
      ? visits.map((v: any) => `- ${neutralLabel(v.properties)} | ${v.viewing_date || ""}${v.viewing_time ? ` ${String(v.viewing_time).slice(0, 5)}` : ""} | ${VIS_AR[v.status] || v.status} | property_id=${v.property_id || ""}`).join("\n")
      : "ما في أي زيارة مسجلة لهذا العميل";
    // R16: a booked visit whose day (and hour, when there is one) has passed counts as seen
    const dayM = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Muscat" }).format(new Date());
    const hmM = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Muscat", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
    const visitPassed = (v: any) => ["scheduled", "confirmed"].includes(v.status) && !!v.viewing_date
      && (v.viewing_date < dayM || (v.viewing_date === dayM && !!v.viewing_time && String(v.viewing_time).slice(0, 5) <= hmM));
    // the ad text for each property: its description, or else the longest caption of a reel about it
    const capR = props.length ? await db.from("instagram_media_catalog").select("property_id,caption,permalink,likes,comments").in("property_id", props.map((p: any) => p.id)) : { data: [] };
    // R75: a reel whose note in the marketing journal says «من الداخل» is the property's video of the inside
    const insideR = props.length ? await db.from("property_marketing_events").select("property_id,url").in("property_id", props.map((p: any) => p.id)).ilike("notes", "%من الداخل%").order("published_at", { ascending: false }) : { data: [] };
    for (const p of props as any[]) {
      p.videoInside = (((insideR as any).data || []).find((e: any) => e.property_id === p.id && /^https:\/\/(www\.)?instagram\.com\//.test(String(e.url || ""))) || {}).url || null;
      // the video to send when someone asks for it: the reel of this property that did best
      // (17 Nov: two reels of an available Al Sawmhan unit were re-captioned «تم البيع Sold out … نبارك للشاري» when its sibling
      // sold; one went to a customer as «the video» and the office deleted it. A reel whose caption says sold is never this
      // property's video or ad text.)
      const soldCap = (c: any) => /تم\s*البيع|sold\s*out|نبارك\s*للشاري/i.test(String(c.caption || ""));
      // (Ahmed, same evening: units 1, 2 and 3 of one owner share their reels on purpose, «حتى لو سوينا عليه تم البيع عادي»:
      // the reel still goes for the units left. A reel without «تم البيع» is preferred when there is one; the sold caption
      // text itself is never used as the ad, below.)
      const vids = ((capR as any).data || []).filter((c: any) => c.property_id === p.id && /^https:\/\/(www\.)?instagram\.com\//.test(String(c.permalink || "")))
        .sort((a: any, b: any) => (soldCap(a) ? 1 : 0) - (soldCap(b) ? 1 : 0) || (Number(b.likes || 0) + Number(b.comments || 0)) - (Number(a.likes || 0) + Number(a.comments || 0)));
      p.video = vids[0]?.permalink || null;
      const caps = ((capR as any).data || []).filter((c: any) => c.property_id === p.id && !soldCap(c)).map((c: any) => publicText(c.caption)).sort((a: string, b: string) => b.length - a.length);
      // R134: the office also writes its own notes in description (owner, margin, deed, «المشتري الثاني مب جاد»): «هامش التفاوض
      // 1000 فقط» went to a buyer (95899468, 28 Nov) and «جنب الفيلا الكبيرة لنفس المالك» to two. A sentence with an office note
      // never becomes ad text, and with an ad written (public_details) the description is not used as the ad at all.
      p.marketing = [publicText(p.public_details), p.public_details ? "" : adText(p.description), caps[0] || ""].sort((a: string, b: string) => b.length - a.length)[0] || ""; // the fullest ad text wins
    }
    // 15 Nov 2026 (dry run, three chats): the reel of a group of similar units is saved on one unit, so a photo request about
    // another unit ended as a handoff «ما عندنا رابط فيديو». A unit with no reel uses the reel of its sibling: same owner,
    // area and type, price within 10%.
    for (const p of props as any[]) {
      if (p.video) continue;
      const sib = (props as any[]).find((q: any) => q.video && q.id !== p.id && q.owner_id && q.owner_id === p.owner_id && q.area === p.area && q.type === p.type
        && Math.abs(Number(q.price || 0) - Number(p.price || 0)) <= 0.1 * Number(p.price || 0));
      if (sib) p.video = sib.video;
    }
    // A/B/C test: each pinned reply shows the model one wording, picked at random among the active ones
    const ruleIds = (rulesR.data || []).map((r: any) => r.id);
    const varR = ruleIds.length ? await db.from("whatsapp_reply_variants").select("rule_id,label,reply,status").in("rule_id", ruleIds).eq("active", true) : { data: [] };
    const pickedVariant: Record<string, { label: string; reply: string }> = {};
    for (const r of rulesR.data || []) {
      const pool = [{ label: "A", reply: r.approved_reply }, ...((varR as any).data || []).filter((v: any) => v.rule_id === r.id)];
      // a proven wording ("winner") is used 8 times in 10; the rest of the time the others keep being tested
      const winners = pool.filter((v: any) => v.status === "winner");
      const testing = pool.filter((v: any) => v.status !== "winner");
      const from = winners.length && (!testing.length || Math.random() < 0.8) ? winners : (testing.length ? testing : pool);
      pickedVariant[r.id] = from[Math.floor(Math.random() * from.length)];
    }
    const budgetAskedBefore = (priorR.data || []).some((d: any) => d.analysis?.budget_asked_now === true);
    const tokens = await routeTokens(msg.company_id, conv.route_key);
    const pr = await db.from("whatsapp_agent_prompts").select("key,content").in("key", ["brain", "brain_base", "knowledge"]);
    let BRAIN = (pr.data || []).find((x: any) => x.key === "brain")?.content || "";
    let INVESTOR_KNOWLEDGE = (pr.data || []).find((x: any) => x.key === "knowledge")?.content || "";
    // dry run only: try a brain from a repo commit (plus Ahmed's open CRM notes) before it goes live. The same commit's
    // knowledge.ts goes with it (10 Nov): R18's figures live there, and agent-prompt-sync publishes the two files together
    if (dry && /^[0-9a-f]{40}$/.test(String(body?.brain_sha || ""))) {
      const r = await fetch(`https://raw.githubusercontent.com/omanvilla/habib-crm/${body.brain_sha}/supabase/functions/whatsapp-reply-agent/brain.ts`);
      const m = r.ok ? (await r.text()).match(/=\s*`([\s\S]*)`;?\s*$/) : null;
      const base = (pr.data || []).find((x: any) => x.key === "brain_base")?.content || "";
      if (m && m[1].length > 2000) BRAIN = m[1] + (base && BRAIN.startsWith(base) ? BRAIN.slice(base.length) : "");
      const rk = await fetch(`https://raw.githubusercontent.com/omanvilla/habib-crm/${body.brain_sha}/supabase/functions/whatsapp-reply-agent/knowledge.ts`);
      const mk = rk.ok ? (await rk.text()).match(/=\s*`([\s\S]*)`;?\s*$/) : null;
      if (mk && mk[1].length > 1000) INVESTOR_KNOWLEDGE = mk[1];
    }
    // decision 15 (Ahmed 18 Nov 2026: «يوقف لحاله 30 نوفمبر»): the zero-down offer of Sultan Haitham City ends 30 Nov 2026. From
    // 1 Dec its lines (each written on a line of its own in brain.ts and knowledge.ts) leave the prompt, and the reply guard below
    // takes out any line that still names it. The three pinned replies about it are switched off in the CRM on 1 Dec.
    const ZERO_DOWN = /بدون\s*دفع[ةه]\s*مقدم[ةه]|صفر\s*(ال)?مقدم|دفع[ةه]\s*صفر|zero\s*down/i;
    const zeroDownOver = dayM >= "2026-12-01";
    if (zeroDownOver) {
      BRAIN = BRAIN.split("\n").filter((l: string) => !ZERO_DOWN.test(l)).join("\n")
        + "\n- عرض مدينة السلطان هيثم بدون مقدم انتهى 30 نوفمبر 2026: لا تعرضه، واللي يسأل عنه قل إن العرض انتهى وكمل بسطر الاسعار والاجتماع (R18، R19).";
      INVESTOR_KNOWLEDGE = INVESTOR_KNOWLEDGE.split("\n").filter((l: string) => !ZERO_DOWN.test(l)).join("\n");
    }
    if (BRAIN.length < 2000) return fail("prompt_missing", "failed");

    // understand the latest voice notes
    const pendingAudio = history.filter((h: any) => h.direction === "inbound" && h.message_type === "audio" && !h.transcript && h.media_id).slice(-3);
    for (const a of pendingAudio) {
      const ctx = history.filter((h: any) => String(h.message_timestamp) < String(a.message_timestamp)).slice(-8)
        .map((h: any) => `${h.direction === "inbound" ? "العميل" : "المكتب"}: ${short(h.transcript || h.body || `[${h.message_type}]`, 300)}`).join("\n");
      // an inline dry run reads the voice note but keeps neither the transcript nor the audio copy
      const v = await transcribeVoice(tokens, a.media_id, GRAPH, ctx, inline ? undefined : (b, m) => db.storage.from("whatsapp-voice").upload(`${msg.company_id}/${a.media_id}`, b, { contentType: m, upsert: true }));
      if (v) {
        a.transcript = v.unclear ? `${v.text} (الصوت مو واضح كامل)` : v.text;
        if (!inline) await saveVoice(a.id, { ...v, text: a.transcript });
      }
    }

    // what the shared reels are about
    const codes = new Set<string>();
    for (const h of history) {
      const k = String(h.property_link_key || "");
      if (k.startsWith("instagram:")) codes.add(k);
      const mm = String(h.body || "").match(IG_RE);
      if (mm) codes.add(`instagram:${mm[1]}`);
      const rk = referralKeyOf(h);
      if (rk) codes.add(rk);
    }
    // Facebook links: the key as sent (often a share code), then the real video/post id read from Facebook (cached).
    const fbOf: Record<string, { sent: string; key: string; caption: string | null; page_id: string | null }> = {};
    try {
      const sent: { id: string; url: string; key: string }[] = [];
      for (const h of history) {
        const urls = String(h.body || "").match(FB_URL_RE) || [];
        const ref = String(h.referral?.source_url || "");
        if (ref) urls.push(ref);
        for (const url of urls) { const key = facebookKeyOf(url); if (key) { sent.push({ id: h.id, url, key }); break; } }
      }
      if (sent.length) {
        const keys = [...new Set(sent.map((x) => x.key))];
        const cached = await db.from("facebook_link_cache").select("link_key,resolved_key,page_id,caption,status,fetched_at").in("link_key", keys);
        const cache: Record<string, any> = {};
        for (const c of cached.data || []) cache[c.link_key] = c;
        let reads = 0;
        for (const x of sent) {
          let c = cache[x.key];
          const stale = c && c.status === "unreadable" && Date.now() - Date.parse(c.fetched_at) > 6 * 3600000;
          if ((!c || stale) && reads < 3) {
            reads++;
            const got = await readFacebookLink(x.url).catch(() => null);
            c = got ? { link_key: x.key, ...got, status: "resolved" } : { link_key: x.key, resolved_key: x.key.startsWith("facebook:") ? x.key : null, page_id: null, caption: null, status: "unreadable" };
            cache[x.key] = c;
            if (!inline) await db.from("facebook_link_cache").upsert({ ...c, fetched_at: new Date().toISOString() }); // an inline dry run writes nothing
          }
          const key = c?.resolved_key || x.key;
          fbOf[x.id] = { sent: x.key, key, caption: c?.caption || null, page_id: c?.page_id || null };
          codes.add(key); codes.add(x.key);
        }
      }
    } catch (e) { console.error("[reply-agent] facebook links", String((e as any)?.message || e)); }
    const reels: Record<string, any> = {};
    if (codes.size) {
      const r = await db.from("instagram_media_catalog").select("link_key,caption,property_id,state,project_id").eq("company_id", msg.company_id).in("link_key", [...codes]);
      for (const x of r.data || []) reels[x.link_key] = x;
      // a video can belong to an investment project, or count for identical properties
      const projectIds = [...new Set((r.data || []).map((x: any) => x.project_id).filter(Boolean))];
      if (projectIds.length) {
        const pr = await db.from("investment_projects").select("id,name,developer").in("id", projectIds);
        for (const x of Object.values(reels) as any[]) x.project = (pr.data || []).find((y: any) => y.id === x.project_id) || null;
      }
      const ev = await db.from("property_marketing_events").select("link_key,property_id").eq("company_id", msg.company_id).in("link_key", [...codes]);
      // Facebook: a video saved on a property (journal channel facebook) or read from the link
      for (const f of Object.values(fbOf)) if (!reels[f.key]) reels[f.key] = { link_key: f.key, caption: f.caption, property_id: null, state: null, facebook: true };
      for (const e of ev.data || []) if (reels[e.link_key]) (reels[e.link_key].propertyIds ||= []).push(e.property_id);
      // a share link saved on the property as it was copied (facebook-share:...) counts for the video it opens
      for (const f of Object.values(fbOf)) if (f.sent !== f.key) for (const e of ev.data || []) if (e.link_key === f.sent && !(reels[f.key].propertyIds || []).includes(e.property_id)) (reels[f.key].propertyIds ||= []).push(e.property_id);
      for (const f of Object.values(fbOf)) { const r = reels[f.key]; r.facebook = true; if (!r.caption && f.caption) r.caption = f.caption; if (!r.property_id && r.propertyIds?.length === 1) r.property_id = r.propertyIds[0]; }
    }

    // recently sold or booked: the agent must recognise them and answer with the sold rule, never offer them
    let soldList = "";
    let soldRows: any[] = [];
    // R38 (Ahmed 12 Nov 2026, SQL97): a unit that was sold or booked while a unit of its group (same owner, area and kind, near
    // specifications) is still available. The customer hears «انحجزت وحدة منها والمتبقي …» and is shown the remaining unit,
    // never a bare «انباع» and never another alternative. The sentence comes from crm_unit_groups, the same one the notices use.
    let unitGroups: any[] = [];
    try { const ug = await db.rpc("crm_unit_groups", { p_company: msg.company_id }); if (!ug.error && Array.isArray(ug.data)) unitGroups = ug.data; } catch (_) { /* optional */ }
    const groupOf = (id: any) => unitGroups.find((g: any) => g.property_id === id);
    const remainingIds = new Set<string>(unitGroups.flatMap((g: any) => (g.remaining_ids || []) as string[]));
    // the reel of a group is often saved on the units still available, so a customer who sends it is linked to an available
    // unit: that unit carries the same sentence in the available list («من مجموعة انحجزت منها وحدة»)
    const groupOfRemaining = (id: any) => unitGroups.find((g: any) => ((g.remaining_ids || []) as string[]).includes(id));
    try {
      // newest first (8 Nov: with 55 sold rows and no order, a property sold today could miss the 40), archived ones included
      // (a property sold elsewhere is often archived, and its old reels still bring questions)
      const sr = await db.from("properties").select("id,type,area,wilayat,price,status,title,map_url").eq("company_id", msg.company_id).in("status", ["sold", "reserved"])
        .gte("updated_at", new Date(Date.now() - 150 * 86400000).toISOString()).order("updated_at", { ascending: false }).limit(40);
      soldRows = sr.data || [];
      soldList = (sr.data || []).map((p: any) => `- ${typeAr(p.type)} | ${[p.area, p.wilayat].filter(Boolean).join("، ")} | ${p.price ? Number(p.price).toLocaleString("en-US") + " ريال" : ""} | ${p.status === "sold" ? "انباع" : "انحجز"}${groupOf(p.id) ? ` | وحدة من مجموعة: ${groupOf(p.id).line} | المتبقي متاح: ${(groupOf(p.id).remaining_ids || []).join(" و ")}` : ""}`).join("\n");
    } catch (_) { /* optional */ }
    // R24 (Ahmed 10 Nov): archived but not sold (withdrawn, contract ended, rented...) in the last 150 days: "ما متوفر حالياً", never "انباع".
    // Duplicate and test records are left out. Before the archive reasons exist (contract A) the same rows are read without them.
    let goneList = "";
    let goneRows: any[] = [];
    try {
      const since = new Date(Date.now() - 150 * 86400000).toISOString();
      const goneQ = (cols: string) => db.from("properties").select(cols).eq("company_id", msg.company_id).eq("archived", true).in("status", ["withdrawn", "not_available"])
        .gte("archived_at", since).order("archived_at", { ascending: false }).limit(40);
      let gr: any = await goneQ("id,type,area,wilayat,price,listing_purpose,status,archive_reason,map_url");
      if (gr.error) gr = await goneQ("id,type,area,wilayat,price,listing_purpose,status,map_url");
      goneRows = ((gr.data || []) as any[]).filter((p: any) => !["duplicate", "test_record"].includes(String(p.archive_reason || "")));
      goneList = goneRows.map((p: any) => `- ${neutralLabel(p)} | ${ARCHIVE_REASON_AR[String(p.archive_reason || "")] || "ما عاد متوفر"}`).join("\n");
    } catch (_) { /* optional */ }
    // the same customer may be talking to the other branch number too
    let otherRoute = "";
    let otherConvId: string | null = null;
    try {
      const oc = await db.from("whatsapp_conversations").select("id,route_key").eq("company_id", msg.company_id).eq("customer_wa_id", conv.customer_wa_id).neq("id", conv.id).neq("route_key", "owner").limit(1).maybeSingle();
      if (oc.data) {
        otherConvId = oc.data.id;
        const om = await db.from("whatsapp_messages").select("direction,message_type,body,transcript,message_timestamp").eq("conversation_id", oc.data.id).order("message_timestamp", { ascending: false }).limit(20);
        // R167 (4 Dec 2026, owner هيثم 92288793 sent the deed, sketch and completion certificate on the old Muscat number; on the unified
        // Barka number he would have been asked for them again): 20 messages with their day, attachments named, and what he sent
        // there is never asked again.
        otherRoute = `محادثة نفس العميل على الرقم الثاني (${oc.data.route_key === "barka" ? "بركاء" : "مسقط"}، الأقدم أولاً). هذي نفس المحادثة معه: أي شي أرسله أو قاله هناك (أوراق، صور، سعر، اسم، موعد) معروف، لا تطلبه منه مرة ثانية ولا تسأله عنه، وكمّل من وين وصلنا (R167):\n` + (om.data || []).reverse().map((x: any) => `[${muscatStamp(x.message_timestamp)}] ${x.direction === "inbound" ? "العميل" : "المكتب"}: ${short(x.transcript || x.body || (({ image: "[صورة أرسلها]", document: "[ملف أرسله: مستند/ملكية/كروكي]", video: "[فيديو]", audio: "[صوتية]", location: "[لوكيشن]", sticker: "[ملصق]" } as any)[String(x.message_type || "")] || `[${x.message_type}]`), 300)}`).join("\n");
      }
    } catch (_) { /* optional */ }
    // Dry run 10 Nov: a buyer standing at the location we sent was told «انباعت، الموقع كان لها» although that map belonged to the
    // available villa. Every map link in the chat now says which property it is and whether it is still available.
    const mapKey = (u: any) => String(u || "").trim().split("?")[0].replace(/\/+$/, "");
    const mapOwners: { key: string; label: string; state: string }[] = [];
    for (const p of props as any[]) if (p.map_url) mapOwners.push({ key: mapKey(p.map_url), label: neutralLabel(p), state: "متوفر حالياً" });
    for (const p of soldRows) if (p.map_url) mapOwners.push({ key: mapKey(p.map_url), label: neutralLabel(p), state: p.status === "reserved" ? "انحجز" : "انباع" });
    for (const p of goneRows) if (p.map_url) mapOwners.push({ key: mapKey(p.map_url), label: neutralLabel(p), state: "ما عاد متوفر (مو مباع)" });
    const mapNote = (text: string) => {
      const links = String(text || "").match(/https?:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|(www\.)?google\.[a-z.]+\/maps)[^\s]*/gi) || [];
      const hits = links.map((l) => mapOwners.find((o) => o.key && mapKey(l) === o.key)).filter(Boolean) as any[];
      return hits.length ? ` {هذا اللوكيشن لعقار: ${hits.map((o) => `${o.label} — ${o.state}`).join(" / ")}}` : "";
    };
    // R161 (Ahmed 4 Dec 2026: «الشخص يسوي ريبلاي على رسالة محددة … العقل ما يقدر يفهم كذا»): a message that quotes another
    // (WhatsApp reply on a text, photo or voice note) carries the quoted message, so the model knows what he is answering
    const quoteIds = [...new Set(history.map((h: any) => String(h.reply_to_message_id || "")).filter((q: string) => q && !history.some((x: any) => x.whatsapp_message_id === q)))];
    const quoteMore = quoteIds.length ? ((await db.from("whatsapp_messages").select("whatsapp_message_id,direction,message_type,body,transcript,matched_property_id").in("whatsapp_message_id", quoteIds.slice(0, 30))).data || []) : [];
    const quoteOf = (h: any) => h.reply_to_message_id ? [...history, ...quoteMore].find((x: any) => x.whatsapp_message_id === h.reply_to_message_id) || null : null;
    const transcript = history.map((h: any) => {
      const who = h.direction === "inbound" ? "العميل" : (h.actor_type === "human" ? "المكتب (شخص)" : "المكتب (رد سابق منك)");
      let text = h.transcript ? `[رسالة صوتية: ${h.transcript}]` : (h.body || (h.message_type === "audio" ? "[رسالة صوتية ما انفهمت]" : `[${h.message_type}]`));
      const key = fbOf[h.id]?.key || String(h.property_link_key || "") || ((String(h.body || "").match(IG_RE) || [])[1] ? `instagram:${String(h.body).match(IG_RE)![1]}` : "") || (reels[referralKeyOf(h)] ? referralKeyOf(h) : "");
      const reel = key ? reels[key] : null;
      let extra = "";
      // R142 (30 Nov 2026: the Meta ad button «أبي أزور فيلا الرميس اليوم» got «64 او 72 ؟» four times, and the ad's own post link
      // got nothing for 6 h): a message that came from an ad carries the ad's headline and text, so the model knows the property
      if (h.referral && (h.referral.headline || h.referral.body)) extra += ` {جاي من إعلان ممول. عنوانه: «${short(String(h.referral.headline || ""), 120)}». نصه: ${short(String(h.referral.body || ""), 300).replace(/\n+/g, " / ")}${reel?.property_id ? "" : ". حدد العقار من السعر والمواصفات اللي في الإعلان ولا تسأله أي وحدة"}}`;
      if (reel?.facebook) extra += reel.property_id
        ? ` {منشور فيسبوك من صفحتنا${reel.caption ? `. وصفه: ${short(reel.caption, 300).replace(/\n+/g, " / ")}` : ""} | عقار مرتبط: ${reel.property_id}}`
        : reel.caption
          ? ` {منشور فيسبوك (الوصف مقروء من الرابط، مو مربوط بعقار): ${short(reel.caption, 400).replace(/\n+/g, " / ")}. حدد العقار من القائمة بالمواصفات، وإذا ما تطابق شي اسأل مثل الريل المو مسجل}`
          : " {منشور فيسبوك ما قدرنا نقرأ وصفه: عامله مثل الريل المو مسجل}";
      else if (reel) extra += ` {ريل من حسابنا. وصفه: ${short(reel.caption, 300).replace(/\n+/g, " / ")}${reel.property_id ? ` | عقار مرتبط: ${reel.property_id}` : ""}${reel.project ? ` | عن مشروع استثماري: ${reel.project.name}${reel.project.developer ? ` للمطور ${reel.project.developer}` : ""}` : ""}${(reel.propertyIds || []).length > 1 ? ` | نفس الفيديو لعقارات متطابقة: ${reel.propertyIds.join(" و ")}، إذا واحد راح اعرض الثاني المتوفر` : ""}}`;
      else if (key) extra += " {ريل ما عرفنا وصفه}";
      // R6: say plainly when the property behind a reel or message was sold, so the sold rule applies (old reels of sold villas)
      const soldOf = (id: any) => soldRows.find((s: any) => s.id === id);
      const sold = soldOf(reel?.property_id) || soldOf(h.matched_property_id) || (reel?.propertyIds || []).map(soldOf).find(Boolean);
      const soldGroup = sold ? groupOf(sold.id) : null;
      if (sold && !props.some((p: any) => p.id === reel?.property_id || p.id === h.matched_property_id)) extra += soldGroup
        ? ` {هذا العقار وحدة من مجموعة وحدات متشابهة: ${typeAr(sold.type)} ${sold.area || ""} ${sold.price ? Math.round(Number(sold.price) / 1000) + " الف" : ""}. ${soldGroup.line}. المتبقي متاح: ${(soldGroup.remaining_ids || []).join(" و ")}. قل له هذا السطر واعرض الوحدة المتبقية، لا تقول انباع وخلاص ولا تعرض بديل ثاني (R38)}`
        : ` {هذا العقار ${sold.status === "reserved" ? "انحجز" : "انباع"}: ${typeAr(sold.type)} ${sold.area || ""} ${sold.price ? Math.round(Number(sold.price) / 1000) + " الف" : ""}. طبق قاعدة المباع واعرض أقرب متاح}`;
      // R24: archived without being sold (withdrawn, contract ended): no longer available, and never called sold
      const goneOf = (id: any) => goneRows.find((s: any) => s.id === id);
      const gone = sold ? null : (goneOf(reel?.property_id) || goneOf(h.matched_property_id) || (reel?.propertyIds || []).map(goneOf).find(Boolean));
      if (gone && !props.some((p: any) => p.id === reel?.property_id || p.id === h.matched_property_id)) extra += ` {هذا العقار ما عاد متوفر (مو مباع): ${typeAr(gone.type)} ${gone.area || ""} ${gone.price ? Math.round(Number(gone.price) / 1000) + " الف" : ""}. قول ما متوفر حالياً ولا تقول انباع، واعرض أقرب متاح}`;
      extra += mapNote(h.body);
      const q161 = quoteOf(h);
      if (q161) extra += ` {${quoteNote(q161)}}`;
      else if (h.reply_to_message_id) extra += " {رد على رسالة قديمة ما عندنا نصها}";
      if (h.matched_property_id) extra += ` {عقار مرتبط: ${h.matched_property_id}}`;
      if (h.property_image_analysis) extra += ` {تحليل الصورة: ${short(JSON.stringify(h.property_image_analysis), 300)}}`;
      const when = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Muscat", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(h.message_timestamp));
      return `[${when}] ${who}: ${short(text, 700)}${extra}`;
    }).join("\n");

    const askedName = await db.from("whatsapp_messages").select("id").eq("conversation_id", conv.id).eq("direction", "outbound").ilike("body", "%اسمك%").limit(1);
    let behaviorText = "";
    try {
      if (inline) {
        // crm_client_behavior_text recomputes and saves the row; an inline dry run reads the saved one in the same wording
        const cb = await db.from("client_behavior").select("tier_ar,score,approach,facts").eq("client_id", client.id).maybeSingle();
        const f: any = cb.data?.facts || {};
        if (cb.data) behaviorText = `سلوك العميل (محسوب من سجله): ${cb.data.tier_ar ?? ""} | درجة ${cb.data.score ?? ""} من 100\nله ${f.first_contact_days ?? ""} يوم يتواصل، كتب في ${f.active_days ?? ""} يوم مختلف، سأل عن ${f.properties_asked ?? ""} عقار، زار ${f.visits_done ?? ""} (${f.properties_visited ?? ""} عقار مختلف)\nأسلوب التعامل: ${cb.data.approach ?? ""}`;
      } else { const bh = await db.rpc("crm_client_behavior_text", { p_client: client.id }); if (!bh.error && bh.data) behaviorText = String(bh.data); }
    } catch (_) { /* optional */ }
    const nameAskedBefore = (askedName.data || []).length > 0 || String(client.notes || "").includes(NAME_NOT_GIVEN);
    // «ملف العميل» (contract C, 10 Nov): what we already know, so the agent guides instead of asking again: his open request, the budget,
    // payment and timing on his card, his open deals (neutral label and stage) and the agent's own notes from earlier turns.
    // Branch isolation: the other number's request stays out (a branch-free 'general' request shows on both numbers), and an
    // investment request (route_key or branch_key 'investment', SQL18) and the deals on it only show on the Muscat number.
    // A query that fails adds no line: the agent is never told "nothing" when we simply could not read it.
    const REQ_AR: Record<string, string> = { buyer: "شراء", tenant: "إيجار", seller: "بيع عقاره", landlord: "تأجير عقاره", consultation: "استشارة", investor: "استثمار" };
    const PAY_AR: Record<string, string> = { cash: "كاش", bank_ready: "تمويل بنك جاهز", needs_finance: "يحتاج تمويل", not_sure: "مو متأكد", unclear: "غير واضح" };
    const TIMING_AR: Record<string, string> = { immediate: "على طول", this_week: "هذا الأسبوع", this_month: "هذا الشهر", "3_months": "خلال 3 شهور", just_looking: "يتفرج بس", not_sure: "مو متأكد" };
    const SERIOUS_AR: Record<string, string> = { strong: "جاد", possible: "محتمل", weak: "ضعيف", unknown: "غير واضح" };
    const money = (n: any) => `${Number(n).toLocaleString("en-US")} ريال`;
    const range = (lo: any, hi: any) => (hi ? `${lo ? `من ${money(lo)} ` : ""}لين ${money(hi)}` : "");
    const profile: string[] = [];
    const invReq = (r: any) => r.route_key === "investment" || r.branch_key === "investment";
    const hiddenReqIds = new Set<string>();
    let reqsRead = false;
    try {
      const reqR = await db.from("client_requests").select("id,status,request_type,preferred_areas,preferred_area,property_types,property_type,budget_min,budget_max,bedrooms_min,notes,route_key,branch_key")
        .eq("client_id", client.id).order("updated_at", { ascending: false }).limit(30);
      if (reqR.error) throw new Error(reqR.error.message);
      const allReqs = (reqR.data || []) as any[];
      for (const r of allReqs) if (invReq(r) && !investorRoute(conv.route_key)) hiddenReqIds.add(r.id);
      reqsRead = true;
      const reqs = allReqs.filter((r: any) => r.status === "active" && !hiddenReqIds.has(r.id)
        && (invReq(r) || !r.route_key || r.route_key === "general" || r.route_key === conv.route_key || (UNIFIED_ON && conv.route_key === UNIFIED_ROUTE))).slice(0, 2);
      for (const r of reqs) {
        const areas = (r.preferred_areas || []).length ? r.preferred_areas : (r.preferred_area ? [r.preferred_area] : []);
        const types = ((r.property_types || []).length ? r.property_types : (r.property_type ? [r.property_type] : [])).map((t: any) => typeAr(t));
        profile.push(`- الطلب المفتوح: ${REQ_AR[r.request_type] || r.request_type || "غير محدد"} | المناطق: ${areas.join("، ") || "غير محددة"} | النوع: ${types.join("، ") || "غير محدد"} | الميزانية: ${range(r.budget_min, r.budget_max) || "غير معروفة"} | الغرف: ${r.bedrooms_min ? `${r.bedrooms_min} وفوق` : "غير محددة"}${r.notes ? ` | ملاحظات: ${short(String(r.notes).replace(/\+?968[\s-]?\d{8}|\b[79]\d{7}\b/g, ""), 300).replace(/\n+/g, " / ")}` : ""}`);
      }
      if (!reqs.length) profile.push("- الطلب المفتوح: ما في طلب مسجل");
    } catch (_) { /* optional */ }
    const card = [range(client.budget_min, client.budget_max) ? `الميزانية ${range(client.budget_min, client.budget_max)}` : "",
      client.payment_method ? `الدفع: ${PAY_AR[client.payment_method] || client.payment_method}` : "",
      client.purchase_timing ? `متى يشتري: ${TIMING_AR[client.purchase_timing] || client.purchase_timing}` : ""].filter(Boolean);
    profile.push(`- من بطاقة العميل: ${card.join(" | ") || "ما في ميزانية ولا طريقة دفع مسجلة"}`);
    try {
      // merged duplicate cards (contract B) never show; before merged_into_deal_id exists the same deals are read without it
      const dealQ = (cols: string) => db.from("deals").select(cols).eq("company_id", msg.company_id).eq("client_id", client.id)
        .not("stage", "in", "(lost,closed,commission_collected)").order("updated_at", { ascending: false }).limit(10);
      let dr: any = await dealQ("id,stage,property_id,request_id,merged_into_deal_id,properties(type,area,wilayat,price,listing_purpose,branch_key)");
      if (dr.error) dr = await dealQ("id,stage,property_id,request_id,properties(type,area,wilayat,price,listing_purpose,branch_key)");
      if (dr.error) throw new Error(dr.error.message);
      // off the Muscat number a deal on a request we could not read stays out (it may be an investment one)
      const openDeals = ((dr.data || []) as any[]).filter((d: any) => !d.merged_into_deal_id && !hiddenReqIds.has(d.request_id)
        && (investorRoute(conv.route_key) || ((reqsRead || !d.request_id) && d.properties?.branch_key !== "investment")));
      (conv as any)._noHotDeal = !openDeals.some((d: any) => !R175_EARLY_STAGES.has(String(d.stage || "")));
      profile.push(openDeals.length
        ? `- صفقاته المفتوحة: ${openDeals.map((d: any) => `${neutralLabel(d.properties)} (المرحلة: ${DEAL_STAGE_AR[d.stage] || d.stage}) property_id=${d.property_id || ""}`).join(" / ")}`
        : "- صفقاته المفتوحة: ما في");
    } catch (_) { /* optional */ }
    // the agent's own memory (agent_note, never overwritten by the webhook); before it exists, the conversation summary
    profile.push(`- ملاحظات العقل السابقة عن العميل: ${short(conv.agent_note || conv.ai_summary || "لا يوجد", 1500)}`);
    // R171 (Ahmed 4 Dec 2026: «لما اسوي الرد على الرسالة … حتى العقل يبين عنده»): what Ahmed wrote back on an alert about this
    // client (WhatsApp Reply in his alert chat, saved by SQL215) is his own word on the client: read before every reply
    try {
      const ar = await db.from("owner_alert_replies").select("created_at,message_type,body,property_id").eq("company_id", msg.company_id)
        .or(`conversation_id.eq.${conv.id}${client?.id ? `,client_id.eq.${client.id}` : ""}`).order("created_at", { ascending: false }).limit(8);
      const rows = (ar && !ar.error ? ar.data || [] : []) as any[];
      if (rows.length) profile.push(`- كلام أحمد (صاحب المكتب) عن هذا العميل، من ردوده على التنبيهات (الأحدث أول). هذي معلومات وتعليمات داخلية لك: امشِ عليها وهي أهم من ملاحظاتك السابقة، بس لا تنقلها للعميل حرفياً ولا تقول «أحمد قال»، ولا تكتب منها رقم أو سعر مب مكتوب قدامك في العقارات: ${rows.map((r: any) => {
        const when = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Muscat", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(r.created_at));
        const p: any = r.property_id ? props.find((x: any) => x.id === r.property_id) : null;
        const what = String(r.body || "").trim() ? short(String(r.body).replace(/\s+/g, " "), 300) : r.message_type === "image" ? "(أرسل صورة)" : r.message_type === "audio" ? "(أرسل رسالة صوتية)" : `(${r.message_type})`;
        return `[${when}] ${what}${p ? ` {عن: ${p.title || p.internal_name || p.id}}` : ""}`;
      }).join(" / ")}`);
    } catch (_) { /* optional: before SQL215 */ }
    if (conv.agent_seriousness) profile.push(`- تقييمك السابق لجديته: ${SERIOUS_AR[conv.agent_seriousness] || conv.agent_seriousness}${conv.agent_seriousness_reason ? ` (${short(conv.agent_seriousness_reason, 200)})` : ""}`);
    // R15b: a man's name he typed himself (saved on the client and different from his WhatsApp name)
    const typedMale = String(client.name || "").trim() !== String(conv.customer_name || "").trim() && maleStatedName(client.name);
    const context = [
      `الوقت الحالي في عمان: ${omanNow()}`,
      `الاسم المسجل من الواتساب، مو دليل على اسمه الحقيقي: ${client.name || conv.customer_name || "غير معروف"}`,
      // R15 (dry run 10 Nov: «أم راكان» was still answered in the masculine): «أم فلان» is a woman, say it plainly
      // R15b: a man's name he typed himself (saved on the client) wins over the WhatsApp «Um ...»
      ...(typedMale ? [`العميل رجل (كتب اسمه «${String(client.name).trim().slice(0, 40)}»): خاطبه بالمذكر في كل الكلام حتى لو اسم الواتساب «أم ...» (تقدر، تشوفها، متى يناسبك تزور ؟)، R15b`] : [])
      ,...(!typedMale && (FEMALE_KUNYA_RE.test(`${client.name || ""} | ${conv.customer_name || ""}`)
        || (FEMALE_KUNYA_LATIN_RE.test(`${client.name || ""} | ${conv.customer_name || ""}`)
          && history.some((h: any) => h.direction === "inbound" && /[ء-ي]/.test(String(h.body || ""))))) ? ["العميلة امرأة (اسمها «أم ...»): خاطبها بالمؤنث في كل الكلام (تقدرين، تشوفينه، يناسبك، متى يناسبك تزورين ؟)، R15"] : []),
      `هل سألناه عن اسمه قبل: ${nameAskedBefore ? "نعم، لا تسأل مرة ثانية أبداً" : "لا"}`,
      ...(behaviorText ? [behaviorText, "(استخدم سلوك العميل لتفهم جديته وتختار أسلوب الرد: لا تعامل المتجوّل مثل الساخن، ولا ترد على الكل بنفس الأسلوب)"] : []),
      `الرقم اللي كلمنا عليه: ${conv.route_key === "barka" ? (UNIFIED_ON ? "رقم بركاء، وهو الرقم الموحد للمكتب: يخدم عقارات بركاء ومسقط والمستثمرين والمشاريع كلها هنا (R158)" : "رقم بركاء") : "رقم مسقط"}`,
      `هل سألنا عن الميزانية قبل في هذه المحادثة: ${budgetAskedBefore ? "نعم، لا تسأل مرة ثانية أبداً" : "لا"}`,
      "",
      "ملف العميل:",
      ...profile,
      "",
      "زيارات العميل المسجلة في الـ CRM (التفاوض على السعر بس على عقار زاره فعلاً، هنا أو قال في المحادثة إنه زاره):",
      visitsText,
      ...(soldLine ? ["", `عقار سأل عنه انحجز وما انقال له لين الحين (قرار 42): «${soldLine}». أول رد منك يبدأ بهذا السطر بس (بدون "تحب تشوف خيارات ثانية ؟")، وبعده جاوب على رسالته. لا تعرض عليه هذا العقار.`] : []),
      // R23 (10 Nov): an open soft handoff (a booked «اجتماع:» meeting, a photo or appointment request) never silences the agent by itself
      ...(conv.human_handoff_required && !hardHandoff ? [`موضوع محول لأحمد ولسا ما خلص (من ${String(conv.handoff_updated_at || "").slice(0, 16)}): ${conv.handoff_reason || ""}. أحمد بيكمل هذا الموضوع بنفسه وهو عنده في القائمة، وهذا التحويل ما يسكّتك (R23): رد على رسالة العميل عادي. إذا سأل عن نفس الموضوع اعطه اللي تقدر عليه بدون وعد (رد قصير، معلومة مكتوبة قدامك، أو سؤال يكمل مثل "متى يناسبك ؟"). إذا الموضوع "اجتماع:" فالموعد محجوز: أكد له اليوم والساعة إذا سأل وجاوب أسئلته البسيطة و action=none، وإذا غيّر الموعد book_meeting بالموعد الجديد. action=handoff بس إذا طلب شي جديد لازم أحمد يسويه. تسكت (reply_messages=[] و action=none) بس في حالات R23، أو إذا يستعجل أو يعيد طلب ما يقدر عليه غير أحمد (موعد ينتظر تأكيده، اتصال، معلومة مو مكتوبة قدامك) وانت رديت عليه فيه قبل`] : []),
      "",
      "العقارات المتاحة الآن (لا تعرض غيرها، ولا تذكر id للعميل):",
      props.map((p: any) => propLine(p) + (groupOfRemaining(p.id) ? ` | من مجموعة انحجزت منها وحدة: ${groupOfRemaining(p.id).line} (R38)` : "")).join("\n") || "لا يوجد",
      "",
      "عقارات انباعت او انحجزت مؤخراً (لا تعرضها، واذا العميل سأل عنها طبق قاعدة المباع. اللي جنبه \"وحدة من مجموعة\" له وحدة متاحة من نفس المجموعة: طبق R38):",
      soldList || "لا يوجد",
      "",
      "عقارات ما عادت متوفرة (مو مباعة):",
      "(انسحبت او خلص عقدها او ما عادت متاحة. لا تعرضها، واذا العميل سأل عن واحد منها قول ما متوفر حالياً بدون ما تقول انباع وبدون السبب، واعرض أقرب متاح مثل قاعدة المباع)",
      goneList || "لا يوجد",
      "",
      "معلومات المستثمرين:",
      INVESTOR_KNOWLEDGE,
      "",
      ...(generalAnswers.length ? ["أجوبة أحمد المحفوظة (عامة، مو عن عقار واحد). إذا العميل سأل نفس السؤال أو نفس معناه: جاوب بجواب أحمد بنفس المعنى وبأسلوبك القصير، بدون تحويل «سؤال ما عندي جوابه». لا تزيد عليه معلومة مو مكتوبة، ولا تستخدمه لسؤال ثاني يشبهه بس مو نفسه:",
        ...generalAnswers.map((a: any) => `- س: ${String(a.question).replace(/\s+/g, " ").slice(0, 200)}\n  ج: ${String(a.answer).replace(/\s+/g, " ").slice(0, 400)}`), ""] : []),
      rulesR.data?.length ? "ردود مثبتة اعتمدها المدير:\n" + rulesR.data.map((r: any) => `- rule_id=${r.id} | الموقف: ${r.situation}\n  الرد: ${pickedVariant[r.id].reply}`).join("\n") : "ردود مثبتة: لا يوجد",
      "",
      ...(otherRoute ? [otherRoute, ""] : []),
      ...(olderTranscript ? ["بداية المحادثة (رسائل أقدم، كل سطر مختصر، للفهم بس: لا تعيد سؤال انجاوب فيها ولا تعرض عقار رفضه فيها):", olderTranscript, ""] : []),
      "المحادثة (الأقدم أولاً، وآخر سطر هو اللي ترد عليه):",
      transcript,
      ...(stickerAfterText(history, msg.id) ? ["", `آخر شي أرسله العميل ملصق أو تفاعل بس، وهذا بروحه ما يحتاج رد. بس كلامه اللي قبله ما انرد عليه («${short(stickerAfterText(history, msg.id), 300)}»): رد على كلامه هذا بنفس القواعد (R162).`] : []),
      ...(alertResume ? ["", "أحمد (صاحب المكتب) رد الحين على تنبيه وصله عن هذا العميل (R174). هذا التنبيه اللي وصله، وفيه «💡 رد مقترح» و«👉 المطلوب»:", alertResume.alertText || "(نص التنبيه مب موجود)", "", `وهذا رده (الأقدم أول): ${alertResume.said.map((x) => `«${x}»`).join(" ثم ")}`, "",
        "نفّذ كلامه الحين على آخر رسالة من العميل، وهو أهم من أي قاعدة عن طريقة الرد، بس لا تخالف الممنوعات (لا سعر بيعة ولا صفقة حقيقية ثانية، لا مستندات ولا خرائط بالواتساب، لا تفاوض، لا رقم أو سعر مب مكتوب قدامك):",
        "- لو وافق على الرد المقترح أو قال «سوّه / أرسله / سوي انت»: أرسل الرد المقترح بمعناه، ومعه أي تعديل أو إضافة قالها هو. كلامه معلومة مثبتة: قل إضافته مثل ما قالها بدون ما تضعفها (لو قال «بتتوفر فلل قرب الشخاخيط والرميس» قل «قريب بتتوفر عندنا فلل قريبة من الشخاخيط ومن الرميس»، مب «إذا توفر»)، بصياغتك العادية وبدون «أحمد قال».",
        "- لو أعطاك معلومة أو جواب عن سؤال العميل: رد على العميل بها بنفس القواعد. بس رأيه في العميل (جاد، مب جاد…) وأرقام التفاوض وصافي المالك والعمولة داخلية: لا تنقلها أبداً (R171).",
        "- لو قال إنه بيتواصل مع العميل بنفسه، أو لا ترد، أو كلامه مب واضح ولا تعرف إيش يبي: reply_messages فاضية و action=none.",
        ...(alertResume.hard ? ["- هذي المحادثة عند أحمد (تفاوض أو مشتري جاد أو اجتماع أو دراسة سعر): ترسل بس لو كلامه أمر واضح بالإرسال («قل له / أرسل له / سوّه / رد عليه بـ…»)، وترسل اللي قاله بس بدون أرقام تفاوض، وما تفتح تفاوض ولا تكمل الموضوع من عندك. غير كذا: reply_messages فاضية و action=none (لا handoff)."] : [])] : []),
      ...(!alertResume && (resume || (inline && body?.resume_preview === true)) ? ["", "أحمد رجّع لك هذي المحادثة («كمّل يا عقل»): اقرأ المحادثة كاملة من أولها وافهم وين وصلنا مع العميل وكمّل معه من هالنقطة، بنفس القواعد. إذا لسا ما تعرف كيف ترد، action=handoff وسبب يبدأ بـ«ما عرفنا» يوضح وش الناقص بالضبط."] : []),
      ...(redo ? ["", `أمر من المدير لهذا الرد (نفّذه، وهو أهم من أي قاعدة عن طريقة الرد، بس لا تخالف الممنوعات ولا تكتب معلومة مو مكتوبة قدامك): ${redo.instruction}`] : []),
    ].join("\n");

    // photos the customer sent lately (not yet tied to a property) go to the model as images,
    // with the cover of each available property's newest reel to compare against
    const parts: any[] = [{ type: "input_text", text: context }];
    const imgMsgs = history.slice(-15).filter((h: any) => h.direction === "inbound" && h.message_type === "image" && h.media_id && !h.matched_property_id).slice(-2);
    const seenImages: any[] = [];
    for (const h of imgMsgs) {
      const url = await imageDataUrl(tokens, h.media_id);
      if (!url) continue;
      seenImages.push(h);
      parts.push({ type: "input_text", text: `صورة أرسلها العميل (${new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Muscat", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(h.message_timestamp))})${h.body ? ` مع الكلام: ${short(h.body, 200)}` : ""}:` });
      parts.push({ type: "input_image", image_url: url, detail: "high" });
    }
    const docMsgs = history.slice(-20).filter((h: any) => h.direction === "inbound" && h.message_type === "document" && h.media_id).slice(-2);
    let docsSeen = 0, coversSeen = 0;
    for (const h of docMsgs) {
      const url = await imageDataUrl(tokens, h.media_id, /^application\/pdf$/, 8 * 1024 * 1024);
      if (!url) continue;
      docsSeen++;
      parts.push({ type: "input_text", text: `ملف PDF أرسله العميل (${new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Muscat", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(h.message_timestamp))}):` });
      parts.push({ type: "input_file", filename: "file.pdf", file_data: url });
    }
    if (seenImages.length) {
      const covers = await reelCovers(msg.company_id, props.map((p: any) => p.id));
      coversSeen = Object.keys(covers).length;
      for (const p of props as any[]) if (covers[p.id]) {
        parts.push({ type: "input_text", text: `غلاف ريل العقار id=${p.id} (${typeAr(p.type)} ${p.area || ""} ${p.price ? Math.round(Number(p.price) / 1000) + " الف" : ""}):` });
        parts.push({ type: "input_image", image_url: covers[p.id], detail: "low" });
      }
    }
    const ai = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { Authorization: `Bearer ${OPENAI_API_KEY}`, "Content-Type": "application/json" },
      body: wfJson({
        model: OPENAI_MODEL, store: false, reasoning: { effort: "medium" },
        instructions: BRAIN, input: parts.length > 1 ? [{ role: "user", content: parts }] : context,
        text: { format: { type: "json_schema", name: "omanvilla_reply", strict: true, schema } },
      }),
    });
    const aiP = await ai.json().catch(() => ({}));
    if (!ai.ok) throw new Error(aiP?.error?.message || `openai_${ai.status}`);
    const out = JSON.parse(aiP.output_text || aiP.output?.flatMap((x: any) => x?.content || []).find((x: any) => x?.type === "output_text")?.text || "{}");
    // silentOwner (22 Nov): the office took this chat, so nothing is sent. Only a «دراسة سعر:» handoff of an owner opens the study
    // (the same task as below and the chat's handoff, so priceStudyOpen holds); anything else stays the office's (staff_active).
    if (silentOwner) {
      const study = out.category === "seller" && out.action === "handoff" && /^\s*دراسة سعر/.test(String(out.handoff_reason || ""));
      if (!study) return (await meetingAlert("staff_active")) || fail("staff_active");
      if (inline) return json({ ok: true, inline: true, ignored: "staff_active", silent_owner_study: short(out.handoff_reason, 200) });
      try {
        const o = await db.from("profiles").select("id").eq("company_id", msg.company_id).eq("role", "owner").eq("is_active", true).limit(1).maybeSingle();
        await db.from("tasks").insert({ company_id: msg.company_id, user_id: o.data?.id || null, client_id: client.id, title: short(out.handoff_reason, 200), notes: short(out.crm_note, 1000), due_date: new Date(Date.now() + 86400000).toISOString().slice(0, 10) });
        const nowS = new Date().toISOString();
        await db.from("whatsapp_conversations").update({ human_handoff_required: true, handoff_reason: short(out.handoff_reason, 500), handoff_updated_at: nowS, updated_at: nowS }).eq("id", conv.id);
      } catch (e) { console.error("[reply-agent] silent owner study", String((e as any)?.message || e)); }
      return fail("staff_active_study_opened");
    }
    // R40: nothing is said and nothing is handed to Ahmed; below the chat is muted for good and kept in the ignored list
    // R61 (note of 14 Nov 2026 on a chat that asked «متى تبدأ المسابقة؟»): the office runs no contest. Whoever asks about one,
    // with no property in the chat, is ignored for good like R40, whatever the model chose. Kept in the list as «other».
    {
      let from = 0;
      history.forEach((h: any, i: number) => { if (h.direction === "outbound") from = i + 1; });
      const asked = history.slice(from).filter((h: any) => h.direction === "inbound").map((h: any) => String(h.transcript || h.body || "")).join(" ");
      if (CONTEST_ASK.test(asked) && !out.property_id && !history.some((h: any) => h.matched_property_id) && ["general", "unclear", "ignore"].includes(out.category) && !IGNORE_LABEL[String(out.ignore_kind || "")]) {
        out.category = "ignore"; out.ignore_kind = "contest"; out.guard_contest = true;
      }
      // R86 (Ahmed 16 Nov 2026: «ايوه تجاهل هذيله … رقمه من الصين … مشكوك في امره»): a stranger's opener from a number outside
      // Oman («سيدي الرئيس، هل هذا أنت حقاً؟», «هل سبق لك أن زرت الصين؟») with no property in the chat is ignored for good, like R40.
      if (STRANGER_OPENER.test(asked) && !/^968/.test(to) && !out.property_id && !history.some((h: any) => h.matched_property_id) && ["general", "unclear", "ignore"].includes(out.category) && !IGNORE_LABEL[String(out.ignore_kind || "")]) {
        out.category = "ignore"; out.ignore_kind = "stranger"; out.guard_stranger = true;
      }
    }
    const ignored = out.category === "ignore" && !!IGNORE_LABEL[String(out.ignore_kind || "")];
    if (out.category === "ignore" && !ignored) out.category = "unclear";
    if (ignored) { out.reply_messages = []; out.action = "none"; out.handoff_reason = null; }
    // R41: «سؤال ما عندي جوابه: …» = silence and a hard handoff (the agent stays quiet in that chat until it is given back)
    // R138: unless the owner can answer it (ownerQuestionEligible): then the model's partial lines are kept and the chat is
    // kept after the last guards (ownerQuestionReply below)
    if (out.action === "handoff" && UNKNOWN_Q.test(String(out.handoff_reason || ""))
      && (redo || !ownerQuestionEligible(out, props.find((p: any) => p.id === out.property_id) || null))) out.reply_messages = [];
    // decisions 16 and 46 (Ahmed 18 Nov 2026: «ما نلحقهم بس نرد»): investors are answered and their meetings booked, but no
    // follow-up of ours is set for them until 12 Feb 2027
    if (out.category === "investor" && dayM < "2027-02-12" && out.request) { out.request.followup_in_days = null; out.request.followup_note = null; }
    // R121 (reply audit 23 Nov, امير عرابي ce6b1091: «نحدد وقت نتقابل» got a documents request): a client whose newest messages
    // ask to meet is a meeting request (R45): the silent «اجتماع:» handoff below books it and Ahmed is alerted
    {
      let lo = -1; history.forEach((h: any, i: number) => { if (h.direction === "outbound") lo = i; });
      const newest = history.slice(lo + 1).filter((h: any) => h.direction === "inbound").map((h: any) => String(h.transcript || h.body || "")).join(" ");
      if (out.action !== "book_meeting" && out.category !== "ignore" && !HARD_HANDOFF.test(String(out.handoff_reason || "")) && MEET_ASK_CLIENT.test(newest)
        && !/(عند|في)\s*(ال)?(بيت|فيل|فل[ةه]|عقار|موقع|ارض|أرض)/.test(newest)) { // (meeting at the property = a visit, not a meeting)
        out.action = "book_meeting";
        out.meeting = { place: out.meeting?.place || (out.category === "investor" ? "developer" : "office"), date: out.meeting?.date ?? null, time: out.meeting?.time ?? null };
        if (!/^\s*(اجتماع|طلب اجتماع|طلب موعد)\s*:/.test(String(out.handoff_reason || ""))) out.handoff_reason = null;
        out.guard_meet_ask = true;
      }
    }
    // R45 (reply audit 22 Nov, 2d32eee8): a yes («ان شاء الله», «تمام») to our meeting invitation is booked like the model's
    // book_meeting (silent «اجتماع:» below), before the under-57,000 check so that check still holds it
    if ((out.action === "none" || (out.action === "handoff" && !HARD_HANDOFF.test(String(out.handoff_reason || ""))))
      && out.category !== "ignore") {
      const place = meetingYes(history);
      if (place) {
        out.action = "book_meeting"; out.meeting = { place, date: out.meeting?.date ?? null, time: out.meeting?.time ?? null };
        // R175: a plain yes to «يوم الأحد الساعة 11 الصبح» books that day and hour
        if (!out.meeting.date && !out.meeting.time) {
          const lastOut = [...history].reverse().find((h: any) => h.direction === "outbound" && /نرتب لك اجتماع في المكتب يوم/.test(String(h.body || "")));
          const sl = lastOut ? r175InviteSlot(String(lastOut.body || ""), String(lastOut.message_timestamp || lastOut.created_at || new Date().toISOString())) : null;
          if (sl) { out.meeting.date = sl.date; out.meeting.time = sl.time; out.guard_r175_booked = true; }
        }
        if (!/^\s*(اجتماع|طلب اجتماع|طلب موعد)\s*:/.test(String(out.handoff_reason || ""))) out.handoff_reason = null;
        out.guard_meeting_yes = true;
      }
    }
    // decisions 10 and 11 (Ahmed 18 Nov 2026: «حاجز في الكود»): in a Sultan Haitham City chat (Al Ahli Sabour: Wadi Zaha, the
    // Iconic Tower) where a price or budget under 57,000 was mentioned and the office has not said since that the available
    // units start from 57,000, the meeting is not booked, even when the client agreed (this beats R45). He is told and asked.
    if (investorRoute(conv.route_key) && (conv.route_key === "muscat" || out.category === "investor" || out.meeting?.place === "developer") && (out.action === "book_meeting" || (out.action === "handoff" && /^\s*(اجتماع|طلب اجتماع|طلب موعد)\s*:/.test(String(out.handoff_reason || ""))))) {
      const HAITHAM = /هيثم|وادي\s*زها|زها\s*ريزيدنس|[اآأ]?ل?[اآأ]يكونيك|icon(ic)?\s*tower|صبور/i;
      const said = (h: any) => String(h.transcript || h.body || "");
      const wn = (s: string) => s.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
      // a figure in rials under 57,000: «20,800», «25000», «30 الف»; not a residency line («50 الف وفوق يعطي إقامة»), a date or a phone
      const lowPrice = (s: string) => !/[اإ]قام[ةه]/.test(s) && [...wn(s).matchAll(/(\d[\d,٬.]*)\s*(الف|ألف|آلاف|k|م²|م2|متر|m2|sqm|م(?![ء-ي]))?/gi)].some((m) => {
        if (m[2] && !/الف|ألف|آلاف|k/i.test(m[2])) return false; // a size, not a price
        const n = Number(m[1].replace(/[,٬]/g, "")) * (m[2] ? 1000 : 1);
        return n >= 5000 && n < 57000;
      });
      const rows = history.filter((h: any) => ["inbound", "outbound"].includes(h.direction));
      let lastLow = -1; rows.forEach((h: any, i: number) => { if (lowPrice(said(h))) lastLow = i; });
      // the office's own line can hold the low figure and the 57,000 together («بـ 50 الف ما عندنا … يبدأ من 57 الف»): it counts
      // as told (محمد من العراق 62c755b3, 26 Nov: the guard cut the booking and only «يناسبك ؟» went)
      const told = lastLow >= 0 && rows.slice(lastLow).some((h: any) => h.direction === "outbound" && /57/.test(wn(said(h))) && /يبد[اأ]|المتوفر|خلص/.test(said(h)));
      const project = HAITHAM.test(rows.map(said).join(" ")) || out.meeting?.place === "developer";
      if (lastLow >= 0 && !told && project) {
        out.action = "none"; out.handoff_reason = null; out.meeting = null;
        out.reply_messages = ["المتوفر الحين في مدينة السلطان هيثم يبدأ من 57 الف", "يناسبك ؟"];
        out.guard_under_57 = true;
      }
    }
    // R19 / R30 / R33 / R45: any meeting request (the model's book_meeting, or a handoff it labelled «اجتماع:» / «طلب موعد:»)
    // becomes the silent hard handoff «اجتماع: …» with whatever day and hour the client said; Ahmed confirms the time himself.
    // R30 (Ahmed 11 Nov): a project meeting (Al Ahli Sabour) is at the developer's office in Al Udhaybah, not ours in Mawaleh;
    // the time is only a request until Ahmed confirms it (it must not clash with his day), and never the same day.
    // R33 (Ahmed 12 Nov): a project meeting is at that project's developer: Al Ahli Sabour in Al Udhaybah, Aida (Dar Global) at
    // their office by the Opera House; a project whose office Ahmed has not named yet (Al Yazan) waits for him to set the place
    const MEETING_PLACE: Record<string, string> = { office: "مكتب الموالح", online: "اونلاين", developer: "مكتب الأهلي صبور في العذيبة", dar_global: "مكتب دار جلوبال عند دار الأوبرا", project_tbd: "عند المطور (المكان يحدده أحمد)" };
    // R45 (Ahmed 14 Nov, replaces the «تمام وصلت» of R19 / R30 and the «طلب موعد:» of R23): the moment a client asks for a meeting
    // or an office visit, or accepts the agent's invitation, the agent says nothing, stops in that chat (hard handoff «اجتماع:»),
    // Ahmed gets the WhatsApp alert and a task to confirm. Only Ahmed fixes the time and confirms it (button «أكّد الموعد»).
    const MEETING_ASK = /^\s*(اجتماع|طلب اجتماع|طلب اجتماع بدون موعد|طلب موعد)\s*:/;
    if (out.action === "book_meeting" || (out.action === "handoff" && MEETING_ASK.test(String(out.handoff_reason || "")))) {
      const mt = out.meeting || null;
      const hm = String(mt?.time || "").trim().match(/^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/);
      if (mt && hm) mt.time = `${hm[1].padStart(2, "0")}:${hm[2]}`;
      const dated = !!mt && /^\d{4}-\d{2}-\d{2}$/.test(String(mt.date || "")) && String(mt.date) >= dayM;
      if (mt && !dated) mt.date = null;
      if (mt && !hm) mt.time = null;
      const topic = String(out.handoff_reason || "").replace(MEETING_ASK, "").replace(/\s*\(ينتظر تأكيدك\)\s*$/, "").trim() || String(out.intent || out.crm_note || "");
      // 15 Nov 2026 (Ahmed on the chat of a developer who asked «متي بتيجي معنا المكتب»: the alert read «مكتب الموالح» and then
      // «مكتب الأهلي صبور في العذيبة»): when the client invites us to his own office, the place is his office.
      const theirOffice = THEIR_OFFICE.test(history.filter((h) => h.direction === "inbound").slice(-10).map((h) => String(h.transcript || h.body || "")).join(" "));
      const slot = [theirOffice && mt?.place !== "online" ? "مكتب العميل" : MEETING_PLACE[mt?.place] || "", mt?.date || "", mt?.time || ""].filter(Boolean).join(" ") || "بدون موعد";
      out.action = "book_meeting";
      out.handoff_reason = short(`اجتماع: ${client.name || conv.customer_name || "عميل"} ${slot} ${short(topic, 120)} (ينتظر تأكيدك)`, 300);
      out.reply_messages = [];
    }

    // the agent may only touch properties that are really available
    const prop = props.find((p: any) => p.id === out.property_id) || null;
    let texts: string[] = (out.reply_messages || []).map((t: string) => humanize(t)).filter(Boolean);
    // R144b (audit 30 Nov, محسن الجابري 79475900: «الفيلا اللي بـ59 الف انباعت» while it was only reserved)
    try { const fx = soldWordFix(texts, soldRows); if (fx.changed) { texts = fx.texts; out.guard_sold_word = true; } } catch (_) { /* optional */ }
    // R144c (audit 30 Nov, عمار الغيلاني 96956265: «الفيلا اللي بـ64 الف تدخل في مبلغ البنك»): only the bank knows what it lends,
    // so a line that says a property fits his bank amount is taken out (the rest of the reply stays)
    { const before = texts.join("\u0001"); texts = texts.map((t) => String(t).split("\n").filter((l) => !BANK_FIT_RE.test(l)).join("\n").trim()).filter(Boolean); if (texts.join("\u0001") !== before) out.guard_bank_fit = true; }
    // R144d (audit 30 Nov, أبو علي 94446722: «خسارة للأسف م مناسب الموقع لنا» got «متى يناسبك تزور ؟»): he turned this one down,
    // so the visit question goes (the question about the area he wants stays)
    {
      let bs = 0; history.forEach((h: any, i: number) => { if (h.direction === "outbound") bs = i + 1; });
      const said144 = history.slice(bs).filter((h: any) => h.direction === "inbound").map((h: any) => String(h.transcript || h.body || "")).join(" ");
      if (declinedProperty(said144)) {
      const before = texts.join("\u0001");
      texts = texts.map((t) => String(t).split("\n").filter((l) => !VISIT_Q_LINE.test(l)).join("\n").trim()).filter(Boolean);
      if (texts.join("\u0001") !== before) out.guard_declined_no_visit = true;
      }
    }
    if (budgetAskedBefore) texts = texts.filter((t) => !/ميزاني|في حدود كم|كم تقريب/.test(t));
    // decision 15: from 1 Dec 2026 no line offers the ended zero-down offer
    if (zeroDownOver && texts.some((t) => t.length <= 250 && ZERO_DOWN.test(t))) { texts = texts.filter((t) => !(t.length <= 250 && ZERO_DOWN.test(t))); out.guard_zero_down_over = true; }
    texts = texts.filter((t) => !/(الموظف|موظف)\s*(بيتواصل|يتواصل|بيرد|يرد)|بيتواصل معك الموظف|تم تحويل/.test(t));
    // R12: a call promise is taken out like any promise, and Ahmed gets the call request (below, after the pinned reply)
    const callPromised = texts.some((t) => CALL_PROMISE_RE.test(t));
    texts = texts.filter((t) => !PROMISE_RE.test(t));
    // R17 (Ahmed 9 Nov) and the dry run of 10 Nov: a residency answer must not open with a denial. The model still wrote
    // «ما في قيمة عقار تضمن إقامة دائمة» once, so such a line is replaced by Ahmed's two fixed residency lines.
    // A line that promises residency («مضمونة بمجرد شراء العقار») goes the same way; when the other lines already give
    // the 50,000 fact it is only dropped.
    const badResidency = (t: string) => NEG_RESIDENCY_RE.test(t) || promisesResidency(t);
    if (texts.some(badResidency)) {
      const fixed = ["في مدينة السلطان هيثم الشراء بـ 50 الف وفوق يعطي إقامة للمشتري وعائلته وتتجدد كل سنتين حسب الأنظمة", "والإقامة الذهبية من 200 الف وتتجدد كل 10 سنوات"];
      const kept = texts.filter((t) => !badResidency(t));
      const factsKept = kept.some((t) => RESIDENCY_WORD_RE.test(t) && /50|٥٠|خمسين/.test(t));
      texts = factsKept ? kept : texts.flatMap((t) => (badResidency(t) ? fixed : [t])).filter((t, i, a) => a.indexOf(t) === i);
    }
    // R29: a congratulation needs the customer's own words about buying, reserving or paying (or a happy occasion) since our
    // last message. Otherwise it is dropped; after our after-visit question the customer is asked the opinion instead.
    if (texts.some((t) => CONGRATS_RE.test(t))) {
      let lastOutIdx = -1; history.forEach((h: any, i: number) => { if (h.direction === "outbound") lastOutIdx = i; });
      const saidSince = history.slice(lastOutIdx + 1).filter((h: any) => h.direction === "inbound").map((h: any) => `${h.body || ""} ${h.transcript || ""}`).join(" ");
      if (!BOUGHT_RE.test(saidSince)) {
        texts = texts.filter((t) => !CONGRATS_RE.test(t));
        const lastOutBody = lastOutIdx >= 0 ? String(history[lastOutIdx]?.body || "") : "";
        if (!texts.length && out.action !== "book_meeting" && AFTER_VISIT_Q.test(lastOutBody) && !NOT_A_VISIT_Q.test(lastOutBody)) texts = ["وايش انطباعك بعد الزيارة ؟"];
      }
    }
    // R14 (9 Nov): never send a line we already sent to this customer in the last 15 minutes (Amer Ali got "ارسل الكروكي" twice)
    if (!review && texts.length) {
      const recent = await db.from("whatsapp_messages").select("body").eq("conversation_id", conv.id).eq("direction", "outbound").neq("delivery_status", "failed")
        .gt("message_timestamp", new Date(Date.now() - 15 * 60 * 1000).toISOString()).limit(40);
      const norm = (t: unknown) => String(t || "").replace(/[\s؟?.!،,]+/g, " ").trim();
      // R54: one sent message now holds several lines, so each paragraph of it counts as a line already sent
      const seen = new Set((recent.data || []).flatMap((r: any) => [r.body, ...String(r.body || "").split(/\n\s*\n/)]).map((b: any) => norm(b)).filter(Boolean));
      texts = texts.filter((t) => !seen.has(norm(t)));
    }
    // never tell a customer that a property is sold when the CRM still lists it as available
    const SOLD_RE = /ابتاع|انباع|انحجز|تم البيع|مباع/;
    const linkedAvailable = props.some((p: any) => p.id === out.property_id || history.some((h: any) => h.matched_property_id === p.id));
    // R6 (8 Nov): when the customer asked about a property that really was sold, "انباع" + the nearest available one is the
    // right answer, even though the alternative is available: the guard is only for calling an available one sold.
    const soldIds = new Set<string>(soldRows.map((s: any) => s.id));
    const linkedSold = history.some((h: any) => soldIds.has(h.matched_property_id))
      || Object.values(reels).some((r: any) => soldIds.has(r.property_id) || (r.propertyIds || []).some((id: string) => soldIds.has(id)))
      || (!!prop && texts.some((t) => /بس عندنا/.test(t)) && soldRows.some((s: any) => s.type === prop.type
        && String(s.area || "").replace(/^بركاء\s+/, "") === String(prop.area || "").replace(/^بركاء\s+/, "")));
    // R38: «انحجزت وحدة منها والمتبقي …» about a group whose remaining unit is the one in hand is true, not a wrong «انباع»
    const groupTalk = [out.property_id, prop?.id, ...history.map((h: any) => h.matched_property_id)].some((id: any) => !!id && remainingIds.has(id))
      && texts.filter((t) => SOLD_RE.test(t)).every((t) => /المتبقي|متاح|باقي/.test(t));
    if (linkedAvailable && !linkedSold && !groupTalk && texts.some((t) => SOLD_RE.test(t))) {
      texts = texts.filter((t) => !SOLD_RE.test(t));
      out.action = "handoff"; out.handoff_reason = "العقل كان بيقول العقار انباع وهو متوفر في الـ CRM، راجع المحادثة";
    }
    // R2 (Ahmed 8 Nov): no negotiation before the customer has visited that property. A discount / "last price" question
    // before a visit gets "see it first" and the visit question; it is never handed to Ahmed as a negotiation (Tasnim, 7 Nov).
    // R16 (9 Nov, in code 10 Nov): he has seen it when our last message was the after-visit question («كيف لقيت…» / «قدرت تشوف…»),
    // or its booked visit time has passed, or its location or its owner's number went out in this chat. Then the model's
    // تفاوض / مشتري جاد handoff stays as written (Abdullah, 9 Nov: told "see it first" after his visit).
    // decision 24 (Ahmed 18 Nov 2026: «لازم نتأكد نحنا هل العميل هذا شاف العقار»): «visited» needs a recorded visit (visitedIds)
    // or the client's own words. A location that went out (the area location of R74, the day location of R11), the owner's
    // number or a booked time that passed are no proof any more. His answer to our after-visit question counts, unless it says
    // he did not go.
    const r16Seen = async (_pid: string | null): Promise<string | null> => {
      let lastOutAt = -1;
      history.forEach((h: any, i: number) => { if (h.direction === "outbound") lastOutAt = i; });
      const lastBody = lastOutAt >= 0 ? String(history[lastOutAt]?.body || "") : "";
      const answer = history.slice(lastOutAt + 1).filter((h: any) => h.direction === "inbound").map((h: any) => String(h.transcript || h.body || "")).join(" ");
      const NOT_SEEN = /(ما|مب|مو|لسا|لسه|بعدني|بعدنا|للحين\s*ما)\s*(زرت|زرنا|رحت|رحنا|شفت|شفنا|قدرت|قدرنا|مريت|عاينت|لحقت|وصلت)/;
      if (AFTER_VISIT_Q.test(lastBody) && !NOT_A_VISIT_Q.test(lastBody) && !NOT_SEEN.test(answer)) return "رد على سؤال بعد الزيارة";
      return null;
    };
    // R150b: «هل الإيجار قابل للتفاوض» is price talk (R16 below), not a question for the owner
    rentNegoReason(out, prop);
    if (out.action === "handoff" && NEGOTIATION_HANDOFF.test(String(out.handoff_reason || ""))) {
      const visitedThis = out.property_id ? visitedIds.has(out.property_id) : visitedIds.size > 0;
      const saidVisited = history.some((h: any) => h.direction === "inbound" && SAID_VISITED.test(String(h.transcript || h.body || "")));
      const r16 = visitedThis || saidVisited ? null : await r16Seen(out.property_id || null);
      if (!visitedThis && !saidVisited && !r16) {
        texts = ["شوف العقار أول واذا ناسبك نتكلم في السعر", "متى يناسبك تزور ؟"];
        // decision 24: a fixed price is said to be fixed from the start. Decision 27: a buyer still sorting out his bank is not
        // asked when he visits (Tasnim, «بنك الاسكان معطيينا سقف»).
        if (prop?.price_negotiable === "fixed") texts[0] = "بالنسبة للسعر نعم ثابت";
        if (/بنك|تمويل|قرض|سقف/.test(history.filter((h: any) => h.direction === "inbound").slice(-6).map((h: any) => String(h.transcript || h.body || "")).join(" "))) texts = texts.slice(0, 1);
        // crm_note is the agent's memory now (agent_note): the marker goes on top, the running note stays
        out.crm_note = short(`مهتم بالسعر قبل الزيارة: ${out.handoff_reason}${out.crm_note ? `\n${out.crm_note}` : ""}`, 1500);
        out.action = "none"; out.handoff_reason = null; out.visit_first = true;
      } else if (r16) out.r16_seen = r16;
    }
    // ---- 14 Nov 2026 (Ahmed: «ما على كل مرة نعدل نفس الاشياء»): rules that were only words in the brain are held here. ----
    // R16 the other way round: a client who has seen the property is never told «شوف العقار أول». The line (and the visit
    // question with it) is dropped; a price question that would be left with no handoff reaches Ahmed as «مشتري جاد:».
    const SEE_FIRST = /شوف[يوا]{0,2}\s*(العقار|البيت|الفيلا|الشقة|المكان)\s*(أول|اول)/;
    if (!out.visit_first && texts.some((t) => SEE_FIRST.test(t))) {
      const visitedThis = out.property_id ? visitedIds.has(out.property_id) : visitedIds.size > 0;
      const saidVisited = history.some((h: any) => h.direction === "inbound" && SAID_VISITED.test(String(h.transcript || h.body || "")));
      const seen = visitedThis ? "زيارته مسجلة" : saidVisited ? "قال إنه زار" : await r16Seen(out.property_id || null);
      if (seen) {
        texts = texts.filter((t) => !SEE_FIRST.test(t) && !(t.length < 90 && /(تزور|تزورون|تزورين)\s*؟/.test(t)));
        out.r16_seen = seen; out.guard_see_first = true;
        // (dry run rows 1046-1085, 17 Nov: a tenant asking «شي معكم مؤثثه؟» got «مشتري جاد: … يسأل عن السعر». The label is for
        // a price question; anything else left with no reply is «سؤال ما عندي جوابه:».)
        const lastSaid = history.filter((h: any) => h.direction === "inbound").slice(-3).map((h: any) => String(h.transcript || h.body || "")).join(" ");
        const askedPrice = /سعر|بكم|كم\s*(المطلوب|اخر|آخر|النهائي)|تفاوض|ينزل|تنزل|خصم|نهائي|مجال/.test(lastSaid);
        if (out.action === "none" && askedPrice && (prop?.price_negotiable !== "fixed" || !texts.length)) {
          out.action = "handoff"; out.handoff_reason = short(`مشتري جاد: زار العقار ويسأل عن السعر. ${out.intent || ""}`, 300);
        } else if (out.action === "none" && !askedPrice && !texts.filter((t) => !/^\s*اسمك\s*الكريم\s*؟?\s*$/.test(t)).length) {
          texts = []; out.action = "handoff"; out.handoff_reason = short(`سؤال ما عندي جوابه: ${lastSaid.replace(/\s+/g, " ").trim()}`, 300);
        }
      }
    }
    // R24: a property that left the market without being sold (withdrawn, contract ended, rented) is «ما متوفره حالياً», never «انباع»
    const goneNotSold = new Set<string>(goneRows.filter((g: any) => !/^sold_/.test(String(g.archive_reason || ""))).map((g: any) => g.id));
    const linkedGone = history.some((h: any) => goneNotSold.has(h.matched_property_id))
      || Object.values(reels).some((r: any) => goneNotSold.has(r.property_id) || (r.propertyIds || []).some((id: string) => goneNotSold.has(id)));
    if (linkedGone && !linkedSold && !linkedAvailable && !groupTalk && texts.some((t) => SOLD_RE.test(t))) {
      texts = texts.map((t) => (SOLD_RE.test(t) ? "حالياً ما متوفره" : t)).filter((t, i, a) => a.indexOf(t) === i);
      out.guard_gone_not_sold = true;
    }
    // R34: we have no photos, only the video. A promise or an offer of photos is taken out; a reply left empty says so.
    const PHOTO_PROMISE = /(برسل|بارسل|بأرسل|بنرسل|نرسل|برسلك|بارسلك)\s*(لك|لج|لكم)?\s*(ال)?صور|(ارسل|أرسل|ارسلك|أرسلك)\s*(لك|لج|لكم)\s*(ال)?صور|(ارسلك|أرسلك)\s*(ال)?صور/;
    if (texts.some((t) => PHOTO_PROMISE.test(t))) {
      texts = texts.filter((t) => !PHOTO_PROMISE.test(t));
      if (!texts.length && out.action === "none") texts = ["السموحة ما عندنا صور", "عندنا الفيديو بس"];
      out.guard_photo_promise = true;
    }
    // R44: the two questions Ahmed banned on 12 Nov, and the old area name is never explained to the customer
    const BANNED_R44 = /البيت\s*لك\s*ولا\s*تعرضه|تشتري(ها|ه)\s*ولا\s*تعرض(ها|ه)/;
    if (texts.some((t) => BANNED_R44.test(t))) { texts = texts.filter((t) => !BANNED_R44.test(t)); out.guard_r44 = true; }
    if (texts.some((t) => /حي\s*(ال)?عاصم/.test(t))) { texts = texts.map(r44Line); out.guard_r44 = true; }
    // R9 / R22: no project and no developer unit is named on the Barka number, whatever category the model chose (until now this
    // was only flagged as project_named). The line is taken out; a reply left empty goes to Ahmed instead of silence.
    if (!UNIFIED_ON && conv.route_key === "barka" && out.category !== "investor" && texts.length) {
      // not the office ad (long text from the CRM) and not a distance line: Barka ads say «قريب من مدينة السلطان هيثم», which is a
      // place there, not an offer of the project
      const named: boolean[] = [];
      for (const t of texts) named.push(t.length <= 250 && !/قريب|قرب|تبعد|دقيقة|دقايق|دقائق/.test(t) && await mentionsProject(msg.company_id, [t]));
      if (named.some(Boolean)) {
        texts = texts.filter((_t, i) => !named[i]);
        out.guard_barka_project = true;
        if (!texts.length && out.action === "none") { out.action = "handoff"; out.handoff_reason = "العقل كان بيذكر مشروع على رقم بركاء (R9)، راجع المحادثة"; }
      }
    }
    // ---- 14 Nov 2026, batch 2 ----
    let burstStart = 0;
    history.forEach((h: any, i: number) => { if (h.direction === "outbound") burstStart = i + 1; });
    const burstSaid = history.slice(burstStart).filter((h: any) => h.direction === "inbound").map((h: any) => String(h.transcript || h.body || "")).join(" ");
    // R149 (sales review 1 Dec 2026): when the only day in his messages is the ad's ready-made button («أبي أزور فيلا الرميس اليوم»,
    // tapped, not typed), a location may go but no visit is noted at this minute (the visit is noted when he names a day himself)
    {
      const insR149 = history.slice(burstStart).filter((h: any) => h.direction === "inbound").map((h: any) => String(h.transcript || h.body || ""));
      const DAY_WORD_R149 = /[0-9٠-٩]|باجر|مسا|عشا|ضحى|شوي|ساع[ةه]|(^|[\s،,.])واصل|قريب|عند\s*(ال)?(بيت|فيلا|فل[ةه])|اليوم|باكر|بكر[ةه]|الحين|ال[اآ]ن|عصر|الصبح|صباح|المغرب|الظهر|الليل|الساع[ةه]|السبت|ال[اأ]حد|ال[اإ]ثنين|الثلاثاء|ال[اأ]ربعاء|الخميس|الجمع[ةه]|وصلت|وصلنا|بالطريق|في\s*الطريق|طالع|جاي/;
      // (AD_BUTTON_R149 restated here: this block is also run on its own by tests/agent-upgrade)
      const btnR149 = (t: string) => /^(أبي|ابي|أبغى|ابغى)\s*[اأ]زور\s*(ال)?(فيلا|بيت|شق[ةه])[^\n]{0,30}\s(اليوم|باكر|بكر[ةه])[\s.!؟?]*$/.test(String(t || "").replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim());
      if (insR149.some(btnR149) && !insR149.filter((t: string) => !btnR149(t)).some((t: string) => DAY_WORD_R149.test(t))) { out.no_location_visit = true; out.guard_ad_button_no_visit = true; }
    }
    // R2 / R42: before a visit the agent does not talk about the price being fixed or negotiable, and a discount question gets
    // «شوف العقار أول» + the visit question. The price itself stays; only the negotiation words are taken out.
    const NEGO_SAID = /قابل\s*للتفاوض|غير\s*قابل|يتفاوض|نتفاوض|ننزل|ينزل\s*(السعر|شوي)|نخصم|خصم|(آخر|اخر)\s*سعر|السعر\s*النهائي|(السعر\s*)?(وهو\s*|وهي\s*)?ثابت/;
    const NEGO_ASK = /قابل\s*للتفاوض|تفاوض|ينزل|تنزل|خصم|(آخر|اخر)\s*سعر|السعر\s*النهائي|نهائي|في(ه)?\s*مجال|(^|\s)(كم\s*)?([اآ]خرك|[اآ]خره|[اآ]خرها)(\s|$|؟)/;
    // decision 27 (Ahmed 18 Nov 2026): a buyer still sorting out his bank is not asked when he visits
    const bankWait = /بنك|تمويل|قرض|سقف/.test(history.filter((h: any) => h.direction === "inbound").slice(-6).map((h: any) => String(h.transcript || h.body || "")).join(" "));
    // decision 24 (Ahmed 18 Nov 2026: «إلا إذا كان العقار غير قابل للتفاوض نقوله من بداية السعر ثابت»): a client who has not
    // visited and asks about the price of a property whose price is fixed is told it is fixed, not «شوف العقار أول».
    if (prop?.price_negotiable === "fixed" && !out.visit_first && !out.guard_see_first && ["buyer", "tenant"].includes(out.category) && out.action === "none"
      && NEGO_ASK.test(burstSaid) && !visitedIds.has(prop.id) && !history.some((h: any) => h.direction === "inbound" && SAID_VISITED.test(String(h.transcript || h.body || "")))) {
      const nego = (t: string) => t.length <= 250 && (SEE_FIRST.test(t) || /ثابت|قابل\s*للتفاوض|نتكلم\s*(في|ب)\s*?ال?سعر/.test(t));
      const visitQ = texts.filter((t) => t.length < 90 && /(تزور|تزورون|تزورين)\s*؟/.test(t));
      texts = [...texts.filter((t) => !nego(t) && !visitQ.includes(t)), "بالنسبة للسعر نعم ثابت", ...(bankWait ? [] : visitQ.length ? visitQ.slice(0, 1) : ["متى يناسبك تزور ؟"])];
      out.guard_fixed_from_start = true;
    }
    if (!out.visit_first && !out.guard_see_first && !out.guard_fixed_from_start && ["buyer", "tenant"].includes(out.category) && out.action !== "handoff"
      && texts.some((t) => t.length <= 250 && NEGO_SAID.test(t) && !SEE_FIRST.test(t))) {
      const visitedThis = out.property_id ? visitedIds.has(out.property_id) : visitedIds.size > 0;
      const saidVisited = history.some((h: any) => h.direction === "inbound" && SAID_VISITED.test(String(h.transcript || h.body || "")));
      if (!visitedThis && !saidVisited && !(await r16Seen(out.property_id || null))) {
        texts = texts.flatMap((t) => {
          if (t.length > 250 || !NEGO_SAID.test(t) || SEE_FIRST.test(t)) return [t];
          const kept = /[0-9٠-٩]/.test(t) ? t.replace(/\s*(و\s*)?(هو\s*|هي\s*|السعر\s*)?(ثابت|غير\s*قابل\s*للتفاوض|قابل\s*للتفاوض)[^\n]*/g, "").trim() : "";
          return kept && !NEGO_SAID.test(kept) ? [kept] : [];
        });
        if (NEGO_ASK.test(burstSaid) && !texts.some((t) => SEE_FIRST.test(t))) texts.push("شوف العقار أول واذا ناسبك نتكلم في السعر");
        if (!bankWait && !texts.some((t) => /(تزور|تزورون|تزورين)\s*؟/.test(t)) && !["send_location", "send_owner_number", "send_lockbox", "book_viewing"].includes(out.action)) texts.push("متى يناسبك تزور ؟");
        out.guard_price_before_visit = true;
      }
    }
    // R11: the location, the lockbox or the owner's number never goes out before the client said when he is coming
    if (["send_location", "send_owner_number", "send_lockbox"].includes(out.action)) {
      // R132 (Ammar 96956265, 28 Nov: «راتبي حدود ٧٠٠», «نعطيك لين ٦٨ الف» counted as a time, the location went before he said
      // when, the visit was noted and 1.5 h later he was asked «كيف شفت فيلا الرميس» though he had said «بشوف وقت»): a number
      // is a time only as an hour (1 to 12, or 13-24 with «:»), not money, a salary, rooms or metres
      const TIME_SAID = /ا?ليوم|الحين|الان|الآن|بكر|باكر|بعد\s*(شوي|ساع|الظهر|العصر|المغرب|العشا|الدوام|صلا)|العصر|الصبح|الصباح|المغرب|الظهر|الليل|المسا|الساع|طالع|جاي|في الطريق|وصلت|وصلنا|السبت|ال[اأ]حد|ال[اإ]ثنين|الثلاثاء|ال[اأ]ربعاء|الخميس|الجمعة|(^|[\sس])([0-9٠-٩]{1,2}([:٫.][0-9٠-٩]{2})?)(?![0-9٠-٩]|\s*(الف|ألف|ريال|ر\.ع|غرف|غرفة|متر|م²|م2|سن|شهر|يوم|ايام|أيام|%|دور|حمام))/;
      const recentIn = history.filter((h: any) => h.direction === "inbound").slice(-6).map((h: any) => String(h.transcript || h.body || "")).join(" ");
      const booked = visits.some((v: any) => (!prop || v.property_id === prop.id) && ["scheduled", "confirmed", "postponed"].includes(v.status));
      if (!out.viewing_date && !out.viewing_time && !booked && !TIME_SAID.test(recentIn) && !out.guard_location_on_day && !out.guard_open_location) {
        out.action = "none"; out.guard_location_before_time = true;
        texts = texts.filter((t) => !/تقدر\s*تشوف|مفتوح|المفتاح|الرمز/.test(t));
        // R132: no «برسلك الموقع» promise here; the question tells him the location comes as soon as he says when
        texts = texts.filter((t) => !(t.length <= 200 && FG_LOC_PROMISE.test(t)));
        if (!texts.some((t) => /(تزور|تزورون|تزورين)\s*؟/.test(t))) texts = [...texts.slice(0, 1), LOCATION_ASK.test(recentIn) ? FG_LOC_WHEN : "متى يناسبك تزور ؟"];
      }
    }
    // R175b (Rania 5 Dec 2026, «ابعت لوكيشن المكتب» after her office appointment: the reply became «متى بتروح ؟ عشان ارسلك
    // اللوكيشن» as if she asked for the villa): the office location is not a property location. Nothing about the property goes;
    // the office's standard Al Khoudh location message goes instead (Ahmed 5 Dec: the only office is Al Khoudh).
    {
      let lo = -1; history.forEach((h: any, i: number) => { if (h.direction === "outbound") lo = i; });
      const newestIn = history.slice(lo + 1).filter((h: any) => h.direction === "inbound").map((h: any) => String(h.transcript || h.body || "")).join(" ");
      if (OFFICE_LOC_ASK.test(newestIn)) {
        if (["send_location", "send_owner_number", "send_lockbox"].includes(out.action)) out.action = "none";
        texts = texts.filter((t) => !(t.length <= 200 && (t.includes(FG_LOC_WHEN) || FG_LOC_PROMISE.test(t) || /(تزور|تزورون|تزورين)\s*؟/.test(t))));
        if (!texts.some((t) => t.includes("مزون سكوير"))) texts = [...texts.filter((t) => !/لوكيشن\s*(ال)?مكتب|موقع\s*(ال)?مكتب/.test(t)), OFFICE_LOC_TEXT];
        if (out.action === "handoff" && /لوكيشن|موقع/.test(String(out.handoff_reason || "")) && /مكتب/.test(String(out.handoff_reason || ""))) { out.action = "none"; out.handoff_reason = null; }
        out.guard_r175_office_location = true;
      }
    }
    // R45: the agent never asks for or proposes a day or an hour for a meeting, and never confirms one; the invitation ends with «يناسبك ؟»
    const MEETING_WORD = /اجتماع|نجتمع|المطور|تمر\s*(علينا\s*)?المكتب|في\s*المكتب|مكتبهم|اونلاين|أونلاين/;
    if (texts.some((t) => t.length <= 250 && MEETING_WORD.test(t))) {
      const before = texts.join("\n");
      texts = texts.filter((t) => !(t.length <= 250 && MEETING_WORD.test(t) && /نشوفك|تم\s*الحجز|تم\s*ت[اأ]كيد|الموعد\s*مؤكد|موعدنا/.test(t)))
        .map((t) => (t.length <= 250 && MEETING_WORD.test(t) ? t.replace(/(أي|اي)\s*(يوم|وقت)\s*يناسبك\s*؟?|متى\s*يناسبك\s*؟?|الساعة\s*كم\s*يناسبك\s*؟?/g, "يناسبك ؟")
          : /^\s*((أي|اي)\s*(يوم|وقت)|متى)\s*يناسبك\s*؟?\s*$/.test(t) ? "يناسبك ؟" : t));
      if (texts.join("\n") !== before) out.guard_meeting_time = true;
    }
    // R18: on the Muscat number a line about a project carries only the figures Ahmed wrote (57 الف, the offer's date, the
    // residency figures). Any other figure about a project is replaced by the fixed line.
    if (investorRoute(conv.route_key) && texts.length) {
      const ALLOWED_NUM = new Set(["57", "57000", "30", "2026", "50", "50000", "200", "200000", "2", "10", "0", "71770030", "92344273"]);
      const western = (s: string) => s.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
      const fixedLine = "الاسعار تختلف حسب الوحدة والمساحة والمرحلة";
      const bad: boolean[] = [];
      for (const t of texts) {
        const nums = (western(t).match(/\d[\d,٬]*/g) || []).map((n) => n.replace(/[,٬]/g, ""));
        bad.push(t.length <= 250 && !/https?:\/\//.test(t) && !/قريب|قرب|تبعد|دقيقة|دقايق|دقائق/.test(t) && nums.some((n) => !ALLOWED_NUM.has(n))
          && (/الآيكونيك|الايكونيك|وادي\s*زها|المطور/.test(t) || await mentionsProject(msg.company_id, [t])));
      }
      if (bad.some(Boolean)) {
        texts = texts.map((t, i) => (bad[i] ? fixedLine : t)).filter((t, i, a) => a.indexOf(t) === i);
        out.guard_project_figure = true;
      }
      // nothing is glued to the fixed line («… وما عندي سعر محدد لغرفتين وصالة», dry run of 15 Nov: R41 never says «ما عندي»)
      const glued = (t: string) => t.length <= 200 && t.includes(fixedLine) && t.trim() !== fixedLine && /ما\s*(عندي|عندنا|معي)/.test(t);
      if (texts.some(glued)) {
        texts = texts.map((t) => (glued(t) ? fixedLine : t)).filter((t, i, a) => a.indexOf(t) === i);
        out.guard_fixed_line = true;
      }
    }
    // ---- 14 Nov 2026, batch 3 ----
    // R12: a clear call request is never answered with words: no reply, and Ahmed gets «طلب اتصال:». The one exception stays with
    // the brain: a client who says he already tried to call and nobody answered gets the allowed sentence.
    const CALL_ASK = /(^|\s)(اتصل|اتصلوا|دق|دقوا|رن)\s*(علي|عليي|عليّ|بي|فيني|فيي|عليه)(\s|$|[.!،,؟?])|ممكن\s*(رقمك|تتصل|اتصال)|متى\s*(تتصل|تتصلون|بتتصل)|(ابي|ابغى|ابغا|اريد|أريد|ابيك|اباك)\s*(تتصل|اتصال|احد يتصل|أحد يتصل)|(احسن|أحسن|الافضل|الأفضل)\s*(اتصل|تتصل|اتصال)/;
    const CALL_TRIED = /(حاولت|اتصلت|دقيت|رنيت|اتصلنا)[^\n]{0,30}(ما|ولا|محد|ماحد)/;
    const callReason = /^\s*طلب اتصال/.test(String(out.handoff_reason || ""));
    if (CALL_ASK.test(burstSaid) && !CALL_TRIED.test(burstSaid) && !ignored && out.action !== "book_meeting"
      && !(out.action === "handoff" && (callReason || HARD_HANDOFF.test(String(out.handoff_reason || ""))))) {
      texts = []; out.action = "handoff"; out.handoff_reason = short(`طلب اتصال: ${out.intent || out.crm_note || "العميل طلب اتصال"}`, 300);
      out.guard_call_request = true;
    }
    // R93 (Ahmed 17 Nov 2026 night: «ايه حوّله لي بتنبيه»): a client who says the number we gave (the owner's, the other
    // branch's) or ours did not answer («تواصلت محد يرد», «رسلت لهم ما ردوا علي», «م يردوا») was sent back to the same number.
    // Now he gets R12's allowed sentence once, the chat goes to Ahmed as «ما يردون:», and Ahmed is told on WhatsApp.
    const NO_ANSWER = /(تواصلت|اتصلت|راسلت|رسلت|ارسلت|أرسلت|دقيت|كلمت|حاولت)[^\n]{0,40}(محد|ماحد|ما\s*حد|(ما|م)\s*رد(و|وا)?(\s|$)|(ما|م)\s*ير?د(و|ون|وا)?(\s|$)|ولا\s*رد|(ما|م)\s*حصلت\s*رد)|(^|\s)(محد|ماحد)\s*ير?د|(^|\s)(ما|م)\s*(يردوا|يردون|يردو|ردوا|ردو)(\s|$)/;
    if (NO_ANSWER.test(burstSaid) && !ignored && out.action !== "book_meeting" && !/^\s*(تفاوض|مشتري جاد|دراسة سعر|اجتماع)\s*:/.test(String(out.handoff_reason || ""))) {
      const R12_LINE = "حاليا الاستاذ احمد مشغول ان شاء الله اول ما يفضى يتصل فيك بس خبرنا وش الموضوع ونقدر نساعدك هنا في الواتساب";
      const saidIt = history.slice(-6).some((h: any) => h.direction === "outbound" && String(h.body || "").includes("اول ما يفضى يتصل فيك"));
      texts = saidIt ? [] : [R12_LINE];
      out.action = "handoff"; out.handoff_reason = short(`ما يردون: ${burstSaid.replace(/\s+/g, " ").trim()}`, 300);
      out.guard_no_answer = true; out.no_answer_alert = true;
    }
    // R10 / R20: an owner who says the property belongs to heirs, or is mortgaged or lived in, is declined with the fixed lines and
    // asked for nothing. Only on his own clear words (never on «ما فيه رهن» / «فاضي»), and never in a chat where the office wrote
    // itself (the property Ahmed brought is the written exception).
    if (out.category === "seller" && !review && !texts.some((t) => DECLINE_RE.test(t)) && out.action !== "handoff"
      && !history.some((h: any) => h.direction === "outbound" && h.actor_type === "human")) {
      const ownerSaid = history.filter((h: any) => h.direction === "inbound").slice(-8).map((h: any) => String(h.transcript || h.body || "")).join("\n");
      // R91 dry run: «مؤجر وما فيه رهن» is a «no» too (the «و» stuck to «ما»)
      const neg = (re: RegExp) => new RegExp(`(^|\\s)و?(ما|مو|مب|ماهو|مافي|بدون|لا|ولا|ليس|غير|مش)\\s*(هو\\s*|هي\\s*|في\\s*|فيه\\s*|عليه\\s*|عليها\\s*|فيها\\s*)?(${re.source})`);
      const HEIRS = /(مال|حق|ملك|باسم|بين)\s*(ال)?ورث|(البيت|العقار|الارض|الأرض|الفيلا|المزرعة)\s*(هذا\s*|هذي\s*)?(ال)?ورث|للورث|ورثة\s*(ابو|أبو|والد|المرحوم)|تركة|تركه/;
      const MORTGAGED = /مرهون|مرهونة|(عليه|عليها|فيه|فيها|في)\s*رهن/;
      // R91 (Ahmed 16 Nov 2026): «مسكون» means the owner or his family live in it. A rented property (a tenant lives in it) is
      // taken as usual, so the owner's line that names a tenant or a rent never counts as lived in.
      const OCCUPIED = /ساكنين\s*(فيه|فيها|في البيت)|(انا|أنا|احنا|نحن|اهلي|أهلي|عيالي|عائلتي|العايلة|العائلة|الاهل|الأهل)\s*(ساكن|ساكنين)|مسكون|مسكونة/;
      const RENTED = /مستأجر|مستاجر|مأجر|ماجر|مؤجر|موجر|ايجار|إيجار|اجار|أجار|للإيجار|ساكن\s*فيه\s*(واحد|ناس|عايلة|عائلة|اجانب|أجانب|وافد)/;
      const says = (re: RegExp) => re.test(ownerSaid) && !neg(re).test(ownerSaid);
      const ownerLives = ownerSaid.split("\n").some((l: string) => OCCUPIED.test(l) && !neg(OCCUPIED).test(l) && !RENTED.test(l));
      const heirs = says(HEIRS), held = says(MORTGAGED) || ownerLives;
      if (heirs || held) {
        texts = [heirs ? "نعتذر منك احنا ما نستلم عقارات الورثة" : "نعتذر منك احنا ما نستلم عقارات مرهونة او ساكن فيها صاحبها","الله يسعدك 🌷"];
        out.action = "none"; out.guard_owner_decline = heirs ? "heirs" : "mortgaged_or_occupied";
      }
      // dry run rows 1046-1085 (17 Nov): «تعرض فيلا للبيع مسكونه سنه» (lived in for a year: its age) got the R91 apology from
      // the model itself. When «مسكون» only gives how long it was lived in, and nothing else says the owner lives there or it is
      // mortgaged or heirs', the owner is asked R91's question instead.
      const LIVED_AGE = /مسكون[هة]?\s*(من\s*|لمد[ةه]\s*)?(سن[هة]|سنتين|شهور|[0-9٠-٩]+\s*(سن|شه))/;
      if (!heirs && !says(MORTGAGED) && LIVED_AGE.test(ownerSaid) && !ownerSaid.replace(LIVED_AGE, " ").split("\n").some((l: string) => OCCUPIED.test(l) && !neg(OCCUPIED).test(l) && !RENTED.test(l))
        && texts.some((t) => /ساكن\s*فيها\s*صاحبها|ما\s*نستلم\s*عقارات\s*(مسكون|ساكن)/.test(t))) {
        texts = ["البيت الحين فاضي ولا مؤجر ولا ساكنين فيه ؟"]; out.action = "none"; delete out.guard_owner_decline; out.guard_lived_age = true;
      }
    }
    // R92 (Ahmed 17 Nov 2026 evening: an owner who says he will move in later if it does not sell, «بسكن فيها من بداية شهر ١٢»,
    // is taken, not declined: «اذا تريد تعرض معانا… ما يصير بعدين تسكن في البيت، لازم تنتظر شوية… واذا ما بتاع… عندك الحرية
    // التامة»). Also the «مسكونه سنه» case when the apology came from the model itself (the block above only runs when the model
    // did not decline). Never over a mortgage, heirs, or the owner living there now.
    if (out.category === "seller" && !review && out.action !== "handoff") {
      const said2 = history.filter((h: any) => h.direction === "inbound").slice(-8).map((h: any) => String(h.transcript || h.body || "")).join("\n");
      const declinedLived = texts.some((t) => /ساكن\s*فيها\s*صاحبها|ما\s*نستلم\s*عقارات\s*(مسكون|ساكن)/.test(t));
      const mortgaged2 = /مرهون|(عليه|عليها|فيه|فيها|في)\s*رهن/.test(said2) && !/(^|\s)و?(ما|مو|مب|بدون|لا|مافي)\s*(في\s*|فيه\s*|عليه\s*|عليها\s*)?(رهن|مرهون)/.test(said2);
      const heirs2 = /(مال|حق|ملك|باسم|بين)\s*(ال)?ورث|ورثة|تركة|تركه/.test(said2);
      const LIVED_AGE2 = /مسكون[هة]?\s*(من\s*|لمد[ةه]\s*)?(سن[هة]|سنتين|شهور|[0-9٠-٩]+\s*(سن|شه))/;
      const FUTURE_LIVE = /(^|\s)(بسكن|بنسكن|بسكنها|بنسكنها|راح\s*(اسكن|نسكن)|ناوي\s*(اسكن|نسكن)|ننوي\s*نسكن|بنتقل\s*(فيه|فيها|له|لها))/;
      const NOW_LIVE = /ساكنين\s*(فيه|فيها|في\s*البيت)|(انا|أنا|احنا|نحن|اهلي|أهلي|عيالي|عائلتي|الاهل|الأهل)\s*(ساكن|ساكنين)|حاليا\s*ساكن/;
      const nowLives = said2.split("\n").some((l: string) => NOW_LIVE.test(l) || (/مسكون/.test(l) && !LIVED_AGE2.test(l) && !/مستأجر|مستاجر|مؤجر|موجر|ايجار|إيجار/.test(l)));
      const FUTURE_LINE = "اذا تبي تعرضه معانا لازم يظل البيت فاضي فترة التسويق واذا ما انباع بعدين لك الحرية تسكن فيه";
      if (!mortgaged2 && !heirs2 && !nowLives) {
        if (FUTURE_LIVE.test(said2)) {
          const told = history.some((h: any) => h.direction === "outbound" && String(h.body || "").includes("لازم يظل البيت فاضي"));
          if (declinedLived) { texts = [FUTURE_LINE, "يناسبك ؟"]; out.action = "none"; delete out.guard_owner_decline; out.guard_future_live = true; }
          else if (!told && texts.length) { texts = [FUTURE_LINE, ...texts]; out.guard_future_live = true; }
        } else if (declinedLived && LIVED_AGE2.test(said2)) {
          texts = ["البيت الحين فاضي ولا مؤجر ولا ساكنين فيه ؟"]; out.action = "none"; delete out.guard_owner_decline; out.guard_lived_age = true;
        }
      }
    }
    // R23, measured only: a soft handoff that leaves the customer with no reply is marked, so it can be counted
    if (out.action === "handoff" && !texts.length && !HARD_HANDOFF.test(String(out.handoff_reason || "")) && !/^\s*طلب اتصال/.test(String(out.handoff_reason || ""))) out.soft_handoff_no_reply = true;
    // Ahmed 14 Nov: «حصلت» / «اشتريت» after our «لين الحين تبحث ؟» means the search is over. No reply and no «مبروك»; the
    // client's active requests are closed further down and Ahmed gets a note in the CRM. «ما حصلت» is not that.
    // R151: a call request with no subject known in the chat is asked the subject first and does not reach Ahmed
    {
      const since151 = Date.now() - 48 * 3600000;
      const o151: any = { action: out.action, handoff_reason: out.handoff_reason, property_id: out.property_id, crm_note: out.crm_note };
      callTopicGuard(o151, !!prop || visitedIds.size > 0 || ["seller", "active_deal"].includes(String(out.category || "")),
        history.filter((h: any) => h.direction === "inbound").map((h: any) => `${String(h.transcript || h.body || "")} ${h.referral || ["image", "video", "document", "location"].includes(String(h.message_type || "")) ? "http" : ""}`).join(" "),
        history.filter((h: any) => h.direction === "outbound" && (!h.created_at || new Date(h.created_at).getTime() >= since151)).slice(-12).map((h: any) => String(h.body || "")));
      if (o151.guard_r151_call_topic && !ignored) { texts = o151.reply_messages; out.action = "none"; out.handoff_reason = null; out.crm_note = o151.crm_note; out.guard_r151_call_topic = o151.guard_r151_call_topic; }
    }
    // R177 (Ahmed 5 Dec 2026, Rania called from a Bahraini number on Saturday: «في الاجازات وبعد ساعات العمل يكون فقط واتساب»;
    // changes R12 by his card): calls are Sunday to Thursday 8 AM to 4 PM Muscat. Outside that, a call request or «اتصلت وما رديتوا»
    // gets the hours line once (no promise, no hour of a call) and still goes to Ahmed as «طلب اتصال:» for the next office day.
    {
      // «اتصل عليكم من رقم بحريني ما تردون» (golden 39): a call word, then «ما تردون/ما ترد/محد يرد» within 40 characters
      const R177_MISSED = /(اتصل|اتصلت|اتصلنا|دقيت|رنيت|اكلمكم|أكلمكم)[^\n]{0,40}(ما|محد|ماحد|ولا)\s*(تردون|تردو|ترد|يرد|يردون|رديتوا|رديتو|رديت|ردو)(\s|$|[.!،,؟?])/;
      const offH = r177OffHours(Date.parse(String(msg.message_timestamp || "")) || Date.now()); // the answered message's time (dry runs replay old ones)
      const aboutUs = CALL_ASK.test(burstSaid) || CALL_TRIED.test(burstSaid) || R177_MISSED.test(burstSaid) || texts.some((t: string) => /(اول|أول)\s*ما\s*يفض/.test(String(t || ""))) || (out.guard_no_answer && /(اتصل|دقيت|رنيت|حاولت)/.test(burstSaid) && !/(المالك|الرقم اللي|رقمه|صاحب)/.test(burstSaid));
      if (offH && aboutUs && !ignored && out.action !== "book_meeting" && !/^\s*(تفاوض|مشتري جاد|دراسة سعر|اجتماع)\s*:/.test(String(out.handoff_reason || ""))) {
        const saidIt = history.slice(-8).some((h: any) => h.direction === "outbound" && String(h.body || "").includes("الاتصال متاح من الأحد للخميس"));
        if (out.guard_r151_call_topic) {
          // R151 asked the subject (no subject known): it stays a question and does not reach Ahmed; the hours line goes first once
          if (!saidIt) texts = [r177Line(offH), ...texts];
          out.guard_r177_after_hours = offH;
        } else {
        texts = saidIt ? [] : [r177Line(offH), "خبرنا وش الموضوع ونقدر نساعدك هنا في الواتساب"];
        out.action = "handoff";
        if (!/^\s*(طلب اتصال|ما يردون)\s*:/.test(String(out.handoff_reason || ""))) out.handoff_reason = short(`طلب اتصال: ${out.intent || burstSaid.replace(/\s+/g, " ").trim() || "العميل طلب اتصال"}`, 300);
        out.guard_r177_after_hours = offH;
        }
      }
    }
    let lastOutBody = "";
    for (const h of history) if (h.direction === "outbound") lastOutBody = String(h.body || "");
    const FOUND_RE = /(^|\s)(حصل|حصلت|حصلنا|لقيت|لقينا|اشتريت|اشترينا|شريت|شرينا|وقفت\s*البحث)(\s|$|[.!،,])/;
    const NOT_FOUND_RE = /(^|\s)(ما|مب|مو|لسا|لسه|بعدني|بعدنا|لا)\s+(حصل|لقي)/;
    // SQL166: «خلاص ما ابحث» / «ما عاد ابحث» after «لين الحين تبحث ؟» also ends the search; «حالياً ما ابحث» / «ما ابحث الحين بعد
    // شهرين» is a pause, not an end, and is left to the model
    const NO_LONGER_RE = /(^|\s)(خلاص\s*ما|ما\s*عاد|ما|مب|مو)\s*([اأ]بحث|[اأ]دور|نبحث|ندور|محتاج|[اأ]حتاج)(\s|$|[.!،,])/;
    const PAUSE_WORDS = /بعد|شهر|سن[ةه]|فتر[ةه]|حالي|الحين|مؤقت|لين|الين|اول|ظروف/;
    // and only a short answer that names nothing else: «ما ابحث عن فيلا ابي ارض» is a correction of the request, not an end
    const noLonger = (t = "") => NO_LONGER_RE.test(t) && t.trim().length <= 40 && !PAUSE_WORDS.test(t) && !/(^|\s)(عن|ابي|ابغ|اريد|بس|لكن|ارض|فيلا|فل[ةه]|شق|بيت|منزل|استراح)/.test(t);
    // 15 Nov 2026 (dry run on 124 chats: «وجدت خيار مناسب», «اخذت بيت في سيب», «حصلنا فيلا بقيمه أقل», «حاليا متوقف عن
    // الشراء» came as answers to our other follow-ups, «انحجزت وحدة منها…» and «ما متوفره حالياً بس عندنا…», and the requests
    // stayed open): the same R50 after any follow-up of ours, but only when the client names what he found (a property word)
    // or says he stopped buying, so «حصلت رقمكم» after an offer is not read as the end of the search.
    const FOLLOWUP_SAID = /لين الحين (تبحث|تدور)|خيارات ثاني[ةه]|انحجزت وحد[ةه]|ما متوفر[ةه] حالياً|[اأ]رسلك تفاصيل|عندنا (فيلا|بيت|شق[ةه]|[اأ]رض|منزل)/;
    const FOUND_THING_RE = /(^|\s)((حصل(ت|نا)?|لقي(ت|نا)|اشتري(ت|نا)|شري(ت|نا)|وجد(ت|نا)|[اأ]خذ(ت|نا)|خذي(ت|نا))\s*(لي\s*|لنا\s*)?(خيار|بيت|فيلا|فل[ةه]|شق[ةه]|[اأ]رض|منزل|عقار)|(متوقف(ين)?|وقف(ت|نا))\s*(عن\s*)?(ال)?(شراء|بحث))/;
    // R144 (audit 29 Nov, عمار البلوشي 96261191: «72 ألف واجد وايد، بس ترسل لي التفاصيل» + a voice note «إذا لقيت صوب الشخاخيط…»
    // got «مبروك»): «لقيت» after «إذا / لو» is his wish for us, and a burst that asks for details or names what he wants is a search.
    const STILL_SEARCHING = /(^|\s)(اذا|إذا|لو|ان|إن)\s+(حصل|لقي|وجد)|(^|\s)(ترسل|ارسل|أرسل|ابي|أبي|ابغى|أبغى|اريد|أريد|التفاصيل|الفيديو|الصور|يفضل|افضل|أفضل)(\s|$|[.!،,])/;
    if (!NOT_FOUND_RE.test(burstSaid) && !STILL_SEARCHING.test(burstSaid) && !/[؟?]/.test(burstSaid) && out.action !== "handoff"
      // decision 70 (Ahmed 18 Nov 2026): a bare «حصلت» after «نزل عندنا … ممكن يناسب طلبك» is the same R50 (no «الله يسعدك»)
      && ((/لين الحين تبحث|نزل عندنا|هذي تفاصيل/.test(lastOutBody) && (FOUND_RE.test(burstSaid) || noLonger(burstSaid))) || (FOLLOWUP_SAID.test(lastOutBody) && FOUND_THING_RE.test(burstSaid)))) {
      // SQL166 (Ahmed 27 Nov «نبارك له ونطلعه»): one short line now, in place of decision 70's silence. Found = «مبروك»; stopped
      // without finding = a warm goodbye. His active requests still close below (search_stopped), never deleted.
      const foundIt = /(^|\s)(حصل|لقي|اشتري|شري|وجد|[اأ]خذ)/.test(burstSaid);
      texts = [foundIt ? "مبروك 🌷 الله يتمم لك على خير" : "حياك الله 🌷 إذا احتجت شي مستقبلاً احنا موجودين"];
      out.action = "none"; out.search_stopped = true; out.guard_search_stopped_reply = true;
    }
    // R71 (Ahmed 14 Nov 2026): she booked or bought, we congratulated, and she only closes the talk: no reply, no draft, the search ends
    if (closedAfterBooking(history)) { texts = []; out.action = "none"; out.handoff_reason = null; out.search_stopped = true; out.guard_closed_after_booking = true; }
    // R49 held by code (15 Nov 2026; an absolute rule that was words only, no failure of it was seen in the dry run): the client's
    // last words are thanks only, so the reply is «العفو» alone, with no question, offer or repeated line. Only over a plain reply: not when
    // the model chose to say nothing, not with a handoff or a location going out, and R71 above already took its case.
    const welcome = /[ء-ي]/.test(burstSaid) ? "العفو" : "You're welcome"; // R69: an English-writing client is answered in English
    if (texts.length && out.action === "none" && !out.search_stopped && thanksOnly(burstSaid) && !(texts.length === 1 && String(texts[0]).trim() === welcome)) {
      texts = [welcome]; out.guard_thanks_only = true;
    }
    // the ad text goes once per conversation: if a long office message about this property already went out, drop it
    if (prop) {
      const priceKey = prop.price ? String(Math.round(Number(prop.price) / 1000)) : "";
      // same price is not enough (7 Nov: the Sowmhan 69 ad counted as the Shakhakheet 69 ad and the customer got nothing):
      // the old ad must also name this property's area
      const areaKey = String(prop.area || "").replace(/^(ولاية|بركاء|مسقط)\s+/, "").split(/\s+/)[0].replace(/^ال/, "");
      // and its land size (8 Nov: the sold Rumais 59 villa 300 m² ad counted as the ad of the Rumais 59 villa 305 m² offered instead)
      const sizeKey = prop.land_size ? String(Math.round(Number(prop.land_size))) : "";
      const sentAd = history.some((h: any) => h.direction === "outbound" && String(h.body || "").length > 250
        && (!priceKey || String(h.body).replace(/[,٬]/g, "").includes(priceKey))
        && (!areaKey || String(h.body).includes(areaKey))
        && (!sizeKey || String(h.body).includes(sizeKey)));
      // Moe (6 Nov): a short summary went out and he asked for the full details "like the first one":
      // when the customer asks for more / complete details, the full ad may go again.
      let lastOutIdx = -1; history.forEach((h: any, i: number) => { if (h.direction === "outbound") lastOutIdx = i; });
      const askedFull = history.slice(lastOutIdx + 1).some((h: any) => h.direction === "inbound"
        && /تفاصيل|كامل|مختصر|ناقص|اكثر|أكثر|زياده|زيادة|مثل الاول|مثل الأول|details|more info/i.test(String(h.transcript || h.body || "")));
      if (sentAd && !askedFull) texts = texts.filter((t) => t.length <= 250);
      // after the ad, always ask when they can visit (unless the action already books it)
      const hasAd = texts.some((t) => t.length > 250);
      const asksVisit = texts.some((t) => /تزور|الزيارة|زياره|تشوف/.test(t));
      const waitsBank = /تمويل|البنك|بنك/.test(String(out.request?.followup_note || ""));
      // not after closing words, and not when the visit is already with the owner or was already asked about
      const onlyClosing = texts.every((t) => t.length < 25 && /العفو|الله يسعدك|مبروك|تسلم|حياك/.test(t));
      const visitHandled = history.some((h: any) => h.direction === "outbound" && /تزور|زيار|المالك مباشرة|نسق مع المالك|\[contacts\]/.test(String(h.body || "") + (h.message_type === "contacts" ? "[contacts]" : "")));
      // (dry run rows 777-816, 17 Nov: «الفيلا اللي ارسلتها ما متوفره حالياً» + «متى يناسبك تزور ؟» with nothing else offered)
      const goneOnly = texts.some((t) => t.length <= 200 && /ما\s*متوفر|انباع/.test(t)) && !texts.some((t) => t.length > 250 || /عندنا|المتبقي/.test(t));
      if (texts.length && !onlyClosing && !waitsBank && (hasAd || sentAd) && !asksVisit && !goneOnly && out.action === "none" && !visitHandled) texts.push("متى يناسبك تزور ؟");
    }
    // ---- R66 (Ahmed 14 Nov 2026, note 85d613bb; changes R22): Barka is not offered to every client of the Muscat number ----
    // «اذا تقبل بركاء عندنا …» and «تحب ارسلك تفاصيلها ؟» are taken out unless he said he looks in المعبيلة or near Barka. A client
    // who named his area gets «اول ما يتوفر بتواصل معك» (R53); one who has not is asked where he looks. Not over a handoff.
    if (conv.route_key === "muscat" && out.action === "none" && texts.some((t) => t.length <= 250 && R66_BARKA_OFFER.test(t))) {
      const saidAll = history.filter((h: any) => h.direction === "inbound").map((h: any) => String(h.transcript || h.body || "")).join(" ");
      if (!nearBarka(saidAll, props.filter((p: any) => p.branch_key === "barka").map((p: any) => p.area))) {
        texts = texts.filter((t) => !(t.length <= 250 && (R66_BARKA_OFFER.test(t) || R66_DETAILS_ASK.test(t))));
        const line = (out.request?.areas || []).length ? "اول ما يتوفر بتواصل معك" : "في اي منطقة تبحث ؟";
        if (!texts.includes(line)) texts.push(line);
        out.guard_barka_offer = true;
      }
    }
    // ---- R62 (note of 14 Nov 2026, مرام, chat KLD): «عندك قناة في يوتيوب ؟» about a property ----
    // The reel is the whole video; the answer is the fixed pair «الافضل تشوف العقار على الطبيعة…» + the visit question, like the
    // photo request (R34). Only for a buyer or tenant on an available property he has not visited, when the reply is a plain
    // one (no handoff, no location going out). The branch rule (R48) still runs after this and takes the visit question out.
    if (YOUTUBE_ASK.test(burstSaid) && texts.length && prop && !visitedIds.has(prop.id) && ["buyer", "tenant"].includes(out.category) && out.action === "none"
      && !texts.some((t) => /على الطبيع[ةه]/.test(t))) {
      texts = texts.filter((t) => !(t.length < 90 && /(تزور|تزورون|تزورين|يناسبك)\s*؟/.test(t)) && !(t.length <= 250 && YOUTUBE_ASK.test(t)));
      texts.push(...YOUTUBE_LINES);
      out.guard_youtube = true;
    }
    // ---- R56 (Ahmed 14 Nov 2026): a property outside Muscat and Barka is declined, whatever the model wrote ----
    // Also over a «دراسة سعر:» handoff (13 Nov: two lands in Salalah were sent to pricing). Not over another handoff, not when
    // the lines are already in the reply, and never in a chat where the office wrote itself (a property Ahmed brought).
    if (out.category === "seller" && !texts.some((t) => OUT_OF_AREA_SAID.test(t)) && (out.action !== "handoff" || /^\s*دراسة سعر/.test(String(out.handoff_reason || "")))
      && !history.some((h: any) => h.direction === "outbound" && h.actor_type === "human")) {
      const place = outsideArea(out.owner_offer?.area, out.owner_offer?.wilayat);
      if (place) {
        // 15 Nov (dry run): the apology already went out in this chat (the owner only reacted to it): it is not sent twice
        const told = history.some((h: any) => h.direction === "outbound" && OUT_OF_AREA_SAID.test(String(h.body || "")));
        const salam = texts.find((t) => /^وعليكم السلام/.test(String(t).trim()));
        texts = told ? [] : [...(salam ? [salam] : []), ...OUT_OF_AREA_LINES, ...(salam ? [] : ["الله يسعدك 🌷"])];
        out.action = "none"; out.handoff_reason = null; out.guard_owner_area = place;
        if (told) out.guard_owner_area_repeat = true;
      }
    }
    // the visit question is its own message, never glued to the end of an ad (7 Nov, Ahmed)
    texts = texts.flatMap((t) => {
      const lines = t.split("\n");
      const last = lines[lines.length - 1] || "";
      return lines.length > 2 && /(تزور|تزورون|تزورين|الزيارة|تشوفه|تشوفها)\s*؟?\s*$/.test(last) && last.length < 90
        ? [lines.slice(0, -1).join("\n"), last] : [t];
    });
    // one visit question is enough
    // R120 (reply audit 23 Nov, عبدالله in Qatar 8930e472: «ممكن ترسل اذا معاك تصوير او اعلانات» got the meeting invitation only):
    // an investor asking for videos or ads of a project gets that project's newest reel (not sent in this chat) before the invitation
    let projectReel: string | null = null;
    if (out.category === "investor" && PROJECT_MEDIA_ASK.test(String(burstSaid || ""))) {
      try {
        const pr = await db.from("investment_projects").select("id,name,aliases").eq("company_id", msg.company_id).eq("archived", false);
        const talk = history.slice(-20).map((h: any) => String(h.transcript || h.body || "")).join(" ");
        const proj = (pr.data || []).find((p: any) => [p.name, ...(p.aliases || [])].some((w: any) => String(w || "").trim().length > 2 && talk.includes(String(w).trim())))
          || ((pr.data || []).length && /هيثم|صبور|وادي\s*زها/.test(talk) ? (pr.data || []).find((p: any) => /هيثم/.test(String(p.name))) : null);
        if (proj) {
          const rr = await db.from("instagram_media_catalog").select("permalink").eq("project_id", proj.id).not("permalink", "is", null).order("published_at", { ascending: false }).limit(5);
          projectReel = ((rr.data || []).map((x: any) => String(x.permalink)).find((u: string) => /^https:\/\/(www\.)?instagram\.com\//.test(u)
            && !history.some((h: any) => h.direction === "outbound" && String(h.body || "").includes((u.match(IG_CODE) || [])[1] || u)))) || null;
        }
      } catch (_) { /* no reel: the reply stays as it is */ }
    }
    // R74 to R79: Ahmed's decisions of 15 Nov 2026 (ownerDecisions above). The branch rule (R48) still runs after this.
    texts = ownerDecisions(out, texts, { history, burstSaid, prop, projectReel, visitedProp: !!prop && visitedIds.has(prop.id), visitedAny: !out.property_id && visitedIds.size > 0, visitedSome: visitedIds.size > 0,
      saidVisited: history.some((h: any) => h.direction === "inbound" && SAID_VISITED.test(String(h.transcript || h.body || ""))),
      handoffOpen: !!conv.human_handoff_required, hardHandoff: HARD_HANDOFF.test(String(out.handoff_reason || "")),
      gone: goneRows, available: props, route: String(conv.route_key || ""), typeLabel: typeAr, msgType: msg.message_type,
      budget: Number(out.request?.budget_max || client?.budget_max || 0) || null, nowHM: new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Muscat", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date()), todayM: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Muscat" }).format(new Date()) });
    // R138a: an ad lead's first reply carries the ad, the video and «مفتوحة» (adFirstReply above)
    if (!redo) texts = adFirstReply(out, texts, prop, history);
    // R114 guard (18 Nov audit, Raiaheen «فلا الرميس قابله للتفاوض؟»): a question about a villa got the rest house ad (the rest
    // house is the only available property in that area and its ad says «فيلا مصممة كاستراحة»). The brain rule alone did not
    // hold in the dry run. A client who asks about a villa and never spoke of a rest house, with no budget that reaches the
    // rest house, is not shown it: if a villa in that area is sold or reserved he hears that (the sold rule, the notice's own
    // second line), otherwise the rest house lines are taken out and, if nothing is left, he is asked for the ad link.
    {
      const said = String(burstSaid || "");
      const villaAsk = /(^|[\s،,])(ال)?(فيلا|ڤيلا|في?ل[ةه]|فلا|ڤل[ةه]|فلل)($|[\s،,؟?!.])/.test(said);
      const restSaid = /استراح/.test(said) || history.some((h: any) => h.direction === "inbound" && /استراح/.test(String(h.transcript || h.body || "")));
      const rest = props.find((p: any) => p.type === "resthouse" && (p.id === out.property_id || texts.some((t) => /استراح/.test(t))));
      const budget = Number(out.request?.budget_max || client?.budget_max || 0);
      if (villaAsk && !restSaid && rest && texts.some((t) => /استراح/.test(t)) && !(budget && budget >= Number(rest.price || 0) * 0.92)) {
        const sameArea = (a: any) => { const x = String(a || ""), y = String(rest.area || ""); return !!x && !!y && (x.includes(y) || y.includes(x)); };
        const goneVilla = soldRows.find((s: any) => ["villa", "twin_villa", "house"].includes(String(s.type)) && sameArea(s.area));
        // (reply audit 22 Nov, Azza 4b7e6a19 «متوفر معكم فلل ف الرميس او حي عاصم او حلبان ؟»: a general search named no villa, so
        // «الفيلا اللي سألت عنها انحجزت» was wrong; she hears there are none there and the budget question)
        const general = /فلل|متوفر/.test(said) && !/https?:\/\//.test(said) && !history.slice(burstStart).some((h: any) => h.direction === "inbound" && h.message_type === "image");
        if (goneVilla && general) {
          texts = [`${out.guard_how_are_you ? "الحمدلله\n" : ""}حالياً ما عندنا فلل متوفره في ${rest.area}`, "في حدود كم ميزانيتك ؟"];
        } else if (goneVilla) {
          texts = [`الفيلا اللي سألت عنها ${goneVilla.status === "reserved" ? "انحجزت" : "انباعت"}`, "تحب تشوف خيارات ثانية ؟"];
        } else {
          texts = texts.map((t) => t.length > 200 && /استراح/.test(t) ? "" : t.split("\n").filter((l) => !/استراح/.test(l)).join("\n").trim()).filter(Boolean);
          if (!texts.length) texts = ["ارسل لي رابط الاعلان او صورة منه عشان ارسلك التفاصيل والسعر بالضبط"];
        }
        if (out.property_id === rest.id) out.property_id = null;
        out.action = "none"; out.handoff_reason = null; out.guard_no_resthouse_for_villa = true;
      }
    }
    let askedOnce = false;
    texts = texts.filter((t) => { const q = t.length < 90 && /(تزور|تزورون|تزورين)\s*؟/.test(t); if (!q) return true; if (askedOnce) return false; askedOnce = true; return true; });
    // R22 / R116 last check (reply audit 22 Nov, اسماء الهنائي 35bb3ae0, dry run: the question the model wrote was taken out by a
    // later step and the offer went with none): a buyer offered the nearest home ends with a question
    if (out.action === "none" && out.category === "buyer" && texts.length && !texts.some((t) => /[؟?]/.test(t))
      && texts.some((t) => /(اقرب|أقرب)\s*شي/.test(t) && /\d/.test(t))) {
      texts.push(/[0-9٠-٩]/.test(String(burstSaid || "")) || out.request?.budget_max ? "تقدر تزيد شوي ؟" : "متى يناسبك تزور ؟"); out.guard_budget_question = true;
    }
    // keep the question even when there are two ads
    if (!redo && !ignored) try {
      const r145 = r145Lines(texts, { history, action: out.action, prop, viewingTime: out.viewing_time, category: out.category, purpose: prop?.listing_purpose,
        paymentKnown: !!client?.payment_method, hourSaidRe: HOUR_SAID, askHourRe: ASK_HOUR });
      texts = r145.texts; Object.assign(out, r145.flags);
    } catch (_) { /* optional */ }
    if (texts.length > 3) { const q = texts.find((t) => t.length < 90 && /تزور|تزيد\s*شوي|كم\s*الساع|كاش\s*ولا/.test(t)); texts = q ? [...texts.filter((t) => t !== q).slice(0, 2), q] : texts.slice(0, 3); }
    // R162: «ما ناسبتني» left unanswered under a sticker gets the reason question (asked once in a chat, R78)
    if (!redo && !ignored && !texts.length && out.action === "none" && ["buyer", "tenant"].includes(String(out.category))) {
      const st = stickerAfterText(history, msg.id);
      if (st && NOT_SUIT_R162.test(st) && !reasonAskedRecently(history)) {
        const noun = r138Noun(prop?.type);
        texts = [`اذا ما عليك امر ممكن تذكر لي الاسباب ليش ما ${noun === "البيت" ? "ناسبك البيت" : `ناسبتك ${noun || "الفيلا"}`} ؟`]; out.guard_r162 = true;
      }
    }
    // R163 (4 Dec 2026, له الحمد +20 1212980755: «متى يناسبك تزور ؟» and «متى يناسبك تزور الفيلا بكره ؟» in one reply): one visit question
    { const vq = texts.filter((t) => t.length < 90 && R156_VISITQ.test(t)); if (vq.length > 1) { const keep = vq[vq.length - 1]; texts = texts.filter((t) => !vq.includes(t) || t === keep); out.guard_r163_one_visit_q = true; } }
    out.reply_messages = texts.slice(0, 3);
    // R146: word-for-word question, and no owner's-number request to a broker offering a property
    if (!redo && !ignored) try {
      r146Guard(out, history.filter((h: any) => h.direction === "inbound").slice(-8).map((h: any) => String(h.transcript || h.body || "")).join(" "),
        history.filter((h: any) => h.direction === "outbound").slice(-12).map((h: any) => String(h.body || "")).join("\n"));
    } catch (_) { /* optional */ }
    // R147: the client named an area and the property picked is in another one: ask Ahmed, never guess. Only his words since
    // the office last wrote by hand (an answer from Ahmed settles it), and only the last 6 (photos and voice notes count).
    // R174: a run on Ahmed's own answer to the alert is that answer: the «which property» question is not asked again.
    if (!redo && !ignored && !alertResume) try {
      let fromIdx = 0; history.forEach((h: any, i: number) => { if (h.direction === "outbound" && h.actor_type === "human") fromIdx = i + 1; });
      r147Guard(out, history.slice(fromIdx).filter((h: any) => h.direction === "inbound").slice(-6).map((h: any) => String(h.transcript || h.body || "")).join("\n"), props, goneRows);
    } catch (_) { /* optional */ }
    // R156: no word-for-word repeat, «which property ?» once, and no blind «when do you visit ?» to «send the location / I am here»
    if (!redo && !ignored) try {
      let fromIdx = 0; history.forEach((h: any, i: number) => { if (h.direction === "outbound" && h.actor_type === "human") fromIdx = i + 1; });
      let lastOut = 0; history.forEach((h: any, i: number) => { if (h.direction === "outbound") lastOut = i + 1; });
      const known = !!(out.property_id && props.some((p: any) => p.id === out.property_id))
        || history.slice(-12).some((h: any) => h.matched_property_id && props.some((p: any) => p.id === h.matched_property_id));
      r156Guard(out, history.slice(Math.max(fromIdx, lastOut)).filter((h: any) => h.direction === "inbound").map((h: any) => String(h.transcript || h.body || "")).join(" "),
        history.filter((h: any) => h.direction === "outbound").slice(-8).map((h: any) => String(h.body || "")), known);
    } catch (_) { /* optional */ }
    // decision 42: the skipped sold notice opens the first reply, once (not over silence, an ignored chat or a line that already says it)
    if (soldLine && out.reply_messages.length && !ignored) {
      if (!out.reply_messages.some((t: string) => /انحجز|انباع|ابتاع/.test(t))) out.reply_messages = [soldLine, ...out.reply_messages];
      // (dry run 18 Nov, 0e02cf11: the notice said «انحجزت» and the model wrote «انباعت»: the notice's own line is used)
      else {
        const i = out.reply_messages.findIndex((t: string) => t.length <= 120 && /انحجز|انباع|ابتاع/.test(t));
        if (i >= 0 && out.reply_messages[i] !== soldLine) out.reply_messages[i] = soldLine;
      }
      out.sold_told = true;
    }
    // a pinned reply only counts when the id is real
    const rule = (rulesR.data || []).find((r: any) => r.id === out.matched_rule_id) || null;
    out.matched_rule_id = rule?.id || null;
    out.variant_label = rule ? pickedVariant[rule.id].label : null;
    // other ways to say it, for the owner to pick from (investors)
    out.alternatives = (out.alternatives || []).map((a: string[]) => (a || []).map((t) => humanize(t)).filter(Boolean).slice(0, 3)).filter((a: string[]) => a.length).slice(0, 2);
    // the location, lockbox photo and owner's number go after the text; the list that is really sent is built further down
    // from the FINAL reply (after the R9 redirect and arabicOnly), so what the draft records is what the customer gets (10 Nov)
    const actionMsgs: any[] = [];

    // R150d (post-publish check, 1 Dec): the model read «المفتاح» as a lockbox and the visit went to Ahmed as «صورة الرمز غير
    // مرفوعة». A key left at the property has no lockbox and no code photo: it is a plain location.
    if (out.action === "send_lockbox" && prop?.visit_method !== "lockbox" && keyLine(prop)) { out.action = "send_location"; out.guard_r150_key_lockbox = true; }
    if (out.action === "send_location" || out.action === "send_lockbox") {
      // (R74 may pick the property by area when the model gave none: then it is out.property_id)
      const mapProp = prop || props.find((p: any) => p.id === out.property_id);
      if (mapProp?.map_url) actionMsgs.push({ type: "text", text: { preview_url: true, body: mapProp.map_url } });
      else { out.action = "handoff"; out.handoff_reason = "العميل يبي يزور واللوكيشن غير مسجل للعقار"; }
    }
    if (out.action === "send_lockbox") {
      const lockLink = prop?.lockbox_image_url ? await lockboxLink(prop.lockbox_image_url) : "";
      if (lockLink) actionMsgs.push({ type: "image", image: { link: lockLink } });
      else { out.action = "handoff"; out.handoff_reason = "معاينة بصندوق مفتاح وصورة الرمز غير مرفوعة"; }
    }
    if (out.action === "send_owner_number") {
      if (prop?.visit_method === "owner_lives" && prop.owner_id) {
        const o = await db.from("owners").select("phone").eq("id", prop.owner_id).maybeSingle();
        // the location goes with the owner's number: the customer arranges the visit with him directly
        if (prop.map_url) actionMsgs.push({ type: "text", text: { preview_url: true, body: prop.map_url } });
        if (o.data?.phone) actionMsgs.push({ type: "text", text: { preview_url: false, body: digits(o.data.phone) } });
        else { out.action = "handoff"; out.handoff_reason = "رقم المالك غير مسجل"; }
      } else { out.action = "handoff"; out.handoff_reason = "طلب معاينة تحتاج تنسيق"; }
    }

    // A pinned reply that says "we have none" was right on the day it was pinned; once a rental is in
    // the CRM it may be wrong, so it waits for the owner instead of going out on its own.
    const saysNone = /ما\s*(معنا|عندنا)|ما\s*(في|متوفر)|مو\s*متوفر|غير\s*متوفر/.test(out.reply_messages.join(" "));
    const staleNone = saysNone && out.category === "tenant" && props.some((p: any) => p.listing_purpose === "rent");
    // approval mode still sends on its own when the owner switched the category on and the reply is a pinned one
    // a pinned reply marked auto_send goes out on its own only when what the customer wrote since our last
    // message really is that situation: "^..." patterns must match every message (a bare greeting, nothing after
    // it), other patterns must appear in one of them (the salary-prompt question)
    let ruleAuto = false;
    if (rule?.auto_send && rule.auto_match_regex && out.action === "none") {
      let lastOut = -1; history.forEach((h: any, i: number) => { if (h.direction === "outbound") lastOut = i; });
      const burst = history.slice(lastOut + 1).filter((h: any) => h.direction === "inbound" && !["edit", "revoke", "reaction", "system", "unsupported"].includes(h.message_type));
      const texts2 = burst.map((h: any) => (h.message_type === "text" ? String(h.body || "") : "\u0000" + h.message_type).trim());
      try {
        const re = new RegExp(rule.auto_match_regex, "i");
        ruleAuto = texts2.length > 0 && (rule.auto_match_regex.startsWith("^") ? texts2.every((t: string) => re.test(t)) : texts2.some((t: string) => re.test(t)));
      } catch (_) { ruleAuto = false; }
      // 14 Nov: a pinned reply never goes out over a reply a code guard just corrected (the pinned text is applied after the guards)
      if (ruleAuto && (out.search_stopped || Object.keys(out).some((k) => k.startsWith("guard_")))) ruleAuto = false;
      // the pinned wording is sent as it is, with no link preview (the send list is rebuilt from it below)
      if (ruleAuto) out.reply_messages = String(pickedVariant[rule.id].reply).split("\n").map((t) => t.trim()).filter(Boolean).slice(0, 3);
    }
    if (out.reply_messages.some((t: string) => PROMISE_RE.test(t))) {
      out.reply_messages = out.reply_messages.filter((t: string) => !PROMISE_RE.test(t));
      if (out.action === "none") { out.action = "handoff"; out.handoff_reason ||= short(out.intent || out.crm_note, 300); }
    }
    // R12: the call promise that was taken out reaches Ahmed as a call request, never as silence
    if (callPromised && out.action === "none" && !out.guard_r151_call_topic) {
      out.action = "handoff";
      out.handoff_reason = /^\s*طلب اتصال/.test(String(out.handoff_reason || "")) ? out.handoff_reason : `طلب اتصال: ${short(out.intent || out.crm_note, 280)}`;
    }
    // R132: the last check before anything goes out (finalSendGuard above)
    const saidRecent = history.filter((h: any) => h.direction === "inbound").slice(-4).map((h: any) => String(h.transcript || h.body || "")).join(" ");
    // R134: a distance, a delivery time or a figure the model was not given never goes out (factGuard above)
    const factsSeen = prop ? propLine(prop) : "";
    try {
      const generalText = generalAnswers.map((a: any) => `${a.question} ${a.answer}`).join("\n");
      factGuard(out, `${factsSeen}\n${generalText}`, `${context}\n${BRAIN}\n${INVESTOR_KNOWLEDGE}\n${projectReel || ""}`, saidRecent);
      if (out.fact_handoff) actionMsgs.length = 0;
    } catch (e) { console.error("[reply-agent] fact guard", String((e as any)?.message || e)); }
    // R136: the serious buyer is invited to meet instead of waiting in silence (seriousInvite above)
    try {
      let lo136 = -1; history.forEach((h: any, i: number) => { if (h.direction === "outbound") lo136 = i; });
      const newestSaid = history.slice(lo136 + 1).filter((h: any) => h.direction === "inbound").map((h: any) => String(h.transcript || h.body || "")).join(" ");
      const lastOurs136 = lo136 >= 0 ? String(history[lo136].body || "") : "";
      const fitAsked = R136_FIT_RE.test(lastOurs136.trim());
      if ((conv as any)._noHotDeal === true) out.no_hot_deal = true; // R175c
      if (!redo && (fitAsked || seriousEligible(out, prop?.price_negotiable === "fixed", newestSaid))) {
        const since7 = new Date(Date.now() - 7 * 86400000).toISOString();
        const ours = await db.from("whatsapp_messages").select("body").eq("conversation_id", conv.id).eq("direction", "outbound").gte("created_at", since7).lte("message_timestamp", msg.message_timestamp).limit(200); // up to the message answered (dry runs replay old messages)
        const oursT = (ours.data || []).map((r: any) => r.body);
        // R175: the office slot (next office day, an hour no pending meeting holds)
        let slot174: any = null;
        try {
          const nd = r175Day(dayM);
          const busy = nd ? await db.from("whatsapp_conversations").select("handoff_reason").eq("human_handoff_required", true).like("handoff_reason", `اجتماع:%${nd.date}%`).limit(50) : { data: [] };
          slot174 = r175Slot(dayM, (busy.data || []).map((r: any) => String(r.handoff_reason || "")));
        } catch (_) { slot174 = r175Slot(dayM, []); }
        if (fitAsked) fitAnswerInvite(out, lastOurs136, oursT, newestSaid, slot174);
        if (!out.serious_invite) seriousInvite(out, oursT, prop?.price_negotiable === "fixed", newestSaid, prop?.type || null, saidRecent, slot174);
      }
      if (out.serious_invite) actionMsgs.length = 0;
    } catch (e) { console.error("[reply-agent] serious invite", String((e as any)?.message || e)); }
    // R178e: his messages after our last one (the question that is still open)
    const loFG = history.map((h: any) => h.direction).lastIndexOf("outbound");
    // R178d: his last 12 messages, newest budget wins (a message on two lines stays one)
    const budgetFG = history.filter((h: any) => h.direction === "inbound").slice(-12).map((h: any) => String(h.transcript || h.body || ""));
    const newestInFG = history.slice(loFG + 1).filter((h: any) => h.direction === "inbound").map((h: any) => String(h.transcript || h.body || "")).join("\n");
    try {
      const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
      const ro = await db.from("whatsapp_messages").select("direction,body,message_timestamp,created_at").eq("conversation_id", conv.id).eq("direction", "outbound").gte("created_at", since).limit(20);
      finalSendGuard(out, ro.data || [], Date.now(), saidRecent, newestInFG, budgetFG);
      // R154: no handoff when something already went out after his newest message (a parallel run answered), or the chat is
      //    already waiting on a handoff (its reason stays as it is)
      if ((out.final_guard || []).includes("empty_after_repeat")) {
        const lastIn = Math.max(0, ...history.filter((h: any) => h.direction === "inbound").map((h: any) => new Date(h.message_timestamp || h.created_at || 0).getTime()));
        const answered = (ro.data || []).some((h: any) => new Date(h.message_timestamp || h.created_at || 0).getTime() > lastIn);
        if (answered || conv.human_handoff_required) { out.action = "none"; out.handoff_reason = null; out.final_guard = out.final_guard.filter((x: string) => x !== "empty_after_repeat").concat(answered ? ["repeat_already_answered"] : ["repeat_handoff_open"]); }
      }
    } catch (_) { finalSendGuard(out, history, Date.now(), saidRecent, newestInFG, budgetFG); }
    // R141: the «20 ألف» video of another broker gets one line and then silence; R15b: a man's typed name gets the masculine
    if (!redo) try { video20kGuard(out, history); if (out.video20k && !(out.reply_messages || []).length) actionMsgs.length = 0; } catch (e) { console.error("[reply-agent] video20k", String((e as any)?.message || e)); }
    // R15b: only a name he typed (stated now, or saved earlier and different from the WhatsApp name)
    try { mascGuard(out, out.client_name_stated || (String(client.name || "").trim() !== String(conv.customer_name || "").trim() ? client.name : "")); } catch (_) { /* optional */ }
    // R153: «شفتنا وين» once, at a pause; his answer is kept on the client
    if (!redo) try { sourceAskGuard(out, history, String(client.notes || "")); } catch (e) { console.error("[reply-agent] r153", String((e as any)?.message || e)); }
    // R138/R179: an owner question keeps the chat with the agent (known answers only, no «سألنا صاحب») and is queued for Ahmed, then the owner
    if (!redo && out.action === "handoff" && UNKNOWN_Q.test(String(out.handoff_reason || ""))) {
      try {
        const since48 = new Date(Date.now() - 48 * 3600000).toISOString();
        const o48 = await db.from("whatsapp_messages").select("body").eq("conversation_id", conv.id).eq("direction", "outbound").gte("created_at", since48).limit(200);
        // R143 (30 Nov, حمد الفارسي «خارطة البناء موجوده؟»): the model left property_id empty on a follow-up question, so the
        // owner was never asked and the chat went quiet. The property of this chat's last sent reply (48 h) is used instead.
        // Only within 12 h, and only when this burst names no other property (no link, reel or price), so the wrong owner is never asked.
        let qProp = prop;
        let bs143 = 0; history.forEach((h: any, i: number) => { if (h.direction === "outbound") bs143 = i + 1; });
        const burst143 = history.slice(bs143).filter((h: any) => h.direction === "inbound").map((h: any) => String(h.transcript || h.body || "")).join(" ");
        if (!qProp && !R143_OTHER_PROP.test(burst143)) {
          const since12 = new Date(Date.now() - 12 * 3600000).toISOString();
          const ld = await db.from("whatsapp_reply_drafts").select("analysis").eq("conversation_id", conv.id).in("status", ["sent", "approved", "edited"]).gte("created_at", since12).order("created_at", { ascending: false }).limit(10);
          qProp = recentPropOf((ld.data || []).map((r: any) => r.analysis), props);
          if (qProp) { out.property_id = qProp.id; out.guard_prop_from_history = true; }
        }
        ownerQuestionReply(out, qProp, (o48.data || []).map((r: any) => r.body), saidRecent);
        if (out.guard_owner_question) actionMsgs.length = 0;
      } catch (e) { out.reply_messages = []; console.error("[reply-agent] owner question", String((e as any)?.message || e)); }
    }
    // R150: rent answers (AC cost, contract length only when asked) and the key left at the property
    if (!redo) try {
      let bs150 = 0; history.forEach((h: any, i: number) => { if (h.direction === "outbound") bs150 = i + 1; });
      rentGuard(out, prop, history.slice(bs150).filter((h: any) => h.direction === "inbound").map((h: any) => String(h.transcript || h.body || "")).join(" "),
        history.filter((h: any) => h.direction === "outbound").slice(-20).map((h: any) => String(h.body || "")));
    } catch (e) { console.error("[reply-agent] rent guard", String((e as any)?.message || e)); }
    // R169: the trial pre-send check on risky replies (precheckReply above)
    if (!redo && precheckWanted(out, out.reply_messages || [])) {
      const chat = history.slice(-14).map((h: any) => `${h.direction === "inbound" ? "العميل" : "المكتب"}: ${short(h.transcript || h.body || `[${h.message_type}]`, 300)}`).join("\n");
      // the checker sees what the agent saw: every listing's full line (ad text included) and, for project talk, the investor knowledge
      const listing = props.map((p: any) => short(propLine(p), 1800)).join("\n").slice(0, 40000);
      const projTalk = /هيثم|صبور|مشروع|تاور|المطور|استثمار|فندقي/.test(out.reply_messages.join("\n")) || out.category === "investor";
      const pc = await precheckReply({ facts: `${factsSeen || "لا يوجد عقار محدد"}\n\nكل العقارات المتاحة الحين:\n${listing || "لا يوجد"}${projTalk && INVESTOR_KNOWLEDGE ? `\n\nمعلومات المشاريع (مدينة السلطان هيثم وغيرها):\n${short(INVESTOR_KNOWLEDGE, 12000)}` : ""}`, answers: generalAnswers.map((a: any) => `س: ${a.question} ج: ${a.answer}`).join("\n").slice(0, 3000),
        ownerSaid: alertResume ? `${alertResume.said.join(" / ").slice(0, 1500)}${/رد مقترح/.test(alertResume.alertText) ? `\nالرد المقترح في التنبيه: ${short(alertResume.alertText.split("💡 رد مقترح:")[1]?.split("\n")[0] || "", 600)}` : ""}` : undefined,
        chat: `${otherRoute ? otherRoute + "\n\n" : ""}${chat}`, reply: out.reply_messages });
      out.precheck = pc ? { ok: pc.ok, problems: pc.problems, removed: pc.remove, repeat: pc.repeat, reply: out.reply_messages } : { error: true };
      if (pc) {
        const v = precheckVerdict(out.reply_messages, pc);
        // R174: on Ahmed's alert answer a cut reply is worse than none (a dry run left only «أفهمك اخوي يوسف»): nothing is sent,
        // the chat keeps its hold, and the SQL221 report shows him the reply and the doubt so he can say it again plainly.
        if (alertResume && (v.stop || v.kept.length < out.reply_messages.length)) {
          out.alert_precheck_stop = pc.problems.slice(0, 2).join(" / ").slice(0, 400); out.alert_held_reply = out.reply_messages.slice(0, 6);
          out.reply_messages = []; out.action = "none"; actionMsgs.length = 0;
        } else if (v.stop) {
          out.reply_messages = []; out.action = "handoff"; out.fact_handoff = true; actionMsgs.length = 0;
          out.handoff_reason = `فحص المعلومات: (الفاحص قبل الإرسال وقّف الرد) ${pc.problems.slice(0, 2).join(" / ")}`.slice(0, 480);
        } else if (v.kept.length < out.reply_messages.length) { out.reply_messages = v.kept; out.guard_precheck_trimmed = true; }
      }
    }
    const autoSend = !review && rt.reply_agent_mode === "approval" && !!rule && out.reply_messages.length > 0 && !staleNone
      && ["none", "handoff"].includes(out.action) && (ruleAuto || (rt.auto_send_categories || []).includes(out.category));
    // R134: what the agent was shown about the property it answered on (saved answers and distances included), so the reply
    // audit judges the reply against that and not against today's data (a saved answer may be corrected after the reply)
    const analysis: any = { ...out, property_id: prop?.id || null, facts_seen: factsSeen ? short(factsSeen, 3500) : null, model: OPENAI_MODEL, dry_run: dry, images_seen: seenImages.length, covers_seen: coversSeen, docs_seen: docsSeen, auto_sent: autoSend, transcribed: pendingAudio.filter((a: any) => a.transcript).length,
      ...(redo ? { owner_instruction: redo.instruction, rewritten_at: new Date().toISOString() } : {}),
      ...(alertResume ? { alert_reply_id: alertResume.id, alert_event_id: alertResume.eventId, rule_r174: true } : {}) };
    // the customer carries on with the other branch number about the same thing: close what waits there
    if (!review && out.close_other_branch && otherConvId) {
      try {
        await db.from("whatsapp_reply_drafts").update({ status: "superseded", superseded_at: new Date().toISOString(), approver_note: "العميل يكمل نفس الموضوع على الرقم الثاني" }).eq("conversation_id", otherConvId).eq("status", "pending");
        await db.from("whatsapp_outreach_queue").update({ status: "skipped", reason: "other_branch" }).eq("conversation_id", otherConvId).eq("status", "pending");
      } catch (_) { /* optional */ }
    }
    // R153: where he saw us, said in answer to our question, stays in the client's notes («شافنا في: …»), for the sources count
    if (!review && out.seen_on && !/شافنا في:/.test(String(client.notes || ""))) {
      try {
        const line = `شافنا في: ${String(out.seen_on).slice(0, 40)}`;
        const notes2 = client.notes ? `${client.notes}\n${line}` : line;
        await db.from("clients").update({ notes: notes2 }).eq("id", client.id);
        client.notes = notes2;
      } catch (e) { console.error("[reply-agent] seen on", String((e as any)?.message || e)); }
    }
    // the client said their name, or was asked once and did not: the note says the saved name is not their real one
    if (!review && (out.client_name_stated || out.name_declined)) {
      try {
        const stated = String(out.client_name_stated || "").trim().slice(0, 60);
        const notes = String(client.notes || "");
        if (stated) await db.from("clients").update({ name: stated, notes: notes.replace(NAME_NOT_GIVEN, "").trim() || null }).eq("id", client.id);
        else if (!notes.includes(NAME_NOT_GIVEN)) await db.from("clients").update({ notes: notes ? `${notes}\n${NAME_NOT_GIVEN}` : NAME_NOT_GIVEN }).eq("id", client.id);
      } catch (e) { console.error("[reply-agent] client name", String((e as any)?.message || e)); }
    }
    // an owner who wants to sell is kept as an unlisted offer, so buyers looking for the same thing are found
    if (!review && out.category === "seller" && out.owner_offer && (out.owner_offer.area || out.owner_offer.wilayat)) {
      try {
        const ex = await db.from("owner_leads").select("id").eq("conversation_id", conv.id).limit(1);
        const o = out.owner_offer;
        const row: any = { kind: o.kind, area: o.area, wilayat: o.wilayat, price: o.price, land_size: o.land_size, built_size: o.built_size, notes: short(out.crm_note, 1000), updated_at: new Date().toISOString() };
        // R46: the owner's answer to «المفتاح وين يكون ؟» is kept on the offer (SQL100 columns) and never wiped by a later empty answer
        if (o.visit_method && ["open", "lockbox", "office"].includes(o.visit_method)) row.visit_method = o.visit_method;
        if (String(o.visit_instructions || "").trim()) row.visit_instructions = short(o.visit_instructions, 300);
        // R91 (Ahmed 16 Nov 2026): a rented property is taken; the inspection is arranged with the tenant through the owner
        const ownerLines = history.filter((h: any) => h.direction === "inbound").slice(-8).map((h: any) => String(h.transcript || h.body || "")).join("\n");
        if (!row.visit_method && /مستأجر|مستاجر|مؤجر|موجر|مأجر|ماجر/.test(ownerLines) && !/(ما|مو|مب|مش|غير)\s*(مؤجر|موجر|مأجر|ماجر)/.test(ownerLines)) {
          row.visit_method = "office";
          if (!row.visit_instructions) row.visit_instructions = "مؤجر: المعاينة تنسيق مع المستأجر عن طريق المالك";
        }
        // SQL101: electricity and water as the owner said them; an empty answer never wipes a saved one
        if (["yes", "no"].includes(o.electricity)) row.electricity_connected = o.electricity;
        if (["yes", "no"].includes(o.water)) row.water_connected = o.water;
        // R146: «من هو» from the owner's own answer. A broker is never turned back into an owner by the agent, and an owner / relative
        // answer only fills an empty («unknown») offer, so what Ahmed set on the owners screen stays (SQL185 columns)
        const party = o.party === "broker" ? "broker" : (o.party === "owner" || o.party === "relative") ? "owner" : null;
        const exId = (ex.data || []).length ? ex.data![0].id : null;
        if (exId) await db.from("owner_leads").update(row).eq("id", exId);
        else await db.from("owner_leads").insert({ ...row, company_id: msg.company_id, client_id: client.id, conversation_id: conv.id });
        // (review 30 Nov) the broker mark is written once: a later turn never overwrites what Ahmed wrote in party_note
        if (party === "broker") await db.from("owner_leads").update({ party_kind: "broker", party_note: "العقل: قال إنه يعرضه عن صاحبه (وسيط/مكتب)" }).eq("conversation_id", conv.id).neq("party_kind", "broker");
        if (party === "owner") await db.from("owner_leads").update({ party_kind: "owner", party_note: o.party === "relative" ? "العقل: قريب صاحب العقار أو موكل" : "العقل: قال العقار باسمه" }).eq("conversation_id", conv.id).eq("party_kind", "unknown");
        await db.rpc("crm_match_owner_leads");
        // SQL101: a property of this owner already in the CRM takes the electricity / water answer where the office left it empty
        if (row.electricity_connected || row.water_connected) {
          const ow2 = await db.from("owners").select("id,phone").eq("company_id", msg.company_id).limit(2000);
          const ids2 = (ow2.data || []).filter((x: any) => digits(x.phone).slice(-8) && digits(x.phone).slice(-8) === to.slice(-8)).map((x: any) => x.id);
          if (ids2.length) {
            if (row.electricity_connected) await db.from("properties").update({ electricity_connected: row.electricity_connected }).in("owner_id", ids2).eq("archived", false).is("electricity_connected", null);
            if (row.water_connected) await db.from("properties").update({ water_connected: row.water_connected }).in("owner_id", ids2).eq("archived", false).is("water_connected", null);
          }
        }
        // R46: a property of this owner already in the CRM without a way in gets the same answer (never over what the office wrote)
        if (row.visit_method || row.visit_instructions) {
          const ow = await db.from("owners").select("id,phone").eq("company_id", msg.company_id).limit(2000);
          const ids = (ow.data || []).filter((x: any) => digits(x.phone).slice(-8) && digits(x.phone).slice(-8) === to.slice(-8)).map((x: any) => x.id);
          if (ids.length) {
            const pr = await db.from("properties").select("id,visit_method,visit_instructions").in("owner_id", ids).eq("archived", false).is("visit_method", null).limit(5);
            for (const p of pr.data || []) await db.from("properties").update({ visit_method: row.visit_method || null, visit_instructions: p.visit_instructions || row.visit_instructions || null }).eq("id", p.id).is("visit_method", null);
          }
        }
      } catch (e) { console.error("[reply-agent] owner lead", String((e as any)?.message || e)); }
    }
    // an owner sent everything (kroki or house details, and the price): a price study goes on Ahmed's task list
    if (!review && out.action === "handoff" && /^دراسة سعر/.test(String(out.handoff_reason || "")) && !out.reply_messages.some((t: string) => DECLINE_RE.test(t))) {
      try {
        const o = await db.from("profiles").select("id").eq("company_id", msg.company_id).eq("role", "owner").eq("is_active", true).limit(1).maybeSingle();
        const open = await db.from("tasks").select("id").eq("client_id", client.id).ilike("title", "دراسة سعر%").eq("done", false).limit(1);
        if (!(open.data || []).length) await db.from("tasks").insert({ company_id: msg.company_id, user_id: o.data?.id || null, client_id: client.id, title: short(out.handoff_reason, 200), notes: short(out.crm_note, 1000), due_date: new Date(Date.now() + 86400000).toISOString().slice(0, 10), done: false });
      } catch (e) { console.error("[reply-agent] task", String((e as any)?.message || e)); }
    }
    if (redo) {
      // a rewrite that leaves nothing to send is closed too (Ahmed 14 Nov): an empty reply never waits for approval
      if (!out.reply_messages.length) return json(await closeDraft(draftId, analysis, redo.instruction, redo.by));
      // only while it still waits: if it was sent or rejected meanwhile, nothing changes
      const u = await db.from("whatsapp_reply_drafts").update({ analysis, reply_messages: out.reply_messages }).eq("id", draftId).eq("status", "pending").select("id");
      if (!(u.data || []).length) return json({ ok: false, error: "draft_not_pending" }, 409);
      return json({ ok: true, status: "rewritten", reply_messages: out.reply_messages, action: out.action, analysis });
    }
    // the agent's own memory (contract C, 10 Nov): its running note and its read of the client's seriousness, kept apart from ai_summary
    // (the webhook overwrites that with a one-message summary). Live runs only, and only the columns that exist (agent-sql adds them).
    if (!review) {
      try {
        const mem: any = {};
        // an empty note never wipes what the agent already knows about the client
        if ("agent_note" in conv && String(out.crm_note || "").trim()) mem.agent_note = short(out.crm_note, 1500);
        if ("agent_seriousness" in conv) mem.agent_seriousness = ["strong", "possible", "weak", "unknown"].includes(out.seriousness) ? out.seriousness : "unknown";
        if ("agent_seriousness_reason" in conv) mem.agent_seriousness_reason = short(out.seriousness_reason, 300) || null;
        if ("agent_profile_at" in conv) mem.agent_profile_at = new Date().toISOString();
        if (Object.keys(mem).length) {
          const mw = await db.from("whatsapp_conversations").update(mem).eq("id", conv.id);
          if (mw.error) console.error("[reply-agent] memory", mw.error.message);
        }
      } catch (e) { console.error("[reply-agent] memory", String((e as any)?.message || e)); }
    }
    // an owner Ahmed is handling himself: he typed in this chat after it was last handed back to the agent, or a price study for
    // him is open. Decision 67 (Ahmed 18 Nov 2026: «يسكت لين أرجعها»): R1 wins, so the old 72-hour limit (note f229cffe, 10 Nov)
    // is gone; any typed office message since the hand-back counts. The polite declines (heirs, occupied, mortgaged: R10 / R20) always go out.
    const backAt = conv.agent_returned_at ? new Date(conv.agent_returned_at).getTime() : 0;
    const ahmedTyped = history.some((h: any) => h.direction === "outbound" && h.actor_type === "human" && new Date(h.message_timestamp).getTime() > backAt);
    const priceStudyOpen = !!conv.human_handoff_required && /^\s*دراسة سعر\s*:/.test(String(conv.handoff_reason || ""));
    const declining = out.reply_messages.some((t: string) => DECLINE_RE.test(t));
    const ownerWithAhmed = out.category === "seller" && !declining && (ahmedTyped || priceStudyOpen);
    analysis.owner_with_ahmed = ownerWithAhmed;
    // R37 (Ahmed 11 Nov 2026, SQL94): a property we do not take (heirs, mortgaged, occupied: the polite decline of R10 / R20)
    // closes its owner offer with the reason, so it leaves the open offers; no price study task is opened for it (above).
    // A property Ahmed brought himself is never declined by the brain, so it never comes here. The reply is not changed.
    if (!review && out.category === "seller" && declining) {
      try {
        const reply = out.reply_messages.join(" ");
        const ownerSaid = `${history.filter((h: any) => h.direction === "inbound").slice(-8).map((h: any) => String(h.transcript || h.body || "")).join(" ")} ${out.crm_note || ""}`;
        // R91: a tenant is not «مسكون» (a rented property is taken), so only the owner's living there counts
        const mortgaged = /مرهون|رهن/.test(ownerSaid), occupied = /مسكون|ساكن/.test(ownerSaid);
        const why = OUT_OF_AREA_SAID.test(reply) ? "خارج مسقط وبركاء" : /ورث|ترك[ةه]/.test(reply) ? "ورثة" : mortgaged && occupied ? "مرهون ومسكون" : mortgaged ? "مرهون" : occupied ? "مسكون" : "مرهون أو مسكون";
        analysis.owner_offer_closed = why;
        const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Muscat" }).format(new Date());
        const openLeads = await db.from("owner_leads").select("id,notes").eq("conversation_id", conv.id).eq("status", "open");
        for (const l of openLeads.data || []) {
          await db.from("owner_leads").update({ status: "closed", notes: [l.notes, `ما نستلم: ${why} (${day})`].filter(Boolean).join("\n").slice(0, 2000), updated_at: new Date().toISOString() }).eq("id", l.id);
        }
      } catch (e) { console.error("[reply-agent] decline closes the offer", String((e as any)?.message || e)); }
    }
    // R160 (4 Dec 2026, Kareem 91963262: «لا خلاص حضرتك» «الارض تم بيعها», and his offer stayed open while the documents reminder
    // kept going): an owner who says his property is sold or no longer for sale closes his open offers («ما نستلم: انباع عند المالك»).
    // Ahmed 4 Dec: closing needs no list from him any more. The reply is not changed.
    if (!review && client?.id) {
      try {
        let lo160 = -1; history.forEach((h: any, i: number) => { if (h.direction === "outbound") lo160 = i; });
        const said160 = history.slice(lo160 + 1).filter((h: any) => h.direction === "inbound").map((h: any) => String(h.transcript || h.body || "")).join(" ");
        if (OWNER_SOLD_R160.test(said160) && !/[؟?]/.test(said160)) {
          const open160 = await db.from("owner_leads").select("id,notes").eq("client_id", client.id).eq("status", "open");
          const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Muscat" }).format(new Date());
          for (const l of open160.data || []) {
            await db.from("owner_leads").update({ status: "closed", notes: [l.notes, `ما نستلم: انباع عند المالك، قال «${short(said160, 80)}» (${day})`].filter(Boolean).join("\n").slice(0, 2000), updated_at: new Date().toISOString() }).eq("id", l.id);
          }
          if ((open160.data || []).length) analysis.owner_offer_closed = "انباع عند المالك";
        }
      } catch (e) { console.error("[reply-agent] owner sold closes the offer", String((e as any)?.message || e)); }
    }
    if (!review && ownerWithAhmed) {
      await db.from("whatsapp_reply_drafts").update({ analysis, reply_messages: out.reply_messages, status: "skipped", error: "owner_with_ahmed" }).eq("id", draftId);
      return json({ ok: true, ignored: "owner_with_ahmed" });
    }
    // a client who just came from a project video (a project reel among the messages being answered) is an investor (R9).
    // 10 Nov: an old project reel further up no longer turns a later Barka listing question into the redirect, now that the
    // redirect is really sent (once per chat)
    let burstFrom = 0;
    history.forEach((h: any, i: number) => { if (h.direction === "outbound") burstFrom = i + 1; });
    const reelKeyOf = (h: any) => fbOf[h.id]?.key || String(h.property_link_key || "") || ((String(h.body || "").match(IG_RE) || [])[1] ? `instagram:${String(h.body).match(IG_RE)![1]}` : "") || referralKeyOf(h);
    if (history.slice(burstFrom).some((h: any) => h.direction === "inbound" && reels[reelKeyOf(h)]?.project)) { out.category = "investor"; analysis.project_reel_investor = true; }
    // 8 Nov (Ahmed): investors and owners of Muscat-area properties who write to the Barka number are sent to the Muscat number (R9), nothing is held
    const MUSCAT_AREAS = /(الحيل|الخوض|السيب|بوشر|العامرات|مطرح|قريات|المعبيلة|الموالح|مسقط|الأنصب|الانصب|مدينة السلطان)/;
    const muscatOwner = out.category === "seller" && MUSCAT_AREAS.test(`${(out as any).owner_offer?.area || ""} ${(out as any).owner_offer?.wilayat || ""}`);
    const redirectToMuscat = !UNIFIED_ON && conv.route_key === "barka" && !out.video20k && (out.category === "investor" || muscatOwner);
    if (redirectToMuscat) {
      const salam = (out.reply_messages || []).find((r: string) => /^وعليكم السلام/.test(String(r).trim()));
      const line = out.category === "investor" ? "الاستثمار والمشاريع تتابعها معنا على رقم مسقط 71770030 واتساب" : "عقارك تتابعه معنا على رقم مسقط 71770030 واتساب";
      // once per chat (10 Nov), counted from this line only: the brain's «طلبك / هذا العقار تتابعه معنا على رقم مسقط» lines are about a request
      // or a listing (most Barka chats that already have the Muscat number got one of those), so they never stand in for this line
      const lineRe = out.category === "investor" ? /الاستثمار والمشاريع\s*تتابعها\s*معنا\s*على\s*رقم\s*مسقط/ : /عقارك\s*تتابعه\s*معنا\s*على\s*رقم\s*مسقط|عقارك\s.*يتابعه\s*رقم\s*فرع\s*مسقط/;
      const lineOut = history.filter((h: any) => h.direction === "outbound" && lineRe.test(String(h.body || "")));
      const redirectSent = lineOut.length > 0;
      const lineRecent = lineOut.some((h: any) => Date.now() - new Date(h.message_timestamp).getTime() < 15 * 60 * 1000);
      const redirectLines = [...(salam ? [salam] : []), line, "هذا الرقم خاص لعقارات بركاء"];
      // R23: a handoff the model chose for negotiation, a serious buyer, a price study or a call request stays as it is, its silence too
      const why = String(out.handoff_reason || "");
      // (R93: «ما يردون» stays with Ahmed too: the same number is not sent again to a client who says it does not answer)
      const keepHandoff = out.action === "handoff" && (HARD_HANDOFF.test(why) || /^\s*(طلب اتصال|ما يردون)/.test(why));
      if (!keepHandoff && !redirectSent) out.reply_messages = redirectLines;
      // otherwise the model's own reply goes (after the line the brain answers and reminds once, and «تمام» gets nothing), but never a
      // project or a figure on the Barka number (R9): such a reply becomes the line again, unless it went out in the last 15 minutes (R14)
      else if (out.reply_messages.length && (out.reply_messages.some((t: string) => /[0-9٠-٩]/.test(t.replace(/71770030|92344273/g, "")))
        || await mentionsProject(msg.company_id, out.reply_messages))) out.reply_messages = !redirectSent ? redirectLines : lineRecent ? [] : [line];
      // a question after the line that the model left unanswered gets the line again as the reminder, at most once in 15 minutes
      else if (!out.reply_messages.length && !keepHandoff && !lineRecent
        && history.slice(burstFrom).some((h: any) => h.direction === "inbound" && /[؟?]/.test(String(h.transcript || h.body || "")))) out.reply_messages = [line];
      // the first redirect closes the topic here (action none); after it, a handoff the model chose stays so Ahmed is told: no silent dead end
      if (!keepHandoff && (!redirectSent || out.action !== "handoff")) out.action = "none";
      analysis.redirected_to_muscat = true;
      if (redirectSent) analysis.redirect_already_sent = true;
      if (keepHandoff) analysis.redirect_kept_handoff = true;
    }
    // R48 (Ahmed 14 Nov 2026): a listed property is followed on its own branch number. The brain says so («العميل اللي كلم الرقم
    // الثاني»), but on 12-14 Nov the model served four chats about Barka properties on the Muscat number (the ad, the video, a pinned
    // «برسلك الموقع», the location and a visit). The code holds it now: no ad, link, location or visit question for a property of the
    // other branch; the customer gets the branch line, once per chat. A short answer keeps going with the line after it, the
    // «اذا تقبل» offer of R22 and a strong handoff (R23) stay as they are.
    const branchOf = (k: any) => k === "barka" ? { name: "بركاء", number: "92344273" } : k === "muscat" ? { name: "مسقط", number: "71770030" } : null;
    const propBranch = branchOf(prop?.branch_key);
    if (!redirectToMuscat && propBranch && branchOf(conv.route_key) && !servesBranch(conv.route_key, prop.branch_key) && !out.guard_barka_offer) {
      const bLine = `هذا العقار تتابعه معنا على رقم ${propBranch.name} ${propBranch.number} واتساب`;
      const bOut = history.filter((h: any) => h.direction === "outbound" && String(h.body || "").includes(propBranch.number));
      const bSent = bOut.length > 0;
      const bRecent = bOut.some((h: any) => Date.now() - new Date(h.message_timestamp).getTime() < 15 * 60 * 1000);
      const said = (out.reply_messages || []).map((t: any) => String(t));
      const bWhy = String(out.handoff_reason || "");
      const bKeep = out.action === "handoff" && (HARD_HANDOFF.test(bWhy) || /^\s*طلب اتصال/.test(bWhy));
      const serving = ["send_location", "send_lockbox", "send_owner_number", "book_viewing"].includes(out.action)
        || said.some((t: string) => /https?:\/\//.test(t) || t.length > 220 || /(تزور|تزورون|تزورين|اللوكيشن|الموقع)/.test(t));
      const offer = said.some((t: string) => /[اإ]ذا\s*(تقبل|يناسبك)|تحب\s*[اأ]رسل/.test(t));
      const hasLine = said.some((t: string) => t.includes(propBranch.number));
      if (!bKeep && serving) {
        const salam = said.map((t: string) => t.trim().split("\n")[0]).find((t: string) => /^وعليكم السلام/.test(t));
        out.reply_messages = !bSent ? [...(salam ? [salam] : []), bLine] : bRecent ? [] : [bLine];
        out.action = "none"; out.viewing_date = null; out.viewing_time = null;
        actionMsgs.length = 0;
        analysis.branch_redirect = prop.branch_key; analysis.viewing_date = null; analysis.viewing_time = null;
        if (bSent) analysis.branch_line_already_sent = true;
      } else if (!bKeep && said.length && !hasLine && !bSent && !offer && !(said.length === 1 && /^(العفو|You're welcome)\s*$/.test(said[0]))) {
        out.reply_messages = [...said.slice(0, 2), bLine];
        analysis.branch_redirect = prop.branch_key;
      }
    }
    // no English type codes reach the customer (links are left as they are)
    out.reply_messages = (out.reply_messages || []).map((r: string) => arabicOnly(r));
    // Step F (decision 77, Ahmed 18 Nov 2026): a client (buyer or owner) who wrote to the wrong branch number about the other
    // branch's area is moved there by us: the line «… تتابعه معنا على رقم X واتساب» (brain, R9 for owners, R48) becomes «عقارات
    // {area} يتابعها رقم فرع X {number} وبنرسلك منه» (never «بيتواصل معك»), and the transfer is queued: the right number sends
    // branch_transfer_ar_v1 (APPROVED + UTILITY only) or the same text inside its 24 hours, once its line here went out, and then
    // closes what waited here for that topic (whatsapp-outreach, SQL140). The investor line (R9) stays as it is.
    const stepF = branchTransferLines(out, conv.route_key, prop, branchOf);
    if (stepF) {
      out.reply_messages = stepF.lines;
      // R14 again on the rewritten lines (reply audit 22 Nov, محمد الزدجالي 35b4ef9e: «عقارك في المعبيلة السادسة يتابعه رقم فرع مسقط …»
      // went out twice in two minutes, the model's old wording passed R14 and only became the same line here)
      if (!review) {
        const rec = await db.from("whatsapp_messages").select("body").eq("conversation_id", conv.id).eq("direction", "outbound").neq("delivery_status", "failed")
          .gt("message_timestamp", new Date(Date.now() - 15 * 60 * 1000).toISOString()).limit(40);
        const nrm = (t: unknown) => String(t || "").replace(/[\s؟?.!،,]+/g, " ").trim();
        const sent = new Set((rec.data || []).flatMap((r: any) => [r.body, ...String(r.body || "").split(/\n\s*\n/)]).map((b: any) => nrm(b)).filter(Boolean));
        const kept = out.reply_messages.filter((t: string) => !(BRANCH_NEW_RE.test(String(t).trim()) && sent.has(nrm(t))));
        if (kept.length !== out.reply_messages.length) { out.reply_messages = kept; analysis.r14_branch_line = true; }
      }
      analysis.branch_transfer = { to: stepF.to, area: stepF.area };
      // nothing of the other branch is served here (no location, lockbox, owner number or visit); a handoff stays
      if (["send_location", "send_lockbox", "send_owner_number", "book_viewing"].includes(out.action)) { out.action = "none"; out.viewing_date = null; out.viewing_time = null; actionMsgs.length = 0; analysis.viewing_date = null; analysis.viewing_time = null; }
      if (!review) {
        const bt = await db.rpc("crm_branch_transfer_queue", { p_conversation: conv.id, p_to_route: stepF.to, p_area: stepF.area });
        analysis.branch_transfer_queue = bt.error ? short(bt.error.message, 200) : bt.data;
      }
    }
    // R158 (Ahmed 3 Dec 2026): the unified number never sends the client to the Muscat number. A line naming it (the old R9 / R48 /
    // step F wording the model may still write) is taken out; a reply left empty goes to Ahmed instead of silence.
    if (UNIFIED_ON && conv.route_key === UNIFIED_ROUTE && (out.reply_messages || []).some((t: string) => muscatLine(String(t)))) {
      out.reply_messages = out.reply_messages.map((t: string) => String(t).split("\n").filter((l) => !muscatLine(l)).join("\n").trim()).filter(Boolean);
      analysis.guard_r158_muscat_line = true;
      if (!out.reply_messages.filter((t: string) => !/^\s*وعليكم\s*السلام/.test(t)).length && out.action === "none") {
        out.reply_messages = []; out.action = "handoff"; out.handoff_reason = "العقل كان بيحوّل العميل لرقم مسقط، والرقم الموحد بركاء (R158): راجع المحادثة";
      }
    }
    // decision 30 (Ahmed 18 Nov 2026): humanize() strips commas from the model's lines, but lines the code adds after it (fixed
    // lines, pinned replies, the ad text) kept theirs; and «حياك» is banned always. Links and figures («59,000») are left alone.
    out.reply_messages = out.reply_messages.map((r: string) => {
      const urls: string[] = [];
      const s = String(r || "").replace(/https?:\/\/[^\s]+/gi, (u) => { urls.push(u); return `\u0001${urls.length - 1}\u0001`; })
        .replace(/^\s*حياك(\s*الله)?(\s+|$)/, "").replace(/[ \t]*[،,][ \t]*(?!\d)/g, " ").replace(/[ \t]+/g, " ");
      return s.replace(/\u0001(\d+)\u0001/g, (_, i) => urls[Number(i)] || "").trim();
    }).filter((r: string) => r.replace(/[^ء-يA-Za-z0-9]/g, "").length > 0);
    // the draft records the final reply, action and category: whatsapp-reply-send adds the location / owner number from
    // analysis.action when a held draft is approved, so a redirected customer must not get the property location after it
    Object.assign(analysis, { reply_messages: out.reply_messages, action: out.action, category: out.category });
    // 1 (10 Nov): the send list is rebuilt from the FINAL reply, so the R9 redirect and the arabicOnly text are what really goes out
    // (9 Nov: the redirect was recorded in the draft but never sent). The location / lockbox / owner's number follow the text,
    // except after a redirect (that customer is not booked here).
    const outgoingParts: any[] = [...out.reply_messages.map((t: string) => ({ type: "text", text: { preview_url: !ruleAuto && /https?:\/\//.test(t), body: t } })), ...(redirectToMuscat ? [] : actionMsgs)];
    // R54 (Ahmed 14 Nov 2026: «ادمج الفقاعات في رسالة وحدة»): Meta counts every bubble as one service message against the 1,000 free a
    // month per number, so the whole reply goes as ONE text message: the reply lines, then the location link or the owner's number,
    // each part on its own paragraph. Only an image (the lockbox photo) stays a message of its own.
    // decision 17: «كم الساعة تقريباً ؟» goes after the location link, not before it
    if (out.guard_period_hour && !redirectToMuscat) {
      const qi = outgoingParts.findIndex((m: any) => m.type === "text" && /كم\s*الساع[ةه]\s*تقريب/.test(String(m.text.body || "")));
      if (qi >= 0) outgoingParts.push(...outgoingParts.splice(qi, 1));
    }
    const textParts = outgoingParts.filter((m: any) => m.type === "text");
    const outgoing: any[] = [
      ...(textParts.length ? [{ type: "text", text: { preview_url: textParts.some((m: any) => m.text.preview_url), body: textParts.map((m: any) => String(m.text.body)).join("\n\n") } }] : []),
      ...outgoingParts.filter((m: any) => m.type !== "text")];
    const projectNamed = await mentionsProject(msg.company_id, out.reply_messages);
    if (projectNamed) analysis.project_named = true;
    // 9 Nov (Ahmed): investors are answered by the agent too (anything it does not know comes back to him as a handoff); only running deals wait
    const holdForOwner = rt.reply_agent_mode === "direct" && !redirectToMuscat && out.category === "active_deal";
    // 9 Nov (Ahmed): a chat whose customer last wrote more than 24h ago cannot get free text. It goes to «متابعة اليوم» with the proposed text instead of the approval screen.
    // 10 Nov: the R9 redirect is really sent now, so it follows the same rule (Meta refuses free text after 24h)
    if (!review && !dry && (out.reply_messages || []).length) {
      const li = await db.from("whatsapp_messages").select("message_timestamp").eq("conversation_id", conv.id).eq("direction", "inbound").order("message_timestamp", { ascending: false }).limit(1).maybeSingle();
      const lastInMs = li.data?.message_timestamp ? new Date(li.data.message_timestamp).getTime() : 0;
      if (lastInMs && Date.now() - lastInMs > 23.5 * 3600 * 1000) {
        const q = await db.from("whatsapp_outreach_queue").insert({ company_id: msg.company_id, kind: "request_followup", conversation_id: conv.id, client_id: client.id, route_key: conv.route_key, messages: out.reply_messages, status: "pending", reason: "تعدّى 24 ساعة بدون رد: يحتاج رد منك", dry_run: false, summary: short(out.crm_note, 120), scheduled_for: new Date().toISOString(), auto_ok: false, reviewed_at: new Date().toISOString(), review_reason: "تعدّى 24 ساعة بدون رد: افتح المحادثة وارسل الرد المقترح بنفسك", owner_text: out.reply_messages.join("\n") });
        if (!q.error) {
          await db.from("whatsapp_reply_drafts").update({ analysis, reply_messages: out.reply_messages, status: "skipped", error: "outside_24h" }).eq("id", draftId);
          return json({ ok: true, ignored: "outside_24h_to_followups" });
        }
      }
    }
    // inline dry run: the answer and what would be sent come back here, nothing is written (the owner's number is masked).
    // forced_dry shows whether the dry-run copy recognised itself from its URL (true there, false on the live function)
    if (inline) {
      const send_preview = outgoing.map((m: any) => m.type === "text" ? String(m.text.body).split("\n\n").map((p: string) => (/^\d{8,}$/.test(p) ? "[رقم صاحب العقار]" : p)).join("\n\n") : "[صورة صندوق المفتاح]");
      return json({ ok: true, inline: true, forced_dry: forcedDry, reply_messages: out.reply_messages, action: out.action, handoff_reason: out.handoff_reason ?? null, category: out.category,
        seriousness: out.seriousness ?? "unknown", seriousness_reason: out.seriousness_reason ?? "", meeting: out.meeting ?? null, mustahiq_waitlist: out.mustahiq_waitlist === true, crm_note: out.crm_note ?? "", send_preview, analysis });
    }
    // 15 Nov 2026 (Ahmed, on the card of a visited client asking about a deposit: «ليش كاتب ينتظر موافقتي ومع انه خلاص متفقين
    // على هذا النوع من المحادثات»): a handoff with no reply has nothing to approve. It never waits on «ردود تنتظر موافقتك»
    // («المحرك يقترح عدم الرد»): the chat goes to Ahmed at once with its alert, like every silent handoff of R23. Before this a
    // running deal (active_deal) with an empty reply sat on the approval screen and the chat was not marked for him.
    const silentHandoff = !dry && !review && !out.reply_messages.length && out.action === "handoff";
    if (dry || holdForOwner || (rt.reply_agent_mode === "approval" && !autoSend)) {
      if (silentHandoff) analysis.silent_handoff_direct = true;
      else {
        // nothing to say (closing words, the other branch handles it): no empty card in the approval screen
        const nothing = !dry && !out.reply_messages.length && out.action === "none";
        await db.from("whatsapp_reply_drafts").update({ analysis, reply_messages: out.reply_messages, status: nothing ? "skipped" : "pending", error: nothing ? "no_reply_needed" : null }).eq("id", draftId);
        return json({ ok: true, status: "awaiting_approval" });
      }
    }

    // the customer wrote again while this reply was being prepared: the newer message's run answers everything
    const newer = await db.from("whatsapp_messages").select("id").eq("conversation_id", conv.id).eq("direction", "inbound").gt("message_timestamp", msg.message_timestamp).limit(1);
    if ((newer.data || []).length) {
      await db.from("whatsapp_reply_drafts").update({ analysis, reply_messages: out.reply_messages, status: "superseded", error: "newer_message" }).eq("id", draftId);
      return json({ ok: true, ignored: "newer_message" });
    }
    // send, in order, like a person typing separate messages
    const phoneId = digits(conv.meta_phone_number_id);
    const sentIds: string[] = [];
    for (let i = 0; i < outgoing.length; i++) {
      if (i) await sleep(1500);
      const wamid = await metaSend(tokens, phoneId, to, outgoing[i]);
      const body = outgoing[i].type === "text" ? outgoing[i].text.body : "[صورة صندوق المفتاح]";
      if (wamid) {
        sentIds.push(wamid);
        await db.from("whatsapp_messages").insert({
          company_id: msg.company_id, conversation_id: conv.id, client_id: client.id, whatsapp_message_id: wamid,
          direction: "outbound", message_type: outgoing[i].type, sender_wa_id: phoneId, recipient_wa_id: to, body,
          message_timestamp: new Date().toISOString(), delivery_status: "sent", actor_type: "automated",
          channel_source: "crm_reply_agent", raw_payload: { source: autoSend ? "reply_agent_auto_pinned" : "reply_agent_v1", draft_id: draftId, rule_id: rule?.id || null, variant: out.variant_label },
        });
      }
    }
    const now = new Date().toISOString();
    await db.from("whatsapp_reply_drafts").update({ analysis, reply_messages: out.reply_messages, status: sentIds.length ? "sent" : "skipped", error: sentIds.length ? null : "no_reply_needed", sent_at: sentIds.length ? now : null }).eq("id", draftId);
    // decision 42: the notice the client never got was said in this reply: its queue rows are marked so it is not said again
    if (sentIds.length && !review && out.sold_told && out.reply_messages.some((t: string) => /انحجز|انباع|ابتاع/.test(t))) {
      const ids = soldUntold.map((r: any) => r.id);
      // (the status check allows no new value: the row stays skipped and its reason becomes told_by_agent)
      const mk = await db.from("whatsapp_outreach_queue").update({ reason: "told_by_agent" }).in("id", ids).eq("status", "skipped");
      if (mk.error) console.error("[reply-agent] sold told", mk.error.message);
    }

    // a location (or the owner's number) went out: the client is going to see the property, so the visit is recorded even when
    // his time was vague ("الحين", "العصر") and the question after 1.5 h can follow (8 Nov, Ahmed)
    if (sentIds.length && prop && !review && !out.location_for_area && !out.no_location_visit && ["send_location", "send_owner_number", "send_lockbox"].includes(out.action)) {
      try {
        const todayM = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Muscat" }).format(new Date());
        const nowM = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Muscat", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
        const open = await db.from("viewings").select("id").eq("client_id", client.id).eq("property_id", prop.id).eq("archived", false).in("status", ["scheduled", "confirmed", "postponed", "done"]).gte("viewing_date", todayM).limit(1).maybeSingle();
        if (!open.data) {
          const vd = /^\d{4}-\d{2}-\d{2}$/.test(out.viewing_date || "") && out.viewing_date >= todayM ? out.viewing_date : todayM;
          const vt = /^([01]\d|2[0-3]):[0-5]\d$/.test(out.viewing_time || "") ? out.viewing_time : (vd === todayM ? nowM : "16:00");
          const w = await db.from("viewings").insert({ company_id: msg.company_id, client_id: client.id, property_id: prop.id, viewing_date: vd, viewing_time: vt, duration_minutes: 30, status: "scheduled", notes: `انرسل للعميل اللوكيشن، الوقت تقريبي${/^([01]d|2[0-3]):[0-5]d$/.test(out.viewing_time || "") || vd === todayM ? "" : " (الساعة ما تحددت)"}`, created_via: "whatsapp_ai", source_whatsapp_message_id: msg.id });
          if (w.error) console.error("[reply-agent] location visit", w.error.message);
        }
      } catch (e) { console.error("[reply-agent] location visit", String((e as any)?.message || e)); }
    }
    // R130: the client is going now to a house nobody can open alone (method not set, or arranged by us): Ahmed knows at once
    if (out.coming_alert && sentIds.length && prop && !review) {
      try {
        const text = [`🚗 عميل رايح الحين للعقار وانرسل له اللوكيشن · ${conv.route_key === "barka" ? "بركاء" : conv.route_key === "muscat" ? "مسقط" : ""}`, `العقار: ${prop.title || prop.internal_name || neutralLabel(prop)}`,
          `الاسم: ${client.name || conv.customer_name || "عميل"}`, `الرقم: +${to}`, "طريقة الدخول مب مسجلة: نسّق له فتح البيت"].join("\n");
        await fetch(`${SUPABASE_URL}/functions/v1/whatsapp-owner-hot-alert`, { method: "POST", headers: { "Content-Type": "application/json", "x-crm-agent": secret },
          body: JSON.stringify({ action: "notify_owner", company_id: msg.company_id, route_key: conv.route_key, text, event_key: `coming_now:${conv.id}:${prop.id}` }) });
      } catch (e) { console.error("[reply-agent] coming alert", String((e as any)?.message || e)); }
    }
    // keep the CRM up to date
    const convPatch: any = { ai_summary: short(out.crm_note, 1500), last_automation_action: { scenario: "reply_agent_v1", action: out.action, at: now, category: out.category, source: out.source }, updated_at: now };
    // R45: a meeting request is a hard handoff «اجتماع: …» (Ahmed is alerted and answers; the agent stays out of the chat)
    const meetingBooked = out.action === "book_meeting" && /^\s*اجتماع\s*:/.test(String(out.handoff_reason || ""));
    // R174 (review 5 Dec): a run on Ahmed's alert reply never replaces a negotiation / serious buyer / meeting / price study hold
    if ((out.action === "handoff" || meetingBooked) && !alertResume?.hard) Object.assign(convPatch, { human_handoff_required: true, handoff_reason: short(out.handoff_reason || out.intent, 500), handoff_updated_at: now });
    if (ignored) Object.assign(convPatch, { agent_muted: true, agent_muted_reason: `متجاهل: ${IGNORE_LABEL[out.ignore_kind]}`, ignored_at: now, ignore_kind: ["contest", "stranger", "not_real_estate"].includes(out.ignore_kind) ? "other" : out.ignore_kind,
      human_handoff_required: false, handoff_reason: null, handoff_updated_at: now });
    // a handoff that only said "which property ?" is closed by the agent itself once it answers normally (8 Nov, Ahmed: it must not wait for him)
    if (out.action !== "handoff" && !meetingBooked && sentIds.length && out.reply_messages.length && conv.human_handoff_required && /مو واضح|ما عرفنا|أي عقار|اي عقار|العقار.*(واضح|محدد)/.test(String(conv.handoff_reason || "")) && !HARD_HANDOFF.test(String(conv.handoff_reason || ""))) {
      Object.assign(convPatch, { human_handoff_required: false, handoff_reason: null, handoff_updated_at: now });
    }
    // R174: the agent carried out Ahmed's answer on an alert and a reply went out. A handoff that only waited for that answer
    // (a question the agent could not answer, «which property», a request for details) is closed and the chat is the agent's
    // again. Negotiation, a serious buyer, a meeting and a price study stay with Ahmed (R3): he closes those himself.
    if (alertResume && out.action !== "handoff" && !meetingBooked && sentIds.length && out.reply_messages.length && conv.human_handoff_required
      && !/^\s*(تفاوض|مشتري جاد|دراسة سعر|اجتماع)\s*:/.test(String(conv.handoff_reason || ""))) {
      Object.assign(convPatch, { human_handoff_required: false, handoff_reason: null, handoff_updated_at: now, agent_returned_at: now });
    }
    await db.from("whatsapp_conversations").update(convPatch).eq("id", conv.id);
    // an open handoff already on Ahmed's list does not alert him again unless it turned into negotiation / serious buyer / price study
    if (out.action === "handoff" && !alertResume?.hard && (!conv.human_handoff_required || HARD_HANDOFF.test(String(out.handoff_reason || "")))) await notifyHandoff(msg.company_id, conv, client, out.handoff_reason || out.crm_note || out.intent);
    // R156: a client who says he is there now and no property is known reaches Ahmed on WhatsApp at once (not after 20 minutes)
    if (out.r156_here_alert && out.action === "handoff" && !review) {
      try {
        const text = [`📍 عميل يقول إنه في المنطقة الحين والعقل ما عرف أي عقار · ${conv.route_key === "barka" ? "بركاء" : conv.route_key === "muscat" ? "مسقط" : ""}`, `الاسم: ${client.name || conv.customer_name || "عميل"}`, `الرقم: +${to}`, "أرسل له اللوكيشن واضغط «احفظ»"].join("\n");
        await fetch(`${SUPABASE_URL}/functions/v1/whatsapp-owner-hot-alert`, { method: "POST", headers: { "Content-Type": "application/json", "x-crm-agent": secret },
          body: JSON.stringify({ action: "notify_owner", company_id: msg.company_id, route_key: conv.route_key, text, event_key: `r156_here:${conv.id}:${msg.id}` }) });
      } catch (e) { console.error("[reply-agent] r156 alert", String((e as any)?.message || e)); }
    }
    // R93: «ما يردون» reaches Ahmed on WhatsApp from this branch number, once per client message
    if (out.no_answer_alert) {
      try {
        const text = [`📵 العميل يقول ما أحد رد عليه · ${conv.route_key === "barka" ? "بركاء" : conv.route_key === "muscat" ? "مسقط" : ""}`, `الاسم: ${client.name || conv.customer_name || "عميل"}`, `الرقم: +${to}`, `كلامه: ${short(String(out.handoff_reason || "").replace(/^ما يردون:\s*/, ""), 240)}`].join("\n");
        await fetch(`${SUPABASE_URL}/functions/v1/whatsapp-owner-hot-alert`, { method: "POST", headers: { "Content-Type": "application/json", "x-crm-agent": secret },
          body: JSON.stringify({ action: "notify_owner", company_id: msg.company_id, route_key: conv.route_key, text, event_key: `no_answer:${conv.id}:${msg.id}` }) });
      } catch (e) { console.error("[reply-agent] no-answer alert", String((e as any)?.message || e)); }
    }
    // a booked meeting reaches Ahmed once, with a task on the meeting day (like the price study task); the same slot again does not.
    // The alert goes to the owner himself, not to whoever holds the chat (a retired account, or a branch agent: investment is owner-only)
    if (meetingBooked && !out.meeting_already_booked) {
      await notifyHandoff(msg.company_id, conv, client, out.handoff_reason, true);
      try {
        const o = await db.from("profiles").select("id").eq("company_id", msg.company_id).eq("role", "owner").eq("is_active", true).limit(1).maybeSingle();
        // R30: the task is to confirm the slot, so it is due today (the meeting day is in its title)
        const open = await db.from("tasks").select("id").eq("client_id", client.id).ilike("title", "اجتماع%").eq("done", false).limit(1);
        if (!(open.data || []).length) await db.from("tasks").insert({ company_id: msg.company_id, user_id: o.data?.id || null, client_id: client.id, title: short(out.handoff_reason, 200), notes: short(`أكد الموعد مع العميل أو اقترح وقت ثاني. ${out.crm_note || ""}`, 1000), due_date: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Muscat" }).format(new Date()), priority: "high", done: false });
      } catch (e) { console.error("[reply-agent] meeting task", String((e as any)?.message || e)); }
    }
    // R31 (Ahmed 11 Nov): a client asking about the «المستحقين» units goes on their waiting list (one row per client), so
    // he can be messaged as soon as new units open. Never on the owner's private line.
    if (out.mustahiq_waitlist === true && client?.id && conv.route_key !== "owner") {
      try {
        await db.from("mustahiq_waitlist").upsert({ company_id: msg.company_id, client_id: client.id, conversation_id: conv.id, route_key: conv.route_key,
          note: short(out.crm_note || out.intent || "", 500), last_asked_at: now }, { onConflict: "company_id,client_id" });
      } catch (e) { console.error("[reply-agent] mustahiq waitlist", String((e as any)?.message || e)); }
    }
    try {
      const flags: any = {};
      if (out.category === "buyer" || out.category === "tenant") flags.is_buyer = true;
      if (out.category === "seller") flags.is_seller = true;
      if (out.category === "investor") flags.is_investor = true;
      if (out.area) flags.preferred_area = short(out.area, 200);
      if (Object.keys(flags).length) await db.from("clients").update(flags).eq("id", client.id);
    } catch (_) { /* optional */ }
    // Ahmed 14 Nov: the client found a property and stopped searching: his active requests are closed and Ahmed is told
    if (out.search_stopped && !review) {
      try {
        const c = await db.from("client_requests").update({ status: "cancelled", closed_reason: "العميل قال إنه حصل عقار ووقف البحث (قفله العقل)", closed_at: now, updated_at: now })
          .eq("client_id", client.id).eq("company_id", msg.company_id).eq("status", "active").select("id");
        if (c.error) console.error("[reply-agent] search stopped", c.error.message);
        const o = await db.from("profiles").select("id").eq("company_id", msg.company_id).eq("role", "owner").eq("is_active", true).limit(1).maybeSingle();
        if (o.data?.id) await db.from("notifications").insert({ user_id: o.data.id, type: "whatsapp_handoff", is_read: false, client_id: client.id, link: "whatsapp",
          title: `وقف البحث: ${client.name || conv.customer_name || client.phone || "عميل"}`, body: `العميل قال إنه حصل عقار. انقفل ${(c.data || []).length} طلب له بدون رد. إذا تبي تكمل معه افتح المحادثة.` });
      } catch (e) { console.error("[reply-agent] search stopped", String((e as any)?.message || e)); }
    }
    // keep what the client is looking for in their open request, so a matching listing can be sent later
    try {
      const rq = out.request;
      if (!out.search_stopped && rq && (rq.areas?.length || rq.property_types?.length || rq.budget_max || rq.bedrooms_min)) {
        const patch: any = { request_type: rq.request_type, updated_at: now, last_contact_at: now };
        if (rq.areas?.length) { patch.preferred_areas = rq.areas.slice(0, 6); patch.preferred_area = rq.areas[0]; }
        if (rq.property_types?.length) { patch.property_types = rq.property_types.slice(0, 4); patch.property_type = rq.property_types[0]; }
        if (rq.budget_max) patch.budget_max = rq.budget_max;
        if (rq.bedrooms_min) patch.bedrooms_min = rq.bedrooms_min;
        if (rq.followup_in_days && rq.followup_in_days > 0) { patch.next_followup = new Date(Date.now() + Math.min(rq.followup_in_days, 120) * 86400000).toISOString(); patch.followup_note = short(rq.followup_note || "متابعة", 300); }
        patch.ai_extracted = { ...rq, source: "reply_agent", at: now }; // never overwrite staff notes
        const open = await db.from("client_requests").select("id").eq("client_id", client.id).eq("status", "active").order("created_at", { ascending: false }).limit(1).maybeSingle();
        const w = open.data
          ? await db.from("client_requests").update(patch).eq("id", open.data.id)
          : await db.from("client_requests").insert({ ...patch, company_id: msg.company_id, client_id: client.id, route_key: conv.route_key, created_via: "ai", origin_whatsapp_message_id: msg.id, source: "whatsapp" });
        if (w.error) console.error("[reply-agent] request", w.error.message);
      }
    } catch (e) { console.error("[reply-agent] request", String((e as any)?.message || e)); }
    if (prop && seenImages.length && out.source === "image") {
      try { await db.from("whatsapp_messages").update({ matched_property_id: prop.id }).eq("id", seenImages[seenImages.length - 1].id).is("matched_property_id", null); } catch (_) { /* optional */ }
    }
    await db.from("whatsapp_automation_events").insert({
      company_id: msg.company_id, conversation_id: conv.id, message_id: msg.id, client_id: client.id, property_id: prop?.id || null,
      action_type: "reply_agent_v1", status: "applied", confidence: 1, reason: short(out.intent, 500), payload: analysis, applied_at: now,
    });
    return json({ ok: true, sent: sentIds.length, action: out.action, ...(resume ? { resumed: true, reply_messages: out.reply_messages, handoff_reason: out.handoff_reason ?? null } : {}) });
  } catch (e) {
    const why = short((e as any)?.message || e, 800);
    if (!redo && !inline) await db.from("whatsapp_reply_drafts").update({ status: "failed", error: why }).eq("id", draftId);
    // the customer got no answer: Ahmed has to know
    if (!review) {
      try {
        const c = await db.from("whatsapp_conversations").select("id,assigned_to,customer_name").eq("id", msg.conversation_id).maybeSingle();
        const cl = await db.from("clients").select("id,name,phone").eq("id", msg.client_id).maybeSingle();
        if (c.data && cl.data) await notifyHandoff(msg.company_id, c.data, cl.data, "العقل ما قدر يرد على آخر رسالة، رد عليه انت (" + short(why, 120) + ")");
      } catch (_) { /* optional */ }
    }
    return json({ ok: false, error: why }, 500);
  }
});
