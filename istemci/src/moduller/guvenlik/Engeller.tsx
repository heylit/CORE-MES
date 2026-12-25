import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Engel, EngelDurumu, EngelGorunumu, EngelKurali, EngelListeCevabi } from '#paylasilan/sozlesme/guvenlik.ts';
import { Dugme, DurumKutusu, Kart, OnayPenceresi, Rozet, Secim, Tablo, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import type { RozetTonu } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import type { Siralama } from '../../ortak/veri/liste-durumu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { BOS, zamanMetni } from './gorunum.ts';

// Otomatik engeller (4119 a): ayrıntılı neden yalnız burada, yöneticidedir; engellenen tarafa neden gitmez.
export const ENGEL_KURALI_ADI = {
  'adres-taramasi': 'Adres taraması',
  'cok-ad': 'Bir cihazdan çok adla giriş',
  'yetki-reddi': 'Yetki reddi serisi',
  'istek-siniri': 'İstek hızı sınırı',
  'toplu-islem': 'Toplu silme ya da dışa aktarma',
  'mesai-disi': 'Mesai dışı kullanım',
} as const satisfies Record<EngelKurali, string>;

export const ENGEL_DURUMU_ADI = { etkin: 'Etkin', bitti: 'Süresi doldu', kaldirildi: 'Kaldırıldı', kayit: 'Yalnız kayıt' } as const satisfies Record<EngelDurumu, string>;
const ENGEL_DURUMU_TONU = { etkin: 'hata', bitti: 'pasif', kaldirildi: 'pasif', kayit: 'bilgi' } as const satisfies Record<EngelDurumu, RozetTonu>;
const KAPSAM_ADI = { tum: 'Bütün istekler', giris: 'Giriş', kisi: 'Kişi', islem: 'İşlem' } as const satisfies Record<Engel['kapsam'], string>;
const GORUNUM_ADI = { etkin: 'Etkin engeller', hepsi: 'Hepsi' } as const satisfies Record<EngelGorunumu, string>;

export function OtomatikEngeller({ yonetir }: { yonetir: boolean }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [gorunum, gorunumYaz] = useState<EngelGorunumu>('etkin');
  const [sayfa, sayfaYaz] = useState(1);
  const [siralama, siralamaYaz] = useState<Siralama | null>(null);
  const [kalkacak, kalkacakYaz] = useState<Engel | null>(null);
  const sorgu = useQuery({
    queryKey: anahtarlar.engeller(gorunum, sayfa, siralama),
    queryFn: () => api.get<EngelListeCevabi>(`/guvenlik/engeller?gorunum=${gorunum}&sayfa=${String(sayfa)}${siralama === null ? '' : `&sirala=${siralama.alan}&yon=${siralama.yon}`}`),
    placeholderData: keepPreviousData,
  });
  const kaldir = useMutation({
    mutationFn: (id: number) => api.post<{ id: number }>(`/guvenlik/engeller/${String(id)}/kaldir`, {}),
    onSuccess: async () => { bildir('tamam', 'Engel kaldırıldı.'); kalkacakYaz(null); await istemci.invalidateQueries({ queryKey: anahtarlar.kok }); },
    onError: async (h) => { bildir('hata', hataIletisi(h, 'Engel kaldırılamadı.')); kalkacakYaz(null); await istemci.invalidateQueries({ queryKey: anahtarlar.kok }); },
  });
  const sutunlar: readonly Sutun<Engel>[] = [
    // Engellenen kullanıcı yöneticiye bu kodu söyler (4119 eki 1); satır bununla bulunur.
    { anahtar: 'basvuruKodu', baslik: 'Başvuru kodu', mono: true, kirilmaz: true, hucre: (e) => e.basvuruKodu },
    { anahtar: 'kural', baslik: 'Neden', hucre: (e) => ENGEL_KURALI_ADI[e.kural] },
    // Adres ortadan kırılırsa okunmaz; kişi adı uzun olabilir, dar ekranda sarar (Arayüz bakışı 4119-8).
    { anahtar: 'kaynak', baslik: 'Cihaz ya da kişi', mono: true, kartTamSatir: true, hucre: (e) => (e.ip === null ? e.kisiAdi ?? BOS : <span className="tc-guvenlik-adres">{e.ip}</span>) },
    { anahtar: 'kapsam', baslik: 'Engellenen', hucre: (e) => KAPSAM_ADI[e.kapsam] },
    { anahtar: 'sayi', baslik: 'Ölçü', hizala: 'sag', hucre: (e) => String(e.sayi) },
    { anahtar: 'basladi', baslik: 'Başladı', sirala: true, kirilmaz: true, hucre: (e) => zamanMetni(e.basladi) },
    { anahtar: 'bitis', baslik: 'Biter', sirala: true, kirilmaz: true, hucre: (e) => zamanMetni(e.bitis) },
    { anahtar: 'durum', baslik: 'Durum', hucre: (e) => (
      <span title={e.kaldiranAdi === null ? undefined : `${e.kaldiranAdi} · ${zamanMetni(e.kaldirildi)}`}>
        <Rozet ton={ENGEL_DURUMU_TONU[e.durum]}>{ENGEL_DURUMU_ADI[e.durum]}</Rozet>
      </span>
    ) },
    ...(yonetir ? [{
      anahtar: 'islem', baslik: 'İşlem', hizala: 'sag' as const,
      hucre: (e: Engel) => (e.durum === 'etkin' ? <Dugme simge="x" onClick={() => kalkacakYaz(e)}>Kaldır</Dugme> : BOS),
    }] : []),
  ];
  return (
    <Kart baslik="Otomatik engeller">
      <div className="tc-guvenlik-suzgec">
        <Secim etiket="Görünüm" value={gorunum} onChange={(o) => { gorunumYaz(o.target.value as EngelGorunumu); sayfaYaz(1); }}
          secenekler={(Object.keys(GORUNUM_ADI) as EngelGorunumu[]).map((g) => ({ deger: g, baslik: GORUNUM_ADI[g] }))} />
      </div>
      {sorgu.isPending ? <DurumKutusu durum="yukleniyor" />
        : sorgu.isError ? <DurumKutusu durum="hata" yenile={() => { void sorgu.refetch(); }} />
          : (
            <Tablo
              etiket="Otomatik engeller"
              sutunlar={sutunlar}
              satirlar={sorgu.data.satirlar}
              satirAnahtari={(e) => e.id}
              bosMesaj={gorunum === 'etkin' ? 'Etkin engel yok' : 'Engel kaydı yok'}
              siralama={siralama}
              siralamaDegistir={(s) => { siralamaYaz(s); sayfaYaz(1); }}
              mesgul={sorgu.isPlaceholderData}
              sayfalama={{ sayfa: sorgu.data.sayfa, sayfaBoyu: sorgu.data.sayfaBoyu, toplam: sorgu.data.toplam, degistir: sayfaYaz }}
            />
          )}
      <OnayPenceresi
        acik={kalkacak !== null}
        baslik="Engel kaldırılsın mı?"
        onayMetni="Engeli kaldır"
        yukleniyor={kaldir.isPending}
        onayla={() => { if (kalkacak !== null) kaldir.mutate(kalkacak.id); }}
        vazgec={() => kalkacakYaz(null)}
      >
        <p>{kalkacak?.ip ?? kalkacak?.kisiAdi} hemen yeniden istek gönderebilir. Aynı eski olaylarla engel geri gelmez; yeni olay olursa yeniden engellenir.</p>
      </OnayPenceresi>
    </Kart>
  );
}
