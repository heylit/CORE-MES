import { randomBytes } from 'node:crypto';
import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, eskiSurum } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import {
  BELGE_TURLERI, type BelgeEpostasiDurumu, type BelgeSablonlariCevabi, type BelgeSablonuDegistirGovdesi, type BelgeTuru, type PostaDenemeCevabi,
  type PostaHesabimCevabi, type PostaHesaplariCevabi,
} from '#paylasilan/sozlesme/bildirim-belge-epostasi.ts';
import { dosyaTutamagi } from '../../dosya/disari.ts';
import { kisiAdlari, kisilerinIslemleri } from '../../kisiler/disari.ts';
import { kisiIsEpostalari, postaAyari, sistemAyariOku } from '../eposta.ts';
import { type HatAc, iletiKur, kisiHesabiAyari, postaGonder } from '../posta.ts';
import { hesapAnahtariOku } from './anahtar.ts';
import {
  SABLON_EK_EN_COK, SABLON_EK_TOPLAM_EN_COK, SABLON_EK_TURLERI, VARSAYILAN_BELGE_SABLONLARI, basligaGirerMi, hesapAcabilirMi, ozellikDurumu,
  sablonCcKurali, sablonEkKaydi,
} from './kurallar.ts';
import { parolaCoz, parolaSifrele } from './sifre.ts';
import * as s from './sorgular.ts';

// Belge e-postası (4425): kişinin hesabı, hesap listesi ve belge şablonları. Gönderim satın alma modülünün ucundan bu modülün
// `disari.ts` komutuyla kuyruğa girer; posta sunucusuyla yalnız `posta.ts` konuşur (ADR 0015 md 2).
export const sablonEkleri = dosyaTutamagi('bildirim');

export async function belgeEpostasiDurumu(db: Db): Promise<BelgeEpostasiDurumu> {
  return ozellikDurumu({
    ayarAcik: await sistemAyariOku(db, 'bildirim.belge-epostasi'),
    anahtar: hesapAnahtariOku().durum,
    postaVar: (await postaAyari(db)) !== null,
  });
}

export async function postaHesabim(db: Db, kullanici: Kullanici): Promise<PostaHesabimCevabi> {
  const h = await s.hesap(db, kullanici.id);
  return {
    adres: (await kisiIsEpostalari(db, [kullanici.id])).get(kullanici.id) ?? null,
    kayitli: h !== null,
    kaydedildi: h?.kaydedildi ?? null,
    sonDeneme: h?.sonDeneme ?? null,
    sonSonuc: h?.sonSonuc ?? null,
    sonHata: h?.sonHata ?? null,
    ozellik: await belgeEpostasiDurumu(db),
  };
}

// Etkin, girişli ve satın almada yazan kişiler: hesap yalnız onlara açılır, başkasının hesabı silinir (BEP-03).
async function hesapSahipleri(db: Db): Promise<Set<number>> {
  return new Set([...(await kisilerinIslemleri(db))].flatMap(([k, i]) => (hesapAcabilirMi(i) ? [k] : [])));
}

// Hesap açabilen her kişi bir satırdır; pasif kişinin ya da yetkisi kalkan kişinin hesabı silinir, listede görünmez.
export async function postaHesaplari(db: Db): Promise<PostaHesaplariCevabi> {
  const sahipler = await hesapSahipleri(db);
  const hesap = new Map((await s.hesaplar(db)).filter((h) => sahipler.has(h.kisiId)).map((h) => [h.kisiId, h]));
  const kisiler = [...sahipler];
  const adlar = await kisiAdlari(db, kisiler);
  const adresler = await kisiIsEpostalari(db, kisiler);
  const son = await s.sonGonderimler(db);
  const satirlar = kisiler.map((k) => ({
    kisiId: k, ad: adlar.get(k) ?? `#${String(k)}`, adres: adresler.get(k) ?? null, kayitli: hesap.has(k),
    sonGonderim: son.get(k) ?? null, sonHata: hesap.get(k)?.sonSonuc === 'gonderilemedi' ? hesap.get(k)?.sonHata ?? null : null,
  }));
  satirlar.sort((a, b) => Number(b.kayitli) - Number(a.kayitli) || a.ad.localeCompare(b.ad, 'tr'));
  return { hesaplar: satirlar, ozellik: await belgeEpostasiDurumu(db) };
}

export async function belgeSablonlari(db: Db): Promise<BelgeSablonlariCevabi> {
  const satirlar = new Map((await s.sablonlar(db)).map((r) => [r.tur, r]));
  const sablonlar: BelgeSablonlariCevabi['sablonlar'] = [];
  for (const tur of BELGE_TURLERI) {
    const r = satirlar.get(tur);
    const v = VARSAYILAN_BELGE_SABLONLARI[tur];
    const ekler = (await sablonEkleri.bagliDosyalar(db, sablonEkKaydi(tur))).map((d) => ({ ozet: d.ozet, ad: d.ad, boyut: d.boyut }));
    sablonlar.push({ tur, konu: r?.konu ?? v.konu, metin: r?.metin ?? v.metin, cc: r?.cc ?? [...v.cc], ekler, surum: r?.surum ?? null });
  }
  return { sablonlar, alanAdlari: (await postaAyari(db))?.alanAdlari ?? [] };
}

