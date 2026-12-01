-- Aviso "Conta excluída" na central de avisos, quando alguém exclui a própria conta (página /excluir-conta).
-- Dispara pelo registro que a função excluir-conta grava na rastreabilidade DEPOIS de apagar o login (e não pela
-- exclusão do perfil, que também acontece quando um convite falha e a conta recém-criada é desfeita).
-- Destinatários: administradores ativos da rede (link para Usuários e permissões) e o dono da plataforma (link para
-- Rastreabilidade, com o nome da rede). Um gatilho com erro nunca barra a gravação (vira WARNING).

CREATE OR REPLACE FUNCTION private.aviso_conta_excluida()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  quem text := coalesce(nullif(trim(NEW.usuario_nome), ''), NEW.usuario_email, 'Uma conta');
  detalhe text := CASE WHEN NEW.usuario_email IS NOT NULL AND coalesce(nullif(trim(NEW.usuario_nome), ''), NEW.usuario_email) <> NEW.usuario_email
                    THEN ' (' || NEW.usuario_email || ')' ELSE '' END
                  || CASE WHEN NEW.filial IS NOT NULL THEN ', acesso da filial ' || NEW.filial ELSE '' END;
  dono uuid;
  rede text;
BEGIN
  SELECT u.id INTO dono FROM auth.users u
  WHERE lower(u.email) = 'mauriciotestesdev@gmail.com' AND u.email_confirmed_at IS NOT NULL; -- mesmo e-mail de private.dono_plataforma()

  IF NEW.empresa_id IS NOT NULL THEN
    PERFORM private.avisar(array_remove(private.admins_de(NEW.empresa_id, NULL), dono), NEW.empresa_id, 'conta_excluida', NULL,
      'Conta excluída', quem || detalhe || ' excluiu a própria conta. Os registros feitos por ela continuam na rede.',
      '/usuarios', NEW.user_id::text);
    SELECT e.nome INTO rede FROM public.empresas e WHERE e.id = NEW.empresa_id;
  END IF;

  IF dono IS NOT NULL THEN
    PERFORM private.avisar(ARRAY[dono], NEW.empresa_id, 'conta_excluida', NULL,
      'Conta excluída', quem || detalhe || ' excluiu a própria conta' || coalesce(' na rede ' || rede, ' (sem rede)') || '.',
      '/rastro', NEW.user_id::text, false);
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'aviso_conta_excluida: %', SQLERRM; RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.aviso_conta_excluida() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS aviso_conta_excluida ON public.auditoria_log;
CREATE TRIGGER aviso_conta_excluida AFTER INSERT ON public.auditoria_log FOR EACH ROW
  WHEN (NEW.tabela = 'funcao:excluir-conta' AND NEW.acao = 'excluiu a própria conta')
  EXECUTE FUNCTION private.aviso_conta_excluida();
