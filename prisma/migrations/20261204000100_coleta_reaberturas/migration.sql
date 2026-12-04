-- Coleta: rodadas reabertas depois de finalizadas ([{ rodada, em, por }]): qual rodada, quando e quem reabriu.
-- Aparece na contagem e no relatório do inventário.
ALTER TABLE public.ce_contagens ADD COLUMN IF NOT EXISTS reaberturas jsonb NOT NULL DEFAULT '[]'::jsonb;
