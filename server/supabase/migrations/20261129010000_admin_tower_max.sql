-- 석상 레벨 상한 200 -> 300(config/balance.json tower.maxLevel, balance v13-9b). 20261116000000_admin.sql의 admin_bundle_ok와 같고 tower_max만 바뀐다.
-- create or replace라 기존 revoke/grant(service_role만)는 그대로 남는다. 앱·관리자 페이지(상한 300)보다 먼저 배포한다.
create or replace function public.admin_bundle_ok(b jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  item_ids constant text[] := array['hammer', 'scythe_h', 'scythe_v', 'rainbow', 'glove', 'repair', 'hourglass', 'dye',
    'shuffle', 'barrier', 'defuse', 'drum', 'booster_line', 'booster_bomb', 'gold_coin', 'revive'];
  skill_ids constant text[] := array['red', 'blue', 'purple', 'yellow', 'green', 'spike', 'lava', 'soul', 'ult'];
  tower_max constant int := 300;
  k text;
  v jsonb;
  ik text;
  iv jsonb;
  cap numeric;
  any_tower boolean;
begin
  if b is null or jsonb_typeof(b) <> 'object' or b = '{}'::jsonb then return false; end if;
  for k, v in select * from jsonb_each(b) loop
    if k in ('gold', 'diamonds') then
      cap := case k when 'diamonds' then 50000 else 100000000 end;
      if jsonb_typeof(v) <> 'number' or v::numeric <> trunc(v::numeric) or v::numeric < 1 or v::numeric > cap then
        return false;
      end if;
    elsif k = 'items' then
      if jsonb_typeof(v) <> 'object' or v = '{}'::jsonb then return false; end if;
      for ik, iv in select * from jsonb_each(v) loop
        if not ik = any(item_ids) then return false; end if;
        if jsonb_typeof(iv) <> 'number' or iv::numeric <> trunc(iv::numeric) or iv::numeric < 1 or iv::numeric > 999 then
          return false;
        end if;
      end loop;
    elsif k = 'skills' then
      if jsonb_typeof(v) <> 'object' or v = '{}'::jsonb then return false; end if;
      for ik, iv in select * from jsonb_each(v) loop
        if not ik = any(skill_ids) then return false; end if;
        if not (iv = '"+1"'::jsonb or (jsonb_typeof(iv) = 'number' and iv::numeric = trunc(iv::numeric)
                                       and iv::numeric between 0 and 5)) then
          return false;
        end if;
      end loop;
    elsif k = 'flags' then
      if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) = 0 then return false; end if;
      if exists (select 1 from jsonb_array_elements(v) e where e not in ('"slot4"'::jsonb, '"adFree"'::jsonb))
         or (select count(distinct e) from jsonb_array_elements(v) e) <> jsonb_array_length(v) then
        return false;
      end if;
    elsif k = 'levels' then
      if jsonb_typeof(v) <> 'object' or v = '{}'::jsonb then return false; end if;
      if exists (select 1 from jsonb_object_keys(v) x where x not in ('towers', 'floor')) then return false; end if;
      if v ? 'towers' then
        if jsonb_typeof(v -> 'towers') <> 'array' or jsonb_array_length(v -> 'towers') <> 5 then return false; end if;
        any_tower := false;
        for iv in select * from jsonb_array_elements(v -> 'towers') loop
          if jsonb_typeof(iv) = 'null' then continue; end if;
          if jsonb_typeof(iv) <> 'number' or iv::numeric <> trunc(iv::numeric) or iv::numeric < 1 or iv::numeric > tower_max then
            return false;
          end if;
          any_tower := true;
        end loop;
        if not any_tower then return false; end if; -- 전부 null = 아무것도 안 함
      end if;
      if v ? 'floor' then
        iv := v -> 'floor';
        if jsonb_typeof(iv) <> 'number' or iv::numeric <> trunc(iv::numeric) or iv::numeric < 1 or iv::numeric > 300 then
          return false;
        end if;
      end if;
    else
      return false; -- 오타·모르는 키
    end if;
  end loop;
  return true;
end $$;
