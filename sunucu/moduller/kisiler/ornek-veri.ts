import { randomInt } from 'node:crypto';
import { ornekVeriTanimi } from '#cekirdek/ornek-veri.ts';
import type { Db } from '#cekirdek/db.ts';
import { rastgelePin } from './kurallar.ts';
import { hesapAc, ilkPiniYaz, kisiEkle, yoneticiOlustur } from './servis.ts';
import { onekliKullaniciVarMi, rolNoKodundan } from './sorgular.ts';

// Adlar açıkça uydurmadır; başka modüller örnek kişiyi kullanıcı adıyla bulur (disari.ts kisiNoKullaniciAdindan).
export const ORNEK_ONEKI = 'ornek.';
export const ORNEK_YONETICI = 'ornek.yonetici';

export const ORNEK_KISILER = [
  { kullaniciAdi: 'ornek.mudur', ad: 'Örnek Müdür', sicilNo: 'ORN-002', gorev: 'Fabrika müdürü', rol: 'mudur' },
  { kullaniciAdi: 'ornek.planlama', ad: 'Örnek Planlamacı', sicilNo: 'ORN-003', gorev: 'Üretim planlama', rol: 'planlama_proje' },
  { kullaniciAdi: 'ornek.operator1', ad: 'Örnek Operatör Bir', sicilNo: 'ORN-004', gorev: 'CNC torna operatörü', rol: 'operator' },
  { kullaniciAdi: 'ornek.operator2', ad: 'Örnek Operatör İki', sicilNo: 'ORN-005', gorev: 'CNC freze operatörü', rol: 'operator' },
  { kullaniciAdi: 'ornek.operator3', ad: 'Örnek Operatör Üç', sicilNo: 'ORN-006', gorev: 'CNC torna operatörü', rol: 'operator' },
  { kullaniciAdi: 'ornek.kalite', ad: 'Örnek Kaliteci', sicilNo: 'ORN-007', gorev: 'Kalite kontrol', rol: 'kalite' },
  { kullaniciAdi: 'ornek.satinalma', ad: 'Örnek Satınalmacı', sicilNo: 'ORN-008', gorev: 'Satın alma uzmanı', rol: 'satin_alma' },
  { kullaniciAdi: 'ornek.depo', ad: 'Örnek Depocu', sicilNo: 'ORN-009', gorev: 'Depo sorumlusu', rol: 'depo' },
  { kullaniciAdi: 'ornek.muhasebe', ad: 'Örnek Muhasebeci', sicilNo: 'ORN-010', gorev: 'Muhasebe', rol: 'muhasebe_finans' },
  { kullaniciAdi: 'ornek.ik', ad: 'Örnek İK Uzmanı', sicilNo: 'ORN-011', gorev: 'İnsan kaynakları', rol: 'insan_kaynaklari' },
  { kullaniciAdi: 'ornek.cam', ad: 'Örnek CAM Programcısı', sicilNo: 'ORN-012', gorev: 'CAM programcısı', rol: 'cam' },
  { kullaniciAdi: 'ornek.operator4', ad: 'Örnek Operatör Dört', sicilNo: 'ORN-013', gorev: 'Son kontrol operatörü', rol: 'operator' },
  { kullaniciAdi: 'ornek.vardiya', ad: 'Örnek Vardiya Sorumlusu', sicilNo: 'ORN-014', gorev: 'Vardiya sorumlusu', rol: 'vardiya_sorumlusu' },
  // Planlama ayarcıyı kişinin görevinden okur (tam "Ayarcı"); ayarı olan adım ayarcısız yerleşmez. TMI'de ayarcı rolü yok: tezgâhta çalışır.
  { kullaniciAdi: 'ornek.ayarci1', ad: 'Örnek Ayarcı Bir', sicilNo: 'ORN-015', gorev: 'Ayarcı', rol: 'operator' },
  { kullaniciAdi: 'ornek.ayarci2', ad: 'Örnek Ayarcı İki', sicilNo: 'ORN-016', gorev: 'Ayarcı', rol: 'operator' },
  { kullaniciAdi: 'ornek.satis', ad: 'Örnek Satışçı', sicilNo: 'ORN-017', gorev: 'Satış uzmanı', rol: 'satis' },
  // İzin talebinin ikinci onaycısı ve yedeği; İK personel kartları yoktur, kadro sayılarına girmezler.
  { kullaniciAdi: 'ornek.gmyardimcisi', ad: 'Örnek Genel Müdür Yardımcısı', sicilNo: 'ORN-019', gorev: 'Genel müdür yardımcısı', rol: 'genel_mudur_yardimcisi' },
  { kullaniciAdi: 'ornek.genelmudur', ad: 'Örnek Genel Müdür', sicilNo: 'ORN-020', gorev: 'Genel müdür', rol: 'genel_mudur' },
] as const;

// Terminalde PIN'le giren operatör (3464): canlıdaki gibi PIN'li kişi olsun ki sıfırlama ve giriş testleri onu da görsün.
// PIN verilen kişi parolayla giremez; öteki örnek hesaplar parolayla girmeye devam eder.
export const ORNEK_TERMINAL_KISISI = {
  kullaniciAdi: 'ornek.terminal', ad: 'Örnek Terminal Operatörü', sicilNo: 'ORN-018', gorev: 'CNC operatörü', rol: 'operator',
} as const;

async function rolNo(db: Db, kod: string): Promise<number> {
  const id = await rolNoKodundan(db, kod);
  if (id === null) throw new Error(`Örnek veri: "${kod}" rolü yok (göçler uygulanmış mı?)`);
  return id;
}

export const ornekVeri = ornekVeriTanimi({
  modul: 'kisiler',
  gerekir: [],
  yukluMu: (db) => onekliKullaniciVarMi(db, ORNEK_ONEKI),
  yukle: async (db, baglam) => {
    // Hesapları örnek yönetici açar: bayraklı rolü yalnız bayraklı kişi verebilir, gerçek yöneticiye dokunulmaz.
    const yoneticiParolasi = baglam.parolaUret();
    const yoneticiId = await yoneticiOlustur(db, { ad: 'Örnek Yönetici', kullaniciAdi: ORNEK_YONETICI, parola: yoneticiParolasi });
    baglam.bildir(`${ORNEK_YONETICI}: ${yoneticiParolasi}`);
    for (const k of ORNEK_KISILER) {
      const kisiId = await kisiEkle(db, { ad: k.ad, sicilNo: k.sicilNo, gorev: k.gorev });
      const parola = baglam.parolaUret();
      await hesapAc(db, yoneticiId, kisiId, { kullaniciAdi: k.kullaniciAdi, parola, rolId: await rolNo(db, k.rol) });
      baglam.bildir(`${k.kullaniciAdi}: ${parola}`);
    }
    const t = ORNEK_TERMINAL_KISISI;
    const terminalId = await kisiEkle(db, { ad: t.ad, sicilNo: t.sicilNo, gorev: t.gorev });
    await hesapAc(db, yoneticiId, terminalId, { kullaniciAdi: t.kullaniciAdi, parola: baglam.parolaUret(), rolId: await rolNo(db, t.rol) });
    const pin = rastgelePin(() => randomInt(10));
    await ilkPiniYaz(db, terminalId, pin);
    baglam.bildir(`${t.kullaniciAdi} (PIN): ${pin}`);
  },
});
