-- Inclui o acerto de saldo do portal no menu de quem já usa o Financeiro.
-- Usuários com menu_keys gravado antes deste item não o recebiam automaticamente.

update public.profiles
set menu_keys = array_append(menu_keys, '/financeiro/acerto-saldo-portal')
where menu_keys is not null
  and cardinality(menu_keys) > 0
  and not ('/financeiro/acerto-saldo-portal' = any (menu_keys))
  and exists (
    select 1
    from unnest(menu_keys) as k(key)
    where k.key like '/despesas/%'
       or k.key like '/receitas/%'
       or k.key like '/financeiro/%'
  );
