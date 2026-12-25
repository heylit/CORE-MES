import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { SmartesGonderCevabi, SmartesGonderGovdesi, SmartesGonderimHali, SmartesGonderimOnizlemesi } from '#paylasilan/sozlesme/smartes-elle-gonderim.ts';
import type { SmartesRozetDurumu } from '#paylasilan/sozlesme/smartes.ts';
import { Bant, Dugme, DurumKutusu, IsaretKutusu, Menu, Pencere, Rozet, Tablo, useBildirim, type MenuOgesi, type RozetTonu, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import type { SmartesAdimBilgisi, SmartesEmirBilgisi } from './SmartesRozeti.tsx';
import { SayilarPenceresi } from './SmartesSayilari.tsx';
import './smartes-islemleri.css';

// 5099: iş emrini SmartES'e kişi gönderir; rozetin kendisi menünün düğmesidir.
type Adim = SmartesGonderimOnizlemesi['adimlar'][number];
const ONBELLEK = ['smartes'] as const;
const GONDERME_YETKISI = 'uretim-emirleri.emir-ac';
export const useSmartesGonderir = (): boolean => (useOturum().data?.islemler as readonly string[] | undefined)?.includes(GONDERME_YETKISI) === true;

const HAL: Record<SmartesGonderimHali, { ad: string; ton: RozetTonu }> = {
  yeni: { ad: 'Yeni açılacak', ton: 'bilgi' }, degisti: { ad: 'Güncellenecek', ton: 'uyari' }, 'kucuk-degisim': { ad: 'Küçük değişiklik', ton: 'pasif' },
  guncel: { ad: 'Güncel', ton: 'tamam' }, pasif: { ad: 'Pasif; seçilirse açılır', ton: 'pasif' }, sirada: { ad: 'Sırada', ton: 'pasif' }, gitmez: { ad: 'Gitmez', ton: 'pasif' },
};
const adimAdi = (a: { opNo: number; ad: string }) => `OP ${String(a.opNo)} ${a.ad}`;
const YOK = '—';
const secilebilir = (a: Adim): boolean => a.hal !== 'gitmez' && a.hal !== 'guncel';
// Kişinin gönderme nedeni olan adım seçili gelir; tarih gibi küçük değişiklik, pasif iş ve zaten sırada olan adım istenirse seçilir.
const seciliGelir = (a: Adim): boolean => a.hal === 'yeni' || a.hal === 'degisti';
const farkMetni = (a: Adim): string => a.farklar.map((f) => (f.eski === null && a.smartesNo === null ? `${f.alan} ${f.yeni ?? YOK}` : `${f.alan} ${f.eski ?? YOK} → ${f.yeni ?? YOK}`)).join(', ');

const say = (b: Pick<SmartesEmirBilgisi, 'adimlar'>, d: SmartesRozetDurumu): number => b.adimlar.filter((a) => a.durum === d).length;
const ozetle = (b: Pick<SmartesEmirBilgisi, 'adimlar'>, durumlar: readonly (readonly [SmartesRozetDurumu, string])[]): string =>
  durumlar.map(([d, m]) => [say(b, d), m] as const).filter(([n]) => n > 0).map(([n, m]) => `${String(n)} adım ${m}`).join(', ');
// Yalnız kişinin göndermesini bekleyen adımlar.
export const gidecekOzeti = (b: Pick<SmartesEmirBilgisi, 'adimlar'>): string => ozetle(b, [['degisti', 'değişti'], ['gonderilmedi', 'gönderilmedi']]);
const menuOzeti = (b: Pick<SmartesEmirBilgisi, 'adimlar'>): string => ozetle(b, [
  ['gonderildi', 'güncel'], ['degisti', 'değişti'], ['gonderilmedi', 'gönderilmedi'], ['sirada', 'sırada'], ['proje-bekliyor', 'proje bekliyor'], ['yeniden-denenecek', 'yeniden denenecek'],
  ['guncelleme-bekliyor', 'güncelleme bekliyor'], ['durdu', 'durdu'], ['pasif', 'pasif'],
]);
export const gonderilmeyiBekler = (a: Pick<SmartesAdimBilgisi, 'durum'>): boolean => a.durum === 'gonderilmedi' || a.durum === 'degisti';

// SmartES'in kabul ettiği iş emri. Duran adım hiç kabul edilmemiş de olabilir; onun numarası yalnız denenmiş numaradır.
const ACILMIS: readonly SmartesRozetDurumu[] = ['gonderildi', 'degisti', 'pasif', 'guncelleme-bekliyor'];

const gonderimAnahtari = (emirId: number) => [...ONBELLEK, 'gonderim', emirId] as const;
const onizlemeyiOku = (emirId: number) => api.get<SmartesGonderimOnizlemesi>(`/smartes/gonderim/${String(emirId)}`);

// Gönderim turu saniyeler içinde koşar: rozet hemen "Sırada" olur, sonucu iki gecikmeli okumayla görünür.
const SONUC_OKUMALARI_MS = [8_000, 20_000];
function tazele(istemci: QueryClient): void {
  const oku = () => { void istemci.invalidateQueries({ queryKey: ONBELLEK }); };
  oku();
  for (const ms of SONUC_OKUMALARI_MS) window.setTimeout(oku, ms);
}

// Uç tek istekte en çok 1000 adım alır.
const ISTEK_ADIMI = 1000;
export function useSmartesGonder(bitti: () => void = () => undefined) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  return useMutation({
    mutationFn: async (isEmirleri: readonly number[]): Promise<SmartesGonderCevabi> => {
      const toplam: SmartesGonderCevabi = { istenen: 0, atlanan: [] };
      for (let i = 0; i < isEmirleri.length; i += ISTEK_ADIMI) {
        const c = await api.post<SmartesGonderCevabi>('/smartes/gonder', { isEmirleri: isEmirleri.slice(i, i + ISTEK_ADIMI) } satisfies SmartesGonderGovdesi, { istekKimligi: yeniIstekKimligi() });
        toplam.istenen += c.istenen;
        toplam.atlanan.push(...c.atlanan);
      }
      return toplam;
    },
    onSuccess: ({ istenen, atlanan }) => {
      const ilk = atlanan[0];
      bildir(ilk === undefined ? 'tamam' : 'uyari', `${String(istenen)} adım SmartES'e gönderiliyor.${ilk === undefined ? '' : ` ${String(atlanan.length)} adım gitmedi: ${ilk.emirNo} OP ${String(ilk.opNo)}, ${ilk.neden}${atlanan.length > 1 ? ' ve ötekiler' : ''}.`}`);
      bitti();
    },
    onError: (h) => { bildir('hata', hataIletisi(h, 'SmartES\'e gönderilemedi.')); },
    onSettled: () => { tazele(istemci); },
  });
}