// --- Hesap komutları ---------------------------------------------------------------------------------------------------------

// Parolayı kişi kendisi ya da e-posta kanalını yöneten kişi adına girer. Hesap yalnız satın almada ya da satışta yazan, etkin ve girişli,
// İK'da iş e-postası olan kişiye açılır; anahtar yoksa ya da geçersizse parola hiç yazılmaz.
export async function hesapKaydet(db: Db, kaydeden: Kullanici, kisiId: number, parola: string): Promise<void> {
  const a = hesapAnahtariOku();
  if (a.durum !== 'tamam') throw cakisma(ozellikDurumu({ ayarAcik: true, anahtar: a.durum, postaVar: true }).neden ?? 'Hesap şifreleme anahtarı yok.');
  const islemler = (await kisilerinIslemleri(db)).get(kisiId);
  if (islemler === undefined) throw bulunamadi('Kişi bulunamadı ya da etkin değil.');
  if (!hesapAcabilirMi(islemler)) throw cakisma('E-posta hesabı yalnız belge gönderen kişiye (satın almada ya da satışta yazan) açılır.');
  if (!(await kisiIsEpostalari(db, [kisiId])).has(kisiId)) throw cakisma('İK kaydında iş e-postası yok; önce İK\'da iş e-postası girilmeli.');
  await s.hesapYaz(db, kisiId, parolaSifrele(a.anahtar, kisiId, parola), kaydeden.id);
}

export async function hesapSilKomutu(db: Db, kisiId: number): Promise<void> {
  if (!(await s.hesapSil(db, kisiId))) throw bulunamadi('Kayıtlı e-posta hesabı yok.');
}

export type HesapParolasi = { durum: 'tamam'; parola: string } | { durum: 'yok' | 'anahtar-yok' | 'cozulemedi' };

// Gönderim ve deneme için parola. Hesap açamayan (pasif, girişsiz ya da satın almada yazmayan) kişinin hesabı burada da silinir;
// saatlik temizliği beklemez. Neden metinleri parolayı ve anahtarı taşımaz.
export async function hesapParolasi(db: Db, kisiId: number): Promise<HesapParolasi> {
  if (!(await hesapSahipleri(db)).has(kisiId)) {
    await s.hesapSil(db, kisiId);
    return { durum: 'yok' };
  }
  const p = await s.hesapSifresi(db, kisiId);
  if (p === null) return { durum: 'yok' };
  const a = hesapAnahtariOku();
  if (a.durum !== 'tamam') return { durum: 'anahtar-yok' };
  const parola = parolaCoz(a.anahtar, kisiId, p);
  return parola === null ? { durum: 'cozulemedi' } : { durum: 'tamam', parola };
}

export const PAROLA_NEDENI: Readonly<Record<Exclude<HesapParolasi['durum'], 'tamam'>, string>> = {
  yok: 'E-posta hesabı kayıtlı değil.',
  'anahtar-yok': 'Hesap şifreleme anahtarı sunucuda tanımlı değil ya da geçersiz.',
  cozulemedi: 'Hesap çözülemedi; parolayı yeniden girin.',
};

// Deneme postası yalnız oturum kişisinin hesabıyla, yalnız kendi iş adresine gider; sonuç hesabın son deneme alanına yazılır.
// Ayar kapalıyken de gider (kurulum sınaması).
export async function hesapDenemesi(db: Db, kullanici: Kullanici, ac?: HatAc): Promise<PostaDenemeCevabi> {
  const p = await hesapParolasi(db, kullanici.id);
  if (p.durum === 'yok') throw cakisma('Önce parolanızı kaydedin.');
  const sonuc = async (neden: string | null): Promise<PostaDenemeCevabi> => {
    const r = neden === null ? 'gonderildi' : 'gonderilemedi';
    await s.denemeSonucuYaz(db, kullanici.id, r, neden);
    return { sonuc: r, neden };
  };
  if (p.durum !== 'tamam') return sonuc(PAROLA_NEDENI[p.durum]);
  const ayar = await postaAyari(db);
  if (ayar === null) return sonuc('Posta sunucusu tanımlı değil; bilgi işlem tanımlar.');
  const adres = (await kisiIsEpostalari(db, [kullanici.id])).get(kullanici.id);
  if (adres === undefined) return sonuc('İK kaydında iş e-postanız yok.');
  const k = kisiHesabiAyari(ayar, adres, p.parola);
  if ('hata' in k) return sonuc(k.hata);
  const ileti = iletiKur(k.gonderen, {
    alici: k.gonderen, aliciAdi: kullanici.ad, gonderenAdi: kullanici.ad, konu: 'Deneme postası',
    metin: 'Bu ileti e-posta hesabınızı sınamak için gönderildi. Teklif talebi ve sipariş emri e-postaları bu hesapla gider.',
    html: '<p>Bu ileti e-posta hesabınızı sınamak için gönderildi. Teklif talebi ve sipariş emri e-postaları bu hesapla gider.</p>',
    simgePng: null,
  }, new Date(), randomBytes(9).toString('hex'));
  const r = await postaGonder(k, ileti, k.gonderen, ac);
  return sonuc(r.tamam ? null : r.neden);
}

