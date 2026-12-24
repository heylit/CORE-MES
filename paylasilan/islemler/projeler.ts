export const PROJELER_ISLEMLERI = [
  'projeler.oku', 'projeler.yaz', 'projeler.gorev-yaz', 'projeler.statu-yaz', 'projeler.statu-ayar',
  // 3269-1 b: kişi kendisine ya da rolüne atanan görevi işler, kendisine ya da rolüne atanan kontrolü onaylar.
  'projeler.gorev-isle', 'projeler.gorev-kontrol',
  // 3269-2 a: görev şablonlarını yazmak ayrı işlemdir.
  'projeler.sablon-yaz',
  // 3396 a: üretim emri için hazırlık projesi kurup hazırlık görevlerini dağıtmak.
  'projeler.hazirlik-dagit',
  // 3845 dilim 3 a: APQP kaydı (aç, seviye, PPAP öğesi) yazmak ile faz kapısı kararı ve PSW ayrı işlemlerdir.
  'projeler.apqp-yaz', 'projeler.apqp-kapi',
  // 3905-1 a: başkasının görevini görmek ayrı işlemdir; yönetici bayrağıyla kendiliğinden gelir, başka role matristen verilir.
  'projeler.gorev-tumu',
  // 4947 madde 25 a: maliyetin kendisini görmeden hedefin harcanan yüzdesini görmek.
  'projeler.maliyet-yuzdesi-oku',
] as const;
