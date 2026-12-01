-- Avisos do dono da plataforma na central de avisos (sino), para acompanhar a plataforma sem abrir cada rede:
--   · Novo cadastro: toda conta criada (cadastro pelo site/app, convite, acesso de filial). Se a conta entra numa rede
--     logo depois (convite), o mesmo aviso ganha o nome da rede em vez de virar um segundo aviso.
--   · Conta entrou numa rede: mais tarde (pedido aceito, convite de conta que já existia).
--   · Nova rede cadastrada: nome, CNPJ, plano e quem cadastrou (não avisa as redes que o próprio dono cria).
--   · Rede usou todas as contas do plano: oportunidade de aumentar o plano (no máximo um aviso por rede a cada 7 dias).
--   · Análise de IA com erro (Tempos e Movimentos): a mensagem do erro, para diagnóstico.
--   · Conta excluída: já existia (20261201000300); passa a usar private.dono_id().
-- As funções do servidor gravam com a chave de serviço (auth.uid() vazio): o aviso não sabe quem fez a ação, por isso
-- as ações do próprio dono são filtradas onde dá (rede criada por ele). Um gatilho com erro nunca barra a gravação.

-- Conta do dono (mesmo e-mail de private.dono_plataforma() e de DONO_EMAIL nas funções).
CREATE OR REPLACE FUNCTION private.dono_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT u.id FROM auth.users u WHERE lower(u.email) = 'mauriciotestesdev@gmail.com' AND u.email_confirmed_at IS NOT NULL LIMIT 1;
$$;
REVOKE ALL ON FUNCTION private.dono_id() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.nome_rede(p_empresa uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((SELECT e.nome FROM public.empresas e WHERE e.id = p_empresa), 'rede');
$$;
REVOKE ALL ON FUNCTION private.nome_rede(uuid) FROM PUBLIC, anon, authenticated;

-- ── Contas: cadastro, entrada numa rede e limite do plano ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION private.aviso_dono_conta()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  dono uuid := private.dono_id();
  quem text := coalesce(nullif(trim(NEW.nome), ''), NEW.email) || CASE WHEN nullif(trim(NEW.nome), '') IS NOT NULL THEN ' (' || NEW.email || ')' ELSE '' END;
  rede text;
  como text;
  usadas int;
  limite int;
BEGIN
  IF dono IS NULL OR NEW.user_id = dono THEN RETURN NULL; END IF;

  IF TG_OP = 'INSERT' THEN
    PERFORM private.avisar(ARRAY[dono], NEW.empresa_id, 'dono_cadastro', NULL, 'Novo cadastro',
      quem || ' criou uma conta' || CASE WHEN NEW.empresa_id IS NOT NULL THEN ' na rede ' || private.nome_rede(NEW.empresa_id) ELSE '' END || '.',
      '/plataforma', NEW.user_id::text, false);

  ELSIF NEW.empresa_id IS NOT NULL AND OLD.empresa_id IS DISTINCT FROM NEW.empresa_id THEN
    -- Quem cadastrou a rede já aparece no aviso "Nova rede cadastrada".
    IF NOT EXISTS (SELECT 1 FROM public.empresas e WHERE e.id = NEW.empresa_id AND e.criado_por = NEW.user_id) THEN
      rede := private.nome_rede(NEW.empresa_id);
      como := CASE WHEN NEW.filial_id IS NOT NULL THEN 'acesso da filial ' || private.rotulo_filial(NEW.filial_id)
                   WHEN NEW.papel = 'admin' THEN 'administrador' ELSE 'usuário' END;
      -- Convite: a conta acabou de nascer e o aviso "Novo cadastro" ainda é recente → completa o mesmo aviso.
      UPDATE public.notificacoes n SET corpo = left(quem || ' criou uma conta na rede ' || rede || ' (' || como || ').', 400), empresa_id = NEW.empresa_id
      WHERE n.user_id = dono AND n.tipo = 'dono_cadastro' AND n.ref_id = NEW.user_id::text AND n.criada_em > now() - interval '10 minutes';
      IF NOT FOUND THEN
        PERFORM private.avisar(ARRAY[dono], NEW.empresa_id, 'dono_conta_rede', NULL, 'Conta entrou numa rede',
          quem || ' agora faz parte da rede ' || rede || ' (' || como || ').', '/plataforma', NEW.user_id::text || ':' || NEW.empresa_id::text, false);
      END IF;
    END IF;
  END IF;

  -- Rede com todas as contas do plano em uso (as contas de filial não ocupam vaga).
  IF NEW.empresa_id IS NOT NULL AND NEW.ativo AND NEW.filial_id IS NULL
     AND (TG_OP = 'INSERT' OR NOT OLD.ativo OR OLD.empresa_id IS DISTINCT FROM NEW.empresa_id) THEN
    SELECT e.limite_contas, e.nome INTO limite, rede FROM public.empresas e WHERE e.id = NEW.empresa_id;
    SELECT count(*) INTO usadas FROM public.profiles p WHERE p.empresa_id = NEW.empresa_id AND p.ativo AND p.filial_id IS NULL;
    IF limite IS NOT NULL AND usadas >= limite AND NOT EXISTS (
      SELECT 1 FROM public.notificacoes n WHERE n.user_id = dono AND n.tipo = 'dono_limite' AND n.ref_id = NEW.empresa_id::text
        AND n.criada_em > now() - interval '7 days') THEN
      PERFORM private.avisar(ARRAY[dono], NEW.empresa_id, 'dono_limite', NULL, 'Rede no limite do plano',
        rede || CASE WHEN limite = 1 THEN ' está usando a única conta do plano.' ELSE ' está usando todas as ' || limite || ' contas do plano.' END || ' Novas contas só entram se o plano aumentar.',
        '/plataforma', NEW.empresa_id::text, false);
    END IF;
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'aviso_dono_conta: %', SQLERRM; RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.aviso_dono_conta() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS avisos_dono ON public.profiles;
CREATE TRIGGER avisos_dono AFTER INSERT OR UPDATE OF empresa_id, ativo ON public.profiles FOR EACH ROW EXECUTE FUNCTION private.aviso_dono_conta();

-- ── Nova rede cadastrada ──────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION private.aviso_dono_rede()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE dono uuid := private.dono_id(); quem text; plano text;
BEGIN
  IF dono IS NULL OR NEW.criado_por IS NOT DISTINCT FROM dono THEN RETURN NULL; END IF;
  SELECT coalesce(nullif(trim(p.nome), '') || ' (' || p.email || ')', p.email) INTO quem FROM public.profiles p WHERE p.user_id = NEW.criado_por;
  SELECT pl.nome INTO plano FROM public.planos pl WHERE pl.id = NEW.plano_id;
  PERFORM private.avisar(ARRAY[dono], NEW.id, 'dono_rede', NULL, 'Nova rede cadastrada',
    NEW.nome || CASE WHEN NEW.documento <> '' THEN ' · CNPJ ' || NEW.documento ELSE '' END
    || CASE WHEN NEW.telefone <> '' THEN ' · ' || NEW.telefone ELSE '' END
    || ' · plano ' || coalesce(plano, NEW.plano_id) || ' (' || NEW.limite_contas || CASE WHEN NEW.limite_contas = 1 THEN ' conta)' ELSE ' contas)' END
    || coalesce('. Cadastrada por ' || quem, '') || '.',
    '/plataforma', NEW.id::text, false);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'aviso_dono_rede: %', SQLERRM; RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.aviso_dono_rede() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS avisos_dono ON public.empresas;
CREATE TRIGGER avisos_dono AFTER INSERT ON public.empresas FOR EACH ROW EXECUTE FUNCTION private.aviso_dono_rede();

-- ── Análise de IA com erro ────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION private.aviso_dono_ia()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE dono uuid := private.dono_id();
BEGIN
  IF dono IS NULL OR NEW.status IS DISTINCT FROM 'erro' OR OLD.status IS NOT DISTINCT FROM 'erro' THEN RETURN NULL; END IF;
  PERFORM private.avisar(ARRAY[dono], NEW.empresa_id, 'dono_ia_erro', 'tempos', 'Análise de IA falhou',
    private.nome_rede(NEW.empresa_id) || ' · ' || private.rotulo_filial(NEW.filial_id)
    || CASE WHEN NEW.usuario_nome <> '' THEN ' · pedida por ' || NEW.usuario_nome ELSE '' END
    || ': ' || coalesce(left(NEW.erro, 220), 'sem mensagem de erro'),
    '/plataforma', NEW.id, false);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'aviso_dono_ia: %', SQLERRM; RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.aviso_dono_ia() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS avisos_dono ON public.tm_analises_ia;
CREATE TRIGGER avisos_dono AFTER UPDATE OF status ON public.tm_analises_ia FOR EACH ROW EXECUTE FUNCTION private.aviso_dono_ia();

-- ── Conta excluída: o mesmo de antes, com private.dono_id() ───────────────────────────────────────
CREATE OR REPLACE FUNCTION private.aviso_conta_excluida()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  quem text := coalesce(nullif(trim(NEW.usuario_nome), ''), NEW.usuario_email, 'Uma conta');
  detalhe text := CASE WHEN NEW.usuario_email IS NOT NULL AND coalesce(nullif(trim(NEW.usuario_nome), ''), NEW.usuario_email) <> NEW.usuario_email
                    THEN ' (' || NEW.usuario_email || ')' ELSE '' END
                  || CASE WHEN NEW.filial IS NOT NULL THEN ', acesso da filial ' || NEW.filial ELSE '' END;
  dono uuid := private.dono_id();
BEGIN
  IF NEW.empresa_id IS NOT NULL THEN
    PERFORM private.avisar(array_remove(private.admins_de(NEW.empresa_id, NULL), dono), NEW.empresa_id, 'conta_excluida', NULL,
      'Conta excluída', quem || detalhe || ' excluiu a própria conta. Os registros feitos por ela continuam na rede.',
      '/usuarios', NEW.user_id::text);
  END IF;
  IF dono IS NOT NULL THEN
    PERFORM private.avisar(ARRAY[dono], NEW.empresa_id, 'conta_excluida', NULL,
      'Conta excluída', quem || detalhe || ' excluiu a própria conta'
      || CASE WHEN NEW.empresa_id IS NOT NULL THEN ' na rede ' || private.nome_rede(NEW.empresa_id) ELSE ' (sem rede)' END || '.',
      '/rastro', NEW.user_id::text, false);
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'aviso_conta_excluida: %', SQLERRM; RETURN NULL;
END $$;
