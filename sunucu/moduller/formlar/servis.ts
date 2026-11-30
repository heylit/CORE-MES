import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, dogrulama, gecersiz } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { sablonIcerigiSemasi } from '#paylasilan/sozlesme/formlar.ts';
import type {
  SablonBilgisi, SablonKaydetVerisi, SablonListesiCevabi, SablonTasarimCevabi, SablonYayinlaVerisi, YayinlanmisSablonCevabi,
} from '#paylasilan/sozlesme/formlar.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { SABLON_YOK, sablonHatalari } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

const KISITLAR = {
  formlar_sablon_kod_tek: { ileti: 'Bu doküman no başka bir şablonda kullanılıyor.', alan: 'bilgi.kod' },
  formlar_sablon_surumu_rev_tek: { ileti: 'Bu revizyon no bu şablonda zaten yayınlanmış.', alan: 'revNo' },
};

// Saklanan içerik uygulamanın yazdığıdır; okurken yine sözleşmeden geçer ki bozuk satır sessizce ekrana gitmesin.
const icerikOku = (ham: unknown) => sablonIcerigiSemasi.parse(ham);

const bilgiSatiri = (b: SablonBilgisi): sorgular.SablonBilgiSatiri => ({
  kod: b.kod, ad: b.ad, kategori: b.kategori, yon: b.yon, dolduranRoller: b.dolduranRoller, onaylayanRoller: b.onaylayanRoller,
});

export async function sablonListesi(db: Db, yalnizYayinda: boolean): Promise<SablonListesiCevabi> {
  const satirlar = await sorgular.sablonlar(db, yalnizYayinda);
  return {
    sablonlar: satirlar.map((s) => ({
      id: s.id, kod: s.kod, ad: s.ad, kategori: s.kategori, durum: s.durum, yon: s.yon, revNo: s.rev_no, revTarihi: s.rev_tarihi,
      guncelleme: s.guncelleme, surum: s.surum,
    })),
  };
}

export async function sablonTasarimi(db: Db, id: number): Promise<SablonTasarimCevabi> {
  const s = await sorgular.sablon(db, id);
  if (s === null) throw bulunamadi(SABLON_YOK);
  const revler = await sorgular.revizyonlar(db, id);
  const adlar = await kisiAdlari(db, revler.map((r) => r.yayinlayan_id));
  return {
    id: s.id,
    bilgi: { kod: s.kod, ad: s.ad, kategori: s.kategori, yon: s.yon, dolduranRoller: s.dolduran_roller, onaylayanRoller: s.onaylayan_roller },
    durum: s.durum,
    icerik: icerikOku(s.taslak),
    revizyonlar: revler.map((r) => ({ id: r.id, revNo: r.rev_no, revTarihi: r.rev_tarihi, yayinlayan: adlar.get(r.yayinlayan_id) ?? null, zaman: r.zaman })),
    surum: s.surum,
  };
}

export async function sablonEkle(db: Db, k: Kullanici, bilgi: SablonBilgisi): Promise<SablonTasarimCevabi> {
  const id = await kisitKorumali(KISITLAR, () => sorgular.sablonEkle(db, bilgiSatiri(bilgi), k.id));
  return sablonTasarimi(db, id);
}

// Taslak her zaman kaydedilir; yayındaki şablonun taslağı değişse de doldurulan form son yayınlanan revizyonla açılır.
export async function sablonKaydet(db: Db, k: Kullanici, id: number, g: SablonKaydetVerisi): Promise<SablonTasarimCevabi> {
  await kisitKorumali(KISITLAR, () => surumluGuncelle({
    guncelle: () => sorgular.sablonGuncelle(db, id, bilgiSatiri(g.bilgi), g.icerik, g.surum, k.id),
    varMi: () => sorgular.sablonVarMi(db, id),
    bulunamadiIletisi: SABLON_YOK,
  }));
  return sablonTasarimi(db, id);
}

// Yayınlamak taslağı değişmez bir revizyon satırına kopyalar ve şablonu doldurmaya açar.
export async function sablonYayinla(db: Db, k: Kullanici, id: number, g: SablonYayinlaVerisi): Promise<SablonTasarimCevabi> {
  const s = await sorgular.sablonKilitle(db, id);
  if (s === null) throw bulunamadi(SABLON_YOK);
  const icerik = icerikOku(s.taslak);
  if (icerik.ogeler.length === 0) throw dogrulama('Boş şablon yayınlanamaz; en az bir öğe ekleyin.', 'icerik');
  const hatalar = sablonHatalari(icerik);
  if (hatalar.length > 0) throw dogrulama(hatalar.join(' '), 'icerik');
  await surumluGuncelle({
    guncelle: () => sorgular.sablonDurumuYaz(db, id, 'yayinda', g.surum, k.id),
    varMi: () => sorgular.sablonVarMi(db, id),
    bulunamadiIletisi: SABLON_YOK,
  });
  await kisitKorumali(KISITLAR, () => sorgular.surumEkle(db, { sablonId: id, revNo: g.revNo, revTarihi: g.revTarihi, kod: s.kod, ad: s.ad, yon: s.yon, icerik }, k.id));
  return sablonTasarimi(db, id);
}

// Arşivlenen şablon doldurulmaz; eski kayıtlar kendi revizyonlarıyla okunmaya devam eder.
export async function sablonArsivle(db: Db, k: Kullanici, id: number, surum: number): Promise<SablonTasarimCevabi> {
  await surumluGuncelle({
    guncelle: () => sorgular.sablonDurumuYaz(db, id, 'arsiv', surum, k.id),
    varMi: () => sorgular.sablonVarMi(db, id),
    bulunamadiIletisi: SABLON_YOK,
  });
  return sablonTasarimi(db, id);
}

export async function yayinlanmisSablon(db: Db, id: number): Promise<YayinlanmisSablonCevabi> {
  const v = await sorgular.sonYayin(db, id);
  if (v === null) throw bulunamadi(SABLON_YOK);
  if (v.durum !== 'yayinda') throw gecersiz('Bu şablon yayında değil.');
  return {
    sablonId: v.sablon_id, surumId: v.surum_id, kod: v.kod, ad: v.ad, kategori: v.kategori, yon: v.yon, revNo: v.rev_no, revTarihi: v.rev_tarihi,
    icerik: icerikOku(v.icerik),
  };
}
