import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, eskiSurum } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { KayitAramaIstegi } from '#paylasilan/kayit-aramasi.ts';
import type { KayitAramaSonucu } from '#paylasilan/sayfa-tanimi.ts';
import type { DisKaynakAyrintisi, DisKaynakBilgisi, DisKaynaklarCevabi, DisKaynakSatiri } from '#paylasilan/sozlesme/dis-kaynak.ts';
import { DIS_KAYNAK_TUR_ADLARI } from '#paylasilan/sozlesme/dis-kaynak-sabitleri.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { formBolumleri } from '../../formlar/disari.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { ILETILER, gorulenTurler, kontrolGecti, kontrolReddi, sonrakiKontrol } from './kurallar.ts';
import * as sorgular from './sorgular.ts';
import type { KaynakSatiri } from './sorgular.ts';

const HAZIRLA = 'belge-merkezi.yonetim-yaz';
type Okuyan = { id: number; islemler: readonly Islem[] };
const KISITLAR = { belge_merkezi_dis_kaynak_numara_tek: { ileti: ILETILER.numaraDolu, alan: 'bilgi.numara' } } as const;
const bugun = (): string => tesisGunu(new Date());
const yolu = (id: number) => `/formlar/mevzuat/${String(id)}` as const;

function satir(k: KaynakSatiri): DisKaynakSatiri {
  const sonraki = sonrakiKontrol({ aralikAy: k.aralikAy, sonKontrol: k.sonKontrol, kayitGunu: tesisGunu(new Date(k.olusturma)), kaldirildi: k.kaldirildi !== null });
  return {
    id: k.id, tur: k.tur, numara: k.numara, ad: k.ad, yayin: k.yayin, bolumler: k.bolumler, durum: k.kaldirildi === null ? 'yururlukte' : 'kaldirildi', aralikAy: k.aralikAy,
    sonKontrol: k.sonKontrol, sonrakiKontrol: sonraki, gecti: kontrolGecti(sonraki, bugun()), etkiBekliyor: k.kaldirildi === null && k.etkiBekliyor, surum: k.surum,
  };
}

// Kişinin görebildiği kayıtlar; liste ve takip günleri buradan okur.
export async function gorulenKaynaklar(db: Db, k: Pick<Okuyan, 'islemler'>): Promise<DisKaynakSatiri[]> {
  const turler = gorulenTurler(k.islemler);
  return (await kaynakTakibi(db)).filter((x) => turler.includes(x.tur));
}
export async function kaynakListesi(db: Db, k: Okuyan): Promise<DisKaynaklarCevabi> {
  return { kaynaklar: await gorulenKaynaklar(db, k), hazirlar: k.islemler.includes(HAZIRLA) };
}
// Hazırlayanın menü sayacı bütün kayıtları sayar; yetki denetlemez.
export async function kaynakTakibi(db: Db): Promise<DisKaynakSatiri[]> {
  return (await sorgular.kaynaklar(db)).map(satir);
}

export async function kaynakAyrintisi(db: Db, k: Okuyan, id: number): Promise<DisKaynakAyrintisi> {
  const x = await sorgular.kaynak(db, id);
  // Göremediği kayıt yokmuş gibi cevaplanır.
  if (x === null || !gorulenTurler(k.islemler).includes(x.tur)) throw bulunamadi(ILETILER.yok);
  const kontroller = await sorgular.kontroller(db, id);
  const adlar = await kisiAdlari(db, [...kontroller.map((s) => s.kisiId), ...(x.kaldiranId === null ? [] : [x.kaldiranId])]);
  return {
    kaynak: satir(x), yayimlayan: x.yayimlayan, baglanti: x.baglanti, bolumAdlari: (await formBolumleri(db)).filter((b) => x.bolumler.includes(b.id)).map((b) => b.ad),
    kaldirma: x.kaldirildi === null ? null : { neden: x.kaldirmaNedeni ?? '', kaldiran: x.kaldiranId === null ? null : adlar.get(x.kaldiranId) ?? null, zaman: x.kaldirildi },
    kontroller: kontroller.map((s) => ({ id: s.id, sonuc: s.sonuc, tarih: s.tarih, aciklama: s.aciklama, kisi: adlar.get(s.kisiId) ?? null, zaman: s.zaman })),
    hazirlar: k.islemler.includes(HAZIRLA),
  };
}

