import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { MUAYENE_YAPAN_ADLARI } from '#paylasilan/kaynakta-muayene.ts';
import { parcaRevMetni } from '#paylasilan/sozlesme/emir-durumu.ts';
import {
  alinamayanKaynaklar, Dugme, DurumKutusu, EksikKaynaklar, gelmeyenKaynaklar, Rozet, SayfaBasligi, Simge, Tablo, useBildirim, useIzgaraListesi, type EkranKaynagi, type RozetTonu, type Sutun,
} from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { useAdresAramasi } from '../../../../ortak/veri/adres-aramasi.ts';
import { trd } from '../bicim.ts';
import { HataliKarari } from '../hatali/HataliKarari.tsx';
import { HATALI_ANAHTARI, KARAR_ADI, KARAR_TONU, makineMetni } from '../hatali/ortak.ts';
import { AkisSaglayici, BitisSatiri, type Bitis, type PanelAkisi } from '../is-akisi.tsx';
import { STUDYO_YOLU, type EkranOzellikleri, type KmSayaci } from '../sekmeler.ts';
import type { FormKaydi } from '../tipler.ts';
import { FasonKarari } from '../giris/FasonKarari.tsx';
import { varsayilanAql } from '../aql.ts';
import { GkkFormu } from '../giris/GkkFormu.tsx';
import { KaynaktaMuayene } from '../giris/KaynaktaMuayene.tsx';
import { MuayenePenceresi } from '../giris/muayene/MuayenePenceresi.tsx';
import { MuayeneDurumRozeti, bugun as bugunGunu, isAdi, randevuMetni, siradakiIs, yerMetni } from '../giris/muayene/satirlar.tsx';
import { miktarMetni } from '../giris/ortak.ts';
import { AYIRMALAR_ANAHTARI, ayirmaBasligi, AyirmaKarariPaneli, useAyirmalar } from './AyirmaKarari.tsx';
import { kalanMetni, NEDEN_METNI } from './ayirma-metni.ts';
import { ALET_ETKILERI_ANAHTARI, AletEtkisiPaneli, aletMetni, etkiAraligi, etkiOzeti, useAletEtkileri } from './AletEtkisi.tsx';
import { FormOnayi } from './FormOnayi.tsx';
import { GIRIS_ANAHTARI } from './GirisKarari.tsx';
import { ILK_PARCA_ANAHTARI, ilkParcaAnahtari, useIlkParcaKarari, type IlkParcaEmri } from './IlkParcaKarari.tsx';
import { cevapBasligi, OLCUM_CEVAPLARI_ANAHTARI, OlcumCevabiPaneli, useCevapBekleyenler } from './OlcumCevabi.tsx';
import { OLCUM_ISLERI_ANAHTARI, OlcumIsiPaneli, useOlcumIsleri } from './OlcumIsi.tsx';
import { beklemeMetni, olculenMetni, olcuOzeti, olcuSiniri } from './olcum-kurallari.ts';
import { isKalemleri, useGirisBekleyenler, useHataliBekleyenler } from './bekleyenler.ts';
import { bugunGorevleri, bugunOzeti, type BugunOzeti, type Gorev, type GorevEylemi } from './gorevler.ts';
import { HATALI_KURUL_BIRIM_ADLARI } from '#paylasilan/sozlesme/hatali-kurul-sabitleri.ts';
import { CIDDIYET_TONU, KurulPaneli, KURULLAR_ANAHTARI, useKurullar } from '../kurul/KurulPaneli.tsx';
import { kategori, kategoriCipleri, TUMU, type KategoriAnahtari } from './kategoriler.ts';
import './bugun.css';

// Sıradaki işe geçmeden liste yenilenir ki başkasının bitirdiği iş açılmasın; cevap gelmezse eldeki listeyle geçilir.
const YENILEME_EN_COK_MS = 4000;
const IS_KAYNAKLARI = [ILK_PARCA_ANAHTARI, OLCUM_ISLERI_ANAHTARI, HATALI_ANAHTARI, GIRIS_ANAHTARI, ALET_ETKILERI_ANAHTARI, OLCUM_CEVAPLARI_ANAHTARI, AYIRMALAR_ANAHTARI, KURULLAR_ANAHTARI] as const;

// Bölüm sayacı uygulamanın "Bugün" rozetidir: acil (öncelik 0-1) iş sayısı.
export const BugunSayaci: KmSayaci = (veri) => {
  const n = bugunGorevleri(veri, false).filter((g) => g.oncelik <= 1).length;
  return { n, kotu: n > 0 };
};

const tarihMetni = (): string => new Date().toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' });

