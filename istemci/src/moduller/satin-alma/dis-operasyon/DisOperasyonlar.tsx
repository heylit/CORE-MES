import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { parcaStatusuMetni } from '#paylasilan/fason-parca-metni.ts';
import type { DisOperasyon } from '#paylasilan/sozlesme/satin-alma.ts';
import { DurumKutusu, Kart, Rozet, Tablo, type Sutun } from '../../../ortak/arayuz/index.ts';
import { useAdresAramasi } from '../../../ortak/veri/adres-aramasi.ts';
import type { Siralama } from '../../../ortak/veri/liste-durumu.ts';
import { useOturum } from '../../../ortak/veri/oturum.ts';
import { SURE, anahtarlar, cagri } from '../talep/ortak.ts';
import { FasonSureGrafikleri } from './FasonSureGrafikleri.tsx';
import { ParcaHali } from '../ekran/ParcaHali.tsx';
import { GidisGecikti, gidisGeciktiMi } from '../gidis/gidis.tsx';
import './dis-operasyonlar.css';
import { useSaIzgara } from '../ekran/izgara.tsx';

const gun = (t: string | null) => (t === null ? '—' : `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}`);
const zaman = (z: string | null) => (z === null ? '—' : new Intl.DateTimeFormat('tr-TR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Istanbul' }).format(new Date(z)));
const adet = (n: number | null) => (n === null ? '—' : n.toLocaleString('tr-TR'));
const disarida = (x: DisOperasyon) => (x.gonderilen ?? 0) - (x.donen ?? 0) - (x.hurda ?? 0);

const gunMetni = (n: number) => `${n.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} gün`;
function gecikmeHucresi(x: DisOperasyon) {
  if (x.gecikmeSonDonus === null) return '—';
  const ana = x.gecikmeSonDonus > 0 ? <Rozet ton="hata">{gunMetni(x.gecikmeSonDonus)}</Rozet> : <Rozet ton="tamam">Zamanında</Rozet>;
  const agirlikli = x.gecikmeAgirlikli !== null && x.gecikmeAgirlikli > 0 && x.gecikmeAgirlikli !== x.gecikmeSonDonus ? <small>adet ağırlıklı {gunMetni(x.gecikmeAgirlikli)}</small> : null;
  return agirlikli ? <span className="sa-gecikme">{ana}{agirlikli}</span> : ana;
}

// 2449: tek satırda okunur; ikincil bilgi ana değerin altında soluk satırdır (planlanan gidiş gidişin, ilk dönüş terminin altında).
const ikili = (ana: ReactNode, alt: string | null) => (alt ? <span className="sa-gecikme"><span>{ana}</span><small>{alt}</small></span> : ana);
// Satırın o anki hali; süzgeç çipleriyle aynı ayrım. Seçilmemiş firma Firma sütununda yazar.
const durumMetni = (x: DisOperasyon) => (!x.gonderilen ? 'Gidecek' : disarida(x) > 0 ? 'Dışarıda' : 'Döndü');
const DURUM_TONU = { Gidecek: 'pasif', Dışarıda: 'bilgi', Döndü: 'tamam' } as const;
const SUTUNLAR: Sutun<DisOperasyon>[] = [
  // Ürün ayrı sütun değil, emrin altında adımla birlikte: uzun ürün ve firma adıyla da 1280'de tablo kalır (Arayüz, 2449).
  { anahtar: 'emir', baslik: 'Emir, ürün ve adım', sirala: true, sabit: 'sol',
    hucre: (x) => <span className="sa-gecikme"><span className="sa-mono sa-nowrap">{x.emirNo}</span><small>{[x.urun, `Op ${x.opNo}${x.adim ? ` ${x.adim}` : ''}`].filter(Boolean).join(' · ')}</small><ParcaHali h={x.parcaHali} durumsuz /></span>,
    csv: (x) => [x.emirNo, x.urun, `Op ${x.opNo}`, x.adim, x.parcaHali && parcaStatusuMetni(x.parcaHali)].filter(Boolean).join(' / ') },
  // Takipte ilk sorulan: iş nerede, dışarıda kaç adet kaldı. Telefonda da kaydırmadan görünsün diye ikinci sütundur.
  { anahtar: 'durum', baslik: 'Durum', kirilmaz: true, sirala: true, csv: durumMetni,
    hucre: (x) => <span className="sa-gecikme"><Rozet ton={DURUM_TONU[durumMetni(x)]}>{durumMetni(x)}</Rozet>{disarida(x) > 0 && <small>{adet(disarida(x))} adet</small>}</span> },
  { anahtar: 'firma', baslik: 'Firma', sirala: true, hucre: (x) => (x.firmaBekleniyor === true ? 'Firma bekleniyor' : (x.firmaAdi ?? 'Seçilmedi')) },
  { anahtar: 'giden', baslik: 'Giden', sirala: true, hizala: 'sag', suzgecsiz: true, hucre: (x) => adet(x.gonderilen), csv: (x) => String(x.gonderilen ?? '') },
  { anahtar: 'donen', baslik: 'Dönen', sirala: true, hizala: 'sag', suzgecsiz: true,
    hucre: (x) => (x.gonderilen ? <span className="sa-dis-sayi">{ikili(adet(x.donen ?? 0), x.hurda ? `${adet(x.hurda)} hurda` : null)}</span> : '—'),
    csv: (x) => (x.gonderilen ? String(x.donen ?? 0) : '') },
  { anahtar: 'termin', baslik: 'Termin', sirala: true, hucre: (x) => ikili(gun(x.termin), x.ilkDonus ? `ilk dönüş ${gun(x.ilkDonus)}` : null) },
  // 2424-a c: iki ölçü yan yana; ana sayı son dönüşe göre (karneyle aynı), altında adet ağırlıklı (farklıysa).
  { anahtar: 'gecikme', baslik: 'Gecikme', sirala: true, hucre: (x) => gecikmeHucresi(x) },
  { anahtar: 'siparis', baslik: 'Sipariş', kirilmaz: true, sirala: true, csv: (x) => x.siparis?.no ?? '',
    hucre: (x) => (x.siparis ? <Link to={`/satin-alma/siparisler?siparis=${String(x.siparis.id)}`}>{x.siparis.no || 'Aç'}</Link> : '—') },
  { anahtar: 'gidis', baslik: 'Gidiş', sirala: true, hucre: (x) => (x.gerceklesenGidis ? <span title={zaman(x.gerceklesenGidis)}>{gun(x.gerceklesenGidis)}</span> : x.planlananGidis ? <span className="sa-gecikme"><span>—</span><small>plan {gun(x.planlananGidis)}{gidisGeciktiMi(x.planlananGidis, false) && <> <GidisGecikti /></>}</small></span> : '—') },
  // 3708: fason siparişinde parçanın nereye teslim edileceği ve firmada kaynağında muayene yapılacağı.
  { anahtar: 'teslim', baslik: 'Teslim yeri', sirala: true, csv: (x) => [x.teslimYeri, x.kaynaktaMuayene === true ? 'kaynağında muayene yapılacak' : null].filter(Boolean).join(' · '),
    hucre: (x) => ikili(x.teslimYeri ?? '—', x.kaynaktaMuayene === true ? 'kaynağında muayene yapılacak' : null) },
];

