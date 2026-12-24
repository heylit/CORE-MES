import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import type { BeklemeNedeni, Bekletme, EmirAyrintiCevabi, TerminalKurallariCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { CokSatir, Dugme, OnayPenceresi, Secim, Simge, useBildirim, type MenuOgesi } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import { zamanMetni } from './gorunum.ts';
import { EMIR_BEKLEMEDE_AYARI, terminalKipi } from './terminal-kurallari.ts';

// 3050 a: emir neden ve zamanla bekletilir. Bekletme durum değil işarettir: emrin durumu, sayıları ve raporları değişmez; terminalde
// beklemedeki emrin adımı başlamaz. Bekletme ve kaldırma kendi eylemidir (3165 a).
export const BEKLETME_YETKISI = 'uretim-emirleri.beklet';
// Sözleşmedeki BEKLEME_NEDENI_ADLARI ile aynı sıra ve ad; istemci sözleşmeyi yalnız tip olarak ithal eder (zod pakete girmesin).
// Kayıt tipi eksik ya da fazla nedeni derlemede yakalar.
const BEKLEME_NEDENI_ADLARI = {
  malzeme: 'Malzeme bekleniyor', musteri: 'Müşteri onayı bekleniyor', fason: 'Fason dönüşü bekleniyor', kalite: 'Kalite kararı bekleniyor',
  takim: 'Tezgah, takım ya da aparat bekleniyor', muhendislik: 'Mühendislik bilgisi ya da kararı bekleniyor',
  teslim: 'Teslim edilmedi (parça içeride, sonraki birime geçmedi)', diger: 'Diğer', degisiklik: 'Değişiklik emri kararı',
} as const satisfies Record<BeklemeNedeni, string>;
// 4943: değişiklik emri (ECO) nedenini sunucu hesaplar; elle seçilmez ve elle kaldırılmaz.
type ElleNeden = Exclude<BeklemeNedeni, 'degisiklik'>;
const ELLE_NEDENLER = (Object.keys(BEKLEME_NEDENI_ADLARI) as BeklemeNedeni[]).filter((n): n is ElleNeden => n !== 'degisiklik');
// Terminal nedeni adıyla alır: "Değişiklik emri kararı bekleniyor (ECO-0001)" ya da "Değişiklik emri kararı: hurdaya ayrılacak (…)".
export function degisiklikBeklemesi(ad: string | null | undefined): 'bekliyor' | 'kesin' | null {
  if (!ad?.startsWith(BEKLEME_NEDENI_ADLARI.degisiklik)) return null;
  return ad.startsWith(`${BEKLEME_NEDENI_ADLARI.degisiklik}:`) ? 'kesin' : 'bekliyor';
}
// 4471 D2: terminal bekletmeyi nedenin adıyla alır. "Emir beklemede" Durdurur değilse başlatma ve devam açık kalır, son söz sunucunun
// (Gerekçeyle geç penceresi, Uyarır izi); kalite nedenli bekletme (Risk U1) ve değişiklik emri kararı (4943) her kipte durdurur.
export function bekletmeBaslatmayiKapatir(c: TerminalKurallariCevabi | undefined, bekletmeAdi: string | null): boolean {
  return bekletmeAdi !== null && (bekletmeAdi === BEKLEME_NEDENI_ADLARI.kalite || degisiklikBeklemesi(bekletmeAdi) !== null || terminalKipi(c, EMIR_BEKLEMEDE_AYARI) === 'durdur');
}
const NEDEN_SECENEKLERI = ELLE_NEDENLER.map((deger) => ({ deger, baslik: BEKLEME_NEDENI_ADLARI[deger] }));
export const beklemeNedeni = (b: Pick<Bekletme, 'neden' | 'ad'>): string => b.ad ?? BEKLEME_NEDENI_ADLARI[b.neden];
// Liste hücresi dar: parantezli açıklama yalnız ayrıntıda ve seçimde görünür.
export const beklemeNedeniKisa = (b: Pick<Bekletme, 'neden' | 'ad'>): string => b.ad ?? BEKLEME_NEDENI_ADLARI[b.neden].replace(/\s*\(.*\)$/, '');
// 3416-1 a: aynı nedenle süren beklemenin iş günü (yeniden bekletme sayacı sıfırlamaz); sunucu saymadıysa yazılmaz.
// 0, "bugün" değildir: cuma bekletilip hafta sonu ya da tatilde bekletilen emir de 0'dır.
export const beklemeSuresi = (b: Pick<Bekletme, 'isGunu'>): string | null =>
  b.isGunu == null ? null : b.isGunu === 0 ? 'Bekliyor: 1 iş gününden az' : `Bekliyor: ${String(b.isGunu)} iş günü`;
const ACIK = new Set(['planli', 'basladi']);

export function useBekletmeYazar(): boolean {
  const oturum = useOturum();
  return ((oturum.data?.islemler ?? []) as readonly string[]).includes(BEKLETME_YETKISI);
}

function useBekletmeKomutu(emirId: number, bitti: () => void) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const m = useMutation({
    mutationFn: ({ yol, govde, istekKimligi }: { yol: 'beklet' | 'bekletme-kaldir'; govde: object; istekKimligi: string }) =>
      api.post<EmirAyrintiCevabi>(`/uretim-emirleri/${String(emirId)}/${yol}`, govde, { istekKimligi }),
    onSuccess: async (c, { yol }) => {
      istemci.setQueryData(anahtarlar.ayrinti(emirId), c);
      bildir('tamam', yol === 'beklet' ? 'Emir bekletildi.' : 'Emir devam ediyor.');
      bitti();
      // Liste, Adım Durumu ve terminal görünümü bekletmeyi okur.
      await istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
    },
  });
  return m;
}