// `opNo` verilirse menü ve pencere yalnız o adım içindir. Gönderme yetkisi olmayan kişi yalnız sayıları görür; SmartES'te iş yoksa rozet düğmesizdir.
export function SmartesIslemMenusu({ bilgi, rozet, opNo }: { bilgi: Pick<SmartesEmirBilgisi, 'emirId' | 'adimlar'>; rozet: (acilir: boolean) => ReactNode; opNo?: number }) {
  const gonderir = useSmartesGonderir();
  const [acik, acikYaz] = useState<'gonder' | 'sayilar' | null>(null);
  const durumlu = bilgi.adimlar.filter((a) => a.durum !== null);
  const bagli = durumlu.some((a) => ACILMIS.includes(a.durum!));
  if (!gonderir && !bagli) return <>{rozet(false)}</>;
  const yalnizPasif = durumlu.every((a) => a.durum === 'pasif');
  const yalnizSirada = durumlu.every((a) => a.durum === 'sirada');
  const kapat = () => { acikYaz(null); };
  const ogeler: MenuOgesi[] = [...(gonderir ? [{
    anahtar: 'gonder', baslik: yalnizPasif ? 'SmartES\'te yeniden aç' : bagli ? 'Değişikliği gönder' : 'SmartES\'e gönder', simge: 'upload' as const, sec: () => { acikYaz('gonder'); },
    pasif: yalnizSirada, ...(yalnizSirada ? { pasifNedeni: 'Zaten sırada, birazdan gider' } : {}),
  }] : []), {
    anahtar: 'sayilar', baslik: 'Üretim sayılarını göster', simge: 'download', sec: () => { acikYaz('sayilar'); },
    pasif: !bagli, ...(bagli ? {} : { pasifNedeni: 'SmartES\'te iş emri yok' }),
  }];
  return (
    // Rozet tıklanabilir satırın içindedir: menüye basmak satırı açmaz.
    <span className="tc-smartes-islem" onClick={(o) => { o.stopPropagation(); }}>
      <Menu etiket={opNo === undefined ? 'SmartES işlemleri' : `OP ${String(opNo)} SmartES işlemleri`} simge={null} metin={rozet(true)} ogeler={ogeler}
        bilgi={<><b>SmartES</b><small>{menuOzeti(bilgi)}</small></>} />
      {acik === 'gonder' && <GonderPenceresi emirId={bilgi.emirId} opNo={opNo} kapat={kapat} />}
      {acik === 'sayilar' && <SayilarPenceresi emirId={bilgi.emirId} opNo={opNo} kapat={kapat} />}
    </span>
  );
}

