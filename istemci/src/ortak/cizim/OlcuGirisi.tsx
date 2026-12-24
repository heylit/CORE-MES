import { useEffect, useRef, useState } from 'react';
import { Dugme, Girdi, Simge } from '../arayuz/index.ts';
import { olcumDegerlendir, olcuOkunmadiIletisi, ondalikYazi as yazi, sinirYazisi, type Balon } from './kurallar.ts';
import './olcu-girisi.css';

// Tek ölçünün girişi; operatör ve kalite aynı parçayı kullanır. Sınır dışı değer kaydedilmeden önce tek soru sorulur: yazım yanlışı mı,
// ölçü gerçekten mi sınır dışı. Kaydın nereye yazılacağını ve ölçü aletini çağıran bilir.
export interface OlcuKarari { v: number | string; ok: boolean }
export interface OlcuGirisiOzellikleri {
  olcu: Pick<Balon, 'gauge' | 'min' | 'max'> & Partial<Pick<Balon, 'nom'>>;
  // Kaydı durduran neden (ölçü aleti seçilmedi gibi); yoksa null. Sorudan önce ve kayıttan hemen önce okunur.
  engel: () => string | null;
  kaydet: (k: OlcuKarari) => void;
  // Verilirse sınır dışı ölçü doğrulanınca kayıttan sonra çağrılır: ölçülen parça işten ayrılır. Metin ölçüyü ve sınırını yazar.
  parcayiAyir?: ((metin: string) => void) | undefined;
  // Sorudaki değer yanlış yazılmış çıktı (silindi ya da öneriyle değişti): çağıran ilk değeri ölçüm saymadan saklar.
  duzeltildi?: ((ilk: number | string) => void) | undefined;
  // Alanda kaydedilmemiş değer ya da cevap bekleyen soru varken true: çağıran o sırada karar aldırmaz, ekranı sormadan kapatmaz.
  yarim?: ((yarim: boolean) => void) | undefined;
  odaklan?: boolean;
  // Yarım değer çağıranda durur: sekme değişince ya da ekran dönünce giriş yeniden kurulur, yazılan kaybolmaz.
  taslak?: { oku: () => string; yaz: (v: string) => void } | undefined;
}
// Ölçü kutusuna düşen kart okutmasını işleyen ekran bu olayla (detail: okunan ham yazı) kutuyu okutmadan önceki değerine döndürür.
export const OLCU_OKUTMASI_GERI = 'tc-olcu-okutmasi-geri';

// Çift basışın ikincisi, birincisinin açtığı soruya ya da sonraki ölçüye düşebilir; bu yüzden aralık parçaya değil ekrana aittir ve hem
// kayıttan hem sorunun açılmasından ve kapanmasından sonra işler. Cihaz saati geri alınınca kilitlenmesin diye duvar saati okunmaz.
const CIFT_BASIS_MS = 400;
let sonBasis = Number.NEGATIVE_INFINITY;
const erkenBasis = (): boolean => performance.now() - sonBasis < CIFT_BASIS_MS;