// Beklemedeki emrin şeridi: neden, not, kim ve ne zaman; "Devam ettir" bekletmeyi kaldırır.
export function BeklemeSeridi({ emirId, bilgi }: { emirId: number; bilgi: Bekletme }) {
  const yazar = useBekletmeYazar();
  const komut = useBekletmeKomutu(emirId, () => undefined);
  return (
    <section className="tc-emir-bekleme" role="status" aria-label="Emir beklemede">
      <Simge ad="pause" />
      <div className="tc-emir-bekleme-metin">
        <b>Beklemede: {beklemeNedeni(bilgi)}</b>
        {bilgi.not && <span>{bilgi.not}</span>}
        <small>{bilgi.kisi.ad} · {zamanMetni(bilgi.zaman)}{beklemeSuresi(bilgi) && <> · <b>{beklemeSuresi(bilgi)}</b></>} · Terminalde adım başlatılamaz.</small>
        {komut.isError && <small className="tc-emir-hurda">{hataIletisi(komut.error, 'Kaydedilemedi.')}</small>}
      </div>
      {yazar && bilgi.neden !== 'degisiklik' && (
        <Dugme tur="birincil" simge="play" yukleniyor={komut.isPending}
          onClick={() => { komut.mutate({ yol: 'bekletme-kaldir', govde: {}, istekKimligi: yeniIstekKimligi() }); }}>
          Devam ettir
        </Dugme>
      )}
    </section>
  );
}

// 4943: emre katılmış kolun parçası için verilmiş hurda kararı emri durdurmaz. Parçanın ayrılıp ayrılmadığı
// sayımdan anlaşılmaz (hurda başka nedenle de sayılır): şerit emir kapanıncaya dek durur, metin ikinci kez saydırmaz.
export function KatilanHurdaSeridi({ liste }: { liste: NonNullable<EmirAyrintiCevabi['katilanHurda']> }) {
  return (
    <section className="tc-emir-bekleme" role="status" aria-label="Hurdaya ayrılacak parçalar">
      <Simge ad="alert" />
      <div className="tc-emir-bekleme-metin">
        <b>Hurdaya ayrılacak parça: {liste.map((x) => `${x.adet} adet (${x.no})`).join(', ')}</b>
        <span>Bu emre katılan partinin parçaları, değişiklik emri kararı. Henüz ayrılmadıysa sağlamlardan ayırıp hurda sayın.</span>
      </div>
    </section>
  );
}

