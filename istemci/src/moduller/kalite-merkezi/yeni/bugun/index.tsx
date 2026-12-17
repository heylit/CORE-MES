import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type { KmGirisBekleyenCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { parcaRevMetni } from '#paylasilan/sozlesme/emir-durumu.ts';
import { Dugme, Rozet, SayfaBasligi, Simge, Tablo, type RozetTonu, type Sutun } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { trd } from '../bicim.ts';
import { STUDYO_YOLU, type EkranOzellikleri, type KmSayaci } from '../sekmeler.ts';
import type { FormKaydi } from '../tipler.ts';
import { miktarMetni } from '../giris/ortak.ts';
import { FormOnayi } from './FormOnayi.tsx';
import { GIRIS_ANAHTARI } from './GirisKarari.tsx';
import { hataliMakine, hataliSaat, useHataliKarari } from './HataliKarari.tsx';
import { useIlkParcaKarari } from './IlkParcaKarari.tsx';
import { bugunGorevleri, bugunOzeti, type BugunOzeti, type Gorev, type GorevEylemi } from './gorevler.ts';
import './bugun.css';

const YOKLAMA_MS = 15_000;

// Bölüm sayacı uygulamanın "Bugün" rozetidir: acil (öncelik 0-1) iş sayısı.
export const BugunSayaci: KmSayaci = (veri) => {
  const n = bugunGorevleri(veri, false).filter((g) => g.oncelik <= 1).length;
  return { n, kotu: n > 0 };
};

const tarihMetni = (): string => new Date().toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' });

// 4591: Bugün'ün bütün işleri tek ortak tabloda. Sunucudan gelen kararlar (ilk parça, hatalı parça, GKK) ve uygulama verisinden çıkan
// görevler aynı satır biçimine iner; her satırın kaynağı kendi ucunun yetkisiyle istenir (Risk notu). Satırın işlemi kendi penceresini açar.
interface BugunSatiri {
  anahtar: string;
  oncelik: number;
  tur: string;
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
}
const ONCELIK: Record<number, { ad: string; ton: RozetTonu }> = {
  0: { ad: 'Acil', ton: 'hata' }, 1: { ad: 'Bugün', ton: 'uyari' }, 2: { ad: 'Normal', ton: 'bilgi' }, 3: { ad: 'Normal', ton: 'bilgi' }, 4: { ad: 'Hazırlık', ton: 'bilgi' },
};
const oncelikOf = (o: number) => ONCELIK[o] ?? ONCELIK[4]!;
const bos = (v: string | null | undefined): string | null => (v === undefined || v === null || v.trim() === '' ? null : v);
const gunFarki = (zaman: string): number => Math.max(0, Math.floor((Date.now() - Date.parse(zaman)) / 86_400_000));

const SUTUNLAR: Sutun<BugunSatiri>[] = [
  { anahtar: 'oncelik', baslik: 'Öncelik', kirilmaz: true, sirala: true, kartRozet: true, csv: (s) => oncelikOf(s.oncelik).ad,
    hucre: (s) => <Rozet ton={oncelikOf(s.oncelik).ton}>{oncelikOf(s.oncelik).ad}</Rozet> },
  { anahtar: 'baslik', baslik: 'Konu', sirala: true, kartta: true, csv: (s) => s.baslik,
    hucre: (s) => <span className="tc-km1-konu"><b>{s.baslik}</b>{s.uyari}</span> },
  { anahtar: 'kayit', baslik: 'Kayıt no', mono: true, kirilmaz: true, sirala: true, hucre: (s) => s.kayit },
  { anahtar: 'parca', baslik: 'Parça / malzeme', sirala: true, kartta: true, kes: true, hucre: (s) => s.parca },
  { anahtar: 'lot', baslik: 'Lot', mono: true, kirilmaz: true, sirala: true, hucre: (s) => s.lot },
  { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', kirilmaz: true, sirala: true, kartta: true, hucre: (s) => s.miktar },
  { anahtar: 'kisi', baslik: 'Kişi / sorumlu', sirala: true, kes: true, hucre: (s) => s.kisi },
  { anahtar: 'tarih', baslik: 'Tarih', kirilmaz: true, sirala: true, csv: (s) => s.tarih, hucre: (s) => s.tarih },
  { anahtar: 'gun', baslik: 'Bekleme / termin', kirilmaz: true, sirala: true, kartta: true, csv: (s) => s.gunEtiketi, hucre: (s) => s.gunEtiketi },
  { anahtar: 'ayrinti', baslik: 'Ayrıntı', kes: true, hucre: (s) => s.ayrinti },
];

// Atölye modu düğmesi ve tercihi kabuktadır; Bugün'de özet şeridi gizlenir (uygulamadaki gibi).
export function Bugun({ veri, yetki, git, atolye }: EkranOzellikleri) {
  const gezin = useNavigate();
  const [onaylanan, onaylananYaz] = useState<FormKaydi | null>(null);
  const gorevler = bugunGorevleri(veri, yetki.kapat, yetki.yaz);
  const ozet = bugunOzeti(veri);
  const ad = veri.kisi.trim().split(/\s+/)[0];
  const ilk = useIlkParcaKarari(yetki.onayla);
  const hatali = useHataliKarari(veri.ncr, yetki.onayla);
  const giris = useQuery({
    queryKey: GIRIS_ANAHTARI, queryFn: () => api.get<KmGirisBekleyenCevabi>('/kalite-merkezi/giris/bekleyenler'),
    refetchInterval: YOKLAMA_MS, enabled: yetki.onayla,
  });

  const uygula = (e: GorevEylemi) => {
    if (e.tur === 'yol') void gezin(e.yol);
    else if (e.tur === 'formOnayi') onaylananYaz(e.kayit);
    else git(e.gorunum, e.gecis);
  };
  const gorevIslemi = (g: Gorev) => (
    <span className="tc-km1-gorev-eylem">
      <Dugme tur="birincil" onClick={() => { uygula(g.eylem); }}>{g.eylemMetni}</Dugme>
    </span>
  );

  const satirlar: BugunSatiri[] = useMemo(() => [
    ...ilk.emirler.map((e): BugunSatiri => ({
      anahtar: `ilk:${ilk.anahtar(e)}`, oncelik: 1, tur: 'İlk parça kararı', baslik: `${e.emirNo}${e.opNo === null ? '' : ` · Op ${String(e.opNo)}`}`,
      ayrinti: `Emir ${String(e.adet)} adet${e.parcaRevizyonu === undefined ? '' : ` · ${parcaRevMetni(e.parcaRevizyonu)}`}`, uyari: ilk.resimUyarisi(e),
      kayit: e.emirNo, parca: `${e.parcaNo} ${e.parcaAd}`.trim(), lot: null, miktar: `${String(e.kararBekleyenAdet)} adet`, kisi: null, tarih: null, gun: null, gunEtiketi: null,
      islem: ilk.islem(e),
    })),
    ...hatali.kayitlar.map((k): BugunSatiri => ({
      anahtar: `hatali:${String(k.id)}`, oncelik: 1, tur: 'Hatalı parça kararı', baslik: `${k.uretimEmri.emirNo} · Op ${String(k.isEmri.opNo)}`,
      ayrinti: [k.hurdaNedeni.ad, `Makine ${hataliMakine(k)}`, k.aciklama].filter(Boolean).join(' · '),
      kayit: k.uretimEmri.emirNo, parca: k.uretimEmri.parcaNo, lot: null, miktar: `${String(k.adet)} adet`, kisi: k.kisi.ad ?? `#${String(k.kisi.id)}`,
      tarih: hataliSaat(k.zaman), gun: gunFarki(k.zaman), gunEtiketi: null, islem: hatali.islem(k),
    })),
    ...(giris.data?.kayitlar ?? []).map((x): BugunSatiri => ({
      anahtar: `gkk:${String(x.malKabulSatirId)}`, oncelik: x.durum === 'karar_bekliyor' ? 1 : 2, tur: x.durum === 'karar_bekliyor' ? 'GKK: hatalı kararı' : 'Giriş kontrolü (GKK)',
      baslik: x.malKabulNo, uyari: x.sertifikaVar ? null : <Rozet ton="uyari">Sertifika yok</Rozet>,
      ayrinti: [x.tedarikciAdi, x.siparisNo, x.talepNo, x.durum === 'karar_bekliyor' ? `${miktarMetni(x.hataliMiktar)} hatalı` : null].filter(Boolean).join(' · ') || null,
      kayit: x.malKabulNo, parca: `${x.malzemeKod ?? `#${String(x.malzemeId)}`} ${x.malzemeAd ?? ''}`.trim(), lot: x.partiEtiketi, miktar: `${miktarMetni(x.miktar)} ${x.birim ?? ''}`.trim(),
      kisi: x.talepEden ?? null, tarih: trd(x.zaman), gun: gunFarki(x.zaman), gunEtiketi: `${String(gunFarki(x.zaman))} gün bekliyor`,
      islem: (
        <span className="tc-km1-gorev-eylem">
          <Dugme tur="birincil" onClick={() => { git('giris-kontrolu', { ac: String(x.malKabulSatirId) }); }}>{x.durum === 'gkk_bekliyor' ? 'GKK yap' : 'Karar ver'}</Dugme>
        </span>
      ),
    })),
    ...gorevler.map((g, i): BugunSatiri => ({
      anahtar: `g:${g.grup}:${String(i)}`, oncelik: g.oncelik, tur: g.grup, baslik: g.baslik, ayrinti: bos(g.alt),
      kayit: bos(g.kayit), parca: bos(g.parca), lot: bos(g.lot), miktar: bos(g.miktar), kisi: bos(g.kisi), tarih: g.tarih ? trd(g.tarih) : null,
      gun: g.gun ?? null, gunEtiketi: g.gunEtiketi ?? null, islem: gorevIslemi(g),
    })),
  ].sort((a, b) => a.oncelik - b.oncelik), [ilk.emirler, hatali.kayitlar, giris.data, gorevler]);

  // 4591 (karar B): iş türüne göre ayrı başlıklı tablolar; sıra öncelik, tür ilk görünüşüne göre. Sütun seti her tabloda aynıdır (hiza).
  const gruplar = useMemo(() => {
    const m = new Map<string, BugunSatiri[]>();
    for (const x of satirlar) m.set(x.tur, [...(m.get(x.tur) ?? []), x]);
    return [...m];
  }, [satirlar]);
  const sutunlar = useMemo(() => [...SUTUNLAR, { anahtar: 'islem', baslik: 'İşlem', eylem: true, sabit: 'sag' as const, csv: false as const, hucre: (s: BugunSatiri) => s.islem }], []);

  const kisayollar: { anahtar: string; baslik: string; alt: string; simge: SimgeAdi; yap: () => void }[] = [
    { anahtar: 'olcum', baslik: 'Ölçüm yap', alt: 'Resim veya model üzerinde adım adım', simge: 'ruler', yap: () => { void gezin(STUDYO_YOLU); } },
    { anahtar: 'lot', baslik: 'Lot kabul', alt: 'AQL ile numune ve karar', simge: 'box', yap: () => { git('lot-kabul', { ac: 'yeni' }); } },
    // 3117: GKK onayı olan kişi giriş muayenesini mal kabul satırına bağlı GKK listesinden yapar; yalnız muayene yazan bugünkü boş formu açar.
    yetki.onayla
      ? { anahtar: 'giris', baslik: 'Giriş muayenesi', alt: 'GKK listesi: tedarikçiden gelen lotlar', simge: 'clipboard-check', yap: () => { git('giris-kontrolu'); } }
      : { anahtar: 'giris', baslik: 'Giriş muayenesi', alt: 'Tedarikçiden gelen parça', simge: 'check', yap: () => { git('muayeneler', { ac: 'yeni', on: { tur: 'Giriş' } }); } },
    { anahtar: 'ncr', baslik: 'Uygunsuzluk bildir', alt: 'NCR aç', simge: 'alert', yap: () => { git('uygunsuzluklar', { ac: 'yeni' }); } },
    { anahtar: 'yukle', baslik: 'Resim / model yükle', alt: 'PDF, görüntü veya STEP', simge: 'cube', yap: () => { void gezin(STUDYO_YOLU); } },
  ];

  return (
    <div className="tc-km1-bugun">
      <SayfaBasligi
        baslik={ad ? `Merhaba ${ad}` : 'Bugün'} simge="bell"
        alt={`${tarihMetni()}${satirlar.length ? `, ${String(satirlar.length)} iş bekliyor` : ', bekleyen iş yok'}`}
      />
      {yetki.yaz && (
        <section className="tc-km1-kisayollar" aria-label="Hızlı işler">
          {kisayollar.map((k) => (
            <button key={k.anahtar} type="button" className="tc-km1-kisayol" onClick={k.yap}>
              <Simge ad={k.simge} />
              <b>{k.baslik}</b>
              <small>{k.alt}</small>
            </button>
          ))}
        </section>
      )}
      {!atolye && <OzetSeridi ozet={ozet} git={git} />}
      {gruplar.length === 0
        ? <p className="tc-km1-bos">Bekleyen iş yok: karar bekleyen ürün, geciken DÖF, yarım ölçüm ya da geçersiz cihaz bulunmuyor.</p>
        : gruplar.map(([tur, liste]) => (
          <section key={tur} className="tc-km1-grup" aria-label={tur}>
            <h3 className="tc-km1-grup-baslik">{tur} <span>{liste.length}</span></h3>
            <Tablo etiket={tur} kip="kayit" sutunlar={sutunlar} satirlar={liste} satirAnahtari={(x) => x.anahtar} />
          </section>
        ))}
      {ilk.pencere}
      {hatali.pencere}
      {onaylanan && <FormOnayi kayit={onaylanan} rol={yetki.rol} kapat={() => { onaylananYaz(null); }} />}
    </div>
  );
}

function OzetSeridi({ ozet, git }: { ozet: BugunOzeti; git: EkranOzellikleri['git'] }) {
  const ogeler = [
    { anahtar: 'ncr', sayi: ozet.acikNcr, metin: 'Açık uygunsuzluk', ton: ozet.acikNcr ? 'uyari' : undefined, yap: () => { git('uygunsuzluklar'); } },
    { anahtar: 'karantina', sayi: ozet.karantinada, metin: 'Kalite kararı bekleyen', ton: ozet.karantinada ? 'hata' : undefined, yap: () => { git('gostergeler'); } },
    { anahtar: 'yarim', sayi: ozet.yarim, metin: 'Yarım ölçüm', ton: undefined, yap: () => { git('muayeneler'); } },
    { anahtar: 'cihaz', sayi: ozet.gecersizCihaz, metin: 'Geçersiz cihaz', ton: ozet.gecersizCihaz ? 'hata' : undefined, yap: () => { git('cihazlar'); } },
  ] as const;
  return (
    <section className="tc-km1-serit" aria-label="Özet">
      {ogeler.map((o) => (
        <button key={o.anahtar} type="button" className="tc-km1-serit-oge" onClick={o.yap}>
          <b data-ton={o.ton}>{o.sayi}</b>
          <span>{o.metin}</span>
        </button>
      ))}
    </section>
  );
}
