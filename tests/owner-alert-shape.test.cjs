// SQL214 / rulebook 1.22: every alert to Ahmed ends with one «👉 المطلوب» line and the wa.me link last; cards stay untouched.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const src = fs.readFileSync(path.join(__dirname, "../supabase/functions/whatsapp-owner-hot-alert/index.ts"), "utf8");
const body = src.slice(src.indexOf("const OWNER_ACTIONS"), src.indexOf("const normKey"));
function shape(text, key) {
  const f = path.join(os.tmpdir(), `shape-${process.pid}-${Math.random().toString(36).slice(2)}.ts`);
  fs.writeFileSync(f, body + `\nprocess.stdout.write(shapeOwnerText(${JSON.stringify(text)}, ${JSON.stringify(key)}));\n`);
  try { return execFileSync(process.execPath, ["--experimental-strip-types", "--no-warnings", f], { encoding: "utf8" }); } finally { fs.unlinkSync(f); }
}

test("plain alert gets icons, one action line and the link last", () => {
  const out = shape("⚠️ المالك رفض السعر · بركاء\nالاسم: سعود\nكلامه: «غالي»\nافتح المحادثة: https://wa.me/96899999999", "price_study_reaction:1");
  const l = out.split("\n");
  assert.equal(l[0], "⚠️ المالك رفض السعر · بركاء");
  assert.ok(l.includes("👤 سعود"));
  assert.ok(l.includes("💬 «غالي»"));
  assert.equal(l[l.length - 2], "👉 المطلوب: رد على المالك أو اتصل فيه");
  assert.equal(l[l.length - 1], "https://wa.me/96899999999");
});

test("own instruction line becomes the action, internal markers go, phone becomes a link", () => {
  const out = shape("🚨 غلط\nالرقم: 92344273\nقال شي غلط (R12)\nرد عليه بنفسك", "reply_audit:1:2");
  assert.ok(!/R12/.test(out));
  assert.ok(out.includes("👉 المطلوب: رد عليه بنفسك"));
  assert.ok(out.trim().endsWith("https://wa.me/96892344273"));
});

test("cards from owner_alert_card and numbered lists stay as they are", () => {
  const card = "📞 حسين يبيك تتصل فيه\n🏠 فيلا\n👉 المطلوب: اتصل فيه\nhttps://wa.me/1";
  assert.equal(shape(card, "waiting:x"), card);
  const list = "📋 3 ناس ينتظرون ردك\n\n1) ...";
  assert.equal(shape(list, "waiting_digest:barka"), list);
});

test("a study link follows its instruction at the end", () => {
  const out = shape("📊 دراسة جاهزة\nالاسم: ناصر\nراجع الأرقام ووافق من هنا:\nhttps://omanvilla.github.io/habib-crm/?study=1\nما ينرسل شي للمالك قبل موافقتك", "price_study_ready:1");
  const l = out.split("\n");
  assert.equal(l[l.length - 2], "👉 المطلوب: راجع الأرقام ووافق من هنا:");
  assert.equal(l[l.length - 1], "https://omanvilla.github.io/habib-crm/?study=1");
});
