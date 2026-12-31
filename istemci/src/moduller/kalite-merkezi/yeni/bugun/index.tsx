import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { MUAYENE_YAPAN_ADLARI } from '#paylasilan/kaynakta-muayene.ts';
import { HATALI_KURUL_BIRIM_ADLARI } from '#paylasilan/sozlesme/hatali-kurul-sabitleri.ts';
import { Bant, Dugme, EksikKaynaklar, gelmeyenKaynaklar, alinamayanKaynaklar, Kart, Menu, useBildirim, type EkranKaynagi, type MenuOgesi } from '../../../../ortak/arayuz/index.ts';
import { useAdresAramasi } from '../../../../ortak/veri/adres-aramasi.ts';
import { useBakilacakIsVar } from '../../../../ortak/arayuz/bakilacak-isler-yuvasi.tsx';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { ilkParcaOlcuOzeti, ilkParcaPeriyodikBekliyor, PERIYODIK_BEKLER } from '../../ilk-parca-olcusu.ts';
import { HataliKarari } from '../hatali/HataliKarari.tsx';
import { HATALI_ANAHTARI, KARAR_ADI } from '../hatali/ortak.ts';
import { AkisSaglayici, BitisSatiri, type Bitis, type IsSirasi, type PanelAkisi } from '../is-akisi.tsx';
import type { EkranOzellikleri, KmSayaci } from '../sekmeler.ts';
import { YENI_KAYIT } from '../tipler.ts';
import { useKmKomutu } from '../veri.ts';
import { FasonKarari } from '../giris/FasonKarari.tsx';
import { varsayilanAql } from '../aql.ts';
import { GkkFormu } from '../giris/GkkFormu.tsx';
import { KaynaktaMuayene } from '../giris/KaynaktaMuayene.tsx';
import { MuayenePenceresi } from '../giris/muayene/MuayenePenceresi.tsx';
import { isAdi, randevuMetni, siradakiIs } from '../giris/muayene/satirlar.tsx';
import { miktarMetni } from '../giris/ortak.ts';
import { KurulPaneli, KURULLAR_ANAHTARI, useKurullar } from '../kurul/KurulPaneli.tsx';
import { bugun as bugunGunu } from '../kurallar.ts';
import { olayBul, olaylariKur } from '../uygunsuzluk/asama.ts';
import { BildirimFormu } from '../uygunsuzluk/BildirimFormu.tsx';
import { KayitPenceresi } from '../uygunsuzluk/KayitPenceresi.tsx';
import { AYIRMALAR_ANAHTARI, AyirmaKarariPaneli, useAyirmalar } from './AyirmaKarari.tsx';
import { kalanMetni, NEDEN_METNI } from './ayirma-metni.ts';
import { ALET_ETKILERI_ANAHTARI, AletEtkisiPaneli, aletMetni, etkiAraligi, etkiOzeti, useAletEtkileri } from './AletEtkisi.tsx';
import { isKalemleri, useGirisBekleyenler, useHataliBekleyenler } from './bekleyenler.ts';
import { FormOnayi } from './FormOnayi.tsx';
import { GIRIS_ANAHTARI } from './GirisKarari.tsx';
import { bugunGorevleri, type GorevEylemi } from './gorevler.ts';
import { GorevPaneli } from './GorevPaneli.tsx';
import { ILK_PARCA_ANAHTARI, ilkParcaAnahtari, useIlkParcaKarari } from './IlkParcaKarari.tsx';
import { KATEGORILER, sirala, suzgecOku, type KategoriAnahtari, type Suzgec } from './kategoriler.ts';
import { IsListesi, type IsSatiri } from './Liste.tsx';
import { OLCUM_CEVAPLARI_ANAHTARI, OlcumCevabiPaneli, useCevapBekleyenler } from './OlcumCevabi.tsx';
import { OLCUM_ISLERI_ANAHTARI, OlcumIsiPaneli, useOlcumIsleri } from './OlcumIsi.tsx';
import { olculenMetni, olcuOzeti, olcuSiniri } from './olcum-kurallari.ts';
import '../dof/dof.css';
import '../ncr/ncr.css';
import '../uygunsuzluk/uygunsuzluk.css';
import { YenidenBaslatPenceresi } from '../emirler/YenidenBaslat.tsx';
import './bugun.css';

