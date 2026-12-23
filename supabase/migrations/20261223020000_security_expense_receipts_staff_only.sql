-- Sécurité : le dossier des reçus de dépenses n'accepte plus les envois, les
-- suppressions ni les listes sans être connecté comme personnel d'Echo.
-- (Le dossier reste « public » : un reçu reste lisible par son lien direct.)
alter policy expense_receipts_public_all on storage.objects
  to authenticated
  using (bucket_id = 'expense-receipts' and (select public.is_echo_staff()))
  with check (bucket_id = 'expense-receipts' and (select public.is_echo_staff()));
