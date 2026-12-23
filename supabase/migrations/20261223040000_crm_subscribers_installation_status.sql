-- Abonnés CRM : nouveau statut « installation » (sous-compte en cours de montage).
alter table public.crm_subscribers
  drop constraint crm_subscribers_status_check,
  add constraint crm_subscribers_status_check
    check (status in ('installation', 'essai', 'actif', 'en_pause', 'annule'));