// Sıradaki işe geçmeden liste yenilenir ki başkasının bitirdiği iş açılmasın; cevap gelmezse eldeki listeyle geçilir.
const YENILEME_EN_COK_MS = 4000;
const IS_KAYNAKLARI = [ILK_PARCA_ANAHTARI, OLCUM_ISLERI_ANAHTARI, HATALI_ANAHTARI, GIRIS_ANAHTARI, ALET_ETKILERI_ANAHTARI, OLCUM_CEVAPLARI_ANAHTARI, AYIRMALAR_ANAHTARI, KURULLAR_ANAHTARI] as const;
const GUN_MS = 86_400_000;

// Bölüm sayacı uygulamanın "Bugün" rozetidir: acil (öncelik 0-1) iş sayısı.
export const BugunSayaci: KmSayaci = (veri) => {
  const n = bugunGorevleri(veri, false).filter((g) => g.oncelik <= 1).length;
  return { n, kotu: n > 0 };
};

// `panel` listenin üstünde biten işin penceresidir; `yerinde` başka pencerede ya da sayfada biten iştir ve "sıradaki" onu atlar.
interface Is extends IsSatiri { panel?: (a: PanelAkisi) => ReactNode; yerinde?: (kapat: () => void) => ReactNode; kendiSoyler?: true }
const BOS: Omit<IsSatiri, 'anahtar' | 'kategori' | 'konu'> = { alt: null, ayrinti: null, parcaNo: null, parcaAd: null, emir: null, lot: null, miktar: null, kimde: null, termin: null, beklemeMs: null, durduran: false, gelis: null };
const gecen = (zaman: string | null | undefined): number | null => (zaman ? Math.max(0, Date.now() - Date.parse(zaman)) : null);
const gunden = (gun: string | null): number | null => (gun ? Math.max(0, Math.round((Date.parse(bugunGunu()) - Date.parse(gun.slice(0, 10))) / GUN_MS)) * GUN_MS : null);
const birlestir = (...m: readonly (string | false | null | undefined)[]): string | null => m.filter(Boolean).join(' · ') || null;
const bos = (v: string | null | undefined): string | null => (v === undefined || v === null || v.trim() === '' ? null : v);
// "Kimde" işi bitirecek olanı yazar; ölçen, bildiren ya da isteyen kişi ayrıntıdadır.
const adet = (n: number): string => `${String(n)} adet`;