// 4591, 4644: Kalite işleri tek tabloda. Sunucudan gelen kararlar (ilk parça, bekleyen ölçüm, hatalı parça, GKK, fason dönüşü, kaynağında muayene) ve
// uygulama verisinden çıkan görevler (kalibrasyon, DÖF, form, belge ...) aynı satır biçimine iner ve kategoriyle işaretlenir; tablo
// çipleri kategoriye göre süzer. Her satırın kaynağı kendi ucunun yetkisiyle istenir (Risk notu). Satırın işlemi kendi penceresini açar.
interface BugunSatiri {
  anahtar: string;
  oncelik: number;
  kategori: KategoriAnahtari;
  altTur: string | null;
  baslik: string;
  ayrinti: string | null;
  uyari?: ReactNode;
  kayit: string | null;
  parca: string | null;
  lot: string | null;
  miktar: string | null;
  kisi: string | null;
  tarih: string | null;
  gun: number | null;
  gunEtiketi: string | null;
  islem: ReactNode;
  // Listenin üstünde biten işin paneli; başka sayfada biten işte yoktur ve "sıradaki" onu atlar.
  panel?: (a: PanelAkisi) => ReactNode;
}
const ONCELIK: Record<number, { ad: string; ton: RozetTonu }> = {
  0: { ad: 'Acil', ton: 'hata' }, 1: { ad: 'Bugün', ton: 'uyari' }, 2: { ad: 'Normal', ton: 'bilgi' }, 3: { ad: 'Normal', ton: 'bilgi' }, 4: { ad: 'Hazırlık', ton: 'bilgi' },
};
const KARAR_KATEGORILERI: ReadonlySet<KategoriAnahtari> = new Set(['ilk-parca', 'ayrilan', 'hatali', 'gkk', 'urun-karari']);
const oncelikOf = (o: number) => ONCELIK[o] ?? ONCELIK[4]!;
const bos = (v: string | null | undefined): string | null => (v === undefined || v === null || v.trim() === '' ? null : v);
const saat = (zaman: string): string => new Date(zaman).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const ilkAnahtari = (e: IlkParcaEmri): string => `ilk:${ilkParcaAnahtari(e)}`;
const gunFarki = (zaman: string): number => Math.max(0, Math.floor((Date.now() - Date.parse(zaman)) / 86_400_000));

