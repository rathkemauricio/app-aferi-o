-- Mapa de Risco integrado (01/12/2026): ao finalizar um inventário, a Contagem grava o resumo (eficiência,
-- acurácia e faltas/sobras a custo), que alimenta o critério Produtos das avaliações trimestrais, semestrais e
-- anuais. As versões antigas do app ignoram a coluna (padrão: sem resumo).
ALTER TABLE public.ce_inventarios ADD COLUMN IF NOT EXISTS resumo jsonb;
