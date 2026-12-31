import type { ReactNode } from 'react';
import { EMIR_DURUMU } from '#paylasilan/sozlesme/emir-durumu.ts';
import { GitBaglantisi, Rozet } from '../../../../ortak/arayuz/index.ts';
import { tarihMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { HAREKET_ADI, hareketMiktari, hareketYeri, type KartGorunumu } from './kart-gorunumu.ts';
import { useAcikSiparisOkumasi, useEmirOkumasi, useIzOkumasi, useRotaOkumasi, useStokOkumasi } from './okumalar.ts';
import { ayrilanOzeti, birimli, gelecekOzeti, iseAyrilanlar, neredeOzeti, sayi, uretimdekiler } from './sayilar.ts';

export type SutunTuru = 'stok' | 'ayrilan' | 'gelecek' | 'uretim' | 'siparis' | 'hareket';
export interface DurumSatiri { anahtar: string | number; sol: ReactNode; alt?: ReactNode; sag: ReactNode; sagAlt?: ReactNode }

// Bir bilginin üstteki sayısı ile Özet'teki listesi aynı sütundan çizilir: ikisi ayrı okunmaz, ayrı hesaplanmaz.
export interface DurumSutunu {
  tur: SutunTuru;
  hal: 'yukleniyor' | 'hata' | 'hazir';
  yenile: () => void;
  // Üstteki sayı; null, toplanamayan miktar. sayida false: yalnız listede durur.
  deger: string | null;
  birim: string;
  notlar: readonly ReactNode[];
  git: string;
  sayida: boolean;
  bos: boolean;
  satirlar: readonly DurumSatiri[];
  bosMetin: string;
  daha: { yol: string; metin: string } | null;
  dip: ReactNode;
}

export interface DurumCubugu { ayrilan: number; ayrilmamis: number; gelecek: number | null }
// bos: okunan hiçbir bilgide kayıt yok; sayı ve listeler yerine tek satır yazılır.
export interface KartDurumu {
  hal: 'gizli' | 'yukleniyor' | 'bos' | 'dolu';
  sutunlar: readonly DurumSutunu[];
  cubuk: DurumCubugu | null;
  bosBaslik: string;
  bosMetin: string;
  // Boş kartta da söylenmesi gereken: rotasının hâli.
  bosNotlar: ReactNode[];
  yerTanimla: ReactNode;
}

const EN_COK = 2;
const gunu = (z: string): string => tarihMetni(z.slice(0, 10));
// Sayının altındaki uyarı yazıdır: rozet dar sütunda yandaki sayıya taşar.
const Gec = ({ children }: { children: ReactNode }) => <span className="tc-ms-gec">{children}</span>;
const emirBagi = (id: number, no: string | null) => <GitBaglantisi to={`/uretim-emirleri/${String(id)}`}>{no ?? `#${String(id)}`}</GitBaglantisi>;
const buyukBas = (s: string): string => s.charAt(0).toLocaleUpperCase('tr') + s.slice(1);
const siralaMetni = (l: readonly string[]): string => buyukBas(l.length > 1 ? `${l.slice(0, -1).join(', ')} ve ${l.at(-1)!}` : l[0] ?? '');

interface Okuma<T> { data: T | undefined; isPending: boolean; isError: boolean; refetch: () => unknown }
type Dolu = Partial<Omit<DurumSutunu, 'tur' | 'hal' | 'yenile'>>;
function sutun<T>(tur: SutunTuru, okuma: Okuma<T>, git: string, doldur: (veri: T) => Dolu): DurumSutunu {
  const v = okuma.data;
  return {
    tur, hal: v !== undefined ? 'hazir' : okuma.isError ? 'hata' : 'yukleniyor', yenile: () => { void okuma.refetch(); },
    deger: null, birim: '', notlar: [], git, sayida: true, bos: false, satirlar: [], bosMetin: 'Yok', daha: null, dip: null,
    ...(v === undefined ? {} : doldur(v)),
  };
}

// Kartın durumu tek yerden. Yetkisi olmayan bilginin sütunu yoktur, isteği atılmaz; bir okuma düşerse yalnız kendi sütunu söyler.
export function useKartDurumu(g: KartGorunumu): KartDurumu {
  const { no, birim, uretilen, bugun, yol } = g;
  const gelecekVar = g.izGorur && !uretilen;
  const emirVar = g.emirGorur && uretilen;
  const rotaVar = g.rotaGorur && uretilen;
  const siparisVar = g.siparisGorur && (uretilen || g.tur === 'ticari_mal');
  const stok = useStokOkumasi(no, g.stokGorur);
  const iz = useIzOkumasi(no, gelecekVar);
  const emirler = useEmirOkumasi(no, { acik: emirVar });
  const rota = useRotaOkumasi(no, rotaVar);
  const siparisler = useAcikSiparisOkumasi(no, siparisVar);

  const sutunlar: DurumSutunu[] = [];
  let bosNotlar: ReactNode[] = [];
  if (g.stokGorur) {
    sutunlar.push(sutun('stok', stok, yol('stok'), (v) => {
      const { yerler, serbestDisi, eksi } = neredeOzeti(v.bakiyeler);
      const kritik = v.satir.kritikSeviye;
      const kritikte = v.satir.durum === 'kritik' || v.satir.durum === 'eksi';
      return {
        // Hiç girmemiş kartta da kritik uyarısı görünür: uyarısı olan stok boş sayılmaz.
        deger: sayi(v.satir.serbest), birim, bos: !kritikte && Number(v.satir.toplam) === 0 && v.bakiyeler.every((b) => Number(b.miktar) === 0),
        notlar: [
          eksi > 0 && <Gec>{`${String(eksi)} yerde eksi bakiye`}</Gec>,
          kritik !== null && (kritikte ? <Gec>{`Kritik stok, seviye ${sayi(kritik)}`}</Gec> : `Kritik seviye ${sayi(kritik)}`),
          serbestDisi > 0 && `Serbest sayılmayan ${birimli(serbestDisi, birim)}`,
        ],
        satirlar: yerler.slice(0, EN_COK).map((b) => ({
          anahtar: b.id, sol: <span className="tc-ms-mono">{b.konumKod}</span>,
          alt: <>{b.partiEtiketi ?? 'Parti bilinmiyor'}{b.kaliteDurumu === 'sartli' && <> <Rozet ton="uyari">Şartlı kabul</Rozet></>}</>,
          sag: birimli(b.miktar, birim), sagAlt: gunu(b.ilkGiris),
        })),
        bosMetin: serbestDisi > 0 ? 'Serbest stok yok' : 'Stokta yok',
        daha: v.bakiyeler.length === 0 ? null : { yol: yol('stok'), metin: yerler.length > EN_COK ? `${String(yerler.length - EN_COK)} yer daha` : 'Lotlar' },
      };
    }));
    if (!uretilen) {
      sutunlar.push(sutun('ayrilan', stok, `${yol('stok')}#ayrilan`, (v) => {
        const o = ayrilanOzeti(v);
        const l = iseAyrilanlar(v.rezerveler);
        return {
          deger: sayi(o.ayrilan), birim, bos: l.length === 0,
          notlar: [l.length > 0 && (o.ayrilmamis < 0 ? <Gec>{`Serbestten ${birimli(-o.ayrilmamis, birim)} fazla`}</Gec> : `Ayrılmamış ${birimli(o.ayrilmamis, birim)}`)],
          satirlar: l.slice(0, EN_COK).map((r) => ({ anahtar: r.uretimEmriId, sol: emirBagi(r.uretimEmriId, r.emirNo), sag: birimli(r.miktar, birim) })),
          daha: l.length > EN_COK ? { yol: `${yol('stok')}#ayrilan`, metin: `${String(l.length - EN_COK)} iş daha` } : g.izGorur && l.length > 0 ? { yol: `${yol('stok')}#ayrilan`, metin: 'Yetecek mi' } : null,
        };
      }));
    }
  }
  if (gelecekVar) {
    sutunlar.push(sutun('gelecek', iz, `${yol('stok')}#gelecek`, (v) => {
      const o = gelecekOzeti(v.gelecek, birim, bugun);
      return {
        deger: o.toplam === null ? null : sayi(o.toplam), birim, bos: v.gelecek.length === 0,
        notlar: [
          o.siparis > 0 && <>{`${String(o.siparis)} açık sipariş`}{o.gecikti && <>, <Gec>geciken var</Gec></>}</>,
          o.digerBirim > 0 && `${String(o.digerBirim)} satır başka birimde`,
        ],
        satirlar: v.gelecek.slice(0, EN_COK).map((s, i) => ({
          anahtar: i, sol: <span className="tc-ms-mono">{s.siparisNo}</span>, alt: s.tedarikciAdi, sag: birimli(s.miktar, s.birim),
          sagAlt: s.tarih === null ? 'tarih yok' : s.tarih < bugun ? <Gec>{`gecikti, ${tarihMetni(s.tarih)}`}</Gec> : tarihMetni(s.tarih),
        })),
        daha: v.gelecek.length > EN_COK ? { yol: `${yol('stok')}#gelecek`, metin: `${String(v.gelecek.length - EN_COK)} sipariş daha` } : null,
      };
    }));
  }
  if (emirVar || rotaVar) {
    const y = rota.data?.revizyonlar.find((r) => r.durum === 'yururlukte');
    const t = rota.data?.revizyonlar.find((r) => r.durum === 'taslak' || r.durum === 'onay_bekliyor');
    const rotaNotu = [
      rota.isError && 'Rota okunamadı',
      rota.data && (y ? `Rota Rev ${y.harf} yürürlükte` : <Gec>Yürürlükte rota yok</Gec>),
      t && `Rev ${t.harf} ${t.durum === 'taslak' ? 'taslak' : 'onay bekliyor'}`,
    ];
    bosNotlar = rotaNotu;
    if (!emirVar) sutunlar.push(sutun('uretim', rota, yol('islem'), () => ({ sayida: false, bosMetin: '', dip: rotaNotu.filter(Boolean).map((n, i) => <p key={i}>{n}</p>) })));
    else {
      sutunlar.push(sutun('uretim', emirler, yol('islem'), (v) => {
        const { isler, adet, taslak } = uretimdekiler(v.emirler);
        return {
          deger: sayi(adet), birim, bos: isler.length === 0 && taslak === 0, notlar: rotaNotu, bosMetin: 'Açık iş yok',
          satirlar: isler.slice(0, EN_COK).map((e) => ({
            anahtar: e.id, sol: emirBagi(e.id, e.emirNo), sag: birimli(e.adet, birim), sagAlt: e.teslim ? `teslim ${gunu(e.teslim)}` : null,
            alt: `${EMIR_DURUMU[e.durum].etiket}${e.siradaki ? `, sırada ${e.siradaki.ad}` : ''}${e.adimSayisi > 0 ? ` (${String(e.tamamAdim)}/${String(e.adimSayisi)})` : ''}`,
          })),
          daha: { yol: yol('islem'), metin: isler.length > EN_COK ? `${String(isler.length - EN_COK)} iş daha` : 'Rota ve emirler' },
          dip: taslak > 0 ? <p>{`${String(taslak)} taslak iş sayılmadı.`}</p> : null,
        };
      }));
    }
  }
  if (siparisVar && (uretilen || siparisler.isError || (siparisler.data?.satirlar.length ?? 0) > 0)) {
    sutunlar.push(sutun('siparis', siparisler, yol('islem'), (v) => {
      const ilk = v.satirlar[0]?.termin?.slice(0, 10) ?? null;
      const gorunen = v.satirlar.slice(0, EN_COK);
      return {
        sayida: uretilen, deger: v.toplam === null ? null : sayi(v.toplam), birim: 'sipariş', bos: v.satirlar.length === 0,
        notlar: [v.satirlar.length > 0 && (ilk === null ? 'termin yok' : ilk < bugun ? <Gec>{`termini geçen var, ${tarihMetni(ilk)}`}</Gec> : `ilk termin ${tarihMetni(ilk)}`)],
        satirlar: gorunen.map((s) => {
          const termin = s.termin?.slice(0, 10) ?? null;
          return {
            anahtar: s.id, sol: <GitBaglantisi to={`/siparisler/${String(s.id)}`}>{s.no}</GitBaglantisi>, alt: s.firmaAd ?? s.firmaKodu,
            sag: termin === null ? '—' : tarihMetni(termin), sagAlt: termin === null ? 'termin yok' : termin < bugun ? <Gec>termin geçti</Gec> : 'termin',
          };
        }),
        daha: v.toplam !== null && v.toplam > gorunen.length ? { yol: yol('islem'), metin: `${sayi(v.toplam - gorunen.length)} sipariş daha` } : null,
      };
    }));
  }

  const okunanlar = [[g.stokGorur, stok], [gelecekVar, iz], [emirVar, emirler], [rotaVar, rota], [siparisVar && uretilen, siparisler]] as const;
  const hareketler = stok.data?.sonHareketler ?? [];
  const v = stok.data;
  const yeriYok = v !== undefined && (v.ayar.varsayilanKonum?.kod ?? v.satir.varsayilanKonum ?? null) === null;
  const olmayan = [
    g.stokGorur && 'stok hareketi', gelecekVar && 'gelecek sipariş', g.stokGorur && !uretilen && 'ayrılan iş', emirVar && 'açık iş', siparisVar && uretilen && 'satış siparişi',
  ].filter((x): x is string => x !== false);
  const ortak = {
    sutunlar, cubuk: null, bosNotlar, yerTanimla: yeriYok && g.yerYazar ? <GitBaglantisi to={`/stok/malzemeler/${String(no)}`}>Depo yeri tanımla</GitBaglantisi> : null,
    bosBaslik: g.stokGorur ? 'Stokta yok' : `${siralaMetni(olmayan)} yok`, bosMetin: g.stokGorur ? `${siralaMetni(olmayan)} de yok.` : '',
  };
  if (!okunanlar.some(([gorur]) => gorur)) return { ...ortak, hal: 'gizli' };
  const dolu = hareketler.length > 0 || sutunlar.some((s) => s.hal === 'hata' || (s.hal === 'hazir' && !s.bos));
  if (!dolu) return { ...ortak, hal: okunanlar.some(([gorur, o]) => gorur && o.isPending) ? 'yukleniyor' : 'bos' };

  if (hareketler.length > 0) {
    sutunlar.push(sutun('hareket', stok, yol('gecmis'), () => ({
      sayida: false,
      satirlar: hareketler.slice(0, EN_COK).map((h) => ({
        anahtar: h.id, sol: HAREKET_ADI[h.tur], alt: [hareketYeri(h), h.emirNo].filter(Boolean).join(', '), sag: hareketMiktari(h, birim), sagAlt: gunu(h.zaman),
      })),
      daha: { yol: yol('gecmis'), metin: 'Bütün geçmiş' },
    })));
  }
  const o = v && !uretilen ? ayrilanOzeti(v) : null;
  // Ayrılan serbesti aşınca oran yanıltır: çubuk çizilmez, fark sayının altında yazar.
  const cubuk = o && o.ayrilmamis >= 0
    ? { ayrilan: o.ayrilan, ayrilmamis: o.ayrilmamis, gelecek: iz.data ? gelecekOzeti(iz.data.gelecek, birim, bugun).toplam : null } : null;
  return { ...ortak, hal: 'dolu', cubuk };
}
