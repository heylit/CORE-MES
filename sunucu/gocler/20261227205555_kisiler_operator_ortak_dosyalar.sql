-- 5357 a: Ortak Dosyalar sayfası operatör rolünden kalkar; öteki roller, dosyalar ve klasör yetkileri değişmez. Yetkiler ekranından geri verilir.
-- Satır yoksa (ekrandan önceden alınmışsa) göç bir şey silmeden geçer.
DELETE FROM rol_islemi
 WHERE islem = 'sayfa.ortak-dosyalar'
   AND rol_id = (SELECT id FROM rol WHERE kod = 'operator');