// Kalite işleri: sunucudan gelen kararlar ve uygulama verisinden çıkan görevler aynı satıra iner. Her kaynağı kendi ucunun yetkisiyle istenir (Risk notu).
export function Bugun({ veri, yetki, git }: EkranOzellikleri) {
  const gezin = useNavigate();
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [ara, araYaz] = useAdresAramasi();
  const [adres, adresYaz] = useSearchParams();
  const suzgec = suzgecOku(adres.get('suzgec'));
  const suzgecYaz = (s: Suzgec) => { adresYaz((p) => { const y = new URLSearchParams(p); if (s === 'tumu') y.delete('suzgec'); else y.set('suzgec', s); return y; }); };
  const [acik, acikYaz] = useState<{ anahtar: string; son: Bitis | null; sira: number } | null>(null);
  const [gecis, gecisYaz] = useState<{ kuyruk: readonly string[]; son: Bitis } | null>(null);
  const [kalanIs, kalanIsYaz] = useState<Bitis | null>(null);
  const [bildirim, bildirimYaz] = useState(false);
  const [bildirilen, bildirilenYaz] = useState<string | null>(null);
  const bitiyor = useRef(false);
  const ilk = useIlkParcaKarari(yetki.onayla, yetki.yaz);
  const olcumler = useOlcumIsleri();
  const aletler = useAletEtkileri();
  const cevaplar = useCevapBekleyenler();
  const ayirmalar = useAyirmalar(yetki.onayla);
  const kurullar = useKurullar();
  const bakilacak = useBakilacakIsVar(yetki.oku);
  const komut = useKmKomutu();
  const hatali = useHataliBekleyenler(yetki.onayla);
  const giris = useGirisBekleyenler(yetki.onayla);
  const kalemler = useMemo(() => isKalemleri({
    kurullar: kurullar.data, ilkParca: ilk.liste.data, olcumler: olcumler.data, hatali: hatali.data, giris: giris.data, aletler: aletler.data, cevaplar: cevaplar.data,
    ayirmalar: ayirmalar.data,
  }), [kurullar.data, ilk.liste.data, olcumler.data, hatali.data, giris.data, aletler.data, cevaplar.data, ayirmalar.data]);
  const gorevler = useMemo(() => bugunGorevleri(veri, yetki.kapat, yetki.yaz, kurullar.data?.kurullar), [veri, yetki.kapat, yetki.yaz, kurullar.data]);
  const olaylar = useMemo(() => olaylariKur(veri, kurullar.data?.kurullar ?? []), [veri, kurullar.data]);

  const uygula = (e: GorevEylemi) => {
    if (e.tur === 'yol') void gezin(e.yol);
    else if (e.tur === 'gorunum') git(e.gorunum, e.gecis);
  };
  const muayeneSil = (kimlik: string | undefined, kapat: () => void) => {
    const i = kimlik === undefined || !yetki.silebilir('insp') ? undefined : veri.insp.find((x) => x._id === kimlik);
    if (i === undefined) return undefined;
    return async () => {
      try { await komut.sil('insp', i); bildir('tamam', 'Kayıt silindi'); kapat(); } catch (e) { bildir('hata', hataIletisi(e, 'Kayıt silinemedi.')); }
    };
  };
  const olayPenceresi = (kimlik: string, kapat: () => void) => {
    const o = olayBul(olaylar, kimlik);
    return o && <KayitPenceresi key={kimlik} veri={veri} yetki={yetki} o={o} kapat={kapat} />;
  };

  const satirlar: Is[] = sirala<Is>([
    ...kalemler.kurullar.map((k): Is => ({
      ...BOS, anahtar: `kurul:${String(k.id)}`, kategori: 'kurul', konu: `Op ${String(k.opNo)}: ${KARAR_ADI[k.karar]}, ${k.ciddiyet}`,
      alt: k.hakkim === null ? 'Uygun bulunmayan karar' : `${HATALI_KURUL_BIRIM_ADLARI[k.hakkim.birim]} imzası`, ayrinti: k.neden,
      emir: k.emirNo, parcaNo: k.parcaNo, parcaAd: bos(k.parcaAd), lot: k.lot, miktar: adet(k.adet), kimde: k.hakkim === null ? null : HATALI_KURUL_BIRIM_ADLARI[k.hakkim.birim], beklemeMs: gecen(k.zaman),
      panel: (a) => <KurulPaneli kurul={k} {...a} />,
    })),
    ...kalemler.ilkParcalar.map((e): Is => {
      const periyodik = ilkParcaPeriyodikBekliyor(e);
      const pencere = (a: PanelAkisi) => ilk.panel(e, a);
      return {
        ...BOS, anahtar: `ilk:${ilkParcaAnahtari(e)}`, kategori: 'ilk-parca', konu: `${e.opNo === null ? '' : `Op ${String(e.opNo)} `}ilk parça onayı`,
        alt: periyodik ? PERIYODIK_BEKLER : birlestir(ilkParcaOlcuOzeti(e)?.metin, e.resimUyarisi), emir: e.emirNo, parcaNo: e.parcaNo, parcaAd: bos(e.parcaAd), miktar: adet(e.kararBekleyenAdet),
        durduran: !periyodik, ...(periyodik ? { yerinde: (kapat) => pencere({ kapat, bitti: () => Promise.resolve() }) } : { panel: pencere }),
      };
    }),
    ...kalemler.olcumler.map((n): Is => ({
      ...BOS, anahtar: `olcum:${String(n.numuneId)}`, kategori: 'olcum', konu: `Op ${String(n.opNo)}: ${n.neden}${n.parcaSayisi === null ? '' : `, ${String(n.parcaSayisi)}. parça`}`,
      alt: birlestir(olcuOzeti(n).metin, n.kritik && 'Kritik ölçü var', n.emirBitti && 'Emir bitti'), ayrinti: n.isteyen && `İsteyen: ${n.isteyen}`, emir: n.emirNo, parcaNo: n.parcaNo, parcaAd: bos(n.parcaAd), beklemeMs: gecen(n.istendi), durduran: n.ilkParca && !n.emirBitti,
      panel: (a) => <OlcumIsiPaneli is={n} yazabilir={yetki.yaz} onaylayabilir={yetki.onayla} {...a} />,
    })),
    ...kalemler.cevaplar.map((o): Is => ({
      ...BOS, anahtar: `cevap:${String(o.olcumId)}`, kategori: 'olcum', konu: `Sınır dışı ölçü, balon ${String(o.balonNo)}: ${olculenMetni(o)}`,
      alt: birlestir(`Op ${String(o.opNo)}`, o.emirKapandi && 'Emir kapandı'), ayrinti: birlestir(`${o.nominal}, sınır ${olcuSiniri(o)}`, o.yanlisSayisi > 0 && `${String(o.yanlisSayisi)} kez yanlış yazıldı`, o.kisi && `Ölçen: ${o.kisi}`),
      emir: o.emirNo, parcaNo: o.parcaNo, beklemeMs: gecen(o.zaman), panel: (a) => <OlcumCevabiPaneli olcum={o} {...a} />,
    })),
    ...kalemler.ayirmalar.map((x): Is => ({
      ...BOS, anahtar: `ayrilan:${String(x.id)}`, kategori: 'ayrilan', konu: `Op ${String(x.opNo)}: balon ${String(x.balonNo)} sınır dışı, ${olculenMetni(x)}`,
      alt: x.acik > 0 ? `${String(x.acik)} parça ayrıldı` : x.neden === null || x.neden === 'parcaYok' ? 'Ayrılmayan parça' : 'Ayrılamadı',
      ayrinti: birlestir(`${x.nominal}, sınır ${olcuSiniri(x)}`, x.makine?.ad, kalanMetni(x.kalan), x.neden && NEDEN_METNI[x.neden], x.kisi && `Ölçen: ${x.kisi}`),
      emir: x.emirNo, parcaNo: x.parcaNo, miktar: x.acik > 0 ? adet(x.acik) : null, beklemeMs: gecen(x.zaman), kendiSoyler: true, panel: (a) => <AyirmaKarariPaneli ayirma={x} {...a} />,
    })),
    ...kalemler.hatalilar.map((k): Is => ({
      ...BOS, anahtar: `hatali:${String(k.id)}`, kategori: 'hatali', konu: `Op ${String(k.isEmri.opNo)}: ${k.hurdaNedeni.ad}`, alt: k.makine?.kod ?? null, ayrinti: birlestir(k.makine?.ad, k.aciklama, `Bildiren: ${k.kisi.ad ?? `#${String(k.kisi.id)}`}`),
      emir: k.uretimEmri.emirNo, parcaNo: k.uretimEmri.parcaNo, parcaAd: bos(k.uretimEmri.parcaAd), lot: k.lot?.karantina ?? null, miktar: adet(k.adet), beklemeMs: gecen(k.zaman), kendiSoyler: true,
      panel: (a) => <HataliKarari kayit={k} inceleme={() => { git('hatali-parcalar', { ac: String(k.id) }); }} {...a} />,
    })),
    ...kalemler.gkk.map((x): Is => ({
      ...BOS, anahtar: `gkk:${String(x.malKabulSatirId)}`, kategori: 'gkk', konu: x.durum === 'karar_bekliyor' ? `${miktarMetni(x.hataliMiktar)} ${x.birim ?? ''} hatalı, karar bekliyor`.replace('  ', ' ') : 'Satın alma girişi',
      alt: birlestir(x.malKabulNo, !x.sertifikaVar && 'Sertifika yok'), ayrinti: birlestir(x.tedarikciAdi, x.siparisNo, x.talepNo, x.talepEden && `Talep eden: ${x.talepEden}`), parcaNo: x.malzemeKod ?? `#${String(x.malzemeId)}`, parcaAd: bos(x.malzemeAd), lot: x.partiEtiketi, miktar: `${miktarMetni(x.miktar)} ${x.birim ?? ''}`.trim(),
      beklemeMs: gecen(x.zaman), gelis: { firma: x.tedarikciAdi, siparis: x.siparisNo, sertifika: x.sertifikaVar ? 'Var' : 'Yok' }, kendiSoyler: true, panel: (a) => <GkkFormu id={x.malKabulSatirId} sablonlar={veri.tpl} cihazlar={veri.dev} aql={varsayilanAql(veri.ayarlar)} {...a} />,
    })),
    ...kalemler.fason.map((f): Is => ({
      ...BOS, anahtar: `fason:${String(f.fasonIsEmriId)}`, kategori: 'gkk', konu: `Op ${String(f.opNo)} fason dönüşü`, alt: f.malKabulNo, ayrinti: f.firmaAdi, emir: f.emirNo, parcaNo: f.parcaNo, parcaAd: bos(f.parcaAd),
      miktar: f.bekleyenAdet === null ? `${miktarMetni(f.bekleyen)} ${f.birim ?? ''}`.trim() : adet(f.bekleyenAdet), beklemeMs: gecen(f.sonZaman), gelis: { firma: f.firmaAdi, siparis: null, sertifika: null }, panel: (a) => <FasonKarari satir={f} {...a} />,
    })),
    ...kalemler.kaynakta.map((m): Is => ({
      ...BOS, anahtar: `kaynakta:${String(m.muayeneIsEmriId)}`, kategori: 'gkk', konu: `Op ${String(m.opNo)} kaynağında muayene`, alt: m.eksik.length > 0 ? `${String(m.eksik.length)} belge eksik` : null, ayrinti: m.firmaAdi,
      emir: m.emirNo, parcaNo: m.parcaNo, parcaAd: bos(m.parcaAd), miktar: adet(m.bekleyen), beklemeMs: gecen(m.ilkGidis), gelis: { firma: m.firmaAdi, siparis: null, sertifika: m.zorunlu.length === 0 ? null : m.eksik.length > 0 ? 'Eksik' : 'Var' },
      panel: (a) => <KaynaktaMuayene satir={m} {...a} />,
    })),
    ...kalemler.muayeneler.map((m): Is => ({
      ...BOS, anahtar: `muayene:${String(m.isEmriId)}`, kategori: 'gkk', konu: `Op ${String(m.opNo)} kaynağında muayene`, alt: isAdi(m, bugunGunu()), ayrinti: birlestir(MUAYENE_YAPAN_ADLARI[m.yapan], m.randevu?.an && `Randevu ${randevuMetni(m.randevu.an)}`),
      emir: m.emirNo, parcaNo: m.parcaNo, parcaAd: bos(m.parcaAd), miktar: adet(m.bekleyen), kimde: m.randevu?.gelecek ?? null, beklemeMs: gunden(m.haberTarihi), yalnizGun: true,
      panel: (a) => <MuayenePenceresi isEmriId={m.isEmriId} ilk={siradakiIs(m, bugunGunu())} {...a} />,
    })),
    ...kalemler.aletler.map((e): Is => ({
      ...BOS, anahtar: `alet:${String(e.kayitId)}`, kategori: 'kalibrasyon', konu: `${aletMetni(e)}: uygunsuz çıktı`, alt: etkiOzeti(e), ayrinti: `Ölçüm aralığı: ${etkiAraligi(e)}`, beklemeMs: gunden(e.tarih), yalnizGun: true,
      panel: (a) => <AletEtkisiPaneli etki={e} kapatabilir={yetki.onayla} {...a} />,
    })),
    ...gorevler.map((g): Is => {
      const e = g.eylem;
      return {
        ...BOS, anahtar: `g:${g.kimlik}`, kategori: g.kategori, konu: g.konu, alt: g.olay === undefined ? null : bos(g.kayit), ayrinti: bos(`${g.kayit ?? ''} ${g.alt}`), parcaNo: bos(g.parca), parcaAd: bos(g.parcaAd), lot: bos(g.lot), miktar: bos(g.miktar), kimde: bos(g.kisi),
        termin: g.termin ?? null, beklemeMs: g.bekleyenGun === undefined ? null : g.bekleyenGun * GUN_MS, yalnizGun: true,
        ...(e.tur === 'formOnayi' ? { panel: (a) => <FormOnayi kayit={e.kayit} formuAc={() => { git('kayitlar', { ac: e.kayit._id }); }} {...a} /> }
          : e.tur === 'yenidenBaslat' ? { yerinde: (kapat) => <YenidenBaslatPenceresi parcaNo={e.parcaNo} kapat={kapat} /> }
          : { yerinde: (kapat) => (g.olay === undefined ? <GorevPaneli gorev={g} yap={() => { uygula(e); }} sil={muayeneSil(g.muayene, kapat)} kapat={kapat} /> : olayPenceresi(g.olay, kapat)) }),
      };
    }),
  ], bugunGunu());

  // Onay yetkisi olmayandan istenmeyen liste eksik sayılmaz.
  const kaynaklar: EkranKaynagi<KategoriAnahtari>[] = [
    ...(yetki.onayla ? [
      { anahtar: 'ilk-parca' as const, ad: 'İlk parça kararları', sorgu: ilk.liste }, { anahtar: 'hatali' as const, ad: 'Hatalı parçalar', sorgu: hatali },
      { anahtar: 'ayrilan' as const, ad: 'Ayrılan parçalar', sorgu: ayirmalar },
      { anahtar: 'gkk' as const, ad: 'Giriş kontrolleri', sorgu: giris },
    ] : []),
    { anahtar: 'olcum', ad: 'Bekleyen ölçümler', sorgu: olcumler }, { anahtar: 'kalibrasyon', ad: 'Uygunsuz alet etkileri', sorgu: aletler },
    { anahtar: 'olcum', ad: 'Sınır dışı ölçüler', sorgu: cevaplar },
    { anahtar: 'kurul', ad: 'Kurul imzaları', sorgu: kurullar },
  ];
  const gelmeyen = gelmeyenKaynaklar(kaynaklar);
  const bilinmeyen = new Set([...gelmeyen].map((k) => KATEGORILER[k].grup));
  const alinamayan = alinamayanKaynaklar(kaynaklar).length > 0;

  // Süzgeçteki işler, ekrandaki sırayla: "sıradaki" ve oklar bunun içinde gezer.
  const gorunen = useRef<readonly string[]>([]);
  const kuyruktaki = (): string[] => gorunen.current.filter((x) => satirlar.some((s) => s.anahtar === x && s.panel !== undefined));
  const ac = (anahtar: string) => { kalanIsYaz(null); acikYaz({ anahtar, son: null, sira: 0 }); };
  const kapat = () => { acikYaz(null); };
  const bitti = async (b: Bitis) => {
    const sira = kuyruktaki();
    // Başkasının bitirdiği iş listeden düşmüştür; yerine geçen, onun son sırasındadır.
    const bulunan = sira.indexOf(acik?.anahtar ?? '');
    const yer = bulunan < 0 ? sonYer.current : bulunan, ardi = bulunan < 0 ? yer : yer + 1;
    bitiyor.current = true;
    await Promise.race([
      Promise.all(IS_KAYNAKLARI.map((queryKey) => istemci.invalidateQueries({ queryKey, exact: true }))),
      new Promise((tamam) => { setTimeout(tamam, YENILEME_EN_COK_MS); }),
    ]);
    gecisYaz({ kuyruk: [...(b.surer === true && acik ? [acik.anahtar] : []), ...sira.slice(ardi), ...sira.slice(0, yer)], son: b });
  };
  useEffect(() => {
    if (gecis === null) return;
    bitiyor.current = false;
    gecisYaz(null);
    const sonraki = gecis.kuyruk.find((x) => satirlar.some((s) => s.anahtar === x && s.panel !== undefined));
    if (sonraki !== undefined) { acikYaz((x) => ({ anahtar: sonraki, son: gecis.son, sira: (x?.sira ?? 0) + 1 })); return; }
    acikYaz(null);
    bildir(gecis.son.ton ?? 'tamam', `${gecis.son.ileti}. Burada bitirilecek başka iş kalmadı.`);
    if (gecis.son.ek !== undefined || gecis.son.dugme !== undefined) kalanIsYaz(gecis.son);
  }, [gecis]);
  // Panel açıkken yenilenen satır panele de yansır; listeden düşen satır açıldığı hâliyle kalır, yazılan silinmez.
  const sonSatir = useRef<Is | undefined>(undefined);
  const guncel = acik && satirlar.find((x) => x.anahtar === acik.anahtar);
  if (guncel) sonSatir.current = guncel;
  const acikSatir = acik && sonSatir.current?.anahtar === acik.anahtar ? sonSatir.current : undefined;
  const sira = kuyruktaki();
  const sonYer = useRef(0);
  const yer = acik === null ? -1 : sira.indexOf(acik.anahtar);
  if (yer >= 0) sonYer.current = yer;
  const komsu = (n: number) => { const x = sira[n]; if (x === undefined) kapat(); else acikYaz((o) => ({ anahtar: x, son: null, sira: (o?.sira ?? 0) + 1 })); };
  const isSirasi: IsSirasi = {
    yer: yer + 1, toplam: sira.length, dustu: !guncel && !bitiyor.current && acikSatir?.kendiSoyler !== true,
    git: (yon) => { komsu(yer + yon); }, sonraki: () => { komsu(Math.min(sonYer.current, sira.length - 1)); },
  };

  const yeni = (tur: string) => () => { git('kayitlar', { ac: YENI_KAYIT, on: { tur } }); };
  const yeniler: MenuOgesi[] = [
    { anahtar: 'olcum', baslik: 'Emirsiz ölçüm', simge: 'ruler', sec: yeni('muayene') },
    { anahtar: 'belge', baslik: 'Belge yükle', simge: 'upload', sec: yeni('belge') },
    { anahtar: 'form', baslik: 'Form doldur', simge: 'edit', sec: yeni('form-sec') },
    { anahtar: 'resim', baslik: 'Resim ya da model yükle', simge: 'cube', sec: () => { git('parcalar', { ac: YENI_KAYIT, on: { tur: 'resim' } }); } },
  ];

  return (
    <div className="tc-km-u tc-km1-bugun">
      <Kart baslik="Kalite işleri" sag={yetki.yaz || bakilacak.isVar ? (
        <span className="tc-km-u-sira">
          {/* Bilgi listeden sonra gelir: başlık satırında durur ki listeyi aşağı itmesin. */}
          {bakilacak.isVar && <Dugme simge="alert" onClick={() => { git('bakilacak-isler'); }}>Bakılacak işler</Dugme>}
          {yetki.yaz && <><Menu etiket="Yeni kayıt" metin="Yeni" simge="plus" ogeler={yeniler} /><Dugme tur="birincil" onClick={() => { bildirimYaz(true); }}>Uygunsuzluk bildir</Dugme></>}
        </span>
      ) : undefined}>
        {kalanIs && <BitisSatiri b={kalanIs} />}
        {bakilacak.isVar && bakilacak.alinamadi && <Bant ton="hata">Bakılacak işler listesi alınamadı.</Bant>}
        <EksikKaynaklar kaynaklar={kaynaklar} etkisi="Listede bekleyen iş eksik olabilir." />
        <IsListesi satirlar={satirlar} bilinmeyen={bilinmeyen} durum={alinamayan ? 'alinamadi' : gelmeyen.size > 0 ? 'bekliyor' : 'tamam'} suzgec={suzgec} suzgecYaz={suzgecYaz} ara={ara} araYaz={araYaz} gorunen={gorunen} ac={ac}
          menuEki={yetki.onayla ? [{ anahtar: 'hatali', baslik: 'Hatalı parçalar listesi', simge: 'alert', sec: () => { git('hatali-parcalar'); } }] : []} />
      </Kart>
      {acik && acikSatir?.panel && (
        <AkisSaglayici key={`${String(acik.sira)}:${acik.anahtar}`} son={acik.son} sira={isSirasi}>{acikSatir.panel({ kapat, bitti })}</AkisSaglayici>
      )}
      {acik && acikSatir?.yerinde?.(kapat)}
      {bildirim && <BildirimFormu veri={veri} yetki={yetki} on={undefined} kapat={() => { bildirimYaz(false); }} acildi={(kimlik) => { bildirimYaz(false); bildirilenYaz(kimlik); }} />}
      {bildirilen !== null && olayPenceresi(bildirilen, () => { bildirilenYaz(null); })}
    </div>
  );
}