export function OlcuGirisi({ olcu, engel, kaydet, parcayiAyir, duzeltildi, yarim, odaklan = false, taslak }: OlcuGirisiOzellikleri) {
  const [deger, degerDurumu] = useState(() => taslak?.oku() ?? '');
  const degerRef = useRef(deger);
  const degerYaz = (v: string) => { degerRef.current = v; degerDurumu(v); taslak?.yaz(v); };
  const kok = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = kok.current;
    if (!el) return undefined;
    const geri = (e: Event) => { const ham = String((e as CustomEvent).detail); if (degerRef.current.endsWith(ham)) { degerYaz(degerRef.current.slice(0, -ham.length)); hataYaz(null); } };
    el.addEventListener(OLCU_OKUTMASI_GERI, geri);
    return () => { el.removeEventListener(OLCU_OKUTMASI_GERI, geri); };
  }, []);
  const [soru, soruYaz] = useState<{ v: number | string; alt: number | null } | null>(null);
  const [hata, hataYaz] = useState<string | null>(null);
  const kutu = useRef<HTMLDivElement>(null);
  const [yeniden, yenidenYaz] = useState(false);
  // Soru çıkınca yazı alanı kalkar; odak düğmeye verilmez ki basılı kalan Enter soruyu kendiliğinden cevaplamasın.
  useEffect(() => { if (soru) kutu.current?.focus(); }, [soru]);

  const yarimda = soru !== null || deger.trim() !== '';
  const haber = useRef(yarim);
  useEffect(() => { haber.current = yarim; });
  useEffect(() => {
    if (!yarimda) return undefined;
    haber.current?.(true);
    return () => { haber.current?.(false); };
  }, [yarimda]);

  const yaz = (k: OlcuKarari): boolean => {
    if (erkenBasis()) return false;
    const neden = engel();
    if (neden !== null) { hataYaz(neden); return false; }
    sonBasis = performance.now();
    if (soru && k.v !== soru.v) duzeltildi?.(soru.v);
    hataYaz(null); soruYaz(null); degerYaz('');
    kaydet(k);
    return true;
  };
  const degerlendir = (zorla?: 'ok' | 'nok') => {
    if (erkenBasis()) return;
    const neden = engel();
    if (neden !== null) { hataYaz(neden); return; }
    const k = olcumDegerlendir(olcu, deger, zorla);
    if (k.tur === 'yok') { hataYaz(olcuOkunmadiIletisi(deger)); return; }
    hataYaz(null);
    if (k.tur === 'oneri' || !k.ok) {
      sonBasis = performance.now();
      soruYaz({ v: k.v, alt: k.tur === 'oneri' ? k.alt : null });
      return;
    }
    yaz({ v: k.v, ok: k.ok });
  };
  const yanlis = () => {
    if (erkenBasis()) return;
    sonBasis = performance.now();
    if (soru) duzeltildi?.(soru.v);
    soruYaz(null); hataYaz(null); degerYaz(''); yenidenYaz(true);
  };

  const sinir = sinirYazisi(olcu);
  const dogrula = (v: number | string) => {
    if (yaz({ v, ok: false })) parcayiAyir?.(`${olcu.nom ? `${olcu.nom}: ` : ''}${yazi(v)}${!olcu.gauge && sinir ? ` (${yazi(sinir)})` : ''}`);
  };
  return (
    <div className="tc-olcu-giris" data-olcu-girisi="" ref={kok}>
      {soru ? (
        <div className="tc-olcu-soru" role="alert" tabIndex={-1} ref={kutu}>
          <p><Simge ad="alert" /><span>{olcu.nom ? `${olcu.nom}: ` : ''}<b>{yazi(soru.v)}</b> {olcu.gauge ? 'işaretlendi' : 'sınır dışında'}{!olcu.gauge && sinir ? ` (${yazi(sinir)})` : ''}. Doğru mu?</span></p>
          <div className="tc-olcu-dugmeler">
            {soru.alt === null ? null : <Dugme tur="birincil" simge="check" onClick={() => yaz({ v: soru.alt!, ok: true })}>{yazi(soru.alt)} yaz</Dugme>}
            <Dugme simge="edit" onClick={yanlis}>{olcu.gauge ? 'Yanlış bastım' : 'Yanlış yazdım'}</Dugme>
            <Dugme tur="tehlike" simge="check" onClick={() => dogrula(soru.v)}>{parcayiAyir ? 'Doğru, parçayı ayır' : 'Doğru, kaydet'}</Dugme>
          </div>
        </div>
      ) : olcu.gauge ? (
        <div className="tc-olcu-dugmeler">
          <Dugme simge="check" onClick={() => degerlendir('ok')}>Geçer</Dugme>
          <Dugme simge="x" tur="tehlike" onClick={() => degerlendir('nok')}>Geçmez</Dugme>
        </div>
      ) : (
        <div className="tc-olcu-alan">
          <Girdi etiket="Ölçülen değer" inputMode="decimal" placeholder="Değer" value={deger} hata={hata ?? undefined} autoFocus={odaklan || yeniden}
            onChange={(e) => { degerYaz(e.target.value); hataYaz(null); }} onKeyDown={(e) => { if (e.key === 'Enter' && deger.trim() !== '') degerlendir(); }} />
          <Dugme tur="birincil" simge="check" onClick={() => degerlendir()} disabled={deger.trim() === ''}>Kaydet</Dugme>
        </div>
      )}
      {hata && (soru || olcu.gauge) ? <p className="tc-olcu-hata" role="alert">{hata}</p> : null}
    </div>
  );
}