export async function kaynakAra(db: Db, istek: KayitAramaIstegi): Promise<KayitAramaSonucu[]> {
  const satirlar = await sorgular.ara(db, { turler: gorulenTurler(istek.kullanici.islemler), sade: istek.sade, icinde: istek.icindeDeseni, bas: istek.basDeseni, sinir: istek.sinir });
  return satirlar.map((x) => ({
    anahtar: String(x.id), baslik: x.numara === null ? x.ad : `${x.numara} ${x.ad}`, aciklama: [DIS_KAYNAK_TUR_ADLARI[x.tur], x.yayin].filter((m) => m !== null).join(' · '), yol: yolu(x.id),
  }));
}

async function bolumlerVar(db: Db, b: DisKaynakBilgisi): Promise<void> {
  const var_ = new Set((await formBolumleri(db)).map((x) => x.id));
  if (b.bolumler.some((id) => !var_.has(id))) throw dogrulama(ILETILER.bolumYok, 'bilgi.bolumler');
}

export async function kaynakEkle(db: Db, k: Kullanici, b: DisKaynakBilgisi): Promise<DisKaynakAyrintisi> {
  await bolumlerVar(db, b);
  return kaynakAyrintisi(db, k, await kisitKorumali(KISITLAR, () => sorgular.ekle(db, b, k.id)));
}

async function yazilabilir(db: Db, id: number, surum: number): Promise<KaynakSatiri> {
  const x = await sorgular.kaynakKilitle(db, id);
  if (x === null) throw bulunamadi(ILETILER.yok);
  if (x.surum !== surum) throw eskiSurum();
  if (x.kaldirildi !== null) throw cakisma(ILETILER.kaldirildi);
  return x;
}

export async function bilgiKaydet(db: Db, k: Kullanici, id: number, g: { bilgi: DisKaynakBilgisi; surum: number }): Promise<DisKaynakAyrintisi> {
  await yazilabilir(db, id, g.surum);
  await bolumlerVar(db, g.bilgi);
  await kisitKorumali(KISITLAR, () => sorgular.bilgiYaz(db, id, g.bilgi, k.id));
  return kaynakAyrintisi(db, k, id);
}

// Kontrol kaydın sürümünü ilerletir: aynı ekrandan ikinci dokunuş ikinci kontrol yazmaz.
export async function kontrolYaz(db: Db, k: Kullanici, id: number, g: { sonuc: 'ayni' | 'degismis'; tarih: string; aciklama: string | null; surum: number }): Promise<DisKaynakAyrintisi> {
  const x = await yazilabilir(db, id, g.surum);
  const ret = kontrolReddi(g, x.sonKontrol, bugun());
  if (ret !== null) throw dogrulama(ret.ileti, ret.alan);
  await sorgular.kontrolEkle(db, id, g, k.id);
  await sorgular.surumArtir(db, id, k.id);
  return kaynakAyrintisi(db, k, id);
}

// Bağlı bölümün belgelerine dokunulmaz; değişikliğin ne gerektirdiğini kişi yazar ve işaret kapanır.
export async function etkiYaz(db: Db, k: Kullanici, id: number, g: { aciklama: string; surum: number }): Promise<DisKaynakAyrintisi> {
  const x = await yazilabilir(db, id, g.surum);
  if (!x.etkiBekliyor) throw cakisma(ILETILER.etkiYok);
  await sorgular.kontrolEkle(db, id, { sonuc: 'etki', tarih: bugun(), aciklama: g.aciklama }, k.id);
  await sorgular.surumArtir(db, id, k.id);
  return kaynakAyrintisi(db, k, id);
}

export async function kaynakKaldir(db: Db, k: Kullanici, id: number, g: { neden: string; surum: number }): Promise<DisKaynakAyrintisi> {
  await yazilabilir(db, id, g.surum);
  await sorgular.kaldir(db, id, g.neden, k.id);
  return kaynakAyrintisi(db, k, id);
}
