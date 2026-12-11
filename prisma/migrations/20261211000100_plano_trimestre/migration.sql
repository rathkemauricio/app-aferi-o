-- Pedido do usuário em 11/12/2026: montagem do plano de auditoria por trimestre (apresentação "Planejamento de
-- auditoria 2027"), numa aba do Mapa de Risco.
--   - Semana 1 de cada trimestre: cada filial recebe camada (A/B/C, pela classe do Mapa de Risco, com troca à mão e
--     "sobe uma camada"), tipo de visita (combinada ou simples) e porte (grande ou pequena).
--   - Toda filial tem inventário e SGI no trimestre; a camada soma visitas extras (A 3, B 2, C 1).
--   - O auditor marca cada visita num dia de campo (segunda a quinta, sem feriados); a sexta é de fechamento.
-- Uma linha por filial e trimestre ('<ano>T<n>:<filial_id>') e uma linha de parâmetros do trimestre ('<ano>T<n>').

CREATE TABLE IF NOT EXISTS public.rm_plano_trimestre (
  id text NOT NULL,
  empresa_id uuid NOT NULL DEFAULT private.minha_empresa() REFERENCES public.empresas (id) ON DELETE CASCADE,
  ano smallint NOT NULL,
  trimestre smallint NOT NULL CHECK (trimestre BETWEEN 1 AND 4),
  filial_id text,                                   -- nulo = linha de parâmetros do trimestre
  camada_mapa text CHECK (camada_mapa IN ('A', 'B', 'C')),
  camada text CHECK (camada IN ('A', 'B', 'C')),    -- escolhida à mão (nulo = a do Mapa de Risco)
  sobe boolean NOT NULL DEFAULT false,
  motivo text NOT NULL DEFAULT '',
  tipo text NOT NULL DEFAULT 'simples' CHECK (tipo IN ('simples', 'combinada')),
  porte text NOT NULL DEFAULT 'pequena' CHECK (porte IN ('pequena', 'grande')),
  visitas jsonb NOT NULL DEFAULT '[]'::jsonb,       -- [{ id, tipo, data, por, por_nome, feito_em, feito_visto }]
  parametros jsonb,                                 -- só na linha do trimestre
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  PRIMARY KEY (empresa_id, id)
);
CREATE INDEX IF NOT EXISTS rm_plano_trimestre_updated_idx ON public.rm_plano_trimestre (updated_at, id);
CREATE INDEX IF NOT EXISTS rm_plano_trimestre_periodo_idx ON public.rm_plano_trimestre (empresa_id, ano, trimestre);

DROP TRIGGER IF EXISTS rm_plano_trimestre_touch ON public.rm_plano_trimestre;
CREATE TRIGGER rm_plano_trimestre_touch BEFORE INSERT OR UPDATE ON public.rm_plano_trimestre FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();

ALTER TABLE public.rm_plano_trimestre ENABLE ROW LEVEL SECURITY;

-- Quem tem o Mapa de Risco lê e grava (exclusão lógica, por UPDATE).
DROP POLICY IF EXISTS "Modulo le" ON public.rm_plano_trimestre;
DROP POLICY IF EXISTS "Modulo insere" ON public.rm_plano_trimestre;
DROP POLICY IF EXISTS "Modulo altera" ON public.rm_plano_trimestre;
CREATE POLICY "Modulo le" ON public.rm_plano_trimestre FOR SELECT TO authenticated USING ((SELECT private.tem_modulo('riscos')));
CREATE POLICY "Modulo insere" ON public.rm_plano_trimestre FOR INSERT TO authenticated WITH CHECK ((SELECT private.tem_modulo('riscos')));
CREATE POLICY "Modulo altera" ON public.rm_plano_trimestre FOR UPDATE TO authenticated
  USING ((SELECT private.tem_modulo('riscos'))) WITH CHECK ((SELECT private.tem_modulo('riscos')));

-- Cada rede só vê o próprio plano.
DROP POLICY IF EXISTS "Empresa isolada" ON public.rm_plano_trimestre;
CREATE POLICY "Empresa isolada" ON public.rm_plano_trimestre AS RESTRICTIVE FOR ALL TO authenticated
  USING (empresa_id = (SELECT private.minha_empresa())) WITH CHECK (empresa_id = (SELECT private.minha_empresa()));

-- Visita do dono no modo "ver": só leitura.
DROP POLICY IF EXISTS "Visita so leitura (inserir)" ON public.rm_plano_trimestre;
DROP POLICY IF EXISTS "Visita so leitura (alterar)" ON public.rm_plano_trimestre;
DROP POLICY IF EXISTS "Visita so leitura (apagar)" ON public.rm_plano_trimestre;
CREATE POLICY "Visita so leitura (inserir)" ON public.rm_plano_trimestre AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (NOT (SELECT private.em_visita()));
CREATE POLICY "Visita so leitura (alterar)" ON public.rm_plano_trimestre AS RESTRICTIVE FOR UPDATE TO authenticated USING (NOT (SELECT private.em_visita()));
CREATE POLICY "Visita so leitura (apagar)" ON public.rm_plano_trimestre AS RESTRICTIVE FOR DELETE TO authenticated USING (NOT (SELECT private.em_visita()));

-- O plano é da auditoria: a conta de filial não vê (como a Agenda).
DROP POLICY IF EXISTS "Sem acesso da filial" ON public.rm_plano_trimestre;
CREATE POLICY "Sem acesso da filial" ON public.rm_plano_trimestre AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT private.minha_filial()) IS NULL) WITH CHECK ((SELECT private.minha_filial()) IS NULL);

-- Rastreabilidade.
DROP TRIGGER IF EXISTS rm_plano_trimestre_auditoria ON public.rm_plano_trimestre;
CREATE TRIGGER rm_plano_trimestre_auditoria AFTER INSERT OR UPDATE OR DELETE ON public.rm_plano_trimestre FOR EACH ROW EXECUTE FUNCTION private.registrar_auditoria();
