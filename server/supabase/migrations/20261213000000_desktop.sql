-- 데스크탑(Electron, docs/desktop.md): hello의 updateOf·rebirthOffOf가 읽을 app_versions 행.
insert into public.app_versions (platform) values ('desktop') on conflict do nothing;
