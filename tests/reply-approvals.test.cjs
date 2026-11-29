'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const js=fs.readFileSync('crm-reply-approvals.js','utf8'),fn=fs.readFileSync('supabase/functions/whatsapp-reply-send/index.ts','utf8');
const sql=fs.readFileSync('db/changes/51-reply-approval.forward.sql','utf8'),index=fs.readFileSync('index.html','utf8');

test('loader includes the approval screen',()=>{assert.match(index,/crm-reply-approvals\.js\?v=/);assert.match(index,/crm-reply-approvals\.css\?v=/);});

test('approval screen is owner-only and never writes drafts directly',()=>{
  assert.match(js,/if\(id==='replies'&&!isOwnerNow\(\)\)/);
  assert.match(js,/supa\.functions\.invoke\('whatsapp-reply-send',\{body:\{draft_id:id,messages\}\}\)/);
  assert.match(js,/supa\.rpc\('crm_reply_draft_reject'/);assert.match(js,/supa\.rpc\('crm_reply_rule_save'/);
  assert(!/from\('whatsapp_reply_drafts'\)\.(update|insert|delete)/.test(js));
});

test('each reply line can be deleted before approval',()=>{
  assert.match(js,/data-rp="del-line"/);assert.match(js,/a==='del-line'\)b\.closest\('\.rp-line'\)\.remove\(\)/);
  assert.match(js,/box\.insertAdjacentHTML\('beforeend',lineHtml\(''\)\)/);
});

test('customer text is escaped and trial drafts cannot be sent',()=>{
  for(const f of ['esc(name)','esc(phone)','esc(a.crm_note)','esc(t)','esc(String(text)'])assert(js.includes(f),f);
  assert.match(js,/\(trial\|\|!ok24\?' disabled':''\)/);
});

test('send function checks owner, pending claim, 24h window and company numbers',()=>{
  assert.match(fn,/prof\.data\.role !== "owner"/);
  assert.match(fn,/update\(\{ status: "sending" \}\)\.eq\("id", draftId\)\.eq\("status", "pending"\)/);
  assert.match(fn,/Date\.now\(\) - lastIn > WINDOW_MS\) return json\(\{ ok: false, error: "outside_24h" \}/);
  assert.match(fn,/companyNumbers\.includes\(to\)\) return json\(\{ ok: false, error: "company_number" \}/);
  assert.match(fn,/analysis\?\.dry_run === true\) return json\(\{ ok: false, error: "dry_run_draft" \}/);
});

test('SQL51: superseding never blocks message intake and RPCs are owner-only',()=>{
  assert.match(sql,/EXCEPTION WHEN others THEN\s+RAISE WARNING 'supersede_reply_drafts: %'/);
  assert.match(sql,/'superseded'\]\)\)/);
  assert.equal((sql.match(/IF public\.my_role\(\) IS DISTINCT FROM 'owner' THEN RAISE EXCEPTION 'owner_only'/g)||[]).length,3);
  assert.match(sql,/coalesce\(d\.analysis->>'dry_run', ''\) <> 'true'/);
});

test('pinned matches are marked, investors get alternatives, auto-send is owner-only and off by default',()=>{
  const agent=fs.readFileSync('supabase/functions/whatsapp-reply-agent/index.ts','utf8');
  const sql52=fs.readFileSync('db/changes/52-reply-auto-send.forward.sql','utf8');
  assert.match(js,/a\.matched_rule_id\?'<span class="rp-chip pinned">مطابق لرد مثبت<\/span>'/);
  assert.match(js,/supa\.rpc\('crm_reply_auto_send_set',\{p_categories:cats\}\)/);
  assert.match(agent,/out\.matched_rule_id = rule\?\.id \|\| null/);
  assert.match(agent,/\["none", "handoff"\]\.includes\(out\.action\) && \(ruleAuto \|\| \(rt\.auto_send_categories \|\| \[\]\)\.includes\(out\.category\)\)/);
  assert.match(agent,/if \(dry \|\| holdForOwner \|\| \(rt\.reply_agent_mode === "approval" && !autoSend\)\)/);
  assert.match(sql52,/auto_send_categories text\[\] NOT NULL DEFAULT '\{\}'/);
  assert.equal((sql52.match(/IF public\.my_role\(\) IS DISTINCT FROM 'owner' THEN RAISE EXCEPTION 'owner_only'/g)||[]).length,2);
});

