import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ARKON_ROL_ISLEMLERI } from '#paylasilan/islemler.ts';
import { ARKON_SEKME_KAPILARI } from '#paylasilan/sayfalar.ts';
import type { IslerimCevabi } from '#paylasilan/sozlesme/arkon.ts';
import type { PanoIsi, PanoMakineDurumu, UretimPanosuCevabi } from '#paylasilan/sozlesme/uretim-panosu.ts';
import { tesisSaati } from '#paylasilan/tesis-zamani.ts';
import type { Akis, AkisCubugu, AkisOzellikleri, AkisSatiri, AkisTonu, AkisVerisi } from '../../ortak/rota/mini-pano.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { isAnahtari, isleriBirlestir, sayac, yeri } from './calisan-isler.ts';

// Masaüstü widget'ının canlı akışları (5699 D2). Pencereyi herkes görür: duruşun elle yazılan nedeni, çağrı, kişi ve parça adı yazılmaz.
const SAAT_MS = 3_600_000;
const an = (z: string | null): number | null => { const n = z === null ? NaN : Date.parse(z); return Number.isFinite(n) ? n : null; };
// Satırda yer dardır: süre tek birimledir.
export function gecen(bas: number, simdi: number): string {
  const dk = Math.floor(Math.max(0, simdi - bas) / 60_000);
  return dk < 60 ? `${String(dk)} dk` : dk < 2880 ? `${String(Math.floor(dk / 60))} sa` : `${String(Math.floor(dk / 1440))} gün`;
}
// Bugün değilse günüyle: çubuk kenarda kesilse de ne zaman bittiği okunur.
const saatYazisi = (n: number, simdi: number): string => {
  const [gun, bugun] = [tesisSaati(n), tesisSaati(simdi)];
  return gun.slice(0, 10) === bugun.slice(0, 10) ? gun.slice(11) : `${gun.slice(8, 10)}.${gun.slice(5, 7)} ${gun.slice(11)}`;
};
// Son bir buçuk saate yazı konmaz, kenarda kesilir.
function saatIsaretleri(bas: number, son: number): AkisVerisi['isaretler'] {
  const isaretler: { an: number; yazi: string }[] = [];
  for (let n = Math.ceil(bas / SAAT_MS) * SAAT_MS; n <= son - 1.5 * SAAT_MS; n += 2 * SAAT_MS) isaretler.push({ an: n, yazi: tesisSaati(n).slice(11) });
  return isaretler;
}
const cumle = (parcalar: readonly (string | null)[]): string | null => { const s = parcalar.filter((x) => x !== null).join(', '); return s === '' ? null : s[0]!.toLocaleUpperCase('tr') + s.slice(1); };
const orani = (yapilan: number, hedef: number): number | null => (hedef > 0 ? Math.max(0, Math.min(100, Math.floor((yapilan / hedef) * 100))) : null);
const yuzdesi = (oran: number | null): AkisSatiri['sayi'] => (oran === null ? null : { sayi: `%${String(oran)}`, birim: 'bitti' });

/* ---------------- Üretim: makine başına satır ---------------- */
// Hâlin adı Üretim > Canlı ile aynıdır; oradaki sözlük tablonun bütün dosyasını getirdiği için burada ayrıdır, eşitliğini test ölçer.
export const HAL: Readonly<Record<PanoMakineDurumu, { ad: string; ton: AkisTonu; simge: SimgeAdi; sira: number }>> = {
  ariza: { ad: 'Arıza', ton: 'dikkat', simge: 'wrench', sira: 0 },
  durdu: { ad: 'Durdu', ton: 'dikkat', simge: 'stop', sira: 0 },
  bakim: { ad: 'Bakımda', ton: 'dikkat', simge: 'wrench', sira: 0 },
  durakli: { ad: 'Duraklı', ton: 'uyari', simge: 'pause', sira: 1 },
  kayitsiz: { ad: 'Kayıtsız çalışıyor', ton: 'uyari', simge: 'alert', sira: 3 },
  calisiyor: { ad: 'Çalışıyor', ton: 'iyi', simge: 'play', sira: 4 },
  'is-yok': { ad: 'Açık iş yok', ton: 'sonuk', simge: 'minus', sira: 5 },
  'planli-durus': { ad: 'Planlı duruş', ton: 'olagan', simge: 'calendar', sira: 6 },
  'vardiya-disi': { ad: 'Vardiya dışı', ton: 'sonuk', simge: 'clock', sira: 7 },
};
const GECIKEN_SIRASI = 2;
const isYazisi = (i: PanoIsi): string => `${i.emirNo} OP ${String(i.opNo)}`;

