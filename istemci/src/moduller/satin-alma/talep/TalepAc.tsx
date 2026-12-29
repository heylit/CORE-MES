import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { aramaSade } from '#paylasilan/kayit-aramasi.ts';
import type { AcilabilirKategori } from '#paylasilan/sozlesme/satin-alma-kategori.ts';
import type { EmirMalzemeOnerisi, FasonOnTalep, HizliAcGovdesi, KabulSiniri, KalemAlternatifKarti, KalemKilidi, MalzemeSecenekleriCevabi, OnTalep, Talebim, TalebimiDuzenleGovdesi, TalepTuru } from '#paylasilan/sozlesme/satin-alma.ts';
import {
  CokSatir, Dugme, FormEylemleri, FormHucre, FormIzgara, Girdi, IsaretKutusu, KalemTablosu, KayitSecici, Rozet, Secim, Simge, ZorunluNotu, useAcilirKonum, useBildirim, useMalzemeLogoSecimi, type FormHatasi, type SeciliKayit,
} from '../../../ortak/arayuz/index.ts';
import { ApiHatasi } from '../../../ortak/veri/api.ts';
import { BELIRSIZ_MIKTAR, belirsizMiktarVar, miktarGirdisi } from '../../../ortak/veri/miktar.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../../ortak/veri/oturum.ts';
import { useAyrilmaUyarisi } from '../../../ortak/rota/kaydedilmemis-is.ts';
import { CizimSecici, TalepCizimleri, cizimBagla, type OneriBaglari, type SecilenCizim } from './Cizimler.tsx';
import type { FasonParcaHali } from '#paylasilan/sozlesme/fason-parca-hali.ts';
import { ParcaHali } from '../ekran/ParcaHali.tsx';
import { AlternatifKartlari, useVarsayilanIsaretler } from './AlternatifKartlari.tsx';
import { KabulSinirlari, useKabulZarfi } from './KabulSinirlari.tsx';
import { LogoHizmetBolumu } from './LogoHizmetBolumu.tsx';
import { UYGULANACAK, uygulananMetni } from './KalemSutunlari.tsx';
import { EmirSecimi, ProjeSecimi, ZorunluProjeSecimi } from './EmirProjeSecimi.tsx';
import { EmirOnerileri } from './EmirOnerileri.tsx';
import { ONERI_ANAHTARI, ayniKalem, azalanOneriler, azalmaMetni, eklenecek, formdaki, topluAtlanir, type OneriBilgisi } from './emir-onerisi.ts';
import { KategoriSecimi, hazirKategori, turuneUyar } from './KategoriSecimi.tsx';
import type { EmirSecenegi } from './secim-arama.ts';
import { hizmetKartiYolu, kartAcildiDinle } from './kart-istegi.ts';
import { KART_SAYFASI, SURE, adettenKg, anahtarlar, cagri, kartKarsiligi, karsilikYaz, musteriTerminiMetni, parcaKg } from './ortak.ts';
import { TeslimiBol, TeslimleriTopla, type BolunenSatir } from './TeslimAraclari.tsx';
import { bolunmusKalemler, teslimGrubu, toplamaPlani, type Birlesme, type TopluDuzen } from './teslim.ts';
import './talep.css';

type KartSecenegi = MalzemeSecenekleriCevabi['malzemeler'][number];

// Kalem ya kartlıdır (malzeme kartından seçilir) ya da adıyla yazılır ve "kart bekler"; kart bağlanmadan sipariş verilmez.
// 898 a: hizmet kalemi uygulanacak parçayı taşır; ön talepten gelen kalem fason iş emrini ve kaynağının adını taşır.
interface Uygulanan { no: number; kod: string; ad: string }
interface KalemTaslagi {
  anahtar: string; kart: KartSecenegi | null; serbest: boolean; ad: string; birim: string; miktar: string; aciklama: string;
  uygulanan: Uygulanan | null; isEmriId: number | null; kaynak: string | null;
  // 5455: fason adıma giden parçanın statüsü ve durumu; yalnız gösterilir.
  parcaHali: FasonParcaHali | undefined;
  // Fason adımın adı: kalem kartsız kalırsa bu adla gider. Kutuya yazılmaz, yoksa hizmet kartı seçilmiş gibi okunur; kişi adı kendi yazarsa null olur.
  istenenIslem: string | null;
  // Düzenlenen kalemin uygulanacak malzemesi; yalnız gösterilir.
  mevcutUygulanan: string | null;
  // 3429-3 F3: satış siparişi ön talebinden gelen kalemin sipariş kalemi; kart siparişteki karttır.
  satisSatiriId: number | null;
  // 2871-1 a: düzenlenen talepte var olan kalem; kartı, adı ve birimi değişmez. Bağlı (fason, parça) kalemin miktarı da değişmez.
  mevcut: { id: string; bagli: boolean; kod: string | null } | null;
  // 5124: bütün alanları düzenlenen kayıtlı kalem. Kimliği korunur; kartı değişmedikçe kayıttaki kabul sınırı ve işaretli kartlar durur.
  kayitli: { id: string; kart: KartSecenegi | null; kabul: KabulSiniri | null; kilit: KalemKilidi | null } | null;
  // 3100: adet alanına yazılan (yalnız giriş yardımcısı, gönderilmez); kg değişince silinir. parcaKg: düzenlenen kalemde sunucunun karşılığından.
  adet: string; parcaKg: number | null;
  // 3437-2: kabul sınırı (null: kartın zarfının tamamı). zarfNo: sınırın okunduğu kart; düzenlenen kalemde kartı hammadde olan kalemin kartı.
  kabul: KabulSiniri | null; zarfNo: number | null; kabulHatali: boolean;
  // 3593: işaretli alternatif kartları (null: dokunulmadı; var olan kalemde gönderilmez, eski işaretler kalır). onceki: işaretlendiği hâliyle.
  alternatifKartlari: number[] | null; alternatifOnceki: readonly KalemAlternatifKarti[]; alternatifYenile: number[];
  // 3462 a: kalemin termini ve üretim emri ('' boş; yeni kalem formun varsayılanını alır). emirNo: düzenlenen kalemin emri listede yoksa.
  // foy: düzenlenen kalemin kart föyü (yeni kalemde kartın ayrıntısı okunur).
  termin: string; emirId: string; emirNo: string | null; foy: readonly { ad: string; deger: string }[];
  // 4702: bilgi olarak gösterilir; formda seçilen emrinki emir listesinden okunur, bu yalnız kaynağın getirdiğidir.
  musteriTermini: string | null;
  // 4680: gelen malzeme kalemin emrine ayrılsın mı; emirsiz kalemde etkisizdir ve gönderilmez.
  emreRezerve: boolean;
  // Bu kalem için açılan ve onay bekleyen hizmet kartının kodu; aynı kalem için ikinci kart istenmesin diye tutulur, gönderilmez.
  acilanKart: string | null;
  // 5441: kod alanına yazılan. Kart seçilince silinir; kartsız kalemde adın başında gider, yoksa satın alma kodu hiç görmez.
  kod: string;
  // 3485 a: düzenlenen kalemin kartı (bölünen kopyası yeni kalem olarak bu kartla gider); yeni kalemde kart alanındadır.
  malzemeNo: number | null;
  // 5591: fason kalemin emirden (ya da kayıttan) gelen miktarı ve birimi; miktar yalnız bu birimde geçerlidir. adet: işin adedi (kapanmışsa null).
  fason: { miktar: string; birim: string; adet: string | null } | null;
  // 5442: seçilen emrin ihtiyacından eklendi. Miktarı o emrin eksiğidir: üstteki emir değişince kalem kendi emrinde kalır.
  oneri: OneriBilgisi | null;
}
const TUR_ADI: Record<TalepTuru, string> = { malzeme: 'Malzeme', hizmet: 'Hizmet', fason: 'Fason' };
const bosKalem = (v: { termin: string; emirId: string; emirNo?: string | null } = { termin: '', emirId: '' }): KalemTaslagi => ({
  anahtar: yeniIstekKimligi(), kart: null, serbest: false, ad: '', birim: '', miktar: '', aciklama: '', uygulanan: null, isEmriId: null, kaynak: null, istenenIslem: null, mevcutUygulanan: null, parcaHali: undefined, satisSatiriId: null, mevcut: null, kayitli: null, adet: '', parcaKg: null, kabul: null, zarfNo: null, kabulHatali: false, alternatifKartlari: null, alternatifOnceki: [], alternatifYenile: [],
  termin: v.termin, emirId: v.emirId, emirNo: v.emirNo ?? null, foy: [], malzemeNo: null, emreRezerve: true, musteriTermini: null, acilanKart: null, kod: '', oneri: null, fason: null,
});
const mevcutKalem = (x: Talebim['kalemler'][number]): KalemTaslagi => ({
  ...bosKalem(), ad: x.ad, birim: x.birim, miktar: (x.miktar ?? '').replace('.', ','), aciklama: x.aciklama ?? '',
  mevcut: { id: x.id!, bagli: x.uygulanan !== null || x.fasonAdim !== null, kod: x.malzeme?.kod ?? null }, mevcutUygulanan: uygulananMetni(x), parcaHali: x.parcaHali,
  termin: x.ihtiyacTarihi?.slice(0, 10) ?? '', emirId: x.uretimEmriId == null ? '' : String(x.uretimEmriId), emirNo: x.uretimEmriNo ?? null, foy: x.malzeme?.ayrinti ?? [],
  kabul: x.kabul ?? null, zarfNo: x.malzemeNo !== undefined && x.malzeme?.kalite != null ? x.malzemeNo : null,
  alternatifOnceki: x.alternatifKartlari ?? [],
  malzemeNo: x.malzemeNo ?? null, emreRezerve: x.emreRezerve !== false, musteriTermini: x.musteriTermini ?? null,
  parcaKg: x.karsilik?.birim === 'adet' && x.miktar !== null && Number(x.karsilik.miktar) > 0 ? Number(x.miktar) / Number(x.karsilik.miktar) : null,
});
// 5124: bütün alanların düzenlenmesinde kalem yeni kalem gibi serbesttir. Kartsız fason kalemde ad, istenen işlem olarak yazar (kart hâlâ bekler).
const tamKalem = (x: Talebim['kalemler'][number], fasonAdetleri: Readonly<Record<string, number>> | undefined): KalemTaslagi => {
  const m = mevcutKalem(x);
  const kilit = x.kilit ?? null;
  const kart: KartSecenegi | null = x.malzemeNo === undefined ? null : {
    no: x.malzemeNo, kod: x.malzeme?.kod ?? x.malzeme?.kart?.com.kod ?? '', ad: x.ad, birim: x.birim, kategori: null, katalogId: null,
    hammadde: x.malzeme?.kalite != null, ayrinti: x.malzeme?.ayrinti ?? [],
  };
  return {
    ...m, mevcut: null, mevcutUygulanan: null, malzemeNo: null, zarfNo: null, foy: [], kayitli: { id: x.id!, kart, kabul: m.kabul, kilit }, kart,
    fason: kilit === 'fason' ? { miktar: m.miktar, birim: x.birim, adet: birimSade(x.birim) === 'adet' ? m.miktar : fasonAdetleri?.[x.id!]?.toString() ?? null } : null,
    ad: kart === null ? x.ad : '', serbest: kart === null, istenenIslem: kart === null && kilit === 'fason' ? x.ad : null, kaynak: x.fasonAdim,
    uygulanan: x.uygulananMalzemeNo === undefined ? null : { no: x.uygulananMalzemeNo, kod: x.uygulananKod ?? '', ad: x.uygulananAd ?? x.uygulanan ?? '' },
  };
};
const KILIT: Record<KalemKilidi, { ad: string; not: string }> = {
  fason: { ad: 'Fason adım', not: 'Uygulanacak malzeme üretim emrinden gelir.' },
  satis: { ad: 'Satış siparişi', not: 'Kart ve miktar satış siparişinden gelir.' },
  birlesik: { ad: 'Birleşen talep', not: 'Kalem birleştirilen talepten gelir; orada değişir.' },
};
const kilitli = (k: KalemTaslagi): boolean => k.mevcut?.bagli === true || (k.kayitli?.kilit ?? null) !== null;
const kalemBirimi = (k: KalemTaslagi): string | null => k.kart?.birim ?? (k.mevcut ? k.birim : null);
const birimSade = (b: string): string => b.trim().toLocaleLowerCase('tr-TR');
const yazanBirim = (k: KalemTaslagi): string => birimSade(kalemBirimi(k) ?? k.birim);
// 5591: fason adedi emirdendir ve kilitlidir; başka birimin miktarını emir bilmez, kişi yazar. Adet bilinmiyorsa kutu açılır, sunucu nedenini söyler.
const miktarKilitli = (k: KalemTaslagi): boolean => kilitli(k)
  && !(k.kayitli?.kilit === 'fason' && k.fason !== null && (yazanBirim(k) !== 'adet' || k.fason.adet === null));
// 5591: "8 adet" saatlik kartla "8 saat" olmasın: birim değişince miktar boşalır, emrin birimine dönünce emrin miktarı geri gelir.
const birimiUydur = (k: KalemTaslagi, d: Partial<KalemTaslagi>): Partial<KalemTaslagi> => {
  const sonra = yazanBirim({ ...k, ...d });
  return k.fason === null || sonra === yazanBirim(k) ? d : { ...d, miktar: sonra === birimSade(k.fason.birim) ? k.fason.miktar : sonra === 'adet' ? k.fason.adet ?? '' : '' };
};
const kartKilitli = (k: KalemTaslagi): boolean => k.satisSatiriId !== null || k.kayitli?.kilit === 'satis' || k.kayitli?.kilit === 'birlesik';
const emirKilitli = (k: KalemTaslagi): boolean => k.mevcut !== null || k.isEmriId !== null || k.kayitli?.kilit === 'fason' || k.kayitli?.kilit === 'birlesik';
const kartiKayittaki = (k: KalemTaslagi): boolean => k.kayitli !== null && k.kart !== null && k.kart.no === k.kayitli.kart?.no;
// Varsayılan alternatif işaretleri yalnız yeni seçilen karta yazılır.
const kartiYeni = (k: KalemTaslagi): boolean => k.mevcut === null && !kartiKayittaki(k);
// Kayıttaki kart yeniden seçilirse kaldırılırken bırakılan sınırı da geri gelir.
const kartSec = (k: KalemTaslagi, kart: KartSecenegi): Partial<KalemTaslagi> =>
  birimiUydur(k, k.kayitli?.kart?.no === kart.no ? { kart: k.kayitli.kart, kabul: k.kayitli.kabul, kod: '' } : { kart, kod: '' });
const AD_SINIRI = 160;
const kartsizAd = (k: KalemTaslagi): string => {
  const [kod, ad] = [k.kod.trim(), k.ad.trim()];
  return kod === '' || ad === '' || aramaSade(ad).includes(aramaSade(kod)) ? ad : `${kod} ${ad}`;
};
const kodGirdisi = (k: KalemTaslagi): string => `kalem-${kalemAdi(k)}-kod-girdisi`;
const adGirdisi = (k: KalemTaslagi): string => `kalem-${kalemAdi(k)}-ad-girdisi`;
const kartiBirak = (k: KalemTaslagi): Partial<KalemTaslagi> => birimiUydur(k, {
  kart: null, serbest: false, kabul: null, kabulHatali: false, alternatifKartlari: null, alternatifYenile: [], acilanKart: null,
  ...(k.istenenIslem === null ? {} : { ad: k.istenenIslem }), ...(k.kayitli === null || k.kart === null ? {} : { birim: k.kart.birim ?? '' }),
});