test('agent never sees property titles, which carry owner names',()=>{
  const agent=fs.readFileSync('supabase/functions/whatsapp-reply-agent/index.ts','utf8');
  const fn=agent.slice(agent.indexOf('function propLine'),agent.indexOf('async function notifyHandoff'));
  assert(!/p\.title|p\.internal_name/.test(fn));
});

test('pinned replies rotate A/B/C wordings and the results are owner-only',()=>{
  const agent=fs.readFileSync('supabase/functions/whatsapp-reply-agent/index.ts','utf8');
  const sql53=fs.readFileSync('db/changes/53-reply-variants.forward.sql','utf8');
  assert.match(agent,/pickedVariant\[r\.id\] = from\[Math\.floor\(Math\.random\(\) \* from\.length\)\]/);
  assert.match(agent,/out\.variant_label = rule \? pickedVariant\[rule\.id\]\.label : null/);
  assert.match(agent,/الرد: \$\{pickedVariant\[r\.id\]\.reply\}/);
  assert.match(js,/supa\.rpc\('crm_reply_variant_stats',\{p_days:state\.days\}\)/);
  assert.match(js,/supa\.rpc\('crm_reply_variant_save',\{p_rule_id:id,p_label:l,p_reply:t\.value,p_active:active\}\)/);
  assert.match(js,/esc\(g\.situation\)/);
  assert.equal((sql53.match(/IF public\.my_role\(\) IS DISTINCT FROM 'owner' THEN RAISE EXCEPTION 'owner_only'/g)||[]).length,2);
  assert.match(sql53,/REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public\.whatsapp_reply_variants FROM authenticated/);
  assert.match(sql53,/USING \(company_id = \(SELECT public\.my_company\(\)\) AND \(SELECT public\.my_role\(\)\) = 'owner'\)/);
});

test('visit follow-ups wait for the owner and stop on decline or 3 unanswered',()=>{
  const sql54=fs.readFileSync('db/changes/54-visit-followups.forward.sql','utf8');
  assert.match(sql54,/v_offsets int\[\] := ARRAY\[1, 3, 7, 30\]/);
  assert.match(sql54,/IF v_hour < 9 OR v_hour >= 21 THEN/);
  assert.match(sql54,/IF v_unanswered >= 3 THEN/);
  assert.match(sql54,/'بخصوص الزيارة قدرت تشوف العقار ؟ كيف لقيته ؟'/);
  assert.match(sql54,/vw\.viewing_date >= greatest\(date '2026-11-02'/);
  assert.match(sql54,/REVOKE ALL ON FUNCTION public\.crm_queue_visit_followups\(integer\) FROM PUBLIC, anon, authenticated/);
  assert(!/whatsapp-send|metaSend|graph\.facebook/.test(sql54));
  assert.match(fn,/if \(body\?\.followup_id\) return json\(\.\.\.await sendFollowup\(owner, String\(body\.followup_id\)\)\)/);
  assert.match(fn,/if \(!service && String\(tplR\.data\?\.status \|\| ""\)\.toUpperCase\(\) !== "APPROVED"\) return \[\{ ok: false, error: "template_pending" \}, 409\]/);
  assert.match(fn,/update\(\{ status: "sending" \}\)\.eq\("id", id\)\.eq\("status", "awaiting_approval"\)/);
  assert.match(js,/supa\.functions\.invoke\('whatsapp-reply-send',\{body:\{followup_id:id\}\}\)/);
  assert.match(js,/esc\(f\.body\)/);
});

test('auto-sent tab lists replies sent without approval and can pause the pinned reply',()=>{
  assert.match(js,/data-rp-tab="auto">أُرسلت تلقائياً<\/button>/);
  assert.match(js,/\.eq\('status','sent'\)\.eq\('analysis->>auto_sent','true'\)/);
  assert.match(js,/p_active:false\}\)/);
  assert.match(js,/esc\(String\(msgText\(m\)\)\.slice\(0,300\)\)/);
  assert.match(js,/esc\(r\.situation\)/);
});

