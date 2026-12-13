-- 4455 (karar 19:15Z a): Onaylar ve Vekaletler ayrı sayfadır. Bir kerelik ekleme: onay işlemi, satın alma ayarı ya da rol yönetimi
-- taşıyan her role sayfa işlemi verilir. Sayfa işlemi veri vermez; uçlar kişinin kendi satırlarını döner. Var olan satıra dokunulmaz;
-- yönetici bayraklı rol kayıtlı her işlemi satırsız alır. Sonradan Sistem Yetkileri'nden açılır ve kapanır.
INSERT INTO rol_islemi (rol_id, islem)
SELECT DISTINCT ri.rol_id, 'sayfa.onaylar'
  FROM rol_islemi ri
 WHERE ri.islem IN (
   'satin-alma.onayla', 'malzemeler.onayla', 'siparisler.onayla', 'siparisler.iskonto-onayla', 'siparisler.termin-onayla', 'ik.izin-onay',
   'projeler.gorev-kontrol', 'plan.canliya-al', 'rota.onayla', 'formlar.onayla', 'kalite-merkezi.onayla', 'finans.onay', 'stok.sayim-onayla',
   'satin-alma.ayar', 'kisiler.rol-yonet')
ON CONFLICT (rol_id, islem) DO NOTHING;