// Ön talepten kalem: fason adımın adı kalem adıdır (hizmet kartı seçilene kadar kart bekler), miktar emrin adedi. Plan ihtiyacında kalem
// malzeme kartıdır, miktar kalan eksik. Satış siparişi kaleminde kart ve miktar sipariş kaleminindir.
const ontalepKalemi = (o: OnTalep): KalemTaslagi => (o.kaynak === 'siparis'
  ? {
    ...bosKalem(), kart: { no: o.malzeme.no, kod: o.malzeme.kod, ad: o.malzeme.ad, birim: o.birim, kategori: null, katalogId: null },
    miktar: o.miktar.replace('.', ','), kaynak: `${o.siparisNo}${o.musteriAdi ? ` · ${o.musteriAdi}` : ''}`, satisSatiriId: o.siparisSatiriId, termin: o.gerekenTarih ?? '', musteriTermini: o.musteriTermini ?? null,
  }
  : o.kaynak === 'plan'
  ? {
    ...bosKalem(), kart: { no: o.malzeme.no, kod: o.malzeme.kod, ad: o.malzeme.ad, birim: o.birim, kategori: null, katalogId: null },
    miktar: String(o.miktar).replace('.', ','), kaynak: `${o.emirler.slice(0, 3).join(', ')}${o.emirler.length > 3 ? ` +${o.emirler.length - 3}` : ''}`, termin: o.gerekenTarih ?? '',
  }
  : {
    ...bosKalem(), serbest: true, ad: o.adim ?? `Op ${o.opNo}`, istenenIslem: o.adim ?? `Op ${o.opNo}`, birim: o.birim, miktar: String(o.miktar), uygulanan: o.parca, parcaHali: o.parcaHali, isEmriId: o.isEmriId, fason: { miktar: String(o.miktar), birim: o.birim, adet: String(o.miktar) },
    kaynak: `${o.emirNo} · Op ${o.opNo}`, termin: o.gerekenTarih ?? '', emirId: String(o.uretimEmriId), emirNo: o.emirNo, musteriTermini: o.musteriTermini ?? null,
  });

// 4216 A: plan ihtiyacı emir kırılımı taşıyorsa her emir ve parti kendi kalemidir (miktar, termin, emir bağı); kırılımın dışında kalan pay
// emirsiz tek kalemdir. Kırılımı olmayan (eski) satır bugünkü gibi tek kalem açılır.
const ontalepKalemleri = (o: OnTalep): KalemTaslagi[] => {
  if (o.kaynak !== 'plan' || (o.dagilim ?? []).length === 0) return [ontalepKalemi(o)];
  const l = o.dagilim ?? [];
  const kalemler = l.map((d) => ({
    ...ontalepKalemi(o), miktar: String(d.miktar).replace('.', ','), kaynak: d.emirNo, termin: d.gerekenTarih, emirId: String(d.emirId), emirNo: d.emirNo,
  }));
  const disarida = Math.round((o.miktar - l.reduce((t, d) => t + d.miktar, 0)) * 10_000) / 10_000;
  return disarida > 0 ? [...kalemler, { ...ontalepKalemi(o), miktar: String(disarida).replace('.', ',') }] : kalemler;
};

// Kişinin hiçbir şey yazmadığı kalem; ilk öneri onun yerine geçer.
const bosMu = (k: KalemTaslagi): boolean => k.kart === null && k.mevcut === null && k.kayitli === null && k.isEmriId === null && k.satisSatiriId === null
  && k.uygulanan === null && [k.ad, k.kod, k.miktar, k.birim, k.aciklama].every((x) => x.trim() === '');
// Sıradaki talebin kalemi: gönderilen talepten sonra form bu kalemlerle öbür türde açılır.
const kalemAdlari = (tur: TalepTuru, n: number) => `${String(n)} ${TUR_ADI[tur].toLocaleLowerCase('tr-TR')} kalemi`;

// 3437-2: sınır yalnız kartlı malzeme kaleminde gider; düzenlemede sınırı gösterilen kalem her zaman gönderir (null: sınır kaldırıldı).
const kabulAlani = (tur: TalepTuru, k: KalemTaslagi): { kabul?: KabulSiniri | null } =>
  (tur !== 'malzeme' ? {} : k.mevcut !== null ? (k.zarfNo === null ? {} : { kabul: k.kabul }) : k.kart === null || (k.kabul === null && !(kartiKayittaki(k) && k.kart.hammadde === true)) ? {} : { kabul: k.kabul });

// 3593: işaretler yalnız kartlı malzeme kaleminde ve dokunulduysa gider (yeni kalemde varsayılanlar yazıldığında dokunulmuş sayılır).
const alternatifAlani = (tur: TalepTuru, k: KalemTaslagi): { alternatifKartlari?: number[]; alternatifKartlariYenile?: number[] } =>
  (tur !== 'malzeme' || k.alternatifKartlari === null ? {}
    : { alternatifKartlari: k.alternatifKartlari, ...(k.alternatifYenile.length > 0 ? { alternatifKartlariYenile: k.alternatifYenile } : {}) });

// 4680: "Emre rezerve et" yalnız emre bağlı malzeme kaleminde sorulur. Yeni talepte işaretli kalem (varsayılan) gönderilmez.
const rezerveAlani = (tur: TalepTuru, k: KalemTaslagi, duzenleme: boolean): { emreRezerve?: boolean } =>
  (tur === 'malzeme' && k.emirId !== '' && (duzenleme || !k.emreRezerve) ? { emreRezerve: k.emreRezerve } : {});

// Denetim #37: miktar ortak ayrıştırıcıdan okunur ("12.5" = "12,5", virgül varsa nokta binliktir). Virgülsüz "1.250" belirsizdir,
// okunamayan miktar gibi gönderilmez (Y2: noktayı binlik sayıp silmek "12.5"i 125 yapıyordu).
const miktarOku = (m: string): string | null => {
  const v = miktarGirdisi(m);
  return /^\d+(\.\d+)?$/.test(v) ? v : null;
};
const miktarSayisi = (m: string): number | null => { const v = miktarOku(m); return v === null ? null : Number(v); };
const miktarYaz = (x: number): string => String(x).replace('.', ',');

// Bölünen kalemin kopyası yeni kalemdir; düzenlenen kalemde kart, kalemin kartından kurulur (kartı değişmez).
const kopyaKarti = (k: KalemTaslagi): KartSecenegi | null => k.kart ?? (k.malzemeNo === null ? null : {
  no: k.malzemeNo, kod: '', ad: k.ad, birim: k.birim, kategori: null, katalogId: null, ayrinti: [...k.foy],
});

// #1192: açılır, aranabilir liste. Odaklanınca türün ilk kartları açılır; yazdıkça kod, ad ya da kart no'suyla daralır.
// 3462 a: `tabloda` verilirse kalem tablosunun hücresinde etiketsiz girdi olur (etiket ekran okuyucuya); liste tablonun kaydırmasında
// kesilmesin diye gövdeye taşınır (useAcilirKonum).
// 4540 (5): seçenekte malzeme cinsi (CORE kart türü); malzemeler modülünün tür adlarıyla aynı.
const CINS_ADI: Readonly<Record<string, string>> = {
  hammadde: 'Hammadde', yarimamul: 'Yarı mamul', mamul: 'Mamul', sarf: 'Sarf', demirbas: 'Demirbaş', hizmet: 'Hizmet', ticari_mal: 'Ticari mal',
};

const SECILMEDI = 'Kart seçilmedi';
const AZAMI_KALEM = 50;
const GECIS_KILIDI_MS = 1200;
// Gönderirken yapılan son okuma takılırsa gönderimi uzun bekletmez.
const SON_BAKIS = { zamanAsimiMs: 4000 };

