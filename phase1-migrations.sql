-- ============================================================================
-- منصة المعلم — المرحلة 1: تعديلات قاعدة البيانات
-- هذه التعديلات طُبّقت بالفعل على مشروع Supabase الخاص بك (ydoprviwehgczciryrkr) ولا تحتاج تشغيلها مرة أخرى.
-- الملف للأرشفة فقط: لو أعدت بناء قاعدة بيانات جديدة، شغّل schema.sql الأصلي أولًا ثم هذا الملف.
-- كل التعديلات إضافية (لا تحذف ولا تغيّر بيانات موجودة).
-- ============================================================================


-- ---------------------------------------------------------------------------
-- migration: tp_20_phase1_center_payments_print_marks
-- ---------------------------------------------------------------------------
-- المرحلة 1: (أ) تسديد حصة السنتر يدويًا  (ب) بيانات طباعة كشف الحضور بعلامات الحالة. تغييرات إضافية فقط.

create table if not exists public.center_payments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  center_id uuid not null,
  amount numeric(12,2) not null check (amount > 0),
  paid_on date not null,
  note text,
  created_by uuid,
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid,
  void_reason text,
  unique (org_id, id),
  foreign key (org_id, center_id) references public.centers (org_id, id)
);
create index if not exists center_payments_idx on public.center_payments (org_id, center_id, paid_on) where voided_at is null;
alter table public.center_payments enable row level security;
drop policy if exists center_payments_sel on public.center_payments;
create policy center_payments_sel on public.center_payments for select to authenticated
  using ((org_id = (select app.my_org())) and (select app.is_owner()));
revoke all on public.center_payments from anon, authenticated;
grant select on public.center_payments to authenticated;

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'center_payments') then
    alter publication supabase_realtime add table public.center_payments;
  end if;
end $$;

-- تسجيل دفعة للسنتر (للمعلم فقط)
create or replace function public.add_center_payment(p jsonb) returns uuid
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
  s public.staff := app.owner_or_fail();
  v_center uuid := nullif(p ->> 'center_id', '')::uuid;
  v_amount numeric := round(coalesce(nullif(p ->> 'amount', '')::numeric, 0), 2);
  v_today date := app.org_today(s.org_id);
  v_on date := coalesce(nullif(p ->> 'paid_on', '')::date, v_today);
  v_id uuid;
begin
  if v_amount <= 0 then perform app.fail('المبلغ غير صالح.', 'invalid_amount'); end if;
  if v_on > v_today then perform app.fail('تاريخ الدفع لا يكون في المستقبل.', 'invalid_date'); end if;
  if v_center is null or not exists (select 1 from public.centers where id = v_center and org_id = s.org_id and deleted_at is null) then
    perform app.fail('السنتر غير موجود.', 'center_not_found');
  end if;
  insert into public.center_payments (org_id, center_id, amount, paid_on, note, created_by)
  values (s.org_id, v_center, v_amount, v_on, nullif(btrim(coalesce(p ->> 'note', '')), ''), s.id)
  returning id into v_id;
  return v_id;
end $$;

-- إلغاء دفعة (لا حذف: يبقى أثرها في السجل)
create or replace function public.void_center_payment(p_id uuid, p_reason text default null) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare s public.staff := app.owner_or_fail();
begin
  update public.center_payments
     set voided_at = now(), voided_by = s.id, void_reason = nullif(btrim(coalesce(p_reason, '')), '')
   where id = p_id and org_id = s.org_id and voided_at is null;
  if not found then perform app.fail('الدفعة غير موجودة أو أُلغيت من قبل.', 'payment_not_found'); end if;
end $$;

-- سجل دفعات السناتر
create or replace function public.list_center_payments(p_center_id uuid default null, p_from date default null, p_to date default null, p_limit int default 200) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare s public.staff := app.owner_or_fail(); v_today date := app.org_today(s.org_id);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', q.id, 'center_id', q.center_id, 'center_name', q.cname, 'amount', q.amount, 'paid_on', q.paid_on,
      'note', q.note, 'by_name', q.bname, 'created_at', q.created_at, 'voided_at', q.voided_at, 'void_reason', q.void_reason)
      order by q.paid_on desc, q.created_at desc)
    from (
      select cp.*, c.name as cname, st.name as bname
      from public.center_payments cp
      join public.centers c on c.id = cp.center_id
      left join public.staff st on st.id = cp.created_by
      where cp.org_id = s.org_id and (p_center_id is null or cp.center_id = p_center_id)
        and cp.paid_on between coalesce(p_from, date '2000-01-01') and coalesce(p_to, v_today)
      order by cp.paid_on desc, cp.created_at desc
      limit greatest(1, least(coalesce(p_limit, 200), 500))
    ) q), '[]'::jsonb);