// Süzgeç: durum çipleri. "Dışarıda" gönderilmiş ve dönmemiş adedi olan, "Gidecek" henüz gitmemiş, "Dönen" hepsi dönmüş.
type Durum = 'hepsi' | 'geciken' | 'gonderilecek' | 'disarida' | 'donen';
const DURUMLAR: { deger: Durum; baslik: string; uyar: (x: DisOperasyon) => boolean }[] = [
  { deger: 'hepsi', baslik: 'Hepsi', uyar: () => true },
  { deger: 'geciken', baslik: 'Geciken', uyar: (x) => (x.gecikmeSonDonus ?? 0) > 0 },
  { deger: 'gonderilecek', baslik: 'Gidecek', uyar: (x) => !x.gonderilen },
  { deger: 'disarida', baslik: 'Dışarıda', uyar: (x) => !!x.gonderilen && disarida(x) > 0 },
  { deger: 'donen', baslik: 'Dönen', uyar: (x) => !!x.gonderilen && disarida(x) <= 0 },
];
const kucuk = (t: string | null) => (t ?? '').toLocaleLowerCase('tr-TR');
const SIRA_DEGERI: Record<string, (x: DisOperasyon) => string | number> = {
  emir: (x) => x.emirNo, firma: (x) => kucuk(x.firmaAdi),
  giden: (x) => x.gonderilen ?? -1, donen: (x) => (x.gonderilen ? x.donen ?? 0 : -1),
  gidis: (x) => x.gerceklesenGidis ?? '9999', termin: (x) => x.termin ?? '9999', gecikme: (x) => x.gecikmeSonDonus ?? -1,
  durum: durumMetni, siparis: (x) => x.siparis?.no ?? '', teslim: (x) => kucuk(x.teslimYeri ?? null),
};
// Varsayılan sıra (2424): geciken önde (çok geciken önce), sonra termini yakın olan; terminsiz sonda.
function varsayilanSira(a: DisOperasyon, b: DisOperasyon): number {
  const ga = a.gecikmeSonDonus ?? 0, gb = b.gecikmeSonDonus ?? 0;
  if ((ga > 0) !== (gb > 0)) return ga > 0 ? -1 : 1;
  if (ga !== gb) return gb - ga;
  return (a.termin ?? '9999').localeCompare(b.termin ?? '9999') || a.emirNo.localeCompare(b.emirNo);
}
export function disOperasyonSuz(liste: readonly DisOperasyon[], metin: string, durum: Durum, siralama: Siralama | null): DisOperasyon[] {
  const q = kucuk(metin.trim());
  const uyar = DURUMLAR.find((d) => d.deger === durum)?.uyar ?? (() => true);
  const l = liste.filter((x) => uyar(x) && (!q || [x.emirNo, x.urun, x.adim, x.firmaAdi, x.siparis?.no ?? null, String(x.opNo)].some((v) => kucuk(v).includes(q))));
  const deger = siralama ? SIRA_DEGERI[siralama.alan] : undefined;
  if (!siralama || !deger) return l.sort(varsayilanSira);
  const yon = siralama.yon === 'azalan' ? -1 : 1;
  return l.sort((a, b) => { const x = deger(a), y = deger(b); return (x < y ? -1 : x > y ? 1 : 0) * yon || varsayilanSira(a, b); });
}