const SUTUNLAR: Sutun<BugunSatiri>[] = [
  { anahtar: 'oncelik', baslik: 'Öncelik', siraDegeri: (s) => s.oncelik, kirilmaz: true, sirala: true, kartRozet: true, csv: (s) => oncelikOf(s.oncelik).ad,
    hucre: (s) => <Rozet ton={oncelikOf(s.oncelik).ton}>{oncelikOf(s.oncelik).ad}</Rozet> },
  { anahtar: 'kategori', baslik: 'Kategori', sirala: true, kartta: true, csv: (s) => [kategori(s.kategori).ad, s.altTur].filter(Boolean).join(': '),
    suzgecMetni: (s) => kategori(s.kategori).ad,
    hucre: (s) => (
      <span className="tc-km1-kategori">
        <span><Simge ad={kategori(s.kategori).simge} boyut="k" />{kategori(s.kategori).ad}</span>
        {s.altTur && <small>{s.altTur}</small>}
      </span>
    ) },
  { anahtar: 'baslik', baslik: 'Konu', sirala: true, kartta: true, csv: (s) => s.baslik,
    hucre: (s) => <span className="tc-km1-konu"><b>{s.baslik}</b>{s.uyari}</span> },
  { anahtar: 'parca', baslik: 'Parça / malzeme', sirala: true, kartta: true, kes: true, hucre: (s) => s.parca },
  { anahtar: 'lot', baslik: 'Lot', mono: true, kirilmaz: true, sirala: true, hucre: (s) => s.lot },
  { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', kirilmaz: true, sirala: true, kartta: true, hucre: (s) => s.miktar },
  { anahtar: 'kisi', baslik: 'Kişi / sorumlu', sirala: true, kes: true, hucre: (s) => s.kisi },
  { anahtar: 'tarih', baslik: 'Tarih', kirilmaz: true, sirala: true, csv: (s) => s.tarih, hucre: (s) => s.tarih },
  { anahtar: 'gun', baslik: 'Bekleme / termin', siraDegeri: (s) => s.gun, kirilmaz: true, sirala: true, kartta: true, csv: (s) => s.gunEtiketi, hucre: (s) => s.gunEtiketi },
  { anahtar: 'ayrinti', baslik: 'Ayrıntı', kes: true, hucre: (s) => s.ayrinti },
];

// Büyük yazı düğmesi ve tercihi kabuktadır; Bugün'de özet şeridi gizlenir (uygulamadaki gibi).
export function Bugun({ veri, yetki, git, atolye }: EkranOzellikleri) {
  const gezin = useNavigate();
  const [onaylanan, onaylananYaz] = useState<FormKaydi | null>(null);
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [acik, acikYaz] = useState<{ anahtar: string; son: Bitis | null; sira: number } | null>(null);
  const [gecis, gecisYaz] = useState<{ kuyruk: readonly string[]; son: Bitis } | null>(null);
  const [kalanIs, kalanIsYaz] = useState<Bitis | null>(null);
  const ac = (anahtar: string) => { kalanIsYaz(null); acikYaz({ anahtar, son: null, sira: 0 }); };
  const [kategoriSecimi, kategoriSecimiYaz] = useState<string>(TUMU);
  const gorevler = bugunGorevleri(veri, yetki.kapat, yetki.yaz);
  const ozet = bugunOzeti(veri);
  const ilk = useIlkParcaKarari(yetki.onayla, yetki.yaz, (e) => { ac(ilkAnahtari(e)); });
  const olcumler = useOlcumIsleri();
  const aletler = useAletEtkileri();
  const cevaplar = useCevapBekleyenler();
  const ayirmalar = useAyirmalar(yetki.onayla);
  const kurullar = useKurullar();
  const hatali = useHataliBekleyenler(yetki.onayla);
  const giris = useGirisBekleyenler(yetki.onayla);
  const kalemler = useMemo(() => isKalemleri({
    kurullar: kurullar.data, ilkParca: ilk.liste.data, olcumler: olcumler.data, hatali: hatali.data, giris: giris.data, aletler: aletler.data, cevaplar: cevaplar.data,
    ayirmalar: ayirmalar.data,
  }), [kurullar.data, ilk.liste.data, olcumler.data, hatali.data, giris.data, aletler.data, cevaplar.data, ayirmalar.data]);

  const uygula = (e: GorevEylemi) => {
    if (e.tur === 'yol') void gezin(e.yol);
    else if (e.tur === 'formOnayi') onaylananYaz(e.kayit);
    else git(e.gorunum, e.gecis);
  };
  const gorevIslemi = (g: Gorev) => (
    <span className="tc-km1-gorev-eylem">
      <Dugme tur="ikincil" onClick={() => { uygula(g.eylem); }}>{g.eylemMetni}</Dugme>
    </span>
  );

  const satirlar: BugunSatiri[] = useMemo(() => [
    ...kalemler.kurullar.map((k): BugunSatiri => ({
      anahtar: `kurul:${String(k.id)}`, oncelik: 1, kategori: 'kurul', altTur: k.hakkim === null ? 'Uygun bulunmayan karar' : HATALI_KURUL_BIRIM_ADLARI[k.hakkim.birim], baslik: `${k.emirNo} · Op ${String(k.opNo)}`,
      uyari: <><Rozet ton={KARAR_TONU[k.karar]}>{`${KARAR_ADI[k.karar]}: ${String(k.adet)} adet`}</Rozet><Rozet ton={CIDDIYET_TONU[k.ciddiyet]}>{k.ciddiyet}</Rozet></>, ayrinti: k.neden,
      kayit: k.emirNo, parca: `${k.parcaNo} ${k.parcaAd}`, lot: k.lot, miktar: `${String(k.adet)} adet`, kisi: k.yazan, tarih: saat(k.zaman), gun: gunFarki(k.zaman), gunEtiketi: beklemeMetni(k.zaman, Date.now()),
      islem: <span className="tc-km1-gorev-eylem"><Dugme tur="ikincil" onClick={() => { ac(`kurul:${String(k.id)}`); }}>{k.hakkim === null ? 'Değerlendir' : 'İmzala'}</Dugme></span>,
      panel: (a) => <KurulPaneli kurul={k} {...a} />,
    })),
    ...kalemler.ilkParcalar.map((e): BugunSatiri => ({
      anahtar: ilkAnahtari(e), oncelik: 1, kategori: 'ilk-parca', altTur: null, baslik: `${e.emirNo}${e.opNo === null ? '' : ` · Op ${String(e.opNo)}`}`,
      ayrinti: `Emir ${String(e.adet)} adet${e.parcaRevizyonu === undefined ? '' : ` · ${parcaRevMetni(e.parcaRevizyonu)}`}`, uyari: <>{ilk.olcuRozeti(e)}{ilk.resimUyarisi(e)}</>,
      kayit: e.emirNo, parca: `${e.parcaNo} ${e.parcaAd}`.trim(), lot: null, miktar: `${String(e.kararBekleyenAdet)} adet`, kisi: null, tarih: null, gun: null, gunEtiketi: null,
      islem: ilk.islem(e), panel: (a) => ilk.panel(e, a),
    })),
    ...kalemler.olcumler.map((n): BugunSatiri => {
      const ozet = olcuOzeti(n);
      return {
        anahtar: `olcum:${String(n.numuneId)}`, oncelik: n.ilkParca || n.kritik ? 1 : 2, kategori: 'olcum', altTur: n.neden, baslik: `${n.emirNo} · Op ${String(n.opNo)}`,
        ayrinti: n.kritik ? 'Kritik ölçü var' : null, uyari: <><Rozet ton={ozet.ton}>{ozet.metin}</Rozet>{n.emirBitti && <Rozet ton="uyari">Emir bitti</Rozet>}</>,
        kayit: n.emirNo, parca: `${n.parcaNo} ${n.parcaAd}`.trim(), lot: null, miktar: n.parcaSayisi === null ? null : `${String(n.parcaSayisi)}. parça`, kisi: n.isteyen,
        tarih: saat(n.istendi), gun: gunFarki(n.istendi), gunEtiketi: beklemeMetni(n.istendi, Date.now()),
        islem: <span className="tc-km1-gorev-eylem"><Dugme tur="ikincil" onClick={() => { ac(`olcum:${String(n.numuneId)}`); }}>{yetki.yaz && n.girilen < n.beklenen ? 'Ölç' : 'Aç'}</Dugme></span>,
        panel: (a) => <OlcumIsiPaneli is={n} yazabilir={yetki.yaz} onaylayabilir={yetki.onayla} {...a} />,
      };
    }),
    ...kalemler.ayirmalar.map((x): BugunSatiri => ({
      anahtar: `ayrilan:${String(x.id)}`, oncelik: 1, kategori: 'ayrilan', altTur: null, baslik: ayirmaBasligi(x),
      uyari: <><Rozet ton="uyari">{x.acik > 0 ? `${String(x.acik)} parça ayrıldı` : x.neden === null || x.neden === 'parcaYok' ? 'Ayrılmayan parça' : 'Ayrılamadı'}</Rozet><Rozet ton="hata">{`Balon ${String(x.balonNo)}: ${olculenMetni(x)}`}</Rozet></>,
      ayrinti: [`${x.nominal}, sınır ${olcuSiniri(x)}`, x.makine?.ad, kalanMetni(x.kalan), x.neden && NEDEN_METNI[x.neden]].filter(Boolean).join(' · '),
      kayit: x.emirNo, parca: x.parcaNo, lot: null, miktar: x.acik > 0 ? `${String(x.acik)} adet` : null, kisi: x.kisi, tarih: saat(x.zaman), gun: gunFarki(x.zaman), gunEtiketi: beklemeMetni(x.zaman, Date.now()),
      islem: <span className="tc-km1-gorev-eylem"><Dugme tur="ikincil" onClick={() => { ac(`ayrilan:${String(x.id)}`); }}>Karar ver</Dugme></span>,
      panel: (a) => <AyirmaKarariPaneli ayirma={x} {...a} />,
    })),
    ...kalemler.hatalilar.map((k): BugunSatiri => ({
      anahtar: `hatali:${String(k.id)}`, oncelik: 1, kategori: 'hatali', altTur: null, baslik: `${k.uretimEmri.emirNo} · Op ${String(k.isEmri.opNo)}`,
      ayrinti: ['Kalitede, karar bekliyor', k.hurdaNedeni.ad, `Çıktığı makine ${makineMetni(k)}`, k.aciklama].filter(Boolean).join(' · '),
      kayit: k.uretimEmri.emirNo, parca: k.uretimEmri.parcaNo, lot: k.lot?.karantina ?? null, miktar: `${String(k.adet)} adet`, kisi: k.kisi.ad ?? `#${String(k.kisi.id)}`,
      tarih: saat(k.zaman), gun: gunFarki(k.zaman), gunEtiketi: null,
      islem: (
        <span className="tc-km1-gorev-eylem">
          <Dugme tur="ikincil" onClick={() => { ac(`hatali:${String(k.id)}`); }}>Karar ver</Dugme>
        </span>
      ),
      panel: (a) => <HataliKarari kayit={k} inceleme={() => { git('hatali-parcalar', { ac: String(k.id) }); }} {...a} />,
    })),
    ...kalemler.gkk.map((x): BugunSatiri => ({
      anahtar: `gkk:${String(x.malKabulSatirId)}`, oncelik: x.durum === 'karar_bekliyor' ? 1 : 2, kategori: 'gkk',
      altTur: x.durum === 'karar_bekliyor' ? 'Hatalı lot kararı' : 'Satın alma girişi',
      baslik: x.malKabulNo, uyari: x.sertifikaVar ? null : <Rozet ton="uyari">Sertifika yok</Rozet>,
      ayrinti: [x.tedarikciAdi, x.siparisNo, x.talepNo, x.durum === 'karar_bekliyor' ? `${miktarMetni(x.hataliMiktar)} hatalı` : null].filter(Boolean).join(' · ') || null,
      kayit: x.malKabulNo, parca: `${x.malzemeKod ?? `#${String(x.malzemeId)}`} ${x.malzemeAd ?? ''}`.trim(), lot: x.partiEtiketi, miktar: `${miktarMetni(x.miktar)} ${x.birim ?? ''}`.trim(),
      kisi: x.talepEden ?? null, tarih: trd(x.zaman), gun: gunFarki(x.zaman), gunEtiketi: `${String(gunFarki(x.zaman))} gün bekliyor`,
      islem: (
        <span className="tc-km1-gorev-eylem">
          <Dugme tur="ikincil" onClick={() => { ac(`gkk:${String(x.malKabulSatirId)}`); }}>{x.durum === 'gkk_bekliyor' ? 'GKK yap' : 'Karar ver'}</Dugme>
        </span>
      ),
      panel: (a) => <GkkFormu id={x.malKabulSatirId} sablonlar={veri.tpl} cihazlar={veri.dev} aql={varsayilanAql(veri.ayarlar)} {...a} />,
    })),
    ...kalemler.fason.map((f): BugunSatiri => ({
      anahtar: `fason:${String(f.fasonIsEmriId)}`, oncelik: 2, kategori: 'gkk', altTur: 'Fason dönüşü', baslik: `${f.emirNo} · Op ${String(f.opNo)}`,
      ayrinti: [f.firmaAdi, f.malKabulNo].filter(Boolean).join(' · ') || null,
      kayit: f.emirNo, parca: `${f.parcaNo} ${f.parcaAd}`.trim(), lot: null,
      miktar: f.bekleyenAdet === null ? `${miktarMetni(f.bekleyen)} ${f.birim ?? ''}`.trim() : `${String(f.bekleyenAdet)} adet`,
      kisi: null, tarih: trd(f.sonZaman), gun: gunFarki(f.sonZaman), gunEtiketi: `${String(gunFarki(f.sonZaman))} gün bekliyor`,
      islem: <span className="tc-km1-gorev-eylem"><Dugme tur="ikincil" onClick={() => { ac(`fason:${String(f.fasonIsEmriId)}`); }}>Karar ver</Dugme></span>,
      panel: (a) => <FasonKarari satir={f} {...a} />,
    })),
    ...kalemler.kaynakta.map((m): BugunSatiri => ({
      anahtar: `kaynakta:${String(m.muayeneIsEmriId)}`, oncelik: 2, kategori: 'gkk', altTur: 'Kaynağında muayene', baslik: `${m.emirNo} · Op ${String(m.opNo)}`,
      ayrinti: [m.firmaAdi, m.eksik.length ? `${String(m.eksik.length)} belge eksik` : null].filter(Boolean).join(' · ') || null,
      kayit: m.emirNo, parca: `${m.parcaNo} ${m.parcaAd}`.trim(), lot: null, miktar: `${String(m.bekleyen)} adet`,
      kisi: null, tarih: trd(m.ilkGidis), gun: gunFarki(m.ilkGidis), gunEtiketi: `${String(gunFarki(m.ilkGidis))} gün bekliyor`,
      islem: <span className="tc-km1-gorev-eylem"><Dugme tur="ikincil" onClick={() => { ac(`kaynakta:${String(m.muayeneIsEmriId)}`); }}>Muayene</Dugme></span>,
      panel: (a) => <KaynaktaMuayene satir={m} {...a} />,
    })),
    ...kalemler.muayeneler.map((m): BugunSatiri => ({
      anahtar: `muayene:${String(m.isEmriId)}`, oncelik: 1, kategori: 'gkk', altTur: 'Kaynağında muayene', baslik: `${m.emirNo} · Op ${String(m.opNo)}`, uyari: <MuayeneDurumRozeti m={m} />,
      ayrinti: [yerMetni(m), MUAYENE_YAPAN_ADLARI[m.yapan], m.randevu?.an && `Randevu ${randevuMetni(m.randevu.an)}`].filter(Boolean).join(' · '),
      kayit: m.emirNo, parca: `${m.parcaNo} ${m.parcaAd}`.trim(), lot: null, miktar: `${String(m.bekleyen)} adet`,
      kisi: m.randevu?.gelecek ?? null, tarih: m.haberTarihi === null ? null : trd(m.haberTarihi), gun: null, gunEtiketi: null,
      islem: <span className="tc-km1-gorev-eylem"><Dugme tur="ikincil" onClick={() => { ac(`muayene:${String(m.isEmriId)}`); }}>{isAdi(m, bugunGunu())}</Dugme></span>,
      panel: (a) => <MuayenePenceresi isEmriId={m.isEmriId} ilk={siradakiIs(m, bugunGunu())} {...a} />,
    })),
    ...kalemler.aletler.map((e): BugunSatiri => ({
      anahtar: `alet:${String(e.kayitId)}`, oncelik: 1, kategori: 'kalibrasyon', altTur: 'Uygunsuz alet', baslik: aletMetni(e),
      uyari: <Rozet ton="hata">{etkiOzeti(e)}</Rozet>, ayrinti: `Ölçüm aralığı: ${etkiAraligi(e)}`,
      kayit: e.aletNo, parca: null, lot: null, miktar: null, kisi: null, tarih: trd(e.tarih), gun: gunFarki(e.tarih), gunEtiketi: `${String(gunFarki(e.tarih))} gün bekliyor`,
      islem: <span className="tc-km1-gorev-eylem"><Dugme tur="ikincil" onClick={() => { ac(`alet:${String(e.kayitId)}`); }}>Aç</Dugme></span>,
      panel: (a) => <AletEtkisiPaneli etki={e} kapatabilir={yetki.onayla} {...a} />,
    })),
    ...kalemler.cevaplar.map((o): BugunSatiri => ({
      anahtar: `cevap:${String(o.olcumId)}`, oncelik: 1, kategori: 'olcum', altTur: 'Sınır dışı ölçü', baslik: cevapBasligi(o),
      uyari: <><Rozet ton="hata">{`Balon ${String(o.balonNo)}: ${olculenMetni(o)}`}</Rozet>{o.emirKapandi && <Rozet ton="uyari">Emir kapandı</Rozet>}</>,
      ayrinti: [`${o.nominal}, sınır ${olcuSiniri(o)}`, o.yanlisSayisi > 0 ? `${String(o.yanlisSayisi)} kez yanlış yazıldı` : null].filter(Boolean).join(' · '),
      kayit: o.emirNo, parca: o.parcaNo, lot: null, miktar: null, kisi: o.kisi, tarih: saat(o.zaman), gun: gunFarki(o.zaman), gunEtiketi: beklemeMetni(o.zaman, Date.now()),
      islem: <span className="tc-km1-gorev-eylem"><Dugme tur="ikincil" onClick={() => { ac(`cevap:${String(o.olcumId)}`); }}>Cevapla</Dugme></span>,
      panel: (a) => <OlcumCevabiPaneli olcum={o} {...a} />,
    })),
    ...gorevler.map((g, i): BugunSatiri => ({
      anahtar: `g:${g.grup}:${String(i)}`, oncelik: g.oncelik, kategori: g.kategori, altTur: g.altTur ?? null, baslik: g.baslik, ayrinti: bos(g.alt),
      kayit: bos(g.kayit), parca: bos(g.parca), lot: bos(g.lot), miktar: bos(g.miktar), kisi: bos(g.kisi), tarih: g.tarih ? trd(g.tarih) : null,
      gun: g.gun ?? null, gunEtiketi: g.gunEtiketi ?? null, islem: gorevIslemi(g),
    })),
  ].sort((a, b) => a.oncelik - b.oncelik), [kalemler, gorevler]);

  // 4644 (kullanıcı 21.12, 4591 karar B'nin ayrı tablolarının yerine): bütün işler tek tabloda; kategori çipleri süzer, sıra öncelik.
  const sutunlar = useMemo(() => [...SUTUNLAR, { anahtar: 'islem', baslik: 'İşlem', eylem: true, sabit: 'sag' as const, csv: false as const, hucre: (s: BugunSatiri) => s.islem }], []);
  // Her kaynağın satırları tek kategoriye iner; onay yetkisi olmayandan istenmeyen liste eksik sayılmaz.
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
  const alinamayan = alinamayanKaynaklar(kaynaklar).length > 0;
  const cipler = kategoriCipleri(satirlar, gelmeyen);
  // Özetteki "Kalite kararı bekleyen" tablonun karar satırlarını sayar (tek doğru sayı): ilk parça, ayrılan parça, hatalı parça, GKK, ürün kararı.
  const kararBekleyen = [...gelmeyen].some((k) => KARAR_KATEGORILERI.has(k)) ? null : satirlar.filter((x) => KARAR_KATEGORILERI.has(x.kategori)).length;
  // Seçili kategorinin işi kalmayınca (son karar verildi) çip kaybolur; tablo Tümü'ne döner, boş süzgeçte kalmaz.
  const etkinKategori = cipler.some((c) => c.deger === kategoriSecimi) ? kategoriSecimi : TUMU;
  const suzulmus = useMemo(() => (etkinKategori === TUMU ? satirlar : satirlar.filter((x) => x.kategori === etkinKategori)), [satirlar, etkinKategori]);
  const [ara, araYaz] = useAdresAramasi();
  const izgara = useIzgaraListesi<BugunSatiri>({
    anahtar: 'km-kalite-isleri', sutunlar, satirlar: suzulmus, degerListesi: true,
    arama: { deger: ara, degistir: araYaz, yerTutucu: 'Kayıt no, parça, lot, kişi, konu' },
  });

  const bitti = async (b: Bitis) => {
    const sira = izgara.satirlar.filter((x) => x.panel !== undefined).map((x) => x.anahtar);
    const yer = sira.indexOf(acik?.anahtar ?? '');
    await Promise.race([
      Promise.all(IS_KAYNAKLARI.map((queryKey) => istemci.invalidateQueries({ queryKey, exact: true }))),
      new Promise((tamam) => { setTimeout(tamam, YENILEME_EN_COK_MS); }),
    ]);
    gecisYaz({ kuyruk: [...(b.surer === true && acik ? [acik.anahtar] : []), ...sira.slice(yer + 1), ...sira.slice(0, Math.max(yer, 0))], son: b });
  };
  useEffect(() => {
    if (gecis === null) return;
    gecisYaz(null);
    const sonraki = gecis.kuyruk.find((x) => satirlar.some((s) => s.anahtar === x && s.panel !== undefined));
    if (sonraki !== undefined) { acikYaz((x) => ({ anahtar: sonraki, son: gecis.son, sira: (x?.sira ?? 0) + 1 })); return; }
    acikYaz(null);
    bildir(gecis.son.ton ?? 'tamam', `${gecis.son.ileti}. Burada bitirilecek başka iş kalmadı.`);
    if (gecis.son.ek !== undefined || gecis.son.dugme !== undefined) kalanIsYaz(gecis.son);
  }, [gecis]);
  // Panel açıkken yenilenen satır panele de yansır; listeden düşen satır açıldığı hâliyle kalır, yazılan silinmez.
  const sonSatir = useRef<BugunSatiri | undefined>(undefined);
  const guncel = acik && satirlar.find((x) => x.anahtar === acik.anahtar);
  if (guncel) sonSatir.current = guncel;
  const acikSatir = acik && sonSatir.current?.anahtar === acik.anahtar ? sonSatir.current : undefined;

  const kisayollar: { anahtar: string; baslik: string; alt: string; simge: SimgeAdi; yap: () => void }[] = [
    { anahtar: 'olcum', baslik: 'Ölçüm yap', alt: 'Resim veya model üzerinde adım adım', simge: 'ruler', yap: () => { void gezin(STUDYO_YOLU); } },
    { anahtar: 'lot', baslik: 'Lot kabul', alt: 'AQL ile numune ve karar', simge: 'box', yap: () => { git('lot-kabul', { ac: 'yeni' }); } },
    // 3117: GKK onayı olan kişi giriş muayenesini mal kabul satırına bağlı GKK listesinden yapar; yalnız muayene yazan bugünkü boş formu açar.
    yetki.onayla
      ? { anahtar: 'giris', baslik: 'Giriş muayenesi', alt: 'GKK listesi: tedarikçiden gelen lotlar, müşteri iadeleri', simge: 'clipboard-check', yap: () => { git('giris-kontrolu'); } }
      : { anahtar: 'giris', baslik: 'Giriş muayenesi', alt: 'Tedarikçiden gelen parça', simge: 'check', yap: () => { git('muayeneler', { ac: 'yeni', on: { tur: 'Giriş' } }); } },
    { anahtar: 'ncr', baslik: 'Uygunsuzluk bildir', alt: 'NCR aç', simge: 'alert', yap: () => { git('uygunsuzluklar', { ac: 'yeni' }); } },
    { anahtar: 'yukle', baslik: 'Resim / model yükle', alt: 'PDF, görüntü veya STEP', simge: 'cube', yap: () => { void gezin(STUDYO_YOLU); } },
  ];

  return (
    <div className="tc-km1-bugun" data-eksik={alinamayan ? '' : undefined}>
      <SayfaBasligi
        baslik="Kalite işleri" simge="bell"
        alt={`${tarihMetni()}${alinamayan ? ', bekleyen işlerin bir kısmı alınamadı' : gelmeyen.size > 0 ? '' : satirlar.length ? `, ${String(satirlar.length)} iş bekliyor` : ', bekleyen iş yok'}`}
      />
      {yetki.yaz && (
        <section className="tc-km1-kisayollar" aria-label="Hızlı işler">
          {kisayollar.map((k) => (
            <button key={k.anahtar} type="button" className="tc-km1-kisayol" title={k.alt} onClick={k.yap}>
              <Simge ad={k.simge} />
              <b>{k.baslik}</b>
              <small>{k.alt}</small>
            </button>
          ))}
        </section>
      )}
      {!atolye && <OzetSeridi ozet={{ ...ozet, karantinada: kararBekleyen }} alinamayan={alinamayan} git={git} />}
      {kalanIs && <BitisSatiri b={kalanIs} />}
      <EksikKaynaklar kaynaklar={kaynaklar} etkisi="Listede bekleyen iş eksik olabilir." />
      {satirlar.length === 0
        ? alinamayan ? null : gelmeyen.size > 0 ? <DurumKutusu durum="yukleniyor" /> : <p className="tc-km1-bos">Bekleyen iş yok: karar bekleyen ürün, GKK, kalibrasyon, geciken DÖF, yarım ölçüm ya da onay bekleyen form bulunmuyor.</p>
        : (
          <section className="tc-km1-grup" aria-label="Kalite işleri">
            <Tablo
              etiket="Kalite işleri" kip="kayit" sutunlar={sutunlar} satirlar={izgara.satirlar} satirAnahtari={(x) => x.anahtar}
              izgara={izgara.izgara} siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir}
              serit={(x) => (x.oncelik === 0 ? 'hata' : x.oncelik === 1 ? 'uyari' : null)}
              bosMesaj={izgara.suzuluyor ? 'Aramaya ya da süzgece uyan iş yok' : 'Bu kategoride iş yok'}
              arac={{
                ...(izgara.arama ? { arama: izgara.arama } : {}), gorunum: izgara.gorunum, csv: { ad: 'kalite-isleri' },
                suzgec: { etiket: 'Kategori', secenekler: cipler, secili: etkinKategori, sec: kategoriSecimiYaz },
              }}
            />
          </section>
        )}
      {acik && acikSatir?.panel && (
        <AkisSaglayici key={`${String(acik.sira)}:${acik.anahtar}`} son={acik.son}>{acikSatir.panel({ kapat: () => { acikYaz(null); }, bitti })}</AkisSaglayici>
      )}
      {onaylanan && <FormOnayi kayit={onaylanan} rol={yetki.rol} kapat={() => { onaylananYaz(null); }} />}
    </div>
  );
}