test('cards leave out edits, deletions, reactions and system notices',()=>{
  assert.match(js,/const HIDDEN_TYPES=new Set\(\['edit','revoke','reaction','system','unsupported'\]\)/);
  assert.match(js,/d\.lastMessages=own\.filter\(shown\)\.slice\(0,5\)\.reverse\(\)/);
  assert.match(js,/m\.message_timestamp>d\.sent_at&&shown\(m\)/);
});

test('agent sees the ad text of each property, without links or phone numbers',()=>{
  const agent=fs.readFileSync('supabase/functions/whatsapp-reply-agent/index.ts','utf8');
  const brain=fs.readFileSync('supabase/functions/whatsapp-reply-agent/brain.ts','utf8');
  assert.match(agent,/p\.marketing = \[publicText\(p\.public_details\), p\.public_details \? "" : adText\(p\.description\), caps\[0\] \|\| ""\]/);
  assert(agent.includes("String(v ?? \"\").replace(/https?:"),"links are stripped from the ad text");
  assert.match(brain,/لا تقول "بشوف وارد عليك" والمعلومة مكتوبة قدامك/);
  assert.match(brain,/آخر طلب هو اللي يمشي/);
});

test('owner instruction rewrites a waiting draft and never sends',()=>{
  const agent=fs.readFileSync('supabase/functions/whatsapp-reply-agent/index.ts','utf8');
  assert.match(agent,/prof\.data\.role !== "owner"/);
  assert.match(agent,/if \(d\.data\.status !== "pending"\) return json\(\{ ok: false, error: "draft_not_pending" \}, 409\)/);
  assert.match(agent,/const autoSend = !review && /);
  // the rewrite returns before any send code runs
  assert(agent.indexOf('status: "rewritten"')<agent.indexOf('const wamid = await metaSend'));
  assert.match(agent,/\.eq\("id", draftId\)\.eq\("status", "pending"\)\.select\("id"\)/);
  assert.match(js,/supa\.functions\.invoke\('whatsapp-reply-agent',\{body:\{draft_id:id,instruction\}\}\)/);
  assert.match(js,/data-rp="instr">أمر للذكاء الاصطناعي<\/button>/);
  assert.match(js,/esc\(a\.owner_instruction\)/);
});

test('rental availability comes from the CRM, never from a fixed pinned reply',()=>{
  const agent=fs.readFileSync('supabase/functions/whatsapp-reply-agent/index.ts','utf8');
  const brain=fs.readFileSync('supabase/functions/whatsapp-reply-agent/brain.ts','utf8');
  const sql55=fs.readFileSync('db/changes/55-property-listing-purpose.forward.sql','utf8');
  const base=fs.readFileSync('app-base-v15.html','utf8'),patch=fs.readFileSync('crm-v17-patch.js','utf8');
  assert.match(sql55,/ADD COLUMN IF NOT EXISTS listing_purpose text NOT NULL DEFAULT 'sale'/);
  assert.match(sql55,/CHECK \(listing_purpose IN \('sale', 'rent'\)\)/);
  assert.match(sql55,/GRANT SELECT \(listing_purpose\) ON public\.properties TO authenticated/);
  assert.match(base,/<select class="fs" id="pPurpose"><option value="sale">للبيع<\/option><option value="rent">للإيجار<\/option><\/select>/);
  assert.match(base,/"map_url", "listing_purpose"/);
  assert.match(patch,/listing_purpose:\(el\('pPurpose'\)&&el\('pPurpose'\)\.value\)\|\|'sale'/);
  assert.match(agent,/p\.listing_purpose === "rent" \? "للإيجار" : "للبيع"/);
  assert.match(agent,/&& !staleNone/);
  assert.match(brain,/الرد المثبت يعلمك طريقة الكلام، مو اللي متوفر/);
});

