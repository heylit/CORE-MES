// Değişiklik defterinin (Denetim Kaydı) tablo ve sütun adlarının ekrandaki karşılığı. Deftere yazan her tablonun burada adı vardır
// (sunucu/moduller/denetim/adlar.test.ts denetler); karşılığı girilmemiş sütun okunur biçimde kendi adıyla görünür.
export const DENETIM_TABLO_ADLARI: Readonly<Record<string, string>> = {
  atolye_goz_kalemi: 'Raf gözü kalemi', atolye_raf: 'Atölye rafı',
  ayar: 'Sistem ayarı',
  finans_siparis_odemesi: 'Sipariş ödemesi', finans_tedarikci_alacagi: 'Tedarikçi alacağı',
  formlar_ayar: 'Form ayarı', formlar_kategori: 'Form kategorisi', formlar_kayit: 'Form kaydı', formlar_sablon: 'Form şablonu',
  is_merkezi: 'İş merkezi', istasyon: 'İstasyon', makine: 'Makine',
  istasyonlar_aparat_kapasitesi: 'Aparat kapasitesi', istasyonlar_aparat_kesintisi: 'Aparat kesintisi',
  istasyonlar_kisi_tezgah_siniri: 'Kişi tezgâh sınırı', istasyonlar_makine_durumu: 'Makine durumu', istasyonlar_plan_ayari: 'İstasyon plan ayarı',
  kisi: 'Kişi kartı', kisi_is_merkezi: 'Kişi iş merkezi', kisi_islemi: 'Kişi yetkisi', kisi_rolu: 'Kişi rolü', rol: 'Rol', rol_islemi: 'Rol yetkisi',
  malzeme_katalog_karti: 'Malzeme kartı', malzeme_alternatif_kosulu: 'Alternatif malzeme koşulu', malzeme_alternatif_onayi: 'Alternatif malzeme onayı',
  malzeme_alternatif_seti: 'Alternatif malzeme seti', malzeme_alternatif_seti_niteligi: 'Alternatif set niteliği',
  malzeme_ortak_alternatif_karti: 'Ortak alternatif kartı', malzeme_ortak_alternatif_karti_niteligi: 'Ortak alternatif niteliği',
  malzeme_secili_alternatif: 'Seçili alternatif malzeme',
  musteri_tedarikci_firma: 'Firma', musteri_tedarikci_adres: 'Firma adresi', musteri_tedarikci_firma_faaliyet_turu: 'Firma faaliyet türü',
  musteri_tedarikci_firma_kategorisi: 'Firma kategorisi', musteri_tedarikci_firma_sektoru: 'Firma sektörü',
  rota_adimi: 'Rota adımı', rota_revizyonu: 'Rota revizyonu', rota_tanimi: 'Rota', rota_tanimi_turu: 'Rotanın emir türü',
  satin_alma_siparis: 'Satın alma siparişi', satin_alma_siparis_satiri: 'Satın alma sipariş satırı',
  satin_alma_tedarik_termini: 'Tedarik termini', satin_alma_teklif_istek_formu: 'Teklif talep formu metni',
  siparisler_siparis: 'Müşteri siparişi', siparisler_siparis_satiri: 'Sipariş satırı', siparisler_siparis_satiri_parti: 'Sipariş satırı partisi',
  siparisler_siparis_birimi: 'Sipariş birimi', siparisler_odeme_secenegi: 'Ödeme seçeneği',
  siparisler_rfq: 'Müşteri teklif talebi (RFQ)', siparisler_rfq_kalemi: 'RFQ kalemi', siparisler_rfq_degerlendirme: 'RFQ ön teknik değerlendirme',
  siparisler_rfq_form_sablonu: 'RFQ form metni', siparisler_teklif_formu_kurum: 'Teklif formu kurum bilgisi', siparisler_teklif_formu_sablonu: 'Teklif formu şablonu',
  stok_bakiye: 'Stok bakiyesi', stok_konum: 'Stok konumu', stok_malzeme_ayari: 'Malzeme stok ayarı', stok_parti_son_kullanma: 'Partinin son kullanma tarihi',
  uretim_emri: 'Üretim emri', uretim_emirleri_is_emri: 'İş emri',
  vardiya: 'Vardiya', vardiya_departman: 'Bölüm vardiyası', vardiya_fazla_mesai: 'Fazla mesai', vardiya_fazla_mesai_kisi: 'Fazla mesai kişisi',
  vardiya_gunu: 'Vardiya günü', vardiya_ileri_degisiklik: 'Bekleyen vardiya değişikliği', vardiya_kisi: 'Kişi vardiyası', vardiya_matrisi: 'İş merkezi vardiyası', vardiya_molasi: 'Vardiya molası',
  vardiya_planli_durus: 'Planlı duruş', vardiya_takvim_gunu: 'Takvim günü', vardiya_varsayilani: 'Varsayılan vardiya',
};

