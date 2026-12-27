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
};
const TURLER = Object.keys(SECILEBILIR) as SecilebilirTur[];
export const secilebilirMi = (t: string): t is SecilebilirTur => Object.hasOwn(SECILEBILIR, t);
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
export function useSecim(etkin: boolean, ara: string) {
  const [tur, turYaz] = useState(sonTur);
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
    tur, turSec, grup, setGrup, basilmamis, setBasilmamis, ara, liste, secilen, secili,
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
    ekle: (l: readonly SecimKaydi[]) => yaz(tur, (m) => { for (const k of l) if (m.size < secimSiniri) m.set(k.id, k); }),
    cikar: (t: string, cikan: readonly number[]) => { if (secilebilirMi(t)) yaz(t, (m) => { for (const id of cikan) m.delete(id); }); },
    temizle: () => yaz(tur, (m) => m.clear()),
  };
}

export function SecimListesi({ secim: s, dar, telefon, basabilir }: { secim: ReturnType<typeof useSecim>; dar: boolean; telefon: boolean; basabilir: boolean }) {
  const { bildir } = useBildirim();
  const { satirlar, toplam, gruplar } = s.liste.data ?? { satirlar: [], toplam: 0, gruplar: [] };
  const tanim = SECILEBILIR[s.tur];
  const kalan = satirlar.filter((k) => !s.secilen.has(k.id));
  const gorunen = new Set(satirlar.map((k) => k.id));
  const gizli = [...s.secilen.keys()].filter((id) => !gorunen.has(id)).length;
  const sec = (k: SecimKaydi) => { if (s.dolu && !s.secilen.has(k.id)) bildir('bilgi', SINIR_METNI); else s.degistir(k); };
  const suzuldu = s.grup !== '' || s.basilmamis || s.ara !== '';
  return (<>
    {!telefon && (
      <div className="tc-tablo-cipler" role="group" aria-label="Etiket türü">
        {TURLER.map((t) => (
          <Dugme key={t} aria-pressed={t === s.tur} onClick={() => s.turSec(t)}>
            {SECILEBILIR[t].ad}{s.sayi(t) > 0 && <span className="tc-etk-secim-sayi"> {s.sayi(t)}<span className="tc-gizli-etiket"> seçili</span></span>}
          </Dugme>
        ))}
      </div>
    )}
    <div className="tc-etk-secim-ust">
      {telefon && (
        <Secim etiket="Etiket türü" value={s.tur} onChange={(e) => s.turSec(e.target.value as SecilebilirTur)}
          secenekler={TURLER.map((t) => ({ deger: t, baslik: s.sayi(t) > 0 ? `${SECILEBILIR[t].ad} (${String(s.sayi(t))})` : SECILEBILIR[t].ad }))} />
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
              {s.secilen.size > 0 && <>{' · '}<strong>{`${String(s.secilen.size)} seçili`}</strong>{gizli > 0 && `, ${String(gizli)} kayıt bu listede görünmüyor`}</>}
            </span>
            <span className="tc-etk-dugmeler">
              {/* Süzgeç değişirken ekranda eski liste durur; ondan seçilirse süzgece uymayan kayıt basılırdı. */}
              {kalan.length > 0 && !s.dolu && <Dugme simge="check" disabled={s.liste.isPlaceholderData} onClick={() => s.ekle(kalan)}>{toplam > satirlar.length ? `İlk ${String(satirlar.length)} kaydı seç` : `Hepsini seç (${String(satirlar.length)})`}</Dugme>}
              {!dar && s.secilen.size > 0 && <Dugme simge="x" onClick={s.temizle}>Seçimi temizle</Dugme>}
            </span>
          </div>
        )}
        {satirlar.length === 0 ? <DurumKutusu durum="bos" mesaj={suzuldu ? 'Süzgece uyan kayıt yok.' : tanim.bos} /> : (
          <ul className="tc-etk-secim-izgara" aria-label={tanim.ad}>
            {satirlar.map((k) => (
              <li key={k.id}>
                <label className="tc-etk-secim-kaydi" data-secili={s.secilen.has(k.id) ? '' : undefined}>
                  <input type="checkbox" checked={s.secilen.has(k.id)} onChange={() => sec(k)} />
                  <span className="tc-etk-kayit-govde">
                    <span><strong className="tc-etk-no">{k.baslik}</strong> <span className="tc-etk-not">{k.ayrinti.split(' · ').map((p, i) => <Fragment key={i}>{i > 0 && ' · '}{p.includes(' ') ? p : <span className="tc-etk-no">{p}</span>}</Fragment>)}</span></span>
                    <span className="tc-etk-not">{[k.grup, k.basim === null ? 'Hiç basılmadı' : `Son basım ${kisaZaman(k.basim)}`].filter(Boolean).join(' · ')}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </>)}
  </>);
}
