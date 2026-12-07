-- 별빛 공부 퀘스트: 가족 동기화용 서버 설정 (Supabase SQL Editor에 한 번만 실행)
-- 표는 잠가 두고, 정해진 함수로만 읽고 쓸 수 있어요. 가족 코드를 모르면 아무것도 볼 수 없어요.

create table if not exists public.sq_fam (
  code text primary key,
  dad_hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.sq_kv (
  code text not null references public.sq_fam(code) on delete cascade,
  k text not null,
  v jsonb not null,
  ts timestamptz not null default now(),
  primary key (code, k)
);

alter table public.sq_fam enable row level security;
alter table public.sq_kv enable row level security;
revoke all on public.sq_fam from anon, authenticated;
revoke all on public.sq_kv from anon, authenticated;

-- 가족 만들기 (보호자 비밀번호는 해시로만 저장)
create or replace function public.sq_create(p_code text, p_dadkey text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if length(p_code) <> 12 or length(p_dadkey) < 6 then raise exception 'bad input'; end if;
  insert into sq_fam(code, dad_hash)
  values (p_code, encode(sha256(convert_to(p_code || ':' || p_dadkey, 'utf8')), 'hex'))
  on conflict do nothing;
  return found;
end $$;

create or replace function public.sq_exists(p_code text)
returns boolean language sql security definer set search_path = public as $$
  select exists (select 1 from sq_fam where code = p_code);
$$;

create or replace function public.sq_dad_ok(p_code text, p_dadkey text)
returns boolean language sql security definer set search_path = public as $$
  select exists (select 1 from sq_fam
    where code = p_code
      and dad_hash = encode(sha256(convert_to(p_code || ':' || p_dadkey, 'utf8')), 'hex'));
$$;

-- 아이 폰이 쓰는 함수: 'save'와 'photo:...' 만 쓸 수 있어요
create or replace function public.sq_put(p_code text, p_k text, p_v jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from sq_fam where code = p_code) then raise exception 'no family'; end if;
  if not (p_k = 'save' or p_k like 'photo:%') then raise exception 'bad key'; end if;
  if length(p_k) > 40 or octet_length(p_v::text) > 3000000 then raise exception 'too big'; end if;
  insert into sq_kv(code, k, v, ts) values (p_code, p_k, p_v, now())
  on conflict (code, k) do update set v = excluded.v, ts = now();
end $$;

create or replace function public.sq_get(p_code text, p_k text)
returns jsonb language sql security definer set search_path = public as $$
  select jsonb_build_object('v', v, 'ts', ts) from sq_kv where code = p_code and k = p_k;
$$;

create or replace function public.sq_list(p_code text, p_prefix text)
returns jsonb language sql security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('k', k, 'v', v, 'ts', ts)), '[]'::jsonb)
  from sq_kv where code = p_code and k like (replace(replace(p_prefix, '%', ''), '_', '') || '%');
$$;

-- 보호자 폰이 쓰는 함수: 도장 찍기 (보호자 비밀번호 필요, 한 번만)
create or replace function public.sq_stamp(p_code text, p_dadkey text, p_id text, p_v jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not sq_dad_ok(p_code, p_dadkey) then raise exception 'not allowed'; end if;
  if length(p_id) > 30 or octet_length(p_v::text) > 2000 then raise exception 'bad input'; end if;
  insert into sq_kv(code, k, v, ts) values (p_code, 'stamp:' || p_id, p_v, now())
  on conflict do nothing;
  return found;
end $$;

revoke all on function public.sq_create(text, text), public.sq_exists(text), public.sq_dad_ok(text, text),
  public.sq_put(text, text, jsonb), public.sq_get(text, text), public.sq_list(text, text),
  public.sq_stamp(text, text, text, jsonb) from public;
grant execute on function public.sq_create(text, text), public.sq_exists(text), public.sq_dad_ok(text, text),
  public.sq_put(text, text, jsonb), public.sq_get(text, text), public.sq_list(text, text),
  public.sq_stamp(text, text, text, jsonb) to anon, authenticated;