const degistir = <T,>(s: ReadonlySet<T>, x: T): ReadonlySet<T> => { const y = new Set(s); if (!y.delete(x)) y.add(x); return y; };

function GonderPenceresi({ emirId, opNo, kapat }: { emirId: number; opNo: number | undefined; kapat: () => void }) {
  const sorgu = useQuery({ queryKey: gonderimAnahtari(emirId), queryFn: () => onizlemeyiOku(emirId), staleTime: 0 });
  const gonder = useSmartesGonder(kapat);
  // Kişinin değiştirdiği işaretler; işaretsiz adım ilk seçimini korur, önizleme yenilenince seçim bozulmaz.
  const [cevrilen, cevrilenYaz] = useState<ReadonlySet<number>>(new Set());
  const adimlar = (sorgu.data?.adimlar ?? []).filter((a) => opNo === undefined || a.opNo === opNo);
  // Tek adımın penceresini açan kişi o adımı göndermek istiyordur.
  const secili = new Set(adimlar.filter((a) => secilebilir(a) && (seciliGelir(a) || opNo !== undefined) !== cevrilen.has(a.isEmriId)).map((a) => a.isEmriId));
  const sirali = [...adimlar.filter(secilebilir), ...adimlar.filter((a) => !secilebilir(a))];
  const kapali = sorgu.data?.baglantiAcik === false;
  const sutunlar: Sutun<Adim>[] = [
    { anahtar: 'adim', baslik: 'Adım', sabit: 'sol', hucre: (a) => (secilebilir(a)
      ? <IsaretKutusu etiket={adimAdi(a)} checked={secili.has(a.isEmriId)} onChange={() => { cevrilenYaz((s) => degistir(s, a.isEmriId)); }} /> : <span className="tc-si-adim">{adimAdi(a)}</span>) },
    { anahtar: 'hal', baslik: 'Ne olacak', hucre: (a) => <Rozet ton={HAL[a.hal].ton}>{HAL[a.hal].ad}</Rozet> },
    { anahtar: 'fark', baslik: 'Gidecek bilgi', kartTamSatir: true, hucre: (a) => [farkMetni(a), a.neden].filter((x) => x !== null && x !== '').join('. ') || YOK },
    { anahtar: 'no', baslik: 'SmartES no', mono: true, kirilmaz: true, hucre: (a) => a.smartesNo ?? YOK },
  ];
  return (
    <Pencere acik tur="yan" kapat={kapat} baslik={`${sorgu.data?.emirNo ?? 'Emir'}: SmartES'e gönder`} alt={(
      <>
        <Dugme onClick={kapat} data-ilk-odak>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="upload" yukleniyor={gonder.isPending} disabled={secili.size === 0 || kapali} onClick={() => { gonder.mutate([...secili]); }}>
          {secili.size === 0 ? 'Gönderilecek adım yok' : `${String(secili.size)} adımı gönder`}
        </Dugme>
      </>
    )}>
      {sorgu.isPending ? <DurumKutusu durum="yukleniyor" />
        : sorgu.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Gönderilecek bilgi okunamadı.')} yenile={() => { void sorgu.refetch(); }} />
          : (
            <div className="tc-si">
              {kapali && <Bant ton="uyari" rol="note">SmartES bağlantısı kapalı; açılmadan gönderilemez.</Bant>}
              {!sorgu.data.elle && <Bant ton="bilgi" rol="note">Gönderim otomatik: değişiklik kendiliğinden gider. Buradan gönderince sıra beklenmez.</Bant>}
              <Tablo etiket="Gönderilecek adımlar" sutunlar={sutunlar} satirlar={sirali} satirAnahtari={(a) => a.isEmriId} />
            </div>
          )}
    </Pencere>
  );
}

