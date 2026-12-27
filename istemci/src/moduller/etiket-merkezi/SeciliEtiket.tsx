import { useState, type ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { REFAKAT_KOPYA_SAYISI, type EtiketOlcusu } from '#paylasilan/etiket-sabitleri.ts';
import type { KayitCiktiCevabi, KayitSecimi, KayitTuru } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { Dugme, DurumKutusu, Girdi, Rozet, Secim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { a4Duzeni } from './a4.ts';
import { anahtarlar } from './anahtarlar.ts';
import { basilmayanlariOku } from './basim.tsx';
import { olcuYazicilari, tasarimAnahtari, turOlcusu, turOlcusuKaydet, turunOlculeri } from './cihaz-yazicisi.ts';
import { useGecikmeli } from './gecikmeli.ts';
import { HataliEtiketiAc } from './HataliEtiketiAc.tsx';
import { KAYIT_BASLIKLARI, kayitSablonTuru } from './kayit-secimi.ts';
import { Onizleme } from './Onizleme.tsx';
import { olcuYazisi } from './ozel-olcu.ts';
import type { Secili } from './satirlar.ts';

// Sunucunun sınırı (EN_COK_ADET); sözleşmeden değer ithal edilmez, sunucu ayrıca denetler.
const EN_COK_ADET = 500;
export const varsayilanAdet = (tur: KayitTuru): number => (tur === 'refakat-partisi' ? REFAKAT_KOPYA_SAYISI : 1);

// Geçersiz yazım düzeltilmez ("1,5" sessizce 15 olmaz); null döner, basım kapanır ve nedeni kutuda yazar.
const adetOku = (m: string): number | null => (/^\d{1,3}$/.test(m.trim()) && Number(m) >= 1 && Number(m) <= EN_COK_ADET ? Number(m) : null);

function Adet({ etiket, deger, yaz }: { etiket: string; deger: string; yaz: (m: string) => void }) {
  const n = adetOku(deger);
  return (
    <div className="tc-etk-sayac">
      <Dugme simge="minus" aria-label={`${etiket} azalt`} disabled={n === null || n <= 1} onClick={() => yaz(String((n ?? 1) - 1))} />
      <Girdi etiket={etiket} inputMode="numeric" value={deger} onFocus={(e) => e.target.select()} onChange={(e) => yaz(e.target.value)} hata={n === null ? `1 ile ${String(EN_COK_ADET)} arası tam sayı yazın.` : undefined} />
      <Dugme simge="plus" aria-label={`${etiket} artır`} disabled={n !== null && n >= EN_COK_ADET} onClick={() => yaz(String((n ?? 0) + 1))} />
    </div>
  );
}

export interface BasIstegi { secili: Secili; olcu: EtiketOlcusu; adet: number; etiketSayisi?: number; a4Sayfa?: number; koli: { sayi: number; ici: number | null } | null }

// Seçili etiketin gerçek önizlemesi ve basım ayarları. Önizleme yazıcıya gidenle aynı yerleşimdir; ölçü bu cihazdaki yazıcıdan gelir.
export function SeciliEtiket({ secili, basabilir, basiyor, bas, atla, hataliAc, yazici = null }: {
  secili: Secili; basabilir: boolean; basiyor: boolean; bas: (i: BasIstegi) => void; atla: (() => void) | null; hataliAc: (kayitId: number) => void; yazici?: ReactNode;
}) {
  const tur = kayitSablonTuru(secili.tur);
  const [olcu, setOlcu] = useState(() => turOlcusu(tur));
  const [adetMetni, setAdet] = useState(String(secili.adet ?? varsayilanAdet(secili.tur)));
  const adet = adetOku(adetMetni);
  const [koliMetni, setKoli] = useState('1');
  const koli = adetOku(koliMetni);
  const [ici, setIci] = useState('');
  const koliMi = secili.tur === 'sevk-koli';
  const iciSayi = ici.trim() === '' ? null : Number(ici.replace(',', '.'));
  const iciGecerli = iciSayi === null || (Number.isFinite(iciSayi) && iciSayi > 0);
  const yazicilar = olcuYazicilari();
  const olculer = turunOlculeri(tur).filter((o) => yazicilar[o] || o === olcu);
  const takili = yazicilar[olcu]?.olcu;
  const seciliIdler = secili.idler.join(',');
  const idler = useGecikmeli(seciliIdler);
  const p = new URLSearchParams({ dil: 'zpl', dpi: '203', adet: '1', sade: 'false', tur: secili.tur, id: idler } satisfies Record<string, string> & Pick<KayitSecimi, 'tur'>);
  if (koliMi) { p.set('koliSayisi', String(koli ?? 1)); if (iciSayi !== null && iciGecerli) p.set('koliIci', String(iciSayi)); }
  if (takili) { p.set('en', String(takili.genislik)); p.set('boy', String(takili.yukseklik)); }
  const sorgu = p.toString();
  const anahtar = tasarimAnahtari(tur, olcu)!;
  const c = useQuery({
    queryKey: anahtarlar.cikti(anahtar, sorgu),
    queryFn: () => api.get<KayitCiktiCevabi>(`/etiket-merkezi/sablonlar/${anahtar}/kayit-cikti?${sorgu}`),
    placeholderData: keepPreviousData,
  });
  const adlar = [...new Set((c.data?.kayitlar ?? []).map((k) => k.baslik))];
  const baslik = secili.baslik || (adlar.length > 4 ? `${adlar.slice(0, 3).join(', ')} ve ${String(adlar.length - 3)} kayıt daha` : adlar.join(', '));
  // Kolide her koli ayrı satırdır; sayı önizlemeden gelir (mal kabulde lot sayısı yalnız orada bilinir).
  const n = c.data === undefined || adet === null || koli === null ? null : c.data.kayitlar.length * adet;
  const basilabilir = n !== null && n > 0 && !c.isError && !c.isPlaceholderData && idler === seciliIdler && iciGecerli;
  // Sayfa sayısı basılacak gerçek ölçüden hesaplanır: tasarımın varsayılan ölçüsü değiştirilmiş olabilir.
  const a4 = yazicilar[olcu]?.kagit === 'a4' && c.data !== undefined ? { duzen: a4Duzeni(c.data.sablon) } : null;
  const a4Sigmaz = a4 !== null && a4.duzen === null;
  const a4Sayfa = a4?.duzen && n !== null ? Math.ceil(n / a4.duzen.sayi) : null;
  const fazla = n !== null && n > EN_COK_ADET;
  const coklu = secili.idler.length > 1;
  // Hatalı parçanın lotunda basılacak kart yoktur: adet ve Bas yerine yalnız doğru etiketi açan düğme durur.
  const hatalilar = c.isError ? basilmayanlariOku(c.error).filter((b) => b.hataliKaydiId !== undefined) : [];
  const yeniden = secili.bekleyen === null && secili.adet !== null;
  return (
    <div className="tc-etk-secili">
      {c.isPending && <DurumKutusu durum="yukleniyor" />}
      {c.isError && <DurumKutusu durum="hata" hata={c.error} yenile={() => { void c.refetch(); }} />}
      {hatalilar.length > 0 && <HataliEtiketiAc birincil basilmayanlar={hatalilar} ac={hataliAc} />}
      {c.data && !c.isError && <div className="tc-etk-kagit-alani"><Onizleme cikti={c.data} /></div>}
      <p className="tc-etk-not"><strong className="tc-etk-no">{baslik}</strong> {KAYIT_BASLIKLARI[secili.tur]}{(c.data?.kayitlar.length ?? 0) > 1 && ` · ${String(c.data?.kayitlar.length)} etiket, görünen ilki`}</p>
      {c.data && c.data.eksikler.length > 0 && <p className="tc-etk-not" role="status"><Rozet ton="uyari">{`${String(c.data.eksikler.length)} kayıt bulunamadı`}</Rozet> Bunlar basılmaz.</p>}
      {c.data?.kodEksik && <p className="tc-etk-not" role="status"><Rozet ton="hata">Kod eksik</Rozet> {`Koda sığmayan alan: ${c.data.kodEksik}.`}</p>}
      {basabilir && hatalilar.length === 0 && (<>
        {olculer.length > 1 && (
          <Secim etiket="Etiket ölçüsü" value={olcu} onChange={(e) => { const o = e.target.value as EtiketOlcusu; setOlcu(o); turOlcusuKaydet(tur, o); }}
            secenekler={olculer.map((o) => ({ deger: o, baslik: `${o} · ${yazicilar[o]?.yaziciAd ?? 'yazıcı seçilmedi'}` }))} />
        )}
        {koliMi && (<>
          <Adet etiket="Koli sayısı" deger={koliMetni} yaz={setKoli} />
          <Girdi etiket="Koli içi adet" inputMode="decimal" value={ici} onChange={(e) => setIci(e.target.value)} hata={iciGecerli ? undefined : 'Sıfırdan büyük bir sayı yazın.'} />
        </>)}
        <Adet etiket={secili.tur === 'refakat-partisi' ? 'Kopya sayısı' : koliMi ? 'Koli başına etiket' : coklu ? 'Her birinden' : 'Adet'} deger={adetMetni} yaz={setAdet} />
        {fazla && <p className="tc-etk-hata" role="alert">{`Bir seferde en çok ${String(EN_COK_ADET)} etiket basılır; adedi ya da seçimi azaltın.`}</p>}
        {a4Sigmaz && <p className="tc-etk-hata" role="alert">{`${olcuYazisi(c.data!.sablon)} etiket A4 kâğıda sığmıyor; yazıcı seçiminden etiket rulosunu seçin.`}</p>}
        {a4Sayfa !== null && <p className="tc-etk-not">{`A4 kâğıt, ${String(a4Sayfa)} sayfa; sayfaya en çok ${String(a4!.duzen!.sayi)} etiket.`}</p>}
        {yazici}
        <Dugme tur="birincil" boyut="ana" simge="printer" disabled={!basilabilir || fazla || a4Sigmaz} yukleniyor={basiyor}
          onClick={() => { if (n !== null && adet !== null && koli !== null) bas({ secili: { ...secili, baslik }, olcu, adet, etiketSayisi: n, ...(a4Sayfa === null ? {} : { a4Sayfa }), koli: koliMi ? { sayi: koli, ici: iciSayi } : null }); }}>
          {`${yeniden ? 'Yeniden bas' : 'Bas'}${n === null ? '' : ` · ${String(n)} etiket`}`}
        </Dugme>
        {atla !== null && <Dugme simge="x" disabled={basiyor} onClick={atla}>Basılmayacak</Dugme>}
      </>)}
    </div>
  );
}
