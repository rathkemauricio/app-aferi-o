-- Contas de filial, nova regra (pedido de 07/12/2026):
-- 1. Uma filial pode ter várias contas (ex.: um e-mail da pista e um da conveniência). Cada conta tem uma categoria
--    (profiles.filial_setor: 'pista' | 'conveniencia') que só identifica quem fez o quê; todas veem o que as outras fazem,
--    porque as políticas filtram pela filial (private.minha_filial()), não pela conta.
-- 2. O administrador escolhe os módulos de cada conta de filial (como faz com as contas da auditoria). Em qualquer
--    módulo, a conta de filial só vê os dados da própria filial e LANÇA (medições, aferições, auditorias, coletas
--    de tempos, tarefas do Mapa de Risco). Os CADASTROS (tanques, tabelas de arqueação, bombas e bicos, croqui,
--    modelos de auditoria, unidades do Mapa de Risco, inventários do ERP) ficam só com a auditoria: a filial lê.
-- 3. Continuam fora da conta de filial: Agenda (visitas da auditoria) e as análises de IA da rede (rm_analises_ia).
-- As contagens (ce_*) seguem a regra de 20261119000400: a filial vê só as que a filial abriu.

-- =====================================================================
-- 1. Categoria da conta de filial
-- =====================================================================
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS filial_setor text;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_filial_setor_check') THEN
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_filial_setor_check CHECK (filial_setor IS NULL OR filial_setor IN ('pista', 'conveniencia'));
  END IF;
END $$;

-- A conta não troca de empresa, de filial nem de categoria sozinha (só o servidor, pelos convites).
CREATE OR REPLACE FUNCTION private.proteger_empresa_do_perfil()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF (NEW.empresa_id IS DISTINCT FROM OLD.empresa_id OR NEW.filial_id IS DISTINCT FROM OLD.filial_id
      OR NEW.filial_setor IS DISTINCT FROM OLD.filial_setor) AND (SELECT auth.uid()) IS NOT NULL THEN
    RAISE EXCEPTION 'A empresa e a filial da conta só mudam por convite.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

-- =====================================================================
-- 2. Módulos da conta de filial: os marcados pelo administrador (antes: só Contagens)
-- =====================================================================
CREATE OR REPLACE FUNCTION private.tem_modulo(modulo text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p JOIN public.empresas e ON e.id = (SELECT private.minha_empresa())
    WHERE p.user_id = (SELECT auth.uid()) AND modulo = ANY (e.modulos)
      AND (p.filial_id IS NULL OR (p.ativo AND modulo <> 'agenda' AND modulo = ANY (p.modulos)))
      AND ((SELECT private.is_nevoeiro_admin()) OR (p.ativo AND modulo = ANY (p.modulos)))
  );
$$;

-- =====================================================================
-- 3. Dados dos módulos: a conta de filial só enxerga a própria filial
-- =====================================================================
-- Tira o bloqueio total antigo das tabelas que agora a filial pode usar (Agenda e IA da rede continuam bloqueadas).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'aud_auditorias', 'aud_modelos', 'filial_docs', 'inv_categorias', 'inv_inventarios', 'rm_atividades', 'rm_pontuacoes',
    'rm_unidades', 'rm_visitas', 'service_records', 'tm_analises_ia', 'tm_atendimentos', 'tm_coletas', 'tm_filiais_status',
    'tm_plano', 'tq_medicoes', 'tq_tabelas', 'tq_tanques'
  ] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS "Sem acesso da filial" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Filial so a propria" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Filial nao insere" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Filial nao altera" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Filial nao exclui" ON public.%I', t);
    END IF;
  END LOOP;