export function uretimAkisi(c: UretimPanosuCevabi, simdi: number): AkisVerisi {
  const [bas, son] = [simdi - 2 * SAAT_MS, simdi + 8 * SAAT_MS];
  const isler = new Map(c.isler.map((i) => [i.isEmriId, i]));
  const durumlar = new Map((c.makine?.durumlar ?? []).map((d) => [d.makineId, d]));
  const satirlar = c.makineler.flatMap((m): { satir: AkisSatiri; sira: number; biter: number }[] => {
    const d = durumlar.get(m.id);
    if (d === undefined) return [];
    const hal = HAL[d.durum];
    const is = d.isEmriId === null ? undefined : isler.get(d.isEmriId);
    const beri = an(d.beri);
    const calisiyor = d.durum === 'calisiyor';
    const geciken = calisiyor && is?.gecikecek === true;
    const biter = calisiyor && is !== undefined ? an(is.biter) : null;
    const oran = is === undefined ? null : orani(is.biten, is.adet);
    const planliSon = d.durum === 'planli-durus' && d.planliDurus !== null && Date.parse(d.planliDurus.baslangic) <= simdi ? Date.parse(d.planliDurus.bitis) : null;
    const cubuklar: AkisCubugu[] = [];
    if (calisiyor && (beri !== null || biter !== null)) {
      cubuklar.push({ tur: geciken ? 'gec' : 'suren', bas: beri ?? simdi, son: Math.max(biter ?? simdi, simdi), yazi: is?.emirNo ?? '', no: true, oran });
    } else if (planliSon !== null) cubuklar.push({ tur: 'sirada', bas: beri ?? simdi, son: planliSon, yazi: hal.ad, oran: null });
    else if (beri !== null && hal.sira < GECIKEN_SIRASI) cubuklar.push({ tur: 'duran', bas: beri, son: simdi, yazi: hal.ad, oran: null });
    // Kuyruk sunucunun sırasındadır. Planlanan başlangıcı geçmiş iş de sıradadır; ne zaman başlayacağı bilinmediğinden çubuğu çizilmez.
    const kuyruk = m.isler.flatMap((id) => { const i = id === d.isEmriId ? undefined : isler.get(id); return i !== undefined && (i.durum === 'bekliyor' || i.hazirlikDurdu === true) ? [i] : []; });
    const sirada = kuyruk.flatMap((i) => { const [b, s] = [an(i.baslar), an(i.biter)]; return b !== null && s !== null && b >= simdi ? [{ i, b, s }] : []; }).sort((x, y) => x.b - y.b);
    // Planı geride kalan makinede sıradaki iş sürenin altına düşebilir: üst üste çizilmez, sürenin bitişinden başlar.
    let dolu = Math.max(simdi, ...cubuklar.map((x) => x.son));
    for (const { i, b, s } of sirada) {
      if (s <= dolu) continue;
      cubuklar.push({ tur: i.gecikecek === true ? 'gec' : 'sirada', bas: Math.max(b, dolu), son: s, yazi: i.emirNo, no: true, oran: null });
      dolu = s;
    }
    const ilk = kuyruk[0];
    const ilkBaslar = an(ilk?.baslar ?? null);
    const bolunmus = is !== undefined && is.makineler.length > 1;
    return [{
      sira: geciken ? GECIKEN_SIRASI : hal.sira, biter: biter ?? Infinity,
      satir: {
        anahtar: `${String(m.id)}:${String(d.isEmriId ?? 0)}`, ad: m.kod, alt: geciken ? `${hal.ad}, gecikecek` : beri === null || d.durum === 'is-yok' ? hal.ad : `${hal.ad}, ${gecen(beri, simdi)}`,
        ton: geciken ? 'uyari' : hal.ton, simge: geciken ? 'alert' : hal.simge, cubuklar,
        baslik: is === undefined ? hal.ad : isYazisi(is),
        not: cumle([
          is === undefined || is.adet <= 0 ? null : `${String(is.biten)} / ${String(is.adet)} parça${bolunmus ? ' (işin toplamı)' : ''}`,
          biter === null ? null : biter < simdi ? `planlanan bitişi geçti (${saatYazisi(biter, simdi)})` : `${bolunmus ? 'işin bitişi' : 'bitiş'} ${saatYazisi(biter, simdi)}`,
          is?.gecikecek !== true ? null : biter === null ? 'iş terminden sonra bitecek' : 'terminden sonra',
          planliSon === null ? null : `${saatYazisi(planliSon, simdi)} saatine kadar`,
          ilk === undefined ? null : `sıradaki ${isYazisi(ilk)}${ilkBaslar === null ? '' : ilkBaslar < simdi ? ', planlanan başlangıcı geçti' : `, ${saatYazisi(ilkBaslar, simdi)}`}`,
        ]),
        sayi: yuzdesi(oran), oran, yol: '/arkon/uretim', dugme: 'Üretimi aç',
      },
    }];
  });
  satirlar.sort((a, b) => a.sira - b.sira || a.biter - b.biter || a.satir.ad.localeCompare(b.satir.ad, 'tr', { numeric: true }));
  return { satirlar: satirlar.map((x) => x.satir), bas, son, simdi, isaretler: saatIsaretleri(bas, son), bos: c.makine === null ? 'Makinelerin durumunu görme yetkiniz yok.' : 'Tanımlı makine yok.' };
}

