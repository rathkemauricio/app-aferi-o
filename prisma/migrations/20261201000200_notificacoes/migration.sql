-- Central de avisos no app (sino com a lista de avisos, ao vivo pelo Realtime).
-- Os avisos nascem no banco, por gatilhos, quando algo acontece (não dependem de quem fez a ação estar com o app aberto):
--   contas e acesso · agenda (alterações feitas por outros/Google e lembrete do dia) · contagens e inventários ·
--   auditorias · aferições · conferência de estoque de combustíveis.
-- Quem fez a ação não recebe aviso dela. Um gatilho com erro nunca barra a gravação (vira WARNING).
-- Sem a política "Empresa isolada" de propósito (como presenca): cada aviso é de uma conta só (user_id), e o dono da
-- plataforma continua vendo os seus avisos enquanto visita outra rede.

CREATE TABLE IF NOT EXISTS public.notificacoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  empresa_id uuid REFERENCES public.empresas (id) ON DELETE CASCADE,
  tipo text NOT NULL,
  modulo text,
  titulo text NOT NULL,
  corpo text NOT NULL DEFAULT '',
  link text,
  ref_id text,
  criada_em timestamptz NOT NULL DEFAULT now(),
  lida_em timestamptz
);
CREATE INDEX IF NOT EXISTS notificacoes_user_idx ON public.notificacoes (user_id, criada_em DESC);
CREATE INDEX IF NOT EXISTS notificacoes_nao_lidas_idx ON public.notificacoes (user_id) WHERE lida_em IS NULL;

ALTER TABLE public.notificacoes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Avisos le" ON public.notificacoes;
DROP POLICY IF EXISTS "Avisos marca" ON public.notificacoes;
DROP POLICY IF EXISTS "Avisos apaga" ON public.notificacoes;
CREATE POLICY "Avisos le" ON public.notificacoes FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY "Avisos marca" ON public.notificacoes FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY "Avisos apaga" ON public.notificacoes FOR DELETE TO authenticated USING (user_id = (SELECT auth.uid()));
REVOKE ALL ON public.notificacoes FROM anon, authenticated;
GRANT SELECT, DELETE ON public.notificacoes TO authenticated;
GRANT UPDATE (lida_em) ON public.notificacoes TO authenticated; -- só marcar como lida

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notificacoes') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notificacoes;
  END IF;
END $$;

-- ── Ajudantes ──────────────────────────────────────────────────────────────────────────────────────

-- Grava o aviso para cada destinatário, menos quem fez a ação. Não repete o mesmo aviso (tipo + registro) em 10 min:
-- a sincronização regrava os registros.
CREATE OR REPLACE FUNCTION private.avisar(destinos uuid[], p_empresa uuid, p_tipo text, p_modulo text, p_titulo text, p_corpo text, p_link text, p_ref text, p_so_ativos boolean DEFAULT true)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE ator uuid := (SELECT auth.uid());
BEGIN
  INSERT INTO public.notificacoes (user_id, empresa_id, tipo, modulo, titulo, corpo, link, ref_id)
  SELECT d, p_empresa, p_tipo, p_modulo, left(p_titulo, 160), left(coalesce(p_corpo, ''), 400), p_link, p_ref
  FROM (SELECT DISTINCT unnest(destinos) AS d) x
  WHERE d IS NOT NULL AND d IS DISTINCT FROM ator
    AND (NOT p_so_ativos OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = d AND p.ativo))
    AND NOT EXISTS (SELECT 1 FROM public.notificacoes n WHERE n.user_id = d AND n.tipo = p_tipo
                    AND n.ref_id IS NOT DISTINCT FROM p_ref AND n.criada_em > now() - interval '10 minutes');
END $$;

-- Administradores ativos da rede (contas da auditoria), se a rede tem o módulo.
CREATE OR REPLACE FUNCTION private.admins_de(p_empresa uuid, p_modulo text)
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(array_agg(p.user_id), '{}') FROM public.profiles p JOIN public.empresas e ON e.id = p.empresa_id
  WHERE p.empresa_id = p_empresa AND p.ativo AND p.papel = 'admin' AND p.filial_id IS NULL
    AND (p_modulo IS NULL OR p_modulo = ANY (e.modulos));
$$;