// Dış operasyonlar (kart #542, D1 a): fason iş emirlerinin gidiş, termin ve dönüşü. 4708 (kullanıcı 23.12): yalnız takip tablosudur;
// gönderme ve kabul Stok Merkezi'ndedir, satır siparişini ve depo işini açar.
export function DisOperasyonlar() {
  const { data: kullanici } = useOturum();
  const depoGorur = kullanici?.islemler.includes('sayfa.stok') ?? false;
  const l = useQuery({ queryKey: anahtarlar.disOperasyonlar, queryFn: () => cagri.get('/satin-alma-dis-operasyonlar', SURE) });
  const [metin, metinYaz] = useAdresAramasi();
  const [durum, durumYaz] = useState<Durum>('hepsi');
  const [siralama, siralamaYaz] = useState<Siralama | null>(null);
  const satirlar = useMemo(() => disOperasyonSuz(l.data?.operasyonlar ?? [], metin, durum, siralama), [l.data, metin, durum, siralama]);
  const sutunlar: Sutun<DisOperasyon>[] = useMemo(() => [...SUTUNLAR,
    // Son sütundur: dar ekranda sona kaydırınca bulunur. Hepsi dönmüş adımın depoda işi kalmaz.
    ...(depoGorur ? [{ anahtar: 'depo', baslik: 'Depo işi', kirilmaz: true, eylem: true, csv: false as const,
      hucre: (x: DisOperasyon) => (x.gonderilen && disarida(x) <= 0 ? '—' : <Link to={`/stok?tur=fason&emir=${String(x.uretimEmriId)}`} aria-label={`${x.emirNo} Op ${String(x.opNo)}: Depo işini aç`}>Aç</Link>) }] : []),
  ], [depoGorur]);
  // 3906 b: Malzeme Kataloğu ızgarası.
  const izgara = useSaIzgara('satin-alma-dis-operasyonlar', sutunlar, {
    simdiki: () => ({ metin, durum, siralama }),
    uygula: (d) => {
      if (typeof d.metin === 'string') metinYaz(d.metin);
      if (typeof d.durum === 'string' && DURUMLAR.some((x) => x.deger === d.durum)) durumYaz(d.durum as Durum);
      if (d.siralama === null) siralamaYaz(null);
      else if (typeof d.siralama === 'object' && typeof (d.siralama as Siralama).alan === 'string') siralamaYaz(d.siralama as Siralama);
    },
  });
  const gorunen = izgara.suz(satirlar);
  return (
    <Kart baslik="Dış operasyonlar">
      <p className="sa-dis-not">Takip içindir; gönderme ve kabul Stok Merkezi'nden yapılır.</p>
      {l.isError ? <DurumKutusu durum="hata" yenile={() => void l.refetch()} />
        : l.data && !l.data.hazir ? <DurumKutusu durum="bos" mesaj="Fason iş emirleri üretim emirlerinden gelecek; bağlantı henüz kurulmadı." />
        : (
          <Tablo
            kip="kaydir" izgara={izgara.izgara} etiket="Dış operasyonlar" sutunlar={sutunlar} satirlar={gorunen} satirAnahtari={(x) => x.isEmriId} mesgul={l.isPending}
            bosMesaj={(l.data?.operasyonlar ?? []).length ? 'Bu süzgece uyan iş yok.' : 'Dışarıda iş yok.'}
            siralama={siralama} siralamaDegistir={siralamaYaz}
            arac={{
              arama: { deger: metin, degistir: metinYaz, etiket: 'Dış operasyonlarda ara', yerTutucu: 'Emir, ürün, adım, firma ya da sipariş' },
              suzgec: { etiket: 'Durum', secili: durum, sec: (d) => durumYaz(d as Durum), secenekler: DURUMLAR.map((d) => ({ deger: d.deger, baslik: d.baslik })) },
              csv: { ad: 'dis-operasyonlar' },
              ...izgara.arac,
            }}
          />
        )}
      {/* 3906 b: grafikler listenin altında; telefonda iki boş grafik kutusu listeyi ilk ekrandan itmesin. */}
      <FasonSureGrafikleri />
    </Kart>
  );
}