end $$;

-- مستحق كل سنتر: للفترة المختارة وتراكميًا حتى نهايتها، مع ما سُدِّد يدويًا والمتبقي
create or replace function public.center_dues(p_from date default null, p_to date default null, p_center_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare s public.staff := app.owner_or_fail(); v_to date; v_from date; v_months int;
begin
  v_to := coalesce(p_to, app.org_today(s.org_id));
  v_from := coalesce(p_from, date_trunc('month', v_to)::date);
  v_months := (extract(year from v_to)::int - extract(year from v_from)::int) * 12 + extract(month from v_to)::int - extract(month from v_from)::int + 1;
  return jsonb_build_object('from', v_from, 'to', v_to, 'months', v_months, 'centers', coalesce((
    select jsonb_agg(to_jsonb(r) order by r.name) from (
      select c.id as center_id, c.name, c.share_pct, c.rent_monthly,
        round(coalesce(pay.coll_p, 0), 2) as collected,
        round(coalesce(pay.coll_p, 0) * c.share_pct / 100 + c.rent_monthly * v_months, 2) as due,
        round(coalesce(cp.paid_p, 0), 2) as paid,
        round(coalesce(pay.coll_all, 0) * c.share_pct / 100 + c.rent_monthly * m.months_all, 2) as due_all,
        round(coalesce(cp.paid_all, 0), 2) as paid_all,
        round(coalesce(pay.coll_all, 0) * c.share_pct / 100 + c.rent_monthly * m.months_all - coalesce(cp.paid_all, 0), 2) as balance,
        cp.last_paid
      from public.centers c
      left join lateral (select sum(p.amount) filter (where p.paid_on <= v_to) as coll_all,
                                sum(p.amount) filter (where p.paid_on between v_from and v_to) as coll_p, min(p.paid_on) as first_pay
                         from public.payments p where p.center_id = c.id and p.org_id = c.org_id and p.voided_at is null) pay on true
      left join lateral (select min(se.session_date) as first_ses from public.sessions se where se.center_id = c.id and se.org_id = c.org_id) ses on true
      left join lateral (select sum(x.amount) filter (where x.paid_on <= v_to) as paid_all,
                                sum(x.amount) filter (where x.paid_on between v_from and v_to) as paid_p,
                                max(x.paid_on) filter (where x.paid_on <= v_to) as last_paid
                         from public.center_payments x where x.center_id = c.id and x.org_id = c.org_id and x.voided_at is null) cp on true
      cross join lateral (select ((extract(year from v_to)::int - extract(year from st.sm)::int) * 12 + extract(month from v_to)::int - extract(month from st.sm)::int + 1) as months_all
                          from (select date_trunc('month', least(coalesce(pay.first_pay, v_to), coalesce(ses.first_ses, v_to), v_to))::date as sm) st) m
      where c.org_id = s.org_id and c.deleted_at is null and (p_center_id is null or c.id = p_center_id)
    ) r), '[]'::jsonb));
end $$;

-- بيانات كشف حضور فعلي للطباعة: آخر الحصص (غير الملغاة) في مجموعة وحالة كل طالب فيها
create or replace function public.print_attendance_marks(p_group_id uuid, p_from date default null, p_to date default null, p_limit int default 20) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare
  s public.staff := app.staff_or_fail();
  g public.groups;
  v_today date := app.org_today(s.org_id);
  v_to date; v_from date;
  v_lim int := greatest(1, least(coalesce(p_limit, 20), 40));
begin
  select * into g from public.groups where id = p_group_id and org_id = s.org_id and deleted_at is null;
  if not found then perform app.fail('المجموعة غير موجودة.', 'group_not_found'); end if;
  perform app.assert_center(s, g.center_id);
  v_to := least(coalesce(p_to, v_today), v_today);
  v_from := coalesce(p_from, v_to - 120);
  return (
    with ses as (
      select x.id, x.session_date, x.kind from (
        select se.id, se.session_date, se.kind from public.sessions se
        where se.org_id = s.org_id and se.group_id = p_group_id and se.status <> 'cancelled' and se.session_date between v_from and v_to
        order by se.session_date desc, se.start_time desc limit v_lim) x
    )
    select jsonb_build_object(
      'sessions', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'date', session_date, 'kind', kind) order by session_date, id) from ses), '[]'::jsonb),
      'marks', coalesce((select jsonb_agg(jsonb_build_object('student_id', a.student_id, 'session_id', a.session_id, 'status', a.status, 'homework', a.homework))
                         from public.attendance a where a.org_id = s.org_id and a.deleted_at is null and a.session_id in (select id from ses)), '[]'::jsonb)));