END $$;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['agenda_eventos', 'rm_analises_ia'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS "Sem acesso da filial" ON public.%I', t);
      EXECUTE format('CREATE POLICY "Sem acesso da filial" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT private.minha_filial()) IS NULL) WITH CHECK ((SELECT private.minha_filial()) IS NULL)', t);
    END IF;
  END LOOP;
END $$;

-- Condição "é da minha filial" de cada tabela.
DO $$
DECLARE
  r record;
  -- tabela, condição, pode gravar (lançamento) ou só ler (cadastro)
  regras CONSTANT text[][] := ARRAY[
    -- Lançamentos: a filial lê e grava os da própria filial.
    ARRAY['tq_medicoes',       'filial_id = (SELECT private.minha_filial())', 'grava'],
    ARRAY['service_records',   '(payload->''value''->>''branchId'') = (SELECT private.minha_filial())', 'grava'],
    ARRAY['aud_auditorias',    'filial_id = (SELECT private.minha_filial())', 'grava'],
    ARRAY['tm_coletas',        'filial_id = (SELECT private.minha_filial())', 'grava'],
    ARRAY['tm_atendimentos',   'coleta_id IN (SELECT c.id FROM public.tm_coletas c WHERE c.filial_id = (SELECT private.minha_filial()))', 'grava'],
    ARRAY['tm_plano',          'filial_id = (SELECT private.minha_filial())', 'grava'],
    ARRAY['tm_filiais_status', 'id = (SELECT private.minha_filial())', 'grava'],
    ARRAY['rm_atividades',     'unidade_id IN (SELECT u.id FROM public.rm_unidades u WHERE u.filial_id = (SELECT private.minha_filial()))', 'grava'],
    -- Cadastros e resultados da auditoria: a filial só lê os da própria filial.
    ARRAY['tq_tanques',        'filial_id = (SELECT private.minha_filial())', 'le'],
    ARRAY['tq_tabelas',        'filial_id = (SELECT private.minha_filial())', 'le'],
    ARRAY['filial_docs',       'filial_id = (SELECT private.minha_filial())', 'le'],
    ARRAY['rm_unidades',       'filial_id = (SELECT private.minha_filial())', 'le'],
    ARRAY['rm_visitas',        'unidade_id IN (SELECT u.id FROM public.rm_unidades u WHERE u.filial_id = (SELECT private.minha_filial()))', 'le'],
    ARRAY['rm_pontuacoes',     'unidade_id IN (SELECT u.id FROM public.rm_unidades u WHERE u.filial_id = (SELECT private.minha_filial()))', 'le'],
    ARRAY['tm_analises_ia',    'filial_id = (SELECT private.minha_filial())', 'le'],
    ARRAY['inv_inventarios',   'filial_id = (SELECT private.minha_filial())', 'le'],
    ARRAY['inv_categorias',    'cau_id IN (SELECT i.cau_id FROM public.inv_inventarios i WHERE i.filial_id = (SELECT private.minha_filial()))', 'le'],
    -- Modelos de checklist da auditoria: são da rede (sem filial); a filial lê todos para lançar a auditoria.
    ARRAY['aud_modelos',       'true', 'le']
  ];
  i int;
BEGIN
  FOR i IN 1 .. array_length(regras, 1) LOOP
    IF to_regclass('public.' || regras[i][1]) IS NULL THEN CONTINUE; END IF;
    IF regras[i][3] = 'grava' THEN
      EXECUTE format('CREATE POLICY "Filial so a propria" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT private.minha_filial()) IS NULL OR (%s)) WITH CHECK ((SELECT private.minha_filial()) IS NULL OR (%s))',
        regras[i][1], regras[i][2], regras[i][2]);
    ELSE
      EXECUTE format('CREATE POLICY "Filial so a propria" ON public.%I AS RESTRICTIVE FOR SELECT TO authenticated USING ((SELECT private.minha_filial()) IS NULL OR (%s))', regras[i][1], regras[i][2]);
      EXECUTE format('CREATE POLICY "Filial nao insere" ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((SELECT private.minha_filial()) IS NULL)', regras[i][1]);
      EXECUTE format('CREATE POLICY "Filial nao altera" ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated USING ((SELECT private.minha_filial()) IS NULL)', regras[i][1]);
      EXECUTE format('CREATE POLICY "Filial nao exclui" ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated USING ((SELECT private.minha_filial()) IS NULL)', regras[i][1]);
    END IF;
  END LOOP;
END $$;
