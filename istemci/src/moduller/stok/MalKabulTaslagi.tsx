import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Dugme, Simge } from '../../ortak/arayuz/index.ts';
import { api, ApiHatasi } from '../../ortak/veri/api.ts';
import type { MalKabulTaslagiCevabi, MalKabulTaslagiKaydetCevabi } from '#paylasilan/sozlesme/stok-mal-kabul-taslagi.ts';
import { anahtarlar } from './anahtarlar.ts';
import type { GetirenSecimi } from './getiren.ts';
import { korumaliPost } from './ortak.tsx';
import { MAL_KABUL_TURU, zamanMetni } from './gorunum.ts';
import type { MalKabulTuru } from '#paylasilan/sozlesme/stok.ts';

// 3087 a: yarım kalan mal kabul kişinin hesabında taslak olarak durur; başka cihazda kalınan yerden sürer.
// Kişi başına tek taslak; bu cihazdaki irsaliye fotoğrafları taslağa girmez (dosya cihazdadır).
export interface TaslakFormu<S> { tur: MalKabulTuru; irsaliye: string; irsaliyeTarihi?: string; musteri?: { id: number; ad: string } | null; sahip?: { id: number; ad: string | null } | null; getiren?: GetirenSecimi; satirlar: S[] }

const BEKLE_MS = 2000;
const ANAHTAR = [...anahtarlar.hepsi, 'mal-kabul-taslagi'] as const;

type Durum = { tur: 'yok' } | { tur: 'kaydediliyor' } | { tur: 'siliniyor' } | { tur: 'kaydedildi'; zaman: string } | { tur: 'hata' } | { tur: 'cakisma' };