// `adiyla` verilirse kalem adıyla yazılmıştır: kutu kalemin adını taşır, yazılan hem ad olur hem kartlarda aranır; kart ancak listeden seçilir.
// `oneri` boş kutuda aranacak addır (fason adımın adı); bu adla kart yoksa türün bütün kartları listelenir. Kutuya yazılan, kart seçilmese
// de `yaz` ile kaleme geçer: kişi yazdığını sanıp talep adımın adıyla gitmesin.
// `kodla` (5441): kod alanı. Yapıştırılan kod hemen, yazılan kod Enter ya da alandan çıkınca aranır; kodun aynısı tek kartta varsa kart seçilir.
// Benzer kod kendiliğinden seçilmez; kod yoksa ya da birden çok kartta varsa alanın altında yazar.
function KartArama({ tur, sec, serbesteGec, etiket, yerTutucu, tabloda, hizmet, adiyla, oneri, kodla, girdiKimligi }: {
  tur: TalepTuru; sec: (k: KartSecenegi) => void; serbesteGec?: (ad?: string) => void; etiket?: string; yerTutucu?: string; tabloda: string;
  hizmet?: { ad: string; birim: string; kategori: string; kalem: string };
  adiyla?: { ad: string; yaz: (ad: string) => void; hatali: boolean; kartIstendi: boolean };
  oneri?: { ad: string; yaz: (ad: string) => void };
  // `ad`: kod kesinleştikten sonra yazılmaya başlanan ad, geç gelen kart cevabıyla silinmez.
  kodla?: { kod: string; yaz: (kod: string) => void; ad: string; kartsiz: boolean };
  girdiKimligi?: string;
}) {
  const [yerelMetin, metinYaz] = useState('');
  const metin = adiyla?.ad ?? kodla?.kod ?? yerelMetin;
  const yerelYaz = kodla?.yaz ?? metinYaz;
  const [ara, araYaz] = useState(metin.trim());
  const [acik, acikYaz] = useState(false);
  const [etkin, etkinYaz] = useState<number | null>(null);
  // Kesinleşen kod: cevabı gelince seçilecek ya da neden seçilmediği yazılacak metin.
  const [kesin, kesinYaz] = useState<string | null>(null);
  const [kesinAd, kesinAdYaz] = useState('');
  const [cokSatir, cokSatirYaz] = useState(false);
  const istemci = useQueryClient();
  const kartYolu = hizmet === undefined ? KART_SAYFASI.yol : hizmetKartiYolu({ ...hizmet, ad: (kodla ? '' : metin.trim()) || hizmet.ad });
  // 4533 a: Logo'dan alınan kart onay bekler ama kaleme seçilir (talep onayı ve satın alma adımı kartın onayını bekler). CORE stok kodu
  // Logo kodundan farklı olabilir: aynı kod yoksa tek onay bekleyen kart seçilir; bulunamazsa kalem Logo adıyla kart bekler (4463).
  const logo = useMalzemeLogoSecimi({
    kartIsteYolu: KART_SAYFASI.yol,
    alindiSonra: (k) => {
      const yedek = () => serbesteGec?.(k.ad ?? k.kod);
      void istemci.fetchQuery({
        queryKey: anahtarlar.kartlar(tur, k.kod), staleTime: 0,
        queryFn: () => cagri.get('/satin-alma-malzeme-secenekleri', { sorgu: { ara: k.kod, tur }, ...SURE }),
      }).then((c) => {
        const bekleyenler = c.malzemeler.filter((x) => x.onayBekliyor === true);
        const m = c.malzemeler.find((x) => x.kod === k.kod) ?? (bekleyenler.length === 1 ? bekleyenler[0] : undefined);
        if (m === undefined) yedek(); else sec(m);
      }).catch(yedek);
    },
  });
  // 4540 (3): Logo hizmet kartı CORE'da aynı kodla varsa o kart seçilir; bulunamazsa kalem Logo adıyla kart bekler.
  const coredakiniSec = (kod: string, yedekAd: string) => {
    const yedek = () => serbesteGec?.(yedekAd);
    void istemci.fetchQuery({
      queryKey: anahtarlar.kartlar(tur, kod), staleTime: 0,
      queryFn: () => cagri.get('/satin-alma-malzeme-secenekleri', { sorgu: { ara: kod, tur }, ...SURE }),
    }).then((c) => {
      const m = c.malzemeler.find((x) => x.kod === kod);
      if (m === undefined) yedek(); else sec(m);
    }).catch(yedek);
  };
  const kap = useRef<HTMLDivElement>(null);
  const liste = `${useId()}-liste`;
  // 4540 (2): liste her kipte gövdeye taşınır; form panelinin altında kesilmez, sığmazsa yukarı açılır, kendi içinde kayar.
  const { capa, katman } = useAcilirKonum<HTMLDivElement, HTMLDivElement>(acik);
  useLayoutEffect(() => {
    const c = capa.current;
    const k = katman.current;
    if (!acik || !c || !k) return undefined;
    const enYaz = () => { k.style.setProperty('--sa-talep-capa-eni', `${String(c.offsetWidth)}px`); };
    enYaz();
    window.addEventListener('resize', enYaz);
    return () => { window.removeEventListener('resize', enYaz); };
  }, [acik, capa, katman]);
  useEffect(() => {
    const z = setTimeout(() => araYaz(metin.trim()), 250);
    return () => clearTimeout(z);
  }, [metin]);
  const sonuc = useQuery({
    queryKey: anahtarlar.kartlar(tur, ara),
    queryFn: () => cagri.get('/satin-alma-malzeme-secenekleri', { sorgu: { ara, tur }, ...SURE }),
    enabled: acik || (kesin !== null && kesin === ara),
  });
  const onerili = ara === '' && oneri !== undefined;
  const onerilenler = useQuery({
    queryKey: anahtarlar.kartlar(tur, oneri?.ad ?? ''),
    queryFn: () => cagri.get('/satin-alma-malzeme-secenekleri', { sorgu: { ara: oneri?.ad ?? '', tur }, ...SURE }),
    enabled: acik && onerili,
  }).data?.malzemeler ?? [];
  const kartlar = onerili && onerilenler.length > 0 ? onerilenler : sonuc.data?.malzemeler ?? [];
  // Adıyla yazılan kalemde ve boş kutuda hiçbir kart kendiliğinden işaretlenmez: Enter, aranmamış ilk kartı kaleme yazmasın.
  // Liste yazılanın 250 ms gerisinden gelir. O arada satır işaretlenmez: hızlı yazıp ya da okutup Enter'a basan önceki listenin ilk kartını seçmesin.
  const guncel = metin.trim() === ara && !sonuc.isPending;
  const sira = !guncel ? -1 : Math.min(etkin ?? (ara !== '' && adiyla === undefined && !kodla ? 0 : -1), Math.max(0, kartlar.length - 1));
  const kapat = () => { acikYaz(false); etkinYaz(null); };
  // Kod alanına yazılan kalemin adı olmaz.
  const adiylaGec = () => { kapat(); serbesteGec?.(kodla ? undefined : metin.trim() || undefined); };
  const kesinlestir = (kod: string) => { if (kod !== '') { kesinYaz(kod); kesinAdYaz(kodla?.ad ?? ''); araYaz(kod); } };
  // Kutudan yalnız geçilince kod yeniden aranmaz: yazılan adın yerine kart gelmesin.
  const kutudanCik = () => { if (metin.trim() !== kesin) kesinlestir(metin.trim()); };
  const tamlar = kodla && guncel && kesin === ara ? kartlar.filter((x) => x.tamKod === true) : [];
  const tekTam = tamlar.length === 1 && kodla?.ad === kesinAd ? tamlar[0]! : null;
  const secRef = useRef(sec);
  useLayoutEffect(() => { secRef.current = sec; });
  useEffect(() => { if (tekTam !== null) secRef.current(tekTam); }, [tekTam]);
  const tusla = (o: KeyboardEvent<HTMLInputElement>) => {
    if (kodla && o.key === 'Tab') kutudanCik();
    if (o.key === 'Escape') { if (acik) { o.preventDefault(); kapat(); } return; }
    if (o.key === 'ArrowDown' || o.key === 'ArrowUp') {
      o.preventDefault();
      if (!acik) { acikYaz(true); return; }
      if (!guncel) return;
      const son = kartlar.length - 1;
      if (son >= 0) etkinYaz(o.key === 'ArrowDown' ? (sira >= son ? 0 : sira + 1) : (sira <= 0 ? son : sira - 1));
    } else if (o.key === 'Enter' && acik) {
      // Seçilecek kart yokken de formu göndermez; adıyla yazılan kalemde yazılan ad kalır.
      o.preventDefault();
      const k = kartlar[sira];
      if (k !== undefined) sec(k); else if (kodla) kesinlestir(metin.trim()); else if (adiyla !== undefined || onerili) kapat();
    }
  };
  const kartAdi = (kodla ? TUR_ADI[tur] : etiket ?? TUR_ADI[tur]).toLocaleLowerCase('tr');
  const ad = etiket ?? TUR_ADI[tur];
  // Yazılıp seçilmeden bırakılan metin seçilmiş kart gibi görünmesin.
  const yarim = !acik && adiyla === undefined && metin.trim() !== '';
  const kodNotu = !kodla ? null : cokSatir ? 'Birden çok satır yapıştırıldı; her kaleme bir kod yazın.'
    : kesin === null || kesin !== metin.trim() ? null : sonuc.isError ? 'Kartlar okunamadı; yeniden deneyin.' : !guncel || tekTam !== null ? null
      : tamlar.length === 1 ? 'Bu kodla kart var; listeden seçin.' : tamlar.length > 1 ? `Bu kod ${String(tamlar.length)} kartta var; listeden seçin.` : `Bu kodla ${kartAdi} kartı yok.`;
  const girdiOzellikleri = {
    type: 'search', placeholder: yerTutucu ?? 'Adıyla arayın', value: metin, autoComplete: 'off',
    role: 'combobox', 'aria-expanded': acik, 'aria-controls': liste, 'aria-autocomplete': 'list' as const,
    'aria-activedescendant': acik && kartlar[sira] !== undefined ? `${liste}-${sira}` : undefined,
    onChange: (e: { target: { value: string } }) => { kesinYaz(null); cokSatirYaz(false); if (adiyla === undefined) { yerelYaz(e.target.value); oneri?.yaz(e.target.value); } else adiyla.yaz(e.target.value); etkinYaz(null); acikYaz(true); },
    // 4540 (2): dar ekranda alan yukarı alınır; liste altta yer bulur, sonuç gelince sıkışmaz.
    onFocus: (o: { currentTarget: HTMLElement }) => { if (typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 767px)').matches) o.currentTarget.scrollIntoView({ block: 'start' }); acikYaz(true); },
    onClick: () => acikYaz(true), onKeyDown: tusla,
    ...(kodla ? {
      // Tablodan kopyalanan hücre satır sonu ve sekme taşır; girdi bunları siler ya da boşluğa çevirir, kod bozulur.
      onPaste: (o: ClipboardEvent<HTMLInputElement>) => {
        const satirlar = o.clipboardData.getData('text').split(/[\r\n]+/).map((x) => (x.split('\t').find((h) => h.trim() !== '') ?? '').trim()).filter(Boolean);
        o.preventDefault();
        cokSatirYaz(satirlar.length > 1);
        if (satirlar.length !== 1) return;
        // Yazılmakta olan koda yapıştırılan parça imlecin yerine girer; bitmiş kodun üstüne yapıştırılan onun yerine geçer.
        const { selectionStart, selectionEnd } = o.currentTarget;
        const yeni = (kesin !== null ? satirlar[0]! : metin.slice(0, selectionStart ?? 0) + satirlar[0]! + metin.slice(selectionEnd ?? metin.length)).trim();
        yerelYaz(yeni); etkinYaz(null); acikYaz(true); kesinlestir(yeni);
      },
      onBlur: kutudanCik,
    } : {}),
  };
  const listeKutusu = (
    <div id={liste} ref={katman} className="sa-talep-sonuc tc-acilir-katman" role="listbox"
      aria-label={`Bulunan ${kartAdi} kartları`} hidden={!acik}>
      {acik && kodNotu !== null && <p className="sa-talep-not" role="status">{kodNotu}</p>}
      {acik && (kodNotu === null || kartlar.length > 0) && (sonuc.isPending ? <p className="sa-talep-not">Aranıyor</p>
        : sonuc.isError ? <p className="sa-talep-not">Kartlar okunamadı.</p>
          : kartlar.length === 0 ? <p className="sa-talep-not">{ara === '' ? `Seçilebilir ${kartAdi} kartı yok.` : 'Bu aramayla kart yok.'}</p>
            : kartlar.map((k, i) => (
              // Tıklama odağı girdiden almadan seçer; liste kapanmadan kalem dolar.
              <div key={k.no} id={`${liste}-${i}`} role="option" aria-selected={i === sira} className="sa-talep-secenek"
                onMouseDown={(o) => o.preventDefault()} onMouseMove={() => etkinYaz(i)} onClick={() => sec(k)}>
                <span className="sa-talep-no">{k.kod}</span>
                <span className="sa-talep-secenek-ad">{k.ad}</span>
                <span className="sa-talep-not">{[k.tur === undefined ? null : CINS_ADI[k.tur] ?? k.tur, k.kategori, k.birim].filter(Boolean).join(' · ')}</span>
                {k.onayBekliyor === true && <span className="sa-talep-secenek-rozet"><Rozet ton="uyari" gorunum="cizgi">Kart onay bekliyor</Rozet></span>}
              </div>
            )))}
      {/* 4463: CORE'da yoksa ya da azsa Logo'da da bakılır (kart B); malzeme yazabilen Logo kartını CORE'a alır, kart taslak açılır. */}
      {acik && ara.length >= 3 && (tur === 'hizmet' ? (
        <LogoHizmetBolumu metin={ara} kartIsteYolu={(h) => hizmetKartiYolu({ ...hizmet, ad: h.ad ?? h.kod, logoKodu: h.kod })}
          coredakiniSec={(h) => { kapat(); coredakiniSec(h.kod, h.ad ?? h.kod); }}
          adiylaYaz={(a) => { kapat(); serbesteGec?.(a); }} />
      ) : logo.bolum(ara))}
      {acik && serbesteGec && (
        <p className="sa-talep-liste-alt" onMouseDown={(o) => o.preventDefault()}>
          {adiyla === undefined
            ? <>Listede yok mu? <button type="button" className="sa-talep-bag" onClick={adiylaGec}>Adıyla yazın</button> (kart sonra bağlanır)</>
            : 'Listeden seçmezseniz kalem yazdığınız adla gider.'}
          {adiyla?.kartIstendi !== true && <>{' · '}<a className="sa-talep-bag" href={kartYolu} target="_blank" rel="noopener">Yeni kart aç</a></>}
        </p>
      )}
    </div>
  );
  return (
    <div className="sa-talep-ara" ref={kap} onBlur={(o) => { if (!kap.current?.contains(o.relatedTarget as Node | null)) kapat(); }}>
      <div className="sa-talep-acilir" ref={capa}>
        <input className="tc-alan-kutu" aria-label={adiyla === undefined ? ad : 'Kalem adı'} data-satir={tabloda} id={girdiKimligi} {...girdiOzellikleri}
          {...(adiyla === undefined ? {} : { placeholder: 'Kart arayın ya da adını yazın', maxLength: AD_SINIRI, required: true, 'aria-invalid': adiyla.hatali || undefined })} />
      </div>
      {!acik && kodNotu !== null && <span className={kodla?.kartsiz === true ? 'sa-talep-not' : 'sa-talep-alan-hata'} role="status">{kodNotu}</span>}
      {yarim && !kodla && (
        <span className="sa-talep-kaynak">{oneri === undefined && <Rozet ton="uyari">{SECILMEDI}</Rozet>}
          {oneri !== undefined ? <span className="sa-talep-not">Yazdığınız adla gider.</span>
            : serbesteGec ? <button type="button" className="sa-talep-bag" onClick={adiylaGec}>Bu adla yazın</button>
            : <span className="sa-talep-not">Yazdığınız talebe eklenmez; listeden seçin.</span>}</span>
      )}
      {acik && createPortal(listeKutusu, document.body)}
      {logo.pencere}
    </div>
  );
}

// 3100: kg ile alınan çubuk, levha, boruda adet giriş yardımcısıdır: adet yazılınca kg dolar, kg yazılınca yaklaşık adet görünür. Kayıt yine kg.
function AdetAlani({ k, degistir, sira }: { k: KalemTaslagi; degistir: (d: Partial<KalemTaslagi>) => void; sira: number }) {
  const kg = kalemParcaKg(k);
  if (kg === null) return <span className="sa-talep-not">–</span>;
  const miktar = miktarOku(k.miktar);
  const yaklasik = miktar === null || !(Number(miktar) > 0) || k.adet !== '' ? null : karsilikYaz({ miktar: String(Number(miktar) / kg), birim: 'adet' });
  // Parça bölünmez: kesirli adet kg'ı değiştirmez, uyarılır (virgül sessizce atılırsa 2,5 adet 25 olur).
  const kesirli = k.adet !== '' && !/^\d+$/.test(k.adet.trim());
  return (
    <>
      <input className="tc-alan-kutu sa-talep-sayi" aria-label="Adet" inputMode="numeric" value={k.adet} aria-invalid={kesirli || undefined} placeholder={yaklasik ?? 'Kaç parça'} disabled={kilitli(k)}
        onChange={(e) => {
          const adet = e.target.value;
          // Geçersiz adette kg boşalır: önceki tuşun hesapladığı kg kalıp sessizce gönderilmesin (Miktar zorunlu, form durur).
          degistir(/^\d+$/.test(adet.trim()) ? { adet, miktar: adettenKg(Number(adet.trim()), kg) } : adet.trim() === '' ? { adet } : { adet, miktar: '' });
        }} />
      {kesirli ? <span className="sa-talep-alan-hata" role="alert">Adet tam sayı olur; kesirli miktarı kg olarak yazın.</span>
        : <span className="sa-talep-not sa-talep-hucre-not">1 parça ≈ {kg.toLocaleString('tr-TR', { maximumFractionDigits: 2 })} kg</span>}
    </>
  );
}

// 3462 a: kartın föyündeki her alan ayrı sütun (kullanıcı 20.11). Sıra föyün sırasıdır; hiçbir kalemde dolu olmayan alan sütun olmaz.
// Çok değerli alan (standart, sertifika, durum...) virgülle birleşik metin değil, her değer ayrı etiket.
const FOY_SIRASI = ['Kalite', 'Form', 'Ölçü', 'Standart', 'Tolerans', 'Durum', 'İşlem', 'Yüzey', 'İstenen sertifikalar', 'Üretici ürün kodu', 'Menşei', 'GTİP', 'Açıklama'];
const FOY_BASLIGI: Record<string, string> = { Açıklama: 'Kart açıklaması', 'İstenen sertifikalar': 'Sertifikalar' };
const COK_DEGERLI = new Set(['Standart', 'Durum', 'İşlem', 'İstenen sertifikalar', 'Açıklama']);
const foyu = (k: KalemTaslagi): readonly { ad: string; deger: string }[] => k.kart?.ayrinti ?? k.foy;
function FoyHucresi({ ad, deger }: { ad: string; deger: string | undefined }) {
  if (deger === undefined) return <span className="sa-talep-not">–</span>;
  const parcalar = COK_DEGERLI.has(ad) ? deger.split(', ').filter(Boolean) : [deger];
  return parcalar.length > 1 || COK_DEGERLI.has(ad)
    ? <span className="sa-talep-etiketler">{parcalar.map((p) => <Rozet key={p} gorunum="cizgi">{p}</Rozet>)}</span>
    : <>{deger}</>;
}

// 3437-2: kalemin kabul sınırı tek satırda (Alternatif sütunu); sınırsız kalemde kartın zarfının tamamı geçerlidir.
export const kabulOzeti = (k: KabulSiniri | null): string => (k === null ? 'Kartın alternatif sınırı' : k.yalnizAyni ? 'Yalnız aynı malzeme' : [
  k.kaliteler === null ? null : k.kaliteler.length === 0 ? 'Kalite yalnız istenen' : `Kalite muadili: ${k.kaliteler.join(', ')}`,
  k.durumlar === null ? null : k.durumlar.length === 0 ? 'Durum yalnız istenen' : `Durum muadili: ${k.durumlar.join(', ')}`,
  k.payMm === null ? null : `Ölçü en çok +${k.payMm.toLocaleString('tr-TR')} mm`,
  k.sartliKabul ? 'Şartlı muadil kabul' : null,
].filter(Boolean).join(' · ') || 'Kartın alternatif sınırı');

const zarfKarti = (tur: TalepTuru, k: KalemTaslagi): number | null =>
  (tur !== 'malzeme' ? null : k.mevcut !== null ? k.zarfNo : k.kart?.hammadde === true ? k.kart.no : null);

function AlternatifOzeti({ no, emir, kabul, isaretSayisi }: { no: number; emir: number | null; kabul: KabulSiniri | null; isaretSayisi: number | null }) {
  const veri = useKabulZarfi(no, emir).data;
  const z = veri?.zarf;
  const toplam = veri?.alternatifKartlari?.length ?? null;
  // Kapalı zarfın gerekçesi hemen altındaki kabul sınırlarında yazar; burada tekrar edilmez.
  if (z?.kapali) return null;
  return (
    <p className="sa-talep-alternatif-ozet">
      <b>Alternatif</b> {kabulOzeti(kabul)}{isaretSayisi !== null && isaretSayisi > 0 && ` · ${toplam === null ? String(isaretSayisi) : `${String(isaretSayisi)}/${String(toplam)}`} alternatif kartı işaretli`}
    </p>
  );
}

// 3695: seçilen kartın her bilgisi (kod ve föy) ayrı etiketli hücre olarak kalemin altında açılır; tabloda yatay sütun olarak yer tutmaz.
// 4546: seçilen kartın bilgisi ayrıntının başında tek çerçevede: başlıkta ad ve kod, altında etiket-değer satırları hizalı.
function SecilenMalzeme({ tur, k }: { tur: TalepTuru; k: KalemTaslagi }) {
  const sira = (ad: string) => { const i = FOY_SIRASI.indexOf(ad); return i < 0 ? FOY_SIRASI.length : i; };
  const satirlar = [...foyu(k)].sort((a, b) => sira(a.ad) - sira(b.ad));
  // Föyü olmayan kartın adı ve kodu zaten kalem satırında yazar; çerçeve tekrar olmasın.
  if (satirlar.length === 0) return null;
  const baslik = tur === 'hizmet' ? 'Seçilen hizmet' : 'Seçilen malzeme';
  return (
    <section className="sa-secili-malzeme" aria-label="Seçilen malzeme">
      <p className="sa-secili-malzeme-bas">
        <span className="sa-talep-not">{baslik}</span>
        {k.kart !== null && <><b>{k.kart.ad}</b><span className="sa-talep-no">{k.kart.kod}</span></>}
      </p>
      <dl>
        {satirlar.map((x) => <div key={x.ad}><dt>{FOY_BASLIGI[x.ad] ?? x.ad}</dt><dd><FoyHucresi ad={x.ad} deger={x.deger} /></dd></div>)}
      </dl>
    </section>
  );
}

// 3462 a, 4088, 4439: her kalem ortak kalem tablosunda tek hizalı satır (malzeme, miktar, [adet], birim, termin, üretim emri); kart arama
// satırın kendi hücresindedir, "adıyla yaz" ve kart isteme bağlantısı arama listesinin altındadır. Alternatif, açıklama, föy ve
// teslimi bölme satırın altında açılan ayrıntıdadır: satır alta uzamaz.
export interface KalemHatasi { malzeme?: string; miktar?: string }
interface KalemOrtak {
  tur: TalepTuru; kategori: string; sira: number; k: KalemTaslagi;
  emirSecenekleri: readonly EmirSecenegi[];
  emirDegisir: boolean; degistir: (d: Partial<KalemTaslagi>) => void; hata: KalemHatasi;
  ustTermin: { gun: string; musteri: string | null };
}
// Seçilen emrin siparişi, yoksa kalemin geldiği kaynağınki (satış kalemi, listede olmayan emir).
const kalemMusteriTermini = (k: KalemTaslagi, emirler: KalemOrtak['emirSecenekleri']): string | null =>
  emirler.find((e) => e.deger === k.emirId)?.musteriTermini ?? k.musteriTermini;
const kalemAdi = (k: KalemTaslagi): string => k.mevcut?.id ?? k.anahtar;
const kalemParcaKg = (k: KalemTaslagi): number | null => (k.kart === null || kartiKayittaki(k) ? k.parcaKg : parcaKg(k.kart));
const adetVar = (k: KalemTaslagi): boolean => kalemParcaKg(k) !== null;
const agirliksizKg = (k: KalemTaslagi): boolean => k.kart !== null && kalemParcaKg(k) === null && k.kart.hammadde === true && (k.kart.birim ?? '').trim().toLocaleLowerCase('tr-TR') === 'kg';

const fasonBirimNotu = (k: KalemTaslagi): string | null => {
  const b = (kalemBirimi(k) ?? k.birim).trim();
  if (k.fason === null || b === '' || yazanBirim(k) === 'adet') return null;
  return `${k.fason.adet === null ? '' : `Emirde ${k.fason.adet} adet. `}${k.kart === null ? 'Miktarı' : `Bu kart ${b} ile alınır: miktarı`} ${b} olarak yazın. Parça kartında ${b} karşılığı yoksa dönüş siparişe elle bağlanır.`;
};

function MalzemeHucresi({ tur, kategori, sira, k, degistir, hata }: KalemOrtak) {
  const hizmet = tur === 'hizmet' ? { ad: k.ad, birim: k.birim, kategori, kalem: k.anahtar } : undefined;
  const birimNotu = fasonBirimNotu(k);
  const zarf = zarfKarti(tur, k);
  const alternatifDegistir = useCallback((l: number[]) => degistir({ alternatifKartlari: l }), [degistir]);
  useVarsayilanIsaretler(zarf, kartiYeni(k), k.alternatifKartlari, alternatifDegistir, k.emirId === '' ? null : Number(k.emirId));
  return (
    <div className="sa-talep-malzeme" id={`kalem-${kalemAdi(k)}-malzeme`} tabIndex={-1}>
      {k.mevcut !== null ? (
        <span className="sa-talep-secili-ad"><b>{k.ad}</b>{k.mevcut.bagli && <Rozet ton="uyari" gorunum="cizgi">Bağlı kalem</Rozet>}</span>
      ) : k.kart !== null ? (
        <span className="sa-talep-secili-ad">
          <span className="sa-talep-secili-im" title="Kart seçildi"><Simge ad="check" /></span>
          <span className="sa-talep-secili-metin"><b>{k.kart.ad}</b></span>
          {!kartKilitli(k) && <Dugme simge="edit" aria-label={`Kalem ${String(sira)}: kartı değiştir`} title="Kartı değiştir" onClick={() => { degistir(kartiBirak(k)); odakla(kodGirdisi(k)); }} />}
        </span>
      ) : kartKilitli(k) ? <span className="sa-talep-secili-ad"><b>{k.ad}</b></span> : (
        <>
        {k.istenenIslem !== null && <span className="sa-talep-istenen"><span className="sa-talep-not">İstenen işlem:</span> <b>{k.istenenIslem}</b></span>}
        <KartArama tur={tur} girdiKimligi={adGirdisi(k)} tabloda={`Kalem ${String(sira)}`} {...(hizmet === undefined ? {} : { hizmet })} sec={(kart) => degistir(kartSec(k, kart))} serbesteGec={(ad) => degistir({ serbest: true, istenenIslem: null, ...(ad === undefined ? {} : { ad }) })}
          {...(k.istenenIslem !== null ? { oneri: { ad: k.istenenIslem, yaz: (ad: string) => degistir({ ad: ad.trim() || k.istenenIslem! }) }, yerTutucu: 'Hizmet kartı seçin' } : k.serbest ? { adiyla: { ad: k.ad, yaz: (ad: string) => degistir({ ad }), hatali: hata.malzeme !== undefined, kartIstendi: k.acilanKart !== null } } : {})} />
        </>
      )}
      {hata.malzeme !== undefined && <span className="sa-talep-alan-hata">{hata.malzeme}</span>}
      {k.kayitli?.kilit != null && <span className="sa-talep-kaynak"><Rozet ton="uyari" gorunum="cizgi">{KILIT[k.kayitli.kilit].ad}</Rozet> {k.kaynak} <span className="sa-talep-not">{miktarKilitli(k) && k.kayitli.kilit === 'fason' ? 'Miktar ve uygulanacak malzeme üretim emrinden gelir.' : KILIT[k.kayitli.kilit].not}</span></span>}
      {k.kaynak && k.kayitli === null && <span className="sa-talep-kaynak"><Rozet ton="uyari" gorunum="cizgi">{k.isEmriId !== null ? 'Fason adım' : k.satisSatiriId !== null ? 'Satış siparişi' : 'Plan ihtiyacı'}</Rozet> {k.kaynak}</span>}
      {birimNotu !== null && <span className="sa-talep-kaynak" role="status"><Rozet ton="uyari">Birim farklı</Rozet> <span className="sa-talep-not">{birimNotu}</span></span>}
      {/* 4533 a: Logo'dan alınan kart onaylanınca talep onayı ve satın alma ilerler. */}
      {k.mevcut === null && k.kart?.onayBekliyor === true && <span className="sa-talep-kaynak"><Rozet ton="uyari" gorunum="cizgi">Kart onay bekliyor</Rozet></span>}
      {k.serbest && k.kart === null && k.mevcut === null && !kartKilitli(k) && <span className="sa-talep-kaynak"><Rozet ton="uyari">{k.istenenIslem === null ? 'Kartsız kalem' : SECILMEDI}</Rozet>
        {k.acilanKart !== null ? <span className="sa-talep-not"><span className="sa-talep-no">{k.acilanKart}</span> açıldı</span>
          : kartsizAd(k) !== k.ad.trim() ? <span className="sa-talep-not">Talepte adı: <b>{kartsizAd(k)}</b></span>
            : k.isEmriId === null && k.kayitli?.kilit !== 'fason' && <span className="sa-talep-not">Yazdığınız adla gider.</span>}
        {/* 3984: kartsız fason kalemi teklif ve onaydan sonra siparişte reddedilir; kart birimi adetten farklı olabilir, sonradan bağlanamaz. */}
        {(k.isEmriId !== null || k.kayitli?.kilit === 'fason') && <span className="sa-talep-not">Siparişe gitmesi için hizmet kartını şimdi seçin.</span>}</span>}
    </div>
  );
}

// Basılan ya da yazılan kutu kalkınca odak sayfaya düşer; imleç kişinin geçtiği başka alandan alınmaz.
const odakla = (kimlik: string) => {
  setTimeout(() => { if (document.activeElement === null || document.activeElement === document.body) document.getElementById(kimlik)?.focus(); }, 0);
};

// 5441: kartın kodu kendi alanındadır; seçilince ad ve birim karttan dolar, imleç miktara geçer.
function KodHucresi({ tur, kategori, sira, k, degistir }: KalemOrtak) {
  const kod = k.kart?.kod ?? k.mevcut?.kod ?? null;
  if (k.kart !== null || k.mevcut !== null || kartKilitli(k)) return kod === null || kod === '' ? <span className="sa-talep-not">–</span> : <span className="sa-talep-no sa-talep-kod">{kod}</span>;
  const sec = (kart: KartSecenegi) => {
    degistir(kartSec(k, kart));
    odakla(`kalem-${kalemAdi(k)}-miktar`);
  };
  return (
    <KartArama kodla={{ kod: k.kod, yaz: (yeni) => degistir({ kod: yeni }), ad: k.ad, kartsiz: k.serbest }} girdiKimligi={kodGirdisi(k)} tur={tur} etiket={`${TUR_ADI[tur]} kodu`} yerTutucu="Kodu girin" tabloda={`Kalem ${String(sira)}`} sec={sec}
      {...(tur === 'hizmet' ? { hizmet: { ad: k.ad, birim: k.birim, kategori, kalem: k.anahtar } } : {})}
      serbesteGec={(ad) => {
        degistir({ serbest: true, istenenIslem: null, ...(ad === undefined ? {} : { ad, kod: '' }) });
        // Odak kod kutusunda kalırsa kişinin yazdığı ad koda eklenir.
        if (ad === undefined) document.getElementById(adGirdisi(k))?.focus();
      }} />
  );
}

// Hizmetin yapılacağı parça kalemin satırındadır: ayrıntıda saklı kalınca talep parçasız gidiyordu.
function UygulananHucresi({ sira, k, emirDegisir, degistir }: KalemOrtak) {
  if (k.mevcut !== null) return k.mevcutUygulanan === null ? <span className="sa-talep-not">Belirtilmedi</span> : <span className="sa-talep-kalem-hucre"><span className="sa-talep-secili-metin">{k.mevcutUygulanan}</span><ParcaHali h={k.parcaHali} /></span>;
  // Kayıtlı talebe eklenen kalemde sunucu bu bağı almaz; seçtirip sessizce düşürmek yerine söylenir.
  if (!emirDegisir) return <span className="sa-talep-not">Kalem açıklamasına yazın</span>;
  if (kilitli(k)) return k.uygulanan === null ? <span className="sa-talep-not">Belirtilmedi</span> : <span className="sa-talep-kalem-hucre"><span className="sa-talep-secili-metin"><b>{k.uygulanan.ad}</b> <span className="sa-talep-no">{k.uygulanan.kod}</span></span><ParcaHali h={k.parcaHali} /></span>;
  return (
    <div className="sa-talep-malzeme">
      {k.uygulanan === null
        ? <KartArama tur="malzeme" etiket={UYGULANACAK} yerTutucu="Parça ya da kart" tabloda={`Kalem ${String(sira)}`} sec={(x) => degistir({ uygulanan: { no: x.no, kod: x.kod, ad: x.ad } })} />
        : (
          <span className="sa-talep-secili-ad">
            <span className="sa-talep-secili-im" title="Malzeme seçildi"><Simge ad="check" /></span>
            <span className="sa-talep-secili-metin"><b>{k.uygulanan.ad}</b> <span className="sa-talep-no">{k.uygulanan.kod}</span></span>
            <Dugme simge="edit" aria-label={`Kalem ${String(sira)}: uygulanacak malzemeyi değiştir`} title="Uygulanacak malzemeyi değiştir" onClick={() => degistir({ uygulanan: null, parcaHali: undefined })} />
          </span>
        )}
      <ParcaHali h={k.parcaHali} />
    </div>
  );
}

function KalemHucresi({ sutun, ...o }: KalemOrtak & { sutun: string }) {
  const { tur, sira, k, emirSecenekleri, emirDegisir, degistir, hata, ustTermin } = o;
  const birim = kalemBirimi(k);
  const ad = kalemAdi(k);
  if (sutun === 'kod') return <KodHucresi {...o} />;
  if (sutun === 'malzeme') return <MalzemeHucresi {...o} />;
  if (sutun === 'uygulanan') return <UygulananHucresi {...o} />;
  if (sutun === 'miktar') {
    const karsilik = k.kart !== null ? kartKarsiligi(k.kart, miktarOku(k.miktar)) : null;
    return (
      <>
        <input id={`kalem-${ad}-miktar`} className="tc-alan-kutu sa-talep-sayi" aria-label={`Miktar${birim ? ` (${birim})` : ''}`} inputMode="decimal" placeholder="2,5" required
          aria-invalid={hata.miktar !== undefined || undefined} value={k.miktar} disabled={miktarKilitli(k)} onChange={(e) => degistir({ miktar: e.target.value, adet: '' })} />
        {hata.miktar !== undefined && <span className="sa-talep-alan-hata">{hata.miktar}</span>}
        {karsilik !== null && <span className="sa-talep-not sa-talep-hucre-not" aria-live="polite">{karsilik}</span>}
        {agirliksizKg(k) && <span className="sa-talep-not sa-talep-hucre-not">Kartta parça ağırlığı yok; adet karşılığı hesaplanamaz.</span>}
      </>
    );
  }
  if (sutun === 'adet') return <AdetAlani k={k} degistir={degistir} sira={sira} />;
  if (sutun === 'birim') {
    return birim !== null || kartKilitli(k) ? <>{birim ?? k.birim}</> : k.serbest && k.kart === null
      ? <input className="tc-alan-kutu sa-talep-birim" aria-label="Birim" value={k.birim} maxLength={20} required placeholder={tur === 'hizmet' ? 'saat' : 'adet'} onChange={(e) => degistir(birimiUydur(k, { birim: e.target.value }))} />
      : <span className="sa-talep-not">–</span>;
  }
  if (sutun === 'termin') {
    const termin = kalemMusteriTermini(k, emirSecenekleri);
    return (
      <>
        <input className="tc-alan-kutu" type="date" aria-label="Kalemin ihtiyaç tarihi" value={k.termin} onChange={(e) => degistir({ termin: e.target.value })} />
        {/* Üstteki alanın altında yazanla aynıysa yinelenmez. */}
        {termin !== null && (termin !== ustTermin.musteri || k.termin !== ustTermin.gun) && <span className="sa-talep-not sa-talep-hucre-not">{musteriTerminiMetni(termin, k.termin)}</span>}
      </>
    );
  }
  const secilenEmir = emirSecenekleri.find((e) => e.deger === k.emirId);
  return (
    <>
    {/* Kilitli emrin numarası kutuda kesilmeden okunur. */}
    {k.kayitli !== null && emirKilitli(k) ? <span className="sa-talep-no">{secilenEmir?.no ?? k.emirNo ?? '–'}</span> : (
      <EmirSecimi etiket="Kalemin üretim emri" bos="Bağlı değil" emirler={emirSecenekleri} deger={k.emirId} listedeYok={k.emirNo ?? `Emir #${k.emirId}`}
        disabled={!emirDegisir || emirKilitli(k)} sec={(emirId) => degistir({ emirId })} />
    )}
    {/* Emir sonradan değişmez ama işaret talep düzenlenirken de değişir. */}
    {tur === 'malzeme' && (
      <IsaretKutusu etiket="Emre rezerve et" checked={k.emirId !== '' && k.emreRezerve} disabled={k.emirId === ''}
        title={k.emirId === '' ? 'Üretim emri seçilince işaretlenir.' : 'İşaretliyse gelen malzeme bu emre ayrılır; değilse sıradaki emirlere ve serbest stoka gider.'}
        onChange={(e) => degistir({ emreRezerve: e.target.checked })} />
    )}
    </>
  );
}

const YOK: readonly KalemAlternatifKarti[] = [];
function KalemAyrintisi({ tur, sira, k, emirSecenekleri, degistir, bol }: KalemOrtak & { bol: (() => void) | null }) {
  const zarf = zarfKarti(tur, k);
  const emir = k.emirId === '' ? null : Number(k.emirId);
  const alternatifDegistir = useCallback((l: number[]) => degistir({ alternatifKartlari: l }), [degistir]);
  const secilenEmir = emirSecenekleri.find((e) => e.deger === k.emirId);
  return (
    <div className="sa-talep-ayrinti-ic">
      {/* 4546: önce seçilen kart, sonra kalemin yazılan alanları yan yana (dar ekranda alt alta). */}
      <SecilenMalzeme tur={tur} k={k} />
      {/* Kutu dar ekranda numarayı kesebilir: tam numara ve parça burada yazılır. */}
      {secilenEmir && <p className="sa-talep-not">Üretim emri: {secilenEmir.baslik}</p>}
      {k.kaynak && k.kayitli === null && (
        <p className="sa-talep-not">{k.isEmriId !== null ? 'Bağ talebe taşınır; talep açılınca ön talep listeden düşer.' : k.satisSatiriId !== null ? 'Bağ talebe taşınır; talep açılınca kalem ön talep listesinden düşer. Kart siparişteki karttır.' : 'Talep açılınca miktarı ön talepten düşer; plan değişirse kalan yeniden hesaplanır.'}</p>
      )}
      <div className="sa-talep-ayrinti-alanlar">
        <Girdi etiket="Kalem açıklaması" value={k.aciklama} maxLength={500} placeholder="Ölçü, marka, kullanım yeri" onChange={(e) => degistir({ aciklama: e.target.value })} />
      </div>
      {zarf !== null && <AlternatifOzeti no={zarf} emir={emir} kabul={k.kabul} isaretSayisi={k.alternatifKartlari?.length ?? (kartiYeni(k) ? null : k.alternatifOnceki.length)} />}
      {zarf !== null && <KabulSinirlari no={zarf} kabul={k.kabul} degistir={(kabul, kabulHatali) => degistir({ kabul, kabulHatali })} />}
      {zarf !== null && (
        <AlternatifKartlari no={zarf} sira={sira} secili={k.alternatifKartlari} onceki={kartiYeni(k) ? YOK : k.alternatifOnceki} yeni={kartiYeni(k)} degistir={alternatifDegistir} emir={emir}
          yenile={k.alternatifYenile} yenileDegistir={(l) => degistir({ alternatifYenile: l })} />
      )}
      {bol && <div><Dugme simge="layers" aria-label={`Kalem ${String(sira)}: teslimi böl`} onClick={bol}>Teslimi böl</Dugme></div>}
    </div>
  );
}

// Kapalı ayrıntının düğmesinde okunan özet: içinde ne olduğu.
const ayrintiOzeti = (tur: TalepTuru, k: KalemTaslagi): string => [
  k.aciklama.trim() !== '' ? 'Açıklama yazılı' : 'Açıklama',
  foyu(k).length > 0 ? 'malzeme bilgisi' : null,
  zarfKarti(tur, k) === null ? null : (k.alternatifKartlari?.length ?? 0) > 0 ? `alternatif, ${String(k.alternatifKartlari!.length)} alternatif kartı işaretli` : 'alternatif',
].filter(Boolean).join(', ');

// 5124: talebin yeni talepte kendiliğinden dolan alanları; düzenlemede hepsi yazılır. Türü değişmez: kalemlerin kartları türe bağlıdır.
interface UstAlanlar { baslik: string; birim: string; oncelik: 'dusuk' | 'normal' | 'acil'; talepEden: SeciliKayit | null }
function TamUstAlanlar({ tam, ust, degistir, birimler, hatali }: {
  tam: NonNullable<Talebim['duzenleme']>; ust: UstAlanlar; degistir: (d: Partial<UstAlanlar>) => void; birimler: readonly string[]; hatali: boolean;
}) {
  return (
    <>
      <FormHucre genislik="tam">
        <div id="talep-baslik"><Girdi etiket="Başlık" required value={ust.baslik} maxLength={160} onChange={(e) => degistir({ baslik: e.target.value })} {...(hatali ? { hata: 'Başlık yazın.' } : {})} /></div>
      </FormHucre>
      <FormHucre genislik="kisa">
        {tam.talepEdenDegisir
          ? <div className="sa-talep-tur-alan"><span className="tc-alan-etiket" aria-hidden="true">Talep eden</span><KayitSecici etiket="Talep eden" deger={ust.talepEden} yol="/satin-alma-talepleri/talep-eden-ara" simge="user" sec={(x) => { if (x !== null) degistir({ talepEden: { id: x.id, kod: x.kod, ad: x.ad } }); }} /></div>
          : <Girdi etiket="Talep eden" readOnly value={ust.talepEden?.ad ?? ''} ipucu="Talep edeni satın alma değiştirir." />}
      </FormHucre>
      <FormHucre genislik="kisa">
        <Secim etiket="Bölüm" value={ust.birim} onChange={(e) => degistir({ birim: e.target.value })}
          secenekler={[{ deger: '', baslik: 'Seçilmedi' }, ...[...new Set([...birimler, ...(tam.birim === null ? [] : [tam.birim])])].map((x) => ({ deger: x, baslik: x }))]} />
      </FormHucre>
      <FormHucre genislik="kisa"><Girdi etiket="Talep türü" readOnly value={TUR_ADI[tam.tur]} ipucu="Talebin türü düzenlemede değişmez." /></FormHucre>
      <FormHucre genislik="kisa">
        <Secim etiket="Öncelik" value={ust.oncelik} onChange={(e) => degistir({ oncelik: e.target.value as UstAlanlar['oncelik'] })}
          secenekler={[{ deger: 'normal', baslik: 'Normal' }, { deger: 'acil', baslik: 'Acil' }, { deger: 'dusuk', baslik: 'Düşük' }]} />
      </FormHucre>
    </>
  );
}

// Ana sayfadan satın alma talebi (kart #375): talep oturumdaki kişi adına açılır; fiyat, teklif ve tedarikçi burada yoktur.
// 2871-1 a: `duzenlenen` verilirse form o talebin taslağını düzenler (tür ve emir değişmez); kayıt talebimi-duzenle ucuna sürümle gider.
// 5124: sunucu `duzenleme` değerlerini verdiyse formun bütün alanları yazılır (`tam`): başlık, bölüm, talep eden, öncelik, emir, proje ve her
// kalemin kartı, uygulanan malzemesi, emri. Kaydet talebi onaya göndermez; ikinci düğme kaydedip gönderir.
// 2876: `guncelleme` ile aynı form teklif toplanan talebin güncelleme talebini açar; eski talep değişmez, yeni talep ona bağlanır.
export function TalepAc({ taslak = null, taslakEmri = null, taslakBitti, duzenlenen = null, duzenlemeBitti, guncelleme = false, vazgecildi, kirliBildir }: {
  taslak?: readonly OnTalep[] | null; taslakEmri?: number | null; taslakBitti?: (gonderildi: boolean) => void; duzenlenen?: Talebim | null; duzenlemeBitti?: () => void;
  guncelleme?: boolean;
  /** Vazgeç basıldı; kapatmayı (gerekirse sorarak) çağıran yapar. */
  vazgecildi?: () => void;
  /** `not`: kapatılırsa gönderilmemiş kalacak ikinci talep. */
  kirliBildir?: (kirli: boolean, not: string | null) => void;
} = {}) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const projeAcabilir = useOturum().data?.islemler.includes('projeler.yaz') === true;
  const [tur, turYaz] = useState<TalepTuru>('malzeme');
  const [kalemler, kalemlerYaz] = useState<KalemTaslagi[]>(() => [bosKalem()]);
  const [tarih, tarihYaz] = useState('');
  const [aciklama, aciklamaYaz] = useState('');
  // Tür kategoriden gelir. `digerKategori`: sırada bekleyen öbür türün kalemleriyle birlikte duran kategori.
  const [kategori, kategoriYaz] = useState('');
  const [digerKategori, digerKategoriYaz] = useState('');
  const [emirId, emirIdYaz] = useState('');
  // 4507: emre bağlı talebin projesi emirden gelir (sunucu da öyle yazar); seçim yalnız hiçbir kalemi emre bağlı olmayan talepte gönderilir.
  const [projeId, projeIdYaz] = useState('');
  const tam = duzenlenen !== null && !guncelleme ? duzenlenen.duzenleme ?? null : null;
  const [ust, ustYaz] = useState<UstAlanlar>({ baslik: '', birim: '', oncelik: 'normal', talepEden: null });
  const [hata, hataYaz] = useState<string | null>(null);
  const [uyariNo, uyariNoYaz] = useState(0);
  const uyar = (metin: string | null) => { hataYaz(metin); uyariNoYaz((n) => n + 1); };
  // 4088: eksik ve yanlış alan alanın altında yazar, eylem çubuğunda alana götüren özet olarak toplanır; ilk gönderme denemesinden sonra görünür.
  const [denendi, denendiYaz] = useState(false);
  const [cizimler, cizimlerYaz] = useState<SecilenCizim[]>([]);
  // 5442, kullanıcı kararı a: hizmet ayrı taleptir. Form bir türde doluyken seçilen öbür türün kalemleri burada bekler; talep gönderilince
  // form aynı emirle o türe geçer. `acilan`: geçişten önce açılan talep.
  const [sirada, siradaYaz] = useState<KalemTaslagi[]>([]);
  const [acilan, acilanYaz] = useState<{ no: string; durum: string } | null>(null);
  // Hızlı ikinci basış, kişinin daha görmediği ikinci talebi göndermesin.
  const [gecisKilidi, gecisKilidiYaz] = useState(false);
  useEffect(() => {
    if (!gecisKilidi) return undefined;
    const z = setTimeout(() => gecisKilidiYaz(false), GECIS_KILIDI_MS);
    return () => clearTimeout(z);
  }, [gecisKilidi]);
  const digerTur: TalepTuru = tur === 'malzeme' ? 'hizmet' : 'malzeme';
  // Komutun kimliği başarıya ya da formun değişmesine kadar korunur: ağ kopup elle yeniden gönderilen talep ikinci kez açılmaz (KD-010).
  const [kimlik, kimlikYaz] = useState(yeniIstekKimligi);
  useLayoutEffect(() => { kimlikYaz(yeniIstekKimligi()); }, [tur, kalemler, tarih, aciklama, kategori, emirId, projeId]);
  // Ön talepten gelince form dolar: fasonda hizmet ve emir tekse o emir, planda malzeme; en erken gereken gün
  // plandan gelir, planda olmayanın tarihi boş kalır (4702).
  useEffect(() => {
    if (taslak === null || taslak.length === 0) return;
    const emirler = [...new Set(taslak.map((o) => (o.kaynak === 'fason' ? o.uretimEmriId : null)))];
    turYaz(taslak.every((o) => o.kaynak !== 'fason') ? 'malzeme' : 'hizmet');
    kalemlerYaz(taslak.flatMap(ontalepKalemleri));
    tarihYaz(taslak.flatMap((o) => (o.gerekenTarih === null ? [] : [o.gerekenTarih])).sort()[0] ?? '');
    emirIdYaz(emirler.length === 1 && emirler[0] !== null ? String(emirler[0]) : '');
    kategoriYaz('');
    hataYaz(null);
  }, [taslak]);
  useEffect(() => {
    if (duzenlenen === null) return;
    const d = guncelleme ? undefined : duzenlenen.duzenleme;
    if (d !== undefined) {
      turYaz(d.tur === 'malzeme' ? 'malzeme' : 'hizmet');
      kalemlerYaz(duzenlenen.kalemler.map((x) => tamKalem(x, d.fasonAdetleri)));
      tarihYaz(duzenlenen.ihtiyacTarihi?.slice(0, 10) ?? '');
      aciklamaYaz(duzenlenen.aciklama ?? '');
      kategoriYaz(duzenlenen.kategori ?? '');
      emirIdYaz(d.uretimEmriId === null ? '' : String(d.uretimEmriId));
      projeIdYaz(d.projeId === null ? '' : String(d.projeId));
      ustYaz({ baslik: duzenlenen.baslik, birim: d.birim ?? '', oncelik: duzenlenen.oncelik ?? 'normal',
        talepEden: d.talepEdenKisiId === null ? null : { id: d.talepEdenKisiId, kod: '', ad: duzenlenen.talepEdenAdi ?? '' } });
      hataYaz(null);
      return;
    }
    turYaz(duzenlenen.kalemler.every((x) => x.uygulanan !== null || x.fasonAdim !== null) ? 'hizmet' : 'malzeme');
    // Kalemin termini gelmezse (eski cevap) talebin terminidir.
    kalemlerYaz(duzenlenen.kalemler.map((x) => { const m = mevcutKalem(x); return m.termin === '' ? { ...m, termin: duzenlenen.ihtiyacTarihi?.slice(0, 10) ?? '' } : m; }));
    tarihYaz(duzenlenen.ihtiyacTarihi?.slice(0, 10) ?? '');
    aciklamaYaz(duzenlenen.aciklama ?? '');
    kategoriYaz(duzenlenen.kategori ?? '');
    emirIdYaz('');
    hataYaz(null);
  }, [duzenlenen, guncelleme]);
  // Kirlilik, kişinin forma ilk dokunduğu andaki içeriğe göredir: ön talepten, düzenlenen talepten ve kartın varsayılanlarından
  // kendiliğinden dolan alan değişiklik sayılmaz.
  const icerik = JSON.stringify([tur, kalemler, tarih, aciklama, kategori, emirId, projeId, cizimler, ust, sirada]);
  const [ilkIcerik, ilkIcerikYaz] = useState<string | null>(null);
  const dokunuldu = () => { ilkIcerikYaz((x) => x ?? icerik); };
  const kirli = ilkIcerik !== null && ilkIcerik !== icerik;
  const kapanisNotu = sirada.length > 0 ? `Sırada bekleyen ${kalemAdlari(digerTur, sirada.length)} de gönderilmedi.`
    : acilan !== null ? `${acilan.no} açıldı; ekrandaki ${TUR_ADI[tur].toLocaleLowerCase('tr-TR')} talebi daha gönderilmedi.` : null;
  useLayoutEffect(() => { kirliBildir?.(kirli, kapanisNotu); }, [kirli, kapanisNotu, kirliBildir]);
  useAyrilmaUyarisi('Satın alma talebi', kirli);
  const kategoriler = useQuery({ queryKey: anahtarlar.kategoriSecenekleri, queryFn: () => cagri.get('/satin-alma-talepleri/kategori-secenekleri', SURE) });
  const acilabilir = kategoriler.data?.kategoriler;
  const digerinKategorisi = () => (digerKategori !== '' ? digerKategori : hazirKategori(acilabilir ?? [], digerTur)?.ad ?? '');
  // Emir, tarih ve çizim iki talepte de aynıdır; açıklama gönderilen talebindir, kategori öbür türünkidir.
  const siradakineGec = (giden: { no: string; durum: string }) => {
    turYaz(digerTur); kalemlerYaz(sirada); siradaYaz([]); acilanYaz(giden); gecisKilidiYaz(true);
    aciklamaYaz(''); kategoriYaz(digerinKategorisi()); digerKategoriYaz(''); hataYaz(null); denendiYaz(false);
  };
  const temizle = () => { kalemlerYaz([bosKalem()]); tarihYaz(''); aciklamaYaz(''); kategoriYaz(''); digerKategoriYaz(''); emirIdYaz(''); projeIdYaz(''); hataYaz(null); cizimlerYaz([]); denendiYaz(false); siradaYaz([]); acilanYaz(null); };
  // 3442-2: talep açılınca seçilen çizimler bağlanır; bağlanamayan çizim talebi geri almaz, kişiye söylenir.
  const cizimleriBagla = async (talepId: string, no: string) => {
    const l = cizimler;
    let olmayan = 0;
    for (const c of l) { try { await cizimBagla(talepId, c); } catch { olmayan += 1; } }
    if (olmayan > 0) bildir('hata', `${no}: ${String(olmayan)} çizim eklenemedi; Talepler'de talebi açıp yeniden ekleyin.`);
  };
  // Onayı kaldırılmış ya da reddedilmiş talep kaydedilince kendiliğinden onaya gitmez; gönderme ayrı düğmedir.
  const yenidenGider = tam !== null && duzenlenen?.durum === 'talep_onayda';
  const duzenleme = useMutation({
    mutationFn: ({ id, govde }: { id: string; govde: TalebimiDuzenleGovdesi }) => (guncelleme
      ? tekrarKorumaliGonder((deneme) => cagri.post('/satin-alma-talepleri/:id/guncelleme-ac', { parametre: { id }, govde: { ...govde, id: kimlik }, ...deneme, ...SURE }),
        { ...SURE, istekKimligi: kimlik })
      : cagri.post('/satin-alma-talepleri/:id/talebimi-duzenle', { parametre: { id }, govde, ...SURE })),
    onSuccess: async (t, { govde }) => {
      if (guncelleme) await cizimleriBagla(t.id, t.no);
      bildir('tamam', guncelleme && duzenlenen !== null ? `${t.no} güncelleme talebi olarak açıldı; ${duzenlenen.no} yerinde duruyor.`
        : govde.gonder === true ? (duzenlenen?.onayiKaldirildi?.surdur === true ? `${t.no} kaydedildi; talep kaldığı yerden sürüyor.` : `${t.no} kaydedildi ve yeniden onaya gönderildi.`)
          : yenidenGider ? `${t.no} kaydedildi; henüz onaya gönderilmedi.` : `${t.no} güncellendi.`);
      temizle();
      void istemci.invalidateQueries({ queryKey: anahtarlar.taleplerimHepsi });
      void istemci.invalidateQueries({ queryKey: anahtarlar.ozet });
      duzenlemeBitti?.();
    },
    onError: (h) => uyar(h instanceof ApiHatasi && h.sunucuIletisi ? h.sunucuIletisi : 'Talep kaydedilemedi; yeniden deneyin.'),
  });
  const bagli = kalemler.some((k) => k.isEmriId !== null || k.satisSatiriId !== null);
  // Öneriden eklenen adım sıraya geçebilir; başka sayfadan bağlı gelen kalemin türü değişmez.
  const turKilitli = kalemler.some((k) => (k.isEmriId !== null || k.satisSatiriId !== null) && k.oneri === null);
  // Yazılmış kalem tür değişince silinmez, kategorisiyle birlikte kendi talebi için sıraya geçer.
  const turDegistir = (t: 'malzeme' | 'hizmet', yeniKategori: string) => {
    if (t !== tur) {
      turYaz(t);
      kalemlerYaz(sirada.length > 0 ? sirada : [bosKalem({ termin: tarih, emirId })]);
      siradaYaz(kalemler.filter((k) => !bosMu(k)));
      digerKategoriYaz(kategori);
    }
    kategoriYaz(yeniKategori);
  };
  const kategoriSec = (k: AcilabilirKategori) => turDegistir(k.tur === 'ikisi' ? (tur === 'malzeme' ? 'malzeme' : 'hizmet') : k.tur, k.ad);
  const seciliKategori = acilabilir?.find((k) => k.ad === kategori) ?? null;
  // Kişinin tek kategorisi varsa o, ön talepten ve emrin önerisinden gelende ihtiyacın kategorisi seçili gelir.
  const kaynaktan = bagli || (taslak !== null && taslak.length > 0) || kalemler.some((k) => k.oneri !== null);
  useEffect(() => {
    if (duzenlenen !== null || kategori !== '' || acilabilir === undefined) return;
    // Üretim adımından eklenen hizmet, kişinin tek kategorisi malzeme de olsa formda kalır; kategorisini sunucu verir.
    const tek = acilabilir.length === 1 && (turuneUyar(acilabilir[0]!, tur) || kalemler.every(bosMu)) ? acilabilir[0]! : null;
    const k = tek ?? (kaynaktan ? hazirKategori(acilabilir, tur) : null);
    if (k !== null) turDegistir(k.tur === 'ikisi' ? (tur === 'malzeme' ? 'malzeme' : 'hizmet') : k.tur, k.ad);
  });
  const kategoriEksik = duzenlenen === null && kategori === '' && !bagli;
  const emirler = useQuery({ queryKey: anahtarlar.acikEmirler, queryFn: () => cagri.get('/satin-alma-acik-emirler', SURE) });
  const projeler = useQuery({ queryKey: ['satin-alma', 'proje-secenekleri'], queryFn: () => cagri.get('/satin-alma-talepleri/proje-secenekleri', SURE), enabled: duzenlenen === null || tam !== null,
    // Listede olmayan proje yeni sekmede açılır; dönünce burada olmalıdır.
    ...(duzenlenen === null ? { staleTime: 0, refetchOnWindowFocus: true } : {}) });
  // Taslak bir üretim emrinden geldiyse (3364) emir seçili gelir; eksiklerin hepsi istenmişse boş forma da bağ taşınır. Görünen gönderilendir:
  // emir açık emirler listesinde yoksa (planlı ya da başlamış değil) seçim boş kalır.
  // Bir kez yazılır: liste yeniden okununca kullanıcının elle değiştirdiği seçim geri alınmaz.
  const emirListesi = emirler.data?.emirler;
  const yazilanEmir = useRef<{ emir: number; taslak: readonly OnTalep[] | null } | null>(null);
  useEffect(() => {
    if (taslakEmri === null || emirListesi === undefined) return;
    if (yazilanEmir.current?.emir === taslakEmri && yazilanEmir.current.taslak === taslak) return;
    yazilanEmir.current = { emir: taslakEmri, taslak };
    const emir = emirListesi.some((e) => e.id === taslakEmri) ? String(taslakEmri) : '';
    emirIdYaz(emir);
    kalemlerYaz((l) => l.map((x) => (x.emirId === '' && x.mevcut === null ? { ...x, emirId: emir } : x)));
  }, [taslakEmri, taslak, emirListesi]);
  // 3462 a: üstteki termin ve emir varsayılandır; değişince boş ya da eski varsayılanı taşıyan kalemler izler, elle değiştirilen kalem kalır.
  const varsayilanTermin = (yeni: string) => {
    const izle = (l: KalemTaslagi[]) => l.map((x) => (x.termin === '' || x.termin === tarih ? { ...x, termin: yeni } : x));
    kalemlerYaz(izle); siradaYaz(izle);
    tarihYaz(yeni);
  };
  const varsayilanEmir = (yeni: string) => {
    const izle = (l: KalemTaslagi[]) => l.map((x) => (!emirKilitli(x) && x.oneri === null && (x.emirId === '' || x.emirId === emirId) ? { ...x, emirId: yeni } : x));
    kalemlerYaz(izle); siradaYaz(izle);
    emirIdYaz(yeni);
  };
  const tumuneUygula = () => kalemlerYaz((l) => l.map((x) => ({
    ...x, termin: tarih, ...((duzenlenen === null || tam !== null) && !emirKilitli(x) && x.oneri === null ? { emirId } : {}),
  })));
  const projeEmri = emirId !== '' ? emirId : (kalemler.find((x) => x.emirId !== '')?.emirId ?? '');
  const bagliEmir = (emirler.data?.emirler ?? []).find((e) => String(e.id) === projeEmri);
  // Talebin kendi emri kapanmış ya da daha başlamamış olabilir; açık listede yoksa projesi kayıttan okunur.
  const kayitliEmir = duzenlenen?.kalemler.some((x) => String(x.uretimEmriId) === projeEmri) === true;
  const emirProjesi = bagliEmir?.proje ?? (bagliEmir === undefined && kayitliEmir ? duzenlenen?.proje ?? null : null);
  const genelProje = duzenlenen === null ? seciliKategori?.genelProje ?? null : null;
  // Emirli talebin projesi emirdedir; üretim adımından ve satıştan gelen ihtiyacı projesizlik durdurmaz (sunucu da böyle karar verir).
  const projeEksik = duzenlenen === null && !kategoriEksik && !bagli && projeEmri === '' && projeId === '' && genelProje === null;
  const kalemEmirleri = new Set(kalemler.map((x) => x.emirId));
  const yeniCizim = duzenlenen === null || guncelleme;
  const oneriBaglari: OneriBaglari = {
    malzemeNolari: kalemler.flatMap((k) => [k.kart?.no ?? k.malzemeNo, k.uygulanan?.no ?? null]).filter((n): n is number => n !== null),
    emirIdler: [emirId, ...kalemler.map((k) => k.emirId)].filter((x) => x !== '').map(Number),
    projeId: projeEmri === '' && projeId !== '' ? Number(projeId) : null,
  };
  // Çizim bölümü kalemlerin altında, çoğu ekranda görünür alanın dışındadır.
  const cizimBolumu = useRef<HTMLElement>(null);
  const cizimeGit = () => { cizimBolumu.current?.scrollIntoView({ block: 'center' }); cizimBolumu.current?.focus({ preventScroll: true }); };
  const emirTermini = bagliEmir?.musteriTermini ?? null;
  // Emir seçilince elle seçilen proje bırakılır: emir kalkınca eski seçim geri gelip gönderilmesin.
  useEffect(() => { if (projeEmri !== '') projeIdYaz(''); }, [projeEmri]);
  // Fason adımın ya da düzenlenen talebin emri açık listede yoksa da numarasıyla seçili görünür.
  const kaynakEmirleri = new Map([
    ...(taslak ?? []).flatMap((o): [string, string][] => (o.kaynak === 'fason' ? [[String(o.uretimEmriId), o.emirNo]] : [])),
    ...(tam === null ? [] : duzenlenen!.kalemler.flatMap((x): [string, string][] => (x.uretimEmriId == null || x.uretimEmriNo == null ? [] : [[String(x.uretimEmriId), x.uretimEmriNo]]))),
  ]);
  const acikEmirSecenekleri = (emirler.data?.emirler ?? []).map((e) => ({ deger: String(e.id), baslik: `${e.emirNo} · ${e.parcaNo} ${e.parcaAd}`, no: e.emirNo, parca: `${e.parcaNo} ${e.parcaAd}`, proje: e.proje ? `${e.proje.kod} · ${e.proje.ad}` : null, musteriTermini: e.musteriTermini ?? null }));
  const emirSecenekleri = [
    ...[...kaynakEmirleri].filter(([id]) => !acikEmirSecenekleri.some((e) => e.deger === id)).map(([deger, no]) => ({ deger, baslik: no, no, parca: '', proje: null, musteriTermini: null })),
    ...acikEmirSecenekleri,
  ];
  const gonder = useMutation({
    mutationFn: (govde: HizliAcGovdesi) =>
      tekrarKorumaliGonder((deneme) => cagri.post('/satin-alma-talepleri/hizli-ac', { govde, ...deneme, ...SURE }), { ...SURE, istekKimligi: govde.id }),
    onSuccess: async (t) => {
      await cizimleriBagla(t.id, t.no);
      const durum = t.durum === 'talep_onayda' ? 'onay bekliyor' : 'satın almaya düştü';
      void istemci.invalidateQueries({ queryKey: anahtarlar.taleplerimHepsi });
      void istemci.invalidateQueries({ queryKey: anahtarlar.ozet });
      void istemci.invalidateQueries({ queryKey: anahtarlar.onTalepler });
      void istemci.invalidateQueries({ queryKey: ONERI_ANAHTARI });
      void istemci.invalidateQueries({ queryKey: anahtarlar.kategoriSecenekleri });
      if (sirada.length > 0) {
        siradakineGec({ no: t.no, durum });
        return;
      }
      bildir('tamam', `${t.no} açıldı; ${durum}.`);
      temizle();
      taslakBitti?.(true);
    },
    onError: (h) => uyar(h instanceof ApiHatasi && h.sunucuIletisi ? h.sunucuIletisi : 'Talep gönderilemedi; yeniden deneyin.'),
  });
  // Emri ya da kartı değişen malzeme kalemi artık öneri değildir.
  const degistir = (anahtar: string, d: Partial<KalemTaslagi>) => kalemlerYaz((l) => l.map((k) => (k.anahtar !== anahtar ? k
    : { ...k, ...d, ...(k.isEmriId === null && ('emirId' in d || ('kart' in d && d.kart?.no !== k.kart?.no)) ? { oneri: null } : {}) })));

  // Pencereye dönünce yeniden okunur: başkası aynı emre talep açmış olabilir.
  const oneriIstegi = (emir: string, sure = SURE) => ({
    queryKey: [...ONERI_ANAHTARI, emir], queryFn: () => cagri.get('/satin-alma-talepleri/emir-onerileri', { sorgu: { emir }, ...sure }), staleTime: 0, retry: false,
  });
  const emirOnerileri = useQuery({ ...oneriIstegi(emirId), enabled: duzenlenen === null && emirId !== '', refetchOnWindowFocus: true });
  const formBos = kalemler.every(bosMu);
  const ayriTalep = (t: 'malzeme' | 'hizmet') => t !== tur && !formBos;
  const turunKalemleri = (t: 'malzeme' | 'hizmet') => (t === tur ? kalemler.filter((k) => !bosMu(k)) : sirada);
  // Öneriden gelen ya da miktarı boş kalem büyür; kişinin miktarını yazdığı kaleme dokunulmaz, fark ayrı kalem olur.
  const buyuyen = (l: readonly KalemTaslagi[], no: number) => l.find((k) => ayniKalem(k, emirId, no) && (k.oneri !== null || k.miktar.trim() === ''));
  const kalemleriEkle = (t: 'malzeme' | 'hizmet', ekle: (l: KalemTaslagi[]) => KalemTaslagi[]) => {
    if (ayriTalep(t)) { siradaYaz(ekle); return; }
    if (t !== tur) {
      // Boş formdan öbür türe dönülür; o türün sıradaki kalemleri forma gelir.
      turYaz(t); kalemlerYaz(ekle(sirada)); siradaYaz([]);
      if (seciliKategori === null || !turuneUyar(seciliKategori, t)) kategoriYaz(digerinKategorisi());
      digerKategoriYaz('');
      return;
    }
    kalemlerYaz((l) => { const yeni = ekle(l.filter((k) => !bosMu(k))); return yeni.length === 0 ? l : yeni; });
  };
  const malzemeOnerisiEkle = (satirlar: readonly EmirMalzemeOnerisi[]) => {
    const gereken = emirOnerileri.data?.malzeme.durum === 'hesaplandi' ? emirOnerileri.data.malzeme.gerekenTarih : null;
    const emirNo = emirOnerileri.data?.emirNo ?? null;
    kalemleriEkle('malzeme', (l) => satirlar.reduce((liste, s) => {
      const kalan = eklenecek(s.miktar, formdaki(liste, emirId, s.malzeme.no, miktarSayisi));
      if (kalan === 0) return liste;
      const oneri = { emirId, miktar: s.miktar };
      const var_ = buyuyen(liste, s.malzeme.no);
      if (var_ !== undefined) return liste.map((k) => (k === var_ ? { ...k, miktar: miktarYaz(Math.round(((miktarSayisi(k.miktar) ?? 0) + kalan) * 10_000) / 10_000), adet: '', oneri } : k));
      if (liste.length >= AZAMI_KALEM) return liste;
      return [...liste, {
        ...bosKalem({ termin: gereken ?? tarih, emirId, emirNo }), miktar: miktarYaz(kalan), oneri,
        kart: { no: s.malzeme.no, kod: s.malzeme.kod, ad: s.malzeme.ad, birim: s.birim, kategori: null, katalogId: null },
      }];
    }, l));
  };
  const hizmetOnerisiEkle = (o: FasonOnTalep) => kalemleriEkle('hizmet', (l) => (l.some((k) => k.isEmriId === o.isEmriId) || l.length >= AZAMI_KALEM ? l
    : [...l, { ...ontalepKalemi(o), termin: o.gerekenTarih ?? tarih, oneri: { emirId: String(o.uretimEmriId), miktar: o.miktar } }]));
  const hepsiniEkle = () => {
    if (emirOnerileri.data?.malzeme.durum !== 'hesaplandi') return null;
    const duran = turunKalemleri('malzeme');
    const acik = emirOnerileri.data.malzeme.satirlar.filter((s) => eklenecek(s.miktar, formdaki(duran, emirId, s.malzeme.no, miktarSayisi)) > 0);
    const uygun = acik.filter((s) => !topluAtlanir(s));
    const atlanan = acik.length - uygun.length;
    // Büyüyen kalem yer istemez.
    const fazla = uygun.filter((s) => buyuyen(duran, s.malzeme.no) === undefined).slice(Math.max(0, AZAMI_KALEM - duran.length));
    const eklenen = uygun.filter((s) => !fazla.includes(s));
    malzemeOnerisiEkle(eklenen);
    return [`${String(eklenen.length)} malzeme eklendi.`,
      ...(fazla.length > 0 ? [`${String(fazla.length)} malzeme sığmadı: bir talepte en çok ${String(AZAMI_KALEM)} kalem olur, kalanı ikinci taleple isteyin.`] : []),
      ...(atlanan > 0 ? [`${String(atlanan)} malzeme atlandı: emre bağlı olmayan ya da başka birimle verilmiş açık alımı var.`] : [])].join(' ');
  };
  const formdaOlan = (kosul: (k: KalemTaslagi) => boolean) => (sirada.some(kosul) ? 'bekliyor' as const : kalemler.some(kosul) ? 'formda' as const : 'yok' as const);
  const oncekiEmrin = (k: KalemTaslagi) => k.oneri !== null && k.oneri.emirId !== emirId;
  const kalemleriSil = (kosul: (k: KalemTaslagi) => boolean) => {
    kalemlerYaz((l) => { const kalan = l.filter((k) => !kosul(k)); return kalan.length === 0 ? [bosKalem({ termin: tarih, emirId })] : kalan; });
    siradaYaz((l) => l.filter((k) => !kosul(k)));
  };
  // Gönder'e basılınca öneri yeniden okunur: bu arada azaldıysa bir kez söylenir, ikinci basış aynı kimlikle gönderir. Okunamazsa gönderim durmaz.
  const [azalma, azalmaYaz] = useState<{ kimlik: string; metin: string } | null>(null);
  const azalmaNotu = useRef<HTMLParagraphElement>(null);
  const kalemBolumu = useRef<HTMLElement>(null);
  // Gönderme çubuğu her yerden basılır; yazı ve yeni türün kalemleri görünür alana gelsin.
  useEffect(() => { if (azalma !== null) azalmaNotu.current?.scrollIntoView?.({ block: 'center' }); }, [azalma]);
  useEffect(() => { if (acilan !== null) { kalemBolumu.current?.scrollIntoView?.({ block: 'start' }); kalemBolumu.current?.focus({ preventScroll: true }); } }, [acilan]);
  const [bakiliyor, bakiliyorYaz] = useState(false);
  const bakiliyorRef = useRef(false);
  const kimlikRef = useRef(kimlik);
  useLayoutEffect(() => { kimlikRef.current = kimlik; });
  const onerileriDogrula = async (): Promise<boolean> => {
    const emirleri = tur !== 'malzeme' || azalma?.kimlik === kimlik ? [] : [...new Set(kalemler.flatMap((k) => (k.oneri === null || k.isEmriId !== null ? [] : [k.oneri.emirId])))];
    if (emirleri.length === 0) return true;
    const azalanlar = (await Promise.all(emirleri.map((emir) => istemci.fetchQuery(oneriIstegi(emir, SON_BAKIS))
      .then((c) => azalanOneriler(kalemler, emir, c, miktarSayisi)).catch(() => [])))).flat();
    // Beklerken form değiştiyse eski hâli gönderilmez.
    if (kimlikRef.current !== kimlik) { uyar('Form değişti, talep gönderilmedi. Yeniden gönderin.'); return false; }
    if (azalanlar.length === 0) return true;
    azalmaYaz({ kimlik, metin: azalmaMetni(azalanlar) });
    return false;
  };
  // Yeni sekmede açılan hizmet kartı, istendiği kaleme işlenir. Onay bekleyen kart seçilemez: kalem kartın adı ve birimiyle kart bekler.
  const kalemlerRef = useRef(kalemler);
  kalemlerRef.current = kalemler;
  useEffect(() => kartAcildiDinle((a) => {
    const bekleyen = () => kalemlerRef.current.some((k) => k.anahtar === a.kalem && k.kart === null && k.mevcut === null);
    const isle = (kart: KartSecenegi | undefined) => {
      if (!bekleyen()) return;
      const yeni = kart === undefined ? { serbest: true, ad: a.ad, istenenIslem: null, birim: a.birim, acilanKart: a.kod } : { kart };
      kalemlerYaz((l) => l.map((k) => (k.anahtar === a.kalem ? { ...k, ...birimiUydur(k, yeni) } : k)));
      bildir('tamam', kart === undefined ? `${a.kod} açıldı ama henüz seçilemiyor; kalem adıyla kaldı, talebi gönderebilirsiniz.`
        : `${a.kod} kaleme seçildi${kart.onayBekliyor === true ? '; talebin onayı kartın onayını bekler' : ''}.`);
    };
    if (!bekleyen()) return;
    void istemci.fetchQuery({
      queryKey: anahtarlar.kartlar('hizmet', a.kod), staleTime: 0,
      queryFn: () => cagri.get('/satin-alma-malzeme-secenekleri', { sorgu: { ara: a.kod, tur: 'hizmet' }, ...SURE }),
    }).then((c) => { isle(c.malzemeler.find((x) => x.kod === a.kod)); }).catch(() => { isle(undefined); });
  }), [istemci, bildir]);
  // 3485 a: Teslimleri topla ve Teslimi böl. Kopya ve birleşen kalem yayılımla kurulur: sonradan eklenen kalem alanları da taşınır.
  const [bolunen, bolunenYaz] = useState<string | null>(null);
  const topluKalemler = kalemler.map((k) => ({ anahtar: k.anahtar, grup: teslimGrubu(tur, k), termin: k.termin, miktar: miktarSayisi(k.miktar) }));
  const toplamaPlanla = (duzen: TopluDuzen, n: number) => toplamaPlani(topluKalemler, duzen, n);
  const toplamaUygula = (b: readonly Birlesme[]) => {
    const onceki = kalemler;
    const sonra = onceki.length - b.reduce((t, x) => t + x.birlesenler.length, 0);
    bildir('tamam', `Teslimler toplandı: ${String(onceki.length)} kalem ${String(sonra)} kaleme indi.`, { eylem: { etiket: 'Geri al', yap: () => kalemlerYaz(onceki) } });
    const giden = new Set(b.flatMap((x) => x.birlesenler));
    const kalan = new Map(b.map((x) => [x.kalan, x]));
    kalemlerYaz((l) => l.filter((k) => !giden.has(k.anahtar)).map((k) => {
      const x = kalan.get(k.anahtar);
      if (!x) return k;
      const aciklamalar = [k, ...l.filter((y) => x.birlesenler.includes(y.anahtar))].map((y) => y.aciklama.trim()).filter(Boolean);
      return { ...k, miktar: miktarYaz(x.miktar), termin: x.termin, adet: '', aciklama: [...new Set(aciklamalar)].join('; ').slice(0, 500) };
    }));
  };
  const bol = (anahtar: string, satirlar: readonly BolunenSatir[]) => {
    kalemlerYaz((l) => l.flatMap((k) => (k.anahtar !== anahtar ? [k] : bolunmusKalemler(k, satirlar, yeniIstekKimligi, kopyaKarti))));
    bolunenYaz(null);
  };
  const bolunenKalem = kalemler.find((k) => k.anahtar === bolunen) ?? null;
  const kalemHatasi = (k: KalemTaslagi): KalemHatasi => {
    const h: KalemHatasi = {};
    if (k.mevcut === null && k.kart === null && (!k.serbest || k.ad.trim() === '' || k.birim.trim() === '')) {
      h.malzeme = k.serbest ? 'kart seçin ya da adını ve birimini yazın.' : `${tur === 'hizmet' ? 'hizmeti' : 'malzemeyi'} seçin ya da adıyla yazın.`;
    } else if (k.mevcut === null && k.kart === null && kartsizAd(k).length > AD_SINIRI) h.malzeme = `kod ve ad birlikte en çok ${String(AD_SINIRI)} karakter olmalı.`;
    if (miktarOku(k.miktar) === null) {
      const v = miktarGirdisi(k.miktar);
      h.miktar = v === '' ? 'miktarı girin.' : belirsizMiktarVar(v) ? BELIRSIZ_MIKTAR : /^-\s*\d/.test(v) ? 'Miktar sıfırdan büyük olmalı.'
        : 'Miktarı sayı olarak yazın; ondalık için virgül, binlik için nokta (1.250,5).';
    }
    return h;
  };
  const kalemHatalari = new Map(kalemler.map((k) => [k.anahtar, kalemHatasi(k)]));
  const buyukHarf = (m: string) => m.charAt(0).toLocaleUpperCase('tr-TR') + m.slice(1);
  const basliksiz = tam !== null && ust.baslik.trim() === '';
  const ozetHatalari: FormHatasi[] = denendi ? [...(kategoriEksik ? [{ metin: 'Kategori seçin.', hedef: 'talep-kategori' }] : []), ...(projeEksik ? [{ metin: 'Proje seçin.', hedef: 'talep-proje' }] : []), ...(basliksiz ? [{ metin: 'Başlık yazın.', hedef: 'talep-baslik' }] : []), ...kalemler.flatMap((k, i) => {
    const h = kalemHatalari.get(k.anahtar) ?? {};
    const ad = k.mevcut?.id ?? k.anahtar;
    return [
      ...(h.malzeme === undefined ? [] : [{ metin: `Kalem ${String(i + 1)}: ${h.malzeme}`, hedef: `kalem-${ad}-malzeme` }]),
      ...(h.miktar === undefined ? [] : [{ metin: `Kalem ${String(i + 1)}: ${h.miktar}`, hedef: `kalem-${ad}-miktar` }]),
    ];
  })] : [];
  // Gönder düğmesi uzun formun altında yapışıktır: gönderilmeyince ilk eksik alan, sunucu reddinde ileti ekrana gelir.
  const formRef = useRef<HTMLFormElement>(null);
  const ilkEksik = useRef<string | null>(null);
  useLayoutEffect(() => { ilkEksik.current = hata === null ? ozetHatalari[0]?.hedef ?? null : null; });
  useEffect(() => {
    if (uyariNo === 0) return;
    const alan = ilkEksik.current === null ? null : document.getElementById(ilkEksik.current);
    (alan ?? formRef.current?.querySelector('.tc-fozet'))?.scrollIntoView?.({ block: 'center' });
    if (alan !== null) (alan.querySelector<HTMLElement>('input:enabled, select:enabled, textarea:enabled, button:enabled') ?? alan).focus({ preventScroll: true });
  }, [uyariNo]);

  const gonderTikla = (onayaGonder = false) => {
    denendiYaz(true);
    if (kalemler.some((k) => k.kabulHatali)) {
      uyar('Kabul sınırındaki ölçü payını düzeltin ya da boş bırakın.');
      return;
    }
    if (kategoriEksik || projeEksik || basliksiz || [...kalemHatalari.values()].some((h) => h.malzeme !== undefined || h.miktar !== undefined)) {
      uyar(null);
      return;
    }
    if (duzenlenen !== null && tam !== null) {
      duzenleme.mutate({ id: duzenlenen.id, govde: {
        tam: true, surum: duzenlenen.surum!, ihtiyacTarihi: tarih === '' ? null : tarih, aciklama: aciklama.trim(), kategori: kategori.trim(),
        // Değişmeyen başlık gönderilmez: kalemlerden kurulan başlık kalemlerle birlikte yenilenir.
        ...(ust.baslik.trim() === duzenlenen.baslik ? {} : { baslik: ust.baslik.trim() }), birim: ust.birim === '' ? null : ust.birim, oncelik: ust.oncelik,
        ...(tam.talepEdenDegisir && ust.talepEden !== null ? { talepEdenKisiId: ust.talepEden.id } : {}),
        uretimEmriId: emirId === '' ? null : Number(emirId), projeId: projeEmri === '' && projeId !== '' ? Number(projeId) : null,
        kalemler: kalemler.map((k) => ({
          id: k.kayitli?.id ?? null, malzemeNo: k.kart?.no ?? null, ad: k.kart ? '' : kartsizAd(k), birim: k.kart ? '' : k.birim.trim(), miktar: miktarOku(k.miktar)!, aciklama: k.aciklama.trim(),
          uygulananMalzemeNo: k.uygulanan?.no ?? null, uretimEmriId: k.emirId === '' ? null : Number(k.emirId), ihtiyacTarihi: k.termin === '' ? null : k.termin,
          ...kabulAlani(tur, k), ...alternatifAlani(tur, k), ...rezerveAlani(tur, k, true),
        })),
        ...(onayaGonder ? { gonder: true as const } : {}),
      } });
      return;
    }
    if (duzenlenen !== null) {
      duzenleme.mutate({ id: duzenlenen.id, govde: {
        surum: duzenlenen.surum!, ihtiyacTarihi: tarih === '' ? null : tarih, aciklama: aciklama.trim(), kategori: kategori.trim(),
        kalemler: kalemler.map((k) => ({
          id: k.mevcut?.id ?? null, malzemeNo: k.kart?.no ?? null, ad: k.kart || k.mevcut ? '' : kartsizAd(k), birim: k.kart || k.mevcut ? '' : k.birim.trim(),
          miktar: miktarOku(k.miktar)!, aciklama: k.aciklama.trim(), ...kabulAlani(tur, k), ...alternatifAlani(tur, k), ...rezerveAlani(tur, k, true), ihtiyacTarihi: k.termin === '' ? null : k.termin,
        })),
      } });
      return;
    }
    const govde: HizliAcGovdesi = {
      id: kimlik, tur, ihtiyacTarihi: tarih === '' ? null : tarih, aciklama: aciklama.trim(), uretimEmriId: emirId === '' ? null : Number(emirId),
      // Hazır gelen genel projeyi sunucu yazar: form yılbaşında açık kaldıysa talep numarası ve projesi aynı yılı alır.
      projeId: projeEmri === '' && projeId !== '' ? Number(projeId) : null, kategori: kategori.trim(),
      kalemler: kalemler.map((k) => ({
        malzemeNo: k.kart?.no ?? null, ad: k.kart ? '' : kartsizAd(k), birim: k.kart ? '' : k.birim.trim(), miktar: miktarOku(k.miktar)!, aciklama: k.aciklama.trim(),
        uygulananMalzemeNo: tur === 'hizmet' ? (k.uygulanan?.no ?? null) : null, isEmriId: tur === 'hizmet' ? k.isEmriId : null, ...kabulAlani(tur, k), ...alternatifAlani(tur, k), ...rezerveAlani(tur, k, false),
        // Formun varsayılanıyla aynı değer gönderilmez: sunucu talebinkini uygular.
        ...(k.termin === tarih ? {} : { ihtiyacTarihi: k.termin === '' ? null : k.termin }),
        ...(k.emirId === emirId ? {} : { uretimEmriId: k.emirId === '' ? null : Number(k.emirId) }),
        ...(tur === 'malzeme' && k.satisSatiriId !== null ? { satisSiparisSatiriId: k.satisSatiriId } : {}),
      })),
    };
    if (bakiliyorRef.current || gecisKilidi) return;
    bakiliyorRef.current = true;
    bakiliyorYaz(true);
    void onerileriDogrula().then((gider) => { if (gider) gonder.mutate(govde); }).finally(() => { bakiliyorRef.current = false; bakiliyorYaz(false); });
  };

  const kalemOrtak = (k: KalemTaslagi, i: number): KalemOrtak => {
    const h = denendi ? (kalemHatalari.get(k.anahtar) ?? {}) : {};
    return {
      tur, kategori, sira: i + 1, k, emirSecenekleri, emirDegisir: duzenlenen === null || tam !== null, degistir: (d) => degistir(k.anahtar, d),
      ustTermin: { gun: tarih, musteri: emirTermini },
      hata: { ...(h.malzeme === undefined ? {} : { malzeme: buyukHarf(h.malzeme) }), ...(h.miktar === undefined ? {} : { miktar: buyukHarf(h.miktar) }) },
    };
  };

  // Düzenlemede eklenen kalem sunucuda talebin emrini alır; formda da o emirle görünür.
  const talepEmri = duzenlenen?.uretimEmriNo == null ? undefined : duzenlenen.kalemler.find((x) => x.uretimEmriNo === duzenlenen.uretimEmriNo);
  const yeniKalemEmri = duzenlenen === null || tam !== null ? { emirId } : { emirId: talepEmri?.uretimEmriId == null ? '' : String(talepEmri.uretimEmriId), emirNo: talepEmri?.uretimEmriNo ?? null };

  // Talebin projesi kapanmış olabilir; yalnız aktif projeler listelendiği için kayıttaki ayrıca eklenir.
  const aktifProjeler = projeler.data?.projeler ?? [];
  const kendiProjesi = tam !== null && tam.projeId !== null && duzenlenen!.proje?.id === tam.projeId ? duzenlenen!.proje : null;
  const projeSecenekleri = kendiProjesi === null || aktifProjeler.some((p) => p.id === kendiProjesi.id) ? aktifProjeler : [kendiProjesi, ...aktifProjeler];

  const vazgec = vazgecildi !== undefined ? (duzenlenen !== null || bagli ? vazgecildi : null)
    : duzenlenen !== null ? () => { temizle(); duzenlemeBitti?.(); }
    : bagli ? () => { kalemlerYaz([bosKalem()]); tarihYaz(''); emirIdYaz(''); hataYaz(null); denendiYaz(false); taslakBitti?.(false); } : null;

  return (
    <>
      <form ref={formRef} className="sa-talep" onSubmit={(e) => { e.preventDefault(); gonderTikla(yenidenGider); }} noValidate
        onPointerDownCapture={dokunuldu} onKeyDownCapture={dokunuldu} onChangeCapture={dokunuldu} onClickCapture={dokunuldu}>
        <p className="sa-talep-giris"><span className="sa-talep-not">{tam === null ? 'İhtiyacınızı yazın; satın alma teklif toplar ve size durumunu bildirir.'
          : tam.teklifVar || tam.istekGitti ? 'Değişen kalemin fiyatını firmalara yeniden sorun; değişmeyen kalemin teklifi durur.' : 'Talebin bütün alanları düzenlenebilir.'}</span> <ZorunluNotu /></p>
        {/* 4439: form tek çerçevede tek tablo gibi okunur: üst bilgi hücreleri, kalem satırları ve çizim aynı çizgilerle ayrılır. */}
        <div className="sa-talep-belge">
          <section className="sa-talep-ust" aria-label="Talep bilgisi">
          <FormIzgara>
            <KategoriSecimi sorgu={kategoriler} deger={kategori} sec={kategoriSec} tur={tur === 'malzeme' ? 'malzeme' : 'hizmet'} kayitli={duzenlenen === null ? null : duzenlenen.kategori ?? null} duzenleme={duzenlenen !== null}
              turKilidi={duzenlenen !== null ? `Bu talep ${TUR_ADI[tur].toLocaleLowerCase('tr-TR')} talebidir.` : turKilitli ? 'Bağlı kalem varken talep türü değişmez.' : null} kendiliginden={bagli} hatali={denendi && kategoriEksik} />
            {duzenlenen === null && (
              <FormHucre genislik="kisa">
                {seciliKategori?.tur === 'ikisi' && !turKilitli ? (
                  <div className="sa-talep-tur-alan">
                    <span className="tc-alan-etiket">Talep türü <span className="tc-alan-zorunlu" aria-hidden="true">*</span></span>
                    <div className="sa-talep-tur" role="group" aria-label="Talep türü">
                      {(['malzeme', 'hizmet'] as const).map((t) => (
                        <Dugme key={t} simge={t === 'malzeme' ? 'box' : 'wrench'} tur={tur === t ? 'birincil' : 'ikincil'} aria-pressed={tur === t} onClick={() => turDegistir(t, kategori)}>{TUR_ADI[t]}</Dugme>
                      ))}
                    </div>
                  </div>
                ) : <Girdi etiket="Talep türü" readOnly value={seciliKategori === null && !bagli ? '' : TUR_ADI[tur]} placeholder="Kategoriden gelir" />}
              </FormHucre>
            )}
            {tam !== null && <TamUstAlanlar tam={tam} ust={ust} degistir={(d) => ustYaz((o) => ({ ...o, ...d }))} birimler={kategoriler.data?.birimler ?? []} hatali={denendi && basliksiz} />}
            <FormHucre genislik={duzenlenen === null || tam !== null ? 'kisa' : 'yarim'}>
              <Girdi etiket="İhtiyaç tarihi" type="date" value={tarih} onChange={(e) => varsayilanTermin(e.target.value)} title="Kalemlere dolar; kalemde değiştirilebilir."
                {...(emirTermini === null ? {} : { ipucu: musteriTerminiMetni(emirTermini, tarih) })} />
            </FormHucre>
            {(duzenlenen === null || tam !== null) && (
              <FormHucre genislik="kisa">
                <EmirSecimi alan etiket="Üretim emri" bos="Üretim emrine bağlı değil" emirler={emirSecenekleri} deger={emirId} sec={varsayilanEmir}
                  ipucu={emirler.isError ? 'Açık emirler okunamadı; emre bağlamadan gönderebilirsiniz.'
                    : [emirSecenekleri.find((e) => e.deger === emirId)?.parca, kalemEmirleri.size > 1 ? 'Kalemlerin emri farklı; tabloda görünür.' : null].filter(Boolean).join(' · ')} />
              </FormHucre>
            )}
            {/* 4543 Arayüz: kategorinin altında dört kısa alan bir satır; düzenlemede Başlık tam satır, sekiz kısa alan iki satır. İki sütunda da boş hücre kalmaz. */}
            {(duzenlenen === null || tam !== null) && (
              <FormHucre genislik="kisa">
                {projeEmri !== ''
                  ? <Girdi etiket="Proje" readOnly value={emirProjesi ? `${emirProjesi.kod} · ${emirProjesi.ad}` : bagliEmir === undefined && !kayitliEmir ? 'Emrin projesi' : 'Emrin projesi yok'}
                      ipucu={emirProjesi === null && (bagliEmir !== undefined || kayitliEmir) ? 'Talep projesiz gider; emre projeyi Planlama bağlar.' : 'Üretim emrinden gelir; emir değişince değişir.'} />
                  : duzenlenen === null && !bagli ? <ZorunluProjeSecimi projeler={projeSecenekleri} genel={genelProje} deger={projeId} sec={projeIdYaz} acabilir={projeAcabilir} okunamadi={projeler.isError} hatali={denendi && projeEksik} />
                  : <ProjeSecimi etiket="Proje" bos="Projeye bağlı değil" projeler={projeSecenekleri} deger={projeId} sec={projeIdYaz}
                      ipucu={projeler.isError ? 'Projeler okunamadı; projeye bağlamadan gönderebilirsiniz.' : 'Yalnız aktif projeler.'} />}
              </FormHucre>
            )}
            <FormHucre genislik="tam">
              <CokSatir etiket="Açıklama" value={aciklama} onChange={(e) => aciklamaYaz(e.target.value)} maxLength={4000} rows={1} placeholder="Nerede, ne için kullanılacak" />
            </FormHucre>
          </FormIzgara>
          </section>
          {duzenlenen === null && emirId !== '' && (
            <EmirOnerileri sorgu={emirOnerileri} tur={tur} ayriTalep={ayriTalep} dolu={(t) => turunKalemleri(t).length >= AZAMI_KALEM}
              formda={(no) => ({ miktar: formdaki([...kalemler, ...sirada], emirId, no, miktarSayisi), durum: formdaOlan((k) => ayniKalem(k, emirId, no)) })}
              adimDurumu={(isEmriId) => formdaOlan((k) => k.isEmriId === isEmriId)}
              malzemeEkle={malzemeOnerisiEkle} hepsiniEkle={hepsiniEkle} hizmetEkle={hizmetOnerisiEkle}
              beklemedenCikar={(t, no) => siradaYaz((l) => l.filter((k) => (t === 'hizmet' ? k.isEmriId !== no : !ayniKalem(k, emirId, no))))}
              oncekiEmirden={[...kalemler, ...sirada].filter(oncekiEmrin).length} oncekileriKaldir={() => kalemleriSil(oncekiEmrin)} />
          )}
          <section className="sa-talep-kalemler" aria-label="Kalemler" ref={kalemBolumu} tabIndex={-1}>
          {acilan !== null && <p className="sa-talep-sirada" role="status"><b>{acilan.no} açıldı; {acilan.durum}.</b> Şimdi {TUR_ADI[tur].toLocaleLowerCase('tr-TR')} talebini gönderin; gönderilmeden kapatılırsa açılmaz.</p>}
          <div className="sa-talep-serit">
            <span className="sa-talep-serit-ad">Kalemler <span className="sa-talep-not">Tarih ve emir üstten gelir; kalemde değiştirilebilir.</span></span>
            <span className="sa-talep-serit-eylem">
              {yeniCizim && <Dugme simge="file" onClick={cizimeGit}>Çizime git</Dugme>}
              {kalemler.length > 1 && <Dugme simge="calendar" onClick={tumuneUygula}>Tümüne uygula</Dugme>}
            </span>
          </div>
          {tur === 'malzeme' && kalemler.length > 1 && <div className="sa-talep-serit"><TeslimleriTopla kalemSayisi={kalemler.length} plan={toplamaPlanla} uygula={toplamaUygula} /></div>}
          <KalemTablosu
            etiket="Kalem"
            sutunlar={[
              { anahtar: 'kod', baslik: `${TUR_ADI[tur]} kodu`, genislik: 'orta' },
              { anahtar: 'malzeme', baslik: `${TUR_ADI[tur]} adı`, genislik: 'genis', zorunlu: true },
              ...(tur === 'hizmet' ? [{ anahtar: 'uygulanan', baslik: UYGULANACAK, genislik: 'genis' as const }] : []),
              { anahtar: 'miktar', baslik: 'Miktar', genislik: 'kisa', zorunlu: true },
              ...(kalemler.some(adetVar) ? [{ anahtar: 'adet', baslik: 'Adet', genislik: 'kisa' as const }] : []),
              { anahtar: 'birim', baslik: 'Birim', genislik: 'dar' },
              { anahtar: 'termin', baslik: 'İhtiyaç tarihi', genislik: 'orta' },
              { anahtar: 'emir', baslik: 'Üretim emri', genislik: 'orta' },
            ]}
            satirlar={kalemler}
            satirAnahtari={(k) => k.anahtar}
            hucre={(k, i, sutun) => <KalemHucresi sutun={sutun} {...kalemOrtak(k, i)} />}
            ayrinti={(k, i) => (
              <KalemAyrintisi {...kalemOrtak(k, i)}
                bol={teslimGrubu(tur, k, true) !== null && miktarSayisi(k.miktar) !== null && kalemler.length < AZAMI_KALEM && kopyaKarti(k) !== null ? () => bolunenYaz(k.anahtar) : null} />
            )}
            ayrintiOzeti={(k) => ayrintiOzeti(tur, k)}
            ayrintiAcik={(k) => k.kabulHatali}
            sil={(i) => { const silinen = kalemler[i]; kalemleriSil((k) => k === silinen); }}
            silinir={(k) => (kalemler.length > 1 || k.oneri !== null) && k.mevcut?.bagli !== true}
            {...(kalemler.length >= AZAMI_KALEM ? {} : { ekle: { metin: 'Kalem ekle', yap: () => kalemlerYaz((l) => [...l, bosKalem({ termin: tarih, ...yeniKalemEmri })]) } })}
          />
          </section>
          <section className="sa-talep-cizim" aria-label="Çizim" ref={cizimBolumu} tabIndex={-1}>
          {duzenlenen !== null && !guncelleme
            ? <TalepCizimleri talepId={duzenlenen.id} yazabilir={duzenlenen.duzenlenebilir === true} />
            : <CizimSecici secilen={cizimler} degistir={cizimlerYaz} baglar={oneriBaglari} sabitCizim={emirOnerileri.data?.sabitCizim ?? null} />}
          </section>
        </div>
        {bolunenKalem !== null && (
          <TeslimiBol key={bolunenKalem.anahtar} ad={bolunenKalem.kart?.ad ?? bolunenKalem.ad} birim={bolunenKalem.kart?.birim ?? bolunenKalem.birim}
            toplam={miktarSayisi(bolunenKalem.miktar) ?? 0} termin={bolunenKalem.termin} miktar={bolunenKalem.miktar} enCok={51 - kalemler.length}
            oku={miktarSayisi} kapat={() => bolunenYaz(null)} bol={(l) => bol(bolunenKalem.anahtar, l)} />
        )}
        {sirada.length > 0 && <p className="sa-talep-sirada" role="status"><b>{kalemAdlari(digerTur, sirada.length)} sırada bekliyor.</b> {formBos ? `Göndermek için ${TUR_ADI[digerTur].toLocaleLowerCase('tr-TR')} kategorisi seçin.`
          : `${TUR_ADI[digerTur]} ayrı taleptir; bu talep gönderilince form ${digerTur === 'hizmet' ? "Hizmet'e" : "Malzeme'ye"} geçer.`} <button type="button" className="sa-talep-bag" onClick={() => siradaYaz([])}>Sıradakini sil</button></p>}
        {azalma?.kimlik === kimlik && <p className="sa-talep-sirada sa-talep-azaldi" role="alert" ref={azalmaNotu}>{azalma.metin}</p>}
        <FormEylemleri hatalar={ozetHatalari} genelHata={hata}>
          {vazgec !== null && <Dugme onClick={vazgec}>Vazgeç</Dugme>}
          {yenidenGider && <Dugme disabled={duzenleme.isPending} onClick={() => gonderTikla()}>Kaydet</Dugme>}
          <Dugme tur="birincil" simge="check" type="submit" yukleniyor={bakiliyor || gecisKilidi || gonder.isPending || duzenleme.isPending}>{duzenlenen === null ? 'Talebi gönder' : guncelleme ? 'Güncelleme talebini gönder'
            : !yenidenGider ? 'Değişiklikleri kaydet' : duzenlenen.onayiKaldirildi?.surdur === true ? 'Kaydet ve sürdür' : 'Kaydet ve yeniden onaya gönder'}</Dugme>
        </FormEylemleri>
      </form>
    </>
  );
}
