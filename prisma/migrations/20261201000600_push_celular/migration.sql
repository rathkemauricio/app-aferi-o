-- Notificações no celular (push): todo aviso gravado em notificacoes também vai para os celulares da conta.
-- O app registra o token do aparelho (Expo) por registrar_push(); ao sair da conta, remover_push().
-- Gatilho em notificacoes → pg_net chama a função "push" (Expo Push → Firebase → celular).
-- Segredos no Vault (fora do git, criados uma vez): push_url (endereço da função push) e push_token (o mesmo valor do
-- secret PUSH_TOKEN da função). Sem eles, ou sem token de aparelho, nada é enviado.

CREATE TABLE IF NOT EXISTS public.push_tokens (
  token text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  plataforma text NOT NULL DEFAULT 'android',
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_tokens_user_idx ON public.push_tokens (user_id);

-- Só pelas funções abaixo (o mesmo aparelho pode trocar de conta: o token muda de dono).
ALTER TABLE public.push_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.push_tokens FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.registrar_push(p_token text, p_plataforma text DEFAULT 'android')
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE eu uuid := (SELECT auth.uid());
BEGIN
  IF eu IS NULL THEN RAISE EXCEPTION 'Sessão expirada.'; END IF;
  IF p_token IS NULL OR p_token !~ '^ExponentPushToken\[[A-Za-z0-9_-]+\]$' THEN RAISE EXCEPTION 'Token de notificação inválido.'; END IF;
  INSERT INTO public.push_tokens (token, user_id, plataforma, atualizado_em)
  VALUES (p_token, eu, left(coalesce(p_plataforma, 'android'), 20), now())
  ON CONFLICT (token) DO UPDATE SET user_id = EXCLUDED.user_id, plataforma = EXCLUDED.plataforma, atualizado_em = now();
END $$;
REVOKE ALL ON FUNCTION public.registrar_push(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registrar_push(text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.remover_push(p_token text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  DELETE FROM public.push_tokens WHERE token = p_token AND user_id = (SELECT auth.uid());
$$;
REVOKE ALL ON FUNCTION public.remover_push(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remover_push(text) TO authenticated;

CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE OR REPLACE FUNCTION private.push_do_aviso()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE url text; token text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.push_tokens t WHERE t.user_id = NEW.user_id) THEN RETURN NULL; END IF;
  SELECT s.decrypted_secret INTO url FROM vault.decrypted_secrets s WHERE s.name = 'push_url';
  SELECT s.decrypted_secret INTO token FROM vault.decrypted_secrets s WHERE s.name = 'push_token';
  IF url IS NULL OR token IS NULL THEN RETURN NULL; END IF;
  PERFORM net.http_post(url := url, body := jsonb_build_object('id', NEW.id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-token', token), timeout_milliseconds := 15000);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'push_do_aviso: %', SQLERRM; RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.push_do_aviso() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS push ON public.notificacoes;
CREATE TRIGGER push AFTER INSERT ON public.notificacoes FOR EACH ROW EXECUTE FUNCTION private.push_do_aviso();