interface TopluEmir { id: number; emirNo: string; parca: string; bilgi: SmartesEmirBilgisi }
export function TopluGonder({ emirler, kapat }: { emirler: readonly TopluEmir[]; kapat: () => void }) {
  const gonder = useSmartesGonder(kapat);
  const [cikan, cikanYaz] = useState<ReadonlySet<number>>(new Set());
  const secilen = emirler.filter((e) => !cikan.has(e.id));
  const sutunlar: Sutun<TopluEmir>[] = [
    { anahtar: 'emir', baslik: 'Emir', sabit: 'sol', hucre: (e) => <IsaretKutusu etiket={e.emirNo} checked={!cikan.has(e.id)} onChange={() => { cikanYaz((s) => degistir(s, e.id)); }} /> },
    { anahtar: 'parca', baslik: 'Parça', kartta: true, hucre: (e) => e.parca },
    { anahtar: 'ne', baslik: 'Gidecek', kartTamSatir: true, kartta: true, hucre: (e) => gidecekOzeti(e.bilgi) },
  ];
  return (
    <Pencere acik tur="yan" kapat={kapat} baslik="SmartES'e gitmeyen emirler" alt={(
      <>
        <Dugme onClick={kapat} data-ilk-odak>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="upload" yukleniyor={gonder.isPending} disabled={secilen.length === 0}
          onClick={() => { gonder.mutate(secilen.flatMap((e) => e.bilgi.adimlar.filter(gonderilmeyiBekler).map((a) => a.isEmriId))); }}>
          {secilen.length === 0 ? 'Emir seçin' : `${String(secilen.length)} emri gönder`}
        </Dugme>
      </>
    )}>
      <div className="tc-si"><Tablo etiket="Gönderilecek emirler" kip="kayit" sutunlar={sutunlar} satirlar={emirler} satirAnahtari={(e) => e.id} /></div>
    </Pencere>
  );
}

// Emir plana alınınca: işler kendiliğinden gitmediği için kişiye söylenir, tek tıkla gönderilir. Önizleme okunamazsa ileti çıkmaz; emir
// listedeki "SmartES'e gitmeyen" süzgecinde durur.
const PLAN_BILDIRIMI_MS = 20_000;
export function useSmartesPlanBildirimi(): (emirId: number) => Promise<void> {
  const gonderir = useSmartesGonderir();
  const { bildir } = useBildirim();
  const gonder = useSmartesGonder();
  return async (emirId) => {
    if (!gonderir) return;
    const g = await onizlemeyiOku(emirId).catch(() => null);
    const yeniler = g?.elle === true && g.baglantiAcik ? g.adimlar.filter((a) => a.hal === 'yeni').map((a) => a.isEmriId) : [];
    if (yeniler.length === 0) return;
    bildir('uyari', 'İşler SmartES\'e henüz gönderilmedi.', { eylem: { etiket: 'SmartES\'e gönder', yap: () => { gonder.mutate(yeniler); } }, sure: PLAN_BILDIRIMI_MS });
  };
}
