-- Pedidos do usuário em 07/12/2026:
--   1. Contagens: "Sobras de caixa autorizadas pelo(a) ___ R$: ___" no inventário; o valor é descontado das faltas no
--      resultado final (tela, PDF, e-mail e módulo Inventários). Fica no próprio inventário (jsonb).
--   2. Agenda: eventos marcados como concluídos (ex.: mandar o e-mail) e, toda sexta às 7h, o aviso com o resumo da semana.
--   3. Mapa de Risco → Avaliações: "Analisar com IA" gera o contexto geral das auditorias do período (auditorias,
--      contagens e inventários, medições de tanques, aferições e o mapa). A função analise-ia grava em rm_analises_ia.

-- ── 1. Sobras de caixa autorizadas ────────────────────────────────────────────────────────────────
-- { autorizado_por, valor, lancado_por, em }
ALTER TABLE public.ce_inventarios ADD COLUMN IF NOT EXISTS sobra_caixa jsonb;

-- Só a auditoria lança: a conta da filial não abate as próprias faltas (o valor dela é ignorado; o anterior fica).
CREATE OR REPLACE FUNCTION private.proteger_sobra_caixa()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF (SELECT auth.uid()) IS NOT NULL AND (SELECT private.minha_filial()) IS NOT NULL THEN
    NEW.sobra_caixa := CASE WHEN TG_OP = 'UPDATE' THEN OLD.sobra_caixa ELSE NULL END;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.proteger_sobra_caixa() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS proteger_sobra_caixa ON public.ce_inventarios;
CREATE TRIGGER proteger_sobra_caixa BEFORE INSERT OR UPDATE ON public.ce_inventarios FOR EACH ROW EXECUTE FUNCTION private.proteger_sobra_caixa();

-- ── 2. Agenda: concluído e resumo da semana ───────────────────────────────────────────────────────
ALTER TABLE public.agenda_eventos ADD COLUMN IF NOT EXISTS concluido_em timestamptz;

-- Lembrete do dia (como antes) e, às sextas, o resumo da semana (segunda a domingo) de cada agenda.
CREATE OR REPLACE FUNCTION private.rotina_avisos()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date; ev record; sem record;
BEGIN
  FOR ev IN SELECT * FROM public.agenda_eventos a
    WHERE a.deleted_at IS NULL AND a.concluido_em IS NULL AND hoje BETWEEN a.data AND coalesce(a.data_fim, a.data)
    ORDER BY a.hora_inicio NULLS FIRST
  LOOP
    PERFORM private.avisar(ARRAY[ev.dono], ev.empresa_id, 'agenda_hoje', 'agenda', 'Hoje: ' || coalesce(nullif(ev.titulo, ''), 'evento na agenda'),
      coalesce('Às ' || ev.hora_inicio, 'O dia todo') || CASE WHEN ev.local <> '' THEN ' · ' || ev.local ELSE '' END,
      '/agenda', ev.id || ':' || hoje);
  END LOOP;

  IF extract(isodow FROM hoje) = 5 THEN
    FOR sem IN
      SELECT a.dono, (array_agg(a.empresa_id))[1] AS empresa_id, count(*) AS total, count(*) FILTER (WHERE a.concluido_em IS NOT NULL) AS feitos
      FROM public.agenda_eventos a
      WHERE a.deleted_at IS NULL AND a.data <= hoje + 2 AND coalesce(a.data_fim, a.data) >= hoje - 4
      GROUP BY a.dono
    LOOP
      PERFORM private.avisar(ARRAY[sem.dono], sem.empresa_id, 'agenda_semana', 'agenda', 'Resumo da semana na agenda',
        sem.feitos || ' de ' || sem.total || ' evento(s) concluído(s)'
          || CASE WHEN sem.total > sem.feitos THEN '; ' || (sem.total - sem.feitos) || ' para marcar como concluído.' ELSE '. Tudo em dia!' END,
        '/agenda', 'semana:' || hoje);
    END LOOP;
  END IF;

  DELETE FROM public.notificacoes WHERE (lida_em IS NOT NULL AND lida_em < now() - interval '60 days') OR criada_em < now() - interval '180 days';
END $$;
REVOKE ALL ON FUNCTION private.rotina_avisos() FROM PUBLIC, anon, authenticated;

-- ── 3. Análises com IA do Mapa de Risco ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.rm_analises_ia (
  id text PRIMARY KEY,
  empresa_id uuid NOT NULL DEFAULT private.minha_empresa() REFERENCES public.empresas (id) ON DELETE CASCADE,
  tipo text NOT NULL DEFAULT 'anual' CHECK (tipo IN ('anual', 'semestral', 'trimestral')),
  periodo text NOT NULL,
  status text NOT NULL DEFAULT 'processando' CHECK (status IN ('processando', 'pronta', 'erro')),
  modelo text,
  resultado jsonb,
  dados jsonb NOT NULL,
  erro text,
  usuario uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  usuario_nome text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE INDEX IF NOT EXISTS rm_analises_ia_periodo_idx ON public.rm_analises_ia (empresa_id, periodo, updated_at DESC);

DROP TRIGGER IF EXISTS rm_analises_ia_touch ON public.rm_analises_ia;
CREATE TRIGGER rm_analises_ia_touch BEFORE INSERT OR UPDATE ON public.rm_analises_ia FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();

-- O app só lê (quem tem o Mapa de Risco, só a própria empresa). Quem grava é a função analise-ia (chave de serviço).
ALTER TABLE public.rm_analises_ia ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rm_analises_ia FROM anon, authenticated;
GRANT SELECT ON public.rm_analises_ia TO authenticated;
DROP POLICY IF EXISTS "Modulo riscos le analises" ON public.rm_analises_ia;
CREATE POLICY "Modulo riscos le analises" ON public.rm_analises_ia FOR SELECT TO authenticated USING ((SELECT private.tem_modulo('riscos')));
DROP POLICY IF EXISTS "Empresa isolada" ON public.rm_analises_ia;
CREATE POLICY "Empresa isolada" ON public.rm_analises_ia AS RESTRICTIVE FOR ALL TO authenticated
  USING (empresa_id = (SELECT private.minha_empresa())) WITH CHECK (empresa_id = (SELECT private.minha_empresa()));
DROP POLICY IF EXISTS "Visita so leitura (inserir)" ON public.rm_analises_ia;
DROP POLICY IF EXISTS "Visita so leitura (alterar)" ON public.rm_analises_ia;
DROP POLICY IF EXISTS "Visita so leitura (apagar)" ON public.rm_analises_ia;
CREATE POLICY "Visita so leitura (inserir)" ON public.rm_analises_ia AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (NOT (SELECT private.em_visita()));
CREATE POLICY "Visita so leitura (alterar)" ON public.rm_analises_ia AS RESTRICTIVE FOR UPDATE TO authenticated USING (NOT (SELECT private.em_visita()));
CREATE POLICY "Visita so leitura (apagar)" ON public.rm_analises_ia AS RESTRICTIVE FOR DELETE TO authenticated USING (NOT (SELECT private.em_visita()));

-- Rastreabilidade: quem pediu cada análise fica no registro de ações.
DROP TRIGGER IF EXISTS rm_analises_ia_auditoria ON public.rm_analises_ia;
CREATE TRIGGER rm_analises_ia_auditoria AFTER INSERT OR UPDATE OR DELETE ON public.rm_analises_ia FOR EACH ROW EXECUTE FUNCTION private.registrar_auditoria();
