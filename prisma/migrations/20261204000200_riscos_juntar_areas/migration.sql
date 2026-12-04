-- Mapa de Risco: as áreas de uma filial avaliadas à parte (ex.: 2 Loja e 2 Pista) viram uma unidade só por filial
-- (pedido do usuário em 04/12/2026; o app deixa de oferecer "Dividir em áreas").
--
-- Para cada filial com mais de uma unidade, ou com uma unidade de área:
--   * a unidade da filial é a de id fixo 'rmu-<filial>' (a mesma que o app usa), sem área;
--   * critérios: o maior entre as unidades (o pior risco); última revisão: a mais recente; próxima visita: a mais
--     próxima; notas mensais de auditoria: a média do mês;
--   * pontuações do mesmo mês viram uma (nota e planos: média; critérios: o maior; observações juntas, com a área);
--   * visitas do mesmo dia viram uma, com as tarefas de todas; atividades passam para a unidade da filial;
--   * as unidades de área ficam excluídas por exclusão lógica (as evidências antigas continuam abrindo: a pasta delas
--     continua sendo de uma unidade da rede).
-- Unidades antigas sem filial gravada são ligadas pelo número do nome ("2 Pista (Santa Cruz)" → filial 2, área Pista),
-- como o app já fazia na tela (lib/util.ts filialPorNumero e modules/riscos/store.ts areaDoNomeAntigo).

DROP TABLE IF EXISTS _rm_unid;
CREATE TEMP TABLE _rm_unid AS
WITH fil AS (
  SELECT f.id, f.empresa_id, substring(f.codigo from '\d+')::numeric AS num_cod, substring(f.nome from '\d+')::numeric AS num_nome
  FROM public.filiais f
  WHERE f.deleted_at IS NULL
)
SELECT
  u.id,
  u.empresa_id,
  CASE
    WHEN u.filial_id IS NOT NULL THEN (SELECT f.id FROM fil f WHERE f.id = u.filial_id AND f.empresa_id = u.empresa_id)
    ELSE coalesce(
      (SELECT f.id FROM fil f WHERE f.empresa_id = u.empresa_id AND f.num_cod = substring(u.nome from '\d+')::numeric ORDER BY f.id LIMIT 1),
      (SELECT f.id FROM fil f WHERE f.empresa_id = u.empresa_id AND f.num_cod IS NULL AND f.num_nome = substring(u.nome from '\d+')::numeric ORDER BY f.id LIMIT 1))
  END AS fid,
  CASE
    WHEN coalesce(u.area, '') <> '' THEN u.area
    WHEN u.filial_id IS NULL THEN trim(regexp_replace(regexp_replace(u.nome, '^\s*\d+\s*', ''), '\s*\([^)]*\)\s*$', ''))
    ELSE ''
  END AS area_ef
FROM public.rm_unidades u
WHERE u.deleted_at IS NULL;

DO $$
DECLARE
  g record;
  f record;
  alvo text;
