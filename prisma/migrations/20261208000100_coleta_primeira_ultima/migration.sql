-- Data e hora da primeira e da última leitura de cada item (pedido de 08/12/2026: "mostrar data e hora da primeira
-- e última coleta de itens"). O app grava a hora do aparelho no momento da leitura (vale também para leituras feitas
-- sem internet e enviadas depois; updated_at é a hora em que o servidor recebeu). A primeira nunca anda para frente.
ALTER TABLE public.ce_coletas ADD COLUMN IF NOT EXISTS primeira_em timestamptz;
ALTER TABLE public.ce_coletas ADD COLUMN IF NOT EXISTS ultima_em timestamptz;

CREATE OR REPLACE FUNCTION private.coleta_primeira_ultima()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.primeira_em := COALESCE(NEW.primeira_em, NEW.ultima_em, now());
  NEW.ultima_em := COALESCE(NEW.ultima_em, now());
  IF TG_OP = 'UPDATE' AND OLD.primeira_em IS NOT NULL AND OLD.primeira_em < NEW.primeira_em THEN
    NEW.primeira_em := OLD.primeira_em;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS ce_coletas_primeira_ultima ON public.ce_coletas;
CREATE TRIGGER ce_coletas_primeira_ultima BEFORE INSERT OR UPDATE ON public.ce_coletas
  FOR EACH ROW EXECUTE FUNCTION private.coleta_primeira_ultima();

-- Leituras antigas: a última = quando o servidor recebeu; a primeira = a hora mais antiga do histórico do item
-- (hist guarda só a hora, mais recente primeiro) no mesmo dia da última, em horário de Brasília.
UPDATE public.ce_coletas c SET
  ultima_em = c.updated_at,
  primeira_em = COALESCE((
    SELECT ((c.updated_at AT TIME ZONE 'America/Sao_Paulo')::date + (c.hist -> -1 ->> 0)::time) AT TIME ZONE 'America/Sao_Paulo'
    WHERE jsonb_typeof(c.hist) = 'array' AND jsonb_array_length(c.hist) > 0
      AND (c.hist -> -1 ->> 0) ~ '^\d{2}:\d{2}(:\d{2})?$'
      AND (c.hist -> -1 ->> 0)::time <= (c.updated_at AT TIME ZONE 'America/Sao_Paulo')::time
  ), c.updated_at)
WHERE c.primeira_em IS NULL;
