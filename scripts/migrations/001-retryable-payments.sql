ALTER TABLE payments
  DROP INDEX rent_id,
  ADD COLUMN created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  ADD INDEX payments_rent_created (rent_id, created_at);