function UretimAkisi({ saat, bildir }: AkisOzellikleri) {
  // Üretim > Canlı ile aynı anahtar: sayfa açıksa ikinci kez okunmaz.
  const { data, isError, dataUpdatedAt } = useQuery({ queryKey: ['arkon', 'uretim-panosu'], queryFn: () => api.get<UretimPanosuCevabi>('/arkon/uretim-panosu') });
  useEffect(() => {
    // Bilgisayarın saati yanlış olabilir: süre sunucunun okuma anından ileriye sayılır.
    bildir(data === undefined ? (isError ? null : undefined) : uretimAkisi(data, Date.parse(data.an) + Math.max(0, saat - dataUpdatedAt)));
  }, [data, isError, dataUpdatedAt, saat, bildir]);
  return null;
}

/* ---------------- Üretim Terminali: çalışan işlerim ---------------- */
const ISLERIM_ENI = 8 * SAAT_MS;
export function terminalAkisi(c: IslerimCevabi, simdi: number): AkisVerisi {
  const satirlar = isleriBirlestir(c.isler).map((i): AkisSatiri => {
    const giris = Math.min(Date.parse(i.giris), simdi);
    const oran = i.hedef == null || i.yapilan == null ? null : orani(i.yapilan, i.hedef);
    return {
      anahtar: isAnahtari(i), ad: yeri(i), alt: gecen(giris, simdi), ton: 'iyi', simge: 'play',
      cubuklar: [{ tur: 'suren', bas: giris, son: simdi, yazi: sayac(i), oran }],
      baslik: `${i.emirNo}${i.opNo === null ? '' : ` OP ${String(i.opNo)}`}`, not: `${sayac(i)} parça${i.bolunmus === true ? ' (işin toplamı)' : ''}`,
      sayi: yuzdesi(oran), oran, yol: '/uretim-terminali', dugme: 'Terminali aç',
    };
  });
  // Bitmeye en yakın iş üsttedir; oranı bilinmeyen sona kalır.
  satirlar.sort((a, b) => (b.oran ?? -1) - (a.oran ?? -1) || a.ad.localeCompare(b.ad, 'tr', { numeric: true }));
  // Bitişi uçta yoktur, ileri saat çizilmez.
  return { satirlar, bas: simdi - ISLERIM_ENI, son: simdi, simdi, isaretler: saatIsaretleri(simdi - ISLERIM_ENI, simdi), bos: 'Çalışan işiniz yok.' };
}

function TerminalAkisi({ saat, bildir }: AkisOzellikleri) {
  const { data, isError } = useQuery({ queryKey: [...anahtarlar.ben, 'islerim'], queryFn: () => api.get<IslerimCevabi>('/arkon/islerim') });
  useEffect(() => { bildir(data === undefined ? (isError ? null : undefined) : terminalAkisi(data, saat)); }, [data, isError, saat, bildir]);
  return null;
}

const { islem, veya } = ARKON_SEKME_KAPILARI.pano;
export const akislar: readonly Akis[] = [
  { anahtar: 'uretim', sira: 100, baslik: 'Üretim', simge: 'gauge', islem, veya, widgetlar: ['mini-uretim', 'istasyonlar-makine-grafik'], ekran: UretimAkisi },
  { anahtar: 'uretim-terminali', sira: 300, baslik: 'Üretim Terminali', simge: 'play', islem: 'sayfa.uretim-terminali', gerekBiri: ARKON_ROL_ISLEMLERI, widgetlar: ['mini-uretim-terminali'], ekran: TerminalAkisi },
];
