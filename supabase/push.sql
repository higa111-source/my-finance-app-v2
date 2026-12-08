-- 家計簿 PUSH 通知（支出・収入の登録時）。
-- 家計簿のテーブル（expenses など）の列やデータは変更せず、登録時に通知を依頼する処理だけを追加する。
-- 先に Edge Function「kakeibo-push」を登録しておくこと（supabase/PUSH_SETUP.md）。
-- 途中で失敗した場合は全体が取り消される。
begin;

-- DB から Edge Function を呼ぶための Supabase 標準の拡張機能（家族タスクで有効化済み）
create extension if not exists pg_net with schema extensions;

-- 通知の宛先（端末ごと）
create table public.kakeibo_push_subscriptions (
  endpoint text primary key check (endpoint like 'https://%'),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
alter table public.kakeibo_push_subscriptions enable row level security;
revoke all on public.kakeibo_push_subscriptions from anon, authenticated;
grant select, insert, update, delete on public.kakeibo_push_subscriptions to authenticated;
-- 自分の端末の宛先だけ扱える
create policy kakeibo_push_subscriptions_own on public.kakeibo_push_subscriptions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- 通知の依頼（1回の登録操作ごとに1件。テンプレートの一括計上もまとめて1件）
-- アプリからは直接読み書きできない
create table public.kakeibo_push_events (
  id bigint generated always as identity primary key,
  actor uuid,
  expense_ids text[] not null,
  notified_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.kakeibo_push_events enable row level security;
revoke all on public.kakeibo_push_events from anon, authenticated;

-- 登録の後で Edge Function を呼ぶ。送信はデータの保存後に行われ、
-- 通知の処理に失敗しても支出・収入の登録には影響しない。
-- Authorization は公開用の鍵（アプリのソースにも入っているもの）。
create function public.kakeibo_push_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint;
begin
  insert into public.kakeibo_push_events (actor, expense_ids)
  select auth.uid(), array_agg(n.id::text) from new_rows n having count(*) > 0
  returning id into v_id;
  if v_id is not null then
    perform net.http_post(
      url := 'https://fxfrdomzvehxfgnaboqu.supabase.co/functions/v1/kakeibo-push',
      body := jsonb_build_object('event_id', v_id),
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZ4ZnJkb216dmVoeGZnbmFib3F1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTU2Nzg2OTQsImV4cCI6MjA3MTI1NDY5NH0.pR1htU-_rG4cLkWVxA-bNEx_z5LHN2F4NLN3ezwObh4'),
      timeout_milliseconds := 5000
    );
  end if;
  return null;
exception when others then
  raise warning '通知の依頼に失敗: %', sqlerrm;
  return null;
end $$;
create trigger expenses_kakeibo_push after insert on public.expenses
  referencing new table as new_rows
  for each statement execute function public.kakeibo_push_notify();

-- Edge Function 用: 直後の依頼なら送信済みの印を付けて内容を返す（同じ通知を二重に送らない）
create function public.kakeibo_claim_push(p_event_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  ev public.kakeibo_push_events;
  result jsonb;
begin
  delete from public.kakeibo_push_events where created_at < now() - interval '7 days';
  update public.kakeibo_push_events set notified_at = now()
  where id = p_event_id and notified_at is null and created_at > now() - interval '10 minutes'
  returning * into ev;
  if not found then
    return null;
  end if;
  select jsonb_build_object('actor', ev.actor, 'items', coalesce(jsonb_agg(jsonb_build_object(
      'kind', coalesce(b.kind, 'expense'),
      'big', b.big_category_name,
      'small', s.small_category_name,
      'note', nullif(e.note, ''),
      'amount', e.amount,
      'created_by', e.created_by
    ) order by e.id), '[]'::jsonb))
  into result
  from public.expenses e
  left join public.big_category_master b on b.big_category_id = e.big_category_id
  left join public.small_category_master s on s.small_category_id = e.small_category_id
  where e.id::text = any (ev.expense_ids);
  return result;
end $$;
revoke all on function public.kakeibo_claim_push(bigint) from public, anon, authenticated;
grant execute on function public.kakeibo_claim_push(bigint) to service_role;

commit;