CREATE OR REPLACE FUNCTION private.rotulo_filial(p_filial text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((SELECT f.codigo || ' · ' || f.nome FROM public.filiais f WHERE f.id = p_filial), 'filial');
$$;

-- Mesmos nomes de modules/registry.ts.
CREATE OR REPLACE FUNCTION private.nome_modulo(m text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE m WHEN 'afericoes' THEN 'Aferições' WHEN 'tempos' THEN 'Tempos e Movimentos' WHEN 'croqui' THEN 'Croqui'
    WHEN 'auditoria' THEN 'Auditoria' WHEN 'riscos' THEN 'Mapa de Risco' WHEN 'inventarios' THEN 'Inventários'
    WHEN 'agenda' THEN 'Agenda' WHEN 'coleta' THEN 'Contagens' WHEN 'tanques' THEN 'Conferência de Estoque' ELSE m END;
$$;

CREATE OR REPLACE FUNCTION private.num_br(v numeric, casas int DEFAULT 0)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT translate(to_char(round(v, casas), CASE WHEN casas > 0 THEN 'FM999G999G999G990D' || repeat('0', casas) ELSE 'FM999G999G999G990' END), ',.', '.,');
$$;

CREATE OR REPLACE FUNCTION private.data_br(d date)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT to_char(d, 'DD/MM'); $$;

-- ── Contas e acesso ───────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION private.aviso_pedido_acesso()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE rede text;
BEGIN
  SELECT e.nome INTO rede FROM public.empresas e WHERE e.id = NEW.empresa_id;
  IF TG_OP = 'INSERT' AND NEW.status = 'pendente' THEN
    PERFORM private.avisar(private.admins_de(NEW.empresa_id, NULL), NEW.empresa_id, 'conta_pedido', NULL,
      'Pedido de acesso à rede', coalesce(nullif(NEW.nome, ''), NEW.email) || CASE WHEN NEW.nome <> '' THEN ' (' || NEW.email || ')' ELSE '' END
      || ' quer entrar na rede. Aprove e escolha os módulos em Usuários e permissões.', '/usuarios', NEW.id::text);
  ELSIF TG_OP = 'UPDATE' AND OLD.status = 'pendente' AND NEW.status IN ('aceito', 'recusado') THEN
    PERFORM private.avisar(ARRAY[NEW.user_id], NEW.empresa_id, 'conta_pedido_' || NEW.status, NULL,
      CASE NEW.status WHEN 'aceito' THEN 'Seu acesso foi liberado' ELSE 'Pedido de acesso recusado' END,
      CASE NEW.status WHEN 'aceito' THEN 'Você já faz parte da rede ' || coalesce(rede, '') || '.'
        ELSE 'O administrador da rede ' || coalesce(rede, '') || ' recusou o pedido.' END, '/', NEW.id::text, false);
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'aviso_pedido_acesso: %', SQLERRM; RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS avisos ON public.pedidos_acesso;
CREATE TRIGGER avisos AFTER INSERT OR UPDATE OF status ON public.pedidos_acesso FOR EACH ROW EXECUTE FUNCTION private.aviso_pedido_acesso();

CREATE OR REPLACE FUNCTION private.aviso_conta()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE novos text;
BEGIN
  -- conta nova (ou que chegou à rede) aguardando aprovação → administradores
  IF NEW.empresa_id IS NOT NULL AND NOT NEW.ativo AND NEW.filial_id IS NULL AND NEW.papel <> 'admin'
     AND (TG_OP = 'INSERT' OR OLD.empresa_id IS DISTINCT FROM NEW.empresa_id) THEN
    PERFORM private.avisar(private.admins_de(NEW.empresa_id, NULL), NEW.empresa_id, 'conta_pendente', NULL,
      'Conta aguardando aprovação', coalesce(nullif(trim(NEW.nome), ''), NEW.email) || ' entrou e ainda não vê nenhum dado.', '/usuarios', NEW.user_id::text);
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.ativo AND NOT OLD.ativo THEN
      PERFORM private.avisar(ARRAY[NEW.user_id], NEW.empresa_id, 'conta_liberada', NULL, 'Sua conta foi liberada',
        'Os módulos liberados já aparecem no início.', '/', NEW.user_id::text);
    ELSIF OLD.ativo AND NOT NEW.ativo THEN
      PERFORM private.avisar(ARRAY[NEW.user_id], NEW.empresa_id, 'conta_bloqueada', NULL, 'Sua conta foi bloqueada',
        'Fale com o administrador da rede.', '/', NEW.user_id::text, false);
    ELSIF NEW.ativo AND NEW.modulos IS DISTINCT FROM OLD.modulos THEN
      SELECT string_agg(private.nome_modulo(m), ', ') INTO novos
      FROM unnest(coalesce(NEW.modulos, '{}')) m WHERE NOT (m = ANY (coalesce(OLD.modulos, '{}')));
      IF novos IS NOT NULL THEN
        PERFORM private.avisar(ARRAY[NEW.user_id], NEW.empresa_id, 'conta_modulos', NULL, 'Novos módulos liberados', novos, '/', NEW.user_id::text);
      END IF;
    END IF;
    IF NEW.ativo AND NEW.papel = 'admin' AND OLD.papel IS DISTINCT FROM 'admin' THEN
      PERFORM private.avisar(ARRAY[NEW.user_id], NEW.empresa_id, 'conta_admin', NULL, 'Você agora é administrador da rede',
        'Você pode liberar contas e escolher os módulos de cada uma.', '/usuarios', NEW.user_id::text);
    END IF;
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'aviso_conta: %', SQLERRM; RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS avisos ON public.profiles;
CREATE TRIGGER avisos AFTER INSERT OR UPDATE OF ativo, modulos, papel, empresa_id ON public.profiles FOR EACH ROW EXECUTE FUNCTION private.aviso_conta();

-- ── Agenda ────────────────────────────────────────────────────────────────────────────────────────
-- A agenda é de cada um: avisa o dono quando outra pessoa ou o Google Agenda muda um evento dos próximos 14 dias,
-- e todo dia às 7h (Brasília) lembra os eventos do dia.

CREATE OR REPLACE FUNCTION private.aviso_agenda()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date; quando text; titulo text;
BEGIN
  IF NEW.data NOT BETWEEN hoje AND hoje + 14 THEN RETURN NULL; END IF;
  quando := private.data_br(NEW.data) || coalesce(' às ' || NEW.hora_inicio, '') || CASE WHEN NEW.local <> '' THEN ' · ' || NEW.local ELSE '' END;
  IF TG_OP = 'INSERT' AND NEW.deleted_at IS NULL THEN titulo := 'Novo evento na sua agenda';
  ELSIF TG_OP = 'UPDATE' AND NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN titulo := 'Evento cancelado';
  ELSIF TG_OP = 'UPDATE' AND NEW.deleted_at IS NULL AND (NEW.data, NEW.hora_inicio, NEW.titulo, NEW.local) IS DISTINCT FROM (OLD.data, OLD.hora_inicio, OLD.titulo, OLD.local) THEN
    titulo := 'Evento alterado';
  ELSE RETURN NULL;
  END IF;
  PERFORM private.avisar(ARRAY[NEW.dono], NEW.empresa_id, 'agenda', 'agenda', titulo,
    coalesce(nullif(NEW.titulo, ''), 'Sem título') || ' · ' || quando || CASE WHEN NEW.origem = 'google' THEN ' (Google Agenda)' ELSE '' END,
    '/agenda', NEW.id);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'aviso_agenda: %', SQLERRM; RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS avisos ON public.agenda_eventos;
CREATE TRIGGER avisos AFTER INSERT OR UPDATE ON public.agenda_eventos FOR EACH ROW EXECUTE FUNCTION private.aviso_agenda();

-- Lembrete do dia e limpeza dos avisos antigos (lidos há 60 dias ou criados há 180).
CREATE OR REPLACE FUNCTION private.rotina_avisos()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date; ev record;
BEGIN
  FOR ev IN SELECT * FROM public.agenda_eventos a
    WHERE a.deleted_at IS NULL AND hoje BETWEEN a.data AND coalesce(a.data_fim, a.data)
    ORDER BY a.hora_inicio NULLS FIRST
  LOOP
    PERFORM private.avisar(ARRAY[ev.dono], ev.empresa_id, 'agenda_hoje', 'agenda', 'Hoje: ' || coalesce(nullif(ev.titulo, ''), 'evento na agenda'),
      coalesce('Às ' || ev.hora_inicio, 'O dia todo') || CASE WHEN ev.local <> '' THEN ' · ' || ev.local ELSE '' END,
      '/agenda', ev.id || ':' || hoje);
  END LOOP;
  DELETE FROM public.notificacoes WHERE (lida_em IS NOT NULL AND lida_em < now() - interval '60 days') OR criada_em < now() - interval '180 days';
END $$;
REVOKE ALL ON FUNCTION private.rotina_avisos() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_cron;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'avisos-diarios';
  PERFORM cron.schedule('avisos-diarios', '0 10 * * *', 'SELECT private.rotina_avisos()'); -- 10h UTC = 7h em Brasília
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'pg_cron indisponível, sem lembrete diário: %', SQLERRM;
END $$;

-- ── Contagens e inventários ───────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION private.aviso_inventario()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE fil text := private.rotulo_filial(NEW.filial_id); corpo text;
BEGIN
  IF TG_OP = 'INSERT' AND NEW.origem = 'filial' THEN
    PERFORM private.avisar(private.admins_de(NEW.empresa_id, 'coleta'), NEW.empresa_id, 'inventario_aberto', 'coleta',
      'A filial abriu um inventário', fil || coalesce(' · por ' || NEW.criado_por_nome, ''), '/coleta', NEW.id);
  ELSIF TG_OP = 'UPDATE' AND NEW.status = 'encerrado' AND OLD.status <> 'encerrado' THEN
    corpo := fil;
    IF NEW.resumo IS NOT NULL THEN
      corpo := corpo || ' · ' || coalesce(NEW.resumo->>'divergentes', '0') || ' de ' || coalesce(NEW.resumo->>'itens', '0') || ' itens com divergência'
        || coalesce(' · resultado R$ ' || private.num_br((NEW.resumo->>'resultado_rs')::numeric, 2), '');
    END IF;
    PERFORM private.avisar(private.admins_de(NEW.empresa_id, 'coleta') || NEW.criado_por, NEW.empresa_id, 'inventario_encerrado', 'coleta',
      'Inventário encerrado' || CASE WHEN NEW.nome <> '' THEN ': ' || NEW.nome ELSE '' END, corpo, '/coleta', NEW.id);
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'aviso_inventario: %', SQLERRM; RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS avisos ON public.ce_inventarios;
CREATE TRIGGER avisos AFTER INSERT OR UPDATE OF status ON public.ce_inventarios FOR EACH ROW EXECUTE FUNCTION private.aviso_inventario();

CREATE OR REPLACE FUNCTION private.aviso_contagem()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE inv record; tipo text; titulo text; quem text;
BEGIN
  IF NEW.deleted_at IS NOT NULL THEN RETURN NULL; END IF;
  IF NEW.pausada AND NOT OLD.pausada THEN tipo := 'contagem_pausada'; titulo := 'Contagem pausada';
  ELSIF OLD.pausada AND NOT NEW.pausada THEN tipo := 'contagem_retomada'; titulo := 'Contagem retomada';
  ELSIF OLD.rodadas @> '["andamento"]' AND NOT NEW.rodadas @> '["andamento"]' AND NEW.rodadas->>0 = 'finalizada' THEN
    tipo := 'contagem_concluida'; titulo := 'Contagem concluída';
  ELSE RETURN NULL;
  END IF;
  SELECT i.* INTO inv FROM public.ce_inventarios i WHERE i.id = NEW.inventario_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT coalesce(nullif(trim(p.nome), ''), p.email) INTO quem FROM public.profiles p WHERE p.user_id = (SELECT auth.uid());
  PERFORM private.avisar(private.admins_de(inv.empresa_id, 'coleta') || inv.criado_por || NEW.criado_por, inv.empresa_id, tipo, 'coleta',
    titulo || CASE WHEN NEW.nome <> '' THEN ': ' || NEW.nome ELSE '' END,
    private.rotulo_filial(inv.filial_id) || coalesce(' · por ' || quem, ''), '/coleta?abrir=' || NEW.id, NEW.id);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'aviso_contagem: %', SQLERRM; RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS avisos ON public.ce_contagens;
CREATE TRIGGER avisos AFTER UPDATE OF pausada, rodadas ON public.ce_contagens FOR EACH ROW EXECUTE FUNCTION private.aviso_contagem();

-- ── Auditoria ─────────────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION private.aviso_auditoria()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.status = 'concluida' AND NEW.deleted_at IS NULL AND (TG_OP = 'INSERT' OR OLD.status <> 'concluida') THEN
    PERFORM private.avisar(private.admins_de(NEW.empresa_id, 'auditoria') || NEW.criado_por, NEW.empresa_id, 'auditoria_concluida', 'auditoria',
      'Auditoria concluída', private.rotulo_filial(NEW.filial_id) || ' · ' || private.data_br(NEW.data)
      || CASE WHEN NEW.auditores <> '' THEN ' · ' || NEW.auditores ELSE '' END, '/auditoria?abrir=' || NEW.id, NEW.id);
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'aviso_auditoria: %', SQLERRM; RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS avisos ON public.aud_auditorias;
CREATE TRIGGER avisos AFTER INSERT OR UPDATE OF status ON public.aud_auditorias FOR EACH ROW EXECUTE FUNCTION private.aviso_auditoria();

-- ── Aferições (bicos não conformes) ───────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION private.aviso_afericao()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE nc int; feitos int;
BEGIN
  IF NEW.status <> 'done' OR coalesce(NEW.payload->>'kind', '') <> 'audit' OR (TG_OP = 'UPDATE' AND OLD.status = 'done') THEN RETURN NULL; END IF;
  SELECT count(*) FILTER (WHERE r->'checks' ? 'NC'), count(*) INTO nc, feitos
  FROM jsonb_array_elements(coalesce(NEW.payload->'value'->'results', '[]'::jsonb)) r WHERE coalesce((r->>'done')::boolean, false);
  PERFORM private.avisar(private.admins_de(NEW.empresa_id, 'afericoes'), NEW.empresa_id,
    CASE WHEN nc > 0 THEN 'afericao_nc' ELSE 'afericao_concluida' END, 'afericoes',
    CASE WHEN nc > 0 THEN 'Aferição com bicos não conformes' ELSE 'Aferição concluída' END,
    NEW.branch || ' · ' || private.data_br(NEW.service_date) || ' · '
      || CASE WHEN nc > 0 THEN nc || ' de ' || feitos || ' bicos não conformes' ELSE feitos || ' bicos, todos conformes' END,
    '/afericoes', NEW.id);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'aviso_afericao: %', SQLERRM; RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS avisos ON public.service_records;
CREATE TRIGGER avisos AFTER INSERT OR UPDATE OF status ON public.service_records FOR EACH ROW EXECUTE FUNCTION private.aviso_afericao();

-- ── Conferência de estoque de combustíveis (diferença acima de 0,6% da venda) ─────────────────────
-- Mesma conta de modules/tanques/model.ts: resultado = informada + recebimento − (litros medidos + venda).

CREATE OR REPLACE FUNCTION private.aviso_medicao()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE litros numeric; informada numeric; venda numeric; receb numeric; res numeric; pct numeric; corpo text;
BEGIN
  IF NEW.status <> 'finalizada' OR NEW.deleted_at IS NOT NULL OR (TG_OP = 'UPDATE' AND OLD.status = 'finalizada') THEN RETURN NULL; END IF;
  SELECT sum((t->>'litros')::numeric), sum((t->>'informada')::numeric), sum((t->>'venda')::numeric), sum((t->>'recebimento')::numeric)
    INTO litros, informada, venda, receb FROM jsonb_array_elements(coalesce(NEW.tanques, '[]'::jsonb)) t;
  IF jsonb_array_length(coalesce(NEW.combustiveis, '[]'::jsonb)) > 0 THEN
    SELECT sum((c->>'venda')::numeric), sum((c->>'recebimento')::numeric) INTO venda, receb
    FROM jsonb_array_elements(NEW.combustiveis) c;
  END IF;
  res := coalesce(informada, 0) + coalesce(receb, 0) - (coalesce(litros, 0) + coalesce(venda, 0));
  pct := CASE WHEN coalesce(venda, 0) > 0 THEN res / venda * 100 END;
  corpo := private.rotulo_filial(NEW.filial_id) || ' · resultado ' || CASE WHEN res > 0 THEN '+' ELSE '' END || private.num_br(res) || ' L'
    || CASE WHEN res < 0 THEN ' (falta)' WHEN res > 0 THEN ' (sobra)' ELSE '' END
    || coalesce(' · ' || private.num_br(abs(pct), 2) || '% da venda', '');
  PERFORM private.avisar(private.admins_de(NEW.empresa_id, 'tanques') || NEW.responsavel, NEW.empresa_id,
    CASE WHEN abs(coalesce(pct, 0)) > 0.6 THEN 'estoque_diferenca' ELSE 'estoque_finalizado' END, 'tanques',
    CASE WHEN abs(coalesce(pct, 0)) > 0.6 THEN 'Diferença de estoque acima de 0,6%' ELSE 'Conferência de estoque finalizada' END,
    corpo, '/tanques?abrir=' || NEW.id, NEW.id);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'aviso_medicao: %', SQLERRM; RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS avisos ON public.tq_medicoes;
CREATE TRIGGER avisos AFTER INSERT OR UPDATE OF status ON public.tq_medicoes FOR EACH ROW EXECUTE FUNCTION private.aviso_medicao();

REVOKE ALL ON FUNCTION private.avisar(uuid[], uuid, text, text, text, text, text, text, boolean) FROM PUBLIC, anon, authenticated;
