import { Fragment, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { SecilebilirTur, SecimKaydi, SecimListesiCevabi } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { Dugme, DurumKutusu, IsaretKutusu, Secim, useBildirim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { secimSiniri } from './kayit-secimi.ts';
import { kisaZaman, type Secili } from './satirlar.ts';

interface TurTanimi { ad: string; grup: string; bos: string }
export const SECILEBILIR: Record<SecilebilirTur, TurTanimi> = {
  raf: { ad: 'Raf', grup: 'Bölüm', bos: 'Kullanımda raf yok.' },
  konum: { ad: 'Yer', grup: 'Depo', bos: 'Kullanımda yer yok.' },
  istasyon: { ad: 'Makine yeri', grup: 'İş merkezi', bos: 'Teslim yeri açılmış makine yok.' },
  malzeme: { ad: 'Malzeme kodu', grup: 'Malzeme türü', bos: 'Aktif malzeme kartı yok.' },
  lot: { ad: 'Depodaki malzeme', grup: 'Depo', bos: 'Depoda lotlu malzeme yok.' },
  'malzeme-karti': { ad: 'Üretim lotu', grup: 'Bulunduğu yer', bos: 'Görebildiğiniz emirlerde açık üretim lotu yok.' },
  'hatali-parca': { ad: 'Hatalı parça', grup: 'Karar', bos: 'Görebildiğiniz emirlerde etiketi basılacak hatalı parça yok.' },
  'sevk-koli': { ad: 'Sevk kolisi', grup: 'Müşteri', bos: 'Müşteriye gidecek kalem yok.' },
};
const TURLER = Object.keys(SECILEBILIR) as SecilebilirTur[];
// Koli listesi müşterileri gösterir; sevkiyatı göremeyen kişiye tür de çizilmez (sunucu ayrıca reddeder).
export const gorunenTurler = (islemler: readonly string[]): SecilebilirTur[] => TURLER.filter((t) => t !== 'sevk-koli' || islemler.includes('sevkiyat.oku'));
export const secilebilirMi = (t: string): t is SecilebilirTur => Object.hasOwn(SECILEBILIR, t);
// Emre bağlı kayıtların adı ve ayrıntısı uzundur; ad kendi satırında durur.
const UZUN_ADLI: ReadonlySet<SecilebilirTur> = new Set(['malzeme-karti', 'hatali-parca', 'sevk-koli']);
const SINIR_METNI = `Bir seferde en çok ${String(secimSiniri)} kayıt basılır.`;

// Son seçilen tür bu cihazda hatırlanır; depolama kapalıysa Raf ile açılır.
const TUR_ANAHTARI = 'coremes.etiket-merkezi.secim-turu';
function sonTur(): SecilebilirTur {
  try { return TURLER.find((t) => t === localStorage.getItem(TUR_ANAHTARI)) ?? 'raf'; } catch { return 'raf'; }
}
const secimYolu = (p: Record<string, string>): string => new URLSearchParams(p).toString();
export const secimOku = (sorgu: string): Promise<SecimListesiCevabi> => api.get<SecimListesiCevabi>(`/etiket-merkezi/kayitlar?${sorgu}`);
// Okutulan kayıt listenin kendi kuralından geçer: kapatılmış yer ya da stoğu bitmiş lot işaretlenmez (null).
export const listedekiKayit = async (tur: SecilebilirTur, id: number, baslik: string): Promise<SecimKaydi | null> =>
  (await secimOku(secimYolu({ tur, q: baslik }))).satirlar.find((k) => k.id === id) ?? null;

type Secilenler = Partial<Record<SecilebilirTur, ReadonlyMap<number, SecimKaydi>>>;
const BOS: ReadonlyMap<number, SecimKaydi> = new Map();

// Seçim tür başına tutulur: tür değişip geri dönünce işaretler durur. Süzgeç değişince de seçilenler düşmez.
export function useSecim(etkin: boolean, ara: string, turler: readonly SecilebilirTur[]) {
  const [secilenTur, turYaz] = useState(sonTur);
  // Hatırlanan türün yetkisi kalkmış olabilir.
  const tur = turler.includes(secilenTur) ? secilenTur : 'raf';
  const [grup, setGrup] = useState('');
  const [basilmamis, setBasilmamis] = useState(false);
  const [secilenler, setSecilenler] = useState<Secilenler>({});
  const sorgu = secimYolu({ tur, ...(ara ? { q: ara } : {}), ...(grup ? { grup } : {}), ...(basilmamis ? { basilmamis: 'true' } : {}) });
  const liste = useQuery({
    queryKey: [...anahtarlar.secim, tur, sorgu], enabled: etkin, queryFn: () => secimOku(sorgu),
    // Süzgeç değişirken aynı türün eski listesi durur; başka türün kaydı gösterilmez.
    placeholderData: (onceki, q) => (q?.queryKey[2] === tur ? onceki : undefined),
  });
  const secilen = secilenler[tur] ?? BOS;
  const turSec = (t: SecilebilirTur) => {
    turYaz(t); setGrup('');
    try { localStorage.setItem(TUR_ANAHTARI, t); } catch { /* depolama kapalı: tür hatırlanmaz */ }
  };
  const yaz = (t: SecilebilirTur, degistir: (m: Map<number, SecimKaydi>) => void) => setSecilenler((o) => { const m = new Map(o[t]); degistir(m); return { ...o, [t]: m }; });
  // Raflar etikette de listedeki sırayla çıkar; sıra işaretleme sırasından bağımsızdır, aynı seçim hep aynı istektir.
  const idler = [...secilen.values()].sort((a, b) => a.baslik.localeCompare(b.baslik, 'tr', { numeric: true }) || a.id - b.id).map((k) => k.id);
  const secili: Secili | null = secilen.size === 0 ? null : { tur, idler, baslik: '', ayrinti: '', bekleyen: null, adet: null };
  return {
    turler, tur, turSec, grup, setGrup, basilmamis, setBasilmamis, ara, liste, secilen, secili,
    dolu: secilen.size >= secimSiniri,
    basilmis: [...secilen.values()].filter((k) => k.basim !== null).length,
    sayi: (t: SecilebilirTur) => secilenler[t]?.size ?? 0,
    baslik: (t: string, id: number): string | null => (secilebilirMi(t) ? secilenler[t]?.get(id)?.baslik ?? null : null),
    // Kayıt kendi türünde işaretlenir, liste o türe geçer. Sınır doluysa işaretlenmez (false).
    okutulan: (t: SecilebilirTur, k: SecimKaydi): boolean => {
      turSec(t); setBasilmamis(false);
      const m = secilenler[t] ?? BOS;
      if (!m.has(k.id) && m.size >= secimSiniri) return false;
      yaz(t, (x) => { if (x.size < secimSiniri) x.set(k.id, k); });
      return true;
    },
    degistir: (k: SecimKaydi) => yaz(tur, (m) => { if (!m.delete(k.id) && m.size < secimSiniri) m.set(k.id, k); }),
    // Koli sayısı kaleme özeldir: kolide yalnız bir kayıt seçilidir.
    yalniz: (t: SecilebilirTur, k: SecimKaydi) => { if (t !== tur) turSec(t); setSecilenler((o) => ({ ...o, [t]: new Map([[k.id, k]]) })); },
    ekle: (l: readonly SecimKaydi[]) => yaz(tur, (m) => { for (const k of l) if (m.size < secimSiniri) m.set(k.id, k); }),
    cikar: (t: string, cikan: readonly number[]) => { if (secilebilirMi(t)) yaz(t, (m) => { for (const id of cikan) m.delete(id); }); },
    temizle: () => yaz(tur, (m) => m.clear()),
  };
}

export function SecimListesi({ secim: s, dar, telefon, basabilir, koliGir }: { secim: ReturnType<typeof useSecim>; dar: boolean; telefon: boolean; basabilir: boolean; koliGir: (k: SecimKaydi) => void }) {
  const { bildir } = useBildirim();
  const { satirlar, toplam, gruplar } = s.liste.data ?? { satirlar: [], toplam: 0, gruplar: [] };
  const tanim = SECILEBILIR[s.tur];
  const koli = s.tur === 'sevk-koli';
  const secilir = satirlar.filter((k) => k.engel === null);
  const kalan = secilir.filter((k) => !s.secilen.has(k.id));
  const hepsi = secilir.length < satirlar.length ? `Basılabilenleri seç (${String(secilir.length)})` : toplam > satirlar.length ? `İlk ${String(satirlar.length)} kaydı seç` : `Hepsini seç (${String(satirlar.length)})`;
  const gorunen = new Set(satirlar.map((k) => k.id));
  const gizli = [...s.secilen.keys()].filter((id) => !gorunen.has(id)).length;
  const sec = (k: SecimKaydi) => { if (s.dolu && !s.secilen.has(k.id)) bildir('bilgi', SINIR_METNI); else s.degistir(k); };
  const suzuldu = s.grup !== '' || s.basilmamis || s.ara !== '';
  return (<>
    {!telefon && (
      <div className="tc-tablo-cipler" role="group" aria-label="Etiket türü">
        {s.turler.map((t) => (
          <Dugme key={t} aria-pressed={t === s.tur} onClick={() => s.turSec(t)}>
            {SECILEBILIR[t].ad}{s.sayi(t) > 0 && <span className="tc-etk-secim-sayi"> {s.sayi(t)}<span className="tc-gizli-etiket"> seçili</span></span>}
          </Dugme>
        ))}
      </div>
    )}
    <div className="tc-etk-secim-ust">
      {telefon && (
        <Secim etiket="Etiket türü" value={s.tur} onChange={(e) => s.turSec(e.target.value as SecilebilirTur)}
          secenekler={s.turler.map((t) => ({ deger: t, baslik: s.sayi(t) > 0 ? `${SECILEBILIR[t].ad} (${String(s.sayi(t))})` : SECILEBILIR[t].ad }))} />
      )}
      {(gruplar.length > 1 || s.grup !== '') && (
        <Secim etiket={tanim.grup} value={s.grup} onChange={(e) => s.setGrup(e.target.value)} bosSecenek="Hepsi" secenekler={gruplar.map((g) => ({ deger: g, baslik: g }))} />
      )}
      <IsaretKutusu etiket="Yalnız hiç basılmayanlar" checked={s.basilmamis} onChange={(e) => s.setBasilmamis(e.target.checked)} />
    </div>
    {s.liste.isPending ? <DurumKutusu durum="yukleniyor" />
      : s.liste.isError ? <DurumKutusu durum="hata" hata={s.liste.error} yenile={() => { void s.liste.refetch(); }} />
      : (<>
        {basabilir && (toplam > 0 || s.secilen.size > 0) && (
          <div className="tc-etk-secim-son">
            <span className="tc-etk-not" role="status">
              {toplam > satirlar.length ? `${String(toplam)} kayıttan ilk ${String(satirlar.length)}` : `${String(toplam)} kayıt`}
              {!koli && s.secilen.size > 0 && <>{' · '}<strong>{`${String(s.secilen.size)} seçili`}</strong>{gizli > 0 && `, ${String(gizli)} kayıt bu listede görünmüyor`}</>}
            </span>
            <span className="tc-etk-dugmeler">
              {/* Süzgeç değişirken ekranda eski liste durur; ondan seçilirse süzgece uymayan kayıt basılırdı. */}
              {!koli && kalan.length > 0 && !s.dolu && <Dugme simge="check" disabled={s.liste.isPlaceholderData} onClick={() => s.ekle(kalan)}>{hepsi}</Dugme>}
              {!koli && !dar && s.secilen.size > 0 && <Dugme simge="x" onClick={s.temizle}>Seçimi temizle</Dugme>}
            </span>
          </div>
        )}
        {satirlar.length === 0 ? <DurumKutusu durum="bos" mesaj={suzuldu ? 'Süzgece uyan kayıt yok.' : tanim.bos} /> : (
          <ul className="tc-etk-secim-izgara" data-uzun={UZUN_ADLI.has(s.tur) ? '' : undefined} aria-label={tanim.ad}>
            {satirlar.map((k) => {
              const secili = s.secilen.has(k.id) ? '' : undefined;
              const govde = (
                <span className="tc-etk-kayit-govde">
                  <span><strong className="tc-etk-no">{k.baslik}</strong> <span className="tc-etk-not">{k.ayrinti.split(' · ').map((p, i) => <Fragment key={i}>{i > 0 && ' · '}{p.includes(' ') ? p : <span className="tc-etk-no">{p}</span>}</Fragment>)}</span></span>
                  {/* Müşteri adı kolinin başlığındadır. */}
                  <span className="tc-etk-not">{[koli ? null : k.grup, k.basim === null ? 'Hiç basılmadı' : `Son basım ${kisaZaman(k.basim)}`].filter(Boolean).join(' · ')}</span>
                  {k.engel !== null && <span className="tc-etk-hata">{k.engel}</span>}
                </span>
              );
              return (
                <li key={k.id}>
                  {koli
                    ? <div className="tc-etk-secim-kaydi" data-secili={secili}>{govde}{basabilir && <Dugme simge="printer" aria-label={`${[k.baslik, k.ayrinti].filter(Boolean).join(' · ')} koli gir`} onClick={() => koliGir(k)}>Koli gir</Dugme>}</div>
                    : <label className="tc-etk-secim-kaydi" data-secili={secili} data-engel={k.engel === null ? undefined : ''}><input type="checkbox" checked={secili !== undefined} disabled={k.engel !== null} onChange={() => sec(k)} />{govde}</label>}
                </li>
              );
            })}
          </ul>
        )}
      </>)}
  </>);
}