function OzetSeridi({ ozet, alinamayan, git }: { ozet: Omit<BugunOzeti, 'karantinada'> & { karantinada: number | null }; alinamayan: boolean; git: EkranOzellikleri['git'] }) {
  const ogeler = [
    { anahtar: 'ncr', sayi: ozet.acikNcr, metin: 'Açık uygunsuzluk', ton: ozet.acikNcr ? 'uyari' : undefined, yap: () => { git('uygunsuzluklar'); } },
    { anahtar: 'karantina', sayi: ozet.karantinada, metin: ozet.karantinada === null && alinamayan ? 'Kalite kararı bekleyen: alınamadı' : 'Kalite kararı bekleyen', ton: ozet.karantinada ? 'hata' : undefined, yap: () => { git('gostergeler'); } },
    { anahtar: 'yarim', sayi: ozet.yarim, metin: 'Yarım ölçüm', ton: undefined, yap: () => { git('muayeneler'); } },
    { anahtar: 'cihaz', sayi: ozet.gecersizCihaz, metin: 'Geçersiz cihaz', ton: ozet.gecersizCihaz ? 'hata' : undefined, yap: () => { git('cihazlar'); } },
  ] as const;
  return (
    <section className="tc-km1-serit" aria-label="Özet">
      {ogeler.map((o) => (
        <button key={o.anahtar} type="button" className="tc-km1-serit-oge" onClick={o.yap}>
          <b data-ton={o.ton}>{o.sayi ?? '—'}</b>
          <span>{o.metin}</span>
        </button>
      ))}
    </section>
  );
}