// Aynı sütun adının o tabloda başka anlamı varsa "tablo.sutun" yazılır; ötekiler bütün tablolarda ortaktır.
const ALAN_ADLARI: Readonly<Record<string, string>> = {
  acan_id: 'Açan', acan_kisi_id: 'Açan', acik_sorular: 'Açık sorular', aciklama: 'Açıklama', aciklama_1: 'Açıklama 1', aciklama_2: 'Açıklama 2',
  aciklama_3: 'Açıklama 3', acilis_kaynagi: 'Nereden açıldığı', acilis_sayfasi: 'Açılış sayfası', acilma: 'Açılma zamanı', ad: 'Ad', adet: 'Adet',
  adres: 'Adres', aktif: 'Aktif', aktif_oldu: 'Aktif oldu', alis_birimi: 'Alış birimi', alis_katsayisi: 'Alış katsayısı', alt: 'Alt sınır',
  alt_etiket: 'Alt etiket', alt_tur: 'Alt tür', alternatif_malzeme_no: 'Alternatif malzeme', ambalaj_adet: 'Ambalaj adedi',
  ambalaj_genislik_cm: 'Ambalaj genişliği (cm)', ambalaj_olcu: 'Ambalaj ölçüsü', ambalaj_tur: 'Ambalaj türü', ambalaj_uzunluk_cm: 'Ambalaj uzunluğu (cm)',
  ambalaj_yukseklik_cm: 'Ambalaj yüksekliği (cm)', ana_kart_no: 'Ana kart', ana_no: 'Ana malzeme', anahtar: 'Ayar', alternatif_no: 'Alternatif malzeme',
  aparat_karti_id: 'Aparat', arsiv: 'Arşivlendi', arsiv_an: 'Arşivlenme zamanı', arsivleyen_id: 'Arşivleyen', atolye_alan_id: 'Atölye alanı',
  atolye_goz_id: 'Atölye gözü', ayar: 'Ayar', ayar_dk: 'Ayar (dk)', ayar_suresi_dk: 'Ayar süresi (dk)', bagimlilik: 'Bağımlılık',
  baglam_ad: 'Bağlı kayıt', baglam_id: 'Bağlı kayıt no', baglam_tur: 'Bağlı kayıt türü', baglanti_adresi: 'Bağlantı adresi', baglanti_turu: 'Bağlantı türü',
  baslama: 'Başlama', baslangic: 'Başlangıç', baslangic_rol_id: 'Kopyalandığı rol', baslik: 'Başlık', bekleme_dk: 'Bekleme (dk)', bekleme_notu: 'Bekleme notu',
  beklenen_teslim: 'Beklenen teslim', benzersiz_anahtar: 'Benzersizlik anahtarı', besledigi_dugum: 'Beslediği düğüm', besledigi_emir_id: 'Beslediği emir',
  birim: 'Birim', birim_agirlik_kg: 'Birim ağırlık (kg)', birim_carpani: 'Birim çarpanı', birim_fiyat: 'Birim fiyat', birim_fiyati: 'Sipariş birimi fiyatı',
  birim_katsayisi: 'Birim katsayısı', birim_miktari: 'Sipariş birimi miktarı', birim_sure_dk: 'Birim süre (dk)', birlesme_op_no: 'Birleşme OP no',
  birlestigi_emir_id: 'Birleştiği emir', bitis: 'Bitiş', bolme_genisligi: 'Bölme genişliği', bolme_no: 'Bölme no', bolme_sayisi: 'Bölme sayısı',
  bolunme_sira: 'Bölünme sırası', boylam: 'Boylam', calisma: 'Çalışma', cevaplar: 'Cevaplar', cevrim_dk: 'Çevrim (dk)', cevrimde_parca: 'Çevrimde parça',
  ceza_tavani_orani: 'Ceza tavanı oranı', cikis_konum_id: 'Çıkış konumu', cnc_kutuphane_kimligi: 'CNC kütüphane kaydı', deger: 'Değer',
  degerlendirme_beklenir: 'Değerlendirme beklenir', degerlendirme_notu: 'Değerlendirme notu', degerler: 'Değerler', degisiklik_no: 'Değişiklik no',
  degisim_dk: 'Değişim (dk)', degisim_suresi_dk: 'Değişim süresi (dk)', degisme: 'Değişme zamanı', degistiren_kisi_id: 'Değiştiren', departman_no: 'Bölüm',
  depo_id: 'Depo', derinlik: 'Derinlik', devir_adedi: 'Devir adedi', dil: 'Dil', dolduran_roller: 'Dolduran roller', doluluk: 'Doluluk', donus: 'Dönüş',
  donus_kontrolu: 'Dönüş kontrolü', dort_gozsuz_onay: 'Dört göz olmadan onay', dugum: 'Ürün ağacı düğümü', dugum_malzeme_id: 'Düğüm malzemesi', durum: 'Durum',
  durum_degistiren_id: 'Durumu değiştiren', durum_zamani: 'Durum zamanı', durus_nedeni_id: 'Duruş nedeni', duzelttigi_id: 'Düzelttiği kayıt', e_posta: 'E-posta',
  ek_aciklama: 'Ek açıklama', ek_islem: 'Ek işlem', elle_giris: 'Elle giriş', emir_no: 'Emir no', emir_turu: 'Emir türü', en_cok: 'En çok',
  en_kucuk_parca: 'En küçük parça', enlem: 'Enlem', eski_revizyon_gerekcesi: 'Eski revizyon gerekçesi', fason: 'Fason', fason_firma_id: 'Fason firma',
  fason_firmasiz: 'Fason firması belli değil', fason_notu: 'Fason notu', fason_turu: 'Fason türü', fazla_mesai_id: 'Fazla mesai', fire_payi_yuzde: 'Fire payı (%)',
  firma_id: 'Firma', firma_kodu: 'Firma kodu', form_adi: 'Form', form_metni: 'Form metni', gecikme_ceza_orani: 'Gecikme cezası oranı', genis_onay: 'Geniş onay',
  geometri: 'Geometri', geometri_notu: 'Geometri notu', gereken_tarih: 'Gereken tarih', geri_gonderme_nedeni: 'Geri gönderme nedeni', giris_konum_id: 'Giriş konumu',
  gizlilik_taahhudu: 'Gizlilik taahhüdü', gkk_gerekli: 'Giriş kontrolü gerekli', gkk_kabul_adet: 'Giriş kontrolünde kabul edilen', gonderen_kisi_id: 'Onaya gönderen',
  gonderme: 'Onaya gönderme', gorev: 'Görev', gorunum_kodu: 'Görünüm', goz_derinligi: 'Göz derinliği', goz_genisligi: 'Göz genişliği', goz_id: 'Göz',
  goz_sayisi: 'Göz sayısı', grup_id: 'Grup', gun: 'Gün', guncelleme: 'Güncelleme zamanı', guncelleyen_id: 'Güncelleyen', guncelleyen_kisi_id: 'Güncelleyen',
  gunler: 'Günler', harf: 'Revizyon', hazirlayan_id: 'Hazırlayan', hazirlik_dk: 'Hazırlık (dk)', hesap_turu: 'Hesap türü', hizmet_yonu: 'Hizmet yönü',
  hedef_id: 'Değişen kayıt', ic_not: 'İç not', icerik: 'İçerik', id: 'Kayıt no', il: 'İl', ilce: 'İlçe', ilgili_kisi: 'İlgili kişi', ilk_giris: 'İlk giriş', ilk_gun: 'İlk gün', ilk_parca: 'İlk parça onayı',
  iptal: 'İptal', iptal_eden_kisi_id: 'İptal eden', iptal_etme: 'İptal zamanı', iptal_kisi_id: 'İptal eden', iptal_nedeni: 'İptal nedeni', iptal_zamani: 'İptal zamanı',
  is_emri_id: 'İş emri', is_merkezi_id: 'İş merkezi', islem: 'Yetki', islem_suresi_dk: 'İşlem süresi (dk)', istasyon_id: 'İstasyon', istenen_tarih: 'İstenen tarih',
  kalem_id: 'Talep kalemi', kalite: 'Kalite', kalite_adi: 'Malzeme kalitesi', kalite_durumu: 'Kalite durumu', kalite_notu: 'Kalite notu', kapandi: 'Kapanma zamanı', kapasite_id: 'Aparat kapasitesi',
  kapasite_kaynagi: 'Kapasite kaynağı', kapatan_id: 'Kapatan', kapsam: 'Kapsam', karar: 'Karar', karar_aciklamasi: 'Karar açıklaması', karar_nedeni: 'Karar nedeni', karar_veren_id: 'Karar veren',
  karar_zamani: 'Karar zamanı', karsilama: 'Karşılama', kart_id: 'Ortak alternatif kartı', kat_no: 'Kat no', kat_sayisi: 'Kat sayısı', kat_yukseklikleri: 'Kat yükseklikleri',
  kategori: 'Kategori', kategori_id: 'Kategori', kategori_kodu: 'Kategori', kategori_turu: 'Kategori türü', katsayi: 'Katsayı', kaydeden_kisi_id: 'Kaydeden',
  kaydedildi: 'Kayıt zamanı', kayit: 'Kart bilgisi', kayit_zamani: 'Kayıt zamanı', kaynak: 'Kaynak', kaynak_kimligi: 'Kaynak', kaynak_on_rota_id: 'Kaynak ön rota',
  kaynak_on_rota_surumu: 'Kaynak ön rota sürümü', kaynak_op_no: 'Rotadaki OP no', kaynak_revizyon_id: 'Kaynak revizyon', kaynak_rota_revizyonu_id: 'Rota revizyonu',
  kaynak_sablon_id: 'Kaynak şablon', kdv_orani: 'KDV oranı', kimlik: 'Kart', kip: 'Karşılaştırma', kisaltma: 'Kısaltma', kisi_id: 'Kişi', kisit: 'Kısıt', kod: 'Kod',
  kod_anahtari: 'Kod', kontrol_bekleme_gun: 'Kontrol bekleme (gün)', kontrol_disi: 'Kontrol dışı', kontrol_modeli: 'Kontrol modeli', kontrol_turu: 'Kontrol türü', konu: 'Konu',
  konum_aktif: 'Konum aktif', konum_id: 'Konum', konuma_gelis: 'Konuma geliş', kritik_seviye: 'Kritik seviye', kullanici_adi: 'Kullanıcı adı',
  kullanim_yerleri: 'Kullanım yerleri', logo_baglanacak: 'Logo\'ya bağlanacak', logo_bekletme_durumu: 'Logo bekletme durumu', logo_bekletme_hata: 'Logo bekletme hatası',
  logo_bekletme_istegi: 'Logo bekletme isteği', logo_birim_seti: 'Logo birim seti', logo_cari_kodu: 'Logo cari kodu', logo_crm_kodu: 'Logo CRM kodu', logo_donem: 'Logo dönemi',
  logo_firma: 'Logo firması', logo_gonderim_durumu: 'Logo gönderim durumu', logo_gonderim_zamani: 'Logo gönderim zamanı', logo_guncelleme_durumu: 'Logo güncelleme durumu',
  logo_guncelleme_hata: 'Logo güncelleme hatası', logo_guncelleme_zamani: 'Logo güncelleme zamanı', logo_hata: 'Logo hatası', logo_iptal_durumu: 'Logo iptal durumu',
  logo_iptal_hata: 'Logo iptal hatası', logo_kaldirilan_satir_refleri: 'Logo\'dan kaldırılan satırlar', logo_kapatma_durumu: 'Logo kapatma durumu',
  logo_kapatma_hata: 'Logo kapatma hatası', logo_karsilama_durumu: 'Logo karşılama durumu', logo_karsilama_hata: 'Logo karşılama hatası',
  logo_karsilama_ref: 'Logo karşılama no', logo_kart_turu: 'Logo kart türü', logo_kayit_no: 'Logo kayıt no', logo_pasif_durumu: 'Logo pasif durumu', logo_pasif_hata: 'Logo pasif hatası',
  logo_pasif_kisi_id: 'Logo\'da pasife alan', logo_pasif_zamani: 'Logo pasif zamanı', logo_satir_ref: 'Logo satır no', logodan_alindi: 'Logo\'dan alındı', makine_id: 'Makine',
  makine_kullanimi: 'Makine kullanımı', malzeme: 'Malzeme', malzeme_id: 'Malzeme', malzeme_no: 'Malzeme', malzeme_notu: 'Malzeme notu', malzeme_turu: 'Malzeme türü',
  mamul_no: 'Mamul', marka_model: 'Marka ve model', miktar: 'Miktar', miktar_siniri: 'Miktar sınırı', muayene_suresi_saat: 'Muayene süresi (saat)',
  mukerrer_gerekcesi: 'Benzer kart gerekçesi', musteri_rfq_no: 'Müşterinin RFQ no\'su', musteri_sinifi: 'Müşteri sınıfı', musteri_siparis_no: 'Müşteri sipariş no', neden: 'Neden',
  net_agirlik_kg: 'Net ağırlık (kg)', nitelik: 'Nitelik', no: 'No', notlar: 'Notlar', notu: 'Not', numara_oneki: 'Numara öneki', odeme_kosulu: 'Ödeme koşulu',
  odeme_vadesi_gun: 'Ödeme vadesi (gün)', olcu_aleti_id: 'Ölçü aleti', olusturan_id: 'Oluşturan', olusturma: 'Oluşturma zamanı', olusturuldu: 'Oluşturma zamanı', omur: 'Ömür',
  omur_birimi: 'Ömür birimi', onay_durumu: 'Onay durumu', onay_gerekir: 'Onay gerekir', onay_no: 'Onay no', onay_zamani: 'Onay zamanı', onaya_gonderme: 'Onaya gönderme',
  onaylama: 'Onay zamanı', onaylayan_id: 'Onaylayan', onaylayan_kisi_id: 'Onaylayan', onaylayan_roller: 'Onaylayan roller', onceki_durum: 'Önceki durum',
  onceki_kodlar: 'Önceki kodlar', oncelik: 'Öncelik', onek: 'Önek', oneri: 'Öneri', onerilmez: 'Önerilmez', op_no: 'OP no', operasyon: 'Operasyon', operasyon_id: 'Operasyon',
  operasyon_tipi_id: 'Operasyon tipi', operator_ihtiyaci: 'Operatör ihtiyacı', ortak_kart_id: 'Ortak alternatif kartı', oturumlar_gecersiz_once: 'Oturumların kapatıldığı an',
  ozet: 'Özet', ozluk_cikis_tarihi: 'İşten çıkış tarihi', ozluk_ik: 'Özlük bilgisi İK\'dan', para_birimi: 'Para birimi', parca_ad: 'Parça adı', parca_cizim_belge_id: 'Çizim',
  parca_cizim_revizyon_id: 'Çizim revizyonu', parca_no: 'Parça no', parca_revizyon_kodu: 'Parça revizyonu', parca_revizyonu: 'Parça revizyonu', parola_ozeti: 'Parola',
  parti_id: 'Parti', parti_miktari: 'Parti miktarı', patlatma_id: 'Ürün ağacı açılımı', pay_alt: 'Alt pay', pay_ust: 'Üst pay', pin_belirlenecek: 'PIN belirlenecek',
  pin_ozeti: 'PIN', posta_kodu: 'Posta kodu', proje_id: 'Proje', raf_id: 'Raf', rev_durumu: 'Revizyon durumu', revizyon_id: 'Rota revizyonu', rfq_id: 'RFQ',
  rol_id: 'Rol', rota_bekliyor: 'Rota bekliyor', rota_id: 'Rota', sablon_surumu_id: 'Şablon sürümü', saglam_adet: 'Sağlam adet', salon_id: 'Salon',
  satin_alma_talep_id: 'Satın alma talebi', satin_alma_teklif_id: 'Satın alma teklifi', satir_id: 'Satır', sayim_kaynagi: 'Sayım kaynağı',
  sayim_kaynagi_gecerlilik: 'Sayım kaynağının geçerliliği', sektor_kodu: 'Sektör', seri_no: 'Seri no', set_id: 'Alternatif seti', sicil_no: 'Sicil no',
  sinirli_bitis: 'Sınırlı hesabın bitişi', sinirli_sorumlu_id: 'Sınırlı hesabın sorumlusu', siparis_birimi_id: 'Sipariş birimi', siparis_id: 'Sipariş', siparis_no: 'Sipariş no',
  siparis_parti_id: 'Sipariş partisi', siparis_satiri_id: 'Sipariş satırı', siparis_takvim_id: 'Teslim takvimi satırı', siparis_tarihi: 'Sipariş tarihi', sira: 'Sıra',
  sira_no: 'Sıra no', smartes_id: 'SmartES kaydı', smartes_kodu: 'SmartES kodu', smartes_no: 'SmartES no', son_duz_no: 'Son göz no', son_kullanma: 'Son kullanma tarihi',
  son_sayim: 'Son sayım', son_tarih: 'Son tarih', sorumlu_kisi_id: 'Sorumlu', standart: 'Standart rota', statu_id: 'Statü', stoga_yansiyan: 'Stoğa yansıyan',
  stok_kodu: 'Stok kodu', stok_raf_id: 'Stok rafı', surum: 'Sürüm', takim: 'Takım', takim_notu: 'Takım notu', talep_id: 'Satın alma talebi', talimat_surumu: 'Talimat sürümü',
  tanim: 'Tanım', tarih: 'Tarih', taslak: 'Taslak', tedarikci_firma_id: 'Tedarikçi', tedarikci_notu: 'Tedarikçiye not', tek: 'Kayıt', teklif_id: 'Teklif', tekrar: 'Tekrar',
  tekrar_bitis: 'Tekrarın bitişi', telafi_kaynak_emir_id: 'Telafi ettiği emir', telefon: 'Telefon', temel: 'Temel şablon', temel_birim: 'Temel birim', termin: 'Termin',
  termin_gun: 'Termin (gün)', teslim: 'Teslim tarihi', teslim_bagli: 'Teslim siparişe bağlı', teslim_yeri: 'Teslim yeri', tezgah: 'Tezgâh', tezgah_notu: 'Tezgâh notu', tip: 'Tip',
  toplu_yukleme_id: 'Toplu yükleme', tur: 'Tür', turedigi_surum_id: 'Kopyalandığı sürüm', tutar: 'Tutar', ulke_kodu: 'Ülke', uretim_alani: 'Üretim alanı', uretim_emri_id: 'Üretim emri',
  uretim_kaynagi: 'Üretim kaynağı', uretim_kaynagi_gecerlilik: 'Üretim kaynağının geçerliliği', ust: 'Üst sınır', ust_emir_id: 'Üst emir', ust_kayit: 'Üst kayıt', uyan_sayi: 'Uyan kart sayısı',
  vade: 'Vade', vade_baslangici: 'Vade başlangıcı', vade_gunu: 'Vade günü', vadeli: 'Vadeli', vardiya_id: 'Vardiya', varsayilan: 'Varsayılan',
  varsayilan_ambalaj_olcu: 'Varsayılan ambalaj ölçüsü', varsayilan_ambalaj_tur: 'Varsayılan ambalaj türü', varsayilan_anahtar: 'Varsayılan kart anahtarı',
  varsayilan_konum_id: 'Varsayılan konum', veren_id: 'Veren', vergi_dairesi: 'Vergi dairesi', vergi_no: 'Vergi no', verildi: 'Verilme zamanı', verim_yuzde: 'Verim (%)', x: 'Yatay konum',
  yapilabilirlik: 'Yapılabilirlik', yazan_id: 'Yazan', yazildi: 'Yazılma zamanı', yeniden_ayar: 'Yeniden ayar', yeniden_gerekcesi: 'Yeniden açma gerekçesi', yerlesik: 'Yerleşik rol',
  yillik_adet: 'Yıllık adet', yon: 'Yön', yonetici: 'Yönetici', yontem: 'Yöntem', yukseklik: 'Yükseklik', yururluge_alan_kisi_id: 'Yürürlüğe alan', yururluge_alma: 'Yürürlüğe alma',
  z: 'Dikey konum', zemin_salon_id: 'Salon', zemin_satir: 'Zemin satırı', zemin_sutun: 'Zemin sütunu', zemin_x: 'Zemin yatay konumu', zemin_z: 'Zemin dikey konumu',
  'uretim_emri.calisma': 'Çalışma durumu', 'uretim_emri.baslangic': 'Planlanan başlangıç', 'formlar_sablon.yon': 'Sayfa yönü', 'istasyonlar_kisi_tezgah_siniri.en_cok': 'En çok tezgâh',
  'rota_revizyonu.kaynak_sablon_id': 'Kaynak rota şablonu', 'atolye_raf.donus': 'Dönüş (derece)',
};

const okunur = (ad: string): string => {
  const metin = ad.replaceAll('_', ' ').trim();
  return metin.charAt(0).toLocaleUpperCase('tr') + metin.slice(1);
};

export const denetimTabloAdi = (tablo: string): string => DENETIM_TABLO_ADLARI[tablo] ?? okunur(tablo);

// JSON sütununda alan "sutun.anahtar"dır: sütunun adı yazılır, içindeki anahtar okunur biçimde arkasına gelir.
export function denetimAlanAdi(tablo: string, alan: string): string {
  const [sutun = alan, ...ic] = alan.split('.');
  const ad = ALAN_ADLARI[`${tablo}.${sutun}`] ?? ALAN_ADLARI[sutun] ?? okunur(sutun);
  return ic.length === 0 ? ad : `${ad}: ${okunur(ic.join(' '))}`;
}

export const denetimAlaniAdli = (alan: string): boolean => Object.hasOwn(ALAN_ADLARI, alan);

// Denetim Kaydı'nın modül süzgecindeki hazır küme: yetki, kişi, oturum, ayar ve güvenlik işlemleri.
export const YONETIM_MODULLERI = 'ayarlar,guvenlik,imza-yetkileri,kisiler';
