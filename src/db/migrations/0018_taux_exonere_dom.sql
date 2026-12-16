-- Taux « Exonéré » (art. 295-1-5° du CGI) pour les entreprises de Guadeloupe, Martinique et La Réunion
-- qui n'ont pas encore de taux exonéré. Les autres taux ne changent pas.
INSERT INTO "tax_rates" ("org_id", "label", "rate_bp", "kind", "mention", "requires_attestation", "is_default", "position", "active")
SELECT o."id", 'Exonéré (matériel, art. 295 du CGI)', 0, 'exonere', 'Exonération de TVA, article 295-1-5° du CGI', false, false,
  COALESCE((SELECT max(t."position") FROM "tax_rates" t WHERE t."org_id" = o."id"), 0) + 1, true
FROM "organizations" o
WHERE o."timezone" IN ('America/Guadeloupe', 'America/Martinique', 'Indian/Reunion')
  AND EXISTS (SELECT 1 FROM "tax_rates" t WHERE t."org_id" = o."id")
  AND NOT EXISTS (SELECT 1 FROM "tax_rates" t WHERE t."org_id" = o."id" AND t."kind" = 'exonere' AND t."deleted_at" IS NULL);
