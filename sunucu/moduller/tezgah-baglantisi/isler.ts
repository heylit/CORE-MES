import { isBekliyor, isTanimi } from '#cekirdek/zamanlayici.ts';
import { lsv2IstemcisiVer, ortamIstemcisi } from './baglanti.ts';
import { LSV2_BEKLEME_NEDENLERI, lsv2Turu, yeniLsv2Bellegi } from './lsv2-tur.ts';
import { isAcilmadanTuru, yeniIsAcilmadanBellegi } from './is-acilmadan.ts';
import { dogrudanTuru } from './sayim-yazimi.ts';
import { BEKLEME_NEDENLERI, lsv2ListesiOku, yeniTurBellegi, zamanlanmisTur } from './servis.ts';

// İş her zaman koşar; istek ancak "Tezgâh bağlantısı okuması" ayarı açık ve TMIV2_TEZGAH_MTCONNECT_ADRESI varken çıkar.
export const turBellegi = yeniTurBellegi();
// Heidenhain (LSV2) okuması ayrı iştir: kendi ayarı ("Heidenhain okuması") ve makine listesi (Sistem Ayarları, "Heidenhain makineleri") ister.
export const lsv2Bellegi = yeniLsv2Bellegi();
// 4289 D4: bildirilmiş iş açılmadan çalışma olayları (cihaz -> olay anahtarı).
export const isAcilmadanBellegi = yeniIsAcilmadanBellegi();

export const isler = [
  isTanimi({
    ad: 'tezgah-baglantisi-okuma',
    // Zamanlayıcı her saniye uyanır; okuma ancak ayardaki (hatada uzayan) aralık dolunca yapılır.
    aralikMs: 1000,
    txDisi: async (vt) => {
      // Heidenhain listesindeki adlar MTConnect'ten yazılmaz (aynı adda LSV2 kazanır).
      const lsv2Adlari = new Set((await vt.tx(lsv2ListesiOku)).map((m) => m.cihazAdi.toLowerCase()));
      const r = await zamanlanmisTur(vt, { istemci: ortamIstemcisi, saat: () => new Date(), bellek: turBellegi, lsv2Adlari });
      if (r.tur === 'kapali' || r.tur === 'adres-yok') return isBekliyor(BEKLEME_NEDENLERI[r.tur]);
      if (r.tur === 'hata') throw new Error(r.ileti);
      return undefined;
    },
  }),
  isTanimi({
    ad: 'tezgah-baglantisi-lsv2-okuma',
    // Her makine kendi aralığıyla okunur; kapalı makine ötekileri bekletmez, hata sayılmaz (makine kartında uyarı olur).
    aralikMs: 1000,
    txDisi: async (vt) => {
      const r = await lsv2Turu(vt, {
        istemciKur: lsv2IstemcisiVer, saat: () => new Date(), bellek: lsv2Bellegi, ortak: turBellegi,
        mtconnectVar: ortamIstemcisi !== null,
      });
      if (r.tur === 'kapali' || r.tur === 'ayar-yok') return isBekliyor(LSV2_BEKLEME_NEDENLERI[r.tur]);
      return undefined;
    },
  }),
  // 4289 D3: Doğrudan kipte tezgâh sayacının yeni artışı üretim emrine yazılır; okuma turlarından bağımsız, yalnız veritabanından okur.
  // Kip Doğrudan değilken de koşar: imleçleri boşaltır (Risk s2) ve iş açılmadan çalışan tezgâhı bildirir (D4).
  isTanimi({
    ad: 'tezgah-baglantisi-sayim-yazimi',
    aralikMs: 10_000,
    txDisi: async (vt) => {
      const simdi = new Date();
      const r = await dogrudanTuru(vt, simdi);
      // 4289 D4: iş açılmadan çalışan tezgâhın bildirimi aynı turda; kipe bağlı değildir.
      await isAcilmadanTuru(vt, simdi, isAcilmadanBellegi);
      return r === null ? isBekliyor('Sayım yazımı Doğrudan değil ya da tezgâh okuması kapalı.') : undefined;
    },
  }),
];