test('visits are read from the conversation even when the agent stays quiet, and requests save with an allowed origin',()=>{
  const agent=fs.readFileSync('supabase/functions/whatsapp-reply-agent/index.ts','utf8');
  // 'staff_replied' went with the 30-second rule (R1, 8 Nov); crm_chat_hold failures stay quiet too.
  assert(agent.includes('{ await watch(); return (await meetingAlert("staff_active")) || fail("staff_active"); }'),'staff_active (R89: Ahmed is told when the client confirms a meeting time)');
  for(const why of ['agent_muted','human_handoff_open','client_paused','hold_check_failed'])
    assert(agent.includes('{ await watch(); return fail("'+why+'"); }'),why);
  assert(agent.includes('if (review) return; try { const v = await watchVisit(msg)'),'trials never write visits');
  assert(agent.includes('any change the client makes is saved at once, whoever recorded the visit'),'a client change moves any visit');
  assert(agent.includes('if (!open) return { ...out, applied: false, why: "nothing_to_cancel" }'),'manual visits are not cancelled');
  assert.match(agent,/created_via: "ai", origin_whatsapp_message_id/);
});

test('review tables are closed and a branch account sees only its own owners',()=>{
  const s56=fs.readFileSync('db/changes/56-close-review-tables.forward.sql','utf8'),s57=fs.readFileSync('db/changes/57-function-hardening-owner-branch-scope.forward.sql','utf8');
  assert.match(s56,/REVOKE ALL ON public\.review_batch4, public\.review_redo FROM anon, authenticated, service_role/);
  assert.match(s57,/\(SELECT public\.my_role\(\)\) IN \('owner','manager','viewer'\)/);
  assert.match(s57,/REVOKE EXECUTE ON FUNCTION public\.crm_queue_property_outreach\(\) FROM PUBLIC, anon, authenticated/);
});

test('owner type agent, Ahmed presence on a visit and the safe add function',()=>{
  const s58=fs.readFileSync('db/changes/58-owner-agent-visit-presence-add-property.forward.sql','utf8');
  const base=fs.readFileSync('app-base-v15.html','utf8'),ui=fs.readFileSync('crm-simple-ui.js','utf8');
  assert.match(base,/<option value="agent">🧾 وكيل عن المالك<\/option>/);
  assert.match(base,/setOwnerType\('agent',this\)/);
  assert.match(ui,/agent:'وكيل'/);
  assert.match(ui,/set\('cntOwAgent'/);
  assert.match(base,/supa\.rpc\('crm_set_visit_presence'/);
  assert.equal((s58.match(/auth\.uid\(\) IS NOT NULL AND public\.my_role\(\) IS DISTINCT FROM 'owner'/g)||[]).length,2);
  assert.match(s58,/REVOKE ALL ON FUNCTION public\.crm_add_property_with_owner\(jsonb, jsonb\) FROM PUBLIC, anon/);
  assert(s58.includes("right(v_phone, 8)"),'owner is reused by phone');
});

test('an approved draft books the meeting and fills the مستحقين list like the direct mode (12 Nov)', () => {
  assert(fn.includes('const meetingBooked = analysis.action === "book_meeting" && /^\\s*اجتماع\\s*:/.test(String(analysis.handoff_reason || "")) && !!analysis.meeting?.date;'));
  assert.match(fn,/if \(analysis\.action === "handoff" \|\| meetingBooked\) Object\.assign\(convPatch, \{ human_handoff_required: true/);
  assert.match(fn,/if \(meetingBooked && !analysis\.meeting_already_booked\)/);
  assert.match(fn,/أكد الموعد مع العميل أو اقترح وقت ثاني/);
  assert.match(fn,/analysis\.mustahiq_waitlist === true && conv\.route_key !== "owner"/);
  assert.match(fn,/onConflict: "company_id,client_id"/);
});
