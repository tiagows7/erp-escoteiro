-- Período da atividade: data de início já existe (data_atividade).
-- Rode no SQL Editor se a migration 169 ainda não foi aplicada.

alter table public.atividades
  add column if not exists data_fim date,
  add column if not exists hora_inicio time,
  add column if not exists hora_fim time;

comment on column public.atividades.data_atividade is
  'Data de início da atividade.';

comment on column public.atividades.data_fim is
  'Data de fim da atividade. Nula quando a atividade é no mesmo dia.';

comment on column public.atividades.hora_inicio is
  'Hora de início da atividade.';

comment on column public.atividades.hora_fim is
  'Hora de fim da atividade.';

alter table public.atividades
  drop constraint if exists atividades_periodo_chk;

alter table public.atividades
  add constraint atividades_periodo_chk
  check (data_fim is null or data_atividade is null or data_fim >= data_atividade);