// Saatlik iş: İK'da pasife alınan, çıkan, girişi kapatılan ya da satın alma yazma işlemi kalkan kişinin hesabı silinir.
export async function hesapAcamayanlariTemizle(db: Db): Promise<number[]> {
  return s.hesaplariSilSahipDisi(db, [...(await hesapSahipleri(db))]);
}

// --- Şablon komutları (E4) ---------------------------------------------------------------------------------------------------

// Konu bir satırdır; varsayılan CC yalnız şirket alan adları (BEP-09). Bilinmeyen yer tutucu yazıldığı gibi kalır (BEP-01). Sürüm
// koşullu: satır yokken ilk yazım sürümsüz, sonra güncel sürümle; aksi 409.
export async function belgeSablonuYaz(db: Db, kullanici: Kullanici, tur: BelgeTuru, g: BelgeSablonuDegistirGovdesi): Promise<BelgeSablonlariCevabi> {
  if (!basligaGirerMi(g.konu)) throw dogrulama('Konu bir satır olmalı.', 'konu');
  const cc = [...new Set(g.cc)];
  const red = sablonCcKurali(cc, (await postaAyari(db))?.alanAdlari ?? []);
  if (red !== null) throw dogrulama(red, 'cc');
  if (!(await s.sablonYaz(db, tur, { konu: g.konu, metin: g.metin, cc }, g.surum ?? null, kullanici.id))) throw eskiSurum();
  return belgeSablonlari(db);
}

// Sabit ek: içerik dosya modülünün parçalı yüklemesiyle gelmiş olmalıdır (bağlayan içeriği kendisi göndermiş olmalı, dosya modülü
// denetler); tür içerikten bulunur.
export async function belgeSablonuEkiEkle(db: Db, kullanici: Kullanici, tur: BelgeTuru, g: { ozet: string; ad: string }): Promise<BelgeSablonlariCevabi> {
  if (!basligaGirerMi(g.ad)) throw dogrulama('Dosya adı bir satır olmalı.', 'ad');
  const kayit = sablonEkKaydi(tur);
  const var_ = await sablonEkleri.bagliDosyalar(db, kayit);
  if (!var_.some((d) => d.ozet === g.ozet)) {
    if (var_.length >= SABLON_EK_EN_COK) throw dogrulama(`Şablona en çok ${String(SABLON_EK_EN_COK)} sabit ek konur.`, 'ozet');
    const yeni = await sablonEkleri.dosyaBagla(db, kullanici, { ozet: g.ozet, kayit, ad: g.ad, belgeTuru: null }, { turler: SABLON_EK_TURLERI, azamiBayt: SABLON_EK_TOPLAM_EN_COK });
    if (var_.reduce((t, d) => t + d.boyut, yeni.boyut) > SABLON_EK_TOPLAM_EN_COK) throw dogrulama('Sabit eklerin toplamı 10 MB\'ı geçemez.', 'ozet');
  }
  return belgeSablonlari(db);
}

export async function belgeSablonuEkiSil(db: Db, tur: BelgeTuru, ozet: string): Promise<BelgeSablonlariCevabi> {
  if ((await sablonEkleri.bagKaldir(db, sablonEkKaydi(tur), ozet)).length === 0) throw bulunamadi('Şablonda bu ek yok.');
  return belgeSablonlari(db);
}

// Gönderim penceresi (E6) ve kuyruğa alma: şablonun güncel hâli ve sabit eklerin içeriği.
export async function belgeSablonuIcerigi(db: Db, tur: BelgeTuru): Promise<{ konu: string; metin: string; cc: string[]; ekler: { ozet: string; ad: string; icerik: Buffer }[] }> {
  const sablon = (await belgeSablonlari(db)).sablonlar.find((x) => x.tur === tur);
  if (sablon === undefined) throw new Error(`belge şablonu yok: ${tur}`);
  const ekler: { ozet: string; ad: string; icerik: Buffer }[] = [];
  for (const e of sablon.ekler) {
    const akis = await sablonEkleri.dosyaAkisi(db, sablonEkKaydi(tur), e.ozet);
    if (akis === null) continue;
    const parcalar: Buffer[] = [];
    for await (const p of akis.akis(db)) parcalar.push(p);
    ekler.push({ ozet: e.ozet, ad: e.ad, icerik: Buffer.concat(parcalar) });
  }
  return { konu: sablon.konu, metin: sablon.metin, cc: sablon.cc, ekler };
}
