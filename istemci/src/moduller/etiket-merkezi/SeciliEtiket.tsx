import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { REFAKAT_KOPYA_SAYISI, type EtiketOlcusu } from '#paylasilan/etiket-sabitleri.ts';
import type { KayitCiktiCevabi, KayitSecimi, KayitTuru } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { Dugme, DurumKutusu, Girdi, Rozet, Secim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { olcuYazicilari, tasarimAnahtari, turOlcusu, turOlcusuKaydet, turunOlculeri } from './cihaz-yazicisi.ts';
import { KAYIT_BASLIKLARI, kayitSablonTuru } from './kayit-secimi.ts';
import { Onizleme } from './Onizleme.tsx';
import type { Secili } from './satirlar.ts';

// Sunucunun sınırı (EN_COK_ADET); sözleşmeden değer ithal edilmez, sunucu ayrıca denetler.
const EN_COK_ADET = 500;
export const varsayilanAdet = (tur: KayitTuru): number => (tur === 'refakat-partisi' ? REFAKAT_KOPYA_SAYISI : 1);

function Adet({ etiket, deger, yaz }: { etiket: string; deger: number; yaz: (n: number) => void }) {
  const sinirla = (n: number) => yaz(Math.min(EN_COK_ADET, Math.max(1, Math.trunc(Number.isFinite(n) ? n : 1))));
  return (
    <div className="tc-etk-sayac">
      <Dugme simge="minus" aria-label={`${etiket} azalt`} disabled={deger <= 1} onClick={() => sinirla(deger - 1)} />
      <Girdi etiket={etiket} inputMode="numeric" value={String(deger)} onFocus={(e) => e.target.select()} onChange={(e) => sinirla(Number(e.target.value.replace(/\D/g, '')))} />
      <Dugme simge="plus" aria-label={`${etiket} artır`} disabled={deger >= EN_COK_ADET} onClick={() => sinirla(deger + 1)} />
    </div>
  );
}

export interface BasIstegi { secili: Secili; olcu: EtiketOlcusu; adet: number; koli: { sayi: number; ici: number | null } | null }

// Seçili etiketin gerçek önizlemesi ve basım ayarları. Önizleme yazıcıya gidenle aynı yerleşimdir; ölçü bu cihazdaki yazıcıdan gelir.
export function SeciliEtiket({ secili, basabilir, basiyor, bas, atla }: {
  secili: Secili; basabilir: boolean; basiyor: boolean; bas: (i: BasIstegi) => void; atla: (() => void) | null;
}) {
  const tur = kayitSablonTuru(secili.tur);
  const [olcu, setOlcu] = useState(() => turOlcusu(tur));
  const [adet, setAdet] = useState(secili.adet ?? varsayilanAdet(secili.tur));
  const [koli, setKoli] = useState(1);
  const [ici, setIci] = useState('');
  const koliMi = secili.tur === 'sevk-koli';
  const iciSayi = ici.trim() === '' ? null : Number(ici.replace(',', '.'));
  const iciGecerli = iciSayi === null || (Number.isFinite(iciSayi) && iciSayi > 0);
  const yazicilar = olcuYazicilari();
  const olculer = turunOlculeri(tur).filter((o) => yazicilar[o] || o === olcu);
  const takili = yazicilar[olcu]?.olcu;
  const p = new URLSearchParams({ dil: 'zpl', dpi: '203', adet: '1', sade: 'false', tur: secili.tur, id: secili.idler.join(',') } satisfies Record<string, string> & Pick<KayitSecimi, 'tur'>);
  if (koliMi) { p.set('koliSayisi', String(koli)); if (iciSayi !== null && iciGecerli) p.set('koliIci', String(iciSayi)); }
  if (takili) { p.set('en', String(takili.genislik)); p.set('boy', String(takili.yukseklik)); }
  const sorgu = p.toString();
  const anahtar = tasarimAnahtari(tur, olcu)!;
  const c = useQuery({
    queryKey: anahtarlar.cikti(anahtar, sorgu),
    queryFn: () => api.get<KayitCiktiCevabi>(`/etiket-merkezi/sablonlar/${anahtar}/kayit-cikti?${sorgu}`),
    placeholderData: keepPreviousData,
  });
  const baslik = secili.baslik || [...new Set((c.data?.kayitlar ?? []).map((k) => k.baslik))].slice(0, 3).join(', ');
  // Kolide her koli ayrı satırdır; sayı önizlemeden gelir (mal kabulde lot sayısı yalnız orada bilinir).
  const n = c.data === undefined ? null : c.data.kayitlar.length * adet;
  const basilabilir = c.data !== undefined && !c.isError && !c.isPlaceholderData && iciGecerli;
  const yeniden = secili.bekleyen === null && secili.adet !== null;
  return (
    <div className="tc-etk-secili">
      {c.isPending && <DurumKutusu durum="yukleniyor" />}
      {c.isError && <DurumKutusu durum="hata" hata={c.error} yenile={() => { void c.refetch(); }} />}
      {c.data && !c.isError && <div className="tc-etk-kagit-alani"><Onizleme cikti={c.data} /></div>}
      <p className="tc-etk-not"><strong className="tc-etk-no">{baslik}</strong> {KAYIT_BASLIKLARI[secili.tur]}{(c.data?.kayitlar.length ?? 0) > 1 && ` · ${String(c.data?.kayitlar.length)} etiket, görünen ilki`}</p>
      {c.data && c.data.eksikler.length > 0 && <p className="tc-etk-not" role="status"><Rozet ton="uyari">{`${String(c.data.eksikler.length)} kayıt bulunamadı`}</Rozet> Bunlar basılmaz.</p>}
      {c.data?.kodEksik && <p className="tc-etk-not" role="status"><Rozet ton="hata">Kod eksik</Rozet> {`Koda sığmayan alan: ${c.data.kodEksik}.`}</p>}
      {basabilir && (<>
        {olculer.length > 1 && (
          <Secim etiket="Etiket ölçüsü" value={olcu} onChange={(e) => { const o = e.target.value as EtiketOlcusu; setOlcu(o); turOlcusuKaydet(tur, o); }}
            secenekler={olculer.map((o) => ({ deger: o, baslik: `${o} · ${yazicilar[o]?.yaziciAd ?? 'yazıcı seçilmedi'}` }))} />
        )}
        {koliMi && (<>
          <Adet etiket="Koli sayısı" deger={koli} yaz={setKoli} />
          <Girdi etiket="Koli içi adet" inputMode="decimal" value={ici} onChange={(e) => setIci(e.target.value)} hata={iciGecerli ? undefined : 'Sıfırdan büyük bir sayı yazın.'} />
        </>)}
        <Adet etiket={secili.tur === 'refakat-partisi' ? 'Kopya sayısı' : koliMi ? 'Koli başına etiket' : 'Adet'} deger={adet} yaz={setAdet} />
        <Dugme tur="birincil" boyut="ana" simge="printer" disabled={!basilabilir} yukleniyor={basiyor}
          onClick={() => bas({ secili: { ...secili, baslik }, olcu, adet, koli: koliMi ? { sayi: koli, ici: iciSayi } : null })}>
          {`${yeniden ? 'Yeniden bas' : 'Bas'}${n === null ? '' : ` · ${String(n)} etiket`}`}
        </Dugme>
        {atla !== null && <Dugme simge="x" disabled={basiyor} onClick={atla}>Basılmayacak</Dugme>}
      </>)}
    </div>
  );
}
