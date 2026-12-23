-- Denetçinin yalnız okuyan veritabanı kullanıcısı (ADR 0019 ek 1). Yalnız robotun geçici veritabanında, süper kullanıcıyla,
-- araclar/vt/kurulum.sql'den sonra koşulur; canlı kurulumda yeri yoktur.
--   psql -U postgres -d tmiv2 -v denetci_parola=... -f ekran-testleri/benzetim/denetci/kullanici.sql
\set ON_ERROR_STOP on
SELECT 'CREATE ROLE tmiv2_denetci LOGIN' WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'tmiv2_denetci') \gexec
ALTER ROLE tmiv2_denetci LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'denetci_parola';
ALTER ROLE tmiv2_denetci SET default_transaction_read_only = on;
GRANT pg_read_all_data TO tmiv2_denetci;
SELECT current_database() AS vt \gset
GRANT CONNECT ON DATABASE :"vt" TO tmiv2_denetci;
-- Denetçinin sınavı göç kullanıcısıyla, oturumluk tablolarda koşar; kurulum.sql bu hakkı bilerek vermez.
GRANT TEMPORARY ON DATABASE :"vt" TO tmiv2_goc;
