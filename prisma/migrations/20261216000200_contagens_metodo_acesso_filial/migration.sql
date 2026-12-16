-- Contagens e controle de acesso das filiais (pedido do usuário, 16/12/2026):
-- 1. A filial não abre inventário: abre contagens, cada uma com o próprio PDF de saldos. Por baixo, cada contagem tem um
--    inventário "avulso" só dela, que encerra sozinho quando a contagem termina.
-- 2. Método de coleta: normal (3 contagens) ou único (1 contagem) = tamanho de ce_contagens.rodadas (jsonb, sem coluna).
-- 3. Só o administrador reabre contagens e inventários: a filial (e as demais contas) lança como está.
-- 4. O administrador configura, por filial, o nível de cada módulo (lança e consulta / só consulta) e as funcionalidades
--    dentro dos módulos (filiais.funcoes). O nível "só consulta" também vale aqui no banco.

-- ── 1. Inventário avulso (aberto junto com a contagem) ───────────────────────────────────────────────────────────
ALTER TABLE public.ce_inventarios ADD COLUMN IF NOT EXISTS avulso boolean NOT NULL DEFAULT false;

-- ── 3. Reabrir é só do administrador ─────────────────────────────────────────────────────────────────────────────
-- Administrador da rede (não conta de filial). Sem usuário (servidor/funções com service role) também pode.
CREATE OR REPLACE FUNCTION private.admin_da_rede()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT (SELECT auth.uid()) IS NULL OR ((SELECT private.is_nevoeiro_admin()) AND (SELECT private.minha_filial()) IS NULL);
$$;
REVOKE ALL ON FUNCTION private.admin_da_rede() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.admin_da_rede() TO authenticated;

-- Rodada finalizada que volta a andar (ou contagem concluída que ganha rodada nova) = reabertura: quem não é
-- administrador fica com as rodadas e as reaberturas como estavam (sem erro, para não travar a sincronização).
CREATE OR REPLACE FUNCTION private.reabrir_so_admin_contagem()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  i int;
  n_old int := coalesce(jsonb_array_length(OLD.rodadas), 0);
  concluida boolean := n_old > 0 AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(OLD.rodadas) x WHERE x <> 'finalizada');
  reabriu boolean := false;
BEGIN
  IF (SELECT private.admin_da_rede()) THEN RETURN NEW; END IF;
  FOR i IN 0 .. n_old - 1 LOOP
    IF OLD.rodadas ->> i = 'finalizada' AND (NEW.rodadas ->> i) IS DISTINCT FROM 'finalizada' THEN reabriu := true; END IF;
  END LOOP;
  IF concluida AND EXISTS (SELECT 1 FROM jsonb_array_elements_text(NEW.rodadas) x WHERE x <> 'finalizada') THEN reabriu := true; END IF;
  IF reabriu THEN
    NEW.rodadas := OLD.rodadas;
    NEW.reaberturas := OLD.reaberturas;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.reabrir_so_admin_contagem() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS reabrir_so_admin ON public.ce_contagens;
CREATE TRIGGER reabrir_so_admin BEFORE UPDATE ON public.ce_contagens FOR EACH ROW EXECUTE FUNCTION private.reabrir_so_admin_contagem();

-- Inventário encerrado só volta a abrir pelo administrador.
CREATE OR REPLACE FUNCTION private.reabrir_so_admin_inventario()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF OLD.status = 'encerrado' AND NEW.status <> 'encerrado' AND NOT (SELECT private.admin_da_rede()) THEN
    NEW.status := OLD.status;
    NEW.encerrado_em := OLD.encerrado_em;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.reabrir_so_admin_inventario() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS reabrir_so_admin ON public.ce_inventarios;
CREATE TRIGGER reabrir_so_admin BEFORE UPDATE ON public.ce_inventarios FOR EACH ROW EXECUTE FUNCTION private.reabrir_so_admin_inventario();

-- ── 4. Controle de acesso da filial ──────────────────────────────────────────────────────────────────────────────
-- { "nivel.<modulo>": "lancar" | "consultar", "<modulo>.<funcao>": true | false } (ausente = padrão; ver lib/funcoes.ts).
ALTER TABLE public.filiais ADD COLUMN IF NOT EXISTS funcoes jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Só o administrador muda o controle de acesso (as outras contas gravam a filial sem mexer nele).
CREATE OR REPLACE FUNCTION private.proteger_funcoes_filial()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT (SELECT private.admin_da_rede()) THEN
    NEW.funcoes := CASE WHEN TG_OP = 'UPDATE' THEN OLD.funcoes ELSE '{}'::jsonb END;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.proteger_funcoes_filial() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS proteger_funcoes ON public.filiais;
CREATE TRIGGER proteger_funcoes BEFORE INSERT OR UPDATE ON public.filiais FOR EACH ROW EXECUTE FUNCTION private.proteger_funcoes_filial();

-- A conta logada pode lançar no módulo? (auditoria sempre; filial, se o módulo não estiver em "só consulta")
CREATE OR REPLACE FUNCTION private.filial_lanca(modulo text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT (SELECT private.minha_filial()) IS NULL OR coalesce((
    SELECT f.funcoes ->> ('nivel.' || modulo) FROM public.filiais f WHERE f.id = (SELECT private.minha_filial())
  ), 'lancar') <> 'consultar';
$$;
REVOKE ALL ON FUNCTION private.filial_lanca(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.filial_lanca(text) TO authenticated;

DO $$
DECLARE
  par text[];
  t text;
  m text;
BEGIN
  FOREACH par SLICE 1 IN ARRAY ARRAY[
    ['ce_inventarios', 'coleta'], ['ce_contagens', 'coleta'], ['ce_coletas', 'coleta'],
    ['tq_medicoes', 'tanques'], ['service_records', 'afericoes'], ['aud_auditorias', 'auditoria'],
    ['tm_coletas', 'tempos'], ['tm_atendimentos', 'tempos'], ['tm_plano', 'tempos'], ['tm_filiais_status', 'tempos'],
    ['rm_atividades', 'riscos']
  ] LOOP
    t := par[1]; m := par[2];
    IF to_regclass('public.' || t) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('DROP POLICY IF EXISTS "Filial nivel insere" ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS "Filial nivel altera" ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS "Filial nivel exclui" ON public.%I', t);
    EXECUTE format('CREATE POLICY "Filial nivel insere" ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((SELECT private.filial_lanca(%L)))', t, m);
    EXECUTE format('CREATE POLICY "Filial nivel altera" ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated USING ((SELECT private.filial_lanca(%L))) WITH CHECK ((SELECT private.filial_lanca(%L)))', t, m, m);
    EXECUTE format('CREATE POLICY "Filial nivel exclui" ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated USING ((SELECT private.filial_lanca(%L)))', t, m);
  END LOOP;
END $$;
