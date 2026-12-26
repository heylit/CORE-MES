import { useState } from 'react';
import type { TerminalKurallariCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { CokSatir, Dugme, Girdi, Pencere } from '../../../../ortak/arayuz/index.ts';
import { kartNumarasiGibi } from '../../../../ortak/veri/kart-degistir.ts';
import { istasyondakiKartlar, kartDoldu, type RefakatKarti } from '../../../../../../arkon/web/src/data/refakat-karti.ts';
import { KARTSIZ_BASLATMA_AYARI, oncekiTeslimGecerMi, terminalKipi } from '../../../uretim-emirleri/disari.ts';
import { terminalOkutmasi, URETIM_ETIKETI_KAYITSIZ, uretimEtiketiKarti, useElOkuyucu } from './el-okuyucu.ts';
import { YetkiliCagir } from './YetkiliCagir.tsx';

// 4706: malzeme istasyondaysa iş okutmadan başlar (baslatmaKarari); pencere yalnız aynı malzemeden birden çok lot varken ya da malzeme
// görünmüyor ve terminal kuralı Uyarır değilken açılır. Malzeme kartı, malzeme etiketi (TS) ya da üretim etiketi okutulur. 4404 D5: `teslimden` etiketi sunucuda bu emrin kartına çevirir (etiket alınmış, bu istasyonun ve bu ya da yakın emrin olmalı). Kart yoksa Durdurur'da yalnız yetkili kişi
// (`uretim-emirleri.kartsiz-baslat`) gerekçeyle başlatır. Son söz sunucunundur: kartın bu emrin açık kartı olduğunu orada denetler.
export const KARTSIZ_BASLATMA_ISLEMI = 'uretim-emirleri.kartsiz-baslat';
export const GEREKCE_AZAMI = 500;
export const ETIKET_BAGLANTISIZ = 'Bağlantı yok; malzeme etiketi çözülemiyor, malzeme kartı varsa onu okutun.';
export const ETIKET_BU_ISTE_YOK = 'Malzeme etiketi bu işte kullanılamıyor; malzeme kartı varsa onu okutun.';
type Kart = Pick<RefakatKarti, 'id' | 'etiket'> & Partial<Pick<RefakatKarti, 'uretimEmriId' | 'lotNo' | 'istasyondaSatirVar' | 'malzemeKod' | 'malzemeAd' | 'adet'>>;


// Malzemesi istasyonda görünmeyen iş okutulmadan başlar mı. Öncülü olan adımda (`tmi.oncullu`) teslim alınmamış parça kendi ayarındadır
// (4697), ötekilerde kartsız başlatma kuralı Uyarır iken (4706). Uyarıyı ve izi sunucu yazar.
export function gorunmezBaslar(pkg: { tmi?: object | null } | null | undefined, kural: TerminalKurallariCevabi | undefined): boolean {
  return (pkg?.tmi as { oncullu?: unknown } | null | undefined)?.oncullu === true ? oncekiTeslimGecerMi(kural) : terminalKipi(kural, KARTSIZ_BASLATMA_AYARI) === 'gec';
}

// Tek kart varsa iş onunla başlar. Ayrı malzemelerin birer lotu seçim istemez: lotları sunucu bağlar. Hiç yoksa kural izin veriyorsa iş
// kartsız gider; vermiyorsa pencere sorar. Son söz sunucunundur.
export type BaslatmaKarari = { tur: 'kart'; kartId: number } | { tur: 'gec' } | { tur: 'sor' };
const malzemesi = (k: Pick<Kart, 'malzemeKod' | 'malzemeAd'>): string => k.malzemeKod ?? k.malzemeAd ?? '';
// 4595 a: emrin, malzemesi bu istasyonda teslim alınmış (bakiyesi burada) kayıtları; okutmasız başlatma bunlarla olur. Sınırı dolan kart
// aynı malzemenin dolmamışı varken önerilmez. 4736: üretim lotlarının hepsi doluysa yine sayılırlar: sınır yumuşaktır, malzeme buradadır ve
// sunucu da lotu onlardan seçer; elenirse sunucu lot sorar, ekran soracak pencereyi açmazdı.
export const buradakiKartlar = (kartlar: readonly RefakatKarti[], emirId: number | null): RefakatKarti[] => {
  const burada = istasyondakiKartlar(kartlar, emirId);
  const acik = burada.filter((k) => !kartDoldu(k));
  return burada.filter((k) => acik.includes(k) || (k.uretimLotu === true && !acik.some((x) => malzemesi(x) === malzemesi(k))));
};
export const belirsizKartlar = <T extends Pick<Kart, 'malzemeKod' | 'malzemeAd'>>(burada: readonly T[]): T[] =>
  burada.filter((k) => burada.filter((x) => malzemesi(x) === malzemesi(k)).length > 1);
export function baslatmaKarari(burada: readonly RefakatKarti[], gorunmezGecer: boolean): BaslatmaKarari {
  if (belirsizKartlar(burada).length > 0) return { tur: 'sor' };
  if (burada.length === 0) return gorunmezGecer ? { tur: 'gec' } : { tur: 'sor' };
  return burada.length === 1 ? { tur: 'kart', kartId: burada[0]!.id } : { tur: 'gec' };
}

// Okutulan karekod (RP:<id>), ekrandaki etiket (UE-000120-P1) ya da çıplak kart numarası; çözülemezse null.
export function kartGirdisiCoz(ham: string, kartlar: readonly Kart[]): number | null {
  const metin = ham.trim();
  if (metin === '') return null;
  const okutma = terminalOkutmasi(metin);
  if (okutma.tur === 'kart') return okutma.kartId;
  // 3758 b: kart adı elle yazılırken boşluk, tire ve harf büyüklüğü fark etmez ("ue 004512 p1").
  const sade = (m: string) => m.toUpperCase().replace(/[\s-]+/g, '');
  const etiketle = kartlar.find((k) => sade(k.etiket) === sade(metin));
  if (etiketle) return etiketle.id;
  return /^\d{1,9}$/.test(metin) ? Number(metin) : null;
}

// 3337 Arayüz bakışı: bu işin kartları yalnız bilgi olarak görünür; dokunarak başlatmak kartın elde olmasını aramazdı.
// 3771 a: yetkisi olmayan operatör yetkiliyi çağırır (cagri: işin CORE emri ve adımı); izin gelince `izinle` işi izinle başlatır.
// 4595 a, 4706: `buradakiler` aynı malzemeden birden çok lottur; hangisiyle başlanacağı dokunarak da seçilir (malzeme elde).
interface KartSorusuGirdisi {
  is: string; kartlar: readonly Kart[]; buradakiler?: readonly Kart[]; yetkili: boolean;
  kartla: (kartId: number) => void; kartsiz: (gerekce: string) => void; kamera: () => void;
  cagri?: { emirId: number; isEmriId: number | null } | null; izinle?: (izinId: number) => void;
  // Hata iletisini sunucudan taşıyan Error ile reddeder; verilmezse (CORE dışı iş, stok yetkisi yok) etiket kullanılamaz.
  teslimden?: (kod: string) => Promise<number>;
  // Üstte başka pencere (kamera) açıkken okutma onundur.
  dinle?: boolean;
  // Başlatma sayfasında kart yalnız seçilir; işi sayfanın düğmesi başlatır.
  secer?: boolean;
}
export function KartlaBaslat({ kapat, ...soru }: KartSorusuGirdisi & { kapat: () => void }) {
  return (
    <Pencere acik kapat={kapat} baslik={(soru.buradakiler?.length ?? 0) > 1 ? 'Hangi lotla?' : 'Malzeme kartını okut'} alt={<Dugme tur="ikincil" onClick={kapat}>Vazgeç</Dugme>}>
      <KartSorusu {...soru} />
    </Pencere>
  );
}
export function KartSorusu({ is, kartlar, buradakiler = [], yetkili, kartla, kartsiz, kamera, cagri = null, izinle, teslimden, dinle = true, secer = false }: KartSorusuGirdisi) {
  const [girdi, girdiYaz] = useState('');
  const [hata, hataYaz] = useState<string | null>(null);
  const [gerekce, gerekceYaz] = useState('');
  const [cozuluyor, cozuluyorYaz] = useState(false);
  const gonder = (ham: string) => {
    const okutma = terminalOkutmasi(ham.trim());
    if (okutma.tur === 'uretim') {
      const k = uretimEtiketiKarti(okutma, kartlar);
      if (k === null) { hataYaz(URETIM_ETIKETI_KAYITSIZ); return; }
      kartla(k.id);
      return;
    }
    if (okutma.tur === 'teslim') {
      if (teslimden === undefined) { hataYaz(ETIKET_BU_ISTE_YOK); return; }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) { hataYaz(ETIKET_BAGLANTISIZ); return; }
      cozuluyorYaz(true);
      teslimden(okutma.kod).then((id) => { cozuluyorYaz(false); kartla(id); }, (h: unknown) => {
        cozuluyorYaz(false);
        hataYaz(h instanceof Error && h.message !== '' ? h.message : ETIKET_BAGLANTISIZ);
      });
      return;
    }
    const id = kartGirdisiCoz(ham, kartlar);
    if (id === null) { hataYaz('Kart okunamadı; karekodu okutun ya da numarasını yazın.'); return; }
    kartla(id);
  };
  // Odak alanda değilken (malzeme düğmeleri, dokunulmuş düğme) okutulan etiket de alana yazılmış gibi işler; kişi kartı kabuğundur.
  useElOkuyucu(dinle, (kod) => {
    if (kartNumarasiGibi(kod)) return false;
    if (cozuluyor) return true;
    girdiYaz(kod);
    hataYaz(null);
    gonder(kod);
    return true;
  });
  return (
    <>
      {buradakiler.length > 1 ? (
        <div role="group" aria-label="Bu istasyondaki lotlar" className="tc-ay1-kayit-secimi">
          <p>{is}: bu istasyonda {buradakiler[0]!.malzemeAd ?? buradakiler[0]!.malzemeKod ?? 'aynı malzemeden'} için birden çok lot var. Çalıştığınız lotu seçin ya da malzeme kartını okutun.</p>
          {buradakiler.map((k) => <Dugme key={k.id} simge={secer ? 'tag' : 'play'} onClick={() => kartla(k.id)}><span><span className="tc-ay1-kesilmez">{k.etiket}</span>{secer ? '' : ' ile başlat'}{k.adet == null ? null : <> · <span className="tc-ay1-kesilmez">{k.adet} adet</span></>}</span></Dugme>)}
        </div>
      ) : (
        <>
          <p role="alert"><strong>Bu işin malzemesi istasyonda görünmüyor.</strong></p>
          <p>{is}: gelen malzeme kartını okutun ya da numarasını yazın.</p>
        </>
      )}
      <form onSubmit={(e) => { e.preventDefault(); gonder(girdi); }}>
        <Girdi etiket="Malzeme kartı" autoFocus={!secer && buradakiler.length <= 1} autoComplete="off" placeholder="RP 120 ya da TS-000124" value={girdi} hata={hata ?? undefined}
          onChange={(e) => { girdiYaz(e.target.value); hataYaz(null); }} />
        <Dugme type="submit" simge={secer ? 'check' : 'play'} disabled={girdi.trim() === '' || cozuluyor}>{secer ? 'Kartı seç' : 'Kartla başlat'}</Dugme>
        <Dugme type="button" tur="ikincil" simge="camera" onClick={kamera}>Kamerayla okut</Dugme>
      </form>
      {kartlar.length > 0 && buradakiler.length <= 1 ? (
        <p className="tc-ay1-soluk">Bu işin malzeme kartları: {kartlar.map((k, i) => <span key={k.id}>{i > 0 ? ', ' : ''}<span className="tc-ay1-kesilmez">{k.etiket}</span></span>)}.</p>
      ) : null}
      {yetkili ? (
        <form onSubmit={(e) => { e.preventDefault(); if (gerekce.trim() !== '') kartsiz(gerekce.trim()); }}>
          <CokSatir etiket="Kartsız başlatma gerekçesi" maxLength={GEREKCE_AZAMI} value={gerekce} onChange={(e) => gerekceYaz(e.target.value)}
            ipucu="Gerekçe kayda geçer, işin kaydında Gerekçeli görünür." />
          <Dugme type="submit" tur="ikincil" simge="alert" disabled={gerekce.trim() === ''}>{secer ? 'Kartsız devam et' : 'Kartsız başlat'}</Dugme>
        </form>
      ) : cagri !== null && izinle !== undefined
        ? <YetkiliCagir emirId={cagri.emirId} isEmriId={cagri.isEmriId} izinle={izinle} />
        : <p className="tc-ay1-soluk">Malzeme kartı yoksa yetkili kişi gerekçeyle başlatır.</p>}
    </>
  );
}