end $$;

revoke all on function public.add_center_payment(jsonb) from public, anon;
revoke all on function public.void_center_payment(uuid, text) from public, anon;
revoke all on function public.list_center_payments(uuid, date, date, int) from public, anon;
revoke all on function public.center_dues(date, date, uuid) from public, anon;
revoke all on function public.print_attendance_marks(uuid, date, date, int) from public, anon;
grant execute on function public.add_center_payment(jsonb) to authenticated, service_role;
grant execute on function public.void_center_payment(uuid, text) to authenticated, service_role;
grant execute on function public.list_center_payments(uuid, date, date, int) to authenticated, service_role;
grant execute on function public.center_dues(date, date, uuid) to authenticated, service_role;
grant execute on function public.print_attendance_marks(uuid, date, date, int) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- migration: tp_21_phase1_portal_blocked_payload
-- ---------------------------------------------------------------------------
-- بوابة الطالب: الطالب الموقوف أو المنسحب لا يستلم أي بيانات من الخادم؛ يستلم فقط حالته وبيانات التواصل مع المعلم
-- (الحقول الأخرى تُرسل فارغة بنفس الشكل القديم حتى لا ينكسر أي إصدار قديم من الواجهة)
create or replace function app.portal_payload(p_student uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
stu public.students;
o public.orgs;
v_show_avg boolean;
v_att jsonb; v_scores jsonb; v_groups jsonb; v_ledger jsonb; v_bal numeric; v_charged numeric; v_paid numeric;
begin
select * into stu from public.students where id = p_student;
select * into o from public.orgs where id = stu.org_id;
if stu.status <> 'active' then
return jsonb_build_object(
'blocked', stu.status,
'teacher', jsonb_build_object('name', o.name, 'subject', o.subject, 'logo_url', o.logo_url, 'currency', o.currency,
'phones', coalesce(to_jsonb(o.contact_phones), '[]'::jsonb)),
'student', jsonb_build_object('name', stu.name, 'code', stu.code, 'status', stu.status, 'center_name', null),
'groups', '[]'::jsonb,
'next_session', null,
'attendance', jsonb_build_object(
'summary', jsonb_build_object('total', 0, 'present', 0, 'late', 0, 'absent', 0, 'excused', 0, 'pct', null),
'homework', jsonb_build_object('complete', 0, 'partial', 0, 'none', 0),
'rows', '[]'::jsonb),
'scores', '[]'::jsonb,
'account', jsonb_build_object('charged', 0, 'paid', 0, 'balance', 0, 'currency', o.currency, 'recent', '[]'::jsonb));
end if;
v_show_avg := coalesce(o.settings ->> 'portal_show_avg', 'true') <> 'false';
select coalesce(jsonb_agg(jsonb_build_object(
'id', g.id, 'name', g.name, 'grade', g.grade, 'center_name', c.name, 'next_homework', g.next_homework,
'schedule', coalesce((select jsonb_agg(jsonb_build_object('weekday', gs.weekday, 'day', app.ar_weekday(gs.weekday),
'start_time', to_char(gs.start_time, 'HH24:MI'), 'end_time', to_char(gs.end_time, 'HH24:MI')) order by gs.weekday, gs.start_time)
from public.group_schedule gs where gs.group_id = g.id), '[]'::jsonb)) order by g.name), '[]'::jsonb)
into v_groups
from public.enrollments e join public.groups g on g.id = e.group_id and g.deleted_at is null join public.centers c on c.id = g.center_id
where e.student_id = stu.id and e.status in ('active', 'paused');
select jsonb_build_object(
'summary', jsonb_build_object(
'total', count(*) filter (where a.status <> 'excused'),
'present', count(*) filter (where a.status in ('present', 'late')),
'late', count(*) filter (where a.status = 'late'),
'absent', count(*) filter (where a.status = 'absent'),
'excused', count(*) filter (where a.status = 'excused'),
'pct', case when count(*) filter (where a.status <> 'excused') = 0 then null
else round(100.0 * count(*) filter (where a.status in ('present', 'late')) / count(*) filter (where a.status <> 'excused')) end),
'homework', jsonb_build_object('complete', count(*) filter (where a.homework = 'complete'),
'partial', count(*) filter (where a.homework = 'partial'),
'none', count(*) filter (where a.homework = 'none')),
'rows', coalesce((select jsonb_agg(jsonb_build_object('date', x.session_date, 'start_time', to_char(x.start_time, 'HH24:MI'),
'group_name', x.group_name, 'status', x.status, 'homework', x.homework) order by x.session_date desc, x.start_time desc)
from (select se.session_date, se.start_time, g.name as group_name, a2.status, a2.homework
from public.attendance a2 join public.sessions se on se.id = a2.session_id join public.groups g on g.id = se.group_id
where a2.student_id = stu.id and a2.deleted_at is null and (se.status = 'closed' or a2.status in ('present', 'late'))
order by se.session_date desc, se.start_time desc limit 40) x), '[]'::jsonb))
into v_att
from public.attendance a where a.student_id = stu.id and a.deleted_at is null;
select coalesce(jsonb_agg(jsonb_build_object(
'title', x.title, 'kind', x.kind, 'held_on', x.held_on, 'group_name', x.group_name,
'score', x.score, 'total', x.total, 'absent', x.absent,
'pct', case when x.score is null then null else round(100.0 * x.score / x.total, 1) end,
'group_avg', case when v_show_avg then x.avg end) order by x.held_on desc), '[]'::jsonb)
into v_scores
from (select a.title, a.kind, a.held_on, g.name as group_name, sc.score, a.total, sc.absent,
(select round(avg(s2.score), 2) from public.scores s2 where s2.assessment_id = a.id and s2.score is not null) as avg
from public.scores sc join public.assessments a on a.id = sc.assessment_id and a.deleted_at is null
join public.groups g on g.id = a.group_id
where sc.student_id = stu.id order by a.held_on desc limit 30) x;
select coalesce(sum(amount), 0) into v_charged from public.charges where student_id = stu.id and voided_at is null;
select coalesce(sum(amount), 0) into v_paid from public.payments where student_id = stu.id and voided_at is null;
v_bal := v_charged - v_paid;
select coalesce(jsonb_agg(l order by coalesce(l ->> 'date', l ->> 'at') desc, (l ->> 'at') desc), '[]'::jsonb) into v_ledger from (
(select jsonb_build_object('type', 'charge', 'at', c.created_at, 'date', c.due_on, 'label', coalesce(c.description, 'مستحق'), 'amount', c.amount) as l
from public.charges c where c.student_id = stu.id and c.voided_at is null order by c.due_on desc, c.created_at desc limit 20)
union all
(select jsonb_build_object('type', 'payment', 'at', p.created_at, 'date', p.paid_on, 'label', 'دفعة — إيصال ' || p.receipt_no, 'amount', p.amount)
from public.payments p where p.student_id = stu.id and p.voided_at is null order by p.paid_on desc, p.created_at desc limit 20)) u;
return jsonb_build_object(
'teacher', jsonb_build_object('name', o.name, 'subject', o.subject, 'logo_url', o.logo_url, 'currency', o.currency),
'student', jsonb_build_object('name', stu.name, 'code', stu.code, 'status', stu.status,
'center_name', (select name from public.centers where id = stu.center_id)),
'groups', v_groups,
'next_session', app.next_session_of(stu.id, stu.org_id),
'attendance', v_att,
'scores', v_scores,
'account', jsonb_build_object('charged', v_charged, 'paid', v_paid, 'balance', v_bal, 'currency', o.currency, 'recent', v_ledger));
end $function$;

revoke all on function app.portal_payload(uuid) from public, anon, authenticated;
grant execute on function app.portal_payload(uuid) to service_role, postgres;