export function useMalKabulTaslagi<S>(form: TaslakFormu<S>, bos: boolean, gonderiliyor: boolean, uygula: (f: TaslakFormu<S>) => void) {
  const istemci = useQueryClient();
  // Taslak bu ekran kapalıyken de değişir (bu cihazda da): önbellekteki eski cevap "taslak yok" ya da eski sürüm der, sonraki kayıt boşuna
  // çakışırdı. Bu yüzden form her açılışta taslağı sunucudan okur ve cevap gelene kadar yazmaz.
  const q = useQuery({ queryKey: ANAHTAR, queryFn: () => api.get<MalKabulTaslagiCevabi>('/stok/mal-kabul-taslagi'), staleTime: 0 });
  const okundu = q.isSuccess && q.isFetchedAfterMount;
  // Bekleyen taslak varken kişi karar vermeden form yazılmaz: yoksa başka cihazdaki taslak ezilir.
  const [karar, setKarar] = useState<'bekliyor' | 'verildi'>('bekliyor');
  const [durum, setDurum] = useState<Durum>({ tur: 'yok' });
  const surum = useRef<number | null>(null);
  // Teslimde taslak yalnız bu form ondan devam ettiyse ya da onu kendisi yazdıysa silinir; karar bekleyen başka taslak kalır.
  const sahip = useRef(false);
  // Teslimden önce yola çıkmış kayıt: teslim ondan önce işlenirse taslak sunucuda kalırdı (aynı teslim ikinci kez yapılabilirdi).
  const ucus = useRef<Promise<MalKabulTaslagiKaydetCevabi | null> | null>(null);
  // Teslimden sonra dönen kayıt cevabı formun yeni durumuna yazılmaz.
  const nesil = useRef(0);
  // Son yazılan form metni: kayıt durumu değişince zamanlayıcı yeniden kurulur; değişmeyen form yeniden yazılmaz (sürüm boşuna artmaz).
  const yazilan = useRef<string | null>(null);
  // Kişi dokunmadan dolan form (sipariş, sevk, emir ya da fason işinden açılış) yarım kalan iş değildir; kişi bir şey değiştirince taslak olur.
  const dokundu = useRef(false);
  const doluyor = useRef(false);
  const kendiligindenDolan = useRef<string | null>(null);
  // Satırlar formun kendi durumudur; sunucu yalnız saklar (sözleşme bunları açık nesne olarak taşır).
  const bekleyen = (okundu ? q.data.taslak : null) as { govde: TaslakFormu<S>; surum: number; guncellendi: string } | null;
  const kutuAcik = karar === 'bekliyor' && bekleyen !== null;
  const yazabilir = okundu && !kutuAcik;
  if (okundu && bekleyen === null && karar === 'bekliyor') setKarar('verildi');

  const kaydet = (f: TaslakFormu<S>, m: string) => {
    const n = nesil.current;
    setDurum({ tur: 'kaydediliyor' });
    const yaz = async (): Promise<MalKabulTaslagiKaydetCevabi | null> => {
      try {
        const c = await korumaliPost<MalKabulTaslagiKaydetCevabi>('/stok/mal-kabul-taslagi/kaydet', { govde: f, surum: surum.current });
        if (n === nesil.current) { surum.current = c.surum; sahip.current = true; yazilan.current = m; setDurum({ tur: 'kaydedildi', zaman: c.guncellendi }); }
        return c;
      } catch (e) {
        // Sürüm tutmadı: aynı kişi başka cihazda taslağı değiştirdi; sessizce ezilmez.
        if (n === nesil.current) setDurum(e instanceof ApiHatasi && e.govde.kod === 'CAKISMA' ? { tur: 'cakisma' } : { tur: 'hata' });
        return null;
      }
    };
    const p = yaz();
    ucus.current = p;
    void p.finally(() => { if (ucus.current === p) ucus.current = null; });
  };

  // Boşaltılan formun taslağı da kalkar; yalnız bu formun yazdığı ya da devam ettiği taslak, kendi sürümüyle.
  const bosaltilaniSil = () => {
    const n = nesil.current;
    setDurum({ tur: 'siliniyor' });
    void (async () => {
      try {
        await korumaliPost('/stok/mal-kabul-taslagi/sil', { surum: surum.current });
        if (n !== nesil.current) return;
        surum.current = null; sahip.current = false; yazilan.current = null;
        setDurum({ tur: 'yok' });
      } catch (e) {
        if (n === nesil.current) setDurum(e instanceof ApiHatasi && e.govde.kod === 'CAKISMA' ? { tur: 'cakisma' } : { tur: 'hata' });
      }
    })();
  };

  const metin = JSON.stringify(form);
  const oncekiMetin = useRef(metin);
  // Çizimle birlikte işlenir: gecikirse arada basılan düğme, kendiliğinden dolan satırı kişinin değişikliği gibi gösterirdi.
  useLayoutEffect(() => {
    // Satır, kişi bir yere bastıktan sonra gelebilir; o ana kadar form değişmediyse gelen satır yine kendiliğinden dolmuş sayılır.
    if (doluyor.current && oncekiMetin.current === kendiligindenDolan.current) dokundu.current = false;
    if (!dokundu.current) kendiligindenDolan.current = metin;
    doluyor.current = false;
    oncekiMetin.current = metin;
  }, [metin]);
  useEffect(() => {
    // Teslim sürerken kayıt başlamaz: bekleyen zamanlayıcı da burada düşer. Yolda kayıt varken ikincisi başlamaz: eski sürümle gider, çakışırdı.
    if (!yazabilir || gonderiliyor || durum.tur === 'cakisma' || durum.tur === 'kaydediliyor' || durum.tur === 'siliniyor') return;
    if (bos) {
      if (!sahip.current) return;
      const t = setTimeout(bosaltilaniSil, durum.tur === 'hata' ? BEKLE_MS : 0);
      return () => clearTimeout(t);
    }
    if (metin === yazilan.current || (!sahip.current && metin === kendiligindenDolan.current)) return;
    const t = setTimeout(() => kaydet(JSON.parse(metin) as TaslakFormu<S>, metin), BEKLE_MS);
    return () => clearTimeout(t);
  }, [metin, yazabilir, bos, gonderiliyor, durum.tur]);

  const devamEt = () => {
    if (!bekleyen) return;
    surum.current = bekleyen.surum;
    sahip.current = true;
    uygula(bekleyen.govde);
    setDurum({ tur: 'kaydedildi', zaman: bekleyen.guncellendi });
    setKarar('verildi');
  };
  const yeniBasla = async () => {
    try { await korumaliPost('/stok/mal-kabul-taslagi/sil', { surum: bekleyen?.surum ?? null }); } catch { /* taslak sonraki kayıtta ezilir */ }
    surum.current = null; yazilan.current = null;
    setKarar('verildi');
    void istemci.invalidateQueries({ queryKey: ANAHTAR });
  };

  const kutu = kutuAcik && bekleyen ? (
    <div className="tc-stok-bilgi tc-stok-taslak" role="status" aria-label="Yarım kalan mal kabul">
      <Simge ad="clock" boyut="k" />
      <span className="tc-stok-taslak-metin">
        <strong>Yarım kalan mal kabul</strong>
        <span>{zamanMetni(bekleyen.guncellendi)} · {MAL_KABUL_TURU[bekleyen.govde.tur]}{bekleyen.govde.irsaliye ? ` · İrsaliye ${bekleyen.govde.irsaliye}` : ''} · {bekleyen.govde.satirlar.length} satır</span>
        <span className="tc-stok-taslak-not">İrsaliye fotoğrafları taslakta tutulmaz; gerekirse yeniden çekin.</span>
      </span>
      <span className="tc-stok-taslak-dugmeler">
        <Dugme tur="birincil" type="button" onClick={devamEt}>Devam et</Dugme>
        <Dugme type="button" onClick={() => void yeniBasla()}>Sil, yeni başla</Dugme>
      </span>
    </div>
  ) : null;

  // Önce okunur, sonra sorulur: eldeki eski cevapla sorulsa kutu açılmaz, form oradaki taslakla yeniden çakışırdı. Okunamazsa yazı kalır.
  const oradakiniAc = async () => {
    const c = await q.refetch();
    if (!c.isSuccess) return;
    surum.current = null; sahip.current = false; yazilan.current = null;
    setKarar('bekliyor');
    setDurum({ tur: 'yok' });
  };
  const durumYazisi = durum.tur === 'yok' || durum.tur === 'siliniyor' ? null : (
    <span className="tc-stok-taslak-durum" aria-live="polite">
      {durum.tur === 'kaydediliyor' && 'Taslak kaydediliyor…'}
      {durum.tur === 'kaydedildi' && `Taslak kaydedildi · ${zamanMetni(durum.zaman)}`}
      {durum.tur === 'hata' && 'Taslak kaydedilemedi'}
      {durum.tur === 'cakisma' && <>Taslak başka cihazda değişti · <button type="button" className="tc-stok-bag" onClick={() => void oradakiniAc()}>Oradakini aç</button></>}
    </span>
  );

  const temizle = () => {
    const p = ucus.current;
    nesil.current += 1;
    surum.current = null; sahip.current = false; yazilan.current = null; setDurum({ tur: 'yok' });
    void (async () => {
      // Teslimle yarışan kayıt teslimden sonra yazıldıysa o sürümle silinir; sonradan başka cihazda değişen taslağa dokunulmaz.
      const c = p ? await p : null;
      if (c) { try { await korumaliPost('/stok/mal-kabul-taslagi/sil', { surum: c.surum }); } catch { /* sürüm değiştiyse taslak oradakinindir */ } }
      void istemci.invalidateQueries({ queryKey: ANAHTAR });
    })();
  };
  const dokun = () => { dokundu.current = true; };
  const dokunma = { onChangeCapture: dokun, onClickCapture: dokun, onKeyDownCapture: dokun };
  return { dokunma, dolduruluyor: () => { doluyor.current = true; }, kutu, durumYazisi, temizle, silinsinMi: () => sahip.current || ucus.current !== null };
}