// 4952: revizyon müşteri onayından önce yürürlüğe girdi. Bilgi satırıdır; emri durdurmaz, onay gelince kalkar.
export function MusteriOnayiSeridi({ liste }: { liste: NonNullable<EmirAyrintiCevabi['musteriOnayiBekleyen']> }) {
  return (
    <section className="tc-emir-bekleme" role="status" aria-label="Müşteri onayı bekleyen revizyon">
      <Simge ad="clock" />
      <div className="tc-emir-bekleme-metin">
        <b>Müşteri onayı bekliyor: {liste.map((x) => `${x.ad} (${x.talepNo})`).join(', ')}</b>
        <span>Revizyon yürürlükte, müşterinin onayı henüz kayıtta yok. Üretim durmaz.</span>
      </div>
    </section>
  );
}

// "İşlemler" menüsündeki "Beklet": yalnız açık ve beklemeyen emirde, emri düzenleyebilen kişide. Seçilen işlem adreste durur (?islem=beklet).
export function useBekletOgesi(emir: { durum: string; bekletme?: Bekletme | null } | undefined): MenuOgesi[] {
  const yazar = useBekletmeYazar();
  const [, yaz] = useSearchParams();
  if (!yazar || emir === undefined || !ACIK.has(emir.durum) || emir.bekletme) return [];
  return [{
    anahtar: 'beklet', baslik: 'Beklet', simge: 'pause',
    sec: () => { yaz((a) => { const n = new URLSearchParams(a); n.set('islem', 'beklet'); return n; }, { replace: true }); },
  }];
}

export function BekletPenceresi({ emirId, emirNo }: { emirId: number; emirNo: string }) {
  const [adres, yaz] = useSearchParams();
  const acik = adres.get('islem') === 'beklet';
  const [neden, setNeden] = useState<ElleNeden | ''>('');
  const [not, setNot] = useState('');
  const [eksik, setEksik] = useState(false);
  const kapat = () => {
    yaz((a) => { const n = new URLSearchParams(a); n.delete('islem'); return n; }, { replace: true });
    setNeden(''); setNot(''); setEksik(false); komut.reset();
  };
  const komut = useBekletmeKomutu(emirId, kapat);
  const onayla = () => {
    if (neden === '') { setEksik(true); return; }
    const metin = not.trim();
    komut.mutate({ yol: 'beklet', govde: metin === '' ? { neden } : { neden, not: metin }, istekKimligi: yeniIstekKimligi() });
  };
  return (
    <OnayPenceresi acik={acik} baslik={`${emirNo} bekletilsin mi?`} onayMetni="Beklet" yukleniyor={komut.isPending} vazgec={kapat} onayla={onayla}>
      <p className="tc-emir-not">Emir beklemedeyken terminalde adım başlatılamaz; çalışan adım sürer. Emrin durumu ve sayıları değişmez. "Devam ettir" bekletmeyi kaldırır.</p>
      <Secim etiket="Neden" bosSecenek="Seçiniz" secenekler={NEDEN_SECENEKLERI} value={neden}
        hata={eksik && neden === '' ? 'Neden seçin.' : undefined}
        onChange={(e) => { setNeden(e.target.value as ElleNeden | ''); }} />
      <CokSatir etiket="Not (isteğe bağlı)" maxLength={500} value={not} onChange={(e) => { setNot(e.target.value); }} />
      {komut.isError && <p className="tc-emir-hurda" role="alert">{hataIletisi(komut.error, 'Kaydedilemedi.')}</p>}
    </OnayPenceresi>
  );
}
