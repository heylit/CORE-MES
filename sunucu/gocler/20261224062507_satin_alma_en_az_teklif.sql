-- Satın alma prosedürü mümkünse en az iki teklif ister; başlangıç değeri 3 olduğu için iki teklifli alım "kural dışı" sayılıyordu.
-- Kullanılan sistemde ayar kendiliğinden değişmez: yalnız hiç talep açılmamış ve ayarı hiç kaydedilmemiş kurulumun değeri 2 olur.
ALTER TABLE satin_alma_ayar ALTER COLUMN en_az_teklif SET DEFAULT 2;
UPDATE satin_alma_ayar SET en_az_teklif = 2
 WHERE en_az_teklif = 3 AND surum = 1 AND NOT EXISTS (SELECT 1 FROM satin_alma_talep);