BEGIN
  FOR g IN
    SELECT empresa_id, fid, array_agg(id) AS ids
    FROM _rm_unid
    WHERE fid IS NOT NULL
    GROUP BY empresa_id, fid
    HAVING count(*) > 1 OR bool_or(area_ef <> '')
  LOOP
    alvo := 'rmu-' || g.fid;
    SELECT * INTO f FROM public.filiais WHERE id = g.fid;

    -- 1. Unidade da filial com os valores de todas.
    INSERT INTO public.rm_unidades AS u (id, nome, filial_id, area, p, c, cx, pe, h, ultima_revisao, proxima_visita, notas, empresa_id, deleted_at)
    SELECT alvo, f.codigo || ' · ' || f.nome, g.fid, '',
      max(x.p), max(x.c), max(x.cx), max(x.pe), max(x.h), max(x.ultima_revisao), min(x.proxima_visita),
      coalesce((
        SELECT jsonb_object_agg(n.k, round(n.media, 1))
        FROM (
          SELECT e.key AS k, avg(e.value::numeric) AS media
          FROM public.rm_unidades y, jsonb_each_text(y.notas) e
          WHERE y.id = ANY (g.ids) AND e.value ~ '^-?\d+(\.\d+)?$'
          GROUP BY e.key
        ) n), '{}'::jsonb),
      g.empresa_id, NULL
    FROM public.rm_unidades x
    WHERE x.id = ANY (g.ids)
    ON CONFLICT (id) DO UPDATE SET
      nome = EXCLUDED.nome, filial_id = EXCLUDED.filial_id, area = '', p = EXCLUDED.p, c = EXCLUDED.c, cx = EXCLUDED.cx,
      pe = EXCLUDED.pe, h = EXCLUDED.h, ultima_revisao = EXCLUDED.ultima_revisao, proxima_visita = EXCLUDED.proxima_visita,
      notas = EXCLUDED.notas, deleted_at = NULL;

    -- 2. Pontuações: uma por mês, na unidade da filial.
    INSERT INTO public.rm_pontuacoes AS pt (id, unidade_id, periodo, nota, p, c, cx, pe, h, planos, obs, empresa_id, deleted_at)
    SELECT alvo || ':' || x.periodo, alvo, x.periodo, round(avg(x.nota), 2),
      max(x.p), max(x.c), max(x.cx), max(x.pe), max(x.h), round(avg(x.planos), 2),
      coalesce(string_agg(CASE WHEN trim(x.obs) = '' THEN NULL WHEN un.area_ef <> '' THEN un.area_ef || ': ' || trim(x.obs) ELSE trim(x.obs) END, ' | ' ORDER BY un.area_ef), ''),
      g.empresa_id, NULL
    FROM public.rm_pontuacoes x
    JOIN _rm_unid un ON un.id = x.unidade_id
    WHERE x.unidade_id = ANY (g.ids) AND x.deleted_at IS NULL
    GROUP BY x.periodo
    ON CONFLICT (id) DO UPDATE SET
      unidade_id = EXCLUDED.unidade_id, nota = EXCLUDED.nota, p = EXCLUDED.p, c = EXCLUDED.c, cx = EXCLUDED.cx, pe = EXCLUDED.pe,
      h = EXCLUDED.h, planos = EXCLUDED.planos, obs = EXCLUDED.obs, deleted_at = NULL;
    UPDATE public.rm_pontuacoes SET deleted_at = now()
    WHERE unidade_id = ANY (g.ids) AND unidade_id <> alvo AND deleted_at IS NULL;

    -- 3. Visitas do mesmo dia: uma só, com as tarefas de todas.
    INSERT INTO public.rm_visitas AS v (id, unidade_id, data, tarefas, empresa_id, deleted_at)
    SELECT alvo || ':' || to_char(d.data, 'YYYY-MM-DD'), alvo, d.data,
      coalesce((
        SELECT jsonb_agg(t.tarefa)
        FROM public.rm_visitas y, jsonb_array_elements(y.tarefas) AS t(tarefa)
        WHERE y.unidade_id = ANY (g.ids) AND y.deleted_at IS NULL AND y.data = d.data), '[]'::jsonb),
      g.empresa_id, NULL
    FROM (SELECT DISTINCT x.data FROM public.rm_visitas x WHERE x.unidade_id = ANY (g.ids) AND x.deleted_at IS NULL) d
    ON CONFLICT (id) DO UPDATE SET unidade_id = EXCLUDED.unidade_id, tarefas = EXCLUDED.tarefas, deleted_at = NULL;
    UPDATE public.rm_visitas SET deleted_at = now()
    WHERE unidade_id = ANY (g.ids) AND unidade_id <> alvo AND deleted_at IS NULL;

    -- 4. Atividades (plano de ação e produtividade): passam para a unidade da filial.
    UPDATE public.rm_atividades SET unidade_id = alvo WHERE unidade_id = ANY (g.ids) AND unidade_id <> alvo;

    -- 5. As unidades de área saem do mapa.
    UPDATE public.rm_unidades SET deleted_at = now() WHERE id = ANY (g.ids) AND id <> alvo AND deleted_at IS NULL;
  END LOOP;
END $$;

DROP TABLE IF EXISTS _rm_unid;
