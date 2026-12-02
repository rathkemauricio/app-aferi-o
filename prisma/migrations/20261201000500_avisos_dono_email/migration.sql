-- Avisos do dono também por e-mail (função avisos-email): a cada 5 min, se houver aviso do dono ainda sem e-mail com
-- mais de 1 minuto, o banco chama a função, que manda um e-mail só com todos e marca notificacoes.email_em.
-- Segredos no Vault (fora do git; criados uma vez com vault.create_secret):
--   avisos_dono_url    endereço da função (https://<projeto>.supabase.co/functions/v1/avisos-email)
--   avisos_dono_token  o mesmo valor do secret AVISOS_TOKEN da função
-- Sem os segredos, a rotina não faz nada.

ALTER TABLE public.notificacoes ADD COLUMN IF NOT EXISTS email_em timestamptz;

-- Avisos que já existiam não viram e-mail (só os de agora em diante).
UPDATE public.notificacoes SET email_em = now()
WHERE email_em IS NULL AND tipo IN ('dono_cadastro', 'dono_conta_rede', 'dono_rede', 'dono_limite', 'dono_ia_erro', 'conta_excluida');

CREATE INDEX IF NOT EXISTS notificacoes_email_pendente_idx ON public.notificacoes (user_id, criada_em) WHERE email_em IS NULL;

CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE OR REPLACE FUNCTION private.enviar_avisos_dono()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE url text; token text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.notificacoes n
    WHERE n.user_id = private.dono_id() AND n.email_em IS NULL AND n.criada_em < now() - interval '1 minute'
      AND n.tipo IN ('dono_cadastro', 'dono_conta_rede', 'dono_rede', 'dono_limite', 'dono_ia_erro', 'conta_excluida')
  ) THEN RETURN; END IF;
  SELECT s.decrypted_secret INTO url FROM vault.decrypted_secrets s WHERE s.name = 'avisos_dono_url';
  SELECT s.decrypted_secret INTO token FROM vault.decrypted_secrets s WHERE s.name = 'avisos_dono_token';
  IF url IS NULL OR token IS NULL THEN RAISE WARNING 'enviar_avisos_dono: segredos avisos_dono_url/avisos_dono_token ausentes no Vault'; RETURN; END IF;
  PERFORM net.http_post(url := url, body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-avisos-token', token), timeout_milliseconds := 30000);
END $$;
REVOKE ALL ON FUNCTION private.enviar_avisos_dono() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'avisos-dono-email';
  PERFORM cron.schedule('avisos-dono-email', '*/5 * * * *', 'SELECT private.enviar_avisos_dono()');
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'pg_cron indisponível, avisos do dono sem e-mail: %', SQLERRM;
END $$;
