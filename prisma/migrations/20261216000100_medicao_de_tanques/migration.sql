-- O módulo "Conferência de Estoque de Combustíveis" passou a se chamar "Medição de Tanques" (pedido de 16/12/2026).
-- Nome do módulo nos avisos (mesmos nomes de modules/registry.ts).
CREATE OR REPLACE FUNCTION private.nome_modulo(m text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE m WHEN 'afericoes' THEN 'Aferições' WHEN 'tempos' THEN 'Tempos e Movimentos' WHEN 'croqui' THEN 'Croqui'
    WHEN 'auditoria' THEN 'Auditoria' WHEN 'riscos' THEN 'Mapa de Risco' WHEN 'inventarios' THEN 'Inventários'
    WHEN 'agenda' THEN 'Agenda' WHEN 'coleta' THEN 'Contagens' WHEN 'tanques' THEN 'Medição de Tanques'
    WHEN 'organograma' THEN 'Organograma' ELSE m END;
$$;

-- Aviso ao finalizar a medição: título com o nome novo (o resto igual a 20261201000200_notificacoes).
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
    CASE WHEN abs(coalesce(pct, 0)) > 0.6 THEN 'Diferença de estoque acima de 0,6%' ELSE 'Medição de tanques finalizada' END,
    corpo, '/tanques?abrir=' || NEW.id, NEW.id);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'aviso_medicao: %', SQLERRM; RETURN NULL;
END $$;
